// A local stand-in for Vercel, used by the tests (TEST_TARGET=vercel). It follows vercel.json exactly —
// rewrites, headers, static files from /public — and calls api/index.js the way Vercel does, including
// Vercel's habit of pre-reading the request body into req.body. The database is a local Turso (libSQL) file.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
const PUBLIC = join(ROOT, config.outputDirectory);
const { default: handler } = await import('../api/index.js');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };

const toRegex = src => new RegExp('^' + src.replace(/:(\w+)\*/g, '(?<$1>.*)').replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$');
const rules = config.rewrites.map(r => ({ re: toRegex(r.source), dest: r.destination }));
const staticHeaders = config.headers[0].headers;

async function serveStatic(pathname, res) {
  const p = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  if (p.includes('..')) { res.writeHead(400); return res.end(); }
  for (const h of staticHeaders) res.setHeader(h.key, h.value);
  try {
    const file = join(PUBLIC, p || 'index.html');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('404: NOT_FOUND'); }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  req.headers['x-forwarded-proto'] ||= 'http';
  req.headers['x-real-ip'] ||= req.socket.remoteAddress;
  // static files win first (as on Vercel), then rewrites
  const direct = join(PUBLIC, normalize(decodeURIComponent(url.pathname)));
  const isFile = url.pathname !== '/' && !url.pathname.startsWith('/api') && await readFile(direct).then(() => true, () => false);
  if (isFile) return serveStatic(url.pathname, res);
  for (const { re, dest } of rules) {
    const m = url.pathname.match(re);
    if (!m) continue;
    const target = new URL(dest.replace(/:(\w+)\*?/g, (_, n) => encodeURIComponent(m.groups?.[n] ?? '').replace(/%2F/g, '/')), 'http://localhost');
    for (const [k, v] of url.searchParams) target.searchParams.append(k, v); // Vercel keeps the original query
    if (target.pathname === '/api') {
      // Vercel buffers the body and exposes a parsed req.body
      const chunks = []; for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString('utf8');
      Object.defineProperty(req, 'body', { configurable: true, get() {
        if (!raw) return undefined;
        if (String(req.headers['content-type'] || '').includes('json')) { try { return JSON.parse(raw); } catch { throw new Error('Invalid JSON'); } }
        return raw;
      } });
      req.url = target.pathname + target.search;
      return handler(req, res);
    }
    return serveStatic(target.pathname, res);
  }
  if (url.pathname === '/') return serveStatic('/index.html', res);
  return serveStatic(url.pathname, res);
}).listen(Number(process.env.PORT), '127.0.0.1', () => console.log(`Vercel stand-in running at http://127.0.0.1:${process.env.PORT}`));
