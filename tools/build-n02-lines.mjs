// Adds the railway lines the OSM-built line list lacks (京阪本線, 京阪中之島線 …) from MLIT's N02 railway
// data, to data/stations-national.json (appended to `lines`, their indices added to the stations' st[5])
// and data/line-shapes.json (the line's track and station order, as build-line-shapes.mjs makes them).
//
//   node tools/build-n02-lines.mjs <N02-25_Station.geojson> <N02-25_RailroadSection.geojson> [--dry]
//
// (N02: https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html, the UTF-8 GeoJSON in the zip)
//
// Which: lines of companies other than JR (N02_002 3–5: public, private, third sector) where a station of
// the line has no line of that company in the data (京橋 has JR's and Osaka Metro's, not 京阪's). JR's are
// left out: N02 names them by law (東北線) where the data and the timetables say 京浜東北線 / 宇都宮線.
// A line already in the data under another name is found by its name and stations (Osaka Metro's
// "1号線(御堂筋線)" is the data's "Osaka Metro御堂筋線") and only fills in the stations it lacks.
// Run again after either file changes: lines it added before (src "n02") are taken out first.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const [stationFile, sectionFile] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const DRY = process.argv.includes('--dry');
const root = process.cwd();
const nationalPath = path.join(root, 'data/stations-national.json'), shapesPath = path.join(root, 'data/line-shapes.json');
const national = JSON.parse(fs.readFileSync(nationalPath, 'utf8'));
const shapesFile = JSON.parse(fs.readFileSync(shapesPath, 'utf8'));
const n02Stations = JSON.parse(fs.readFileSync(stationFile, 'utf8')).features;
const n02Sections = JSON.parse(fs.readFileSync(sectionFile, 'utf8')).features;
const codes = JSON.parse(fs.readFileSync(path.join(root, 'data/station-codes.json'), 'utf8'));

// names.js and operators.js as the app has them
const ctx = { console }; ctx.window = ctx; ctx.self = ctx; vm.createContext(ctx);
for (const f of ['names.js', 'operator-catalog.js', 'operators.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx);
const N = ctx.JRMNames, O = ctx.JRMOperators;

// ── take out what an earlier run added ──
const keep = national.lines.findIndex((L) => L.src === 'n02');
if (keep >= 0) {
  national.lines.length = keep;
  for (const st of national.stations) st[5] = st[5].filter((i) => i < keep);
  for (const k of Object.keys(shapesFile.lines)) if (Number(k) >= keep) delete shapesFile.lines[k];
}
const base = national.lines.length;

const M = 111320;
const dist = (a, b) => { const k = Math.cos(a[1] * Math.PI / 180); return Math.hypot((a[0] - b[0]) * M * k, (a[1] - b[1]) * M); };
// (N02 names a city's transport bureau by the city: 東京都 = 東京都交通局, 横浜市 = 横浜市交通局)
const opId = (name) => {
  const t = String(name).normalize('NFKC');
  return O.identify(t, { knownOnly: true })[0]?.id || (/[都市]$/.test(t) && O.identify(`${t}交通局`, { knownOnly: true })[0]?.id) || `?${t}`;
};
const norm = (s) => String(s || '').normalize('NFKC').replace(/駅$/, '').replace(/[\s・·]/g, '').replace(/ヶ/g, 'ケ');
// a line name's own part: "1号線(御堂筋線)" → 御堂筋線, "京阪本線" / "Osaka Metro中央線" with the company
// words off → 本線 / 中央線 (compared with the company known)
const lineCore = (s) => {
  let t = String(s || '').normalize('NFKC');
  const br = /\(([^)]+)\)/.exec(t);
  if (br && /号線/.test(t)) t = br[1];
  t = t.replace(/^\d+号線(?=.)/, ''); // "10号線新宿線" → 新宿線
  return t.replace(/\s*\(.*$/, '').replace(/^(Osaka Metro|Osaka Metor|大阪メトロ|大阪市営地下鉄|京阪電気鉄道|京阪電鉄|京阪|阪急電鉄|阪急|阪神電気鉄道|阪神|南海電気鉄道|南海|近畿日本鉄道|近鉄|名古屋鉄道|名鉄|東京地下鉄|東京メトロ|都営地下鉄|都営|東急電鉄|東急|京王電鉄|京王|小田急電鉄|小田急|西武鉄道|西武|東武鉄道|東武|京成電鉄|京成|京浜急行電鉄|京急|相模鉄道|相鉄)\s*/, '')
    .replace(/[\s・·]/g, '').replace(/(本線|線)$/, (m) => (m === '本線' ? '本線' : '')) || t;
};

// the data's stations by grid, the stations' operator ids
const CELL = 0.01, grid = new Map();
const cell = (lng, lat) => `${Math.floor(lng / CELL)},${Math.floor(lat / CELL)}`;
national.stations.forEach((st, i) => { const k = cell(st[4], st[3]); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
const near = (pt, max) => {
  const out = [], cx = Math.floor(pt[0] / CELL), cy = Math.floor(pt[1] / CELL);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of grid.get(`${cx + i},${cy + j}`) || []) {
    const st = national.stations[s], d = dist(pt, [st[4], st[3]]);
    if (d <= max) out.push([d, s]);
  }
  return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
};
const lineOp = national.lines.map((L) => opId(L.op));
// a data line's name to compare, its company's name off ("三岐鉄道三岐線" → 三岐線, "阪堺電気軌道阪堺線" → 阪堺線)
const dataCore = (li) => { const L = national.lines[li], co = String(L.op || '').normalize('NFKC').replace(/株式会社/g, ''); const n = String(L.n).normalize('NFKC'); return lineCore(co && n.startsWith(co) && n.length > co.length ? n.slice(co.length) : n); };
const stationsOfLine = national.lines.map(() => []);
national.stations.forEach((st, i) => { for (const li of st[5]) stationsOfLine[li]?.push(i); });

// ── N02's lines (company + name) with their stations ──
const mid = (coords) => { let best = coords[0], total = 0; const seg = []; for (let i = 1; i < coords.length; i++) { const d = dist(coords[i - 1], coords[i]); seg.push(d); total += d; } let acc = 0; for (let i = 1; i < coords.length; i++) { if (acc + seg[i - 1] >= total / 2) { const t = (total / 2 - acc) / (seg[i - 1] || 1); return [coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t, coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t]; } acc += seg[i - 1]; } return best; };
const byLine = new Map(); // "company|line" → { company, name, kind, stations: [{ name, pt, coords }] }
for (const f of n02Stations) {
  const p = f.properties;
  if (!['3', '4', '5'].includes(p.N02_002)) continue;
  if (!f.geometry?.coordinates?.length) continue;
  const key = `${p.N02_004}|${p.N02_003}`;
  const L = byLine.get(key) || byLine.set(key, { company: p.N02_004, name: p.N02_003, stations: [], byName: new Map() }).get(key);
  // (a station is often several records: one per platform part, or a group code) → one per name
  const nm = norm(p.N02_005), pt = mid(f.geometry.coordinates);
  const was = L.byName.get(nm);
  if (was && dist(was.pt, pt) < 600) continue;
  const s = { name: p.N02_005, pt };
  L.byName.set(nm, s); L.stations.push(s);
}

// each N02 station's station in the data: same name within 500 m, else the nearest of the company within 150 m
function stationOf(s, company) {
  const cand = near(s.pt, 500);
  const byName = cand.find((i) => norm(national.stations[i][0]) === norm(s.name));
  if (byName != null) return byName;
  return cand.find((i) => dist(s.pt, [national.stations[i][4], national.stations[i][3]]) <= 150 && (national.stations[i][6] || []).includes(company)) ?? null;
}

// a line's symbol: the letters most of its stations' numbers start with, not another line's there
const codeGrid = new Map();
for (const c of codes.s || codes.stations || codes) { const [lat, lng, str] = c; const k = cell(lng, lat); (codeGrid.get(k) || codeGrid.set(k, []).get(k)).push([lng, lat, String(str)]); }
const codesNear = (pt) => { const out = [], cx = Math.floor(pt[0] / CELL), cy = Math.floor(pt[1] / CELL); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of codeGrid.get(`${cx + i},${cy + j}`) || []) if (dist(pt, c) <= 250) out.push(...c[2].split(/\s+/)); return out; };

const added = [], filled = [];
const lineIndex = new Map(); // "company|line" → the data's line index (known, matched or added)
const taken = new Set(national.lines.map((L) => L.n));
for (const L of byLine.values()) {
  const company = opId(L.company), core = lineCore(L.name);
  const sts = L.stations.map((s) => ({ ...s, st: stationOf(s, company) }));
  // the data's line of this company and name, if there is one (any of its stations has it)
  const known = new Map();
  for (const s of sts) if (s.st != null) for (const li of national.stations[s.st][5]) if (li < base && lineOp[li] === company && dataCore(li) === core) known.set(li, (known.get(li) || 0) + 1);
  // (or by its stations: a line of the company whose every station is one of this line's, the data's
  // "つくばエクスプレス線" with only 北千住 for N02's "常磐新線")
  if (!known.size) {
    const mine = new Set(sts.map((s) => s.st).filter((x) => x != null));
    const cands = new Set(); for (const s of mine) for (const li of national.stations[s][5]) if (li < base && lineOp[li] === company) cands.add(li);
    // (not one another N02 line of the company is named for: the data's 交野線 is N02's 交野線, not 京阪本線)
    const named = new Set([...byLine.values()].filter((o) => o !== L && opId(o.company) === company).map((o) => lineCore(o.name)));
    const whole = [...cands].filter((li) => !named.has(dataCore(li)) && stationsOfLine[li].every((s) => mine.has(s)));
    if (whole.length === 1) known.set(whole[0], 1);
  }
  // stations of this line with no line of the company in the data
  const lacking = sts.filter((s) => s.st != null && !national.stations[s.st][5].some((li) => lineOp[li] === company));
  if (known.size) lineIndex.set(`${L.company}|${L.name}`, [...known].sort((a, b) => b[1] - a[1])[0][0]);
  if (!lacking.length) continue;
  if (known.size) {
    const li = [...known].sort((a, b) => b[1] - a[1])[0][0];
    for (const s of lacking) if (!national.stations[s.st][5].includes(li)) national.stations[s.st][5].push(li);
    filled.push(`${national.lines[li].n} +${lacking.length}`);
    continue;
  }
  // a new line: named as the data names its company's lines ("京阪" + "中之島線")
  const short = O.identify(L.company, { knownOnly: true })[0]?.short || '';
  const own = /号線\(/.test(L.name) ? /\(([^)]+)\)/.exec(L.name)[1] : L.name;
  let n = short && !own.startsWith(short) && !/^[A-Za-z]/.test(short) ? `${short}${own}` : own;
  // (a name another company's line has, 山陽電気鉄道's "山陽本線" = JR's: the company's name in full)
  if (taken.has(n) || /^(本線|線)$/.test(own)) n = `${L.company.replace(/株式会社|一般社団法人/g, '').replace(/電気鉄道$/, '電鉄')}${own}`;
  taken.add(n);
  // its symbol from the station numbers
  const prefixes = new Map();
  for (const s of sts) for (const c of new Set(codesNear(s.pt).map((x) => /^([A-Z]{1,3})[-‐]?\d/.exec(x)?.[1]).filter(Boolean))) prefixes.set(c, (prefixes.get(c) || 0) + 1);
  // (another company's symbol there is not this line's: 京橋 KH is not Osaka Metro's N)
  const otherRefs = new Set(sts.flatMap((s) => (s.st != null ? national.stations[s.st][5].filter((li) => lineOp[li] !== company).map((li) => national.lines[li].ref) : [])));
  const ref = [...prefixes].filter(([p, k]) => k >= Math.max(2, sts.length * 0.5) && !otherRefs.has(p)).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const idx = national.lines.length;
  national.lines.push({ n, op: L.company, ref, c: '', src: 'n02' });
  lineIndex.set(`${L.company}|${L.name}`, idx);
  lineOp.push(company);
  for (const s of sts) if (s.st != null && !national.stations[s.st][5].includes(idx)) national.stations[s.st][5].push(idx);
  added.push({ idx, n, ref, op: L.company, stations: sts.filter((s) => s.st != null).length, of: sts.length, name: L.name });
}

// ── the new lines' shapes: N02's track sections, and the stations in running order along them ──
const enc = (pts) => { let out = '', plat = 0, plng = 0; const e = (v) => { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 0x20) { out += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } out += String.fromCharCode(v + 63); }; for (const [lng, lat] of pts) { const a = Math.round(lat * 1e5), b = Math.round(lng * 1e5); e(a - plat); e(b - plng); plat = a; plng = b; } return out; };
// Douglas–Peucker to about `tol` metres (as build-line-shapes.mjs)
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop(); let best = -1, bd = tol;
    for (let k = i + 1; k < j; k++) {
      const a = pts[i], b = pts[j], p = pts[k], kx = Math.cos(a[1] * Math.PI / 180) * M;
      const ax = 0, ay = 0, bx = (b[0] - a[0]) * kx, by = (b[1] - a[1]) * M, px = (p[0] - a[0]) * kx, py = (p[1] - a[1]) * M;
      const l2 = bx * bx + by * by, t = l2 ? Math.max(0, Math.min(1, (px * bx + py * by) / l2)) : 0;
      const d = Math.hypot(px - (ax + t * bx), py - (ay + t * by));
      if (d > bd) { bd = d; best = k; }
    }
    if (best > 0) { keep[best] = 1; stack.push([i, best], [best, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}
for (const a of added) {
  const L = national.lines[a.idx];
  const secs = n02Sections.filter((f) => f.properties.N02_004 === L.op && f.properties.N02_003 === a.name).map((f) => f.geometry.coordinates);
  // order: along the chain of sections, from one end (the station farthest from the others) outwards
  const sts = national.stations.map((st, i) => [st, i]).filter(([st]) => st[5].includes(a.idx));
  const pts = secs.flat();
  const onTrack = (st) => { let best = 0, bd = Infinity; pts.forEach((p, k) => { const d = dist(p, [st[4], st[3]]); if (d < bd) { bd = d; best = k; } }); return best; };
  let order = sts.map(([, i]) => i);
  if (sts.length > 2) {
    const far = (from) => sts.reduce((b, x) => (dist([x[0][4], x[0][3]], from) > dist([b[0][4], b[0][3]], from) ? x : b));
    const end = far([sts[0][0][4], sts[0][0][3]]);
    // nearest-next walk from the end (lines here are short, with no branches the data would draw apart)
    const left = new Set(sts.map(([, i]) => i)); order = [end[1]]; left.delete(end[1]);
    while (left.size) { const last = national.stations[order[order.length - 1]]; let nx = null, nd = Infinity; for (const i of left) { const d = dist([last[4], last[3]], [national.stations[i][4], national.stations[i][3]]); if (d < nd) { nd = d; nx = i; } } order.push(nx); left.delete(nx); }
  }
  void onTrack;
  shapesFile.lines[a.idx] = { p: secs.map((c) => enc(simplify(c, 8))), s: order };
}

// Osaka Metro fallback rail shapes. RailroadSection already includes the station segments.
const metroLineByName = new Map(national.lines.flatMap((line, idx) =>
  lineOp[idx] === 'osaka' ? [[lineCore(line.n), idx]] : []));
const metroTracks = new Map();
for (const { properties: p, geometry } of n02Sections) {
  if (p.N02_004 !== '大阪市高速電気軌道' || geometry?.type !== 'LineString' || geometry.coordinates.length < 2) continue;
  const idx = metroLineByName.get(lineCore(p.N02_003));
  if (idx == null) continue;
  const list = metroTracks.get(idx) || [];
  list.push(enc(simplify(geometry.coordinates, 3)));
  metroTracks.set(idx, list);
}
// Feed stops in shared complexes may use the station of another operator. Keep the official boarding
// positions keyed by the route and station so they can be checked against the feed geometry.
const metroStops = new Map();
for (const { properties: p, geometry } of n02Stations) {
  if (p.N02_004 !== '大阪市高速電気軌道' || geometry?.type !== 'LineString' || geometry.coordinates.length < 2) continue;
  const idx = metroLineByName.get(lineCore(p.N02_003));
  if (idx == null || !p.N02_005) continue;
  const stops = metroStops.get(idx) || Object.create(null);
  (stops[p.N02_005] ||= []).push(enc(simplify(geometry.coordinates, 2)));
  metroStops.set(idx, stops);
}
for (const [idx, tracks] of metroTracks) {
  shapesFile.lines[idx] = { ...shapesFile.lines[idx], n02: tracks, n02Stops: metroStops.get(idx) };
}
console.log(`N02 Osaka Metro track shapes: ${metroTracks.size} lines`);

// ── every N02 station record for the station detail map (tools/n02-stations.json, read by
// bake-station-detail-colours.mjs): [line index | null, station index | null, company, polyline, Shinkansen name?]. The record
// is the station's stretch of track, its platforms' place where OSM has none mapped. JR's lines are given
// where N02's name is the data's ("大阪環状線" = "JR大阪環状線"), else null (the baking tool reads the tracks).
{
  const jrLine = new Map(); // "company|line" → index, JR's by name
  const out = [];
  for (const f of n02Stations) {
    const p = f.properties, coords = f.geometry?.coordinates;
    if (!coords?.length) continue;
    const key = `${p.N02_004}|${p.N02_003}`, company = opId(p.N02_004), pt = mid(coords);
    const st = stationOf({ name: p.N02_005, pt }, company);
    let li = lineIndex.get(key) ?? null;
    if (li == null && ['1', '2'].includes(p.N02_002)) {
      if (!jrLine.has(key)) {
        const core = lineCore(String(p.N02_003).replace(/^JR/, ''));
        const hit = national.lines.findIndex((L, i) => lineOp[i] === company && lineCore(L.n.replace(/^JR/, '')) === core);
        jrLine.set(key, hit >= 0 ? hit : null);
      }
      li = jrLine.get(key);
    }
    out.push([li, st, company, enc(simplify(coords, 2)), ...(/新幹線/.test(p.N02_003) ? [p.N02_003] : [])]);
  }
  if (!DRY) fs.writeFileSync(path.join(root, 'tools/n02-stations.json'), JSON.stringify({ source: 'MLIT N02-25 (国土数値情報 鉄道)', s: out }));
  console.log(`station records for the detail map ${out.length}, with their line ${out.filter((x) => x[0] != null).length}`);
}
console.log(`lines added ${added.length}, lines given stations they lacked ${filled.length}`);
for (const a of added) console.log(`  + ${a.idx} ${a.n} ${a.ref || '(no symbol)'} ${a.op}: ${a.stations}/${a.of} stations`);
for (const f of filled) console.log(`  ~ ${f}`);
if (!DRY) {
  fs.writeFileSync(nationalPath, JSON.stringify(national));
  fs.writeFileSync(shapesPath, JSON.stringify(shapesFile));
  console.log('written');
}
