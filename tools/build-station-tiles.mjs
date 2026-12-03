// Cuts data/stations-national.json into static vector tiles for the map's station layer:
//   data/station-tiles/12/{x}/{y}.pbf   one layer "stations", z12 only (the map overzooms them)
//   data/station-tiles/index.json       { keys: ["12/x/y", …], ops: [{ id, label, short, logo }, …] }
// Each point carries what the label needs, worked out here instead of in every browser at start-up:
//   i (index in stations-national.json), ja, ko, o0…oN ("op-<operator id>" marks), operatorCount,
//   major (1 for a station of two or more lines or operators: the only ones shown at z12–13).
//
// Run from the repository root (Node 18+):
//   npm i --no-save geojson-vt@3 vt-pbf@3 && node tools/build-station-tiles.mjs
// Re-run after changing stations-national.json, operators.js, operator-catalog.js or names.js.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import geojsonvt from 'geojson-vt';
import vtpbf from 'vt-pbf';

const root = process.cwd();
const Z = 12;
const ctx = { console };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ['names.js', 'operator-catalog.js', 'operators.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx);
const N = ctx.JRMNames, O = ctx.JRMOperators;
const d = JSON.parse(fs.readFileSync(path.join(root, 'data/stations-national.json'), 'utf8'));

// the same corrections as app.js fixLineOperators (a line name in OSM's operator field, JR常磐線 JL)
{
  const BAD = /線(系統)?$|線路線$/;
  const stationsOf = new Map();
  d.stations.forEach((st) => { for (const i of st[5]) (stationsOf.get(i) || stationsOf.set(i, []).get(i)).push(st); });
  d.lines.forEach((L, i) => {
    if (L.n === 'JR常磐線' && L.ref === 'JL') L.ref = 'JJ';
    if (!BAD.test(L.op || '')) return;
    if (/^西武/.test(L.n)) L.op = '西武鉄道';
    else if (/^名古屋鉄道|^名鉄/.test(L.n)) L.op = '名古屋鉄道';
    else if (/^都電/.test(L.n)) L.op = '東京都交通局';
    else {
      const count = new Map();
      for (const st of stationsOf.get(i) || []) for (const j of st[5]) {
        const op = d.lines[j]?.op || '';
        if (j !== i && /旅客鉄道/.test(op)) count.set(op, (count.get(op) || 0) + 1);
      }
      const best = [...count].sort((a, b) => b[1] - a[1])[0];
      if (best) L.op = best[0];
    }
  });
}

const UNKNOWN = { id: 'unknown', label: '운영사 정보 미확인', short: '?', logo: null };
const ops = new Map();
const features = d.stations.map((st, i) => {
  const props = { i, ja: st[0] };
  const ko = st[1] || N.ko(st[0], {});
  if (ko && !N.hasJapanese(ko)) props.ko = String(ko).replace(/〈.*〉$/, '').trim();
  const companies = O.stationOperators(st, d);
  const shown = companies.length ? companies : [UNKNOWN];
  shown.forEach((op, n) => { props[`o${n}`] = `op-${op.id}`; ops.set(op.id, { id: op.id, label: op.label, short: op.short, logo: op.logo || null }); });
  props.operatorCount = shown.length;
  props.major = st[5].length >= 2 || companies.length >= 2 ? 1 : 0;
  return { type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [st[4], st[3]] } };
});

const index = geojsonvt({ type: 'FeatureCollection', features }, { maxZoom: Z, indexMaxZoom: Z, indexMaxPoints: 0, buffer: 64, extent: 4096, tolerance: 0 });
const out = path.join(root, 'data/station-tiles');
fs.rmSync(out, { recursive: true, force: true });
const keys = [];
let bytes = 0;
for (const { z, x, y } of index.tileCoords) {
  if (z !== Z) continue;
  const tile = index.getTile(z, x, y);
  if (!tile?.features?.length) continue;
  const buf = vtpbf.fromGeojsonVt({ stations: tile }, { version: 2, extent: 4096 });
  fs.mkdirSync(path.join(out, String(z), String(x)), { recursive: true });
  fs.writeFileSync(path.join(out, String(z), String(x), `${y}.pbf`), buf);
  keys.push(`${z}/${x}/${y}`);
  bytes += buf.length;
}
const maxOps = Math.max(1, ...features.map((f) => f.properties.operatorCount));
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ built: new Date().toISOString().slice(0, 10), zoom: Z, maxOps, keys, ops: [...ops.values()] }));
console.log(`${features.length} stations → ${keys.length} tiles (z${Z}), ${Math.round(bytes / 1024)} KB; ${ops.size} operators`);
