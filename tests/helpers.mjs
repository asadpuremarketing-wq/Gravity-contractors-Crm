// Shared test helpers: start an isolated copy of the CRM on a throwaway database, and a cookie-aware API client.
// TEST_TARGET=worker runs the Cloudflare version (worker.js + D1) in Cloudflare's local simulator instead of Node.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const TARGET = ['worker', 'vercel'].includes(process.env.TEST_TARGET) ? process.env.TEST_TARGET : 'node';
const WRANGLER = join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const dayOffset = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return ymd(d); };
export const TODAY = dayOffset(0);

/** Load a SQL file into a worker test database (the D1 equivalent of a restore). */
export function d1Execute(persistDir, sqlFile) {
  execFileSync(process.execPath, [WRANGLER, 'd1', 'execute', 'gravity-crm', '--local', '--persist-to', persistDir, '--file', sqlFile, '--yes'],
    { cwd: ROOT, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, stdio: 'pipe' });
}

export async function startServer(extraEnv = {}) {
  const dir = extraEnv.PERSIST_DIR || mkdtempSync(join(tmpdir(), 'gc-crm-test-'));
  const port = 40000 + Math.floor(Math.random() * 20000);
  const { NODE_ENV, SETUP_CODE, TRUST_PROXY, ...cleanEnv } = process.env;
  let proc;
  if (TARGET === 'worker') {
    if (!existsSync(WRANGLER)) throw new Error('Run npm install first (wrangler is needed for TEST_TARGET=worker)');
    const vars = ['--var', `PRODUCTION:${extraEnv.NODE_ENV === 'production' ? '1' : '0'}`];
    if (extraEnv.SETUP_CODE) vars.push('--var', `SETUP_CODE:${extraEnv.SETUP_CODE}`);
    proc = spawn(process.execPath, [WRANGLER, 'dev', '--local', '--ip', '127.0.0.1', '--port', String(port), '--persist-to', dir, '--show-interactive-dev-session=false', ...vars],
      { cwd: ROOT, env: { ...cleanEnv, WRANGLER_SEND_METRICS: 'false', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  } else if (TARGET === 'vercel') {
    const dbFile = extraEnv.CRM_DB || join(dir, 'test.db');
    proc = spawn(process.execPath, ['--no-warnings', 'tests/vercel-local.mjs'], {
      cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...cleanEnv, PORT: String(port), MAIL_CAPTURE_DIR: join(dir, 'mail'), TURSO_DATABASE_URL: 'file:' + dbFile.replace(/\\/g, '/'), PRODUCTION: extraEnv.NODE_ENV === 'production' ? '1' : '0', ...(extraEnv.SETUP_CODE ? { SETUP_CODE: extraEnv.SETUP_CODE } : {}) }
    });
  } else {
    proc = spawn(process.execPath, ['--no-warnings', 'server.js'], {
      cwd: ROOT, env: { ...cleanEnv, PORT: String(port), CRM_DB: join(dir, 'test.db'), BACKUP_DIR: 'off', MAIL_CAPTURE_DIR: join(dir, 'mail'), ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe']
    });
  }
  let out = '', errOut = '';
  proc.stderr.on('data', d => { errOut += d; });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Server did not start: ' + out + errOut)), TARGET === 'worker' ? 60000 : 10000);
    proc.stdout.on('data', d => { out += d; if (/running at|Ready on/.test(out)) { clearTimeout(t); resolve(); } });
    proc.on('exit', code => reject(new Error(`Server exited (${code}): ${out}${errOut}`)));
  });
  const base = `http://127.0.0.1:${port}`;
  if (TARGET === 'worker') { // wait until the worker answers
    for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { /* starting */ } await new Promise(r => setTimeout(r, 200)); }
  }
  return {
    base, dir, target: TARGET, mailDir: join(dir, 'mail'),
    // the Cloudflare simulator prints routine notices on stderr; only real errors count
    serverErrors: () => TARGET === 'worker' ? (errOut.match(/^.*(✘|\[ERROR\]|Uncaught|Server error).*$/gm) || []).join('\n') : errOut,
    async stop() {
      proc.kill(); await new Promise(r => setTimeout(r, 500));
      if (!extraEnv.PERSIST_DIR) try { rmSync(dir, { recursive: true, force: true }); } catch { /* files may still be closing */ }
    }
  };
}

export function client(base) {
  let cookie = '';
  const call = async (method, path, body) => {
    const r = await fetch(base + '/api' + path, {
      method, headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    const data = await r.json().catch(() => null);
    return { status: r.status, data };
  };
  return {
    get: p => call('GET', p), post: (p, b = {}) => call('POST', p, b), put: (p, b) => call('PUT', p, b), del: p => call('DELETE', p),
    raw: call, get cookie() { return cookie; }
  };
}
