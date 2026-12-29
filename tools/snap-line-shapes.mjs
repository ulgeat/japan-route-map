// Puts the lines' shapes (data/line-shapes.json `p` and `n02`) on the tracks of the station detail map where
// both are drawn. The shapes are simplified to about 8 m, or are N02's rough centre lines, so close in a route
// ran over the platform instead of beside it (鎌倉's 江ノ電, 1,096 of the 6,417 platforms OSM maps as areas).
//
//   npm i --no-save @mapbox/vector-tile@1 pbf@3 && node tools/snap-line-shapes.mjs [--dry]
//
// Every 8 m near a track, a shape's point moves to a track running the same way within 18 m; one track is
// followed as far as it goes (changing costs more than a slightly farther one). Where the detail map's
// tracks end the shift fades out over 80 m. Points shared by two pieces stay shared: the app joins the
// pieces by equal end points. Run again after line-shapes.json or the station detail data is rebuilt.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';

const root = process.cwd(), dir = path.join(root, 'data/station-detail'), file = path.join(root, 'data/line-shapes.json');
const REACH = 18, STEP = 8, FADE = 80, CHANGE = 10;
const M = 111320;
const decode = (s) => { const out = []; let i = 0, a = 0, b = 0; const n = () => { let r = 0, k = 0, c; do { c = s.charCodeAt(i++) - 63; r |= (c & 31) << k; k += 5; } while (c >= 32); return r & 1 ? ~(r >> 1) : r >> 1; }; while (i < s.length) { a += n(); b += n(); out.push([b / 1e5, a / 1e5]); } return out; };
const encode = (pts) => { let out = '', pa = 0, pb = 0; const e = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 32) { s += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); }; for (const [x, y] of pts) { const a = Math.round(y * 1e5), b = Math.round(x * 1e5); out += e(a - pa) + e(b - pb); pa = a; pb = b; } return out; };
const kx = (y) => M * Math.cos(y * Math.PI / 180);
const dist = (a, b) => Math.hypot((a[0] - b[0]) * kx(a[1]), (a[1] - b[1]) * M);
const bearing = (a, b) => Math.atan2((b[1] - a[1]) * M, (b[0] - a[0]) * kx(a[1])) * 180 / Math.PI;
const turn = (a, b) => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d); };
const project = (p, a, b) => { const k = kx(p[1]), ax = (a[0] - p[0]) * k, ay = (a[1] - p[1]) * M, dx = (b[0] - a[0]) * k, dy = (b[1] - a[1]) * M, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0; const x = ax + t * dx, y = ay + t * dy; return [Math.hypot(x, y), [p[0] + x / k, p[1] + y / M]]; };

// ── the detail map's tracks: segments by cell, each with the track (joined ways) it belongs to ──
const CELL = 0.002, grid = new Map(), cell = (v) => Math.floor(v / CELL);
const parent = new Map(), find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
{
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')), ends = new Map(), segs = new Map();
  for (const { url } of Object.values(manifest.groups)) {
    const b = zlib.gunzipSync(fs.readFileSync(path.join(dir, url))), l = b.readUInt32LE(0) < 1e7 ? b.readUInt32LE(0) : b.readUInt32BE(0), head = JSON.parse(b.subarray(4, 4 + l));
    for (const [key, [at, len]] of Object.entries(head.tiles)) {
      const [z, x, y] = key.split('/').map(Number), tile = new VectorTile(new Pbf(b.subarray(4 + l + at, 4 + l + at + len)));
      for (const layer of Object.values(tile.layers)) for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i); if (f.properties.kind !== 'track') continue;
        const g = f.toGeoJSON(x, y, z).geometry, way = f.properties.osm;
        if (!/LineString$/.test(g.type)) continue;
        if (!parent.has(way)) parent.set(way, way);
        for (const pts of g.type === 'LineString' ? [g.coordinates] : g.coordinates) {
          for (let k = 1; k < pts.length; k++) {
            const a = pts[k - 1], c = pts[k], id = `${way}|${a}|${c}`;
            if (segs.has(id) || dist(a, c) < 0.3) continue;
            const s = { a, b: c, way, br: bearing(a, c) }; segs.set(id, s);
            for (let u = cell(Math.min(a[0], c[0])); u <= cell(Math.max(a[0], c[0])); u++) for (let v = cell(Math.min(a[1], c[1])); v <= cell(Math.max(a[1], c[1])); v++) { const q = `${u},${v}`; (grid.get(q) || grid.set(q, []).get(q)).push(s); }
          }
          for (const [p, n] of [[pts[0], pts[1]], [pts.at(-1), pts.at(-2)]]) { const q = `${p[0].toFixed(5)},${p[1].toFixed(5)}`; (ends.get(q) || ends.set(q, []).get(q)).push([way, bearing(p, n)]); }
        }
      }
    }
  }
  // two ways that meet end to end, straight on, are one track (a switch joins only its straight arm)
  for (const list of ends.values()) if (list.length === 2 && turn(list[0][1], list[1][1]) < 8) parent.set(find(list[0][0]), find(list[1][0]));
}
function candidates(p, br) {
  const best = new Map();
  for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const s of grid.get(`${cell(p[0]) + u},${cell(p[1]) + v}`) || []) {
    if (turn(s.br, br) > 20) continue;
    const [d, at] = project(p, s.a, s.b); if (d > REACH) continue;
    const t = find(s.way); if (!best.has(t) || d < best.get(t).d) best.set(t, { t, d, at });
  }
  return [...best.values()].sort((a, b) => a.d - b.d).slice(0, 6);
}
function simplify(pts, keep, tol) {
  const on = new Uint8Array(pts.length); on[0] = on[pts.length - 1] = 1; keep.forEach((i) => { on[i] = 1; });
  const idx = [...on.keys()].filter((i) => on[i]), stack = idx.slice(1).map((b, i) => [idx[i], b]);
  while (stack.length) { const [a, b] = stack.pop(); let far = -1, fd = tol; for (let i = a + 1; i < b; i++) { const [d] = project(pts[i], pts[a], pts[b]); if (d > fd) { fd = d; far = i; } } if (far >= 0) { on[far] = 1; stack.push([a, far], [far, b]); } }
  return on;
}
// one chain of pieces: its points → their new places
let moved = 0;
function snap(chain) {
  const pts = [], own = []; // samples; own[i]: index of the chain's own point there
  chain.forEach((p, i) => {
    if (i) { const a = chain[i - 1], n = Math.floor(dist(a, p) / STEP); if (n < 400) for (let k = 1; k < n; k++) pts.push([a[0] + (p[0] - a[0]) * k / n, a[1] + (p[1] - a[1]) * k / n]); }
    own[i] = pts.length; pts.push(p);
  });
  const N = pts.length, br = pts.map((_, i) => bearing(pts[Math.max(0, i - 2)], pts[Math.min(N - 1, i + 2)]));
  const FREE = { t: null, d: REACH * 0.8, at: null };
  const states = pts.map((p, i) => [...candidates(p, br[i]), FREE]);
  if (!states.some((s) => s.length > 1)) return null;
  let cost = states[0].map((s) => s.d); const back = [];
  for (let i = 1; i < N; i++) {
    const min = Math.min(...cost), mi = cost.indexOf(min), next = [], from = [];
    states[i].forEach((s, k) => {
      const same = states[i - 1].findIndex((x) => x.t === s.t), stay = same >= 0 ? cost[same] : Infinity;
      const go = min + CHANGE * 4; next[k] = Math.min(stay, go) + s.d; from[k] = stay <= go ? same : mi;
    });
    cost = next; back[i] = from;
  }
  const pick = []; let k = cost.indexOf(Math.min(...cost));
  for (let i = N - 1; i >= 0; i--) { pick[i] = states[i][k]; if (i) k = back[i][k]; }
  // the shift, fading out where the tracks end or the track changes
  const shift = pick.map((s, i) => (s.at ? [s.at[0] - pts[i][0], s.at[1] - pts[i][1]] : null)), at = [0];
  for (let i = 1; i < N; i++) at[i] = at[i - 1] + dist(pts[i - 1], pts[i]);
  const out = pts.map((p, i) => (shift[i] ? [p[0] + shift[i][0], p[1] + shift[i][1]] : p));
  for (let i = 0; i < N; i++) if (!shift[i]) {
    let a = i - 1; while (a >= 0 && !shift[a] && at[i] - at[a] < FADE) a--;
    let b = i + 1; while (b < N && !shift[b] && at[b] - at[i] < FADE) b++;
    const wa = a >= 0 && shift[a] ? Math.max(0, 1 - (at[i] - at[a]) / FADE) : 0, wb = b < N && shift[b] ? Math.max(0, 1 - (at[b] - at[i]) / FADE) : 0;
    const sum = Math.max(1, wa + wb);
    if (wa || wb) out[i] = [pts[i][0] + ((wa ? shift[a][0] * wa : 0) + (wb ? shift[b][0] * wb : 0)) / sum, pts[i][1] + ((wa ? shift[a][1] * wa : 0) + (wb ? shift[b][1] * wb : 0)) / sum];
  }
  // (a change of track: over 5 samples, not at once)
  const soft = out.map((p, i) => { if (!shift[i]) return p; let near = false; for (let j = Math.max(1, i - 2); j <= Math.min(N - 1, i + 3); j++) if (pick[j].t !== pick[j - 1].t && pick[j].at && pick[j - 1].at) near = true; if (!near) return p; let x = 0, y = 0, n = 0; for (let j = Math.max(0, i - 2); j <= Math.min(N - 1, i + 2); j++) { x += out[j][0] - pts[j][0]; y += out[j][1] - pts[j][1]; n++; } return [pts[i][0] + x / n, pts[i][1] + y / n]; });
  moved += shift.filter(Boolean).length;
  return { pts: soft, own };
}
function snapLine(encoded) {
  const pieces = encoded.map(decode).map((p) => p.filter((q, i) => !i || q[0] !== p[i - 1][0] || q[1] !== p[i - 1][1]));
  const key = (p) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`, at = new Map();
  pieces.forEach((p, i) => { if (p.length > 1) for (const e of [0, 1]) { const k = key(e ? p.at(-1) : p[0]); (at.get(k) || at.set(k, []).get(k)).push([i, e]); } });
  const used = new Set(), result = pieces.map(() => null), joints = new Map();
  for (let i = 0; i < pieces.length; i++) {
    if (used.has(i) || pieces[i].length < 2) continue;
    // the chain through piece i: pieces that meet two at a point
    const walk = (start, end) => { const list = []; let [p, e] = [start, end]; for (;;) { const m = at.get(key(e ? pieces[p].at(-1) : pieces[p][0])); if (m.length !== 2) break; const n = m.find(([q]) => q !== p); if (!n || used.has(n[0])) break; used.add(n[0]); list.push([n[0], n[1] === 1]); [p, e] = [n[0], n[1] ? 0 : 1]; } return list; };
    used.add(i);
    const fwd = walk(i, 1), bwd = walk(i, 0);
    const order = [...bwd.reverse().map(([q, r]) => [q, !r]), [i, false], ...fwd]; // [piece, reversed]
    const chain = [], range = [];
    for (const [q, r] of order) { const p = r ? [...pieces[q]].reverse() : pieces[q], s = chain.length ? chain.length - 1 : 0; chain.push(...(chain.length ? p.slice(1) : p)); range.push([q, r, s, chain.length - 1]); }
    const done = snap(chain); if (!done) continue;
    const cuts = range.flatMap(([, , a, b]) => [done.own[a], done.own[b]]), on = simplify(done.pts, cuts, 0.6);
    for (const [q, r, a, b] of range) { const p = []; for (let k = done.own[a]; k <= done.own[b]; k++) if (on[k]) p.push(done.pts[k]); result[q] = r ? p.reverse() : p; }
  }
  // an end point shared by pieces keeps one place for all of them, and two different ones never fall on the
  // same place (the up and down tracks would be joined into a line that turns back)
  const taken = new Map();
  const end = (from, to) => {
    const k = key(from);
    if (!joints.has(k)) {
      let q = to;
      for (let n = 1; taken.has(key(q)) && n < 50; n++) q = [to[0] + (n % 2 ? 1 : -1) * Math.ceil(n / 4) * 1e-5, to[1] + (n % 4 < 2 ? 1 : -1) * Math.ceil(n / 4) * 1e-5];
      q = [Number(q[0].toFixed(5)), Number(q[1].toFixed(5))];
      taken.set(key(q), k); joints.set(k, q);
    }
    return joints.get(k);
  };
  return pieces.map((p, i) => ({ p, i })).sort((a, b) => (a.p.length < 2) - (b.p.length < 2)).map(({ p, i }) => [i, place(p, i)])
    .sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  function place(p, i) {
    if (p.length < 2) return joints.has(key(p[0])) ? encode([joints.get(key(p[0])), joints.get(key(p[0]))]) : encoded[i];
    const o = result[i] || p.slice();
    o[0] = end(p[0], o[0]); o[o.length - 1] = end(p.at(-1), o.at(-1));
    return encode(o);
  }
}

const data = JSON.parse(fs.readFileSync(file, 'utf8')), before = JSON.stringify(data).length;
// (this tram's streets are so tight that the app no longer finds the way through the snapped pieces)
const KEEP = new Set(['伊予鉄道城南線']);
const names = JSON.parse(fs.readFileSync(path.join(root, 'data/stations-national.json'), 'utf8')).lines;
for (const [i, L] of Object.entries(data.lines)) if (!KEEP.has(names[i].n)) for (const k of ['p', 'n02']) if (L[k]) L[k] = snapLine(L[k]);
const text = JSON.stringify(data);
if (!process.argv.includes('--dry')) fs.writeFileSync(file, text);
console.log(`points put on a track ${moved}; ${(before / 1e6).toFixed(2)} → ${(text.length / 1e6).toFixed(2)} MB`);
