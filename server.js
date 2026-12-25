'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createHash, timingSafeEqual } = require('node:crypto');
const { openStorage } = require('./storage');

const root = __dirname;
const { meals } = require('./menu.json');
const mealChoices = new Set(meals);
const assetTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' , '.png': 'image/png'};
const publicFiles = new Map([
  ['/', 'main.html'], ['/main.html', 'main.html'], ['/styles.css', 'styles.css'],
  ['/script.js', 'script.js'],
  ...['B.png', 'LocationPhotoWedding.jpg', 'hotel1.jpg', 'hotel2.jpeg', 'hotel3.jpeg'].map(name => ['/images/' + name, 'images/' + name])
]);

async function createServer({
  dbPath = process.env.DB_PATH || path.join(root, 'data', 'rsvps.sqlite'),
  databaseUrl = process.env.DATABASE_URL,
  requireCloudDatabase = process.env.RENDER === 'true' || process.env.REQUIRE_CLOUD_DATABASE === 'true',
  password = process.env.RSVP_ADMIN_PASSWORD,
  username = process.env.RSVP_ADMIN_USER || 'admin',
  storage
} = {}) {
  if (!password || password.length < 16) throw new Error('Set RSVP_ADMIN_PASSWORD to a strong password of at least 16 characters.');
  const db = storage || await openStorage({ dbPath, databaseUrl, requireCloudDatabase });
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
        if (url.pathname === '/api/rsvps') return json(res, 200, { meals, rsvps: (await db.list()).map(row => ({ ...row, party: row.party === null ? null : JSON.parse(row.party) })) });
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
        const existing = await db.get(id);
        if (existing) {
          if (existing.name !== name || existing.attending !== attending || existing.guests !== guests || existing.message !== message || existing.party !== partyJSON) {
            return json(res, 409, { error: 'This submission ID is already used.' });
          }
          return json(res, 200, { ok: true });
        }
        if (party.some(member => !mealChoices.has(member.meal))) {
          return json(res, 400, { error: 'Select an available meal for every attending guest.' });
        }
        const created = await db.insert({ id, name, attending, guests, message, party: partyJSON });
        if (!created) {
          // A simultaneous request may have submitted this ID while the database was being queried.
          const saved = await db.get(id);
          if (!saved || saved.name !== name || saved.attending !== attending || saved.guests !== guests || saved.message !== message || saved.party !== partyJSON) {
            return json(res, 409, { error: 'This submission ID is already used.' });
          }
        }
        return json(res, created ? 201 : 200, { ok: true });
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
  createServer().then(server => {
    const port = Number(process.env.PORT || 3000);
    server.listen(port, '0.0.0.0', () => console.log('Wedding site listening on port ' + port + (process.env.DATABASE_URL ? ' (PostgreSQL)' : ' (SQLite)')));
    for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => process.exit(0)));
  }).catch(() => {
    // A provider error can include the secret connection string, so do not log raw errors.
    console.error('Could not start the wedding site. Check DATABASE_URL, database connectivity and RSVP_ADMIN_PASSWORD (at least 16 characters).');
    process.exitCode = 1;
  });
}
module.exports = { createServer };
