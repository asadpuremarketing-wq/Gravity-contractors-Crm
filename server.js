// Runs the CRM on this computer (or any Node server). The online version runs on Cloudflare via worker.js —
// both use the same core in src/core.js.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { extname, join, normalize, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './src/core.js';
import { openSqlite } from './src/db-sqlite.js';
import { securityHeaders } from './src/security.js';
import { today } from './src/time.js';
import { sendMailNode } from './src/mailer-node.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3000);
// Only this computer can connect unless HOST is set (e.g. HOST=0.0.0.0 on a server behind HTTPS).
const HOST = process.env.HOST || '127.0.0.1';
// Behind a hosting proxy (TRUST_PROXY=1) trust its forwarded client-IP and HTTPS headers.
const TRUST_PROXY = !!process.env.TRUST_PROXY;
export const DB_PATH = resolve(ROOT, process.env.CRM_DB || 'data/gravity.db');

const db = openSqlite(DB_PATH);
const app = createApp({ db, setupCode: process.env.SETUP_CODE || '', production: process.env.NODE_ENV === 'production', sendMail: sendMailNode });

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };

async function readBodyText(req) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 2e6) break; chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const https = TRUST_PROXY && String(req.headers['x-forwarded-proto'] || '').startsWith('https');
  for (const [k, v] of Object.entries(securityHeaders(https))) res.setHeader(k, v);
  try {
    if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') {
      const out = await app.handle({
        method: req.method, url, https,
        headers: { get: n => req.headers[n.toLowerCase()] },
        ip: (TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress,
        text: () => readBodyText(req)
      });
      if (out.cookies.length) res.setHeader('Set-Cookie', out.cookies);
      res.writeHead(out.status, out.headers);
      return res.end(out.body);
    }
    // web pages & files; anything unknown gets the app shell (e.g. client quote links /q/...)
    const p = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    if (p.includes('..')) { res.writeHead(400); return res.end('Bad path'); }
    let file = join(PUBLIC, p || 'index.html'), content;
    try { content = await readFile(file); } catch { file = join(PUBLIC, 'index.html'); content = await readFile(file); }
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(content);
  } catch (e) {
    console.error(e);
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Server error' }));
  }
});

// ---------- automatic daily backups (this computer only; online, Cloudflare keeps 30 days of history) ----------
// A consistent snapshot of the whole database, kept for 30 days. Default location is OneDrive so a copy lives
// off this computer. Set BACKUP_DIR to change it, or BACKUP_DIR=off to disable.
const BACKUP_DIR = process.env.BACKUP_DIR ?? (process.env.OneDrive ? join(process.env.OneDrive, 'Gravity CRM Backups') : join(dirname(DB_PATH), 'backups'));
function runBackup() {
  if (!BACKUP_DIR || BACKUP_DIR === 'off') return;
  try {
    mkdirSync(BACKUP_DIR, { recursive: true });
    const name = `gravity-${today()}.db`;
    const files = readdirSync(BACKUP_DIR).filter(f => /^gravity-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
    if (files.includes(name)) return;
    db.raw.exec(`VACUUM INTO '${join(BACKUP_DIR, name).replace(/'/g, "''")}'`);
    for (const old of files.concat(name).slice(0, -30)) unlinkSync(join(BACKUP_DIR, old));
    console.log(`Backup saved: ${join(BACKUP_DIR, name)}`);
  } catch (e) { console.error('Backup failed:', e.message); }
}

await app.ready();
server.listen(PORT, HOST, () => {
  console.log(`Gravity Contractors CRM running at http://localhost:${PORT}  (database: ${DB_PATH})`);
  runBackup(); setInterval(runBackup, 60 * 60 * 1000).unref(); // checks hourly, saves once a day
});
