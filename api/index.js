// Vercel entry point: every /api/* request (and /healthz) comes here — see the rewrites in vercel.json.
// Web pages and files are served by Vercel straight from /public. The database is Turso.
// The same core (src/core.js) also powers the local and Cloudflare versions.
import { createApp } from '../src/core.js';
import { openLibsql } from '../src/db-libsql.js';
import { securityHeaders } from '../src/security.js';
import { sendMailNode } from '../src/mailer-node.js';

let appPromise; // created once per Vercel server instance, reused across requests
function getApp() {
  return appPromise ||= (async () => {
    const url = process.env.TURSO_DATABASE_URL || process.env.LIBSQL_URL || process.env.DATABASE_URL;
    if (!url) throw new Error('Database not connected: set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Vercel');
    const db = await openLibsql({ url, authToken: process.env.TURSO_AUTH_TOKEN || process.env.LIBSQL_AUTH_TOKEN });
    return createApp({ db, setupCode: process.env.SETUP_CODE || '', production: process.env.PRODUCTION !== '0', sendMail: sendMailNode });
  })().catch(e => { appPromise = null; throw e; });
}

// Vercel may already have read and parsed the request body; otherwise read the raw stream.
async function bodyText(req) {
  let pre;
  try { pre = req.body; } catch { return '{invalid json'; } // Vercel's parser rejected it — let the core answer 400
  if (pre !== undefined && pre !== null && pre !== '') {
    if (typeof pre === 'string') return pre;
    if (Buffer.isBuffer(pre)) return pre.toString('utf8');
    return JSON.stringify(pre);
  }
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 2e6) break; chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}

export default async function handler(req, res) {
  const https = String(req.headers['x-forwarded-proto'] || 'https').startsWith('https');
  for (const [k, v] of Object.entries(securityHeaders(https))) res.setHeader(k, v);
  const url = new URL(req.url, `https://${req.headers.host || 'localhost'}`);
  // vercel.json sends /api/<path> here as /api?__path=<path>
  if (url.searchParams.has('__path')) {
    const p = url.searchParams.get('__path');
    url.searchParams.delete('__path');
    url.pathname = p === '__healthz' ? '/healthz' : '/api/' + p;
  }
  try {
    const app = await getApp();
    const out = await app.handle({
      method: req.method, url, https,
      headers: { get: n => req.headers[n.toLowerCase()] },
      ip: String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '?',
      text: () => bodyText(req)
    });
    if (out.cookies.length) res.setHeader('Set-Cookie', out.cookies);
    res.writeHead(out.status, out.headers);
    res.end(out.body);
  } catch (e) {
    console.error(e);
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Server error' }));
  }
}
