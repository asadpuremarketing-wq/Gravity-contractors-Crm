// Fills the database with realistic sample data so you can try the CRM.
// Usage: npm run seed            (only runs on an empty database)
//        npm run seed -- --force (wipes customers/leads/jobs/invoices/expenses/campaigns first)
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openSqlite } from './src/db-sqlite.js';
import { SCHEMA, DEFAULT_SETTINGS, LIST_SETTINGS, STAMPED } from './src/schema.js';

const DB_PATH = resolve(dirname(fileURLToPath(import.meta.url)), process.env.CRM_DB || 'data/gravity.db');
const db = openSqlite(DB_PATH).raw;
for (const stmt of SCHEMA) db.exec(stmt);
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(k, v);
const getSettings = () => Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map(r => [r.key, LIST_SETTINGS.includes(r.key) ? JSON.parse(r.value) : r.value]));
const tx = fn => { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };

const force = process.argv.includes('--force');
const existing = db.prepare('SELECT COUNT(*) n FROM customers').get().n;
if (existing && !force) { console.log(`Database already has ${existing} customers — not seeding. Use "npm run seed -- --force" to wipe and reseed.`); process.exit(0); }

let s = 42; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const pick = a => a[Math.floor(rnd() * a.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };

const FIRST = ['James', 'Mary', 'Robert', 'Linda', 'Michael', 'Sarah', 'David', 'Karen', 'Daniel', 'Priya', 'Arjun', 'Fatima', 'Omar', 'Wei', 'Mei', 'Luca', 'Sofia', 'Kevin', 'Angela', 'Hassan', 'Grace', 'Tom', 'Nadia', 'Raj', 'Emily', 'Brian', 'Chloe', 'Marco', 'Teresa', 'Gurpreet', 'Diane', 'Paul'];
const LAST = ['Thompson', 'MacDonald', 'Singh', 'Patel', 'Nguyen', 'Rossi', 'Kowalski', 'Campbell', 'Chen', 'Ahmed', 'Martin', 'Tremblay', 'Gill', 'Fraser', 'Wilson', 'Brown', 'Khan', 'Leblanc', 'Murphy', 'Stewart', 'Dhillon', 'Russo', 'Clarke', 'Bell'];
const CITIES = ['Hamilton', 'Burlington', 'Oakville', 'Mississauga', 'Brampton', 'Milton', 'Ancaster', 'Stoney Creek', 'Grimsby', 'St. Catharines', 'Cambridge', 'Guelph', 'Kitchener', 'Waterloo', 'Brantford'];
const STREETS = ['Maple Ave', 'King St', 'Main St W', 'Lakeshore Rd', 'Cedar Springs Rd', 'Upper James St', 'Plains Rd', 'Brant St', 'Dundas St', 'Fairview St', 'Walker\'s Line', 'Guelph Line', 'Mohawk Rd', 'Concession St'];
const PRICES = { 'Roofing': [8500, 18500], 'Roof Repair': [450, 2200], 'Siding': [6500, 16000], 'Eavestrough / Gutters': [1200, 3800], 'Gutter Cleaning': [149, 299], 'Soffit & Fascia': [1800, 5200], 'Windows & Doors': [2500, 9500], 'Decks & Fencing': [3500, 12000], 'Renovation': [5000, 25000] };
const SERVICES = Object.keys(PRICES);
const weighted = () => rnd() < 0.35 ? 'Gutter Cleaning' : rnd() < 0.35 ? pick(['Roof Repair', 'Eavestrough / Gutters']) : pick(SERVICES);
const price = svc => { const [a, b] = PRICES[svc]; return svc === 'Gutter Cleaning' ? pick([149, 199, 249, 299]) : Math.round((a + rnd() * (b - a)) / 50) * 50; };
const TIMES = ['08:00', '09:00', '09:30', '10:00', '11:00', '12:00', '13:00', '13:30', '14:00', '15:00'];
const SOURCES = getSettings().lead_sources;

const stamp = () => { const d = new Date(); return `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const ins = (table, row) => { if (STAMPED.has(table) && !row.created_at) row = { ...row, created_at: stamp() }; const k = Object.keys(row); return Number(db.prepare(`INSERT INTO ${table} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...k.map(x => row[x])).lastInsertRowid); };

tx(() => {
  if (force) for (const t of ['payments', 'invoices', 'expenses', 'jobs', 'leads', 'campaigns', 'customers']) db.exec(`DELETE FROM ${t}`);
  const tax = Number(getSettings().tax_rate || 13), prefix = getSettings().invoice_prefix || 'GC-';

  const camps = [
    ins('campaigns', { name: 'Fall Gutter Cleaning — Google Ads', channel: 'Google', start_date: ymd(addDays(-75)), end_date: ymd(addDays(20)), spend: 1850 }),
    ins('campaigns', { name: 'Roof Inspection Promo — Facebook', channel: 'Facebook / Instagram', start_date: ymd(addDays(-120)), end_date: ymd(addDays(-30)), spend: 1200 }),
    ins('campaigns', { name: 'Burlington Door Hangers', channel: 'Door Hanger / Flyer', start_date: ymd(addDays(-60)), end_date: ymd(addDays(-45)), spend: 640 })
  ];
  const campFor = src => src === 'Google' ? camps[0] : src === 'Facebook / Instagram' ? camps[1] : src === 'Door Hanger / Flyer' ? camps[2] : null;

  let invNo = 1001;
  for (let i = 0; i < 70; i++) {
    const name = `${pick(FIRST)} ${pick(LAST)}`, city = pick(CITIES), src = pick(SOURCES);
    const created = addDays(-int(20, 200));
    const phone = `(${pick(['905', '289', '365'])}) ${int(200, 989)}-${String(int(0, 9999)).padStart(4, '0')}`;
    const email = name.toLowerCase().replace(' ', '.') + int(1, 99) + '@example.com';
    const address = `${int(12, 2980)} ${pick(STREETS)}`;
    const cid = ins('customers', { name, phone, email, address, city, source: src, created_at: `${ymd(created)} 10:00:00` });
    ins('leads', { name, phone, email, address, city, service: weighted(), source: src, campaign_id: campFor(src), status: 'won', customer_id: cid, created_at: `${ymd(new Date(created.getTime() - int(1, 10) * 864e5))} 09:00:00`, converted_at: `${ymd(created)} 10:00:00` });

    for (let k = 0, n = rnd() < 0.25 ? 2 : 1; k < n; k++) {
      const svc = weighted(), q = price(svc);
      const offset = int(-120, 28);
      const day = addDays(offset); if (day.getDay() === 0) day.setDate(day.getDate() + 1);
      const when = `${ymd(day)}T${pick(TIMES)}`;
      const past = offset < 0;
      const status = past ? (rnd() < 0.93 ? 'completed' : 'cancelled') : (offset === 0 && rnd() < 0.3 ? 'in_progress' : 'booked');
      const final = status === 'completed' ? Math.round(q * (0.95 + rnd() * 0.12)) : null;
      const jid = ins('jobs', { customer_id: cid, service: svc, address, city, scheduled_at: when, duration_min: svc === 'Gutter Cleaning' ? 90 : pick([180, 240, 480]), status, quoted_price: q, final_price: final, crew: pick(['Crew A', 'Crew B', 'Mike & Jas', '']), completed_at: status === 'completed' ? `${ymd(day)} 17:00:00` : null });

      if (status === 'completed') {
        const sub = final, t = Math.round(sub * tax) / 100, total = Math.round((sub + t) * 100) / 100;
        const due = new Date(day); due.setDate(due.getDate() + 14);
        const r = rnd(); const st = r < 0.78 ? 'paid' : r < 0.88 ? 'partial' : 'sent';
        const iid = ins('invoices', { number: prefix + (invNo++), customer_id: cid, job_id: jid, issue_date: ymd(day), due_date: ymd(due), items: JSON.stringify([{ description: `${svc} — ${address}, ${city}`, qty: 1, unit_price: sub }]), tax_rate: tax, subtotal: sub, tax: t, total, status: st });
        const payDay = new Date(day); payDay.setDate(payDay.getDate() + int(0, 12));
        if (payDay > new Date()) payDay.setTime(new Date().getTime());
        if (st === 'paid') ins('payments', { invoice_id: iid, amount: total, date: ymd(payDay), method: pick(['E-transfer', 'E-transfer', 'Cheque', 'Credit card', 'Cash']) });
        if (st === 'partial') ins('payments', { invoice_id: iid, amount: Math.round(total * 0.5 * 100) / 100, date: ymd(payDay), method: 'E-transfer', notes: 'Deposit' });
        if (svc !== 'Gutter Cleaning' && rnd() < 0.7) ins('expenses', { date: ymd(day), category: 'Materials', vendor: pick(['Home Depot', 'Roofmart', 'ABC Supply', 'Kenroc', 'RONA']), description: `Materials — ${name}`, amount: Math.round(final * (0.25 + rnd() * 0.15)), job_id: jid });
      }
    }
  }

  // open leads
  const STAT = ['new', 'new', 'contacted', 'contacted', 'quoted', 'quoted', 'lost'];
  for (let i = 0; i < 22; i++) {
    const name = `${pick(FIRST)} ${pick(LAST)}`, src = pick(SOURCES), svc = weighted(), st = pick(STAT);
    ins('leads', { name, phone: `(905) ${int(200, 989)}-${String(int(0, 9999)).padStart(4, '0')}`, email: name.toLowerCase().replace(' ', '.') + '@example.com', city: pick(CITIES), address: `${int(12, 2980)} ${pick(STREETS)}`, service: svc, source: src, campaign_id: campFor(src), status: st, estimate: st === 'quoted' ? price(svc) : null, follow_up_date: st === 'lost' ? null : ymd(addDays(int(-5, 10))), notes: st === 'quoted' ? 'Sent quote by email, waiting to hear back.' : null, created_at: `${ymd(addDays(-int(0, 40)))} 11:00:00` });
  }

  // overhead expenses
  for (let m = 0; m < 6; m++) {
    const d = addDays(-30 * m - int(0, 5));
    ins('expenses', { date: ymd(d), category: 'Fuel', vendor: pick(['Petro-Canada', 'Esso', 'Costco Gas']), description: 'Truck fuel', amount: int(380, 720) });
    ins('expenses', { date: ymd(d), category: 'Insurance', vendor: 'Intact Insurance', description: 'Commercial liability', amount: 465 });
    ins('expenses', { date: ymd(d), category: 'Equipment', vendor: pick(['Home Depot', 'Princess Auto']), description: pick(['Ladder stabilizers', 'Shingle remover', 'Safety harnesses', 'Gutter vac rental']), amount: int(60, 420) });
    ins('expenses', { date: ymd(d), category: 'Disposal / Dump Fees', vendor: 'Halton Waste Site', description: 'Tear-off disposal', amount: int(120, 380) });
  }
});

console.log(`Seeded sample data into ${DB_PATH}`);
