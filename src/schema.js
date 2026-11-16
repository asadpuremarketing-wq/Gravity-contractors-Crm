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
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT, city TEXT,
    source TEXT, notes TEXT, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS campaigns (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, channel TEXT, start_date TEXT, end_date TEXT,
    spend REAL DEFAULT 0, notes TEXT, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT, city TEXT,
    service TEXT, source TEXT, campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'new', estimate REAL, follow_up_date TEXT, notes TEXT,
    customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL, created_at TEXT, converted_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    service TEXT, address TEXT, city TEXT, scheduled_at TEXT NOT NULL, duration_min INTEGER DEFAULT 120,
    status TEXT NOT NULL DEFAULT 'booked', quoted_price REAL DEFAULT 0, final_price REAL,
    crew TEXT, notes TEXT, completed_at TEXT, created_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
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
    client_name TEXT NOT NULL, client_email TEXT, client_phone TEXT, client_address TEXT, client_city TEXT,
    title TEXT, issue_date TEXT NOT NULL, valid_until TEXT, items TEXT NOT NULL DEFAULT '[]', tax_rate REAL DEFAULT 13,
    subtotal REAL DEFAULT 0, tax REAL DEFAULT 0, total REAL DEFAULT 0, deposit_percent REAL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft', scope TEXT, terms TEXT,
    sent_at TEXT, responded_at TEXT, responded_by TEXT, client_note TEXT,
    job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL, invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
    created_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS idx_jobs_sched ON jobs(scheduled_at)`,
  `CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status)`,
  `CREATE INDEX IF NOT EXISTS idx_pay_date ON payments(date)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`
];

// Tables that carry a created_at stamp (set by the app in Ontario time, not by the database's clock).
export const STAMPED = new Set(['users', 'customers', 'campaigns', 'leads', 'jobs', 'invoices', 'expenses', 'quotes']);

// Tables included in a backup, in an order that respects their links to each other.
export const BACKUP_TABLES = ['settings', 'users', 'customers', 'campaigns', 'leads', 'jobs', 'invoices', 'payments', 'expenses', 'quotes'];

export const LIST_SETTINGS = ['services', 'expense_categories', 'lead_sources'];

export const DEFAULT_SETTINGS = {
  company_name: 'Gravity Contractors Ltd.',
  company_phone: '',
  company_email: '',
  company_address: '',
  hst_number: '',
  tax_rate: '13',
  invoice_prefix: 'GC-',
  invoice_terms_days: '14',
  quote_prefix: 'Q-',
  quote_valid_days: '30',
  quote_deposit_percent: '0',
  quote_terms: 'This quote is valid for the period shown above. Prices include labour, materials and clean-up unless stated otherwise. Any additional work found once the job begins (e.g. rotten decking or hidden damage) will be discussed and approved before it is done. A deposit may be required to book your start date; the balance is due on completion. All work is backed by our workmanship warranty.',
  services: JSON.stringify(['Roofing', 'Roof Repair', 'Siding', 'Eavestrough / Gutters', 'Gutter Cleaning', 'Soffit & Fascia', 'Windows & Doors', 'Decks & Fencing', 'Renovation', 'Other']),
  expense_categories: JSON.stringify(['Materials', 'Fuel', 'Labour / Subcontractor', 'Equipment', 'Vehicle', 'Marketing', 'Insurance', 'Disposal / Dump Fees', 'Office', 'Other']),
  lead_sources: JSON.stringify(['Google', 'Facebook / Instagram', 'Referral', 'Website', 'HomeStars', 'Door Hanger / Flyer', 'Repeat Customer', 'Phone Call', 'Other'])
};
