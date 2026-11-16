// Cloudflare D1 database (SQLite in Cloudflare's cloud).
import { toPositional } from './sql-params.js';

export function openD1(binding) {
  const prep = (sql, params) => { const [s, v] = toPositional(sql, params); return binding.prepare(s).bind(...v); };
  const db = {
    kind: 'd1',
    async get(sql, params) { return (await prep(sql, params).first()) ?? null; },
    async all(sql, params) { return (await prep(sql, params).all()).results; },
    async run(sql, params) { const r = await prep(sql, params).run(); return { lastId: Number(r.meta?.last_row_id), changes: Number(r.meta?.changes) }; },
    async execMany(statements) { await binding.batch(statements.map(s => binding.prepare(s))); },
    // D1 has no multi-step transactions; steps run in order (each one is individually safe).
    tx(fn) { return fn(db); }
  };
  return db;
}
