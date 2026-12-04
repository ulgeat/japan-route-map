// Bakes a station colour into the station detail tiles (data/station-detail/): `lc` on each platform (the
// colour of the coloured track beside it, within 40 m), and on each passage, stair, lift and floor area (the
// colour of the nearest coloured platform within 250 m, else of a track within 120 m). The OSM data has line
// colours on tracks only; station-detail.js used to work this out in the browser on every move (and drew
// platforms blue until it had). Features with no colour found keep none (the app's default blue).
//
//   npm i --no-save @mapbox/vector-tile@1 pbf@3 vt-pbf@3 && node tools/bake-station-detail-colours.mjs
//
// Each group file is gzip([4-byte length][JSON { tiles: { "14/x/y": [offset, length] } }][MVT tiles]); a group
// whose tiles change gets a new content-hashed name (browsers keep group files by name) and manifest.json
// is updated. Run again after the detail data is rebuilt (it starts from whatever `lc` there is).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import vtpbf from 'vt-pbf';

const dir = path.join(process.cwd(), 'data/station-detail');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const DEFAULT = '#438ab4';
const STATION = '#3b82d6';
// --probe lng,lat: print how the platforms within 400 m of there got their line, write nothing
const PROBE = process.argv.includes('--probe') ? process.argv[process.argv.indexOf('--probe') + 1].split(',').map(Number) : null; // station-detail.js's colour for a station of no known colour
// the app's station data: which lines stop where (and their colours) and who runs each station
const national = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/stations-national.json'), 'utf8'));
const shapes = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/line-shapes.json'), 'utf8')).lines;
// a platform no coloured track runs beside is most likely JR's (OSM gives JR lines few colours): the
// company's colour (app.js JR_BRAND_COLORS)
const JR = { jre: '#008803', jrc: '#F77321', jrw: '#0072BC', jrq: '#E60012', jrh: '#3CB371', jrs: '#00ACD1' };
const rgb = (c) => { const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(c || '').trim()); if (!m) return null; const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]; return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const hexDist = (a, b) => { const x = rgb(a), y = rgb(b); return x && y ? Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) : Infinity; };
const lineColour = (i) => shapes[i]?.c || (rgb(national.lines[i].c) ? `#${national.lines[i].c.replace('#', '')}` : null);
// OSM's JR常磐線 says JL, the local line it is not (app.js fixLineOperators), and 常磐快速線 says nothing
// (app.js LINE_SYMBOLS: JJ)
const lineRef = (i) => { const L = national.lines[i]; return (L.n === 'JR常磐線' && L.ref === 'JL') || L.n === '常磐快速線' ? 'JJ' : L.ref || ''; };

// a line's name as a key both data agree on: the Korean reading without company, spaces or the final 선
// ("JR山手線" / "야마노테선" → 야마노테, "都営新宿線" / "도영 지하철 신주쿠선" → 신주쿠). The detail data's
// names are Korean where its builder knew them, Japanese where not; ours are Japanese (names.js reads them).
const ctx = { console }; ctx.window = ctx; ctx.self = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(process.cwd(), 'names.js'), 'utf8'), ctx);
const N = ctx.JRMNames;
const OPS_JA = /^(JR|東京メトロ|東京地下鉄|都営地下鉄|都営|東急電鉄|東急|京王電鉄|京王|小田急電鉄|小田急|西武鉄道|西武|東武鉄道|東武|京成電鉄|京成|京浜急行電鉄|京急|相模鉄道|相鉄|Osaka Metro|大阪メトロ|阪急電鉄|阪急|阪神電気鉄道|阪神|近畿日本鉄道|近鉄|南海電気鉄道|南海|京阪電気鉄道|京阪|名古屋鉄道|名鉄|(?:\S+?市営?)(?:地下鉄)?)\s*/;
const OPS_KO = /^(JR|도쿄메트로|도에이지하철|도영지하철|도에이|도영|도큐|게이오|오다큐|세이부|도부|게이세이|게이큐|소테쓰|오사카메트로|한큐|한신|긴테쓰|난카이|게이한|메이테쓰|\S+?시영지하철|\S+?지하철)/;
// (a company word goes only when a name is left after it: 京王線 stays 게이오, 京成本線 게이세이)
const strip = (t, re) => { const m = re.exec(t); if (!m) return t; const rest = t.slice(m[0].length); return /^\s*(本?線|본?선)?\s*$/.test(rest) ? t : rest; };
const KIND_KO = /^(전기철도|전철|철도|지하철|교통국)/;
function nameKey(s) {
  let t = String(s || '').normalize('NFKC').replace(/\s*[(（].*$/, '').trim();
  if (!t) return null;
  if (N.hasJapanese(t)) {
    for (let k = 0; k < 2; k++) t = strip(t, OPS_JA);
    t = N.ko(t, {}) || '';
    if (!t || N.hasJapanese(t)) return null;
  }
  t = t.replace(/\s+/g, '');
  for (let k = 0; k < 2; k++) { t = strip(t, OPS_KO); t = strip(t, KIND_KO); }
  // the two builders spell a few sounds differently (츄오 / 주오)
  t = t.replace(/츄/g, '주').replace(/쵸/g, '초').replace(/쥬/g, '주').replace(/챠/g, '차').replace(/본선$/, '선').replace(/^치/, '지'); // (치요다 / 지요다)
  return t.replace(/선$/, '') || null;
}
const lineKeys = national.lines.map((L) => nameKey(L.n));
const stationCount = national.lines.map(() => 0);
for (const st of national.stations) for (const i of st[5]) stationCount[i]++;

// ── read every group ──
const groups = []; // { key, file, header, payload, tiles: [{ key, z, x, y, vt }] }
for (const [key, g] of Object.entries(manifest.groups)) {
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(dir, g.url)));
  const n = raw.readUInt32LE(0), header = JSON.parse(raw.subarray(4, 4 + n)), payload = raw.subarray(4 + n);
  const tiles = Object.entries(header.tiles).map(([k, [off, len]]) => {
    const [z, x, y] = k.split('/').map(Number);
    return { key: k, z, x, y, vt: new VectorTile(new Pbf(payload.subarray(off, off + len))) };
  });
  groups.push({ key, file: g.url, header, tiles });
}

// ── what is where (lng/lat; metres from a local scale) ──
const M = 111320, CELL = 0.004; // ~400 m
const cellKey = (lng, lat) => `${Math.floor(lng / CELL)},${Math.floor(lat / CELL)}`;
const dist = (a, b) => { const k = Math.cos(a[1] * Math.PI / 180); return Math.hypot((a[0] - b[0]) * M * k, (a[1] - b[1]) * M); };
function segDist(p, a, b) { // metres from p to the segment a–b
  const k = Math.cos(p[1] * Math.PI / 180), ax = (a[0] - p[0]) * M * k, ay = (a[1] - p[1]) * M, bx = (b[0] - p[0]) * M * k, by = (b[1] - p[1]) * M;
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}
// a direction in degrees (0–180: a line has no way round)
const bearing = (a, b) => { const k = Math.cos(a[1] * Math.PI / 180); return ((Math.atan2((b[1] - a[1]) * M, (b[0] - a[0]) * M * k) * 180 / Math.PI) + 180) % 180; };
const turn = (a, b) => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d); };
// the way a platform runs: its long axis (null for one about as wide as long)
function axis(pts) {
  if (pts.length < 2) return null;
  const k = Math.cos(pts[0][1] * Math.PI / 180), mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  let xx = 0, yy = 0, xy = 0;
  for (const p of pts) { const x = (p[0] - mx) * M * k, y = (p[1] - my) * M; xx += x * x; yy += y * y; xy += x * y; }
  const tr = xx + yy, det = xx * yy - xy * xy, l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det)), l2 = tr - l1;
  if (l1 < 4 * Math.max(l2, 1e-9)) return null; // (long side at least twice the short)
  return ((Math.atan2(l1 - xx, xy) * 180 / Math.PI) + 180) % 180;
}
const grid = (m, lng, lat, v) => { const k = cellKey(lng, lat); (m.get(k) || m.set(k, []).get(k)).push(v); };
const around = (m, [lng, lat], fn) => {
  const cx = Math.floor(lng / CELL), cy = Math.floor(lat / CELL);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const v of m.get(`${cx + i},${cy + j}`) || []) fn(v);
};
const flat = (g) => (g.type === 'Point' ? [g.coordinates] : g.type === 'LineString' || g.type === 'MultiPoint' ? g.coordinates
  : g.type === 'Polygon' || g.type === 'MultiLineString' ? g.coordinates.flat() : g.type === 'MultiPolygon' ? g.coordinates.flat(2) : []);
const lines = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);

const tracks = new Map();                 // cell → [a, b, { ref, label, color }] (every track)
const sums = new Map();                   // osm id → { kind, sx, sy, n, line, pts } (a feature cut over tiles adds up)
const entrances = new Map();              // osm id → [point, its number or name]
for (const g of groups) for (const t of g.tiles) {
  const layer = t.vt.layers.detail;
  if (!layer) continue;
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i), p = f.properties;
    if (p.kind === 'line') continue; // a badge of an earlier run
    const geo = f.toGeoJSON(t.x, t.y, t.z).geometry;
    if (p.kind === 'entrance' && geo.type === 'Point') entrances.set(p.osm, [geo.coordinates, String(p.ref || (/口/.test(p.label || '') ? p.label : ''))]);
    if (p.kind === 'track') {
      const props = { ref: String(p.ref || ''), label: String(p.label || ''), color: p.color && p.color !== DEFAULT ? p.color : null, floors: String(p.floors || '') };
      for (const l of lines(geo)) for (let k = 0; k + 1 < l.length; k++) grid(tracks, l[k][0], l[k][1], [l[k], l[k + 1], props, bearing(l[k], l[k + 1])]);
    } else if (/^(platform|corridor|stairs|escalator|elevator|area)$/.test(p.kind) && p.osm) {
      const s = sums.get(p.osm) || sums.set(p.osm, { kind: p.kind, sx: 0, sy: 0, n: 0, line: geo.type === 'LineString', pts: [], floors: String(p.floors || '') }).get(p.osm);
      for (const [x, y] of flat(geo)) { s.sx += x; s.sy += y; s.n++; if (s.kind === 'platform') s.pts.push([x, y]); }
    }
  }
}
const centre = (s) => [s.sx / s.n, s.sy / s.n];
// the nearest track within max metres (only one with a colour if asked; only one along `dir` if given)
// (one on another floor, where both say theirs, is not beside it: 品川's 京急 over JR)
const sameFloor = (a, b) => !a || !b || a.split('|').some((x) => x && b.includes(`|${x}|`));
const nearTrack = (pt, max, coloured = false, dir = null, floors = '') => {
  let c = null, d = max;
  around(tracks, pt, ([a, b, props, br]) => {
    if (coloured && !props.color) return;
    if (!sameFloor(floors, props.floors)) return;
    if (dir != null && turn(br, dir) > 20) return;
    const x = segDist(pt, a, b); if (x < d) { d = x; c = props; }
  });
  return c && { ...c, d };
};
// a point on the platform itself: the middle of an area, the vertex nearest the middle of a line
function onPlatform(s) {
  const c = centre(s);
  if (!s.line) return c;
  return s.pts.reduce((b, p) => (dist(p, c) < dist(b, c) ? p : b), s.pts[0]);
}

// stations of the app's data near a point
const stationGrid = new Map();
national.stations.forEach((st, i) => grid(stationGrid, st[4], st[3], i));
const stationsNear = (pt, max) => { const out = []; around(stationGrid, pt, (i) => { const st = national.stations[i], d = dist(pt, [st[4], st[3]]); if (d <= max) out.push([d, st]); }); return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]); };

// ── each platform's lines and colour ──
// The track beside it says which line it is: by its symbol ("JY" = the line of that ref), else by its
// name, else by its colour, among the lines of the stations within 500 m. An island platform serves the
// tracks on both its sides, often two lines (神田: JY one side, JK the other): those along each edge are
// read the same way. The first line found gives its colour, the line's official one (the timetable feeds',
// as on the route cards), so the shape matches the badge. No line: the track's own colour; no coloured
// track: the colour of the JR company of a JR station within 400 m (and that company's badge).

// local metres round a point, and a rectangle round points along `dir` (degrees): its middle, axes, half
// its length and width
const local = (c) => { const k = Math.cos(c[1] * Math.PI / 180); return { to: (p) => [(p[0] - c[0]) * M * k, (p[1] - c[1]) * M], from: (x, y) => [c[0] + x / (M * k), c[1] + y / M] }; };
function box(pts, dir) {
  const c = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length], L = local(c);
  const u = [Math.cos(dir * Math.PI / 180), Math.sin(dir * Math.PI / 180)], v = [-u[1], u[0]];
  let lu = Infinity, hu = -Infinity, lv = Infinity, hv = -Infinity;
  for (const p of pts) { const [x, y] = L.to(p), a = x * u[0] + y * u[1], b = x * v[0] + y * v[1]; lu = Math.min(lu, a); hu = Math.max(hu, a); lv = Math.min(lv, b); hv = Math.max(hv, b); }
  const mu = (lu + hu) / 2, mv = (lv + hv) / 2;
  return { mid: L.from(mu * u[0] + mv * v[0], mu * u[1] + mv * v[1]), u, v, half: (hu - lu) / 2, wide: (hv - lv) / 2 };
}
// a track's line among `cand` by its symbol (several lines share one: 中央線 and 青梅線 are both JC; the one
// the track is named for, else the one with most stations), else by its name: [line, how] or null
function trackLine(tr, cand) {
  if (!tr) return null;
  // ("도카이도 본선 (요코스카선)": the line in brackets is the one its trains run as)
  const inner = /[(（]([^)）]+)[)）]/.exec(tr.label)?.[1], ki = inner && nameKey(inner);
  const li0 = ki ? cand.find((i) => lineKeys[i] === ki) : undefined;
  if (li0 != null) return [li0, 'name'];
  const k = nameKey(tr.label);
  if (/^[A-Z][A-Za-z]{0,2}$/.test(tr.ref)) {
    const same = cand.filter((i) => lineRef(i) === tr.ref);
    const li = same.find((i) => k && lineKeys[i] === k) ?? same.sort((a, b) => stationCount[b] - stationCount[a])[0];
    if (li != null) return [li, 'ref'];
  }
  const li = k ? cand.find((i) => lineKeys[i] === k) : undefined;
  return li != null ? [li, 'name'] : null;
}
// two lines of one company (JR's companies as one: the data's JR lines carry odd operator names)
const jrish = (l) => (typeof l !== 'number' ? /^(jr|sk):/.test(l) : /旅客鉄道|^JR/.test(national.lines[l].op || '') || /^JR/.test(national.lines[l].n));
const sameCompany = (a, b) => (jrish(a) && jrish(b)) || (typeof a === 'number' && typeof b === 'number' && national.lines[a].op === national.lines[b].op);
const colourLine = (c, cand) => { let li = null, bd = 60; for (const i of cand) { const d = hexDist(lineColour(i), c); if (d < bd) { bd = d; li = i; } } return li; };
// the track along each edge of a platform (at most 3.5 m out from it; 6 m from a platform drawn as a line)
function edgeTracks(s, b, dir) {
  const best = [null, null], L = local(b.mid);
  around(tracks, b.mid, ([a, c, props, br]) => {
    if (turn(br, dir) > 20 || !sameFloor(s.floors, props.floors)) return;
    const [ax, ay] = L.to(a), [cx, cy] = L.to(c), dx = cx - ax, dy = cy - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0, x = ax + t * dx, y = ay + t * dy;
    const al = x * b.u[0] + y * b.u[1], ac = x * b.v[0] + y * b.v[1];
    if (Math.abs(al) > b.half + 5) return;
    const gap = Math.abs(ac) - b.wide;
    if (gap > (s.line ? 6 : 3.5) || gap < -1.5) return;
    const k = ac > 0 ? 1 : 0;
    if (!best[k] || gap < best[k].gap) best[k] = { props, gap };
  });
  return best.filter(Boolean).map((x) => x.props);
}
// a shinkansen track (the line data has 東北新幹線 only): its company by the line's name, as app.js
// trainMark does (北陸: JR East up to 上越妙高, 138.27°E, JR West beyond) → 'sk:<company>:<Korean name>'
const SHINKANSEN = [[/東海道|도카이도/, 'jrc'], [/山陽|산요/, 'jrw'], [/九州|규슈/, 'jrq'], [/北海道|홋카이도/, 'jrh'],
  [/東北|도호쿠|上越|조에쓰|山形|야마가타|秋田|아키타/, 'jre']];
function shinkansen(tr, pt) {
  // (a track of several lines, "산요 신칸센·하카타미나미선·규슈 신칸센": its first shinkansen)
  const n = String(tr?.label || '').normalize('NFKC').split(/[・·;\/]/).find((x) => /新幹線|신칸센/.test(x))?.trim() || '';
  if (!n) return null;
  const co = /北陸|호쿠리쿠/.test(n) ? (pt[0] > 138.27 ? 'jre' : 'jrw') : SHINKANSEN.find(([re]) => re.test(n))?.[1];
  if (!co) return null;
  const ko = N.hasJapanese(n) ? N.ko(n, {}) : n;
  return ko && !N.hasJapanese(ko) ? `sk:${co}:${ko.replace(/\s*新幹線|\s*신칸센/, ' 신칸센').trim()}` : null;
}
// the lines' own shapes (line-shapes.json, OSM's route ways): which line runs along a platform whose
// tracks say nothing (most of JR's): within 15 m of its middle, along it
const decode = (str) => { const out = []; let i = 0, lat = 0, lng = 0; while (i < str.length) { for (const k of [0, 1]) { let r = 0, sh = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); const d = r & 1 ? ~(r >> 1) : r >> 1; if (k) lng += d; else lat += d; } out.push([lng / 1e5, lat / 1e5]); } return out; };
const shapeSegs = new Map(); // cell → [a, b, line, bearing]
for (const [i, L] of Object.entries(shapes)) for (const enc of L.p || []) {
  const pts = decode(enc);
  for (let k = 0; k + 1 < pts.length; k++) grid(shapeSegs, pts[k][0], pts[k][1], [pts[k], pts[k + 1], Number(i), bearing(pts[k], pts[k + 1])]);
}
function shapeLine(pt, dir, cand) {
  if (dir == null) return null;
  const ok = new Set(cand);
  let best = null, bd = 15;
  around(shapeSegs, pt, ([a, b, li, br]) => {
    if (!ok.has(li) || turn(br, dir) > 20) return;
    const d = segDist(pt, a, b);
    // (lines on the same tracks, 東海道線 and 上野東京ライン: the one with a symbol, then most stations)
    const better = !best || d < bd - 3 || (d < bd + 3 && ((!!lineRef(li) - !!lineRef(best)) || stationCount[li] - stationCount[best]) > 0);
    if (d < 15 && better) { best = li; bd = Math.min(bd, d); }
  });
  return best;
}
const colour = new Map();  // osm id → colour
const linesOf = new Map(); // platform osm id → its lines (the app's line index, or 'jr:<company>'), the first its colour's
const plats = new Map();   // cell → [centre, colour]
const platCentre = new Map(), platBox = new Map();
const how = { ref: 0, name: 0, colour: 0, shinkansen: 0, shape: 0, edge: 0, track: 0, jr: 0 };
for (const [id, s] of sums) {
  if (s.kind !== 'platform' || !s.n) continue;
  const pt = onPlatform(s);
  platCentre.set(id, pt);
  const dir = axis(s.pts), b = box(s.pts, dir ?? 0);
  platBox.set(id, b);
  const near = stationsNear(pt, 500), cand = [...new Set(near.flatMap((st) => st[5]))];
  // the track beside it (one running along it: not a line crossing under it), and the nearest coloured
  // one along it if that one has none
  // (floors not compared here: OSM's are uneven, 神田's 中央線 platform says 1 over its track's 2)
  const tr = nearTrack(pt, 40, false, dir);
  const ctr = tr?.color ? tr : nearTrack(pt, 40, true, dir);
  const edges = dir != null ? edgeTracks(s, b, dir) : [];
  const lines = [];
  // (the nearest track first; one with no name, a siding, gives way to those along its edges)
  for (const t of [tr, ...edges]) { const f = trackLine(t, cand); if (f) { lines.push(f[0]); how[f[1]]++; break; } }
  if (!lines.length) for (const t of [tr, ...edges]) { const sk = shinkansen(t, pt); if (sk) { lines.push(sk); how.shinkansen++; break; } }
  if (!lines.length && ctr) { const li = colourLine(ctr.color, cand); if (li != null) { lines.push(li); how.colour++; } }
  if (!lines.length) { const li = shapeLine(pt, dir, cand); if (li != null) { lines.push(li); how.shape++; } }
  // a second line: one along its other edge, of the same company (an island platform shared by two of
  // its lines; not a neighbour's track beside its wall)
  if (lines.length) for (const e of edges) {
    const li = trackLine(e, cand)?.[0] ?? (e.color ? colourLine(e.color, cand) : null);
    if (li == null || !sameCompany(lines[0], li)) continue;
    if (!lines.some((x) => x === li || (typeof x === 'number' && lineRef(x) && lineRef(x) === lineRef(li)))) { lines.push(li); how.edge++; }
  }
  // no line: who runs the station nearest it (within 400 m): a JR company (its colour and badge), or one
  // other company alone (its badge: 大阪梅田's 阪神 platforms, not JR 大阪's 200 m off)
  const st0 = near[0] && dist(pt, [near[0][4], near[0][3]]) <= 400 ? near[0] : null, ops = (st0?.[6] || []).filter((o) => /^[a-z]/.test(o) && !/^company-/.test(o));
  const co = ops.find((o) => JR[o]) && (ops.every((o) => JR[o]) || ops.length > 1) ? ops.find((o) => JR[o]) : null;
  const solo = !co && ops.length === 1 ? ops[0] : null;
  let c = null;
  const lineCol = (l) => (typeof l === 'number' ? lineColour(l) : JR[String(l).split(':')[1]]);
  if (lines.length) { c = lineCol(lines[0]) || ctr?.color || (co && JR[co]) || STATION; linesOf.set(id, lines); }
  else if (ctr) { c = ctr.color; how.track++; }
  else if (co) { c = JR[co]; linesOf.set(id, [`jr:${co}`]); how.jr++; }
  else if (solo) { linesOf.set(id, [`op:${solo}`]); how.op = (how.op || 0) + 1; }
  if (c) { colour.set(id, c); grid(plats, pt[0], pt[1], [pt, c]); }
  if (PROBE && dist(pt, PROBE) < 400) console.log(id, pt.map((v) => v.toFixed(5)).join(','), '| track', tr && `${tr.ref}/${tr.label}/${tr.color}`,
    '| lines', (linesOf.get(id) || []).map((l) => (typeof l === 'number' ? `${l}:${national.lines[l].n}` : l)).join(' + '), c, how);
}
// a platform only known as a JR company's beside that company's shinkansen is the shinkansen's (京都: the
// 新幹線 island whose nearest track has no name)
{
  const sk = [...linesOf].filter(([, l]) => String(l[0]).startsWith('sk:'));
  for (const [id, l] of linesOf) {
    if (!String(l[0]).startsWith('jr:')) continue;
    const co = l[0].slice(3), hit = sk.find(([o, m]) => m[0].split(':')[1] === co && dist(platCentre.get(o), platCentre.get(id)) <= 200);
    if (hit) { linesOf.set(id, [hit[1][0]]); colour.set(id, JR[co]); }
  }
}
// each exit's badge, as station-detail.js draws it (xk: the text, "!" after it when closed), so exits of
// one text share one image however OSM writes them ("A1", "A1出入口", "新宿駅A1出入口": 873 ways, 518 texts)
const DIRS = [['中央', '중앙'], ['北', '북'], ['南', '남'], ['東', '동'], ['西', '서']];
function exitText(ref) { // (station-detail.js exitText)
  let t = String(ref).normalize('NFKC').replace(/\(.*?\)/g, '').replace(/専用|出入口|出口|口|番/g, '').trim();
  t = t.replace(/^[A-Za-z]+(?:\s+[A-Za-z]+)*\s+(?=\S*[㐀-鿿])/, '');
  if (/[぀-ヿ㐀-鿿]/.test(t.replace(/中央|北|南|東|西/g, ''))) t = /(?:中央|北|南|東|西)+[0-9A-Za-z-]*$|[A-Z]{1,2}\d+[a-z]?$/.exec(t)?.[0] || t;
  t = t.replace(/^JR\s*(?=\S)/, '');
  for (const [ja, ko] of DIRS) t = t.split(ja).join(ko);
  return /[぀-ヿ㐀-鿿]/.test(t) || !t ? '' : t.replace(/\s+/g, '');
}
const exitKey = (p) => { const k = String(p.ref || (/口/.test(p.label || '') ? p.label : '')); return exitText(k) + (/閉鎖/.test(k) ? '!' : ''); };
// the same exit twice (OSM has some exits as two nodes a few metres apart: 京都's C1, B4): the first kept;
// an exit with no number right by one with
const dupes = new Set();
{
  const seen = new Map(); // cell → [point, key]
  const sorted = [...entrances].sort((a, b) => (b[1][1] ? 1 : 0) - (a[1][1] ? 1 : 0));
  for (const [id, [pt, key]] of sorted) {
    let dup = false;
    around(seen, pt, ([q, k]) => { if (!dup && ((key && k === key && dist(pt, q) <= 20) || (!key && k && dist(pt, q) <= 6))) dup = true; });
    if (dup) dupes.add(id); else grid(seen, pt[0], pt[1], [pt, key]);
  }
  console.log(`exits dropped as doubles ${dupes.size} / ${entrances.size}`);
}
if (PROBE) console.log('candidates', [...new Set(stationsNear(PROBE, 500).flatMap((st) => st[5]))].map((i) => `${i}:${national.lines[i].n}:${lineRef(i)}:${lineKeys[i]}`).join('  '));

// ── the badges: one per line per station ──
// Platforms of the same line within 350 m of each other are one station's; the badge goes on the middle of
// the one nearest their middle (on a platform, never on the tracks between two). One that would overlap a
// badge placed before it moves along its platforms to the nearest spot where it doesn't, touching it (the
// badges' own sizes, at z17.2 where both show; where the platforms are too short for that, at z17.8, else
// z18.4: below that the map shows one of the two). Lines with most platforms first, JR companies last.
const badges = []; // { lng, lat, line, lc }
{
  // a badge on screen: the mark (26 px; a company's logo wider) with its middle on the point, the name
  // (13.5 px letters) under it; its size by zoom as station-detail.js draws it
  const LEVELS = [17.2, 17.8, 18.4], size = (z) => 0.88 + 0.2 * Math.min(1, Math.max(0, (z - 16.4) / 2.1)), UP = 13, DOWN = 31, GAP = 3;
  const badgeWidth = (line) => {
    const l = String(line), jr = l.startsWith('jr:') || l.startsWith('op:'), chars = jr ? 4 : l.startsWith('sk:') ? [...l.split(':')[2]].length : (lineKeys[line] ? [...lineKeys[line]].length + 1 : 5);
    return Math.max(jr ? 47 : 26, chars * 13.2);
  };
  const placed = new Map(); // cell → { pt, w }
  const clash = (q, w, z) => {
    let hit = false;
    const mpp = 156543.034 * Math.cos(q[1] * Math.PI / 180) / 2 ** z, k = size(z);
    around(placed, q, (o) => {
      if (hit) return;
      const [x, y] = local(q).to(o.pt), dx = x / mpp, dy = -y / mpp;
      if (Math.abs(dx) < (w + o.w) / 2 * k + GAP && Math.abs(dy) < (UP + DOWN) * k + GAP) hit = true;
    });
    return hit;
  };
  // (lines of the same symbol in a station are one badge: the data has JR常磐線 and 常磐快速線, both JJ)
  const byLine = new Map();
  for (const [id, lines] of linesOf) for (const line of lines) {
    const key = typeof line === 'number' && lineRef(line) ? `ref:${lineRef(line)}` : String(line);
    (byLine.get(key) || byLine.set(key, []).get(key)).push([id, line]);
  }
  const groups = [];
  for (const members of byLine.values()) {
    const left = new Map(members);
    while (left.size) {
      const seed = left.keys().next().value, group = [seed]; left.delete(seed);
      for (let k = 0; k < group.length; k++) for (const o of [...left.keys()]) if (dist(platCentre.get(group[k]), platCentre.get(o)) <= 350) { group.push(o); left.delete(o); }
      // the badge says the line most of them are
      const count = new Map(); for (const [id, l] of members) if (group.includes(id)) count.set(l, (count.get(l) || 0) + 1);
      const line = [...count].sort((a, b) => b[1] - a[1])[0][0];
      groups.push({ line, group, own: group.filter((id) => linesOf.get(id)[0] === line).length });
    }
  }
  // (the line a platform is coloured for keeps its middle before a second line on it; a company's badge last)
  const company = (l) => /^(jr|op):/.test(String(l));
  groups.sort((a, b) => (company(a.line) - company(b.line)) || b.own - a.own || b.group.length - a.group.length);
  let moved = 0, stuck = 0;
  for (const { line, group } of groups) {
    const bs = group.map((id) => platBox.get(id));
    const mid = [bs.reduce((a, b) => a + b.mid[0], 0) / bs.length, bs.reduce((a, b) => a + b.mid[1], 0) / bs.length];
    const home = bs.reduce((a, b) => (dist(b.mid, mid) < dist(a.mid, mid) ? b : a)).mid;
    const w = badgeWidth(line);
    let at = home;
    if (clash(home, w, LEVELS[0])) {
      // spots every 4 m along each of its platforms, nearest the middle one's middle first
      const spots = [];
      for (const b of bs) {
        const L = local(b.mid);
        for (let t = -(b.half - 4); t <= b.half - 4; t += 4) spots.push(L.from(t * b.u[0], t * b.u[1]));
      }
      spots.sort((a, b) => dist(a, home) - dist(b, home));
      at = null;
      for (const z of LEVELS) { at = spots.find((q) => dist(q, home) <= 160 && !clash(q, w, z)); if (at) break; }
      if (at) moved++; else { at = home; stuck++; }
      if (PROBE && dist(home, PROBE) < 400) console.log('nudge', line, at === home ? 'stuck' : `moved ${dist(at, home).toFixed(0)} m`);
    }
    grid(placed, at[0], at[1], { pt: at, w });
    const lc = typeof line === 'number' ? lineColour(line) : JR[String(line).split(':')[1]];
    badges.push({ lng: at[0], lat: at[1], line: String(line), lc: lc || colour.get(group[0]) || STATION });
  }
  console.log(`badges moved off the middle ${moved}, left overlapping ${stuck}`);
}
if (PROBE) {
  for (const b of badges) if (dist([b.lng, b.lat], PROBE) < 400) console.log('badge', b.line, b.lng.toFixed(5), b.lat.toFixed(5), b.lc);
  process.exit(0);
}
for (const [id, s] of sums) {
  if (s.kind === 'platform' || !s.n) continue;
  const pt = centre(s);
  let c = null, d = 250;
  around(plats, pt, ([q, col]) => { const x = dist(pt, q); if (x < d) { d = x; c = col; } });
  c ||= nearTrack(pt, 120, true)?.color;
  if (c) colour.set(id, c);
}

// the badges by the z14 tile they fall in, with their position in it
const badgesIn = new Map();
for (const b of badges) {
  const n = 2 ** 14, s = Math.sin(b.lat * Math.PI / 180);
  const fx = (b.lng + 180) / 360 * n, fy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  const key = `14/${Math.floor(fx)}/${Math.floor(fy)}`;
  (badgesIn.get(key) || badgesIn.set(key, []).get(key)).push({ ...b, fx: fx - Math.floor(fx), fy: fy - Math.floor(fy) });
}

// ── write the tiles back with `lc`, and the line badges (kind "line": `line` = the app's line index, or
// "jr:<company>"; earlier badges are dropped first) ──
let changedGroups = 0, coloured = 0, badgeCount = 0;
for (const g of groups) {
  const parts = [], tilesIndex = {};
  let off = 0, changed = false;
  for (const t of g.tiles) {
    const layers = {};
    for (const [name, layer] of Object.entries(t.vt.layers)) {
      const keep = [];
      for (let i = 0; i < layer.length; i++) {
        const fp = layer.feature(i).properties;
        if (name === 'detail' && (fp.kind === 'line' || (fp.kind === 'entrance' && dupes.has(fp.osm)))) changed = true; else keep.push(i);
      }
      const extra = name === 'detail' ? badgesIn.get(t.key) || [] : [];
      if (extra.length) { changed = true; badgeCount += extra.length; }
      layers[name] = {
        version: layer.version, name, extent: layer.extent, length: keep.length + extra.length,
        feature(i) {
          if (i >= keep.length) {
            const b = extra[i - keep.length], e = layer.extent;
            return { type: 1, properties: b.lc ? { kind: 'line', line: b.line, lc: b.lc } : { kind: 'line', line: b.line }, loadGeometry: () => [[{ x: Math.round(b.fx * e), y: Math.round(b.fy * e) }]] };
          }
          // (an lc of an earlier run goes unless found again)
          const f = layer.feature(keep[i]), lc = name === 'detail' ? colour.get(f.properties.osm) : null;
          const { lc: was, ...props } = f.properties;
          if ((lc || null) !== (was || null)) changed = true;
          if (lc) { coloured++; props.lc = lc; }
          if (name === 'detail' && f.properties.kind === 'entrance') { props.xk = exitKey(f.properties); if (props.xk !== f.properties.xk) changed = true; }
          return { id: f.id, type: f.type, properties: name === 'detail' ? props : f.properties, loadGeometry: () => f.loadGeometry() };
        },
      };
    }
    const buf = Buffer.from(vtpbf.fromVectorTileJs({ layers }));
    tilesIndex[t.key] = [off, buf.length]; off += buf.length; parts.push(buf);
  }
  if (!changed) continue;
  const head = Buffer.from(JSON.stringify({ ...g.header, tiles: tilesIndex }));
  const len = Buffer.alloc(4); len.writeUInt32LE(head.length, 0);
  const gz = zlib.gzipSync(Buffer.concat([len, head, ...parts]), { level: 9 });
  const name = `groups/${crypto.createHash('md5').update(gz).digest('hex')}.bin.gz`;
  fs.writeFileSync(path.join(dir, name), gz);
  if (name !== g.file) fs.rmSync(path.join(dir, g.file), { force: true });
  manifest.groups[g.key] = { url: name, bytes: gz.length };
  changedGroups++;
}
manifest.colours = { built: new Date().toISOString().slice(0, 10), features: colour.size };
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
const total = Object.values(manifest.groups).reduce((n, g) => n + g.bytes, 0);
console.log(`lines by symbol ${how.ref}, by name ${how.name}, by colour ${how.colour}, shinkansen ${how.shinkansen}, by shape ${how.shape}, second side ${how.edge}, track colour only ${how.track}, JR company ${how.jr}, other company ${how.op || 0}`);
console.log(`line badges ${badgeCount} (lines found for ${linesOf.size} platforms, two lines ${[...linesOf.values()].filter((v) => v.length > 1).length}); platforms coloured ${[...colour.keys()].filter((id) => sums.get(id)?.kind === 'platform').length} / ${[...sums.values()].filter((s) => s.kind === 'platform').length}, other ${[...colour.keys()].filter((id) => sums.get(id)?.kind !== 'platform').length}; feature pieces with lc ${coloured}; groups rewritten ${changedGroups} / ${groups.length}; ${Math.round(total / 1048576 * 10) / 10} MB`);
