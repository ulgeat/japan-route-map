// Prepares the official marks (icons/lines/*.svg, the operator logos of operators.js) at the sizes the app
// shows them. The files come with every shape and empty margin (JR 1.85:1, KEIO's word 17:1, a logo filling
// a quarter of its box), so one height for all made some huge and others specks.
//
//   icons/operators/fit/<id>.webp  one logo for the cards: its empty margin cut, drawn on a canvas H px high
//                                  at the size that gives every logo about the same area, so the page
//                                  needs only one CSS height
//   icons/operators/sprite.png     the same for the map's station names, all in one image (+ sprite.json)
//   icons/marks.webp               every line mark and logo, margin cut, for the station map's badges
//   (+ marks.json)                 { "<the icon path the app uses>": [x, y, width, height] }
//
//   npm i --no-save puppeteer-core && node tools/build-marks.mjs
//
// (CHROME=path/to/chrome to override the default Windows path.) Run again after adding or changing a mark.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = process.cwd();
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
globalThis.window = globalThis;
await import(pathToFileURL(path.join(root, 'operator-catalog.js')));
await import(pathToFileURL(path.join(root, 'operators.js')));
const ops = window.JRMOperators.definitions.filter((d) => d.logo).map((d) => ({ key: d.logo, id: d.id, svg: d.svg }));
// (the badges show a logo only for a line with no mark of its own: the companies that run lines)
const national = JSON.parse(fs.readFileSync(path.join(root, 'data/stations-national.json'), 'utf8'));
const running = new Set(national.lines.flatMap((L) => window.JRMOperators.identify(L.op, { knownOnly: true }).map((d) => d.id)).concat(['jre', 'jrc', 'jrw', 'jrq', 'jrh', 'jrs']));
for (const o of ops) o.badge = running.has(o.id);
const lines = fs.readdirSync(path.join(root, 'icons/lines')).filter((f) => f.endsWith('.svg')).map((f) => ({ key: `icons/lines/${f}`, svg: `icons/lines/${f}` }));

const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<p>'); return; }
  res.writeHead(200, { 'content-type': file.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(0);

const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new' });
try {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${server.address().port}/`);
  const out = await page.evaluate(async ({ ops, lines }) => {
    const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
    // the drawing without its empty margin, about 360 px on its longer side, and how much of it is painted
    async function drawing(url) {
      const text = await (await fetch('/' + url)).text();
      const tag = /<svg\b[^>]*>/.exec(text)?.[0];
      if (!tag) throw new Error('no svg');
      const vb = /viewBox=["']([^"']+)["']/.exec(tag)?.[1]?.trim().split(/[\s,]+/).map(Number);
      const wa = parseFloat(/\swidth=["']([\d.]+)/.exec(tag)?.[1]), ha = parseFloat(/\sheight=["']([\d.]+)/.exec(tag)?.[1]);
      const ratio = vb?.length === 4 && vb[3] ? vb[2] / vb[3] : wa && ha ? wa / ha : 1;
      const W = Math.round(ratio >= 1 ? 480 * Math.min(ratio, 4) : 480 * ratio), H = Math.round(W / ratio);
      const fixed = tag.replace(/\s(width|height)=("[^"]*"|'[^']*')/g, '').replace(/^<svg/, `<svg width="${W}" height="${H}"${vb ? '' : ` viewBox="0 0 ${wa || W} ${ha || H}"`}`);
      const img = new Image();
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text.replace(tag, fixed))}`;
      await img.decode();
      const c = canvas(W, H), g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, W, H);
      const d = g.getImageData(0, 0, W, H).data;
      let x0 = W, x1 = -1, y0 = H, y1 = -1, n = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 24) {
        n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      if (!n) throw new Error('empty');
      const w = x1 - x0 + 1, h = y1 - y0 + 1, t = canvas(w, h);
      t.getContext('2d').drawImage(c, x0, y0, w, h, 0, 0, w, h);
      return { c: t, w, h, ratio: w / h, fill: n / (w * h) };
    }
    // scaled down in halves, so thin strokes stay
    function scaled(src, w, h) {
      let c = src;
      while (c.width > w * 2 && c.height > h * 2) {
        const half = canvas(Math.ceil(c.width / 2), Math.ceil(c.height / 2));
        const g = half.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, half.width, half.height); c = half;
      }
      const o = canvas(w, h), g = o.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, w, h);
      return o;
    }
    // a logo on a canvas H high: a square one fills it, a wide one is lower (the same area), a filled
    // square block a little smaller, none over 2.8 H wide
    function fit(m, H) {
      let h = m.ratio > 1 ? H / Math.sqrt(m.ratio) : H;
      if (m.fill > 0.88 && m.ratio < 1.3) h *= 0.9;
      h = Math.min(h, 2.8 * H / m.ratio);
      const w = Math.max(1, Math.round(h * m.ratio)), hh = Math.max(1, Math.round(h)), c = canvas(w, H);
      c.getContext('2d').drawImage(scaled(m.c, w, hh), 0, Math.round((H - hh) / 2));
      return c;
    }
    function sheet(items, width, gap = 2) { // shelves of one height, widest first
      items.sort((a, b) => b.c.width - a.c.width);
      let x = 0, y = 0, row = 0;
      for (const it of items) {
        if (x + it.c.width > width) { x = 0; y += row + gap; row = 0; }
        it.x = x; it.y = y; x += it.c.width + gap; row = Math.max(row, it.c.height);
      }
      const c = canvas(width, y + row), g = c.getContext('2d');
      for (const it of items) g.drawImage(it.c, it.x, it.y);
      return c;
    }
    const failed = [], fits = [], small = [], marks = [];
    const B = 60, BADGE_MAX = 3; // the badge's marks, px high
    for (const it of [...ops, ...lines]) {
      let m;
      try { m = await drawing(it.svg); } catch (e) { failed.push(`${it.svg}: ${e.message}`); continue; }
      if (it.id) {
        fits.push({ id: it.id, img: fit(m, 72).toDataURL('image/webp', 0.9).split(',')[1] });
        small.push({ id: it.id, c: fit(m, 36) });
      }
      if (it.id && !it.badge) continue;
      const h = Math.max(1, Math.round(Math.min(B, B * BADGE_MAX / m.ratio)));
      marks.push({ key: it.key, c: scaled(m.c, Math.max(1, Math.round(h * m.ratio)), h) });
    }
    const s = sheet(small, 1024), k = sheet(marks, 2048);
    return { failed, fits,
      sprite: s.toDataURL('image/png').split(',')[1], spriteIndex: Object.fromEntries(small.map((i) => [i.id, { x: i.x, y: i.y, width: i.c.width, height: i.c.height }])),
      marks: k.toDataURL('image/webp', 0.8).split(',')[1], marksIndex: Object.fromEntries(marks.map((i) => [i.key, [i.x, i.y, i.c.width, i.c.height]])), size: [k.width, k.height] };
  }, { ops, lines });
  const write = (file, data) => { fs.writeFileSync(path.join(root, file), data); return `${file} ${Math.round(data.length / 1024)} KB`; };
  const dir = path.join(root, 'icons/operators/fit');
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
  let sum = 0;
  for (const f of out.fits) { const b = Buffer.from(f.img, 'base64'); sum += b.length; fs.writeFileSync(path.join(dir, `${f.id}.webp`), b); }
  console.log(`fit ${out.fits.length} logos ${Math.round(sum / 1024)} KB`);
  console.log(write('icons/operators/sprite.png', Buffer.from(out.sprite, 'base64')));
  write('icons/operators/sprite.json', JSON.stringify(out.spriteIndex));
  console.log(write('icons/marks.webp', Buffer.from(out.marks, 'base64')), out.size.join('x'), Object.keys(out.marksIndex).length, 'marks');
  write('icons/marks.json', JSON.stringify(out.marksIndex));
  if (out.failed.length) console.log(`failed: ${out.failed.join('; ')}`);
} finally {
  await browser.close();
  server.close();
}
