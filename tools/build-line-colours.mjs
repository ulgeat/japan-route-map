// Each line's colour as the app draws it (app.js lineColor: the line's feed or OSM colour put through
// styleRoute, so a line with a mark gets its mark's colour), for bake-station-detail-colours.mjs to colour
// the station detail map's platforms the same as their badges and the route cards.
//
//   npm i --no-save puppeteer-core && node tools/build-line-colours.mjs
//
// Serves the site from here, opens it in Chrome (headless, no Google requests) and asks the page
// (window.__jrmLines, with ?debug). Writes tools/line-colours.json: { built, c: [colour per line index] }.
// Run again after data/stations-national.json, data/line-shapes.json or the app's colour rules change.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import puppeteer from 'puppeteer-core';

const root = process.cwd();
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.pbf': 'application/x-protobuf', '.gz': 'application/gzip' };
const server = http.createServer((req, res) => {
  const file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await puppeteer.launch({ executablePath: chrome, headless: 'new' });
try {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', (r) => (/googleapis|gstatic|transitous|workers\.dev/.test(r.url()) ? r.abort() : r.continue()));
  await page.goto(`http://127.0.0.1:${port}/?debug`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__jrmLines === 'function', { timeout: 120000 });
  const c = await page.evaluate(() => window.__jrmLines());
  fs.writeFileSync(path.join(root, 'tools/line-colours.json'), JSON.stringify({ built: new Date().toISOString().slice(0, 10), c }));
  console.log(`${c.length} line colours`);
} finally {
  await browser.close();
  server.close();
}
