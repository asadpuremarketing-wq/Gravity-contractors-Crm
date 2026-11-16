// Turso database (libSQL — SQLite in the cloud), used by the Vercel version.
// Also opens a local file when given a file: URL, which is how the tests run it.
import { toPositional } from './sql-params.js';

const plain = rs => rs.rows.map(row => Object.fromEntries(rs.columns.map((c, i) => [c, row[i]])));

export async function openLibsql({ url, authToken }) {
  // online: the pure-web client (no native add-ons on Vercel); tests: the full client, which can open a local file
  const { createClient } = url.startsWith('file:') ? await import('@libsql/client') : await import('@libsql/client/web');
  const client = createClient({ url, authToken, intMode: 'number' });
  let fkReady;
  const exec = async (sql, params) => {
    // make sure links between records are enforced on this connection
    fkReady ||= client.execute('PRAGMA foreign_keys = ON').catch(() => {});
    await fkReady;
    const [s, args] = toPositional(sql, params);
    return client.execute({ sql: s, args });
  };
  const db = {
    kind: 'libsql',
    async get(sql, params) { return plain(await exec(sql, params))[0] ?? null; },
    async all(sql, params) { return plain(await exec(sql, params)); },
    async run(sql, params) { const r = await exec(sql, params); return { lastId: Number(r.lastInsertRowid ?? 0), changes: Number(r.rowsAffected) }; },
    async execMany(statements) { await client.batch(statements, 'write'); },
    // steps run in order; each one is individually safe (same as on Cloudflare)
    tx(fn) { return fn(db); }
  };
  return db;
}
