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
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import vtpbf from 'vt-pbf';

const dir = path.join(process.cwd(), 'data/station-detail');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const DEFAULT = '#438ab4';
// the app's station data: which lines stop where (and their colours) and who runs each station
const national = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/stations-national.json'), 'utf8'));
const shapes = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/line-shapes.json'), 'utf8')).lines;
// a platform no coloured track runs beside is most likely JR's (OSM gives JR lines few colours): the
// company's colour (app.js JR_BRAND_COLORS)
const JR = { jre: '#008803', jrc: '#F77321', jrw: '#0072BC', jrq: '#E60012', jrh: '#3CB371', jrs: '#00ACD1' };
const rgb = (c) => { const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(c || '').trim()); if (!m) return null; const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]; return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const hexDist = (a, b) => { const x = rgb(a), y = rgb(b); return x && y ? Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) : Infinity; };
const lineColour = (i) => shapes[i]?.c || (rgb(national.lines[i].c) ? `#${national.lines[i].c.replace('#', '')}` : null);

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
const grid = (m, lng, lat, v) => { const k = cellKey(lng, lat); (m.get(k) || m.set(k, []).get(k)).push(v); };
const around = (m, [lng, lat], fn) => {
  const cx = Math.floor(lng / CELL), cy = Math.floor(lat / CELL);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const v of m.get(`${cx + i},${cy + j}`) || []) fn(v);
};
const flat = (g) => (g.type === 'Point' ? [g.coordinates] : g.type === 'LineString' || g.type === 'MultiPoint' ? g.coordinates
  : g.type === 'Polygon' || g.type === 'MultiLineString' ? g.coordinates.flat() : g.type === 'MultiPolygon' ? g.coordinates.flat(2) : []);
const lines = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);

const tracks = new Map();                 // cell → [a, b, colour]
const sums = new Map();                   // osm id → { kind, sx, sy, n } (a feature cut over tiles adds up)
for (const g of groups) for (const t of g.tiles) {
  const layer = t.vt.layers.detail;
  if (!layer) continue;
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i), p = f.properties, geo = f.toGeoJSON(t.x, t.y, t.z).geometry;
    if (p.kind === 'track' && p.color && p.color !== DEFAULT) {
      for (const l of lines(geo)) for (let k = 0; k + 1 < l.length; k++) grid(tracks, l[k][0], l[k][1], [l[k], l[k + 1], p.color]);
    } else if (/^(platform|corridor|stairs|escalator|elevator|area)$/.test(p.kind) && p.osm) {
      const s = sums.get(p.osm) || sums.set(p.osm, { kind: p.kind, sx: 0, sy: 0, n: 0 }).get(p.osm);
      for (const [x, y] of flat(geo)) { s.sx += x; s.sy += y; s.n++; }
    }
  }
}
const centre = (s) => [s.sx / s.n, s.sy / s.n];
const nearTrack = (pt, max) => { let c = null, d = max; around(tracks, pt, ([a, b, col]) => { const x = segDist(pt, a, b); if (x < d) { d = x; c = col; } }); return c; };

// stations of the app's data near a point
const stationGrid = new Map();
national.stations.forEach((st, i) => grid(stationGrid, st[4], st[3], i));
const stationsNear = (pt, max) => { const out = []; around(stationGrid, pt, (i) => { const st = national.stations[i], d = dist(pt, [st[4], st[3]]); if (d <= max) out.push([d, st]); }); return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]); };

const colour = new Map(); // osm id → colour
const lineOf = new Map(); // platform osm id → its line: the app's line index, or 'jr:<company>'
const plats = new Map();  // cell → [centre, colour]
const platCentre = new Map();
for (const [id, s] of sums) {
  if (s.kind !== 'platform' || !s.n) continue;
  const pt = centre(s);
  platCentre.set(id, pt);
  let c = nearTrack(pt, 40);
  const near = stationsNear(pt, 500);
  if (c) {
    // which of the nearby stations' lines it is: the one of that colour
    let best = null, bd = 70;
    for (const st of near) for (const li of st[5]) { const d = hexDist(lineColour(li), c); if (d < bd) { bd = d; best = li; } }
    if (best != null) lineOf.set(id, best);
  } else {
    const jr = near.find((st) => dist(pt, [st[4], st[3]]) <= 400 && (st[6] || []).some((o) => JR[o]));
    const co = jr && jr[6].find((o) => JR[o]);
    if (co) { c = JR[co]; lineOf.set(id, `jr:${co}`); }
  }
  if (c) { colour.set(id, c); grid(plats, pt[0], pt[1], [pt, c]); }
}
// one badge per line per station: platforms of the same line within 350 m of each other, at their middle
const badges = []; // { lng, lat, line, lc }
{
  const byLine = new Map();
  for (const [id, line] of lineOf) (byLine.get(line) || byLine.set(line, []).get(line)).push(id);
  for (const [line, ids] of byLine) {
    const left = new Set(ids);
    while (left.size) {
      const seed = left.values().next().value, group = [seed]; left.delete(seed);
      for (let k = 0; k < group.length; k++) for (const o of [...left]) if (dist(platCentre.get(group[k]), platCentre.get(o)) <= 350) { group.push(o); left.delete(o); }
      const pts = group.map((g) => platCentre.get(g));
      badges.push({ lng: pts.reduce((a, p) => a + p[0], 0) / pts.length, lat: pts.reduce((a, p) => a + p[1], 0) / pts.length, line: String(line), lc: colour.get(seed) });
    }
  }
}
for (const [id, s] of sums) {
  if (s.kind === 'platform' || !s.n) continue;
  const pt = centre(s);
  let c = null, d = 250;
  around(plats, pt, ([q, col]) => { const x = dist(pt, q); if (x < d) { d = x; c = col; } });
  c ||= nearTrack(pt, 120);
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
            return { type: 1, properties: { kind: 'line', line: b.line, lc: b.lc }, loadGeometry: () => [[{ x: Math.round(b.fx * e), y: Math.round(b.fy * e) }]] };
          }
          const f = layer.feature(keep[i]), lc = name === 'detail' ? colour.get(f.properties.osm) : null;
          if (lc && f.properties.lc !== lc) changed = true;
          if (lc) coloured++;
          return { id: f.id, type: f.type, properties: lc ? { ...f.properties, lc } : f.properties, loadGeometry: () => f.loadGeometry() };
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
console.log(`line badges ${badgeCount} (lines found for ${lineOf.size} platforms, JR by company ${[...lineOf.values()].filter((v) => String(v).startsWith("jr:")).length}); platforms coloured ${[...colour.keys()].filter((id) => sums.get(id)?.kind === 'platform').length} / ${[...sums.values()].filter((s) => s.kind === 'platform').length}, other ${[...colour.keys()].filter((id) => sums.get(id)?.kind !== 'platform').length}; feature pieces with lc ${coloured}; groups rewritten ${changedGroups} / ${groups.length}; ${Math.round(total / 1048576 * 10) / 10} MB`);
