// The CRM itself: every API endpoint, permission check and calculation.
// Runs unchanged on this computer (server.js) and on Cloudflare (worker.js) — each passes in its own database.
import { SCHEMA, DEFAULT_SETTINGS, LIST_SETTINGS, SECRET_SETTINGS, STAMPED, BACKUP_TABLES, ADDED_COLUMNS } from './schema.js';
import { today, nowMinute, nowStamp, addDays, periodRange, lastMonths } from './time.js';
import { hashPassword, checkPassword, randomToken, safeEqual } from './security.js';
import { buildDocumentPdf, buildInvoicePdf, money } from './documents.js';
import { brandedEmail } from './email.js';
import { LOGO_PNG_BASE64 } from './brand-logo.js';

const fmtDate = s => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); };
const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
const parseEmails = (v, what) => {
  const list = String(v || '').split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
  for (const e of list) if (!EMAIL_RE.test(e)) throw new HttpError(400, `"${e}" doesn't look like a valid ${what} email address`);
  if (list.length > 5) throw new HttpError(400, `Up to 5 ${what} addresses at a time`);
  return list;
};

const SESSION_DAYS = 30;
const LOCK_MS = 15 * 60 * 1000;
const round2 = n => Math.round((Number(n) || 0) * 100) / 100;

export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = msg => { throw new HttpError(400, msg); };
const LOCKED = () => new HttpError(429, 'Too many attempts. For your security, this is paused for 15 minutes.');

/**
 * @param {{ db: object, setupCode?: string, production?: boolean }} config
 * @returns {{ handle: (req) => Promise<{status:number, headers:object, cookies:string[], body:any}>, ready: () => Promise<void> }}
 */
export function createApp({ db, setupCode = '', production = false, sendMail = null }) {
  const SETUP_LOCKED = production && !setupCode;

  // ---------- one-time setup of tables and default settings ----------
  let readyPromise;
  const ready = () => readyPromise ||= (async () => {
    await db.execMany(SCHEMA);
    // add columns introduced after the first release to databases created before them (data is untouched)
    for (const [table, column] of ADDED_COLUMNS) {
      const has = await db.get(`SELECT COUNT(*) n FROM pragma_table_info('${table}') WHERE name='${column}'`);
      if (!has?.n) await db.run(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
    }
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) await db.run('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', [k, v]);
  })().catch(e => { readyPromise = null; throw e; });

  // ---------- small data helpers ----------
  // Secrets (the email app password) are only read internally; the browser just learns whether one is saved.
  async function getSettings({ secrets = false } = {}) {
    const out = {};
    for (const r of await db.all('SELECT key, value FROM settings')) {
      try { out[r.key] = LIST_SETTINGS.includes(r.key) ? JSON.parse(r.value) : r.value; } catch { out[r.key] = r.value; }
    }
    if (!secrets) { out.smtp_pass_set = !!out.smtp_pass; for (const k of SECRET_SETTINGS) delete out[k]; }
    return out;
  }
  async function one(sql, params) { const r = await db.get(sql, params); return r ? (Object.values(r)[0] ?? 0) : 0; }
  async function insertRow(table, data) {
    if (STAMPED.has(table) && !data.created_at) data = { ...data, created_at: nowStamp() };
    const keys = Object.keys(data);
    return (await db.run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map(k => data[k]))).lastId;
  }
  async function updateRow(table, id, data) {
    const keys = Object.keys(data);
    if (keys.length) await db.run(`UPDATE ${table} SET ${keys.map(k => `${k}=?`).join(',')} WHERE id=?`, [...keys.map(k => data[k]), id]);
  }
  const pick = (body, fields) => { const out = {}; for (const f of fields) if (f in body) out[f] = body[f] === '' ? null : body[f]; return out; };

  // What happens to linked records when something is deleted. Done here (not left to the database) so the
  // result is identical on every database — some hosted ones don't enforce links on every connection.
  const CASCADE = {
    customers: [
      "DELETE FROM email_log WHERE kind='invoice' AND ref_id IN (SELECT id FROM invoices WHERE customer_id=?)",
      'DELETE FROM payments WHERE invoice_id IN (SELECT id FROM invoices WHERE customer_id=?)',
      'UPDATE quotes SET invoice_id=NULL WHERE invoice_id IN (SELECT id FROM invoices WHERE customer_id=?)',
      'DELETE FROM invoices WHERE customer_id=?',
      'UPDATE expenses SET job_id=NULL WHERE job_id IN (SELECT id FROM jobs WHERE customer_id=?)',
      'UPDATE invoices SET job_id=NULL WHERE job_id IN (SELECT id FROM jobs WHERE customer_id=?)',
      'UPDATE quotes SET job_id=NULL WHERE job_id IN (SELECT id FROM jobs WHERE customer_id=?)',
      'DELETE FROM jobs WHERE customer_id=?',
      'UPDATE leads SET customer_id=NULL WHERE customer_id=?',
      'UPDATE quotes SET customer_id=NULL WHERE customer_id=?'
    ],
    jobs: ['UPDATE expenses SET job_id=NULL WHERE job_id=?', 'UPDATE invoices SET job_id=NULL WHERE job_id=?', 'UPDATE quotes SET job_id=NULL WHERE job_id=?'],
    invoices: ['DELETE FROM payments WHERE invoice_id=?', 'UPDATE quotes SET invoice_id=NULL WHERE invoice_id=?', "DELETE FROM email_log WHERE kind='invoice' AND ref_id=?"],
    quotes: ["DELETE FROM email_log WHERE kind='quote' AND ref_id=?"],
    leads: ['UPDATE quotes SET lead_id=NULL WHERE lead_id=?'],
    campaigns: ['UPDATE leads SET campaign_id=NULL WHERE campaign_id=?']
  };
  async function deleteRow(table, id) {
    await db.tx(async () => {
      for (const sql of CASCADE[table] || []) await db.run(sql, [id]);
      await db.run(`DELETE FROM ${table} WHERE id=?`, [id]);
    });
  }

  // ---------- invoices & quotes ----------
  function computeInvoice(items, taxRate) {
    const clean = (Array.isArray(items) ? items : []).filter(i => i && (i.description || i.unit_price))
      .map(i => ({ description: String(i.description || ''), qty: Number(i.qty) || 1, unit_price: round2(i.unit_price) }));
    const subtotal = round2(clean.reduce((s, i) => s + i.qty * i.unit_price, 0));
    const tax = round2(subtotal * (Number(taxRate) || 0) / 100);
    return { items: clean, subtotal, tax, total: round2(subtotal + tax) };
  }
  async function refreshInvoiceStatus(id) {
    const inv = await db.get('SELECT total, status FROM invoices WHERE id=?', [id]);
    if (!inv || inv.status === 'void') return;
    const paid = await one('SELECT COALESCE(SUM(amount),0) FROM payments WHERE invoice_id=?', [id]);
    let status = inv.status;
    if (paid > 0 && paid + 0.005 >= inv.total) status = 'paid';
    else if (paid > 0) status = 'partial';
    else if (status === 'paid' || status === 'partial') status = 'sent';
    await db.run('UPDATE invoices SET status=? WHERE id=?', [status, id]);
  }
  // next number after the highest one already used with this prefix — never below the starting number
  async function nextNumber(table, prefix, start = 1001) {
    const rows = await db.all(`SELECT number FROM ${table} WHERE number LIKE ?`, [prefix + '%']);
    const floor = Math.max(1, Number(start) || 1001) - 1;
    return prefix + (rows.reduce((m, r) => Math.max(m, parseInt(r.number.slice(prefix.length), 10) || 0), floor) + 1);
  }
  const nextInvoiceNumber = s => nextNumber('invoices', s.invoice_prefix || 'GC-', s.invoice_start_number);
  // today's date is server-generated (YYYY-MM-DD), so it is safe to place directly in the SQL
  const INVOICE_SELECT = () => `
    SELECT i.*, c.name customer_name, c.email customer_email, c.phone customer_phone, c.address customer_address, c.city customer_city, c.postal_code customer_postal,
      jb.service job_service, jb.address job_address, jb.city job_city, jb.postal_code job_postal,
      COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id=i.id),0) amount_paid,
      CASE WHEN i.status IN ('sent','partial') AND i.due_date < '${today()}' THEN 'overdue' ELSE i.status END display_status
    FROM invoices i JOIN customers c ON c.id=i.customer_id LEFT JOIN jobs jb ON jb.id=i.job_id`;
  const QUOTE_SELECT = () => `SELECT q.*, CASE WHEN q.status='sent' AND q.valid_until < '${today()}' THEN 'expired' ELSE q.status END display_status FROM quotes q`;
  async function getQuote(where, arg) {
    const q = await db.get(`${QUOTE_SELECT()} WHERE ${where}`, [arg]);
    if (q) q.items = JSON.parse(q.items || '[]');
    return q;
  }
  async function quoteToCustomer(q) {
    if (q.customer_id) return q.customer_id;
    const lead = q.lead_id ? await db.get('SELECT * FROM leads WHERE id=?', [q.lead_id]) : null;
    const cid = lead?.customer_id || await insertRow('customers', { name: q.client_name, phone: q.client_phone, email: q.client_email, address: q.client_address, city: q.client_city, postal_code: q.client_postal, source: lead?.source || null });
    if (lead) await db.run(`UPDATE leads SET status='won', customer_id=?, converted_at=COALESCE(converted_at, ?) WHERE id=?`, [cid, nowStamp(), lead.id]);
    await db.run('UPDATE quotes SET customer_id=? WHERE id=?', [cid, q.id]);
    return cid;
  }

  // ---------- PDFs & email ----------
  const cityLine = (city, postal) => [city, postal].filter(Boolean).join(' ');
  const docFilename = (kind, number, s) => `${kind} ${number} - ${String(s.company_name || 'Gravity Contractors').replace(/[^\w .-]/g, '').trim().replace(/[. ]+$/, '')}.pdf`;
  async function loadInvoice(id) {
    const inv = await db.get(INVOICE_SELECT() + ' WHERE i.id=?', [id]);
    if (!inv) return null;
    inv.items = JSON.parse(inv.items || '[]');
    inv.payments = await db.all('SELECT * FROM payments WHERE invoice_id=? ORDER BY date', [id]);
    return inv;
  }
  /**
   * Everything the Gravity Contractors invoice layout shows, worked out once and used by both the PDF and the
   * on-screen invoice. The payment schedule and note follow the invoice's real state (unpaid / part-paid / paid / void).
   */
  function invoiceTemplate(inv, s) {
    const display = String(s.company_name || 'Gravity Contractors').replace(/[,\s]+(ltd\.?|limited|inc\.?|incorporated|corp\.?|corporation)$/i, '').trim();
    const contactLine = [s.company_phone && `Phone: ${s.company_phone}`, s.company_email && `Email: ${s.company_email}`, s.company_website && `Web: ${s.company_website}`].filter(Boolean).join('  |  ');
    const total = round2(inv.total), paid = round2(inv.amount_paid), balance = round2(total - paid);
    const onReceipt = !inv.due_date || inv.due_date <= inv.issue_date;
    const dueText = onReceipt ? 'Due upon receipt of invoice' : `Due by ${fmtDate(inv.due_date)}`;
    const when = onReceipt ? 'immediately upon receipt of this invoice' : `by ${fmtDate(inv.due_date)}`;
    const pct = v => total > 0 ? `${Math.round(v / total * 100)}%` : '-';
    const isVoid = inv.status === 'void', isPaid = !isVoid && total > 0 && balance <= 0.004;
    const schedule = isVoid ? [['Cancelled', '-', 'This invoice has been voided']]
      : isPaid ? [['Full Payment', '100%', `Paid in full (${money(total)})`]]
      : paid > 0 ? [['Paid', pct(paid), `Received (${money(paid)})`], ['Balance', pct(balance), `${dueText} (${money(balance)})`]]
      : [['Full Payment', '100%', `${dueText} (${money(total)})`]];
    const auto = isVoid ? 'This invoice has been voided and is no longer payable.'
      : isPaid ? 'This invoice has been paid in full. Thank you for your business.'
      : paid > 0 ? `${money(paid)} received to date. The balance of ${money(balance)} is due ${when}.`
      : `No prior payments or deposits have been received. Full payment is due ${when}.`;
    // the job site if the invoice is for a job, otherwise the customer's address
    const site = inv.job_address ? [inv.job_address, inv.job_city, inv.job_postal] : [inv.customer_address, inv.customer_city, inv.customer_postal];
    const address = [site[0], [site[1] ? `${site[1]}, ON` : '', site[2]].filter(Boolean).join(' ')].filter(Boolean).join('\n');
    const terms = String(s.invoice_terms || '').split('\n').map(l => l.replace(/^\s*\d+\s*[.)]\s*/, '').trim()).filter(Boolean)
      .map(l => l.split('{hst_number}').join(s.hst_number || '-'));
    return {
      number: inv.number, status: inv.display_status,
      company: { name: s.company_name || 'Gravity Contractors Ltd.', display, contactLine, hst: s.hst_number || '' },
      meta: [['Invoice #', inv.number], ['Date', fmtDate(inv.issue_date)], ['Valid Until', onReceipt ? 'Due Upon Receipt' : fmtDate(inv.due_date)]],
      customer: [['Customer', inv.customer_name], ['Email', inv.customer_email], ['Phone', inv.customer_phone]],
      project: [['Project', inv.title || inv.job_service || ''], ['Address', address]],
      items: inv.items.map(i => ({ description: i.description, qty: i.qty, lineTotal: money(i.qty * i.unit_price), detail: Number(i.qty) !== 1 ? `${i.qty} x ${money(i.unit_price)}` : '' })),
      scopeTotal: money(inv.subtotal),
      schedule,
      summary: [['Subtotal', money(inv.subtotal)], ['Taxable Subtotal', money(inv.subtotal)], [`HST (${inv.tax_rate}%)`, money(inv.tax)],
        ...(paid > 0 && !isVoid ? [['Grand Total', money(total)], ['Paid to Date', `-${money(paid)}`]] : [])],
      grand: paid > 0 && !isVoid ? ['BALANCE DUE', money(Math.max(0, balance))] : ['GRAND TOTAL', money(total)],
      note: [auto, inv.notes].filter(Boolean).join(' '),
      terms
    };
  }
  function quoteDocData(q, s) {
    const deposit = q.deposit_percent > 0 ? round2(q.total * q.deposit_percent / 100) : 0;
    return {
      kind: 'Quote', number: q.number, company: s, clientLabel: 'Prepared for', title: q.title,
      client: { name: q.client_name, address: q.client_address, city: cityLine(q.client_city, q.client_postal), phone: q.client_phone, email: q.client_email },
      dates: [['Quote date', fmtDate(q.issue_date)], ...(q.valid_until ? [['Valid until', fmtDate(q.valid_until)]] : [])],
      items: q.items, tax_rate: q.tax_rate, subtotal: q.subtotal, tax: q.tax, total: q.total,
      after: deposit ? [[`Deposit to book (${q.deposit_percent}%)`, money(deposit), true]] : [],
      sections: [['Scope of work', q.scope]], terms: q.terms,
      stamp: q.status === 'accepted' ? { text: `ACCEPTED${q.responded_by ? ` by ${q.responded_by}` : ''}${q.responded_at ? ` on ${fmtDate(q.responded_at)}` : ''}`, tone: 'ok' }
        : q.status === 'declined' ? { text: `DECLINED${q.responded_at ? ` on ${fmtDate(q.responded_at)}` : ''}`, tone: 'no' } : null,
      signature: true
    };
  }
  const pdfDownload = async (data, filename) => ({ __download: await buildDocumentPdf(data), filename, type: 'application/pdf' });
  async function markQuoteSent(qt) {
    if (qt.status === 'draft') await db.run(`UPDATE quotes SET status='sent', sent_at=? WHERE id=?`, [nowStamp(), qt.id]);
    if (qt.lead_id) await db.run(`UPDATE leads SET status=CASE WHEN status IN ('new','contacted') THEN 'quoted' ELSE status END, estimate=? WHERE id=?`, [qt.subtotal, qt.lead_id]);
  }
  const emailHistory = (kind, id) => db.all('SELECT to_addr, cc_addr, subject, attached, sent_by, sent_at FROM email_log WHERE kind=? AND ref_id=? ORDER BY id DESC', [kind, id]);

  /** Sends one branded email through the account saved in Settings → Email, and records it. */
  async function deliver({ to, cc = [], subject, html, text, attachment = null, log = null, user }) {
    if (!sendMail) throw new HttpError(501, "Sending email isn't available on this hosting. Use Download PDF and attach it to your own email.");
    const s = await getSettings({ secrets: true });
    if (!s.smtp_user || !s.smtp_pass) throw new HttpError(400, "Email isn't set up yet. An admin can add the Gmail address and app password in Settings → Email.");
    const message = {
      from: { name: s.email_from_name || s.company_name || 'Gravity Contractors Ltd.', address: s.smtp_user },
      to, cc: cc.length ? cc : undefined, replyTo: s.company_email || undefined, subject, html, text,
      attachments: [{ filename: 'logo.png', content: Uint8Array.from(atob(LOGO_PNG_BASE64), ch => ch.charCodeAt(0)), contentType: 'image/png', cid: 'gc-logo' }, ...(attachment ? [attachment] : [])]
    };
    try { await sendMail({ host: s.smtp_host || 'smtp.gmail.com', port: s.smtp_port || 465, user: s.smtp_user, pass: s.smtp_pass }, message); }
    catch (e) {
      const auth = e.code === 'EAUTH' || /\b535\b|Username and Password|BadCredentials|Invalid login/i.test(String(e.message));
      console.error('Email failed:', e.code, e.message);
      throw new HttpError(auth ? 400 : 502, auth ? 'The email account rejected the sign-in. Check the Gmail address and app password in Settings → Email.' : `The email couldn't be sent (${e.code || 'connection problem'}). Please try again in a minute.`);
    }
    if (log) await db.run('INSERT INTO email_log (kind, ref_id, to_addr, cc_addr, subject, attached, sent_by, sent_at) VALUES (?,?,?,?,?,?,?,?)',
      [log.kind, log.id, to.join(', '), cc.join(', ') || null, subject, attachment ? 1 : 0, user?.name || null, nowStamp()]);
  }

  // ---------- simple list/create/edit/delete resources ----------
  const like = q => `%${q.q || ''}%`;
  const RESOURCES = {
    customers: {
      fields: ['name', 'phone', 'email', 'address', 'city', 'postal_code', 'source', 'notes'], required: ['name'],
      list: q => db.all(`
        SELECT c.*, (SELECT COUNT(*) FROM jobs j WHERE j.customer_id=c.id) job_count,
          (SELECT COALESCE(SUM(final_price),0) FROM jobs j WHERE j.customer_id=c.id AND j.status='completed') lifetime_value,
          (SELECT MAX(scheduled_at) FROM jobs j WHERE j.customer_id=c.id) last_job
        FROM customers c WHERE (:q = '' OR c.name LIKE :like OR c.phone LIKE :like OR c.email LIKE :like OR c.address LIKE :like OR c.city LIKE :like OR c.postal_code LIKE :like)
        ORDER BY c.name COLLATE NOCASE`, { q: q.q || '', like: like(q) })
    },
    leads: {
      fields: ['name', 'phone', 'email', 'address', 'city', 'postal_code', 'service', 'source', 'campaign_id', 'status', 'estimate', 'follow_up_date', 'notes'], required: ['name'],
      list: q => db.all(`
        SELECT l.*, cp.name campaign_name FROM leads l LEFT JOIN campaigns cp ON cp.id=l.campaign_id
        WHERE (:status = '' OR l.status = :status) AND (:q = '' OR l.name LIKE :like OR l.phone LIKE :like OR l.email LIKE :like OR l.city LIKE :like)
        ORDER BY CASE l.status WHEN 'new' THEN 0 WHEN 'contacted' THEN 1 WHEN 'quoted' THEN 2 ELSE 3 END, l.created_at DESC`,
      { status: q.status || '', q: q.q || '', like: like(q) })
    },
    jobs: {
      fields: ['customer_id', 'service', 'address', 'city', 'postal_code', 'scheduled_at', 'duration_min', 'status', 'quoted_price', 'final_price', 'crew', 'notes'], required: ['customer_id', 'scheduled_at'],
      list: q => db.all(`
        SELECT j.*, c.name customer_name, c.phone customer_phone,
          (SELECT id FROM invoices i WHERE i.job_id=j.id LIMIT 1) invoice_id
        FROM jobs j JOIN customers c ON c.id=j.customer_id
        WHERE (:status = '' OR j.status = :status)
          AND (:from = '' OR substr(j.scheduled_at,1,10) >= :from) AND (:to = '' OR substr(j.scheduled_at,1,10) <= :to)
          AND (:q = '' OR c.name LIKE :like OR j.city LIKE :like OR j.address LIKE :like OR j.service LIKE :like)
        ORDER BY j.scheduled_at ${q.order === 'asc' ? 'ASC' : 'DESC'}`,
      { status: q.status || '', from: q.from || '', to: q.to || '', q: q.q || '', like: like(q) }),
      async beforeSave(data, existing) {
        const status = data.status ?? existing?.status;
        if (status === 'completed' && !existing?.completed_at && !data.completed_at) data.completed_at = nowMinute();
        if (status && status !== 'completed') data.completed_at = null;
        if (status === 'completed' && (data.final_price ?? existing?.final_price) == null) data.final_price = data.quoted_price ?? existing?.quoted_price ?? 0;
        if (!data.address && !existing && data.customer_id) {
          const c = await db.get('SELECT address, city, postal_code FROM customers WHERE id=?', [data.customer_id]);
          if (c) { data.address = c.address; data.city = data.city || c.city; data.postal_code = data.postal_code || c.postal_code; }
        }
      }
    },
    expenses: {
      fields: ['date', 'category', 'vendor', 'description', 'amount', 'job_id'], required: ['date', 'amount'],
      list: q => db.all(`
        SELECT e.*, c.name job_customer FROM expenses e LEFT JOIN jobs j ON j.id=e.job_id LEFT JOIN customers c ON c.id=j.customer_id
        WHERE (:from = '' OR e.date >= :from) AND (:to = '' OR e.date <= :to) AND (:category = '' OR e.category = :category)
          AND (:q = '' OR e.vendor LIKE :like OR e.description LIKE :like)
        ORDER BY e.date DESC, e.id DESC`,
      { from: q.from || '', to: q.to || '', category: q.category || '', q: q.q || '', like: like(q) })
    },
    campaigns: {
      fields: ['name', 'channel', 'start_date', 'end_date', 'spend', 'notes'], required: ['name'],
      list: () => db.all(`
        SELECT cp.*, (SELECT COUNT(*) FROM leads l WHERE l.campaign_id=cp.id) lead_count,
          (SELECT COUNT(*) FROM leads l WHERE l.campaign_id=cp.id AND l.status='won') won_count,
          (SELECT COALESCE(SUM(j.final_price),0) FROM leads l JOIN jobs j ON j.customer_id=l.customer_id AND j.status='completed' WHERE l.campaign_id=cp.id) revenue
        FROM campaigns cp ORDER BY COALESCE(cp.start_date, cp.created_at) DESC`)
    }
  };

  // ---------- dashboard & reports ----------
  async function dashboard(q) {
    const t = today(), now = nowMinute();
    const [from, to] = periodRange(q.period || 'month', q.from, q.to);
    // Next job: a job in progress first, then the next one still to start, then any job from earlier today
    // that's still open (booked but not yet marked completed). Jobs from previous days are reported separately.
    const nextJob = await db.get(`SELECT j.*, c.name customer_name FROM jobs j JOIN customers c ON c.id=j.customer_id
      WHERE j.status IN ('booked','in_progress') AND substr(j.scheduled_at,1,10) >= ?
      ORDER BY CASE WHEN j.status='in_progress' THEN 0 WHEN j.scheduled_at >= ? THEN 1 ELSE 2 END, j.scheduled_at LIMIT 1`, [t, now]);
    const todaysJobs = await db.all(`SELECT j.*, c.name customer_name FROM jobs j JOIN customers c ON c.id=j.customer_id
      WHERE substr(j.scheduled_at,1,10)=? AND j.status != 'cancelled' ORDER BY j.scheduled_at`, [t]);
    const leadsInPeriod = await one(`SELECT COUNT(*) FROM leads WHERE substr(created_at,1,10) BETWEEN ? AND ?`, [from, to]);
    const wonInPeriod = await one(`SELECT COUNT(*) FROM leads WHERE status='won' AND substr(created_at,1,10) BETWEEN ? AND ?`, [from, to]);
    const collected = await one(`SELECT COALESCE(SUM(amount),0) FROM payments WHERE date BETWEEN ? AND ?`, [from, to]);
    const expenses = await one(`SELECT COALESCE(SUM(amount),0) FROM expenses WHERE date BETWEEN ? AND ?`, [from, to]);
    const out = {
      range: { from, to }, nextJob, todaysJobs,
      totals: {
        customers: await one('SELECT COUNT(*) FROM customers'),
        openLeads: await one(`SELECT COUNT(*) FROM leads WHERE status NOT IN ('won','lost')`),
        newLeads: await one(`SELECT COUNT(*) FROM leads WHERE status='new'`),
        followUpsDue: await one(`SELECT COUNT(*) FROM leads WHERE status NOT IN ('won','lost') AND follow_up_date IS NOT NULL AND follow_up_date <= ?`, [t]),
        todaysJobs: todaysJobs.length,
        upcomingJobs: await one(`SELECT COUNT(*) FROM jobs WHERE status IN ('booked','in_progress') AND substr(scheduled_at,1,10) > ?`, [t]),
        completedJobs: await one(`SELECT COUNT(*) FROM jobs WHERE status='completed'`),
        overdueJobs: await one(`SELECT COUNT(*) FROM jobs WHERE status IN ('booked','in_progress') AND substr(scheduled_at,1,10) < ?`, [t]),
        generatedRevenue: await one(`SELECT COALESCE(SUM(final_price),0) FROM jobs WHERE status='completed'`),
        expectedRevenue: await one(`SELECT COALESCE(SUM(quoted_price),0) FROM jobs WHERE status IN ('booked','in_progress')`),
        quotesPending: await one(`SELECT COUNT(*) FROM quotes WHERE status='sent' AND (valid_until IS NULL OR valid_until >= ?)`, [t]),
        quotesPendingValue: await one(`SELECT COALESCE(SUM(subtotal),0) FROM quotes WHERE status='sent' AND (valid_until IS NULL OR valid_until >= ?)`, [t]),
        outstanding: await one(`SELECT COALESCE(SUM(i.total - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id=i.id),0)),0) FROM invoices i WHERE i.status IN ('sent','partial')`)
      },
      period: {
        jobsScheduled: await one(`SELECT COUNT(*) FROM jobs WHERE status != 'cancelled' AND substr(scheduled_at,1,10) BETWEEN ? AND ?`, [from, to]),
        jobsCompleted: await one(`SELECT COUNT(*) FROM jobs WHERE status='completed' AND substr(completed_at,1,10) BETWEEN ? AND ?`, [from, to]),
        newLeads: leadsInPeriod,
        conversionRate: leadsInPeriod ? (wonInPeriod / leadsInPeriod) * 100 : 0,
        collected,
        invoiced: await one(`SELECT COALESCE(SUM(total),0) FROM invoices WHERE status != 'void' AND issue_date BETWEEN ? AND ?`, [from, to]),
        expenses,
        profit: collected - expenses
      }
    };
    for (const grp of [out.totals, out.period]) for (const k in grp) grp[k] = round2(grp[k]);
    return out;
  }

  async function reports(q) {
    const [from, to] = periodRange(q.period || 'year', q.from, q.to);
    const months = lastMonths(12);
    const byMonth = async sql => { const m = Object.fromEntries((await db.all(sql, [months[0]])).map(r => [r.m, r.v])); return months.map(k => ({ month: k, value: round2(m[k] || 0) })); };
    return {
      range: { from, to },
      monthlyCollected: await byMonth(`SELECT substr(date,1,7) m, SUM(amount) v FROM payments WHERE substr(date,1,7) >= ? GROUP BY m`),
      monthlyExpenses: await byMonth(`SELECT substr(date,1,7) m, SUM(amount) v FROM expenses WHERE substr(date,1,7) >= ? GROUP BY m`),
      monthlyJobs: await byMonth(`SELECT substr(completed_at,1,7) m, COUNT(*) v FROM jobs WHERE status='completed' AND substr(completed_at,1,7) >= ? GROUP BY m`),
      byService: await db.all(`SELECT COALESCE(service,'—') label, COUNT(*) jobs, COALESCE(SUM(final_price),0) revenue FROM jobs
        WHERE status='completed' AND substr(completed_at,1,10) BETWEEN ? AND ? GROUP BY label ORDER BY revenue DESC`, [from, to]),
      byCity: await db.all(`SELECT COALESCE(NULLIF(TRIM(REPLACE(city,',','')),''),'—') label, COUNT(*) jobs, COALESCE(SUM(final_price),0) revenue FROM jobs
        WHERE status='completed' AND substr(completed_at,1,10) BETWEEN ? AND ? GROUP BY label COLLATE NOCASE ORDER BY revenue DESC LIMIT 15`, [from, to]),
      expenseByCategory: await db.all(`SELECT COALESCE(category,'—') label, COUNT(*) n, SUM(amount) amount FROM expenses
        WHERE date BETWEEN ? AND ? GROUP BY label ORDER BY amount DESC`, [from, to]),
      leadSources: await db.all(`SELECT COALESCE(source,'—') label, COUNT(*) leads, SUM(status='won') won FROM leads
        WHERE substr(created_at,1,10) BETWEEN ? AND ? GROUP BY label ORDER BY leads DESC`, [from, to]),
      topCustomers: await db.all(`SELECT c.id, c.name, COUNT(j.id) jobs, SUM(j.final_price) revenue FROM jobs j JOIN customers c ON c.id=j.customer_id
        WHERE j.status='completed' AND substr(j.completed_at,1,10) BETWEEN ? AND ? GROUP BY c.id ORDER BY revenue DESC LIMIT 10`, [from, to])
    };
  }

  // ---------- sign-in, sessions, brute-force protection ----------
  async function currentUser(token) {
    if (!token) return null;
    return db.get(`SELECT u.id, u.name, u.email, u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires_at > ?`, [token, Date.now()]);
  }
  async function startSession(ctx, userId) {
    const token = randomToken(32);
    await db.run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)', [token, userId, Date.now() + SESSION_DAYS * 864e5]);
    ctx.cookies.push(`gc_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${ctx.https ? '; Secure' : ''}`);
  }
  // Too many wrong passwords for one email (8) or from one connection (25) within 15 minutes pauses sign-in for 15 minutes.
  // Stored in the database so it holds across every Cloudflare server.
  async function tooMany(key, max) {
    const f = await db.get('SELECT count, first FROM login_failures WHERE key=?', [key]);
    return !!f && Date.now() - f.first < LOCK_MS && f.count >= max;
  }
  async function recordFailure(key) {
    const now = Date.now();
    const f = await db.get('SELECT first FROM login_failures WHERE key=?', [key]);
    if (!f || now - f.first >= LOCK_MS) await db.run('INSERT INTO login_failures (key, count, first) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count=1, first=excluded.first', [key, now]);
    else await db.run('UPDATE login_failures SET count=count+1 WHERE key=?', [key]);
  }
  const housekeeping = () => Promise.all([
    db.run('DELETE FROM login_failures WHERE first < ?', [Date.now() - LOCK_MS]),
    db.run('DELETE FROM sessions WHERE expires_at < ?', [Date.now()])
  ]);

  // ---------- the API ----------
  async function api(ctx) {
    const { method, url, body } = ctx;
    const parts = url.pathname.split('/').filter(Boolean).slice(1); // drop 'api'
    const q = Object.fromEntries(url.searchParams);
    const [a, b, c] = parts;

    // --- auth (no sign-in needed) ---
    if (a === 'auth') {
      const userCount = await one('SELECT COUNT(*) FROM users');
      if (b === 'status') return { needsSetup: userCount === 0, setupCodeRequired: userCount === 0 && !!setupCode, setupLocked: userCount === 0 && SETUP_LOCKED, user: await currentUser(ctx.token), company: (await getSettings()).company_name };
      if (b === 'setup' && method === 'POST') {
        if (userCount > 0) throw new HttpError(403, 'Already set up');
        if (SETUP_LOCKED) throw new HttpError(403, 'Setup is locked. Set the SETUP_CODE secret on the server first.');
        const ipKey = 'setup:' + ctx.ip;
        if (await tooMany(ipKey, 10)) throw LOCKED();
        if (setupCode && !safeEqual(body.setup_code, setupCode)) { await recordFailure(ipKey); throw new HttpError(403, 'Incorrect setup code'); }
        if (!body.name || !body.email || !body.password || String(body.password).length < 8) bad('Name, email and a password of at least 8 characters are required');
        const id = await insertRow('users', { name: body.name, email: String(body.email).trim().toLowerCase(), password_hash: await hashPassword(String(body.password)), role: 'admin' });
        await startSession(ctx, id); return { ok: true };
      }
      if (b === 'login' && method === 'POST') {
        await housekeeping();
        const email = String(body.email || '').trim().toLowerCase();
        const ipKey = 'ip:' + ctx.ip, emailKey = 'email:' + email;
        if (await tooMany(ipKey, 25) || await tooMany(emailKey, 8)) throw LOCKED();
        const u = await db.get('SELECT * FROM users WHERE email=?', [email]);
        const check = u ? await checkPassword(String(body.password || ''), u.password_hash) : { ok: false };
        if (!check.ok) { await recordFailure(ipKey); await recordFailure(emailKey); throw new HttpError(401, 'Incorrect email or password'); }
        if (check.upgrade) await db.run('UPDATE users SET password_hash=? WHERE id=?', [await hashPassword(String(body.password)), u.id]);
        await db.run('DELETE FROM login_failures WHERE key=?', [emailKey]);
        await startSession(ctx, u.id); return { ok: true };
      }
      if (b === 'logout' && method === 'POST') {
        if (ctx.token) await db.run('DELETE FROM sessions WHERE token=?', [ctx.token]);
        ctx.cookies.push(`gc_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${ctx.https ? '; Secure' : ''}`); return { ok: true };
      }
      throw new HttpError(404, 'Not found');
    }

    // --- client quote link (no sign-in; the long random token in the link is the key) ---
    if (a === 'public' && b === 'quotes' && c) {
      const qt = await getQuote('q.token=?', c);
      if (!qt || qt.status === 'draft') throw new HttpError(404, 'This quote link is not valid.');
      if (method === 'GET' && parts[3] === 'pdf') return pdfDownload(quoteDocData(qt, await getSettings()), docFilename('Quote', qt.number, await getSettings()));
      if (method === 'GET') {
        const { token, customer_id, lead_id, job_id, invoice_id, ...safe } = qt;
        const s = await getSettings();
        return { quote: safe, company: { company_name: s.company_name, company_phone: s.company_phone, company_email: s.company_email, company_address: s.company_address, hst_number: s.hst_number } };
      }
      if (method === 'POST' && parts[3] === 'respond') {
        const key = 'respond:' + ctx.ip;
        if (await tooMany(key, 20)) throw LOCKED();
        await recordFailure(key); // counts every reply attempt — a client only ever needs one or two
        if (qt.status !== 'sent' || qt.display_status === 'expired') bad(qt.display_status === 'expired' ? 'This quote has expired — please contact us for an updated price.' : 'This quote has already been answered.');
        const action = body.action === 'accept' ? 'accepted' : body.action === 'decline' ? 'declined' : bad('Unknown action');
        const name = String(body.name || '').trim().slice(0, 200);
        if (action === 'accepted' && name.length < 2) bad('Please type your full name to accept.');
        await db.run(`UPDATE quotes SET status=?, responded_at=?, responded_by=?, client_note=? WHERE id=?`, [action, nowStamp(), name || null, String(body.note || '').slice(0, 2000) || null, qt.id]);
        return { ok: true, status: action };
      }
      throw new HttpError(405, 'Method not allowed');
    }

    // --- everything below needs a signed-in user ---
    const user = await currentUser(ctx.token);
    if (!user) throw new HttpError(401, 'Please sign in');
    const id = b && /^\d+$/.test(b) ? Number(b) : null;

    if (a === 'dashboard') return dashboard(q);
    if (a === 'reports') return reports(q);
    if (a === 'lookups') return {
      settings: await getSettings(),
      customers: await db.all('SELECT id, name, address, city, postal_code, phone, email FROM customers ORDER BY name COLLATE NOCASE'),
      campaigns: await db.all('SELECT id, name FROM campaigns ORDER BY created_at DESC'),
      leads: await db.all(`SELECT id, name, city, address, postal_code, phone, email, service FROM leads WHERE status NOT IN ('won','lost') AND customer_id IS NULL ORDER BY created_at DESC`)
    };

    if (a === 'settings') {
      if (method === 'GET') return getSettings();
      if (method === 'PUT') {
        if (user.role !== 'admin') throw new HttpError(403, 'Admins only');
        for (const [k, v] of Object.entries(body)) {
          if (!(k in DEFAULT_SETTINGS)) continue; // only known settings can be changed
          if (SECRET_SETTINGS.includes(k) && !String(v ?? '').trim()) continue; // blank = keep the saved password
          await db.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [k, typeof v === 'string' ? v : JSON.stringify(v)]);
        }
        return getSettings();
      }
    }

    if (a === 'users') {
      if (method === 'GET') return db.all('SELECT id, name, email, role, created_at FROM users ORDER BY id');
      if (method === 'PUT' && b === 'me') {
        const data = pick(body, ['name', 'email']);
        if (data.email) data.email = String(data.email).trim().toLowerCase();
        if (body.password) {
          if (String(body.password).length < 8) bad('Password must be at least 8 characters');
          data.password_hash = await hashPassword(String(body.password));
          // changing your password signs out every other device
          await db.run('DELETE FROM sessions WHERE user_id=? AND token != ?', [user.id, ctx.token]);
        }
        await updateRow('users', user.id, data); return { ok: true };
      }
      if (user.role !== 'admin') throw new HttpError(403, 'Admins only');
      if (method === 'POST') {
        if (!body.name || !body.email || !body.password || String(body.password).length < 8) bad('Name, email and a password of at least 8 characters are required');
        return { id: await insertRow('users', { name: body.name, email: String(body.email).trim().toLowerCase(), role: body.role === 'admin' ? 'admin' : 'staff', password_hash: await hashPassword(String(body.password)) }) };
      }
      if (method === 'PUT' && id) {
        // admin: reset a team member's password and/or change their role
        if (!await db.get('SELECT id FROM users WHERE id=?', [id])) throw new HttpError(404, 'User not found');
        const data = {};
        if (body.role) { if (id === user.id && body.role !== 'admin') bad("You can't remove your own admin access"); data.role = body.role === 'admin' ? 'admin' : 'staff'; }
        if (body.password) {
          if (String(body.password).length < 8) bad('Password must be at least 8 characters');
          data.password_hash = await hashPassword(String(body.password));
          await db.run('DELETE FROM sessions WHERE user_id=?', [id]);
        }
        await updateRow('users', id, data); return { ok: true };
      }
      if (method === 'DELETE' && id) {
        if (id === user.id) bad("You can't delete yourself");
        await db.run('DELETE FROM sessions WHERE user_id=?', [id]);
        await db.run('DELETE FROM users WHERE id=?', [id]); return { ok: true };
      }
    }

    if (a === 'backup' && method === 'GET') {
      // admin: download a complete copy of all business data as one file
      if (user.role !== 'admin') throw new HttpError(403, 'Admins only');
      const tables = {};
      for (const t of BACKUP_TABLES) tables[t] = await db.all(`SELECT * FROM ${t}`);
      tables.settings = tables.settings.filter(r => !SECRET_SETTINGS.includes(r.key)); // the email password stays out of backups
      return { __download: JSON.stringify({ app: 'gravity-contractors-crm', format: 1, exported_at: nowStamp(), tables }, null, 1), filename: `gravity-crm-backup-${today()}.json`, type: 'application/json' };
    }

    if (a === 'email' && b === 'test' && method === 'POST') {
      if (user.role !== 'admin') throw new HttpError(403, 'Admins only');
      const to = parseEmails(body.to, 'recipient'); if (!to.length) bad('Enter an address to send the test to');
      const s = await getSettings();
      const { html, text } = brandedEmail({ company: s, heading: 'Email is working', message: `This is a test message from your ${s.company_name || 'Gravity Contractors'} CRM.\n\nQuotes and invoices you send will look like this, with the PDF attached.`, summary: [['Sent from', s.smtp_user || ''], ['Sent by', user.name]] });
      await deliver({ to, subject: `Test email from ${s.company_name || 'Gravity Contractors'} CRM`, html, text, user });
      return { ok: true };
    }

    if (a === 'calendar') {
      return db.all(`SELECT j.id, j.scheduled_at, j.status, j.service, j.city, j.address, j.postal_code, c.name customer_name
        FROM jobs j JOIN customers c ON c.id=j.customer_id WHERE substr(j.scheduled_at,1,10) BETWEEN ? AND ? ORDER BY j.scheduled_at`, [q.from || '', q.to || '']);
    }

    // --- special actions ---
    if (a === 'customers' && id && method === 'GET') {
      const cu = await db.get('SELECT * FROM customers WHERE id=?', [id]);
      if (!cu) throw new HttpError(404, 'Customer not found');
      cu.jobs = await db.all('SELECT * FROM jobs WHERE customer_id=? ORDER BY scheduled_at DESC', [id]);
      cu.invoices = await db.all(INVOICE_SELECT() + ' WHERE i.customer_id=? ORDER BY i.issue_date DESC', [id]);
      cu.leads = await db.all('SELECT * FROM leads WHERE customer_id=? ORDER BY created_at DESC', [id]);
      return cu;
    }

    if (a === 'leads' && id && c === 'convert' && method === 'POST') {
      return db.tx(async () => {
        const l = await db.get('SELECT * FROM leads WHERE id=?', [id]);
        if (!l) throw new HttpError(404, 'Lead not found');
        const customerId = l.customer_id || await insertRow('customers', { name: l.name, phone: l.phone, email: l.email, address: l.address, city: l.city, postal_code: l.postal_code, source: l.source, notes: l.notes });
        await db.run(`UPDATE leads SET status='won', customer_id=?, converted_at=? WHERE id=?`, [customerId, nowStamp(), id]);
        const jobId = body.scheduled_at ? await insertRow('jobs', { customer_id: customerId, service: body.service || l.service, address: l.address, city: l.city, postal_code: l.postal_code, scheduled_at: body.scheduled_at, quoted_price: Number(body.quoted_price ?? l.estimate ?? 0), status: 'booked' }) : null;
        return { customer_id: customerId, job_id: jobId };
      });
    }

    if (a === 'jobs' && id && c === 'invoice' && method === 'POST') {
      return db.tx(async () => {
        const j = await db.get('SELECT * FROM jobs WHERE id=?', [id]);
        if (!j) throw new HttpError(404, 'Job not found');
        const existing = await db.get('SELECT id FROM invoices WHERE job_id=?', [id]);
        if (existing) return { id: existing.id };
        const s = await getSettings();
        const calc = computeInvoice([{ description: `${j.service || 'Service'} — ${[j.address, j.city].filter(Boolean).join(', ')}`, qty: 1, unit_price: j.final_price ?? j.quoted_price ?? 0 }], s.tax_rate);
        return { id: await insertRow('invoices', { number: await nextInvoiceNumber(s), customer_id: j.customer_id, job_id: j.id, title: j.service || null, issue_date: today(), due_date: addDays(today(), Number(s.invoice_terms_days || 14)), items: JSON.stringify(calc.items), tax_rate: Number(s.tax_rate), subtotal: calc.subtotal, tax: calc.tax, total: calc.total, status: 'draft' }) };
      });
    }

    if (a === 'invoices') {
      if (method === 'GET' && !id) {
        return db.all(`SELECT * FROM (${INVOICE_SELECT()}) WHERE (:status = '' OR display_status = :status)
          AND (:q = '' OR number LIKE :like OR customer_name LIKE :like) ORDER BY issue_date DESC, id DESC`, { status: q.status || '', q: q.q || '', like: like(q) });
      }
      if (method === 'GET' && id && !c) {
        const inv = await loadInvoice(id);
        if (!inv) throw new HttpError(404, 'Invoice not found');
        inv.emails = await emailHistory('invoice', id);
        inv.template = invoiceTemplate(inv, await getSettings());
        return inv;
      }
      if (method === 'GET' && id && c === 'pdf') {
        const inv = await loadInvoice(id);
        if (!inv) throw new HttpError(404, 'Invoice not found');
        const s = await getSettings();
        return { __download: await buildInvoicePdf(invoiceTemplate(inv, s)), filename: docFilename('Invoice', inv.number, s), type: 'application/pdf' };
      }
      if (method === 'POST' && id && c === 'email') {
        const inv = await loadInvoice(id);
        if (!inv) throw new HttpError(404, 'Invoice not found');
        if (inv.status === 'void') bad('This invoice is void — it cannot be emailed');
        const s = await getSettings();
        const to = parseEmails(body.to, 'recipient'); if (!to.length) bad("Enter the client's email address");
        const cc = parseEmails(body.cc, 'CC');
        const balance = round2(inv.total - inv.amount_paid);
        const filename = docFilename('Invoice', inv.number, s);
        const attach = body.attach !== false;
        const subject = String(body.subject || `Invoice ${inv.number} from ${s.company_name}`).slice(0, 200);
        const { html, text } = brandedEmail({
          company: s, heading: `Invoice ${inv.number}`, message: body.message || '',
          preheader: `Invoice ${inv.number}: ${money(balance)} due${inv.due_date ? ` by ${fmtDate(inv.due_date)}` : ''}`,
          summary: [['Invoice', inv.number], ['Invoice date', fmtDate(inv.issue_date)], ...(inv.due_date ? [['Due date', fmtDate(inv.due_date)]] : []),
            ['Total (incl. HST)', money(inv.total)], ...(inv.amount_paid > 0 ? [['Paid', money(inv.amount_paid)]] : []), [balance > 0 ? 'Balance due' : 'Balance', money(balance), true]],
          attachmentName: attach ? filename : ''
        });
        await deliver({ to, cc, subject, html, text, user, log: { kind: 'invoice', id },
          attachment: attach ? { filename, content: await buildInvoicePdf(invoiceTemplate(inv, s)), contentType: 'application/pdf' } : null });
        if (inv.status === 'draft') await db.run(`UPDATE invoices SET status='sent' WHERE id=?`, [id]);
        return { ok: true, to };
      }
      if ((method === 'POST' && !id) || (method === 'PUT' && id && !c)) {
        const s = await getSettings();
        const data = pick(body, ['customer_id', 'job_id', 'title', 'issue_date', 'due_date', 'tax_rate', 'status', 'notes', 'number']);
        if (method === 'POST' && !data.customer_id) bad('Customer is required');
        const taxRate = data.tax_rate ?? (id ? (await db.get('SELECT tax_rate FROM invoices WHERE id=?', [id]))?.tax_rate : s.tax_rate);
        if ('items' in body || method === 'POST') {
          const calc = computeInvoice(body.items, taxRate);
          Object.assign(data, { items: JSON.stringify(calc.items), subtotal: calc.subtotal, tax: calc.tax, total: calc.total });
        }
        if (method === 'POST') {
          data.number = data.number || await nextInvoiceNumber(s);
          data.issue_date = data.issue_date || today();
          data.tax_rate = Number(taxRate);
          return { id: await insertRow('invoices', data) };
        }
        await updateRow('invoices', id, data); await refreshInvoiceStatus(id); return { id };
      }
      if (method === 'POST' && id && c === 'payments') {
        const amt = round2(body.amount); if (!(amt > 0)) bad('Enter a payment amount');
        if (!await db.get('SELECT id FROM invoices WHERE id=?', [id])) throw new HttpError(404, 'Invoice not found');
        await insertRow('payments', { invoice_id: id, amount: amt, date: body.date || today(), method: body.method || null, notes: body.notes || null });
        await refreshInvoiceStatus(id); return { ok: true };
      }
      if (method === 'DELETE' && id) { await deleteRow('invoices', id); return { ok: true }; }
    }
    if (a === 'payments' && method === 'DELETE' && id) {
      const p = await db.get('SELECT invoice_id FROM payments WHERE id=?', [id]);
      await db.run('DELETE FROM payments WHERE id=?', [id]); if (p) await refreshInvoiceStatus(p.invoice_id); return { ok: true };
    }

    // --- quotes ---
    if (a === 'quotes') {
      if (method === 'GET' && !id) {
        return db.all(`SELECT * FROM (${QUOTE_SELECT()}) WHERE (:status = '' OR display_status = :status)
          AND (:q = '' OR number LIKE :like OR client_name LIKE :like OR title LIKE :like OR client_city LIKE :like) ORDER BY issue_date DESC, id DESC`,
        { status: q.status || '', q: q.q || '', like: like(q) });
      }
      if (method === 'GET' && id && !c) {
        const qt = await getQuote('q.id=?', id);
        if (!qt) throw new HttpError(404, 'Quote not found');
        qt.job = qt.job_id ? await db.get('SELECT id, scheduled_at, status FROM jobs WHERE id=?', [qt.job_id]) : null;
        qt.invoice = qt.invoice_id ? await db.get('SELECT id, number FROM invoices WHERE id=?', [qt.invoice_id]) : null;
        qt.emails = await emailHistory('quote', id);
        return qt;
      }
      if (method === 'GET' && id && c === 'pdf') {
        const qt = await getQuote('q.id=?', id);
        if (!qt) throw new HttpError(404, 'Quote not found');
        const s = await getSettings();
        return pdfDownload(quoteDocData(qt, s), docFilename('Quote', qt.number, s));
      }
      if (method === 'POST' && id && c === 'email') {
        const qt = await getQuote('q.id=?', id);
        if (!qt) throw new HttpError(404, 'Quote not found');
        const s = await getSettings();
        const to = parseEmails(body.to, 'recipient'); if (!to.length) bad("Enter the client's email address");
        const cc = parseEmails(body.cc, 'CC');
        const filename = docFilename('Quote', qt.number, s);
        const attach = body.attach !== false;
        const deposit = qt.deposit_percent > 0 ? round2(qt.total * qt.deposit_percent / 100) : 0;
        const subject = String(body.subject || `Your quote ${qt.number} from ${s.company_name}`).slice(0, 200);
        const open = ['draft', 'sent'].includes(qt.status) && qt.display_status !== 'expired';
        const { html, text } = brandedEmail({
          company: s, heading: qt.title ? `Your quote: ${qt.title}` : `Your quote ${qt.number}`, message: body.message || '',
          preheader: `Quote ${qt.number}: ${money(qt.total)} including HST`,
          summary: [['Quote', qt.number], ...(qt.valid_until ? [['Valid until', fmtDate(qt.valid_until)]] : []), ['Subtotal', money(qt.subtotal)], [`HST (${qt.tax_rate}%)`, money(qt.tax)],
            ...(deposit ? [[`Deposit to book (${qt.deposit_percent}%)`, money(deposit)]] : []), ['Total', money(qt.total), true]],
          button: open ? { label: 'View & accept your quote', url: `${ctx.url.origin}/q/${qt.token}` } : null,
          attachmentName: attach ? filename : ''
        });
        await deliver({ to, cc, subject, html, text, user, log: { kind: 'quote', id },
          attachment: attach ? { filename, content: await buildDocumentPdf(quoteDocData(qt, s)), contentType: 'application/pdf' } : null });
        await markQuoteSent(qt);
        return { ok: true, to };
      }
      if ((method === 'POST' && !id) || (method === 'PUT' && id && !c)) {
        const s = await getSettings();
        const existing = id ? await db.get('SELECT * FROM quotes WHERE id=?', [id]) : null;
        if (id && !existing) throw new HttpError(404, 'Quote not found');
        const data = pick(body, ['customer_id', 'lead_id', 'client_name', 'client_email', 'client_phone', 'client_address', 'client_city', 'client_postal', 'title', 'issue_date', 'valid_until', 'tax_rate', 'deposit_percent', 'status', 'scope', 'terms', 'number']);
        // fill client details from the linked customer / lead when not typed in
        const src = data.customer_id ? await db.get('SELECT name, email, phone, address, city, postal_code FROM customers WHERE id=?', [data.customer_id])
          : data.lead_id ? await db.get('SELECT name, email, phone, address, city, postal_code FROM leads WHERE id=?', [data.lead_id]) : null;
        if (src) {
          for (const k of ['name', 'email', 'phone', 'address', 'city']) if (data['client_' + k] == null) data['client_' + k] = src[k];
          if (data.client_postal == null) data.client_postal = src.postal_code;
        }
        if (!id && !data.client_name) bad('Client name is required');
        const taxRate = data.tax_rate ?? existing?.tax_rate ?? s.tax_rate;
        if ('items' in body || !id) {
          const calc = computeInvoice(body.items, taxRate);
          Object.assign(data, { items: JSON.stringify(calc.items), subtotal: calc.subtotal, tax: calc.tax, total: calc.total });
        }
        if (data.status === 'sent' && existing?.status !== 'sent') data.sent_at = nowStamp();
        if (['accepted', 'declined'].includes(data.status) && existing?.status !== data.status) { data.responded_at = nowStamp(); data.responded_by = `Marked by ${user.name}`; }
        if (!id) {
          data.number = data.number || await nextNumber('quotes', s.quote_prefix || 'Q-');
          data.token = randomToken(18, 'url');
          data.issue_date = data.issue_date || today();
          data.valid_until = data.valid_until || addDays(today(), Number(s.quote_valid_days || 30));
          data.tax_rate = Number(taxRate);
          if (data.terms == null) data.terms = s.quote_terms;
          return { id: await insertRow('quotes', data) };
        }
        await updateRow('quotes', id, data);
        return { id };
      }
      if (method === 'POST' && id && c === 'send') {
        const qt = await db.get('SELECT * FROM quotes WHERE id=?', [id]);
        if (!qt) throw new HttpError(404, 'Quote not found');
        await markQuoteSent(qt);
        return { ok: true, token: qt.token };
      }
      if (method === 'POST' && id && c === 'job') {
        return db.tx(async () => {
          const qt = await db.get('SELECT * FROM quotes WHERE id=?', [id]);
          if (!qt) throw new HttpError(404, 'Quote not found');
          if (qt.job_id) return { id: qt.job_id };
          if (!body.scheduled_at) bad('Pick a date and time for the job');
          const cid = await quoteToCustomer(qt);
          const jobId = await insertRow('jobs', { customer_id: cid, service: body.service || null, address: qt.client_address, city: qt.client_city, postal_code: qt.client_postal, scheduled_at: body.scheduled_at, quoted_price: qt.subtotal, status: 'booked', notes: `From quote ${qt.number}${qt.title ? ` — ${qt.title}` : ''}` });
          await db.run(`UPDATE quotes SET job_id=?, status=CASE WHEN status IN ('draft','sent') THEN 'accepted' ELSE status END, responded_at=COALESCE(responded_at, ?) WHERE id=?`, [jobId, nowStamp(), id]);
          return { id: jobId };
        });
      }
      if (method === 'POST' && id && c === 'invoice') {
        return db.tx(async () => {
          const qt = await db.get('SELECT * FROM quotes WHERE id=?', [id]);
          if (!qt) throw new HttpError(404, 'Quote not found');
          if (qt.invoice_id) return { id: qt.invoice_id };
          const cid = await quoteToCustomer(qt);
          const s = await getSettings();
          const invId = await insertRow('invoices', { number: await nextInvoiceNumber(s), customer_id: cid, job_id: qt.job_id, title: qt.title || null, issue_date: today(), due_date: addDays(today(), Number(s.invoice_terms_days || 14)), items: qt.items, tax_rate: qt.tax_rate, subtotal: qt.subtotal, tax: qt.tax, total: qt.total, status: 'draft', notes: `Per quote ${qt.number}` });
          await db.run('UPDATE quotes SET invoice_id=? WHERE id=?', [invId, id]);
          return { id: invId };
        });
      }
      if (method === 'DELETE' && id) { await deleteRow('quotes', id); return { ok: true }; }
      throw new HttpError(405, 'Method not allowed');
    }

    // --- generic list / view / create / edit / delete ---
    const R = RESOURCES[a];
    if (!R) throw new HttpError(404, 'Not found');
    const table = a;
    if (method === 'GET' && !id) return R.list(q);
    if (method === 'GET' && id) {
      const row = await db.get(`SELECT * FROM ${table} WHERE id=?`, [id]);
      if (!row) throw new HttpError(404, 'Not found');
      if (table === 'jobs') {
        row.customer = await db.get('SELECT * FROM customers WHERE id=?', [row.customer_id]);
        row.invoice = await db.get('SELECT id, number FROM invoices WHERE job_id=?', [id]);
        row.expenses = await db.all('SELECT * FROM expenses WHERE job_id=?', [id]);
      }
      return row;
    }
    if (method === 'POST' && !id) {
      const data = pick(body, R.fields);
      for (const f of R.required) if (data[f] == null) bad(`${f.replace('_id', '').replace('_', ' ')} is required`);
      await R.beforeSave?.(data, null);
      return { id: await insertRow(table, data) };
    }
    if (method === 'PUT' && id) {
      const existing = await db.get(`SELECT * FROM ${table} WHERE id=?`, [id]);
      if (!existing) throw new HttpError(404, 'Not found');
      const data = pick(body, R.fields);
      await R.beforeSave?.(data, existing);
      await updateRow(table, id, data); return { id };
    }
    if (method === 'DELETE' && id) { await deleteRow(table, id); return { ok: true }; }
    throw new HttpError(405, 'Method not allowed');
  }

  /**
   * req: { method, url (URL), headers: { get(name) }, ip, https, text(): Promise<string> }
   * Only /api/* and /healthz come here; the adapters serve the web pages themselves.
   */
  async function handle(req) {
    const ctx = { method: req.method, url: req.url, ip: req.ip || '?', https: !!req.https, cookies: [], body: {} };
    const cookieHeader = req.headers.get('cookie') || '';
    const m = cookieHeader.split(';').map(s => s.trim()).find(s => s.startsWith('gc_session='));
    ctx.token = m ? decodeURIComponent(m.slice('gc_session='.length)) : null;
    const json = (status, data) => ({ status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, cookies: ctx.cookies, body: JSON.stringify(data) });
    try {
      if (req.url.pathname === '/healthz') return { status: 200, headers: { 'Content-Type': 'text/plain' }, cookies: [], body: 'ok' };
      await ready();
      if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
        const text = await req.text();
        if (text.length > 2e6) throw new HttpError(413, 'Body too large');
        if (text.trim()) { try { ctx.body = JSON.parse(text); } catch { bad('Invalid JSON'); } }
        if (!ctx.body || typeof ctx.body !== 'object' || Array.isArray(ctx.body)) bad('Invalid JSON');
      }
      const out = await api(ctx);
      if (out?.__download) return { status: 200, headers: { 'Content-Type': out.type, 'Content-Disposition': `attachment; filename="${out.filename}"`, 'Cache-Control': 'no-store' }, cookies: ctx.cookies, body: out.__download };
      return json(200, out ?? null);
    } catch (e) {
      const status = e.status || (/constraint/i.test(String(e.message)) ? 400 : 500);
      if (status === 500) console.error(e);
      const msg = status === 500 ? 'Server error' : /UNIQUE constraint/i.test(e.message) ? 'That already exists (it must be unique).' : e.message;
      return json(status, { error: msg });
    }
  }

  return { handle, ready };
}
