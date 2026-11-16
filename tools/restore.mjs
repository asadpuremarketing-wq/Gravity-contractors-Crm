// Restore a backup file (downloaded from Settings → Backup).
//
//   Into the local database:     node tools/restore.mjs gravity-crm-backup-2026-11-14.json
//   Make a SQL file for online:  node tools/restore.mjs gravity-crm-backup-2026-11-14.json --sql restore.sql
//                                npx wrangler d1 execute gravity-crm --remote --file restore.sql
//
// Restoring REPLACES all customers, leads, jobs, quotes, invoices, payments, expenses, campaigns, settings and users.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BACKUP_TABLES, SCHEMA } from '../src/schema.js';

const [file, flag, out] = process.argv.slice(2);
if (!file) { console.error('Usage: node tools/restore.mjs <backup.json> [--sql out.sql]'); process.exit(1); }
const backup = JSON.parse(readFileSync(file, 'utf8'));
if (backup.app !== 'gravity-contractors-crm' || !backup.tables) { console.error('That is not a Gravity CRM backup file.'); process.exit(1); }

const lit = v => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`;
// rebuild the tables fresh (so a backup from an older version loads into the current structure), then load the rows
const statements = ['DROP TABLE IF EXISTS sessions', 'DROP TABLE IF EXISTS login_failures', ...[...BACKUP_TABLES].reverse().map(t => `DROP TABLE IF EXISTS ${t}`), ...SCHEMA];
for (const t of BACKUP_TABLES) for (const row of backup.tables[t] || []) {
  const cols = Object.keys(row);
  statements.push(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(c => lit(row[c])).join(',')})`);
}

if (flag === '--sql') {
  writeFileSync(out || 'restore.sql', statements.map(s => s + ';').join('\n') + '\n');
  console.log(`Wrote ${statements.length} statements to ${out || 'restore.sql'}`);
} else {
  const { openSqlite } = await import('../src/db-sqlite.js');
  const path = resolve(dirname(fileURLToPath(import.meta.url)), '..', process.env.CRM_DB || 'data/gravity.db');
  const db = openSqlite(path).raw;
  db.exec('PRAGMA foreign_keys = OFF; BEGIN');
  try { for (const s of statements) db.exec(s); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } finally { db.exec('PRAGMA foreign_keys = ON'); }
  const counts = BACKUP_TABLES.map(t => `${t}: ${(backup.tables[t] || []).length}`).join(', ');
  console.log(`Restored into ${path} — ${counts}`);
}
