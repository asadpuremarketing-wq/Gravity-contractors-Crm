// Postal codes, directions, branded PDFs and emailing quotes & invoices.
// Emails are captured to files (MAIL_CAPTURE_DIR) instead of being sent, so the tests can inspect exactly what a
// client would receive — recipients, branding, the PDF attachment — without sending anything.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { startServer, client, dayOffset } from './helpers.mjs';

let srv, admin, staff, anon;
const ids = {};
const sentMail = () => existsSync(srv.mailDir) ? readdirSync(srv.mailDir).sort().map(f => JSON.parse(readFileSync(join(srv.mailDir, f), 'utf8'))) : [];
const lastMail = () => sentMail().at(-1);
const pdfOf = mail => Buffer.from(mail.attachments.find(a => a.contentType === 'application/pdf').base64, 'base64');
const fetchPdf = async (path, cookie) => { const r = await fetch(srv.base + path, { headers: cookie ? { cookie } : {} }); return { status: r.status, type: r.headers.get('content-type'), disposition: r.headers.get('content-disposition'), body: Buffer.from(await r.arrayBuffer()) }; };

before(async () => {
  srv = await startServer(); admin = client(srv.base); staff = client(srv.base); anon = client(srv.base);
  await admin.post('/auth/setup', { name: 'Owner', email: 'owner@gravity.test', password: 'correct-horse-1' });
  await admin.put('/settings', { company_phone: '(905) 555-0100', company_email: 'office@gravity.test', hst_number: '123456789 RT0001' });
  await admin.post('/users', { name: 'Crew', email: 'crew@gravity.test', password: 'crewpass123' });
  await staff.post('/auth/login', { email: 'crew@gravity.test', password: 'crewpass123' });
});
after(async () => { await srv.stop(); });

test('postal codes are saved, searchable and carried from customer to job, lead to quote', async () => {
  ids.cust = (await admin.post('/customers', { name: 'Patrick Walsh', email: 'patrick@example.com', address: '263 Carrington Pl', city: 'Waterloo', postal_code: 'N2L 3G1' })).data.id;
  assert.equal((await admin.get(`/customers/${ids.cust}`)).data.postal_code, 'N2L 3G1');
  assert.deepEqual((await admin.get('/customers?q=N2L')).data.map(c => c.name), ['Patrick Walsh'], 'search by postal code');
  ids.job = (await admin.post('/jobs', { customer_id: ids.cust, service: 'Roofing', scheduled_at: `${dayOffset(1)}T09:00`, quoted_price: 1000 })).data.id;
  const job = (await admin.get(`/jobs/${ids.job}`)).data;
  assert.equal(job.postal_code, 'N2L 3G1', 'job copies the customer postal code');
  assert.equal(job.address, '263 Carrington Pl');
  const cal = (await admin.get(`/calendar?from=${dayOffset(0)}&to=${dayOffset(2)}`)).data;
  assert.equal(cal[0].postal_code, 'N2L 3G1');

  const leadId = (await admin.post('/leads', { name: 'Lena Park', email: 'lena@example.com', address: '9 Elm St', city: 'Guelph', postal_code: 'N1H 2A3' })).data.id;
  ids.quote = (await admin.post('/quotes', { lead_id: leadId, title: 'New eavestrough', items: [{ description: 'Seamless eavestrough', qty: 1, unit_price: 2000 }] })).data.id;
  assert.equal((await admin.get(`/quotes/${ids.quote}`)).data.client_postal, 'N1H 2A3', 'quote copies the lead postal code');
  const lk = (await admin.get('/lookups')).data;
  assert.equal(lk.customers[0].postal_code, 'N2L 3G1');
});

test('branded PDFs download for invoices and quotes; clients get theirs only once the quote is sent', async () => {
  await admin.put(`/jobs/${ids.job}`, { status: 'completed', final_price: 1000 });
  ids.inv = (await admin.post(`/jobs/${ids.job}/invoice`)).data.id;
  let p = await fetchPdf(`/api/invoices/${ids.inv}/pdf`, admin.cookie);
  assert.equal(p.status, 200); assert.equal(p.type, 'application/pdf');
  assert.match(p.disposition, /filename="Invoice GC-1001 - Gravity Contractors Ltd.pdf"/);
  assert.equal(p.body.subarray(0, 5).toString(), '%PDF-');
  assert.ok(p.body.length > 3000, 'a full document, not an empty file');
  assert.equal((await fetchPdf(`/api/invoices/${ids.inv}/pdf`)).status, 401, 'not without signing in');

  p = await fetchPdf(`/api/quotes/${ids.quote}/pdf`, admin.cookie);
  assert.equal(p.status, 200); assert.match(p.disposition, /Quote Q-1001/);
  const token = (await admin.get(`/quotes/${ids.quote}`)).data.token;
  assert.equal((await fetchPdf(`/api/public/quotes/${token}/pdf`)).status, 404, 'draft quote PDF is not public');
  ids.token = token;
});

test('email: clear message until it is set up; the app password never leaves the server', async () => {
  const r = await admin.post(`/invoices/${ids.inv}/email`, { to: 'patrick@example.com', subject: 'Invoice' });
  if (srv.target === 'worker') { assert.equal(r.status, 501, 'Cloudflare cannot send email — says so clearly'); return; }
  assert.equal(r.status, 400); assert.match(r.data.error, /Settings → Email/);
  assert.equal((await staff.put('/settings', { smtp_user: 'x@gmail.com', smtp_pass: 'abcd' })).status, 403, 'staff cannot change the sending account');
  await admin.put('/settings', { smtp_user: 'gravitycontractorsltd@gmail.com', smtp_pass: 'abcdefghijklmnop' });
  const s = (await admin.get('/settings')).data;
  assert.equal(s.smtp_user, 'gravitycontractorsltd@gmail.com');
  assert.equal(s.smtp_pass_set, true);
  assert.ok(!('smtp_pass' in s), 'password is never sent to the browser');
  assert.ok(!JSON.stringify((await staff.get('/lookups')).data).includes('abcdefghijklmnop'), 'not in lookups either');
  await admin.put('/settings', { smtp_user: 'gravitycontractorsltd@gmail.com', smtp_pass: '' });
  assert.equal((await admin.get('/settings')).data.smtp_pass_set, true, 'saving with a blank password keeps the saved one');
  const backup = await (await fetch(srv.base + '/api/backup', { headers: { cookie: admin.cookie } })).text();
  assert.ok(!backup.includes('abcdefghijklmnop'), 'password is left out of backups');
});

test('emailing an invoice sends a branded email with the PDF attached and marks it sent', async (t) => {
  if (srv.target === 'worker') return t.skip('email sending is not available on Cloudflare');
  assert.equal((await admin.post(`/invoices/${ids.inv}/email`, { to: 'not-an-email' })).status, 400, 'bad address rejected');
  assert.equal((await admin.post(`/invoices/${ids.inv}/email`, { to: 'a@x.com', cc: 'b@x.com; bad@' })).status, 400, 'bad CC rejected');
  const r = await staff.post(`/invoices/${ids.inv}/email`, { to: 'patrick@example.com', cc: 'office@gravity.test', subject: 'Invoice GC-1001 from Gravity Contractors Ltd.', message: 'Hi Patrick,\n\nYour invoice is attached.', attach: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const m = lastMail();
  assert.deepEqual(m.to, ['patrick@example.com']); assert.deepEqual(m.cc, ['office@gravity.test']);
  assert.equal(m.from.address, 'gravitycontractorsltd@gmail.com'); assert.equal(m.from.name, 'Gravity Contractors Ltd.');
  assert.equal(m.replyTo, 'office@gravity.test', 'replies go to the company email');
  assert.equal(m.subject, 'Invoice GC-1001 from Gravity Contractors Ltd.');
  for (const bit of ['cid:gc-logo', '#1e3756', '#fdd403', 'Hi Patrick,', 'Balance due', '$1,130.00', 'Invoice GC-1001 - Gravity Contractors Ltd.pdf', 'HST # 123456789 RT0001'])
    assert.ok(m.html.includes(bit), `email contains ${bit}`);
  assert.ok(m.text.includes('Balance due: $1,130.00'), 'plain-text version for simple mail apps');
  const logo = m.attachments.find(a => a.cid === 'gc-logo');
  assert.equal(logo.contentType, 'image/png');
  const pdf = pdfOf(m);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal(m.attachments.find(a => a.contentType === 'application/pdf').filename, 'Invoice GC-1001 - Gravity Contractors Ltd.pdf');

  const inv = (await admin.get(`/invoices/${ids.inv}`)).data;
  assert.equal(inv.status, 'sent', 'draft invoice becomes Sent');
  assert.equal(inv.emails.length, 1);
  assert.equal(inv.emails[0].to_addr, 'patrick@example.com'); assert.equal(inv.emails[0].attached, 1); assert.equal(inv.emails[0].sent_by, 'Crew');

  await admin.post(`/invoices/${ids.inv}/email`, { to: 'patrick@example.com', attach: false });
  assert.equal(lastMail().attachments.length, 1, 'without the PDF only the logo is attached');
  assert.ok(!lastMail().html.includes('attached as a PDF'));
});

test('emailing a quote includes the accept button and the PDF, and marks it sent', async (t) => {
  if (srv.target === 'worker') return t.skip('email sending is not available on Cloudflare');
  const r = await admin.post(`/quotes/${ids.quote}/email`, { to: 'lena@example.com', subject: 'Your quote Q-1001', message: 'Hi Lena,\n\nYour quote is attached.' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const m = lastMail();
  assert.ok(m.html.includes(`/q/${ids.token}`), 'button links to the client page');
  assert.ok(m.html.includes('View &amp; accept your quote'));
  assert.ok(m.html.includes('$2,260.00'), 'total incl. HST');
  assert.equal(pdfOf(m).subarray(0, 5).toString(), '%PDF-');
  const q = (await admin.get(`/quotes/${ids.quote}`)).data;
  assert.equal(q.status, 'sent'); assert.equal(q.emails.length, 1);
  assert.equal((await fetchPdf(`/api/public/quotes/${ids.token}/pdf`)).status, 200, 'client can now download their PDF');

  await anon.post(`/public/quotes/${ids.token}/respond`, { action: 'accept', name: 'Lena Park' });
  await admin.post(`/quotes/${ids.quote}/email`, { to: 'lena@example.com' });
  assert.ok(!lastMail().html.includes('View &amp; accept'), 'no accept button once the quote is answered');
});

test('a test email can be sent by an admin only', async (t) => {
  if (srv.target === 'worker') return t.skip('email sending is not available on Cloudflare');
  assert.equal((await staff.post('/email/test', { to: 'crew@gravity.test' })).status, 403);
  assert.equal((await admin.post('/email/test', { to: 'owner@gravity.test' })).status, 200);
  assert.equal(lastMail().subject, 'Test email from Gravity Contractors Ltd. CRM');
});

test('deleting an invoice also clears its email history', async () => {
  await admin.del(`/invoices/${ids.inv}`);
  assert.equal((await admin.get(`/invoices/${ids.inv}`)).status, 404);
  assert.equal(srv.serverErrors().trim(), '', 'no server errors');
});

test('invoices use the Gravity Contractors template: HST number, numbering, due on receipt, live payment status', async () => {
  await admin.put('/settings', { company_email: '', company_phone: '647-386-2366', company_website: 'www.gravitycontractors.ca', hst_number: '729033936', invoice_prefix: 'INV-', invoice_start_number: '857', invoice_terms_days: '0' });
  const cid = (await admin.post('/customers', { name: 'Jane Sample', email: 'jane.sample@example.com', phone: '(416) 555-0199', address: '100 Example Ave, Unit 1', city: 'Oakville' })).data.id;
  const items = [{ description: 'Base Service Charge', qty: 1, unit_price: 120 }, { description: 'Labour (1 Hour)', qty: 1, unit_price: 80 }, { description: '3-Way Switch (Material)', qty: 1, unit_price: 35 }, { description: 'GFCI Receptacle (Material)', qty: 1, unit_price: 55 }];
  const id = (await admin.post('/invoices', { customer_id: cid, title: '3-Way Switch & GFCI Replacement', items })).data.id;
  let inv = (await admin.get(`/invoices/${id}`)).data;
  assert.equal(inv.number, 'INV-857', 'numbering continues from the starting number');
  assert.equal((await admin.get(`/invoices/${(await admin.post('/invoices', { customer_id: cid, items })).data.id}`)).data.number, 'INV-858');
  assert.equal(inv.total, 327.7);
  const t = inv.template;
  assert.equal(t.company.display, 'Gravity Contractors', 'header drops "Ltd." like the template');
  assert.equal(t.company.hst, '729033936');
  assert.equal(t.company.contactLine, 'Phone: 647-386-2366  |  Web: www.gravitycontractors.ca');
  assert.deepEqual(t.meta, [['Invoice #', 'INV-857'], ['Date', t.meta[1][1]], ['Valid Until', 'Due Upon Receipt']]);
  assert.deepEqual(t.project, [['Project', '3-Way Switch & GFCI Replacement'], ['Address', '100 Example Ave, Unit 1\nOakville, ON']]);
  assert.equal(t.scopeTotal, '$290.00');
  assert.deepEqual(t.schedule, [['Full Payment', '100%', 'Due upon receipt of invoice ($327.70)']]);
  assert.deepEqual(t.grand, ['GRAND TOTAL', '$327.70']);
  assert.match(t.note, /^No prior payments or deposits have been received\. Full payment is due immediately upon receipt/);
  assert.equal(t.terms.length, 8);
  assert.equal(t.terms[5], 'Applicable taxes are assessed according to local regulatory requirements (HST #: 729033936).');

  await admin.post(`/invoices/${id}/payments`, { amount: 100 });
  inv = (await admin.get(`/invoices/${id}`)).data;
  assert.deepEqual(inv.template.schedule, [['Paid', '31%', 'Received ($100.00)'], ['Balance', '69%', 'Due upon receipt of invoice ($227.70)']]);
  assert.deepEqual(inv.template.grand, ['BALANCE DUE', '$227.70']);
  await admin.post(`/invoices/${id}/payments`, { amount: 227.7 });
  inv = (await admin.get(`/invoices/${id}`)).data;
  assert.equal(inv.template.note, 'This invoice has been paid in full. Thank you for your business.');

  const p = await fetchPdf(`/api/invoices/${id}/pdf`, admin.cookie);
  assert.equal(p.status, 200); assert.equal(p.body.subarray(0, 5).toString(), '%PDF-');
  assert.match(p.disposition, /Invoice INV-857 - Gravity Contractors Ltd\.pdf/);

  // an invoice made from a job takes the job's service as the project name and the job site as the address
  const jobId = (await admin.post('/jobs', { customer_id: cid, service: 'Panel upgrade', address: '55 Lakeshore Rd', city: 'Burlington', postal_code: 'L7S 1A1', scheduled_at: `${dayOffset(0)}T08:00`, quoted_price: 900 })).data.id;
  const jinv = (await admin.get(`/invoices/${(await admin.post(`/jobs/${jobId}/invoice`)).data.id}`)).data;
  assert.deepEqual(jinv.template.project, [['Project', 'Panel upgrade'], ['Address', '55 Lakeshore Rd\nBurlington, ON L7S 1A1']]);
  assert.equal(jinv.due_date, jinv.issue_date, '0-day terms = due on receipt');
});
