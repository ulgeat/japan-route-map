// Builds data/line-shapes.json: for each line of data/stations-national.json (the OpenStreetMap lines
// shared with stations.json), its track as drawn on the map and its stations in running order.
// © OpenStreetMap contributors (ODbL), via the Overpass API.
//
//   node tools/build-line-shapes.mjs <kanto.json> [<osaka.json> …]
//
// Each file is the Overpass answer, with geometry, for one of the boxes tools/build-stations.mjs lists:
//   [out:json][timeout:300];
//   rel(<box>)[type=route][route~"^(subway|train|light_rail|monorail|tram)$"];out geom;
// Routes fold into lines exactly as in build-stations.mjs (operator + base name), so a line here is the
// line with the same index in stations-national.json.
//
// Output: { source, built, lines: { "<line index>": { p: ["<polyline>", …], s: [<station index>, …] } } }
//   p: the track, one encoded polyline (precision 5, [lat, lng]) per OSM way, simplified to ~8 m
//   s: stations in running order, from the route with the most stops (one direction); a line whose
//      routes cover under 70% of its stations gets them chained nearest to nearest from one end
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const d = JSON.parse(fs.readFileSync(path.join(root, 'data/stations-national.json'), 'utf8'));
const nfkc = (s) => String(s || '').normalize('NFKC').trim();
const stationKey = (s) => nfkc(s).replace(/[〈<(（\[].*$/, '').replace(/駅$/, '').trim();

// ── the same folding as build-stations.mjs ──
const SERVICE = /^(快特|特急|急行|快速|準急|通勤|エアポート|アクセス特急|ライナー|直通)|直通|乗り入れ|-.*-/;
const LINEISH = /線|ライン|モノレール|レール|ニュートラム|ゆりかもめ|エクスプレス|ライナー|新交通|ニューシャトル|アーバンパーク|シーサイド|ディズニーリゾート/;
const OPS = { 東京メトロ: '東京地下鉄', 'JR東日本': '東日本旅客鉄道', '東日本旅客鉄道株式会社': '東日本旅客鉄道', 都営地下鉄: '東京都交通局', 東急: '東急電鉄', 京急: '京浜急行電鉄',
  'JR西日本': '西日本旅客鉄道', 'JR東海': '東海旅客鉄道', 'JR北海道': '北海道旅客鉄道', 'JR九州': '九州旅客鉄道', 'Osaka Metro': '大阪市高速電気軌道', 大阪メトロ: '大阪市高速電気軌道', 名古屋市: '名古屋市交通局' };
function routeKey(t) {
  const cityOp = /^(.+?市)(営)?(地下鉄|交通局)/.exec(nfkc(t['name:ja'] || t.name))?.[1];
  const op = nfkc(t.operator || t.network) || (cityOp ? `${cityOp}交通局` : '');
  if (!op || op.includes(';')) return null;
  const full = nfkc(t['name:ja'] || t.name);
  const base = full.split(/\s*[:：]\s*/)[0].replace(/\s*[(（].*$/, '').replace(/\s+\S*\s*(=>|→|⇒|->).*$/, '')
    .replace(/^名古屋市営(地下鉄)?(\d+号線)?(?=.+線)/, '')
    .replace(/\s*(各駅停車|各停|普通|快速急行|快速|急行|準急|特急|通勤快速|上り|下り|内回り|外回り)$/, '').replace(/([線ン])[A-Z]{1,3}$/, '$1').trim();
  if (!base || SERVICE.test(base) || !LINEISH.test(base)) return null;
  return `${OPS[op] || op}|${base}`;
}
const lineOf = new Map(d.lines.map((L, i) => [`${OPS[L.op] || L.op}|${L.n}`, i]));
// a route whose operator is spelled otherwise ("相模鉄道" for 相模鉄道株式会社): by the name, if only one line has it
const byName = new Map();
d.lines.forEach((L, i) => byName.set(L.n, byName.has(L.n) ? -1 : i));
const lineFor = (key) => lineOf.get(key) ?? (byName.get(key.split('|')[1]) >= 0 ? byName.get(key.split('|')[1]) : undefined);

// ── geometry helpers ──
function simplify(pts, tol) { // Douglas–Peucker on [lat, lng]
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1, bestD = tol;
    const [ay, ax] = pts[a], [by, bx] = pts[b], dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-12;
    for (let i = a + 1; i < b; i++) {
      const dist = Math.abs(dy * (pts[i][1] - ax) - dx * (pts[i][0] - ay)) / len;
      if (dist > bestD) { best = i; bestD = dist; }
    }
    if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function encode(pts) { // Google polyline, precision 5
  let out = '', pl = 0, pg = 0;
  const enc = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  for (const [lat, lng] of pts) { const a = Math.round(lat * 1e5), b = Math.round(lng * 1e5); out += enc(a - pl) + enc(b - pg); pl = a; pg = b; }
  return out;
}
const hav = (a, b) => { const R = 6371e3, r = Math.PI / 180; const x = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };

// ── collect ──
const ways = new Map();   // line → Map(wayId → [[lat, lng]…])
const best = new Map();   // line → the stop list of its route with the most stops
const seenRel = new Set();
for (const f of process.argv.slice(2)) {
  for (const r of JSON.parse(fs.readFileSync(f, 'utf8')).elements || []) {
    if (r.type !== 'relation' || seenRel.has(r.id)) continue;
    seenRel.add(r.id);
    const key = routeKey(r.tags || {});
    const li = key && lineFor(key);
    if (li == null) continue;
    const wm = ways.get(li) || ways.set(li, new Map()).get(li);
    const stops = [];
    for (const m of r.members || []) {
      if (m.type === 'way' && m.geometry && !/platform/.test(m.role || '')) {
        if (!wm.has(m.ref)) wm.set(m.ref, m.geometry.filter(Boolean).map((g) => [g.lat, g.lon]));
      } else if (m.type === 'node' && /^stop/.test(m.role || '') && m.lat != null) stops.push(m);
    }
    if (stops.length > (best.get(li)?.length || 0)) best.set(li, stops);
  }
}

// a stop of the route → the station of this line it is (same name within 400 m, else nearest within 150 m)
const nameOfStop = new Map();
for (const f of process.argv.slice(2)) for (const e of JSON.parse(fs.readFileSync(f, 'utf8')).elements || []) if (e.type === 'node' && e.tags) nameOfStop.set(e.id, e.tags['name:ja'] || e.tags.name);
// stations without a route's order: from one end (the station farthest from any other start), each time
// the nearest one not yet visited
function chain(list) {
  const far = (from) => list.reduce((b, x) => (hav([x[0][3], x[0][4]], [from[0][3], from[0][4]]) > hav([b[0][3], b[0][4]], [from[0][3], from[0][4]]) ? x : b));
  let cur = far(list[0]);
  const left = new Set(list), order = [];
  while (left.size) {
    left.delete(cur); order.push(cur[1]);
    let next = null, nd = Infinity;
    for (const x of left) { const dd = hav([x[0][3], x[0][4]], [cur[0][3], cur[0][4]]); if (dd < nd) { nd = dd; next = x; } }
    cur = next;
  }
  return order;
}
const out = {};
let bytes = 0, withShape = 0, withOrder = 0, chained = 0;
for (let li = 0; li < d.lines.length; li++) {
  const wm = ways.get(li);
  const entry = {};
  if (wm?.size) {
    entry.p = [...wm.values()].map((pts) => simplify(pts, 0.00008)).filter((pts) => pts.length > 1).map(encode);
    withShape++;
  }
  const stops = best.get(li);
  const mine = d.stations.map((st, i) => [st, i]).filter(([st]) => st[5].includes(li));
  if (stops) {
    const order = [];
    for (const m of stops) {
      const nm = stationKey(nameOfStop.get(m.ref) || '');
      let hit = null, hitD = Infinity;
      for (const [st, i] of mine) {
        const dist = hav([st[3], st[4]], [m.lat, m.lon]);
        if ((nm ? stationKey(st[0]) === nm && dist <= 400 : dist <= 150) && dist < hitD) { hit = i; hitD = dist; }
      }
      if (hit != null && order.at(-1) !== hit && !order.includes(hit)) order.push(hit);
    }
    // (a route covering few of the line's stations is one branch or a short service: chain them instead)
    if (order.length > 1 && order.length >= mine.length * 0.7) {
      // the line's stations that route skips (a branch, the last stops past where most trains turn):
      // each where it lengthens the line least, the ends included
      const at = (i) => [d.stations[i][3], d.stations[i][4]];
      for (const [st, i] of mine) {
        if (order.includes(i)) continue;
        let bestK = 0, bestAdd = Infinity;
        for (let k = 0; k <= order.length; k++) {
          const a = order[k - 1], b = order[k];
          const add = (a != null ? hav(at(a), at(i)) : 0) + (b != null ? hav(at(i), at(b)) : 0) - (a != null && b != null ? hav(at(a), at(b)) : 0);
          if (add < bestAdd) { bestAdd = add; bestK = k; }
        }
        order.splice(bestK, 0, i);
      }
      entry.s = order; withOrder++;
    }
  }
  if (!entry.s && mine.length > 1) { entry.s = chain(mine); chained++; }
  if (entry.p || entry.s) out[li] = entry;
}
const file = path.join(root, 'data/line-shapes.json');
fs.writeFileSync(file, JSON.stringify({ source: '© OpenStreetMap contributors (ODbL), via Overpass API', built: new Date().toISOString().slice(0, 10), lines: out }));
bytes = fs.statSync(file).size;
console.log(`lines ${d.lines.length}: track ${withShape}, station order ${withOrder} from routes + ${chained} chained → ${Math.round(bytes / 1024)} KB`);
const miss = d.lines.map((L, i) => [L, i]).filter(([, i]) => !out[i]?.p).map(([L]) => `${L.n}/${L.op}`);
if (miss.length) console.log('no track:', miss.join(', '));
