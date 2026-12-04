'use strict';
// Station detail map (PROTO): platforms, tracks, passages, stairs, lifts and exits around a station, drawn
// from the OSM fork's prebuilt tiles (data/station-detail/, read by station-tiles.js and its worker; ©
// OpenStreetMap contributors). The data is the fork's; the drawing is this file's own: a calm indoor-map
// look (pale concourses and platforms with thin edges, tracks in their line's colour, white walkways,
// small yellow exit tags, round facility icons) and a floor picker that dims the other floors.
//
//   JRMStationDetail.attach({ map, under, top, onFocus }) → { focus(station), destroy() }
//     under: the layer the shapes go below (the route lines), top: the one the labels go below
(() => {
  const SRC = 'jrm-station-detail';
  const W =(a, b, c) => ['interpolate', ['exponential', 1.6], ['zoom'], 16.5, a, 18, b, 20, c];
  const kind = (k) => ['==', ['get', 'kind'], k];
  const geom = (g) => ['==', ['geometry-type'], g];
  const DEFAULT_COLOR = '#438ab4'; // the data's colour when OSM gives none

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
  function addImages(map) {
    // an exit tag: a yellow rounded box that stretches round its text (as station exit signs are yellow)
    if (!map.hasImage('jrm-sd-exit')) {
      map.addImage('jrm-sd-exit', canvas(40, 36, (g) => {
        roundRect(g, 2, 2, 36, 32, 9); g.fillStyle = '#ffd84a'; g.fill();
        g.lineWidth = 2; g.strokeStyle = '#d9ad12'; g.stroke();
      }), { pixelRatio: 2, stretchX: [[12, 28]], stretchY: [[12, 24]], content: [9, 7, 31, 29] });
    }
    // facilities: a white disc with a grey edge and a simple glyph
    const icon = (name, glyph) => {
      if (map.hasImage(name)) return;
      map.addImage(name, canvas(44, 44, (g) => {
        g.beginPath(); g.arc(22, 22, 19, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill();
        g.lineWidth = 2.5; g.strokeStyle = '#aab4be'; g.stroke();
        g.strokeStyle = '#56616c'; g.fillStyle = '#56616c'; g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round';
        glyph(g);
      }), { pixelRatio: 2 });
    };
    icon('jrm-sd-elevator', (g) => {
      roundRect(g, 13, 11, 18, 22, 3); g.lineWidth = 2.5; g.stroke();
      g.beginPath(); g.moveTo(22, 14); g.lineTo(26, 19); g.lineTo(18, 19); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(22, 30); g.lineTo(26, 25); g.lineTo(18, 25); g.closePath(); g.fill();
    });
    icon('jrm-sd-escalator', (g) => {
      g.beginPath(); g.moveTo(11, 30); g.lineTo(17, 30); g.lineTo(27, 16); g.lineTo(33, 16); g.stroke();
      g.beginPath(); g.arc(25, 12, 2.2, 0, Math.PI * 2); g.fill();
    });
    icon('jrm-sd-stairs', (g) => {
      g.beginPath(); g.moveTo(11, 31); g.lineTo(17, 31); g.lineTo(17, 25); g.lineTo(23, 25); g.lineTo(23, 19);
      g.lineTo(29, 19); g.lineTo(29, 13); g.lineTo(33, 13); g.stroke();
    });
    icon('jrm-sd-gate', (g) => {
      g.beginPath(); g.moveTo(15, 12); g.lineTo(15, 32); g.moveTo(29, 12); g.lineTo(29, 32); g.moveTo(15, 22); g.lineTo(29, 22); g.stroke();
    });
  }

  // OSM levels as Japanese floors: 0 → 1F, 1 → 2F, -1 → B1
  const floorName = (n) => (n >= 0 ? `${n + 1}F` : `B${-n}`);

  function attach({ map, under, top, onFocus }) {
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
    const add = ({ fade, ...spec }, before = under) => {
      const from = spec.minzoom ?? 16.4;
      const paint = { ...spec.paint };
      for (const [prop, full] of Object.entries(fade || {})) paint[prop] = strength(full, from);
      map.addLayer({ source: SRC, 'source-layer': 'detail', ...spec, paint }, before);
      if (fade) layers.push([spec.id, fade, from]);
    };
    const repaint = () => { for (const [id, fade, from] of layers) for (const [prop, full] of Object.entries(fade)) map.setPaintProperty(id, prop, strength(full, from)); };

    // ── shapes (under the route lines) ──
    const area = ['all', kind('area'), ['any', geom('Polygon'), geom('MultiPolygon')]];
    add({ id: 'jrm-sd-area', type: 'fill', minzoom: 16.4, filter: area, fade: { 'fill-opacity': 1 },
      paint: { 'fill-color': '#eceff3' } });
    add({ id: 'jrm-sd-area-edge', type: 'line', minzoom: 16.4, filter: area, fade: { 'line-opacity': 1 },
      paint: { 'line-color': '#d5dbe2', 'line-width': 0.8 } });
    // tracks: thin, in the line's colour (grey when OSM has none)
    const trackColor = ['case', ['==', ['coalesce', ['get', 'color'], DEFAULT_COLOR], DEFAULT_COLOR], '#a3acb6', ['get', 'color']];
    add({ id: 'jrm-sd-track', type: 'line', minzoom: 16.4, filter: kind('track'), fade: { 'line-opacity': 0.75 },
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': trackColor, 'line-width': W(0.8, 1.6, 3.2) } });
    // platforms: pale blue-grey with a thin edge (drawn as areas, or as a wide line where OSM has a line)
    const platArea = ['all', kind('platform'), ['any', geom('Polygon'), geom('MultiPolygon')]];
    const platLine = ['all', kind('platform'), geom('LineString')];
    add({ id: 'jrm-sd-platform', type: 'fill', minzoom: 16.4, filter: platArea, fade: { 'fill-opacity': 1 },
      paint: { 'fill-color': '#dde6ef' } });
    add({ id: 'jrm-sd-platform-edge', type: 'line', minzoom: 16.4, filter: platArea, fade: { 'line-opacity': 1 },
      paint: { 'line-color': '#a9b9ca', 'line-width': W(0.6, 1, 1.4) } });
    add({ id: 'jrm-sd-platform-line-edge', type: 'line', minzoom: 16.4, filter: platLine, fade: { 'line-opacity': 1 },
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': '#a9b9ca', 'line-width': W(4, 9, 24) } });
    add({ id: 'jrm-sd-platform-line', type: 'line', minzoom: 16.4, filter: platLine, fade: { 'line-opacity': 1 },
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': '#dde6ef', 'line-width': W(2.6, 7, 21) } });
    // walkways: white with a grey edge; stairs and escalators a shade darker; lifts as small boxes
    const walk = (k) => ['all', ['in', ['get', 'kind'], ['literal', k]], geom('LineString')];
    add({ id: 'jrm-sd-walk-edge', type: 'line', minzoom: 16.4, filter: walk(['corridor', 'stairs', 'escalator', 'elevator']), fade: { 'line-opacity': 1 },
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['match', ['get', 'kind'], 'corridor', '#c9d1d9', '#9aa6b2'], 'line-width': W(2.4, 5.5, 12) } });
    add({ id: 'jrm-sd-walk', type: 'line', minzoom: 16.4, filter: walk(['corridor', 'stairs', 'escalator', 'elevator']), fade: { 'line-opacity': 1 },
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['match', ['get', 'kind'], 'corridor', '#ffffff', '#e6eaee'], 'line-width': W(1.2, 3.8, 9.5) } });
    const lift = ['all', kind('elevator'), ['any', geom('Polygon'), geom('MultiPolygon')]];
    add({ id: 'jrm-sd-lift', type: 'fill', minzoom: 17.5, filter: lift, fade: { 'fill-opacity': 1 },
      paint: { 'fill-color': '#e2e7ec', 'fill-outline-color': '#9aa6b2' } });

    // ── labels (above the route lines, below the station names) ──
    const sym = (spec) => add({ ...spec, type: 'symbol' }, top);
    // "5;6" → "5·6번선" on each platform (in its middle; along it where OSM draws it as a line)
    const ref = ['coalesce', ['get', 'ref'], ''], semi = ['index-of', ';', ref];
    const tracks = ['case', ['>=', semi, 0], ['concat', ['slice', ref, 0, semi], '·', ['slice', ref, ['+', semi, 1]]], ref];
    const platName = (placement, g) => sym({ id: `jrm-sd-platform-name-${placement}`, minzoom: 17.3,
      filter: ['all', kind('platform'), g, ['!=', ref, '']], fade: { 'text-opacity': 1 },
      layout: { 'text-field': ['concat', tracks, '번선'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 17.3, 10.5, 19, 13],
        'symbol-placement': placement, 'text-padding': 6, 'text-max-angle': 30 },
      paint: { 'text-color': '#4a6582', 'text-halo-color': '#dde6ef', 'text-halo-width': 1.6 } });
    platName('point', ['any', geom('Polygon'), geom('MultiPolygon')]);
    platName('line-center', geom('LineString'));
    // a line's name along its tracks, close in, in the line's colour
    sym({ id: 'jrm-sd-track-name', minzoom: 18.2, filter: ['all', kind('track'), ['!=', ['coalesce', ['get', 'color'], DEFAULT_COLOR], DEFAULT_COLOR], ['!=', ['coalesce', ['get', 'label'], ''], '']],
      fade: { 'text-opacity': 1 },
      layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'symbol-placement': 'line', 'symbol-spacing': 420, 'text-padding': 8 },
      paint: { 'text-color': trackColor, 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } });
    // facilities: round icons, close in
    const facility = ['all', geom('Point'), ['in', ['get', 'kind'], ['literal', ['elevator', 'escalator', 'stairs', 'gate']]]];
    sym({ id: 'jrm-sd-facility', minzoom: 18, filter: facility, fade: { 'icon-opacity': 1 },
      layout: { 'icon-image': ['concat', 'jrm-sd-', ['get', 'kind']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 18, 0.72, 20, 1], 'icon-padding': 4 },
      paint: {} });
    // exits: the numbered ones from z17, the rest (only those joined to the station) from z18.5
    const hasRef = ['!=', ['coalesce', ['get', 'ref'], ''], ''];
    const exitTag = (id, minzoom, filter) => sym({ id, minzoom, filter: ['all', kind('entrance'), geom('Point'), filter], fade: { 'icon-opacity': 1, 'text-opacity': 1 },
      layout: { 'icon-image': 'jrm-sd-exit', 'icon-text-fit': 'both', 'icon-text-fit-padding': [1, 4, 1, 4],
        'text-field': ['case', hasRef, ['get', 'ref'], '출구'], 'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 17, 10, 19, 12], 'icon-padding': 2, 'text-padding': 2 },
      paint: { 'text-color': '#3b3100' } });
    exitTag('jrm-sd-exit', 17, hasRef);
    exitTag('jrm-sd-exit-plain', 18.5, ['all', ['!', hasRef], ['==', ['get', 'connected'], true]]);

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
    let pickTimer = null;
    const later = () => { clearTimeout(pickTimer); pickTimer = setTimeout(drawPicker, 150); };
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
      const box = document.createElement('div'); box.className = 'sd-pop';
      const b = document.createElement('b'); b.textContent = p.label || '';
      const s = document.createElement('span'); s.textContent = lines.join(' · ');
      box.append(b, s);
      popup?.remove();
      popup = new window.maplibregl.Popup({ closeButton: false, offset: 10, maxWidth: '240px' }).setLngLat(e.lngLat).setDOMContent(box).addTo(map);
    };
    for (const id of ['jrm-sd-exit', 'jrm-sd-exit-plain', 'jrm-sd-facility']) {
      map.on('click', id, click);
      map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
    }

    return {
      focus(st) { onFocus?.(); client.prefetch(st[4], st[3]).catch(() => {}); map.easeTo({ center: [st[4], st[3]], zoom: 18.3, duration: 900 }); },
      destroy() {
        clearTimeout(pickTimer); popup?.remove(); picker.remove();
        map.off('moveend', onMoveEnd); map.off('sourcedata', onData);
        client.destroy?.();
      },
    };
  }

  window.JRMStationDetail = { attach };
})();
