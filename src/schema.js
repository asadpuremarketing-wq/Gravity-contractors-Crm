// Database structure — shared by the local server (SQLite file) and Cloudflare (D1, which is SQLite too).
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'staff', created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`,
  `CREATE TABLE IF NOT EXISTS login_failures (key TEXT PRIMARY KEY, count INTEGER NOT NULL, first INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT, city TEXT, postal_code TEXT,
    source TEXT, notes TEXT, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS campaigns (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, channel TEXT, start_date TEXT, end_date TEXT,
    spend REAL DEFAULT 0, notes TEXT, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT, city TEXT, postal_code TEXT,
    service TEXT, source TEXT, campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'new', estimate REAL, follow_up_date TEXT, notes TEXT,
    customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL, created_at TEXT, converted_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    service TEXT, address TEXT, city TEXT, postal_code TEXT, scheduled_at TEXT NOT NULL, duration_min INTEGER DEFAULT 120,
    status TEXT NOT NULL DEFAULT 'booked', quoted_price REAL DEFAULT 0, final_price REAL,
    crew TEXT, notes TEXT, completed_at TEXT, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL, title TEXT,
    issue_date TEXT NOT NULL, due_date TEXT, items TEXT NOT NULL DEFAULT '[]', tax_rate REAL DEFAULT 13,
    subtotal REAL DEFAULT 0, tax REAL DEFAULT 0, total REAL DEFAULT 0, status TEXT NOT NULL DEFAULT 'draft',
    notes TEXT, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    amount REAL NOT NULL, date TEXT NOT NULL, method TEXT, notes TEXT)`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY, date TEXT NOT NULL, category TEXT, vendor TEXT, description TEXT,
    amount REAL NOT NULL, job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS quotes (
    id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, token TEXT NOT NULL UNIQUE,
    customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
    lead_id INTEGER REFERENCES leads(id) ON DELETE SET NULL,
    client_name TEXT NOT NULL, client_email TEXT, client_phone TEXT, client_address TEXT, client_city TEXT, client_postal TEXT,
    title TEXT, issue_date TEXT NOT NULL, valid_until TEXT, items TEXT NOT NULL DEFAULT '[]', tax_rate REAL DEFAULT 13,
    subtotal REAL DEFAULT 0, tax REAL DEFAULT 0, total REAL DEFAULT 0, deposit_percent REAL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft', scope TEXT, terms TEXT,
    sent_at TEXT, responded_at TEXT, responded_by TEXT, client_note TEXT,
    job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL, invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
    created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS email_log (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, to_addr TEXT NOT NULL, cc_addr TEXT,
    subject TEXT, attached INTEGER DEFAULT 1, sent_by TEXT, sent_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_email_ref ON email_log(kind, ref_id)`,
  `CREATE INDEX IF NOT EXISTS idx_jobs_sched ON jobs(scheduled_at)`,
  `CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status)`,
  `CREATE INDEX IF NOT EXISTS idx_pay_date ON payments(date)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`
];

// Columns added after the first release. On start-up, any that an existing database is missing are added
// (data is never touched). New databases get them straight from the CREATE TABLE statements above.
export const ADDED_COLUMNS = [['customers', 'postal_code'], ['leads', 'postal_code'], ['jobs', 'postal_code'], ['quotes', 'client_postal'], ['invoices', 'title']];

// Tables that carry a created_at stamp (set by the app in Ontario time, not by the database's clock).
export const STAMPED = new Set(['users', 'customers', 'campaigns', 'leads', 'jobs', 'invoices', 'expenses', 'quotes']);

// Tables included in a backup, in an order that respects their links to each other.
export const BACKUP_TABLES = ['settings', 'users', 'customers', 'campaigns', 'leads', 'jobs', 'invoices', 'payments', 'expenses', 'quotes', 'email_log'];

export const LIST_SETTINGS = ['services', 'expense_categories', 'lead_sources'];

// Settings that are never sent to the browser or put in backups (the email account's app password).
export const SECRET_SETTINGS = ['smtp_pass'];

export const DEFAULT_SETTINGS = {
  company_name: 'Gravity Contractors Ltd.',
  company_phone: '',
  company_email: '',
  company_address: '',
  company_website: '',
  hst_number: '',
  tax_rate: '13',
  invoice_prefix: 'GC-',
  invoice_terms_days: '14',
  invoice_start_number: '1001', // new invoices continue from here (or from the highest existing number)
  // one term per line; {hst_number} is replaced with the HST number from Company settings
  invoice_terms: [
    'This invoice is due immediately upon receipt.',
    'Work outside the specified scope of work will be treated as an extra and invoiced separately.',
    'Customer is responsible for providing reasonable site access and securing necessary approvals unless stated otherwise.',
    'Materials provided by customer must be available on site prior to commencement of work.',
    'Payments must strictly follow the payment schedule detailed on this invoice or as officially agreed upon.',
    'Applicable taxes are assessed according to local regulatory requirements (HST #: {hst_number}).',
    'All completed work must be inspected by the customer at the time of completion. There is no guarantee or warranty provided after the technician has left the site.',
    'This document serves as the final billing statement for the completed scope of work described above.'
  ].join('\n'),
  quote_prefix: 'Q-',
  quote_valid_days: '30',
  quote_deposit_percent: '0',
  // email sending (Settings → Email). Gmail: smtp.gmail.com, port 465, the Gmail address and an app password.
  smtp_host: 'smtp.gmail.com',
  smtp_port: '465',
  smtp_user: '',
  smtp_pass: '',
  email_from_name: '',
  quote_terms: 'This quote is valid for the period shown above. Prices include labour, materials and clean-up unless stated otherwise. Any additional work found once the job begins (e.g. rotten decking or hidden damage) will be discussed and approved before it is done. A deposit may be required to book your start date; the balance is due on completion. All work is backed by our workmanship warranty.',
  services: JSON.stringify(['Roofing', 'Roof Repair', 'Siding', 'Eavestrough / Gutters', 'Gutter Cleaning', 'Soffit & Fascia', 'Windows & Doors', 'Decks & Fencing', 'Renovation', 'Other']),
  expense_categories: JSON.stringify(['Materials', 'Fuel', 'Labour / Subcontractor', 'Equipment', 'Vehicle', 'Marketing', 'Insurance', 'Disposal / Dump Fees', 'Office', 'Other']),
  lead_sources: JSON.stringify(['Google', 'Facebook / Instagram', 'Referral', 'Website', 'HomeStars', 'Door Hanger / Flyer', 'Repeat Customer', 'Phone Call', 'Other'])
};
