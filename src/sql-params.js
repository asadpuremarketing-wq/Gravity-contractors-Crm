// Hosted databases (Cloudflare D1, Turso) are given plain "?" placeholders; the core writes some queries with
// named ones (:name) for readability. This converts them, skipping anything inside quoted SQL text.
export const clean = v => v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v;

export function toPositional(sql, params) {
  if (params == null) return [sql, []];
  if (Array.isArray(params)) return [sql, params.map(clean)];
  const values = [];
  let out = '', inQuote = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") { inQuote = !inQuote; out += ch; continue; }
    if (!inQuote && ch === ':' && /[A-Za-z_]/.test(sql[i + 1] || '')) {
      let j = i + 1; while (j < sql.length && /\w/.test(sql[j])) j++;
      const name = sql.slice(i + 1, j);
      if (!(name in params)) throw new Error(`Missing value for :${name}`);
      values.push(clean(params[name])); out += '?'; i = j - 1; continue;
    }
    out += ch;
  }
  return [out, values];
}
