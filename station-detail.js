'use strict';
// Station detail map (PROTO): platforms, tracks, passages, stairs, lifts and exits around a station, drawn
// from the OSM fork's prebuilt tiles (data/station-detail/, read by station-tiles.js and its worker; ©
// OpenStreetMap contributors). The data is the fork's; the drawing is this file's own, after the way
// Korean map apps draw a station: the station's platforms and passages as one shape in its line's colour,
// exits as yellow numbered discs on its edge, facilities as small grey discs, the floor picker dimming the
// other floors.
//
//   JRMStationDetail.attach({ map, under, top, onFocus, lineInfo }) → { focus(station), destroy() }
//     under: the layer the shapes go below (the route lines), top: the one the labels go below,
//     lineInfo(line): { sym, name } of a line badge's line ("12": the app's line index, "jr:jre": a JR
//     company), null while the app's line data is not in yet
(() => {
  const SRC = 'jrm-station-detail';
  const W = (a, b, c) => ['interpolate', ['exponential', 1.6], ['zoom'], 16.5, a, 18, b, 20, c];
  const kind = (k) => ['==', ['get', 'kind'], k];
  const kinds = (k) => ['in', ['get', 'kind'], ['literal', k]];
  const geom = (g) => ['==', ['geometry-type'], g];
  const AREA = ['any', geom('Polygon'), geom('MultiPolygon')];
  const DEFAULT_COLOR = '#438ab4'; // the data's colour when OSM gives none
  const ON_TOP = Symbol('on top'); // add(): above every layer there is
  const STATION = '#3b82d6';        // a station whose line colour is not known
  // the station colour baked into the data (tools/bake-station-detail-colours.mjs: a platform's from the
  // track beside it, a passage's from the nearest platform), else the default
  const LC = ['coalesce', ['get', 'lc'], STATION];

  // ── images, drawn once on a canvas ──
  function canvas(w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); draw(g);
    return g.getImageData(0, 0, w, h);
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  // ── exit badges: a yellow disc with the number, drawn as an image per number (the page's font, exactly
  // centred, sharp at the screen's pixel ratio) instead of map text on a stretched icon ──
  const PR = Math.max(2, Math.ceil(window.devicePixelRatio || 1));
  const FONT = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif';
  // OSM's exit number as Korean, short enough for the badge: 北口 → 북, 南口2 → 남2, 北7 → 북7, EV専用 → EV,
  // "D1(1)" / "2(閉鎖中)" → D1 / 2, "The DIAMOND 南12" → 남12
  const DIRS = [['中央', '중앙'], ['北', '북'], ['南', '남'], ['東', '동'], ['西', '서']];
  // (a name, as JR's exits have instead of a number: "東口" → 동, "神田駅北口" → 북, "JR中央東口" → 중앙동)
  function exitText(ref) {
    let t = String(ref).normalize('NFKC').replace(/\(.*?\)/g, '').replace(/専用|出入口|出口|口|番/g, '').trim();
    t = t.replace(/^[A-Za-z]+(?:\s+[A-Za-z]+)*\s+(?=\S*[㐀-鿿])/, ''); // a building's name before it
    // (a name round it: its last direction or exit number, "新宿駅A1" → A1)
    if (/[぀-ヿ㐀-鿿]/.test(t.replace(/中央|北|南|東|西/g, ''))) t = /(?:中央|北|南|東|西)+[0-9A-Za-z-]*$|[A-Z]{1,2}\d+[a-z]?$/.exec(t)?.[0] || t;
    t = t.replace(/^JR\s*(?=\S)/, '');
    for (const [ja, ko] of DIRS) t = t.split(ja).join(ko);
    return /[぀-ヿ㐀-鿿]/.test(t) || !t ? '' : t.replace(/\s+/g, '');
  }
  const measure = document.createElement('canvas').getContext('2d');
  // key: the exit's text as the data has it (xk, baked from OSM's number or name), "!" after it if closed
  function exitBadge(key) {
    // (an exit with no number, or one that reads as nothing: the same disc, empty)
    const closed = key.endsWith('!'), text = closed ? key.slice(0, -1) : key;
    const size = text.length > 2 ? 9.5 : 10; // css px
    const m = measure;
    m.font = `700 ${size * PR}px ${FONT}`;
    const tw = text ? m.measureText(text).width / PR : 0;
    // a disc round up to two characters ("A4", "12", "북"), a capsule round more ("B12b", "3-1")
    const disc = text.length <= 2;
    const H = disc ? Math.max(18, Math.ceil(tw + 6)) : 17;
    const W = disc ? H : Math.max(H, Math.ceil(tw + 9));
    const pad = 2, w = (W + pad * 2) * PR, h = (H + pad * 2) * PR;
    return canvas(w, h, (g) => {
      g.scale(PR, PR);
      // a faint ring a little below for depth (cheaper than a blurred shadow)
      roundRect(g, pad - 0.6, pad - 0.2, W + 1.2, H + 1.4, (H + 1.4) / 2); g.fillStyle = 'rgba(0, 0, 0, 0.16)'; g.fill();
      roundRect(g, pad, pad, W, H, H / 2);
      g.fillStyle = closed ? '#d9dcdf' : '#ffd21f'; g.fill();
      g.lineWidth = 1; g.strokeStyle = closed ? '#9aa0a6' : 'rgba(60, 45, 0, 0.55)'; g.stroke();
      const ink = closed ? '#6b7076' : '#1d1d1d';
      if (!text) return;
      g.font = `700 ${size}px ${FONT}`; g.fillStyle = ink; g.textAlign = 'center';
      const mm = g.measureText(text);
      g.fillText(text, pad + W / 2, pad + H / 2 + (mm.actualBoundingBoxAscent - mm.actualBoundingBoxDescent) / 2);
    });
  }
  // a line's badge in a station, as Naver's map draws one: the line's mark (the app's own file, the one
  // the route cards show: `img`), else its symbol white on a disc of its colour with a white rim, and its
  // name under it in dark letters with a white edge (no box); a line with neither: its name in its colour
  // on a white tag with a rim of its colour (as "경의중앙")
  const BADGE_D = 26, BADGE_PAD = 3;
  function lineBadge(info, colour, img) {
    const sym = info?.sym || '', name = info?.name || '', col = colour || '#3b82d6';
    const m = measure, pad = BADGE_PAD;
    if (img) {
      const nameSize = 13.5, ratio = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1;
      const D = BADGE_D, Dw = Math.min(D * 3, Math.round(D * ratio));
      m.font = `800 ${nameSize * PR}px ${FONT}`;
      const nw = name ? m.measureText(name).width / PR : 0;
      // (a wide one is a company's logo, often in the platform's own colour: on a white tag)
      const tag = ratio > 1.15, Tw = tag ? Dw + 8 : Dw;
      const W = Math.max(Tw, Math.ceil(nw + 8)) + 2, H = D + (name ? 19 : 0);
      return canvas((W + pad * 2) * PR, (H + pad * 2) * PR, (g) => {
        g.scale(PR, PR);
        const cx = pad + W / 2;
        // (a soft shade lifts it off the platform's colour)
        g.save(); g.shadowColor = 'rgba(0, 0, 0, 0.35)'; g.shadowBlur = 3 * PR; g.shadowOffsetY = 0.8 * PR;
        if (tag) { roundRect(g, cx - Tw / 2, pad, Tw, D, 6); g.fillStyle = '#ffffff'; g.fill(); g.restore(); g.drawImage(img, cx - Dw / 2 + 1, pad + 3, Dw - 2, D - 6); }
        else { g.drawImage(img, cx - Dw / 2, pad, Dw, D); g.restore(); g.drawImage(img, cx - Dw / 2, pad, Dw, D); }
        if (!name) return;
        g.font = `800 ${nameSize}px ${FONT}`; g.textAlign = 'center';
        const mm = g.measureText(name), y = pad + D + 2 + mm.actualBoundingBoxAscent;
        g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = '#ffffff'; g.strokeText(name, cx, y);
        g.fillStyle = '#26292e'; g.fillText(name, cx, y);
      });
    }
    if (!sym) {
      const text = name || '노선', size = 13;
      m.font = `800 ${size * PR}px ${FONT}`;
      const tw = m.measureText(text).width / PR, H = 24, W = Math.ceil(tw + 14);
      return canvas((W + pad * 2) * PR, (H + pad * 2) * PR, (g) => {
        g.scale(PR, PR);
        roundRect(g, pad + 0.4, pad + 1, W, H, 7); g.fillStyle = 'rgba(0, 0, 0, 0.16)'; g.fill();
        roundRect(g, pad, pad, W, H, 7); g.fillStyle = '#ffffff'; g.fill();
        g.lineWidth = 2; g.strokeStyle = col; g.stroke();
        g.font = `800 ${size}px ${FONT}`; g.fillStyle = col; g.textAlign = 'center';
        const mm = g.measureText(text);
        g.fillText(text, pad + W / 2, pad + H / 2 + (mm.actualBoundingBoxAscent - mm.actualBoundingBoxDescent) / 2);
      });
    }
    const symSize = sym.length >= 3 ? 9.5 : sym.length === 2 ? 11 : 13.5, nameSize = 13.5;
    m.font = `800 ${symSize * PR}px ${FONT}`;
    const sw = m.measureText(sym).width / PR;
    m.font = `800 ${nameSize * PR}px ${FONT}`;
    const nw = name ? m.measureText(name).width / PR : 0;
    const D = BADGE_D, Dw = Math.max(D, Math.ceil(sw + 11));   // the disc (a capsule round "SMR")
    const nameH = name ? 19 : 0;
    const W = Math.max(Dw, Math.ceil(nw + 8)), H = D + nameH;
    return canvas((W + pad * 2) * PR, (H + pad * 2) * PR, (g) => {
      g.scale(PR, PR);
      const x0 = pad + (W - Dw) / 2, cx = pad + W / 2, cy = pad + D / 2;
      roundRect(g, x0 + 0.4, pad + 1, Dw, D, D / 2); g.fillStyle = 'rgba(0, 0, 0, 0.2)'; g.fill(); // a faint shade
      roundRect(g, x0, pad, Dw, D, D / 2); g.fillStyle = '#ffffff'; g.fill();                     // the rim
      roundRect(g, x0 + 2.5, pad + 2.5, Dw - 5, D - 5, (D - 5) / 2); g.fillStyle = col; g.fill();
      g.font = `800 ${symSize}px ${FONT}`; g.fillStyle = '#ffffff'; g.textAlign = 'center';
      let mm = g.measureText(sym);
      g.fillText(sym, cx, cy + (mm.actualBoundingBoxAscent - mm.actualBoundingBoxDescent) / 2);
      if (!name) return;
      g.font = `800 ${nameSize}px ${FONT}`;
      mm = g.measureText(name);
      const y = pad + D + 2 + mm.actualBoundingBoxAscent;
      g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = '#ffffff'; g.strokeText(name, cx, y);
      g.fillStyle = '#26292e'; g.fillText(name, cx, y);
    });
  }
  function addImages(map) {
    // facilities: a grey disc with a white glyph
    const icon = (name, glyph) => {
      if (map.hasImage(name)) return;
      map.addImage(name, canvas(40, 40, (g) => {
        g.beginPath(); g.arc(20, 20, 17, 0, Math.PI * 2); g.fillStyle = '#8b939b'; g.fill();
        g.lineWidth = 2; g.strokeStyle = '#ffffff'; g.stroke();
        g.strokeStyle = '#ffffff'; g.fillStyle = '#ffffff'; g.lineWidth = 2.6; g.lineCap = 'round'; g.lineJoin = 'round';
        glyph(g);
      }), { pixelRatio: 2 });
    };
    icon('jrm-sd-elevator', (g) => {
      roundRect(g, 12, 10, 16, 20, 2.5); g.lineWidth = 2.2; g.stroke();
      g.beginPath(); g.moveTo(20, 13); g.lineTo(23.5, 17.5); g.lineTo(16.5, 17.5); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(20, 27); g.lineTo(23.5, 22.5); g.lineTo(16.5, 22.5); g.closePath(); g.fill();
    });
    icon('jrm-sd-escalator', (g) => {
      g.beginPath(); g.moveTo(10, 27); g.lineTo(15, 27); g.lineTo(25, 14); g.lineTo(30, 14); g.stroke();
      g.beginPath(); g.arc(22.5, 10.5, 2, 0, Math.PI * 2); g.fill();
    });
    icon('jrm-sd-stairs', (g) => {
      g.beginPath(); g.moveTo(10, 28); g.lineTo(15, 28); g.lineTo(15, 23); g.lineTo(20, 23); g.lineTo(20, 18);
      g.lineTo(25, 18); g.lineTo(25, 13); g.lineTo(30, 13); g.stroke();
    });
    icon('jrm-sd-gate', (g) => {
      g.beginPath(); g.moveTo(14, 11); g.lineTo(14, 29); g.moveTo(26, 11); g.lineTo(26, 29); g.moveTo(14, 20); g.lineTo(26, 20); g.stroke();
    });
  }

  // OSM levels as Japanese floors: 0 → 1F, 1 → 2F, -1 → B1
  const floorName = (n) => (n >= 0 ? `${n + 1}F` : `B${-n}`);

  function attach({ map, under, top, onFocus, lineInfo }) {
    const client = window.JRMStationTiles.createWorkerClient({ workerURL: 'station-tiles-worker.js?v=1' });
    window.maplibregl.addProtocol('jrmstation', client.protocol); // (the library's, not the map's)
    map.addSource(SRC, { type: 'vector', tiles: ['jrmstation://detail/14/{x}/{y}'], minzoom: 14, maxzoom: 14, bounds: [122, 20, 154, 46],
      attribution: '역 상세지도 © OpenStreetMap contributors' });
    addImages(map);

    // the floor picked (null: every floor): its features at full strength, those OSM gives no floor (many
    // exits) half, the other floors' faint
    let level = null;
    const floorStrength = (full) => (level == null ? full : ['case',
      ['in', `|${level}|`, ['coalesce', ['get', 'floors'], '']], full,
      ['==', ['coalesce', ['get', 'floors'], ''], ''], full * 0.55,
      full * 0.2]);
    // faded in over 0.3 zoom levels from where it starts (a zoom curve must be the outermost expression, the floor test inside it)
    const strength = (full, from = 16.4) => ['interpolate', ['linear'], ['zoom'], from, 0, from + 0.3, floorStrength(full)];
    const layers = []; // [id, { paint property: full strength }, start]
    // (showFrom: where a layer on early only to have its tiles read becomes visible)
    const add = ({ fade, showFrom, ...spec }, before = under) => {
      const from = showFrom ?? spec.minzoom ?? 16.4;
      const paint = { ...spec.paint };
      for (const [prop, full] of Object.entries(fade || {})) paint[prop] = strength(full, from);
      map.addLayer({ source: SRC, 'source-layer': 'detail', ...spec, paint }, before === ON_TOP ? undefined : before);
      if (fade) layers.push([spec.id, fade, from]);
    };
    const repaint = () => { for (const [id, fade, from] of layers) for (const [prop, full] of Object.entries(fade)) map.setPaintProperty(id, prop, strength(full, from)); };

    // ── shapes (under the route lines) ──
    // the station's floor area: a faint wash of its colour
    // (on, unseen, from z15: the map then reads the detail tiles while zooming in, and they are ready at z16.4)
    add({ id: 'jrm-sd-area', type: 'fill', minzoom: 15, showFrom: 16.4, filter: ['all', kind('area'), AREA], fade: { 'fill-opacity': 0.12 },
      paint: { 'fill-color': LC } });
    // tracks: the line in its colour
    const trackColor = ['case', ['==', ['coalesce', ['get', 'color'], DEFAULT_COLOR], DEFAULT_COLOR], '#9aa4ae', ['get', 'color']];
    add({ id: 'jrm-sd-track', type: 'line', minzoom: 16.4, filter: kind('track'), fade: { 'line-opacity': 0.55 },
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': trackColor, 'line-width': W(1, 1.8, 3.5) } });
    // passages and stairs to the exits: lines in the station colour, lighter than the platforms; a way OSM
    // gives no floor (in the data: the pavements round a station, 神田's along 中央通り) thin and grey
    const walk = ['all', kinds(['corridor', 'stairs', 'escalator', 'elevator']), geom('LineString')];
    const outside = ['==', ['coalesce', ['get', 'floors'], ''], ''];
    add({ id: 'jrm-sd-walk', type: 'line', minzoom: 16.4, filter: walk, fade: { 'line-opacity': 0.7 },
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['case', outside, '#a7afb8', LC],
        'line-width': ['interpolate', ['linear'], ['zoom'], 16.4, ['case', outside, 1, 1.4], 18, ['case', outside, 2, 3.2], 20, ['case', outside, 4, 7]] } });
    // platforms: solid in the station colour (as areas, or a wide line where OSM draws one)
    add({ id: 'jrm-sd-platform', type: 'fill', minzoom: 16.4, filter: ['all', kind('platform'), AREA], fade: { 'fill-opacity': 0.85 },
      paint: { 'fill-color': LC } });
    // (a thin white edge keeps side-by-side platforms apart: 新宿 has a dozen)
    add({ id: 'jrm-sd-platform-edge', type: 'line', minzoom: 16.4, filter: ['all', kind('platform'), AREA], fade: { 'line-opacity': 0.9 },
      paint: { 'line-color': '#ffffff', 'line-width': W(0.5, 1, 1.6) } });
    add({ id: 'jrm-sd-platform-line', type: 'line', minzoom: 16.4, filter: ['all', kind('platform'), geom('LineString')], fade: { 'line-opacity': 0.85 },
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': LC, 'line-width': W(3, 8, 22) } });
    // lift shafts: grey like the facility icons
    add({ id: 'jrm-sd-lift', type: 'fill', minzoom: 17.5, filter: ['all', kind('elevator'), AREA], fade: { 'fill-opacity': 0.9 },
      paint: { 'fill-color': '#8b939b' } });

    // ── labels (above the route lines, below the station names) ──
    // (no `top`: on top of everything there is now; the station names come later, above them. An undefined
    // here would fall back to `under` and put the labels under the route lines and the shop icons.)
    const sym = (spec) => add({ ...spec, type: 'symbol' }, top || ON_TOP);
    // "5;6" → "5·6번선", white on the platform
    const ref = ['coalesce', ['get', 'ref'], ''], semi = ['index-of', ';', ref];
    const tracks = ['case', ['>=', semi, 0], ['concat', ['slice', ref, 0, semi], '·', ['slice', ref, ['+', semi, 1]]], ref];
    const platName = (placement, g) => sym({ id: `jrm-sd-platform-name-${placement}`, minzoom: 17.6,
      filter: ['all', kind('platform'), g, ['!=', ref, '']], fade: { 'text-opacity': 1 },
      layout: { 'text-field': ['concat', tracks, '번선'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 17.6, 10, 19, 12.5],
        'symbol-placement': placement, 'text-padding': 4, 'text-max-angle': 30 },
      paint: { 'text-color': '#ffffff', 'text-halo-color': LC, 'text-halo-width': 1.2 } });
    platName('point', AREA);
    platName('line-center', geom('LineString'));
    // facilities: small grey discs, close in
    sym({ id: 'jrm-sd-facility', minzoom: 18, filter: ['all', geom('Point'), kinds(['elevator', 'escalator', 'stairs', 'gate'])], fade: { 'icon-opacity': 1 },
      layout: { 'icon-image': ['concat', 'jrm-sd-', ['get', 'kind']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 18, 0.7, 20, 0.95], 'icon-padding': 2 },
      paint: {} });
    // the lines of each station: one badge per line where its platforms are (kind "line", baked into the
    // data: `line` = the app's line index or "jr:<company>", `lc` = the colour the platforms have)
    // (from z16.4 with the shapes; the disc on the platform, the name under it; a tag of no symbol centred)
    sym({ id: 'jrm-sd-line', minzoom: 16.4, filter: ['all', kind('line'), geom('Point')], fade: { 'icon-opacity': 1 },
      layout: { 'icon-image': ['concat', 'jrm-sd-l:', ['get', 'line'], '|', ['coalesce', ['get', 'lc'], '']],
        'icon-anchor': 'top', 'icon-offset': [0, -(BADGE_PAD + BADGE_D / 2)],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 16.4, 0.88, 18.5, 1.08], 'icon-padding': 2 },
      paint: {} });
    // exits: always drawn (overlapping other labels) from z16.8, the same yellow disc: with their number,
    // else the direction their name says (JR's: 東口 → 동), else empty (only those joined to the station)
    const hasRef = ['!=', ['coalesce', ['get', 'ref'], ''], ''];
    const named = ['in', '口', ['coalesce', ['get', 'label'], '']];
    const exitKey = ['coalesce', ['get', 'xk'], ''];
    // (each badge is drawn the first time the map asks for it: styleimagemissing below)
    sym({ id: 'jrm-sd-exit', minzoom: 16.8, filter: ['all', kind('entrance'), geom('Point'), ['any', hasRef, named, ['==', ['get', 'connected'], true]]],
      fade: { 'icon-opacity': 1 },
      layout: { 'icon-image': ['concat', 'jrm-sd-x:', exitKey], 'icon-size': ['interpolate', ['linear'], ['zoom'], 16.8, 0.88, 18.5, 1.08],
        'icon-allow-overlap': true, 'symbol-sort-key': ['length', exitKey] },
      paint: {} });
    // the line marks: the app's SVG files, each loaded once (an <img> → drawn into the badge's canvas)
    const marks = new Map(); // url → the image, null (failed) or a promise (loading)
    function markImage(url, then) {
      let m = marks.get(url);
      if (m === undefined) {
        const img = new Image();
        m = new Promise((done) => { img.onload = () => { marks.set(url, img); done(); }; img.onerror = () => { marks.set(url, null); done(); }; });
        marks.set(url, m);
        img.src = url;
      }
      if (m instanceof Promise) { m.then(then); return undefined; }
      return m;
    }
    const BLANK = { width: 1, height: 1, data: new Uint8Array(4) };
    let gone = false;
    // pending: badges asked before the app had its line data (drawn blank), or before it had the line's
    // Korean name (drawn without it): drawn again when it has, tried for half a minute
    const drawn = new Set(), pending = new Map(), givenUp = new Set(); // pending: id → tries
    let retry = null;
    const later2 = () => { if (!retry && pending.size && !gone) retry = setTimeout(() => { retry = null; redrawPending(); later2(); }, 2500); };
    // a line badge: nothing until the app knows the line and its mark is in, then the badge
    const lineImage = (id) => {
      const [line, colour] = id.slice(9).split('|');
      const info = lineInfo?.(line);
      if (!info || (info.wait && !givenUp.has(id))) { if (!pending.has(id)) pending.set(id, 0); later2(); if (!info) return BLANK; }
      else pending.delete(id);
      if (info.icon) {
        const img = markImage(info.icon, () => swap(id));
        if (img === undefined) return BLANK;
        if (img) return lineBadge(info, colour, img);
      }
      return lineBadge(info, colour);
    };
    // (a new size: remove and add; each makes the map lay its labels out again, so the badges whose marks
    // came in go together, once the map is still)
    const replace = (id) => { if (gone) return; if (map.hasImage(id)) map.removeImage(id); map.addImage(id, lineImage(id), { pixelRatio: PR }); };
    const swaps = new Set();
    let swapTimer = null;
    const flushSwaps = () => {
      swapTimer = null;
      if (gone) return;
      if (map.isMoving()) { map.once('moveend', flushSwaps); return; }
      for (const id of swaps) replace(id);
      swaps.clear();
    };
    const swap = (id) => { swaps.add(id); if (!swapTimer) swapTimer = setTimeout(flushSwaps, 120); };
    const onMissing = (e) => {
      if (!e.id || map.hasImage(e.id)) return;
      if (e.id.startsWith('jrm-sd-x:')) { map.addImage(e.id, exitBadge(e.id.slice(9)), { pixelRatio: PR }); drawn.add(e.id); }
      else if (e.id.startsWith('jrm-sd-l:')) { map.addImage(e.id, lineImage(e.id), { pixelRatio: PR }); drawn.add(e.id); }
    };
    const redrawPending = () => {
      for (const [id, tries] of [...pending]) {
        const info = lineInfo?.(id.slice(9).split('|')[0]);
        if (info && !info.wait) { pending.delete(id); swap(id); }
        else if (tries >= 12) { pending.delete(id); givenUp.add(id); if (info) swap(id); }
        else pending.set(id, tries + 1);
      }
    };
    map.on('styleimagemissing', onMissing);
    // the exit badges most stations use (the data's 80 commonest texts: 92% of its exits), drawn a few at
    // a time while the page is idle, so zooming in to the exits draws hardly any
    const COMMON = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '21',
      'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7',
      '남', '북', '동', '서', '중앙', '남1', '남2', '북1', '북2', '동1', '동2', '서1', '서2', '1a', '1b', '2a', '2b', '3a', '3b', 'A', 'B', 'C', 'D1', 'D2', 'E1', 'E2', '2-B'];
    const idle = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 8 }), 200));
    let drawnAhead = 0;
    const drawAhead = (dl) => {
      if (gone) return;
      while (drawnAhead < COMMON.length && dl.timeRemaining() > 2) {
        const id = `jrm-sd-x:${COMMON[drawnAhead++]}`;
        if (!map.hasImage(id)) { map.addImage(id, exitBadge(id.slice(9)), { pixelRatio: PR }); drawn.add(id); }
      }
      if (drawnAhead < COMMON.length) idle(drawAhead);
    };
    document.fonts?.ready.then(() => idle(drawAhead));
    // badges drawn before the page's font came in: again in it
    document.fonts?.load(`700 11px ${FONT}`).then(() => {
      if (gone) return;
      for (const id of drawn) if (map.hasImage(id)) { map.removeImage(id); map.addImage(id, id.startsWith('jrm-sd-l:') ? lineImage(id) : exitBadge(id.slice(9)), { pixelRatio: PR }); }
    }).catch(() => {});

    // ── the basemap's own station drawing, which the detail replaces from z17 ──
    // its underground walkways (the detail's passages instead), the walkway number boxes ("京王 新宿駅;
    // 地下2階;2番線" as a road shield) and station-inside names, and the app's old exit labels
    const also = (id, cond) => { if (map.getLayer(id)) { const f = map.getFilter(id); map.setFilter(id, f ? ['all', f, cond] : cond); } };
    if (map.getLayer('tunnel_path_pedestrian')) map.setLayerZoomRange('tunnel_path_pedestrian', map.getLayer('tunnel_path_pedestrian').minzoom ?? 0, 17);
    for (const id of ['highway-shield-non-us', 'highway-shield-us-interstate', 'highway-shield-us-other']) also(id, ['!=', ['get', 'class'], 'path']);
    const INSIDE = ['駅', '番線', '階', '改札', '出口', '出入口', 'ホーム', 'のりかえ', '乗換', 'コンコース', '通路'];
    also('highway-name-path', ['!', ['any', ...INSIDE.map((w) => ['in', w, ['coalesce', ['get', 'name'], '']])]]);
    if (map.getLayer('jrm-exits')) map.setLayoutProperty('jrm-exits', 'visibility', 'none');

    // ── floor picker: the floors in view, close in ──
    const picker = document.createElement('div');
    picker.className = 'sd-floors'; picker.hidden = true;
    picker.setAttribute('role', 'group'); picker.setAttribute('aria-label', '층');
    map.getContainer().append(picker);
    let floorsKey = '';
    function floorsInView() {
      const set = new Set();
      // (platforms and passages carry every floor there is; the other layers add nothing)
      for (const f of map.queryRenderedFeatures({ layers: ['jrm-sd-platform', 'jrm-sd-walk'] })) {
        for (const x of String(f.properties.floors || '').split('|')) if (/^-?\d+$/.test(x)) set.add(Number(x));
      }
      return [...set].filter((n) => n >= -6 && n <= 8).sort((a, b) => b - a);
    }
    function drawPicker() {
      const floors = map.getZoom() >= 17 ? floorsInView() : [];
      if (level != null && !floors.includes(level)) floors.push(level), floors.sort((a, b) => b - a);
      const key = `${floors.join(',')}|${level}`;
      picker.hidden = floors.length < 2;
      if (key === floorsKey) return;
      floorsKey = key;
      const btn = (label, value, title) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = label; b.title = title;
        b.setAttribute('aria-pressed', String(level === value));
        b.addEventListener('click', () => { level = level === value ? null : value; repaint(); floorsKey = ''; drawPicker(); });
        return b;
      };
      picker.replaceChildren(...floors.map((n) => btn(floorName(n), n, `${floorName(n)}만 진하게`)), btn('전체', null, '모든 층'));
    }

    // the floors once tiles come in (and again as more come), not while the map moves
    let timer = null;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (!map.isMoving()) drawPicker(); }, 300);
    };
    const onData = (e) => { if (e.sourceId === SRC && e.isSourceLoaded) later(); };

    // ── data ahead: the groups around the middle of the view, once the map stops close in ──
    let lastAhead = '';
    const ahead = () => {
      if (map.getZoom() < 15.5) return;
      const c = map.getCenter(), key = `${c.lng.toFixed(3)},${c.lat.toFixed(3)}`;
      if (key === lastAhead) return;
      lastAhead = key;
      client.prefetch(c.lng, c.lat).catch(() => {});
    };
    // the line badges placed first, before the station names and shop icons added after them (a badge
    // under the station name's logos was dropped)
    const raise = () => { const o = map.getLayersOrder?.(); if (o && o[o.length - 1] !== 'jrm-sd-line' && map.getLayer('jrm-sd-line')) map.moveLayer('jrm-sd-line'); };
    raise();
    const onMoveEnd = () => { raise(); later(); ahead(); redrawPending(); };
    map.on('moveend', onMoveEnd);
    map.on('sourcedata', onData);

    // ── a tap on an exit or facility: what OSM says about it ──
    let popup = null;
    const click = (e) => {
      const f = e.features?.[0];
      if (!f) return;
      const p = f.properties, floors = String(p.floors || '').split('|').filter((x) => /^-?\d+$/.test(x)).map(Number);
      const lines = [floors.length ? floors.map(floorName).join('·') : '층 정보 없음'];
      if (p.wheelchair) lines.push(`휠체어 ${({ yes: '가능', no: '불가', limited: '일부 가능', designated: '전용' })[p.wheelchair] || p.wheelchair}`);
      // the title in Korean from the number and kind (OSM's own label is often the Japanese name:
      // "新宿駅A1出入口", "JR中央東口")
      const key = p.ref || (p.kind === 'entrance' && /口/.test(p.label || '') ? p.label : '');
      const num = p.kind === 'entrance' ? String(p.xk || '').replace(/!$/, '') : key ? exitText(key) : '';
      const title = p.kind === 'entrance' ? `${num ? `${num} ` : ''}출구${String(p.xk || '').endsWith('!') ? ' (폐쇄)' : ''}`
        : `${({ elevator: '엘리베이터', escalator: '에스컬레이터', stairs: '계단', gate: '개찰구' })[p.kind] || '시설'}${num ? ` ${num}` : ''}`;
      const box = document.createElement('div'); box.className = 'sd-pop';
      const b = document.createElement('b'); b.textContent = title;
      const s = document.createElement('span'); s.textContent = lines.join(' · ');
      box.append(b, s);
      popup?.remove();
      popup = new window.maplibregl.Popup({ closeButton: false, offset: 12, maxWidth: '240px' }).setLngLat(e.lngLat).setDOMContent(box).addTo(map);
    };
    for (const id of ['jrm-sd-exit', 'jrm-sd-facility']) {
      map.on('click', id, click);
      map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
    }

    return {
      focus(st) { onFocus?.(); client.prefetch(st[4], st[3]).catch(() => {}); map.easeTo({ center: [st[4], st[3]], zoom: 18.3, duration: 900 }); },
      destroy() {
        clearTimeout(timer); popup?.remove(); picker.remove();
        gone = true; clearTimeout(retry); clearTimeout(swapTimer);
        map.off('moveend', onMoveEnd); map.off('sourcedata', onData); map.off('styleimagemissing', onMissing);
        client.destroy?.();
      },
    };
  }

  window.JRMStationDetail = { attach };
})();
