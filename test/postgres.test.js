const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { openPostgres } = require('../storage');
const { createServer } = require('../server');

const password = 'test-only-long-password';
const auth = { Authorization: 'Basic ' + Buffer.from('admin:' + password).toString('base64') };

async function start(dbPath) {
  const engine = new PGlite(dbPath);
  await engine.waitReady;
  const storage = await openPostgres({
    query: async (text, params) => (await engine.query(text, params)).rows
  });
  const server = await createServer({ storage, password, username: 'admin' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { engine, server, url: 'http://127.0.0.1:' + server.address().port };
}
async function close(instance) {
  await new Promise(resolve => instance.server.close(resolve));
  await instance.engine.close();
}
async function submit(url, data) {
  return fetch(url + '/api/rsvp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
}

test('PostgreSQL: guest meals, simultaneous retries, dashboard auth, and restart persistence', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wedding-postgres-'));
  const dbPath = join(dir, 'pg');
  let instance;
  try {
    instance = await start(dbPath);
    const { url } = instance;
    const accepted = {
      id: randomUUID(), name: "O'Connor", attending: 'yes', guests: 2,
      message: 'Dinner note', party: [{ name: "O'Connor", meal: 'Chicken Cordon Blu' }, { name: 'Second Guest', meal: 'New York Strip' }]
    };
    const declined = { id: randomUUID(), name: 'Declined Guest', attending: 'no', guests: 0, message: '', party: [] };
    const responses = await Promise.all([submit(url, accepted), submit(url, accepted)]);
    assert.deepEqual(responses.map(response => response.status).sort(), [200, 201]);
    assert.equal((await submit(url, { ...accepted, message: 'different' })).status, 409);
    assert.equal((await submit(url, { ...accepted, id: randomUUID(), party: [] })).status, 400);
    assert.equal((await submit(url, declined)).status, 201);
    assert.equal((await fetch(url + '/api/rsvps')).status, 401);
    let result = await (await fetch(url + '/api/rsvps', { headers: auth })).json();
    assert.equal(result.rsvps.length, 2);
    assert.deepEqual(result.rsvps.find(row => row.name === accepted.name).party, accepted.party);
    assert.equal(result.rsvps.reduce((total, row) => total + row.guests, 0), 2);
    await close(instance);
    instance = null;
    instance = await start(dbPath);
    result = await (await fetch(instance.url + '/api/rsvps', { headers: auth })).json();
    assert.equal(result.rsvps.length, 2);
    assert.deepEqual(result.rsvps.find(row => row.name === declined.name).party, []);
    assert.deepEqual(result.rsvps.find(row => row.name === accepted.name).party, accepted.party);
  } finally {
    if (instance) await close(instance);
    rmSync(dir, { recursive: true, force: true });
  }
});
