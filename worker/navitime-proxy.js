// Cloudflare Worker that relays NAVITIME (RapidAPI) requests for japan-route-map.
// The RapidAPI key lives only in this worker as the secret RAPIDAPI_KEY, so visitors of the site never
// see it. Only the two endpoints the app uses are relayed, and only for requests whose Origin is the
// site or localhost (browsers send Origin; this is a speed bump, not authentication).
//
// Deploy: Cloudflare dashboard → Workers & Pages → Create → Worker → paste this file → Deploy,
// then Settings → Variables and Secrets → add secret RAPIDAPI_KEY. See README "공유 키" section.

const UPSTREAM_HOST = 'navitime-route-totalnavi.p.rapidapi.com';
const ALLOWED_PATHS = new Set(['/route_transit', '/shape_transit']);
const ALLOWED_ORIGINS = [/^https:\/\/ulgeat\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/];
// RapidAPI's quota headers, passed through so the app can show the remaining calls
const PASS_HEADERS = ['content-type', 'x-ratelimit-requests-limit', 'x-ratelimit-requests-remaining', 'x-ratelimit-requests-reset'];

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Expose-Headers': PASS_HEADERS.join(', '),
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (!ALLOWED_ORIGINS.some((re) => re.test(origin))) {
      return new Response('forbidden origin', { status: 403 });
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (request.method !== 'GET') return new Response('method not allowed', { status: 405, headers: corsHeaders(origin) });

    const url = new URL(request.url);
    if (!ALLOWED_PATHS.has(url.pathname)) return new Response('not found', { status: 404, headers: corsHeaders(origin) });
    if (!env.RAPIDAPI_KEY) return new Response('RAPIDAPI_KEY secret is not set', { status: 500, headers: corsHeaders(origin) });

    const upstream = await fetch(`https://${UPSTREAM_HOST}${url.pathname}${url.search}`, {
      headers: { 'x-rapidapi-key': env.RAPIDAPI_KEY, 'x-rapidapi-host': UPSTREAM_HOST },
    });
    const headers = new Headers(corsHeaders(origin));
    for (const h of PASS_HEADERS) { const v = upstream.headers.get(h); if (v) headers.set(h, v); }
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};
