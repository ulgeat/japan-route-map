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

const colour = new Map(); // osm id → colour
const plats = new Map();  // cell → [centre, colour]
for (const [id, s] of sums) {
  if (s.kind !== 'platform' || !s.n) continue;
  const pt = centre(s), c = nearTrack(pt, 40);
  if (c) { colour.set(id, c); grid(plats, pt[0], pt[1], [pt, c]); }
}
for (const [id, s] of sums) {
  if (s.kind === 'platform' || !s.n) continue;
  const pt = centre(s);
  let c = null, d = 250;
  around(plats, pt, ([q, col]) => { const x = dist(pt, q); if (x < d) { d = x; c = col; } });
  c ||= nearTrack(pt, 120);
  if (c) colour.set(id, c);
}

// ── write the tiles back with `lc` ──
let changedGroups = 0, coloured = 0;
for (const g of groups) {
  const parts = [], tilesIndex = {};
  let off = 0, changed = false;
  for (const t of g.tiles) {
    const layers = {};
    for (const [name, layer] of Object.entries(t.vt.layers)) {
      layers[name] = {
        version: layer.version, name, extent: layer.extent, length: layer.length,
        feature(i) {
          const f = layer.feature(i), lc = name === 'detail' ? colour.get(f.properties.osm) : null;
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
console.log(`platforms coloured ${[...colour.keys()].filter((id) => sums.get(id)?.kind === 'platform').length} / ${[...sums.values()].filter((s) => s.kind === 'platform').length}, other ${[...colour.keys()].filter((id) => sums.get(id)?.kind !== 'platform').length}; feature pieces with lc ${coloured}; groups rewritten ${changedGroups} / ${groups.length}; ${Math.round(total / 1048576 * 10) / 10} MB`);
