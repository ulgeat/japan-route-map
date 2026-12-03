// Packs every operator mark (operators.js + operator-catalog.js) into one image for the map:
//   icons/operators/sprite.png + sprite.json  { "<operator id>": { x, y, width, height } }
// The map registers them once (addImage per mark) instead of fetching and rasterising ~190 SVG files
// (4.7 MB, a few embed photos) as stations come into view. Marks are drawn H px high, at most 4:1.
//
// Run from the repository root, with Chrome and puppeteer-core available:
//   npm i --no-save puppeteer-core && node tools/build-operator-sprite.mjs
// (CHROME=path/to/chrome to override the default Windows path.) Re-run after adding or changing marks.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const H = 36, MAX_RATIO = 4, SHEET_W = 1024, GAP = 2;
const root = process.cwd();
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

globalThis.window = globalThis;
await import(path.join(root, 'operator-catalog.js').replace(/\\/g, '/').replace(/^/, 'file:///'));
await import(path.join(root, 'operators.js').replace(/\\/g, '/').replace(/^/, 'file:///'));
const ops = window.JRMOperators.definitions.filter((d) => d.logo);

// a tiny static server so the page can fetch the SVG files
const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(root) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': file.endsWith('.svg') ? 'image/svg+xml' : 'text/html' });
  fs.createReadStream(file).pipe(res);
}).listen(0);
const base = `http://localhost:${server.address().port}/`;

const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new' });
const page = await browser.newPage();
await page.goto(base + 'index.html');
const out = await page.evaluate(async ({ ops, H, MAX_RATIO, SHEET_W, GAP }) => {
  // the same sizing as app.js svgImage: explicit size from the viewBox, letterboxed in at most 4:1
  async function raster(url) {
    const text = await (await fetch(url)).text();
    const tag = /<svg\b[^>]*>/.exec(text)?.[0];
    if (!tag) throw new Error('no svg');
    const vb = /viewBox="([^"]+)"/.exec(tag)?.[1]?.trim().split(/[\s,]+/).map(Number);
    const wa = parseFloat(/\bwidth="([\d.]+)/.exec(tag)?.[1]), ha = parseFloat(/\bheight="([\d.]+)/.exec(tag)?.[1]);
    const ratio = vb?.length === 4 && vb[3] ? vb[2] / vb[3] : wa && ha ? wa / ha : 1;
    const W = Math.max(1, Math.round(H * Math.min(ratio, MAX_RATIO)));
    const fixed = tag.replace(/\s(width|height)="[^"]*"/g, '').replace(/^<svg/, `<svg width="${W}" height="${H}"${vb ? '' : ` viewBox="0 0 ${wa || W} ${ha || H}"`}`);
    const img = new Image();
    img.src = URL.createObjectURL(new Blob([text.replace(tag, fixed)], { type: 'image/svg+xml' }));
    await img.decode();
    return { img, W };
  }
  const items = [], failed = [];
  for (const op of ops) {
    try { items.push({ id: op.id, ...(await raster(op.logo)) }); } catch (e) { failed.push(op.id); }
  }
  // shelf packing, widest first
  items.sort((a, b) => b.W - a.W);
  let x = 0, y = 0;
  for (const it of items) {
    if (x + it.W > SHEET_W) { x = 0; y += H + GAP; }
    it.x = x; it.y = y; x += it.W + GAP;
  }
  const c = document.createElement('canvas');
  c.width = SHEET_W; c.height = y + H;
  const g = c.getContext('2d');
  const index = {};
  for (const it of items) { g.drawImage(it.img, it.x, it.y, it.W, H); index[it.id] = { x: it.x, y: it.y, width: it.W, height: H }; }
  return { png: c.toDataURL('image/png').split(',')[1], index, failed, size: [c.width, c.height] };
}, { ops: ops.map((o) => ({ id: o.id, logo: o.logo })), H, MAX_RATIO, SHEET_W, GAP });
await browser.close();
server.close();

fs.writeFileSync(path.join(root, 'icons/operators/sprite.png'), Buffer.from(out.png, 'base64'));
fs.writeFileSync(path.join(root, 'icons/operators/sprite.json'), JSON.stringify(out.index));
console.log(`sprite ${out.size.join('x')}, ${Object.keys(out.index).length} marks, ${Math.round(Buffer.from(out.png, 'base64').length / 1024)} KB`, out.failed.length ? `failed: ${out.failed.join(', ')}` : '');
