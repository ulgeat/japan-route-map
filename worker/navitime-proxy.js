// Cloudflare Worker for japan-route-map:
//   GET  /route_transit, /shape_transit  relay to NAVITIME (RapidAPI) with the key kept here
//   POST /share                          store a shared itinerary (with its routes) in KV → { id }
//   GET  /share/<id>                     read it back
//
// The RapidAPI key lives only in this worker as the secret RAPIDAPI_KEY, so visitors never see it.
// Shared itineraries go to the KV namespace bound as SHARES. Requests are accepted only from the
// site or localhost (browsers send Origin; this is a speed bump, not authentication).
//
// Deploy: Cloudflare dashboard → Workers & Pages → jrm-navitime → Edit code → paste this file → Deploy.
// Settings → Variables and Secrets: secret RAPIDAPI_KEY (Production).
// Settings → Bindings: KV namespace, variable name SHARES.

const UPSTREAM_HOST = 'navitime-route-totalnavi.p.rapidapi.com';
const RELAY_PATHS = new Set(['/route_transit', '/shape_transit']);
const ALLOWED_ORIGINS = [/^https:\/\/ulgeat\.github\.io$/, /^https:\/\/([a-z0-9-]+\.)?japan-route-map\.pages\.dev$/,/^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
// RapidAPI's quota headers, passed through so the app can show the remaining calls
const PASS_HEADERS = ['content-type', 'x-ratelimit-requests-limit', 'x-ratelimit-requests-remaining', 'x-ratelimit-requests-reset'];
const SHARE_MAX_BYTES = 1024 * 1024;            // one shared itinerary, routes included
const SHARE_TTL_SECONDS = 365 * 24 * 3600;       // links keep working for a year
const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Expose-Headers': PASS_HEADERS.join(', '),
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
const reply = (origin, body, status = 200, extra = {}) =>
  new Response(body, { status, headers: { ...corsHeaders(origin), ...extra } });

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return [...bytes].map((b) => ID_CHARS[b % ID_CHARS.length]).join('');
}

async function relay(url, env, origin) {
  if (!env.RAPIDAPI_KEY) return reply(origin, 'RAPIDAPI_KEY secret is not set', 500);
  const upstream = await fetch(`https://${UPSTREAM_HOST}${url.pathname}${url.search}`, {
    headers: { 'x-rapidapi-key': env.RAPIDAPI_KEY, 'x-rapidapi-host': UPSTREAM_HOST },
  });
  const headers = new Headers(corsHeaders(origin));
  for (const h of PASS_HEADERS) { const v = upstream.headers.get(h); if (v) headers.set(h, v); }
  return new Response(upstream.body, { status: upstream.status, headers });
}

async function saveShare(request, env, origin) {
  if (!env.SHARES) return reply(origin, 'SHARES KV binding is not set', 501);
  const body = await request.text();
  if (body.length > SHARE_MAX_BYTES) return reply(origin, 'too large', 413);
  try { if (!Array.isArray(JSON.parse(body).days)) throw new Error(); } catch { return reply(origin, 'bad itinerary', 400); }
  const id = newId();
  await env.SHARES.put(id, body, { expirationTtl: SHARE_TTL_SECONDS });
  return reply(origin, JSON.stringify({ id }), 200, { 'content-type': 'application/json' });
}

async function loadShare(id, env, origin) {
  if (!env.SHARES) return reply(origin, 'SHARES KV binding is not set', 501);
  if (!/^[A-Za-z0-9]{6,20}$/.test(id)) return reply(origin, 'bad id', 400);
  const body = await env.SHARES.get(id);
  return body ? reply(origin, body, 200, { 'content-type': 'application/json' }) : reply(origin, 'not found', 404);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (!ALLOWED_ORIGINS.some((re) => re.test(origin))) return new Response('forbidden origin', { status: 403 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });

    const url = new URL(request.url);
    if (request.method === 'GET' && RELAY_PATHS.has(url.pathname)) return relay(url, env, origin);
    if (request.method === 'POST' && url.pathname === '/share') return saveShare(request, env, origin);
    const m = /^\/share\/([^/]+)$/.exec(url.pathname);
    if (request.method === 'GET' && m) return loadShare(m[1], env, origin);
    return reply(origin, 'not found', 404);
  },
};
