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
for (const g of groups) for (const t of g.tiles) {
  const layer = t.vt.layers.detail;
  if (!layer) continue;
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i), p = f.properties;
    if (p.kind === 'line') continue; // a badge of an earlier run
    const geo = f.toGeoJSON(t.x, t.y, t.z).geometry;
    if (p.kind === 'track') {
      const props = { ref: String(p.ref || ''), label: String(p.label || ''), color: p.color && p.color !== DEFAULT ? p.color : null };
      for (const l of lines(geo)) for (let k = 0; k + 1 < l.length; k++) grid(tracks, l[k][0], l[k][1], [l[k], l[k + 1], props, bearing(l[k], l[k + 1])]);
    } else if (/^(platform|corridor|stairs|escalator|elevator|area)$/.test(p.kind) && p.osm) {
      const s = sums.get(p.osm) || sums.set(p.osm, { kind: p.kind, sx: 0, sy: 0, n: 0, line: geo.type === 'LineString', pts: [] }).get(p.osm);
      for (const [x, y] of flat(geo)) { s.sx += x; s.sy += y; s.n++; if (s.kind === 'platform') s.pts.push([x, y]); }
    }
  }
}
const centre = (s) => [s.sx / s.n, s.sy / s.n];
// the nearest track within max metres (only one with a colour if asked; only one along `dir` if given)
const nearTrack = (pt, max, coloured = false, dir = null) => {
  let c = null, d = max;
  around(tracks, pt, ([a, b, props, br]) => {
    if (coloured && !props.color) return;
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

// ── each platform's line and colour ──
// The track beside it says which line it is: by its symbol ("JY" = the line of that ref), else by its
// name, else by its colour, among the lines of the stations within 500 m. A line found gives the line's
// official colour (the timetable feeds', as on the route cards), so the shape matches the badge. No line:
// the track's own colour; no coloured track: the colour of the JR company of a JR station within 400 m.
const colour = new Map(); // osm id → colour
const lineOf = new Map(); // platform osm id → its line: the app's line index, or 'jr:<company>'
const plats = new Map();  // cell → [centre, colour]
const platCentre = new Map();
const how = { ref: 0, name: 0, colour: 0, track: 0, jr: 0 };
for (const [id, s] of sums) {
  if (s.kind !== 'platform' || !s.n) continue;
  const pt = onPlatform(s);
  platCentre.set(id, pt);
  const near = stationsNear(pt, 500), cand = [...new Set(near.flatMap((st) => st[5]))];
  // the track beside it (one running along it: not a line crossing under it), and the nearest coloured
  // one along it if that one has none
  const dir = axis(s.pts), tr = nearTrack(pt, 40, false, dir);
  const ctr = tr?.color ? tr : nearTrack(pt, 40, true, dir);
  let li = null;
  if (tr && /^[A-Z][A-Za-z]{0,2}$/.test(tr.ref)) {
    // (several lines share a symbol: 中央線 and 青梅線 are both JC; the one the track is named for, else the
    // one with the most stations)
    const same = cand.filter((i) => lineRef(i) === tr.ref), k = nameKey(tr.label);
    li = same.find((i) => k && lineKeys[i] === k) ?? same.sort((a, b) => stationCount[b] - stationCount[a])[0] ?? null;
    if (li != null) how.ref++;
  }
  if (li == null && tr) { const k = nameKey(tr.label); if (k) { li = cand.find((i) => lineKeys[i] === k) ?? null; if (li != null) how.name++; } }
  if (li == null && ctr) {
    let bd = 60;
    for (const i of cand) { const d = hexDist(lineColour(i), ctr.color); if (d < bd) { bd = d; li = i; } }
    if (li != null) how.colour++;
  }
  const jr = near.find((st) => dist(pt, [st[4], st[3]]) <= 400 && (st[6] || []).some((o) => JR[o]));
  const co = jr && jr[6].find((o) => JR[o]);
  let c = null;
  if (li != null) { c = lineColour(li) || ctr?.color || (co && JR[co]) || STATION; lineOf.set(id, li); }
  else if (ctr) { c = ctr.color; how.track++; }
  else if (co) { c = JR[co]; lineOf.set(id, `jr:${co}`); how.jr++; }
  if (c) { colour.set(id, c); grid(plats, pt[0], pt[1], [pt, c]); }
  if (PROBE && dist(pt, PROBE) < 400) console.log(id, pt.map((v) => v.toFixed(5)).join(','), '| track', tr && `${tr.ref}/${tr.label}/${tr.color}`, nameKey(tr?.label),
    '| coloured', ctr && `${ctr.ref}/${ctr.label}/${ctr.color}`, '| line', li != null ? `${li} ${national.lines[li].n} ${lineRef(li)}` : lineOf.get(id), c);
}
if (PROBE) console.log('candidates', [...new Set(stationsNear(PROBE, 500).flatMap((st) => st[5]))].map((i) => `${i}:${national.lines[i].n}:${lineRef(i)}:${lineKeys[i]}`).join('  '));
// one badge per line per station: platforms of the same line within 350 m of each other, in the middle of
// those platforms' rectangle (the platforms only: no exits, passages or tracks). A badge that would overlap
// one placed before it (at z16.8, where both show) moves along its platforms just far enough not to; where
// they are too short for that (two lines on one island), far enough not to from z17.5, else z18.2 (below
// that the map shows one of the two).
const badges = []; // { lng, lat, line, lc }
{
  const local = (c) => { const k = Math.cos(c[1] * Math.PI / 180); return { to: (p) => [(p[0] - c[0]) * M * k, (p[1] - c[1]) * M], from: (x, y) => [c[0] + x / (M * k), c[1] + y / M] }; };
  // a rectangle round points, along `dir` (degrees): its middle, its axes, half its length and width
  function box(pts, dir) {
    const c = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length], L = local(c);
    const u = [Math.cos(dir * Math.PI / 180), Math.sin(dir * Math.PI / 180)], v = [-u[1], u[0]];
    let lu = Infinity, hu = -Infinity, lv = Infinity, hv = -Infinity;
    for (const p of pts) { const [x, y] = L.to(p), a = x * u[0] + y * u[1], b = x * v[0] + y * v[1]; lu = Math.min(lu, a); hu = Math.max(hu, a); lv = Math.min(lv, b); hv = Math.max(hv, b); }
    const mu = (lu + hu) / 2, mv = (lv + hv) / 2;
    return { mid: L.from(mu * u[0] + mv * v[0], mu * u[1] + mv * v[1]), u, v, half: (hu - lu) / 2, wide: (hv - lv) / 2 };
  }
  const along = (b, q) => { const [x, y] = local(b.mid).to(q); return [x * b.u[0] + y * b.u[1], x * b.v[0] + y * b.v[1]]; };
  // the badge's box on screen (icon size ~0.9 at z16.8): the disc's middle on the point, the name under it
  const LEVELS = [[16.8, 0.9], [17.5, 0.95], [18.2, 1.02]], UP = 16, DOWN = 35;
  const nameWidth = (line) => {
    const n = String(line).startsWith('jr:') ? 3 : (lineKeys[line] ? [...lineKeys[line]].length + 1 : 5);
    return Math.max(26, n * 13.5 + 8);
  };
  const placed = new Map(); // cell → { pt, w }
  const clash = (q, w, [Z, SCALE] = LEVELS[0]) => {
    let hit = false;
    const mpp = 156543.034 * Math.cos(q[1] * Math.PI / 180) / 2 ** Z;
    around(placed, q, (o) => {
      if (hit) return;
      const [x, y] = local(q).to(o.pt), dx = x / mpp, dy = -y / mpp;
      if (Math.abs(dx) < (w + o.w) / 2 * SCALE + 4 && Math.abs(dy) < (UP + DOWN) * SCALE + 4) hit = true;
    });
    return hit;
  };
  // (lines of the same symbol in a station are one badge: the data has JR常磐線 and 常磐快速線, both JJ, in
  // two greens)
  const byLine = new Map();
  for (const [id, line] of lineOf) {
    const key = typeof line === 'number' && lineRef(line) ? `ref:${lineRef(line)}` : line;
    (byLine.get(key) || byLine.set(key, []).get(key)).push(id);
  }
  const groups = [];
  for (const ids of byLine.values()) {
    const left = new Set(ids);
    while (left.size) {
      const seed = left.values().next().value, group = [seed]; left.delete(seed);
      for (let k = 0; k < group.length; k++) for (const o of [...left]) if (dist(platCentre.get(group[k]), platCentre.get(o)) <= 350) { group.push(o); left.delete(o); }
      // the badge says the line most of them are
      const count = new Map(); for (const id of group) count.set(lineOf.get(id), (count.get(lineOf.get(id)) || 0) + 1);
      groups.push({ line: [...count].sort((a, b) => b[1] - a[1])[0][0], group });
    }
  }
  // (the lines with most platforms keep their middle; a JR company's badge gives way)
  groups.sort((a, b) => (String(a.line).startsWith('jr:') - String(b.line).startsWith('jr:')) || b.group.length - a.group.length);
  let moved = 0, stuck = 0;
  for (const { line, group } of groups) {
    const plats = group.map((id) => { const s = sums.get(id); return { id, pts: s.pts, dir: axis(s.pts) }; });
    const main = plats.reduce((a, b) => (b.pts.length > a.pts.length ? b : a));
    const dir = axis(plats.flatMap((p) => p.pts)) ?? main.dir ?? 0;
    const each = plats.map((p) => ({ ...p, b: box(p.pts, p.dir ?? dir) }));
    const all = box(plats.flatMap((p) => p.pts), dir);
    // on one of its platforms along their length (a gap between two sets of platforms is not)
    const onPlatform = (q, slack) => each.some(({ b }) => { const [a, c] = along(b, q); return Math.abs(a) <= b.half - slack && Math.abs(c) <= b.wide + slack + 3; });
    // the middle of all its platforms where that is one block (side by side, not 60 m apart across), else
    // the middle of the platform nearest that
    let mid = all.mid;
    if (all.wide > 30 || !each.some(({ b }) => Math.abs(along(b, mid)[0]) <= b.half)) {
      mid = each.reduce((a, b) => (dist(b.b.mid, all.mid) < dist(a.b.mid, all.mid) ? b : a)).b.mid;
    }
    const w = nameWidth(line);
    let at = mid;
    if (clash(mid, w)) {
      // along the platforms, 4 m at a time, either way, nearest first
      const L = local(mid), u = all.u;
      at = null;
      for (const level of LEVELS) {
        for (let t = 4; t <= all.half + 40 && !at; t += 4) {
          for (const sgn of [1, -1]) {
            const q = L.from(sgn * t * u[0], sgn * t * u[1]);
            if (onPlatform(q, 4) && !clash(q, w, level)) { at = q; break; }
          }
        }
        if (at) break;
      }
      if (at) moved++; else { at = mid; stuck++; }
      if (PROBE && dist(mid, PROBE) < 400) console.log('nudge', line, at === mid ? 'stuck' : 'moved', `half ${all.half.toFixed(0)} wide ${all.wide.toFixed(0)} platforms ${group.length}`);
    }
    grid(placed, at[0], at[1], { pt: at, w });
    const near = each.reduce((a, b) => (dist(b.b.mid, at) < dist(a.b.mid, at) ? b : a));
    badges.push({ lng: at[0], lat: at[1], line: String(line), lc: colour.get(near.id) || colour.get(group[0]) });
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
      for (let i = 0; i < layer.length; i++) { if (name === 'detail' && layer.feature(i).properties.kind === 'line') changed = true; else keep.push(i); }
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
console.log(`lines by symbol ${how.ref}, by name ${how.name}, by colour ${how.colour}, track colour only ${how.track}, JR company ${how.jr}`);
console.log(`line badges ${badgeCount} (lines found for ${lineOf.size} platforms, JR by company ${[...lineOf.values()].filter((v) => String(v).startsWith("jr:")).length}); platforms coloured ${[...colour.keys()].filter((id) => sums.get(id)?.kind === 'platform').length} / ${[...sums.values()].filter((s) => s.kind === 'platform').length}, other ${[...colour.keys()].filter((id) => sums.get(id)?.kind !== 'platform').length}; feature pieces with lc ${coloured}; groups rewritten ${changedGroups} / ${groups.length}; ${Math.round(total / 1048576 * 10) / 10} MB`);
