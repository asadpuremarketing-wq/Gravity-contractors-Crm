// All dates and times are worked out in Ontario time, whatever clock the server itself runs on
// (Cloudflare's servers run on UTC — without this, "today" would flip over at 7–8 PM).
export const TZ = 'America/Toronto';
const pad = n => String(n).padStart(2, '0');
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

function parts(d = new Date()) {
  const o = {};
  for (const p of fmt.formatToParts(d)) o[p.type] = p.value;
  if (o.hour === '24') o.hour = '00';
  return o;
}
/** 'YYYY-MM-DD' — today's date in Ontario */
export const today = () => { const p = parts(); return `${p.year}-${p.month}-${p.day}`; };
/** 'YYYY-MM-DDTHH:MM' — same shape as job times */
export const nowMinute = () => { const p = parts(); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
/** 'YYYY-MM-DD HH:MM:SS' — record timestamps */
export const nowStamp = () => { const p = parts(); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`; };

// Calendar arithmetic on 'YYYY-MM-DD' strings, done in UTC so the server's own time zone never matters.
const toUTC = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fromUTC = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const ymdUTC = (y, m, d) => fromUTC(new Date(Date.UTC(y, m, d)));
export const addDays = (s, n) => { const d = toUTC(s); d.setUTCDate(d.getUTCDate() + n); return fromUTC(d); };

export function periodRange(period, from, to) {
  const t = toUTC(today());
  const y = t.getUTCFullYear(), m = t.getUTCMonth();
  switch (period) {
    case 'today': return [fromUTC(t), fromUTC(t)];
    case 'yesterday': { const x = addDays(fromUTC(t), -1); return [x, x]; }
    case 'week': { const s = addDays(fromUTC(t), -((t.getUTCDay() + 6) % 7)); return [s, addDays(s, 6)]; }
    case 'quarter': { const q = Math.floor(m / 3) * 3; return [ymdUTC(y, q, 1), ymdUTC(y, q + 3, 0)]; }
    case 'year': return [ymdUTC(y, 0, 1), ymdUTC(y, 11, 31)];
    case 'custom': if (/^\d{4}-\d{2}-\d{2}$/.test(from || '') && /^\d{4}-\d{2}-\d{2}$/.test(to || '')) return [from, to]; // falls through
    default: return [ymdUTC(y, m, 1), ymdUTC(y, m + 1, 0)];
  }
}

/** The last n months as 'YYYY-MM', oldest first, ending with the current month */
export function lastMonths(n) {
  const t = toUTC(today()); const out = [];
  for (let i = n - 1; i >= 0; i--) { const d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - i, 1)); out.push(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`); }
  return out;
}
