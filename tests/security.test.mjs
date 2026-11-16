// Security checks for running the CRM on the public internet.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, d1Execute } from './helpers.mjs';

const servers = [];
after(async () => { for (const s of servers) await s.stop(); });
const boot = async env => { const s = await startServer(env); servers.push(s); return s; };

test('online without a setup code, nobody can create the admin account', async () => {
  const s = await boot({ NODE_ENV: 'production' });
  const c = client(s.base);
  assert.equal((await c.get('/auth/status')).data.setupLocked, true);
  assert.equal((await c.post('/auth/setup', { name: 'Intruder', email: 'bad@x.test', password: 'password123' })).status, 403);
});

test('setup code required; secure cookie and HTTPS headers behind the hosting proxy', async () => {
  const s = await boot({ NODE_ENV: 'production', SETUP_CODE: 'blue-roof-7731', TRUST_PROXY: '1' });
  const c = client(s.base);
  assert.equal((await c.get('/auth/status')).data.setupCodeRequired, true);
  assert.equal((await c.post('/auth/setup', { setup_code: 'guess', name: 'X', email: 'x@x.test', password: 'password123' })).status, 403, 'wrong code rejected');
  const r = await fetch(s.base + '/api/auth/setup', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' },
    body: JSON.stringify({ setup_code: 'blue-roof-7731', name: 'Owner', email: 'owner@gravity.test', password: 'correct-horse-1' }) });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Lax/);
  if (s.target !== 'worker') { // on Cloudflare these come from the real https:// address (the local simulator is plain http)
    assert.match(cookie, /Secure/);
    assert.match(r.headers.get('strict-transport-security') || '', /max-age=/);
  }
  assert.equal((await c.post('/auth/setup', { setup_code: 'blue-roof-7731', name: 'Y', email: 'y@x.test', password: 'password123' })).status, 403, 'only once');
});

test('security headers on every page and API response', async () => {
  const s = await boot();
  for (const p of ['/', '/api/auth/status', '/q/some-token', '/app.js']) {
    const r = await fetch(s.base + p);
    assert.match(r.headers.get('content-security-policy') || '', /script-src 'self'/, p);
    assert.equal(r.headers.get('x-frame-options'), 'DENY', p);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', p);
    assert.equal(r.headers.get('referrer-policy'), 'same-origin', p);
  }
  const js = await (await fetch(s.base + '/app.js')).text();
  assert.ok(!/\sonclick=/.test(js), 'no inline handlers (they would be blocked by the security policy)');
  assert.equal(await (await fetch(s.base + '/healthz')).text(), 'ok');
});

test('password guessing is locked out', async () => {
  const s = await boot();
  const admin = client(s.base);
  await admin.post('/auth/setup', { name: 'Owner', email: 'owner@gravity.test', password: 'correct-horse-1' });
  await admin.post('/users', { name: 'Crew', email: 'crew@gravity.test', password: 'crewpass123' });
  const attacker = client(s.base);
  for (let i = 0; i < 8; i++) assert.equal((await attacker.post('/auth/login', { email: 'owner@gravity.test', password: 'guess' + i })).status, 401);
  assert.equal((await attacker.post('/auth/login', { email: 'owner@gravity.test', password: 'guess-9' })).status, 429, 'locked after 8 wrong tries');
  assert.equal((await attacker.post('/auth/login', { email: 'owner@gravity.test', password: 'correct-horse-1' })).status, 429, 'even the right password waits out the lock');
  assert.equal((await client(s.base).post('/auth/login', { email: 'crew@gravity.test', password: 'crewpass123' })).status, 200, 'other accounts unaffected');
  assert.equal((await admin.get('/customers')).status, 200, 'already signed-in sessions keep working');
  const flood = client(s.base);
  let last;
  for (let i = 0; i < 30; i++) last = (await flood.post('/auth/login', { email: `nobody${i}@x.test`, password: 'x' })).status;
  assert.equal(last, 429, 'one connection spraying many emails is also stopped');
});

test('admin resets passwords and roles; password changes sign out other devices', async () => {
  const s = await boot();
  const admin = client(s.base), crew = client(s.base), crewPhone = client(s.base);
  await admin.post('/auth/setup', { name: 'Owner', email: 'owner@gravity.test', password: 'correct-horse-1' });
  const crewId = (await admin.post('/users', { name: 'Crew', email: 'crew@gravity.test', password: 'crewpass123' })).data.id;
  await crew.post('/auth/login', { email: 'crew@gravity.test', password: 'crewpass123' });
  await crewPhone.post('/auth/login', { email: 'crew@gravity.test', password: 'crewpass123' });

  assert.equal((await crew.put(`/users/${crewId}`, { role: 'admin' })).status, 403, 'staff cannot promote themselves');
  assert.equal((await crew.get('/backup')).status, 403, 'staff cannot download the database');

  await crew.put('/users/me', { password: 'brand-new-pass-2' });
  assert.equal((await crew.get('/customers')).status, 200, 'device that changed the password stays signed in');
  assert.equal((await crewPhone.get('/customers')).status, 401, 'other devices are signed out');

  assert.equal((await admin.put(`/users/${crewId}`, { password: 'reset-by-admin-3' })).status, 200);
  assert.equal((await crew.get('/customers')).status, 401, 'reset signs the user out everywhere');
  assert.equal((await crew.post('/auth/login', { email: 'crew@gravity.test', password: 'reset-by-admin-3' })).status, 200);

  await admin.put(`/users/${crewId}`, { role: 'admin' });
  assert.equal((await admin.get('/users')).data.find(u => u.id === crewId).role, 'admin');
  const me = (await admin.get('/auth/status')).data.user;
  assert.equal((await admin.put(`/users/${me.id}`, { role: 'staff' })).status, 400, 'admin cannot demote themselves');
});

test('admin downloads a full backup, and it restores into a fresh database', async () => {
  const s = await boot();
  const admin = client(s.base);
  await admin.post('/auth/setup', { name: 'Owner', email: 'owner@gravity.test', password: 'correct-horse-1' });
  const cid = (await admin.post('/customers', { name: "Backup O'Check", city: 'Hamilton' })).data.id;
  await admin.post('/jobs', { customer_id: cid, scheduled_at: '2026-01-05T09:00', quoted_price: 500, notes: 'Line 1\nLine 2 — “quotes”' });
  const qid = (await admin.post('/quotes', { customer_id: cid, items: [{ description: 'Work', qty: 1, unit_price: 100 }] })).data.id;
  await admin.post(`/quotes/${qid}/send`);
  const r = await fetch(s.base + '/api/backup', { headers: { cookie: admin.cookie } });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="gravity-crm-backup-\d{4}-\d{2}-\d{2}\.json"/);
  const backup = await r.json();
  assert.equal(backup.app, 'gravity-contractors-crm');
  assert.equal(backup.tables.customers[0].name, "Backup O'Check");
  assert.equal(backup.tables.users.length, 1);
  assert.equal((await fetch(s.base + '/api/backup')).status, 401, 'not without signing in');

  // restore into a brand-new database and check everything came back, including logins
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const dir = mkdtempSync(join(tmpdir(), 'gc-restore-'));
  writeFileSync(join(dir, 'b.json'), JSON.stringify(backup));
  execFileSync(process.execPath, ['--no-warnings', 'tools/restore.mjs', join(dir, 'b.json'), '--sql', join(dir, 'restore.sql')]);
  let s2;
  if (s.target === 'worker') { // the online way: load the SQL into D1 with wrangler
    d1Execute(join(dir, 'd1'), join(dir, 'restore.sql'));
    s2 = await boot({ PERSIST_DIR: join(dir, 'd1') });
  } else {
    execFileSync(process.execPath, ['--no-warnings', 'tools/restore.mjs', join(dir, 'b.json')], { env: { ...process.env, CRM_DB: join(dir, 'restored.db') } });
    s2 = await boot({ CRM_DB: join(dir, 'restored.db') });
  }
  const c2 = client(s2.base);
  assert.equal((await c2.post('/auth/login', { email: 'owner@gravity.test', password: 'correct-horse-1' })).status, 200, 'restored login works');
  const jobs = (await c2.get('/jobs')).data;
  assert.equal(jobs[0].customer_name, "Backup O'Check");
  assert.equal(jobs[0].notes, 'Line 1\nLine 2 — “quotes”', 'text with quotes and line breaks survives');
  const q = (await c2.get(`/quotes/${qid}`)).data;
  assert.equal(q.total, 113);
  assert.equal((await c2.get(`/public/quotes/${q.token}`)).status, 200, 'client quote links still work after a restore');
});

test('client quote replies are rate-limited', async () => {
  const s = await boot();
  const admin = client(s.base), visitor = client(s.base);
  await admin.post('/auth/setup', { name: 'Owner', email: 'owner@gravity.test', password: 'correct-horse-1' });
  const qid = (await admin.post('/quotes', { client_name: 'Client', items: [{ description: 'Work', qty: 1, unit_price: 100 }] })).data.id;
  const { token } = (await admin.post(`/quotes/${qid}/send`)).data;
  let last;
  for (let i = 0; i < 22; i++) last = (await visitor.post(`/public/quotes/${token}/respond`, { action: 'accept', name: '' })).status;
  assert.equal(last, 429);
});
