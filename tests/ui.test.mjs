// Browser test: drives the real screens in headless Chrome — typing into forms and clicking buttons — the way
// a person would. Uses a throwaway database. Skipped automatically if Chrome isn't installed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer, TODAY, dayOffset } from './helpers.mjs';

const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => p && existsSync(p));
const sleep = ms => new Promise(r => setTimeout(r, ms));

// In-page helpers available to every step
const H = `const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const fill=(s,v)=>{const e=typeof s==='string'?$(s):s; if(!e) throw new Error('missing field '+s); e.value=v; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));};
const click=s=>{const e=typeof s==='string'?$(s):s; if(!e) throw new Error('missing button '+s); e.click();};
const text=s=>($(s)||{}).textContent||'';`;

let srv, chrome, ws, profile, msgId = 0;
const pending = {}, jsErrors = [];
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++msgId; pending[id] = m => m.error ? reject(new Error(m.error.message)) : resolve(m.result); ws.send(JSON.stringify({ id, method, params }));
});
async function run(code) {
  const r = await send('Runtime.evaluate', { expression: `(async()=>{${H}\n${code}})()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(code, what, ms = 6000) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) { try { last = await run(code); if (last) return last; } catch (e) { last = e.message; } await sleep(120); }
  throw new Error(`Timed out waiting for: ${what} (last: ${last})`);
}
const go = async route => { await send('Page.navigate', { url: srv.base + route }); await sleep(250); await waitFor(`return !text('#main').includes('Loading…') || !!$('.auth, .public')`, 'page load ' + route); };
const viewport = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });

before(async () => {
  srv = await startServer();
  if (!CHROME) return;
  profile = mkdtempSync(join(tmpdir(), 'gc-chrome-'));
  const port = 9300 + Math.floor(Math.random() * 500);
  chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  let targets;
  for (let i = 0; i < 60 && !targets; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { await sleep(200); } }
  ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending[m.id]) { pending[m.id](m); delete pending[m.id]; }
    if (m.method === 'Runtime.exceptionThrown') jsErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  };
  await send('Runtime.enable'); await send('Page.enable');
  await viewport(1440, 900);
});
after(async () => {
  try { ws?.close(); chrome?.kill(); } catch { /* already closed */ }
  await sleep(300);
  if (profile) try { rmSync(profile, { recursive: true, force: true }); } catch { /* chrome may hold files briefly */ }
  await srv.stop();
});

const t = (name, fn) => test(name, { skip: !CHROME && 'Chrome not installed' }, fn);

t('first run: create the admin account through the sign-up screen', async () => {
  await go('/');
  await waitFor(`return text('.auth h2').includes('Create the admin account')`, 'setup screen');
  await run(`fill('[name=name]','Gravity Admin'); fill('[name=email]','admin@gravity.test'); fill('[name=password]','gravity-pass-1'); click('.auth button')`);
  await waitFor(`return !!$('.nav') && text('#main h1').includes('Gravity')`, 'dashboard after sign-up');
});

t('add a customer with the New customer form', async () => {
  await go('/#/customers');
  await run(`click('#cadd')`);
  await waitFor(`return !!$('#f_name')`, 'customer form');
  await run(`fill('#f_name','Asad Saif'); fill('#f_phone','(905) 555-0111'); fill('#f_email','asad@example.com'); fill('#f_address','12 King St E'); fill('#f_city','Hamilton'); click('[data-submit]')`);
  await waitFor(`return location.hash.startsWith('#/customers/') && text('#main h1')==='Asad Saif'`, 'customer page');
});

t('book a job for earlier today — it shows as the Next Job on the dashboard (the reported bug)', async () => {
  await run(`click('#cjob')`);
  await waitFor(`return $('#f_customer_id') && $('#f_customer_id').value!==''`, 'job form with customer pre-selected');
  await run(`fill('#f_service','Renovation'); fill('#f_scheduled_at','${TODAY}T00:05'); fill('#f_quoted_price','2500'); click('[data-submit]')`);
  await waitFor(`return location.hash.startsWith('#/jobs/') && text('#main h1').includes('Asad Saif')`, 'job page');
  assert.match(await run(`return location.hash`), /#\/jobs\/\d+/);
  await go('/#/dashboard');
  const banner = await waitFor(`return text('.next-job')`, 'next job banner');
  assert.ok(banner.includes('Asad Saif'), `Next Job should show the booked job, got: ${banner}`);
  assert.ok(!banner.includes('No upcoming jobs'));
  assert.ok((await run(`return text('.list-rows')`)).includes('Asad Saif'), "listed under Today's jobs");
  assert.ok((await run(`return !!$('.next-job a[href*="google.com/maps"]')`)), 'Get Directions link present');
});

t('complete the job, invoice it, mark sent and record payment', async () => {
  await run(`click($('.next-job a[href^="#/jobs/"]'))`);
  await waitFor(`return !!$('[data-complete]')`, 'job page with Mark completed');
  await run(`click('[data-complete]')`);
  await waitFor(`return !!$('#f_final_price')`, 'complete form');
  await run(`fill('#f_final_price','2600'); click('[data-submit]')`);
  await waitFor(`return text('#main .page-head').includes('Completed')`, 'completed badge');
  await run(`click('#jinv')`);
  await waitFor(`return location.hash.startsWith('#/invoices/') && !!$('.iv')`, 'invoice page');
  const doc = await run(`return text('.iv')`);
  assert.ok(doc.includes('GC-1001') && doc.includes('$2,600.00') && doc.includes('$338.00') && doc.includes('$2,938.00'), 'invoice: $2,600 + 13% HST $338 = $2,938');
  // Click "Mark as sent" and immediately "Record payment" — the refresh from the first click must not close the second form.
  await run(`click('#isent'); click('#ipay')`);
  await sleep(600);
  assert.ok(await run(`return !!$('#f_amount')`), 'payment form stays open after the Mark-as-sent refresh');
  await waitFor(`return $('#f_amount') && $('#f_amount').value==='2938.00'`, 'payment form pre-filled with balance');
  await run(`fill('#f_method','E-transfer'); click('[data-submit]')`);
  await waitFor(`return text('#main .page-head').includes('Paid')`, 'invoice paid');
});

t('lead → quote → client accepts on the public link → job booked', async () => {
  await go('/#/leads');
  await run(`click('#ladd')`);
  await waitFor(`return !!$('#f_name')`, 'lead form');
  await run(`fill('#f_name','Priya Shah'); fill('#f_phone','(905) 555-0133'); fill('#f_email','priya@example.com'); fill('#f_address','77 Main St'); fill('#f_city','Milton'); fill('#f_service','Roofing'); fill('#f_source','Google'); click('[data-submit]')`);
  await waitFor(`return text('#llist').includes('Priya Shah')`, 'lead listed');
  await run(`click($$('#llist tr').find(r=>r.textContent.includes('Priya Shah')).querySelector('[data-quote]'))`);
  await waitFor(`return $('[name=client_name]') && $('[name=client_name]').value==='Priya Shah'`, 'quote editor pre-filled from lead');
  await run(`fill('[name=title]','Full roof replacement'); fill('[name=scope]','Tear-off, new underlayment, shingles, clean-up.'); fill('[name=deposit_percent]','25');
    fill('#qitems [data-k=description]','Roof replacement — 24 squares'); fill('#qitems [data-k=qty]','1'); fill('#qitems [data-k=unit_price]','10000')`);
  assert.ok((await run(`return text('#qtots')`)).includes('$11,300.00'), 'editor shows live total incl. HST');
  await run(`click('[data-save]')`);
  await waitFor(`return location.hash.startsWith('#/quotes/') && !!$('.doc')`, 'quote page');
  const q = await run(`return text('.doc')`);
  assert.ok(q.includes('Q-1001') && q.includes('Priya Shah') && q.includes('$11,300.00') && q.includes('$2,825.00'), 'quote shows total and 25% deposit');
  await run(`click('#qsend')`);
  const link = await waitFor(`return $('#qlink') && $('#qlink').value`, 'client link');
  assert.match(link, /\/q\/[\w-]{20,}$/);

  await send('Page.navigate', { url: link });
  await waitFor(`return !!$('.respond #r_name')`, 'public quote page with accept form');
  assert.ok(!(await run(`return !!$('.nav')`)), 'client sees no staff menu');
  assert.ok((await run(`return text('.doc')`)).includes('$11,300.00'));
  await run(`fill('#r_name','Priya Shah'); fill('#r_note','Please start next week'); click('[data-act=accept]')`);
  await waitFor(`return text('.respond').includes('has been accepted')`, 'accepted confirmation');

  await go('/#/quotes/1');
  await waitFor(`return text('#main').includes('Please start next week') && text('#main .page-head').includes('Accepted')`, 'staff sees acceptance and note');
  await run(`click('#qjob')`);
  await waitFor(`return !!$('#f_scheduled_at')`, 'book job form');
  await run(`fill('#f_scheduled_at','${dayOffset(2)}T08:00'); fill('#f_service','Roofing'); click('[data-submit]')`);
  await waitFor(`return location.hash.startsWith('#/jobs/') && text('#main h1').includes('Priya Shah')`, 'job booked from quote');
  await go('/#/customers');
  await waitFor(`return text('#clist').includes('Priya Shah')`, 'client became a customer');
});

t('log an expense and check the dashboard money for today', async () => {
  await go('/#/expenses');
  await run(`click('#eadd')`);
  await waitFor(`return !!$('#f_amount')`, 'expense form');
  await run(`fill('#f_amount','120'); fill('#f_category','Fuel'); fill('#f_vendor','Esso'); click('[data-submit]')`);
  await waitFor(`return text('#elist').includes('Esso')`, 'expense listed');
  await go('/#/dashboard');
  await waitFor(`return !!$('#periods [data-p=today]')`, 'period pills');
  await run(`click('#periods [data-p=today]')`);
  await waitFor(`return text('#period-body').includes('(Today)')`, 'today figures');
  const body = await run(`return text('#period-body')`);
  for (const v of ['$2,938.00', '$120.00', '$2,818.00']) assert.ok(body.includes(v), `dashboard shows ${v} (collected / expenses / profit)`);
});

t('add a new customer from inside the New invoice form, then invoice them', async () => {
  await go('/#/invoices');
  await run(`click('#iadd')`);
  await waitFor(`return !!$('[data-newcust]')`, 'invoice form with add-customer link');
  await run(`click('[data-newcust]')`);
  await waitFor(`return $$('.modal').length === 2 && !!$$('.modal')[1].querySelector('#f_name')`, 'customer form on top of the invoice');
  await run(`const f=$$('.modal')[1]; fill(f.querySelector('#f_name'),'Walk-in Customer'); fill(f.querySelector('#f_city'),'Hamilton'); fill(f.querySelector('#f_postal_code'),'l8p4r5'); f.querySelector('#f_postal_code').dispatchEvent(new Event('change',{bubbles:true})); click(f.querySelector('[data-submit]'))`);
  await waitFor(`return $$('.modal').length === 1`, 'back on the invoice form');
  const chosen = await run(`const s=$('[name=customer_id]'); return s.options[s.selectedIndex].textContent`);
  assert.equal(chosen, 'Walk-in Customer — Hamilton', 'the new customer is selected automatically');
  await run(`fill('[name=title]','Service call'); fill('#items [data-k=description]','Service call'); fill('#items [data-k=unit_price]','100'); click('[data-save]')`);
  await waitFor(`return location.hash.startsWith('#/invoices/') && text('.iv').includes('Walk-in Customer')`, 'invoice created for the new customer');
  assert.ok((await run(`return text('.iv')`)).includes('$113.00'));
  await go('/#/customers');
  assert.ok((await run(`return text('#clist')`)).includes('L8P 4R5'), 'customer saved, postal code tidied');
});

t('every page opens without errors and the calendar shows the job', async () => {
  for (const r of ['customers', 'leads', 'quotes', 'jobs', 'calendar', 'invoices', 'expenses', 'marketing', 'reports', 'settings']) {
    await go('/#/' + r);
    assert.ok(!(await run(`return text('#main')`)).includes('Server error'), r);
  }
  await go('/#/calendar');
  assert.ok((await run(`return text('.cal')`)).includes('Asad Saif'));
  await go('/#/reports');
  assert.ok(await run(`return $$('svg.chart').length >= 3`), 'charts render');
});

t('phone size: no sideways scrolling, bottom tabs, full-screen forms', async () => {
  await viewport(390, 844);
  for (const r of ['dashboard', 'customers', 'customers/1', 'leads', 'quotes', 'quotes/1', 'jobs', 'jobs/1', 'calendar', 'invoices', 'invoices/1', 'expenses', 'marketing', 'reports', 'settings']) {
    await go('/#/' + r);
    await sleep(150);
    const w = await run(`return [document.documentElement.scrollWidth, innerWidth]`);
    assert.ok(w[0] <= w[1] + 1, `${r}: page is ${w[0]}px wide on a ${w[1]}px phone`);
    assert.ok(await run(`return getComputedStyle($('.bottom-nav')).display !== 'none'`), `${r}: bottom tabs visible`);
  }
  await go('/#/jobs');
  await run(`click('#jadd')`);
  await waitFor(`return !!$('[data-submit]')`, 'job form on phone');
  const foot = await run(`const r=$('.modal-foot').getBoundingClientRect(); return [r.bottom, innerHeight, $('.modal').getBoundingClientRect().width]`);
  assert.ok(foot[0] <= foot[1] + 1, 'Save button is on screen without scrolling');
  assert.ok(foot[2] >= 389, 'form fills the screen');
  await send('Page.navigate', { url: srv.base + '/#/dashboard' });
  await sleep(400);
  assert.equal(await run(`return $$('.modal-back').length`), 0, 'navigating away closes the form');
  await viewport(1440, 900);
});

t('no JavaScript errors anywhere in the run', async () => {
  assert.deepEqual(jsErrors, []);
  assert.equal(srv.serverErrors().trim(), '');
});
