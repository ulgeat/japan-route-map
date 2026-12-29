// Station-number signs: the companies' own, one file per station on Wikimedia Commons ("JR JO-21 station
// number.png", "Tokyo Metro station F-15.svg"). Writes station-signs.js, the list the app reads: for each
// sign '' if it is kept here (icons/stations/<symbol>-<number>.webp, cut to the sign, with CREDITS.md), else
// the file's path on Commons, which the app loads itself.
//
//   npm i --no-save puppeteer-core && node tools/build-station-signs.mjs <folder for the downloads>
//
// By default it only fetches the list, and packs whatever previews are already in the folder. --download gets
// the missing previews (250 px, one at a time): Commons refuses that (429, "does not comply with our robot
// policy", https://w.wiki/4wjs) unless the client says who it is: set CONTACT to an address to be reached at.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = process.cwd(), cache = process.argv[2];
if (!cache) throw new Error('usage: node tools/build-station-signs.mjs <folder for the downloads>');
fs.mkdirSync(cache, { recursive: true });
// app.js STATION_ICON_SETS: the symbols, how Commons names the files, and the company's prefix where another
// company uses the same symbol (札幌 H and 東京メトロ H, 名鉄 ST and 西武 ST)
const SETS = [
  [['G', 'M', 'Mb', 'H', 'T', 'C', 'Y', 'Z', 'N', 'F'], (s, n) => `Tokyo Metro station ${s}-${n}.svg`],
  [['TS', 'TI', 'TN', 'TJ', 'TD'], (s, n) => `Tobu station ${s}-${n}.svg`],
  [['KO', 'IN'], (s, n) => `Keio station ${s}-${n}.svg`],
  [['OH', 'OE', 'OT'], (s, n) => `Odakyu station ${s}-${n}.svg`],
  [['A', 'I', 'S', 'E'], (s, n) => `Toei Subway station ${s}-${n}.svg`],
  [['TY', 'DT', 'MG', 'OM', 'IK', 'TM', 'SG', 'SH', 'KD'], (s, n) => `Tokyu station ${s}-${n}.svg`],
  [['MM'], (s, n) => `Minatomirai station ${s}-${n}.svg`],
  [['MO'], (s, n) => `Tokyo Monorail ${s}-${n} station number.png`],
  [['JY', 'JC', 'JB', 'JK', 'JA', 'JS', 'JE', 'JJ', 'JT', 'JO', 'JU', 'JH', 'JN', 'JL', 'JM', 'JI'], (s, n) => `JR ${s}-${n} station number.png`],
  [['EN', 'SO', 'HS', 'NS', 'SA', 'SL', 'CD', 'KK', 'KS', 'U'], (s, n) => `${s}-${n} station number.png`],
  [['SMR'], (s, n) => `Shonan SMR${Number(n)}.svg`],
  [['SI', 'SS', 'SK', 'ST', 'SW', 'SY'], (s, n) => `${s}-${n}.svg`], // 西武
  [['TR', 'R', 'SR'], (s, n) => `${s}-${n}.png`], // 東葉高速, りんかい線, 埼玉高速
  [['WK'], (s, n) => `Watarase Keikoku Railway station icon ${Number(n)}.svg`],
  [['NK'], (s, n) => `Nankai ${s}${n} station number.png`],
  [['SB'], (s, n) => `Semboku ${s}${n} station number.png`],
  [['B', 'G'], (s, n) => `${s}-${n} station number.png`, 'yokohama-'],
  [['H', 'N', 'T'], (s, n) => `Sapporo Station ${s}${n}.svg`, 'sapporo-'],
  [['NH', 'TK', 'TA', 'KC', 'CH', 'GN', 'TT', 'MY', 'MU', 'TH', 'ST', 'TB', 'IY', 'BS', 'CE', 'HM', 'KM', 'KG'], (s, n) => `MSN-${s}${n}.svg`, 'meitetsu-'],
  [['F', 'O', 'N', 'P', 'B'], (s, n) => `${s}${n} kintetsu.png`, 'kintetsu-'], // (only some lines are there)
];
const top = {}; // the highest number each symbol has (station-codes.json)
for (const x of JSON.parse(fs.readFileSync(path.join(root, 'data/station-codes.json'), 'utf8')).s) {
  for (const code of x[2].split(' ')) { const m = /^([A-Za-z]{1,3})-?(\d{1,2})$/.exec(code); if (m) top[m[1]] = Math.max(top[m[1]] || 0, +m[2]); }
}
const wanted = new Map(); // Commons file → "JO-21"
for (const [syms, name, pre = ''] of SETS) for (const s of syms) {
  for (let i = 1; i <= Math.min(99, Math.max(top[s] || 37, 12) + 3); i++) { const n = String(i).padStart(2, '0'); wanted.set(name(s, n), `${pre}${s}-${n}`); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  for (let k = 0; k < 40; k++) {
    const r = await fetch(url, { headers: { 'user-agent': `transit-map-icon-lookup/1.0${process.env.CONTACT ? ` (${process.env.CONTACT})` : ''}` } }).catch(() => null);
    if (r?.ok) return Buffer.from(await r.arrayBuffer());
    if (r?.status === 404) return null;
    const wait = Number(r?.headers.get('retry-after')) || 30;
    console.log(r?.status, `waiting ${wait} s`);
    await sleep((wait + 1) * 1000);
  }
  throw new Error('Commons keeps refusing: run again later');
}
const infoFile = path.join(cache, 'info.json');
const info = fs.existsSync(infoFile) ? JSON.parse(fs.readFileSync(infoFile, 'utf8')) : {}; // name → file, null for none
const names = [...wanted.keys()].filter((x) => info[x] === undefined);
if (names.length) {
  for (let i = 0; i < names.length; i += 50) {
    const q = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo', iiprop: 'url|size|extmetadata',
      iiextmetadatafilter: 'LicenseShortName|Artist', redirects: '1', titles: names.slice(i, i + 50).map((x) => `File:${x}`).join('|') });
    const { query } = JSON.parse(await get(`https://commons.wikimedia.org/w/api.php?${q}`));
    const from = Object.fromEntries((query.redirects || []).map((x) => [x.to, x.from]));
    for (const p of query.pages) {
      const ii = p.imageinfo?.[0];
      if (ii) info[(from[p.title] || p.title).slice(5)] = { file: p.title.slice(5), url: ii.url.split('?')[0], w: ii.width, lic: ii.extmetadata?.LicenseShortName?.value || '',
        by: String(ii.extmetadata?.Artist?.value || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) };
    }
    for (const x of names.slice(i, i + 50)) info[x] ??= null;
    await sleep(1500);
  }
  fs.writeFileSync(infoFile, JSON.stringify(info));
}
const local = (name) => path.join(cache, name.replace(/ /g, '_') + (/\.svg$/.test(name) ? '.png' : ''));
const preview = ({ url, w }) => (/\.png$/.test(url) && w <= 250 ? url
  : `${url.replace('/commons/', '/commons/thumb/')}/250px-${url.split('/').pop()}${/\.svg$/.test(url) ? '.png' : ''}`);
const download = process.argv.includes('--download');
if (download && !process.env.CONTACT) throw new Error('set CONTACT (Commons robot policy)');
if (download) for (const [name, x] of Object.entries(info)) {
  if (!x || !wanted.has(name) || (fs.existsSync(local(name)) && fs.statSync(local(name)).size)) continue;
  const data = await get(preview(x));
  if (data) fs.writeFileSync(local(name), data);
  await sleep(800); // (two at a time, or faster, soon meets 429)
}

const server = http.createServer((req, res) => {
  const name = decodeURIComponent(req.url.slice(1)), file = path.join(cache, path.basename(name));
  if (!name || !fs.existsSync(file)) { res.writeHead(name ? 404 : 200, { 'content-type': 'text/html' }); res.end('<p>'); return; }
  res.writeHead(200, { 'content-type': 'image/png' });
  res.end(fs.readFileSync(file));
}).listen(0);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
const dir = path.join(root, 'icons/stations');
fs.mkdirSync(dir, { recursive: true });
const credits = new Map();
let made = 0, bytes = 0;
const failed = [];
try {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${server.address().port}/`);
  const jobs = [...wanted].filter(([name]) => info[name] && fs.existsSync(local(name)) && fs.statSync(local(name)).size);
  for (let i = 0; i < jobs.length; i += 40) {
    const part = jobs.slice(i, i + 40);
    const out = await page.evaluate((files) => Promise.all(files.map(async (f) => {
      try {
        const img = new Image(); img.src = `/${encodeURIComponent(f)}`; await img.decode();
        const k = 480 / Math.max(img.naturalWidth, img.naturalHeight), W = Math.round(img.naturalWidth * k), H = Math.round(img.naturalHeight * k);
        const make = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
        let c = make(W, H), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, W, H);
        // the sign's own box: past the empty (or plain white) margin
        const d = g.getImageData(0, 0, W, H).data, at = (x, y) => { const o = (y * W + x) * 4; return d[o + 3] > 40 && Math.min(d[o], d[o + 1], d[o + 2]) < 236; };
        let x0 = W, x1 = -1, y0 = H, y1 = -1;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (at(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        let w = x1 - x0 + 1, h = y1 - y0 + 1;
        if (w < 40 || h < 40) return null;
        const cut = make(w, h); g = cut.getContext('2d', { willReadFrequently: true }); g.drawImage(c, x0, y0, w, h, 0, 0, w, h); c = cut;
        // a round sign on an opaque white square: the white outside it, from the corners in, made clear
        const px = g.getImageData(0, 0, w, h), q = px.data, todo = [0, w - 1, (h - 1) * w, h * w - 1];
        while (todo.length) {
          const i = todo.pop(), o = i * 4;
          if (q[o + 3] < 250 || Math.min(q[o], q[o + 1], q[o + 2]) < 236) continue;
          q[o + 3] = 0;
          const x = i % w;
          if (x) todo.push(i - 1); if (x < w - 1) todo.push(i + 1); if (i >= w) todo.push(i - w); if (i < w * (h - 1)) todo.push(i + w);
        }
        g.putImageData(px, 0, 0);
        const s = 72 / Math.max(w, h), tw = Math.round(w * s), th = Math.round(h * s);
        while (c.width > tw * 2) { const half = make(Math.ceil(c.width / 2), Math.ceil(c.height / 2)), hg = half.getContext('2d'); hg.imageSmoothingQuality = 'high'; hg.drawImage(c, 0, 0, half.width, half.height); c = half; }
        const o = make(tw, th), og = o.getContext('2d'); og.imageSmoothingQuality = 'high'; og.drawImage(c, 0, 0, tw, th);
        return o.toDataURL('image/webp', 0.9).split(',')[1];
      } catch { return null; }
    })), part.map(([name]) => path.basename(local(name))));
    out.forEach((data, k) => {
      const [name, id] = part[k];
      if (!data) { failed.push(name); return; }
      const b = Buffer.from(data, 'base64');
      fs.writeFileSync(path.join(dir, `${id}.webp`), b); made++; bytes += b.length;
      const x = info[name], key = `${x.lic}\t${x.by}`;
      (credits.get(key) || credits.set(key, []).get(key)).push([id, x.file]);
    });
  }
} finally {
  await browser.close();
  server.close();
}
const list = {};
for (const [name, id] of wanted) {
  if (!info[name]) continue;
  list[id] = fs.existsSync(path.join(dir, `${id}.webp`)) ? '' : decodeURIComponent(info[name].url.split('/commons/')[1]);
}
fs.writeFileSync(path.join(root, 'station-signs.js'), `// Built by tools/build-station-signs.mjs: the station-number signs there are ('' = icons/stations/, else on Commons)\nwindow.JRMStationSigns = ${JSON.stringify(list).replace(/","/g, '",\n"')};\n`);
const link = (f) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(f.replace(/ /g, '_'))}`;
fs.writeFileSync(path.join(dir, 'CREDITS.md'), `# 역 번호 표지 출처\n\nWikimedia Commons의 역별 표지 파일을 여백만 잘라 높이 72px 안으로 줄인 것(\`tools/build-station-signs.mjs\`). CC BY-SA 파일을 줄인 것도 같은 조건으로 쓴다.\n\n${
  [...credits].sort().map(([key, list]) => { const [lic, by] = key.split('\t'); return `## ${lic || '조건 미기재'}, 저작자: ${by || '미기재'}\n\n${list.map(([id, f]) => `[${id}](${link(f)})`).join(' · ')}\n`; }).join('\n')}`);
console.log(`${made} signs, ${Math.round(bytes / 1024)} KB`, failed.length ? `failed: ${failed.join(', ')}` : '');
