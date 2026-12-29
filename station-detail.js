'use strict';
// Station detail map (PROTO): platforms, tracks, passages, stairs, lifts and exits around a station, drawn
// from the OSM fork's prebuilt tiles (data/station-detail/, read by station-tiles.js and its worker; ©
// OpenStreetMap contributors). The data is the fork's; the drawing is this file's own, after the way
// Korean map apps draw a station: the station's platforms and passages as one shape in its line's colour,
// exits as yellow numbered discs on its edge, facilities as small grey discs, the floor picker dimming the
// other floors.
//
//   JRMStationDetail.attach({ map, under, top, onFocus, onLine, lineInfo }) → { focus(station), destroy() }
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
  const badgeCanvas = document.createElement('canvas');
  const badgeContext = badgeCanvas.getContext('2d', { willReadFrequently: true });
  function canvas(w, h, draw) {
    badgeCanvas.width = w; badgeCanvas.height = h;
    draw(badgeContext);
    return badgeContext.getImageData(0, 0, w, h);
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
  // the route cards show: `img`) and its name under it in dark letters with a white edge (no box); with no
  // mark file, or while it loads: its name in its colour on a white tag. No sign is ever imitated here.
  const BADGE_D = 26, BADGE_PAD = 3;
  const ratioOf = (img) => (img.naturalWidth || img.width) / (img.naturalHeight || img.height) || 1;
  function lineBadge(info, colour, img) {
    const sym = info?.sym || '', name = info?.name || '', col = colour || '#3b82d6';
    const m = measure, pad = BADGE_PAD;
    if (img) {
      const nameSize = 13.5, ratio = ratioOf(img);
      // (a logo on a tag: about the same area whatever its shape, never squeezed)
      const D = BADGE_D, tag = ratio > 1.15, Lh = Math.min(D - 6, Math.sqrt(540 / ratio), 62 / ratio);
      const Dw = tag ? Math.round(Lh * ratio) : Math.round(D * ratio);
      m.font = `800 ${nameSize * PR}px ${FONT}`;
      const nw = name ? m.measureText(name).width / PR : 0;
      // (a wide one is a company's logo, often in the platform's own colour: on a white tag)
      const Tw = tag ? Dw + 8 : Dw;
      const W = Math.max(Tw, Math.ceil(nw + 8)) + 2, H = D + (name ? 19 : 0);
      return canvas((W + pad * 2) * PR, (H + pad * 2) * PR, (g) => {
        g.scale(PR, PR);
        const cx = pad + W / 2;
        // (a soft shade lifts it off the platform's colour)
        g.save(); g.shadowColor = 'rgba(0, 0, 0, 0.35)'; g.shadowBlur = 3 * PR; g.shadowOffsetY = 0.8 * PR;
        if (tag) { roundRect(g, cx - Tw / 2, pad, Tw, D, 6); g.fillStyle = '#ffffff'; g.fill(); g.restore(); g.drawImage(img, cx - Dw / 2, pad + (D - Lh) / 2, Dw, Lh); }
        else { g.drawImage(img, cx - Dw / 2, pad, Dw, D); g.restore(); g.drawImage(img, cx - Dw / 2, pad, Dw, D); }
        if (!name) return;
        g.font = `800 ${nameSize}px ${FONT}`; g.textAlign = 'center';
        const mm = g.measureText(name), y = pad + D + 2 + mm.actualBoundingBoxAscent;
        g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = '#ffffff'; g.strokeText(name, cx, y);
        g.fillStyle = '#26292e'; g.fillText(name, cx, y);
      });
    }
    const text = name || sym || '노선', size = 13;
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
  function groupedBadge(marks, name) {
    const slot = 32, markSize = 30, pad = 4, columns = Math.min(marks.length, 4), rows = Math.ceil(marks.length / columns);
    measure.font = `800 ${14 * PR}px ${FONT}`;
    const w = Math.max(slot * columns, Math.ceil(measure.measureText(name).width / PR) + 4) + pad * 2;
    const h = rows * slot + (name ? 17 : 0) + pad * 2;
    return canvas(w * PR, h * PR, (g) => {
      g.scale(PR, PR);
      marks.forEach(({ info, colour, img }, i) => {
        const row = Math.floor(i / columns), rowColumns = Math.min(columns, marks.length - row * columns);
        const x = (w - rowColumns * slot) / 2 + (i % columns) * slot, y = pad + row * slot;
        if (img) {
          const ratio = ratioOf(img);
          const dw = Math.min(markSize, markSize * ratio), dh = dw / ratio;
          g.drawImage(img, x + (slot - dw) / 2, y + (slot - dh) / 2, dw, dh);
        } else {
          const center = slot / 2;
          if (info?.sym) { // (no mark file: the symbol as text)
            g.font = `800 ${info.sym.length > 2 ? 11 : 14}px ${FONT}`;
            g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 3;
            g.strokeStyle = '#fff'; g.strokeText(info.sym, x + center, y + center);
            g.fillStyle = colour || STATION; g.fillText(info.sym, x + center, y + center);
          }
        }
      });
      g.font = `800 14px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.lineWidth = 3;
      const y = pad + rows * slot + 8;
      g.strokeText(name, w / 2, y); g.fillStyle = '#26292e'; g.fillText(name, w / 2, y);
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

  function attach({ map, under, top, onFocus, onLine, lineInfo, marks: sheetLoading }) {
    const client = window.JRMStationTiles.createWorkerClient();
    window.maplibregl.addProtocol('jrmstation', client.protocol); // (the library's, not the map's)
    map.addSource(SRC, { type: 'vector', tiles: ['jrmstation://detail/14/{x}/{y}'], minzoom: 14, maxzoom: 14, bounds: [122, 20, 154, 46],
      attribution: '역 상세지도 © OpenStreetMap contributors' });
    addImages(map);

    let overviewFrom = null, overviewCenter = null;
    const strength = (full, from = 16.4) => ['interpolate', ['linear'], ['zoom'], from, 0, from + 0.3, full];
    const layers = [];
    const visibleFrom = (from) => from === 16.4 && overviewFrom != null ? overviewFrom : from;
    // (showFrom: where a layer on early only to have its tiles read becomes visible)
    const add = ({ fade, showFrom, ...spec }, before = under) => {
      const from = showFrom ?? spec.minzoom ?? 16.4;
      const paint = { ...spec.paint };
      for (const [prop, full] of Object.entries(fade || {})) paint[prop] = strength(full, from);
      map.addLayer({ source: SRC, 'source-layer': 'detail', ...spec, paint }, before === ON_TOP ? undefined : before);
      layers.push([spec.id, fade || {}, from, spec.minzoom]);
    };
    const repaint = () => { for (const [id, fade, from] of layers) for (const [prop, full] of Object.entries(fade)) map.setPaintProperty(id, prop, strength(full, visibleFrom(from))); };
    const setOverview = (from, center = null) => {
      if (overviewFrom === from) return;
      overviewFrom = from;
      overviewCenter = center;
      for (const [id, , start, minzoom] of layers) {
        if (start === 16.4 && minzoom === 16.4) map.setLayerZoomRange(id, visibleFrom(start), 24);
      }
      repaint();
    };

    // ── shapes (under the route lines) ──
    // the station's floor area: a faint wash of its colour
    // The client prefetches near stations from z15.5. Skip invisible tile layout until the layer is shown.
    add({ id: 'jrm-sd-area', type: 'fill', minzoom: 16.4, filter: ['all', kind('area'), AREA], fade: { 'fill-opacity': 0.12 },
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
    add({ id: 'jrm-sd-platform-estimated', type: 'fill', minzoom: 16.4,
      filter: ['all', kind('platform'), AREA, ['==', ['get', 'n02'], true]],
      paint: { 'fill-color': LC, 'fill-opacity': 1 } });
    const mapped = ['!=', ['get', 'n02'], true];
    add({ id: 'jrm-sd-platform', type: 'fill', minzoom: 16.4, filter: ['all', kind('platform'), AREA, mapped],
      paint: { 'fill-color': LC, 'fill-opacity': 1 } });
    // (a thin white edge keeps side-by-side platforms apart: 新宿 has a dozen)
    add({ id: 'jrm-sd-platform-edge', type: 'line', minzoom: 16.4, filter: ['all', kind('platform'), AREA, mapped],
      paint: { 'line-color': '#ffffff', 'line-opacity': 1, 'line-width': W(0.5, 1, 1.6) } });
    add({ id: 'jrm-sd-platform-line', type: 'line', minzoom: 16.4, filter: ['all', kind('platform'), geom('LineString')],
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': LC, 'line-opacity': 1, 'line-width': W(3, 8, 22) } });
    // lift shafts: grey like the facility icons
    add({ id: 'jrm-sd-lift', type: 'fill', minzoom: 17.5, filter: ['all', kind('elevator'), AREA], fade: { 'fill-opacity': 0.9 },
      paint: { 'fill-color': '#8b939b' } });

    // ── labels (above the route lines, below the station names) ──
    // (no `top`: on top of everything there is now; the station names come later, above them. An undefined
    // here would fall back to `under` and put the labels under the route lines and the shop icons.)
    const sym = (spec) => add({ ...spec, type: 'symbol' }, top || ON_TOP);
    const ref = ['coalesce', ['get', 'ref'], ''];
    const separator = ['max', ['index-of', ';', ref], ['index-of', ':', ref], ['index-of', ',', ref]];
    const tracks = ['case', ['>=', separator, 0], ['concat', ['slice', ref, 0, separator], '·', ['slice', ref, ['+', separator, 1]]], ref];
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
    // The mark and its name are centered together on the platform.
    sym({ id: 'jrm-sd-line', minzoom: 16.4, filter: ['all', kind('line'), geom('Point')],
      layout: { 'icon-image': ['coalesce', ['get', 'badge'], ['concat', 'jrm-sd-l:', ['get', 'line'], '|',
        ['coalesce', ['get', 'lc'], ''], '|', ['to-string', ['coalesce', ['get', 'st'], '']]]],
        'icon-anchor': 'center',
        'icon-overlap': 'never',
        'icon-size': ['interpolate', ['linear'], ['zoom'], 15.5, 0.55, 16, 0.65, 16.4, 0.88, 18.5, 1.08], 'icon-padding': 2,
        'symbol-sort-key': ['coalesce', ['get', 'priority'], 0] },
      paint: { 'icon-opacity': 1 } });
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
    // the line marks: cut from one image fetched with the map (`marks`: { index, image }), so a badge has
    // them the first time it is drawn; a mark not in it: its own file, loaded once
    let sheet = null;
    const marks = new Map(); // url → { image, waiting, finish }, image undefined while loading
    const fromSheet = (url) => {
      const at = sheet?.index[url];
      if (!at) return null;
      const image = Object.assign(document.createElement('canvas'), { width: at[2], height: at[3] });
      image.getContext('2d').drawImage(sheet.image, ...at, 0, 0, at[2], at[3]);
      return image;
    };
    Promise.resolve(sheetLoading).then((s) => {
      sheet = s || null;
      // (marks asked for before it came: whichever is first, it or their own files)
      for (const [url, mark] of marks) if (mark.image === undefined) { const image = fromSheet(url); if (image) mark.finish(image); }
    });
    function markImage(url, id) {
      let mark = marks.get(url);
      const ready = !mark && fromSheet(url);
      if (ready) marks.set(url, mark = { image: ready, waiting: new Set() });
      if (!mark) {
        const img = new Image();
        mark = { image: undefined, waiting: new Set() };
        const finish = mark.finish = (image) => {
          if (mark.image) return;
          mark.image = image;
          for (const key of mark.waiting) swap(key);
          mark.waiting.clear();
        };
        img.onload = () => finish(img);
        img.onerror = () => finish(null);
        marks.set(url, mark);
        img.src = url;
      }
      if (mark.image === undefined) mark.waiting.add(id);
      return mark.image;
    }
    let gone = false;
    // Put a readable fallback on the map while the mark and station translation load.
    const drawn = new Set(), pending = new Map(), givenUp = new Set(); // pending: id → tries
    let retry = null;
    const later2 = () => { if (!retry && pending.size && !gone) retry = setTimeout(() => { retry = null; redrawPending(); later2(); }, 2500); };
    const grouped = (id) => id.startsWith('jrm-sd-g:');
    const keysOf = (id) => grouped(id) ? JSON.parse(id.slice(9)) : [id];
    const badgeInfo = (id) => keysOf(id).map((key) => {
      const [line, colour, st] = key.slice(9).split('|');
      return { info: lineInfo?.(line, st), colour, line };
    });
    const distinctMarks = (parts) => [...new Map(parts.map((p) => [p.info?.icon || `${p.info?.sym}|${p.colour}`, p])).values()];
    const lineImage = (id) => {
      const parts = badgeInfo(id);
      if (!givenUp.has(id) && parts.some(({ info }) => !info || info.wait)) {
        if (!pending.has(id)) pending.set(id, 0);
        later2();
      }
      else pending.delete(id);
      const marks = distinctMarks(parts).map(({ info, colour }) => ({ info, colour, img: info?.icon ? markImage(info.icon, id) : null }));
      const first = marks[0];
      return grouped(id) ? groupedBadge(marks, first.info?.name || '')
        : lineBadge({ ...first.info, sym: first.info?.sym || '•' }, first.colour, first.img);
    };
    // (a new size: remove and add; each makes the map lay its labels out again, so the badges whose marks
    // came in go together, once the map is still)
    const badgeImage = (id) => id.startsWith('jrm-sd-x:') ? exitBadge(id.slice(9)) : lineImage(id);
    const replace = (id) => {
      const badge = badgeImage(id);
      const previous = map.getImage(id)?.data;
      if (previous?.width === badge.width && previous.height === badge.height) {
        map.updateImage(id, badge);
      } else {
        if (previous) map.removeImage(id);
        map.addImage(id, badge, { pixelRatio: PR });
      }
    };
    const swaps = new Set();
    let swapTimer = null;
    const flushSwaps = () => {
      swapTimer = null;
      if (gone || map.isMoving()) return;
      const end = performance.now() + 6;
      for (const id of swaps) {
        swaps.delete(id);
        replace(id);
        if (performance.now() >= end) break;
      }
      queueSwaps(16);
    };
    const queueSwaps = (delay = 30) => {
      if (!gone && swaps.size && swapTimer == null && !map.isMoving()) swapTimer = setTimeout(flushSwaps, delay);
    };
    const swap = (id) => { if (gone) return; swaps.add(id); queueSwaps(); };
    const onMissing = (e) => {
      if (!e.id || map.hasImage(e.id)) return;
      if (e.id.startsWith('jrm-sd-x:') || e.id.startsWith('jrm-sd-l:') || grouped(e.id)) {
        map.addImage(e.id, badgeImage(e.id), { pixelRatio: PR });
        drawn.add(e.id);
      }
    };
    const redrawPending = () => {
      if (map.isMoving()) return;
      for (const [id, tries] of pending) {
        const available = badgeInfo(id).every(({ info }) => info && !info.wait);
        if (available) { pending.delete(id); swap(id); }
        else if (tries >= 12) { pending.delete(id); givenUp.add(id); swap(id); }
        else pending.set(id, tries + 1);
      }
    };
    map.on('styleimagemissing', onMissing);
    // badges drawn before the page's font came in: again in it
    document.fonts?.load(`700 11px ${FONT}`).then(() => {
      if (gone) return;
      for (const id of drawn) if (map.hasImage(id)) swap(id);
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

    // ── data ahead: the groups around the middle of the view, once the map stops close in ──
    let lastAhead = '';
    const ahead = () => {
      if (map.getZoom() < 14) return;
      const c = map.getCenter(), key = `${c.lng.toFixed(2)},${c.lat.toFixed(2)}`;
      if (key === lastAhead) return;
      lastAhead = key;
      client.prefetch(c.lng, c.lat).catch(() => {});
    };
    // the line badges placed first, before the station names and shop icons added after them (a badge
    // under the station name's logos was dropped)
    const raise = () => { const o = map.getLayersOrder?.(); if (o && o[o.length - 1] !== 'jrm-sd-line' && map.getLayer('jrm-sd-line')) map.moveLayer('jrm-sd-line'); };
    raise();
    const onMoveEnd = () => {
      if (overviewCenter) {
        const c = map.getCenter(), z = map.getZoom();
        if (z >= 16.8 || z < overviewFrom || Math.hypot(c.lng - overviewCenter[0], c.lat - overviewCenter[1]) > 0.01) setOverview(null);
      }
      raise(); ahead(); redrawPending(); queueSwaps();
    };
    map.on('moveend', onMoveEnd);
    // (already on the way in, not only once the map stops; and the index before the first station)
    map.on('zoom', ahead);
    map.once('idle', () => { if (!gone) client.manifest().catch(() => {}); });

    // ── a tap on an exit or facility: what OSM says about it ──
    let popup = null;
    const click = (e) => {
      const f = e.features?.[0];
      if (!f) return;
      const p = f.properties, floors = String(p.floors || '').split('|').filter((x) => /^-?\d+$/.test(x)).map(Number);
      const lines = [floors.length ? floors.map(floorName).join('·') : '층 정보 없음'];
      if (p.kind === 'platform') {
        const names = String(p.lines || '').split('|').filter(Boolean).map((id) => lineInfo?.(id, p.st, true)?.lineName).filter(Boolean);
        if (names.length) lines.unshift([...new Set(names)].join(' · '));
        if (p.n02) lines.push('철도 자료를 바탕으로 추정한 승강장 위치');
      }
      if (p.wheelchair) lines.push(`휠체어 ${({ yes: '가능', no: '불가', limited: '일부 가능', designated: '전용' })[p.wheelchair] || p.wheelchair}`);
      // the title in Korean from the number and kind (OSM's own label is often the Japanese name:
      // "新宿駅A1出入口", "JR中央東口")
      const key = p.ref || (p.kind === 'entrance' && /口/.test(p.label || '') ? p.label : '');
      const num = p.kind === 'entrance' ? String(p.xk || '').replace(/!$/, '') : key ? exitText(key) : '';
      const title = p.kind === 'platform' ? (p.ref ? `${String(p.ref).replace(/[;:,]/g, '·')}번 승강장` : '승강장')
        : p.kind === 'entrance' ? `${num ? `${num} ` : ''}출구${String(p.xk || '').endsWith('!') ? ' (폐쇄)' : ''}`
        : `${({ elevator: '엘리베이터', escalator: '에스컬레이터', stairs: '계단', gate: '개찰구' })[p.kind] || '시설'}${num ? ` ${num}` : ''}`;
      const box = document.createElement('div'); box.className = 'sd-pop';
      const b = document.createElement('b'); b.textContent = title;
      const s = document.createElement('span'); s.textContent = lines.join(' · ');
      box.append(b, s);
      popup?.remove();
      popup = new window.maplibregl.Popup({ closeButton: false, offset: 12, maxWidth: '240px' }).setLngLat(e.lngLat).setDOMContent(box).addTo(map);
    };
    const clickable = ['jrm-sd-line', 'jrm-sd-exit', 'jrm-sd-facility', 'jrm-sd-platform', 'jrm-sd-platform-line', 'jrm-sd-platform-estimated'];
    const canInspect = () => map.getZoom() >= visibleFrom(16.4);
    // which mark of a grouped badge ("JC JK / 칸다역") a click is on: the badge is one image laid out as
    // groupedBadge draws it (32 px a mark, four a row, centred; the name under them), centred on its point
    // and scaled by the layer's icon-size; the marks' lines in its order (distinctMarks). From the click and
    // the feature it hit: no other query.
    const BADGE_SIZE = [[15.5, 0.55], [16, 0.65], [16.4, 0.88], [18.5, 1.08]];
    const iconSize = (z) => {
      if (z <= BADGE_SIZE[0][0]) return BADGE_SIZE[0][1];
      for (let k = 1; k < BADGE_SIZE.length; k++) {
        const [z1, s1] = BADGE_SIZE[k];
        if (z <= z1) { const [z0, s0] = BADGE_SIZE[k - 1]; return s0 + (s1 - s0) * (z - z0) / (z1 - z0); }
      }
      return BADGE_SIZE[BADGE_SIZE.length - 1][1];
    };
    const markLineAt = (feature, point) => {
      const id = feature.properties.badge;
      if (!id || !grouped(id)) return null;
      const image = map.getImage(id), marks = distinctMarks(badgeInfo(id));
      if (!image || marks.length < 2) return null;
      const ratio = image.pixelRatio || PR, w = image.data.width / ratio, h = image.data.height / ratio;
      const scale = iconSize(map.getZoom()), at = map.project(feature.geometry.coordinates);
      const x = (point.x - at.x) / scale + w / 2, y = (point.y - at.y) / scale + h / 2;
      const slot = 32, pad = 4, columns = Math.min(marks.length, 4), rows = Math.ceil(marks.length / columns);
      const row = Math.floor((y - pad) / slot);
      if (row < 0 || row >= rows) return null; // (on the name: the badge as a whole)
      const rowColumns = Math.min(columns, marks.length - row * columns), left = (w - rowColumns * slot) / 2;
      const col = Math.floor((x - left) / slot);
      if (col < 0 || col >= rowColumns) return null;
      return marks[row * columns + col]?.line ?? null;
    };
    const onClick = (e) => {
      if (!canInspect()) return;
      const hits = map.queryRenderedFeatures(e.point, { layers: clickable });
      const feature = clickable.map((id) => hits.find((f) => f.layer.id === id)).find(Boolean);
      if (feature?.layer.id === 'jrm-sd-line') {
        popup?.remove();
        // (the mark clicked first: the card opens on its line, the others a tap away)
        const picked = markLineAt(feature, e.point), p = feature.properties;
        const ids = String(p.lines || p.line || '').split('|').filter(Boolean);
        const props = picked != null ? { ...p, lines: [picked, ...ids.filter((x) => x !== picked)].join('|') } : p;
        onLine?.(props, feature.geometry.coordinates);
      } else if (feature) {
        click({ features: [feature], lngLat: e.lngLat });
      }
    };
    map.on('click', onClick);
    let hoverFrame = null, hoverPoint, hovering = false;
    const cursor = (on) => {
      if (hovering === on) return;
      hovering = on;
      const canvas = map.getCanvas();
      canvas.style.cursor = on ? 'pointer' : '';
    };
    // (over a mark of a grouped badge: its line's name as the tooltip, so the marks read as separate buttons)
    let hoverTitle = '';
    const title = (text) => { if (text !== hoverTitle) { hoverTitle = text; map.getCanvas().title = text; } };
    const clearHover = () => {
      if (hoverFrame != null) cancelAnimationFrame(hoverFrame);
      hoverFrame = null;
      cursor(false);
      title('');
    };
    const onHover = (e) => {
      if (map.isMoving() || !canInspect()) { clearHover(); return; }
      hoverPoint = e.point;
      if (hoverFrame != null) return;
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = null;
        if (map.isMoving() || !canInspect()) return;
        const hits = map.queryRenderedFeatures(hoverPoint, { layers: clickable });
        cursor(hits.length > 0);
        const badge = hits.find((f) => f.layer.id === 'jrm-sd-line'), line = badge && markLineAt(badge, hoverPoint);
        const info = line != null && lineInfo?.(line, badge.properties.st, true);
        title(info?.lineName ? `${info.lineName} 열기` : '');
      });
    };
    map.on('mousemove', onHover);
    map.on('mouseout', clearHover);

    let focusRequest = 0, viewIndex;
    const cancelFocus = (e) => { if (e.originalEvent) focusRequest++; };
    map.on('movestart', cancelFocus);
    let prefetched = '';
    return {
      // the groups of the stations the day's rides start and end at ([lat, lng] each), once the map is still,
      // one after another; kept on the device, so a station opens without waiting for the network
      prefetch(points) {
        if (navigator.connection?.saveData) return;
        const list = [...new Map(points.map((p) => [`${p[0].toFixed(2)},${p[1].toFixed(2)}`, p])).entries()].slice(0, 12);
        const key = list.map(([k]) => k).join(' ');
        if (!key || key === prefetched) return;
        prefetched = key;
        map.once('idle', async () => {
          for (const [, [lat, lng]] of list) {
            if (gone || key !== prefetched) return;
            await client.prefetchBounds([lng - 0.002, lat - 0.002, lng + 0.002, lat + 0.002]).catch(() => {});
          }
        });
      },
      // the station data came in: the badges drawn without it, now
      refresh() { if (!gone) { lastAhead = ''; redrawPending(); } },
      async focus(st, id) {
        const request = ++focusRequest, center = [st[4], st[3]];
        onFocus?.();
        client.prefetch(...center).catch(() => {});
        viewIndex ||= client.manifest().then((manifest) => manifest.stationViews || {}).catch(() => { viewIndex = null; return {}; });
        const bounds = (await viewIndex)[id];
        if (gone || request !== focusRequest) return;
        const camera = bounds && map.cameraForBounds([[bounds[0], bounds[1]], [bounds[2], bounds[3]]], { padding: 44, maxZoom: 18.3 });
        const zoom = camera ? Math.max(15.5, camera.zoom) : 18.3;
        const destination = camera?.center || center;
        setOverview(zoom < 16.7 ? zoom - 0.31 : null, Array.isArray(destination) ? destination : [destination.lng, destination.lat]);
        map.easeTo({ ...camera, center: destination, zoom, duration: 900 });
      },
      destroy() {
        popup?.remove();
        gone = true; clearTimeout(retry); clearTimeout(swapTimer); clearHover();
        map.off('moveend', onMoveEnd); map.off('zoom', ahead); map.off('movestart', cancelFocus); map.off('styleimagemissing', onMissing); map.off('click', onClick);
        map.off('mousemove', onHover); map.off('mouseout', clearHover);
        client.destroy?.();
      },
    };
  }

  window.JRMStationDetail = { attach };
})();
