const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { createServer } = require('../server');
const password = 'test-only-long-password';
const auth = { Authorization: 'Basic ' + Buffer.from('admin:' + password).toString('base64') };
async function start(dbPath) {
  const server = createServer({ dbPath, password, username: 'admin' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, url: 'http://127.0.0.1:' + server.address().port };
}
async function close(server) { await new Promise(resolve => server.close(resolve)); }
async function submit(url, data) { return fetch(url + '/api/rsvp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); }
test('RSVP service: validation, persistence, admin access and idempotency', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wedding-test-'));
  const dbPath = join(dir, 'rsvps.sqlite');
  let instance = await start(dbPath);
  try {
    let { url } = instance;
    const attending = { id: randomUUID(), name: 'Test Guest', attending: 'yes', guests: 2, message: '<script>test</script>', party: [{ name: 'Test Guest', meal: 'Chicken Cordon Blu' }, { name: 'Second Guest', meal: 'New York Strip' }] };
    const declined = { id: randomUUID(), name: 'Declined Guest', attending: 'no', guests: 0, message: '', party: [] };
    assert.equal((await fetch(url + '/')).status, 200);
    assert.equal((await fetch(url + '/script.js')).status, 200);
    assert.equal((await fetch(url + '/health')).status, 200);
    assert.deepEqual(await (await fetch(url + '/api/menu')).json(), { meals: ['Chicken Cordon Blu', 'New York Strip'] });
    for (const path of ['/api/rsvps', '/rsvpinfo', '/rsvpinfo/', '/rsvpinfo/index.html', '/rsvpinfo/dashboard.js', '/rsvpinfo/dashboard.css']) {
      assert.equal((await fetch(url + path)).status, 401);
      assert.equal((await fetch(url + path, { headers: auth })).status, 200);
    }
    assert.equal((await fetch(url + '/api/rsvps', { headers: { Authorization: 'Basic ' + Buffer.from('admin:wrong').toString('base64') } })).status, 401);
    assert.equal((await fetch(url + '/data/rsvps.sqlite')).status, 404);
    assert.equal((await fetch(url + '/server.js')).status, 404);
    attending.hasTransportation = 'no';
    attending.needsRide = 'yes';
    assert.equal((await submit(url, { ...attending, needsRide: null })).status, 400);
    assert.equal((await submit(url, { ...attending, hasTransportation: 'yes' })).status, 400);
    assert.equal((await submit(url, attending)).status, 201);
    assert.equal((await submit(url, { ...attending, needsRide: 'no' })).status, 409);
    assert.equal((await submit(url, attending)).status, 200);
    assert.equal((await submit(url, { ...attending, party: [{ name: 'Test Guest', meal: 'New York Strip' }, attending.party[1]] })).status, 409);
    assert.equal((await submit(url, declined)).status, 201);
    for (const invalid of [
      { ...attending, id: randomUUID(), guests: 0 }, { ...attending, id: randomUUID(), guests: 11 },
      { ...declined, id: randomUUID(), guests: 1 }, { ...attending, id: randomUUID(), name: '  ' },
      { ...attending, id: randomUUID(), message: 'a'.repeat(1001) }, { ...attending, id: 'not-a-uuid' },
      { ...attending, id: randomUUID(), party: [] },
      { ...attending, id: randomUUID(), party: [attending.party[0], { name: 'Guest 2', meal: 'Pizza' }] },
      { ...attending, id: randomUUID(), party: [attending.party[0], { name: '  ', meal: 'New York Strip' }] },
      { ...declined, id: randomUUID(), party: attending.party }
    ]) assert.equal((await submit(url, invalid)).status, 400);
    assert.equal((await fetch(url + '/api/rsvp', { method: 'POST', body: 'bad' })).status, 415);
    assert.equal((await fetch(url + '/api/rsvp', { method: 'POST', headers: {'Content-Type':'application/json'}, body: '{' })).status, 400);
    assert.equal((await submit(url, { ...attending, message: 'a'.repeat(20000) })).status, 413);
    let response = await fetch(url + '/api/rsvps', { headers: auth });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    let { rsvps } = await response.json();
    assert.equal(rsvps.length, 2);
    assert.equal(rsvps.find(row => row.name === attending.name).message, attending.message);
    await close(instance.server);
    instance = await start(dbPath);
    ({ rsvps } = await (await fetch(instance.url + '/api/rsvps', { headers: auth })).json());
    assert.equal(rsvps.length, 2);
    assert.equal(rsvps.reduce((total, row) => total + row.guests, 0), 2);
    assert.equal(rsvps.find(row => row.name === attending.name).hasTransportation, 'no');
    assert.equal(rsvps.find(row => row.name === attending.name).needsRide, 'yes');
    assert.deepEqual(rsvps.find(row => row.name === attending.name).party, attending.party);
    assert.deepEqual(rsvps.find(row => row.name === declined.name).party, []);
  } finally { await close(instance.server); rmSync(dir, { recursive: true, force: true }); }
});
test('admin password is mandatory', () => {
  assert.throws(() => createServer({ password: 'short' }), /RSVP_ADMIN_PASSWORD/);
});

test('older database records survive meal collection upgrade', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wedding-legacy-'));
  const dbPath = join(dir, 'rsvps.sqlite');
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec("CREATE TABLE rsvps (id TEXT PRIMARY KEY, name TEXT, attending TEXT, guests INTEGER, message TEXT, created_at TEXT); INSERT INTO rsvps VALUES ('old', 'Old Guest', 'yes', 2, '', '2026-12-14T00:00:00Z')");
  db.close();
  const instance = await start(dbPath);
  try {
    const { rsvps } = await (await fetch(instance.url + '/api/rsvps', { headers: auth })).json();
    assert.equal(rsvps.length, 1);
    assert.equal(rsvps[0].hasTransportation, null);
    assert.equal(rsvps[0].needsRide, null);
    assert.equal(rsvps[0].party, null);
    assert.equal(rsvps[0].guests, 2);
  } finally { await close(instance.server); rmSync(dir, { recursive: true, force: true }); }
});
