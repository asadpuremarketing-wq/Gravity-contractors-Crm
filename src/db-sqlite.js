// Local database: a SQLite file on this computer (Node's built-in SQLite).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const clean = v => v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v;
const bind = params => params == null ? [] : Array.isArray(params) ? params.map(clean)
  : [Object.fromEntries(Object.entries(params).map(([k, v]) => [k, clean(v)]))];

export function openSqlite(path) {
  mkdirSync(dirname(path), { recursive: true });
  const raw = new DatabaseSync(path);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  let chain = Promise.resolve(); // one transaction at a time on the single connection
  const db = {
    kind: 'sqlite', raw,
    async get(sql, params) { return raw.prepare(sql).get(...bind(params)) ?? null; },
    async all(sql, params) { return raw.prepare(sql).all(...bind(params)); },
    async run(sql, params) { const r = raw.prepare(sql).run(...bind(params)); return { lastId: Number(r.lastInsertRowid), changes: Number(r.changes) }; },
    async execMany(statements) { for (const s of statements) raw.exec(s); },
    tx(fn) {
      const p = chain.then(async () => {
        raw.exec('BEGIN');
        try { const out = await fn(db); raw.exec('COMMIT'); return out; }
        catch (e) { raw.exec('ROLLBACK'); throw e; }
      });
      chain = p.catch(() => {});
      return p;
    }
  };
  return db;
}
