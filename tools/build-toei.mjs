// Builds data/toei.json, a compact timetable for the in-browser router (odpt.js), from the public
// ODPT dumps of Toei (Tokyo Metropolitan Bureau of Transportation). Licence: CC BY 4.0.
//
//   node tools/build-toei.mjs            downloads the dumps and writes data/toei.json
//   node tools/build-toei.mjs <dir>      uses TrainTimetable.json / Station.json / Railway.json /
//                                        RailwayFare.json already in <dir>
//
// Output shape (indices refer to `stations` / `lines`):
//   stations: [[nameJa, lat, lng, code, lineIdx, nameEn], …]
//   lines:    [{ id, name, code, color }, …]
//   patterns: [{ line, stops: [stationIdx…], trips: { wk|sa|ho|sh: [[t0, t1, …, destIdx], …] } }]
//             t = minutes after 00:00 of the service day (may exceed 1440 after midnight)
//   fares:    [[fromIdx, toIdx, icFare, ticketFare], …]
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const outFile = path.join(here, '..', 'data', 'toei.json');
const srcDir = process.argv[2];

async function load(name) {
  if (srcDir) return JSON.parse(fs.readFileSync(path.join(srcDir, `${name}.json`), 'utf8'));
  const res = await fetch(`https://api-public.odpt.org/api/v4/odpt:${name}.json`, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.json();
}

const [trains, stationsRaw, railways, faresRaw] = await Promise.all(
  ['TrainTimetable', 'Station', 'Railway', 'RailwayFare'].map(load));

// Official line colours (ODPT railway data carries none).
const COLORS = { A: '#E85298', I: '#0079C2', S: '#6CBB5A', E: '#B6007A', SA: '#E44D93', NT: '#D25E9A' };

const lines = railways.map((r) => ({
  id: r['owl:sameAs'],
  name: r['odpt:railwayTitle']?.ja || r['dc:title'],
  code: r['odpt:lineCode'],
  color: COLORS[r['odpt:lineCode']] || '#888888',
}));
const lineIdx = new Map(lines.map((l, i) => [l.id, i]));

const stations = [];
const stationIdx = new Map();
for (const s of stationsRaw) {
  if (s['geo:lat'] == null) continue;
  stationIdx.set(s['owl:sameAs'], stations.length);
  stations.push([
    s['odpt:stationTitle']?.ja || s['dc:title'],
    Math.round(s['geo:lat'] * 1e6) / 1e6,
    Math.round(s['geo:long'] * 1e6) / 1e6,
    s['odpt:stationCode'] || '',
    lineIdx.get(s['odpt:railway']) ?? -1,
    s['odpt:stationTitle']?.en || '', // the romanised name: the app reads it in Hangul (白山 Hakusan → 하쿠산)
  ]);
}

const CAL = {
  'odpt.Calendar:Weekday': 'wk', 'odpt.Calendar:Saturday': 'sa',
  'odpt.Calendar:Holiday': 'ho', 'odpt.Calendar:SaturdayHoliday': 'sh',
};
const toMin = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };

const patterns = new Map(); // key: line|stops → { line, stops, trips: {cal: []} }
let skipped = 0;
for (const t of trains) {
  const cal = CAL[t['odpt:calendar']];
  const line = lineIdx.get(t['odpt:railway']);
  const objs = t['odpt:trainTimetableObject'] || [];
  if (!cal || line == null || objs.length < 2) { skipped++; continue; }
  const stops = [], times = [];
  let prev = -1, ok = true;
  for (const o of objs) {
    const st = o['odpt:departureStation'] || o['odpt:arrivalStation'];
    const hm = o['odpt:departureTime'] || o['odpt:arrivalTime'];
    const idx = stationIdx.get(st);
    if (idx == null || !hm) { ok = false; break; }
    let m = toMin(hm);
    if (prev >= 0 && m < prev - 600) m += 1440; // crossed midnight
    if (prev < 0 && m < 180) m += 1440;          // first departures after midnight belong to the previous day
    if (prev >= 0 && m < prev) m = prev;          // keep times monotonic
    stops.push(idx); times.push(m); prev = m;
  }
  if (!ok) { skipped++; continue; }
  const dest = stationIdx.get((t['odpt:destinationStation'] || [])[0]) ?? stops.at(-1);
  const key = `${line}|${stops.join(',')}`;
  if (!patterns.has(key)) patterns.set(key, { line, stops, trips: {} });
  const p = patterns.get(key);
  (p.trips[cal] ||= []).push([...times, dest]);
}
for (const p of patterns.values()) for (const c of Object.keys(p.trips)) p.trips[c].sort((x, y) => x[0] - y[0]);

const fares = [];
for (const f of faresRaw) {
  const a = stationIdx.get(f['odpt:fromStation']), b = stationIdx.get(f['odpt:toStation']);
  if (a == null || b == null) continue;
  fares.push([a, b, f['odpt:icCardFare'] ?? null, f['odpt:ticketFare'] ?? null]);
}

const out = {
  v: 1,
  generated: new Date().toISOString().slice(0, 10),
  source: '公共交通オープンデータセンター (ODPT) / 東京都交通局',
  license: 'CC BY 4.0',
  stations, lines, patterns: [...patterns.values()], fares,
};
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(out));
const trips = out.patterns.reduce((n, p) => n + Object.values(p.trips).reduce((m, a) => m + a.length, 0), 0);
console.log(`stations ${stations.length}, lines ${lines.length}, patterns ${out.patterns.length}, trips ${trips} (skipped ${skipped}), fares ${fares.length}`);
console.log(`${outFile}: ${(fs.statSync(outFile).size / 1024).toFixed(0)} KB`);
