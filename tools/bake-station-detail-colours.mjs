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
// is replaced after the groups have been written. Older groups stay available to cached manifests.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import vtpbf from 'vt-pbf';

const dir = path.join(process.cwd(), 'data/station-detail');
const manifestFile = path.join(dir, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
function replaceFile(file, data) {
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, data, { flag: 'wx' });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}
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
// each line's colour as the app draws it (tools/build-line-colours.mjs: the mark's colour for a line with
// a mark), so a platform has its badge's colour; else the feed's or OSM's
const appColours = fs.existsSync(path.join(process.cwd(), 'tools/line-colours.json')) ? JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tools/line-colours.json'), 'utf8')).c : [];
if (appColours.length !== national.lines.length) console.warn(`tools/line-colours.json has ${appColours.length} colours for ${national.lines.length} lines: run tools/build-line-colours.mjs`);
const lineColour = (i) => appColours[i] || shapes[i]?.c || (rgb(national.lines[i].c) ? `#${national.lines[i].c.replace('#', '')}` : null);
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
// Japanese core name for lines whose Korean reading names.js lacks ("京阪電気鉄道中之島線" / "京阪中之島線" → 中之島)
const jaKey = (s) => {
  let t = String(s || '').normalize('NFKC').replace(/\s*[(（].*$/, '').trim();
  if (!N.hasJapanese(t)) return null;
  for (let k = 0; k < 2; k++) t = strip(t, OPS_JA);
  return t.replace(/[\s・·]/g, '').replace(/ヶ/g, 'ケ').replace(/(本線|線)$/, (m) => (m === '本線' ? '本線' : '')) || null;
};
const lineJaKeys = national.lines.map((L) => jaKey(L.n));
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
const platformShapes = new Map();         // osm id → drawable geometry parts
const entrances = new Map();              // osm id → [point, its number or name]
for (const g of groups) for (const t of g.tiles) {
  const layer = t.vt.layers.detail;
  if (!layer) continue;
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i), p = f.properties;
    if (p.kind === 'line' || p.n02) continue; // a badge or a platform of an earlier run
    const geo = f.toGeoJSON(t.x, t.y, t.z).geometry;
    if (p.kind === 'entrance' && geo.type === 'Point') entrances.set(p.osm, [geo.coordinates, String(p.ref || (/口/.test(p.label || '') ? p.label : ''))]);
    if (p.kind === 'track') {
      const props = { ref: String(p.ref || ''), label: String(p.label || ''), color: p.color && p.color !== DEFAULT ? p.color : null, floors: String(p.floors || '') };
      for (const l of lines(geo)) for (let k = 0; k + 1 < l.length; k++) grid(tracks, l[k][0], l[k][1], [l[k], l[k + 1], props, bearing(l[k], l[k + 1])]);
    } else if (/^(platform|corridor|stairs|escalator|elevator|area)$/.test(p.kind) && p.osm) {
      if (p.kind === 'platform') {
        if (!/(Polygon|LineString)$/.test(geo.type)) continue;
        (platformShapes.get(p.osm) || platformShapes.set(p.osm, []).get(p.osm)).push(geo);
      }
      const s = sums.get(p.osm) || sums.set(p.osm, { kind: p.kind, sx: 0, sy: 0, n: 0, line: /LineString$/.test(geo.type), pts: [],
        ref: String(p.ref || ''), floors: String(p.floors || '') }).get(p.osm);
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
function inRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[j];
    if ((ay > pt[1]) !== (by > pt[1]) && pt[0] < (bx - ax) * (pt[1] - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
function onShape(pt, g) {
  if (/LineString$/.test(g.type)) return lines(g).some((l) => polyDist(pt, l) <= 1);
  const polygons = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polygons.some(([outer, ...holes]) =>
    (inRing(pt, outer) && !holes.some((h) => inRing(pt, h))) || polyDist(pt, outer) <= 0.3);
}

// stations of the app's data near a point
const stationGrid = new Map();
national.stations.forEach((st, i) => grid(stationGrid, st[4], st[3], i));
const stationsNear = (pt, max) => { const out = []; around(stationGrid, pt, (i) => { const st = national.stations[i], d = dist(pt, [st[4], st[3]]); if (d <= max) out.push([d, st]); }); return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]); };

// (a Google-encoded polyline, as line-shapes.json and n02-stations.json keep them → [lng, lat])
const decode = (str) => { const out = []; let i = 0, lat = 0, lng = 0; while (i < str.length) { for (const k of [0, 1]) { let r = 0, sh = 0, b; do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); const d = r & 1 ? ~(r >> 1) : r >> 1; if (k) lng += d; else lat += d; } out.push([lng / 1e5, lat / 1e5]); } return out; };
// ── MLIT N02's stations (tools/n02-stations.json, from build-n02-lines.mjs): each record is a station's
// stretch of track on one line, with the data's line index where known ──
const n02 = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tools/n02-stations.json'), 'utf8')).s.map(([line, st, company, enc, name], k) => {
  const pts = decode(enc), d = pts.length > 1 ? bearing(pts[0], pts[pts.length - 1]) : null;
  let len = 0; for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]);
  const mid = [pts.reduce((a, q) => a + q[0], 0) / pts.length, pts.reduce((a, q) => a + q[1], 0) / pts.length];
  return { k, line: line ?? (name ? shinkansen(name, mid) : null), st, company, pts, dir: d, len, mid };
});
const n02Grid = new Map();
for (const r of n02) grid(n02Grid, r.mid[0], r.mid[1], r);
const polyDist = (pt, pts) => { let d = Infinity; for (let i = 1; i < pts.length; i++) d = Math.min(d, segDist(pt, pts[i - 1], pts[i])); return pts.length === 1 ? dist(pt, pts[0]) : d; };
// the line of the N02 station whose track runs along a platform (within 25 m of it, 25° of its way)
function n02Line(pt, dir, cand) {
  let best = null, bd = 25;
  around(n02Grid, pt, (r) => {
    if (r.line == null || (typeof r.line === 'number' && !cand.includes(r.line)) || (dir != null && r.dir != null && turn(dir, r.dir) > 25)) return;
    const d = polyDist(pt, r.pts); if (d < bd) { bd = d; best = r.line; }
  });
  return best;
}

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
function platformLabelCenter(b, shapes) {
  if (shapes.some((g) => onShape(b.mid, g))) return b.mid;
  // A curved or concave platform can miss its bounding-box center. Find the middle
  // of the actual surface where it crosses the platform's longitudinal midpoint.
  const L = local(b.mid);
  const crossings = (path) => {
    const offsets = [];
    let previous = null;
    for (const p of path) {
      const [x, y] = L.to(p);
      const along = x * b.u[0] + y * b.u[1], across = x * b.v[0] + y * b.v[1];
      if (previous && (previous[0] < 0) !== (along < 0)) {
        const t = previous[0] / (previous[0] - along);
        offsets.push(previous[1] + t * (across - previous[1]));
      }
      previous = [along, across];
    }
    return offsets;
  };
  const candidates = shapes.flatMap((g) => {
    if (/LineString$/.test(g.type)) return lines(g).flatMap(crossings);
    const polygons = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    return polygons.flatMap((rings) => {
      const offsets = rings.flatMap(crossings).sort((a, b) => a - b);
      return offsets.slice(1).map((end, i) => (offsets[i] + end) / 2);
    });
  }).sort((a, b) => Math.abs(a) - Math.abs(b));
  for (const offset of candidates) {
    const pt = L.from(offset * b.v[0], offset * b.v[1]);
    if (shapes.some((g) => onShape(pt, g))) return pt;
  }
  return shapes.flatMap(flat).reduce((a, p) => !a || dist(p, b.mid) < dist(a, b.mid) ? p : a, null);
}
// a track's line among `cand` by its symbol (several lines share one: 中央線 and 青梅線 are both JC; the one
// the track is named for, else the one with most stations), else by its name: [line, how] or null
function trackLine(tr, cand) {
  if (!tr) return null;
  const matchName = (s) => {
    const k = nameKey(s), jk = jaKey(s);
    return (k && cand.find((i) => lineKeys[i] === k)) ?? (jk && cand.find((i) => lineJaKeys[i] === jk)) ?? undefined;
  };
  // ("도카이도 본선 (요코스카선)": the line in brackets is the one its trains run as)
  const inner = /[(（]([^)）]+)[)）]/.exec(tr.label)?.[1];
  const li0 = inner ? matchName(inner) : undefined;
  if (li0 != null) return [li0, 'name'];
  const k = nameKey(tr.label), jk = jaKey(tr.label);
  if (/^[A-Z][A-Za-z]{0,2}$/.test(tr.ref)) {
    const same = cand.filter((i) => lineRef(i) === tr.ref);
    const li = same.find((i) => (k && lineKeys[i] === k) || (jk && lineJaKeys[i] === jk)) ?? same.sort((a, b) => stationCount[b] - stationCount[a])[0];
    if (li != null) return [li, 'ref'];
  }
  const li = matchName(tr.label);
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
function shinkansen(label, pt) {
  // (a track of several lines, "산요 신칸센·하카타미나미선·규슈 신칸센": its first shinkansen)
  const n = String(label || '').normalize('NFKC').split(/[・·;\/]/).find((x) => /新幹線|신칸센/.test(x))?.trim() || '';
  if (!n) return null;
  const key = nameKey(n);
  const existing = key ? national.lines.findIndex((L, i) => /新幹線/.test(L.n) && lineKeys[i] === key) : -1;
  if (existing >= 0) return existing;
  const companies = [[/東海道|도카이도/, 'jrc', '도카이도'], [/山陽|산요/, 'jrw', '산요'],
    [/西九州|니시큐슈|니시규슈|서규슈/, 'jrq', '니시큐슈'], [/九州|규슈/, 'jrq', '규슈'], [/北海道|홋카이도/, 'jrh', '홋카이도'],
    [/東北|도호쿠/, 'jre', '도호쿠'], [/上越|조에쓰/, 'jre', '조에쓰'],
    [/山形|야마가타/, 'jre', '야마가타'], [/秋田|아키타/, 'jre', '아키타']];
  const [, co, name] = (/北陸|호쿠리쿠/.test(n) ? [null, pt[0] > 138.27 ? 'jre' : 'jrw', '호쿠리쿠']
    : companies.find(([re]) => re.test(n))) || [];
  if (!co) return null;
  return `sk:${co}:${name} 신칸센`;
}
// Overrides use published platform floors and track numbers. A through service keeps
// both physical line names where the operator lists a shared platform.
function publishedPlatformLines(station, ref, floors, pt, osm) {
  // Shiodome's B3 platform is the Oedo Line. The elevated Yurikamome follows the same corridor.
  // https://www.kotsu.metro.tokyo.jp/subway/stations/shiodome.html
  if (station === '汐留' && floors.includes('|-3|')) {
    const line = national.lines.findIndex((L) => L.n === '都営大江戸線');
    return line >= 0 ? [line] : [];
  }
  // platforms whose nearest named track is a neighbour's: 新宿 1~4 (埼京線・湘南新宿ライン, not the 山手線
  // beside them), 上野 5・6 (宇都宮線・高崎線), 多摩湖 3 (山口線)
  const mapped = { 'way/155285254': ['湘南新宿ライン', 'JR埼京線'], 'way/155285270': ['湘南新宿ライン', 'JR埼京線'],
    'way/175222081': ['JR宇都宮線', 'JR高崎線'], 'way/1408941839': ['西武山口線'] }[osm];
  if (mapped) return mapped.map((name) => national.lines.findIndex((L) => L.n === name)).filter((i) => i >= 0);
  const tracks = ref.split(/[;:・,]/).map((r) => Number(r.trim()));
  if (!tracks.length || tracks.some((n) => !Number.isInteger(n) || n <= 0)) return [];
  const published = {
    '東京': [ // https://www.jreast.co.jp/estation/stations/1039.html
      [14, 19, '東海道新幹線', '山陽新幹線'],
      [20, 23, '東北新幹線', '山形新幹線', '秋田新幹線', '北海道新幹線', '上越新幹線', '北陸新幹線'],
      ...(floors.includes('|2|') ? [[1, 2, 'JR中央線'], [3, 3, 'JR京浜東北線・根岸線'], [4, 5, 'JR山手線'],
        [6, 6, 'JR京浜東北線・根岸線'], [7, 8, '上野東京ライン'], [9, 10, 'JR東海道本線']] : []),
    ],
    '新大阪': [ // https://eki.jr-odekake.net/premises?id=0610155
      [20, 22, '山陽新幹線'], [23, 26, '東海道新幹線', '山陽新幹線'], [27, 27, '東海道新幹線'],
    ],
    '仙台': [ // https://www.jreast.co.jp/estation/stations/913.html
      [11, 14, '東北新幹線', '秋田新幹線', '北海道新幹線'],
    ],
    '博多': [ // https://eki.jr-odekake.net/premises?id=0910127
      [11, 11, '九州新幹線', '博多南線'],
      [12, 16, '九州新幹線', '山陽新幹線', '博多南線'],
    ],
  };
  const groups = published[station] || [];
  return [...new Set(tracks.flatMap((n) => groups.find(([from, to]) => n >= from && n <= to)?.slice(2) || [])
    .map((name) => {
      const i = national.lines.findIndex((L) => L.n === name);
      if (i >= 0) return i;
      if (name === '博多南線') return 'rail:jrw:하카타미나미선';
      return shinkansen(name, pt);
    }).filter((id) => id != null))];
}
const lineColourFor = (line) => typeof line === 'number' ? lineColour(line) : JR[String(line).split(':')[1]];
// the lines' own shapes (line-shapes.json, OSM's route ways): which line runs along a platform whose
// tracks say nothing (most of JR's): within 15 m of its middle, along it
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
const platCentre = new Map(), platBox = new Map(), publishedPlatforms = new Set();
const how = { ref: 0, name: 0, n02: 0, colour: 0, shinkansen: 0, shape: 0, edge: 0, track: 0, jr: 0 };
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
  const tr = nearTrack(pt, 40, false, dir, s.floors) || nearTrack(pt, 25, false, dir);
  const ctr = tr?.color ? tr : nearTrack(pt, 40, true, dir);
  const edges = dir != null ? edgeTracks(s, b, dir) : [];
  const lines = publishedPlatformLines(near[0]?.[0], s.ref, s.floors, pt, id);
  const published = lines.length > 0;
  if (published) publishedPlatforms.add(id);
  // (the nearest track first; one with no name, a siding, gives way to those along its edges)
  if (!lines.length) for (const t of [...edges, tr]) {
    const sk = shinkansen(t?.label, pt), f = sk != null ? [sk, 'shinkansen'] : trackLine(t, cand);
    if (f) { lines.push(f[0]); how[f[1]]++; break; }
  }
  // (else the N02 station along it: Osaka's tracks say little)
  if (!lines.length) { const li = n02Line(pt, dir, cand); if (li != null) { lines.push(li); how.n02++; } }
  if (!lines.length && ctr) { const li = colourLine(ctr.color, cand); if (li != null) { lines.push(li); how.colour++; } }
  if (!lines.length) { const li = shapeLine(pt, dir, cand); if (li != null) { lines.push(li); how.shape++; } }
  // a second line: one along its other edge, of the same company (an island platform shared by two of
  // its lines; not a neighbour's track beside its wall)
  if (lines.length && !published) for (const e of edges) {
    const li = shinkansen(e.label, pt) ?? trackLine(e, cand)?.[0] ?? (e.color ? colourLine(e.color, cand) : null);
    if (li == null || !sameCompany(lines[0], li)) continue;
    if (!lines.includes(li)) { lines.push(li); how.edge++; }
  }
  // no line: who runs the station nearest it (within 400 m): a JR company (its colour and badge), or one
  // other company alone (its badge: 大阪梅田's 阪神 platforms, not JR 大阪's 200 m off)
  const st0 = near[0] && dist(pt, [near[0][4], near[0][3]]) <= 400 ? near[0] : null, ops = (st0?.[6] || []).filter((o) => /^[a-z]/.test(o) && !/^company-/.test(o));
  const co = ops.find((o) => JR[o]) && (ops.every((o) => JR[o]) || ops.length > 1) ? ops.find((o) => JR[o]) : null;
  const solo = !co && ops.length === 1 ? ops[0] : null;
  let c = null;
  if (lines.length) { c = lineColourFor(lines[0]) || ctr?.color || (co && JR[co]) || STATION; linesOf.set(id, lines); }
  else if (ctr) { c = ctr.color; how.track++; }
  else if (co) { c = JR[co]; linesOf.set(id, [`jr:${co}`]); how.jr++; }
  else if (solo) { linesOf.set(id, [`op:${solo}`]); how.op = (how.op || 0) + 1; }
  if (c) colour.set(id, c);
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
// ── platforms OSM has none for (Osaka Metro's, and many more): the N02 station's stretch of track, drawn
// as a platform. A record is left out where a mapped platform runs along it (within 30 m, 25°, overlapping
// it) that is of its line or of no known line, or where one drawn before is (N02 has a station twice where
// two of its lines share it). Its line: N02's, else the line whose route runs along it, else the JR company
// or company of the station nearest. ──
const generated = []; // { id, pts }
const platformStations = new Map(); // platform id → (line → station), verified by a nearby N02 record
{
  const platGrid = new Map();
  for (const [id, b] of platBox) grid(platGrid, b.mid[0], b.mid[1], [id, b, axis(sums.get(id).pts)]);
  const covers = (r, b, pdir) => {
    if (pdir != null && r.dir != null && turn(pdir, r.dir) > 25) return false;
    if (polyDist(b.mid, r.pts) > 30 + b.wide) return false;
    const L = local(r.mid), u = [Math.cos(r.dir * Math.PI / 180), Math.sin(r.dir * Math.PI / 180)], [x, y] = L.to(b.mid);
    return Math.abs(x * u[0] + y * u[1]) <= r.len / 2 + b.half + 5;
  };
  const drawn = new Map(); // cell → { r, b }
  let skipped = 0;
  const records = [...n02].sort((a, b) => (b.line != null) - (a.line != null));
  for (const r of records) {
    if (r.pts.length < 2 || r.len < 20 || r.dir == null) continue;
    let match = null, best = Infinity;
    const claimed = (id) => platformStations.get(id)?.get(r.line);
    const register = (id) => {
      if (r.line == null || r.st == null) return;
      const entries = platformStations.get(id) || new Map();
      entries.set(r.line, r.st);
      platformStations.set(id, entries);
    };
    around(platGrid, r.mid, ([id, b, pdir]) => {
      if (claimed(id) != null && r.st != null && claimed(id) !== r.st) return;
      const assigned = linesOf.get(id) || [];
      const distance = polyDist(b.mid, r.pts);
      const sameLine = r.line != null && assigned.includes(r.line) && distance <= 150 && dist(r.mid, b.mid) <= 350;
      const unnamed = !assigned.length || assigned.every((l) => l === `jr:${r.company}` || l === `op:${r.company}`);
      if (!sameLine && !((r.line == null || unnamed) && covers(r, b, pdir))) return;
      const score = distance + (sameLine ? 0 : 180);
      if (score < best) { match = id; best = score; }
    });
    around(drawn, r.mid, ({ r: o, b, id }) => {
      if (match == null && (r.line == null || o.line === r.line && o.st === r.st) && covers(r, b, o.dir)) match = id;
    });
    if (match != null) {
      if (r.line != null && !linesOf.get(match)?.includes(r.line)) {
        linesOf.set(match, [r.line]);
        colour.set(match, lineColourFor(r.line) || STATION);
      }
      register(match); skipped++; continue;
    }
    const id = `n02/${r.k}`, dir = r.dir, b = box(r.pts, dir), pt = b.mid;
    const near = stationsNear(pt, 500), cand = [...new Set(near.flatMap((st) => st[5]))];
    let lines = r.line != null ? [r.line] : [];
    if (!lines.length) { const li = shapeLine(pt, dir, cand); if (li != null) lines = [li]; }
    if (!lines.length) {
      const st0 = r.st != null ? national.stations[r.st] : near[0], ops = (st0?.[6] || []).filter((o) => /^[a-z]/.test(o) && !/^company-/.test(o));
      const co = ops.includes(r.company) ? r.company : ops.find((o) => JR[o]);
      if (co) lines = [JR[co] ? `jr:${co}` : `op:${co}`];
    }
    const c = lines.length ? lineColourFor(lines[0]) || STATION : STATION;
    platCentre.set(id, pt); platBox.set(id, b);
    if (lines.length) linesOf.set(id, lines);
    colour.set(id, c);
    register(id);
    grid(drawn, r.mid[0], r.mid[1], { r, b, id });
    generated.push({ id, pts: r.pts });
    platformShapes.set(id, [{ type: 'Polygon', coordinates: [polyOf(r.pts, 5)] }]);
    if (PROBE && dist(pt, PROBE) < 400) console.log(id, 'drawn from N02 | lines', lines.map((l) => (typeof l === 'number' ? `${l}:${national.lines[l].n}` : l)).join(' + '), c);
  }
  console.log(`platforms drawn from N02 ${generated.length} (left out, mapped already ${skipped})`);
}

// ── the line its trains are known by ──
// N02 and OSM name some tracks by the line's legal name, the signs by the line people ride: 千駄ケ谷 stands on
// the 中央線 but only 中央・総武緩行線 trains stop (JB, not JC), せんげん台 is the スカイツリーライン's (TS, not
// 伊勢崎線's TI), 今宮戎 the 南海高野線's. For these pairs only, a platform given the first line at a station
// where that line does not stop takes the second, if it stops there and its route runs along the platform.
// (Not for every line: a station's list can lack one of its lines, 京成成田's 京成本線 or 要町's 副都心線.)
{
  const RIDDEN_AS = [
    ['伊勢崎線', '東武スカイツリーライン'], ['JR中央線', 'JR中央・総武緩行線'], ['JR根岸線', 'JR京浜東北線・根岸線'],
    ['JR武蔵野線', 'JR京浜東北線・根岸線'], ['JR南武線', 'JR南武線浜川崎支線'], ['JR成田線', 'JR成田線 我孫子支線'],
    ['JR阪和線', 'JR阪和線東羽衣支線'], ['東北新幹線', 'JR宇都宮線'], ['東北新幹線', 'JR埼京線'],
    ['南海本線', '南海電気鉄道高野線'], ['南海電気鉄道高野線', '南海電気鉄道汐見橋線'],
    ['京成本線', '京成電鉄 京成本線'], ['伊予鉄道城南線', '伊予鉄道城北線'],
  ];
  const shapeDist = (pt, li) => {
    let best = Infinity;
    around(shapeSegs, pt, ([a, b, l]) => { if (l === li) best = Math.min(best, segDist(pt, a, b)); });
    return best;
  };
  let changed = 0;
  for (const [id, lines] of linesOf) {
    const li = lines[0], pt = platCentre.get(id);
    if (typeof li !== 'number' || publishedPlatforms.has(id)) continue;
    const pairs = RIDDEN_AS.filter(([legal]) => national.lines[li].n === legal);
    const near = pairs.length ? stationsNear(pt, 250) : [];
    if (!near.length) continue;
    const reach = Math.max(120, dist(pt, [near[0][4], near[0][3]]) + 60);
    const serves = near.filter((st) => dist(pt, [st[4], st[3]]) <= reach).flatMap((st) => st[5]);
    if (serves.includes(li)) continue;
    const to = serves.find((i) => pairs.some(([, name]) => national.lines[i].n === name) && shapeDist(pt, i) <= 20);
    if (to == null) continue;
    linesOf.set(id, [to, ...lines.slice(1).filter((l) => l !== to)]);
    colour.set(id, lineColourFor(to) || STATION);
    const st = platformStations.get(id)?.get(li);
    if (st != null) platformStations.get(id).set(to, st);
    changed++;
    if (process.argv.includes('--list')) console.log(`  ${near[0][0]}: ${national.lines[li].n} -> ${national.lines[to].n}`);
  }
  console.log(`platforms given the line that stops there ${changed}`);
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
// Start at the center of the platform. Group shared platforms before placing
// badges so each label has a stable position when the map moves or zooms.
const badges = []; // { lng, lat, line, lc }
{
  // the station a badge names: the nearest with the line (or of the company) within 700 m, else the nearest
  const stationGridIdx = new Map();
  national.stations.forEach((st, i) => grid(stationGridIdx, st[4], st[3], i));
  const stationFor = (line, at) => {
    const near = []; around(stationGridIdx, at, (i) => { const d = dist(at, [national.stations[i][4], national.stations[i][3]]); if (d <= 700) near.push([d, i]); });
    near.sort((a, b) => a[0] - b[0]);
    const co = typeof line === 'number' ? null : String(line).split(':')[1];
    const hit = near.find(([, i]) => (co ? national.stations[i][6]?.includes(co) : national.stations[i][5].includes(line)));
    const nearbyStation = national.stations[(hit || near[0])?.[1]]?.[0];
    let record = null, distance = 550;
    around(n02Grid, at, (r) => {
      if (r.line !== line || r.st == null || national.stations[r.st][0] !== nearbyStation) return;
      const d = dist(at, r.mid);
      if (d < distance) { record = r.st; distance = d; }
    });
    if (record != null) return record;
    return (hit || near[0])?.[1] ?? null;
  };
  // Keep different lines even when their symbols and colours match. Branches may share both.
  const byLine = new Map();
  for (const [id, lines] of linesOf) for (const line of lines) {
    const st = platformStations.get(id)?.get(line) ?? stationFor(line, platCentre.get(id));
    const key = `${line}@${st ?? ''}`;
    (byLine.get(key) || byLine.set(key, { line, st, ids: [] }).get(key)).ids.push(id);
  }
  const groups = [];
  for (const { line, st, ids } of byLine.values()) {
    const left = new Set(ids);
    while (left.size) {
      const seed = left.keys().next().value, group = [seed]; left.delete(seed);
      for (let k = 0; k < group.length; k++) for (const o of [...left.keys()]) if (dist(platCentre.get(group[k]), platCentre.get(o)) <= 350) { group.push(o); left.delete(o); }
      groups.push({ line, st, group, own: group.filter((id) => linesOf.get(id)[0] === line).length });
    }
  }
  // (the line a platform is coloured for keeps its middle before a second line on it; a company's badge last)
  const company = (l) => /^(jr|op):/.test(String(l));
  groups.sort((a, b) => (company(a.line) - company(b.line)) || b.own - a.own || b.group.length - a.group.length);
  for (const { line, st, group, own } of groups) {
    const choices = group.map((id) => ({ id, box: platBox.get(id) }));
    const mid = choices.reduce(([x, y], p) => [x + p.box.mid[0] / choices.length, y + p.box.mid[1] / choices.length], [0, 0]);
    const primary = (p) => linesOf.get(p.id)[0] === line;
    const estimated = (p) => p.id.startsWith('n02/');
    choices.sort((a, b) => (primary(b) - primary(a)) || (estimated(a) - estimated(b)) || dist(a.box.mid, mid) - dist(b.box.mid, mid));
    const { id, box: b } = choices[0];
    const shapes = platformShapes.get(id) || [];
    const home = platformLabelCenter(b, shapes);
    if (!home) continue;
    const lc = lineColourFor(line);
    badges.push({ lng: home[0], lat: home[1], platform: id, line: String(line), lc: lc || colour.get(id) || STATION, st,
      priority: company(line) ? 2 : own ? 0 : 1 });
  }
}
const byPlatform = new Map();
for (const b of badges) {
  const key = `${b.platform}|${b.st ?? ''}`;
  (byPlatform.get(key) || byPlatform.set(key, []).get(key)).push(b);
}
const fixedBadges = [], badgeFootprints = new Map();
const badgePriority = (members) => members[0].priority * 2 + (members.length > 1 ? 0 : 1);
const platformBadges = [...byPlatform.values()].sort((a, b) => badgePriority(a) - badgePriority(b));
for (const members of platformBadges) {
  const first = members[0], home = [first.lng, first.lat];
  const box = platBox.get(first.platform), shapes = platformShapes.get(first.platform);
  const keys = members.map((b) => `jrm-sd-l:${b.line}|${b.lc}|${b.st ?? ''}`);
  const badge = members.length > 1 ? `jrm-sd-g:${JSON.stringify(keys)}` : keys[0];
  const station = national.stations[first.st];
  const name = station && (station[1] || N.ko(station[0], {}) || (station[2] && N.romajiKo(station[2])) || station[0]);
  const nameWidth = [...(name || '')].length * 14 + 24;
  const marks = new Set(members.map(({ line }) => {
    if (line.startsWith('sk:')) return line.split(':').slice(0, 2).join(':');
    const L = national.lines[line];
    return L?.n === '東北新幹線' ? 'sk:jre' : line;
  })).size;
  const w = Math.max(nameWidth, members.length > 1 ? Math.min(4, marks) * 32 + 8 : 36);
  const h = members.length > 1 ? Math.ceil(marks / 4) * 32 + 25 : 51;
  const metresPerPixel = 78271.517 * Math.cos(home[1] * Math.PI / 180) / 2 ** 17.2;
  const clashes = (point) => {
    const L = local(point);
    let hit = false;
    around(badgeFootprints, point, (other) => {
      const [x, y] = L.to(other.point);
      if (Math.abs(x) < ((w + other.w) * 0.48 + 4) * metresPerPixel &&
          Math.abs(y) < ((h + other.h) * 0.48 + 4) * metresPerPixel) hit = true;
    });
    return hit;
  };
  let point = home;
  if (clashes(home)) {
    const L = local(home);
    for (const offset of [2, 4, 6]) {
      const nearby = [box.u, box.v, [(box.u[0] + box.v[0]) * Math.SQRT1_2, (box.u[1] + box.v[1]) * Math.SQRT1_2],
        [(box.u[0] - box.v[0]) * Math.SQRT1_2, (box.u[1] - box.v[1]) * Math.SQRT1_2]]
        .flatMap(([x, y]) => [L.from(x * offset, y * offset), L.from(-x * offset, -y * offset)]);
      point = nearby.find((p) => shapes.some((g) => onShape(p, g)) && !clashes(p)) || home;
      if (point !== home) break;
    }
  }
  grid(badgeFootprints, point[0], point[1], { point, w, h });
  fixedBadges.push({ ...first, lng: point[0], lat: point[1], badge, priority: badgePriority(members), lines: members.map((b) => b.line).join('|') });
}
if (PROBE) {
  for (const b of fixedBadges) if (dist([b.lng, b.lat], PROBE) < 400) console.log('badge', b.lines, b.lng.toFixed(5), b.lat.toFixed(5), b.lc, b.st != null ? national.stations[b.st][0] : '-');
  process.exit(0);
}
// A detail view fits the station's visible marks. The same station can have multiple
// OSM points for its different operators; share the bounds when those points are close.
const viewBounds = new Map();
const badgeGrid = new Map();
for (const b of fixedBadges) if (b.st != null) grid(badgeGrid, b.lng, b.lat, b);
national.stations.forEach((st, i) => {
  const center = [st[4], st[3]], nearby = [];
  around(badgeGrid, center, (b) => {
    const point = [b.lng, b.lat];
    if ((b.st === i || national.stations[b.st][0] === st[0]) && dist(center, point) <= 550) nearby.push(point);
  });
  if (!nearby.some((pt) => dist(pt, center) > 28)) return;
  const lngs = nearby.map((p) => p[0]), lats = nearby.map((p) => p[1]);
  viewBounds.set(i, [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)]
    .map((x) => Math.round(x * 1e5) / 1e5));
});
const plats = new Map();
for (const [id, pt] of platCentre) {
  const lc = colour.get(id);
  if (lc) grid(plats, pt[0], pt[1], [pt, lc]);
}
for (const [id, s] of sums) {
  if (s.kind === 'platform' || !s.n) continue;
  const pt = centre(s);
  let c = null, d = 250;
  around(plats, pt, ([q, col]) => { const x = dist(pt, q); if (x < d) { d = x; c = col; } });
  c ||= nearTrack(pt, 120, true)?.color;
  if (c) colour.set(id, c);
}

// what is added to the tiles (the badges, the platforms drawn from N02), in every z14 tile it touches, with
// its points as fractions of that tile (outside it for a line running on into the next)
const tileXY = ([lng, lat]) => { const n = 2 ** 14, s = Math.sin(lat * Math.PI / 180); return [(lng + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; };
// a polyline → a flat-ended polygon `hw` metres to each side (matching OSM's ~10 m platform areas)
function polyOf(pts, hw = 5) {
  const L = local(pts[0]), m = pts.map(L.to);
  const clean = [m[0]];
  for (let i = 1; i < m.length; i++) if (Math.hypot(m[i][0] - clean[clean.length - 1][0], m[i][1] - clean[clean.length - 1][1]) > 0.5) clean.push(m[i]);
  if (clean.length < 2) return pts;
  const left = [], right = [];
  for (let i = 0; i < clean.length; i++) {
    const a = clean[Math.max(0, i - 1)], b = clean[Math.min(clean.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len * hw, ny = dx / len * hw;
    left.push(L.from(clean[i][0] + nx, clean[i][1] + ny));
    right.push(L.from(clean[i][0] - nx, clean[i][1] - ny));
  }
  return [...left, ...right.reverse(), left[0]];
}
const extrasIn = new Map(); // tile key → [{ type, properties, points }]
function addExtra(type, properties, coords) {
  let pts = coords.map(tileXY);
  if (type === 3) {
    let area = 0;
    for (let k = 0; k + 1 < pts.length; k++) area += pts[k][0] * pts[k + 1][1] - pts[k + 1][0] * pts[k][1];
    if (area < 0) pts = pts.slice().reverse();
  }
  const xs = pts.map((q) => Math.floor(q[0])), ys = pts.map((q) => Math.floor(q[1]));
  for (let x = Math.min(...xs); x <= Math.max(...xs); x++) for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
    const key = `14/${x}/${y}`;
    (extrasIn.get(key) || extrasIn.set(key, []).get(key)).push({ type, properties, points: pts.map(([px, py]) => [px - x, py - y]) });
  }
}
for (const b of fixedBadges) addExtra(1, { kind: 'line', line: b.line, lines: b.lines, badge: b.badge, platform: b.platform, priority: b.priority,
  ...(b.lc ? { lc: b.lc } : {}), ...(b.st != null ? { st: b.st } : {}) }, [[b.lng, b.lat]]);
const platformMeta = (id) => {
  const lines = linesOf.get(id) || [];
  const st = platformStations.get(id)?.get(lines[0]);
  return { ...(lines.length ? { lines: lines.join('|') } : {}), ...(st != null ? { st } : {}) };
};
for (const g of generated) addExtra(3, { kind: 'platform', lc: colour.get(g.id) || STATION, n02: true, ...platformMeta(g.id) }, polyOf(g.pts, 5));
// tiles that had nothing (a station's far end past the detail data's 600 m)
{
  const have = new Set(groups.flatMap((g) => g.tiles.map((t) => t.key))), byKey = new Map(groups.map((g) => [g.key, g]));
  for (const key of extrasIn.keys()) {
    if (have.has(key)) continue;
    const [, x, y] = key.split('/').map(Number), gk = `${Math.floor(x / manifest.groupSize)}/${Math.floor(y / manifest.groupSize)}`;
    let g = byKey.get(gk);
    if (!g) { g = { key: gk, file: null, header: {}, tiles: [] }; byKey.set(gk, g); groups.push(g); }
    g.tiles.push({ key, z: 14, x, y, vt: { layers: {} } });
  }
}

// ── write the tiles back with `lc`, and the line badges (kind "line": `line` = the app's line index, or
// "jr:<company>"; earlier badges are dropped first) ──
let changedGroups = 0, coloured = 0, badgeCount = 0;
for (const g of groups) {
  const parts = [], tilesIndex = {};
  let off = 0, changed = false;
  for (const t of g.tiles) {
    const layers = {};
    const entries = Object.entries(t.vt.layers);
    if (!t.vt.layers.detail && extrasIn.has(t.key)) entries.push(['detail', { version: 2, extent: manifest.extent || 16384, length: 0 }]);
    for (const [name, layer] of entries) {
      const keep = [];
      for (let i = 0; i < layer.length; i++) {
        const fp = layer.feature(i).properties;
        if (name === 'detail' && (fp.kind === 'line' || fp.n02 || (fp.kind === 'entrance' && dupes.has(fp.osm)))) changed = true; else keep.push(i);
      }
      const extra = name === 'detail' ? extrasIn.get(t.key) || [] : [];
      if (extra.length) { changed = true; badgeCount += extra.filter((x) => x.type === 1).length; }
      layers[name] = {
        version: layer.version, name, extent: layer.extent, length: keep.length + extra.length,
        feature(i) {
          if (i >= keep.length) {
            const { type, properties, points } = extra[i - keep.length], e = layer.extent;
            return { type, properties, loadGeometry: () => [points.map(([x, y]) => ({ x: Math.round(x * e), y: Math.round(y * e) }))] };
          }
          // (an lc of an earlier run goes unless found again)
          const f = layer.feature(keep[i]), lc = name === 'detail' ? colour.get(f.properties.osm) : null;
          const { lc: was, ...props } = f.properties;
          if ((lc || null) !== (was || null)) changed = true;
          if (lc) { coloured++; props.lc = lc; }
          if (name === 'detail' && props.kind === 'platform') {
            const meta = platformMeta(props.osm);
            for (const key of ['lines', 'st']) {
              if (props[key] !== meta[key]) changed = true;
              delete props[key];
            }
            Object.assign(props, meta);
          }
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
  const file = path.join(dir, name);
  if (!fs.existsSync(file) || !fs.readFileSync(file).equals(gz)) replaceFile(file, gz);
  manifest.groups[g.key] = { url: name, bytes: gz.length };
  changedGroups++;
}
manifest.colours = { built: new Date().toISOString().slice(0, 10), features: colour.size };
manifest.stationViews = Object.fromEntries(viewBounds);
replaceFile(manifestFile, JSON.stringify(manifest));
const total = Object.values(manifest.groups).reduce((n, g) => n + g.bytes, 0);
console.log(`lines by symbol ${how.ref}, by name ${how.name}, by N02 ${how.n02}, by colour ${how.colour}, shinkansen ${how.shinkansen}, by shape ${how.shape}, second side ${how.edge}, track colour only ${how.track}, JR company ${how.jr}, other company ${how.op || 0}`);
console.log(`line badges ${badgeCount} (lines found for ${linesOf.size} platforms, two lines ${[...linesOf.values()].filter((v) => v.length > 1).length}); platforms coloured ${[...colour.keys()].filter((id) => sums.get(id)?.kind === 'platform').length} / ${[...sums.values()].filter((s) => s.kind === 'platform').length}, other ${[...colour.keys()].filter((id) => sums.get(id)?.kind !== 'platform').length}; feature pieces with lc ${coloured}; groups rewritten ${changedGroups} / ${groups.length}; ${Math.round(total / 1048576 * 10) / 10} MB`);
