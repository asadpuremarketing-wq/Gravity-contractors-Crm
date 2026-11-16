// Runs the CRM online on Cloudflare Workers, with the database in Cloudflare D1.
// The same core (src/core.js) also powers the local version (server.js).
import { createApp } from './src/core.js';
import { openD1 } from './src/db-d1.js';
import { securityHeaders } from './src/security.js';

let app; // created once per Cloudflare server instance, reused across requests

function withHeaders(response, https, extraCookies = []) {
  const r = new Response(response.body, response);
  for (const [k, v] of Object.entries(securityHeaders(https))) r.headers.set(k, v);
  for (const c of extraCookies) r.headers.append('Set-Cookie', c);
  return r;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const https = url.protocol === 'https:';

    if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') {
      app ||= createApp({ db: openD1(env.DB), setupCode: env.SETUP_CODE || '', production: env.PRODUCTION === '1' });
      const out = await app.handle({
        method: request.method, url, https,
        headers: request.headers,
        ip: request.headers.get('CF-Connecting-IP') || '?',
        text: () => request.text()
      });
      return withHeaders(new Response(out.body, { status: out.status, headers: out.headers }), https, out.cookies);
    }

    // Web pages & files from /public. Anything unknown (e.g. client quote links /q/...) gets the app shell.
    let res = await env.ASSETS.fetch(request);
    if (res.status === 404 && request.method === 'GET') res = await env.ASSETS.fetch(new Request(new URL('/', url), request));
    return withHeaders(res, https);
  }
};
