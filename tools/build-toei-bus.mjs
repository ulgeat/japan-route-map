// Builds data/toei-bus.json, a compact Toei Bus timetable for the in-browser router (odpt.js), from
// the public ODPT dumps (Tokyo Metropolitan Bureau of Transportation). Licence: CC BY 4.0.
//
//   node --max-old-space-size=8000 tools/build-toei-bus.mjs          downloads the dumps (~550 MB)
//   node --max-old-space-size=8000 tools/build-toei-bus.mjs <dir>    uses BusroutePattern.json,
//        BusstopPole.json, BusTimetable.json, BusroutePatternFare.json, Calendar.json in <dir>
//
// Output shape (indices refer to `poles` / `routes` / `cals`):
//   poles:    [[nameJa, kana, lat, lng], …]
//   routes:   ["都01", …]                         route short names as on the bus
//   cals:     [[type, "YYYY-MM-DD,…"], …]          type wk | sa | ho; the dates the calendar runs
//   patterns: [{ r, s: [poleIdx…], d: "destination sign", f: icFare, t: { calIdx: [[t0, Δ1, Δ2, …], …] } }]
//             t0 = minutes after 00:00 of the service day (may exceed 1440 after midnight),
//             Δi = minutes from the previous stop
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const outFile = path.join(here, '..', 'data', 'toei-bus.json');
const srcDir = process.argv[2];

async function load(name) {
  if (srcDir) return JSON.parse(fs.readFileSync(path.join(srcDir, `${name}.json`), 'utf8'));
  const res = await fetch(`https://api-public.odpt.org/api/v4/odpt:${name}.json`, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.json();
}

const nfkc = (s) => String(s || '').normalize('NFKC').trim();

// poles
const polesRaw = await load('BusstopPole');
const poles = [], poleIdx = new Map();
for (const p of polesRaw) {
  if (p['geo:lat'] == null) continue;
  poleIdx.set(p['owl:sameAs'], poles.length);
  poles.push([nfkc(p.title?.ja || p['dc:title']), p['odpt:kana'] || p.title?.['ja-Hrkt'] || '',
    Math.round(p['geo:lat'] * 1e6) / 1e6, Math.round(p['geo:long'] * 1e6) / 1e6]);
}

// calendars: type from the title, or from the weekday of the dates when there is no title
const calRaw = (await load('Calendar')).filter((c) => /Specific\.Toei\./.test(c['owl:sameAs']));
const cals = [], calIdx = new Map();
for (const c of calRaw) {
  const days = (c['odpt:day'] || []).slice().sort();
  const title = c['odpt:calendarTitle']?.ja || c['dc:title'] || '';
  let type = /平日/.test(title) ? 'wk' : /土曜/.test(title) ? 'sa' : /休日|日曜|祝/.test(title) ? 'ho' : null;
  if (!type && days.length) {
    const dow = new Date(`${days[0]}T00:00:00Z`).getUTCDay();
    type = dow === 0 ? 'ho' : dow === 6 ? 'sa' : 'wk';
  }
  calIdx.set(c['owl:sameAs'], cals.length);
  cals.push([type || 'wk', days.join(',')]);
}

// patterns
const patternsRaw = await load('BusroutePattern');
const routes = [], routeIdx = new Map();
const patterns = [], patIdx = new Map();
for (const p of patternsRaw) {
  const order = (p['odpt:busstopPoleOrder'] || []).slice().sort((a, b) => a['odpt:index'] - b['odpt:index']);
  const stops = order.map((o) => poleIdx.get(o['odpt:busstopPole']));
  if (stops.length < 2 || stops.some((x) => x == null)) continue;
  const short = nfkc(p['dc:title']).split(/\s+/)[0];
  if (!routeIdx.has(short)) { routeIdx.set(short, routes.length); routes.push(short); }
  patIdx.set(p['owl:sameAs'], patterns.length);
  patterns.push({ r: routeIdx.get(short), s: stops, d: nfkc(p['dc:title']).split(/\s+/).slice(1).join(' ').replace(/行$/, ''), f: null, t: {} });
}

// fares: the most common IC fare of each pattern (23-ward routes are flat 210 yen)
{
  const fares = await load('BusroutePatternFare');
  const count = new Map();
  for (const f of fares) {
    const pi = patIdx.get(f['odpt:fromBusroutePattern']);
    const ic = f['odpt:icCardFare'] ?? f['odpt:ticketFare'];
    if (pi == null || ic == null) continue;
    const m = count.get(pi) || new Map();
    m.set(ic, (m.get(ic) || 0) + 1);
    count.set(pi, m);
  }
  for (const [pi, m] of count) patterns[pi].f = [...m].sort((a, b) => b[1] - a[1])[0][0];
}

// trips
const toMin = (hm, midnight) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m + (midnight ? 1440 : 0); };
let tripCount = 0, skipped = 0;
for (const tt of await load('BusTimetable')) {
  const pi = patIdx.get(tt['odpt:busroutePattern']);
  const ci = calIdx.get(tt['odpt:calendar']);
  if (pi == null || ci == null) { skipped++; continue; }
  const p = patterns[pi];
  const objs = (tt['odpt:busTimetableObject'] || []).slice().sort((a, b) => a['odpt:index'] - b['odpt:index']);
  if (objs.length !== p.s.length) { skipped++; continue; }
  const times = [];
  let prev = -1, ok = true;
  for (const o of objs) {
    const hm = o['odpt:departureTime'] || o['odpt:arrivalTime'];
    if (!hm) { ok = false; break; }
    let t = toMin(hm, o['odpt:isMidnight']);
    if (t < prev) t += 1440; // crossed midnight without the flag
    if (t < prev) { ok = false; break; }
    times.push(t); prev = t;
  }
  if (!ok) { skipped++; continue; }
  (p.t[ci] ||= []).push(times);
  tripCount++;
}
for (const p of patterns) {
  for (const k of Object.keys(p.t)) {
    p.t[k] = p.t[k].sort((a, b) => a[0] - b[0]).map((ts) => [ts[0], ...ts.slice(1).map((t, i) => t - ts[i])]);
  }
}
const used = patterns.filter((p) => Object.keys(p.t).length);

fs.writeFileSync(outFile, JSON.stringify({
  source: 'ODPT (Tokyo Metropolitan Bureau of Transportation), CC BY 4.0',
  built: new Date().toISOString().slice(0, 10),
  poles, routes, cals, patterns: used,
}));
console.log(`poles ${poles.length}, routes ${routes.length}, calendars ${cals.length}, patterns ${used.length}, trips ${tripCount} (skipped ${skipped})`);
console.log(`${outFile}: ${(fs.statSync(outFile).size / 1e6).toFixed(2)} MB`);
