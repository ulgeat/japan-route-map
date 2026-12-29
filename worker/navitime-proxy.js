// Cloudflare Worker for japan-route-map:
//   GET  /route_transit, /shape_transit  relay to NAVITIME (RapidAPI) with the key kept here
//   GET  /exits?start=lat,lng&goal=lat,lng&start_time=…   NAVITIME's candidates without shapes, for station
//                                        exits: kept in KV 60 days for every visitor (keys "ex:<start>|<goal>")
//   POST /share                          store a shared itinerary (with its routes) in KV → { id }
//   GET  /share/<id>                     read it back
//   POST /live                           a live (함께 편집) itinerary → { id }; GET /live/<id> its state,
//                                        GET /live/<id>/ws (WebSocket) edits in real time (Durable Object LIVE)
//   GET  /eats?min=lat,lng&max=lat,lng&me=<device>   shared restaurants (맛집) in a box (D1 database DB)
//   POST /eats { name, lat, lng, gid, stars, device } add one / rate it; POST /eats/<id>/report { device };
//   POST /eats/<id>/remove { device } take back one's own rating (and the place, if nobody else rated it)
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
// For /live: Durable Object binding LIVE → class LiveRoom (SQLite). For /eats: D1 database binding DB.
// Both need `wrangler deploy` with worker/wrangler.toml (a Durable Object class needs its migration).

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

// ── /exits: one NAVITIME call per pair of places, shared by every visitor ──
// The month's last calls (EXITS_MIN_LEFT) are held back for "NAVITIME 경로도 찾기".
const EXITS_TTL = 60 * 24 * 3600, EXITS_MIN_LEFT = 100, EXITS_QUOTA_KEY = 'ex-quota';
async function exits(url, env, origin) {
  if (!env.RAPIDAPI_KEY) return reply(origin, 'RAPIDAPI_KEY secret is not set', 500);
  const point = (k) => {
    const m = /^(\d{2}(?:\.\d+)?),(\d{3}(?:\.\d+)?)$/.exec(url.searchParams.get(k) || '');
    return m && +m[1] > 20 && +m[1] < 46 && +m[2] > 122 && +m[2] < 154 ? `${(+m[1]).toFixed(5)},${(+m[2]).toFixed(5)}` : null;
  };
  const start = point('start'), goal = point('goal'), time = url.searchParams.get('start_time') || '';
  if (!start || !goal || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(time)) return reply(origin, 'bad request', 400);
  const kv = env.SHARES, key = `ex:${start}|${goal}`, json = { 'content-type': 'application/json' };
  const [kept, quota] = kv ? await Promise.all([kv.get(key), kv.get(EXITS_QUOTA_KEY, 'json')]).catch(() => []) : [];
  if (kept) return reply(origin, kept, 200, json);
  if (quota && quota.left < EXITS_MIN_LEFT && quota.resetAt > Date.now()) return reply(origin, 'monthly calls nearly used up', 429);
  const qs = new URLSearchParams({ start, goal, start_time: time, limit: '10', datum: 'wgs84', coord_unit: 'degree' });
  const upstream = await fetch(`https://${UPSTREAM_HOST}/route_transit?${qs}`, {
    headers: { 'x-rapidapi-key': env.RAPIDAPI_KEY, 'x-rapidapi-host': UPSTREAM_HOST },
  });
  const body = await upstream.text(), headers = {};
  for (const h of PASS_HEADERS) { const v = upstream.headers.get(h); if (v) headers[h] = v; }
  let ok = false;
  try { ok = upstream.ok && Array.isArray(JSON.parse(body).items); } catch { /* not JSON: not kept */ }
  const left = upstream.headers.get(PASS_HEADERS[2]), reset = Number(upstream.headers.get(PASS_HEADERS[3]));
  // (a failed write still answers; the pair is asked again next time)
  if (kv) await Promise.all([
    ok && kv.put(key, body, { expirationTtl: EXITS_TTL }),
    left != null && reset > 0 && kv.put(EXITS_QUOTA_KEY, JSON.stringify({ left: Number(left), resetAt: Date.now() + reset * 1000 })),
  ]).catch((e) => console.log('kv put failed', e.message));
  return reply(origin, body, upstream.status, headers);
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

// ── 함께 편집: one Durable Object per live itinerary ──
// It keeps the days (each its own storage key, 'd:<id>'), their order and a revision, plus shared routes
// ('r:<key>'). Only edits based on the current revision can commit. A
// stale writer gets the current snapshot for a three-way merge and retry.
const LIVE_MAX_DAY = 120 * 1024, LIVE_MAX_DAYS = 60, LIVE_MAX_ROUTE = 120 * 1024, LIVE_MAX_ROUTES = 600;
const isDay = (d) => d && typeof d.id === 'string' && d.id.length <= 40 && Array.isArray(d.stops);
const liveRouteSize = (v) => new TextEncoder().encode(JSON.stringify(v)).byteLength;

function validEdit(days, order, previous = []) {
  if (!Array.isArray(days) || !Array.isArray(order) || !order.length ||
      order.length > LIVE_MAX_DAYS || new Set(order).size !== order.length) return false;
  const ids = new Set();
  for (const day of days) {
    if (!isDay(day) || !day.id || !order.includes(day.id) || ids.has(day.id) ||
        liveRouteSize(day) > LIVE_MAX_DAY || day.stops.some(s => !s?.id) ||
        new Set(day.stops.map(s => s.id)).size !== day.stops.length) return false;
    ids.add(day.id);
  }
  return order.every(id => previous.includes(id) || ids.has(id));
}

export class LiveRoom {
  constructor(ctx) { this.ctx = ctx; }
  async snapshot(withRoutes) {
    const meta = await this.ctx.storage.get('meta');
    if (!meta) return null;
    const got = await this.ctx.storage.get(meta.order.map((id) => `d:${id}`));
    const days = meta.order.map((id) => got.get(`d:${id}`)).filter(Boolean);
    const out = { rev: meta.rev, days };
    if (withRoutes) {
      const routes = await this.ctx.storage.list({ prefix: 'r:' });
      out.routes = Object.fromEntries([...routes].map(([k, v]) => [k.slice(2), v]));
    }
    return out;
  }
  async putDays(days, order, meta) {
    const puts = Object.fromEntries(days.map(d => ['d:' + d.id, d]));
    const keep = new Set(order);
    const gone = (meta?.order || []).filter(id => !keep.has(id)).map(id => 'd:' + id);
    const next = { rev: (meta?.rev || 0) + 1, order };
    await this.ctx.storage.transaction(async tx => {
      await tx.put({ ...puts, meta: next });
      if (gone.length) await tx.delete(gone);
    });
    return next;
  }
  async putRoutes(routes) {
    if (!routes || typeof routes !== 'object' || Array.isArray(routes)) return {};
    const entries = Object.entries(routes).slice(0, LIVE_MAX_ROUTES).filter(([k, v]) =>
      /^(?:walk|drive|tw\d+)\|/.test(k) && k.length < 200 && v && typeof v === 'object' && liveRouteSize(v) < LIVE_MAX_ROUTE);
    if (!entries.length) return {};
    await this.ctx.storage.transaction(async (txn) => {
      let keys = await txn.get('routeKeys');
      if (!keys) keys = [...(await txn.list({ prefix: 'r:' })).keys()];
      const next = new Map(entries.map(([k, v]) => [`r:${k}`, v]));
      const order = [...keys.filter((k) => !next.has(k)), ...next.keys()];
      const excess = Math.max(0, order.length - LIVE_MAX_ROUTES);
      for (let i = 0; i < excess; i += 100) await txn.delete(order.slice(i, Math.min(i + 100, excess)));
      const writes = [...next];
      for (let i = 0; i < writes.length; i += 100) await txn.put(Object.fromEntries(writes.slice(i, i + 100)));
      await txn.put('routeKeys', order.slice(excess));
    });
    return Object.fromEntries(entries);
  }
  // how many are here now, to everyone (leaving: the socket that is closing)
  peers(leaving) {
    const sockets = this.ctx.getWebSockets().filter((ws) => ws !== leaving), out = JSON.stringify({ t: 'peers', n: sockets.length });
    for (const ws of sockets) try { ws.send(out); } catch { /* closing */ }
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/init') {
      if (await this.ctx.storage.get('meta')) return new Response('exists', { status: 409 });
      const { days, routes } = await request.json();
      const order = days.map(d => d?.id);
      if (!validEdit(days, order)) return new Response('Invalid itinerary', { status: 400 });
      await this.putDays(days, order, null);
      await this.putRoutes(routes);
      return new Response('ok');
    }
    if (request.headers.get('Upgrade') === 'websocket') {
      if (!(await this.ctx.storage.get('meta'))) return new Response('not found', { status: 404 });
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      const { routes, ...state } = await this.snapshot(true);
      for (const [key, route] of Object.entries(routes)) {
        server.send(JSON.stringify({ t: 'routes', routes: { [key]: route } }));
      }
      server.send(JSON.stringify({ t: 'state', protocol: 2, ...state }));
      this.peers();
      return new Response(null, { status: 101, webSocket: client });
    }
    const snap = await this.snapshot(true);
    return snap ? Response.json(snap) : new Response('not found', { status: 404 });
  }
  async webSocketMessage(ws, message) {
    let m;
    try { m = JSON.parse(message); } catch { return; }
    if (m.t === 'routes') {
      const routes = await this.putRoutes(m.routes);
      if (!Object.keys(routes).length) return;
      const out = JSON.stringify({ t: 'routes', routes });
      for (const other of this.ctx.getWebSockets()) if (other !== ws) try { other.send(out); } catch { /* closing */ }
      return;
    }
    if (m.t === 'days') return ws.close(4009, 'Reload to update the editor');
    if (m.t !== 'edit') return;
    await this.ctx.blockConcurrencyWhile(async () => {
      const send = (socket, payload) => {
        try { socket.send(JSON.stringify(payload)); } catch { /* reconnect gets a snapshot */ }
      };
      const current = await this.ctx.storage.get('meta');
      if (m.rev !== current.rev) {
        send(ws, { t: 'retry', ...await this.snapshot(false) });
        return;
      }
      const { days, order } = m;
      if (!validEdit(days, order, current.order)) {
        send(ws, { t: 'error', message: '서버 저장 실패 · 날짜 수(60일), 하루 용량(120KB), 중복 항목을 확인하세요.' });
        return;
      }
      const { rev } = await this.putDays(days, order, current);
      send(ws, { t: 'ack', rev });
      for (const other of this.ctx.getWebSockets()) {
        if (other !== ws) send(other, { t: 'days', days, order, rev });
      }
    });
  }
  webSocketClose(ws) { try { ws.close(); } catch { /* closed */ } this.peers(ws); }
  webSocketError(ws) { this.peers(ws); }
}

async function createLive(request, env, origin) {
  if (!env.LIVE) return reply(origin, 'LIVE Durable Object binding is not set', 501);
  const body = await request.text();
  if (body.length > SHARE_MAX_BYTES) return reply(origin, 'too large', 413);
  let data;
  try { data = JSON.parse(body); if (!Array.isArray(data.days)) throw new Error(); } catch { return reply(origin, 'bad itinerary', 400); }
  const id = newId();
  const res = await env.LIVE.get(env.LIVE.idFromName(id)).fetch('https://live/init',
    { method: 'POST', body: JSON.stringify({ days: data.days, routes: data.routes }) });
  if (!res.ok) return reply(origin, 'could not create', 500);
  return reply(origin, JSON.stringify({ id }), 200, { 'content-type': 'application/json' });
}
async function openLive(id, request, env, origin) {
  if (!env.LIVE) return reply(origin, 'LIVE Durable Object binding is not set', 501);
  const res = await env.LIVE.get(env.LIVE.idFromName(id)).fetch(request);
  if (res.status === 101) return res; // (a WebSocket: the upgrade carries no CORS headers)
  return new Response(res.body, { status: res.status, headers: { ...corsHeaders(origin), 'content-type': 'application/json' } });
}

// ── 맛집 공유: restaurants people put in, with stars; 3 reports hide one ──
// device: a random id each browser keeps (no accounts). One rating per device and place.
const EATS_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS eats (id TEXT PRIMARY KEY, gid TEXT, name TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
     owner TEXT NOT NULL, created INTEGER NOT NULL, reports INTEGER NOT NULL DEFAULT 0)`,
  'CREATE INDEX IF NOT EXISTS eats_pos ON eats (lat, lng)',
  'CREATE INDEX IF NOT EXISTS eats_gid ON eats (gid)',
  `CREATE TABLE IF NOT EXISTS eat_stars (eat TEXT NOT NULL, device TEXT NOT NULL, stars INTEGER NOT NULL, at INTEGER NOT NULL,
     PRIMARY KEY (eat, device))`,
  'CREATE TABLE IF NOT EXISTS eat_reports (eat TEXT NOT NULL, device TEXT NOT NULL, PRIMARY KEY (eat, device))',
];
let eatsReady = null;
const eatsDb = (env) => (eatsReady ||= env.DB.batch(EATS_SCHEMA.map((q) => env.DB.prepare(q))).then(() => env.DB));
const EATS_HIDE_AT = 3, EATS_MAX = 300, EATS_WIDE = 40;
const okDevice = (d) => typeof d === 'string' && /^[A-Za-z0-9_-]{8,40}$/.test(d);
const sendJson = (origin, obj, status = 200) => reply(origin, JSON.stringify(obj), status, { 'content-type': 'application/json' });

async function listEats(url, env, origin) {
  const [a, b] = ['min', 'max'].map((k) => (url.searchParams.get(k) || '').split(',').map(Number));
  if (a.length !== 2 || b.length !== 2 || ![...a, ...b].every(Number.isFinite) || b[0] < a[0] || b[1] < a[1]) return reply(origin, 'bad box', 400);
  // a wide view (zoomed out): only the best rated few, so the map stays readable
  const wide = b[0] - a[0] > 0.25 || b[1] - a[1] > 0.25, limit = wide ? EATS_WIDE : EATS_MAX;
  const me = url.searchParams.get('me') || '';
  const db = await eatsDb(env);
  const { results } = await db.prepare(`SELECT e.id, e.name, e.lat, e.lng, e.gid, e.owner = ?5 AS mine,
      COUNT(s.device) AS n, AVG(s.stars) AS avg, MAX(CASE WHEN s.device = ?5 THEN s.stars END) AS myStars
    FROM eats e LEFT JOIN eat_stars s ON s.eat = e.id
    WHERE e.lat BETWEEN ?1 AND ?3 AND e.lng BETWEEN ?2 AND ?4 AND e.reports < ${EATS_HIDE_AT}
      AND e.id NOT IN (SELECT eat FROM eat_reports WHERE device = ?5)
    GROUP BY e.id ORDER BY n DESC, avg DESC LIMIT ${limit}`).bind(a[0], a[1], b[0], b[1], me).all();
  return sendJson(origin, { eats: results.map((r) => ({ ...r, mine: !!r.mine, avg: r.avg == null ? null : Math.round(r.avg * 10) / 10 })) });
}
async function addEat(request, env, origin) {
  let m;
  try { m = await request.json(); } catch { return reply(origin, 'bad request', 400); }
  const name = String(m.name || '').trim().slice(0, 80), gid = String(m.gid || '').slice(0, 120) || null;
  const lat = Number(m.lat), lng = Number(m.lng), stars = Math.round(Number(m.stars));
  if (!name || !okDevice(m.device) || !(stars >= 1 && stars <= 5) || !(lat > 20 && lat < 46 && lng > 122 && lng < 154)) return reply(origin, 'bad request', 400);
  const db = await eatsDb(env);
  // the same place: its Google id, else the same name within about 60 m
  const same = gid ? await db.prepare('SELECT id FROM eats WHERE gid = ?').bind(gid).first()
    : await db.prepare('SELECT id FROM eats WHERE name = ? AND ABS(lat - ?) < 0.0006 AND ABS(lng - ?) < 0.0007').bind(name, lat, lng).first();
  const id = same?.id || newId(), now = Date.now();
  if (!same) await db.prepare('INSERT INTO eats (id, gid, name, lat, lng, owner, created) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, gid, name, lat, lng, m.device, now).run();
  await db.prepare('INSERT INTO eat_stars (eat, device, stars, at) VALUES (?, ?, ?, ?) ON CONFLICT (eat, device) DO UPDATE SET stars = excluded.stars, at = excluded.at')
    .bind(id, m.device, stars, now).run();
  return sendJson(origin, { id });
}
async function reportEat(id, request, env, origin) {
  let m;
  try { m = await request.json(); } catch { return reply(origin, 'bad request', 400); }
  if (!okDevice(m.device)) return reply(origin, 'bad request', 400);
  const db = await eatsDb(env);
  const r = await db.prepare('INSERT OR IGNORE INTO eat_reports (eat, device) VALUES (?, ?)').bind(id, m.device).run();
  if (r.meta.changes) await db.prepare('UPDATE eats SET reports = reports + 1 WHERE id = ?').bind(id).run();
  return sendJson(origin, { ok: true });
}
async function removeEat(id, request, env, origin) {
  let m;
  try { m = await request.json(); } catch { return reply(origin, 'bad request', 400); }
  if (!okDevice(m.device)) return reply(origin, 'bad request', 400);
  const db = await eatsDb(env);
  await db.prepare('DELETE FROM eat_stars WHERE eat = ? AND device = ?').bind(id, m.device).run();
  const left = await db.prepare('SELECT COUNT(*) AS n FROM eat_stars WHERE eat = ?').bind(id).first();
  if (!left.n) {
    await db.prepare('DELETE FROM eats WHERE id = ?').bind(id).run();
    await db.prepare('DELETE FROM eat_reports WHERE eat = ?').bind(id).run();
  }
  return sendJson(origin, { ok: true, gone: !left.n });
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
    if (request.method === 'GET' && url.pathname === '/exits') return exits(url, env, origin);
    if (request.method === 'POST' && url.pathname === '/share') return saveShare(request, env, origin);
    if (request.method === 'POST' && url.pathname === '/translate') return translate(request, env, origin);
    if (request.method === 'POST' && url.pathname === '/live') return createLive(request, env, origin);
    const live = /^\/live\/([A-Za-z0-9]{6,20})(\/ws)?$/.exec(url.pathname);
    if (request.method === 'GET' && live) return openLive(live[1], request, env, origin);
    if (url.pathname === '/eats' || url.pathname.startsWith('/eats/')) {
      if (!env.DB) return reply(origin, 'DB (D1) binding is not set', 501);
      try {
        if (request.method === 'GET' && url.pathname === '/eats') return await listEats(url, env, origin);
        if (request.method === 'POST' && url.pathname === '/eats') return await addEat(request, env, origin);
        const e = /^\/eats\/([A-Za-z0-9]{6,20})\/(report|remove)$/.exec(url.pathname);
        if (request.method === 'POST' && e) return await (e[2] === 'report' ? reportEat : removeEat)(e[1], request, env, origin);
      } catch (err) { console.log('eats', err.message); return reply(origin, 'eats failed', 500); }
    }
    const m = /^\/share\/([^/]+)$/.exec(url.pathname);
    if (request.method === 'GET' && m) return loadShare(m[1], env, origin);
    return reply(origin, 'not found', 404);
  },
};
