// Cloudflare Worker for japan-route-map:
//   GET  /route_transit, /shape_transit  relay to NAVITIME (RapidAPI) with the key kept here
//   POST /share                          store a shared itinerary (with its routes) in KV → { id }
//   GET  /share/<id>                     read it back
//   POST /translate  { items: [{ ja, kind }] } → { names: { ja: ko } }
//        Korean for Japanese place / station / shop names the app could not read itself. Each answer
//        is kept in KV (SHARES, keys "tr:<name>"), so a name is translated once for every visitor.
//        Translator: Gemini when the secret GEMINI_API_KEY is set (free key from aistudio.google.com),
//        else Workers AI when the AI binding is set; neither → 501 and the app keeps the Japanese.
//
// The RapidAPI key lives only in this worker as the secret RAPIDAPI_KEY, so visitors never see it.
// Shared itineraries go to the KV namespace bound as SHARES. Requests are accepted only from the
// site or localhost (browsers send Origin; this is a speed bump, not authentication).
//
// Deploy: Cloudflare dashboard → Workers & Pages → jrm-navitime → Edit code → paste this file → Deploy.
// Settings → Variables and Secrets: secret RAPIDAPI_KEY (Production).
// Settings → Bindings: KV namespace, variable name SHARES.
// For /translate, one of: secret GEMINI_API_KEY, or Settings → Bindings → Workers AI, variable name AI.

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

// ── /translate ──
const TR_MAX_ITEMS = 120, TR_BATCH = 60;
const TR_MISS_TTL = 30 * 24 * 3600; // a name the model could not do is asked again after a month
// gemini-2.5-flash-lite needs earlier Gemini 2.5 use on the key, so a new key gets nothing from it
const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const PROMPT = `You write Japanese place names in Korean for Korean travellers in Japan.
For each item return how Korean maps and guidebooks write it:
- proper names (places, stations, people, companies, temples) by their Japanese READING in Hangul,
  following the 국립국어원 일본어 표기법 (浅草 → 아사쿠사, 日本橋 in Tokyo → 니혼바시, in Osaka → 닛폰바시, 渋谷 → 시부야);
  never the Korean hanja reading (浅草 is not 천초);
- generic words translated (駅 → 역, 公園 → 공원, 病院 → 병원, 小学校 → 초등학교, 神社 → 신사, 寺 → 사/지 as read,
  丁目 → 초메, 前 → 앞, 入口 → 입구), well-known brands as Koreans write them (セブン-イレブン → 세븐일레븐, ローソン → 로손);
- keep numbers and Latin letters; no Japanese characters in the answer.
"kind" says what it is (layer:class of the map, or station / line / company).
Answer only JSON: {"<the Japanese exactly as given>": "<Korean>", ...}. Leave out any you are unsure of.`;

const hasJa = (s) => /[぀-ヿ㐀-鿿]/.test(s);
async function askGemini(items, env) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${env.GEMINI_API_KEY}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: `${PROMPT}

${JSON.stringify(items)}` }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0 },
    }),
  });
  if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  return JSON.parse(j.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '{}');
}
async function askWorkersAi(items, env) {
  const r = await env.AI.run(AI_MODEL, {
    messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: JSON.stringify(items) }],
    response_format: { type: 'json_object' }, temperature: 0, max_tokens: 4096,
  });
  const out = r.response;
  return typeof out === 'string' ? JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1) || '{}') : out || {};
}

async function translate(request, env, origin) {
  if (!env.SHARES) return reply(origin, 'SHARES KV binding is not set', 501);
  const ask = env.GEMINI_API_KEY ? askGemini : env.AI ? askWorkersAi : null;
  if (!ask) return reply(origin, 'no translator: set GEMINI_API_KEY or the AI binding', 501);
  let items;
  try { items = (await request.json()).items; } catch { return reply(origin, 'bad request', 400); }
  if (!Array.isArray(items)) return reply(origin, 'bad request', 400);
  items = [...new Map(items.filter((x) => x && typeof x.ja === 'string' && x.ja.length <= 60 && hasJa(x.ja))
    .map((x) => [x.ja, { ja: x.ja, kind: String(x.kind || '').slice(0, 40) }])).values()].slice(0, TR_MAX_ITEMS);
  const names = {}, todo = [];
  let error = null;
  const cached = await Promise.all(items.map((x) => env.SHARES.get(`tr:${x.ja}`)));
  items.forEach((x, i) => { if (cached[i] == null) todo.push(x); else if (cached[i]) names[x.ja] = cached[i]; });
  for (let i = 0; i < todo.length; i += TR_BATCH) {
    const batch = todo.slice(i, i + TR_BATCH);
    let got = {};
    try { got = await ask(batch, env); } catch (e) { console.log('translate failed', e.message); error = e.message; break; } // keep the cache, try later
    await Promise.all(batch.map((x) => {
      const ko = typeof got[x.ja] === 'string' ? got[x.ja].trim() : '';
      const ok = ko && /[가-힣]/.test(ko) && !hasJa(ko) && ko.length <= 80;
      if (ok) names[x.ja] = ko;
      // a failed write (the free plan's 1,000 KV writes a day) still answers; the name is asked again later
      return (ok ? env.SHARES.put(`tr:${x.ja}`, ko) : env.SHARES.put(`tr:${x.ja}`, '', { expirationTtl: TR_MISS_TTL }))
        .catch((e) => console.log('kv put failed', e.message));
    }));
  }
  // (error: why the translator gave nothing, for checking the setup; the app reads only names)
  return reply(origin, JSON.stringify(error ? { names, error } : { names }), 200, { 'content-type': 'application/json' });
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
    if (request.method === 'POST' && url.pathname === '/translate') return translate(request, env, origin);
    const m = /^\/share\/([^/]+)$/.exec(url.pathname);
    if (request.method === 'GET' && m) return loadShare(m[1], env, origin);
    return reply(origin, 'not found', 404);
  },
};
