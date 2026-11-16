// Password hashing and random tokens using the Web Crypto standard, which works the same in Node and on Cloudflare.
const enc = new TextEncoder();
const toHex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const fromHex = h => new Uint8Array((h.match(/../g) || []).map(x => parseInt(x, 16)));
const ITERATIONS = 100000; // PBKDF2-SHA256 (Cloudflare's maximum)

/** Compare two strings in constant time (so timing doesn't reveal how much of a secret matched). */
export function safeEqual(a, b) {
  a = String(a ?? ''); b = String(b ?? '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function randomToken(bytes = 32, style = 'hex') {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  if (style === 'hex') return toHex(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); // base64url
}

async function pbkdf2(pw, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPassword(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${toHex(salt)}$${await pbkdf2(pw, salt, ITERATIONS)}`;
}

/** Returns { ok, upgrade } — upgrade=true means the stored hash uses the older format and should be re-saved. */
export async function checkPassword(pw, stored) {
  stored = String(stored || '');
  if (stored.startsWith('pbkdf2$')) {
    const [, iter, salt, hash] = stored.split('$');
    return { ok: safeEqual(await pbkdf2(String(pw), fromHex(salt), Number(iter)), hash), upgrade: Number(iter) !== ITERATIONS };
  }
  // accounts created by the first local version (scrypt) — verified once, then upgraded
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return { ok: false };
  try {
    const { scryptSync } = await import('node:crypto');
    return { ok: safeEqual(scryptSync(String(pw), salt, 64).toString('hex'), hash), upgrade: true };
  } catch { return { ok: false }; }
}

// Standard protections for a public website: no framing (clickjacking), no MIME sniffing, a strict
// content-security policy (only our own scripts run), no URL leakage to other sites, HTTPS-only once online.
const CSP = ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", 'font-src https://fonts.gstatic.com',
  "img-src 'self' data:", "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'", "object-src 'none'"].join('; ');
export function securityHeaders(https) {
  const h = {
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
  };
  if (https) h['Strict-Transport-Security'] = 'max-age=31536000';
  return h;
}
