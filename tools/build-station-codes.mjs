// Builds data/station-codes.json: station numbers ("Z01", "M20", "JR-O11") by place, from Wikidata
// (station code, P296; CC0). The timetable feeds miss some: Osaka Metro gives none, and a stop shared by
// two lines running through gives the other line's (渋谷 on the 半蔵門線 is DT01, not Z01). app.js
// styleRoute fills a ride's missing number with the nearest station here carrying the ride's line symbol.
//
//   node tools/build-station-codes.mjs
//
// Output: { source, built, s: [[lat, lng, "Z01 G01 F16 DT01", "東急電鉄・東京メトロ渋谷駅"], …] } (one entry per
// Wikidata station item; the name lets the app take a station's own numbers from a little farther away)
import fs from 'node:fs';
import path from 'node:path';

const q = `SELECT ?item ?code ?coord ?label WHERE { ?item wdt:P17 wd:Q17; wdt:P296 ?code; wdt:P625 ?coord.
  OPTIONAL { ?item rdfs:label ?label FILTER(LANG(?label) = "ja") } }`;
const r = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, {
  headers: { 'User-Agent': 'japan-route-map/1.0 (https://github.com/ulgeat/japan-route-map)', Accept: 'application/sparql-results+json' },
});
if (!r.ok) throw new Error(`Wikidata ${r.status}`);
const rows = (await r.json()).results.bindings;
// a line symbol and a number ("Z01", "A-07", "JR-O11"); not the kana telegraph codes (シク) or bare numbers
const CODE = /^(JR-)?[A-Z][A-Za-z]{0,2}-?\d{1,3}$/;
const items = new Map();
for (const x of rows) {
  const code = x.code.value.normalize('NFKC').trim();
  const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(x.coord.value);
  if (!CODE.test(code) || !m) continue;
  const it = items.get(x.item.value) || items.set(x.item.value, { lat: +m[2], lng: +m[1], codes: new Set(), name: x.label?.value || '' }).get(x.item.value);
  it.codes.add(code);
}
const s = [...items.values()].map((it) => [Math.round(it.lat * 1e5) / 1e5, Math.round(it.lng * 1e5) / 1e5, [...it.codes].join(' '), it.name]);
const file = path.join(process.cwd(), 'data/station-codes.json');
fs.writeFileSync(file, JSON.stringify({ source: 'Wikidata (CC0), station code P296', built: new Date().toISOString().slice(0, 10), s }));
console.log(`${s.length} stations, ${s.reduce((n, x) => n + x[2].split(' ').length, 0)} codes → ${Math.round(fs.statSync(file).size / 1024)} KB`);
