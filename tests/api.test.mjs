// End-to-end API tests. Runs against a throwaway database — your real data is never touched.
// Every money figure below is worked out by hand so the dashboard maths is checked, not just "it returns something".
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, dayOffset, TODAY } from './helpers.mjs';

let srv, admin, staff, anon;
const ids = {};
const money = n => Math.round(n * 100) / 100;
const dash = async () => (await admin.get('/dashboard?period=today')).data;

before(async () => { srv = await startServer(); admin = client(srv.base); staff = client(srv.base); anon = client(srv.base); });
after(async () => { await srv.stop(); });

// ---------------------------------------------------------------- auth
test('first run: setup, login, logout and protection', async () => {
  let r = await anon.get('/auth/status');
  assert.equal(r.data.needsSetup, true);
  assert.equal((await anon.get('/customers')).status, 401, 'data is locked before sign-in');
  assert.equal((await admin.post('/auth/setup', { name: 'Owner', email: 'owner@gravity.test', password: 'short' })).status, 400, 'weak password rejected');
  r = await admin.post('/auth/setup', { name: 'Owner', email: 'owner@gravity.test', password: 'correct-horse-1' });
  assert.equal(r.status, 200);
  assert.equal((await anon.post('/auth/setup', { name: 'X', email: 'x@x.test', password: 'password123' })).status, 403, 'setup cannot run twice');
  assert.equal((await admin.get('/auth/status')).data.user.role, 'admin');
  await admin.post('/auth/logout');
  assert.equal((await admin.get('/customers')).status, 401, 'logged out');
  assert.equal((await admin.post('/auth/login', { email: 'owner@gravity.test', password: 'wrong-password' })).status, 401);
  assert.equal((await admin.post('/auth/login', { email: 'OWNER@gravity.test', password: 'correct-horse-1' })).status, 200, 'email is case-insensitive');
});

test('settings: defaults and company details', async () => {
  let r = await admin.get('/settings');
  assert.equal(r.data.tax_rate, '13');
  assert.equal(r.data.invoice_prefix, 'GC-');
  assert.equal(r.data.quote_prefix, 'Q-');
  assert.ok(r.data.services.includes('Roofing'));
  r = await admin.put('/settings', { company_phone: '(905) 555-0100', company_email: 'office@gravity.test', hst_number: '123456789 RT0001', services: ['Roofing', 'Siding', 'Renovation', 'Gutter Cleaning'] });
  assert.equal(r.data.company_phone, '(905) 555-0100');
  assert.deepEqual(r.data.services, ['Roofing', 'Siding', 'Renovation', 'Gutter Cleaning']);
});

test('team: staff accounts and permissions', async () => {
  assert.equal((await admin.post('/users', { name: 'Crew', email: 'crew@gravity.test', password: 'short' })).status, 400);
  assert.equal((await admin.post('/users', { name: 'Crew Lead', email: 'crew@gravity.test', password: 'crewpass123', role: 'staff' })).status, 200);
  assert.equal((await admin.post('/users', { name: 'Dup', email: 'crew@gravity.test', password: 'crewpass123' })).status, 400, 'duplicate email rejected');
  assert.equal((await staff.post('/auth/login', { email: 'crew@gravity.test', password: 'crewpass123' })).status, 200);
  assert.equal((await staff.get('/customers')).status, 200, 'staff can work with data');
  assert.equal((await staff.put('/settings', { tax_rate: '0' })).status, 403, 'staff cannot change company settings');
  assert.equal((await staff.post('/users', { name: 'Sneaky', email: 's@x.test', password: 'password123', role: 'admin' })).status, 403, 'staff cannot add users');
  const me = (await admin.get('/auth/status')).data.user;
  assert.equal((await admin.del(`/users/${me.id}`)).status, 400, 'admin cannot delete themselves');
  assert.equal((await staff.put('/users/me', { password: 'new-crew-pass-9' })).status, 200, 'anyone can change their own password');
});

// ---------------------------------------------------------------- customers
test('customers: create, validate, search, update', async () => {
  assert.equal((await admin.post('/customers', { phone: '1' })).status, 400, 'name required');
  ids.A = (await admin.post('/customers', { name: 'Asad Saif', phone: '(905) 555-0111', email: 'asad@example.com', address: '12 King St E', city: 'Hamilton', source: 'Referral' })).data.id;
  ids.B = (await admin.post('/customers', { name: 'Maria Lopez', phone: '(289) 555-0122', address: '400 Brant St', city: 'Burlington', source: 'Google' })).data.id;
  ids.C = (await admin.post('/customers', { name: 'John Doe', address: '9 Lakeshore Rd', city: 'Oakville' })).data.id;
  assert.equal((await admin.get('/customers')).data.length, 3);
  assert.deepEqual((await admin.get('/customers?q=burl')).data.map(c => c.name), ['Maria Lopez'], 'search by city');
  assert.deepEqual((await admin.get(`/customers?q=${encodeURIComponent("' OR 1=1 --")}`)).data, [], 'search is injection-safe');
  await admin.put(`/customers/${ids.C}`, { notes: 'Gate code 4411' });
  assert.equal((await admin.get(`/customers/${ids.C}`)).data.notes, 'Gate code 4411');
});

// ---------------------------------------------------------------- campaigns + leads
test('leads: create, follow-ups, status changes', async () => {
  ids.camp = (await admin.post('/campaigns', { name: 'Fall Google Ads', channel: 'Google', spend: 600, start_date: dayOffset(-30) })).data.id;
  ids.L1 = (await admin.post('/leads', { name: 'Priya Shah', phone: '(905) 555-0133', email: 'priya@example.com', address: '77 Main St', city: 'Milton', service: 'Roofing', source: 'Google', campaign_id: ids.camp, follow_up_date: dayOffset(-1) })).data.id;
  ids.L2 = (await admin.post('/leads', { name: 'Tom Reed', phone: '(905) 555-0144', email: 'tom@example.com', address: '5 Elm Ave', city: 'Ancaster', service: 'Roofing', source: 'Referral', status: 'contacted', follow_up_date: dayOffset(1) })).data.id;
  ids.L3 = (await admin.post('/leads', { name: 'Gone Away', source: 'Website', status: 'lost', follow_up_date: dayOffset(-3) })).data.id;
  assert.equal((await admin.post('/leads', { phone: '1' })).status, 400, 'name required');
  const d = await dash();
  assert.equal(d.totals.openLeads, 2);
  assert.equal(d.totals.newLeads, 1);
  assert.equal(d.totals.followUpsDue, 1, 'only open leads with a past follow-up date count (lost lead ignored)');
  assert.deepEqual((await admin.get('/leads?status=contacted')).data.map(l => l.name), ['Tom Reed']);
});

// ---------------------------------------------------------------- jobs + the "next job" bug
test('next job: a job booked earlier today still shows (regression for the reported bug)', async () => {
  assert.equal((await admin.post('/jobs', { service: 'Renovation', scheduled_at: `${TODAY}T09:00` })).status, 400, 'customer required');
  ids.J1 = (await admin.post('/jobs', { customer_id: ids.A, service: 'Renovation', scheduled_at: `${TODAY}T00:05`, quoted_price: 0 })).data.id;
  const job = (await admin.get(`/jobs/${ids.J1}`)).data;
  assert.equal(job.address, '12 King St E', 'address copied from customer');
  assert.equal(job.city, 'Hamilton');
  let d = await dash();
  assert.ok(d.nextJob, 'next job must not be empty when a job is booked today');
  assert.equal(d.nextJob.id, ids.J1);
  assert.equal(d.totals.todaysJobs, 1);
  assert.equal(d.todaysJobs[0].customer_name, 'Asad Saif');
});

test('jobs: next-job priority, overdue, complete, reopen', async () => {
  ids.J2 = (await admin.post('/jobs', { customer_id: ids.B, service: 'Roofing', scheduled_at: `${dayOffset(1)}T09:00`, quoted_price: 12000 })).data.id;
  ids.J3 = (await admin.post('/jobs', { customer_id: ids.C, service: 'Gutter Cleaning', scheduled_at: `${dayOffset(-1)}T10:00`, quoted_price: 199 })).data.id;
  ids.J4 = (await admin.post('/jobs', { customer_id: ids.A, service: 'Siding', scheduled_at: `${TODAY}T00:10`, quoted_price: 5000 })).data.id;
  let d = await dash();
  if (new Date().getHours() > 0 || new Date().getMinutes() > 11) assert.equal(d.nextJob.id, ids.J2, 'a job still to come beats one whose time has passed');
  assert.equal(d.totals.overdueJobs, 1, "yesterday's booked job is flagged");
  assert.equal(d.totals.upcomingJobs, 1);

  await admin.put(`/jobs/${ids.J1}`, { status: 'in_progress' });
  assert.equal((await dash()).nextJob.id, ids.J1, 'a job in progress is shown first');
  await admin.put(`/jobs/${ids.J1}`, { status: 'booked' });

  await admin.put(`/jobs/${ids.J3}`, { status: 'completed', final_price: 220 });
  let j3 = (await admin.get(`/jobs/${ids.J3}`)).data;
  assert.equal(j3.final_price, 220);
  assert.equal(j3.completed_at.slice(0, 10), TODAY);
  assert.equal((await dash()).totals.overdueJobs, 0);

  await admin.put(`/jobs/${ids.J4}`, { status: 'completed' });
  assert.equal((await admin.get(`/jobs/${ids.J4}`)).data.final_price, 5000, 'final price defaults to the quote');
  await admin.put(`/jobs/${ids.J4}`, { status: 'booked' });
  assert.equal((await admin.get(`/jobs/${ids.J4}`)).data.completed_at, null, 'reopening clears completion');
  await admin.put(`/jobs/${ids.J4}`, { status: 'completed', final_price: 4800 });

  d = await dash();
  assert.equal(d.totals.generatedRevenue, 5020, '220 + 4800');
  assert.equal(d.totals.expectedRevenue, 12000, 'J1 ($0) + J2 ($12,000) still open');
  assert.equal(d.totals.completedJobs, 2);

  assert.deepEqual((await admin.get(`/jobs?from=${TODAY}&to=${TODAY}&order=asc`)).data.map(j => j.id), [ids.J1, ids.J4]);
  assert.deepEqual((await admin.get('/jobs?status=completed')).data.map(j => j.id).sort(), [ids.J3, ids.J4].sort());
  const cal = (await admin.get(`/calendar?from=${dayOffset(-1)}&to=${dayOffset(1)}`)).data;
  assert.equal(cal.length, 4);
  assert.ok(cal.every(e => e.customer_name));
});

// ---------------------------------------------------------------- invoices + payments
test('invoices: from job, manual, HST maths, numbering', async () => {
  let r = await admin.post(`/jobs/${ids.J3}/invoice`);
  ids.I1 = r.data.id;
  assert.equal((await admin.post(`/jobs/${ids.J3}/invoice`)).data.id, ids.I1, 'creating twice returns the same invoice');
  let inv = (await admin.get(`/invoices/${ids.I1}`)).data;
  assert.equal(inv.number, 'GC-1001');
  assert.equal(inv.subtotal, 220); assert.equal(inv.tax, 28.6); assert.equal(inv.total, 248.6);
  assert.match(inv.items[0].description, /Gutter Cleaning/);
  assert.equal(inv.status, 'draft');

  ids.I2 = (await admin.post(`/jobs/${ids.J4}/invoice`)).data.id;
  inv = (await admin.get(`/invoices/${ids.I2}`)).data;
  assert.equal(inv.number, 'GC-1002'); assert.equal(inv.total, 5424);

  assert.equal((await admin.post('/invoices', { items: [] })).status, 400, 'customer required');
  ids.I3 = (await admin.post('/invoices', { customer_id: ids.B, due_date: dayOffset(-1), items: [{ description: 'Shingles', qty: 2, unit_price: 100.5 }, { description: 'Labour', qty: 3, unit_price: 80 }, { description: '', unit_price: '' }] })).data.id;
  inv = (await admin.get(`/invoices/${ids.I3}`)).data;
  assert.equal(inv.number, 'GC-1003');
  assert.equal(inv.items.length, 2, 'blank lines dropped');
  assert.equal(inv.subtotal, 441); assert.equal(inv.tax, 57.33); assert.equal(inv.total, 498.33);
  await admin.put(`/invoices/${ids.I3}`, { status: 'sent' });
  assert.equal((await admin.get(`/invoices/${ids.I3}`)).data.display_status, 'overdue', 'sent + past due = overdue');

  ids.I4 = (await admin.post('/invoices', { customer_id: ids.C, items: [{ description: 'Small repair', qty: 1, unit_price: 100 }] })).data.id;
  await admin.put(`/invoices/${ids.I4}`, { status: 'void' });
  assert.equal((await admin.get('/invoices?status=void')).data.length, 1);

  await admin.put(`/invoices/${ids.I3}`, { items: [{ description: 'Shingles', qty: 2, unit_price: 100.5 }, { description: 'Labour', qty: 3, unit_price: 80 }], tax_rate: 13 });
  assert.equal((await admin.get(`/invoices/${ids.I3}`)).data.total, 498.33, 'editing recalculates');
});

test('payments: partial, full, removal, validation', async () => {
  assert.equal((await admin.post(`/invoices/${ids.I1}/payments`, { amount: 0 })).status, 400);
  await admin.post(`/invoices/${ids.I1}/payments`, { amount: 248.6, method: 'E-transfer' });
  assert.equal((await admin.get(`/invoices/${ids.I1}`)).data.status, 'paid');

  await admin.post(`/invoices/${ids.I2}/payments`, { amount: 2000, method: 'Cheque', notes: 'Deposit' });
  assert.equal((await admin.get(`/invoices/${ids.I2}`)).data.status, 'partial');
  await admin.post(`/invoices/${ids.I2}/payments`, { amount: 3424, method: 'E-transfer' });
  let inv = (await admin.get(`/invoices/${ids.I2}`)).data;
  assert.equal(inv.status, 'paid'); assert.equal(inv.amount_paid, 5424);
  await admin.del(`/payments/${inv.payments.find(p => p.amount === 3424).id}`);
  inv = (await admin.get(`/invoices/${ids.I2}`)).data;
  assert.equal(inv.status, 'partial', 'removing a payment re-opens the balance');
  assert.equal(inv.amount_paid, 2000);
});

// ---------------------------------------------------------------- expenses
test('expenses: create, link to job, filter', async () => {
  assert.equal((await admin.post('/expenses', { date: TODAY })).status, 400, 'amount required');
  await admin.post('/expenses', { date: TODAY, category: 'Materials', vendor: 'Home Depot', description: 'Siding panels', amount: 300, job_id: ids.J4 });
  await admin.post('/expenses', { date: TODAY, category: 'Fuel', vendor: 'Esso', amount: 75.5 });
  await admin.post('/expenses', { date: dayOffset(-40), category: 'Insurance', amount: 999 });
  assert.equal((await admin.get(`/expenses?from=${TODAY}&to=${TODAY}`)).data.length, 2);
  assert.equal((await admin.get('/expenses?category=Fuel')).data[0].amount, 75.5);
  const j4 = (await admin.get(`/jobs/${ids.J4}`)).data;
  assert.equal(j4.expenses.length, 1, 'expense shows on the job (job profit)');
});

// ---------------------------------------------------------------- quotes
test('quotes: build from a lead, send, client accepts on the public page', async () => {
  let r = await admin.post('/quotes', { lead_id: ids.L2, title: 'Full roof replacement — 2-storey', scope: 'Tear-off, ice & water shield, IKO Dynasty shingles, clean-up.', deposit_percent: 25,
    items: [{ description: 'Tear-off & disposal', qty: 24, unit_price: 95 }, { description: 'Shingles supply & install', qty: 24, unit_price: 310 }] });
  ids.Q1 = r.data.id;
  let q = (await admin.get(`/quotes/${ids.Q1}`)).data;
  assert.equal(q.number, 'Q-1001');
  assert.equal(q.client_name, 'Tom Reed', 'client details filled from the lead');
  assert.equal(q.client_email, 'tom@example.com');
  assert.equal(q.subtotal, 9720); assert.equal(q.tax, 1263.6); assert.equal(q.total, 10983.6);
  assert.equal(q.title, 'Full roof replacement — 2-storey', 'special characters survive');
  assert.ok(q.terms.length > 20, 'default terms applied');
  assert.equal((await anon.get(`/public/quotes/${q.token}`)).status, 404, 'drafts are not visible to clients');

  r = await admin.post(`/quotes/${ids.Q1}/send`);
  assert.equal(r.data.token, q.token);
  const lead = (await admin.get('/leads')).data.find(l => l.id === ids.L2);
  assert.equal(lead.status, 'quoted'); assert.equal(lead.estimate, 9720);
  let d = await dash();
  assert.equal(d.totals.quotesPending, 1); assert.equal(d.totals.quotesPendingValue, 9720);

  const pub = await anon.get(`/public/quotes/${q.token}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.data.quote.total, 10983.6);
  assert.equal(pub.data.company.company_phone, '(905) 555-0100');
  for (const k of ['token', 'customer_id', 'lead_id', 'job_id', 'invoice_id']) assert.ok(!(k in pub.data.quote), `public page must not expose ${k}`);
  assert.equal((await anon.get('/public/quotes/not-a-real-token')).status, 404);
  assert.equal((await anon.get('/quotes')).status, 401, 'the quote list stays private');

  assert.equal((await anon.post(`/public/quotes/${q.token}/respond`, { action: 'accept', name: '' })).status, 400, 'name required to accept');
  r = await anon.post(`/public/quotes/${q.token}/respond`, { action: 'accept', name: 'Tom Reed', note: 'Can you start Monday?' });
  assert.equal(r.data.status, 'accepted');
  assert.equal((await anon.post(`/public/quotes/${q.token}/respond`, { action: 'decline' })).status, 400, 'cannot answer twice');
  q = (await admin.get(`/quotes/${ids.Q1}`)).data;
  assert.equal(q.status, 'accepted'); assert.equal(q.responded_by, 'Tom Reed'); assert.equal(q.client_note, 'Can you start Monday?');
});

test('quotes: accepted quote becomes customer, job and invoice', async () => {
  assert.equal((await admin.post(`/quotes/${ids.Q1}/job`, {})).status, 400, 'date required');
  const jobId = (await admin.post(`/quotes/${ids.Q1}/job`, { scheduled_at: `${dayOffset(3)}T08:00`, service: 'Roofing' })).data.id;
  const job = (await admin.get(`/jobs/${jobId}`)).data;
  assert.equal(job.customer.name, 'Tom Reed');
  assert.equal(job.quoted_price, 9720);
  assert.equal(job.address, '5 Elm Ave');
  const lead = (await admin.get('/leads')).data.find(l => l.id === ids.L2);
  assert.equal(lead.status, 'won'); assert.equal(lead.customer_id, job.customer_id);
  assert.equal((await admin.post(`/quotes/${ids.Q1}/job`, { scheduled_at: `${dayOffset(4)}T08:00` })).data.id, jobId, 'no duplicate job');

  const invId = (await admin.post(`/quotes/${ids.Q1}/invoice`)).data.id;
  const inv = (await admin.get(`/invoices/${invId}`)).data;
  assert.equal(inv.number, 'GC-1005');
  assert.equal(inv.total, 10983.6); assert.equal(inv.items.length, 2);
  assert.equal(inv.job_id, jobId, 'invoice linked to the booked job');
  ids.I5 = invId;
});

test('quotes: decline with a note, expiry, quote for an existing customer', async () => {
  const q2 = (await admin.post('/quotes', { customer_id: ids.C, items: [{ description: 'Eavestrough replacement', qty: 1, unit_price: 2400 }] })).data.id;
  let q = (await admin.get(`/quotes/${q2}`)).data;
  assert.equal(q.client_name, 'John Doe'); assert.equal(q.client_city, 'Oakville');
  await admin.post(`/quotes/${q2}/send`);
  await anon.post(`/public/quotes/${q.token}/respond`, { action: 'decline', note: 'Went with someone else' });
  q = (await admin.get(`/quotes/${q2}`)).data;
  assert.equal(q.status, 'declined'); assert.equal(q.client_note, 'Went with someone else');

  const q3 = (await admin.post('/quotes', { client_name: 'Walk-in Wendy', valid_until: dayOffset(-1), items: [{ description: 'Gutter cleaning', qty: 1, unit_price: 199 }] })).data.id;
  await admin.post(`/quotes/${q3}/send`);
  q = (await admin.get(`/quotes/${q3}`)).data;
  assert.equal(q.display_status, 'expired');
  assert.equal((await anon.post(`/public/quotes/${q.token}/respond`, { action: 'accept', name: 'Wendy' })).status, 400, 'expired quotes cannot be accepted');
  assert.equal((await admin.get('/quotes?status=expired')).data.length, 1);
  assert.equal((await dash()).totals.quotesPending, 0, 'expired quotes are not counted as pending');

  await admin.put(`/quotes/${q3}`, { valid_until: dayOffset(10) });
  assert.equal((await admin.get(`/quotes/${q3}`)).data.display_status, 'sent', 'extending the date re-opens it');
  assert.equal((await admin.del(`/quotes/${q3}`)).status, 200);
  assert.equal((await anon.get(`/public/quotes/${q.token}`)).status, 404, 'deleted quote link stops working');
});

// ---------------------------------------------------------------- lead conversion
test('leads: convert to customer with a booked job; campaign results', async () => {
  const r = await admin.post(`/leads/${ids.L1}/convert`, { scheduled_at: `${dayOffset(2)}T13:00`, quoted_price: 300 });
  assert.ok(r.data.customer_id && r.data.job_id);
  const c = (await admin.get(`/customers/${r.data.customer_id}`)).data;
  assert.equal(c.name, 'Priya Shah'); assert.equal(c.city, 'Milton'); assert.equal(c.jobs.length, 1);
  assert.equal((await admin.post('/leads/99999/convert', {})).status, 404);
  const camp = (await admin.get('/campaigns')).data[0];
  assert.equal(camp.lead_count, 1); assert.equal(camp.won_count, 1); assert.equal(camp.spend, 600);
});

// ---------------------------------------------------------------- the money: every dashboard figure checked
test('dashboard: every figure matches the hand-worked numbers', async () => {
  const d = await dash();
  assert.equal(d.range.from, TODAY);
  assert.equal(d.totals.customers, 5, 'A, B, C + Tom Reed (from quote) + Priya Shah (from lead)');
  assert.equal(d.totals.openLeads, 0); assert.equal(d.totals.followUpsDue, 0);
  assert.equal(d.totals.completedJobs, 2);
  assert.equal(d.totals.outstanding, money(3424 + 498.33), 'I2 balance + I3 overdue; drafts and void excluded');
  const p = d.period;
  assert.equal(p.collected, money(248.6 + 2000), 'cash received today');
  assert.equal(p.invoiced, money(248.6 + 5424 + 498.33 + 10983.6), 'all non-void invoices issued today');
  assert.equal(p.expenses, 375.5);
  assert.equal(p.profit, money(2248.6 - 375.5));
  assert.equal(p.jobsScheduled, 2, 'J1 and J4 today');
  assert.equal(p.jobsCompleted, 2);
  assert.equal(p.newLeads, 3);
  assert.equal(p.conversionRate, money(2 / 3 * 100), '2 of 3 leads created today were won');

  for (const period of ['yesterday', 'week', 'month', 'quarter', 'year']) assert.equal((await admin.get(`/dashboard?period=${period}`)).status, 200, period);
  const custom = (await admin.get(`/dashboard?period=custom&from=${dayOffset(-45)}&to=${TODAY}`)).data;
  assert.equal(custom.period.expenses, money(375.5 + 999), 'custom range includes the older expense');
});

test('reports and marketing figures', async () => {
  const r = (await admin.get('/reports?period=custom&from=' + TODAY + '&to=' + TODAY)).data;
  assert.equal(r.monthlyCollected.length, 12);
  assert.equal(r.monthlyCollected.at(-1).value, 2248.6, 'this month');
  assert.deepEqual(r.byService.map(s => [s.label, s.revenue]), [['Siding', 4800], ['Gutter Cleaning', 220]]);
  assert.deepEqual(r.expenseByCategory.map(e => e.label), ['Materials', 'Fuel']);
  assert.equal(r.topCustomers[0].name, 'Asad Saif');
  const lk = (await admin.get('/lookups')).data;
  assert.equal(lk.customers.length, 5);
  assert.equal(lk.leads.length, 0, 'no open leads left to quote');
});

// ---------------------------------------------------------------- deletes, safety
test('deleting a customer removes their jobs, invoices and payments; deleting a job keeps its expenses', async () => {
  await admin.del(`/customers/${ids.C}`);
  assert.equal((await admin.get(`/jobs/${ids.J3}`)).status, 404);
  assert.equal((await admin.get(`/invoices/${ids.I1}`)).status, 404);
  assert.equal((await admin.get(`/invoices/${ids.I4}`)).status, 404);
  const d = await dash();
  assert.equal(d.period.collected, 2000, "John Doe's $248.60 payment went with his invoice");
  assert.equal(d.totals.completedJobs, 1, 'his completed job no longer counts');
  const declined = (await admin.get('/quotes?status=declined')).data[0];
  assert.equal(declined.customer_id, null, 'his quote stays on record, unlinked');

  await admin.del(`/jobs/${ids.J4}`);
  const fuel = (await admin.get(`/expenses?from=${TODAY}&to=${TODAY}`)).data;
  assert.equal(fuel.length, 2, 'expenses are kept');
  assert.equal(fuel.find(e => e.category === 'Materials').job_id, null, 'and unlinked from the deleted job');
  assert.equal((await admin.get(`/invoices/${ids.I2}`)).data.job_id, null, 'invoice kept, unlinked');
});

test('security and bad input', async () => {
  const bad = await admin.raw('POST', '/customers', '{not json');
  assert.equal(bad.status, 400);
  assert.equal((await admin.get('/nonsense')).status, 404);
  for (const p of ['/..%2fdb.js', '/..%2f..%2fserver.js', '/%2e%2e/package.json']) {
    const text = await (await fetch(srv.base + p)).text();
    assert.ok(!/DatabaseSync|createServer|"scripts"/.test(text), `${p} must not leak server files`);
  }
  const page = await fetch(srv.base + '/q/anything');
  assert.equal(page.status, 200, 'client quote links load the app shell');
  assert.equal((await fetch(srv.base + '/manifest.json')).status, 200);
  assert.equal((await fetch(srv.base + '/logo.png')).headers.get('content-type'), 'image/png');
  assert.equal(srv.serverErrors().trim(), '', 'server logged no errors during the whole run');
});
