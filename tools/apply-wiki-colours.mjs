// Colours of the lines the feeds and OSM give none for, into `c` of data/stations-national.json: without one
// the station map's platforms, the line cards and rides showed the app's default blue (3,262 platforms).
//
//   node tools/apply-wiki-colours.mjs      (then build-line-colours.mjs and bake-station-detail-colours.mjs)
//
// tools/line-colours-wiki.json: line name → [Japanese Wikipedia article, its infobox's 路線色]. Only a line with
// no colour of its own is changed. Run again after stations-national.json is rebuilt.
import fs from 'node:fs';
import path from 'node:path';

const file = path.join(process.cwd(), 'data/stations-national.json');
const wiki = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tools/line-colours-wiki.json'), 'utf8')).lines;
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
let changed = 0;
for (const L of data.lines) {
  const c = wiki[L.n]?.[1];
  if (c && !L.c) { L.c = c; changed++; }
}
fs.writeFileSync(file, JSON.stringify(data));
console.log(`${changed} lines given a colour`);
