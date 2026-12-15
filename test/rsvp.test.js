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
    const attending = { id: randomUUID(), name: 'Test Guest', attending: 'yes', guests: 2, message: '<script>test</script>' };
    const declined = { id: randomUUID(), name: 'Declined Guest', attending: 'no', guests: 0, message: '' };
    assert.equal((await fetch(url + '/')).status, 200);
    assert.equal((await fetch(url + '/script.js')).status, 200);
    assert.equal((await fetch(url + '/health')).status, 200);
    for (const path of ['/api/rsvps', '/rsvpinfo', '/rsvpinfo/', '/rsvpinfo/index.html', '/rsvpinfo/dashboard.js', '/rsvpinfo/dashboard.css']) {
      assert.equal((await fetch(url + path)).status, 401);
      assert.equal((await fetch(url + path, { headers: auth })).status, 200);
    }
    assert.equal((await fetch(url + '/api/rsvps', { headers: { Authorization: 'Basic ' + Buffer.from('admin:wrong').toString('base64') } })).status, 401);
    assert.equal((await fetch(url + '/data/rsvps.sqlite')).status, 404);
    assert.equal((await fetch(url + '/server.js')).status, 404);
    assert.equal((await submit(url, attending)).status, 201);
    assert.equal((await submit(url, attending)).status, 200);
    assert.equal((await submit(url, { ...attending, guests: 3 })).status, 409);
    assert.equal((await submit(url, declined)).status, 201);
    for (const invalid of [
      { ...attending, id: randomUUID(), guests: 0 }, { ...attending, id: randomUUID(), guests: 11 },
      { ...declined, id: randomUUID(), guests: 1 }, { ...attending, id: randomUUID(), name: '  ' },
      { ...attending, id: randomUUID(), message: 'a'.repeat(1001) }, { ...attending, id: 'not-a-uuid' }
    ]) assert.equal((await submit(url, invalid)).status, 400);
    assert.equal((await fetch(url + '/api/rsvp', { method: 'POST', body: 'bad' })).status, 415);
    assert.equal((await fetch(url + '/api/rsvp', { method: 'POST', headers: {'Content-Type':'application/json'}, body: '{' })).status, 400);
    assert.equal((await submit(url, { ...attending, message: 'a'.repeat(9000) })).status, 413);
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
  } finally { await close(instance.server); rmSync(dir, { recursive: true, force: true }); }
});
test('admin password is mandatory', () => {
  assert.throws(() => createServer({ password: 'short' }), /RSVP_ADMIN_PASSWORD/);
});
