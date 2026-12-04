'use strict';
// Station detail map (PROTO): platforms, tracks, passages, stairs, lifts and exits around a station, drawn
// from the OSM fork's prebuilt tiles (data/station-detail/, read by station-tiles.js and its worker; ©
// OpenStreetMap contributors). The data is the fork's; the drawing is this file's own, after the way
// Korean map apps draw a station: the station's platforms and passages as one shape in its line's colour,
// exits as yellow numbered discs on its edge, facilities as small grey discs, the floor picker dimming the
// other floors.
//
//   JRMStationDetail.attach({ map, under, top, onFocus }) → { focus(station), destroy() }
//     under: the layer the shapes go below (the route lines), top: the one the labels go below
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
  // the station colour a feature was given (lineColours below), else the default
  const LC = ['coalesce', ['feature-state', 'lc'], STATION];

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
  function exitText(ref) {
    let t = String(ref).normalize('NFKC').replace(/\(.*?\)/g, '').replace(/専用|出入口|出口|口|番/g, '').trim();
    t = t.replace(/^[A-Za-z]+(?:\s+[A-Za-z]+)*\s+(?=\S*[㐀-鿿])/, ''); // a building's name before it
    for (const [ja, ko] of DIRS) t = t.split(ja).join(ko);
    return /[぀-ヿ㐀-鿿]/.test(t) || !t ? '' : t.replace(/\s+/g, '');
  }
  const closedExit = (ref) => /閉鎖/.test(ref);
  function exitBadge(ref) {
    const text = exitText(ref) || '출구', closed = closedExit(ref);
    const size = text.length > 2 ? 9.5 : 10; // css px
    const m = document.createElement('canvas').getContext('2d');
    m.font = `700 ${size * PR}px ${FONT}`;
    const tw = m.measureText(text).width / PR;
    // a disc round up to two characters ("A4", "12", "북"), a capsule round more ("B12b", "3-1")
    const disc = text.length <= 2;
    const H = disc ? Math.max(18, Math.ceil(tw + 6)) : 17;
    const W = disc ? H : Math.max(H, Math.ceil(tw + 9));
    const pad = 2, w = (W + pad * 2) * PR, h = (H + pad * 2) * PR;
    return canvas(w, h, (g) => {
      g.scale(PR, PR);
      g.shadowColor = 'rgba(0, 0, 0, 0.22)'; g.shadowBlur = 2; g.shadowOffsetY = 0.6;
      roundRect(g, pad, pad, W, H, H / 2);
      g.fillStyle = closed ? '#d9dcdf' : '#ffd21f'; g.fill();
      g.shadowColor = 'transparent';
      g.lineWidth = 1; g.strokeStyle = closed ? '#9aa0a6' : 'rgba(60, 45, 0, 0.55)'; g.stroke();
      g.font = `700 ${size}px ${FONT}`; g.fillStyle = closed ? '#6b7076' : '#1d1d1d'; g.textAlign = 'center';
      const mm = g.measureText(text);
      g.fillText(text, pad + W / 2, pad + H / 2 + (mm.actualBoundingBoxAscent - mm.actualBoundingBoxDescent) / 2);
    });
  }
  function addImages(map) {
    // an exit with no number: a small yellow dot
    if (!map.hasImage('jrm-sd-exit-dot')) {
      map.addImage('jrm-sd-exit-dot', canvas(12 * PR, 12 * PR, (g) => {
        g.scale(PR, PR);
        g.shadowColor = 'rgba(0, 0, 0, 0.2)'; g.shadowBlur = 1.5; g.shadowOffsetY = 0.5;
        g.beginPath(); g.arc(6, 6, 4.2, 0, Math.PI * 2); g.fillStyle = '#ffd21f'; g.fill();
        g.shadowColor = 'transparent'; g.lineWidth = 1; g.strokeStyle = 'rgba(60, 45, 0, 0.55)'; g.stroke();
      }), { pixelRatio: PR });
    }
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

  // ── a station's colour: a platform takes the colour of the track beside it, a passage the colour of the
  // platform nearest it (the data has line colours on tracks only) ──
  const M_LAT = 111320;
  function lineColours(map, done) {
    const feats = map.querySourceFeatures(SRC, { sourceLayer: 'detail' });
    const lat0 = feats[0]?.geometry && pointsOf(feats[0].geometry)[0]?.[1] || 35;
    const kx = M_LAT * Math.cos(lat0 * Math.PI / 180);
    const xy = ([lng, lat]) => [lng * kx, lat * M_LAT];
    const segs = [], plats = [], rest = [];
    for (const f of feats) {
      const p = f.properties, id = f.id ?? p.osm;
      if (p.kind === 'track' && p.color && p.color !== DEFAULT_COLOR) {
        for (const line of linesOf(f.geometry)) for (let i = 0; i + 1 < line.length; i++) segs.push([xy(line[i]), xy(line[i + 1]), p.color]);
      } else if (p.kind === 'platform' && id != null && !done.has(id)) plats.push([id, centre(f.geometry, xy), f]);
      else if (/^(corridor|stairs|escalator|elevator|area)$/.test(p.kind) && id != null && !done.has(id)) rest.push([id, centre(f.geometry, xy)]);
    }
    const near = (pt, list, max) => {
      let best = null, bd = max;
      for (const [a, b, c] of list) { const d = segDist(pt, a, b); if (d < bd) { bd = d; best = c; } }
      return best;
    };
    const platColours = [];
    for (const [id, pt] of plats) {
      const c = near(pt, segs, 40);
      if (c) { map.setFeatureState({ source: SRC, sourceLayer: 'detail', id }, { lc: c }); done.set(id, c); platColours.push([pt, pt, c]); }
    }
    // (platforms given a colour before this pass count too)
    for (const [id, pt, f] of plats) if (!done.has(id)) done.set(id, null);
    for (const [id, pt] of rest) {
      const c = near(pt, platColours, 250) || near(pt, segs, 120);
      if (c) map.setFeatureState({ source: SRC, sourceLayer: 'detail', id }, { lc: c });
      done.set(id, c);
    }
  }
  const pointsOf = (g) => (g.type === 'Point' ? [g.coordinates] : g.type === 'LineString' || g.type === 'MultiPoint' ? g.coordinates
    : g.type === 'Polygon' || g.type === 'MultiLineString' ? g.coordinates.flat() : g.type === 'MultiPolygon' ? g.coordinates.flat(2) : []);
  const linesOf = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
  function centre(g, xy) {
    const pts = pointsOf(g).map(xy);
    return pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
  }
  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }

  function attach({ map, under, top, onFocus }) {
    const client = window.JRMStationTiles.createWorkerClient({ workerURL: 'station-tiles-worker.js?v=1' });
    window.maplibregl.addProtocol('jrmstation', client.protocol); // (the library's, not the map's)
    map.addSource(SRC, { type: 'vector', tiles: ['jrmstation://detail/14/{x}/{y}'], minzoom: 14, maxzoom: 14, bounds: [122, 20, 154, 46],
      promoteId: 'osm', attribution: '역 상세지도 © OpenStreetMap contributors' });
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
    const add = ({ fade, ...spec }, before = under) => {
      const from = spec.minzoom ?? 16.4;
      const paint = { ...spec.paint };
      for (const [prop, full] of Object.entries(fade || {})) paint[prop] = strength(full, from);
      map.addLayer({ source: SRC, 'source-layer': 'detail', ...spec, paint }, before === ON_TOP ? undefined : before);
      if (fade) layers.push([spec.id, fade, from]);
    };
    const repaint = () => { for (const [id, fade, from] of layers) for (const [prop, full] of Object.entries(fade)) map.setPaintProperty(id, prop, strength(full, from)); };

    // ── shapes (under the route lines) ──
    // the station's floor area: a faint wash of its colour
    add({ id: 'jrm-sd-area', type: 'fill', minzoom: 16.4, filter: ['all', kind('area'), AREA], fade: { 'fill-opacity': 0.12 },
      paint: { 'fill-color': LC } });
    // tracks: the line in its colour
    const trackColor = ['case', ['==', ['coalesce', ['get', 'color'], DEFAULT_COLOR], DEFAULT_COLOR], '#9aa4ae', ['get', 'color']];
    add({ id: 'jrm-sd-track', type: 'line', minzoom: 16.4, filter: kind('track'), fade: { 'line-opacity': 0.55 },
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': trackColor, 'line-width': W(1, 1.8, 3.5) } });
    // passages and stairs to the exits: lines in the station colour
    const walk = ['all', kinds(['corridor', 'stairs', 'escalator', 'elevator']), geom('LineString')];
    add({ id: 'jrm-sd-walk', type: 'line', minzoom: 16.4, filter: walk, fade: { 'line-opacity': 0.95 },
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': LC, 'line-width': W(1.6, 3.6, 8) } });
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
    // exits: always drawn (overlapping other labels), the numbered as yellow discs from z16.8, the others
    // (only those joined to the station) as yellow dots from z17.6
    const hasRef = ['!=', ['coalesce', ['get', 'ref'], ''], ''];
    sym({ id: 'jrm-sd-exit-dot', minzoom: 17.6, filter: ['all', kind('entrance'), geom('Point'), ['!', hasRef], ['==', ['get', 'connected'], true]],
      fade: { 'icon-opacity': 1 },
      layout: { 'icon-image': 'jrm-sd-exit-dot', 'icon-size': ['interpolate', ['linear'], ['zoom'], 17.6, 0.8, 19, 1], 'icon-allow-overlap': true },
      paint: {} });
    // (each number's badge is drawn the first time the map asks for it: styleimagemissing below)
    sym({ id: 'jrm-sd-exit', minzoom: 16.8, filter: ['all', kind('entrance'), geom('Point'), hasRef], fade: { 'icon-opacity': 1 },
      layout: { 'icon-image': ['concat', 'jrm-sd-x:', ['get', 'ref']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 16.8, 0.88, 18.5, 1.08],
        'icon-allow-overlap': true, 'symbol-sort-key': ['length', ['get', 'ref']] },
      paint: {} });
    const drawn = new Set();
    const onMissing = (e) => {
      if (!e.id?.startsWith('jrm-sd-x:') || map.hasImage(e.id)) return;
      map.addImage(e.id, exitBadge(e.id.slice(9)), { pixelRatio: PR });
      drawn.add(e.id);
    };
    map.on('styleimagemissing', onMissing);
    // badges drawn before the page's font came in: again in it
    document.fonts?.load(`700 11px ${FONT}`).then(() => {
      for (const id of drawn) if (map.hasImage(id)) map.updateImage(id, exitBadge(id.slice(9)));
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
      for (const f of map.queryRenderedFeatures({ layers: ['jrm-sd-platform', 'jrm-sd-platform-line', 'jrm-sd-walk', 'jrm-sd-exit', 'jrm-sd-area'] })) {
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

    // colours and floors once tiles come in (and again as more come)
    const coloured = new Map(); // feature id → colour (null: none found)
    let timer = null;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { if (map.getZoom() >= 16) lineColours(map, coloured); drawPicker(); }, 150);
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
    const onMoveEnd = () => { later(); ahead(); };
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
      const num = p.ref ? exitText(p.ref) : '';
      const title = p.kind === 'entrance' ? `${num ? `${num} ` : ''}출구${closedExit(p.ref || '') ? ' (폐쇄)' : ''}`
        : `${({ elevator: '엘리베이터', escalator: '에스컬레이터', stairs: '계단', gate: '개찰구' })[p.kind] || '시설'}${num ? ` ${num}` : ''}`;
      const box = document.createElement('div'); box.className = 'sd-pop';
      const b = document.createElement('b'); b.textContent = title;
      const s = document.createElement('span'); s.textContent = lines.join(' · ');
      box.append(b, s);
      popup?.remove();
      popup = new window.maplibregl.Popup({ closeButton: false, offset: 12, maxWidth: '240px' }).setLngLat(e.lngLat).setDOMContent(box).addTo(map);
    };
    for (const id of ['jrm-sd-exit', 'jrm-sd-exit-dot', 'jrm-sd-facility']) {
      map.on('click', id, click);
      map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
    }

    return {
      focus(st) { onFocus?.(); client.prefetch(st[4], st[3]).catch(() => {}); map.easeTo({ center: [st[4], st[3]], zoom: 18.3, duration: 900 }); },
      destroy() {
        clearTimeout(timer); popup?.remove(); picker.remove();
        map.off('moveend', onMoveEnd); map.off('sourcedata', onData); map.off('styleimagemissing', onMissing);
        client.destroy?.();
      },
    };
  }

  window.JRMStationDetail = { attach };
})();
