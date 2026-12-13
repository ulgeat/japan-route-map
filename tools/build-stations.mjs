// Builds data/stations.json: rail stations of the big city areas (Kanto, Kansai, Sapporo, Nagoya,
// Fukuoka, Sendai, Hiroshima, Naha) with the lines that stop there, from OpenStreetMap
// (© OpenStreetMap contributors, ODbL) via the Overpass API.
//
//   node tools/build-stations.mjs <kanto.json> [<osaka.json> …]
//
// Each file is the Overpass answer for one box (S,W,N,E), e.g. Kanto 35.30,139.20,36.05,140.20:
//   [out:json][timeout:240];
//   rel(<box>)[type=route][route~"^(subway|train|light_rail|monorail|tram)$"]->.r;
//   .r out body; node(r.r)(<box>); out body;
//   node(<box>)[railway~"^(station|halt)$"]; out body;
// The answers are merged (an element in two boxes counts once). Boxes used for the other areas:
//   sapporo 42.75,140.95,43.25,141.75  nagoya 34.80,136.60,35.35,137.15  fukuoka 33.45,130.25,33.75,130.55
//   sendai 38.10,140.70,38.40,141.05   hiroshima 34.20,132.20,34.50,132.55  naha 26.15,127.60,26.30,127.80
//   osaka 34.55,135.35,34.85,135.65    kyoto 34.85,135.60,35.10,135.85      kobe 34.62,135.05,34.85,135.35
//   osaka_s 34.30,135.15,34.55,135.60  nara 34.55,135.65,34.75,135.90
//
// Output:
//   lines:    [{ n: "東京メトロ銀座線", op: "東京地下鉄", ref: "G", c: "#FF9500", ko? }]
//   stations: [[nameJa, nameKo, nameEn, lat, lng, [lineIdx…]]]
// A route relation is one direction of one line ("東京メトロ銀座線 : 浅草→渋谷"); both directions and
// branches fold into one line by operator + base name. Through services that run over several
// operators' lines ("エアポート快特", operator "A;B") are skipped: the lines they use are there already.
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const outFile = path.join(here, '..', 'data', 'stations.json');
const seenEl = new Set();
const src = { elements: process.argv.slice(2).flatMap((f) => JSON.parse(fs.readFileSync(f, 'utf8')).elements)
  .filter((e) => { const k = `${e.type}${e.id}`; if (seenEl.has(k)) return false; seenEl.add(k); return true; }) };
const nfkc = (s) => String(s || '').normalize('NFKC').trim();

const nodes = new Map();
for (const e of src.elements) if (e.type === 'node') nodes.set(e.id, e);

function haversine(a, b) {
  const R = 6371e3, rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
// station name for matching: "浅草駅" / "浅草 (東京メトロ)" / "押上〈スカイツリー前〉" → 浅草 / 押上
const stationKey = (s) => nfkc(s).replace(/[〈<(（\[].*$/, '').replace(/駅$/, '').trim();

// ── lines ──
const SERVICE = /^(快特|特急|急行|快速|準急|通勤|エアポート|アクセス特急|ライナー|直通)|直通|乗り入れ|-.*-/;
const LINEISH = /線|ライン|モノレール|レール|ニュートラム|ゆりかもめ|エクスプレス|ライナー|新交通|ニューシャトル|アーバンパーク|シーサイド|ディズニーリゾート/;
// one spelling per operator
const OPS = { 東京メトロ: '東京地下鉄', 'JR東日本': '東日本旅客鉄道', '東日本旅客鉄道株式会社': '東日本旅客鉄道', 都営地下鉄: '東京都交通局', 東急: '東急電鉄', 京急: '京浜急行電鉄',
  'JR西日本': '西日本旅客鉄道', 'JR東海': '東海旅客鉄道', 'JR北海道': '北海道旅客鉄道', 'JR九州': '九州旅客鉄道', 'Osaka Metro': '大阪市高速電気軌道', 大阪メトロ: '大阪市高速電気軌道', 名古屋市: '名古屋市交通局' };
const lines = [], lineIdx = new Map();
const stopsOfLine = new Map(); // lineIdx → Set(nodeId)
for (const r of src.elements) {
  if (r.type !== 'relation') continue;
  const t = r.tags || {};
  // some relations have no operator (仙台市地下鉄): the network, else the city in the name
  const cityOp = /^(.+?市)(営)?(地下鉄|交通局)/.exec(nfkc(t['name:ja'] || t.name))?.[1];
  const op = nfkc(t.operator || t.network) || (cityOp ? `${cityOp}交通局` : '');
  if (!op || op.includes(';')) continue;
  const full = nfkc(t['name:ja'] || t.name);
  // '…線 各駅停車', '…線 快速', '…ライン(宇都宮=>…', '…線JC' → the line itself
  const base = full.split(/\s*[:：]\s*/)[0].replace(/\s*[(（].*$/, '').replace(/\s+\S*\s*(=>|→|⇒|->).*$/, '')
    .replace(/^名古屋市営(地下鉄)?(\d+号線)?(?=.+線)/, '')
    .replace(/\s*(各駅停車|各停|普通|快速急行|快速|急行|準急|特急|通勤快速|上り|下り|内回り|外回り)$/, '').replace(/([線ン])[A-Z]{1,3}$/, '$1').trim();
  const ref0 = nfkc(t.ref).split(/[;,]/)[0];
  const ref = /^[A-Z][A-Za-z]{0,2}$/.test(ref0) ? ref0 : ''; // a symbol (G, JY, Mb), not a name written into ref
  if (!base || SERVICE.test(base) || !LINEISH.test(base)) continue;
  // one line per operator + name (both directions, express and local). Not by line code: lines
  // that share a code (東武 TS: スカイツリーライン and 大師線) would merge under one name.
  const key = `${OPS[op] || op}|${base}`;
  if (!lineIdx.has(key)) {
    lineIdx.set(key, lines.length);
    lines.push({ n: base, op, ref: ref || '', c: t.colour || '', ko: nfkc(t['name:ko']) || undefined });
  }
  const li = lineIdx.get(key);
  const L = lines[li];
  if (!L.ref && ref) L.ref = ref;
  if (!L.c && t.colour) L.c = t.colour;
  // Nankai and JR use separate marks on their shared airport approach.
  if (base === '南海空港線' && /南海/.test(op)) {
    L.ref = 'NK';
    L.c = '#534AA8';
  }
  const set = stopsOfLine.get(li) || new Set();
  for (const m of r.members || []) if (m.type === 'node' && /^(stop|stop_entry_only|stop_exit_only|platform|)$/.test(m.role)) set.add(m.ref);
  stopsOfLine.set(li, set);
}

// ── stations: station nodes, then lines whose stop (or platform) of the same name is within 400 m ──
const raw = [];
for (const e of src.elements) {
  if (e.type !== 'node' || !/^(station|halt)$/.test(e.tags?.railway || '') || !e.tags?.name || e.lat == null) continue;
  // 千葉 as Koreans write it (치바); OSM's name:ko follows the word-initial rule (지바)
  raw.push({ name: stationKey(e.tags['name:ja'] || e.tags.name), ko: nfkc(e.tags['name:ko']).replace(/역$/, '').replace(/지바/g, /千葉|ちば/.test(e.tags.name || '') ? '치바' : '지바'), en: nfkc(e.tags['name:en']).replace(/ Station$/i, ''),
    lat: e.lat, lng: e.lon, lines: new Set() });
}
// grid for the station lookup
const CELL = 0.01, grid = new Map(), cell = (v) => Math.floor(v / CELL);
raw.forEach((st, i) => { const k = `${cell(st.lat)},${cell(st.lng)}`; (grid.get(k) || grid.set(k, []).get(k)).push(i); });
const near = (lat, lng) => {
  const out = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) out.push(...(grid.get(`${cell(lat) + a},${cell(lng) + b}`) || []));
  return out;
};
for (const [li, set] of stopsOfLine) {
  for (const id of set) {
    const n = nodes.get(id);
    if (!n || n.lat == null) continue;
    const nm = stationKey(n.tags?.['name:ja'] || n.tags?.name);
    let best = null, bestD = Infinity;
    for (const i of near(n.lat, n.lon)) {
      const st = raw[i], d = haversine([st.lat, st.lng], [n.lat, n.lon]);
      // same name within 400 m, or (stop without a name) the nearest station within 150 m
      if ((nm ? st.name === nm && d <= 400 : d <= 150) && d < bestD) { best = st; bestD = d; }
    }
    if (best) best.lines.add(li);
  }
}
// one station per name within 300 m (several operators' station nodes of one complex)
const merged = [];
for (const st of raw.filter((s) => s.lines.size)) {
  const m = merged.find((x) => x.name === st.name && haversine([x.lat, x.lng], [st.lat, st.lng]) <= 300);
  if (m) { st.lines.forEach((l) => m.lines.add(l)); m.ko ||= st.ko; m.en ||= st.en; m.pts.push([st.lat, st.lng]); }
  else merged.push({ ...st, lines: new Set(st.lines), pts: [[st.lat, st.lng]] });
}
// keep only lines some station uses, renumbered
const used = [...new Set(merged.flatMap((s) => [...s.lines]))].sort((a, b) => a - b);
const remap = new Map(used.map((li, i) => [li, i]));
const stations = merged.map((s) => {
  const lat = s.pts.reduce((t, p) => t + p[0], 0) / s.pts.length, lng = s.pts.reduce((t, p) => t + p[1], 0) / s.pts.length;
  return [s.name, s.ko || '', s.en || '', Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5, [...s.lines].map((l) => remap.get(l)).sort((a, b) => a - b)];
});
fs.writeFileSync(outFile, JSON.stringify({
  source: '© OpenStreetMap contributors (ODbL), via Overpass API', built: new Date().toISOString().slice(0, 10),
  lines: used.map((li) => lines[li]), stations,
}));
console.log(`lines ${used.length}, stations ${stations.length} → ${outFile} (${(fs.statSync(outFile).size / 1e3).toFixed(0)} KB)`);
for (const name of ['浅草', '上野', '新宿', '東京', '押上', '渋谷']) {
  const s = stations.filter((x) => x[0] === name);
  for (const x of s) console.log(name, x[1], '|', x[5].map((i) => `${used.map((li) => lines[li])[i].n}(${used.map((li) => lines[li])[i].ref})`).join(', '));
}
