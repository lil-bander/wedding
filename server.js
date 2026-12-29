'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createHash, timingSafeEqual } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const root = __dirname;
const { meals } = require('./menu.json');
const mealChoices = new Set(meals);
const assetTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' , '.png': 'image/png'};
const publicFiles = new Map([
  ['/', 'main.html'], ['/main.html', 'main.html'], ['/styles.css', 'styles.css'],
  ['/script.js', 'script.js'],
  ...['B.png', 'LocationPhotoWedding.jpg', 'hotel1.jpg', 'hotel2.jpeg', 'hotel3.jpeg'].map(name => ['/images/' + name, 'images/' + name])
]);

function createServer({ dbPath = process.env.DB_PATH || path.join(root, 'data', 'rsvps.sqlite'), password = process.env.RSVP_ADMIN_PASSWORD, username = process.env.RSVP_ADMIN_USER || 'admin' } = {}) {
  if (!password || password.length < 16) throw new Error('Set RSVP_ADMIN_PASSWORD to a strong password of at least 16 characters.');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS rsvps (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, attending TEXT NOT NULL CHECK(attending IN ('yes','no')),
      guests INTEGER NOT NULL CHECK(guests BETWEEN 0 AND 10), message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`);
  // Keep earlier RSVP records; a null party indicates an RSVP predating meal collection.
  if (!db.prepare('PRAGMA table_info(rsvps)').all().some(column => column.name === 'party')) {
    db.exec('ALTER TABLE rsvps ADD COLUMN party TEXT');
  }
  const columns = db.prepare('PRAGMA table_info(rsvps)').all();
  for (const field of ['hasTransportation', 'needsRide']) {
    if (!columns.some(column => column.name === field)) {
      db.exec(`ALTER TABLE rsvps ADD COLUMN ${field} TEXT CHECK (${field} IN ('yes', 'no'))`);
    }
  }
  const insert = db.prepare('INSERT INTO rsvps (id, name, attending, guests, message, party, hasTransportation, needsRide) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING');
  const get = db.prepare('SELECT name, attending, guests, message, party, hasTransportation, needsRide FROM rsvps WHERE id = ?');
  const list = db.prepare('SELECT name, attending, guests, message, party, hasTransportation, needsRide, created_at FROM rsvps ORDER BY created_at DESC, id DESC');
  const expires = new Map();
  const expected = createHash('sha256').update(username + ':' + password).digest();
  function authorized(req, res) {
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Basic ')) {
      const actual = createHash('sha256').update(Buffer.from(auth.slice(6), 'base64')).digest();
      if (timingSafeEqual(actual, expected)) return true;
    }
    res.setHeader('WWW-Authenticate', 'Basic realm="Wedding RSVP", charset="UTF-8"');
    json(res, 401, { error: 'Sign in to view RSVPs.' });
    return false;
  }
  function json(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }
  function serve(res, relativePath, privatePage = false) {
    fs.readFile(path.join(root, relativePath), (err, data) => {
      if (err) return json(res, 404, { error: 'Not found.' });
      res.writeHead(200, { 'Content-Type': assetTypes[path.extname(relativePath)], 'Cache-Control': privatePage ? 'no-store' : 'no-cache' });
      res.end(data);
    });
  }
  function limit(req) {
    const now = Date.now();
    for (const [key, val] of expires) if (val.until <= now) expires.delete(key);
    const key = req.socket.remoteAddress || 'unknown';
    let entry = expires.get(key);
    if (!entry) { entry = { count: 0, until: now + 60000 }; expires.set(key, entry); }
    return ++entry.count <= 60;
  }
  function readJSON(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      let oversized = false;
      req.on('data', chunk => {
        if (oversized) return;
        size += chunk.length;
        if (size > 16384) {
          oversized = true;
          const err = new Error('Request too large.'); err.status = 413; reject(err);
        } else chunks.push(chunk);
      });
      req.on('end', () => {
        if (oversized) return;
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { const err = new Error('Invalid JSON.'); err.status = 400; reject(err); }
      });
      req.on('error', reject);
      req.on('aborted', () => reject(new Error('Request aborted.')));
    });
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/api/menu') return json(res, 200, { meals });
      if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true });
      if (['/rsvpinfo', '/rsvpinfo/', '/rsvpinfo/index.html', '/rsvpinfo/dashboard.js', '/rsvpinfo/dashboard.css', '/api/rsvps'].includes(url.pathname)) {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        if (!authorized(req, res)) return;
        if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed.' });
        if (url.pathname === '/api/rsvps') return json(res, 200, { meals, rsvps: list.all().map(row => ({ ...row, party: row.party === null ? null : JSON.parse(row.party) })) });
        return serve(res, url.pathname.endsWith('.js') ? 'rsvpinfo/dashboard.js' : url.pathname.endsWith('.css') ? 'rsvpinfo/dashboard.css' : 'rsvpinfo/index.html', true);
      }
      if (url.pathname === '/api/rsvp') {
        if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed.' });
        if (!limit(req)) return json(res, 429, { error: 'Too many attempts. Please try again in a minute.' });
        if (String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json') return json(res, 415, { error: 'Expected JSON.' });
        const body = await readJSON(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) return json(res, 400, { error: 'Invalid RSVP.' });
        const { id, attending, guests } = body;
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const message = typeof body.message === 'string' ? body.message.trim() : null;
        if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ||
            !name || name.length > 120 || message === null || message.length > 1000 ||
            !['yes', 'no'].includes(attending) || !Number.isInteger(guests) ||
            (attending === 'yes' ? guests < 1 || guests > 10 : guests !== 0)) {
          return json(res, 400, { error: 'Check your name, attendance, guest count and message.' });
        }
        if (!Array.isArray(body.party) || body.party.length !== guests) {
          return json(res, 400, { error: 'Provide a name and meal choice for each attending guest.' });
        }
        const { hasTransportation = null, needsRide = null } = body;
        // Older clients omit both fields; preserve those responses as uncollected.
        if ('hasTransportation' in body || 'needsRide' in body) {
          const yesOrNo = value => value === 'yes' || value === 'no';
          const validVehicle = attending === 'yes' ? yesOrNo(hasTransportation) : hasTransportation === null;
          const validShuttle = hasTransportation === 'no' ? yesOrNo(needsRide) : needsRide === null;
          if (!validVehicle || !validShuttle) return json(res, 400, { error: 'Check your transportation and shuttle answers.' });
        }
        const party = [];
        for (const member of body.party) {
          const guestName = typeof member?.name === 'string' ? member.name.trim() : '';
          const meal = member?.meal;
          if (!guestName || guestName.length > 120 || typeof meal !== 'string') {
            return json(res, 400, { error: 'Provide a name and meal choice for each attending guest.' });
          }
          party.push({ name: guestName, meal });
        }
        if (attending === 'yes' && party[0].name !== name) {
          return json(res, 400, { error: 'The first guest must match the name of the person responding.' });
        }
        const partyJSON = JSON.stringify(party);
        const existing = get.get(id);
        if (existing) {
          if (existing.name !== name || existing.attending !== attending || existing.guests !== guests || existing.message !== message || existing.party !== partyJSON ||
              existing.hasTransportation !== hasTransportation || existing.needsRide !== needsRide) {
            return json(res, 409, { error: 'This submission ID is already used.' });
          }
          return json(res, 200, { ok: true });
        }
        if (party.some(member => !mealChoices.has(member.meal))) {
          return json(res, 400, { error: 'Select an available meal for every attending guest.' });
        }
        insert.run(id, name, attending, guests, message, partyJSON, hasTransportation, needsRide);
        return json(res, 201, { ok: true });
      }
      if (req.method === 'GET' && publicFiles.has(url.pathname)) return serve(res, publicFiles.get(url.pathname));
      return json(res, 404, { error: 'Not found.' });
    } catch (err) {
      if (!res.headersSent && !res.destroyed) json(res, err.status || 500, { error: err.status ? err.message : 'Unable to process this request. Please try again.' });
      if (!err.status) console.error('Request failed:', err.code || err.name);
    }
  });
  server.on('close', () => db.close());
  return server;
}
if (require.main === module) {
  const server = createServer();
  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => console.log('Wedding site listening on port ' + port));
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => process.exit(0)));
}
module.exports = { createServer };
