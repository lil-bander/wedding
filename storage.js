'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function openSqlite(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dbPath);
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS rsvps (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, attending TEXT NOT NULL CHECK(attending IN ('yes','no')),
      guests INTEGER NOT NULL CHECK(guests BETWEEN 0 AND 10), message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`);
  if (!db.prepare('PRAGMA table_info(rsvps)').all().some(column => column.name === 'party')) {
    db.exec('ALTER TABLE rsvps ADD COLUMN party TEXT');
  }
  const insert = db.prepare('INSERT INTO rsvps (id, name, attending, guests, message, party) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING');
  const get = db.prepare('SELECT name, attending, guests, message, party FROM rsvps WHERE id = ?');
  const list = db.prepare('SELECT name, attending, guests, message, party, created_at FROM rsvps ORDER BY created_at DESC, id DESC');
  return {
    mode: 'SQLite',
    get: id => get.get(id),
    insert: row => Boolean(insert.run(row.id, row.name, row.attending, row.guests, row.message, row.party).changes),
    list: () => list.all(),
    close: () => db.close()
  };
}

// The query argument follows the Neon driver's sql.query(text, parameters) API.
// It can also be supplied by a local PostgreSQL engine in integration tests.
async function openPostgres(sql) {
  await sql.query(`CREATE TABLE IF NOT EXISTS rsvps (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    attending TEXT NOT NULL CHECK(attending IN ('yes','no')),
    guests INTEGER NOT NULL CHECK(guests BETWEEN 0 AND 10),
    message TEXT NOT NULL,
    party TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`, []);
  await sql.query('ALTER TABLE rsvps ADD COLUMN IF NOT EXISTS party TEXT', []);
  return {
    mode: 'PostgreSQL',
    async get(id) {
      const rows = await sql.query('SELECT name, attending, guests, message, party FROM rsvps WHERE id = $1', [id]);
      return rows[0];
    },
    async insert(row) {
      const rows = await sql.query(
        'INSERT INTO rsvps (id, name, attending, guests, message, party) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING RETURNING id',
        [row.id, row.name, row.attending, row.guests, row.message, row.party]
      );
      return rows.length === 1;
    },
    list: () => sql.query('SELECT name, attending, guests, message, party, created_at FROM rsvps ORDER BY created_at DESC, id DESC', []),
    close: () => {} // Neon HTTP driver has no persistent connections to close.
  };
}

async function openStorage({ dbPath, databaseUrl, requireCloudDatabase = false }) {
  if (!databaseUrl) {
    if (requireCloudDatabase) throw new Error('DATABASE_URL is required on Render; refusing to use temporary SQLite storage.');
    return openSqlite(dbPath);
  }
  const { neon } = require('@neondatabase/serverless');
  const sql = neon(databaseUrl);
  return openPostgres(sql);
}

module.exports = { openStorage, openPostgres };
