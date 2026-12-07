// Gravity Contractors CRM — single-page frontend (no build step)

// ================= utilities =================
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const moneyFmt = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' });
const money = n => moneyFmt.format(Number(n) || 0);
const moneyShort = n => Math.abs(n) >= 1000 ? '$' + (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : '$' + Math.round(n);
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => ymd(new Date());
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function parseLocal(s) { if (!s) return null; const [d, t = '00:00'] = String(s).replace(' ', 'T').split('T'); const [y, m, day] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(y, m - 1, day, h || 0, mi || 0); }
function fmtTime(s) { const d = parseLocal(s); if (!d) return ''; let h = d.getHours(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return `${h}:${pad(d.getMinutes())} ${ap}`; }
function fmtDate(s) { const d = parseLocal(s); return d ? `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}` : '—'; }
function fmtDateTime(s) { return s ? `${fmtDate(s)} · ${fmtTime(s)}` : '—'; }
// Google Maps directions to an address (opens the Maps app on phones). Province defaults to Ontario.
const mapsUrl = (address, city, postal) => 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent([address, city, postal, 'ON'].filter(Boolean).join(', '));
const fullAddress = (address, city, postal) => [address, [city, postal].filter(Boolean).join(' ')].filter(Boolean).join(', ');
// Canadian postal codes: "n2l3g1" -> "N2L 3G1"
const formatPostal = v => { const c = String(v || '').toUpperCase().replace(/\s+/g, ''); return /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(c) ? c.slice(0, 3) + ' ' + c.slice(3) : String(v || '').toUpperCase().trim(); };
document.addEventListener('change', e => { if (['postal_code', 'client_postal'].includes(e.target.name)) e.target.value = formatPostal(e.target.value); });
const cap = s => String(s || '').replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());

async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => null);
  if (r.status === 401 && !path.startsWith('/auth')) { boot(); throw new Error('Please sign in'); }
  if (!r.ok) throw new Error(data?.error || `Request failed (${r.status})`);
  return data;
}

let toastTimer;
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = ''), 2800);
}
const go = hash => { if (location.hash === hash) route(); else location.hash = hash; };

const state = { lookups: null, dashPeriod: 'month', dashFrom: '', dashTo: '', expPeriod: 'month', repPeriod: 'year' };
async function loadLookups() { state.lookups = await api('/lookups'); return state.lookups; }

// ================= icons =================
const I = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const ICONS = {
  dashboard: I('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
  customers: I('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17" cy="7" r="2.5"/><path d="M17 13c2.4 0 4 1.4 4.6 4"/>'),
  leads: I('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>'),
  jobs: I('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>'),
  calendar: I('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>'),
  invoices: I('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>'),
  quotes: I('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 11h6M9 15h4"/>'),
  link: I('<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>'),
  mail: I('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/>'),
  expenses: I('<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h4"/>'),
  marketing: I('<path d="M3 11v2a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1z"/><path d="M17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11"/>'),
  reports: I('<path d="M5 20V10M12 20V4M19 20v-7"/>'),
  settings: I('<circle cx="12" cy="12" r="3.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>'),
  bell: I('<path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"/><path d="M10 20a2 2 0 0 0 4 0"/>'),
  check: I('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  dollar: I('<path d="M12 2v20M17 6.5c-1-1.2-2.7-2-5-2-2.8 0-4.5 1.4-4.5 3.4 0 4.6 10 2.4 10 7.4 0 2.1-1.9 3.7-5 3.7-2.6 0-4.4-.9-5.5-2.4"/>'),
  plus: I('<path d="M12 5v14M5 12h14"/>'),
  menu: I('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  map: I('<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
  download: I('<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>'),
  print: I('<path d="M7 9V3h10v6M7 17H4v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6h-3"/><rect x="7" y="14" width="10" height="7"/>'),
  back: I('<path d="M15 5l-7 7 7 7"/>')
};

const NAV = [['dashboard', 'Dashboard'], ['customers', 'Customers'], ['leads', 'Leads'], ['quotes', 'Quotes'], ['jobs', 'Jobs'], ['calendar', 'Calendar'], ['invoices', 'Invoices'], ['expenses', 'Expenses'], ['marketing', 'Marketing'], ['reports', 'Reports'], ['settings', 'Settings']];

const JOB_STATUS = { booked: ['Booked', 'b-blue'], in_progress: ['In progress', 'b-purple'], completed: ['Completed', 'b-green'], cancelled: ['Cancelled', 'b-gray'] };
const LEAD_STATUS = { new: ['New', 'b-blue'], contacted: ['Contacted', 'b-purple'], quoted: ['Quoted', 'b-amber'], won: ['Won', 'b-green'], lost: ['Lost', 'b-gray'] };
const INV_STATUS = { draft: ['Draft', 'b-gray'], sent: ['Sent', 'b-blue'], partial: ['Partially paid', 'b-amber'], paid: ['Paid', 'b-green'], overdue: ['Overdue', 'b-red'], void: ['Void', 'b-gray'] };
const QUOTE_STATUS = { draft: ['Draft', 'b-gray'], sent: ['Sent — awaiting reply', 'b-blue'], accepted: ['Accepted', 'b-green'], declined: ['Declined', 'b-red'], expired: ['Expired', 'b-amber'] };
const badge = (map, s) => { const [l, c] = map[s] || [cap(s), 'b-gray']; return `<span class="badge ${c}">${esc(l)}</span>`; };

// ================= auth =================
let me = null;
async function boot() {
  const pub = location.pathname.match(/^\/q\/([\w-]+)/);
  if (pub) return renderPublicQuote(pub[1]);
  let st;
  try { st = await api('/auth/status'); }
  catch {
    // server or database unreachable — say so instead of showing a blank page
    $('#app').innerHTML = `<div class="auth"><div class="box">${brandHTML()}<h2>Can't connect right now</h2>
      <p>The CRM couldn't reach its server or database. If it was just set up, the database may not be connected yet. Otherwise, check your internet connection and try again in a minute.</p>
      <button class="btn primary lg" id="retry" style="width:100%;justify-content:center">Try again</button></div></div>`;
    $('#retry').onclick = () => boot();
    return;
  }
  me = st.user;
  if (!me) return renderAuth(st.needsSetup, st);
  await loadLookups();
  renderShell();
  route();
}
const brandHTML = () => `<div class="brand"><img src="/logo.png" alt="Gravity Contractors"></div>`;
function renderAuth(needsSetup, st = {}) {
  if (needsSetup && st.setupLocked) {
    $('#app').innerHTML = `<div class="auth"><div class="box">${brandHTML()}<h2>Setup is locked</h2><p>For security, this online copy needs a setup code before the first admin account can be created. Set <b>SETUP_CODE</b> in the hosting settings, then reload this page.</p></div></div>`;
    return;
  }
  $('#app').innerHTML = `<div class="auth"><form class="box" id="authf">
    ${brandHTML('Gravity Contractors Ltd.')}
    <h2>${needsSetup ? 'Create the admin account' : 'Sign in'}</h2>
    <p>${needsSetup ? 'First run — set up the owner login for this CRM.' : 'Internal system — staff only.'}</p>
    <div class="form-error" hidden></div>
    ${needsSetup && st.setupCodeRequired ? `<div class="field"><label>Setup code</label><input class="input" name="setup_code" required autocomplete="off"></div>` : ''}
    ${needsSetup ? `<div class="field"><label>Your name</label><input class="input" name="name" required autocomplete="name"></div>` : ''}
    <div class="field"><label>Email</label><input class="input" type="email" name="email" required autocomplete="email"></div>
    <div class="field"><label>Password</label><input class="input" type="password" name="password" required minlength="${needsSetup ? 8 : 1}" autocomplete="${needsSetup ? 'new-password' : 'current-password'}"></div>
    <button class="btn primary lg" style="width:100%;justify-content:center;margin-top:6px">${needsSetup ? 'Create account' : 'Sign in'}</button>
  </form></div>`;
  $('#authf').onsubmit = async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    try { await api(needsSetup ? '/auth/setup' : '/auth/login', { method: 'POST', body }); boot(); }
    catch (err) { const el = $('.form-error'); el.hidden = false; el.textContent = err.message; }
  };
}

function renderShell() {
  $('#app').innerHTML = `<div class="shell">
    <aside class="side">
      ${brandHTML(state.lookups?.settings?.company_name)}
      <nav class="nav">${NAV.map(([k, l]) => `<a href="#/${k}" data-nav="${k}">${ICONS[k]}<span>${l}</span></a>`).join('')}</nav>
      <div class="side-foot"><div class="who">${esc(me.name)}</div><div>${esc(me.email)}</div><button id="logout">Sign out</button></div>
    </aside>
    <div style="flex:1;min-width:0">
      <div class="topbar"><button id="navbtn" aria-label="Menu" style="width:30px">${ICONS.menu}</button><img src="/logo.png" alt="Gravity Contractors" class="top-logo"></div>
      <main class="main" id="main"></main>
    </div>
    <nav class="bottom-nav" aria-label="Quick navigation">
      ${[['dashboard', 'Home'], ['calendar', 'Calendar'], ['jobs', 'Jobs'], ['quotes', 'Quotes']].map(([k, l]) => `<a href="#/${k}" data-bnav="${k}">${ICONS[k]}<span>${l}</span></a>`).join('')}
      <button type="button" id="bmore">${ICONS.menu}<span>More</span></button>
    </nav>
  </div>`;
  $('#logout').onclick = async () => { await api('/auth/logout', { method: 'POST' }); me = null; boot(); };
  const toggleNav = e => { e.stopPropagation(); $('.shell').classList.toggle('nav-open'); };
  $('#navbtn').onclick = toggleNav; $('#bmore').onclick = toggleNav;
  $('.side').addEventListener('click', e => { if (e.target.closest('a')) $('.shell').classList.remove('nav-open'); });
  $('.shell').addEventListener('click', e => { if ($('.shell').classList.contains('nav-open') && !e.target.closest('.side')) $('.shell').classList.remove('nav-open'); });
}

// ================= router =================
const PAGES = {};
async function route() {
  if (!me || !$('#main')) return;
  const raw = location.hash.replace(/^#\/?/, '') || 'dashboard';
  const [path, qs] = raw.split('?');
  const [page, id] = path.split('/');
  const params = Object.fromEntries(new URLSearchParams(qs || ''));
  const fn = PAGES[page] || PAGES.dashboard;
  $$('.nav a').forEach(a => a.classList.toggle('active', a.dataset.nav === (PAGES[page] ? page : 'dashboard')));
  $$('.bottom-nav a').forEach(a => a.classList.toggle('active', a.dataset.bnav === (PAGES[page] ? page : 'dashboard')));
  $('.shell')?.classList.remove('nav-open');
  const main = $('#main');
  main.innerHTML = `<div class="empty">Loading…</div>`;
  try { await fn(main, id, params); }
  catch (e) { main.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; }
}
// Moving to another page (including the phone's Back button) closes any open form.
// Refreshes after a save call route() directly, so they leave a just-opened form alone.
window.addEventListener('hashchange', () => { $('#modal-root').innerHTML = ''; route(); });

// ================= modal & forms =================
function modal({ title, body, foot = '', wide = false }) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-back';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
    <div class="modal-head"><h2>${esc(title)}</h2><button class="x" aria-label="Close">&times;</button></div>
    <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
  $('#modal-root').appendChild(wrap);
  const close = () => wrap.remove();
  $('.x', wrap).onclick = close;
  wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
  wrap.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  setTimeout(() => $('input, select, textarea', wrap)?.focus(), 30);
  return { el: wrap, close };
}
const opts = (list, val, blank) => (blank !== undefined ? `<option value="">${esc(blank)}</option>` : '') +
  list.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(v) === String(val ?? '') ? 'selected' : ''}>${esc(l)}</option>`; }).join('');

function fieldHTML(f, v) {
  const req = f.required ? 'required' : '';
  const label = `<label for="f_${f.name}">${esc(f.label)}${f.required ? ' <span class="req">*</span>' : ''}</label>`;
  let input;
  if (f.type === 'checkbox') return `<div class="field ${f.full ? 'full' : ''}"><label class="check"><input type="checkbox" id="f_${f.name}" name="${f.name}" ${(v ?? f.default) ? 'checked' : ''}> ${esc(f.label)}</label>${f.extra || ''}</div>`;
  if (f.type === 'select') input = `<select class="input" id="f_${f.name}" name="${f.name}" ${req}>${opts(f.options || [], v ?? f.default, f.blank)}</select>`;
  else if (f.type === 'textarea') input = `<textarea class="input" id="f_${f.name}" name="${f.name}" ${req} placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`;
  else input = `<input class="input" id="f_${f.name}" name="${f.name}" type="${f.type || 'text'}" ${f.step ? `step="${f.step}"` : ''} ${f.type === 'number' ? 'inputmode="decimal"' : ''} value="${esc(v ?? f.default ?? '')}" ${req} placeholder="${esc(f.placeholder || '')}">`;
  return `<div class="field ${f.full ? 'full' : ''}">${label}${input}${f.extra || ''}</div>`;
}
function formModal({ title, fields, values = {}, submitLabel = 'Save', onSubmit, onReady, wide }) {
  const m = modal({
    title, wide,
    body: `<form id="mform" class="form-grid" novalidate><div class="form-error full" hidden></div>${fields.map(f => fieldHTML(f, values[f.name])).join('')}</form>`,
    foot: `<button class="btn" data-cancel>Cancel</button><button class="btn primary" data-submit>${esc(submitLabel)}</button>`
  });
  const form = $('#mform', m.el);
  $('[data-cancel]', m.el).onclick = m.close;
  const submit = async () => {
    if (!form.reportValidity()) return;
    const data = {};
    for (const f of fields) {
      let v = form.elements[f.name]?.value ?? '';
      if (f.type === 'number') v = v === '' ? null : Number(v);
      if (f.type === 'checkbox') v = !!form.elements[f.name]?.checked;
      data[f.name] = v;
    }
    const btn = $('[data-submit]', m.el); btn.disabled = true;
    try { await onSubmit(data, m); m.close(); }
    catch (e) { const el = $('.form-error', m.el); el.hidden = false; el.textContent = e.message; }
    finally { btn.disabled = false; }
  };
  $('[data-submit]', m.el).onclick = submit;
  form.onsubmit = e => { e.preventDefault(); submit(); };
  form.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); submit(); } });
  onReady?.(form, m);
  return m;
}
async function confirmBox(text, label = 'Delete') {
  return new Promise(res => {
    const m = modal({ title: 'Are you sure?', body: `<p style="margin:0">${esc(text)}</p>`, foot: `<button class="btn" data-n>Cancel</button><button class="btn ${label === 'Delete' ? 'danger' : 'primary'}" data-y>${esc(label)}</button>` });
    $('[data-n]', m.el).onclick = () => { m.close(); res(false); };
    $('[data-y]', m.el).onclick = () => { m.close(); res(true); };
    $('.x', m.el).addEventListener('click', () => res(false));
  });
}
function downloadCSV(name, rows, cols) {
  const cell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const text = [cols.map(c => cell(c[1])).join(','), ...rows.map(r => cols.map(c => cell(typeof c[0] === 'function' ? c[0](r) : r[c[0]])).join(','))].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' }));
  a.download = `${name}-${todayStr()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const settingsList = k => state.lookups?.settings?.[k] || [];

// ---- shared forms ----
const customerFields = () => [
  { name: 'name', label: 'Full name', required: true, full: true },
  { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'email', label: 'Email', type: 'email' },
  { name: 'address', label: 'Street address', full: true }, { name: 'city', label: 'City' }, { name: 'postal_code', label: 'Postal code', placeholder: 'e.g. N2L 3G1' },
  { name: 'source', label: 'How they found us', type: 'select', options: settingsList('lead_sources'), blank: '—' },
  { name: 'notes', label: 'Notes', type: 'textarea', full: true }
];
function customerForm(values = {}, after) {
  const editing = !!values.id;
  formModal({
    title: editing ? 'Edit customer' : 'New customer', fields: customerFields(), values,
    onSubmit: async d => {
      const r = editing ? await api(`/customers/${values.id}`, { method: 'PUT', body: d }) : await api('/customers', { method: 'POST', body: d });
      await loadLookups(); toast(editing ? 'Customer updated' : 'Customer added'); after?.(r.id);
    }
  });
}

async function jobForm(values = {}, after) {
  await loadLookups();
  const editing = !!values.id;
  const custs = state.lookups.customers;
  const fields = [
    { name: 'customer_id', label: 'Customer', type: 'select', required: true, full: true, blank: 'Select a customer…', options: custs.map(c => [c.id, c.name + (c.city ? ` — ${c.city}` : '')]), extra: `<div style="margin-top:6px"><a href="#" data-newcust>+ Add a new customer</a></div>` },
    { name: 'service', label: 'Service', type: 'select', options: settingsList('services'), blank: '—' },
    { name: 'scheduled_at', label: 'Date & time', type: 'datetime-local', required: true },
    { name: 'address', label: 'Job address', full: true }, { name: 'city', label: 'City' }, { name: 'postal_code', label: 'Postal code', placeholder: 'e.g. N2L 3G1' },
    { name: 'quoted_price', label: 'Quoted price ($)', type: 'number', step: '0.01' },
    { name: 'duration_min', label: 'Est. duration (minutes)', type: 'number', default: 120 },
    { name: 'status', label: 'Status', type: 'select', options: Object.entries(JOB_STATUS).map(([k, v]) => [k, v[0]]), default: 'booked' },
    { name: 'final_price', label: 'Final price ($)', type: 'number', step: '0.01', placeholder: 'Set when completed' },
    { name: 'crew', label: 'Crew / assigned to', full: true },
    { name: 'notes', label: 'Notes', type: 'textarea', full: true }
  ];
  formModal({
    title: editing ? 'Edit job' : 'Book a job', fields, values, submitLabel: editing ? 'Save' : 'Book job',
    onReady: (form) => {
      const sel = form.elements.customer_id;
      sel.onchange = () => {
        const c = state.lookups.customers.find(x => String(x.id) === sel.value);
        if (c) { if (!form.elements.address.value) form.elements.address.value = c.address || ''; if (!form.elements.city.value) form.elements.city.value = c.city || ''; if (!form.elements.postal_code.value) form.elements.postal_code.value = c.postal_code || ''; }
      };
      $('[data-newcust]', form).onclick = e => {
        e.preventDefault();
        customerForm({}, id => { sel.innerHTML = opts(state.lookups.customers.map(c => [c.id, c.name + (c.city ? ` — ${c.city}` : '')]), id, 'Select a customer…'); sel.onchange(); });
      };
    },
    onSubmit: async d => {
      const r = editing ? await api(`/jobs/${values.id}`, { method: 'PUT', body: d }) : await api('/jobs', { method: 'POST', body: d });
      toast(editing ? 'Job updated' : 'Job booked'); after?.(r.id);
    }
  });
}

function completeJob(job, after) {
  formModal({
    title: 'Mark job completed', submitLabel: 'Mark completed',
    fields: [{ name: 'final_price', label: 'Final price charged ($, before tax)', type: 'number', step: '0.01', required: true, full: true }],
    values: { final_price: job.final_price ?? job.quoted_price ?? 0 },
    onSubmit: async d => { await api(`/jobs/${job.id}`, { method: 'PUT', body: { status: 'completed', final_price: d.final_price } }); toast('Job completed'); after?.(); }
  });
}

// ================= charts =================
function barChart(data, { fmt = money, height = 240, alt = false } = {}) {
  const W = 640, H = height, L = 60, R = 8, T = 12, B = 32;
  const max = Math.max(1, ...data.map(d => d.value));
  const step = niceStep(max / 4); const top = Math.ceil(max / step) * step;
  const iw = W - L - R, ih = H - T - B, bw = iw / data.length, barW = Math.min(36, bw * 0.62);
  const y = v => T + ih - (v / top) * ih;
  let g = '';
  for (let v = 0; v <= top + 1e-9; v += step) g += `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="axis-text" x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${esc(fmt === money ? moneyShort(v) : Math.round(v))}</text>`;
  const bars = data.map((d, i) => {
    const x = L + i * bw + (bw - barW) / 2, h = Math.max(0, (d.value / top) * ih), y0 = T + ih;
    const r = Math.min(4, h, barW / 2);
    const path = h > 0 ? `M${x},${y0} V${y0 - h + r} Q${x},${y0 - h} ${x + r},${y0 - h} H${x + barW - r} Q${x + barW},${y0 - h} ${x + barW},${y0 - h + r} V${y0} Z` : '';
    return `<g class="col" data-tip="${esc(d.tip || d.label)}|${esc(fmt(d.value))}"><rect class="hit" x="${L + i * bw}" y="${T}" width="${bw}" height="${ih}"/>${path ? `<path class="bar ${alt ? 'alt' : ''}" d="${path}"/>` : ''}<text class="axis-text" x="${L + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle">${esc(d.label)}</text></g>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">${g}${bars}</svg>`;
}
function niceStep(raw) { const p = Math.pow(10, Math.floor(Math.log10(raw || 1))); const n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
function hBars(rows, valKey, fmt = money, labelKey = 'label', sub) {
  if (!rows.length) return `<div class="empty">No data for this period.</div>`;
  const max = Math.max(1, ...rows.map(r => r[valKey]));
  return `<div class="hbars">${rows.map(r => `<div class="hbar"><div class="lab" title="${esc(r[labelKey])}">${esc(r[labelKey])}</div><div class="track"><div class="fill" style="width:${(r[valKey] / max) * 100}%"></div></div><div class="v">${esc(fmt(r[valKey]))}${sub ? `<span class="s" style="color:var(--muted);font-weight:500"> · ${esc(sub(r))}</span>` : ''}</div></div>`).join('')}</div>`;
}
document.addEventListener('mousemove', e => {
  const t = e.target.closest?.('[data-tip]'); const tip = $('#tip');
  if (!t) { tip.hidden = true; return; }
  const [a, b] = t.dataset.tip.split('|');
  tip.innerHTML = `${esc(a)}<b>${esc(b || '')}</b>`; tip.hidden = false;
  const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8);
  tip.style.left = x + 'px'; tip.style.top = (e.clientY - tip.offsetHeight - 10) + 'px';
});

// ================= pages =================
const stat = (icon, val, label, { href, warn, hint } = {}) =>
  `<${href ? `a href="${href}"` : 'div'} class="card stat"><div class="ico">${ICONS[icon]}</div><div class="val ${warn ? 'warn' : ''}">${esc(val)}</div><div class="lbl">${esc(label)}</div>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</${href ? 'a' : 'div'}>`;
const PERIODS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'], ['quarter', 'This quarter'], ['year', 'This year'], ['custom', 'Custom']];

// ---------- dashboard ----------
PAGES.dashboard = async (main) => {
  const d = await api(`/dashboard?period=${state.dashPeriod}&from=${state.dashFrom}&to=${state.dashTo}`);
  const t = d.totals, nj = d.nextJob;
  const hour = new Date().getHours();
  main.innerHTML = `
    <div class="page-head"><div><h1>Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}, ${esc(me.name.split(' ')[0])}</h1><div class="sub">${new Date().toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</div></div>
      <div class="actions"><button class="btn" id="d-lead">${ICONS.plus} New lead</button><button class="btn" id="d-quote">${ICONS.plus} New quote</button><button class="btn primary" id="d-job">${ICONS.plus} Book job</button></div></div>
    ${t.overdueJobs ? `<a class="alert" href="#/jobs?view=past&status=booked">${ICONS.bell}<span><b>${t.overdueJobs} past job${t.overdueJobs === 1 ? ' is' : 's are'} still marked booked.</b> Mark ${t.overdueJobs === 1 ? 'it' : 'them'} completed or cancelled so revenue stays accurate.</span></a>` : ''}
    ${nj ? `<div class="next-job"><div><div class="tag">${nj.status === 'in_progress' ? 'In progress now' : nj.scheduled_at < `${todayStr()}T${pad(new Date().getHours())}:${pad(new Date().getMinutes())}` ? 'Still open from earlier today' : 'Next job'}</div><div class="when">${nj.scheduled_at.slice(0, 10) === todayStr() ? 'Today' : esc(fmtDate(nj.scheduled_at))} at ${esc(fmtTime(nj.scheduled_at))}</div>
      <div class="what">${esc(nj.customer_name)}${nj.service ? ` — ${esc(nj.service)}` : ''}</div><div class="where">${esc(fullAddress(nj.address, nj.city, nj.postal_code) || 'No address on file')}</div></div>
      <div class="actions"><a class="btn primary lg" target="_blank" rel="noopener" href="${mapsUrl(nj.address, nj.city, nj.postal_code)}">Get Directions</a><a class="btn lg" href="#/jobs/${nj.id}">View Job</a></div></div>`
      : `<div class="next-job"><div><div class="tag">Next job</div><div class="what">No upcoming jobs</div><div class="where">Book a job and it will show up here.</div></div></div>`}

    <div class="section-label">Today's jobs</div>
    <div class="card list-rows">${d.todaysJobs.length ? d.todaysJobs.map(j => `<div class="row"><a class="row-main" href="#/jobs/${j.id}"><span class="t">${esc(fmtTime(j.scheduled_at))}</span><span class="n">${esc(j.customer_name)}</span><span class="m">${esc(j.service || '')}</span><span class="m">${esc(j.city || '')}</span>${j.status !== 'booked' ? badge(JOB_STATUS, j.status) : ''}<span class="r">${money(j.final_price ?? j.quoted_price)}</span></a>${j.address ? `<a class="btn sm" target="_blank" rel="noopener" href="${mapsUrl(j.address, j.city, j.postal_code)}" title="Directions in Google Maps">${ICONS.map} Directions</a>` : ''}</div>`).join('') : `<div class="empty">No jobs scheduled today.</div>`}</div>

    <div class="grid g4" style="margin-top:20px">
      ${stat('customers', t.customers, 'Total customers', { href: '#/customers' })}
      ${stat('leads', t.openLeads, 'Open leads', { href: '#/leads' })}
      ${stat('leads', t.newLeads, 'New leads', { href: '#/leads?status=new' })}
      ${stat('bell', t.followUpsDue, 'Follow-ups due', { href: '#/leads?due=1', warn: t.followUpsDue > 0 })}
      ${stat('jobs', t.todaysJobs, "Today's jobs", { href: '#/calendar' })}
      ${stat('jobs', t.upcomingJobs, 'Upcoming jobs', { href: '#/jobs?view=upcoming' })}
      ${stat('check', t.completedJobs, 'Completed jobs', { href: '#/jobs?status=completed' })}
      ${stat('invoices', money(t.outstanding), 'Unpaid invoices', { href: '#/invoices?status=sent' })}
    </div>

    <div class="section-label">Revenue</div>
    <p class="section-note">Generated = final price on completed jobs. Expected = quoted price on jobs still booked or in progress. A job moves from Expected to Generated the moment it's marked Completed.</p>
    <div class="grid g3">${stat('check', money(t.generatedRevenue), 'Generated revenue')}${stat('reports', money(t.expectedRevenue), 'Expected revenue')}${stat('quotes', money(t.quotesPendingValue), 'Quotes awaiting reply', { href: '#/quotes?status=sent', hint: `${t.quotesPending} quote${t.quotesPending === 1 ? '' : 's'} out with clients (before tax)` })}</div>

    <h2 class="block">Financial Overview</h2>
    <div class="pills" id="periods">${PERIODS.map(([k, l]) => `<button class="pill ${state.dashPeriod === k ? 'on' : ''}" data-p="${k}">${l}</button>`).join('')}
      <span id="custom" style="display:${state.dashPeriod === 'custom' ? 'inline-flex' : 'none'};gap:8px;align-items:center"><input type="date" class="input" style="width:auto" id="cf" value="${state.dashFrom}"> to <input type="date" class="input" style="width:auto" id="ct" value="${state.dashTo}"><button class="btn sm primary" id="capply">Apply</button></span></div>
    <div id="period-body"></div>`;

  const label = PERIODS.find(p => p[0] === state.dashPeriod)[1];
  const p = d.period;
  $('#period-body').innerHTML = `
    <div class="section-label">Operations &amp; sales (${esc(state.dashPeriod === 'custom' ? `${fmtDate(d.range.from)} – ${fmtDate(d.range.to)}` : label)})</div>
    <div class="grid g4">${stat('jobs', p.jobsScheduled, 'Jobs scheduled')}${stat('check', p.jobsCompleted, 'Jobs completed')}${stat('leads', p.newLeads, 'New leads')}${stat('reports', p.conversionRate.toFixed(1) + '%', 'Conversion rate', { hint: 'Leads created in period that are now Won' })}</div>
    <div class="section-label">Money (${esc(state.dashPeriod === 'custom' ? 'custom range' : label)})</div>
    <p class="section-note">Collected = cash actually received. Invoiced = total billed (incl. tax). Profit = collected − expenses.</p>
    <div class="grid g4">${stat('dollar', money(p.collected), 'Collected revenue')}${stat('invoices', money(p.invoiced), 'Invoiced revenue')}${stat('expenses', money(p.expenses), 'Total expenses')}${stat('dollar', money(p.profit), 'Profit', { warn: p.profit < 0 })}</div>`;

  $$('#periods [data-p]').forEach(b => b.onclick = () => {
    state.dashPeriod = b.dataset.p;
    if (b.dataset.p === 'custom' && !(state.dashFrom && state.dashTo)) { $$('#periods .pill').forEach(x => x.classList.toggle('on', x === b)); $('#custom').style.display = 'inline-flex'; return; }
    const y = scrollY; route().then(() => scrollTo(0, y));
  });
  $('#capply').onclick = () => { state.dashFrom = $('#cf').value; state.dashTo = $('#ct').value; if (state.dashFrom && state.dashTo) { const y = scrollY; route().then(() => scrollTo(0, y)); } };
  $('#d-job').onclick = () => jobForm({ scheduled_at: `${todayStr()}T09:00` }, id => go(`#/jobs/${id}`));
  $('#d-lead').onclick = () => leadForm({}, () => go('#/leads'));
  $('#d-quote').onclick = () => quoteEditor({}, qid => go(`#/quotes/${qid}`));
};

// ---------- customers ----------
PAGES.customers = async (main, id) => {
  if (id) return customerDetail(main, id);
  main.innerHTML = `<div class="page-head"><div><h1>Customers</h1><div class="sub" id="ccount"></div></div>
    <div class="actions"><input class="input search" id="cq" placeholder="Search name, phone, address…"><button class="btn" id="cexp">${ICONS.download} Export</button><button class="btn primary" id="cadd">${ICONS.plus} New customer</button></div></div>
    <div class="card table-wrap" id="clist"></div>`;
  let rows = [];
  const load = async () => {
    rows = await api('/customers?q=' + encodeURIComponent($('#cq').value));
    $('#ccount').textContent = `${rows.length} customer${rows.length === 1 ? '' : 's'}`;
    $('#clist').innerHTML = rows.length ? `<table class="t"><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Address</th><th class="r">Jobs</th><th class="r">Lifetime value</th><th>Last job</th></tr></thead><tbody>
      ${rows.map(c => `<tr class="click" data-href="#/customers/${c.id}"><td><b>${esc(c.name)}</b></td><td>${esc(c.phone || '')}</td><td>${esc(c.email || '')}</td><td>${esc(fullAddress(c.address, c.city, c.postal_code))}</td><td class="r">${c.job_count}</td><td class="r">${money(c.lifetime_value)}</td><td>${c.last_job ? esc(fmtDate(c.last_job)) : '<span class="s">—</span>'}</td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">No customers found.</div>`;
  };
  let tmr; $('#cq').oninput = () => { clearTimeout(tmr); tmr = setTimeout(load, 200); };
  $('#cadd').onclick = () => customerForm({}, id => go(`#/customers/${id}`));
  $('#cexp').onclick = () => downloadCSV('customers', rows, [['name', 'Name'], ['phone', 'Phone'], ['email', 'Email'], ['address', 'Address'], ['city', 'City'], ['source', 'Source'], ['job_count', 'Jobs'], ['lifetime_value', 'Lifetime value'], ['notes', 'Notes']]);
  await load();
};
async function customerDetail(main, id) {
  const c = await api(`/customers/${id}`);
  const paid = c.invoices.reduce((s, i) => s + i.amount_paid, 0);
  const owing = c.invoices.filter(i => ['sent', 'partial', 'overdue'].includes(i.display_status)).reduce((s, i) => s + (i.total - i.amount_paid), 0);
  main.innerHTML = `<a class="back" href="#/customers">${ICONS.back.replace('<svg', '<svg width="16" height="16"')} Customers</a>
    <div class="page-head"><div><h1>${esc(c.name)}</h1><div class="sub">Customer since ${esc(fmtDate(c.created_at))}</div></div>
    <div class="actions"><button class="btn" id="cedit">Edit</button><button class="btn danger" id="cdel">Delete</button><button class="btn" id="cquote">${ICONS.plus} Quote</button><button class="btn" id="cinv">${ICONS.plus} Invoice</button><button class="btn primary" id="cjob">${ICONS.plus} Book job</button></div></div>
    <div class="detail-grid">
      <div class="card pad"><h3>Contact</h3><dl class="kv">
        <dt>Phone</dt><dd>${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : '—'}</dd>
        <dt>Email</dt><dd>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '—'}</dd>
        <dt>Address</dt><dd>${esc(fullAddress(c.address, c.city, c.postal_code) || '—')}${c.address ? `<br><a target="_blank" rel="noopener" href="${mapsUrl(c.address, c.city, c.postal_code)}">Get directions</a>` : ''}</dd>
        <dt>Source</dt><dd>${esc(c.source || '—')}</dd>
        <dt>Total paid</dt><dd>${money(paid)}</dd>
        <dt>Balance owing</dt><dd class="${owing > 0 ? 'due' : ''}">${money(owing)}</dd>
        <dt>Notes</dt><dd style="white-space:pre-wrap">${esc(c.notes || '—')}</dd></dl></div>
      <div style="display:flex;flex-direction:column;gap:20px">
        <div class="card"><div class="card-head"><h3>Jobs (${c.jobs.length})</h3></div><div class="table-wrap">${c.jobs.length ? `<table class="t"><thead><tr><th>Date</th><th>Service</th><th>Status</th><th class="r">Price</th></tr></thead><tbody>
          ${c.jobs.map(j => `<tr class="click" data-href="#/jobs/${j.id}"><td>${esc(fmtDateTime(j.scheduled_at))}</td><td>${esc(j.service || '')}</td><td>${badge(JOB_STATUS, j.status)}</td><td class="r">${money(j.final_price ?? j.quoted_price)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No jobs yet.</div>'}</div></div>
        <div class="card"><div class="card-head"><h3>Invoices (${c.invoices.length})</h3></div><div class="table-wrap">${c.invoices.length ? `<table class="t"><thead><tr><th>Number</th><th>Issued</th><th>Status</th><th class="r">Total</th><th class="r">Balance</th></tr></thead><tbody>
          ${c.invoices.map(i => `<tr class="click" data-href="#/invoices/${i.id}"><td><b>${esc(i.number)}</b></td><td>${esc(fmtDate(i.issue_date))}</td><td>${badge(INV_STATUS, i.display_status)}</td><td class="r">${money(i.total)}</td><td class="r">${money(i.total - i.amount_paid)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No invoices yet.</div>'}</div></div>
      </div></div>`;
  $('#cedit').onclick = () => customerForm(c, () => route());
  $('#cdel').onclick = async () => { if (await confirmBox(`Delete ${c.name}? Their jobs and invoices will also be deleted.`)) { await api(`/customers/${id}`, { method: 'DELETE' }); await loadLookups(); toast('Customer deleted'); go('#/customers'); } };
  $('#cjob').onclick = () => jobForm({ customer_id: c.id, address: c.address, city: c.city, postal_code: c.postal_code, scheduled_at: `${todayStr()}T09:00` }, jid => go(`#/jobs/${jid}`));
  $('#cinv').onclick = () => invoiceEditor({ customer_id: c.id }, iid => go(`#/invoices/${iid}`));
  $('#cquote').onclick = () => quoteEditor({ customer_id: c.id, client_name: c.name, client_email: c.email, client_phone: c.phone, client_address: c.address, client_city: c.city, client_postal: c.postal_code }, qid => go(`#/quotes/${qid}`));
}

// ---------- leads ----------
function leadForm(values = {}, after) {
  const editing = !!values.id;
  formModal({
    title: editing ? 'Edit lead' : 'New lead', values,
    fields: [
      { name: 'name', label: 'Name', required: true, full: true },
      { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'email', label: 'Email', type: 'email' },
      { name: 'address', label: 'Address', full: true }, { name: 'city', label: 'City' }, { name: 'postal_code', label: 'Postal code', placeholder: 'e.g. N2L 3G1' },
      { name: 'service', label: 'Service wanted', type: 'select', options: settingsList('services'), blank: '—' },
      { name: 'estimate', label: 'Estimate ($)', type: 'number', step: '0.01' },
      { name: 'source', label: 'Source', type: 'select', options: settingsList('lead_sources'), blank: '—' },
      { name: 'campaign_id', label: 'Campaign', type: 'select', options: (state.lookups?.campaigns || []).map(c => [c.id, c.name]), blank: '— none —' },
      { name: 'status', label: 'Status', type: 'select', options: Object.entries(LEAD_STATUS).map(([k, v]) => [k, v[0]]), default: 'new' },
      { name: 'follow_up_date', label: 'Follow up on', type: 'date' },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true }
    ],
    onSubmit: async d => { editing ? await api(`/leads/${values.id}`, { method: 'PUT', body: d }) : await api('/leads', { method: 'POST', body: d }); toast(editing ? 'Lead updated' : 'Lead added'); after?.(); }
  });
}
function convertLead(l) {
  formModal({
    title: `Convert ${l.name} to a customer`, submitLabel: 'Convert',
    fields: [
      { name: 'scheduled_at', label: 'Book a job for (optional)', type: 'datetime-local', full: true },
      { name: 'service', label: 'Service', type: 'select', options: settingsList('services'), blank: '—' },
      { name: 'quoted_price', label: 'Quoted price ($)', type: 'number', step: '0.01' }
    ],
    values: { service: l.service, quoted_price: l.estimate },
    onSubmit: async d => {
      const r = await api(`/leads/${l.id}/convert`, { method: 'POST', body: d }); await loadLookups();
      toast(r.job_id ? 'Converted and job booked' : 'Converted to customer'); go(r.job_id ? `#/jobs/${r.job_id}` : `#/customers/${r.customer_id}`);
    }
  });
}
PAGES.leads = async (main, _id, params) => {
  let status = params.status || '', due = params.due === '1';
  main.innerHTML = `<div class="page-head"><div><h1>Leads</h1><div class="sub">Track enquiries from first contact to booked job.</div></div>
    <div class="actions"><input class="input search" id="lq" placeholder="Search leads…"><button class="btn primary" id="ladd">${ICONS.plus} New lead</button></div></div>
    <div class="toolbar pills" id="ltabs"></div><div class="card table-wrap" id="llist"></div>`;
  const load = async () => {
    const all = await api('/leads?q=' + encodeURIComponent($('#lq').value));
    const today = todayStr();
    const isDue = l => l.follow_up_date && l.follow_up_date <= today && !['won', 'lost'].includes(l.status);
    const counts = Object.fromEntries(Object.keys(LEAD_STATUS).map(k => [k, all.filter(l => l.status === k).length]));
    $('#ltabs').innerHTML = `<button class="pill ${!status && !due ? 'on' : ''}" data-s="">All<span class="count">${all.length}</span></button>` +
      `<button class="pill ${due ? 'on' : ''}" data-due="1">Follow-up due<span class="count">${all.filter(isDue).length}</span></button>` +
      Object.entries(LEAD_STATUS).map(([k, v]) => `<button class="pill ${status === k && !due ? 'on' : ''}" data-s="${k}">${v[0]}<span class="count">${counts[k]}</span></button>`).join('');
    $$('#ltabs .pill').forEach(b => b.onclick = () => { due = !!b.dataset.due; status = b.dataset.s || ''; load(); });
    const rows = all.filter(l => due ? isDue(l) : (!status || l.status === status));
    $('#llist').innerHTML = rows.length ? `<table class="t"><thead><tr><th>Name</th><th>Contact</th><th>Service / source</th><th class="r">Estimate</th><th>Follow up</th><th>Status</th><th></th></tr></thead><tbody>
      ${rows.map(l => `<tr data-id="${l.id}"><td><b>${esc(l.name)}</b><div class="s">${esc([l.city, l.postal_code].filter(Boolean).join(' '))} · added ${esc(fmtDate(l.created_at))}</div></td>
        <td>${esc(l.phone || '')}<div class="s">${esc(l.email || '')}</div></td><td>${esc(l.service || '—')}<div class="s">${esc([l.source, l.campaign_name].filter(Boolean).join(' · '))}</div></td><td class="r">${l.estimate != null ? money(l.estimate) : ''}</td>
        <td class="${isDue(l) ? 'due' : ''}">${l.follow_up_date ? esc(fmtDate(l.follow_up_date)) : ''}</td>
        <td><select class="input" data-status style="width:auto;padding:5px 8px">${opts(Object.entries(LEAD_STATUS).map(([k, v]) => [k, v[0]]), l.status)}</select></td>
        <td><div class="row-actions">${l.customer_id ? `<a class="btn sm" href="#/customers/${l.customer_id}">Customer</a>` : `<button class="btn sm" data-quote>Quote</button><button class="btn sm primary" data-convert>Convert</button>`}<button class="btn sm" data-edit>Edit</button><button class="btn sm danger" data-del title="Delete lead">Delete</button></div></td></tr>`).join('')}
      </tbody></table>` : `<div class="empty">No leads here.</div>`;
    $$('#llist tr[data-id]').forEach(tr => {
      const l = rows.find(x => String(x.id) === tr.dataset.id);
      $('[data-status]', tr).onchange = async e => { await api(`/leads/${l.id}`, { method: 'PUT', body: { status: e.target.value } }); toast('Status updated'); load(); };
      $('[data-edit]', tr).onclick = () => leadForm(l, load);
      $('[data-del]', tr).onclick = async () => { if (await confirmBox(`Delete lead ${l.name}?`)) { await api(`/leads/${l.id}`, { method: 'DELETE' }); load(); } };
      const cv = $('[data-convert]', tr); if (cv) cv.onclick = () => convertLead(l);
      const qb = $('[data-quote]', tr); if (qb) qb.onclick = () => quoteEditor({ lead_id: l.id, client_name: l.name, client_email: l.email, client_phone: l.phone, client_address: l.address, client_city: l.city, client_postal: l.postal_code, title: l.service }, qid => go(`#/quotes/${qid}`));
    });
  };
  let tmr; $('#lq').oninput = () => { clearTimeout(tmr); tmr = setTimeout(load, 200); };
  $('#ladd').onclick = () => leadForm({ follow_up_date: todayStr() }, load);
  await load();
};

// ---------- jobs ----------
PAGES.jobs = async (main, id, params) => {
  if (id) return jobDetail(main, id);
  let status = params.status || '', view = params.view || (status ? 'all' : 'upcoming');
  main.innerHTML = `<div class="page-head"><div><h1>Jobs</h1><div class="sub" id="jsub"></div></div>
    <div class="actions"><input class="input search" id="jq" placeholder="Search customer, city, service…"><button class="btn" id="jexp">${ICONS.download} Export</button><button class="btn primary" id="jadd">${ICONS.plus} Book job</button></div></div>
    <div class="toolbar"><div class="pills" id="jview"></div><select class="input" id="jstatus" style="width:auto">${opts(Object.entries(JOB_STATUS).map(([k, v]) => [k, v[0]]), status, 'All statuses')}</select></div>
    <div class="card table-wrap" id="jlist"></div>`;
  let rows = [];
  const VIEWS = [['upcoming', 'Upcoming'], ['past', 'Past'], ['all', 'All']];
  const load = async () => {
    $('#jview').innerHTML = VIEWS.map(([k, l]) => `<button class="pill ${view === k ? 'on' : ''}" data-v="${k}">${l}</button>`).join('');
    $$('#jview .pill').forEach(b => b.onclick = () => { view = b.dataset.v; load(); });
    const today = todayStr();
    const qs = new URLSearchParams({ q: $('#jq').value, status, order: view === 'upcoming' ? 'asc' : 'desc' });
    if (view === 'upcoming') qs.set('from', today);
    if (view === 'past') { const y = new Date(); y.setDate(y.getDate() - 1); qs.set('to', ymd(y)); }
    rows = await api('/jobs?' + qs);
    const sum = rows.reduce((s, j) => s + Number(j.final_price ?? j.quoted_price ?? 0), 0);
    $('#jsub').textContent = `${rows.length} job${rows.length === 1 ? '' : 's'} · ${money(sum)}`;
    $('#jlist').innerHTML = rows.length ? `<table class="t"><thead><tr><th>When</th><th>Customer</th><th>Service</th><th>Location</th><th>Status</th><th class="r">Quoted</th><th class="r">Final</th><th>Invoice</th></tr></thead><tbody>
      ${rows.map(j => `<tr class="click" data-href="#/jobs/${j.id}"><td><b>${esc(fmtDate(j.scheduled_at))}</b><div class="s">${esc(fmtTime(j.scheduled_at))}</div></td><td>${esc(j.customer_name)}<div class="s">${esc(j.customer_phone || '')}</div></td><td>${esc(j.service || '')}</td><td>${esc(j.city || '')}${j.postal_code ? `<div class="s">${esc(j.postal_code)}</div>` : ''}${j.address ? `<div style="margin-top:4px"><a class="btn sm" target="_blank" rel="noopener" href="${mapsUrl(j.address, j.city, j.postal_code)}">${ICONS.map} Directions</a></div>` : ''}</td><td>${badge(JOB_STATUS, j.status)}</td><td class="r">${money(j.quoted_price)}</td><td class="r">${j.final_price != null ? money(j.final_price) : '—'}</td><td>${j.invoice_id ? `<a href="#/invoices/${j.invoice_id}">View</a>` : '<span class="s">—</span>'}</td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">No jobs found.</div>`;
  };
  let tmr; $('#jq').oninput = () => { clearTimeout(tmr); tmr = setTimeout(load, 200); };
  $('#jstatus').onchange = e => { status = e.target.value; load(); };
  $('#jadd').onclick = () => jobForm({ scheduled_at: `${todayStr()}T09:00` }, jid => go(`#/jobs/${jid}`));
  $('#jexp').onclick = () => downloadCSV('jobs', rows, [['scheduled_at', 'Scheduled'], ['customer_name', 'Customer'], ['service', 'Service'], ['address', 'Address'], ['city', 'City'], ['status', 'Status'], ['quoted_price', 'Quoted'], ['final_price', 'Final'], ['crew', 'Crew'], ['notes', 'Notes']]);
  await load();
};
async function jobDetail(main, id) {
  const j = await api(`/jobs/${id}`);
  const c = j.customer;
  const jobCost = j.expenses.reduce((s, e) => s + e.amount, 0);
  const statusBtns = {
    booked: `<button class="btn" data-st="in_progress">Start job</button><button class="btn success" data-complete>Mark completed</button><button class="btn" data-st="cancelled">Cancel job</button>`,
    in_progress: `<button class="btn success" data-complete>Mark completed</button><button class="btn" data-st="booked">Back to booked</button>`,
    completed: `<button class="btn" data-st="booked">Reopen</button>`,
    cancelled: `<button class="btn" data-st="booked">Restore booking</button>`
  }[j.status] || '';
  main.innerHTML = `<a class="back" href="#/jobs">${ICONS.back.replace('<svg', '<svg width="16" height="16"')} Jobs</a>
    <div class="page-head"><div><h1>${esc(c.name)}${j.service ? ` — ${esc(j.service)}` : ''}</h1><div class="sub">${esc(fmtDate(j.scheduled_at))} at ${esc(fmtTime(j.scheduled_at))} &nbsp;${badge(JOB_STATUS, j.status)}</div></div>
    <div class="actions">${statusBtns}</div></div>
    <div class="detail-grid">
      <div class="card pad"><h3>Job details</h3><dl class="kv">
        <dt>Customer</dt><dd><a href="#/customers/${c.id}">${esc(c.name)}</a></dd>
        <dt>Phone</dt><dd>${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : '—'}</dd>
        <dt>Address</dt><dd>${esc(fullAddress(j.address, j.city, j.postal_code) || '—')}</dd>
        <dt>Duration</dt><dd>${j.duration_min ? `${Math.floor(j.duration_min / 60)}h ${j.duration_min % 60 ? (j.duration_min % 60) + 'm' : ''}` : '—'}</dd>
        <dt>Crew</dt><dd>${esc(j.crew || '—')}</dd>
        <dt>Quoted</dt><dd>${money(j.quoted_price)}</dd>
        <dt>Final price</dt><dd>${j.final_price != null ? money(j.final_price) : '—'}</dd>
        ${j.completed_at ? `<dt>Completed</dt><dd>${esc(fmtDateTime(j.completed_at))}</dd>` : ''}
        <dt>Notes</dt><dd style="white-space:pre-wrap">${esc(j.notes || '—')}</dd></dl>
        <div class="actions" style="margin-top:20px"><a class="btn primary" target="_blank" rel="noopener" href="${mapsUrl(j.address, j.city, j.postal_code)}">${ICONS.map} Get directions</a><button class="btn" id="jedit">Edit</button><button class="btn danger" id="jdel">Delete</button></div></div>
      <div style="display:flex;flex-direction:column;gap:20px">
        <div class="card pad"><h3>Invoice</h3>${j.invoice ? `<p style="margin:0 0 12px">Invoice <b>${esc(j.invoice.number)}</b> has been created for this job.</p><a class="btn primary" href="#/invoices/${j.invoice.id}">Open invoice</a>`
          : `<p style="margin:0 0 12px;color:var(--muted)">No invoice yet. Create one from this job — line item and price are filled in for you.</p><button class="btn primary" id="jinv">Create invoice</button>`}</div>
        <div class="card"><div class="card-head"><h3>Job costs · ${money(jobCost)}</h3><button class="btn sm" id="jexp">${ICONS.plus} Add expense</button></div>
          ${j.expenses.length ? `<div class="table-wrap"><table class="t"><tbody>${j.expenses.map(e => `<tr><td>${esc(fmtDate(e.date))}</td><td>${esc(e.category || '')}</td><td>${esc(e.vendor || '')} <span class="s">${esc(e.description || '')}</span></td><td class="r">${money(e.amount)}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">No expenses linked to this job.</div>`}
          ${j.final_price != null ? `<div style="padding:14px 22px;border-top:1px solid var(--border);display:flex;justify-content:space-between"><span>Job profit (final − costs)</span><b class="num">${money(j.final_price - jobCost)}</b></div>` : ''}</div>
      </div></div>`;
  $$('[data-st]', main).forEach(b => b.onclick = async () => { await api(`/jobs/${id}`, { method: 'PUT', body: { status: b.dataset.st } }); toast('Status updated'); route(); });
  $('[data-complete]', main) && ($('[data-complete]', main).onclick = () => completeJob(j, route));
  $('#jedit').onclick = () => jobForm(j, () => route());
  $('#jdel').onclick = async () => { if (await confirmBox('Delete this job?')) { await api(`/jobs/${id}`, { method: 'DELETE' }); toast('Job deleted'); go('#/jobs'); } };
  $('#jinv') && ($('#jinv').onclick = async () => { const r = await api(`/jobs/${id}/invoice`, { method: 'POST' }); toast('Invoice created'); go(`#/invoices/${r.id}`); });
  $('#jexp').onclick = () => expenseForm({ job_id: j.id, date: todayStr() }, route);
}

// ---------- calendar ----------
PAGES.calendar = async (main, _id, params) => {
  const now = new Date();
  const [y, m] = (params.m || `${now.getFullYear()}-${now.getMonth() + 1}`).split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  const days = []; for (let i = 0; i < 42; i++) { const d = new Date(start); d.setDate(start.getDate() + i); days.push(d); }
  while (days.length > 35 && days[days.length - 7].getMonth() !== m - 1) days.splice(-7);
  const evs = await api(`/calendar?from=${ymd(days[0])}&to=${ymd(days[days.length - 1])}`);
  const byDay = {}; evs.forEach(e => (byDay[e.scheduled_at.slice(0, 10)] ||= []).push(e));
  const prev = new Date(y, m - 2, 1), next = new Date(y, m, 1), today = todayStr();
  main.innerHTML = `<div class="cal-head"><h1>${MONTHS_LONG[m - 1]} ${y}</h1>
      <a class="btn sm" href="#/calendar?m=${prev.getFullYear()}-${prev.getMonth() + 1}" aria-label="Previous month">‹</a>
      <a class="btn sm" href="#/calendar">Today</a>
      <a class="btn sm" href="#/calendar?m=${next.getFullYear()}-${next.getMonth() + 1}" aria-label="Next month">›</a>
      <button class="btn sm primary" id="caladd">${ICONS.plus} Book job</button>
      <div class="legend">${Object.entries(JOB_STATUS).map(([k, v]) => `<span><i class="ev ${k}" style="padding:0"></i>${v[0]}</span>`).join('')}</div></div>
    <div class="cal"><div class="cal-dow">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div>${d}</div>`).join('')}</div>
    <div class="cal-grid">${days.map(d => {
      const k = ymd(d), list = byDay[k] || [];
      return `<div class="cal-day ${d.getMonth() !== m - 1 ? 'other' : ''} ${k === today ? 'today' : ''} ${list.length ? '' : 'emptyday'}"><div class="top"><span class="dn">${d.getDate()}<span class="dw">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}</span></span><button class="add" data-day="${k}" title="Book a job on ${esc(fmtDate(k))}">+</button></div>
        ${list.map(e => `<a class="ev ${e.status}" href="#/jobs/${e.id}" title="${esc(`${fmtTime(e.scheduled_at)} ${e.customer_name} — ${e.service || ''}\n${[e.address, e.city].filter(Boolean).join(', ')}`)}"><div class="l1">${esc(fmtTime(e.scheduled_at))} ${esc(e.customer_name)}</div>${e.city ? `<div class="l2">${esc(e.city)}</div>` : ''}</a>`).join('')}</div>`;
    }).join('')}</div>
    ${evs.some(e => Number(e.scheduled_at.slice(5, 7)) === m) ? '' : `<div class="cal-empty"><b>No jobs booked in ${MONTHS_LONG[m - 1]}.</b><span>Book one with the button below, or use ‹ › to look at other months.</span><button class="btn primary" data-calbook>${ICONS.plus} Book a job</button></div>`}</div>`;
  $$('[data-day]', main).forEach(b => b.onclick = () => jobForm({ scheduled_at: `${b.dataset.day}T09:00` }, () => route()));
  $('[data-calbook]', main) && ($('[data-calbook]', main).onclick = () => jobForm({ scheduled_at: `${todayStr()}T09:00` }, () => route()));
  $('#caladd').onclick = () => jobForm({ scheduled_at: `${todayStr()}T09:00` }, () => route());
};

// ---------- invoices ----------
async function invoiceEditor(values = {}, after) {
  await loadLookups();
  const s = state.lookups.settings, editing = !!values.id;
  const termsDays = s.invoice_terms_days === '' || s.invoice_terms_days == null ? 14 : Number(s.invoice_terms_days);
  const due = new Date(); due.setDate(due.getDate() + termsDays);
  const v = { issue_date: todayStr(), due_date: ymd(due), tax_rate: s.tax_rate, items: [{ description: '', qty: 1, unit_price: '' }], ...values };
  const m = modal({
    title: editing ? `Edit invoice ${v.number}` : 'New invoice', wide: true,
    body: `<div class="form-error" hidden></div><div class="form-grid">
      ${fieldHTML({ name: 'customer_id', label: 'Customer', type: 'select', required: true, full: true, blank: 'Select a customer…', options: state.lookups.customers.map(c => [c.id, c.name + (c.city ? ` — ${c.city}` : '')]), extra: `<div style="margin-top:6px"><a href="#" data-newcust>+ Add a new customer</a></div>` }, v.customer_id)}
      ${fieldHTML({ name: 'title', label: 'Project name (shown on the invoice)', full: true, placeholder: 'e.g. 3-Way Switch & GFCI Replacement' }, v.title)}
      ${fieldHTML({ name: 'issue_date', label: 'Invoice date', type: 'date', required: true }, v.issue_date)}
      ${fieldHTML({ name: 'due_date', label: 'Due date (same as invoice date = Due Upon Receipt)', type: 'date' }, v.due_date)}
      ${fieldHTML({ name: 'tax_rate', label: 'Tax rate (% HST)', type: 'number', step: '0.01' }, v.tax_rate)}
      ${fieldHTML({ name: 'number', label: 'Invoice number', placeholder: 'Auto' }, v.number)}</div>
      <h3 style="margin:22px 0 8px;font-size:15px">Line items</h3>
      <table class="items-table"><thead><tr><th>Description</th><th style="width:80px">Qty</th><th style="width:130px">Unit price</th><th style="width:110px;text-align:right">Amount</th><th style="width:30px"></th></tr></thead><tbody id="items"></tbody></table>
      <button class="btn sm" id="additem" style="margin-top:8px">${ICONS.plus} Add line</button>
      <div class="totals" id="tots"></div>
      ${fieldHTML({ name: 'notes', label: 'Notes / terms shown on invoice', type: 'textarea', full: true }, v.notes)}`,
    foot: `<button class="btn" data-cancel>Cancel</button><button class="btn primary" data-save>${editing ? 'Save' : 'Create invoice'}</button>`
  });
  const el = m.el, tb = $('#items', el);
  const row = it => `<tr><td><input class="input" data-k="description" value="${esc(it.description)}" placeholder="e.g. Full roof replacement — 25 sq"></td><td><input class="input" data-k="qty" type="number" step="any" value="${esc(it.qty)}"></td><td><input class="input" data-k="unit_price" type="number" step="0.01" value="${esc(it.unit_price)}"></td><td class="num" style="text-align:right" data-amt></td><td><button class="del" title="Remove">&times;</button></td></tr>`;
  const items = () => $$('tr', tb).map(tr => Object.fromEntries($$('input', tr).map(i => [i.dataset.k, i.value])));
  const recalc = () => {
    let sub = 0;
    $$('tr', tb).forEach(tr => { const q = Number($('[data-k=qty]', tr).value) || 0, p = Number($('[data-k=unit_price]', tr).value) || 0; sub += q * p; $('[data-amt]', tr).textContent = money(q * p); });
    const rate = Number($('[name=tax_rate]', el).value) || 0, tax = Math.round(sub * rate) / 100;
    $('#tots', el).innerHTML = `<div><span>Subtotal</span><span>${money(sub)}</span></div><div><span>HST (${rate}%)</span><span>${money(tax)}</span></div><div class="grand"><span>Total</span><span>${money(sub + tax)}</span></div>`;
  };
  tb.innerHTML = (v.items.length ? v.items : [{ description: '', qty: 1, unit_price: '' }]).map(row).join('');
  el.addEventListener('input', recalc);
  tb.addEventListener('click', e => { if (e.target.closest('.del')) { e.target.closest('tr').remove(); recalc(); } });
  $('#additem', el).onclick = () => { tb.insertAdjacentHTML('beforeend', row({ description: '', qty: 1, unit_price: '' })); recalc(); };
  // add a customer without leaving the invoice; they're selected as soon as they're saved
  $('[data-newcust]', el).onclick = e => {
    e.preventDefault();
    customerForm({}, id => {
      $('[name=customer_id]', el).innerHTML = opts(state.lookups.customers.map(c => [c.id, c.name + (c.city ? ` — ${c.city}` : '')]), id, 'Select a customer…');
    });
  };
  $('[data-cancel]', el).onclick = m.close;
  recalc();
  $('[data-save]', el).onclick = async () => {
    const body = { items: items() };
    for (const k of ['customer_id', 'title', 'issue_date', 'due_date', 'tax_rate', 'number', 'notes']) body[k] = $(`[name=${k}]`, el).value;
    body.tax_rate = Number(body.tax_rate) || 0;
    if (!body.number) delete body.number;
    try {
      if (!body.customer_id) throw new Error('Choose a customer');
      if (!body.items.some(i => i.description || Number(i.unit_price))) throw new Error('Add at least one line item');
      const r = editing ? await api(`/invoices/${v.id}`, { method: 'PUT', body }) : await api('/invoices', { method: 'POST', body });
      m.close(); toast(editing ? 'Invoice saved' : 'Invoice created'); after?.(r.id);
    } catch (e) { const er = $('.form-error', el); er.hidden = false; er.textContent = e.message; }
  };
}
PAGES.invoices = async (main, id, params) => {
  if (id) return invoiceDetail(main, id);
  let status = params.status || '';
  main.innerHTML = `<div class="page-head"><div><h1>Invoices</h1><div class="sub" id="isub"></div></div>
    <div class="actions"><input class="input search" id="iq" placeholder="Search number or customer…"><button class="btn" id="iexp">${ICONS.download} Export</button><button class="btn primary" id="iadd">${ICONS.plus} New invoice</button></div></div>
    <div class="toolbar pills" id="itabs"></div><div class="card table-wrap" id="ilist"></div>`;
  let rows = [];
  const load = async () => {
    const all = await api('/invoices?q=' + encodeURIComponent($('#iq').value));
    const tabs = [['', 'All'], ['draft', 'Draft'], ['sent', 'Sent'], ['partial', 'Partial'], ['overdue', 'Overdue'], ['paid', 'Paid'], ['void', 'Void']];
    $('#itabs').innerHTML = tabs.map(([k, l]) => `<button class="pill ${status === k ? 'on' : ''}" data-s="${k}">${l}<span class="count">${k ? all.filter(i => i.display_status === k).length : all.length}</span></button>`).join('');
    $$('#itabs .pill').forEach(b => b.onclick = () => { status = b.dataset.s; load(); });
    rows = all.filter(i => !status || i.display_status === status);
    const bal = rows.filter(i => i.display_status !== 'void').reduce((s, i) => s + (i.total - i.amount_paid), 0);
    $('#isub').textContent = `${rows.length} invoice${rows.length === 1 ? '' : 's'} · ${money(bal)} outstanding`;
    $('#ilist').innerHTML = rows.length ? `<table class="t"><thead><tr><th>Number</th><th>Customer</th><th>Issued</th><th>Due</th><th>Status</th><th class="r">Total</th><th class="r">Paid</th><th class="r">Balance</th></tr></thead><tbody>
      ${rows.map(i => `<tr class="click" data-href="#/invoices/${i.id}"><td><b>${esc(i.number)}</b></td><td>${esc(i.customer_name)}</td><td>${esc(fmtDate(i.issue_date))}</td><td class="${i.display_status === 'overdue' ? 'due' : ''}">${esc(i.due_date ? fmtDate(i.due_date) : '—')}</td><td>${badge(INV_STATUS, i.display_status)}</td><td class="r">${money(i.total)}</td><td class="r">${money(i.amount_paid)}</td><td class="r">${i.status === 'void' ? '—' : money(i.total - i.amount_paid)}</td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">No invoices here.</div>`;
  };
  let tmr; $('#iq').oninput = () => { clearTimeout(tmr); tmr = setTimeout(load, 200); };
  $('#iadd').onclick = () => invoiceEditor({}, iid => go(`#/invoices/${iid}`));
  $('#iexp').onclick = () => downloadCSV('invoices', rows, [['number', 'Number'], ['customer_name', 'Customer'], ['issue_date', 'Issued'], ['due_date', 'Due'], ['display_status', 'Status'], ['subtotal', 'Subtotal'], ['tax', 'Tax'], ['total', 'Total'], ['amount_paid', 'Paid'], [r => (r.total - r.amount_paid).toFixed(2), 'Balance']]);
  await load();
};
async function invoiceDetail(main, id) {
  const inv = await api(`/invoices/${id}`);
  const s = state.lookups.settings;
  const balance = inv.total - inv.amount_paid;
  main.innerHTML = `<a class="back no-print" href="#/invoices">${ICONS.back.replace('<svg', '<svg width="16" height="16"')} Invoices</a>
    <div class="page-head no-print"><div><h1>Invoice ${esc(inv.number)}</h1><div class="sub">${badge(INV_STATUS, inv.display_status)}</div></div>
      <div class="actions">${inv.status === 'draft' ? `<button class="btn" id="isent">Mark as sent</button>` : ''}<a class="btn" href="/api/invoices/${inv.id}/pdf">${ICONS.download} Download PDF</a><button class="btn" data-print>${ICONS.print} Print</button>${inv.status !== 'void' ? `<button class="btn navy" id="iemail">${ICONS.mail} Email to client</button>` : ''}
      ${inv.status !== 'void' && balance > 0.004 ? `<button class="btn primary" id="ipay">${ICONS.dollar} Record payment</button>` : ''}</div></div>
    <div class="detail-grid doc-grid">
      ${invoiceHTML(inv.template)}
      <div class="no-print" style="display:flex;flex-direction:column;gap:20px">
        <div class="card"><div class="card-head"><h3>Payments</h3></div>${inv.payments.length ? `<div class="table-wrap"><table class="t"><tbody>${inv.payments.map(p => `<tr><td>${esc(fmtDate(p.date))}<div class="s">${esc(p.method || '')}</div></td><td class="r">${money(p.amount)}</td><td style="width:40px"><button class="btn sm ghost" data-delpay="${p.id}" title="Remove payment">&times;</button></td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">No payments recorded.</div>`}</div>
        ${emailHistoryCard(inv.emails)}
        <div class="card pad"><h3>Manage</h3><div class="actions" style="flex-direction:column;align-items:stretch">
          ${inv.job_id ? `<a class="btn" href="#/jobs/${inv.job_id}">View job</a>` : ''}<a class="btn" href="#/customers/${inv.customer_id}">View customer</a>
          <button class="btn" id="iedit">Edit invoice</button>${inv.status !== 'void' ? `<button class="btn" id="ivoid">Void invoice</button>` : ''}<button class="btn danger" id="idel">Delete invoice</button></div></div>
      </div></div>`;
  $('#isent') && ($('#isent').onclick = async () => { await api(`/invoices/${id}`, { method: 'PUT', body: { status: 'sent' } }); toast('Marked as sent'); route(); });
  $('#iemail') && ($('#iemail').onclick = () => emailComposer({
    path: `/invoices/${id}/email`, title: `Email invoice ${inv.number}`, to: inv.customer_email,
    subject: `Invoice ${inv.number} from ${s.company_name}`,
    message: `Hi ${(inv.customer_name || '').split(' ')[0]},\n\nThank you for your business. Your invoice ${inv.number} is attached${inv.due_date && balance > 0.004 ? `, with the balance due by ${fmtDate(inv.due_date)}` : ''}.\n\nPlease let us know if you have any questions.`
  }));
  $('#ipay') && ($('#ipay').onclick = () => formModal({
    title: 'Record payment', submitLabel: 'Record payment',
    fields: [{ name: 'amount', label: 'Amount ($)', type: 'number', step: '0.01', required: true }, { name: 'date', label: 'Date received', type: 'date', required: true },
      { name: 'method', label: 'Method', type: 'select', options: ['E-transfer', 'Cash', 'Cheque', 'Credit card', 'Debit', 'Financing', 'Other'] }, { name: 'notes', label: 'Reference / notes' }],
    values: { amount: balance.toFixed(2), date: todayStr() },
    onSubmit: async d => { await api(`/invoices/${id}/payments`, { method: 'POST', body: d }); toast('Payment recorded'); route(); }
  }));
  $$('[data-delpay]', main).forEach(b => b.onclick = async () => { if (await confirmBox('Remove this payment?', 'Remove')) { await api(`/payments/${b.dataset.delpay}`, { method: 'DELETE' }); route(); } });
  $('#iedit').onclick = () => invoiceEditor(inv, () => route());
  $('#ivoid') && ($('#ivoid').onclick = async () => { if (await confirmBox('Void this invoice? It will no longer count as invoiced revenue.', 'Void')) { await api(`/invoices/${id}`, { method: 'PUT', body: { status: 'void' } }); route(); } });
  $('#idel').onclick = async () => { if (await confirmBox(`Delete invoice ${inv.number} and its payments?`)) { await api(`/invoices/${id}`, { method: 'DELETE' }); toast('Invoice deleted'); go('#/invoices'); } };
}

// ---------- invoice (Gravity Contractors' invoice layout — same as the PDF; data comes from the server) ----------
function invoiceHTML(t) {
  const rows = (list) => list.filter(r => r[1]).map(([l, v]) => `<div class="iv-row"><b>${esc(l)}:</b><span>${esc(v).replace(/\n/g, '<br>')}</span></div>`).join('');
  return `<article class="iv">
    <header class="iv-head">
      <div><div class="iv-co">${esc(t.company.display.toUpperCase())}</div>
        <div class="iv-sub">${esc(t.company.contactLine)}${t.company.hst ? `<br>HST #: ${esc(t.company.hst)}` : ''}</div></div>
      <div class="iv-right"><div class="iv-title">INVOICE</div>${t.meta.map(([l, v]) => `<div>${esc(l)}: <b>${esc(v)}</b></div>`).join('')}</div>
    </header>
    <div class="iv-boxes">
      <section class="iv-box"><h4>CUSTOMER DETAILS</h4>${rows(t.customer)}</section>
      <section class="iv-box"><h4>PROJECT DETAILS</h4>${rows(t.project) || '<div class="iv-row"><span class="muted">—</span></div>'}</section>
    </div>
    <div class="iv-bar">DETAILED SCOPE OF WORK &amp; PRICING BREAKDOWN</div>
    <div class="table-wrap"><table class="iv-table"><thead><tr><th>#</th><th>ITEM / SERVICE DESCRIPTION</th><th class="r">QTY</th><th class="r">LINE TOTAL</th></tr></thead><tbody>
      ${t.items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.description)}${it.detail ? `<div class="muted">${esc(it.detail)}</div>` : ''}</td><td class="r">${esc(it.qty)}</td><td class="r">${esc(it.lineTotal)}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="iv-scope">Total Scope Amount: <span>${esc(t.scopeTotal)}</span></div>
    <div class="iv-pair">
      <section class="iv-panel"><div class="iv-bar">PAYMENT SCHEDULE &amp; STATUS</div>
        <table class="iv-sched"><thead><tr><th>Stage</th><th>%</th><th>Description</th></tr></thead><tbody>
        ${t.schedule.map(r => `<tr><td><b>${esc(r[0])}</b></td><td>${esc(r[1])}</td><td>${esc(r[2])}</td></tr>`).join('')}</tbody></table></section>
      <section class="iv-panel"><div class="iv-bar gold">FINANCIAL SUMMARY</div>
        ${t.summary.map(([l, v]) => `<div class="iv-sum"><span>${esc(l)}</span><span>${esc(v)}</span></div>`).join('')}
        <div class="iv-sum grand"><span>${esc(t.grand[0])}</span><span>${esc(t.grand[1])}</span></div></section>
    </div>
    ${t.note ? `<div class="iv-note"><b>Note:</b> ${esc(t.note)}</div>` : ''}
    ${t.terms.length ? `<div class="iv-bar">TERMS &amp; CONDITIONS</div><ol class="iv-terms">${t.terms.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
    <footer class="iv-foot"><span>${esc(t.company.display)} — Invoice ${esc(t.number)}</span><span>Page 1 of 1</span></footer>
  </article>`;
}

// ---------- branded document (quotes & invoices) ----------
function docHTML({ kind, number, company: co, client, clientLabel, dates = [], title, items, tax_rate, subtotal, tax, total, after = [], sections = [], terms, tail = '' }) {
  const coLines = [co.company_address, co.company_phone, co.company_email].filter(Boolean);
  const clientLines = [client.address, client.city, client.phone, client.email].filter(Boolean);
  return `<article class="doc">
    <header class="doc-head">
      <div class="doc-logo"><img src="/logo.png" alt="Gravity Contractors logo"></div>
      <div class="doc-co"><div class="doc-co-name">${esc(co.company_name || 'Gravity Contractors Ltd.')}</div>
        ${coLines.length ? `<div class="doc-co-lines">${coLines.map(esc).join('<br>')}</div>` : ''}${co.hst_number ? `<div class="doc-co-lines">HST # ${esc(co.hst_number)}</div>` : ''}</div>
      <div class="doc-title"><div class="t">${esc(kind)}</div><div class="n">${esc(number)}</div></div>
    </header>
    <div class="doc-stripe"></div>
    <div class="doc-body">
      <div class="doc-meta">
        <div><div class="doc-lbl">${esc(clientLabel)}</div><div class="doc-who">${esc(client.name)}</div>${clientLines.length ? `<div class="doc-muted">${clientLines.map(esc).join('<br>')}</div>` : ''}</div>
        <dl class="doc-dates">${dates.map(([l, v]) => `<div><dt>${esc(l)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      </div>
      ${title ? `<div class="doc-project"><span class="doc-lbl">Project</span><div>${esc(title)}</div></div>` : ''}
      ${sections.filter(s => s[1]).map(([h, body]) => `<section class="doc-section"><div class="doc-lbl">${esc(h)}</div><div class="doc-pre">${esc(body)}</div></section>`).join('')}
      <div class="table-wrap"><table class="doc-table"><thead><tr><th>Description</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Amount</th></tr></thead><tbody>
        ${items.map(i => `<tr><td>${esc(i.description)}</td><td class="r">${esc(i.qty)}</td><td class="r">${money(i.unit_price)}</td><td class="r">${money(i.qty * i.unit_price)}</td></tr>`).join('')}</tbody></table></div>
      <div class="doc-totals">
        <div><span>Subtotal</span><span>${money(subtotal)}</span></div>
        <div><span>HST (${esc(tax_rate)}%)</span><span>${money(tax)}</span></div>
        <div class="doc-grand"><span>Total</span><span>${money(total)}</span></div>
        ${after.map(([l, v, strong]) => `<div class="${strong ? 'doc-strong' : ''}"><span>${esc(l)}</span><span>${esc(v)}</span></div>`).join('')}
      </div>
      ${terms ? `<section class="doc-section doc-terms"><div class="doc-lbl">Terms &amp; conditions</div><div class="doc-pre">${esc(terms)}</div></section>` : ''}
      ${tail}
    </div>
    <footer class="doc-foot"><span>Thank you for choosing ${esc(co.company_name || 'Gravity Contractors')}</span>${co.company_phone || co.company_email ? `<span>${esc([co.company_phone, co.company_email].filter(Boolean).join('  ·  '))}</span>` : ''}</footer>
  </article>`;
}
function quoteDoc(q, company) {
  const deposit = q.deposit_percent > 0 ? Math.round(q.total * q.deposit_percent) / 100 : 0;
  const resp = q.status === 'accepted' ? `<div class="doc-accept ok"><b>Accepted</b>${q.responded_by ? ` by ${esc(q.responded_by)}` : ''}${q.responded_at ? ` on ${esc(fmtDate(q.responded_at))}` : ''}</div>`
    : q.status === 'declined' ? `<div class="doc-accept no"><b>Declined</b>${q.responded_at ? ` on ${esc(fmtDate(q.responded_at))}` : ''}</div>`
    : `<div class="doc-sign"><div><span></span>Client signature</div><div><span></span>Date</div></div>`;
  return docHTML({
    kind: 'Quote', number: q.number, company, title: q.title,
    client: { name: q.client_name, address: q.client_address, city: [q.client_city, q.client_postal].filter(Boolean).join(' '), phone: q.client_phone, email: q.client_email }, clientLabel: 'Prepared for',
    dates: [['Quote date', fmtDate(q.issue_date)], ...(q.valid_until ? [['Valid until', fmtDate(q.valid_until)]] : [])],
    items: q.items, tax_rate: q.tax_rate, subtotal: q.subtotal, tax: q.tax, total: q.total,
    after: deposit ? [[`Deposit to book (${q.deposit_percent}%)`, money(deposit), true]] : [],
    sections: [['Scope of work', q.scope]], terms: q.terms, tail: resp
  });
}

// ---------- emailing quotes & invoices ----------
// The CRM sends a branded email with the PDF attached, from the account set in Settings → Email.
async function emailComposer({ path, title, to, subject, message }) {
  await loadLookups();
  const s = state.lookups.settings;
  if (!s.smtp_user || !s.smtp_pass_set) {
    const m = modal({
      title: 'Email isn’t set up yet',
      body: `<p style="margin:0 0 12px">To send branded quotes and invoices with the PDF attached, the CRM needs to know which email account to send from. It takes about 3 minutes, once.</p>
        <p style="margin:0;color:var(--muted)">${me.role === 'admin' ? 'Go to <b>Settings → Email</b> and follow the steps there.' : 'Ask an admin to set it up in Settings → Email.'} Until then you can use <b>Download PDF</b> and attach it to an email yourself.</p>`,
      foot: `<button class="btn" data-close>Close</button>${me.role === 'admin' ? '<button class="btn primary" data-setup>Set up email</button>' : ''}`
    });
    $('[data-close]', m.el).onclick = m.close;
    $('[data-setup]', m.el) && ($('[data-setup]', m.el).onclick = () => { m.close(); go('#/settings?email=1'); });
    return;
  }
  formModal({
    title, submitLabel: 'Send email', wide: true,
    fields: [
      { name: 'to', label: 'To', type: 'email', required: true, placeholder: 'client@example.com' },
      { name: 'cc', label: 'CC (optional)', placeholder: 'Separate several with commas' },
      { name: 'subject', label: 'Subject', required: true, full: true },
      { name: 'message', label: 'Message (appears above the branded summary)', type: 'textarea', full: true },
      { name: 'attach', label: 'Attach the PDF', type: 'checkbox', default: true, full: true,
        extra: `<div class="s" style="color:var(--muted);margin-top:4px">Sent from ${esc(s.smtp_user)} as a branded email with your logo and a summary of the amounts${path.includes('/quotes/') ? ', plus a button for the client to view and accept the quote online' : ''}.</div>` }
    ],
    values: { to: to || '', subject, message, attach: true },
    onSubmit: async d => {
      const r = await api(path, { method: 'POST', body: d });
      toast(`Emailed to ${r.to.join(', ')}`); route();
    }
  });
}
function emailHistoryCard(emails) {
  if (!emails?.length) return '';
  return `<div class="card"><div class="card-head"><h3>Emails sent</h3></div><div class="table-wrap"><table class="t"><tbody>${emails.map(e => `<tr><td>${esc(fmtDateTime(e.sent_at))}<div class="s">To ${esc(e.to_addr)}${e.cc_addr ? `, cc ${esc(e.cc_addr)}` : ''}${e.attached ? ' · PDF attached' : ''}${e.sent_by ? ` · by ${esc(e.sent_by)}` : ''}</div></td></tr>`).join('')}</tbody></table></div></div>`;
}

// ---------- quotes ----------
async function quoteEditor(values = {}, after) {
  await loadLookups();
  const L = state.lookups, s = L.settings, editing = !!values.id;
  const valid = new Date(); valid.setDate(valid.getDate() + Number(s.quote_valid_days || 30));
  const v = { issue_date: todayStr(), valid_until: ymd(valid), tax_rate: s.tax_rate, deposit_percent: s.quote_deposit_percent || 0, terms: s.quote_terms, items: [{ description: '', qty: 1, unit_price: '' }], ...values };
  const linkVal = v.customer_id ? `c:${v.customer_id}` : v.lead_id ? `l:${v.lead_id}` : '';
  const leadOpts = !v.lead_id || L.leads.some(l => l.id === v.lead_id) ? L.leads : [...L.leads, { id: v.lead_id, name: v.client_name, city: v.client_city }];
  const m = modal({
    title: editing ? `Edit quote ${v.number}` : 'New quote', wide: true,
    body: `<div class="form-error" hidden></div>
      <div class="form-grid">
        <div class="field full"><label for="f_link">Client</label><select class="input" id="f_link" name="link">
          <option value="">— New client (type details below) —</option>
          ${L.customers.length ? `<optgroup label="Customers">${L.customers.map(c => `<option value="c:${c.id}" ${linkVal === `c:${c.id}` ? 'selected' : ''}>${esc(c.name)}${c.city ? ' — ' + esc(c.city) : ''}</option>`).join('')}</optgroup>` : ''}
          ${leadOpts.length ? `<optgroup label="Open leads">${leadOpts.map(l => `<option value="l:${l.id}" ${linkVal === `l:${l.id}` ? 'selected' : ''}>${esc(l.name)}${l.city ? ' — ' + esc(l.city) : ''}</option>`).join('')}</optgroup>` : ''}
        </select></div>
        ${fieldHTML({ name: 'client_name', label: 'Client name', required: true }, v.client_name)}
        ${fieldHTML({ name: 'client_email', label: 'Client email', type: 'email' }, v.client_email)}
        ${fieldHTML({ name: 'client_phone', label: 'Client phone', type: 'tel' }, v.client_phone)}
        ${fieldHTML({ name: 'client_address', label: 'Property address' }, v.client_address)}
        ${fieldHTML({ name: 'client_city', label: 'City' }, v.client_city)}
        ${fieldHTML({ name: 'client_postal', label: 'Postal code', placeholder: 'e.g. N2L 3G1' }, v.client_postal)}
        ${fieldHTML({ name: 'title', label: 'Project title', placeholder: 'e.g. Full roof replacement — 2-storey home' }, v.title)}
        ${fieldHTML({ name: 'issue_date', label: 'Quote date', type: 'date', required: true }, v.issue_date)}
        ${fieldHTML({ name: 'valid_until', label: 'Valid until', type: 'date' }, v.valid_until)}
        ${fieldHTML({ name: 'tax_rate', label: 'Tax rate (% HST)', type: 'number', step: '0.01' }, v.tax_rate)}
        ${fieldHTML({ name: 'deposit_percent', label: 'Deposit to book (%)', type: 'number', step: '1' }, v.deposit_percent)}
        ${fieldHTML({ name: 'scope', label: 'Scope of work (shown to client)', type: 'textarea', full: true, placeholder: 'What’s included: tear-off, materials, ice & water shield, clean-up, warranty…' }, v.scope)}
      </div>
      <h3 style="margin:22px 0 8px;font-size:15px">Line items</h3>
      <div class="table-wrap"><table class="items-table"><thead><tr><th>Description</th><th style="width:80px">Qty</th><th style="width:130px">Unit price</th><th style="width:110px;text-align:right">Amount</th><th style="width:30px"></th></tr></thead><tbody id="qitems"></tbody></table></div>
      <button class="btn sm" id="qadditem" style="margin-top:8px">${ICONS.plus} Add line</button>
      <div class="totals" id="qtots"></div>
      <div class="form-grid" style="margin-top:12px">${fieldHTML({ name: 'terms', label: 'Terms & conditions', type: 'textarea', full: true }, v.terms)}</div>`,
    foot: `<button class="btn" data-cancel>Cancel</button><button class="btn primary" data-save>${editing ? 'Save quote' : 'Create quote'}</button>`
  });
  const el = m.el, tb = $('#qitems', el), F = n => $(`[name=${n}]`, el);
  const row = it => `<tr><td><input class="input" data-k="description" value="${esc(it.description)}" placeholder="e.g. Remove & dispose old shingles"></td><td><input class="input" data-k="qty" type="number" step="any" value="${esc(it.qty)}"></td><td><input class="input" data-k="unit_price" type="number" step="0.01" value="${esc(it.unit_price)}"></td><td class="num" style="text-align:right" data-amt></td><td><button class="del" title="Remove">&times;</button></td></tr>`;
  const recalc = () => {
    let sub = 0;
    $$('tr', tb).forEach(tr => { const q = Number($('[data-k=qty]', tr).value) || 0, p = Number($('[data-k=unit_price]', tr).value) || 0; sub += q * p; $('[data-amt]', tr).textContent = money(q * p); });
    const rate = Number(F('tax_rate').value) || 0, tax = Math.round(sub * rate) / 100, dep = Number(F('deposit_percent').value) || 0;
    $('#qtots', el).innerHTML = `<div><span>Subtotal</span><span>${money(sub)}</span></div><div><span>HST (${rate}%)</span><span>${money(tax)}</span></div><div class="grand"><span>Total</span><span>${money(sub + tax)}</span></div>${dep ? `<div><span>Deposit (${dep}%)</span><span>${money((sub + tax) * dep / 100)}</span></div>` : ''}`;
  };
  tb.innerHTML = (v.items.length ? v.items : [{ description: '', qty: 1, unit_price: '' }]).map(row).join('');
  el.addEventListener('input', recalc);
  tb.addEventListener('click', e => { if (e.target.closest('.del')) { e.target.closest('tr').remove(); recalc(); } });
  $('#qadditem', el).onclick = () => { tb.insertAdjacentHTML('beforeend', row({ description: '', qty: 1, unit_price: '' })); recalc(); $$('tr:last-child input', tb)[0].focus(); };
  F('link').onchange = () => {
    const [t, idv] = F('link').value.split(':');
    const src = t === 'c' ? L.customers.find(c => String(c.id) === idv) : t === 'l' ? L.leads.find(l => String(l.id) === idv) : null;
    if (!src) return;
    for (const k of ['name', 'email', 'phone', 'address', 'city']) F('client_' + k).value = src[k] || '';
    F('client_postal').value = src.postal_code || '';
    if (t === 'l' && src.service && !F('title').value) F('title').value = src.service;
  };
  $('[data-cancel]', el).onclick = m.close;
  recalc();
  $('[data-save]', el).onclick = async () => {
    const [t, idv] = F('link').value.split(':');
    const body = { customer_id: t === 'c' ? Number(idv) : null, lead_id: t === 'l' ? Number(idv) : null, items: $$('tr', tb).map(tr => Object.fromEntries($$('input', tr).map(i => [i.dataset.k, i.value]))) };
    for (const k of ['client_name', 'client_email', 'client_phone', 'client_address', 'client_city', 'client_postal', 'title', 'issue_date', 'valid_until', 'scope', 'terms']) body[k] = F(k).value;
    body.tax_rate = Number(F('tax_rate').value) || 0; body.deposit_percent = Number(F('deposit_percent').value) || 0;
    try {
      if (!body.client_name.trim()) throw new Error('Enter the client’s name');
      if (!body.items.some(i => i.description || Number(i.unit_price))) throw new Error('Add at least one line item');
      const r = editing ? await api(`/quotes/${v.id}`, { method: 'PUT', body }) : await api('/quotes', { method: 'POST', body });
      m.close(); toast(editing ? 'Quote saved' : 'Quote created'); after?.(r.id);
    } catch (e) { const er = $('.form-error', el); er.hidden = false; er.textContent = e.message; el.scrollTop = 0; }
  };
}

PAGES.quotes = async (main, id, params) => {
  if (id) return quoteDetail(main, id);
  let status = params.status || '';
  main.innerHTML = `<div class="page-head"><div><h1>Quotes</h1><div class="sub" id="qsub"></div></div>
    <div class="actions"><input class="input search" id="qq" placeholder="Search number, client, project…"><button class="btn" id="qexp">${ICONS.download} Export</button><button class="btn primary" id="qadd">${ICONS.plus} New quote</button></div></div>
    <div class="toolbar pills" id="qtabs"></div><div class="card table-wrap" id="qlist"></div>`;
  let rows = [];
  const load = async () => {
    const all = await api('/quotes?q=' + encodeURIComponent($('#qq').value));
    $('#qtabs').innerHTML = [['', 'All'], ['draft', 'Draft'], ['sent', 'Awaiting reply'], ['accepted', 'Accepted'], ['declined', 'Declined'], ['expired', 'Expired']]
      .map(([k, l]) => `<button class="pill ${status === k ? 'on' : ''}" data-s="${k}">${l}<span class="count">${k ? all.filter(q => q.display_status === k).length : all.length}</span></button>`).join('');
    $$('#qtabs .pill').forEach(b => b.onclick = () => { status = b.dataset.s; load(); });
    rows = all.filter(q => !status || q.display_status === status);
    const won = all.filter(q => q.status === 'accepted').length, decided = all.filter(q => ['accepted', 'declined'].includes(q.status)).length;
    $('#qsub').textContent = `${rows.length} quote${rows.length === 1 ? '' : 's'} · ${money(rows.reduce((s, q) => s + q.total, 0))}${decided ? ` · ${Math.round(won / decided * 100)}% accepted` : ''}`;
    $('#qlist').innerHTML = rows.length ? `<table class="t"><thead><tr><th>Quote</th><th>Client</th><th>Project</th><th>Date</th><th>Valid until</th><th>Status</th><th class="r">Total</th></tr></thead><tbody>
      ${rows.map(q => `<tr class="click" data-href="#/quotes/${q.id}"><td><b>${esc(q.number)}</b></td><td>${esc(q.client_name)}<div class="s">${esc(q.client_city || '')}</div></td><td>${esc(q.title || '')}</td><td>${esc(fmtDate(q.issue_date))}</td><td class="${q.display_status === 'expired' ? 'due' : ''}">${q.valid_until ? esc(fmtDate(q.valid_until)) : '—'}</td><td>${badge(QUOTE_STATUS, q.display_status)}</td><td class="r">${money(q.total)}</td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">No quotes here yet. Create one, fill in the details, and send the client a branded copy.</div>`;
  };
  let tmr; $('#qq').oninput = () => { clearTimeout(tmr); tmr = setTimeout(load, 200); };
  $('#qadd').onclick = () => quoteEditor({}, qid => go(`#/quotes/${qid}`));
  $('#qexp').onclick = () => downloadCSV('quotes', rows, [['number', 'Number'], ['client_name', 'Client'], ['client_email', 'Email'], ['client_phone', 'Phone'], ['client_city', 'City'], ['title', 'Project'], ['issue_date', 'Date'], ['valid_until', 'Valid until'], ['display_status', 'Status'], ['subtotal', 'Subtotal'], ['tax', 'Tax'], ['total', 'Total']]);
  await load();
};

async function quoteDetail(main, id) {
  const q = await api(`/quotes/${id}`);
  const s = state.lookups.settings;
  const link = `${location.origin}/q/${q.token}`;
  // Private setups (this PC, home network, or a Tailscale address) can't be opened by clients.
  const isLocal = /^(localhost|127\.|192\.168\.|10\.|100\.)|\.ts\.net$/.test(location.hostname);
  const st = q.display_status;
  main.innerHTML = `<a class="back no-print" href="#/quotes">${ICONS.back.replace('<svg', '<svg width="16" height="16"')} Quotes</a>
    <div class="page-head no-print"><div><h1>Quote ${esc(q.number)}</h1><div class="sub">${badge(QUOTE_STATUS, st)} ${q.sent_at ? `<span style="margin-left:8px">Sent ${esc(fmtDate(q.sent_at))}</span>` : ''}</div></div>
      <div class="actions"><button class="btn" id="qedit">Edit</button><a class="btn" href="/api/quotes/${q.id}/pdf">${ICONS.download} Download PDF</a><button class="btn" id="qsend">${ICONS.link} Share link</button><button class="btn primary" id="qemail">${ICONS.mail} Email to client</button></div></div>
    <div class="detail-grid doc-grid">
      ${quoteDoc(q, s)}
      <div class="no-print" style="display:flex;flex-direction:column;gap:20px">
        <div class="card pad"><h3>Client response</h3>
          ${q.status === 'accepted' ? `<p style="margin:0 0 6px"><b style="color:var(--green)">Accepted</b>${q.responded_by ? ` — ${esc(q.responded_by)}` : ''}</p><p class="s" style="margin:0;color:var(--muted)">${esc(fmtDateTime(q.responded_at))}</p>`
            : q.status === 'declined' ? `<p style="margin:0 0 6px"><b style="color:var(--red)">Declined</b>${q.responded_by ? ` — ${esc(q.responded_by)}` : ''}</p><p class="s" style="margin:0;color:var(--muted)">${esc(fmtDateTime(q.responded_at))}</p>`
            : st === 'expired' ? `<p style="margin:0;color:var(--muted)">Expired on ${esc(fmtDate(q.valid_until))}. Edit the “valid until” date to re-open it.</p>`
            : q.status === 'sent' ? `<p style="margin:0;color:var(--muted)">Waiting for the client to accept or decline.</p>` : `<p style="margin:0;color:var(--muted)">Not sent yet.</p>`}
          ${q.client_note ? `<div style="margin-top:12px;padding:10px 12px;background:var(--gray-bg);border-radius:8px;white-space:pre-wrap">“${esc(q.client_note)}”</div>` : ''}
          ${['draft', 'sent'].includes(q.status) ? `<div class="actions" style="margin-top:14px"><button class="btn sm success" data-mark="accepted">Mark accepted</button><button class="btn sm" data-mark="declined">Mark declined</button></div>` : ''}
          ${['accepted', 'declined'].includes(q.status) ? `<div class="actions" style="margin-top:14px"><button class="btn sm" data-mark="sent">Reset to awaiting reply</button></div>` : ''}
        </div>
        ${emailHistoryCard(q.emails)}
        <div class="card pad"><h3>Next steps</h3><div class="actions" style="flex-direction:column;align-items:stretch">
          ${q.job ? `<a class="btn" href="#/jobs/${q.job.id}">View booked job · ${esc(fmtDate(q.job.scheduled_at))}</a>` : `<button class="btn primary" id="qjob">Book job from this quote</button>`}
          ${q.invoice ? `<a class="btn" href="#/invoices/${q.invoice.id}">View invoice ${esc(q.invoice.number)}</a>` : `<button class="btn" id="qinv">Create invoice from quote</button>`}
          ${q.customer_id ? `<a class="btn" href="#/customers/${q.customer_id}">View customer</a>` : ''}
          <button class="btn" id="qdup">Duplicate quote</button>
          <button class="btn danger" id="qdel">Delete quote</button></div></div>
      </div></div>`;

  $('#qedit').onclick = () => quoteEditor(q, () => route());
  $('#qemail').onclick = () => emailComposer({
    path: `/quotes/${id}/email`, title: `Email quote ${q.number}`, to: q.client_email,
    subject: `Your quote ${q.number} from ${s.company_name}`,
    message: `Hi ${(q.client_name || '').split(' ')[0]},\n\nThank you for the opportunity to quote your project${q.title ? ` (${q.title})` : ''}. Your quote is attached${['draft', 'sent'].includes(q.status) && st !== 'expired' ? ', and you can view and accept it online with the button below' : ''}.\n\nAny questions, just reply to this email or give us a call.`
  });
  $('#qsend').onclick = async () => {
    if (q.status === 'draft') await api(`/quotes/${id}/send`, { method: 'POST' });
    const first = (q.client_name || '').split(' ')[0];
    const sms = `sms:${encodeURIComponent(q.client_phone || '')}?&body=${encodeURIComponent(`Hi ${first}, here's your quote from ${s.company_name}: ${link}`)}`;
    const m = modal({
      title: 'Send quote to client',
      body: `<p style="margin:0 0 14px">Your client gets a branded page where they can view, download and <b>accept or decline</b> the quote. You'll see their answer here.</p>
        <div class="field"><label>Client link</label><div style="display:flex;gap:8px"><input class="input" readonly value="${esc(link)}" id="qlink"><button class="btn" id="qcopy">Copy</button></div></div>
        ${isLocal ? `<div class="form-error" style="margin-top:14px;background:var(--amber-bg);border-color:var(--amber-bd);color:var(--amber)">This CRM is private, so this link only opens on your own devices — clients can't open it. Use <b>Email with PDF</b> instead — the PDF is attached to the email.</div>` : ''}
        <div class="actions" style="margin-top:16px"><button class="btn primary" id="qmail2">${ICONS.mail} Email with PDF</button>${q.client_phone ? `<a class="btn" href="${sms}">Text client</a>` : ''}<a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Preview client page</a><a class="btn" href="/api/quotes/${q.id}/pdf">${ICONS.download} Download PDF</a></div>`,
    });
    $('#qcopy', m.el).onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Link copied'); } catch { $('#qlink', m.el).select(); document.execCommand('copy'); toast('Link copied'); } };
    $('#qmail2', m.el).onclick = () => { m.close(); $('#qemail').click(); };
    $('.x', m.el).addEventListener('click', () => route());
    if (q.status === 'draft') toast('Quote marked as sent');
  };
  $$('[data-mark]', main).forEach(b => b.onclick = async () => { await api(`/quotes/${id}`, { method: 'PUT', body: { status: b.dataset.mark } }); toast('Quote updated'); route(); });
  $('#qjob') && ($('#qjob').onclick = () => formModal({
    title: 'Book job from quote', submitLabel: 'Book job',
    fields: [{ name: 'scheduled_at', label: 'Start date & time', type: 'datetime-local', required: true, full: true }, { name: 'service', label: 'Service', type: 'select', options: settingsList('services'), blank: '—', full: true }],
    values: { scheduled_at: `${todayStr()}T09:00` },
    onSubmit: async d => { const r = await api(`/quotes/${id}/job`, { method: 'POST', body: d }); await loadLookups(); toast('Job booked — client saved as a customer'); go(`#/jobs/${r.id}`); }
  }));
  $('#qinv') && ($('#qinv').onclick = async () => { const r = await api(`/quotes/${id}/invoice`, { method: 'POST' }); await loadLookups(); toast('Invoice created'); go(`#/invoices/${r.id}`); });
  $('#qdup').onclick = () => { const { id: _i, number, token, status, sent_at, responded_at, responded_by, client_note, job_id, invoice_id, job, invoice, issue_date, valid_until, ...rest } = q; quoteEditor(rest, nid => go(`#/quotes/${nid}`)); };
  $('#qdel').onclick = async () => { if (await confirmBox(`Delete quote ${q.number}? The client link will stop working.`)) { await api(`/quotes/${id}`, { method: 'DELETE' }); toast('Quote deleted'); go('#/quotes'); } };
}

async function renderPublicQuote(token) {
  document.title = 'Your quote | Gravity Contractors';
  const app = $('#app');
  const r = await fetch(`/api/public/quotes/${encodeURIComponent(token)}`);
  const data = await r.json().catch(() => null);
  if (!r.ok) { app.innerHTML = `<div class="public"><div class="public-bar"><img src="/logo.png" alt="Gravity Contractors"></div><div class="card empty" style="max-width:520px;margin:40px auto">${esc(data?.error || 'This quote could not be found.')}</div></div>`; return; }
  const { quote: q, company: co } = data;
  const st = q.display_status;
  const respond = st === 'sent' ? `<form class="respond card no-print" id="resp">
      <h2>Ready to go ahead?</h2><p>Type your full name and click <b>Accept quote</b> to approve this quote. We'll be in touch to book your start date.</p>
      <div class="form-error" hidden></div>
      <div class="form-grid"><div class="field"><label for="r_name">Your full name</label><input class="input" id="r_name" name="name" autocomplete="name" placeholder="${esc(q.client_name)}"></div>
      <div class="field"><label for="r_note">Note for us (optional)</label><input class="input" id="r_note" name="note" placeholder="Questions, preferred start date…"></div></div>
      <div class="actions" style="margin-top:16px"><button class="btn primary lg" data-act="accept">Accept quote</button><button class="btn lg" data-act="decline">Decline</button></div></form>`
    : `<div class="respond card no-print"><h2>${st === 'accepted' ? 'Thank you — this quote has been accepted.' : st === 'declined' ? 'This quote was declined.' : 'This quote has expired.'}</h2>
      <p>${st === 'accepted' ? "We'll contact you shortly to schedule your project." : `Please contact us${co.company_phone ? ` at ${esc(co.company_phone)}` : ''} if you'd like an updated quote.`}</p></div>`;
  app.innerHTML = `<div class="public">
    <div class="public-bar no-print" style="justify-content:flex-end"><a class="btn" href="/api/public/quotes/${encodeURIComponent(token)}/pdf">${ICONS.download} Download PDF</a></div>
    ${quoteDoc(q, co)}${respond}</div>`;
  $$('[data-act]', app).forEach(b => b.onclick = async e => {
    e.preventDefault();
    const f = $('#resp'), act = b.dataset.act;
    if (act === 'decline' && !(await confirmBox('Decline this quote?', 'Decline'))) return;
    try {
      const res = await fetch(`/api/public/quotes/${encodeURIComponent(token)}/respond`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: act, name: f.elements.name.value, note: f.elements.note.value }) });
      const out = await res.json(); if (!res.ok) throw new Error(out.error);
      renderPublicQuote(token); scrollTo(0, 0);
    } catch (err) { const el = $('.form-error', f); el.hidden = false; el.textContent = err.message; }
  });
}

// ---------- expenses ----------
async function expenseForm(values = {}, after) {
  const editing = !!values.id;
  const jobs = await api('/jobs?order=desc');
  formModal({
    title: editing ? 'Edit expense' : 'Add expense', values,
    fields: [
      { name: 'date', label: 'Date', type: 'date', required: true }, { name: 'amount', label: 'Amount ($)', type: 'number', step: '0.01', required: true },
      { name: 'category', label: 'Category', type: 'select', options: settingsList('expense_categories'), blank: '—' }, { name: 'vendor', label: 'Vendor / paid to' },
      { name: 'job_id', label: 'Linked job (optional)', type: 'select', full: true, blank: '— not job-specific —', options: jobs.slice(0, 300).map(j => [j.id, `${fmtDate(j.scheduled_at)} — ${j.customer_name}${j.service ? ` (${j.service})` : ''}`]) },
      { name: 'description', label: 'Description', type: 'textarea', full: true }
    ],
    onSubmit: async d => { editing ? await api(`/expenses/${values.id}`, { method: 'PUT', body: d }) : await api('/expenses', { method: 'POST', body: d }); toast(editing ? 'Expense updated' : 'Expense added'); after?.(); }
  });
}
function rangeFor(period) {
  const t = new Date(), y = t.getFullYear(), m = t.getMonth();
  if (period === 'month') return [ymd(new Date(y, m, 1)), ymd(new Date(y, m + 1, 0))];
  if (period === 'last_month') return [ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))];
  if (period === 'quarter') { const q = Math.floor(m / 3) * 3; return [ymd(new Date(y, q, 1)), ymd(new Date(y, q + 3, 0))]; }
  if (period === 'year') return [ymd(new Date(y, 0, 1)), ymd(new Date(y, 11, 31))];
  return ['', ''];
}
PAGES.expenses = async (main) => {
  main.innerHTML = `<div class="page-head"><div><h1>Expenses</h1><div class="sub" id="esub"></div></div>
    <div class="actions"><input class="input search" id="eq" placeholder="Search vendor or description…"><button class="btn" id="eexp">${ICONS.download} Export</button><button class="btn primary" id="eadd">${ICONS.plus} Add expense</button></div></div>
    <div class="toolbar"><div class="pills" id="eper"></div><select class="input" id="ecat" style="width:auto">${opts(settingsList('expense_categories'), '', 'All categories')}</select></div>
    <div class="card table-wrap" id="elist"></div>`;
  const PER = [['month', 'This month'], ['last_month', 'Last month'], ['quarter', 'This quarter'], ['year', 'This year'], ['all', 'All time']];
  let rows = [];
  const load = async () => {
    $('#eper').innerHTML = PER.map(([k, l]) => `<button class="pill ${state.expPeriod === k ? 'on' : ''}" data-p="${k}">${l}</button>`).join('');
    $$('#eper .pill').forEach(b => b.onclick = () => { state.expPeriod = b.dataset.p; load(); });
    const [from, to] = rangeFor(state.expPeriod);
    rows = await api(`/expenses?` + new URLSearchParams({ from, to, category: $('#ecat').value, q: $('#eq').value }));
    const total = rows.reduce((s, e) => s + e.amount, 0);
    $('#esub').textContent = `${rows.length} expense${rows.length === 1 ? '' : 's'} · ${money(total)}`;
    $('#elist').innerHTML = rows.length ? `<table class="t"><thead><tr><th>Date</th><th>Category</th><th>Vendor</th><th>Description</th><th>Job</th><th class="r">Amount</th><th></th></tr></thead><tbody>
      ${rows.map(e => `<tr data-id="${e.id}"><td>${esc(fmtDate(e.date))}</td><td>${esc(e.category || '')}</td><td>${esc(e.vendor || '')}</td><td>${esc(e.description || '')}</td><td>${e.job_id ? `<a href="#/jobs/${e.job_id}">${esc(e.job_customer || 'Job')}</a>` : ''}</td><td class="r">${money(e.amount)}</td><td style="text-align:right;white-space:nowrap"><button class="btn sm" data-edit>Edit</button> <button class="btn sm danger" data-del>Delete</button></td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="5">Total</td><td class="r">${money(total)}</td><td></td></tr></tfoot></table>` : `<div class="empty">No expenses in this period.</div>`;
    $$('#elist tr[data-id]').forEach(tr => {
      const e = rows.find(x => String(x.id) === tr.dataset.id);
      $('[data-edit]', tr).onclick = () => expenseForm(e, load);
      $('[data-del]', tr).onclick = async () => { if (await confirmBox('Delete this expense?')) { await api(`/expenses/${e.id}`, { method: 'DELETE' }); load(); } };
    });
  };
  let tmr; $('#eq').oninput = () => { clearTimeout(tmr); tmr = setTimeout(load, 200); };
  $('#ecat').onchange = load;
  $('#eadd').onclick = () => expenseForm({ date: todayStr() }, load);
  $('#eexp').onclick = () => downloadCSV('expenses', rows, [['date', 'Date'], ['category', 'Category'], ['vendor', 'Vendor'], ['description', 'Description'], ['job_customer', 'Job'], ['amount', 'Amount']]);
  await load();
};

// ---------- marketing ----------
function campaignForm(values = {}, after) {
  const editing = !!values.id;
  formModal({
    title: editing ? 'Edit campaign' : 'New campaign', values,
    fields: [
      { name: 'name', label: 'Campaign name', required: true, full: true, placeholder: 'e.g. Spring roofing — Google Ads' },
      { name: 'channel', label: 'Channel', type: 'select', options: settingsList('lead_sources'), blank: '—' }, { name: 'spend', label: 'Total spend ($)', type: 'number', step: '0.01' },
      { name: 'start_date', label: 'Start date', type: 'date' }, { name: 'end_date', label: 'End date', type: 'date' },
      { name: 'notes', label: 'Notes', type: 'textarea', full: true }
    ],
    onSubmit: async d => { editing ? await api(`/campaigns/${values.id}`, { method: 'PUT', body: d }) : await api('/campaigns', { method: 'POST', body: d }); await loadLookups(); toast('Campaign saved'); after?.(); }
  });
}
PAGES.marketing = async (main) => {
  const [camps, rep] = await Promise.all([api('/campaigns'), api('/reports?period=custom&from=2000-01-01&to=2999-12-31')]);
  const spend = camps.reduce((s, c) => s + (c.spend || 0), 0), leads = camps.reduce((s, c) => s + c.lead_count, 0), rev = camps.reduce((s, c) => s + c.revenue, 0);
  main.innerHTML = `<div class="page-head"><div><h1>Marketing</h1><div class="sub">See which campaigns and lead sources actually bring in work. Tag leads with a campaign to track results.</div></div>
    <div class="actions"><button class="btn primary" id="madd">${ICONS.plus} New campaign</button></div></div>
    <div class="grid g4">${stat('dollar', money(spend), 'Total ad spend')}${stat('leads', leads, 'Campaign leads')}${stat('reports', leads ? money(spend / leads) : '—', 'Cost per lead')}${stat('check', spend ? (rev / spend).toFixed(1) + '×' : '—', 'Return on spend', { hint: `${money(rev)} completed-job revenue` })}</div>
    <div class="section-label">Campaigns</div>
    <div class="card table-wrap">${camps.length ? `<table class="t"><thead><tr><th>Campaign</th><th>Channel</th><th>Dates</th><th class="r">Spend</th><th class="r">Leads</th><th class="r">Cost / lead</th><th class="r">Won</th><th class="r">Revenue</th><th></th></tr></thead><tbody>
      ${camps.map(c => `<tr data-id="${c.id}"><td><b>${esc(c.name)}</b>${c.notes ? `<div class="s">${esc(c.notes)}</div>` : ''}</td><td>${esc(c.channel || '')}</td><td>${c.start_date ? esc(fmtDate(c.start_date)) : ''}${c.end_date ? ' – ' + esc(fmtDate(c.end_date)) : ''}</td><td class="r">${money(c.spend)}</td><td class="r">${c.lead_count}</td><td class="r">${c.lead_count ? money((c.spend || 0) / c.lead_count) : '—'}</td><td class="r">${c.won_count}</td><td class="r">${money(c.revenue)}</td><td style="text-align:right;white-space:nowrap"><button class="btn sm" data-edit>Edit</button> <button class="btn sm danger" data-del>Delete</button></td></tr>`).join('')}</tbody></table>`
      : `<div class="empty">No campaigns yet. Add one to track ad spend against the leads it brings in.</div>`}</div>
    <div class="section-label">Lead sources (all time)</div>
    <div class="card table-wrap">${rep.leadSources.length ? `<table class="t"><thead><tr><th>Source</th><th class="r">Leads</th><th class="r">Won</th><th class="r">Win rate</th></tr></thead><tbody>
      ${rep.leadSources.map(r => `<tr><td>${esc(r.label)}</td><td class="r">${r.leads}</td><td class="r">${r.won}</td><td class="r">${r.leads ? ((r.won / r.leads) * 100).toFixed(0) + '%' : '—'}</td></tr>`).join('')}</tbody></table>` : `<div class="empty">No leads yet.</div>`}</div>`;
  $('#madd').onclick = () => campaignForm({ start_date: todayStr() }, route);
  $$('tr[data-id]', main).forEach(tr => {
    const c = camps.find(x => String(x.id) === tr.dataset.id);
    $('[data-edit]', tr).onclick = () => campaignForm(c, route);
    $('[data-del]', tr).onclick = async () => { if (await confirmBox(`Delete campaign ${c.name}? Leads stay, but lose the campaign tag.`)) { await api(`/campaigns/${c.id}`, { method: 'DELETE' }); await loadLookups(); route(); } };
  });
};

// ---------- reports ----------
PAGES.reports = async (main) => {
  const RP = [['month', 'This month'], ['quarter', 'This quarter'], ['year', 'This year']];
  const r = await api(`/reports?period=${state.repPeriod}`);
  const mlabel = k => MONTHS[Number(k.slice(5)) - 1];
  const mtip = k => `${MONTHS_LONG[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`;
  const totC = r.monthlyCollected.reduce((s, x) => s + x.value, 0), totE = r.monthlyExpenses.reduce((s, x) => s + x.value, 0);
  main.innerHTML = `<div class="page-head"><div><h1>Reports</h1><div class="sub">Last 12 months, plus a breakdown for the selected period.</div></div></div>
    <div class="grid g3">${stat('dollar', money(totC), 'Collected · 12 months')}${stat('expenses', money(totE), 'Expenses · 12 months')}${stat('reports', money(totC - totE), 'Profit · 12 months', { warn: totC - totE < 0 })}</div>
    <div class="grid g2" style="margin-top:20px">
      <div class="card pad"><h3>Cash collected per month</h3>${barChart(r.monthlyCollected.map(x => ({ label: mlabel(x.month), tip: mtip(x.month), value: x.value })))}</div>
      <div class="card pad"><h3>Expenses per month</h3>${barChart(r.monthlyExpenses.map(x => ({ label: mlabel(x.month), tip: mtip(x.month), value: x.value })))}</div>
      <div class="card pad"><h3>Jobs completed per month</h3>${barChart(r.monthlyJobs.map(x => ({ label: mlabel(x.month), tip: mtip(x.month), value: x.value })), { fmt: v => `${v} job${v === 1 ? '' : 's'}` })}</div>
      <div class="card pad"><h3>Top customers · ${esc(RP.find(p => p[0] === state.repPeriod)[1].toLowerCase())}</h3>${hBars(r.topCustomers.map(c => ({ ...c, label: c.name })), 'revenue', money, 'label', x => `${x.jobs} job${x.jobs === 1 ? '' : 's'}`)}</div>
    </div>
    <h2 class="block">Breakdown</h2>
    <div class="pills" id="rper">${RP.map(([k, l]) => `<button class="pill ${state.repPeriod === k ? 'on' : ''}" data-p="${k}">${l}</button>`).join('')}</div>
    <div class="grid g2" style="margin-top:20px">
      <div class="card pad"><h3>Revenue by service</h3>${hBars(r.byService, 'revenue', money, 'label', x => `${x.jobs} job${x.jobs === 1 ? '' : 's'}`)}</div>
      <div class="card pad"><h3>Revenue by city</h3>${hBars(r.byCity, 'revenue', money, 'label', x => `${x.jobs} job${x.jobs === 1 ? '' : 's'}`)}</div>
      <div class="card pad"><h3>Expenses by category</h3>${hBars(r.expenseByCategory, 'amount')}</div>
      <div class="card pad"><h3>Leads by source</h3>${hBars(r.leadSources, 'leads', v => `${v} lead${v === 1 ? '' : 's'}`, 'label', x => `${x.won} won`)}</div>
    </div>`;
  $$('#rper .pill').forEach(b => b.onclick = () => { state.repPeriod = b.dataset.p; const y = scrollY; route().then(() => scrollTo(0, y)); });
};

// ---------- settings ----------
PAGES.settings = async (main) => {
  const [s, users] = await Promise.all([api('/settings'), api('/users')]);
  const isAdmin = me.role === 'admin';
  const lines = k => (s[k] || []).join('\n');
  main.innerHTML = `<div class="page-head"><div><h1>Settings</h1><div class="sub">${isAdmin ? 'Company details, lists and team access.' : 'Only admins can change company settings.'}</div></div></div>
    <div class="grid g2" style="align-items:start">
      <form class="card pad" id="sco"><h3>Company</h3><div class="form-grid">
        ${fieldHTML({ name: 'company_name', label: 'Company name', full: true }, s.company_name)}
        ${fieldHTML({ name: 'company_phone', label: 'Phone' }, s.company_phone)}${fieldHTML({ name: 'company_email', label: 'Email' }, s.company_email)}
        ${fieldHTML({ name: 'company_website', label: 'Website', full: true, placeholder: 'www.gravitycontractors.ca' }, s.company_website)}
        ${fieldHTML({ name: 'company_address', label: 'Address (shown on invoices)', type: 'textarea', full: true }, s.company_address)}
        ${fieldHTML({ name: 'hst_number', label: 'HST / GST number' }, s.hst_number)}${fieldHTML({ name: 'tax_rate', label: 'Default tax rate (%)', type: 'number', step: '0.01' }, s.tax_rate)}
        ${fieldHTML({ name: 'invoice_prefix', label: 'Invoice number prefix' }, s.invoice_prefix)}${fieldHTML({ name: 'invoice_start_number', label: 'Next invoices start from number', type: 'number' }, s.invoice_start_number)}
        ${fieldHTML({ name: 'invoice_terms_days', label: 'Payment terms (days, 0 = due upon receipt)', type: 'number' }, s.invoice_terms_days)}
        ${fieldHTML({ name: 'invoice_terms', label: 'Invoice terms & conditions — one per line ({hst_number} inserts your HST #)', type: 'textarea', full: true }, s.invoice_terms)}
        ${fieldHTML({ name: 'quote_prefix', label: 'Quote number prefix' }, s.quote_prefix)}${fieldHTML({ name: 'quote_valid_days', label: 'Quotes valid for (days)', type: 'number' }, s.quote_valid_days)}
        ${fieldHTML({ name: 'quote_deposit_percent', label: 'Default deposit on quotes (%)', type: 'number' }, s.quote_deposit_percent)}
        ${fieldHTML({ name: 'quote_terms', label: 'Default quote terms & conditions', type: 'textarea', full: true }, s.quote_terms)}
      </div><div class="actions" style="margin-top:16px"><button class="btn primary" ${isAdmin ? '' : 'disabled'}>Save company details</button></div></form>
      <form class="card pad" id="semail" autocomplete="off"><h3>Email <span style="font-weight:400;font-size:13px">${s.smtp_user && s.smtp_pass_set ? `<span class="badge b-green" style="text-transform:none">Ready — sending from ${esc(s.smtp_user)}</span>` : '<span class="badge b-amber">Not set up</span>'}</span></h3>
        <p style="margin:0 0 12px;color:var(--muted)">Quotes and invoices are sent from this Gmail account as branded emails with the PDF attached. Copies appear in its <b>Sent</b> folder and client replies come back to it.</p>
        ${isAdmin ? `<details style="margin-bottom:14px"${s.smtp_pass_set ? '' : ' open'}><summary style="cursor:pointer;font-weight:600">How to get a Gmail app password (3 minutes, once)</summary>
          <ol style="margin:10px 0 0;padding-left:20px;color:var(--ink-2);line-height:1.7">
            <li>Sign in to the Gmail account you send from (e.g. gravitycontractorsltd@gmail.com).</li>
            <li>Turn on <b>2-Step Verification</b> if it isn't on: <a href="https://myaccount.google.com/signinoptions/twosv" target="_blank" rel="noopener">myaccount.google.com/signinoptions/twosv</a></li>
            <li>Open <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener">myaccount.google.com/apppasswords</a>, type <b>Gravity CRM</b> as the name and click <b>Create</b>.</li>
            <li>Copy the 16-letter password Google shows and paste it below. It only works for sending email — it can't be used to sign in to your Google account.</li>
          </ol></details>` : ''}
        <div class="form-grid">
          ${fieldHTML({ name: 'smtp_user', label: 'Gmail address to send from', type: 'email', placeholder: 'gravitycontractorsltd@gmail.com' }, s.smtp_user)}
          ${fieldHTML({ name: 'smtp_pass', label: 'App password', type: 'password', placeholder: s.smtp_pass_set ? 'Saved — leave blank to keep it' : '16-letter app password' })}
          ${fieldHTML({ name: 'email_from_name', label: 'Sender name clients see', placeholder: s.company_name }, s.email_from_name)}
          ${fieldHTML({ name: 'smtp_host', label: 'Mail server (leave as is for Gmail)' }, s.smtp_host)}
        </div>
        ${isAdmin ? `<div class="actions" style="margin-top:16px"><button class="btn primary">Save email settings</button><button type="button" class="btn" id="stest" ${s.smtp_user && s.smtp_pass_set ? '' : 'disabled'}>${ICONS.mail} Send test email</button></div>` : ''}</form>
      <form class="card pad" id="slists"><h3>Lists <span style="font-weight:400;color:var(--muted);font-size:13px">— one per line</span></h3><div class="form-grid">
        ${fieldHTML({ name: 'services', label: 'Services you offer', type: 'textarea', full: true }, lines('services'))}
        ${fieldHTML({ name: 'lead_sources', label: 'Lead sources / channels', type: 'textarea', full: true }, lines('lead_sources'))}
        ${fieldHTML({ name: 'expense_categories', label: 'Expense categories', type: 'textarea', full: true }, lines('expense_categories'))}
      </div><div class="actions" style="margin-top:16px"><button class="btn primary" ${isAdmin ? '' : 'disabled'}>Save lists</button></div></form>
      <div class="card"><div class="card-head"><h3>Team</h3>${isAdmin ? `<button class="btn sm" id="uadd">${ICONS.plus} Add user</button>` : ''}</div>
        <div class="table-wrap"><table class="t"><tbody>${users.map(u => `<tr><td><b>${esc(u.name)}</b><div class="s">${esc(u.email)}</div></td><td>${badge({ admin: ['Admin', 'b-blue'], staff: ['Staff', 'b-gray'] }, u.role)}</td><td style="text-align:right;white-space:nowrap">${isAdmin && u.id !== me.id ? `<button class="btn sm" data-resetuser="${u.id}" data-name="${esc(u.name)}">Reset password</button> <button class="btn sm" data-roleuser="${u.id}" data-role="${u.role === 'admin' ? 'staff' : 'admin'}">Make ${u.role === 'admin' ? 'staff' : 'admin'}</button> <button class="btn sm danger" data-deluser="${u.id}">Remove</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
      ${isAdmin ? `<div class="card pad"><h3>Backup</h3><p style="margin:0 0 14px;color:var(--muted)">A copy of all your data is saved automatically every day (last 30 kept). You can also download a complete copy right now and keep it somewhere safe.</p><a class="btn" href="/api/backup" download>${ICONS.download} Download backup</a></div>` : ''}
      <form class="card pad" id="sme"><h3>My account</h3><div class="form-grid">
        ${fieldHTML({ name: 'name', label: 'Name' }, me.name)}${fieldHTML({ name: 'email', label: 'Email', type: 'email' }, me.email)}
        ${fieldHTML({ name: 'password', label: 'New password (leave blank to keep)', type: 'password', full: true })}
      </div><div class="actions" style="margin-top:16px"><button class="btn primary">Update my account</button></div></form>
    </div>`;
  $('#sco').onsubmit = async e => { e.preventDefault(); const body = Object.fromEntries(new FormData(e.target)); await api('/settings', { method: 'PUT', body }); await loadLookups(); renderShell(); toast('Company details saved'); route(); };
  if (!isAdmin) $$('#semail input').forEach(i => { i.disabled = true; });
  $('#semail').onsubmit = async e => {
    e.preventDefault(); if (!isAdmin) return;
    const body = Object.fromEntries(new FormData(e.target));
    body.smtp_pass = String(body.smtp_pass || '').replace(/\s+/g, ''); // Google shows it in groups of 4
    body.smtp_port = /gmail/i.test(body.smtp_host || '') ? '465' : (s.smtp_port || '465');
    try { await api('/settings', { method: 'PUT', body }); await loadLookups(); toast('Email settings saved'); route(); } catch (err) { toast(err.message, true); }
  };
  $('#stest') && ($('#stest').onclick = () => formModal({
    title: 'Send a test email', submitLabel: 'Send test',
    fields: [{ name: 'to', label: 'Send it to', type: 'email', required: true, full: true }], values: { to: me.email },
    onSubmit: async d => { await api('/email/test', { method: 'POST', body: d }); toast(`Test email sent to ${d.to} — check the inbox`); }
  }));
  if (new URLSearchParams(location.hash.split('?')[1] || '').get('email')) $('#semail').scrollIntoView({ block: 'start' });
  $('#slists').onsubmit = async e => {
    e.preventDefault(); const f = new FormData(e.target); const body = {};
    for (const k of ['services', 'lead_sources', 'expense_categories']) body[k] = String(f.get(k)).split('\n').map(x => x.trim()).filter(Boolean);
    await api('/settings', { method: 'PUT', body }); await loadLookups(); toast('Lists saved');
  };
  $('#sme').onsubmit = async e => {
    e.preventDefault(); const body = Object.fromEntries(new FormData(e.target)); if (!body.password) delete body.password;
    try { await api('/users/me', { method: 'PUT', body }); toast('Account updated'); me = (await api('/auth/status')).user; renderShell(); route(); } catch (err) { toast(err.message, true); }
  };
  $('#uadd') && ($('#uadd').onclick = () => formModal({
    title: 'Add team member', submitLabel: 'Add user',
    fields: [{ name: 'name', label: 'Name', required: true }, { name: 'email', label: 'Email', type: 'email', required: true },
      { name: 'password', label: 'Temporary password (8+ chars)', type: 'password', required: true }, { name: 'role', label: 'Role', type: 'select', options: [['staff', 'Staff'], ['admin', 'Admin']] }],
    onSubmit: async d => { await api('/users', { method: 'POST', body: d }); toast('User added'); route(); }
  }));
  $$('[data-resetuser]', main).forEach(b => b.onclick = () => formModal({
    title: `Reset password for ${b.dataset.name}`, submitLabel: 'Set new password',
    fields: [{ name: 'password', label: 'New password (8+ characters) — give it to them privately', type: 'password', required: true, full: true }],
    onSubmit: async d => { await api(`/users/${b.dataset.resetuser}`, { method: 'PUT', body: { password: d.password } }); toast('Password reset — they have been signed out everywhere'); }
  }));
  $$('[data-roleuser]', main).forEach(b => b.onclick = async () => { await api(`/users/${b.dataset.roleuser}`, { method: 'PUT', body: { role: b.dataset.role } }); toast('Role updated'); route(); });
  $$('[data-deluser]', main).forEach(b => b.onclick = async () => { if (await confirmBox('Remove this user?', 'Remove')) { await api(`/users/${b.dataset.deluser}`, { method: 'DELETE' }); route(); } });
};

// On phones, data tables become stacked cards: copy each column header onto its cells as a label.
function labelTables() {
  for (const t of $$('table.t')) {
    const heads = $$('thead th', t).map(th => th.textContent.trim());
    if (!heads.length) continue;
    t.classList.add('stack');
    for (const tr of $$('tbody tr, tfoot tr', t)) [...tr.children].forEach((td, i) => { if (td.dataset.label === undefined) td.dataset.label = heads[i] || ''; });
  }
}
let labelQueued = false;
new MutationObserver(() => { if (!labelQueued) { labelQueued = true; requestAnimationFrame(() => { labelQueued = false; labelTables(); }); } })
  .observe(document.body, { childList: true, subtree: true });

// Print / PDF buttons (no inline handlers — the security policy only allows our own script file)
document.addEventListener('click', e => { if (e.target.closest('[data-print]')) print(); });

// clickable table rows
document.addEventListener('click', e => {
  const tr = e.target.closest('tr[data-href]');
  if (tr && !e.target.closest('a, button, select, input')) location.hash = tr.dataset.href;
});
window.addEventListener('unhandledrejection', e => toast(e.reason?.message || 'Something went wrong', true));

boot();
