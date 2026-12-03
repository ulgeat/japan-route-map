// Builds data/line-shapes.json: for each line of data/stations-national.json (the OpenStreetMap lines
// shared with stations.json), its track as drawn on the map and its stations in running order.
// © OpenStreetMap contributors (ODbL), via the Overpass API.
//
//   node tools/build-line-shapes.mjs <kanto.json> [<osaka.json> …] [--trips <trips.json> …]
//
// --trips: rail trips with their colours from the timetable feeds the route cards use (Transitous), one
// file per box, each [{ trips: [[tripId, routeShortName]…], c, mode, from: [lat, lng, name], to }]:
//   GET https://api.transitous.org/api/v1/map/trips?zoom=12&min=<lat,lng>&max=<lat,lng>&startTime=…&endTime=…
//   (a box of about 0.4° at most, else 422). A trip between two stations of a line, named like the line
//   (its symbol "JJ", or a name in the line's: "浅草線"), votes for that colour; the line gets the most
//   voted one as `c`, so the line card shows a line in the colour its rides have (N'EX red, not OSM's blue).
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
const args = process.argv.slice(2), tk = args.indexOf('--trips');
const osmFiles = tk < 0 ? args : args.slice(0, tk), tripFiles = tk < 0 ? [] : args.slice(tk + 1);
const ways = new Map();   // line → Map(wayId → [[lat, lng]…])
const best = new Map();   // line → the stop list of its route with the most stops
const seenRel = new Set();
for (const f of osmFiles) {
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
for (const f of osmFiles) for (const e of JSON.parse(fs.readFileSync(f, 'utf8')).elements || []) if (e.type === 'node' && e.tags) nameOfStop.set(e.id, e.tags['name:ja'] || e.tags.name);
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
// ── colours from the timetable feeds (--trips) ──
const colourVotes = new Map(); // line → Map(colour → weight)
{
  const CELL = 0.01, grid = new Map(), cell = (v) => Math.floor(v / CELL);
  d.stations.forEach((st, i) => { if (!st[5].length) return; const k = `${cell(st[3])},${cell(st[4])}`; (grid.get(k) || grid.set(k, []).get(k)).push(i); });
  const linesNear = (lat, lng) => {
    const out = new Set();
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of grid.get(`${cell(lat) + a},${cell(lng) + b}`) || []) {
      const st = d.stations[i];
      if (hav([st[3], st[4]], [lat, lng]) <= 300) st[5].forEach((l) => out.add(l));
    }
    return out;
  };
  // the app's correction (fixLineOperators): OSM's JR常磐線 says JL, the local line it is not
  const refOf = (L) => (L.n === 'JR常磐線' && L.ref === 'JL' ? 'JJ' : L.ref);
  const vote = (li, c, w) => { const m = colourVotes.get(li) || colourVotes.set(li, new Map()).get(li); m.set(c, (m.get(c) || 0) + w); };
  // a feed's name for a train that is not the line ("のぞみ23号"), or a per-train number of the national feed
  const ALIAS = { 'N’EX': '成田エクスプレス', "N'EX": '成田エクスプレス', Skyliner: 'スカイライナー' };
  const byRoute = new Map(); // the Tokyo feed's route ("JR-East.Sotobo") → { c, n: segments, on: Map(line → segments) }
  for (const f of tripFiles) for (const seg of JSON.parse(fs.readFileSync(f, 'utf8'))) {
    const raw = nfkc(seg.trips[0]?.[1]);
    if (!raw || !seg.c || /^\d+$/.test(raw) || /\d+号$/.test(raw)) continue;
    const name = ALIAS[raw] || ALIAS[seg.trips[0][1]] || raw;
    const symbol = /^[A-Z][A-Za-z]{0,2}\d?$/.test(name);
    const c = `#${seg.c.toLowerCase()}`;
    const a = linesNear(seg.from[0], seg.from[1]), b = linesNear(seg.to[0], seg.to[1]);
    const both = [...a].filter((li) => b.has(li));
    // the Tokyo feed's route of the train, for a line no train names ("248M" on 外房線, "JE" on a 京葉線
    // OSM gives no symbol): below
    const route = /_jp-tokyo-rail_([^.]+\.[^.]+)\./.exec(seg.trips[0][0])?.[1];
    if (route) {
      const r = byRoute.get(route) || byRoute.set(route, { c, n: 0, on: new Map() }).get(route);
      r.n++;
      for (const li of both) r.on.set(li, (r.on.get(li) || 0) + 1);
    }
    for (const li of both) {
      const L = d.lines[li];
      // by symbol (the national Tokyo feed, official colours) counts more than by name (an operator's own feed)
      const w = symbol ? (refOf(L) === name ? 3 : 0) : nfkc(L.n).includes(name) ? 1 : 0;
      if (w) vote(li, c, w);
    }
  }
  // a line no train named: the route most of whose trains run between its stations, and whose trains run
  // on no other line as much (千葉モノレール 2号線's trains pass 1号線 stations too)
  for (const [li] of d.lines.entries()) {
    if (colourVotes.has(li)) continue;
    let pick = null, pickN = 1;
    for (const r of byRoute.values()) {
      const k = r.on.get(li) || 0;
      // (the same line twice in OSM, under two operator spellings, is one line here)
      const rivals = [...r.on].filter(([l2, x]) => x >= k && d.lines[l2].n !== d.lines[li].n).length;
      if (k > pickN && k >= r.n * 0.6 && !rivals) { pick = r; pickN = k; }
    }
    if (pick) vote(li, pick.c, 1);
  }
}
const out = {};
let bytes = 0, withShape = 0, withOrder = 0, chained = 0, coloured = 0;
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
  const votes = colourVotes.get(li);
  if (votes) { entry.c = [...votes].sort((x, y) => y[1] - x[1])[0][0]; coloured++; }
  if (entry.p || entry.s) out[li] = entry;
}
const file = path.join(root, 'data/line-shapes.json');
fs.writeFileSync(file, JSON.stringify({ source: '© OpenStreetMap contributors (ODbL), via Overpass API', built: new Date().toISOString().slice(0, 10), lines: out }));
bytes = fs.statSync(file).size;
console.log(`lines ${d.lines.length}: track ${withShape}, station order ${withOrder} from routes + ${chained} chained, feed colour ${coloured} → ${Math.round(bytes / 1024)} KB`);
const miss = d.lines.map((L, i) => [L, i]).filter(([, i]) => !out[i]?.p).map(([L]) => `${L.n}/${L.op}`);
if (miss.length) console.log('no track:', miss.join(', '));
