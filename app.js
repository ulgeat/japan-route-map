'use strict';
(() => {
  // ── constants ────────────────────────────────────────────
  const params = new URLSearchParams(location.search);
  const MOCK = params.get('mock') === '1';
  const MOCK_FAIL = (params.get('fail') || '').split(',').filter(Boolean); // e.g. ?mock=1&fail=transit
  const SUFFIX = MOCK ? ':mock' : '';
  const LS_STATE = 'jrm:v1' + SUFFIX;
  const LS_CACHE = 'jrm:cache2' + SUFFIX;
  const LS_SETTINGS = 'jrm:settings';
  const LS_QUOTA = 'jrm:quota';
  const TRANSIT_KEY = 'tw8';
  const TRANSIT_GEOMETRY_VERSION = 10;
  const OSAKA_METRO = /Osaka\s*Met(?:ro|or)|大阪市高速電気軌道|大阪メトロ/i;
  const TRACK_MODES = new Set(['TRAM', 'SUBWAY', 'SUBURBAN', 'RAIL', 'HIGHSPEED_RAIL', 'LONG_DISTANCE', 'REGIONAL_RAIL', 'NIGHT_RAIL']);
  const TOHOKU_SHINKANSEN = '東北新幹線';
  const isTohokuService = (name) => /^(?:JR\s*)?(?:はやぶさ|はやて|やまびこ|なすの|こまち|つばさ)(?=\s|\d|$)/u.test(String(name || '').normalize('NFKC'));
  const NAVI_HOST = 'navitime-route-totalnavi.p.rapidapi.com';
  const NAVI_CANDIDATES = 10;
  const MIN = 60e3;
  const JST = 9 * 3600e3;
  const COLORS = { walk: '#6b7280', drive: '#2f3a4a', fail: '#a4a8b0', rail: '#5b7db1' };
  const MODE_LABEL = { auto: '자동', transit: '대중교통', walk: '도보', drive: '자동차', custom: '직접 입력' };
  const GMAPS_MODE = { transit: 'transit', walk: 'walking', drive: 'driving' };
  const DEFAULT_SETTINGS = {
    googleKey: '', mapId: '', rapidKey: '', rapidHost: NAVI_HOST, naviBase: '',
    order: 'time_optimized', walkSpeed: '', unuse: '', autoWalkM: 800, subwayPref: true, useOdpt: true, useBus: true, useTransitous: true,
    welcomeDismissed: false, panelCollapsed: false,
  };

  // ── small utils ──────────────────────────────────────────
  const $ = (s, r = document) => r.querySelector(s);
  const pad = (n) => String(n).padStart(2, '0');
  const uid = (p) => p + Math.random().toString(36).slice(2, 9);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const round5 = (v) => Math.round(v * 1e5) / 1e5;

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'style') el.style.cssText = v;
        else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'value' || k === 'checked') el[k] = v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const c of kids.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : String(c));
    }
    return el;
  }

  const ICONS = {
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    up: '<path d="m6 15 6-6 6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4.2h-4.2"/>',
    tag: '<path d="M3.5 12.3V4.5a1 1 0 0 1 1-1h7.8l8.2 8.2a1 1 0 0 1 0 1.4l-7.4 7.4a1 1 0 0 1-1.4 0z"/><circle cx="8" cy="8" r="1.2"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    more: '<circle cx="5.5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18.5" cy="12" r="1.6"/>',
    fork: '<circle cx="6" cy="4.5" r="2"/><circle cx="6" cy="19.5" r="2"/><circle cx="18" cy="6.5" r="2"/><path d="M6 6.5v11M18 8.5c0 4.5-4 5-8.5 6.6A3.6 3.6 0 0 0 6 17.5"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    bus: '<path d="M4 16c0 .88.39 1.67 1 2.22V20c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h8v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1.78c.61-.55 1-1.34 1-2.22V6c0-3.5-3.58-4-8-4s-8 .5-8 4v10zm3.5 1c-.83 0-1.5-.67-1.5-1.5S6.67 14 7.5 14s1.5.67 1.5 1.5S8.33 17 7.5 17zm9 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm1.5-6H6V6h12v5z"/>', // Material Icons directions_bus (Apache 2.0)
    plane: '<path d="M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/>', // Material Icons flight (Apache 2.0)
    walk: '<path d="M13.5 5.5c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zM9.8 8.9L7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3C14.8 12 16.8 13 19 13v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1L6 8.3V13h2V9.6l1.8-.7"/>', // Material Icons directions_walk (Apache 2.0)
    car: '<path d="M18.92 6.01C18.72 5.42 18.16 5 17.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.5 16c-.83 0-1.5-.67-1.5-1.5S5.67 13 6.5 13s1.5.67 1.5 1.5S7.33 16 6.5 16zm11 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zM5 11l1.5-4.5h11L19 11H5z"/>', // Material Icons directions_car (Apache 2.0)
  };
  function icon(name) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ICONS[name];
    return s;
  }

  function load(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
  }
  function store(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch { return false; }
  }

  // Times are kept as "JST wall-clock as UTC" milliseconds, so getUTC* reads Japan local time.
  function jstMs(dateStr, hm) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const [hh, mm] = (hm || '00:00').split(':').map(Number);
    return Date.UTC(y, m - 1, d, hh, mm);
  }
  function parseIsoJst(iso) {
    if (!iso) return NaN;
    return /([zZ]|[+-]\d\d:?\d\d)$/.test(iso) ? Date.parse(iso) + JST : Date.parse(iso + 'Z');
  }
  const fmtLocalIso = (ms) => new Date(ms).toISOString().slice(0, 19);
  const fmtIsoJst = (ms) => fmtLocalIso(ms) + '+09:00';
  const fmtHM = (ms) => { const d = new Date(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
  // today in Japan, wherever the browser is
  const todayStr = () => new Date(Date.now() + JST).toISOString().slice(0, 10);
  function addDays(dateStr, n) {
    const d = new Date(jstMs(dateStr, '00:00') + n * 86400e3);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  function fmtDuration(min) {
    if (min == null || !isFinite(min)) return '–';
    min = Math.round(min);
    if (min < 60) return `${min}분`;
    return `${Math.floor(min / 60)}시간${min % 60 ? ` ${min % 60}분` : ''}`;
  }
  const fmtDist = (m) => (m == null ? '' : m < 1000 ? `${Math.round(m)}m` : `${(m / 1000).toFixed(1)}km`);
  const fmtYen = (n) => `${Number(n).toLocaleString('ko-KR')}엔`;
  const fmtDateShort = (s) => { if (!s) return ''; const [, m, d] = s.split('-'); return `${+m}/${+d}`; };

  function haversine(a, b) {
    const R = 6371e3, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  function encodePolyline(coords) {
    let lastLat = 0, lastLng = 0, out = '';
    const enc = (v) => {
      v = v < 0 ? ~(v << 1) : v << 1;
      let r = '';
      while (v >= 0x20) { r += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
      return r + String.fromCharCode(v + 63);
    };
    for (const [lat, lng] of coords) {
      const a = Math.round(lat * 1e5), b = Math.round(lng * 1e5);
      out += enc(a - lastLat) + enc(b - lastLng);
      lastLat = a; lastLng = b;
    }
    return out;
  }

  // Paths are kept as [[lat, lng], …] in memory and as encoded polyline strings in localStorage.
  const mapRoutes = (entry, f) => (entry?.options ? { ...entry, options: entry.options.map(f) } : f(entry));
  // Shapes are stored as encoded polylines — also those of the other trips of a grouped route
  // (route.times[].paths): left as raw arrays they filled localStorage, and the cache then dropped
  // older entries, so other days' routes were fetched again.
  const packPaths = (ps) => ps.map((p) => (Array.isArray(p.coords) ? { ...p, coords: encodePolyline(p.coords) } : p));
  const unpackPaths = (ps) => ps.map((p) => (typeof p.coords === 'string' ? { ...p, coords: decodePolyline(p.coords) } : p));
  const mapTimes = (r, f) => (r.times ? { times: r.times.map((t) => (t.paths ? { ...t, paths: f(t.paths) } : t)) } : {});
  const packRoute = (r) => (r?.paths ? { ...r, paths: packPaths(r.paths), ...mapTimes(r, packPaths) } : r);
  const unpackRoute = (r) => (r?.paths ? { ...r, paths: unpackPaths(r.paths), ...mapTimes(r, unpackPaths) } : r);
  function packCache(c) {
    return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, mapRoutes(v, packRoute)]));
  }
  function unpackCache(c) {
    const out = {};
    for (const [k, v] of Object.entries(c || {})) {
      // superseded transit entries (single/5-candidate, and tw…tw7: one per pair, Transitous times 9 h off).
      // Only those: the current key (TRANSIT_KEY) must never match here, or every reload refetches all.
      if (/^(transit|t5|t10|tall|tw|tw[2-7])\|/.test(k)) continue;
      if (k.startsWith(`${TRANSIT_KEY}|`) && (oldTransitGeometry(v) || Date.now() - (v?.savedAt || 0) > 14 * 86400e3)) continue;
      try { out[k] = mapRoutes(v, unpackRoute); } catch { /* skip a damaged entry */ }
    }
    return out;
  }
  function oldTransitGeometry(route) {
    return (route?.provider === 'transitous' || route?.provider === 'odpt') && route.geometryVersion !== TRANSIT_GEOMETRY_VERSION;
  }

  function decodePolyline(str, precision = 5) {
    const f = 10 ** precision;
    let i = 0, lat = 0, lng = 0;
    const out = [];
    while (i < str.length) {
      for (let k = 0; k < 2; k++) {
        let shift = 0, result = 0, b;
        do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
        const d = result & 1 ? ~(result >> 1) : result >> 1;
        if (k === 0) lat += d; else lng += d;
      }
      out.push([lat / f, lng / f]);
    }
    return out;
  }

  function normColor(c) {
    if (!c) return null;
    c = String(c).trim();
    return /^[0-9a-f]{6}$/i.test(c) ? '#' + c : c;
  }
  function pickFare(f) {
    if (f == null) return null;
    if (typeof f === 'number') return f;
    if (typeof f === 'object') {
      if (typeof f.unit_0 === 'number') return f.unit_0;
      const v = Object.values(f).find((x) => typeof x === 'number');
      return v ?? null;
    }
    return null;
  }
  // Confirmed against the live API: unit_0 = ticket fare, unit_48 = IC fare, unit_1xx = commuter passes.
  function pickIcFare(f) {
    if (f && typeof f === 'object' && typeof f.unit_48 === 'number') return f.unit_48;
    return pickFare(f);
  }

  // ── state ────────────────────────────────────────────────
  let S = { ...DEFAULT_SETTINGS, ...load(LS_SETTINGS, {}) };
  // Site-wide shared settings (config.js): a Google key restricted to this site, and a relay that adds
  // the RapidAPI key server-side. A visitor's own keys win; the shared Google key is never written to
  // the visitor's storage, so changing config.js reaches everyone.
  const CFG = window.JRM_CONFIG || {};
  // (?worker=http://127.0.0.1:8787: a worker run on this computer with `wrangler dev`, to try it; localhost only)
  if (/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(params.get('worker') || '')) CFG.naviProxy = params.get('worker');
  if (!S.googleKey && CFG.googleKey) S.googleKey = CFG.googleKey;
  const naviViaRelay = () => !S.rapidKey && !!CFG.naviProxy;
  let state = null;
  let cache = unpackCache(load(LS_CACHE, {}));
  // set when the page was opened from a view-only link: nothing is saved, fetched or editable
  let VIEW = false;
  const failures = new Map(); // cacheKey → message (session only, so a retry is always possible)
  const inflight = new Set();
  let mapView = null;

  const activeDay = () => state.days.find((d) => d.id === state.activeDayId) || state.days[0];
  // A shared link (#s=… / #share=…) opens in its own space: its days are kept under their own key, so
  // the visitor's itinerary is untouched and every link is a separate plan (edits stay on this device).
  let stateKey = LS_STATE, SHARED_WS = false;
  const saveState = () => { if (!VIEW) { store(stateKey, state); liveChanged(); } };
  const saveSettings = () => store(LS_SETTINGS, { ...S, googleKey: S.googleKey === CFG.googleKey ? '' : S.googleKey });

  function newDay(n, date) {
    return { id: uid('d'), title: `${n}일차`, date, startTime: '09:00', startIsDeparture: true, stops: [] };
  }
  function newStop(p) {
    return {
      id: uid('s'), name: p.name, placeId: p.placeId || '', lat: round5(p.lat), lng: round5(p.lng),
      address: p.address || '', stayMin: p.stayMin ?? 60, note: '', legMode: p.legMode || 'walk', // new stops default to walking; change per leg in the card
      tag: p.tag ?? guessTag(p),
    };
  }

  // ── place tags: each kind has its own pin colour and mark on the map ──
  // Icons: Material Icons (Apache 2.0) except the tower and torii, drawn here.
  const TAGS = [
    { id: 'sight', label: '명소', color: '#0ca678', icon: '<circle cx="12" cy="12" r="3.2"/><path d="M9 2 7.17 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2h-3.17L15 2H9zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5z"/>' },
    { id: 'view', label: '전망대', color: '#4c6ef5', icon: '<path d="M11 1h2v4h1.2l-.4 3.5h.9L16.6 22h-2.3l-1-6.5h-2.6l-1 6.5H7.4L9.3 8.5h.9L9.8 5H11z"/><rect x="7.5" y="9.5" width="9" height="3" rx="1.5"/>' },
    { id: 'food', label: '음식점', color: '#f76707', icon: '<path d="M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z"/>' },
    { id: 'cafe', label: '카페', color: '#8c5a2b', icon: '<path d="M20 3H4v10c0 2.21 1.79 4 4 4h6c2.21 0 4-1.79 4-4v-3h2c1.11 0 2-.9 2-2V5c0-1.11-.89-2-2-2zm0 5h-2V5h2v3zM4 19h16v2H4z"/>' },
    { id: 'shop', label: '쇼핑', color: '#e64980', icon: '<path d="M19 6h-2c0-2.76-2.24-5-5-5S7 3.24 7 6H5c-1.1 0-1.99.9-1.99 2L3 20c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-7-3c1.66 0 3 1.34 3 3H9c0-1.66 1.34-3 3-3zm0 10c-2.76 0-5-2.24-5-5h2c0 1.66 1.34 3 3 3s3-1.34 3-3h2c0 2.76-2.24 5-5 5z"/>' },
    { id: 'temple', label: '신사·절', color: '#862e9c', icon: '<path d="M2 3c4 1.4 16 1.4 20 0v3.2c-.9.3-1.9.5-2.9.6V8.5h-2.3V7.1c-3.2.2-6.4.2-9.6 0v1.4H4.9V6.8C3.9 6.7 2.9 6.5 2 6.2z"/><path d="M3.5 10h17v2.2h-1.4V22h-2.4v-9.8H7.3V22H4.9v-9.8H3.5z"/>' },
    { id: 'park', label: '공원·자연', color: '#5c940d', icon: '<path d="M17 12h2L12 2 5.05 12H7l-3.9 6h6.92v4h3.96v-4H21z"/>' },
    { id: 'museum', label: '박물관·미술관', color: '#1098ad', icon: '<path d="M4 10v7h3v-7H4zm6 0v7h3v-7h-3zM2 22h19v-3H2v3zm14-12v7h3v-7h-3zm-4.5-9L2 6v2h19V6l-9.5-5z"/>' },
    { id: 'hotel', label: '숙소', color: '#5f3dc4', icon: '<path d="M7 13c1.66 0 3-1.34 3-3S8.66 7 7 7s-3 1.34-3 3 1.34 3 3 3zm12-6h-8v7H3V5H1v15h2v-3h18v3h2v-9c0-2.21-1.79-4-4-4z"/>' },
    { id: 'station', label: '역·공항', color: '#343a40', icon: '<path d="M12 2c-4 0-8 .5-8 4v9.5C4 17.43 5.57 19 7.5 19L6 20.5v.5h2.23l2-2H14l2 2h2v-.5L16.5 19c1.93 0 3.5-1.57 3.5-3.5V6c0-3.5-3.58-4-8-4zM7.5 17c-.83 0-1.5-.67-1.5-1.5S6.67 14 7.5 14s1.5.67 1.5 1.5S8.33 17 7.5 17zm3.5-7H6V6h5v4zm2 0V6h5v4h-5zm3.5 7c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"/>' },
  ];
  const TAG_BY_ID = Object.fromEntries(TAGS.map((t) => [t.id, t]));
  // Google place types → tag (the primary type first, then the rest in Google's order)
  const TYPE_TAGS = [
    [/^observation_deck$/, 'view'],
    [/^(cafe|coffee_shop|tea_house|cat_cafe|dog_cafe|dessert_shop|ice_cream_shop|juice_shop|bakery|confectionery|chocolate_shop|donut_shop)$/, 'cafe'],
    [/restaurant$|^(food|meal_takeaway|meal_delivery|bar|pub|izakaya|food_court|diner|deli|wine_bar|bar_and_grill)$/, 'food'],
    [/^(shinto_shrine|buddhist_temple|hindu_temple|place_of_worship|church|mosque|synagogue)$/, 'temple'],
    [/^(museum|art_gallery|art_museum|history_museum|planetarium|cultural_center)$/, 'museum'],
    [/^(park|national_park|state_park|city_park|garden|botanical_garden|hiking_area|beach|zoo|wildlife_park|nature_preserve|campground)$/, 'park'],
    [/^(lodging|hotel|motel|hostel|japanese_inn|resort_hotel|guest_house|bed_and_breakfast|inn|budget_japanese_inn|capsule_hotel)$/, 'hotel'],
    [/station$|^(airport|international_airport|transit_depot|ferry_terminal)$/, 'station'],
    [/store$|^(shopping_mall|department_store|market|supermarket|outlet_mall|shop)$/, 'shop'],
    [/^(tourist_attraction|historical_landmark|historical_place|monument|amusement_park|aquarium|theme_park|landmark|castle|cultural_landmark|sculpture|plaza)$/, 'sight'],
  ];
  // Names that say the kind outright (stops without Google types: older stops, map points, the demo)
  const NAME_TAGS = [
    [/전망대|展望|스카이트리|スカイツリー|타워$|タワー$|tower$/i, 'view'],
    // (only temples known by name for "…지": 築地 츠키지 is a market)
    [/신사$|신궁$|神社|神宮|大社|寺$|데라$|(센소|기요미즈|긴카쿠|킨카쿠|도다이|료안|고토쿠|조조|젠코|닌나|도후쿠|난젠)지$/, 'temple'],
    [/공항$|空港|airport|(역|駅|station)$/i, 'station'],
    [/공원$|公園|정원$|庭園|교엔$|御苑/, 'park'],
    [/박물관|미술관|博物館|美術館|museum/i, 'museum'],
    [/호텔|ホテル|hotel|료칸|旅館|게스트하우스/i, 'hotel'],
    [/카페|カフェ|cafe|커피|coffee|珈琲|喫茶/i, 'cafe'],
    [/라멘|ラーメン|스시|寿司|식당|食堂|레스토랑|restaurant|이자카야|居酒屋|야키니쿠|焼肉|우동|うどん|소바|そば|돈카츠|とんかつ/i, 'food'],
    [/백화점|百貨店|쇼핑|ショッピング|아울렛|アウトレット|시장$|市場|상점가|商店街|돈키호테|ドン・キホーテ/i, 'shop'],
  ];
  function guessTag({ types, primaryType, name } = {}) {
    for (const t of [primaryType, ...(types || [])].filter(Boolean)) {
      const hit = TYPE_TAGS.find(([re]) => re.test(t));
      if (hit) return hit[1];
    }
    const hit = name && NAME_TAGS.find(([re]) => re.test(name));
    return hit ? hit[1] : '';
  }
  // A stop's tag: the one chosen ('' = none chosen on purpose), or for stops saved before tags, a guess from the name
  const tagOf = (s) => TAG_BY_ID[s.tag ?? guessTag(s)] || null;
  function tagIcon(t) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('class', 'tag-ico');
    s.innerHTML = t.icon;
    return s;
  }
  // Coordinates written as strings ("35.68", hand-edited or converted files) become numbers first;
  // anything else that isn't a real coordinate fails the check instead of breaking later.
  const coordOk = (v, max) => typeof v === 'number' && isFinite(v) && Math.abs(v) <= max;
  function validState(s) {
    if (!s || s.version !== 1 || !Array.isArray(s.days) || !s.days.length) return false;
    for (const d of s.days) for (const p of (d && Array.isArray(d.stops) ? d.stops : [])) {
      if (!p) continue;
      for (const k of ['lat', 'lng']) if (typeof p[k] === 'string' && p[k].trim() !== '' && isFinite(+p[k])) p[k] = +p[k];
    }
    return s.days.every((d) => d && d.id && Array.isArray(d.stops) &&
      (d.date == null || d.date === '' || /^\d{4}-\d\d-\d\d$/.test(d.date)) &&
      (d.startTime == null || d.startTime === '' || /^\d\d:\d\d$/.test(d.startTime)) &&
      d.stops.every((p) => p && p.id && coordOk(p.lat, 90) && coordOk(p.lng, 180)));
  }

  // cache
  // Transit answers are timetables, so they are kept per departure: the same
  // pair twice a day (hotel → station at 9:00 and at 18:00) has two entries instead of one that is
  // refetched back and forth. Walk / drive don't depend on the time.
  const pairKey = (mode, a, b) => `${mode === 'transit' ? TRANSIT_KEY : mode}|${(+a.lat).toFixed(5)},${(+a.lng).toFixed(5)}|${(+b.lat).toFixed(5)},${(+b.lng).toFixed(5)}`;
  const cacheKey = (mode, a, b, depMs) => pairKey(mode, a, b) + (mode === 'transit' && depMs != null ? `|${fmtLocalIso(depMs).slice(0, 16)}` : '');
  const TIMES_PER_PAIR = 4;
  function cachePut(key, route) {
    route.savedAt = Date.now();
    cache[key] = route;
    if (live) {
      live.routes.set(key, route);
      live.sentRoutes.delete(key);
      liveChanged();
    }
    // keep the latest few departures of one pair
    const pair = /^(tw8\|[^|]+\|[^|]+)\|/.exec(key)?.[1];
    if (pair) {
      const same = Object.keys(cache).filter((k) => k.startsWith(`${pair}|`)).sort((x, y) => (cache[y].savedAt || 0) - (cache[x].savedAt || 0));
      same.slice(TIMES_PER_PAIR).forEach((k) => delete cache[k]);
    }
    for (let tries = 0; tries < 20; tries++) {
      if (store(LS_CACHE, packCache(cache))) return;
      // over quota: drop the oldest quarter and retry
      const keys = Object.keys(cache).sort((x, y) => (cache[x].savedAt || 0) - (cache[y].savedAt || 0));
      if (keys.length <= 1) return;
      keys.slice(0, Math.ceil(keys.length / 4)).forEach((k) => delete cache[k]);
    }
  }

  // ── fixtures (mock mode) ─────────────────────────────────
  const fixtureCache = {};
  async function fixture(name) {
    if (!fixtureCache[name]) {
      fixtureCache[name] = fetch(`fixtures/${name}`).then((r) => {
        if (!r.ok) throw new Error(`fixtures/${name} 를 읽지 못했습니다`);
        return r.json();
      });
    }
    return clone(await fixtureCache[name]);
  }

  // Similarity transform that maps fixture start/goal onto the requested start/goal,
  // so mock routes have a plausible shape between any two stops.
  function similarity(s0, g0, s1, g1) {
    const k = Math.cos((s1[0] * Math.PI) / 180);
    const toZ = (p) => [p[1] * k, p[0]];
    const A = toZ(s0), B = toZ(g0), C = toZ(s1), D = toZ(g1);
    const ux = B[0] - A[0], uy = B[1] - A[1], vx = D[0] - C[0], vy = D[1] - C[1];
    const den = ux * ux + uy * uy || 1e-12;
    const ar = (vx * ux + vy * uy) / den, ai = (vy * ux - vx * uy) / den;
    return (p) => {
      const z = toZ(p), x = z[0] - A[0], y = z[1] - A[1];
      return [round5(C[1] + ai * x + ar * y), round5((C[0] + ar * x - ai * y) / k)];
    };
  }
  const ll = (p) => ({ lat: p[0], lng: p[1] });

  async function mockNavitime(a, b, depMs) {
    if (MOCK_FAIL.includes('transit')) { await sleep(300); throw new Error('목업: 대중교통 조회 실패 (?fail=transit)'); }
    const fx = await fixture('navitime_route_transit.json');
    const it = fx.items[0], secs = it.sections, m = it.summary.move;
    const s0 = [secs[0].coord.lat, secs[0].coord.lon], g0 = [secs.at(-1).coord.lat, secs.at(-1).coord.lon];
    const tf = similarity(s0, g0, [a.lat, a.lng], [b.lat, b.lng]);
    const ratio = Math.max(0.25, haversine(a, b) / haversine(ll(s0), ll(g0)));
    const base = parseIsoJst(m.from_time);
    const tt = (iso) => fmtIsoJst(depMs + Math.round(((parseIsoJst(iso) - base) * ratio) / MIN) * MIN);
    for (const s of secs) {
      if (s.coord) { const [la, lo] = tf([s.coord.lat, s.coord.lon]); s.coord = { lat: la, lon: lo }; }
      if (s.from_time) {
        s.from_time = tt(s.from_time); s.to_time = tt(s.to_time);
        s.time = Math.round((parseIsoJst(s.to_time) - parseIsoJst(s.from_time)) / MIN);
        s.distance = Math.round(s.distance * ratio);
      }
    }
    m.from_time = tt(m.from_time); m.to_time = tt(m.to_time);
    m.time = Math.round((parseIsoJst(m.to_time) - parseIsoJst(m.from_time)) / MIN);
    m.distance = Math.round(m.distance * ratio); m.walk_distance = Math.round(m.walk_distance * ratio);
    for (const f of it.shapes.features) {
      f.geometry.coordinates = f.geometry.coordinates.map(([lo, la]) => { const [y, x] = tf([la, lo]); return [x, y]; });
    }
    // Second candidate: JR replaced by a Tokyo Metro line, 4 minutes slower, so the
    // subway preference and the candidate picker can be tried without a key.
    const alt = clone(it);
    const late = (iso) => fmtIsoJst(parseIsoJst(iso) + 4 * MIN);
    let after = false;
    for (const s of alt.sections) {
      if (s.transport?.color === '#9ACD32') {
        Object.assign(s, { line_name: '東京メトロ日比谷線' });
        Object.assign(s.transport, { name: '東京メトロ日比谷線', color: '#B5B5AC', company: { id: '00000075', name: '東京地下鉄' }, destination: { name: '中目黒' } });
        s.to_time = late(s.to_time); s.time += 4; after = true;
      } else if (after && s.from_time) { s.from_time = late(s.from_time); s.to_time = late(s.to_time); }
    }
    // the Hibiya ride boards at Ueno (H17) and alights at Akihabara (H15)
    for (const s of alt.sections) {
      if (s.numbering?.departure?.[0]?.symbol === 'JY') s.numbering.departure = [{ symbol: 'H', number: '17' }];
      if (s.numbering?.arrival?.[0]?.symbol === 'JY') s.numbering.arrival = [{ symbol: 'H', number: '15' }];
    }
    alt.summary.move.to_time = late(alt.summary.move.to_time); alt.summary.move.time += 4;
    alt.shapes.features.forEach((f) => { if (f.properties.inline?.color === '#9ACD32') f.properties.inline.color = '#B5B5AC'; });
    fx.items.push(alt);
    await sleep(350);
    return fx;
  }

  async function mockRoutes(a, b, mode) {
    if (MOCK_FAIL.includes(mode)) { await sleep(250); throw new Error(`목업: ${MODE_LABEL[mode]} 조회 실패 (?fail=${mode})`); }
    const fx = await fixture(mode === 'walk' ? 'routes_walk.json' : 'routes_drive.json');
    const r = fx.routes[0];
    const pts = decodePolyline(r.polyline.encodedPolyline);
    const tf = similarity(pts[0], pts.at(-1), [a.lat, a.lng], [b.lat, b.lng]);
    const ratio = Math.max(0.1, haversine(a, b) / haversine(ll(pts[0]), ll(pts.at(-1))));
    r._coords = pts.map(tf);
    r.duration = `${Math.round(parseInt(r.duration, 10) * ratio)}s`;
    r.distanceMeters = Math.round(r.distanceMeters * ratio);
    await sleep(200);
    return fx;
  }

  // ── providers ────────────────────────────────────────────
  async function fetchJson(url, opts, label, onResponse) {
    let res;
    try { res = await fetch(url, opts); } catch {
      throw new Error(`${label} 요청이 브라우저에서 차단되었습니다 (CORS 또는 네트워크). 설정의 프록시 항목을 확인하세요.`);
    }
    onResponse?.(res);
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    if (!res.ok) {
      const msg = body?.error?.message || body?.message || text.slice(0, 160) || res.statusText;
      throw new Error(`${label} ${res.status}: ${msg}`);
    }
    if (body == null) throw new Error(`${label}: JSON이 아닌 응답`);
    return body;
  }

  function naviGet(path, qs) {
    const relay = naviViaRelay();
    const base = (S.naviBase || (relay ? CFG.naviProxy : `https://${S.rapidHost || NAVI_HOST}`)).replace(/\/+$/, '');
    return fetchJson(`${base}${path}?${qs}`, {
      headers: relay ? {} : { 'x-rapidapi-key': S.rapidKey, 'x-rapidapi-host': S.rapidHost || NAVI_HOST },
    }, 'NAVITIME', recordQuota);
  }

  // RapidAPI reports the plan's monthly allowance in response headers (free plan: 500, hard limit).
  function recordQuota(res) {
    const limit = Number(res.headers.get('x-ratelimit-requests-limit'));
    const remaining = Number(res.headers.get('x-ratelimit-requests-remaining'));
    const resetSec = Number(res.headers.get('x-ratelimit-requests-reset'));
    if (!limit || !isFinite(remaining)) return;
    store(LS_QUOTA, { limit, remaining, resetAt: isFinite(resetSec) ? Date.now() + resetSec * 1000 : null, at: Date.now() });
  }
  function quotaText() {
    const q = load(LS_QUOTA, null);
    if (!q) return '아직 호출 기록이 없습니다.';
    const reset = q.resetAt ? ` · ${new Date(q.resetAt).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })} 초기화` : '';
    return `이번 달 남은 호출 ${q.remaining} / ${q.limit}${reset}`;
  }

  const hasFeatures = (fc) => fc && Array.isArray(fc.features) && fc.features.length > 0;

  async function fetchNavitime(a, b, depMs) {
    const qs = new URLSearchParams({
      start: `${a.lat},${a.lng}`, goal: `${b.lat},${b.lng}`, start_time: fmtLocalIso(depMs),
      // Up to 5 candidates in one call (same quota cost as 1); the client picks one, see pickOption().
      limit: String(NAVI_CANDIDATES), shape: 'true', shape_color: 'railway_line', datum: 'wgs84', coord_unit: 'degree',
    });
    if (S.walkSpeed) qs.set('walk_speed', S.walkSpeed);
    if (S.unuse) qs.set('unuse', S.unuse.trim());
    if (S.order && S.order !== 'time_optimized') qs.set('order', S.order);

    const json = MOCK ? await mockNavitime(a, b, depMs) : await naviGet('/route_transit', qs);
    const items = json.items || [];
    if (!items.length) throw new Error('NAVITIME: 경로를 찾지 못했습니다');

    const options = [];
    for (const [idx, item] of items.entries()) {
      let shapes = item.shapes;
      if (!hasFeatures(shapes) && !MOCK && idx === 0) {
        // Fallback documented in CLAUDE.md: shape=true may be ignored on the RapidAPI edition.
        try {
          const q2 = new URLSearchParams(qs);
          q2.delete('limit'); q2.delete('shape');
          q2.set('format', 'geojson'); q2.set('options', 'transport_shape');
          const sj = await naviGet('/shape_transit', q2);
          shapes = sj.type === 'FeatureCollection' ? sj : sj.shapes || sj.items?.[0]?.shapes;
        } catch (e) { console.warn('shape_transit failed', e); }
      }
      options.push(normalizeNavitime(item, shapes, a, b, depMs));
    }
    // every candidate NAVITIME returns is kept and shown, none merged or hidden; walk variants are added
    if (!MOCK) {
      try { options.push(...(await terminalRuns(options, a, b, depMs, qs))); } catch (e) { console.warn('terminal runs failed', e); }
    }
    try { options.push(...(await walkVariants(options, b))); } catch (e) { console.warn('walk variants failed', e); }
    // added candidates are ranked with the rest instead of trailing at the bottom
    options.sort((x, y) => (rideMin(x) ?? 1e9) - (rideMin(y) ?? 1e9));
    return { provider: 'navitime', requestedDep: fmtLocalIso(depMs), options };
  }

  // The Skyliner runs on to Keisei-Ueno, but for many Tokyo goals NAVITIME only offers getting off at
  // Nippori and changing to JR. When some candidate rides one of these lines but none rides it to the
  // terminal, ask NAVITIME once more with the terminal as the goal and walk the rest (Google walking route).
  // One entry per train service: "a Keisei local reaches Ueno" must not stand in for "the Skyliner does".
  const TERMINALS = [
    { re: /スカイライナー/, name: '京成上野', lat: 35.71137, lng: 139.77357 },
    { re: /京成本線/, name: '京成上野', lat: 35.71137, lng: 139.77357 },
  ];
  async function terminalRuns(options, a, goal, depMs, qs) {
    const out = [];
    const rides = options.flatMap((o) => o.steps.filter((x) => x.kind === 'rail'));
    for (const t of TERMINALS) {
      const onLine = rides.filter((x) => t.re.test(String(x.line).normalize('NFKC')));
      if (!onLine.length) continue;
      if (onLine.some((x) => String(x.to || '').normalize('NFKC').startsWith(t.name))) continue; // already there
      if (haversine(t, goal) > WALKVAR_MAX_M) continue;
      const q = new URLSearchParams(qs);
      q.set('goal', `${t.lat},${t.lng}`);
      q.set('limit', '3');
      const json = await naviGet('/route_transit', q);
      for (const item of json.items || []) {
        const r = normalizeNavitime(item, item.shapes, a, t, depMs);
        if (!r.steps.some((x) => x.kind === 'rail' && t.re.test(String(x.line).normalize('NFKC')))) continue;
        const walk = await walkLeg(t, goal);
        const arrMs = parseIsoJst(r.arr) + walk.min * MIN;
        const last = r.steps.filter((x) => x.kind === 'rail').at(-1);
        out.push({
          ...r,
          viaWalk: true,
          arr: fmtIsoJst(arrMs),
          durationMin: Math.round((arrMs - parseIsoJst(r.dep)) / MIN),
          distanceM: null,
          // the response's own last walk ends at the terminal point; replace it with the walk to the goal
          steps: [...r.steps.filter((x, i, all) => !(i === all.length - 1 && x.kind === 'walk')), {
            kind: 'walk', line: '도보', from: last?.to || t.name, to: null, gateway: '', dep: r.arr, arr: fmtIsoJst(arrMs),
            min: walk.min, distanceM: walk.distanceM,
          }],
          paths: [...r.paths, { coords: walk.coords, color: COLORS.walk, style: 'dashed' }],
        });
        break; // one terminal run per line is enough
      }
    }
    return out;
  }

  // NAVITIME never offers "stay on the Skyliner to Keisei-Ueno and walk": it always adds a subway hop
  // instead. Google Maps does offer it, so build those candidates here: for every station where a
  // candidate changes trains and the goal is within WALKVAR_MAX_M (about 35–40 minutes on foot), make a
  // copy that gets off there and walks (walking route from Google, or an estimate without a key).
  // The user decides from the shown times; the cap only keeps one leg from firing dozens of walk calls.
  const WALKVAR_MAX_M = 3000, WALKVAR_MAX = 5;
  async function walkVariants(options, goal) {
    const out = [], seen = new Set();
    for (const o of options) {
      const rideIdx = o.steps.map((x, i) => (x.kind === 'rail' ? i : -1)).filter((i) => i >= 0);
      for (let r = 0; r < rideIdx.length - 1 && out.length < WALKVAR_MAX; r++) {
        const at = o.steps[rideIdx[r]];
        if (!at.toCoord || !at.arr) continue;
        const from = { lat: at.toCoord[0], lng: at.toCoord[1] };
        if (haversine(from, goal) > WALKVAR_MAX_M) continue;
        const kept = o.steps.slice(0, rideIdx[r] + 1);
        const sig = kept.filter((x) => x.kind === 'rail').map((x) => `${x.line}@${x.from}>${x.to}`).join('|');
        if (seen.has(sig)) continue;
        seen.add(sig);
        const walk = await walkLeg(from, goal);
        const arrMs = parseIsoJst(at.arr) + walk.min * MIN;
        const rides = kept.filter((x) => x.kind === 'rail');
        // a ride priced 0 is paid on a later segment we dropped, so the total is unknown then
        const fare = rides.some((x) => x.fare === 0 || x.fare == null) ? null
          : rides.reduce((n, x) => n + x.fare + (x.surcharge || 0), 0);
        // shapes up to the station where we get off: the path whose end is nearest to it
        let cut = 0, bestD = Infinity;
        o.paths.forEach((p, i) => {
          const end = p.coords.at(-1);
          const d = haversine({ lat: end[0], lng: end[1] }, from);
          if (d < bestD) { bestD = d; cut = i; }
        });
        out.push({
          ...o,
          viaWalk: true,
          arr: fmtIsoJst(arrMs),
          durationMin: Math.round((arrMs - parseIsoJst(o.dep)) / MIN),
          transfers: Math.max(0, rides.length - 1),
          fare, fareTicket: null,
          distanceM: null,
          steps: [...kept, {
            kind: 'walk', line: '도보', from: at.to, to: null, gateway: '', dep: at.arr, arr: fmtIsoJst(arrMs),
            min: walk.min, distanceM: walk.distanceM,
          }],
          paths: [...o.paths.slice(0, cut + 1), { coords: walk.coords, color: COLORS.walk, style: 'dashed' }],
        });
      }
      if (out.length >= WALKVAR_MAX) break;
    }
    return out;
  }
  async function walkLeg(from, to) {
    if (!MOCK) {
      try {
        const r = await fetchGoogleRoute(from, to, 'walk');
        return { min: r.durationMin, distanceM: r.distanceM, coords: r.paths[0].coords };
      } catch (e) { console.warn('walk leg routing failed, estimating', e); }
    }
    const m = haversine(from, to) * 1.3; // street detour over straight line, at 80 m/min
    return { min: Math.max(1, Math.round(m / 80)), distanceM: Math.round(m), coords: [[from.lat, from.lng], [to.lat, to.lng]] };
  }

  // ── ODPT timetable routing (Toei) ───────────────────────
  // Toei timetables are public (CC BY 4.0) and routed locally by odpt.js. A leg uses them when both
  // ends are within ODPT_ACCESS_M of a Toei station; otherwise, or if nothing is found, NAVITIME.
  const ODPT_ACCESS_M = 900; // ≈ 15 minutes on foot
  // ── Transitous ──
  // Names come as "清澄白河 Kiyosumi-shirakawa" / "東京メトロ東西線 Tokyo Metro Tōzai Line": keep the
  // Japanese; headsigns as "(急行 Express) 中央林間 Chūō-rinkan": train type + destination.
  const TRANSITOUS = 'https://api.transitous.org/api/v6/plan';
  const jaPart = (x) => {
    const t = String(x || '').normalize('NFKC').trim();
    const m = /^(.*?[\u3040-\u30ff\u3400-\u9fff〉）)][^\s]*)\s+[A-Za-z\u00c0-\u024f(][^\u3040-\u30ff\u3400-\u9fff]*$/.exec(t);
    return (m ? m[1] : t).trim();
  };
  // "M06", "A-20", and branch codes with a lower-case letter as signed ("Mb03": Marunouchi branch)
  const stopNo = (code) => { const m = /^([A-Z][A-Za-z]{0,2})-?(\d+)$/.exec(String(code || '').normalize('NFKC')); return m ? { s: m[1], n: m[2] } : null; };
  // the feed's name for a numbered train, without the noise: "エアポート153号（新千歳空港―札幌）%0a（札幌―手稲）"
  // → エアポート153号 (a newline escaped as %0a, then the sections it runs). Duplicated operator prefixes
  // ("東武東武スカイツリーライン") are folded.
  const OP_PREFIXES = '東武|東急|京王|小田急|西武|京急|京成|相鉄|名鉄|近鉄|阪急|阪神|南海|京阪|JR';
  const DUP_PREFIX = new RegExp(`^(${OP_PREFIXES})(?=(${OP_PREFIXES}))`);
  const cleanLine = (x) => {
    const s = String(x || '').split(/%0a|[\r\n]/i)[0].replace(/\s*[(（][^()（）]*[―ー－~〜-][^()（）]*[)）]\s*$/, '').trim();
    const m = DUP_PREFIX.exec(s);
    return m && m[1] === m[2] ? s.slice(m[1].length) : s;
  };
  // the per-trip feed (jp-japan-rail) files private railways' limited expresses under "JR"
  const TRAIN_OPERATORS = [[/ラピート|サザン|こうや|りんかん|泉北ライナー/, '南海電気鉄道'], [/スカイライナー|モーニングライナー|イブニングライナー|シティライナー/, '京成電鉄'],
    [/ロマンスカー|はこね|えのしま|さがみ|モーニングウェイ|ホームウェイ/, '小田急電鉄'], [/スペーシア|リバティ|けごん|きぬ|りょうもう|アーバンパークライナー/, '東武鉄道'],
    [/ラビュー|ちちぶ|むさし|小江戸|拝島ライナー/, '西武鉄道'], [/ひのとり|アーバンライナー|しまかぜ|あをによし|伊勢志摩ライナー|さくらライナー/, '近畿日本鉄道'],
    [/ミュースカイ/, '名古屋鉄道'], [/京王ライナー/, '京王電鉄'], [/モーニング・?ウィング|イブニング・?ウィング/, '京浜急行電鉄']];
  // a ride that needs a ticket on top of the fare (shinkansen, limited expresses, reserved liners)
  // Names only, never a plain line: 日暮里・舎人ライナー, ゆりかもめ and 湘南新宿ライン are ordinary fares.
  const PAID_TRAINS = /新幹線|特急|ラピート|はるか|成田エクスプレス|ロマンスカー|スペーシア|リバティ|ラビュー|ひのとり|アーバンライナー|しまかぜ|ミュースカイ|サンダーバード|ひたち\d|ときわ\d|あずさ\d|かいじ\d|踊り子\d|くろしお|ソニック\d|カムイ|ライラック|すずらん\d|北斗\d|おおぞら|とかち\d|スカイライナー|(モーニング|イブニング|ホーム|シティ|TJ|拝島|京王|泉北)ライナー/;
  const PAID_TYPES = /新幹線|特急|ライナー/;
  const isPaid = (s) => !!s && !s.bus && (s.highspeed || PAID_TYPES.test(String(s.trainType || '').normalize('NFKC')) || PAID_TRAINS.test(String(s.line || '').normalize('NFKC')));
  // Transitous gives every stop as "光が丘 Hikarigaoka": when the Japanese has no Korean yet, read the
  // romaji (→ 히카리가오카) and remember it with the other learned names
  let learnTimer = null;
  function learnFromRomaji(full) {
    const ja = jaPart(full), en = String(full || '').normalize('NFKC').slice(ja.length).replace(/\(.*?\)/g, '').trim();
    if (!ja || !en || !N.hasJapanese(ja)) return;
    for (const key of new Set([ja, cleanName(ja, 'station'), ja.replace(/〈.*〉$/, '')])) {
      const known = N.ko(key, learned);
      if (known && !N.hasJapanese(known)) continue;
      const k = N.romajiKo(en);
      if (k) learned[key] = k;
    }
    clearTimeout(learnTimer);
    learnTimer = setTimeout(() => { store(LS_NAMES, learned); syncMapNames(); }, 500);
  }

  // JR East line colours (station signs), for a numbered-feed ride with no named twin in the answer
  const JR_COLORS = { JY: '#80c241', JK: '#00b2e5', JB: '#ffd400', JC: '#f15a22', JO: '#0067c0', JT: '#f68b1e', JU: '#f68b1e',
    JS: '#e21f26', JA: '#00ac9a', JE: '#c9242f', JH: '#80c241', JJ: '#00b261', JL: '#868587', JM: '#f15a22', JN: '#ffd400', JI: '#00b48d' };
  // "#0065AF", "0065AF", and the short "#fc6" OpenStreetMap sometimes has (西鉄貝塚線, 神戸電鉄)
  const cssHex = (c) => {
    const s = String(c || '');
    const m = /^#?([0-9a-f]{6})$/i.exec(s);
    if (m) return `#${m[1]}`;
    const k = /^#([0-9a-f]{3})$/i.exec(s);
    return k ? `#${k[1].replace(/./g, (x) => x + x)}` : null;
  };
  // OpenStreetMap writes the operator's legal name; the feeds and the marks use the brand
  const JR_BRANDS = [[/東日本旅客鉄道/, 'JR東日本'], [/東海旅客鉄道/, 'JR東海'], [/西日本旅客鉄道/, 'JR西日本'], [/北海道旅客鉄道/, 'JR北海道'],
    [/九州旅客鉄道/, 'JR九州'], [/四国旅客鉄道/, 'JR四国'], [/大阪市高速電気軌道/, 'Osaka Metro']];
  const jrCompany = (op) => JR_BRANDS.find(([re]) => re.test(op || ''))?.[1] || op;
  // From the named feed in the same answer, per line symbol (JO …): colour, track shapes, station numbers
  let transitRefs = new Map();
  function collectRefs(json) {
    const refs = new Map();
    for (const it of json.itineraries || []) for (const l of it.legs || []) {
      const ref = String(l.routeShortName || '').normalize('NFKC');
      if (l.mode === 'WALK' || !/^[A-Z]{1,3}$/.test(ref)) continue;
      const r = refs.get(ref) || refs.set(ref, { color: null, shapes: [], codes: new Map(), stops: new Map(), routeId: null, trips: [] }).get(ref);
      r.routeId ||= l.routeId || null;
      r.color ||= cssHex(l.routeColor);
      if (l.legGeometry?.points) r.shapes.push(decodePolyline(l.legGeometry.points, l.legGeometry.precision || 6).map(([x, y]) => [round5(x), round5(y)]));
      r.trips.push({ dir: l.directionId ?? null, order: [l.from, ...(l.intermediateStops || []), l.to].map((p) => jaPart(p?.name || '')) });
      for (const p of [l.from, ...(l.intermediateStops || []), l.to]) {
        if (p?.stopCode && p.name) r.codes.set(jaPart(p.name), p.stopCode);
        if (p?.stopId && p.name) r.stops.set(jaPart(p.name), p.stopId);
      }
    }
    return refs;
  }
  // Merge connected OSM segments and slice between projections of `a` and `b`
  function mergeShapes(shapes, maxGap = 20) {
    const d = (p, q) => haversine({ lat: p[0], lng: p[1] }, { lat: q[0], lng: q[1] });
    const chains = shapes.map((s) => s.slice());
    let merged = true;
    while (merged) {
      merged = false;
      for (let i = 0; i < chains.length; i++) if (chains[i]) for (let j = i + 1; j < chains.length; j++) if (chains[j]) {
        const a = chains[i], b = chains[j];
        if (d(a.at(-1), b[0]) <= maxGap) { chains[i] = a.concat(b.slice(1)); chains[j] = null; merged = true; }
        else if (d(a.at(-1), b.at(-1)) <= maxGap) { chains[i] = a.concat(b.slice(0, -1).reverse()); chains[j] = null; merged = true; }
        else if (d(b.at(-1), a[0]) <= maxGap) { chains[i] = b.concat(a.slice(1)); chains[j] = null; merged = true; }
        else if (d(a[0], b[0]) <= maxGap) { chains[i] = b.slice(1).reverse().concat(a); chains[j] = null; merged = true; }
      }
    }
    return chains.filter(Boolean);
  }
  function projOnChain(sh, pt) {
    const k = Math.cos(pt[0] * Math.PI / 180), M = 111320;
    let best = { i: 0, t: 0, p: sh[0], d: Infinity };
    for (let i = 0; i + 1 < sh.length; i++) {
      const a = sh[i], b = sh[i + 1];
      const ax = (a[1] - pt[1]) * M * k, ay = (a[0] - pt[0]) * M;
      const bx = (b[1] - pt[1]) * M * k, by = (b[0] - pt[0]) * M;
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const dist = Math.hypot(ax + t * dx, ay + t * dy);
      if (dist < best.d) best = { i, t, p: [round5(a[0] + t * (b[0] - a[0])), round5(a[1] + t * (b[1] - a[1]))], d: dist };
    }
    return best;
  }
  function cutTrack(shape, from, to, maxOffset) {
    if (shape.length < 2) return null;
    const a = projOnChain(shape, from), b = projOnChain(shape, to);
    if (a.d > maxOffset || b.d > maxOffset || Math.abs(a.i + a.t - b.i - b.t) < 1e-4) return null;
    const reversed = a.i + a.t > b.i + b.t;
    const [start, end] = reversed ? [b, a] : [a, b];
    const coords = [start.p, ...shape.slice(start.i + 1, end.i + 1), end.p];
    return { coords: reversed ? coords.reverse() : coords, distance: a.d + b.d };
  }

  function shapeAlong(shapes, a, b, accepts, maxOffset = 300) {
    const chains = mergeShapes(shapes);
    // Keep complete branches available when merging near endpoints joins parallel tracks.
    for (const shape of accepts ? [...shapes, ...chains] : chains) {
      const cut = cutTrack(shape, a, b, maxOffset);
      if (cut && (!accepts || accepts(cut.coords))) return cut.coords;
    }
    return null;
  }

  // Some feeds insert a short out-and-back from the rail centerline to a station coordinate.
  function removeRailSpurs(coords) {
    const same = (a, b) => b && a[0] === b[0] && a[1] === b[1];
    const clean = [];
    for (const point of coords) {
      const last = clean.at(-1);
      if (same(point, last)) continue;
      if (same(point, clean.at(-2)) &&
          haversine({ lat: point[0], lng: point[1] }, { lat: last[0], lng: last[1] }) <= 60) clean.pop();
      else clean.push(point);
    }
    return clean;
  }

  // A shape that doubles back: far longer than the ride through its stops, or turning around
  function badShape(geo, stopsLine) {
    const len = (pts) => pts.reduce((t, p, i) => (i ? t + haversine({ lat: pts[i - 1][0], lng: pts[i - 1][1] }, { lat: p[0], lng: p[1] }) : 0), 0);
    let uturns = 0;
    for (let i = 2; i < geo.length; i++) {
      const ax = geo[i - 1][0] - geo[i - 2][0], ay = geo[i - 1][1] - geo[i - 2][1], bx = geo[i][0] - geo[i - 1][0], by = geo[i][1] - geo[i - 1][1];
      const a = Math.hypot(ax, ay), b = Math.hypot(bx, by);
      // A few meters of rounding or a duplicated vertex can look like a reversal.
      if (Math.min(a, b) > 0.000055 && (ax * bx + ay * by) / (a * b) < -0.86) uturns++;
    }
    return uturns >= 2 || len(geo) > len(stopsLine) * 1.6 + 1000;
  }
  function trackFollowsStops(track, stops, maxOffset = 150, offsets = []) {
    if (badShape(track, stops)) return false;
    let previous = -1;
    return stops.every((stop, i) => {
      const p = projOnChain(track, stop);
      const along = p.i + p.t;
      if (p.d > (offsets[i] ?? maxOffset) || along < previous) return false;
      previous = along;
      return true;
    });
  }
  // the line two stations share (OpenStreetMap station data), preferring the operator given
  // (the feed's own colour, when it has one, tells lines through the same two stations apart:
  // Osaka Metro red = 御堂筋線)
  const hexDist = (p, q) => {
    const a = cssHex(p), b = cssHex(q);
    if (!a || !b) return Infinity;
    const x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
    return Math.hypot((x >> 16) - (y >> 16), ((x >> 8) & 255) - ((y >> 8) & 255), (x & 255) - (y & 255));
  };
  // stations of the data with this name (or the same reading: feed 難波, OpenStreetMap なんば → 난바) near pt
  const stReading = (x) => { const k = N.ko(stKey(x)); return k && !N.hasJapanese(k) ? k.replace(/\s+/g, '') : null; };
  function stationsNamed(ja, pt) {
    if (!stationsData || !ja || !pt) return [];
    const key = stKey(ja), ko = stReading(ja);
    return stationsData.stations.filter((st) => Math.abs(st[3] - pt[0]) < 0.006 && Math.abs(st[4] - pt[1]) < 0.008
      && haversine({ lat: st[3], lng: st[4] }, { lat: pt[0], lng: pt[1] }) < 600
      && (stKey(st[0]) === key || (ko && stReading(st[0]) === ko)));
  }
  // every line the two stations share
  function sharedLines(fromJa, fromPt, toJa, toPt) {
    const a = new Set(stationsNamed(fromJa, fromPt).flatMap((st) => st[5]));
    return [...new Set(stationsNamed(toJa, toPt).flatMap((st) => st[5]))].filter((i) => a.has(i)).map((i) => stationsData.lines[i]);
  }
  function lineBetween(fromJa, fromPt, toJa, toPt, company, color) {
    if (!stationsData || !fromJa || !toJa) return null;
    const a = new Set(stationsNamed(fromJa, fromPt).flatMap((st) => st[5]));
    const toLines = [...new Set(stationsNamed(toJa, toPt).flatMap((st) => st[5]))];
    const shared = toLines.filter((i) => a.has(i)).map((i) => stationsData.lines[i]);
    if (!shared.length) {
      // a train running through two lines of one operator (南海: 関西空港 on the airport line → 難波 on
      // the main line) shares no single line: name it after both lines of that operator
      const opKey = (L) => jrCompany(L.op);
      const fromL = [...a].map((i) => stationsData.lines[i]), toL = toLines.map((i) => stationsData.lines[i]);
      const pairs = fromL.flatMap((f) => toL.filter((t) => opKey(t) === opKey(f)).map((t) => [f, t]));
      if (!pairs.length) return null;
      const close = ([f]) => (hexDist(f.c, color) < 90 ? 0 : 1);
      const [f, t] = pairs.sort((x, y) => close(x) - close(y))[0];
      return { n: `${f.n}・${t.n}`, op: f.op, ref: '', c: f.c || t.c, through: true };
    }
    const jr = /^JR/.test(company || '') ? shared.filter((L) => /旅客鉄道|JR/.test(L.op) || /^JR/.test(L.n)) : shared;
    const metro = OSAKA_METRO.test(company || '') ? shared.filter((L) => OSAKA_METRO.test(L.op)) : [];
    const pool = metro.length ? metro : jr.length ? jr : shared;
    const close = (L) => (hexDist(L.c, color) < 90 ? 0 : 1);
    return pool.sort((x, y) => close(x) - close(y) || (y.ref ? 1 : 0) - (x.ref ? 1 : 0))[0];
  }

  const railLineName = (name) => cleanLine(name).normalize('NFKC').replace(OSAKA_METRO, '')
    .replace(LINE_OPS, '').replace(LINE_OPS, '').replace(SERVICE_TAIL, '').replace(/\s+/g, '');

  const OSAKA_METRO_LINES = [
    ['M', '御堂筋線', '#E5171F'], ['T', '谷町線', '#522886'], ['Y', '四つ橋線', '#0078BA'],
    ['C', '中央線', '#019A66'], ['S', '千日前線', '#E44D93'], ['K', '堺筋線', '#814721'],
    ['N', '長堀鶴見緑地線', '#A9CC51'], ['I', '今里筋線', '#EE7B1A'], ['P', '南港ポートタウン線', '#00A0DE'],
  ].map(([ref, name, c]) => ({ ref, n: 'Osaka Metro' + name, c, pattern: new RegExp(ref === 'P' ? name + '|ニュートラム' : name) }));
  const genericOsakaLine = (name) => /^(?:\d+|[A-Z]|열차)?$/i.test(String(name || '').normalize('NFKC').replace(OSAKA_METRO, '').trim());

  function osakaMetroLine(names, coords, ref, color) {
    const byRef = OSAKA_METRO_LINES.find((line) => line.ref === ref);
    if (byRef) return byRef;
    const stopRefs = names.map((name, i) => new Set(stationsNamed(name, coords[i])
      .flatMap((st) => st[5]).map((idx) => stationsData.lines[idx])
      .filter((line) => OSAKA_METRO.test(line.op) && line.ref).map((line) => line.ref)))
      .filter((refs) => refs.size);
    const candidates = OSAKA_METRO_LINES.filter((line) => stopRefs.every((refs) => refs.has(line.ref)));
    // Route colours come from the feed, with small variations from the operator's colours (e.g. #0078BE).
    const hex = cssHex(color)?.toUpperCase();
    const match = OSAKA_METRO_LINES.filter((line) => hexDist(line.c, hex) <= 12
      || hex === ICON_COLORS['osakametro-' + line.ref]?.toUpperCase());
    if (match.length === 1) return !candidates.length || candidates.includes(match[0]) ? match[0] : null;
    return stopRefs.length >= 2 && candidates.length === 1 ? candidates[0] : null;
  }

  let railIdentities;
  function railShapeRequest({ line, company, ref, highspeed, inferred }, stops, names) {
    if (!stationsData || inferred?.through) return null;
    const shared = sharedLines(names[0], stops[0], names.at(-1), stops.at(-1));
    const companyId = companyKey(inferred?.op || company);
    const name = railLineName(inferred?.n || line);
    const own = shared.filter((L) => companyKey(L.op) === companyId);
    const named = (lines) => lines.filter((L) => railLineName(L.n) === name);
    let candidates = named(own);
    if (!candidates.length) candidates = named(shared);
    if (!candidates.length && highspeed && isTohokuService(line)) {
      candidates = shared.filter((L) => L.n === TOHOKU_SHINKANSEN);
    }
    if (!candidates.length && ref) candidates = own.filter((L) => L.ref === ref);
    if (!candidates.length) {
      // A feed can name a platform or use a different spelling of its station. Use the line's
      // identity to find its shapes. The slice must still pass every stop in order.
      railIdentities ||= stationsData.lines.map((L) => ({ L, op: companyKey(L.op), name: railLineName(L.n) }));
      const ownLines = railIdentities.filter((x) => companyId && x.op === companyId);
      let matching = ownLines.filter((x) => x.name === name);
      if (!matching.length && name.length > 2) matching = ownLines.filter((x) => x.name.endsWith(name));
      if (!matching.length && ref) matching = ownLines.filter((x) => x.L.ref === ref);
      if (!matching.length && !companyId) matching = railIdentities.filter((x) => x.name === name);
      candidates = matching.map((x) => x.L);
    }
    // Different operator spellings can describe the same line. Keep its alternative shapes.
    const identities = new Set(candidates.map((L) => JSON.stringify([companyKey(L.op), railLineName(L.n)])));
    if (identities.size !== 1) return null;
    return [candidates.map((L) => stationsData.lines.indexOf(L)), encodePolyline(stops), names];
  }

  const SLACK_M = 80; // a stop this much farther on foot still counts as "about as near"
  const walkMinFor = (m) => Math.max(1, Math.round((m * 1.3) / 80)); // street detour, 80 m/min
  const DROP_SLACK_M = 120, DROP_LATE_MIN = 3;
  // (depMs: the asked departure — a new walk never starts before it)
  function dropNeedlessRides(it, a, b, depMs = -Infinity) {
    const pt = (p) => ({ lat: p.lat, lng: p.lon });
    const rides = () => it.legs.map((l, i) => (l.mode === 'WALK' ? -1 : i)).filter((i) => i >= 0);
    const walkLeg = (from, to, t0, t1) => ({ mode: 'WALK', from: { ...from }, to: { ...to }, startTime: new Date(t0).toISOString(), endTime: new Date(t1).toISOString(),
      duration: Math.round((t1 - t0) / 1000), distance: Math.round(haversine(pt(from), pt(to)) * 1.3), legGeometry: null, reshape: true });
    for (let guard = 0; guard < 3; guard++) {
      const r = rides();
      if (r.length < 2) return;
      // last ride: walk from where the ride before it ends
      const last = it.legs[r.at(-1)], prev = it.legs[r.at(-2)];
      const endWalk = it.legs.at(-1).mode === 'WALK' ? it.legs.at(-1) : null;
      const goal = endWalk ? endWalk.to : last.to;
      if (haversine(b, pt(prev.to)) <= haversine(b, pt(last.to)) + DROP_SLACK_M) {
        const t0 = Date.parse(prev.endTime), t1 = t0 + walkMinFor(haversine(pt(prev.to), b)) * MIN;
        if (t1 <= Date.parse(it.endTime) + DROP_LATE_MIN * MIN) {
          it.legs = [...it.legs.slice(0, r.at(-2) + 1), walkLeg(prev.to, goal, t0, t1)];
          it.endTime = new Date(t1).toISOString();
          continue;
        }
      }
      // first ride: walk straight to where the second ride starts
      const first = it.legs[r[0]], second = it.legs[r[1]];
      const start = it.legs[0].mode === 'WALK' ? it.legs[0].from : first.from;
      if (haversine(a, pt(second.from)) <= haversine(a, pt(first.from)) + DROP_SLACK_M) {
        const t1 = Date.parse(second.startTime), t0 = t1 - walkMinFor(haversine(a, pt(second.from))) * MIN;
        if (t0 < depMs) return;
        it.legs = [walkLeg(start, second.from, t0, t1), ...it.legs.slice(r[1])];
        it.startTime = new Date(t0).toISOString();
        continue;
      }
      return;
    }
  }

  function trimBacktrack(it, a, b, depMs = -Infinity) {
    const legs = it.legs || [];
    const pt = (p) => ({ lat: p.lat, lng: p.lon });
    // boarding: the first ride, reached by a walk from the origin
    const i = legs.findIndex((l) => l.mode !== 'WALK');
    if (i === 1 && legs[0].mode === 'WALK' && legs[i].intermediateStops?.length) {
      const ride = legs[i], walk = legs[0];
      const base = haversine(a, pt(ride.from));
      let k = -1;
      ride.intermediateStops.forEach((st, j) => {
        if (st.departure && st.pickupType !== 'NOT_ALLOWED' && haversine(a, pt(st)) <= base + SLACK_M
          && Date.parse(st.departure) - walkMinFor(haversine(a, pt(st))) * MIN >= depMs) k = j;
      });
      if (k >= 0) {
        const st = ride.intermediateStops[k];
        const dep = Date.parse(st.departure), w = walkMinFor(haversine(a, pt(st)));
        const geo = ride.legGeometry?.points ? decodePolyline(ride.legGeometry.points, ride.legGeometry.precision || 6) : null;
        const cut = geo && shapeAlong([geo], [st.lat, st.lon], [ride.to.lat, ride.to.lon]);
        ride.from = { ...st, name: st.name };
        ride.startTime = st.departure;
        ride.intermediateStops = ride.intermediateStops.slice(k + 1);
        ride.legGeometry = cut ? { points: encodePolyline(cut), precision: 5 } : null;
        walk.to = { ...st };
        walk.endTime = new Date(dep).toISOString();
        walk.startTime = new Date(dep - w * MIN).toISOString();
        walk.distance = Math.round(haversine(a, pt(st)) * 1.3);
        walk.legGeometry = null;
        walk.reshape = true;
        it.startTime = walk.startTime;
      }
    }
    // alighting: the last ride, followed by a walk to the goal
    const r = legs.length - 2;
    if (r >= 0 && legs.at(-1).mode === 'WALK' && legs[r].mode !== 'WALK' && legs[r].intermediateStops?.length) {
      const ride = legs[r], walk = legs.at(-1);
      const base = haversine(b, pt(ride.to));
      const k = ride.intermediateStops.findIndex((st) => st.arrival && st.dropoffType !== 'NOT_ALLOWED' && haversine(b, pt(st)) <= base + SLACK_M);
      if (k >= 0) {
        const st = ride.intermediateStops[k];
        const arr = Date.parse(st.arrival), w = walkMinFor(haversine(b, pt(st)));
        if (arr + w * MIN <= Date.parse(it.endTime)) {
          const geo = ride.legGeometry?.points ? decodePolyline(ride.legGeometry.points, ride.legGeometry.precision || 6) : null;
          const cut = geo && shapeAlong([geo], [ride.from.lat, ride.from.lon], [st.lat, st.lon]);
          ride.to = { ...st };
          ride.endTime = st.arrival;
          ride.intermediateStops = ride.intermediateStops.slice(0, k);
          ride.legGeometry = cut ? { points: encodePolyline(cut), precision: 5 } : null;
          walk.from = { ...st };
          walk.startTime = st.arrival;
          walk.endTime = new Date(arr + w * MIN).toISOString();
          walk.distance = Math.round(haversine(b, pt(st)) * 1.3);
          walk.legGeometry = null;
          walk.reshape = true;
          it.endTime = walk.endTime;
        }
      }
    }
  }

  // A first or last walk that OpenStreetMap sends far round (なんば → the Osaka Metro station next door:
  // 1.1 km for 400 m, the underground links are missing; OSRM goes round too) is asked of Google's
  // walking route once per pair of points, and Google's is used when it is shorter. Kept in jrm:gwalk.
  const LS_GWALK = 'jrm:gwalk';
  const gWalks = load(LS_GWALK, {});
  const gWalkWait = new Map();
  function googleWalk(p, q) {
    const key = [p.lat, p.lng, q.lat, q.lng].map(round5).join(',');
    if (key in gWalks) return Promise.resolve(gWalks[key]);
    if (gWalkWait.has(key)) return gWalkWait.get(key);
    const job = fetchGoogleRouteOnly(p, q, 'walk')
      .then((r) => ({ poly: encodePolyline(r.paths[0].coords), min: r.durationMin, m: r.distanceM }))
      .catch((e) => { console.warn('google walk failed', e); return null; })
      .then((g) => {
        if (g) {
          gWalks[key] = g;
          const keys = Object.keys(gWalks);
          if (keys.length > 300) keys.slice(0, keys.length - 300).forEach((k) => delete gWalks[k]);
          store(LS_GWALK, gWalks);
        }
        gWalkWait.delete(key);
        return g;
      });
    gWalkWait.set(key, job);
    return job;
  }
  async function shortenLongWalks(its) {
    if (MOCK || !S.googleKey) return;
    const pt = (x) => ({ lat: x.lat, lng: x.lon });
    const roundabout = (l) => l?.mode === 'WALK' && l.from && l.to && l.distance > 1.6 * haversine(pt(l.from), pt(l.to)) + 200;
    await Promise.all(its.flatMap((it) => {
      const legs = it.legs || [];
      return [[legs[0], true], [legs.at(-1), false]].filter(([l], i) => roundabout(l) && (i === 0 || legs.length > 1))
        .map(async ([l, first]) => {
          const g = await googleWalk(pt(l.from), pt(l.to));
          if (!g || !(g.m < l.distance) || g.min * 60 > l.duration) return;
          if (first) { l.startTime = new Date(Date.parse(l.endTime) - g.min * MIN).toISOString(); it.startTime = l.startTime; }
          else { l.endTime = new Date(Date.parse(l.startTime) + g.min * MIN).toISOString(); it.endTime = l.endTime; }
          l.duration = g.min * 60; l.distance = g.m;
          l.legGeometry = { points: g.poly, precision: 5 };
          delete l.reshape;
        });
    }));
  }

  // the nearest station with lines in the station data within NEAR_STATION_M, or null. (Operator-only
  // points of the national data include stops inside the 関西空港 terminal, as unreachable as the airport.)
  const NEAR_STATION_M = 1500;
  function nearStation(p) {
    let best = null, bestD = NEAR_STATION_M;
    for (const st of stationsData?.stations || []) {
      if (!st[5].length) continue;
      const d = haversine(p, { lat: st[3], lng: st[4] });
      if (d < bestD) { best = st; bestD = d; }
    }
    return best;
  }
  // An itinerary planned from/to a nearby station (see fetchTransitous): its first/last walk now starts
  // at a / ends at b, a straight line timed like the other made-up walks (walkMinFor)
  function walkFromPoints(it, a, b) {
    const pt = (p) => ({ lat: p.lat, lng: p.lon });
    const walkLeg = (from, to, t0, t1) => ({ mode: 'WALK', from, to, startTime: new Date(t0).toISOString(), endTime: new Date(t1).toISOString(),
      duration: Math.round((t1 - t0) / 1000), distance: Math.round(haversine(pt(from), pt(to)) * 1.3), legGeometry: null });
    if (!it.legs?.length) return;
    if (a) {
      const start = { lat: a.lat, lon: a.lng, name: 'START' };
      const first = it.legs[0], reach = first.mode === 'WALK' ? first.to : first.from;
      const t1 = Date.parse(first.mode === 'WALK' ? first.endTime : first.startTime);
      const w = walkLeg(start, { ...reach }, t1 - walkMinFor(haversine(a, pt(reach))) * MIN, t1);
      it.legs.splice(0, first.mode === 'WALK' ? 1 : 0, w);
      it.startTime = w.startTime;
    }
    if (b) {
      const end = { lat: b.lat, lon: b.lng, name: 'END' };
      const last = it.legs.at(-1), from = last.mode === 'WALK' ? last.from : last.to;
      const t0 = Date.parse(last.mode === 'WALK' ? last.startTime : last.endTime);
      const w = walkLeg({ ...from }, end, t0, t0 + walkMinFor(haversine(b, pt(from))) * MIN);
      it.legs.splice(it.legs.length - (last.mode === 'WALK' ? 1 : 0), last.mode === 'WALK' ? 1 : 0, w);
      it.endTime = w.endTime;
    }
  }

  function throughSections(stops, line, color) {
    const names = stops.map((stop) => stKey(jaPart(stop.name)));
    const oshiage = names.indexOf('押上'), takasago = names.indexOf('京成高砂');
    const chiba = names.indexOf('千葉'), sakura = names.indexOf('佐倉');
    let parts, boundaries, reverse;
    // A single vehicle can have several line IDs in its ordered list of calls.
    const last = stops.length - 1;
    const atAirport = (name) => /^(成田空港|空港第2ビル)$/.test(name);
    if (oshiage > 0 && takasago > 0 && (atAirport(names[0]) || atAirport(names[last]))
        && stops.some((stop) => stop.stopId?.includes('Toei.Asakusa.'))) {
      const viaSkyAccess = stops.some((stop) => stop.stopId?.includes('Keisei.NaritaSkyAccess.'));
      const viaMain = stops.some((stop) => stop.stopId?.includes('Keisei.Main.'));
      if (!viaSkyAccess && !viaMain) return null;
      parts = [
        { name: '도에이 아사쿠사선', color },
        { name: '게이세이 오시아게선·본선', color: '#28639d' },
        { name: viaSkyAccess ? '게이세이 나리타 스카이액세스' : '게이세이 본선', color: viaSkyAccess ? '#dc781f' : '#28639d' },
      ];
      boundaries = [oshiage, takasago];
      reverse = takasago < oshiage;
    } else if (/総武/.test(line) && chiba > 0 && sakura > 0 && names.includes('成田')
        && (atAirport(names[0]) || atAirport(names[last]))) {
      parts = ['JR 소부선 쾌속', 'JR 소부본선', 'JR 나리타선'].map((name) => ({ name, color }));
      boundaries = [chiba, sakura];
      reverse = sakura < chiba;
    } else return null;
    if (reverse) { parts.reverse(); boundaries.reverse(); }
    const edges = [0, ...boundaries, last];
    if (edges.some((edge, i) => i && edge <= edges[i - 1])) return null;
    return parts.map((part, i) => {
      const first = stops[edges[i]], end = stops[edges[i + 1]];
      const elapsed = Date.parse(end.arrival) - Date.parse(first.departure);
      return { ...part, from: names[edges[i]], to: names[edges[i + 1]],
        min: isFinite(elapsed) && elapsed >= 0 ? Math.round(elapsed / MIN) : null };
    });
  }

  function normalizeTransitous(it, a, b, depMs) {
    const steps = [], paths = [];
    it.legs.forEach((l) => {
      const t0 = Date.parse(l.startTime), t1 = Date.parse(l.endTime);
      const min = Math.max(0, Math.round((t1 - t0) / MIN));
      const geo = l.legGeometry?.points ? decodePolyline(l.legGeometry.points, l.legGeometry.precision || 6).map(([x, y]) => [round5(x), round5(y)]) : [];
      if (l.from?.name && l.from.name !== 'START') learnFromRomaji(l.from.name);
      if (l.to?.name && l.to.name !== 'END') learnFromRomaji(l.to.name);
      if (l.headsign) learnFromRomaji(String(l.headsign).normalize('NFKC').replace(/^\(.+?\)\s*/, ''));
      const fromName = l.from?.name && l.from.name !== 'START' ? jaPart(l.from.name) : null;
      const toName = l.to?.name && l.to.name !== 'END' ? jaPart(l.to.name) : null;
      if (l.mode === 'WALK') {
        if (min === 0 && !l.distance) return;
        steps.push({ kind: 'walk', line: '도보', from: fromName, to: toName, gateway: '', dep: fmtIsoJst(t0), arr: fmtIsoJst(t1), min, distanceM: l.distance ?? null });
        paths.push({ coords: geo.length > 1 ? geo : [[l.from.lat, l.from.lon], [l.to.lat, l.to.lon]], color: COLORS.walk, style: 'dashed', ...(l.reshape ? { reshape: true } : {}) });
        return;
      }
      let color = l.routeColor ? `#${l.routeColor}` : (l.mode === 'BUS' ? '#1f9d55' : COLORS.rail);
      const company = jaPart(l.agencyName);
      const head = String(l.headsign || '').normalize('NFKC');
      const tm = /^\((.+?)\s+[A-Za-z][^)]*\)\s*/.exec(head);
      const dest = jaPart(tm ? head.slice(tm[0].length) : head);
      const stops = [l.from, ...(l.intermediateStops || []), l.to];
      const stopsLine = stops.map((stop) => [stop.lat, stop.lon]);
      const rail = TRACK_MODES.has(l.mode);
      const candidate = rail ? removeRailSpurs(geo) : geo;
      let pts = candidate.length > 1 && !badShape(candidate, stopsLine) ? candidate : null;
      // Some feeds supply the station-to-station line in the geometry field.
      let approximate = rail && (!pts || pts.length === 2
        || pts.every((p) => projOnChain(stopsLine, p).d <= 3));
      let snap;
      if (l.mode === 'BUS') {
        const route = (l.routeShortName || l.displayName || '').normalize('NFKC');
        pts ||= stopsLine;
        steps.push({
          kind: 'rail', move: 'bus', bus: true, line: `${company} ${route}`, route, company, color, dest,
          from: fromName, to: toName, gateway: '', fromCoord: [l.from.lat, l.from.lon], toCoord: [l.to.lat, l.to.lon],
          stopId: l.from.stopId || null, routeId: l.routeId || null, dirId: l.directionId ?? null,
          stopsCount: (l.intermediateStops?.length ?? 0) + 1, dep: fmtIsoJst(t0), arr: fmtIsoJst(t1), min, distanceM: null, fare: null, surcharge: null,
        });
      } else {
        let line = cleanLine(jaPart(l.routeLongName || l.displayName || l.routeShortName));
        const highspeed = l.mode === 'HIGHSPEED_RAIL';
        let inferred = null, op = company, fromNo = stopNo(l.from.stopCode), toNo = stopNo(l.to.stopCode);
        // a stop shared by several lines carries one line's code (東京 "JU01" on a 東海道線 ride, JT):
        // keep a number only when it belongs to this ride's line symbol (M06 on the Mb branch is fine, a
        // branch's Mb03 on M too; 西船橋's TR01 on the 東西線 T is not: styleRoute finds its T23)
        const refSym = /^[A-Z][A-Za-z]{0,2}$/.test(String(l.routeShortName || '')) ? String(l.routeShortName) : null;
        const fits = (no) => !no || !refSym || refSym.startsWith(no.s) || (no.s.startsWith(refSym) && /^[a-z]+$/.test(no.s.slice(refSym.length)));
        if (!fits(fromNo)) fromNo = null;
        if (!fits(toNo)) toNo = null;
        let ttStop = l.from.stopId || null, ttRoute = l.routeId || null, ttDir = l.directionId ?? null, ttTrip = null;
        // the per-trip feed gives every train its own route id: its timetable is "trains of this
        // operator and colour from this stop that call at the stop we get off at" (timetable.html trip mode)
        const perTrip = /^jp-japan-rail_/.test(l.routeId || '');
        if (perTrip) {
          ttRoute = null; ttDir = null;
          ttTrip = { via: l.to.stopId || '', agency: l.agencyName || '', rc: l.routeColor || '' };
          if (/^JR$/.test(company)) op = TRAIN_OPERATORS.find(([re]) => re.test(line))?.[1] || op;
        }
        const numbered = /^\d+$/.test(String(l.routeShortName || line).normalize('NFKC')) && !l.routeLongName;
        const osaka = OSAKA_METRO.test(company);
        if (osaka && genericOsakaLine(line)) {
          const display = cleanLine(jaPart(l.displayName));
          if (OSAKA_METRO_LINES.some((candidate) => candidate.pattern.test(display))) line = display;
        }
        if (osaka && genericOsakaLine(line)) {
          const names = stops.map((stop) => jaPart(stop.name));
          inferred = osakaMetroLine(names, stopsLine, refSym, l.routeColor);
          if (inferred) {
            line = inferred.n;
            color = inferred.c;
            if (fromNo?.s !== inferred.ref) fromNo = null;
            if (toNo?.s !== inferred.ref) toNo = null;
          } else line = 'Osaka Metro 열차';
        } else if (!osaka && numbered) {
          // a route number, not a name: the line both stations share, dressed like the named feed's
          inferred = lineBetween(fromName, [l.from.lat, l.from.lon], toName, [l.to.lat, l.to.lon], company, l.routeColor);
          op = jrCompany(inferred?.op || company);
          line = inferred ? (/^JR/.test(op) && !/^JR/.test(inferred.n) ? `JR${inferred.n}` : inferred.n) : `${op || 'JR'} 열차`;
          const ref = inferred?.ref || null, info = (ref && transitRefs.get(ref)) || null;
          color = info?.color || JR_COLORS[ref] || cssHex(inferred?.c) || color;
          if (approximate && info) {
            const track = shapeAlong(info.shapes, stopsLine[0], stopsLine.at(-1), (coords) => trackFollowsStops(coords, stopsLine));
            if (track && track.length > stopsLine.length) { pts = track; approximate = false; }
          }
          fromNo ||= stopNo(info?.codes.get(fromName));
          toNo ||= stopNo(info?.codes.get(toName));
          // timetable from the named twin when the answer has one (Tokyo), else the trip mode above
          const twinStop = info?.stops.get(fromName);
          if (twinStop && info.routeId) { ttStop = twinStop; ttRoute = info.routeId; ttTrip = null; }
        }
        if (rail) snap = railShapeRequest({ line, company: op, ref: refSym, highspeed, inferred },
          stopsLine, stops.map((stop) => jaPart(stop.name)));
        if (!osaka && inferred && ttRoute && !ttTrip) {
          // the twin's direction: a named trip of the same line passing both stations, in our order or not
          ttDir = null;
          const info = transitRefs.get(inferred.ref);
          for (const t of info?.trips || []) {
            const i = t.order.indexOf(fromName), j = t.order.indexOf(toName);
            if (i < 0 || j < 0 || t.dir == null) continue;
            ttDir = i < j ? t.dir : String(t.dir) === '0' ? '1' : '0';
            break;
          }
        }
        pts ||= stopsLine;
        if (/東京都交通局|都営/.test(company) && /^(浅草|三田|新宿|大江戸)線$/.test(line)) line = `都営${line}`;
        let trainType = tm ? tm[1] : highspeed ? '新幹線' : '';
        // named limited expresses of the per-trip feed come without a type: say they are 特急
        if (!trainType && perTrip && PAID_TRAINS.test(line)) trainType = '特急';
        const sections = rail ? throughSections(stops, line, color) : null;
        steps.push({
          kind: 'rail', move: highspeed ? 'superexpress_train' : 'local_train', line, company: op, color, dest,
          trainType, timetable: true, ...(highspeed ? { highspeed: true } : {}),
          ...(sections && { sections }), ...(l.interlineWithPreviousLeg && { staySeated: true }),
          from: fromName, to: toName, gateway: '', fromCoord: [l.from.lat, l.from.lon], toCoord: [l.to.lat, l.to.lon],
          fromNo, toNo,
          sym: inferred?.ref || null, inferred: numbered,
          stopId: ttStop, routeId: ttRoute, dirId: ttDir, ...(ttTrip ? { ttTrip } : {}), // for the timetable page
          dep: fmtIsoJst(t0), arr: fmtIsoJst(t1), min, distanceM: null, fare: null, surcharge: null,
        });
      }
      paths.push({ coords: pts, color, style: 'solid', rail,
        ...(l.interlineWithPreviousLeg && { staySeated: true }), ...(approximate && { approximate: true }),
        ...(snap && { snap }) });
    });
    const rides = steps.filter((x) => x.kind === 'rail');
    return {
      provider: 'transitous', bus: rides.some((x) => x.bus), durationMin: Math.round((Date.parse(it.endTime) - Date.parse(it.startTime)) / MIN),
      distanceM: null, transfers: Math.max(0, rides.length - 1 - it.legs.filter((l) => l.mode !== 'WALK' && l.interlineWithPreviousLeg).length), fare: null,
      requestedDep: fmtLocalIso(depMs), dep: fmtIsoJst(Date.parse(it.startTime)), arr: fmtIsoJst(Date.parse(it.endTime)), steps, paths,
    };
  }
  // One candidate per route; its departures (earliest first) in .times = [{ dep, arr, durationMin, steps }].
  // The shapes are the same for every departure, so only the first keeps paths.
  // same lines in the same order (bus: same route number) = one route, whichever station or minute
  // A numbered train is one departure of its service: エアポート147号 and エアポート165号 are the same route.
  const throughKey = (step) => step.sections?.map((part) => part.name).join(' / ') || '';
  const routeKey = (o) => o.steps.filter((x) => x.kind === 'rail')
    .map((x) => (x.bus ? `bus:${x.route}` : x.highspeed ? `新幹線:${x.from}>${x.to}` : throughKey(x) || String(x.line || '').replace(/\d+号$/, ''))).join('>');
  // Only absurd routes are dropped (over 2.5× the best one and an hour longer); the rest are listed
  // shortest first.
  const tooSlow = (o, fastest) => o.durationMin > fastest * 2.5 && o.durationMin > fastest + 60;
  function groupByRoute(options) {
    const grouped = groupRoutes(options);
    const fastest = Math.min(...grouped.map((o) => o.durationMin ?? Infinity));
    return grouped.filter((o) => !isFinite(fastest) || o.durationMin == null || !tooSlow(o, fastest))
      .sort((x, y) => (arriveMin(x) ?? 1e9) - (arriveMin(y) ?? 1e9) || (x.durationMin ?? 1e9) - (y.durationMin ?? 1e9));
  }
  function groupRoutes(options) {
    const groups = new Map();
    for (const o of options) { const k = routeKey(o); (groups.get(k) || groups.set(k, []).get(k)).push(o); }
    return [...groups.values()].map((list) => {
      // shown by default: the trip that gets there first (then the one leaving first)
      const best = [...list].sort((x, y) => parseIsoJst(x.arr) - parseIsoJst(y.arr) || parseIsoJst(x.dep) - parseIsoJst(y.dep))[0];
      if (list.length > 1) {
        best.times = [...list].sort((x, y) => parseIsoJst(firstRideDep(x)) - parseIsoJst(firstRideDep(y)))
          .map((o) => ({ dep: o.dep, arr: o.arr, durationMin: o.durationMin, transfers: o.transfers, steps: o.steps, paths: o.paths }));
      }
      return best;
    });
  }
  const openTimes = new Set(); // legs whose timetable list is open (session only)
  // the departure of a grouped route the user picked (b.routeTime = its dep), else the earliest
  function withTime(route, b) {
    if (!route?.times || !b.routeTime) return route;
    const t = route.times.find((x) => x.dep === b.routeTime);
    return t ? { ...route, ...t } : route;
  }
  const firstRideDep = (r) => r.steps.find((x) => x.kind === 'rail')?.dep || r.dep;

  // Transitous speaks real UTC ("…T00:05:00Z" = 09:05 in Japan); the app keeps Japan wall-clock as
  // UTC (jstMs). Convert at the boundary: −9 h on the way out, +9 h on every time that comes back.
  const ISO_Z = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z$/;
  function utcToWall(x) {
    if (Array.isArray(x)) return x.map(utcToWall);
    if (x && typeof x === 'object') { for (const k of Object.keys(x)) x[k] = utcToWall(x[k]); return x; }
    return typeof x === 'string' && ISO_Z.test(x) ? new Date(Date.parse(x) + JST).toISOString() : x;
  }
  // Include direct walking while keeping transit options that take longer than walking.
  const PLAN_PARAMS = { numItineraries: '12', detailedLegs: 'true', detailedTransfers: 'true', directModes: 'WALK', fastestDirectFactor: '10' };
  async function fetchTransitous(a, b, depMs) {
    const plan = (extra = {}, from = a, to = b, dep = depMs) => fetchJson(`${TRANSITOUS}?${new URLSearchParams({
      fromPlace: `${from.lat},${from.lng}`, toPlace: `${to.lat},${to.lng}`, time: new Date(dep - JST).toISOString(), ...PLAN_PARAMS, ...extra,
    })}`, { headers: { Accept: 'application/json', 'X-Client-Id': 'japan-route-map' } }, 'Transitous');
    const hasRide = (j) => j.itineraries?.some((it) => it.legs?.some((l) => l.mode !== 'WALK'));
    let [json] = await Promise.all([plan(), loadStations()]);
    const direct = (json.direct || []).filter((it) => it.legs?.length && it.legs.every((l) => l.mode === 'WALK'))
      .map((it) => normalizeTransitous(utcToWall(clone(it)), a, b, depMs)).filter(walkOnly);
    // nothing within the default 15-minute walk at either end (교토역 → 기요미즈데라): allow longer walks
    const LONG_WALKS = { maxPreTransitTime: '2700', maxPostTransitTime: '2700', maxDirectTime: '0' };
    if (!hasRide(json)) {
      try { json = await plan(LONG_WALKS); }
      catch (e) { if (!direct.length) throw e; }
    }
    // Still nothing: a point Transitous cannot join to its streets (Google's 간사이 국제공항 is inside the
    // terminal; 100 m away it finds the trains). Plan from the nearest station instead and walk the
    // rest in a straight line (OSM foot routing detours there too).
    let movedA = null, movedB = null;
    if (!hasRide(json) && !direct.length) {
      // one end at a time (the other keeps its real walk), then both
      const sa = nearStation(a), sb = nearStation(b);
      const tries = [[sa, null], [null, sb], [sa, sb]].filter(([x, y]) => (x || y) && x !== y)
        .filter(([x, y], i, all) => all.findIndex(([p, q]) => p === x && q === y) === i);
      for (const [xa, xb] of tries) {
        const from = xa ? { lat: xa[3], lng: xa[4] } : a, to = xb ? { lat: xb[3], lng: xb[4] } : b;
        const j2 = await plan(LONG_WALKS, from, to, depMs + (xa ? walkMinFor(haversine(a, from)) * MIN : 0));
        if (hasRide(j2)) { json = j2; movedA = !!xa; movedB = !!xb; break; }
      }
    }
    utcToWall(json);
    if (movedA || movedB) for (const it of json.itineraries || []) walkFromPoints(it, movedA && a, movedB && b);
    await shortenLongWalks(json.itineraries || []);
    const seen = new Set();
    let options = [];
    transitRefs = collectRefs(json);
    for (const it of json.itineraries || []) {
      if (!it.legs?.some((l) => l.mode !== 'WALK')) continue;
      dropNeedlessRides(it, a, b, depMs);
      trimBacktrack(it, a, b, depMs);
      const o = normalizeTransitous(it, a, b, depMs);
      // the same trip can come twice from overlapping feeds
      const sig = o.steps.filter((x) => x.kind === 'rail').map((x) => `${throughKey(x) || x.line}@${x.dep}`).join('>');
      if (seen.has(sig)) continue;
      seen.add(sig); options.push(o);
    }
    // the numbered JR feed repeats trips the named feed has: keep the named one when the stations match
    // (same line as well: a shinkansen between the same two stations is no twin of the Yamanote line)
    const stationsKey = (o) => o.steps.filter((x) => x.kind === 'rail')
      .map((x) => `${x.sym || x.fromNo?.s || x.toNo?.s || x.line}@${x.from}>${x.to}`).join('|');
    const named = new Set(options.filter((o) => !o.steps.some((x) => x.inferred)).map(stationsKey));
    options = options.filter((o) => !o.steps.some((x) => x.inferred) || !named.has(stationsKey(o)));
    options.push(...direct);
    if (!options.length) return null;
    await resolveRailShapes(options);
    return { provider: 'transitous', geometryVersion: TRANSIT_GEOMETRY_VERSION,
      requestedDep: fmtLocalIso(depMs), options: groupByRoute(options), busChecked: true };
  }

  async function fetchTransit(a, b, depMs) {
    if (MOCK && MOCK_FAIL.includes('transit')) throw new Error('목업: 대중교통 조회 실패 (?fail=transit)');
    let err = null, directOnly = null;
    if (S.useTransitous && !MOCK) {
      try {
        const r = await fetchTransitous(a, b, depMs);
        if (r?.options.some((o) => !walkOnly(o))) return r;
        directOnly = r;
      } catch (e) { console.warn('Transitous failed, using the other routers', e); err = e; }
    }
    let base = null;
    if (S.useOdpt && window.JRMOdpt) {
      try { base = await odptRoute(a, b, depMs, { bus: false }); } catch (e) { console.warn('ODPT routing failed', e); err ||= e; }
    }
    // (NAVITIME is no longer used: Transitous covers it with real timetables. The ?mock=1 demo still
    // answers from its NAVITIME fixture where the Toei data has nothing, as README describes.)
    if (!base && MOCK) {
      try { base = await fetchNavitime(a, b, depMs); } catch (e) { err ||= e; }
    }
    const bus = await busOptions(a, b, depMs);
    if (!base) {
      // a failed request says what failed; an answer without routes says why there may be none
      if (!bus.length && directOnly) return directOnly;
      if (!bus.length) throw err ? new Error(`경로 조회 실패: ${err.message}`) : new Error('대중교통 경로를 찾지 못했습니다. 정류장·역까지 45분 넘게 걸어야 하거나, 이 날짜의 시간표 자료가 없는 구간일 수 있습니다.');
      base = { provider: 'odpt', geometryVersion: TRANSIT_GEOMETRY_VERSION, requestedDep: fmtLocalIso(depMs), options: [] };
    }
    base.options = groupByRoute([...base.options, ...bus, ...(directOnly?.options || [])]);
    base.busChecked = true;
    base.busDep = depMs;
    return base;
  }

  // Toei Bus candidates (journeys with at least one bus ride) from the in-browser router; [] when off
  async function busOptions(a, b, depMs) {
    if (!S.useBus || !window.JRMOdpt || MOCK) return [];
    // subway + bus finds mixed trips that beat the subway; bus only finds direct buses the subway outruns
    try {
      const [mixed, only] = await Promise.all([odptRoute(a, b, depMs, { bus: true }), odptRoute(a, b, depMs, { bus: 'only' })]);
      const seen = new Set(), out = [];
      for (const o of [...(mixed?.options || []), ...(only?.options || [])]) {
        const sig = o.steps.filter((x) => x.kind === 'rail').map((x) => `${x.line}@${x.dep}`).join('>');
        if (!seen.has(sig)) { seen.add(sig); out.push(o); }
      }
      return out;
    }
    catch (e) { console.warn('bus routing failed', e); return []; }
  }

  // Legs fetched before buses existed, or whose departure time moved: (re)compute their bus
  // candidates locally. Subway-timetable entries are re-planned whole instead (see ensureRoutes).
  const busWork = new Set();
  function refreshBus(leg) {
    if (live?.routes.has(leg.key)) return;
    const entry = cache[leg.key];
    if (!S.useBus || !entry?.options || entry.provider === 'odpt' || entry.provider === 'transitous' || leg.mode !== 'transit' || leg.depMs == null) return;
    if (entry.busChecked && Math.abs((entry.busDep ?? 0) - leg.depMs) < MIN) return;
    if (busWork.has(leg.key)) return;
    busWork.add(leg.key);
    busOptions(leg.a, leg.b, leg.depMs).then((bus) => {
      if (cache[leg.key] !== entry) return;
      entry.options = groupByRoute(entry.options.filter((o) => !o.bus).concat(bus));
      entry.busChecked = true;
      entry.busDep = leg.depMs;
      cachePut(leg.key, entry);
      scheduleRender();
    }).finally(() => busWork.delete(leg.key));
  }

  // Station entrances from the z14 detail tiles, so entry/exit walks leave from an exit rather than a platform
  const tileExitsCache = new Map();
  let detailClient = null;
  function decodeDetailExits(buf, tx, ty) {
    if (!buf || !buf.byteLength) return [];
    const u8 = new Uint8Array(buf), dec = new TextDecoder(), exits = [];
    const varint = (s) => { let r = 0, sh = 0, b; do { b = u8[s.p++]; r |= (b & 127) << sh; sh += 7; } while (b >= 128); return r >>> 0; };
    const skip = (s, wt) => {
      if (wt === 0) varint(s);
      else if (wt === 1) s.p += 8;
      else if (wt === 2) { const length = varint(s); s.p += length; }
      else if (wt === 5) s.p += 4;
      else throw new Error('Unsupported vector tile field');
    };
    const packed = (a, b) => { const s = { p: a }, out = []; while (s.p < b) out.push(varint(s)); return out; };
    const str = (a, b) => dec.decode(u8.subarray(a, b));
    const s0 = { p: 0 };
    while (s0.p < u8.length) {
      const tag = varint(s0), fn = tag >>> 3, wt = tag & 7;
      if (fn === 3 && wt === 2) {
        const len = varint(s0), lend = s0.p + len, keys = [], vals = [], feats = [], s1 = { p: s0.p };
        let name = '', extent = 4096;
        while (s1.p < lend) {
          const t1 = varint(s1), f1 = t1 >>> 3, w1 = t1 & 7;
          if (f1 === 1 && w1 === 2) { const l = varint(s1); name = str(s1.p, s1.p + l); s1.p += l; }
          else if (f1 === 2 && w1 === 2) { const l = varint(s1); feats.push([s1.p, s1.p + l]); s1.p += l; }
          else if (f1 === 3 && w1 === 2) { const l = varint(s1); keys.push(str(s1.p, s1.p + l)); s1.p += l; }
          else if (f1 === 4 && w1 === 2) {
            const l = varint(s1), ve = s1.p + l, s2 = { p: s1.p }; let v = null;
            while (s2.p < ve) {
              const t2 = varint(s2), f2 = t2 >>> 3, w2 = t2 & 7;
              if (f2 === 1 && w2 === 2) { const sl = varint(s2); v = str(s2.p, s2.p + sl); s2.p += sl; }
              else if (f2 === 7 && w2 === 0) v = !!varint(s2);
              else skip(s2, w2);
            }
            vals.push(v); s1.p = ve;
          } else if (f1 === 5 && w1 === 0) extent = varint(s1);
          else skip(s1, w1);
        }
        s0.p = lend;
        if (name !== 'detail') continue;
        for (const [fa, fb] of feats) {
          const s2 = { p: fa }; let type = 0, tags = null, geom = null;
          while (s2.p < fb) {
            const t2 = varint(s2), f2 = t2 >>> 3, w2 = t2 & 7;
            if (f2 === 2 && w2 === 2) { const l = varint(s2); tags = packed(s2.p, s2.p + l); s2.p += l; }
            else if (f2 === 3 && w2 === 0) type = varint(s2);
            else if (f2 === 4 && w2 === 2) { const l = varint(s2); geom = packed(s2.p, s2.p + l); s2.p += l; }
            else skip(s2, w2);
          }
          if (type !== 1 || !tags || !geom || geom.length < 3) continue;
          const props = Object.create(null);
          for (let i = 0; i + 1 < tags.length; i += 2) props[keys[tags[i]]] = vals[tags[i + 1]];
          const { kind, ref, label, connected, xk } = props;
          if (kind !== 'entrance' || !(ref || connected || label?.includes('口'))) continue;
          if (xk?.endsWith('!') || /閉鎖|\bclosed\b/i.test(`${ref || ''} ${label || ''}`)) continue;
          const dx = (geom[1] >>> 1) ^ -(geom[1] & 1), dy = (geom[2] >>> 1) ^ -(geom[2] & 1);
          const n = 16384, lng = (tx + dx / extent) / n * 360 - 180;
          const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (ty + dy / extent) / n))) * 180 / Math.PI;
          exits.push({ point: [lat, lng], label: label || '' });
        }
      } else skip(s0, wt);
    }
    return exits;
  }
  async function exitsAt(x, y) {
    const T = window.JRMStationTiles;
    if (!T) return [];
    detailClient ||= T.createClient();
    const key = `14/${x}/${y}`;
    if (!tileExitsCache.has(key)) {
      tileExitsCache.set(key, detailClient.tile(14, x, y).then((b) => decodeDetailExits(b, x, y)).catch(() => {
        tileExitsCache.delete(key);
        return [];
      }));
    }
    return tileExitsCache.get(key);
  }
  async function nearestExit(plat, toward, name) {
    const T = window.JRMStationTiles;
    if (!T || !name || !stationsData) return null;
    const pt = (q) => ({ lat: q[0], lng: q[1] });
    const dist = (a, b) => haversine(pt(a), pt(b));
    const radius = 350;
    const key = stKey(name), reading = stReading(name);
    const sameStation = (ja) => stKey(ja) === key || !!(reading && stReading(ja) === reading);
    const nearby = stationsData.stations.filter((s) => dist(plat, [s[3], s[4]]) <= radius * 2);
    const own = nearby.filter((s) => sameStation(s[0]));
    if (!own.length) return null;
    const others = nearby.filter((s) => !sameStation(s[0]));
    const dLat = radius / 110000, dLng = dLat / Math.cos(plat[0] * Math.PI / 180);
    const nw = T.tileAt(plat[1] - dLng, plat[0] + dLat);
    const se = T.tileAt(plat[1] + dLng, plat[0] - dLat);
    const tiles = [];
    for (let x = nw.x; x <= se.x; x++) for (let y = nw.y; y <= se.y; y++) tiles.push(exitsAt(x, y));
    const exits = (await Promise.all(tiles)).flat();
    let best = null, bs = Infinity;
    for (const { point: ex, label } of exits) {
      const fromPlatform = dist(plat, ex);
      if (fromPlatform > radius) continue;
      const namedStation = /^(.+?)駅/.exec(label.normalize('NFKC'))?.[1];
      if (namedStation && !sameStation(namedStation)) continue;
      if (!namedStation) {
        const fromOwn = Math.min(...own.map((s) => dist(ex, [s[3], s[4]])));
        if (others.some((s) => dist(ex, [s[3], s[4]]) < fromOwn + 35)) continue;
      }
      const sc = dist(toward, ex) + 0.25 * fromPlatform;
      if (sc < bs) { bs = sc; best = ex; }
    }
    return best;
  }

  function trackMidpoint(track) {
    const lengths = track.slice(1).map((p, i) => Math.hypot(
      (p[1] - track[i][1]) * Math.cos(p[0] * Math.PI / 180), p[0] - track[i][0]));
    let remaining = lengths.reduce((sum, length) => sum + length, 0) / 2;
    for (const [i, length] of lengths.entries()) {
      if (remaining <= length && length > 0) {
        const t = remaining / length;
        return track[i].map((v, j) => v + t * (track[i + 1][j] - v));
      }
      remaining -= length;
    }
    return track[0];
  }

  function referenceStops(line, officialStops, names, stops) {
    const offsets = Array(stops.length);
    const points = stops.map((point, i) => {
      if (!names?.[i]) return point;
      const name = stKey(names[i]);
      if (line?.ref === 'JY' && name === '東京') {
        const next = stKey(names[i + 1]), prev = stKey(names[i - 1]);
        // JR East Tokyo station: inner loop toward Kanda uses track 4, outer loop uses track 5.
        const north = next === '神田' || (!next && prev === '有楽町');
        const south = next === '有楽町' || (!next && prev === '神田');
        if (north || south) {
          offsets[i] = 6;
          return north ? [35.68132, 139.76656] : [35.68130, 139.76666];
        }
      }
      const alias = name === 'なんば' ? '難波' : name;
      const spans = officialStops[alias];
      if (!Array.isArray(spans) || !spans.length) return point;
      const [nearest] = spans.map((span) => ({ span, distance: projOnChain(span, point).d }))
        .sort((a, b) => a.distance - b.distance);
      if (nearest.distance > 700) return point;
      offsets[i] = 30;
      return trackMidpoint(nearest.span);
    });
    return { points, offsets };
  }

  // Keep the usable street portion when the feed's walk went to a different terminal.
  function clipWalkAtTrack(walk, stop, atStart) {
    if (walk?.style !== 'dashed' || walk.coords.length < 2) return;
    const pt = (p) => ({ lat: p[0], lng: p[1] });
    const oldEnd = walk.coords[atStart ? 0 : walk.coords.length - 1];
    const gap = haversine(pt(oldEnd), pt(stop));
    if (gap < 180) return;
    const { i, p, d } = projOnChain(walk.coords, stop);
    if (gap - d < 60) return;
    walk.coords = atStart ? [p, ...walk.coords.slice(i + 1)] : [...walk.coords.slice(0, i + 1), p];
  }

  function bestTrackSlice(shapes, stops, maxOffset, offsets) {
    let best = null;
    for (const shape of shapes) {
      const cut = cutTrack(shape, stops[0], stops.at(-1), maxOffset);
      if (!cut || (best && cut.distance >= best.distance)) continue;
      if (trackFollowsStops(cut.coords, stops, maxOffset, offsets)) best = cut;
    }
    return best;
  }

  // Static track shapes and station-to-station cuts can be shared across departure times.
  const decodedRailTracks = new Map(), resolvedRailCuts = new Map();
  function keepRailGeometry(entries, key, value, limit) {
    entries.set(key, value);
    if (entries.size > limit) entries.delete(entries.keys().next().value);
  }

  async function resolveRailShapes(options) {
    const pending = options.flatMap(({ paths }) => paths
      .map((path, i) => ({ path, before: paths[i - 1], after: paths[i + 1] }))
      .filter(({ path }) => path.snap));
    if (!pending.length) return;
    const lines = await loadLineShapes();
    if (lines !== lineShapes) return; // retry a failed shape download on the next request
    const getTracks = (idx) => {
      if (!decodedRailTracks.has(idx)) {
        const unpack = (paths) => (paths || []).map((p) => decodePolyline(p));
        const shape = lines[idx];
        const official = unpack(shape?.n02), osm = unpack(shape?.p);
        const stationSpans = Object.fromEntries(Object.entries(shape?.n02Stops || {})
          .map(([name, spans]) => [stKey(name), unpack(spans)]));
        const exact = mergeShapes(osm, 0);
        keepRailGeometry(decodedRailTracks, idx,
          { official: [...official, ...mergeShapes(official, 0)], osm: [...osm, ...exact], fragments: osm, exact, stationSpans }, 64);
      }
      return decodedRailTracks.get(idx);
    };
    for (const { path, before, after } of pending) {
      const [ids, encodedStops, names] = path.snap;
      const key = JSON.stringify(path.snap);
      if (!resolvedRailCuts.has(key)) {
        const stops = decodePolyline(encodedStops);
        let best = null;
        for (const idx of ids) {
          const ref = getTracks(idx), line = stationsData.lines[idx];
          const { points, offsets } = referenceStops(line, ref.stationSpans, names, stops);
          const tokyoYamanote = line.ref === 'JY' && offsets.includes(6);
          const n02 = bestTrackSlice(ref.official, points, 375, offsets);
          const limit = tokyoYamanote ? 275 : 150;
          let cut = n02 || bestTrackSlice(ref.osm, points, limit, offsets);
          if (!cut && !tokyoYamanote) {
            // Only bridge small gaps when there is no connected route through the stops.
            ref.joined ||= [...mergeShapes(ref.exact, 20), ...mergeShapes(ref.fragments, 20)];
            const tracks = [...ref.osm, ...ref.joined];
            cut = bestTrackSlice(ref.joined, points, limit, offsets)
              // Station centers at interchanges may lie above another line's platform.
              || bestTrackSlice(tracks, points, 250, offsets);
          }
          if (!cut || (best && cut.distance >= best.distance)) continue;
          best = cut;
        }
        keepRailGeometry(resolvedRailCuts, key, best, 256);
      }
      const best = resolvedRailCuts.get(key);
      if (best) {
        const { coords } = best;
        path.coords = coords;
        clipWalkAtTrack(before, coords[0], false);
        clipWalkAtTrack(after, coords.at(-1), true);
        delete path.approximate;
      }
      delete path.snap;
    }
  }

  function transitRailPath(route, i) {
    const path = route.paths[i], step = route.steps[i];
    if (path?.style === 'solid' && (path.rail ?? (step?.kind === 'rail' && !step.bus && !step.flight))) return path;
    return null;
  }

  const scheduledTransitPaths = new WeakSet();
  function enhanceTransitPaths(route) {
    if (VIEW || !['transitous', 'odpt'].includes(route.provider) || scheduledTransitPaths.has(route.paths)) return;
    scheduledTransitPaths.add(route.paths);
    setTimeout(async () => {
      const walkJobs = route.paths.map(async (path, i) => {
        if (path.style !== 'dashed') return;
        const first = i === 0, last = i === route.paths.length - 1;
        const ride = first ? route.steps[1] : last ? route.steps[i - 1] : null;
        const start = path.coords[0], end = path.coords.at(-1);
        let coords;
        const track = transitRailPath(route, first ? 1 : last ? i - 1 : -1);
        if (ride && track && await loadStations()) {
          const stop = first ? track.coords[0] : track.coords.at(-1);
          const exit = await nearestExit(stop, first ? start : end, first ? ride.from : ride.to);
          const street = exit && await walkShape(first ? start : exit, first ? exit : end, false);
          if (street) coords = first ? [...street, stop] : [stop, ...street];
        }
        if (!coords && path.reshape) coords = await walkShape(start, end, false);
        if (coords) { path.coords = coords; scheduleRender(); }
      });
      try { await Promise.all(walkJobs); }
      catch (e) { console.warn('Transit path geometry', e); }
    }, 0);
  }

  // Street shape of a walk between two points (OSM foot routing). Endpoints closer than 60 m, or a
  // failed lookup, keep the straight line. Shapes are kept in jrm:walkshapes (most recent 400).
  const LS_WALKSHAPES = 'jrm:walkshapes';
  const walkShapes = load(LS_WALKSHAPES, {});
  const walkShapeWait = new Map();
  let walkShapesTimer = null;
  function walkShape(p, q, allowStraight = true) {
    const straight = [p, q];
    if (MOCK || haversine({ lat: p[0], lng: p[1] }, { lat: q[0], lng: q[1] }) < 60) return Promise.resolve(straight);
    const key = [p[0], p[1], q[0], q[1]].map(round5).join(',');
    const fallback = (coords) => coords || (allowStraight ? straight : null);
    if (walkShapes[key]) return Promise.resolve(decodePolyline(walkShapes[key]));
    if (walkShapeWait.has(key)) return walkShapeWait.get(key).then(fallback);
    const job = fetchOsmRoute({ lat: p[0], lng: p[1] }, { lat: q[0], lng: q[1] }, 'walk', { signal: AbortSignal.timeout?.(8000) })
      .then((r) => {
        const coords = r.paths[0].coords;
        walkShapes[key] = encodePolyline(coords);
        const keys = Object.keys(walkShapes);
        if (keys.length > 400) keys.slice(0, keys.length - 400).forEach((k) => delete walkShapes[k]);
        clearTimeout(walkShapesTimer);
        walkShapesTimer = setTimeout(() => store(LS_WALKSHAPES, walkShapes), 500);
        return coords;
      })
      .catch((e) => { console.warn('walk shape failed', e); return null; })
      .finally(() => walkShapeWait.delete(key));
    walkShapeWait.set(key, job);
    return job.then(fallback);
  }

  let toeiNamesLearned = false;
  async function odptRoute(a, b, depMs, { bus = false } = {}) {
    const R = window.JRMOdpt;
    await R.load();
    // Toei station names come with their romanised form (白山 Hakusan → 하쿠산): learn the ones the
    // dictionary lacks, once
    if (!toeiNamesLearned) {
      toeiNamesLearned = true;
      for (let i = 0; R.station(i); i++) { const st = R.station(i); if (st.en) learnFromRomaji(`${st.name} ${st.en}`); }
    }
    const d = new Date(depMs);
    const dateStr = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const dayStart = jstMs(dateStr, '00:00');
    const depMin = Math.round((depMs - dayStart) / MIN);
    let journeys = R.plan(a, b, depMin, dateStr, { accessM: ODPT_ACCESS_M, bus });
    // before 03:00 the last trains still run on the day before's timetable (as 24:19 …): ask that day
    // too, at depMin + 24 h, and put its times back on this day's clock
    if (depMin < 180) {
      const shift = (j) => ({ ...j, dep: j.dep - 1440, arr: j.arr - 1440, legs: j.legs.map((l) => ({ ...l, dep: l.dep - 1440, arr: l.arr - 1440 })) });
      const late = R.plan(a, b, depMin + 1440, addDays(dateStr, -1), { accessM: ODPT_ACCESS_M, bus }).map(shift);
      const all = [...late, ...journeys];
      const first = Math.min(...all.map((j) => j.arr));
      journeys = all.filter((j) => j.arr <= first + 90);
    }
    journeys = journeys.filter((j) => !bus || j.hasBus);
    if (!journeys.length) return null;
    await loadStations();
    const toIso = (m) => fmtIsoJst(dayStart + m * MIN);
    const num = (code) => { const m = /^([A-Z]+)-?(\d+)$/.exec(code || ''); return m ? { s: m[1], n: m[2] } : null; };
    const options = journeys.map((j) => {
      const steps = [], paths = [];
      let prevPoint = [a.lat, a.lng];
      j.legs.forEach((leg, i) => {
        if (leg.type === 'walk') {
          const from = leg.fromStop != null ? R.station(leg.fromStop) : null;
          const to = leg.toStop != null ? R.station(leg.toStop) : null;
          const end = to ? [to.lat, to.lng] : [b.lat, b.lng];
          steps.push({ kind: 'walk', line: '도보', from: from?.name || null, to: to?.name || null, gateway: '',
            dep: toIso(leg.dep), arr: toIso(leg.arr), min: leg.min, distanceM: leg.dist ?? null });
          paths.push({ coords: [from ? [from.lat, from.lng] : prevPoint, end], color: COLORS.walk, style: 'dashed' });
          prevPoint = end;
          return;
        }
        const L = R.line(leg.line);
        const st = leg.stops.map((x) => R.station(x));
        const first = st[0], last = st.at(-1);
        if (leg.bus) {
          steps.push({
            kind: 'rail', move: 'bus', bus: true,
            line: `都営バス ${L.name}`, route: L.name, company: '東京都交通局', color: L.color, dest: leg.busDest || '',
            from: first.name, to: last.name, fromKana: first.kana, toKana: last.kana, gateway: '',
            fromCoord: [first.lat, first.lng], toCoord: [last.lat, last.lng], stopsCount: st.length - 1,
            dep: toIso(leg.dep), arr: toIso(leg.arr), min: leg.arr - leg.dep, distanceM: null,
            fare: leg.busFare ?? null, surcharge: null,
          });
          paths.push({ coords: st.map((x) => [x.lat, x.lng]), color: L.color, style: 'solid' });
          prevPoint = [last.lat, last.lng];
          return;
        }
        const line = ['A', 'I', 'S', 'E'].includes(L.code) ? `都営${L.name}` : L.name;
        const coords = st.map((x) => [x.lat, x.lng]);
        const snap = railShapeRequest({ line, company: '東京都交通局', ref: L.code }, coords, st.map((x) => x.name));
        steps.push({
          kind: 'rail', move: 'local_train',
          line,
          company: '東京都交通局', color: L.color, dest: R.station(leg.dest)?.name || '',
          from: first.name, to: last.name, gateway: '',
          fromCoord: [first.lat, first.lng], toCoord: [last.lat, last.lng],
          fromNo: num(first.code), toNo: num(last.code),
          dep: toIso(leg.dep), arr: toIso(leg.arr), min: leg.arr - leg.dep, distanceM: null,
          // Toei fares are by first boarding → last alighting, so the whole fare sits on the first ride
          fare: i === j.legs.findIndex((x) => x.type === 'ride') ? j.fare?.ic ?? null : null, surcharge: null,
        });
        paths.push({ coords, color: L.color, style: 'solid', rail: true, approximate: true, ...(snap && { snap }) });
        prevPoint = [last.lat, last.lng];
      });
      return {
        provider: 'odpt', bus: !!j.hasBus, durationMin: j.arr - j.dep, distanceM: null,
        transfers: Math.max(0, steps.filter((x) => x.kind === 'rail').length - 1),
        fare: j.fare?.ic ?? null, fareTicket: j.fare?.ticket ?? null,
        requestedDep: fmtLocalIso(depMs), dep: toIso(j.dep), arr: toIso(j.arr), steps, paths,
      };
    });
    await Promise.all(options.flatMap((o) => o.paths.filter((p) => p.color === COLORS.walk && p.coords.length === 2)
      .map(async (p) => { p.coords = await walkShape(p.coords[0], p.coords[1]); })));
    await resolveRailShapes(options);
    return { provider: 'odpt', geometryVersion: TRANSIT_GEOMETRY_VERSION, requestedDep: fmtLocalIso(depMs), options };
  }

  // Adds NAVITIME's candidates to a leg answered from the Toei timetable (one API call).
  async function addNavitime(leg) {
    const entry = cachedRoute(leg.key);
    if (!entry) return;
    if (!MOCK && !S.rapidKey && !naviViaRelay()) { alert('RapidAPI 키가 없습니다. 설정에서 넣어 주세요.'); render(); return; }
    try {
      const navi = await fetchNavitime(leg.a, leg.b, leg.depMs ?? parseIsoJst(entry.requestedDep));
      entry.options.push(...navi.options);
      entry.naviAdded = true;
      cachePut(leg.key, entry);
      openAlts.add(leg.key);
    } catch (e) {
      alert(`NAVITIME 조회 실패: ${e.message}`);
    }
    render();
  }

  // ── candidate choice ────────────────────────────────────
  // NAVITIME has no operator filter, so "prefer Toei + Tokyo Metro" is done here: among candidates
  // no more than SUBWAY_SLACK_MIN slower than the fastest, take the one with the largest share of
  // riding minutes on those subways (a Tokyo Subway Ticket covers exactly these lines).
  // 10, not more: with 30 the airport leg picked a 94-minute Toei through-run over the 62-minute
  // Skyliner.
  const SUBWAY_SLACK_MIN = 10;
  const isSubwayStep = (s) => {
    const t = `${s.line || ''} ${s.company || ''}`.normalize('NFKC');
    return /東京メトロ|東京地下鉄/.test(t) || /都営(浅草|三田|新宿|大江戸)線/.test(t);
  };
  function subwayShare(route) {
    const rails = route.steps.filter((s) => s.kind === 'rail');
    // A walk-only candidate rides no subway at all; counting it as 100% would let it beat real
    // subway routes when the user asked for transit.
    if (!rails.length) return 0;
    const total = rails.reduce((n, s) => n + (s.min || 1), 0);
    return rails.filter(isSubwayStep).reduce((n, s) => n + (s.min || 1), 0) / total;
  }
  // Identity of a candidate (remembers the user's pick): each ride's line, where it boards and alights,
  // and the total time, so candidates that share lines but differ in timing stay separately selectable.
  // Trips of one route are grouped, so lines and stations are enough; without the minutes a pick also
  // survives a changed departure time (picks saved with "#minutes" still match).
  const routeSig = (route, includeThrough = true, useOldLine = false) => route.steps.filter((s) => s.kind === 'rail')
    .map((s) => {
      const line = (includeThrough && throughKey(s)) || (s.highspeed ? '新幹線'
        : String((useOldLine && s.oldOsakaLine) || s.line || '').replace(/\d+号$/, ''));
      return `${line}@${s.from || ''}>${s.to || ''}`;
    }).join('|') || 'walk';
  // NAVITIME counts from the requested departure, so a route whose first train leaves 10 minutes after
  // you reach the platform reads 10 minutes longer than Google, which shifts the departure instead.
  // startWait = minutes spent waiting for the first train; rideMin = travel time without it.
  function startWait(r) {
    const i = r.steps.findIndex((x) => x.kind === 'rail');
    if (i < 0 || !r.steps[i].dep) return 0;
    const ready = i > 0 ? r.steps[i - 1].arr : r.dep;
    if (!ready) return 0;
    return Math.max(0, Math.round((parseIsoJst(r.steps[i].dep) - parseIsoJst(ready)) / MIN));
  }
  const rideMin = (r) => (r.durationMin == null ? null : r.durationMin - startWait(r));

  // ── fares where the timetable feed has none (Transitous): estimated from each operator's distance table ──
  // [up to km, IC fare in yen]…, distance = the ride's track length (its line on the map). JR rides one after
  // another make one fare (JR's through fare); each other operator charges its own; Tokyo Metro and Toei in
  // a row are 70 yen less (their transfer discount). Operators with no table here count as unknown.
  // JR West 幹線 (also used for JR Central / Kyushu / Hokkaido / Shikoku) and its Osaka 電車特定区間, from
  // jr-group.jp/nishinihon-fare (2026-12); JR East from 2026-03-14 (its tables to 40 km; beyond, JR West's
  // scaled by their 40 km ratio 715/680: Tokyo–Totsuka 41 km comes out 810 for the real 803).
  const JRW_FARES = [[3,150],[6,190],[10,200],[15,240],[20,330],[25,420],[30,510],[35,590],[40,680],[45,770],[50,860],[60,990],[70,1170],[80,1340],[90,1520],[100,1690],[120,1980],[140,2310],[160,2640],[180,3080],[200,3410],[220,3740],[240,4070],[260,4510],[280,4840],[300,5170],[320,5500],[340,5720],[360,6050],[380,6380],[400,6600],[420,6930],[440,7150],[460,7480],[480,7700],[500,8030],[520,8360],[540,8580],[560,8910],[580,9130],[600,9460],[640,9790],[680,10010],[720,10340],[760,10670],[800,11000],[840,11330],[880,11550],[920,11880],[960,12210],[1000,12540],[1040,12870],[1080,13200],[1120,13420],[1160,13750],[1200,14080],[1240,14410],[1280,14740],[1320,15070],[1360,15290],[1400,15620],[1440,15950],[1480,16280],[1520,16610],[1560,16830],[1600,17160],[1640,17490],[1680,17820],[1720,18150],[1760,18480],[1800,18700],[1840,19030],[1880,19360],[1920,19690],[1960,20020],[2000,20240],[2040,20570],[2080,20900],[2120,21230],[2160,21560],[2200,21890],[2240,22110],[2280,22440],[2320,22770],[2360,23100],[2400,23430],[2440,23650],[2480,23980],[2520,24310],[2560,24640],[2600,24970],[2640,25300],[2680,25520],[2720,25850],[2760,26180],[2800,26510],[2840,26840],[2880,27060],[2920,27390],[2960,27720],[3000,28050],[3040,28380],[3080,28710],[3120,28930],[3160,29260],[3200,29590],[3240,29920],[3280,30250],[3320,30580],[3360,30800],[3400,31130]];
  const JRW_OSAKA_FARES = [[3,150],[6,180],[10,200],[15,240],[20,320],[25,410],[30,490],[35,580],[40,660],[45,750],[50,840],[60,960],[70,1120],[80,1300],[90,1460],[100,1640],[120,1880],[140,2210],[160,2540],[180,2870],[200,3200],[220,3640],[240,3970],[260,4300],[280,4630],[300,4960],[320,5290],[340,5510],[360,5840],[380,6060],[400,6390]];
  const JRE_FARES = [[3,155],[6,199],[10,209],[15,253],[20,341],[25,440],[30,528],[35,616],[40,715]];
  const FARE_TABLES = {
    metro: [[6,178],[11,209],[19,252],[27,293],[40,324]], // Tokyo Metro
    toei: [[4,178],[9,220],[15,272],[21,325],[27,377],[46,430]], // Toei subway
    osaka: [[3,190],[7,240],[13,290],[19,340],[9999,390]], // Osaka Metro
    // the rest from each operator's Japanese Wikipedia fare table (IC where it has one), 2026-12-09
    keio: [[4,140],[6,160],[9,188],[12,209],[15,230],[19,273],[24,314],[30,356],[37,388],[44,409],[52,430]],
    odakyu: [[6,167],[9,199],[13,230],[17,261],[21,293],[25,324],[29,356],[33,387],[37,429],[41,472],[46,513],[51,555],[56,607],[61,649],[66,692],[71,743],[76,796],[81,848],[83,901]],
    tokyu: [[3,140],[7,180],[11,227],[15,250],[20,288],[25,309],[30,347],[35,381],[40,430],[45,469],[50,500],[56,531]],
    seibu: [[4,169],[8,207],[12,245],[16,284],[20,323],[24,362],[28,402],[32,442],[36,483],[40,521],[44,557],[48,592],[52,627],[56,657],[60,683],[64,709],[68,735],[72,758],[76,781],[81,800]],
    tobu: [[4,157],[7,178],[10,209],[15,261],[20,324],[25,377],[30,429],[35,481],[40,534],[45,607],[50,670],[60,743],[70,827],[80,912],[90,995],[100,1089],[120,1225],[140,1393],[178,1581]],
    keisei: [[3,146],[5,167],[10,199],[15,272],[20,335],[25,387],[30,450],[35,502],[40,555],[45,618],[50,681],[55,743],[60,796],[65,859],[70,912]],
    keikyu: [[3,150],[6,180],[10,228],[15,277],[20,313],[25,347],[30,403],[35,455],[40,510],[45,566],[50,650],[55,667],[60,710],[67,740]],
    sotetsu: [[7,188],[11,209],[15,241],[19,272],[23,293],[26,324]],
    tx: [[3,180],[5,230],[7,271],[9,320],[11,362],[13,412],[15,454],[18,513],[21,574],[24,626],[27,688],[30,741],[33,800],[36,853],[39,913],[42,966],[45,1018],[48,1070],[51,1123],[54,1175],[57,1227],[59,1280]],
    rinkai: [[3,210],[6,272],[9,335],[13,398]],
    yurikamome: [[2,189],[5,251],[8,325],[15,388]],
    monorail: [[1.5,177],[4.5,229],[7.5,317],[10.5,388],[13.5,458],[17.8,519]],
    yokohama: [[3,210],[7,242],[11,272],[15,304],[19,335],[23,367],[27,398],[31,430],[35,462],[39,492],[43,524],[45,555]],
    hankyu: [[4,170],[9,200],[14,240],[19,280],[26,290],[33,330],[42,390],[51,410],[60,480],[70,540],[76,640]],
    hanshin: [[4,160],[8,200],[13,250],[18,280],[24,300],[30,320],[34,330]],
    keihan: [[3,180],[7,240],[12,320],[17,360],[22,400],[28,420],[34,440],[40,460],[46,480],[52,490],[54,500]],
    kintetsu: [[3,180],[6,240],[10,300],[14,360],[18,430],[22,490],[26,530],[30,590],[35,680],[40,760],[45,830],[50,910],[55,1000],[60,1070],[65,1140],[70,1210],[75,1290],[80,1370],[85,1450],[90,1530],[95,1600],[100,1670],[110,1740],[120,1880],[130,2040],[140,2170],[150,2310],[160,2430],[170,2560],[180,2710],[190,2860],[200,3000],[210,3130],[220,3280],[230,3410],[240,3560],[250,3690]],
    nankai: [[3,180],[7,240],[11,290],[15,370],[19,420],[23,490],[27,540],[31,610],[35,650],[39,690],[44,740],[49,790],[54,850],[59,880],[64,930],[69,970],[74,1010],[80,1060],[86,1090],[92,1140],[98,1190],[104,1230],[110,1280],[116,1320],[122,1360],[128,1400]],
    meitetsu: [[3,180],[4,210],[7,250],[8,270],[12,330],[16,400],[20,460],[24,510],[28,570],[32,630],[36,690],[40,750],[44,830],[48,900],[52,980],[56,1050],[60,1120],[64,1190],[68,1270],[72,1320],[76,1380],[80,1430],[85,1500],[90,1550],[95,1610],[100,1670],[110,1760],[120,1860],[130,1950],[143,2050]],
    kyoto: [[3,220],[7,260],[11,290],[15,330],[9999,360]], // Kyoto subway
    nagoya: [[3,210],[7,240],[11,270],[15,310],[9999,340]], // Nagoya subway
    fukuoka: [[3,210],[7,260],[11,300],[15,340],[19,360],[9999,380]], // Fukuoka subway
    kitakyu: [[2,100],[4,130],[6,140],[8,160],[10,180]], // Kita-Osaka Kyuko
  };
  // (feeds that name an operator in English: to the ids above)
  const FARE_ALIASES = [[/keio/i, 'keio'], [/odakyu/i, 'odakyu'], [/tokyu/i, 'tokyu'], [/seibu/i, 'seibu'], [/tobu/i, 'tobu'],
    [/keisei/i, 'keisei'], [/keikyu|keihin kyuko/i, 'keikyu'], [/sotetsu|sagami railway/i, 'sotetsu'], [/tsukuba|metropolitan intercity/i, 'tx'],
    [/rinkai/i, 'rinkai'], [/yurikamome/i, 'yurikamome'], [/monorail/i, 'monorail'], [/yokohama.*(subway|municipal|transportation)/i, 'yokohama'], [/hankyu/i, 'hankyu'],
    [/hanshin/i, 'hanshin'], [/keihan/i, 'keihan'], [/kintetsu|kinki nippon/i, 'kintetsu'], [/nankai/i, 'nankai'], [/meitetsu|nagoya railroad/i, 'meitetsu'],
    [/kyoto.*(subway|municipal)/i, 'kyoto'], [/nagoya.*(subway|municipal)/i, 'nagoya'], [/fukuoka.*(subway|municipal)/i, 'fukuoka'], [/kita.?osaka/i, 'kitakyu']];
  const tableFare = (table, km) => (table.find(([k]) => km <= k) || table.at(-1))[1];
  function jrFare(company, km, at) {
    if (company === 'jre') return km <= 40 ? tableFare(JRE_FARES, km) : Math.round(tableFare(JRW_FARES, km) * 715 / 680);
    const osaka = at && at[0] > 34.3 && at[0] < 35.1 && at[1] > 135 && at[1] < 135.9;
    return tableFare(company === 'jrw' && osaka && km <= 400 ? JRW_OSAKA_FARES : JRW_FARES, km);
  }
  const pathKm = (coords = []) => coords.reduce((sum, p, i) => (i ? sum + haversine({ lat: coords[i - 1][0], lng: coords[i - 1][1] }, { lat: p[0], lng: p[1] }) : 0), 0) / 1000;
  // which fare a ride pays: 'jre' / 'jrw' / … (any JR), or an operator with a table, else null
  function fareOperator(s) {
    let id = companyKey(s.company);
    if (!FARE_TABLES[id] && !/^jr/.test(id || '')) id = FARE_ALIASES.find(([re]) => re.test(s.company || ''))?.[1] || id;
    if (!id || !(/^jr/.test(id) || FARE_TABLES[id])) {
      if (!/^JR$/i.test(String(s.company || '').trim())) return null;
      // (the numbered feed calls every JR company "JR": the one at the station, else east or west of Atami)
      id = (stationsData && s.fromCoord && companyKey(jrNear(s.fromCoord))) || (s.fromCoord?.[1] > 139 ? 'jre' : 'jrw');
    }
    return /^jr/.test(id) || FARE_TABLES[id] ? id : null;
  }
  // Through services: a train of one operator runs on into another's line (a Tokyu train from Jiyugaoka to
  // Ikebukuro is on Tokyo Metro from Shibuya), and each pays its own part. Where they meet: [a, b, station].
  const THROUGH_AT = [['tokyu', 'metro', '渋谷'], ['tokyu', 'metro', '中目黒'], ['tokyu', 'metro', '目黒'], ['tokyu', 'toei', '目黒'],
    ['tobu', 'metro', '和光市'], ['tobu', 'metro', '北千住'], ['tobu', 'metro', '押上'], ['seibu', 'metro', '小竹向原'],
    ['odakyu', 'metro', '代々木上原'], ['jre', 'metro', '中野'], ['jre', 'metro', '西船橋'], ['jre', 'metro', '綾瀬'],
    ['toei', 'keisei', '押上'], ['toei', 'keikyu', '泉岳寺'], ['toei', 'keio', '新宿'], ['sotetsu', 'tokyu', '新横浜'],
    ['sotetsu', 'jre', '羽沢横浜国大'], ['hankyu', 'osaka', '天神橋筋六丁目'], ['kintetsu', 'osaka', '長田'],
    ['kitakyu', 'osaka', '江坂'], ['hanshin', 'kintetsu', '大阪難波']];
  const opsNear = (c) => new Set(stationsData.stations
    .filter((st) => haversine({ lat: c[0], lng: c[1] }, { lat: st[3], lng: st[4] }) < 350).flatMap((st) => st[6] || []));
  // [[operator, km]…]: the ride as one part, or split where it ran on into the other operator's line
  function throughParts(s, op, km, coords) {
    if (!stationsData || !s.fromCoord || !s.toCoord || !coords?.length) return [[op, km]];
    const from = opsNear(s.fromCoord), to = opsNear(s.toCoord);
    if (from.has(op) === to.has(op)) return [[op, km]];
    const pair = (x) => THROUGH_AT.filter(([a, b]) => (a === op && b === x) || (b === op && a === x));
    const other = [...(from.has(op) ? to : from)].find((x) => pair(x).length);
    if (!other) return [[op, km]];
    // (the meeting stations the line passes; a train boarded on its own line ran on after the last one it passed
    // (Jiyugaoka → Nakameguro → Shibuya: Shibuya), one boarded on the other line came onto its own at the first)
    const passed = [];
    for (const [, , name] of pair(other)) {
      for (const st of stationsData.stations) {
        if (st[0] !== name || (!st[6]?.includes(op) && !st[6]?.includes(other))) continue;
        let near = null;
        coords.forEach((p, i) => {
          const d = haversine({ lat: p[0], lng: p[1] }, { lat: st[3], lng: st[4] });
          if (d < 500 && (!near || d < near.d)) near = { d, i };
        });
        if (near) passed.push(near.i);
      }
    }
    const best = passed.length ? { i: from.has(op) ? Math.max(...passed) : Math.min(...passed) } : null;
    if (!best || best.i === 0 || best.i === coords.length - 1) return [[op, km]];
    const first = Math.min(km, pathKm(coords.slice(0, best.i + 1)));
    return from.has(op) ? [[op, first], [other, km - first]] : [[other, first], [op, km - first]];
  }
  // (the airport lines' 加算運賃: JR Hineno–Kansai Airport 220, Nankai 230)
  const nearKix = (c) => c && haversine({ lat: c[0], lng: c[1] }, { lat: 34.4347, lng: 135.2440 }) < 2500;

  // { yen, approx, unknown } for a route: its own fare when it has one, else the estimate; null for no rides
  const fareMemo = new WeakMap();
  function routeFare(r) {
    if (!r) return null;
    if (r.fare != null) return { yen: r.fare, approx: false, unknown: 0 };
    if (fareMemo.has(r)) return fareMemo.get(r);
    const rides = (r.steps || []).filter((s) => s.kind === 'rail' && !s.flight);
    const solids = (r.paths || []).filter((p) => p.style === 'solid'); // (the k-th ride is the k-th solid line)
    let yen = 0, unknown = 0, group = null, last = null;
    const parts = [];
    const close = () => {
      if (!group) return;
      // (fares go by whole km, rounded up; the line on the map measures a little over the official km
      // (Jiyugaoka–Shibuya 7.03 for 7.0), which must not tip it into the next band)
      const km = Math.max(1, Math.ceil(group.km - 0.15));
      yen += group.sys === 'jr' ? jrFare(group.co, km, group.at) : tableFare(FARE_TABLES[group.sys], km);
      if (group.kix) yen += group.sys === 'jr' ? 220 : group.sys === 'nankai' ? 230 : 0;
      if ((last === 'metro' && group.sys === 'toei') || (last === 'toei' && group.sys === 'metro')) yen -= 70;
      last = group.sys;
      group = null;
    };
    rides.forEach((s, k) => {
      if (s.bus) { close(); last = null; if (s.fare) yen += s.fare; else unknown++; return; }
      const co = fareOperator(s);
      if (!co) { close(); last = null; unknown++; return; }
      const coords = solids[k]?.coords, km = s.distanceM ? s.distanceM / 1000 : pathKm(coords);
      const kix = nearKix(s.fromCoord) || nearKix(s.toCoord);
      for (const [op, part] of throughParts(s, co, km, coords)) {
        parts.push(`${op} ${part.toFixed(2)}km`);
        const sys = /^jr/.test(op) ? 'jr' : op;
        if (group?.sys === sys) { group.km += part; group.kix ||= kix; }
        else { close(); group = { sys, co: op, km: part, at: s.fromCoord, kix }; }
      }
    });
    close();
    const out = rides.length ? { yen, approx: true, unknown, ...(params.has('debug') && { parts }) } : null;
    if (stationsData || !rides.some((s) => /^JR$/i.test(String(s.company || '').trim()))) fareMemo.set(r, out);
    return out;
  }
  // a fare for display: "178엔", "약 178엔", "약 178엔+" (some rides not counted), or null
  const fareText = (f) => (f && (f.yen || !f.approx) ? `${f.approx ? '약 ' : ''}${fmtYen(f.yen)}${f.unknown ? '+' : ''}` : null);
  // minutes from the asked departure to arrival, waiting included: a train 101 minutes later that rides
  // 4 minutes shorter is not the better choice (every candidate of a leg was asked for the same time)
  function arriveMin(r) {
    if (r.arr && r.requestedDep) { const v = (parseIsoJst(r.arr) - parseIsoJst(r.requestedDep)) / MIN; if (isFinite(v)) return Math.round(v); }
    return rideMin(r);
  }
  const paidRoute = (r) => r.steps.some(isPaid);
  const walkOnly = (r) => !!r?.steps.length && r.steps.every((s) => s.kind === 'walk');
  // when to leave so the first train is caught without waiting
  function leaveMs(r, shiftMs) {
    if (!r.dep) return null;
    return parseIsoJst(r.dep) + shiftMs + startWait(r) * MIN;
  }

  // Like Google Maps, a direct ride beats a transfer that saves a minute or two: among candidates no
  // more than SUBWAY_SLACK_MIN slower than the fastest, prefer fewer transfers, then (if on) more
  // Toei/Metro riding, then the shorter ride.
  function defaultOption(options) {
    if (options.length < 2) return 0;
    const times = options.map((o) => arriveMin(o) ?? Infinity);
    const fastest = Math.min(...times);
    const fastestRide = Math.min(...times.filter((_, i) => !walkOnly(options[i])));
    if (fastest < fastestRide) return times.indexOf(fastest);
    const near = options.map((o, i) => i).filter((i) => times[i] <= fastest + SUBWAY_SLACK_MIN);
    const key = (o) => [
      walkOnly(o) ? 1 : 0,
      paidRoute(o) ? 1 : 0,                        // no shinkansen / limited-express ticket when a plain train is close
      o.transfers ?? 9,
      S.subwayPref ? -subwayShare(o) : 0,
      arriveMin(o) ?? Infinity,
    ];
    const better = (a, b) => { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] < b[k]; return false; };
    return near.reduce((best, i) => (better(key(options[i]), key(options[best])) ? i : best), near[0] ?? 0);
  }
  function pickOption(options, pickedSig) {
    if (pickedSig) {
      const want = String(pickedSig).replace(/#[^#]*$/, '').replace(/\d+号(?=@)/g, '');
      const i = options.findIndex((o) => routeSig(o) === want || routeSig(o, false) === want);
      if (i >= 0) return { idx: i, manual: true };
      const oldMatches = options.map((o, idx) => routeSig(o, true, true) === want ? idx : -1).filter((idx) => idx >= 0);
      if (oldMatches.length === 1) return { idx: oldMatches[0], manual: true };
    }
    return { idx: defaultOption(options), manual: false };
  }

  const stationNo = (list) => (list?.[0]?.symbol ? { s: String(list[0].symbol), n: String(list[0].number ?? '') } : null);

  function normalizeNavitime(item, shapes, a, b, depMs) {
    const sum = item.summary?.move || {};
    const secs = item.sections || [];
    const ptName = (p) => (!p || p.name === 'start' || p.name === 'goal' ? null : p.name);
    const ptCoord = (p, fallback) => (p?.coord ? [round5(p.coord.lat), round5(p.coord.lon)] : [fallback.lat, fallback.lng]);
    const steps = [];
    const fallbackPaths = [];
    secs.forEach((s, i) => {
      if (s.type !== 'move') return;
      const p = secs[i - 1], n = secs[i + 1];
      const walk = s.move === 'walk';
      const t = s.transport || {};
      const color = walk ? null : s.move === 'domestic_flight' ? FLIGHT_COLOR : normColor(t.color) || COLORS.rail;
      const min = s.time ?? (s.from_time && s.to_time ? Math.round((parseIsoJst(s.to_time) - parseIsoJst(s.from_time)) / MIN) : null);
      // The live API puts the direction in links[].way ("銀座,渋谷") rather than transport.destination.
      const link = t.links?.[0];
      const dest = t.destination?.name || (link?.way ? link.way.split(',').join('·') : link?.destination?.name || '');
      const flight = s.move === 'domestic_flight';
      steps.push({
        kind: walk ? 'walk' : 'rail', move: s.move, flight,
        line: walk ? '도보' : t.name || s.line_name || '',
        company: t.company?.name || '', color, dest,
        from: ptName(p), to: ptName(n), gateway: n?.gateway || '',
        // walking out of a station: the exit to take ("14番口"); gateway above is the entrance walked to
        exit: walk ? p?.gateway || '' : '',
        fromCoord: p?.coord ? [p.coord.lat, p.coord.lon] : null, toCoord: n?.coord ? [n.coord.lat, n.coord.lon] : null,
        // station numbering as on the signs: { s: 'G', n: '19' }
        fromNo: stationNo(p?.numbering?.departure), toNo: stationNo(n?.numbering?.arrival),
        dep: s.from_time || null, arr: s.to_time || null, min, distanceM: s.distance ?? null,
        fare: pickIcFare(t.fare),
        // unit_2 = limited-express / liner ticket (Skyliner 1,300), charged on top of the fare
        surcharge: typeof t.fare?.unit_2 === 'number' && t.fare.unit_2 > 0 ? t.fare.unit_2 : null,
        getoff: walk ? '' : t.getoff || '',          // "中・後", "1・2": cars near the exit / transfer
        trainType: walk ? '' : t.type || '',         // 普通, 快速, 特急 …
        timetable: !walk && link?.is_timetable === 'true',
      });
      fallbackPaths.push({ coords: [ptCoord(p, a), ptCoord(n, b)], color: color || COLORS.walk, style: walk ? 'dashed' : 'solid' });
    });

    let paths = [];
    if (hasFeatures(shapes)) {
      for (const f of shapes.features) {
        const g = f.geometry || {};
        const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
        const pr = f.properties || {};
        const walk = pr.ways === 'walk';
        const color = walk ? COLORS.walk : normColor(pr.inline?.color || pr.color) || COLORS.rail;
        for (const line of lines) {
          if (line?.length > 1) paths.push({ coords: line.map(([lo, la]) => [round5(la), round5(lo)]), color, style: walk ? 'dashed' : 'solid' });
        }
      }
    }
    if (!paths.length) paths = fallbackPaths;

    const railCount = steps.filter((s) => s.kind === 'rail').length;
    return {
      provider: 'navitime',
      durationMin: sum.time ?? null,
      distanceM: sum.distance ?? null,
      walkM: sum.walk_distance ?? null,
      transfers: sum.transit_count ?? Math.max(0, railCount - 1),
      fare: sum.reference_fare?.lowest_total_ic ?? pickIcFare(sum.fare),
      fareTicket: sum.reference_fare?.lowest_total_ticket ?? pickFare(sum.fare),
      requestedDep: fmtLocalIso(depMs),
      dep: sum.from_time || null,
      arr: sum.to_time || null,
      steps,
      paths,
    };
  }

  // Walk/drive: Google Routes first; when it fails (the shared Demo Key's daily quota runs out with
  // HTTP 429, or there is no key) fall back to OpenStreetMap routing (FOSSGIS OSRM, free, CORS *).
  async function fetchGoogleRoute(a, b, mode) {
    if (MOCK) return fetchGoogleRouteOnly(a, b, mode);
    try {
      if (!S.googleKey) throw new Error('Google 키 없음');
      return await fetchGoogleRouteOnly(a, b, mode);
    } catch (e) {
      console.warn('Routes API failed, using OSM routing', e);
      try { return await fetchOsmRoute(a, b, mode); } catch (e2) { console.warn('OSM routing failed', e2); throw e; }
    }
  }

  async function fetchOsmRoute(a, b, mode, options = {}) {
    const profile = mode === 'walk' ? 'routed-foot' : 'routed-car';
    const url = `https://routing.openstreetmap.de/${profile}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=polyline`;
    const json = await fetchJson(url, options, 'OSM 경로');
    const r = json.routes?.[0];
    if (json.code !== 'Ok' || !r) throw new Error('OSM 경로: 경로를 찾지 못했습니다');
    const coords = decodePolyline(r.geometry || '').map(([x, y]) => [round5(x), round5(y)]);
    const durationMin = Math.max(1, Math.round(r.duration / 60));
    const distanceM = Math.round(r.distance);
    return {
      provider: 'osm', durationMin, distanceM, transfers: 0, fare: null,
      requestedDep: null,
      steps: [{ kind: mode, line: MODE_LABEL[mode], company: '', color: null, from: null, to: null, dep: null, arr: null, min: durationMin, distanceM }],
      paths: [{ coords: coords.length > 1 ? coords : [[a.lat, a.lng], [b.lat, b.lng]], color: mode === 'walk' ? COLORS.walk : COLORS.drive, style: mode === 'walk' ? 'dashed' : 'solid' }],
    };
  }

  async function fetchGoogleRouteOnly(a, b, mode) {
    const json = MOCK ? await mockRoutes(a, b, mode) : await fetchJson('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': S.googleKey,
        'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline',
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: a.lat, longitude: a.lng } } },
        destination: { location: { latLng: { latitude: b.lat, longitude: b.lng } } },
        travelMode: mode === 'walk' ? 'WALK' : 'DRIVE',
        languageCode: 'ko',
      }),
    }, 'Routes API');
    const r = json.routes?.[0];
    if (!r) throw new Error('Routes API: 경로를 찾지 못했습니다');
    const coords = (r._coords || decodePolyline(r.polyline?.encodedPolyline || '')).map(([x, y]) => [round5(x), round5(y)]);
    const durationMin = Math.max(1, Math.round(parseInt(r.duration, 10) / 60));
    return {
      provider: 'google', durationMin, distanceM: r.distanceMeters ?? null, transfers: 0, fare: null,
      requestedDep: null,
      steps: [{ kind: mode, line: MODE_LABEL[mode], company: '', color: null, from: null, to: null, dep: null, arr: null, min: durationMin, distanceM: r.distanceMeters ?? null }],
      paths: [{ coords: coords.length > 1 ? coords : [[a.lat, a.lng], [b.lat, b.lng]], color: mode === 'walk' ? COLORS.walk : COLORS.drive, style: mode === 'walk' ? 'dashed' : 'solid' }],
    };
  }

  async function searchPlaces(q) {
    if (MOCK) {
      const { places } = await fixture('places.json');
      const k = q.toLowerCase();
      const hits = places.filter((p) => [p.name, ...p.aliases].some((s) => s.toLowerCase().includes(k)));
      await sleep(150);
      return (hits.length ? hits : places).map((p) => ({ name: p.name, address: p.address, lat: p.lat, lng: p.lng, placeId: p.id }));
    }
    if (!S.googleKey) throw new Error('장소 검색에는 Google 키가 필요합니다. "이름 @ 위도,경도"로 직접 추가할 수도 있습니다.');
    let places = await searchGoogle(q);
    // as in autocomplete: "난바역" finds only the district 난바, so stations are asked for and added after
    if (wantsStation(q) && !places.some((p) => isRailStation(p.types))) {
      const seen = new Set(places.map((p) => p.placeId));
      try {
        places = places.concat((await searchGoogle(q, 'transit_station')).filter((p) => !seen.has(p.placeId) && isRailStation(p.types)));
      } catch (e) { console.warn('station search failed', e); }
    }
    return places;
  }
  async function searchGoogle(q, includedType) {
    // REST only: the map is OpenFreeMap, so the Maps JavaScript library is never loaded
    const center = mapView?.center?.() || { lat: 35.68, lng: 139.76 };
    const json = await fetchJson('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': S.googleKey,
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.types',
      },
      body: JSON.stringify({
        textQuery: q, languageCode: 'ko', regionCode: 'JP', maxResultCount: 8,
        locationBias: { circle: { center: { latitude: center.lat, longitude: center.lng }, radius: 50000 } },
        ...(includedType ? { includedType } : {}),
      }),
    }, 'Places API');
    return (json.places || []).map((p) => ({
      name: p.displayName?.text || '', address: p.formattedAddress || '',
      lat: p.location.latitude, lng: p.location.longitude, placeId: p.id, types: p.types,
    }));
  }

  // ── Korean names ─────────────────────────────────────────
  // Order: names.js tables → Japanese Wikipedia's Korean interlanguage link (free, no key)
  // → Google Places Korean name (stations only) → leave the Japanese as is.
  // Results, including misses (''), are kept in jrm:names so each name is looked up once.
  const N = window.JRMNames;
  const LS_NAMES = 'jrm:names:v2';
  const learned = load(LS_NAMES, {});
  // when a lookup found nothing ('' in learned): such a name is asked again after a few days, and one
  // remembered as nothing before this was kept (no date) is asked again now
  const LS_NAME_MISS = 'jrm:names:miss';
  const nameMissAt = load(LS_NAME_MISS, {});
  const NAME_RETRY_MS = 3 * 86400e3;
  // names learned wrong before v138: one piece took a longer title with "·" ("舎人ライナー" → "도쿄도 교통국
  // 닛포리·도네리 라이너"). Dropped so they are looked up again.
  for (const [ja, ko] of Object.entries(learned)) if (ko && /·/.test(ko) && !/[・·/]/.test(ja)) delete learned[ja];
  const nameQueue = new Map(); // ja → { kind: 'station' | 'line' | 'company', coord }
  let nameTimer = null;
  const nameFailed = new Set(); // lookups that hit a network error: not again this session
  const normJa = (s) => String(s).normalize('NFKC').trim().replace(/駅$/, '');

  function koName(ja) {
    return ja ? N.ko(ja, learned) : null;
  }
  function wantName(ja, kind, coord) {
    if (!ja || !N.hasJapanese(ja) || koName(ja) != null) return;
    const k = normJa(ja);
    if (learned[k] === '' && !(Date.now() - (nameMissAt[k] || 0) < NAME_RETRY_MS)) delete learned[k];
    if (k in learned || nameQueue.has(k) || nameFailed.has(k)) return;
    nameQueue.set(k, { kind, coord });
    clearTimeout(nameTimer);
    nameTimer = setTimeout(runNameLookup, 300);
  }

  // ── shared translator (the Worker's /translate: Gemini or Workers AI, answers kept in KV) ──
  // Returns { ja: ko } or null when the site has no translator (then it is not asked again).
  let translatorOff = !CFG.naviProxy;
  async function translateNames(items) {
    if (translatorOff || MOCK || !items.length) return null;
    try {
      const res = await fetch(`${CFG.naviProxy.replace(/\/+$/, '')}/translate`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items }),
      });
      if (res.status === 501 || res.status === 404) { translatorOff = true; return null; }
      if (!res.ok) return null;
      return (await res.json()).names || {};
    } catch (e) { console.warn('translator unavailable', e); return null; }
  }
  // Map labels the tile worker could not read: translated in batches, then the tiles are redrawn
  const mapMissing = new Map();
  const mapAskedNames = new Set(); // asked this visit (a name the translator can't do is not asked again)
  let mapMissingTimer = null, mapAsked = 0, mapAsking = false;
  const MAP_ASK_MAX = 3000; // per visit
  function queueMapNames(list) {
    if (translatorOff) return;
    for (const x of list) if (!(x.ja in learned) && !mapMissing.has(x.ja) && !mapAskedNames.has(x.ja)) mapMissing.set(x.ja, x);
    clearTimeout(mapMissingTimer);
    mapMissingTimer = setTimeout(flushMapNames, 1500);
  }
  // names still to come (a batch in flight or queued): the tiles are redrawn once they are all in
  const mapNamesPending = () => mapAsking || (mapMissing.size > 0 && mapAsked < MAP_ASK_MAX && !translatorOff);
  async function flushMapNames() {
    const batch = [...mapMissing.values()].slice(0, 120);
    if (!batch.length || mapAsked >= MAP_ASK_MAX) return;
    batch.forEach((x) => { mapMissing.delete(x.ja); mapAskedNames.add(x.ja); });
    mapAsked += batch.length;
    mapAsking = true;
    const got = await translateNames(batch).finally(() => { mapAsking = false; });
    if (!got) return;
    const fresh = Object.fromEntries(Object.entries(got).filter(([ja, ko]) => ko && learned[ja] !== ko));
    if (Object.keys(fresh).length) {
      Object.assign(learned, fresh);
      store(LS_NAMES, learned);
      // (the worker answers with the tiles holding them: refreshKoTiles then)
      koWorker?.postMessage({ names: fresh });
    }
    if (mapMissing.size) mapMissingTimer = setTimeout(flushMapNames, 1500);
  }

  function wikiTitle(ja, kind) {
    if (kind === 'station') {
      const m = /^(.+?)\((.+)\)$/.exec(ja);
      return m ? `${m[1]}駅 (${m[2]})` : `${ja}駅`;
    }
    // NAVITIME adds the operator prefix and service type; Wikipedia titles the line itself ("山手線").
    if (kind === 'line') return ja.replace(/^JR/, '').replace(/(快速|各駅停車|外回り|内回り|普通|急行|特急|準急)$/, '') || ja;
    return ja;
  }
  function cleanKo(ko, kind) {
    ko = ko.replace(/\s*\([^)]*\)$/, '').trim();               // "도쿄 지하철 (기업)"
    if (kind === 'station') ko = ko.replace(/역$/, '');          // NAVITIME names have no 駅
    return /[가-힣]/.test(ko) && !N.hasJapanese(ko) ? ko : null;
  }

  // Second Wikipedia try for names whose exact title doesn't exist: take the top search hit,
  // but only if its title contains the name, so an unrelated article is never used.
  async function wikiSearchKo(ja, kind) {
    const qs = new URLSearchParams({
      action: 'query', generator: 'search', gsrsearch: wikiTitle(ja, kind), gsrlimit: '1', gsrnamespace: '0',
      prop: 'langlinks', lllang: 'ko', format: 'json', formatversion: '2', origin: '*',
    });
    const j = await fetchJson(`https://ja.wikipedia.org/w/api.php?${qs}`, {}, 'Wikipedia');
    const p = j.query?.pages?.[0];
    const base = wikiTitle(ja, kind).replace(/駅.*$/, '');
    if (!p || !p.title.normalize('NFKC').includes(base)) return null;
    // a piece of a name must not take a longer article's title: "舎人ライナー" found
    // "東京都交通局日暮里・舎人ライナー" and became "도쿄도 교통국 닛포리·도네리 라이너"
    if (/[・·]/.test(p.title) && !/[・·]/.test(base)) return null;
    const ko = p.langlinks?.[0]?.title;
    return ko ? cleanKo(ko, kind) : null;
  }

  async function wikiKo(entries) {
    // Stations sharing a name are titled "神田駅 (東京都)" on Wikipedia; NAVITIME writes "神田(東京都)".
    const title = ([ja, { kind }]) => wikiTitle(ja, kind);
    const qs = new URLSearchParams({
      action: 'query', titles: entries.map(title).join('|'), prop: 'langlinks', lllang: 'ko',
      redirects: '1', format: 'json', formatversion: '2', origin: '*',
    });
    const j = await fetchJson(`https://ja.wikipedia.org/w/api.php?${qs}`, {}, 'Wikipedia');
    const back = {};
    for (const x of j.query?.normalized || []) back[x.to] = x.from;
    for (const x of j.query?.redirects || []) back[x.to] = back[x.from] || x.from;
    const byTitle = {};
    for (const p of j.query?.pages || []) {
      const ko = p.langlinks?.[0]?.title;
      if (ko) byTitle[back[p.title] || p.title] = ko;
    }
    const out = {};
    for (const e of entries) {
      const ko = byTitle[title(e)];
      const clean = ko && cleanKo(ko, e[1].kind);
      if (clean) out[e[0]] = clean;
    }
    return out;
  }

  async function placesStationKo(ja, coord) {
    const body = { textQuery: `${ja}駅`, languageCode: 'ko', regionCode: 'JP', maxResultCount: 3 };
    if (coord) body.locationBias = { circle: { center: { latitude: coord[0], longitude: coord[1] }, radius: 1500 } };
    const j = await fetchJson('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': S.googleKey, 'X-Goog-FieldMask': 'places.displayName' },
      body: JSON.stringify(body),
    }, 'Places API');
    const hit = (j.places || []).map((p) => p.displayName?.text || '').find((t) => /[가-힣]역$/.test(t) && !N.hasJapanese(t));
    return hit ? hit.replace(/역$/, '') : null;
  }

  async function runNameLookup() {
    const batch = [...nameQueue].slice(0, 40); // Wikipedia accepts 50 titles per query
    batch.forEach(([k]) => nameQueue.delete(k));
    if (!batch.length) return;
    // a miss is remembered ('') only when every lookup answered: after a network error the name is
    // tried again next time instead of staying Japanese for good
    let wiki = {}, offline = false;
    try { wiki = await wikiKo(batch); } catch (e) { console.warn('Wikipedia lookup failed', e); offline = true; }
    for (const [ja, { kind, coord }] of batch) {
      let ko = wiki[ja] || null, failed = offline;
      if (!ko) {
        try { ko = await wikiSearchKo(ja, kind); } catch (e) { console.warn('Wikipedia search failed', e); failed = true; }
      }
      if (!ko) {
        // the shared translator (Worker /translate, cached for everyone) before spending a Places call
        const t = await translateNames([{ ja, kind }]);
        ko = t?.[ja] ? cleanKo(t[ja], kind) : null;
      }
      if (!ko && kind === 'station' && S.googleKey && !MOCK && !VIEW) {
        try { ko = await placesStationKo(ja, coord); } catch (e) { console.warn('Places name lookup failed', e); }
      }
      if (ko || !failed) learned[ja] = ko || ''; else nameFailed.add(ja);
      if (ko) delete nameMissAt[ja]; else if (!failed) nameMissAt[ja] = Date.now();
    }
    store(LS_NAMES, learned);
    store(LS_NAME_MISS, nameMissAt);
    scheduleRender();
    if (placeShown || lineShown || stationLineShown) renderPlaceCard();
    syncMapNames();
    if (nameQueue.size) nameTimer = setTimeout(runNameLookup, 300);
  }

  // "도쿄메트로 긴자선 (東京メトロ銀座線)": Korean first, the original in parentheses.
  // Half-width forms read better in parentheses: "ＪＲ中央線（快速）" → "JR中央線(快速)".
  const jaShow = (s) => String(s).normalize('NFKC');

  // Trim parts that only add noise on screen:
  //   station "神田(東京都)" → 神田 (prefecture disambiguator), "とうきょうスカイツリー[業平橋]" → old name dropped
  //   line "東武伊勢崎線(スカイツリーライン)(浅草-東武動物公園)" → running section dropped
  function cleanName(ja, kind) {
    let s = jaShow(ja).trim();
    if (kind === 'station') s = s.replace(/\s*[[〔【][^\]〕】]*[\]〕】]$/, '').replace(/\s*\([^()]*\)$/, '');
    if (kind === 'line') s = s.replace(/\s*\([^()]*[-~〜][^()]*\)$/, '').replace(LINE_LETTER, '');
    return s.trim() || jaShow(ja);
  }

  // Converts piece by piece (split on brackets and separators) so one unknown piece never leaves
  // the whole name in Japanese; unknown pieces are queued for lookup and filled in on re-render.
  function koOf(ja, kind, coord) {
    const whole = koName(ja);
    if (whole != null) return whole;
    const parts = N.koParts(ja, learned, { hanja: kind === 'line' });
    for (const p of parts) if (p.ja && p.ko == null && N.hasJapanese(p.ja)) wantName(p.ja, kind, coord);
    return parts.some((p) => p.ja && p.ko != null) ? N.joinParts(parts, (p) => p.ko ?? p.ja) : null;
  }

  // "日本橋(大阪府)" is 닛폰바시, not Tokyo's 니혼바시: a name kept with its prefecture is looked up whole
  // before the bracket is dropped
  const regionalKo = (ja) => { const full = jaShow(ja || '').trim(); return /\(.+\)$/.test(full) ? N.exact(full) || N.fixKo(full, learned[full]) || null : null; };
  function jk(ja, kind, coord, cls = '') {
    if (!ja) return null;
    const s = cleanName(ja, kind);
    if (!N.hasJapanese(s)) return h('span', { class: cls }, s);
    const ko = (kind === 'station' && regionalKo(ja)) || koOf(s, kind, coord);
    return ko && ko !== s
      ? h('span', { class: cls }, ko, h('span', { class: 'ja' }, ` (${s})`))
      : h('span', { class: cls }, s);
  }
  // Operators: Korean only, Japanese on hover. The line name next to it already shows the operator
  // in Japanese, and nested brackets such as "(東京地下鉄(メトロ))" are hard to read.
  // Operator marks: operators.js (window.JRMOperators) turns a company name into one shared id and
  // its mark (icons/operators/ and marks/, see CREDITS.md there; ids and aliases in operator-catalog.js).
  // "北総鉄道/京成電鉄" gets both marks. A company without a mark gets a small name badge.
  const O = window.JRMOperators;
  const UNKNOWN_OPERATOR = { id: 'unknown', label: '운영사 정보 미확인', short: '?', logo: null };
  const stationCompanies = (st) => O.stationOperators(st, stationsData);
  function operatorFallback(op) { return h('span', { class: 'op-fallback', title: op.label }, op.short); }
  // value: a company name, or an operator from stationCompanies. knownOnly: no name badge for a company
  // the resolver does not know (route cards, where the name is written next to it anyway)
  function operatorLogos(value, knownOnly = false) {
    const ops = value && typeof value === 'object' && value.id ? [value] : O.identify(value, { knownOnly });
    return ops.map((op) => (op.logo
      ? h('img', { class: 'op-logo', src: op.logo, alt: op.label, title: op.label, loading: 'lazy',
        onerror: (e) => e.currentTarget.replaceWith(operatorFallback(op)) })
      : knownOnly ? null : operatorFallback(op)));
  }
  function companyKo(ja) {
    if (!ja) return null;
    return h('span', { class: 'op', title: jaShow(ja) }, operatorLogos(jaShow(ja), true), koCompany(ja));
  }
  // A company's name for the screen, everywhere one is shown (route cards, station cards, layout links):
  // the JR companies by their brand (東日本旅客鉄道 → JR東日本 → "JR 동일본", not "동일본여객철도"); any
  // Japanese name through koOf (dictionary, then Wikipedia / the translator, the card redrawn when found)
  function koCompany(ja) {
    if (!ja) return '';
    const brand = jrCompany(jaShow(ja));
    // a company operators.js knows has one Korean name however the data spells it
    // ("東京地下鉄", "Tokyo Metro" → 도쿄메트로)
    const known = O.identify(brand, { knownOnly: true });
    if (known.length === 1 && /[가-힣]/.test(known[0].label)) return known[0].label;
    return N.hasJapanese(brand) ? koOf(brand, 'company') || brand : brand;
  }
  // one key per company for grouping, whatever the spelling (operators.js id, else the JR brand)
  const companyKey = (op) => O.identify(jaShow(op || ''), { knownOnly: true })[0]?.id || jrCompany(op || '');
  function gateJk(ja) {
    if (!ja) return null;
    const ko = N.gateKo(ja, learned);
    return ko ? h('span', null, ko, h('span', { class: 'ja' }, ` (${jaShow(ja)})`)) : h('span', null, jaShow(ja));
  }
  // "14번 출구로 나가기 (14番口)", styled like the yellow exit signs in Japanese stations
  function exitChip(ja) {
    const ko = N.gateKo(ja, learned);
    return h('span', { class: 'exit-chip', title: '이 출구로 나가세요' },
      `${ko || jaShow(ja)}로 나가기`, ko && h('span', { class: 'ja' }, ` (${jaShow(ja)})`));
  }
  function wayJk(dest) {
    if (!dest) return null;
    const parts = jaShow(dest).replace(/\s*方面$/, '').split(/[·・,、]/).map((x) => cleanName(x.trim(), 'station')).filter(Boolean);
    const kos = parts.map((p) => koOf(p, 'station'));
    return kos.every(Boolean)
      ? h('span', null, `${kos.join('·')} 방면`, h('span', { class: 'ja' }, ` (${parts.join('·')})`))
      : h('span', null, `${parts.join('·')} 방면`);
  }

  // ── fetch queue (keeps RapidAPI / Google bursts small) ──
  const queue = [];
  let active = 0;
  function enqueue(fn) {
    return new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); pump(); });
  }
  function pump() {
    while (active < 2 && queue.length) {
      const { fn, resolve, reject } = queue.shift();
      active++;
      fn().then(resolve, reject).finally(() => { active--; pump(); });
    }
  }

  // ── schedule ─────────────────────────────────────────────
  function effectiveMode(a, b) {
    if (b.legMode && b.legMode !== 'auto') return b.legMode;
    return haversine(a, b) < (Number(S.autoWalkM) || 0) ? 'walk' : 'transit';
  }

  // ── 경로 직접 입력: a ride the searches missed (a bus the official planner shows), entered by hand ──
  // Kept on the arriving stop (b.customRoutes) for the place it leaves from, so it travels with shares and
  // 함께 편집 and stays through new searches. b.routePick = 'custom:<id>' when it is the one taken.
  // { id, from: placeKey(a), kind, name, min | dep+arr ('HH:MM'), board, alight, fare, url }
  const CUSTOM_COLOR = '#7c5cff';
  const CUSTOM_KINDS = [['bus', '버스'], ['rail', '열차'], ['walk', '도보'], ['car', '택시·자동차'], ['other', '기타']];
  const customKindLabel = (k) => CUSTOM_KINDS.find(([id]) => id === k)?.[1] || '기타';
  const placeKey = (p) => `${(+p.lat).toFixed(5)},${(+p.lng).toFixed(5)}`;
  const customKey = (a, b) => `${pairKey('custom', a, b)}|${b.id}`;
  const hmMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
  function customRoute(c, a, b) {
    const fixed = hmMin(c.dep) != null && hmMin(c.arr) != null;
    const min = fixed ? (hmMin(c.arr) - hmMin(c.dep) + 1440) % 1440 : Math.max(0, Math.round(Number(c.min) || 0));
    const ride = c.kind !== 'walk' && c.kind !== 'car';
    return {
      provider: 'custom', custom: c, durationMin: min, transfers: 0,
      fare: c.fare === '' || c.fare == null || !isFinite(Number(c.fare)) ? null : Number(c.fare),
      steps: [{ kind: ride ? 'rail' : 'walk', custom: true, line: c.name || customKindLabel(c.kind), company: '', color: CUSTOM_COLOR,
        from: c.board || '', to: c.alight || '', min }],
      // (no real shape yet: a dashed line between the two places)
      paths: [{ coords: [[a.lat, a.lng], [b.lat, b.lng]], color: CUSTOM_COLOR, style: 'dashed' }],
    };
  }
  const customOptions = (a, b) => (b.customRoutes || []).filter((c) => c.from === placeKey(a)).map((c) => customRoute(c, a, b));

  function resolveLeg(a, b, depMs) {
    const savedCustom = String(b.routePick || '').startsWith('custom:');
    const customs = b.legMode === 'custom' || savedCustom ? customOptions(a, b) : [];
    const ci = customs.findIndex((o) => `custom:${o.custom.id}` === b.routePick);
    // Older schedules saved the custom pick under their previous mode.
    const mode = ci >= 0 ? 'custom' : effectiveMode(a, b);
    const key = mode === 'custom' ? customKey(a, b) : cacheKey(mode, a, b, depMs);
    // a view link made before routes were kept per departure carries them under the bare pair
    const entry = mode === 'custom' ? null : cachedRoute(key) || (VIEW ? cache[pairKey(mode, a, b)] : null) || null;
    // Transit entries hold several candidates; b.routePick remembers the one the user chose.
    let options = entry?.options || (entry ? [entry] : []);
    options.forEach(styleRoute);
    // bus off: no bus candidates, even when every candidate has one (then the leg says so)
    let busOnly = false;
    if (!S.useBus && !VIEW && options.some((o) => o.bus)) {
      const plain = options.filter((o) => !o.bus);
      busOnly = !plain.length;
      options = plain;
    }
    if (mode === 'custom') options = customs;
    const pick = mode === 'custom' ? { idx: Math.max(ci, 0), manual: true }
      : options.length ? pickOption(options, b.routePick) : { idx: 0, manual: false };
    const selected = options[pick.idx] || null;
    const route = mode === 'custom' ? selected : withTime(selected, b);
    const status = route ? 'ok' : mode === 'custom' ? 'empty' : busOnly ? 'fail'
      : failures.has(key) ? 'fail' : inflight.has(key) ? 'loading' : 'pending';
    let arrMs = null, shiftMs = 0;
    if (route?.provider === 'custom' && depMs != null) {
      const c = route.custom;
      if (hmMin(c.dep) != null && hmMin(c.arr) != null) {
        // a set departure: waited for, or missed when the day runs late (then counted from now, and said so)
        const day0 = Math.floor(depMs / 86400e3) * 86400e3; // (times here are Japan wall clock, see jstMs)
        let d = day0 + hmMin(c.dep) * MIN;
        if (d < depMs - 12 * 3600e3) d += 86400e3;
        route.missed = depMs > d ? Math.round((depMs - d) / MIN) : 0;
        route.waitMin = route.missed ? 0 : Math.round((d - depMs) / MIN);
        arrMs = (route.missed ? depMs : d) + route.durationMin * MIN;
      } else arrMs = depMs + route.durationMin * MIN;
    } else if (route && depMs != null) {
      if ((route.provider === 'navitime' || route.provider === 'odpt' || route.provider === 'transitous') && route.arr && route.requestedDep) {
        // NAVITIME times are estimates, so the same route is reused and slid to the new departure.
        shiftMs = depMs - parseIsoJst(route.requestedDep);
        arrMs = parseIsoJst(route.arr) + shiftMs;
      } else if (route.durationMin != null) {
        arrMs = depMs + route.durationMin * MIN;
      }
    }
    const error = busOnly ? '버스를 타는 경로만 있습니다. 설정에서 버스 후보를 켜면 볼 수 있습니다.' : failures.get(key) || '';
    return { a, b, mode, key, route, options, pick, status, depMs, arrMs, shiftMs, error };
  }

  function dayDeparture(day) {
    const first = day.stops[0], start = day.startTime || '';
    if (day.startIsDeparture || !first) return { time: start, offset: day.startDayOffset || 0 };
    const startMin = hmMin(start), fixedMin = hmMin(first.depTime);
    if (fixedMin != null && day.date) {
      return { time: first.depTime, offset: startMin != null && fixedMin < startMin - 720 ? 1 : 0 };
    }
    // Older plans also counted the first place's stay before the initial trip.
    const stay = Number(first.stayMin) || 0;
    if (!day.date || startMin == null || day.stops.length === 1 || !stay) return { time: start, offset: 0 };
    const departure = (startMin + stay) * MIN;
    return { time: fmtHM(departure), offset: Math.floor(departure / 86400e3) };
  }

  function computeSchedule(day, migrateLegacy = false) {
    const out = { stops: [], legs: [] };
    const { time, offset } = dayDeparture(day);
    let t = day.date && time ? jstMs(day.date, time) + offset * 86400e3 : null;
    if (day.stops.length) out.stops.push({ arr: t, dep: t, stayMin: null, legacyStayMin: null, late: 0 });
    for (let i = 1; i < day.stops.length; i++) {
      const s = day.stops[i], leg = resolveLeg(day.stops[i - 1], s, t);
      out.legs.push(leg);
      const arr = leg.arrMs;
      let stayMin = Number(s.stayMin) || 0, dep = null, legacyStayMin = null;
      if (s.depTime && day.date) {
        dep = jstMs(day.date, s.depTime);
        if (arr != null) {
          while (dep < arr - 12 * 3600e3) dep += 86400e3;
          // Use the default stay if the old departure is already before arrival.
          // Round up fractional minutes so a valid departure keeps its displayed minute.
          stayMin = dep < arr ? 60 : Math.ceil((dep - arr) / MIN);
          if (migrateLegacy) {
            legacyStayMin = stayMin;
            dep = arr + stayMin * MIN;
          }
        } else stayMin = null; // keep the old departure until an arrival makes conversion possible
      } else if (arr != null) {
        dep = arr + stayMin * MIN;
      }
      out.stops.push({ arr, dep, stayMin, legacyStayMin, late: arr != null && dep < arr ? Math.round((arr - dep) / MIN) : 0 });
      t = dep;
    }
    return out;
  }

  function canFetch(mode) {
    if (MOCK) return '';
    return ''; // walk/drive: Google, or OSM routing without a key
  }

  function ensureRoutes(day, sched) {
    if (VIEW) {
      for (const leg of sched.legs) if (leg.status === 'pending') { failures.set(leg.key, '공유된 일정에 이 구간의 경로 정보가 없습니다.'); scheduleRender(); }
      return;
    }
    // A transit leg is fetched for its real departure, which needs the legs before it: while one of
    // them is still coming, a leg with no departure yet waits (fetching it at the day's start time
    // would be a wasted request under a key it never uses). After a failed leg it goes ahead.
    let earlierComing = false;
    for (const leg of sched.legs) {
      const coming = leg.status === 'pending' || leg.status === 'loading';
      const wait = earlierComing && leg.mode === 'transit' && leg.depMs == null;
      if (coming) earlierComing = true;
      if (wait) continue;
      if (leg.status === 'ok') refreshBus(leg);
      if (leg.status !== 'pending') continue;
      const reason = canFetch(leg.mode);
      if (reason) { failures.set(leg.key, reason); scheduleRender(); continue; }
      inflight.add(leg.key);
      const dep = leg.depMs ?? jstMs(day.date || todayStr(), day.startTime || '09:00');
      const { a, b, mode, key } = leg;
      enqueue(() => (mode === 'transit' ? fetchTransit(a, b, dep) : fetchGoogleRoute(a, b, mode)))
        .then((route) => { if (!live?.routes.has(key)) cachePut(key, route); })
        .catch((e) => { console.warn(e); failures.set(key, e.message || String(e)); })
        .finally(() => { inflight.delete(key); scheduleRender(); });
    }
  }

  // ── Google Maps ──────────────────────────────────────────
  let gmapsPromise = null;
  function loadGoogleMaps() {
    if (gmapsPromise) return gmapsPromise;
    gmapsPromise = new Promise((resolve, reject) => {
      window.__jrmMapsReady = () => resolve(window.google.maps);
      // also fires when the Maps Demo Key's daily map loads run out: fall back to the simple map
      window.gm_authFailure = () => googleMapFailed('Google 지도를 불러오지 못했습니다 (오늘 무료 지도 한도를 다 썼거나 키 문제). 간이 지도로 보여 드립니다. 경로·시간은 그대로 맞습니다.');
      const s = document.createElement('script');
      s.src = 'https://maps.googleapis.com/maps/api/js?' + new URLSearchParams({
        key: S.googleKey, v: 'weekly', loading: 'async', callback: '__jrmMapsReady', language: 'ko', region: 'JP',
      });
      s.async = true;
      s.onerror = () => { gmapsPromise = null; reject(new Error('Google Maps 스크립트를 불러오지 못했습니다.')); };
      document.head.append(s);
    });
    return gmapsPromise;
  }

  // A tagged stop's pin takes the tag's colour and carries its mark on a small disc at the corner.
  // A tagged stop: the pin is the tag's own mark (torii, cup, tree, train…) in the tag's colour with a white
  // outline, and the visit number on a small badge at its lower right. Untagged: the red numbered circle.
  function pinEl(label, tag = null) {
    if (!tag) return h('div', { class: `pin${String(label).length > 2 ? ' wide' : ''}` }, String(label));
    return h('div', { class: 'pin icon-pin', style: `--pin:${tag.color}` },
      pinMark(tag), h('span', { class: 'pin-no' }, String(label)));
  }
  // The mark with its white outline and, under it, a faint dark outline a little lower for the shadow
  // (drawn, not a CSS filter: Chrome redraws a filtered marker when the map stops, and it twitched)
  function pinMark(t) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('class', 'pin-mark');
    s.innerHTML = `<g class="pm-shadow" transform="translate(0 .7)">${t.icon}</g><g class="pm-body">${t.icon}</g>`;
    return s;
  }

  // Stops within SAME_PLACE_M of each other are the same place visited more than once: one pin,
  // labelled with all visit numbers in order. Clicking it focuses the first visit.
  const SAME_PLACE_M = 30;
  function pinGroups(stops) {
    const groups = [];
    stops.forEach((s, i) => {
      const g = groups.find((x) => haversine(x, s) <= SAME_PLACE_M);
      if (g) { g.nums.push(i + 1); g.names.push(s.name); } else groups.push({ lat: s.lat, lng: s.lng, nums: [i + 1], names: [s.name], idx: i, tag: tagOf(s) });
    });
    return groups.map((g) => ({
      ...g,
      label: g.nums.join(', '), // a comma, not '·', which reads like a range (1-3) at pin size
      title: g.nums.map((n, k) => `${n}. ${g.names[k]}`).join('\n'),
      name: [...new Set(g.names)].join(' / '),
    }));
  }

  function placeOffset(el) {
    const card = $('#placeCard');
    if (card.hidden) return [0, 0];
    const box = el.getBoundingClientRect(), blocked = card.getBoundingClientRect();
    const phone = isPhone(), cardRight = blocked.right - box.left;
    if (!phone && box.width - cardRight >= 100) return [Math.max(0, cardRight) / 2, 0];
    // Reserve room for the card when the address, lines or photo arrive.
    const bottom = box.height - (phone ? sheetPx(sheetState) : 0);
    const cardHeight = Math.max(blocked.height, parseFloat(getComputedStyle(card).maxHeight) || 0);
    const top = Math.max(0, Math.min(blocked.top - box.top + cardHeight, bottom - 40));
    return [0, (top + bottom - box.height) / 2];
  }

  class GoogleMapView {
    constructor(el) { this.el = el; this.objs = []; this.fitKey = ''; }
    async init() {
      const { Map } = await google.maps.importLibrary('maps');
      try { this.Adv = (await google.maps.importLibrary('marker')).AdvancedMarkerElement; } catch { this.Adv = null; }
      this.el.replaceChildren();
      this.map = new Map(this.el, {
        center: { lat: 35.68, lng: 139.76 }, zoom: 12, mapId: S.mapId || 'DEMO_MAP_ID',
        mapTypeControl: false, streetViewControl: false, fullscreenControl: false,
        clickableIcons: false, gestureHandling: 'greedy', disableDefaultUI: isPhone(),
      });
      this.map.addListener('click', lowerSheetOnMap);
      this.map.addListener('dragstart', lowerSheetOnMap);
    }
    destroy() { this.clear(); this.el.replaceChildren(); }
    center() { const c = this.map.getCenter(); return c ? { lat: c.lat(), lng: c.lng() } : null; }
    clear() { this.objs.forEach((off) => off()); this.objs = []; }
    line(p) {
      const G = google.maps, map = this.map;
      const path = p.coords.map(([lat, lng]) => ({ lat, lng }));
      const add = (o) => this.objs.push(() => o.setMap(null));
      if (p.style === 'solid') {
        add(new G.Polyline({ map, path, strokeColor: '#ffffff', strokeOpacity: 1, strokeWeight: p.weight ? p.weight + 4 : 9, zIndex: 1 }));
        add(new G.Polyline({ map, path, strokeColor: p.color, strokeOpacity: 1, strokeWeight: p.weight || 5, zIndex: 2 }));
      } else {
        const faint = p.style === 'faint';
        add(new G.Polyline({
          map, path, strokeOpacity: 0, zIndex: 2,
          icons: [{
            icon: faint
              ? { path: G.SymbolPath.CIRCLE, fillColor: p.color, fillOpacity: 0.8, strokeOpacity: 0, scale: 2 }
              : { path: G.SymbolPath.CIRCLE, fillColor: p.color, fillOpacity: 1, strokeColor: '#ffffff', strokeWeight: 1.5, scale: 3.2 },
            offset: '0', repeat: faint ? '9px' : '11px',
          }],
        }));
      }
    }
    marker(m, onClick) {
      const position = { lat: m.lat, lng: m.lng }, title = m.title;
      if (this.Adv) {
        const el = pinEl(m.label, m.tag);
        el.addEventListener('click', onClick);
        const hover = attachPinTip(el, m, onClick);
        const mk = new this.Adv({ map: this.map, position, content: el, title: hover ? undefined : title, zIndex: 100 + m.idx });
        this.objs.push(() => { mk.map = null; });
      } else {
        const mk = new google.maps.Marker({ map: this.map, position, title, label: { text: m.label, color: '#fff', fontWeight: '700' } });
        mk.addListener('click', onClick);
        this.objs.push(() => mk.setMap(null));
      }
    }
    draw(model) {
      this.clear();
      model.paths.forEach((p) => this.line(p));
      pinTipStops = model.stops;
      pinGroups(model.stops).forEach((m) => this.marker(m, () => model.onStop(m.idx)));
      if (model.fitKey !== this.fitKey) {
        this.fitKey = model.fitKey;
        this.fit(itineraryFitPoints(model));
      }
    }
    fit(pts) {
      if (!pts.length) return;
      if (pts.length === 1) { this.map.setCenter({ lat: pts[0][0], lng: pts[0][1] }); this.map.setZoom(15); return; }
      const b = new google.maps.LatLngBounds();
      pts.forEach(([lat, lng]) => b.extend({ lat, lng }));
      // on phones the map is drawn larger and zoomed to 0.9 (smaller labels, see style.css), so screen
      // distances are divided by that zoom to get map pixels
      const z = isPhone() ? parseFloat(getComputedStyle(this.el).zoom) || 1 : 1;
      this.map.fitBounds(b, isPhone()
        ? { top: 130 / z, left: 30 / z, right: 30 / z, bottom: sheetPad(this.el) / z }
        : 56);
    }
    focus(s) {
      const [x, y] = placeOffset(this.el);
      const scale = parseFloat(getComputedStyle(this.el).zoom) || 1;
      this.map.moveCamera({ center: { lat: s.lat, lng: s.lng }, zoom: Math.max(15, this.map.getZoom() || 0) });
      if (x || y) this.map.panBy(-x / scale, -y / scale);
    }
    showTemp(p) {
      this.temp?.();
      this.temp = null;
      if (!p) return;
      const position = { lat: p.lat, lng: p.lng };
      if (this.Adv) {
        const mk = new this.Adv({ map: this.map, position, content: h('div', { class: 'pin temp' }, '+'), title: p.name, zIndex: 999 });
        this.temp = () => { mk.map = null; };
      } else {
        const mk = new google.maps.Marker({ map: this.map, position, title: p.name });
        this.temp = () => mk.setMap(null);
      }
      this.focus(p);
    }
  }

  // ── OpenFreeMap (MapLibre GL) ──
  // Used when Google Maps can't load (the shared Demo Key's 100 map loads a day run out, or no key).
  // OpenFreeMap: free vector tiles from OpenStreetMap, no key, no request limit.
  // Labels: Korean name when the tiles have one (wards, stations, big roads), Japanese under it.
  const ML_VER = '5.24.1';
  let mlPromise = null;
  function loadMapLibre() {
    mlPromise ||= new Promise((resolve, reject) => {
      document.head.append(h('link', { rel: 'stylesheet', href: `https://cdn.jsdelivr.net/npm/maplibre-gl@${ML_VER}/dist/maplibre-gl.css` }));
      const sc = h('script', { src: `https://cdn.jsdelivr.net/npm/maplibre-gl@${ML_VER}/dist/maplibre-gl.js` });
      sc.onload = () => resolve(window.maplibregl);
      sc.onerror = () => { mlPromise = null; reject(new Error('OpenFreeMap 지도를 불러오지 못했습니다.')); };
      document.head.append(sc);
    });
    return mlPromise;
  }
  // name:jrm = Korean name added by ko-tiles.js (or the tile's own name:ko)
  const KO_LABEL = ['case', ['has', 'name:jrm'],
    ['format', ['get', 'name:jrm'], {}, '\n', {}, ['coalesce', ['get', 'name:nonlatin'], ['get', 'name']], { 'font-scale': 0.78 }],
    ['has', 'name:ko'],
    ['format', ['get', 'name:ko'], {}, '\n', {}, ['coalesce', ['get', 'name:nonlatin'], ['get', 'name']], { 'font-scale': 0.78 }],
    ['coalesce', ['get', 'name:nonlatin'], ['get', 'name']]];
  const OFM_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

  // tiles fetched as jrmko://host/path go through the worker, which adds the Korean names
  let koWorker = null, koSeq = 0, koSentNames = 0, koRefreshTimer = null;
  // Names learned after the map loaded (route cards, the translator) reach the map too: the worker gets
  // them, rewrites the tiles that hold them and names those (koStale); the map reads just those again
  // (map.refreshTiles; it used to re-read every tile in view, a visible hitch). It still waits until the
  // translation batches still coming are in and the map stops moving, at most every KO_REFRESH_GAP.
  // (a long stream of batches in a name-rich area still shows what came in after KO_REFRESH_MAX_WAIT)
  // ?korefresh=all: every tile, as before (for comparing)
  const KO_REFRESH_GAP = 5000, KO_REFRESH_MAX_WAIT = 15000, KO_REFRESH_ALL = params.get('korefresh') === 'all';
  const koStale = new Map(); // "z/x/y" → { z, x, y }
  let koLastRefresh = 0, koDirtySince = 0;
  function refreshKoTiles() {
    clearTimeout(koRefreshTimer);
    koDirtySince ||= Date.now();
    const wait = Math.max(800, KO_REFRESH_GAP - (Date.now() - koLastRefresh));
    koRefreshTimer = setTimeout(() => {
      const map = mapView?.map;
      if (!map?.getStyle) return;
      if (mapNamesPending() && Date.now() - koDirtySince < KO_REFRESH_MAX_WAIT) { refreshKoTiles(); return; }
      if (map.isMoving?.()) { map.once('moveend', refreshKoTiles); return; }
      koLastRefresh = Date.now(); koDirtySince = 0;
      const ids = [...koStale.values()];
      koStale.clear();
      for (const [id, src] of Object.entries(map.getStyle().sources || {})) {
        if (!src.tiles?.some((u) => u.startsWith('jrmko://'))) continue;
        try {
          if (!KO_REFRESH_ALL && map.refreshTiles) { if (ids.length) map.refreshTiles(id, ids); }
          else map.getSource(id)?.setTiles?.(src.tiles);
        } catch (e) { console.warn('tile refresh failed', e); }
      }
    }, wait);
  }
  function syncMapNames() {
    if (!koWorker) return;
    const n = Object.keys(learned).length;
    if (n === koSentNames) return;
    koSentNames = n;
    koWorker.postMessage({ names: learned });
  }
  // MapLibre 5.24.1 draws CJK glyphs synchronously when building a tile.
  // Keep its font choice, metrics and glyph cache, and move the rasterization to a worker.
  const backgroundGlyphManagers = new WeakSet();
  function drawMapGlyphsInWorker(map) {
    const manager = map.style?.glyphManager;
    if (!manager || typeof OffscreenCanvas === 'undefined' || !window.Worker ||
        !manager._getAndCacheGlyphsPromise || !manager._charUsesLocalIdeographFontFamily ||
        !manager._createTinySDF || !manager._drawGlyph) return;
    const workers = [];
    const count = Math.min(3, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 3)));
    try {
      for (let i = 0; i < count; i++) workers.push(new Worker(`worker/map-glyphs.mjs?v=${SELF_VERSION || 0}`, { type: 'module' }));
    } catch { if (!workers.length) return; }
    const original = manager._getAndCacheGlyphsPromise;
    const batches = new Map(), fonts = new Map();
    let batchId = 0, closed = false;
    const settle = (id, glyphs) => {
      const batch = batches.get(id);
      if (!batch) return;
      batches.delete(id);
      clearTimeout(batch.timer);
      const take = (code) => glyphs?.get(code) || null;
      for (const [code, resolve] of batch.requests) resolve(take(code));
    };
    const stop = () => {
      if (closed) return;
      closed = true;
      backgroundGlyphManagers.delete(manager);
      koWorker?.postMessage({ collectLetters: true });
      manager._getAndCacheGlyphsPromise = original;
      for (const worker of workers) worker.terminate();
      for (const id of batches.keys()) settle(id);
    };
    for (const worker of workers) {
      worker.onmessage = ({ data }) => {
        if (data.error) { stop(); return; }
        settle(data.id, new Map(data.glyphs));
      };
      worker.onerror = stop;
    }
    map.once('remove', stop);
    backgroundGlyphManagers.add(manager);
    koWorker?.postMessage({ collectLetters: false });

    function fontFor(stack) {
      if (fonts.has(stack)) return fonts.get(stack);
      const cssStack = stack === 'Open Sans Regular,Arial Unicode MS Regular' ? manager.localIdeographFontFamily : stack;
      const { ctx, size, buffer, radius, cutoff, lang } = manager._createTinySDF(cssStack);
      const font = {
        options: { fontSize: size - 4 * buffer, buffer, radius, cutoff, lang, font: ctx.font },
        queue: new Map(), inFlight: new Map(),
      };
      fonts.set(stack, font);
      return font;
    }
    function dispatch(stack, font) {
      const requests = [...font.queue];
      font.queue.clear();
      if (closed) { for (const [, resolve] of requests) resolve(null); return; }
      for (let i = 0; i < requests.length; i += 48) {
        const id = ++batchId, chunk = requests.slice(i, i + 48);
        const timer = setTimeout(stop, 6000);
        batches.set(id, { requests: chunk, timer });
        try { workers[id % workers.length].postMessage({ id, stack, options: font.options, codes: chunk.map(([code]) => code) }); }
        catch { stop(); break; }
      }
      if (closed) for (const [, resolve] of requests) resolve(null);
    }
    manager._getAndCacheGlyphsPromise = function (stack, id) {
      const fallback = () => original.call(this, stack, id);
      if (closed || this.entries[stack]?.glyphs[id] !== undefined || !this._charUsesLocalIdeographFontFamily(id)) return fallback();
      let font;
      try { font = fontFor(stack); } catch { stop(); return fallback(); }
      if (font.inFlight.has(id)) return font.inFlight.get(id);
      const job = new Promise((resolve) => {
        if (!font.queue.size) queueMicrotask(() => dispatch(stack, font));
        font.queue.set(id, resolve);
      }).then((raster) => {
        if (!raster) return fallback();
        const entry = this.entries[stack] ??= { glyphs: {}, ranges: {}, requests: {} };
        // Let MapLibre turn the raster into its own AlphaImage and apply its baseline adjustments.
        const prepared = { draw: () => raster };
        const glyph = entry.glyphs[id] ??= this._drawGlyph({ tinySDF: prepared, ideographTinySDF: prepared }, stack, id);
        return { stack, id, glyph };
      }).finally(() => font.inFlight.delete(id));
      font.inFlight.set(id, job);
      return job;
    };
  }

  // Letters drawn ahead. MapLibre draws each new CJK letter of a label on the page (TinySDF: the font
  // drawn to a canvas, read back, its distance field worked out: about 1 ms a letter) the first time a
  // tile's labels need it, and a zoom into a town with a thousand shop names stalls on that (新宿 z13 →
  // 17: 1,700 letters). The tile worker sends the letters of each z14 tile's labels; while the page is
  // idle they are drawn a few at a time into the map's own letter cache, so the zoom then finds them
  // there. (MapLibre's glyph manager is not public API: if it is not there, nothing is done. The shop
  // and road labels are in Noto Sans Regular; the station names, drawn by the app, are few.)
  // ?letters=0 turns it off (for comparing).
  const lettersQueue = [];
  let lettersBusy = false;
  const LETTERS_OFF = params.get('letters') === '0';
  const idleCall = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 6 }), 120));
  function lettersAhead(text) {
    if (LETTERS_OFF || backgroundGlyphManagers.has(mapView?.map?.style?.glyphManager)) return;
    for (const ch of text) lettersQueue.push(ch.codePointAt(0));
    if (!lettersBusy) { lettersBusy = true; idleCall(drawLetters); }
  }
  function drawLetters(dl) {
    const gm = mapView?.map?.style?.glyphManager;
    if (!gm?.getGlyphs || !lettersQueue.length) { lettersBusy = false; return; }
    // (not while the map moves: the frames then are the map's)
    if (!mapView.map.isMoving()) {
      while (lettersQueue.length && dl.timeRemaining() > 3) {
        try { gm.getGlyphs({ 'Noto Sans Regular': lettersQueue.splice(0, 2) }); } catch (e) { lettersQueue.length = 0; }
      }
    }
    if (lettersQueue.length) idleCall(drawLetters); else lettersBusy = false;
  }
  const koWait = new Map();
  const tileNames = new Map();
  function visibleMapNames(map, sourceId) {
    if (!tileNames.size || translatorOff) return;
    const manager = map.style?.tileManagers?.[sourceId];
    if (!manager?.getRenderableIds || !manager.getTileByID) return;
    for (const id of manager.getRenderableIds()) {
      const coord = manager.getTileByID(id)?.tileID.canonical;
      if (!coord) continue;
      const key = `${coord.z}/${coord.x}/${coord.y}`;
      if (!tileNames.has(key)) continue;
      queueMapNames(tileNames.get(key));
      tileNames.delete(key);
    }
  }
  function koTiles(ml) {
    if (koWorker) return true;
    try {
      koWorker = new Worker(`ko-tiles.js?v=${SELF_VERSION || 0}`);
    } catch (e) { console.warn('Korean tile worker unavailable', e); return false; }
    koWorker.onmessage = ({ data }) => {
      if (data.missing) {
        if (translatorOff) return;
        const key = /\/(\d+\/\d+\/\d+)\.pbf/.exec(data.url)?.[1];
        if (!key || !mapView?.map?.style?.tileManagers) queueMapNames(data.missing);
        else {
          // A prefetched tile must not consume shared translation quota.
          tileNames.set(key, data.missing);
          if (tileNames.size > 256) tileNames.delete(tileNames.keys().next().value);
        }
        return;
      }
      if (data.letters) { lettersAhead(data.letters); return; }
      if (data.refresh) {
        for (const u of data.refresh) { const m = /\/(\d+)\/(\d+)\/(\d+)\.pbf/.exec(u); if (m) koStale.set(`${m[1]}/${m[2]}/${m[3]}`, { z: +m[1], x: +m[2], y: +m[3] }); }
        refreshKoTiles();
        return;
      }
      const w = koWait.get(data.id);
      if (!w) return;
      koWait.delete(data.id);
      if (data.error) w.reject(new Error(data.error)); else w.resolve({ data: data.data });
    };
    koWorker.postMessage({ names: learned });
    koSentNames = Object.keys(learned).length;
    ml.addProtocol('jrmko', (params, abort) => new Promise((resolve, reject) => {
      const id = ++koSeq;
      koWait.set(id, { resolve, reject });
      abort?.signal?.addEventListener('abort', () => { koWait.delete(id); reject(new Error('aborted')); });
      koWorker.postMessage({ id, url: params.url.replace(/^jrmko:\/\//, 'https://') });
    }));
    return true;
  }
  // Liberty recoloured after Google Maps: pale ground, green parks, light-blue water, white streets,
  // yellow motorways, flat grey buildings, fewer icons. Bus stops (blue squares everywhere) are hidden.
  function googleLook(style) {
    const set = (l, k, v) => { (l.paint ||= {})[k] = v; };
    const hide = (l) => { (l.layout ||= {}).visibility = 'none'; };
    for (const l of style.layers) {
      const id = l.id;
      if (id === 'background') set(l, 'background-color', '#f3f2ef');
      else if (id === 'park' || /landcover_(grass|wood)/.test(id)) { set(l, 'fill-color', '#cdebc6'); set(l, 'fill-opacity', 1); }
      else if (id === 'park_outline') hide(l);
      else if (id === 'landuse_residential') hide(l);
      else if (id === 'landuse_hospital') set(l, 'fill-color', '#f6e3e3');
      else if (id === 'landuse_school') set(l, 'fill-color', '#ece9e2');
      else if (id === 'water') set(l, 'fill-color', '#a6d3f7');
      else if (/^waterway_(river|other|tunnel)$/.test(id)) set(l, 'line-color', '#a6d3f7');
      // flat buildings without an outline colour (one GPU pass fewer); the fill alone reads as the block
      // (still from z13: Liberty draws the buildings over the streets, and without them the z13 view shows
      // the whole mesh of lanes; moving them to z14 measured no smoother either)
      else if (id === 'building') { set(l, 'fill-color', '#e6e4e0'); delete l.paint['fill-outline-color']; delete l.maxzoom; }
      else if (id === 'building-3d') hide(l);
      else if (l.type === 'line' && /motorway/.test(id)) set(l, 'line-color', /casing/.test(id) ? '#e2b35c' : '#fbd27f');
      else if (l.type === 'line' && /trunk_primary/.test(id)) set(l, 'line-color', /casing/.test(id) ? '#e6d29a' : '#fff1c2');
      else if (l.type === 'line' && /casing/.test(id)) set(l, 'line-color', '#dcd9d4');
      else if (l.type === 'line' && /(secondary_tertiary|_link|minor|street|service_track)$/.test(id)) set(l, 'line-color', '#ffffff');
      else if (l.type === 'line' && /rail$/.test(id)) set(l, 'line-color', '#c4c4c4');
      else if (id === 'poi_transit') hide(l);
      // the lanes: drawn 0 wide until z13.5 (Liberty), so not made until then; their grey edges from z13
      else if (id === 'road_minor') l.minzoom = 13.5;
      else if (id === 'road_minor_casing') l.minzoom = 13;
      // places of interest like Google: the important ones (low rank) first, ordinary shops when zoomed in
      else if (id === 'poi_r1') l.minzoom = 14.5;
      else if (id === 'poi_r7') l.minzoom = 15.5;
      else if (id === 'poi_r20') l.minzoom = 17;
      if (l.type === 'symbol' && l.paint?.['text-color'] && /^(label_|highway-name)/.test(id)) set(l, 'text-color', '#4f5357');
      // place names coloured by kind, as Google does: food orange, shops blue, nature green, sights teal
      // bus stops, stations and entrances are not places to show (stations have their own layer)
      if (/^poi_r/.test(id)) l.filter = ['all', l.filter, ['!', ['match', ['get', 'class'], ['bus', 'railway', 'entrance'], true, false]]];
      // block names (浅草四丁目 …) fill the map at street zoom and push out sights and shops: Google
      // shows them only close in
      // (z16, not 15.8: the map makes a layer's labels at the whole zoom below its start, so 15.8 made
      // them at z15 with the shop labels)
      if (id === 'label_other') { l.minzoom = Math.max(l.minzoom || 0, 16); set(l, 'text-color', '#8a8d91'); }
      if (id === 'highway-name-path') l.minzoom = 16;
      if (/^poi_r/.test(id)) {
        set(l, 'text-color', ['match', ['get', 'class'],
          ['restaurant', 'fast_food', 'cafe', 'bar', 'beer', 'ice_cream', 'bakery', 'food'], '#c2581d',
          ['shop', 'grocery', 'clothing_store', 'department_store', 'convenience', 'mall', 'books', 'gift', 'jewelry', 'shoes', 'music', 'alcohol_shop'], '#3c64c2',
          ['park', 'garden', 'campsite', 'zoo', 'golf', 'pitch'], '#2f7d3a',
          ['attraction', 'museum', 'art_gallery', 'castle', 'monument', 'theatre', 'cinema', 'place_of_worship', 'religion', 'aquarium', 'stadium'], '#1f7a87',
          ['lodging', 'hotel'], '#b8406e',
          ['hospital', 'doctors', 'dentist', 'pharmacy'], '#b3362c',
          '#6b6f73']);
        set(l, 'text-halo-color', '#ffffff'); set(l, 'text-halo-width', 1.4);
      }
    }
    // Road number shields: the big roads' only until z14 (Liberty shows every numbered road from z8: a
    // dozen prefectural road numbers in a z12 view of Tokyo), the rest from z14
    for (const sh of style.layers.filter((l) => /^highway-shield/.test(l.id) || l.id === 'road_shield_us')) {
      const big = ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], true, false];
      const minor = { ...sh, id: `${sh.id}-minor`, minzoom: Math.max(sh.minzoom || 0, 14), filter: ['all', sh.filter, ['!', big]] };
      sh.filter = ['all', sh.filter, big];
      style.layers.splice(style.layers.indexOf(sh) + 1, 0, minor);
    }
    // The tiles' rank puts stations and bus stops first, so poi_r1 (rank 1–6) is nearly all transit
    // and sights / restaurants sit at rank 20+. Pick by kind instead: sights and parks from z14, food,
    // shops and hotels from z16, everything else from z17 (rank still orders them within a kind).
    // (Splitting the shops by the tile's rank, to make fewer of their letters at once, emptied the map:
    // rank is counted over the whole z14 tile, so a z16 view of 新宿 kept 3 of its 40 shop names. The
    // letters are drawn ahead while the page is idle instead: lettersAhead.)
    const tpl = style.layers.find((l) => l.id === 'poi_r1');
    if (tpl) {
      const i = style.layers.indexOf(tpl);
      const kinds = (list) => ['match', ['get', 'class'], list, true, false];
      const MAJOR = ['attraction', 'museum', 'art_gallery', 'castle', 'monument', 'place_of_worship', 'religion', 'theatre', 'zoo', 'aquarium', 'stadium', 'park', 'garden', 'department_store', 'mall'];
      const DAILY = ['restaurant', 'fast_food', 'cafe', 'bar', 'beer', 'ice_cream', 'bakery', 'food', 'shop', 'grocery', 'clothing_store', 'convenience', 'books', 'gift', 'lodging', 'hotel', 'cinema'];
      const skip = ['bus', 'railway', 'entrance'];
      const layout = { ...tpl.layout, visibility: 'visible', 'symbol-sort-key': ['get', 'rank'], 'text-font': ['Noto Sans Regular'] };
      const mk = (id, minzoom, filter) => ({ ...tpl, id, minzoom, layout,
        filter: ['all', ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false], filter] });
      for (const l of style.layers) if (/^poi_r/.test(l.id)) hide(l);
      style.layers.splice(i, 0,
        mk('jrm-poi-major', 14, kinds(MAJOR)),
        mk('jrm-poi-daily', 16, kinds(DAILY)),
        mk('jrm-poi-other', 17, ['!', kinds([...MAJOR, ...DAILY, ...skip])]));
    }
    style.layers = style.layers.filter((l) => l.layout?.visibility !== 'none');
    // Liberty puts flat buildings above viaducts. Keep tunnels underneath
    // buildings, but draw surface streets and elevated roads over them.
    const building = style.layers.findIndex((l) => l.id === 'building');
    const road = style.layers.findIndex((l) => /^(road|bridge)_/.test(l.id) && l.type !== 'symbol');
    if (road >= 0 && building > road) {
      const [layer] = style.layers.splice(building, 1);
      style.layers.splice(road, 0, layer);
    }
    return style;
  }

  // Operator logo SVG → map image at a fixed height. The files come with every kind of size
  // (viewBox only, odd width/height), so the <svg> gets an explicit size from its viewBox first.
  async function svgImage(url, H = 56) {
    const text = await (await fetch(url)).text();
    const tag = /<svg\b[^>]*>/.exec(text)?.[0];
    if (!tag) throw new Error('no svg');
    const vb = /viewBox="([^"]+)"/.exec(tag)?.[1]?.trim().split(/[\s,]+/).map(Number);
    const wa = parseFloat(/\bwidth="([\d.]+)/.exec(tag)?.[1]), ha = parseFloat(/\bheight="([\d.]+)/.exec(tag)?.[1]);
    const ratio = vb?.length === 4 && vb[3] ? vb[2] / vb[3] : wa && ha ? wa / ha : 1;
    const W = Math.max(1, Math.round(H * Math.min(ratio, 4))); // a long wordmark fits (letterboxed) in 4:1
    const fixed = tag.replace(/\s(width|height)="[^"]*"/g, '').replace(/^<svg/, `<svg width="${W}" height="${H}"${vb ? '' : ` viewBox="0 0 ${wa || W} ${ha || H}"`}`);
    const blob = new Blob([text.replace(tag, fixed)], { type: 'image/svg+xml' });
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    await img.decode();
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    c.getContext('2d').drawImage(img, 0, 0, W, H);
    URL.revokeObjectURL(img.src);
    return c.getContext('2d').getImageData(0, 0, W, H);
  }
  // a company without a mark (or whose file fails): its short name on a white rounded badge
  function fallbackOperatorImage(op) {
    const canvas = document.createElement('canvas'), g = canvas.getContext('2d'), height = 48;
    g.font = 'bold 24px sans-serif';
    const width = Math.min(190, Math.max(48, Math.ceil(g.measureText(op.short).width) + 18));
    canvas.width = width; canvas.height = height;
    g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect(1, 1, width - 2, height - 2, 7); g.fill();
    g.strokeStyle = '#69717a'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#27313d'; g.font = 'bold 24px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(op.short, width / 2, height / 2, width - 12);
    return g.getImageData(0, 0, width, height);
  }
  // Operator marks as map images ("op-<id>"), all at once from one packed image like a map style's
  // sprite (icons/operators/sprite.png + .json, built by tools/build-operator-sprite.mjs; 36 px high,
  // ~430 KB instead of ~190 SVG files and 4.7 MB). Registered before the station source is made, so the
  // source is never laid out again. A mark missing from the sprite: fetched and drawn on its own.
  const SPRITE_H = 36, MARK_CSS_H = 13.8;
  function operatorSprite() {
    return Promise.all([
        fetch(`icons/operators/sprite.json?v=${SELF_VERSION || 0}`).then((r) => r.json()),
        fetch(`icons/operators/sprite.png?v=${SELF_VERSION || 0}`).then((r) => r.blob()),
    ]).catch((e) => { console.warn('operator sprite', e); return null; });
  }
  // Decode after WebGL initialization so the first canvas readback cannot
  // block the map's network requests while the graphics process starts.
  async function operatorSheet(sprite) {
    let sheet = null, index = {};
    const files = await sprite;
    if (!files) return { sheet, index };
    try {
      const [json, blob] = files;
      const bmp = await createImageBitmap(blob);
      const c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height;
      sheet = c.getContext('2d', { willReadFrequently: true });
      sheet.drawImage(bmp, 0, 0);
      bmp.close?.();
      index = json;
    } catch (e) { console.warn('operator sprite', e); }
    return { sheet, index };
  }
  async function addOperatorLogos(map, ops, sprite) {
    if (!map.hasImage('op-none')) map.addImage('op-none', { width: 1, height: 1, data: new Uint8Array(4) });
    const { sheet, index } = await operatorSheet(sprite);
    await Promise.all(ops.map(async (op) => {
      const id = `op-${op.id}`;
      if (map.hasImage(id)) return;
      const r = sheet && index[op.id];
      try {
        if (r) map.addImage(id, sheet.getImageData(r.x, r.y, r.width, r.height), { pixelRatio: SPRITE_H / MARK_CSS_H });
        else if (op.logo) map.addImage(id, await svgImage(op.logo, 72), { pixelRatio: 72 / MARK_CSS_H });
        else map.addImage(id, fallbackOperatorImage(op), { pixelRatio: 3.4 });
      } catch (e) {
        try { map.addImage(id, fallbackOperatorImage(op), { pixelRatio: 3.4 }); } catch { console.warn('operator mark', op.id, e); }
      }
    }));
  }

  // a Google-style station mark: small rounded grey square with a white train
  function stationIcon() {
    const S = 36, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.beginPath(); g.roundRect(1, 1, S - 2, S - 2, 8); g.fill();
    g.fillStyle = '#5f6b7a';
    g.beginPath(); g.roundRect(4, 4, S - 8, S - 8, 6); g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath(); g.roundRect(11, 8, 14, 15, 3); g.fill();              // car body
    g.fillStyle = '#5f6b7a';
    g.fillRect(13, 11, 10, 5);                                            // window
    g.beginPath(); g.arc(14.5, 19.5, 1.4, 0, 7); g.arc(21.5, 19.5, 1.4, 0, 7); g.fill(); // lights
    g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.lineCap = 'round';
    g.beginPath(); g.moveTo(13, 28); g.lineTo(15, 24); g.moveTo(23, 28); g.lineTo(21, 24); g.stroke(); // legs
    return g.getImageData(0, 0, S, S);
  }

  // OpenFreeMap's style with its vector source pointed at jrmko:// and Korean label fields
  // The station tiles' index (tools/build-station-tiles.mjs) and their jrmst:// protocol: a tile not in the
  // index (sea, mountains: no station) is answered empty at once instead of a 404 for every such tile.
  // null when the tiles are missing (the map then builds the station source from the JSON).
  let stationTilesJob = null;
  function loadStationTiles(ml) {
    stationTilesJob ||= (async () => {
      try {
        const base = 'data/station-tiles/';
        const j = await (await fetch(`${base}index.json?v=${SELF_VERSION || 0}`)).json();
        const keys = new Set(j.keys);
        ml.addProtocol('jrmst', async (p) => {
          const path = p.url.replace(/^jrmst:\/\//, '');
          const key = path.slice(base.length).replace(/\.pbf$/, '');
          if (!keys.has(key)) return { data: new ArrayBuffer(0) };
          const res = await fetch(`${path}?v=${SELF_VERSION || 0}`);
          if (!res.ok) throw new Error(`station tile ${res.status}`);
          return { data: await res.arrayBuffer() };
        });
        return { base, zoom: j.zoom, maxOps: j.maxOps, ops: j.ops };
      } catch (e) { console.warn('station tiles unavailable, using the station JSON', e); return null; }
    })();
    return stationTilesJob;
  }
  function requestMapTiles(template, keys) {
    if (!keys.length || !koWorker || !template?.startsWith('jrmko://')) return;
    const urls = keys.slice(0, PREFETCH_MAX).map((k) => {
      const [tz, tx, ty] = k.split('/');
      return template.replace('{z}', tz).replace('{x}', tx).replace('{y}', ty).replace(/^jrmko:\/\//, 'https://');
    });
    koWorker.postMessage({ prefetch: urls });
  }
  // Estimate the same unrotated fit used by fit(), before WebGL starts. The
  // actual camera remains MapLibre's decision. Only warm the central tiles.
  function warmInitialTiles(ml, style, el, model) {
    const template = Object.values(style.sources || {}).find((s) => s.type === 'vector')?.tiles?.[0];
    if (!template?.startsWith('jrmko://') || !model || !el.clientWidth || !el.clientHeight) return;
    const pts = itineraryFitPoints(model);
    let w = Infinity, n = Infinity, e = -Infinity, s = -Infinity;
    for (const [lat, lng] of pts.length ? pts : [[35.68, 139.76]]) {
      const { x, y } = ml.MercatorCoordinate.fromLngLat([lng, lat]);
      w = Math.min(w, x); e = Math.max(e, x);
      n = Math.min(n, y); s = Math.max(s, y);
    }
    const phone = isPhone(), width = el.clientWidth, height = el.clientHeight;
    const top = phone ? 130 : 56, bottom = phone ? sheetPad(el) : 56;
    const scale = Math.min((width - (phone ? 60 : 112)) / (e - w), (height - top - bottom) / (s - n));
    const zoom = !pts.length ? 12 : pts.length === 1 ? 15 : Math.min(16, Math.log2(scale / 512));
    if (!(zoom >= 12)) return;
    const z = Math.min(14, Math.floor(zoom)), units = 2 ** z, tile = 512 * 2 ** (zoom - z);
    const cx = (w + e) * units / 2, cy = (n + s) * units / 2 + (pts.length > 1 ? (bottom - top) / (2 * tile) : 0);
    const keys = [];
    for (let x = Math.floor(cx - width / (2 * tile)); x <= cx + width / (2 * tile); x++) {
      for (let y = Math.floor(cy - height / (2 * tile)); y <= cy + height / (2 * tile); y++) keys.push(`${z}/${x}/${y}`);
    }
    requestMapTiles(template, keys);
  }
  // Tiles ahead of the map: after a move, the tiles a second move of the same length and direction would
  // bring in are fetched into the tile worker's cache (raw bytes only, at most PREFETCH_MAX a move), so
  // carrying on that way does not wait for the network. Not on small nudges, not below z12.
  const PREFETCH_MAX = 6;
  // MapLibre 5.24.1 keeps decoded vector tiles in a bounded LRU. Use the
  // same load/unload path for nearby tiles. No speculative tile is ever
  // attached to the visible set or counted towards the map's load event.
  function prepareNeighbours(map, srcId) {
    const manager = map.style?.tileManagers?.[srcId];
    const source = map.getSource(srcId), cache = manager?._outOfViewCache;
    if (!cache?.has || !cache.add || !manager.getIds || !manager.getTile || !manager.getTileByID || !source?.loadTile || !source.unloadTile) return null;
    const pending = new Set();
    let stopped = false;
    map.once('remove', () => { stopped = true; });
    return (keys) => {
      if (stopped || !keys.length || map.isMoving() || !manager.getIds().length) return;
      const zoom = Math.floor(map.getZoom());
      const sample = manager.getIds().map((key) => manager.getTileByID(key))
        .find((t) => t?.tileID.overscaledZ === zoom && !t.tileID.wrap);
      if (!sample) return;
      const active = (id) => manager.getTile(id) || cache.has(id);
      for (const key of keys) {
        if (pending.size >= PREFETCH_MAX) break;
        const [z, x, y] = key.split('/').map(Number);
        if (z !== sample.tileID.canonical.z || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) continue;
        const id = new sample.tileID.constructor(zoom, 0, z, x, y);
        if (active(id) || pending.has(id.key)) continue;
        const tile = new sample.constructor(id, source.tileSize * id.overscaleFactor());
        pending.add(id.key);
        source.loadTile(tile).then(() => {
          if (stopped || !tile.hasData() || active(id) || manager !== map.style?.tileManagers?.[srcId]) {
            return source.unloadTile(tile);
          }
          tile.timeAdded = performance.now();
          cache.add(id, tile, tile.getExpiryTimeout());
        }, () => source.unloadTile(tile)).catch(() => {}).finally(() => pending.delete(id.key));
      }
    };
  }
  function prefetchAhead(map, srcId, template) {
    if (!template || !koWorker) return;
    const tileOf = (lng, lat, z) => {
      const n = 2 ** z, r = (lat * Math.PI) / 180;
      return [Math.floor(((lng + 180) / 360) * n), Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)];
    };
    const tilesIn = ({ w, s, e, n }, z) => {
      const [x0, y0] = tileOf(w, n, z), [x1, y1] = tileOf(e, s, z);
      const out = [];
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(`${z}/${x}/${y}`);
      return out;
    };
    const request = (keys) => requestMapTiles(template, keys);
    // Start visible requests before MapLibre's first layout. The tile worker
    // shares in-flight downloads with the renderer.
    const visible = () => {
      const b = map.getBounds(), z = Math.min(14, Math.floor(map.getZoom()));
      return tilesIn({ w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() }, z);
    };
    if (map.getZoom() >= 12) request(visible());
    const connection = navigator.connection;
    if (connection?.saveData || /2g/.test(connection?.effectiveType)) return;
    const prepare = prepareNeighbours(map, srcId);
    // Rank the four edges by screen distance, including each tile along
    // the edge. Do not fetch diagonal corners on a straight pan.
    function nearby() {
      const z = Math.min(14, Math.floor(map.getZoom()));
      if (z < 12) return [];
      const b = map.getBounds(), n = 2 ** z;
      const nw = window.maplibregl.MercatorCoordinate.fromLngLat(b.getNorthWest());
      const se = window.maplibregl.MercatorCoordinate.fromLngLat(b.getSouthEast());
      const l = nw.x * n, r = se.x * n, t = nw.y * n, d = se.y * n;
      const [x0,x1,y0,y1] = [l,r,t,d].map(Math.floor);
      const edges = [
        [l-x0, x0-1, null], [x1+1-r, x1+1, null],
        [t-y0, null, y0-1], [y1+1-d, null, y1+1],
      ];
      const keys = [], extra = [];
      for (const [gap, x, y] of edges.sort((a,b) => a[0]-b[0])) {
        if (gap * 512 * 2 ** (map.getZoom()-z) > 800) break;
        const edge = [];
        for (let i = x ?? x0; i <= (x ?? x1); i++) for (let j = y ?? y0; j <= (y ?? y1); j++) {
          edge.push([z, i, j].join('/'));
        }
        // Cover each direction before filling the rest of a long edge.
        const distance = gap * 512 * 2 ** (map.getZoom() - z);
        if (distance <= 200) keys.push(...edge);
        else {
          keys.push(edge.shift());
          extra.push(...edge);
        }
      }
      return keys.concat(extra).slice(0, Math.min(PREFETCH_MAX, Math.max(4, keys.length)));
    }
    const first = nearby();
    request(first);
    // Give visible requests a head start. The first pan can reuse geometry
    // while the remaining labels are being placed.
    if (first.length && prepare) {
      const ready = (event) => {
        if (event.sourceId !== srcId || !event.tile) return;
        map.off('sourcedataloading', ready);
        const timer = setTimeout(() => prepare(nearby()), 250);
        map.once('remove', () => clearTimeout(timer));
      };
      map.on('sourcedataloading', ready);
    }
    let lastArea = '', panTimer;
    const firstArea = Math.floor(map.getZoom()) + ':' + first.join(',');
    map.once('remove', () => clearTimeout(panTimer));
    map.on('idle', () => {
      const near = nearby();
      const area = Math.floor(map.getZoom()) + ':' + near.join(',');
      if (lastArea === area) return;
      lastArea = area;
      // Do not start another batch between consecutive short drags.
      if (!prepare) { request(near); return; }
      clearTimeout(panTimer);
      if (area === firstArea) { prepare(near); return; }
      panTimer = setTimeout(() => { if (!map.isMoving()) prepare(near); }, 200);
    });
    let prev = map.getCenter();
    map.on('moveend', () => {
      const cur = map.getCenter(), z = Math.min(14, Math.floor(map.getZoom()));
      const p0 = map.project(prev), p1 = map.project(cur);
      const dLng = cur.lng - prev.lng, dLat = cur.lat - prev.lat;
      prev = cur;
      if (z < 12 || Math.hypot(p1.x - p0.x, p1.y - p0.y) < 120) return;
      const b = map.getBounds();
      const now = { w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() };
      const ahead = { w: now.w + dLng, s: now.s + dLat, e: now.e + dLng, n: now.n + dLat };
      const seen = new Set(tilesIn(now, z));
      request(tilesIn(ahead, z).filter((k) => !seen.has(k)));
    });
  }
  async function koStyle(library) {
    const style = googleLook(await (await fetch(OFM_STYLE)).json());
    // Use the style's own versioned URLs, matching the renderer's CORS requests.
    const preload = (href) => document.head.append(h('link', { rel: 'preload', as: 'fetch', crossOrigin: 'anonymous', href }));
    if (typeof style.sprite === 'string') {
      const base = style.sprite + (window.devicePixelRatio > 1 ? '@2x' : '');
      preload(base + '.json');
      preload(base + '.png');
    }
    if (typeof style.glyphs === 'string' && !navigator.connection?.saveData) {
      for (const weight of ['Regular', 'Bold', 'Italic']) {
        preload(style.glyphs.replace('{fontstack}', 'Noto Sans ' + weight).replace('{range}', '0-255'));
      }
      for (const range of ['8192-8447', '8448-8703', '9472-9727']) {
        preload(style.glyphs.replace('{fontstack}', 'Noto Sans Regular').replace('{range}', range));
      }
    }
    for (const l of style.layers) {
      if (l.type === 'symbol' && l.layout?.['text-field'] && !/shield|one_way|housenumber/.test(l.id)) l.layout['text-field'] = KO_LABEL;
    }
    const [id, src] = Object.entries(style.sources).find(([, v]) => v.type === 'vector') || [];
    if (!src?.url) return style;
    const tj = await (await fetch(src.url)).json();
    if (!koTiles(await library)) return style;
    style.sources[id] = {
      type: 'vector', tiles: tj.tiles.map((u) => u.replace(/^https?:\/\//, 'jrmko://')),
      minzoom: tj.minzoom ?? 0, maxzoom: tj.maxzoom ?? 14, attribution: tj.attribution || src.attribution,
    };
    return style;
  }

  // the area the station data covers: 0.1° cells holding a station, and their neighbours
  function stationCover(sd) {
    const C = 0.1, cells = new Set();
    for (const st of sd.stations) {
      const y = Math.floor(st[3] / C), x = Math.floor(st[4] / C);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) cells.add(`${y + a},${x + b}`);
    }
    const polys = [...cells].map((k) => {
      const [y, x] = k.split(',').map(Number), s = y * C, w = x * C, n = s + C, e = w + C;
      return [[[w, s], [e, s], [e, n], [w, n], [w, s]]];
    });
    return { type: 'MultiPolygon', coordinates: polys };
  }

  // Sample the whole track before tiling so spacing never restarts at tile edges.
  function railArrows(map, paths, bounds = map.getBounds()) {
    const features = [];
    const result = { type: 'FeatureCollection', features };
    if (map.getZoom() < 14) return result;
    const scale = 512 * 2 ** map.getZoom();
    const project = ([lat, lng]) => {
      const p = window.maplibregl.MercatorCoordinate.fromLngLat([lng, lat]);
      return { x: p.x * scale, y: p.y * scale };
    };
    const nw = project([bounds.getNorth(), bounds.getWest()]);
    const se = project([bounds.getSouth(), bounds.getEast()]);
    const spacing = 84, grid = new Map();
    const cell = (x, y) => `${x},${y}`;
    const tracks = paths.filter((p) => p.rail && p.style === 'solid' && p.coords.length > 1)
      .map((path) => {
        const points = path.coords.map(project);
        let length = 0;
        const segments = [];
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1], b = points[i];
          const dx = b.x - a.x, dy = b.y - a.y, size = Math.hypot(dx, dy);
          if (!size) continue;
          const start = length;
          length += size;
          if (Math.max(a.x, b.x) < nw.x - spacing || Math.min(a.x, b.x) > se.x + spacing ||
              Math.max(a.y, b.y) < nw.y - spacing || Math.min(a.y, b.y) > se.y + spacing) continue;
          const seg = { a, start, size, ux: dx / size, uy: dy / size, path };
          segments.push(seg);
          // Index only the visible stretches, including the return trip.
          const count = Math.ceil(size / spacing);
          for (let j = 0; j <= count; j++) {
            const x = a.x + dx * j / count, y = a.y + dy * j / count;
            if (x < nw.x - spacing || x > se.x + spacing || y < nw.y - spacing || y > se.y + spacing) continue;
            const key = cell(Math.floor(x / spacing), Math.floor(y / spacing));
            if (!grid.has(key)) grid.set(key, new Set());
            grid.get(key).add(seg);
          }
        }
        return { segments, length };
      });
    // The longest traversal owns the positions on a shared stretch. A reverse
    // traversal changes every other heading without adding a second row.
    const drawn = new Set();
    // Reversing a curve changes floating-point summation order. Keep ties stable.
    for (const { segments, length } of tracks.sort((a, b) => Math.round(b.length) - Math.round(a.length))) {
      const first = Math.min(spacing / 2, length / 2);
      for (const seg of segments) {
        const { a, start, size, ux, uy, path } = seg;
        for (let i = Math.ceil((start - first) / spacing); first + i * spacing < start + size; i++) {
          const distance = first + i * spacing;
          if (distance < 6 || distance > length - 6) continue;
          const x = a.x + ux * (distance - start), y = a.y + uy * (distance - start);
          if (x < nw.x - 20 || x > se.x + 20 || y < nw.y - 20 || y > se.y + 20) continue;
          const cx = Math.floor(x / spacing), cy = Math.floor(y / spacing);
          let reverse = null, covered = false;
          for (let col = cx - 1; col <= cx + 1; col++) for (let row = cy - 1; row <= cy + 1; row++) {
            for (const other of grid.get(cell(col, row)) || []) {
              if (other === seg) continue;
              const dot = ux * other.ux + uy * other.uy;
              if (Math.abs(dot) < 0.94) continue;
              const dx = x - other.a.x, dy = y - other.a.y;
              const along = Math.max(0, Math.min(other.size, dx * other.ux + dy * other.uy));
              if (Math.hypot(dx - along * other.ux, dy - along * other.uy) > 4) continue;
              if (drawn.has(other.path) || (other.path === path && other.start + along < distance - 8)) covered = true;
              if (dot < 0) reverse = other.path;
            }
          }
          if (covered) continue;
          const backward = reverse && i % 2 === 1;
          const pos = new window.maplibregl.MercatorCoordinate(x / scale, y / scale).toLngLat();
          features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [pos.lng, pos.lat] },
            properties: { angle: Math.atan2(uy, ux) * 180 / Math.PI + (backward ? 180 : 0),
              ride: (backward ? reverse : path).ride || '', dark: inkFor(path.color) !== '#fff' } });
        }
      }
      if (segments.length) drawn.add(segments[0].path);
    }
    return result;
  }

  // Fetch map assets alongside the shared itinerary. Only draw the resolved day.
  let mapStartup;
  function prepareMap() {
    const library = loadMapLibre().then((ml) => {
      // Share spare cores between vector tile layout and the glyph workers.
      const cores = navigator.hardwareConcurrency || 2;
      const count = Math.min(3, Math.floor(cores / 3));
      if (count > ml.getWorkerCount()) ml.setWorkerCount(count);
      ml.prewarm?.();
      return ml;
    });
    const style = params.get('ko') === 'off' ? OFM_STYLE : koStyle(library).catch((e) => {
      console.warn('Korean labels unavailable, plain OpenFreeMap', e);
      return OFM_STYLE;
    });
    const ready = Promise.all([library, style]);
    ready.catch(() => {}); // init handles failure even if the live link is still loading
    return { ready, stations: loadStations(), tiles: library.then(loadStationTiles, () => null), sprite: operatorSprite() };
  }

  class MapLibreView {
    constructor(el) { this.el = el; this.markers = []; this.fitKey = ''; this.model = null; }
    async init() {
      const { ready, stations, tiles: stationTiles, sprite } = mapStartup || prepareMap();
      mapStartup = null;
      const [ml, style] = await ready;
      this.el.replaceChildren();
      this.el.classList.add('ml');
      if (!params.has('noprefetch') && !navigator.connection?.saveData) warmInitialTiles(ml, style, this.el, this.model);
      this.map = new ml.Map({
        container: this.el, style, fadeDuration: 0,
        center: [139.76, 35.68], zoom: 12, attributionControl: { compact: true },
        // Keep the GPU canvas size stable while the map and mobile sheet animate together.
        pixelRatio: isPhone() ? Math.min(window.devicePixelRatio || 1, 2) : undefined,
        // Korean / Japanese glyphs drawn by the browser (MapLibre's default): labels appear at once. From the
        // font server instead (v132) there were no main-thread hitches, but every new area waited for
        // ~190 KB glyph ranges before its labels showed, and the user found the slow drawing worse.
        // ?glyphs=server: the font server, to compare.
        localIdeographFontFamily: params.get('glyphs') === 'server' ? false : 'sans-serif',
        // keep more decoded tiles, so panning back does not read and lay them out again
        maxTileCacheSize: 200,
      });
      if (params.get('glyphs') !== 'server') drawMapGlyphsInWorker(this.map);
      if (!isPhone()) this.map.addControl(new ml.NavigationControl({ showCompass: false }), 'bottom-right');
      this.map.on('dragstart', lowerSheetOnMap);
      this.map.on('zoomstart', (e) => { if (e.originalEvent) lowerSheetOnMap(); });
      this.map.on('click', (e) => {
        lowerSheetOnMap();
        if (!highlightRide) return;
        // a click on no station: the day's whole route again (one leg was picked on the route card)
        const stationLayers = ['jrm-station-major', 'jrm-station-label'].filter((id) => this.map.getLayer(id));
        if (!stationLayers.length || !this.map.queryRenderedFeatures(e.point, { layers: stationLayers }).length) clearHighlight();
      });
      if (params.has('debug')) {
        window.__jrmMap = this.map; // for checking the map from the console
        // (and for the tests: the map's names still unread, and names to give it as if translated)
        // (and for tools/build-line-colours.mjs: each line's colour as the map and cards draw it)
        window.__jrmLines = async () => {
          await loadStations(); await loadLineShapes();
          return stationsData.lines.map((L, i) => lineColor(i, stationsData.stations.find((st) => st[5].includes(i))));
        };
        // (and the station + line card's timetable: why a line shows no trains)
        window.__jrmStationLine = { meta: stationLineMeta, departures: stationDepartures, onLine: departuresOnLine, data: () => stationsData, load: () => Promise.all([loadStations(), loadLineShapes()]) };
        // (a place added as from a search result, for trying 1안·2안 without the Places API)
        window.__jrmAddStop = (p) => addStop(p);
        window.__jrmKo = { unread: () => [...mapMissing.keys(), ...mapAskedNames], learn: (fresh) => { Object.assign(learned, fresh); koWorker?.postMessage({ names: fresh }); }, worker: () => koWorker };
      }
      // a place kind without an icon in the sprite: draw its name without one, quietly
      // (an empty stand-in, but not for the station detail map's badges: station-detail.js draws those)
      this.map.on('styleimagemissing', (e) => { if (!e.id.startsWith('jrm-sd-') && !this.map.hasImage(e.id)) this.map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) }); });
      await new Promise((resolve, reject) => {
        // Fit the itinerary before the first tile pass.
        const fail = (e) => { if (!e.sourceId && !e.tile) reject(e.error || new Error('style')); };
        this.map.on('error', fail);
        this.map.once('style.load', () => { this.map.off('error', fail); resolve(); });
      });
      // Stations: OpenFreeMap's own transit layer looks for class "rail" but the tiles say "railway",
      // so stations never show. Draw them: a dot from z12, "아사쿠사역 (浅草)" from z13, exits from z17.
      const vec = Object.entries(this.map.getStyle().sources).find(([, v]) => v.type === 'vector')?.[0];
      this.map.addSource('jrm-paths', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      const lw = (base) => ['interpolate', ['linear'], ['zoom'], 10, base * 0.6, 15, base];
      const trackWidth = (normal, wide) => ['interpolate', ['linear'], ['zoom'],
        10, normal * 0.6, 13.5, normal * 0.88, 14, ['case', ['==', ['get', 'rail'], true], wide, normal * 0.92],
        15, ['case', ['==', ['get', 'rail'], true], wide, normal]];
      // Route lines go over everything drawn as ground (roads, bridges, buildings, boundaries) and under
      // every label: road numbers, place / shop / building names, station names and marks. The style puts
      // its bridges, buildings and boundaries after its first labels, so the lines go in after the last
      // ground layer, and the few labels that came before it are moved up above the lines.
      const layers = this.map.getStyle().layers;
      const lastGround = layers.reduce((k, l, i) => (l.type !== 'symbol' && !l.id.startsWith('jrm-') ? i : k), -1);
      const under = layers.slice(lastGround + 1).find((l) => l.type === 'symbol')?.id;
      const earlyLabels = layers.slice(0, lastGround).filter((l) => l.type === 'symbol').map((l) => l.id);
      this.map.addLayer({ id: 'jrm-casing', type: 'line', source: 'jrm-paths', filter: ['==', ['get', 'style'], 'solid'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': trackWidth(9, 12) } }, under);
      this.map.addLayer({ id: 'jrm-solid', type: 'line', source: 'jrm-paths', filter: ['==', ['get', 'style'], 'solid'],
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': trackWidth(5, 9) } }, under);
      // Walks (and failed legs) as round dots set along the line at a fixed screen spacing. A dashed line
      // ([0, 2], round caps) is laid out for the whole zoom level and stretched in between, so at z16.5 its
      // dots were dashes. 3 px dots 6 px apart at z10, 5 px dots 10 px apart from z15, as the dashes were.
      if (!this.map.hasImage('jrm-dot')) {
        const c = document.createElement('canvas'); c.width = c.height = 24;
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); g.arc(12, 12, 10, 0, Math.PI * 2); g.fill();
        this.map.addImage('jrm-dot', g.getImageData(0, 0, 24, 24), { sdf: true, pixelRatio: 2 });
      }
      this.map.addLayer({ id: 'jrm-dots', type: 'symbol', source: 'jrm-paths', filter: ['!=', ['get', 'style'], 'solid'],
        layout: { 'symbol-placement': 'line', 'symbol-spacing': lw(10), 'icon-image': 'jrm-dot',
          'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.3, 15, 0.5], 'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map' },
        paint: { 'icon-color': ['get', 'color'], 'icon-opacity': ['case', ['==', ['get', 'style'], 'faint'], 0.6, 1] } }, under);
      // one ride picked on the route card (its line only, not the walks), drawn again on top: wider, with a
      // soft glow of its colour (routeStyle sets the filter)
      const none = ['==', ['get', 'ride'], '\u0000'];
      this.map.addLayer({ id: 'jrm-hl-glow', type: 'line', source: 'jrm-paths', filter: none,
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': lw(22), 'line-blur': lw(8), 'line-opacity': 0.35 } }, under);
      this.map.addLayer({ id: 'jrm-hl-casing', type: 'line', source: 'jrm-paths', filter: none,
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': lw(14) } }, under);
      this.map.addLayer({ id: 'jrm-hl-solid', type: 'line', source: 'jrm-paths', filter: none,
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': lw(9) } }, under);
      for (const [name, color] of [['jrm-direction', '#fff'], ['jrm-direction-dark', '#233044']]) {
        if (this.map.hasImage(name)) continue;
        const canvas = document.createElement('canvas');
        canvas.width = 48;
        canvas.height = 40;
        const ctx = canvas.getContext('2d');
        ctx.scale(4, 4);
        ctx.beginPath();
        ctx.moveTo(2, 2);
        ctx.lineTo(10, 5);
        ctx.lineTo(2, 8);
        ctx.lineTo(4, 5);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
        this.map.addImage(name, ctx.getImageData(0, 0, 48, 40), { pixelRatio: 4 });
      }
      this.map.addSource('jrm-arrows', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      this.map.addLayer({ id: 'jrm-directions', type: 'symbol', source: 'jrm-arrows', minzoom: 14,
        layout: { 'icon-rotate': ['get', 'angle'], 'icon-image': ['case', ['get', 'dark'], 'jrm-direction-dark', 'jrm-direction'],
          'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-keep-upright': false,
          'icon-allow-overlap': true, 'icon-ignore-placement': true } }, under);
      this.map.on('moveend', () => this.updateArrows());
      for (const id of earlyLabels) this.map.moveLayer(id, under); // labels above the lines (and buildings)
      // a whole line shown from a station card or the search (showLine): over the route, under the labels
      this.map.addSource('jrm-line', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      const isLine = ['==', ['geometry-type'], 'LineString'];
      this.map.addLayer({ id: 'jrm-line-casing', type: 'line', source: 'jrm-line', filter: isLine,
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': lw(11) } }, under);
      this.map.addLayer({ id: 'jrm-line', type: 'line', source: 'jrm-line', filter: isLine,
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': lw(6.5) } }, under);
      this.map.addLayer({ id: 'jrm-line-stops', type: 'circle', source: 'jrm-line', filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 2.5, 14, 5], 'circle-color': '#ffffff',
          'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 1.5, 14, 2.5] } }, under);
      if (this.model) this.draw(this.model);
      if (this.lineModel) this.showLine(this.lineModel);
      if (vec && koWorker) this.map.on('idle', () => visibleMapNames(this.map, vec));
      if (vec && !params.has('noprefetch')) prefetchAhead(this.map, vec, style.sources?.[vec]?.tiles?.[0]);
      const sd = await stations;
      // Every station from the map tiles, in Korean where the tile worker knows it; where the station data
      // (OpenStreetMap lines, operator logos) covers the area, that layer above it shows them instead.
      // The national data covers all of Japan, so this layer (and its costly 'within' test on every
      // tile) is only for when the station data could not be loaded or covers part of the country.
      if (vec && !sd?.nationalCoverage) {
        const isStation = ['all', ['==', ['get', 'class'], 'railway'], ['match', ['get', 'subclass'], ['station', 'subway', 'tram_stop'], true, false]];
        const jaName = ['coalesce', ['get', 'name:nonlatin'], ['get', 'name']];
        if (!this.map.hasImage('jrm-station')) this.map.addImage('jrm-station', stationIcon(), { pixelRatio: 2 });
        // one mark per station: icons collide with each other, so the several features of one station
        // (one per line) show once; the name is optional, so a crowded spot keeps the square only
        const cover = sd && stationCover(sd);
        this.map.addLayer({ id: 'jrm-station-tiles', type: 'symbol', source: vec, 'source-layer': 'poi', minzoom: 13,
          filter: cover ? ['all', isStation, ['!', ['within', cover]]] : isStation,
          layout: {
            'icon-image': 'jrm-station', 'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.8, 16, 1.05],
            'icon-padding': 4, 'text-optional': true,
            'text-field': ['case', ['has', 'name:jrm'],
              ['format', ['case', ['==', ['slice', ['get', 'name:jrm'], ['-', ['length', ['get', 'name:jrm']], 1]], '역'],
                ['get', 'name:jrm'], ['concat', ['get', 'name:jrm'], '역']], {}, '\n', {}, jaName, { 'font-scale': 0.78 }],
              ['concat', jaName, '駅']],
            'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 16, 13.5],
            'text-anchor': 'left', 'text-offset': [0.9, 0], 'text-justify': 'left', 'text-max-width': 8, 'symbol-sort-key': ['get', 'rank'],
          },
          paint: { 'text-color': '#3c4043', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6,
            'text-opacity': ['step', ['zoom'], 0, 14, 1] } });
      }
      if (sd) {
        if (!this.map.hasImage('jrm-station')) this.map.addImage('jrm-station', stationIcon(), { pixelRatio: 2 });
        // under the name: the marks of every company there (station data st[6], else its lines'
        // operators), four to a row; "?" where the company is not known.
        // From static vector tiles (data/station-tiles, tools/build-station-tiles.mjs: names, marks and
        // transfer flag worked out at build time, z12 tiles overzoomed), so the browser neither resolves
        // 9,219 stations' operators nor tiles them at start-up. Without the tiles: the same as GeoJSON.
        const tiles = await stationTiles;
        let logoCount, src;
        if (tiles) {
          await addOperatorLogos(this.map, tiles.ops, sprite); // every mark is on the map before the source is made
          this.map.addSource('jrm-stations', { type: 'vector', tiles: [`jrmst://${tiles.base}{z}/{x}/{y}.pbf`], minzoom: tiles.zoom, maxzoom: tiles.zoom });
          logoCount = tiles.maxOps;
          src = { source: 'jrm-stations', 'source-layer': 'stations' };
        } else {
          const opsOf = new Map(); // feature index → operators
          const features = sd.stations.map((st, i) => {
            const props = { i, ja: st[0] };
            const ko = st[1] || N.ko(st[0], learned);
            if (ko && !N.hasJapanese(ko)) props.ko = ko.replace(/〈.*〉$/, '').trim();
            const companies = stationCompanies(st);
            const shown = companies.length ? companies : [UNKNOWN_OPERATOR];
            opsOf.set(i, shown);
            shown.forEach((op, n) => { props[`o${n}`] = `op-${op.id}`; });
            props.operatorCount = shown.length;
            props.major = st[5].length >= 2 || companies.length >= 2 ? 1 : 0;
            return { type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [st[4], st[3]] } };
          });
          const allOps = new Map();
          for (const shown of opsOf.values()) for (const op of shown) allOps.set(op.id, op);
          await addOperatorLogos(this.map, [...allOps.values()], sprite);
          // (points only: a smaller buffer, no simplifying)
          this.map.addSource('jrm-stations', { type: 'geojson', data: { type: 'FeatureCollection', features }, buffer: 64, tolerance: 0 });
          logoCount = Math.max(1, ...features.map((f) => f.properties.operatorCount));
          src = { source: 'jrm-stations' };
        }
        const slot = (k) => [k ? ['case', ['has', `o${k}`], k % 4 === 0 ? '\n' : '  ', ''] : '', {},
          ['image', ['coalesce', ['get', `o${k}`], 'op-none']], {}];
        // Stations of two or more lines or companies (major = 1) from z12; every station from z14, where
        // the names start. Fewer dots to place while the map is zoomed out over a city.
        const stationLayer = (id, extra) => ({ id, type: 'symbol', ...src, ...extra,
          layout: {
            'icon-image': 'jrm-station', 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.7, 16, 1.05],
            'icon-padding': 4, 'text-optional': true,
            'text-field': ['step', ['zoom'], '',
              14, ['format', ['case', ['has', 'ko'], ['concat', ['get', 'ko'], '역'], ['concat', ['get', 'ja'], '駅']], {}, '\n', {},
                ['get', 'ja'], { 'font-scale': 0.78 }, '\n', {}, ...Array.from({ length: logoCount }, (_, k) => k).flatMap(slot)]],
            'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 14, 10.5, 16, 12.5],
            'text-anchor': 'left', 'text-offset': [0.9, 0], 'text-justify': 'left', 'text-max-width': 10,
          },
          paint: { 'text-color': '#3c4043', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } });
        this.map.addLayer(stationLayer('jrm-station-major', { minzoom: 12, maxzoom: 14, filter: ['==', ['get', 'major'], 1] }));
        this.map.addLayer(stationLayer('jrm-station-label', { minzoom: 14 }));
        for (const layer of ['jrm-station-major', 'jrm-station-label']) {
          this.map.on('click', layer, (e) => {
            const st = sd.stations[e.features?.[0]?.properties?.i];
            if (st) showPlace(stationPlace(st));
          });
          this.map.on('mouseenter', layer, () => { this.map.getCanvas().style.cursor = 'pointer'; });
          this.map.on('mouseleave', layer, () => { this.map.getCanvas().style.cursor = ''; });
        }
      }
      // (the station detail map draws the exits instead: PROTO)
      if (vec && !(window.JRMStationDetail && params.get('detail') !== '0')) {
        this.map.addLayer({ id: 'jrm-exits', type: 'symbol', source: vec, 'source-layer': 'poi', minzoom: 17,
          filter: ['all', ['==', ['get', 'class'], 'entrance'], ['==', ['get', 'subclass'], 'subway_entrance']],
          layout: { 'text-field': ['coalesce', ['get', 'name:jrm'], ['get', 'ref'], ['get', 'name']], 'text-font': ['Noto Sans Bold'], 'text-size': 10.5 },
          paint: { 'text-color': '#1c1d21', 'text-halo-color': '#ffd400', 'text-halo-width': 2.2 } });
      }
      // PROTO: the station detail map (station-detail.js; the OSM fork's data, drawn anew): platforms,
      // tracks, passages, exits and lifts at station zoom. Shapes under the route lines, labels
      // above them (the station names, added later, above those). ?detail=0 leaves it out (for comparing).
      if (window.JRMStationDetail && params.get('detail') !== '0' && !this.detail) {
        try {
          this.detail = window.JRMStationDetail.attach({ map: this.map, under: 'jrm-casing', onFocus: () => { if (isPhone()) setSheet('peek'); }, lineInfo: detailLineInfo, onLine: showStationLine });
          // a line badge under the mouse: its station's trains fetched ahead, ready when it is clicked
          this.map.on('mouseenter', 'jrm-sd-line', (e) => {
            const f = e.features?.[0], st = f && stationsData?.stations[Number(f.properties.st)];
            if (!st || f.properties.st === '' || f.properties.st == null) return;
            const [lng, lat] = f.geometry.coordinates;
            stationDepartures(st, { lat, lng }, false).catch(() => {});
          });
          // the badges in view once the map stops: their stations' stops looked up ahead (kept 30 days), so even
          // a first tap asks only for the trains (0.7 s instead of 1.3–4 s)
          const stopsAhead = () => {
            if (this.map.getZoom() < 16.4 || !this.map.getLayer('jrm-sd-line')) return;
            // (the station data may still be coming: wait for it rather than skip)
            if (!stationsData) { loadStations().then(() => { if (stationsData) stopsAhead(); }); return; }
            for (const f of this.map.queryRenderedFeatures({ layers: ['jrm-sd-line'] }).slice(0, 6)) {
              const st = f.properties.st === '' || f.properties.st == null ? null : stationsData.stations[Number(f.properties.st)];
              if (!st) continue;
              const [lng, lat] = f.geometry.coordinates;
              stationStops(st, { lat, lng }, STATION_RAIL_MODES).catch(() => {});
            }
          };
          // (once drawn: right when the map stops, the station map's tiles and badges are not there yet)
          this.map.on('moveend', () => this.map.once('idle', stopsAhead));
        } catch (e) { console.warn('station detail map', e); }
      }
    }
    updateArrows() {
      const map = this.map, paths = this.model?.paths, zoom = map.getZoom();
      const prev = this.arrowCache;
      if (zoom < 14 || !paths?.length) {
        if (prev?.count) map.getSource('jrm-arrows')?.setData({ type: 'FeatureCollection', features: [] });
        this.arrowCache = null;
        return;
      }
      // Positions depend on zoom and geometry, not on the center. Keep a spare
      // viewport on each side so a pan normally needs no GeoJSON worker update.
      const view = map.getBounds();
      if (prev?.paths === paths && prev.zoom === zoom &&
          prev.bounds.contains(view.getSouthWest()) && prev.bounds.contains(view.getNorthEast())) return;
      const dx = view.getEast() - view.getWest(), dy = view.getNorth() - view.getSouth();
      const bounds = new window.maplibregl.LngLatBounds(
        [view.getWest() - dx, view.getSouth() - dy], [view.getEast() + dx, view.getNorth() + dy]);
      const data = railArrows(map, paths, bounds);
      this.arrowCache = { paths, zoom, bounds, count: data.features.length };
      if (prev?.count || data.features.length) map.getSource('jrm-arrows')?.setData(data);
    }
    // the ride picked on the route card drawn bold on top (the rest as it is); the route faint while a line is shown
    routeStyle() {
      if (!this.map?.getLayer('jrm-hl-solid')) return;
      const ride = ['==', ['get', 'ride'], this.model?.highlight || '\u0000'];
      for (const id of ['jrm-hl-glow', 'jrm-hl-casing', 'jrm-hl-solid']) this.map.setFilter(id, ride);
      const faint = this.lineModel ? 0.25 : null;
      for (const id of ['jrm-casing', 'jrm-solid', 'jrm-hl-casing', 'jrm-hl-solid']) this.map.setPaintProperty(id, 'line-opacity', faint ?? 1);
      this.map.setPaintProperty('jrm-hl-glow', 'line-opacity', faint != null ? 0 : 0.35);
      this.map.setPaintProperty('jrm-dots', 'icon-opacity', faint ?? ['case', ['==', ['get', 'style'], 'faint'], 0.6, 1]);
      this.map.setPaintProperty('jrm-directions', 'icon-opacity', this.lineModel ? 0
        : this.model?.highlight ? ['case', ride, 1, 0.24] : 1);
    }
    // { lines: [[[lat, lng]…]…], stops: [[lat, lng]…], color } or null: draw it and fit the map to it
    showLine(model) {
      this.lineModel = model;
      if (!this.map?.getSource('jrm-line')) return;
      const features = model ? [
        ...model.lines.map((pts) => ({ type: 'Feature', properties: { color: model.color }, geometry: { type: 'LineString', coordinates: pts.map(([a, b]) => [b, a]) } })),
        ...model.stops.map(([a, b]) => ({ type: 'Feature', properties: { color: model.color }, geometry: { type: 'Point', coordinates: [b, a] } })),
      ] : [];
      this.map.getSource('jrm-line').setData({ type: 'FeatureCollection', features });
      this.routeStyle();
      if (!model) return;
      const pts = [...model.lines.flat(), ...model.stops];
      if (!pts.length) return;
      const lats = pts.map((p) => p[0]), lngs = pts.map((p) => p[1]);
      // the card sits over the map's left part: keep the line right of it
      const card = document.getElementById('placeCard'), mapBox = this.el.getBoundingClientRect();
      const cardRight = card && !card.hidden ? card.getBoundingClientRect().right - mapBox.left : 0;
      const left = cardRight > 0 && cardRight < mapBox.width * 0.6 ? cardRight + 40 : 50;
      // (a phone: the card sits at the top, the line goes below it)
      const cardBottom = card && !card.hidden ? card.getBoundingClientRect().bottom - mapBox.top : 0;
      const top = Math.max(120, Math.min(cardBottom + 24, mapBox.height * 0.6));
      this.map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], {
        // (the sheet may still be sliding down to where showLine sent it: its height when there)
        padding: isPhone() ? { top, left: 30, right: 30, bottom: sheetPx(sheetState) + 24 } : { top: 80, bottom: 40, right: 50, left },
        maxZoom: 15, duration: 600,
      });
    }
    destroy() { this.detail?.destroy?.(); this.clear(); this.temp?.(); this.map?.remove(); this.el.classList.remove('ml'); this.el.replaceChildren(); }
    center() { const c = this.map.getCenter(); return { lat: c.lat, lng: c.lng }; }
    clear() { this.markers.forEach((m) => m.remove()); this.markers = []; }
    draw(model) {
      this.model = model;
      if (!this.map?.getSource('jrm-paths')) return;
      this.clear();
      this.map.getSource('jrm-paths').setData({ type: 'FeatureCollection', features: model.paths.filter((p) => p.coords.length > 1).map((p) => ({
        type: 'Feature', properties: { color: p.color, style: p.style || 'solid', ride: p.ride || '', rail: !!p.rail && p.style === 'solid' },
        geometry: { type: 'LineString', coordinates: p.coords.map(([lat, lng]) => [lng, lat]) },
      })) });
      this.routeStyle();
      pinGroups(model.stops).forEach((m) => {
        const el = pinEl(m.label, m.tag);
        pinTipStops = model.stops;
        const open = () => model.onStop(m.idx);
        if (!attachPinTip(el, m, open)) el.title = m.title;
        el.addEventListener('click', (e) => { e.stopPropagation(); open(); });
        // (subpixel: by default markers snap to whole pixels while the map glides in fractions, and the thin
        // marks visibly twitched against the map as it slowed to a stop)
        this.markers.push(new window.maplibregl.Marker({ element: el, subpixelPositioning: true }).setLngLat([m.lng, m.lat]).addTo(this.map));
      });
      if (model.fitKey !== this.fitKey) {
        this.fitKey = model.fitKey;
        this.fit(itineraryFitPoints(model));
      }
      // a ride just picked on the route card: bring it into view
      if (model.highlight && model.highlight !== this.hlFit) {
        const pts = model.paths.filter((p) => p.ride === model.highlight).flatMap((p) => p.coords);
        if (pts.length) this.fit(pts, true);
      }
      this.hlFit = model.highlight || null;
      this.updateArrows();
    }
    fit(pts, animate = false) {
      if (!pts.length) return;
      this.map.resize(); // the container may have changed size since the map was created
      if (pts.length === 1) { this.map.jumpTo({ center: [pts[0][1], pts[0][0]], zoom: 15 }); return; }
      const lats = pts.map((p) => p[0]), lngs = pts.map((p) => p[1]);
      this.map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], {
        padding: isPhone() ? { top: 130, left: 30, right: 30, bottom: sheetPad(this.el) } : 56,
        animate, maxZoom: 16,
      });
    }
    focus(st) {
      this.map.easeTo({ center: [st.lng, st.lat], zoom: Math.max(15, this.map.getZoom()), offset: placeOffset(this.el) });
    }
    showTemp(p) {
      this.temp?.();
      this.temp = null;
      if (!p) return;
      const mk = new window.maplibregl.Marker({ element: h('div', { class: 'pin temp', title: p.name }, '+'), subpixelPositioning: true }).setLngLat([p.lng, p.lat]).addTo(this.map);
      this.temp = () => mk.remove();
      this.focus(p);
    }
  }

  // Lightweight SVG preview used until (or unless) Google Maps loads.
  class SvgMapView {
    constructor(el) {
      this.el = el; this.model = null; this.view = null;
      this.ro = new ResizeObserver(() => this.model && this.draw(this.model));
      this.ro.observe(el);
    }
    destroy() { this.ro.disconnect(); this.el.replaceChildren(); }
    center() { return null; }
    focus(s) { this.view = { pts: [[s.lat, s.lng]], zoomM: 1200 }; if (this.model) this.draw(this.model, true); }
    showTemp(p) {
      const previous = this.temp;
      this.temp = p;
      if (p) this.focus(p);
      else if (previous && this.model) this.draw(this.model, true);
    }
    draw(model, keepView = false) {
      this.model = model;
      if (!keepView && model.fitKey !== this.lastFit) { this.lastFit = model.fitKey; this.view = null; }
      const W = this.el.clientWidth, H = this.el.clientHeight;
      const NS = 'http://www.w3.org/2000/svg';
      const mk = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
      if ((!model.stops.length && !this.temp) || !W || !H) {
        this.el.replaceChildren(h('div', { class: 'map-empty' }, model.stops.length ? '' : '장소를 추가하면 여기에 경로가 그려집니다.'));
        return;
      }
      let pts = model.stops.map((s) => [s.lat, s.lng]);
      model.paths.forEach((p) => p.coords.forEach((c) => pts.push(c)));
      // padding: [top, right, bottom, left]; right leaves room for labels, bottom for the map note
      let padT = 40, padR = Math.min(110, W * 0.22), padB = 72, padL = 40;
      if (this.view) {
        const [la, lo] = this.view.pts[0], d = this.view.zoomM / 111320;
        pts = [[la - d, lo - d], [la + d, lo + d]];
        padT = padR = padB = padL = 0;
      }
      const lats = pts.map((p) => p[0]), lngs = pts.map((p) => p[1]);
      const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
      const cLat = (minLat + maxLat) / 2, cLng = (minLng + maxLng) / 2;
      const k = Math.cos((cLat * Math.PI) / 180);
      const w = Math.max((maxLng - minLng) * k, 0.004), hh = Math.max(maxLat - minLat, 0.004);
      const sc = Math.max(1, Math.min((W - padL - padR) / w, (H - padT - padB) / hh));
      const [dx, dy] = this.view ? placeOffset(this.el) : [0, 0];
      const cx = padL + (W - padL - padR) / 2 + dx, cy = padT + (H - padT - padB) / 2 + dy;
      const X = (lng) => cx + (lng - cLng) * k * sc, Y = (lat) => cy - (lat - cLat) * sc;
      const ox = X(minLng), oy = Y(maxLat);

      const svg = mk('svg', { class: 'svgmap', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': '경로 미리보기' });
      const step = 48;
      for (let x = (ox % step + step) % step; x < W; x += step) svg.append(mk('line', { class: 'grid', x1: x, y1: 0, x2: x, y2: H }));
      for (let y = (oy % step + step) % step; y < H; y += step) svg.append(mk('line', { class: 'grid', x1: 0, y1: y, x2: W, y2: y }));
      // (bold: the leg picked on the route card, drawn again on top, wider)
      const layer = (filter, bold = false) => model.paths.filter(filter).forEach((p) => {
        const d = p.coords.map(([la, lo]) => `${X(lo).toFixed(1)},${Y(la).toFixed(1)}`).join(' ');
        if (p.style === 'solid') {
          svg.append(mk('polyline', { points: d, fill: 'none', stroke: '#fff', 'stroke-width': bold ? 14 : 9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
          svg.append(mk('polyline', { points: d, fill: 'none', stroke: p.color, 'stroke-width': bold ? 9 : 5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
        } else {
          const faint = p.style === 'faint';
          svg.append(mk('polyline', {
            points: d, fill: 'none', stroke: p.color, 'stroke-width': bold ? 8 : faint ? 3.5 : 5.5, 'stroke-linecap': 'round',
            'stroke-dasharray': faint ? '0 8' : bold ? '0 14' : '0 10', opacity: faint ? 0.8 : 1,
          }));
        }
      });
      layer((p) => p.style !== 'solid');
      layer((p) => p.style === 'solid');
      if (model.highlight) layer((p) => p.ride === model.highlight, true);
      pinGroups(model.stops).forEach((m) => {
        const g = mk('g', { class: 'pin-g', tabindex: 0 });
        const x = X(m.lng), y = Y(m.lat);
        const half = Math.max(13, 4 + m.label.length * 3.4); // pill grows with "1, 5, 9"
        const lbl = mk('text', { class: 'lbl', x: x + half + 5, y: y + 4 }); lbl.textContent = m.name;
        const title = mk('title'); title.textContent = m.title;
        if (m.tag) {
          // (as on the full map: the tag's mark, the number on a badge)
          const mark = mk('g', { class: 'pin-mark', transform: `translate(${x - 15} ${y - 15}) scale(1.25)`, style: `fill:${m.tag.color}` });
          mark.innerHTML = m.tag.icon;
          const bw = Math.max(20, 9 + m.label.length * 7);
          const badge = mk('rect', { class: 'pin-badge', x: x + 15 - bw / 2, y: y + 5, width: bw, height: 20, rx: 10, style: `fill:${m.tag.color}` });
          const t = mk('text', { class: 'pin-bt', x: x + 15, y: y + 15 }); t.textContent = m.label;
          lbl.setAttribute('x', x + 22 + bw / 2);
          g.append(title, lbl, mark, badge, t);
        } else {
          const c = mk('rect', { class: 'pin-c', x: x - half, y: y - 13, width: half * 2, height: 26, rx: 13 });
          const t = mk('text', { class: 'pin-t', x, y }); t.textContent = m.label;
          g.append(title, lbl, c, t);
        }
        g.addEventListener('click', () => model.onStop(m.idx));
        svg.append(g);
      });
      if (this.temp) {
        const { lat, lng, name } = this.temp, x = X(lng), y = Y(lat);
        const g = mk('g', { 'aria-label': name });
        const pin = mk('text', { class: 'pin-t', x, y });
        pin.textContent = '+';
        g.append(mk('circle', { cx: x, cy: y, r: 13, fill: '#1a73e8', stroke: '#fff', 'stroke-width': 2.5 }), pin);
        svg.append(g);
      }
      this.el.replaceChildren(svg);
    }
  }

  function showMapNote(text) {
    const n = $('#mapNote');
    n.textContent = text || '';
    n.hidden = !text;
  }

  // Google can't show a map (quota, key, network): OpenFreeMap instead; the SVG preview if that fails too
  let fallbackStarted = false;
  async function startFallbackMap(msg) {
    if (fallbackStarted) return;
    fallbackStarted = true;
    try { mapView?.destroy(); } catch { /* half-built map */ }
    mapView = null;
    try {
      const v = new MapLibreView($('#map'));
      mapView = v;           // draws as soon as its style loads
      render();
      await v.init();
      showMapNote('');
      showPlaceOnMap();
      return;
    } catch (e) {
      console.warn('OpenFreeMap failed', e);
      try { mapView?.destroy(); } catch { /* ignore */ }
      mapView = new SvgMapView($('#map'));
      showMapNote(msg);
    }
    render();
    showPlaceOnMap();
  }
  function googleMapFailed(msg) { startFallbackMap(msg); }

  async function startGoogleMap() {
    try {
      await loadGoogleMaps();
      // Tear down the SVG preview first: both views render into the same #map element.
      mapView?.destroy();
      mapView = null;
      const v = new GoogleMapView($('#map'));
      await v.init();
      mapView = v;
      showMapNote('');
      render();
      showPlaceOnMap();
    } catch (e) {
      console.warn('Google Maps failed', e);
      startFallbackMap(`${e.message} 아래는 간이 미리보기입니다.`);
    }
  }

  // ── rendering ────────────────────────────────────────────
  let renderQueued = false;
  let stopDrag = null;
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    // setTimeout rather than rAF: rAF pauses in background tabs, which would hold back route results.
    setTimeout(() => { renderQueued = false; render(); }, 16);
  }

  function render() {
    if (stopDrag) {
      stopDrag.needsRender = true;
      return;
    }
    const day = activeDay();
    tidyAlts(day);
    const migratedStart = !VIEW && !day.startIsDeparture;
    if (migratedStart) {
      const { time, offset } = dayDeparture(day);
      day.startTime = time;
      day.startIsDeparture = true;
      if (offset) day.startDayOffset = offset;
    }
    const sched = computeSchedule(day, !VIEW);
    let convertedStay = false;
    sched.stops.forEach(({ legacyStayMin }, i) => {
      if (legacyStayMin == null) return;
      const stop = day.stops[i];
      stop.legacyDepartureTime ??= stop.depTime;
      stop.stayMin = legacyStayMin;
      delete stop.depTime;
      convertedStay = true;
    });
    if (migratedStart || convertedStay) saveState();

    // Keep focus/caret across a full rebuild (async route results re-render while the user types).
    const ae = document.activeElement;
    const fk = ae?.dataset?.fk;
    const sel = fk && 'selectionStart' in ae ? [ae.selectionStart, ae.selectionEnd] : null;
    // Time fields apply on blur, so keep unfinished values across the rebuild.
    const timeFields = ae?.closest?.('.hm-wrap, .stay-field');
    const timeInputs = timeFields ? [...timeFields.querySelectorAll('input')] : [];
    const typing = timeInputs.some((i) => i.value !== i.defaultValue) ? timeInputs.map((i) => [i.dataset.fk, i.value]) : [];

    renderTabs();
    renderWelcome();
    renderDayHeader(day, sched);
    renderItinerary(day, sched);
    renderMap(day, sched);

    if (fk) {
      const el = document.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
      for (const [k, v] of typing) { const box = document.querySelector(`[data-fk="${CSS.escape(k)}"]`); if (box) box.value = v; }
      if (el) { el.focus(); if (sel) try { el.setSelectionRange(...sel); } catch { /* number inputs */ } }
    }
    if (VIEW) for (const el of document.querySelectorAll('#dayHeader input, #itinerary input, #itinerary textarea')) { el.readOnly = true; el.tabIndex = -1; }
    ensureRoutes(day, sched);
  }

  let lastTabDay = null;
  // drag a day's tab (mouse) to change the days' order. Nothing moves in the strip while dragging (moving
  // tabs under the pointer made the spot jump back and forth): the spot comes from where the tabs were when
  // the drag began, and is shown by its two neighbours stepping apart with a line between; dropped anywhere in
  // the strip, the order changes once
  let dayDrag0 = null; // { el, strip, tabs: [{ el, r }], from, at }
  // (places in the strip's own coordinates, so they hold while it scrolls under the drag)
  const stripXY = (strip, x, y) => { const sr = strip.getBoundingClientRect(); return [x - sr.left + strip.scrollLeft, y - sr.top + strip.scrollTop]; };
  function dayDragSpot(cx, cy) {
    const { tabs, strip } = dayDrag0;
    const [x, y] = stripXY(strip, cx, cy);
    // the row under the pointer (nearest by height), then the tabs in it left of the pointer
    const rowTop = tabs.reduce((best, t) => (Math.abs((t.r.top + t.r.bottom) / 2 - y) < Math.abs((best.r.top + best.r.bottom) / 2 - y) ? t : best)).r.top;
    const row = tabs.map((t, i) => ({ ...t, i })).filter((t) => Math.abs(t.r.top - rowTop) < 4);
    const left = row.filter((t) => (t.r.left + t.r.right) / 2 < x).length;
    return row[0].i + left;
  }
  function dayDragShow(at) {
    const d = dayDrag0;
    if (at === d.at) return;
    d.at = at;
    const still = at == null || at === d.from || at === d.from + 1;
    d.tabs.forEach((t, i) => { t.el.style.transform = !still && i === at - 1 ? 'translateX(-6px)' : !still && i === at ? 'translateX(6px)' : ''; });
    const mark = d.mark;
    if (still) { mark.hidden = true; return; }
    const before = d.tabs[at - 1]?.r, after = d.tabs[at]?.r;
    const sameRow = before && after && Math.abs(before.top - after.top) < 4;
    const ref = sameRow ? before : before || after;
    const x = sameRow ? (before.right + after.left) / 2 : before ? before.right + 4 : after.left - 4;
    Object.assign(mark.style, { left: `${x - 1.5}px`, top: `${ref.top + 3}px`, height: `${ref.height - 6}px` });
    mark.hidden = false;
  }
  function dayDragEnd() {
    if (!dayDrag0) return;
    dayDrag0.tabs.forEach((t) => { t.el.style.transform = ''; });
    dayDrag0.el.classList.remove('day-dragging');
    dayDrag0.mark.remove();
    dayDrag0 = null;
  }
  function dayDrag(d) {
    if (VIEW) return {};
    return {
      draggable: 'true',
      ondragstart: (e) => {
        const el = e.currentTarget, strip = el.parentElement;
        const sr = strip.getBoundingClientRect();
        const tabs = [...strip.children].filter((k) => k.dataset.dayId).map((k) => {
          const r = k.getBoundingClientRect(), left = r.left - sr.left + strip.scrollLeft, top = r.top - sr.top + strip.scrollTop;
          return { el: k, r: { left, right: left + r.width, top, bottom: top + r.height, height: r.height } };
        });
        const mark = h('div', { class: 'day-drop-mark', hidden: true });
        strip.append(mark);
        dayDrag0 = { el, strip, tabs, from: tabs.findIndex((t) => t.el === el), at: null, mark };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', d.id);
        requestAnimationFrame(() => el.classList.add('day-dragging')); // (after the drag image is taken)
      },
      ondragend: () => dayDragEnd(), // (dropped outside the strip, or Esc: nothing changes)
    };
  }
  // The strip and a wide band around it take the drag (the pointer drifts off a thin strip): within 90 px
  // above or below it, and anywhere left or right of it. Near or past an end (the outer third, up to 140 px
  // in) a strip that scrolls sideways scrolls that way, faster the further out.
  const DAY_BAND = 90;
  function dayDragNear(e) {
    const sr = dayDrag0.strip.getBoundingClientRect();
    return e.clientY > sr.top - DAY_BAND && e.clientY < sr.bottom + DAY_BAND ? sr : null;
  }
  function dayDragOver(e) {
    if (!dayDrag0) return;
    const sr = dayDragNear(e), strip = dayDrag0.strip;
    if (!sr) { dayDragShow(null); return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const edge = Math.min(140, sr.width / 3);
    if (strip.scrollWidth > strip.clientWidth) {
      const inL = sr.left + edge - e.clientX, inR = e.clientX - (sr.right - edge);
      if (inL > 0) strip.scrollLeft -= Math.min(30, Math.ceil(inL / 5) + 2);
      else if (inR > 0) strip.scrollLeft += Math.min(30, Math.ceil(inR / 5) + 2);
    }
    // (outside the strip: the spot at the nearest place in it)
    const x = Math.max(sr.left + 1, Math.min(sr.right - 1, e.clientX)), y = Math.max(sr.top + 1, Math.min(sr.bottom - 1, e.clientY));
    dayDragShow(dayDragSpot(x, y));
  }
  function dayDragDrop(e) {
    if (!dayDrag0 || !dayDragNear(e)) return;
    e.preventDefault();
    const { from, at } = dayDrag0;
    dayDragEnd();
    if (at == null || at === from || at === from + 1) return;
    const [moved] = state.days.splice(from, 1);
    state.days.splice(at > from ? at - 1 : at, 0, moved);
    saveState(); render();
  }
  window.addEventListener('dragover', dayDragOver);
  window.addEventListener('drop', dayDragDrop);

  function renderTabs() {
    const tabs = state.days.map((d) => h('button', {
      type: 'button', class: 'tab', role: 'tab', 'aria-selected': String(d.id === state.activeDayId),
      title: `${d.title} ${d.date || ''}`,
      onclick: () => { state.activeDayId = d.id; saveState(); render(); },
      'data-day-id': d.id, ...dayDrag(d),
    }, d.title || '이름 없음', d.date && h('span', { class: 'tab-date' }, fmtDateShort(d.date))));
    $('#tabs').replaceChildren(...tabs);
    // When the day changes, bring its tab into view by scrolling only the tab strip sideways.
    // (scrollIntoView also scrolled the itinerary panel up to the tabs on every re-render.)
    if (state.activeDayId !== lastTabDay) {
      lastTabDay = state.activeDayId;
      requestAnimationFrame(() => {
        for (const el of document.querySelectorAll('.tab[aria-selected="true"], .map-day[aria-pressed="true"]')) {
          const strip = el.parentElement, r = el.getBoundingClientRect(), sr = strip.getBoundingClientRect();
          if (r.left < sr.left) strip.scrollLeft += r.left - sr.left - 8;
          else if (r.right > sr.right) strip.scrollLeft += r.right - sr.right + 8;
        }
      });
    }
    // the same day switcher floats on the map while the itinerary panel is collapsed
    $('#mapDays').replaceChildren(...state.days.map((d) => h('button', {
      type: 'button', class: 'map-day', 'aria-pressed': String(d.id === state.activeDayId), title: `${d.title} ${d.date || ''}`,
      onclick: () => { state.activeDayId = d.id; saveState(); render(); },
      'data-day-id': d.id, ...dayDrag(d),
    }, d.title || '이름 없음', d.date && h('span', { class: 'tab-date' }, fmtDateShort(d.date)))),
    h('button', { type: 'button', class: 'map-day add', title: '날짜 추가', 'aria-label': '날짜 추가', onclick: addDay }, '+'));
  }

  function renderWelcome() {
    const box = $('#welcome');
    const need = !MOCK && !S.googleKey && !S.welcomeDismissed;
    if (!need) { box.replaceChildren(); return; }
    box.replaceChildren(h('div', { class: 'welcome' },
      h('h2', null, '장소 검색에는 Google 키가 필요합니다'),
      h('p', null, '키는 이 브라우저에만 저장됩니다. 키 없이도 목업 데이터로 화면을 둘러볼 수 있습니다.'),
      h('ol', null,
        h('li', { class: S.googleKey ? 'done' : '' }, h('b', null, 'Google Maps Platform 키'), ' — 지도, 장소 검색, 도보·자동차 경로', S.googleKey ? ' ✓' : '')),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn primary small', onclick: openSettings }, '키 입력하기'),
        h('a', { class: 'btn small', href: '?mock=1' }, '목업으로 둘러보기'),
        h('a', { class: 'btn ghost small', href: 'README.md', target: '_blank', rel: 'noopener' }, '키 발급 방법'),
        h('button', { type: 'button', class: 'btn ghost small', onclick: () => { S.welcomeDismissed = true; saveSettings(); render(); } }, '닫기'))));
  }

  // Hour and minute typed in separate boxes: [10] 시 [30] 분. Two digits in the hour box move on to
  // the minutes; ↑/↓ step by 1 hour or 5 minutes; Enter or leaving both boxes applies. An empty
  // minute box means :00. With allowEmpty, clearing both boxes returns '' (automatic departure).
  // Out-of-range values (25시, 70분) are rejected and the old value comes back.
  // fixSame: the shown value is only a suggestion (an automatic departure), so typing that same time
  // still fixes it
  function timeInput({ value, fk, label, allowEmpty = false, fixSame = false, clock = false, onValue }) {
    let typed = false;
    const [h0, m0] = value ? value.split(':') : ['', ''];
    const box = (part, init) => h('input', {
      class: `hm hm-${part}`, type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 2, spellcheck: 'false',
      value: init, placeholder: part === 'h' ? '시' : '분', 'data-fk': `${fk}-${part}`,
      'aria-label': `${label} ${part === 'h' ? '시 (0–23)' : '분 (0–59)'}`,
    });
    const hh = box('h', h0), mm = box('m', m0);
    hh.defaultValue = h0;
    mm.defaultValue = m0;
    const wrap = h('span', { class: 'hm-wrap', title: `${label}: 시와 분을 따로 입력 (↑↓로 조절)` },
      hh, h('span', { class: 'hm-unit', 'aria-hidden': clock && 'true' }, clock ? ':' : '시'),
      mm, !clock && h('span', { class: 'hm-unit' }, '분'));

    const reject = () => {
      hh.value = h0; mm.value = m0;
      wrap.classList.add('bad');
      setTimeout(() => wrap.classList.remove('bad'), 1200);
    };
    const commit = () => {
      const hs = hh.value.trim(), ms = mm.value.trim();
      if (!hs && !ms) { if (allowEmpty) { if (value) onValue(''); } else reject(); return; }
      const H = Number(hs), M = ms ? Number(ms) : 0;
      if (!/^\d{1,2}$/.test(hs) || (ms && !/^\d{1,2}$/.test(ms)) || H > 23 || M > 59) { reject(); return; }
      const v = `${pad(H)}:${pad(M)}`;
      hh.value = pad(H); mm.value = pad(M);
      if (v !== value || (fixSame && typed)) onValue(v);
    };
    // apply only when focus leaves the pair, not when moving from hour to minute — and not when a
    // re-render (a route arriving) replaced the inputs while the hour was half typed
    const onBlur = () => setTimeout(() => { if (wrap.isConnected && !wrap.contains(document.activeElement)) commit(); }, 0);
    const step = (el, d, max) => {
      const n = el.value.trim() === '' ? 0 : Number(el.value);
      if (Number.isNaN(n)) return;
      el.value = pad((((n + d) % (max + 1)) + (max + 1)) % (max + 1));
    };
    for (const el of [hh, mm]) {
      el.addEventListener('blur', onBlur);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
        else if (e.key === 'Escape') { hh.value = h0; mm.value = m0; el.blur(); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const up = e.key === 'ArrowUp' ? 1 : -1;
          typed = true;
          if (el === hh) step(hh, up, 23); else step(mm, up * 5, 59);
        } else if (e.key === 'Backspace' && el === mm && mm.value === '') { hh.focus(); }
      });
    }
    for (const el of [hh, mm]) el.addEventListener('input', () => { typed = true; });
    hh.addEventListener('input', () => {
      hh.value = hh.value.replace(/\D/g, '');
      if (hh.value.length === 2 || Number(hh.value) > 2) mm.focus(); // "3" can only be 3시
    });
    mm.addEventListener('input', () => { mm.value = mm.value.replace(/\D/g, ''); });
    return wrap;
  }

  function timeEl(ms, day, cls) {
    if (ms == null) return h('span', { class: `${cls} t-unknown` }, '?');
    const dayOff = day.date ? Math.floor((ms - jstMs(day.date, '00:00')) / 86400e3) : 0;
    return h('span', { class: cls }, fmtHM(ms), dayOff > 0 && h('span', { class: 't-plus' }, `+${dayOff}`));
  }

  function dayDepartureInput(day, key, label, clock = false) {
    const { time, offset } = dayDeparture(day);
    return [timeInput({
      value: time, fk: key, label, clock,
      onValue: (v) => {
        day.startTime = v;
        delete day.startDayOffset;
        saveState(); render();
      },
    }), offset > 0 && h('span', { class: 't-plus' }, `+${offset}`)];
  }

  function renderDayHeader(day, sched) {
    const set = (field, rerender) => (e) => { day[field] = e.target.value; saveState(); if (rerender) render(); else renderTabs(); };
    const okLegs = sched.legs.filter((l) => l.route);
    const moveMin = okLegs.reduce((s, l) => s + (rideMin(l.route) || 0), 0);
    // fares: only rides cost money; the feed's fare, else the table estimate (approx); rides with neither are
    // "unknown", not 0
    const fares = okLegs.map((l) => routeFare(l.route)).filter(Boolean);
    const fare = fares.reduce((s, f) => s + f.yen, 0);
    const fareUnknown = fares.filter((f) => f.unknown || (f.approx && !f.yen)).length;
    const fareApprox = fares.some((f) => f.approx && f.yen);
    const failed = sched.legs.filter((l) => l.status === 'fail').length;
    const pending = sched.legs.filter((l) => l.status === 'loading' || l.status === 'pending').length;
    const last = sched.stops.at(-1);
    const stat = (label, value, unit) => h('div', { class: 'stat' }, h('div', { class: 'stat-label' }, label),
      h('div', { class: 'stat-value' }, value, unit && h('small', null, unit)));

    $('#dayHeader').replaceChildren(...[
      h('input', { class: 'day-title', value: day.title, 'data-fk': 'day-title', 'aria-label': '일정 이름', oninput: set('title') }),
      h('div', { class: 'day-fields' },
        h('label', { class: 'field' }, '날짜', h('input', { type: 'date', value: day.date || '', 'data-fk': 'day-date', onchange: set('date', true) })),
        h('label', { class: 'field' }, '시작', dayDepartureInput(day, 'day-start', '시작 시각')),
        h('span', { class: 'spacer' }),
        state.days.length > 1 && h('button', { type: 'button', class: 'icon-btn del', title: '이 날짜 삭제', 'aria-label': '이 날짜 삭제', onclick: () => deleteDay() }, icon('trash'))),
      day.stops.length > 1 && h('div', { class: 'day-stats' },
        stat('장소', day.stops.length, '곳'),
        stat('이동', pending ? '…' : fmtDuration(moveMin)),
        h('div', { class: 'stat', title: [fareApprox ? '운임표로 계산한 추정이 들어간 금액(IC 기준)' : '', fare && fareUnknown ? `운임을 모르는 구간 ${fareUnknown}개는 빠진 금액` : ''].filter(Boolean).join(' · ') || null },
          h('div', { class: 'stat-label' }, fareApprox ? '운임(추정)' : fare && fareUnknown ? '확인된 운임' : '운임'),
          h('div', { class: 'stat-value' }, fare ? `${fareApprox ? '약 ' : ''}${fare.toLocaleString('ko-KR')}` : '–', fare ? h('small', null, fareUnknown ? '엔+' : '엔') : null),
          ),
        stat('일정 끝', pending ? '…' : last?.arr != null ? timeEl(last.arr, day, '') : '?'),
        failed > 0 && stat('경로 없음', `${failed}`, '구간')),
    ].filter(Boolean));
  }

  function renderItinerary(day, sched) {
    const rows = [];
    if (!day.stops.length) {
      rows.push(h('li', { class: 'empty' }, h('b', null, '아직 장소가 없습니다'), '지도 위 검색창에서 첫 장소를 추가하세요.'));
    }
    // a part with 1안·2안 is one tinted band: its tabs, the route into it, its stops, the route out of it
    // (an empty option: the tabs and a note where its places would be, on the route that skips it)
    const empties = new Map();
    for (const id of Object.keys(day.alts || {})) {
      if (altRange(day, id)) continue;
      const at = altAt(day, id);
      (empties.get(at) || empties.set(at, []).get(at)).push(id);
    }
    const entering = altEnter;
    const band = (el, id) => {
      el.classList.add('in-alt');
      el.dataset.alt = id;
      if (entering?.id === id && entering.k == null) el.classList.add('alt-enter');
      return el;
    };
    const emptyPart = (id) => [band(altHead(day, id), id), band(altSlot(day, id), id)];
    day.stops.forEach((s, i) => {
      const prev = day.stops[i - 1], here = empties.get(i) || [];
      // (the part before ends: its "add a place" row after its last stop, before the route out of it)
      if (prev?.alt && prev.alt !== s.alt) rows.push(band(altSlot(day, prev.alt), prev.alt));
      for (const id of here) rows.push(...emptyPart(id));
      if (s.alt && prev?.alt !== s.alt) rows.push(band(altHead(day, s.alt), s.alt));
      if (i > 0) {
        const leg = legRow(day, sched.legs[i - 1], i), id = s.alt;
        rows.push(id ? band(leg, id) : leg);
      }
      const row = stopRow(day, s, i, sched.stops[i]);
      rows.push(s.alt ? band(row, s.alt) : row);
    });
    const tail = day.stops.at(-1)?.alt;
    if (tail) rows.push(band(altSlot(day, tail), tail));
    for (const id of empties.get(day.stops.length) || []) rows.push(...emptyPart(id));
    // the band's last row gets the rounded bottom
    rows.forEach((el, k) => { if (el.dataset.alt && rows[k + 1]?.dataset.alt !== el.dataset.alt) el.classList.add('alt-last'); });
    altEnter = null; // (animated once: the next render draws them still)
    $('#itinerary').replaceChildren(...rows);
  }

  function altHead(day, id) {
    const alt = day.alts[id], r = altRange(day, id);
    const size = (o, k) => (k === alt.pick ? (r ? r[1] - r[0] + 1 : 0) : o.stops.length);
    const redo = () => { keepMapView(); saveState(); render(); };
    // option k's menu: keep it (the others go) or remove it
    const menu = (opener, k) => {
      const n = k + 1, count = size(alt.options[k], k);
      altMenu(opener, [
        [icon('check'), `${n}안으로 확정`, '', () => {
          if (!confirm(`${n}안으로 확정할까요? 다른 안의 장소는 지워집니다.`)) return;
          altLeave(id, null, () => { switchAlt(day, id, k); dissolveAlt(day, id); redo(); });
        }],
        [icon('trash'), `${n}안 지우기`, 'danger', () => {
          if (count && !confirm(`${n}안을 지울까요? 이 안의 장소 ${count}곳이 함께 지워집니다.`)) return;
          altLeave(id, alt.options.length > 2 ? k : null, () => { removeAltOption(day, id, k); redo(); });
        }],
      ]);
    };
    return h('li', { class: 'alt-head' },
      h('div', { class: 'alt-label' }, icon('fork')),
      h('div', { class: 'alt-bar' },
        h('div', { class: 'alt-tabs', role: 'tablist', 'aria-label': '1안·2안' },
          ...alt.options.map((o, k) => h('button', {
            type: 'button', role: 'tab', class: `alt-tab${k === alt.pick ? ' on' : ''}${altEnter?.id === id && altEnter.k === k ? ' tab-enter' : ''}`, 'aria-selected': String(k === alt.pick),
            title: `${k + 1}안 · 장소 ${size(o, k)}곳`, disabled: VIEW && k !== alt.pick,
            onclick: () => { switchAlt(day, id, k); redo(); },
            // (right click, or a long press on a phone: this option's menu)
            oncontextmenu: VIEW ? null : (e) => { e.preventDefault(); menu(e.currentTarget, k); },
          }, `${k + 1}안`)),
          !VIEW && alt.options.length < 5 && h('button', { type: 'button', class: 'alt-tab alt-new', title: '안 하나 더 만들기', 'aria-label': '안 추가', onclick: () => { addAltOption(day, id); redo(); } }, '+')),
        !VIEW && h('button', {
          type: 'button', class: 'icon-btn alt-more', title: `${alt.pick + 1}안 확정·지우기 (안 탭을 우클릭해도 됩니다)`, 'aria-label': '안 메뉴', 'aria-haspopup': 'menu',
          onclick: (e) => menu(e.currentTarget, alt.pick),
        }, icon('more'))));
  }
  // eases out what is about to go, then does it: option k's tab shrinks away, or (k null) the whole part's
  // band fades and its header folds up
  function altLeave(id, k, then) {
    const rows = [...document.querySelectorAll(`#itinerary > [data-alt="${CSS.escape(id)}"]`)];
    const tab = k == null ? null : rows.find((el) => el.classList.contains('alt-head'))?.querySelectorAll('.alt-tab:not(.alt-new)')[k];
    if (!rows.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { then(); return; }
    if (tab) tab.classList.add('tab-leave');
    else rows.forEach((el) => el.classList.add('alt-leave'));
    setTimeout(then, tab ? 240 : 320);
  }
  // a small menu under a part's ⋯ button: [[icon, label, class, run]…]; closes on a pick, a click elsewhere or Esc
  let altMenuOpener = null;
  function closeAltMenu() { $('#altMenu')?.remove(); altMenuOpener = null; }
  function altMenu(opener, items) {
    const again = altMenuOpener === opener && $('#altMenu');
    closeAltMenu();
    if (again) return; // (the same button again: just closed)
    altMenuOpener = opener;
    const menu = h('div', { id: 'altMenu', class: 'alt-menu', role: 'menu' },
      ...items.map(([ic, label, cls, run]) => h('button', {
        type: 'button', role: 'menuitem', class: `alt-menu-item ${cls}`,
        onclick: () => { closeAltMenu(); run(); },
      }, ic, label)));
    document.body.append(menu);
    const r = opener.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${r.bottom + menu.offsetHeight + 4 > innerHeight - 8 ? r.top - menu.offsetHeight - 4 : r.bottom + 4}px`;
    menu.querySelector('button').focus({ preventScroll: true });
    const away = (e) => {
      if (e.type === 'keydown' ? e.key !== 'Escape' : e.target.closest?.('#altMenu') || e.target === opener || opener.contains(e.target)) return;
      closeAltMenu();
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', away, true);
      if (e.type === 'keydown') opener.focus({ preventScroll: true });
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', away, true);
    document.querySelector('#panel')?.addEventListener('scroll', closeAltMenu, { once: true });
  }
  // the row at the bottom of a part: while a stop is dragged, drop it here into the picked option
  function altSlot(day, id) {
    return h('li', { class: 'alt-slot' },
      h('div', { class: 'alt-slot-body' }, h('div', { class: 'alt-drop' }, `여기에 놓아 ${day.alts[id].pick + 1}안에 추가`)));
  }

  function stopRow(day, s, i, t) {
    const n = day.stops.length;
    const reorderable = !VIEW && n > 1;
    const move = (d) => () => moveStop(day, s, i + d);
    const del = () => { day.stops.splice(i, 1); saveState(); render(); };
    const first = i === 0;
    const last = i === n - 1;
    const tag = tagOf(s);
    const timeField = (first || !last) && h('div', { class: 'stop-fields' },
      first ? h('div', { class: 'stay-field stop-start' }, icon('clock'), '출발 시각',
        dayDepartureInput(day, `first-start-${day.id}`, '출발 시각', true)) : stopStayControl(s, t),
      !first && t.stayMin == null && h('span', { class: 'dep-warn' }, `기존 ${s.depTime} 출발 적용 중`),
      !first && t.late > 0 && h('span', { class: 'dep-warn' }, `도착이 ${fmtDuration(t.late)} 늦음`),
      !s.address && !tag && !VIEW && tagChip(s, null));
    return h('li', { class: `row stop-row${i === 0 ? ' first' : ''}${last ? ' last' : ''}`, 'data-stop-id': s.id },
      h('div', { class: 'tcol' },
        h('div', null, timeEl(t.arr, day, 't-arr')),
        !last && t.dep != null && t.dep !== t.arr && h('div', { class: 't-dep' }, '~ ', timeEl(t.dep, day, ''))),
      h('div', { class: 'rail' }, h('span', { class: 'num', style: tag ? `background:${tag.color}` : null }, i + 1)),
      h('div', { class: `card stop${reorderable ? ' reorderable' : ''}` },
        reorderable && h('span', { class: 'stop-drag-surface', title: '끌어서 일정 순서 바꾸기', 'aria-hidden': 'true' }),
        h('div', { class: 'card-top' },
          h('button', { type: 'button', class: 'stop-name', title: '장소 정보 보기', onclick: () => showPlace(s, i + 1) }, s.name),
          !s.address && !tag && !VIEW && last && !first && tagChip(s, null),
          h('div', { class: 'stop-actions' },
            // this stop becomes 1안 of a new part, with an empty 2안 to fill
            !VIEW && !s.alt && h('button', {
              type: 'button', class: 'alt-make', title: `${s.name} 대신 갈 곳(2안) 만들기`,
              onclick: () => { createAlt(day, i, i); keepMapView(); saveState(); render(); },
            }, icon('fork'), '대안 추가'),
            h('button', { type: 'button', class: 'icon-btn', title: '위로', 'aria-label': '위로', disabled: i === 0, onclick: move(-1) }, icon('up')),
            h('button', { type: 'button', class: 'icon-btn', title: '아래로', 'aria-label': '아래로', disabled: i === n - 1, onclick: move(1) }, icon('down')),
            h('button', { type: 'button', class: 'icon-btn del', title: '삭제', 'aria-label': '삭제', onclick: del }, icon('x')))),
        // (no tag yet: a "태그" button in the empty space at the right end of the address line; with no
        // address, of the departure line, or for the last stop (no departure) the name line: the card never grows for it)
        (s.address || tag) && h('div', { class: 'stop-meta' },
          tag && tagChip(s, tag),
          s.address && h('div', { class: 'stop-addr' }, s.address),
          s.address && !tag && !VIEW && tagChip(s, null)),
        timeField,
        // several lines (Enter is a new line); as tall as its text (CSS field-sizing, else rows = its lines)
        h('textarea', {
          class: 'note', value: s.note || '', placeholder: '메모', 'data-fk': `note-${s.id}`, 'aria-label': '메모', readonly: VIEW,
          rows: String(s.note || '').split('\n').length,
          oninput: (e) => { s.note = e.target.value; e.target.rows = s.note.split('\n').length; saveState(); },
        })));
  }

  function stopStayControl(s, t) {
    const total = t.stayMin;
    const hours = total === 60 && s.stayHours == null ? 0 : Math.floor(total / 60);
    const initial = total == null ? ['', ''] : [String(hours), String(total - hours * 60)];
    const id = `stay-${s.id}`;
    const units = ['시간', '분'];
    const fields = VIEW ? initial.map((value) => h('b', null, value || '—')) : units.map((unit, i) =>
      h('input', { type: 'text', class: 'stay-input', id: `${id}-${i}`, inputmode: 'numeric', autocomplete: 'off',
        value: initial[i], placeholder: '—', 'data-fk': `${id}-${i}`, 'aria-label': `체류 시간(${unit})` }));
    const wrap = h('div', { class: 'stay-field' },
      icon('clock'), h(VIEW ? 'span' : 'label', { for: VIEW ? null : `${id}-0` }, '체류 시간'),
      h('div', { class: 'stay-values' }, fields.map((field, i) => h(VIEW ? 'span' : 'label', { class: 'stay-value' },
        field, h('span', { 'aria-hidden': !VIEW && 'true' }, units[i])))));
    if (VIEW) return wrap;

    const reset = (values) => fields.forEach((field, i) => { field.value = values[i]; });
    function commit() {
      const raw = fields.map((field) => field.value.trim());
      if (raw.every((value, i) => value === initial[i])) {
        reset(initial);
        return;
      }
      const [hour, minute] = raw.map(Number);
      const duration = hour * 60 + minute;
      if (!raw.some(Boolean) || raw.some((value) => !/^\d*$/.test(value)) ||
        !Number.isSafeInteger(duration) || !Number.isFinite(new Date(duration * MIN).getTime())) {
        reset(initial);
        return;
      }
      const normalizedHours = Math.floor(duration / 60);
      reset([normalizedHours, duration % 60]);
      if (duration === total && normalizedHours === hours && !s.depTime) return;
      s.stayMin = duration;
      s.stayHours = normalizedHours;
      if (s.depTime) s.legacyDepartureTime ??= s.depTime;
      delete s.depTime;
      saveState(); scheduleRender();
    }
    wrap.addEventListener('focusout', () => setTimeout(() => {
      if (wrap.isConnected && !wrap.contains(document.activeElement)) commit();
    }, 0));
    wrap.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      if (e.key === 'Escape') reset(initial);
      e.target.blur();
    });
    return wrap;
  }

  // The stop's tag on its card; a button that opens the tag list (a plain label on a view-only link)
  function tagChip(s, tag) {
    const body = tag ? [tagIcon(tag), tag.label] : [icon('tag'), '태그'];
    if (VIEW) return h('span', { class: 'tag-chip', style: `--tag:${tag.color}` }, ...body);
    return h('button', {
      type: 'button', class: `tag-chip${tag ? '' : ' empty'}`, style: tag ? `--tag:${tag.color}` : null,
      title: '태그 바꾸기', 'aria-haspopup': 'menu',
      onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); tagMenu(s, r.left, r.bottom + 4, e.currentTarget); },
    }, ...body);
  }
  function closeTagMenu() { $('#tagMenu')?.remove(); }
  function tagMenu(s, x, y, opener) {
    closeTagMenu();
    const cur = tagOf(s)?.id || '';
    const pick = (id) => () => { closeTagMenu(); s.tag = id; saveState(); render(); };
    const item = (t) => h('button', {
      type: 'button', role: 'menuitemradio', 'aria-checked': String(cur === t.id), class: `tag-opt${cur === t.id ? ' on' : ''}`,
      style: `--tag:${t.color}`, onclick: pick(t.id),
    }, h('span', { class: 'tag-dot' }, tagIcon(t)), t.label);
    const menu = h('div', { id: 'tagMenu', class: 'tag-menu', role: 'menu', 'aria-label': '태그' },
      h('div', { class: 'tag-grid' }, ...TAGS.map(item)),
      h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(!cur), class: `tag-none${cur ? '' : ' on'}`, onclick: pick('') }, '태그 없음'));
    document.body.append(menu);
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${y + menu.offsetHeight > innerHeight - 8 ? Math.max(8, y - menu.offsetHeight - (opener?.offsetHeight || 0) - 8) : y}px`;
    (menu.querySelector('.on') || menu.querySelector('button')).focus({ preventScroll: true });
    menu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeTagMenu(); opener?.focus({ preventScroll: true }); }
    });
    const away = (e) => {
      if (e.target.closest?.('#tagMenu')) return;
      closeTagMenu();
      window.removeEventListener('pointerdown', away, true);
    };
    window.addEventListener('pointerdown', away, true);
    $('#panel').addEventListener('scroll', closeTagMenu, { once: true });
  }

  function gmapsLink(a, b, mode) {
    const q = new URLSearchParams({ api: '1', origin: `${a.lat},${a.lng}`, destination: `${b.lat},${b.lng}`, travelmode: GMAPS_MODE[mode] });
    if (a.placeId && !a.placeId.startsWith('mock-')) q.set('origin_place_id', a.placeId);
    if (b.placeId && !b.placeId.startsWith('mock-')) q.set('destination_place_id', b.placeId);
    return `https://www.google.com/maps/dir/?${q}`;
  }

  // One timeline row inside a leg: [time][rail piece][content]. The rail piece carries the colour,
  // so consecutive steps read as one continuous, colour-coded line down the left side.
  function legLine(cls, time, seg, ...content) {
    return h('div', { class: `row leg-line ${cls}` },
      h('div', { class: 'tcol' }, time),
      h('div', { class: 'rail' }, seg),
      h('div', { class: 'leg-body' }, ...content));
  }
  const railPiece = (kind, color) => h('span', { class: `seg ${kind}`, style: color ? `background:${color}` : null });

  // ── line marks and station numbers (as on Tokyo station signs) ──
  // The symbol comes from the station numbering in the NAVITIME response ("G" of G19); routes cached
  // before numbering was kept fall back to this table of Tokyo subway and main JR lines.
  const LINE_SYMBOLS = [
    [/銀座線/, 'G'], [/丸ノ内線/, 'M'], [/日比谷線/, 'H'], [/東西線/, 'T'], [/千代田線/, 'C'], [/(?<!西武)有楽町線/, 'Y'],
    [/半蔵門線/, 'Z'], [/(?<!北大阪急行電鉄)南北線/, 'N'], [/副都心線/, 'F'], [/都営浅草線/, 'A'], [/都営三田線/, 'I'], [/都営新宿線/, 'S'],
    [/都営大江戸線/, 'E'], [/山手線/, 'JY'], [/中央線快速/, 'JC'], [/中央・?総武線|総武線各駅/, 'JB'], [/京浜東北線/, 'JK'],
    [/総武緩行線|総武線各駅停車/, 'JB'], [/根岸線/, 'JK'], [/宇都宮線|高崎線|上野東京ライン/, 'JU'], [/(?<!新)横浜線/, 'JH'], [/南武線/, 'JN'],
    [/武蔵野線/, 'JM'], [/鶴見線/, 'JI'], [/常磐線各駅停車|常磐緩行線/, 'JL'], [/JR中央線|青梅線|五日市線/, 'JC'],
    [/埼京線/, 'JA'], [/湘南新宿ライン/, 'JS'], [/京葉線/, 'JE'], [/常磐線|常磐快速線/, 'JJ'], [/東海道線/, 'JT'], [/横須賀線|総武快速線/, 'JO'],
    [/ゆりかもめ/, 'U'], [/りんかい線/, 'R'], [/つくばエクスプレス/, 'TX'], [/東京モノレール/, 'MO'],
    // private railways (station-number prefixes)
    [/京成|成田スカイアクセス/, 'KS'], [/京急|京浜急行/, 'KK'], [/京王井の頭線/, 'IN'], [/京王/, 'KO'],
    [/阪急/, 'HK'], [/名古屋鉄道瀬戸線|名鉄瀬戸線/, 'ST'], [/北大阪急行/, 'M'],
    [/東武スカイツリーライン|東武伊勢崎線.*スカイツリー/, 'TS'], [/東武伊勢崎線/, 'TI'], [/東武日光線/, 'TN'],
    [/東武東上線/, 'TJ'], [/東武(野田線|アーバンパークライン)/, 'TD'], [/小田急江ノ島線/, 'OE'], [/小田急多摩線/, 'OT'], [/小田急/, 'OH'],
    [/東急東横線/, 'TY'], [/東急田園都市線/, 'DT'], [/東急目黒線/, 'MG'], [/東急大井町線/, 'OM'], [/東急池上線/, 'IK'],
    [/東急多摩川線/, 'TM'], [/西武池袋線/, 'SI'], [/西武新宿線/, 'SS'], [/北総/, 'HS'], [/相鉄/, 'SO'],
    [/都電荒川線|東京さくらトラム/, 'SA'], [/日暮里・舎人ライナー/, 'NT'],
  ];
  function lineSymbol(s) {
    // Older saved rides may carry the S of the JR service on the shared tracks.
    if (/南海/.test(s.company || '') && /空港線/.test(s.line || '')) return 'NK';
    const fromData = s.fromNo?.s || s.toNo?.s || s.sym;
    if (fromData) return fromData;
    const name = String(s.line || '').normalize('NFKC');
    return LINE_SYMBOLS.find(([re]) => re.test(name))?.[1] || osmRef(name, s.company) || areaSymbol(name, s) || LINE_LETTER.exec(name)?.[0] || null;
  }
  // A line whose symbol covers only part of it: 東北本線 is JU (宇都宮線) from 上野 to 黒磯, nothing
  // around 仙台. Decided where the ride is boarded, or where the station card's station is.
  function areaSymbol(name, s) {
    const c = s.fromCoord;
    if (/東北本線/.test(name) && !/利府/.test(name) && c && c[0] < 37.0) return 'JU';
    return null;
  }
  // the symbol the station data gives a line of this name and operator (names LINE_SYMBOLS does not
  // know: 西武有楽町線 SI, 東急新横浜線 SH, 横浜市営地下鉄ブルーライン B …). Matched with or without the
  // "JR" prefix the feed adds. After LINE_SYMBOLS: the data has a few wrong (JR常磐線 says JL).
  const osmLineCache = new Map();
  function osmLine(name, company, withRef = false) {
    if (!stationsData || !name) return null;
    const key = `${name}|${company || ''}|${withRef}`;
    if (osmLineCache.has(key)) return osmLineCache.get(key);
    const bare = name.replace(/^JR\s?/, ''), op = jrCompany(String(company || '').normalize('NFKC'));
    const same = stationsData.lines.filter((L) => (!withRef || L.ref) && (L.n === name || L.n === bare || L.n === `JR${bare}`));
    const L = same.find((x) => !op || op === 'JR' || jrCompany(x.op) === op) || (same.length === 1 && (!op || op === 'JR') ? same[0] : null);
    osmLineCache.set(key, L || null);
    return L || null;
  }
  const osmRef = (name, company) => osmLine(name, company, true)?.ref || null;
  const whitish = (c) => { const h = cssHex(c); if (!h) return false; const n = parseInt(h.slice(1), 16); return (n >> 16) > 235 && ((n >> 8) & 255) > 235 && (n & 255) > 235; };
  const JR_BRAND_COLORS = { JR東日本: '#008803', JR東海: '#F77321', JR西日本: '#0072BC', JR九州: '#E60012', JR北海道: '#3CB371', JR四国: '#00ACD1' };
  // main colour of the Tokyo marks (read from the files); used only for a ride without a colour of its
  // own: the Tokyo feeds give their official colours, and a mark's main colour is not always the line's
  const TOKYO_MARK_COLORS = {
    'metro-G': '#FF9500', 'metro-M': '#F62E36', 'metro-H': '#B5B5AC', 'metro-T': '#009BBF', 'metro-C': '#00BB85', 'metro-Y': '#C1A470',
    'metro-Z': '#8F76D6', 'metro-N': '#00AC9B', 'metro-F': '#9C5E31', 'toei-A': '#EC6E65', 'toei-I': '#006AB8', 'toei-S': '#B0BF1E',
    'toei-E': '#CE045B', 'toei-NT': '#69B444', 'toei-SA': '#D75B80', 'keio-KO': '#D5007F', 'keio-IN': '#103675', 'keisei-KS': '#005AAA',
    'tobu-TS': '#006CBA', 'tobu-TI': '#E61919', 'tobu-TN': '#F5A200', 'tobu-TJ': '#00428E', 'tobu-TD': '#40B4E5', 'tokyu-TY': '#DA0042',
    'tokyu-DT': '#00AA8D', 'tokyu-MG': '#009CD3', 'tokyu-OM': '#F18C43', 'tokyu-IK': '#EE86A8', 'tokyu-TM': '#AE0079', 'odakyu-OH': '#0D82C7',
    'odakyu-OE': '#0085CE', 'odakyu-OT': '#0085CE', 'sotetsu-SO': '#0071C1', 'rinkai-R': '#89C6CB', 'yurikamome-U': '#1662B8', 'monorail-MO': '#26326A',
  };
  // JR West's trains come named after their line's letter: "Ｑ大和路快速353号" is the 大和路線 (Q)
  const LINE_LETTER = /^[A-ZＡ-Ｚ](?=[㐀-鿿])/;

  // ── line symbols and colours outside Tokyo ──
  // Tokyo rides carry their symbol (station numbers, LINE_SYMBOLS). Elsewhere many come without one
  // (lines whose stops have no codes, numbered feeds) or with the plain default colour. The lines the
  // station data has wrong or not at all are named here with their official symbol (and colour where
  // the data lacks it); every other line takes ref / colour from the station data (OpenStreetMap)
  // for the line both stations share. Named trains (はるか, のぞみ) have no line symbol.
  const JR_WEST = /^JR$|JR西日本|西日本旅客|アーバンネットワーク/; // (アーバンネットワーク: JR West's name for its Osaka lines, in some OSM lines)
  const OFFICIAL_LINES = [
    [JR_WEST, /琵琶湖線|京都線|神戸線/, 'A', '#0072BC'], [JR_WEST, /湖西線/, 'B', '#00B2E5'], [JR_WEST, /草津線/, 'C', '#6AB52E'],
    [JR_WEST, /奈良線/, 'D', '#BA7C31'], [JR_WEST, /嵯峨野線|山陰(本)?線/, 'E', '#7785C2'], [JR_WEST, /おおさか東線/, 'F', '#447694'],
    [JR_WEST, /宝塚線|福知山線/, 'G', '#F6A800'], [JR_WEST, /東西線|学研都市線|片町線/, 'H', '#EE3689'], [JR_WEST, /加古川線/, 'I', null],
    [JR_WEST, /播但線/, 'J', null], [JR_WEST, /舞鶴線/, 'L', null], [JR_WEST, /大阪環状線/, 'O', '#E80000'],
    [JR_WEST, /ゆめ咲線|桜島線/, 'P', '#2D4D9A'], [JR_WEST, /大和路線|関西(本)?線/, 'Q', '#02AD73'], [JR_WEST, /阪和線/, 'R', '#F79C1F'],
    [JR_WEST, /関西空港線/, 'S', '#007AC2'], [JR_WEST, /和歌山線/, 'T', null], [JR_WEST, /万葉まほろば線|桜井線/, 'U', '#D02332'],
    [JR_WEST, /きのくに線|紀勢(本)?線/, 'W', null],
    ...OSAKA_METRO_LINES.map(({ pattern, ref, c }) => [OSAKA_METRO, pattern, ref, c]), [/北大阪急行/, /./, 'M', '#E5171F'], // (北急 runs on as the 御堂筋線, M numbers)
    [/仙台市/, /南北線/, 'N', '#1E9E5A'], [/仙台市/, /東西線/, 'T', '#2EA7E0'],
    [/南海/, /./, 'NK', null], [/京阪/, /./, 'KH', null],
  ];
  const CSS_COLOURS = { blue: '#0000FF', orangered: '#FF4500', gray: '#808080', grey: '#808080', green: '#008000', yellow: '#FFFF00',
    orange: '#FFA500', deepskyblue: '#00BFFF', seagreen: '#2E8B57', mediumseagreen: '#3CB371', red: '#FF0000' };
  const colourHex = (c) => cssHex(c) || CSS_COLOURS[String(c || '').toLowerCase()] || null;
  // { sym, color, strict, named } for a ride, or null (named: from OFFICIAL_LINES, so its symbol wins over
  // one the station data gave before; strict: an official colour that wins over the feed's)
  function officialStyle(s) {
    const name = String(s.line || '').normalize('NFKC');
    let op = String(s.company || '').normalize('NFKC');
    if (op === 'JR') op = jrNear(s.fromCoord) || jrNear(s.toCoord) || op;
    const tram = /広島電鉄(\d)号線/.exec(name); // Hiroden routes go by number
    if (tram) return { sym: tram[1], color: null, named: true };
    const hits = OFFICIAL_LINES.filter(([o, l]) => o.test(op) && l.test(name));
    if (hits.length) {
      // "JR京都線・JR宝塚線": the symbol most of the lines both stations share carry says which
      let pick = hits[0];
      if (hits.length > 1) {
        const votes = sharedLines(s.from, s.fromCoord, s.to, s.toCoord).map((L) => L.ref);
        pick = hits.map((x) => [x, votes.filter((r) => r === x[2]).length]).sort((p, q) => q[1] - p[1])[0][0];
      }
      const [, , sym, color] = pick;
      return { sym, color, strict: !!color, named: true };
    }
    if (PAID_TRAINS.test(name) || /\d+号$/.test(name)) return null;
    const L = lineBetween(s.from, s.fromCoord, s.to, s.toCoord, s.company, s.color);
    if (L && !L.through) return { sym: L.ref || null, color: colourHex(L.c) };
    // a train running onto another operator's tracks (Osaka Metro 堺筋線 → 阪急) shares no line with
    // where it ends: the operator's line where it was boarded, the one nearest the feed's colour.
    // Only when the end is a station of the data too: a tram stop named like the subway station
    // beside it (札幌 すすきの) is not on the subway.
    if (!stationsNamed(s.to, s.toCoord).some((st) => st[5].length)) return null; // (the national data has tram stops too)
    const own = stationsNamed(s.from, s.fromCoord).flatMap((st) => st[5]).map((i) => stationsData.lines[i])
      .filter((x) => jrCompany(x.op) === jrCompany(op) && x.ref);
    const best = own.sort((x, y) => hexDist(x.c, s.color) - hexDist(y.c, s.color))[0];
    return best ? { sym: best.ref, color: colourHex(best.c) } : null;
  }
  // Applied once to a fetched or stored route as it is drawn (so routes kept from before get it too).
  // The ride's solid path is recoloured with it: rides and solid paths come in the same order.
  const STYLE_VER = 5; // Repair operator-only Osaka Metro labels in saved routes.
  let stationsWanted = false;
  function styleRoute(o) {
    if (!o || o.provider !== 'transitous' || o.styled === STYLE_VER) return;
    if (!stationsData && !stationsWanted) {
      stationsWanted = true;
      loadStations().then((d) => d && scheduleRender());
    }
    const styleSteps = (steps, paths) => {
      const solid = (paths || []).filter((p) => p.style === 'solid');
      let k = 0;
      for (const s of steps || []) {
        if (s.kind !== 'rail') continue;
        const path = solid[k++];
        if (s.bus || s.flight) continue;
        const recolor = (c) => { s.color = c; if (path) path.color = c; };
        if (OSAKA_METRO.test(s.company || '') && genericOsakaLine(s.line)) {
          const line = osakaMetroLine([s.from, s.to], [s.fromCoord, s.toCoord], null, s.ttTrip?.rc || s.color);
          if (line) {
            s.oldOsakaLine = s.line;
            s.line = line.n;
            s.sym = line.ref;
            if (s.fromNo?.s !== line.ref) s.fromNo = null;
            if (s.toNo?.s !== line.ref) s.toNo = null;
            recolor(line.c);
          }
        }
        if (!stationsData) continue;
        const st = officialStyle(s);
        if (st) {
          const own = s.fromNo || s.toNo || LINE_SYMBOLS.some(([re]) => re.test(String(s.line || '').normalize('NFKC'))) || LINE_LETTER.test(String(s.line || '').normalize('NFKC'));
          if (st.sym && !own && (st.named || !s.sym)) s.sym = st.sym;
          if (st.color && (!s.color || s.color === COLORS.rail || (st.strict && hexDist(s.color, st.color) >= 90))) recolor(st.color);
        }
        // a ride with an official mark takes the mark's colour, so chip, line and mark agree
        const key = lineIconKey(s), markColor = ICON_COLORS[key];
        if (markColor && (!s.color || hexDist(s.color, markColor) >= 40)) recolor(markColor);
        // no colour of its own (none, the default, near white: the 常磐快速線 ring was empty): the colour
        // of its mark, then the JR colour table, then the station data's colour for that line
        else if (!s.color || s.color === COLORS.rail || whitish(s.color)) {
          const sym = lineSymbol(s);
          const c = TOKYO_MARK_COLORS[key] || (sym && JR_COLORS[sym]) || colourHex(osmLine(String(s.line || '').normalize('NFKC'), s.company)?.c)
            || JR_BRAND_COLORS[jrCompany(rideOperator(s))]; // a JR line with no symbol (外房線): its company's colour
          if (c) recolor(c);
          else if (whitish(s.color)) recolor(COLORS.rail); // never a white ring on a white card
        }
        // a station number the feed left out or gave of another line (codeNear)
        if (!s.fromNo || !s.toNo) {
          const sym = lineSymbol(s);
          if (sym) { s.fromNo ||= codeNear(sym, s.fromCoord, s, s.from); s.toNo ||= codeNear(sym, s.toCoord, s, s.to); }
        }
      }
    };
    styleSteps(o.steps, o.paths);
    for (const t of o.times || []) styleSteps(t.steps, t.paths);
    if (stationsData) o.styled = STYLE_VER;
  }
  // Two-letter symbols (JR "JY", private "KS") use a rounded square like JR East signs; one-letter
  // Metro / Toei symbols use the round mark.
  // Official line symbols (public domain, from Wikimedia Commons) live in icons/lines/, see CREDITS.md
  // there. A symbol letter alone is ambiguous across operators (Osaka Metro also uses "M"), so the
  // operator has to match too.
  const LINE_ICON_SETS = [
    { re: /東京メトロ|東京地下鉄/, prefix: 'metro', syms: ['G', 'M', 'H', 'T', 'C', 'Y', 'Z', 'N', 'F'] },
    { re: /都営|東京都交通局|日暮里・舎人|都電|さくらトラム/, prefix: 'toei', syms: ['A', 'I', 'S', 'E', 'NT', 'SA'] },
    { re: /^JR|JR東日本|東日本旅客鉄道/, prefix: 'jr', syms: ['JY', 'JC', 'JB', 'JK', 'JA', 'JS', 'JE', 'JJ', 'JT', 'JO', 'JU', 'JH', 'JN', 'JL', 'JM', 'JI'] },
    { re: /京成|成田スカイアクセス/, prefix: 'keisei', syms: ['KS'] },
    { re: /京急|京浜急行/, prefix: 'keikyu', syms: ['KK'] },
    { re: /京王/, prefix: 'keio', syms: ['KO', 'IN'] },
    { re: /東武/, prefix: 'tobu', syms: ['TS', 'TI', 'TN', 'TJ', 'TD'] },
    { re: /東急/, prefix: 'tokyu', syms: ['TY', 'DT', 'MG', 'OM', 'IK', 'TM'] },
    { re: /小田急/, prefix: 'odakyu', syms: ['OH', 'OE', 'OT'] },
    { re: /東京モノレール/, prefix: 'monorail', syms: ['MO'] },
    { re: /りんかい|東京臨海/, prefix: 'rinkai', syms: ['R'] },
    { re: /ゆりかもめ/, prefix: 'yurikamome', syms: ['U'] },
    { re: /相鉄|相模鉄道/, prefix: 'sotetsu', syms: ['SO'] },
    { re: /つくばエクスプレス|首都圏新都市/, prefix: 'tx', syms: ['TX'] },
    { re: /北総/, prefix: 'hokuso', syms: ['HS'] },
  ];
  function lineIcon(s) {
    const key = lineIconKey(s);
    return key ? `icons/lines/${key}.svg` : null;
  }
  // Marks outside Tokyo (icons/lines, see CREDITS.md there), chosen by the ride's operator (the per-trip
  // feed's plain "JR" told apart by the station data, jrNear) and symbol; a few by line name, where one
  // symbol has a mark per line (阪急 HK) or the marks are pictures (南海).
  const JRW_KINKI = /琵琶湖|京都線|神戸線|湖西|草津|奈良線|嵯峨野|山陰|おおさか東|宝塚|福知山|東西線|学研都市|片町|加古川|播但|舞鶴|環状|ゆめ咲|桜島|大和路|関西|阪和|和歌山|万葉まほろば|桜井|きのくに|紀勢/;
  const REGION_ICON_SETS = [
    // the Kinki letters only (Hiroshima and Okayama reuse them): boarded inside the Kinki box, or a Kinki line name
    { op: /JR西日本|西日本旅客/, line: JRW_KINKI, area: [33.4, 35.8, 134.4, 136.5], prefix: 'jrw', syms: 'ABCDEFGHIJKLOPQRSTUVW'.split('') },
    { op: /JR東海|東海旅客/, prefix: 'jrc', syms: ['CA', 'CE', 'CF', 'CG', 'CI', 'CJ'] },
    { op: /JR九州|九州旅客|JR Kyushu/, prefix: 'jrk', syms: 'ABCDEFGHIJK'.split('').map((x) => `J${x}`) },
    { op: /Osaka Metro|大阪市高速/, prefix: 'osakametro', syms: 'MTYCSKNIP'.split('') },
    { op: /^京都市/, prefix: 'kyoto', syms: ['K', 'T'] },
    { op: /^神戸市/, prefix: 'kobe', syms: ['S', 'K'] },
    { op: /^名古屋市/, prefix: 'nagoya', syms: ['H', 'M', 'E', 'T', 'S', 'K'] },
    { op: /^札幌市/, prefix: 'sapporo', syms: ['N', 'T', 'H'] },
    { op: /^福岡市/, prefix: 'fukuoka', syms: ['K', 'H', 'N'] },
    { op: /近畿日本|近鉄|Kintetsu/, prefix: 'kintetsu', syms: 'ABCDEFGHIJKLMNOPYZ'.split('') },
    { op: /名古屋鉄道|名鉄/, prefix: 'meitetsu', syms: ['NH', 'TA', 'KC', 'IY', 'BS', 'TB', 'GN', 'MY', 'TT', 'KM', 'CH', 'TH', 'ST', 'HM', 'KG', 'MU', 'TK'] },
    { op: /阪神電気|阪神電鉄/, prefix: 'hanshin', syms: ['HS'] },
    { op: /京阪/, prefix: 'keihan', syms: ['KH'] },
    { op: /阪急/, syms: ['HK'], file: (n) => (/宝塚|箕面/.test(n) ? 'hankyu-takarazuka' : /京都|千里|嵐山/.test(n) ? 'hankyu-kyoto' : 'hankyu-kobe') },
    { op: /南海/, syms: ['NK'], file: (n) => (/高野|汐見橋/.test(n) ? 'nankai-koya' : /泉北/.test(n) ? 'nankai-semboku' : /空港|ラピート/.test(n) ? 'nankai-airport' : 'nankai-main') },
  ];
  const OTHER_JR = /JR(西日本|東海|九州|北海道|四国)|(西日本|東海|九州|北海道|四国)旅客|JR Kyushu/;
  function rideOperator(s) {
    const op = String(s.company || '').normalize('NFKC');
    return op === 'JR' && stationsData ? jrNear(s.fromCoord) || jrNear(s.toCoord) || op : op;
  }
  // A named train with a mark of its own, used before any line symbol (N'EX runs over the JO / JS lines
  // and the per-trip feed gives it no symbol at all)
  // The shinkansen take the mark of the JR company that runs them (icons/lines/shinkansen-*.svg):
  // by the line's name, else by the train's name (のぞみ …), else by the company where it is boarded.
  // (Commons has the mark per company, as the station signs use: JR East, Central, West, Kyushu,
  // Hokkaido. Every shinkansen line maps to one: 東北·上越·山形·秋田 JR East, 北陸 JR East up to
  // 上越妙高 and JR West beyond, 東海道 JR Central, 山陽 JR West, 九州·西九州 JR Kyushu, 北海道 JR Hokkaido.)
  const SHINKANSEN_BY_NAME = [[/東海道新幹線|のぞみ|ひかり|こだま/, 'jrc'], [/山陽新幹線/, 'jrw'],
    [/九州新幹線|西九州新幹線|みずほ|さくら|つばめ|かもめ/, 'jrk'], [/北海道新幹線/, 'jrh'],
    [/東北新幹線|上越新幹線|山形新幹線|秋田新幹線|はやぶさ|はやて|やまびこ|なすの|こまち|つばさ|とき|たにがわ/, 'jre'], [/つるぎ/, 'jrw']];
  const SHINKANSEN_BY_OP = { JR東海: 'jrc', JR西日本: 'jrw', JR九州: 'jrk', JR北海道: 'jrh' };
  function trainMark(s) {
    const name = String(s.line || '').normalize('NFKC');
    if (/成田エクスプレス|N'?EX\b/.test(name)) return 'jr-NEX';
    if (!s.highspeed && !/新幹線/.test(name)) return null;
    // 北陸新幹線 / かがやき・はくたか・あさま: JR East east of 上越妙高 (138.27°E), JR West west of it
    const hokuriku = /北陸新幹線|かがやき|はくたか|あさま/.test(name) && s.fromCoord ? (s.fromCoord[1] > 138.27 ? 'jre' : 'jrw') : null;
    const by = hokuriku || SHINKANSEN_BY_NAME.find(([re]) => re.test(name))?.[1] || SHINKANSEN_BY_OP[jrCompany(rideOperator(s))] || 'jre';
    return `shinkansen-${by}`;
  }
  function lineIconKey(s) {
    const train = trainMark(s);
    if (train) return train;
    const sym = lineSymbol(s);
    if (!sym) return null;
    const op = rideOperator(s), name = String(s.line || '').normalize('NFKC');
    const inArea = (a) => !!s.fromCoord && s.fromCoord[0] > a[0] && s.fromCoord[0] < a[1] && s.fromCoord[1] > a[2] && s.fromCoord[1] < a[3];
    const reg = REGION_ICON_SETS.find((x) => x.op.test(op) && x.syms.includes(sym) && (!x.line || (x.area && s.fromCoord ? inArea(x.area) : x.line.test(name))));
    if (reg) return reg.file ? reg.file(name) : `${reg.prefix}-${sym}`;
    const who = `${s.line || ''} ${s.company || ''}`.normalize('NFKC');
    // the JR East marks are for JR East: 九州 JA (鹿児島本線) is not the 埼京線
    const set = LINE_ICON_SETS.find((x) => x.re.test(who) && x.syms.includes(sym) && !(x.prefix === 'jr' && OTHER_JR.test(op)));
    return set ? `${set.prefix}-${sym}` : null;
  }
  // the main colour of each mark above (read from the files), for the ride's chip and line on the map
  const ICON_COLORS = {
    'jrw-A': '#0071BE', 'jrw-B': '#00A7E3', 'jrw-C': '#60AD3B', 'jrw-D': '#BD7D19', 'jrw-E': '#7C86C1', 'jrw-F': '#3B7293',
    'jrw-G': '#FCC800', 'jrw-H': '#E73082', 'jrw-I': '#00A684', 'jrw-J': '#B1184B', 'jrw-K': '#E9451B', 'jrw-L': '#FF8E1F',
    'jrw-O': '#E73042', 'jrw-P': '#0B318E', 'jrw-Q': '#00A469', 'jrw-R': '#FF8E1F', 'jrw-S': '#0071BE', 'jrw-T': '#F3A8BE',
    'jrw-U': '#CF1225', 'jrw-V': '#4C3A93', 'jrw-W': '#00A6BF',
    'jrc-CA': '#F6861F', 'jrc-CE': '#8C5A38', 'jrc-CF': '#327198', 'jrc-CG': '#9E1813', 'jrc-CI': '#C8BA45', 'jrc-CJ': '#16B68F',
    'jrk-JA': '#E8373D', 'jrk-JB': '#E8373D', 'jrk-JC': '#F8B500', 'jrk-JD': '#008CD6', 'jrk-JE': '#008CD6', 'jrk-JF': '#008CD6',
    'jrk-JG': '#1EAC4B', 'jrk-JH': '#F8B500', 'jrk-JI': '#BC6E1B', 'jrk-JJ': '#92308D', 'jrk-JK': '#92308D',
    'osakametro-M': '#E5171F', 'osakametro-T': '#660066', 'osakametro-Y': '#0078BA', 'osakametro-C': '#019A66', 'osakametro-S': '#E44D93',
    'osakametro-K': '#814721', 'osakametro-N': '#A9CC51', 'osakametro-I': '#EE7B1A', 'osakametro-P': '#00A0DE',
    'kyoto-K': '#3BB270', 'kyoto-T': '#FF4400', 'kobe-S': '#00A384', 'kobe-K': '#00469B',
    'nagoya-H': '#FAB123', 'nagoya-M': '#B074D6', 'nagoya-E': '#B074D6', 'nagoya-T': '#009BBF', 'nagoya-S': '#C92F44', 'nagoya-K': '#EC78B4',
    'sapporo-N': '#00947F', 'sapporo-T': '#FFA500', 'sapporo-H': '#0080FF', 'fukuoka-K': '#EE5511', 'fukuoka-H': '#0077CC', 'fukuoka-N': '#00936B',
    'kintetsu-A': '#C22047', 'kintetsu-B': '#E7A61A', 'kintetsu-C': '#65C03A', 'kintetsu-D': '#2E89D9', 'kintetsu-E': '#1B3DB0',
    'kintetsu-F': '#008446', 'kintetsu-G': '#C22047', 'kintetsu-H': '#E7A61A', 'kintetsu-I': '#E7A61A', 'kintetsu-J': '#2E89D9',
    'kintetsu-K': '#1B3DB0', 'kintetsu-L': '#1B3DB0', 'kintetsu-M': '#00B1BB', 'kintetsu-N': '#008446', 'kintetsu-O': '#008446',
    'kintetsu-P': '#008446', 'kintetsu-Y': '#B1865B', 'kintetsu-Z': '#B1865B',
    'meitetsu-NH': '#C41721', 'meitetsu-TA': '#0068B6', 'meitetsu-KC': '#00A0E9', 'meitetsu-IY': '#008B41', 'meitetsu-BS': '#EA5504',
    'meitetsu-TB': '#EA5504', 'meitetsu-GN': '#654D9D', 'meitetsu-MY': '#9FAF2C', 'meitetsu-TT': '#9FAF2C', 'meitetsu-KM': '#E75297',
    'meitetsu-CH': '#717071', 'meitetsu-TH': '#D8A50F', 'meitetsu-ST': '#7F1084', 'meitetsu-HM': '#008B41', 'meitetsu-KG': '#008B41',
    'meitetsu-MU': '#654D9D', 'meitetsu-TK': '#D1031F',
    'hanshin-HS': '#1F64B1', 'keihan-KH': '#1D2088', 'hankyu-kobe': '#007AC2', 'hankyu-kyoto': '#34B580', 'hankyu-takarazuka': '#F1662B',
    'nankai-main': '#3B73C2', 'nankai-airport': '#534AA8', 'nankai-koya': '#378740', 'nankai-semboku': '#9BB43B',
  };

  // Station-number signs that exist on Commons as one file per station ("Tokyo Metro station G-19.svg").
  // Toei, JR and Keisei have none there, so they keep the drawn badge.
  const STATION_ICON_SETS = [
    { re: /東京メトロ|東京地下鉄/, name: 'Tokyo Metro station' },
    { re: /東武/, name: 'Tobu station' },
    { re: /京王/, name: 'Keio station' },
    { re: /小田急/, name: 'Odakyu station' },
  ];
  const commonsFile = (file, px) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/ /g, '_'))}?width=${px}`;

  // An <img> that swaps itself for the drawn fallback if the file can't be loaded.
  function iconOr(src, alt, cls, fallback) {
    return h('img', {
      class: cls, src, alt, title: alt, loading: 'lazy', decoding: 'async',
      onerror: (e) => e.currentTarget.replaceWith(fallback()),
    });
  }

  // Always returns a mark (an empty ring when the symbol is unknown) so every ride's text starts
  // at the same column.
  // the line's symbol in a ring of its colour; a line with neither symbol nor operator logo gets the
  // first letter of its name, never an empty ring
  function drawnMark(s) {
    let sym = lineSymbol(s) || '';
    if (!sym) {
      const n = String(koOf(cleanName(s.line || '', 'line'), 'line') || cleanName(s.line || '', 'line'))
        .replace(OPERATOR_PREFIX, '').replace(/^JR\s*/, '').trim();
      sym = [...n][0] || '';
    }
    return h('span', { class: `lmark${sym.length > 1 ? ' sq' : ''}`, style: `--c:${s.color}`, 'aria-hidden': 'true' }, sym);
  }
  // ── flights ──
  // NAVITIME's domestic flights carry no airline or flight number ("航空各社"), estimated times and
  // the full list fare, so the step says so and links to Google Flights for that day's real flights.
  const FLIGHT_COLOR = '#2f6fd6';
  const AIRPORTS = [
    [/羽田/, 'HND', '하네다 공항'], [/成田/, 'NRT', '나리타 공항'], [/伊丹|大阪国際/, 'ITM', '이타미 공항'], [/関西/, 'KIX', '간사이 공항'],
    [/中部/, 'NGO', '주부 공항'], [/県営名古屋|小牧/, 'NKM', '나고야 고마키 공항'], [/神戸/, 'UKB', '고베 공항'], [/福岡/, 'FUK', '후쿠오카 공항'],
    [/北九州/, 'KKJ', '기타큐슈 공항'], [/新千歳/, 'CTS', '신치토세 공항'], [/丘珠/, 'OKD', '오카다마 공항'], [/那覇/, 'OKA', '나하 공항'],
    [/鹿児島/, 'KOJ', '가고시마 공항'], [/宮崎/, 'KMI', '미야자키 공항'], [/熊本/, 'KMJ', '구마모토 공항'], [/長崎/, 'NGS', '나가사키 공항'],
    [/大分/, 'OIT', '오이타 공항'], [/佐賀/, 'HSG', '사가 공항'], [/広島/, 'HIJ', '히로시마 공항'], [/岡山/, 'OKJ', '오카야마 공항'],
    [/山口宇部/, 'UBJ', '야마구치우베 공항'], [/出雲/, 'IZO', '이즈모 공항'], [/米子/, 'YGJ', '요나고 공항'], [/松山/, 'MYJ', '마쓰야마 공항'],
    [/高松/, 'TAK', '다카마쓰 공항'], [/高知/, 'KCZ', '고치 공항'], [/徳島/, 'TKS', '도쿠시마 공항'], [/仙台/, 'SDJ', '센다이 공항'],
    [/新潟/, 'KIJ', '니가타 공항'], [/小松/, 'KMQ', '고마쓰 공항'], [/富山/, 'TOY', '도야마 공항'], [/静岡/, 'FSZ', '시즈오카 공항'],
    [/秋田/, 'AXT', '아키타 공항'], [/青森/, 'AOJ', '아오모리 공항'], [/花巻/, 'HNA', '하나마키 공항'], [/山形/, 'GAJ', '야마가타 공항'],
    [/函館/, 'HKD', '하코다테 공항'], [/旭川/, 'AKJ', '아사히카와 공항'], [/釧路/, 'KUH', '구시로 공항'], [/帯広/, 'OBO', '오비히로 공항'],
    [/女満別/, 'MMB', '메만베쓰 공항'], [/稚内/, 'WKJ', '왓카나이 공항'], [/石垣/, 'ISG', '이시가키 공항'], [/宮古/, 'MMY', '미야코 공항'],
    [/奄美/, 'ASJ', '아마미 공항'], [/南紀白浜/, 'SHM', '난키시라하마 공항'], [/庄内/, 'SYO', '쇼나이 공항'], [/能登/, 'NTQ', '노토 공항'],
  ];
  const airportOf = (ja) => {
    const n = String(ja || '').normalize('NFKC').replace(/\(空路\)/, '');
    const hit = AIRPORTS.find(([re]) => re.test(n));
    return hit ? { code: hit[1], ko: hit[2], ja: n.replace(/^\[[^\]]*\]/, '').trim() } : null;
  };
  const airportLabel = (ja) => {
    const a = airportOf(ja);
    return a ? h('span', null, a.ko, ' ', h('span', { class: 'ja' }, `(${a.ja})`)) : jk(ja, 'station');
  };
  function flightsLink(s, depMs) {
    const a = airportOf(s.from), b = airportOf(s.to);
    if (!a || !b) return null;
    const date = depMs != null ? fmtIsoJst(depMs).slice(0, 10) : '';
    const q = `Flights from ${a.code} to ${b.code}${date ? ` on ${date}` : ''}`;
    return h('a', { href: `https://www.google.com/travel/flights?hl=ko&q=${encodeURIComponent(q)}`, target: '_blank', rel: 'noopener' },
      '실제 항공편·가격 보기', icon('ext'));
  }
  const planeMark = () => h('span', { class: 'mode-ico plane', 'aria-hidden': 'true' }, icon('plane'));

  const busMark = () => h('span', { class: 'mode-ico bus', 'aria-hidden': 'true' }, icon('bus'));
  // bus stop: Korean reading from the stop's kana + the Japanese name ("마쓰시마산초메 (松島三丁目)")
  // Korean for a stop / destination name without kana: "銀座四丁目" → 긴자 4초메, "新豊洲駅前" → 신토요스역 앞
  const KNUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  function kanjiNum(x) {
    if (/^\d+$/.test(x)) return Number(x);
    let n = 0, cur = 0;
    for (const c of x) { if (c === '十') { n += (cur || 1) * 10; cur = 0; } else if (KNUM[c]) cur = KNUM[c]; else return null; }
    return n + cur;
  }
  const PLACE_ENDS = [['駅前', '역 앞'], ['駅入口', '역 입구'], ['駅東口', '역 동쪽 출구'], ['駅西口', '역 서쪽 출구'], ['駅南口', '역 남쪽 출구'],
    ['駅北口', '역 북쪽 출구'], ['駅', '역'], ['入口', ' 입구'], ['交差点', ' 교차로'], ['公園', ' 공원'], ['橋', '바시'], ['前', ' 앞']];
  function koPlace(ja) {
    const n = String(ja || '').normalize('NFKC').replace(/\s+/g, '').trim();
    if (!n) return null;
    const ok = (x) => (x && !N.hasJapanese(x) ? x : null);
    const m = /^(.+?)([一二三四五六七八九十]+|\d+)丁目(.*)$/.exec(n);
    if (m) {
      const head = koPlace(m[1]), num = kanjiNum(m[2]), tail = m[3] ? koPlace(m[3]) : '';
      if (head && num && tail != null) return `${head} ${num}초메${tail ? ` ${tail}` : ''}`;
    }
    // "品川駅高輪口" → 시나가와역 다카나와 출구
    const ex = /^(.+?)駅(.+口)$/.exec(n);
    if (ex) { const st = koPlace(ex[1]), g = ok(N.gateKo(ex[2], learned)); if (st && g) return `${st}역 ${g}`; }
    const whole = ok(regionalKo(n)) || ok(koOf(cleanName(n, 'station'), 'station'));
    if (whole) return whole;
    for (const [suf, ko] of PLACE_ENDS) {
      if (n.length > suf.length && n.endsWith(suf)) { const head = koPlace(n.slice(0, -suf.length)); if (head) return `${head}${ko}`; }
    }
    return null;
  }

  function busStopLabel(ja, kana) {
    // common endings read as words: 渋谷駅前 → 시부야역 앞, スカイツリー駅入口 → … 역 입구
    const END = [[/えきまえ$/, '역 앞'], [/えきいりぐち$/, '역 입구'], [/えきにしぐち$/, '역 서쪽 출구'],
      [/えきひがしぐち$/, '역 동쪽 출구'], [/えきみなみぐち$/, '역 남쪽 출구'], [/えききたぐち$/, '역 북쪽 출구'], [/えき$/, '역']];
    // some readings carry the ward in brackets, a few cut short: "いなりじんじゃまえ（えどがわく）"
    kana = kana ? String(kana).normalize('NFKC').replace(/\s*\(.*$/, '').trim() : kana;
    const end = kana && END.find(([re]) => re.test(kana));
    const head = kana ? N.kanaToHangul(end ? kana.replace(end[0], '') : kana) : null;
    const ko = head != null ? head + (end ? end[1] : '') : koPlace(ja);
    return ko ? h('span', null, ko, ' ', h('span', { class: 'ja' }, `(${ja})`), ' 정류장') : h('span', null, ja, ' 정류장');
  }

  function lineMark(s) {
    if (s.bus) return busMark();
    if (s.flight) return planeMark();
    const src = lineIcon(s);
    if (src) return iconOr(src, lineSymbol(s), 'lmark-img', () => drawnMark(s));
    const logo = !lineSymbol(s) && operatorLogoKey(s);
    return logo ? iconOr(logo, '', 'lmark-img', () => drawnMark(s)) : drawnMark(s);
  }
  // A ride with no line symbol (named trains: はるか) shows its operator's logo instead of an empty
  // ring. The per-trip feed names every JR company just "JR": which one comes from the station data
  // where the ride starts or ends (loaded once on demand, then the cards are drawn again).
  let jrLookupTried = false;
  function operatorLogoKey(s) {
    let op = String(s.company || '').normalize('NFKC');
    if (op === 'JR') {
      if (!stationsData) {
        if (!jrLookupTried) { jrLookupTried = true; loadStations().then((d) => d && scheduleRender()); }
        return null;
      }
      op = jrNear(s.fromCoord) || jrNear(s.toCoord) || op;
    }
    // the mark's file (operators.js), or null
    return O.identify(op, { knownOnly: true }).find((x) => x.logo)?.logo || null;
  }
  function jrNear(c) {
    if (!c) return null;
    for (const st of stationsData.stations) {
      if (haversine({ lat: c[0], lng: c[1] }, { lat: st[3], lng: st[4] }) > 400) continue;
      for (const i of st[5]) { const op = stationsData.lines[i]?.op || ''; if (/旅客鉄道/.test(op)) return jrCompany(op); }
    }
    return null;
  }
  function drawnBadge(no, color) {
    return h('span', { class: `stno${no.s.length > 1 ? ' sq' : ''}`, style: `--c:${color}`, title: `역 번호 ${no.s}${no.n}` },
      h('span', { class: 'stno-s' }, no.s), h('span', { class: 'stno-n' }, no.n));
  }
  function stationBadge(no, color, s) {
    if (!no) return null;
    const who = `${s?.line || ''} ${s?.company || ''}`.normalize('NFKC');
    const set = STATION_ICON_SETS.find((x) => x.re.test(who));
    return set
      ? iconOr(commonsFile(`${set.name} ${no.s}-${no.n}.svg`, 48), `역 번호 ${no.s}${no.n}`, 'stno-img', () => drawnBadge(no, color))
      : drawnBadge(no, color);
  }

  // 普通 → 보통 … (the type NAVITIME gives each ride)
  const TRAIN_TYPES = {
    普通: '보통', 各駅停車: '각역정차', 各停: '각역정차', 快速: '쾌속', 急行: '급행', 準急: '준급', 特急: '특급',
    区間準急: '구간준급', 区間急行: '구간급행', 区間快速: '구간쾌속', 通勤快速: '통근쾌속', 通勤急行: '통근급행', 通勤特急: '통근특급',
    特別快速: '특별쾌속', 新快速: '신쾌속', 快速急行: '쾌속급행', 快速特急: '쾌속특급', 快特: '쾌특', エアポート快特: '에어포트 쾌특',
    通勤準急: '통근준급', 有料特急: '유료특급', ライナー: '라이너', 新幹線: '신칸센', 寝台特急: '침대특급',
    特快: '특쾌', 中央特快: '주오 특쾌', 青梅特快: '오메 특쾌', 通勤特快: '통근 특쾌',
  };
  // Whole names first; otherwise piece by piece: known words translated, katakana read
  // ("有料スカイライナー" → 유료 스카이라이너, "アクセス特急" → 액세스 특급).
  const TRAIN_WORDS = [['有料', '유료'], ['臨時', '임시'], ['直通', '직통'], ['区間', '구간'], ['通勤', '통근'], ['特別', '특별'],
    ['快速', '쾌속'], ['快特', '쾌특'], ['特快', '특쾌'], ['新幹線', '신칸센'], ['特急', '특급'], ['急行', '급행'], ['準急', '준급'], ['普通', '보통'], ['各駅停車', '각역정차'], ['各停', '각역정차'], ['新', '신']];
  // train names and loanwords as Koreans write them (the kana rules give "스카이라이나", "아쿠세스")
  const TRAIN_LOANS = [['スカイライナー', '스카이라이너'], ['モーニングライナー', '모닝 라이너'], ['イブニングライナー', '이브닝 라이너'],
    ['ホームライナー', '홈 라이너'], ['ライナー', '라이너'], ['アクセス', '액세스'], ['エアポート', '에어포트'], ['エクスプレス', '익스프레스'],
    ['スペーシア', '스페이시아'], ['ロマンスカー', '로맨스카'], ['ラピート', '라피트'], ['はるか', '하루카'], ['成田エクスプレス', '나리타 익스프레스'],
    ['シティライナー', '시티 라이너'], ['ひたち', '히타치'], ['ときわ', '도키와'], ['あずさ', '아즈사'], ['かいじ', '가이지'], ['リバティ', '리버티'],
    ['きぬ', '기누'], ['けごん', '게곤'], ['りょうもう', '료모'], ['ちちぶ', '지치부'], ['むさし', '무사시'], ['ラビュー', '라뷰'], ['TJライナー', 'TJ 라이너'],
    ['Sトレイン', 'S 트레인'], ['Qシート', 'Q 시트'], ['ウィング', '윙'], ['モーニング', '모닝'], ['イブニング', '이브닝']]
    .sort((x, y) => y[0].length - x[0].length);
  const trainTypeKo = (ja) => {
    const n = String(ja || '').normalize('NFKC').trim();
    if (!n) return '';
    if (TRAIN_TYPES[n]) return TRAIN_TYPES[n];
    const parts = [];
    let rest = n;
    while (rest) {
      const w = TRAIN_WORDS.find(([k]) => rest.startsWith(k));
      if (w) { parts.push(w[1]); rest = rest.slice(w[0].length); continue; }
      const loan = TRAIN_LOANS.find(([k]) => rest.startsWith(k));
      if (loan) { parts.push(loan[1]); rest = rest.slice(loan[0].length); continue; }
      const kana = /^[゠-ヿー]+/.exec(rest)?.[0];
      if (kana) { parts.push(N.kanaToHangul(kana) || kana); rest = rest.slice(kana.length); continue; }
      const k = N.ko(rest, learned);
      parts.push(k && !N.hasJapanese(k) ? k : rest);
      break;
    }
    const out = parts.join(' ');
    return N.hasJapanese(out) ? N.ko(n, learned) || out : out;
  };
  // what a train type means for the rider (tooltip)
  const trainTypeTip = (ja) => (/有料|ライナー|特急|新幹線/.test(ja)
    ? `${trainTypeKo(ja)}: 승차권 외에 특급권(좌석 지정권)이 필요한 열차`
    : trainTypeKo(ja));
  // "中・後" → 가운데·뒤쪽 칸, "1・2" → 1·2호차, "前" → 앞쪽 칸
  function getoffKo(ja) {
    const parts = String(ja || '').normalize('NFKC').split(/[・·,、]/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length) return '';
    if (parts.every((x) => /^\d+$/.test(x))) return `${parts.join('·')}호차`;
    const POS = { 前: '앞쪽', 中: '가운데', 後: '뒤쪽', 後ろ: '뒤쪽', 中央: '가운데' };
    return `${parts.map((x) => POS[x] || x).join('·')} 칸`;
  }

  // Departures of this ride in the other trips of the same route (they differ only in time): a
  // "시간표" button by the title, the list under the ride; picking one switches to that trip.
  const openRideTimes = new Set();
  function rideTimes(leg, s, b, part) {
    const r = leg.route;
    // Transitous rides: the button opens the station's full timetable for this line in a new tab
    if (part === 'button' && s.stopId && (s.routeId || s.ttTrip?.via)) {
      const shifted = s.dep ? parseIsoJst(s.dep) + (leg.shiftMs || 0) : null;
      // a timetable's day runs 03:00–03:00: a 00:30 train is on the day before's page, at "24:30"
      let date = '', at = '';
      if (shifted != null) {
        date = fmtIsoJst(shifted - 3 * 3600e3).slice(0, 10);
        const m = Math.round((shifted - jstMs(date, '00:00')) / MIN);
        at = `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
      }
      const q = new URLSearchParams({ stop: s.stopId, date, at, name: s.from || '', line: s.bus ? `${busCompanyKo(s)} ${busRouteKo(s.route, s.company)}` : s.line || '', color: s.color || '' });
      if (s.routeId) q.set('route', s.routeId);
      // per-trip feed: trains of this operator and colour that call where we get off
      else for (const [k, v] of Object.entries(s.ttTrip)) if (v) q.set(k, v);
      if (s.dirId != null) q.set('dir', s.dirId);
      q.set('embed', '1');
      // the same marks as the route card: official line mark, station number (S 09)
      if (s.bus) q.set('bus', '1');
      else {
        const icon = lineIcon(s), sym = lineSymbol(s);
        if (icon) q.set('icon', icon);
        if (sym) q.set('sym', sym);
        if (s.fromNo) {
          q.set('no', `${s.fromNo.s}-${s.fromNo.n}`);
          const who = `${s.line || ''} ${s.company || ''}`.normalize('NFKC');
          const set = STATION_ICON_SETS.find((x) => x.re.test(who));
          if (set) q.set('noimg', commonsFile(`${set.name} ${s.fromNo.s}-${s.fromNo.n}.svg`, 96));
        }
      }
      return h('button', { type: 'button', class: 'tt-btn', title: '이 역의 이 노선 하루 시간표',
        onclick: () => openTimetable(`timetable.html?${q}`, `${koPlace(s.from) || s.from || ''} · ${s.bus ? busRouteKo(s.route, s.company) : (koOf(cleanName(s.line, 'line'), 'line') || s.line)}`) }, '시간표');
    }
    return null;
    // (the earlier inline list of departures, kept unused below)
    // eslint-disable-next-line no-unreachable
    if (!r?.times || r.times.length < 2 || VIEW) return null;
    const k = r.steps.filter((x) => x.kind === 'rail').indexOf(s);
    if (k < 0) return null;
    const key = `${leg.key}#${k}`, open = openRideTimes.has(key);
    if (part === 'button') {
      return h('button', { type: 'button', class: `tt-btn${open ? ' on' : ''}`, 'aria-expanded': String(open),
        onclick: () => { if (open) openRideTimes.delete(key); else openRideTimes.add(key); render(); } }, '시간표');
    }
    if (!open) return null;
    const seen = new Set(), list = [];
    for (const t of r.times) {
      const ride = t.steps.filter((x) => x.kind === 'rail')[k];
      if (!ride?.dep || seen.has(ride.dep)) continue;
      seen.add(ride.dep);
      list.push({ dep: ride.dep, trip: t });
    }
    list.sort((x, y) => parseIsoJst(x.dep) - parseIsoJst(y.dep));
    const shift = leg.shiftMs || 0;
    return h('div', { class: 'ride-times' },
      h('span', { class: 'rt-label' }, `${koPlace(s.from) || s.from || ''} 출발`),
      list.map(({ dep, trip }) => h('button', {
        type: 'button', class: `dt${dep === s.dep ? ' on' : ''}`,
        title: `이 편으로: ${fmtHM(parseIsoJst(trip.arr) + shift)} 도착`,
        onclick: () => { b.routeTime = trip.dep; openRideTimes.delete(key); saveState(); render(); },
      }, fmtHM(parseIsoJst(dep) + shift))));
  }

  function stepLine(leg, s, b) {
    const shifted = (iso) => (iso && leg.depMs != null ? parseIsoJst(iso) + leg.shiftMs : null);
    const tdep = shifted(s.dep);
    const time = tdep != null ? h('span', { class: 't-step' }, fmtHM(tdep)) : null;
    if (s.bus) {
      const meta = [`${s.min ?? '?'}분`, s.stopsCount ? `정류장 ${s.stopsCount}개` : null, s.fare ? `운임 ${fmtYen(s.fare)}` : null].filter(Boolean);
      return legLine('step is-rail is-bus', h('div', { class: 't-ride' }, time, busMark()), railPiece('rail', s.color),
        h('div', { class: 'ride' },
          h('div', { class: 'ride-text' },
            h('div', { class: 'step-title' }, `${busCompanyKo(s)} `, h('b', { class: 'bus-no', style: `background:${s.color};color:${inkFor(s.color)}` }, busRouteKo(s.route, s.company)),
              busRouteKo(s.route, s.company) !== s.route && h('span', { class: 'ja' }, ` (${s.route})`), h('span', { class: 'ride-tags' }, rideTimes(leg, s, b, 'button'))),
            h('div', { class: 'step-stations' },
              h('span', { class: 'st' }, busStopLabel(s.from, s.fromKana)),
              h('span', { class: 'st' }, h('span', { class: 'st-arrow' }, '→'), busStopLabel(s.to, s.toKana))),
            h('div', { class: 'step-sub' }, meta.join(' · '), s.dest && h('span', null, ` · ${koPlace(s.dest) || s.dest}행`), ' · 시간표 기준')),
          rideTimes(leg, s, b, 'panel')));
    }
    if (s.flight) {
      const meta = [`비행 약 ${fmtDuration(s.min ?? 0)}`, '시각은 추정'];
      if (s.fare) meta.push(`정가 ${fmtYen(s.fare)} (할인 운임은 더 쌈)`);
      return legLine('step is-rail is-flight', h('div', { class: 't-ride' }, time, planeMark()), railPiece('rail', FLIGHT_COLOR),
        h('div', { class: 'ride' },
          h('div', { class: 'ride-text' },
            h('div', { class: 'step-title' }, '항공편'),
            h('div', { class: 'step-stations' },
              h('span', { class: 'st' }, airportLabel(s.from)),
              h('span', { class: 'st' }, h('span', { class: 'st-arrow' }, '→'), airportLabel(s.to))),
            h('div', { class: 'step-sub' }, meta.join(' · ')),
            h('div', { class: 'step-sub' }, '탑승 수속·보안 검색 시간은 따로 잡으세요', flightsLink(s, tdep) && ' · ', flightsLink(s, tdep)))));
    }
    if (s.kind === 'rail') {
      const meta = [`${s.min ?? '?'}분`];
      // 0 means the fare is counted on a later segment of the same operator (through fare)
      if (s.fare) meta.push(`운임 ${fmtYen(s.fare)}`);
      if (s.surcharge) meta.push(`특급권 ${fmtYen(s.surcharge)}`);
      // The line mark sits in the time column, just left of the coloured rail (as Google Maps does),
      // so the title, stations and details all start at the same x on the right.
      return legLine('step is-rail', h('div', { class: 't-ride' }, time, lineMark(s)), railPiece('rail', s.color),
        h('div', { class: 'ride' },
         h('div', { class: 'ride-text' },
           s.staySeated && h('div', { class: 'through-continue' }, '열차에 계속 탑승'),
           h('div', { class: 'step-title' }, s.sections ? '직통 열차' : jk(s.line, 'line', null, 'line-name'),
              // train type and the timetable button side by side at the right end of the title row
              h('span', { class: 'ride-tags' },
                s.trainType && !s.flight && h('span', { class: `ttype${/特|快|急|ライナー|新幹線/.test(s.trainType) ? ' fast' : ''}`, title: trainTypeTip(s.trainType) }, trainTypeKo(s.trainType)),
                rideTimes(leg, s, b, 'button'))),
            // badge + station name stay together so a wrap never separates them
           s.sections ? s.sections.map((part, i) => [
             i > 0 && h('div', { class: 'through-continue' }, `${koOf(part.from, 'station') || part.from}에서 열차에 계속 탑승`),
             h('div', { class: 'through-section' },
               h('div', { class: 'step-title', style: `--section-color:${part.color}` }, part.name),
               h('div', { class: 'step-sub' }, [koOf(part.from, 'station') || part.from,
                 '→', koOf(part.to, 'station') || part.to, part.min == null ? '' : `· ${part.min}분`].filter(Boolean).join(' '))),
           ]) : h('div', { class: 'step-stations' },
              h('span', { class: 'st' }, stationBadge(s.fromNo, s.color, s), jk(s.from || leg.a.name, 'station', s.fromCoord)),
              // the arrow travels with the arriving station when the line wraps
              h('span', { class: 'st' }, h('span', { class: 'st-arrow' }, '→'), stationBadge(s.toNo, s.color, s), jk(s.to || b.name, 'station', s.toCoord))),
            h('div', { class: 'step-sub' },
              meta.join(' · '),
              s.dest && h('span', { class: 'sep' }, ' · '), wayJk(s.dest),
               s.company && h('span', { class: 'sep' }, ' · '), companyKo(s.company)),
            s.getoff && h('div', { class: 'getoff', title: `내리는 역에서 출구·환승 통로가 가까운 칸 (${s.getoff})` },
              '내릴 때 편한 위치 ', h('b', null, getoffKo(s.getoff)))),
          rideTimes(leg, s, b, 'panel')));
    }
    // Walking and driving read like a ride: a mode icon left of the rail, a bold title, details below.
    const modeIcon = (kind) => h('span', { class: 'mode-ico', 'aria-hidden': 'true' }, icon(kind === 'drive' ? 'car' : 'walk'));
    if (s.kind === 'walk') {
      const where = s.to || s.gateway;
      return legLine('step is-walk', h('div', { class: 't-ride' }, time, modeIcon('walk')), railPiece('walk'),
        h('div', { class: 'ride-text' },
          h('div', { class: 'step-title' }, `도보 ${fmtDuration(s.min ?? 0)}`,
            s.exit && exitChip(s.exit)),
          (s.distanceM > 0 || where) && h('div', { class: 'step-sub' },
            s.distanceM > 0 && fmtDist(s.distanceM),
            s.to && h('span', null, s.distanceM > 0 ? ' → ' : '→ ', jk(s.to, 'station', s.toCoord)),
            s.gateway && h('span', null, ' ', gateJk(s.gateway)))));
    }
    // Google walk / drive: one step for the whole leg
    return legLine(`step is-${s.kind}`, h('div', { class: 't-ride' }, modeIcon(s.kind)), railPiece(s.kind),
      h('div', { class: 'ride-text' },
        h('div', { class: 'step-title' }, `${MODE_LABEL[s.kind]} ${fmtDuration(s.min)}`),
        s.distanceM != null && h('div', { class: 'step-sub' }, fmtDist(s.distanceM))));
  }

  // ── candidate routes ─────────────────────────────────────
  // Collapsed: one "다른 경로 N개" toggle. Open: a list modelled on Google Maps / Citymapper transit
  // results — line-colour pills, depart–arrive, transfers, walking, fare, and badges (가장 빠름 …).
  // Hovering or focusing a row previews that candidate on the map.
  const openAlts = new Set();   // leg keys whose candidate list is open (session only)
  let preview = null;           // { key, idx } candidate drawn on the map while hovered
  let lastDrawn = null;         // { day, sched } so a hover can redraw the map without a full render

  const OPERATOR_PREFIX = /^(도쿄메트로|도에이|JR|게이세이|도부|도큐|게이오|오다큐|세이부|게이큐|소테쓰|한큐|한신|긴테쓰|게이한|난카이|오사카메트로)\s+/;
  function shortLine(s) {
    const name = cleanName(s.line, 'line');
    const full = koOf(name, 'line') || name;
    const bare = full.replace(OPERATOR_PREFIX, '').replace(/\s*\(.*$/, '');
    const m = /^(.*?(선|라인|익스프레스|모노레일|유리카모메|라이너))(\s|$)/.exec(bare);
    return { short: m ? m[1] : bare, full };
  }
  function inkFor(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return '#fff';
    const n = parseInt(m[1], 16);
    return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 165 ? '#1c1d21' : '#fff';
  }
  // Bus numbers start with the terminal's initial kanji (宿 = 新宿, 門 = 門前仲町): read it in Korean
  const BUS_PREFIX = { 都: '도', 宿: '신주쿠', 門: '몬젠나카초', 業: '나리히라바시', 錦: '긴시초', 上: '우에노', 東: '도쿄역', 橋: '신바시', 渋: '시부야',
    品: '시나가와', 池: '이케부쿠로', 王: '오지', 草: '아사쿠사', 里: '닛포리', 亀: '가메이도', 秋: '아키하바라', 海: '임해', 黒: '메구로', 反: '고탄다',
    田: '다마치', 茶: '오차노미즈', 早: '와세다', 白: '시로카네', 虹: '레인보', 梅: '우메지마', 有: '아리아케', 臨: '임시', 深: '후카가와', 両: '료고쿠',
    急: '급행', 直: '직행', 学: '학교', 出: '출입', 葛: '가사이', 平: '히라이', 新: '신', 西: '니시', 南: '미나미', 北: '기타', 中: '나카', 武: '무사시노' };
  // (Toei route letters only: another city's bus "上" is not 우에노)
  function busRouteKo(r, company) {
    const t = String(r || '').normalize('NFKC');
    if (company && !/都営|東京都交通局/.test(company)) return t;
    const m = /^([㐀-鿿])(.*)$/.exec(t);
    return m && BUS_PREFIX[m[1]] ? `${BUS_PREFIX[m[1]]}${m[2]}` : t;
  }
  const busCompanyKo = (s) => (/都営|東京都交通局/.test(s.company || '') || !s.company ? '도에이 버스' : (koOf(cleanName(s.company, 'company'), 'company') || '버스'));

  function linePill(s) {
    if (s.bus) return h('span', { class: 'pill bus', title: `${busCompanyKo(s)} ${busRouteKo(s.route, s.company)} (${s.route || ''})`, style: `background:${s.color};color:${inkFor(s.color)}` }, icon('bus'), busRouteKo(s.route, s.company) || '버스');
    if (s.flight) {
      const a = airportOf(s.from), b = airportOf(s.to);
      return h('span', { class: 'pill flight', title: '항공편', style: `background:${FLIGHT_COLOR};color:#fff` },
        icon('plane'), a && b ? `${a.code}→${b.code}` : '항공편');
    }
    const { short, full } = shortLine(s);
    const sym = lineSymbol(s);
    // white face with line-colour letters; a light line colour (総武線 yellow) gets dark letters instead
    const mark = () => h('span', { class: `pill-mark${sym.length > 1 ? ' sq' : ''}`, style: `color:${inkFor(s.color) === '#fff' ? s.color : '#1c1d21'}` }, sym);
    const src = lineIcon(s), train = !!trainMark(s);
    const logo = !sym && !src && operatorLogoKey(s);
    return h('span', { class: 'pill', title: full, style: `background:${s.color};color:${inkFor(s.color)}` },
      // a train's own mark (N'EX, square) sits on a small white plate like the operator logos
      src && train ? h('img', { class: 'pill-op', src, alt: '', 'aria-hidden': 'true', onerror: (e) => e.currentTarget.remove() })
        : sym ? (src ? iconOr(src, sym, 'pill-icon', mark) : mark())
          : logo && h('img', { class: 'pill-op', src: logo, alt: '', 'aria-hidden': 'true', onerror: (e) => e.currentTarget.remove() }),
      short);
  }

  function optionBadges(options) {
    // Lowest value among candidates, or null when more than half share it: a badge most rows carry
    // says nothing ("환승 최소" on 4 of 5 rows).
    const best = (arr) => {
      const xs = arr.filter((v) => v != null);
      if (xs.length < 2) return null;
      const lo = Math.min(...xs);
      return xs.filter((v) => v === lo).length > Math.max(1, Math.floor(options.length / 2)) ? null : lo;
    };
    const hasRail = (o) => o.steps.some((s) => s.kind === 'rail');
    const fast = best(options.map((o) => arriveMin(o)));
    const xfer = best(options.map((o) => (hasRail(o) ? o.transfers : null)));
    const cheap = best(options.map((o) => o.fare || null));
    return options.map((o) => {
      const tags = [];
      if (fast != null && arriveMin(o) === fast) tags.push('가장 빠름');
      if (paidRoute(o)) tags.push(o.steps.some((x) => x.highspeed) ? '신칸센' : '특급권 필요');
      if (xfer != null && hasRail(o) && o.transfers === xfer) tags.push('환승 최소');
      if (cheap != null && o.fare === cheap) tags.push('가장 저렴');
      if (hasRail(o) && subwayShare(o) === 1) tags.push('지하철만');
      if (!hasRail(o)) tags.push('도보만');
      if (o.viaWalk) tags.push('걸어서 연결');
      if (o.bus) tags.push('버스');
      return tags;
    });
  }

  function routeOptions(leg, b) {
    const n = leg.options.length;
    if (n < 2) return null;
    const open = openAlts.has(leg.key);
    const toggle = h('button', {
      type: 'button', class: 'alts-toggle', 'aria-expanded': String(open),
      onclick: () => { if (open) openAlts.delete(leg.key); else openAlts.add(leg.key); render(); },
    },
    h('span', { class: 'alts-label' }, open ? '경로 후보 닫기' : `다른 경로 ${n - 1}개`),
    icon('down'),
    h('span', { class: 'alts-mode' }, leg.pick.manual ? '직접 선택함' : S.subwayPref ? '지하철 우선 자동 선택' : '자동 선택'));
    if (!open) return h('div', { class: 'alts' }, toggle);

    const badges = optionBadges(leg.options);
    const rows = leg.options.map((o, i) => {
      const rails = o.steps.filter((s) => s.kind === 'rail');
      const walkMin = o.steps.filter((s) => s.kind === 'walk').reduce((t, s) => t + (s.min || 0), 0);
      const shift = leg.depMs != null && o.requestedDep ? leg.depMs - parseIsoJst(o.requestedDep) : null;
      const span = shift != null && o.dep && o.arr ? `${fmtHM(leaveMs(o, shift))}–${fmtHM(parseIsoJst(o.arr) + shift)}` : null;
      // boarding station tells apart candidates on the same line ("아사쿠사 승차" vs "혼조아즈마바시 승차")
      const boardJa = rails[0]?.from ? cleanName(rails[0].from, 'station') : null;
      const board = boardJa ? `${koOf(boardJa, 'station', rails[0].fromCoord) || boardJa} 승차` : null;
      const through = rails.filter((s) => s.sections).map((s) => s.sections.at(-1).name).join(' / ');
      const meta = [span, o.times?.length > 1 ? `이 경로 ${o.times.length}편` : null, board, rails.length ? (o.transfers ? `환승 ${o.transfers}회` : '환승 없음') : null,
        walkMin ? `도보 ${walkMin}분` : null, o.fare ? `운임 ${fmtYen(o.fare)}` : null, through].filter(Boolean);
      const on = i === leg.pick.idx;
      const choose = () => {
        b.routePick = routeSig(o);
        delete b.routeTime;
        openAlts.delete(leg.key);
        keepMapView();
        saveState(); render();
      };
      const show = () => { preview = { key: leg.key, idx: i }; redrawMap(); };
      const hide = () => { if (preview?.key === leg.key && preview.idx === i) { preview = null; redrawMap(); } };
      return h('li', {
        class: `opt${on ? ' on' : ''}`, role: 'radio', 'aria-checked': String(on), tabindex: 0,
        onclick: choose,
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } },
        onmouseenter: show, onmouseleave: hide, onfocus: show, onblur: hide,
      },
      h('span', { class: 'radio', 'aria-hidden': 'true' }),
      h('div', { class: 'opt-main' },
        h('div', { class: 'opt-pills' }, rails.length
          ? rails.flatMap((s, k) => (k ? [h('span', { class: 'pill-sep' }, '›'), linePill(s)] : [linePill(s)]))
          : h('span', { class: 'pill walk' }, '도보')),
        h('div', { class: 'opt-meta' }, meta.join(' · ')),
        badges[i].length > 0 && h('div', { class: 'opt-tags' },
          badges[i].map((t) => h('span', { class: `tag${t === '가장 빠름' ? ' fast' : t === '지하철만' ? ' subway' : ''}` }, t)))),
      h('div', { class: 'opt-dur' }, String(Math.round(rideMin(o) ?? 0)), h('small', null, '분')));
    });
    return h('div', { class: 'alts open' }, toggle,
      h('ol', { class: 'opts', role: 'radiogroup', 'aria-label': '경로 후보' }, rows),
      leg.pick.manual && h('button', {
        type: 'button', class: 'linklike',
        onclick: () => { delete b.routePick; openAlts.delete(leg.key); saveState(); render(); },
      }, '자동 선택으로 되돌리기'));
  }

  // which leg's form is open: { key, id (an entered ride being changed) or null, draft }
  let customForm = null;
  const customSum = (c) => [hmMin(c.dep) != null && hmMin(c.arr) != null ? `${c.dep} → ${c.arr}` : `${c.min}분`,
    c.board && c.alight ? `${c.board} → ${c.alight}` : c.board || c.alight || '',
    c.fare !== '' && c.fare != null && isFinite(Number(c.fare)) ? `운임 ${fmtYen(Number(c.fare))}` : ''].filter(Boolean).join(' · ');
  function pickCustom(b, c) {
    b.legMode = 'custom';
    b.routePick = `custom:${c.id}`;
    delete b.routeTime;
    customForm = null;
    keepMapView(); saveState(); render();
  }
  function removeCustom(b, c) {
    if (!confirm(`직접 입력한 경로 "${c.name || customKindLabel(c.kind)}"를 지울까요?`)) return;
    b.customRoutes = (b.customRoutes || []).filter((x) => x.id !== c.id);
    if (!b.customRoutes.length) delete b.customRoutes;
    if (b.routePick === `custom:${c.id}`) delete b.routePick;
    customForm = null;
    saveState(); render();
  }
  const editCustom = (key, c) => { customForm = { key, id: c?.id || null, draft: c ? { ...c } : null }; render(); };
  function customOptRow(leg, b, o, on) {
    const c = o.custom;
    return h('li', {
      class: `opt custom${on ? ' on' : ''}`, role: 'radio', 'aria-checked': String(on), tabindex: 0,
      onclick: (e) => { if (!e.target.closest('button')) pickCustom(b, c); },
      onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pickCustom(b, c); } },
    },
    h('span', { class: 'radio', 'aria-hidden': 'true' }),
    h('div', { class: 'opt-main' },
      h('div', { class: 'opt-pills' }, h('span', { class: 'pill custom' }, c.name || customKindLabel(c.kind))),
      h('div', { class: 'opt-meta' }, customSum(c)),
      h('div', { class: 'opt-acts' },
        h('button', { type: 'button', class: 'linklike', onclick: () => editCustom(leg.key, c) }, '수정'),
        h('button', { type: 'button', class: 'linklike', onclick: () => removeCustom(b, c) }, '삭제'))),
    h('div', { class: 'opt-dur' }, String(o.durationMin), h('small', null, '분')));
  }
  // "+ 경로 직접 입력", or its form when open for this leg
  function customEntry(leg, b) {
    if (customForm?.key !== leg.key) {
      return h('button', { type: 'button', class: 'custom-add', onclick: () => editCustom(leg.key, null) }, '+ 경로 직접 입력');
    }
    const old = customForm.id ? (b.customRoutes || []).find((x) => x.id === customForm.id) : null;
    // (fields an entered ride left out read as empty, not undefined)
    const d = customForm.draft = { kind: 'bus', name: '', min: '', dep: '', arr: '', board: '', alight: '', fare: '', url: '', ...customForm.draft };
    for (const k of ['min', 'fare']) if (d[k] == null) d[k] = '';
    d.min = String(d.min); d.fare = String(d.fare);
    if (!d.timeBy) d.timeBy = hmMin(d.dep) != null ? 'clock' : 'min';
    const set = (k) => (e) => { d[k] = e.target.value; };
    const seg = (name, items, value, onpick) => h('div', { class: 'cf-seg', role: 'radiogroup' }, items.map(([v, label]) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(v === value), class: v === value ? 'on' : '',
      onclick: () => { onpick(v); render(); },
    }, label)));
    const err = h('p', { class: 'cf-err', role: 'alert' });
    const save = () => {
      const min = Math.round(Number(d.min));
      const clock = d.timeBy === 'clock';
      if (clock ? hmMin(d.dep) == null || hmMin(d.arr) == null : !(min > 0)) {
        err.textContent = clock ? '출발·도착 시각을 넣어 주세요.' : '걸리는 시간(분)을 넣어 주세요.';
        return;
      }
      if (d.fare.trim() !== '' && !(Number(d.fare) >= 0)) { err.textContent = '운임은 숫자로 넣어 주세요.'; return; }
      const url = String(d.url || '').trim();
      if (url && !/^https?:\/\//i.test(url)) { err.textContent = '시간표 링크는 http(s)://로 시작해야 합니다.'; return; }
      const c = {
        id: old?.id || uid('r'), from: placeKey(leg.a), kind: d.kind, name: String(d.name || '').trim().slice(0, 60),
        ...(clock ? { dep: d.dep, arr: d.arr } : { min }),
        ...(d.board.trim() && { board: d.board.trim().slice(0, 40) }), ...(d.alight.trim() && { alight: d.alight.trim().slice(0, 40) }),
        ...(d.fare.trim() !== '' && { fare: Math.round(Number(d.fare)) }), ...(url && { url }),
      };
      b.customRoutes = [...(b.customRoutes || []).filter((x) => x.id !== c.id), c];
      pickCustom(b, c);
    };
    const input = (k, attrs) => h('input', { 'data-fk': `custom-${b.id}-${k}`, value: d[k] || '', oninput: set(k), ...attrs });
    return h('div', { class: 'custom-form' },
      h('div', { class: 'cf-title' }, old ? '직접 입력한 경로 고치기' : '경로 직접 입력'),
      h('div', { class: 'cf-row' }, h('span', { class: 'cf-k' }, '수단'),
        seg('kind', CUSTOM_KINDS, d.kind, (v) => { d.kind = v; })),
      h('label', { class: 'cf-row' }, h('span', { class: 'cf-k' }, '이름'),
        input('name', { class: 'cf-in', placeholder: '예: 오사카 시티버스 88번', maxlength: 60 })),
      h('div', { class: 'cf-row' }, h('span', { class: 'cf-k' }, '시간'),
        h('div', { class: 'cf-time' },
          seg('timeBy', [['min', '걸리는 시간'], ['clock', '출발·도착 시각']], d.timeBy, (v) => { d.timeBy = v; }),
          d.timeBy === 'clock'
            ? h('div', { class: 'cf-clock' }, input('dep', { type: 'time', class: 'cf-in', 'aria-label': '출발 시각' }), h('span', null, '→'),
              input('arr', { type: 'time', class: 'cf-in', 'aria-label': '도착 시각' }))
            : h('div', { class: 'cf-clock' }, input('min', { type: 'number', min: 1, max: 1440, class: 'cf-in cf-min', inputmode: 'numeric', placeholder: '50' }), h('span', null, '분')),
          h('div', { class: 'cf-hint' }, d.timeBy === 'clock' ? '그 편의 시각으로 고정됩니다. 앞 일정이 늦어지면 "탈 수 없음"으로 알려 드립니다.' : '앞 일정에 따라 출발·도착 시각이 함께 움직입니다.'))),
      h('details', { class: 'cf-more', open: !!(d.board || d.alight || d.fare || d.url) || null },
        h('summary', null, '더 넣기 (선택)'),
        h('label', { class: 'cf-row' }, h('span', { class: 'cf-k' }, '승차'), input('board', { class: 'cf-in', placeholder: '정류장·역' })),
        h('label', { class: 'cf-row' }, h('span', { class: 'cf-k' }, '하차'), input('alight', { class: 'cf-in', placeholder: '정류장·역' })),
        h('label', { class: 'cf-row' }, h('span', { class: 'cf-k' }, '운임'), input('fare', { type: 'number', min: 0, class: 'cf-in cf-min', inputmode: 'numeric', placeholder: '엔' })),
        h('label', { class: 'cf-row' }, h('span', { class: 'cf-k' }, '시간표'), input('url', { type: 'url', class: 'cf-in', placeholder: 'https://…' }))),
      err,
      h('div', { class: 'cf-acts' },
        old && h('button', { type: 'button', class: 'btn ghost cf-del', onclick: () => removeCustom(b, old) }, '삭제'),
        h('button', { type: 'button', class: 'btn', onclick: () => { customForm = null; render(); } }, '취소'),
        h('button', { type: 'button', class: 'btn primary', onclick: save }, '저장하고 선택')));
  }
  // the entered ride on the route card, in place of the searched steps
  function customLine(leg, b) {
    const r = leg.route, c = r.custom;
    const fixed = hmMin(c.dep) != null && hmMin(c.arr) != null;
    const kindIcon = { bus: busMark(), walk: null }[c.kind] ?? null;
    return legLine('step is-rail is-custom', h('div', { class: 't-ride' }, fixed && h('span', { class: 't-step' }, c.dep), kindIcon), railPiece('rail', CUSTOM_COLOR),
      h('div', { class: 'ride' },
        h('div', { class: 'ride-text' },
          h('div', { class: 'step-title' }, c.name || customKindLabel(c.kind), h('span', { class: 'ride-tags' }, h('span', { class: 'ttype' }, customKindLabel(c.kind)))),
          (c.board || c.alight) && h('div', { class: 'step-stations' },
            c.board && h('span', { class: 'st' }, c.board), c.alight && h('span', { class: 'st' }, h('span', { class: 'st-arrow' }, '→'), c.alight)),
          h('div', { class: 'step-sub' }, [fixed ? `${c.dep} 출발 · ${c.arr} 도착` : `${c.min}분`, r.fare != null ? `운임 ${fmtYen(r.fare)}` : '운임 미입력',
            c.board || c.alight ? '' : '정류장 미입력'].filter(Boolean).join(' · ')),
          h('div', { class: 'step-sub custom-acts' },
            c.url && h('a', { href: c.url, target: '_blank', rel: 'noopener' }, '확인한 시간표', icon('ext')),
            !VIEW && h('button', { type: 'button', class: 'linklike', onclick: () => editCustom(leg.key, c) }, '수정'),
            !VIEW && h('button', { type: 'button', class: 'linklike', onclick: () => removeCustom(b, c) }, '삭제')))));
  }

  function redrawMap() {
    if (lastDrawn) renderMap(lastDrawn.day, lastDrawn.sched);
  }

  function legRow(day, leg, i) {
    const b = day.stops[i];
    const r = leg.route;
    const autoLabel = `자동 · ${MODE_LABEL[effectiveMode(leg.a, { ...b, legMode: 'auto' })]}`;
    const modeSelect = h('select', {
      class: 'mode-select', 'aria-label': '이동 수단', 'data-fk': `mode-${b.id}`,
      onchange: (e) => {
        b.legMode = e.target.value;
        if (String(b.routePick || '').startsWith('custom:')) delete b.routePick;
        customForm = null;
        keepMapView(); saveState();
        if (b.legMode === 'custom' && !(b.customRoutes || []).some((c) => c.from === placeKey(leg.a))) editCustom(customKey(leg.a, b), null);
        else render();
      },
    }, Object.keys(MODE_LABEL).map((m) => h('option', {
      value: m, selected: (leg.mode === 'custom' ? 'custom' : b.legMode || 'auto') === m,
    }, m === 'auto' ? autoLabel : MODE_LABEL[m])));

    const select = VIEW ? h('span', { class: 'mode-label' }, MODE_LABEL[leg.mode]) : modeSelect;
    const directWalk = leg.mode === 'transit' && walkOnly(r);
    const linkMode = leg.mode === 'custom' ? ({ walk: 'walk', car: 'drive' }[r?.custom.kind] || 'transit')
      : directWalk ? 'walk' : leg.mode;
    const link = h('a', { href: gmapsLink(leg.a, b, linkMode), target: '_blank', rel: 'noopener' }, 'Google 지도에서 열기', icon('ext'));
    const transitLink = leg.mode !== 'transit' && linkMode !== 'transit' &&
      h('a', { href: gmapsLink(leg.a, b, 'transit'), target: '_blank', rel: 'noopener' }, '대중교통으로 보기', icon('ext'));
    const lines = [];
    const connector = railPiece('link');

    if (leg.status === 'ok') {
      const navi = r.provider === 'navitime';
      const wait = startWait(r);
      const sum = [h('span', null, h('b', null, fmtDuration(rideMin(r))), navi && (r.steps.some((x) => x.kind === 'rail') && r.steps.filter((x) => x.kind === 'rail').every((x) => x.timetable)
        ? h('span', { class: 'est tt', title: 'NAVITIME 실제 시간표 기준' }, '시간표')
        : h('span', { class: 'est', title: 'NAVITIME 추정 소요시간 기준. 실제 출발 시각은 역 시간표로 확인하세요' }, '추정')), r.provider === 'odpt' && h('span', { class: 'est tt', title: '도에이 실제 시간표 (ODPT)' }, '시간표'), r.provider === 'transitous' && !directWalk && h('span', { class: 'est tt', title: '실제 시간표 (Transitous, 공개 GTFS 데이터). 운임 정보는 없습니다' }, '시간표'), r.provider === 'osm' && h('span', { class: 'est', title: 'OpenStreetMap 경로 (© OpenStreetMap 기여자, FOSSGIS 서버). Google 경로 한도 초과 시 사용' }, 'OSM'))];
      if (wait > 0) sum.push(h('span', { class: 'wait', title: '첫 열차를 기다리는 시간. 이만큼 늦게 나서도 됩니다' }, `역에서 ${wait}분 대기`));
      const custom = r.provider === 'custom';
      if (custom) {
        sum.push(h('span', { class: 'est custom-tag' }, '직접 입력'));
        if (r.missed) sum.push(h('span', { class: 'paid', title: `앞 일정이 ${r.missed}분 늦어 이 편 출발 시각을 넘겼습니다. 다른 경로를 고르거나 시각을 고치세요` }, `${r.custom.dep} 출발편을 탈 수 없음`));
        else if (r.waitMin > 0) sum.push(h('span', { class: 'wait' }, `${r.waitMin}분 기다림`));
      }
      if (leg.mode === 'transit' && !custom) sum.push(h('span', null, directWalk ? '도보 경로' : r.transfers ? `환승 ${r.transfers}회` : '환승 없음'));
      // say so when the chosen route isn't the fastest one, so a faster option is never hidden
      const fastest = Math.min(...leg.options.map((o) => arriveMin(o) ?? Infinity));
      if (!custom && isFinite(fastest) && arriveMin(r) != null && arriveMin(r) > fastest + SUBWAY_SLACK_MIN) {
        sum.push(h('button', {
          type: 'button', class: 'slower', title: '경로 후보 보기',
          onclick: () => { openAlts.add(leg.key); render(); },
        }, `가장 빨리 가는 경로보다 ${Math.round(arriveMin(r) - fastest)}분 늦게 도착`));
      }
      if (r.paths.some((p) => p.approximate)) sum.push(h('span', { class: 'est', title: '선로 자료를 확인하지 못한 구간은 회색 점선으로 표시합니다.' }, '선로 추정'));
      if (paidRoute(r)) sum.push(h('span', { class: 'paid', title: '승차권 외에 특급권(신칸센은 신칸센 특급권)이 따로 필요합니다' }, '특급권 필요'));
      if (r.fare != null) {
        sum.push(h('span', { title: r.fareTicket != null ? `IC 카드 ${fmtYen(r.fare)} · 승차권 ${fmtYen(r.fareTicket)}` : null },
          `운임 ${fmtYen(r.fare)}`));
      } else if (leg.mode === 'transit' && !directWalk) {
        const est = routeFare(r), text = fareText(est);
        if (text) sum.push(h('span', { class: 'fare-est', title: `회사별 운임표와 탄 거리로 계산한 IC 운임(추정)${est.unknown ? ` · 운임표가 없는 승차 ${est.unknown}번은 빠진 금액` : ''}`, 'data-parts': est.parts?.join(', ') }, `운임 ${text}`));
      }
      if (r.distanceM != null) sum.push(h('span', null, fmtDist(r.distanceM)));
      lines.push(legLine('head', null, connector, h('div', { class: 'leg-head' }, select, h('div', { class: 'leg-sum' }, sum))));
      const alts = !VIEW && !custom && routeOptions(leg, b);
      if (alts) lines.push(legLine('alts-line', null, railPiece('link'), alts));
      let ride = 0;
      if (custom) lines.push(customLine(leg, b));
      else r.steps.forEach((s, stepIndex) => {
        const row = stepLine(leg, s, b);
        // a ride: click to bring out that ride on the map (again, Esc or an empty spot of the map: back).
        // The k-th ride is the route's k-th solid line, as in styleRoute (renderMap's `ride` key).
        if (s.kind === 'rail') {
          const key = rideKey(leg.key, ride++);
          if (row && !r.paths[stepIndex]?.approximate) {
            row.classList.add('hl-able');
            if (highlightRide === key) row.classList.add('is-hl');
            if (s.color) row.style.setProperty('--ride', s.color); // the outline when picked
            row.title = highlightRide === key ? '다시 누르면 강조 해제' : '이 구간 지도에서 강조';
            row.addEventListener('click', (e) => { if (!e.target.closest('button, a, select, input, summary')) toggleHighlight(key); });
          }
        }
        if (row) lines.push(row);
      });
      lines.push(legLine('foot', null, railPiece('link'), h('div', { class: 'leg-links' }, link, transitLink)));
    } else if (leg.status === 'fail') {
      lines.push(legLine('head', null, connector, h('div', { class: 'leg-head' }, select, h('span', { class: 'leg-fail' }, '경로 없음'))));
      lines.push(legLine('step', null, railPiece('fail'),
        h('div', { class: 'leg-err' }, leg.error),
        h('div', { class: 'leg-links' }, link, transitLink,
          h('button', { type: 'button', class: 'linklike', onclick: () => { failures.delete(leg.key); render(); } }, '다시 시도'))));
    } else if (leg.status === 'empty') {
      lines.push(legLine('head', null, connector, h('div', { class: 'leg-head' }, select,
        h('span', { class: 'leg-fail' }, '입력한 경로 없음'))));
    } else {
      lines.push(legLine('head', null, connector, h('div', { class: 'leg-head' }, select)));
      lines.push(legLine('step', null, railPiece('loading'), h('span', { class: 'loading-text' }, '경로 찾는 중…')));
    }

    if (leg.mode === 'custom' && !VIEW) {
      lines.push(legLine('alts-line', null, railPiece('link'),
        leg.options.length > 1 && h('ol', { class: 'opts', role: 'radiogroup', 'aria-label': '저장한 직접 입력 경로' },
          leg.options.map((o, i) => customOptRow(leg, b, o, i === leg.pick.idx))),
        customEntry(leg, b)));
    }
    return h('li', { class: `leg-block mode-${leg.mode} status-${leg.status}` }, lines);
  }
  // one ride picked on the route card: drawn bolder on the map, outlined in the list (renderMap / routeStyle)
  let highlightRide = null;
  const rideKey = (legKey, k) => `${legKey}#${k}`;
  function toggleHighlight(key) {
    highlightRide = highlightRide === key ? null : key;
    if (highlightRide) closeLine(); // a whole line drawn from a station card would cover it
    render();
  }
  function clearHighlight() { if (highlightRide) { highlightRide = null; render(); } }
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.target.closest?.('input, textarea, select')) clearHighlight(); });

  // Walks of the day drawn once per street: arriving at a stop and leaving it the same way laid two dotted
  // lines on one street, their dots out of step (blobs and dashes instead of dots). A later walk loses
  // the stretches (over 15 m) within 7 m of an earlier one. Drawing only; the routes are not changed.
  function oneWalkPerStreet(paths) {
    const CELL = 20, NEAR = 7, MIN_RUN = 15, STEP = 4;
    const lat0 = paths.find((p) => p.coords.length)?.coords[0][0] || 35;
    const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
    const xy = ([la, lo]) => [lo * kx, la * ky];
    const grid = new Map(), cellKey = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
    const addSeg = (a, b) => {
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL));
      const keys = new Set();
      for (let i = 0; i <= n; i++) keys.add(cellKey(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n));
      for (const k of keys) (grid.get(k) || grid.set(k, []).get(k)).push([a, b]);
    };
    const segDist = (p, [a, b]) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
      return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    };
    const near = (p) => {
      const cx = Math.floor(p[0] / CELL), cy = Math.floor(p[1] / CELL);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of grid.get(`${cx + i},${cy + j}`) || []) if (segDist(p, s) < NEAR) return true;
      return false;
    };
    const out = [];
    for (const p of paths) {
      if (p.style !== 'dashed' || p.coords.length < 2) { out.push(p); continue; }
      // samples along the walk every few metres, each [lat, lng], metres from the start, covered or not
      const smp = [];
      let dist = 0;
      for (let i = 0; i + 1 < p.coords.length; i++) {
        const a = xy(p.coords[i]), b = xy(p.coords[i + 1]), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const n = Math.max(1, Math.ceil(len / STEP));
        for (let k = 0; k < n; k++) {
          const t = k / n, ll = [p.coords[i][0] + (p.coords[i + 1][0] - p.coords[i][0]) * t, p.coords[i][1] + (p.coords[i + 1][1] - p.coords[i][1]) * t];
          smp.push({ ll, d: dist + len * t, cov: near(xy(ll)) });
        }
        dist += len;
      }
      smp.push({ ll: p.coords.at(-1), d: dist, cov: near(xy(p.coords.at(-1))) });
      // short covered runs (crossing a street walked before) stay drawn
      for (let i = 0; i < smp.length;) {
        if (!smp[i].cov) { i++; continue; }
        let j = i;
        while (j + 1 < smp.length && smp[j + 1].cov) j++;
        if (smp[j].d - smp[i].d < MIN_RUN) for (let k = i; k <= j; k++) smp[k].cov = false;
        i = j + 1;
      }
      if (!smp.some((x) => x.cov)) out.push(p);
      else {
        let piece = [];
        const flush = () => { if (piece.length > 1) out.push({ ...p, coords: piece }); piece = []; };
        for (const x of smp) { if (x.cov) flush(); else piece.push(x.ll); }
        flush();
      }
      for (let i = 0; i + 1 < p.coords.length; i++) addSeg(xy(p.coords[i]), xy(p.coords[i + 1]));
    }
    return out;
  }

  function transitWalkConnections(route, from, to) {
    if (route.provider !== 'transitous' && route.provider !== 'odpt') {
      if (route.provider !== 'navitime') return route.paths;
      return route.paths.map((path, i) => transitRailPath(route, i) ? { ...path, rail: true } : path);
    }
    const parts = [];
    const separate = (a, b) => a && b && (Math.abs(a[0] - b[0]) > 0.00002 || Math.abs(a[1] - b[1]) > 0.00002);
    const connector = (a, b) => {
      if (separate(a, b)) parts.push({ coords: [a, b], color: COLORS.walk, style: 'dashed' });
    };
    route.paths.forEach((path, i) => {
      const previous = transitRailPath(route, i - 1), next = transitRailPath(route, i + 1);
      if (path.style === 'dashed') {
        const fromTrack = previous?.coords.at(-1), toTrack = next?.coords[0];
        const start = separate(fromTrack, path.coords[0]) ? [fromTrack] : [];
        const end = separate(path.coords.at(-1), toTrack) ? [toTrack] : [];
        parts.push(start.length || end.length ? { ...path, coords: [...start, ...path.coords, ...end] } : path);
      } else {
        const rail = transitRailPath(route, i);
        if (rail && i === 0) connector([from.lat, from.lng], rail.coords[0]);
        if (rail && previous && !rail.staySeated) connector(previous.coords.at(-1), rail.coords[0]);
        parts.push(rail ? { ...path, rail: true } : path);
        if (rail && i === route.paths.length - 1) connector(rail.coords.at(-1), [to.lat, to.lng]);
      }
    });
    return parts;
  }

  // an edit (a place added, a leg's mode or route, 1안·2안): the map stays where it is; only switching days
  // fits it to the day (fitKey)
  function keepMapView() {
    highlightRide = null;
    preview = null;
  }

  function itineraryFitPoints({ stops, paths }) {
    return [...stops.map((s) => [s.lat, s.lng]), ...paths.flatMap((path) => path.coords)];
  }

  function renderMap(day, sched) {
    lastDrawn = { day, sched };
    if (!mapView) return;
    const paths = [];
    for (const leg of sched.legs) {
      const shown = preview?.key === leg.key ? leg.options[preview.idx] : leg.route;
      if (leg.route) enhanceTransitPaths(leg.route);
      // (ride: which ride a solid line draws, the k-th of the leg, for highlighting one; the cached paths are not touched)
      let k = 0;
      if (shown) paths.push(...transitWalkConnections(shown, leg.a, leg.b).map((p) => {
        const ride = p.style === 'solid' ? rideKey(leg.key, k++) : '';
        return p.approximate ? { ...p, style: 'faint', color: COLORS.fail } : { ...p, ride };
      }));
      else paths.push({ coords: [[leg.a.lat, leg.a.lng], [leg.b.lat, leg.b.lng]], color: COLORS.fail, style: 'faint' });
    }
    if (highlightRide && !paths.some((p) => p.ride === highlightRide)) highlightRide = null; // another day, or gone
    mapView.draw({
      stops: day.stops,
      paths: oneWalkPerStreet(paths),
      highlight: highlightRide,
      fitKey: day.id,
      onStop: (i) => {
        const rows = document.querySelectorAll('#itinerary .stop-row');
        revealInPanel(rows[i], true);
        showPlace(day.stops[i], i + 1);
      },
    });
  }

  // ── actions ──────────────────────────────────────────────
  function addDay() {
    const last = state.days.at(-1);
    const d = newDay(state.days.length + 1, last?.date ? addDays(last.date, 1) : todayStr());
    state.days.push(d);
    state.activeDayId = d.id;
    saveState(); render();
    $('.day-title')?.select();
  }

  // (ask: the header's trash button asks first; the tab menu's 삭제 is the asking)
  function deleteDay(day = activeDay(), ask = true) {
    if (state.days.length < 2 || !state.days.includes(day)) return;
    if (ask && !confirm(`"${day.title}" 일정을 삭제할까요? 장소 ${day.stops.length}곳이 함께 지워집니다.`)) return;
    const idx = state.days.indexOf(day);
    state.days.splice(idx, 1);
    if (state.activeDayId === day.id) state.activeDayId = state.days[Math.max(0, idx - 1)].id;
    saveState(); render();
  }
  function closeDayMenu() { $('#dayMenu')?.remove(); }
  function dayMenu(day, x, y) {
    if (VIEW || state.days.length < 2 || !state.days.includes(day)) return false;
    closeDayMenu();
    const menu = h('div', { id: 'dayMenu', class: 'day-menu', role: 'menu' },
      h('div', { class: 'day-menu-head' }, day.title || '이름 없음', day.date && h('span', { class: 'tab-date' }, fmtDateShort(day.date))),
      h('button', { type: 'button', role: 'menuitem', class: 'day-menu-del', onclick: () => { closeDayMenu(); deleteDay(day, false); } },
        icon('trash'), h('span', null, '이 일차 삭제', h('span', { class: 'day-menu-sub' }, `장소 ${day.stops.length}곳도 지워집니다`))));
    document.body.append(menu);
    menu.style.left = `${Math.max(8, Math.min(x, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, innerHeight - menu.offsetHeight - 8))}px`;
    menu.querySelector('button').focus({ preventScroll: true });
    return true;
  }

  function bindDayMenus() {
    // The strips are redrawn while routes load. Track the finger on the window so a tab redraw cannot end a press.
    const tabAt = (e) => e.target.closest?.('#tabs [data-day-id], #mapDays [data-day-id]');
    const dayFor = (tab) => state?.days.find((day) => day.id === tab?.dataset.dayId);
    let press = null, skipClick = false;
    const cancel = () => {
      if (press) clearTimeout(press.timer);
      press = null;
    };
    const open = () => {
      if (press && !skipClick) skipClick = dayMenu(press.day, press.x, press.y);
    };
    window.addEventListener('pointerdown', (e) => {
      cancel();
      if (e.isPrimary) skipClick = false;
      if (!e.target.closest?.('#dayMenu')) closeDayMenu();
      if (e.pointerType !== 'touch' || !e.isPrimary || VIEW || state?.days.length < 2) return;
      const day = dayFor(tabAt(e));
      if (day) press = { id: e.pointerId, day, x: e.clientX, y: e.clientY, timer: setTimeout(open, 500) };
    }, true);
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId === press?.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) cancel();
    }, { capture: true, passive: true });
    const finish = (e) => { if (e.pointerId === press?.id) cancel(); };
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', finish, true);
    window.addEventListener('click', (e) => {
      // Some touch browsers send a click even after the hold opened the menu.
      if (!skipClick || !e.detail) return;
      skipClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
    window.addEventListener('contextmenu', (e) => {
      const tab = tabAt(e), day = dayFor(tab);
      if (!day || VIEW || state.days.length < 2) { closeDayMenu(); return; }
      e.preventDefault();
      if (skipClick) return;
      if (press?.day === day) { open(); return; }
      const rect = tab.getBoundingClientRect();
      dayMenu(day, e.clientX || rect.left, e.clientY || rect.bottom);
    });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDayMenu(); }, true);
    window.addEventListener('scroll', (e) => {
      if (!e.target.closest?.('#dayMenu')) { cancel(); closeDayMenu(); }
    }, true);
    window.addEventListener('resize', () => { cancel(); closeDayMenu(); });
  }

  // Scroll the itinerary panel (only) so el shows. scrollIntoView would also scroll the page, which on
  // iPhone shifts the whole fixed layout.
  function revealInPanel(el, center = false) {
    const panel = $('#panel');
    const phone = isPhone();
    if (!el || (phone && !sheetShowsList())) return;
    const r = el.getBoundingClientRect(), pr = panel.getBoundingClientRect();
    const top = pr.top + (phone ? $('#sheetHandle').offsetHeight : 0);
    let dy = 0;
    if (center) dy = (r.top + r.bottom - top - pr.bottom) / 2;
    else if (r.bottom > pr.bottom) dy = r.bottom - pr.bottom + 12;
    else if (r.top < top) dy = r.top - top - 12;
    if (dy) panel.scrollBy({ top: dy, behavior: 'smooth' });
  }
  // undo any page scroll iOS leaves behind (keyboard, focus); the layout is fixed and never scrolls
  function resetPageScroll() {
    if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
    document.scrollingElement && (document.scrollingElement.scrollTop = 0);
  }

  function addStop(p) {
    const stop = newStop(p);
    activeDay().stops.push(stop);
    rememberRecent(p);
    if (isPhone()) setSheet('half', false);
    else if (S.panelCollapsed) {
      S.panelCollapsed = false;
      saveSettings();
      applyPanel();
    }
    keepMapView(); // (the place was just shown on the map; the view stays where it is)
    saveState(); render();
    requestAnimationFrame(() => {
      const row = document.querySelector(`#itinerary [data-stop-id="${CSS.escape(stop.id)}"]`);
      revealInPanel(row);
      resetPageScroll();
    });
  }

  function addPlaceToItinerary({ p, d }) {
    $('#searchInput').value = '';
    hideResults();
    closePlace();
    const name = d?.displayName?.text || p.name;
    addStop({ name, address: d?.formattedAddress || p.address, lat: p.lat, lng: p.lng, placeId: p.placeId,
      tag: guessTag({ primaryType: d?.primaryType, types: d?.types || p.types, name }) });
  }

  // ── 1안·2안: a part of a day kept in two or more versions ──
  // day.alts[id] = { pick, options: [{ stops }…], after, before }. The picked option's stops are in day.stops,
  // side by side and marked s.alt = id (its options[pick].stops is null); the others are kept in their option.
  // Picking another swaps them in, so times, routes, the map and sharing all work on the picked plan as before.
  // after/before: the stops around the part, where an empty option goes.
  let altEnter = null; // { id, k }: a part just made (k null) or its option k just added: animated once in
  const altRange = (day, id) => {
    let a = -1, b = -1;
    day.stops.forEach((s, i) => { if (s.alt === id) { if (a < 0) a = i; b = i; } });
    return a < 0 ? null : [a, b];
  };
  function altAt(day, id) {
    const r = altRange(day, id);
    if (r) return r[0];
    const alt = day.alts[id];
    const after = alt.after ? day.stops.findIndex((s) => s.id === alt.after) : -1;
    if (after >= 0) return after + 1;
    const before = alt.before ? day.stops.findIndex((s) => s.id === alt.before) : -1;
    if (before >= 0) return before;
    return alt.after ? day.stops.length : 0;
  }
  function tidyAlts(day) {
    const alts = day.alts || {};
    for (const s of day.stops) if (s.alt && !alts[s.alt]) delete s.alt;
    for (const [id, alt] of Object.entries(alts)) {
      if (!alt || !Array.isArray(alt.options) || alt.options.length < 2) { dissolveAlt(day, id); continue; }
      alt.pick = Math.max(0, Math.min(alt.options.length - 1, alt.pick | 0));
      alt.options.forEach((o, k) => { o.stops = k === alt.pick ? null : Array.isArray(o.stops) ? o.stops : []; });
      // one run: a stop left apart from it is no longer in the part
      let run = 0;
      day.stops.forEach((s, i) => {
        if (s.alt !== id) { if (run === 1) run = 2; return; }
        if (run === 2) delete s.alt; else run = 1;
      });
      const r = altRange(day, id);
      if (r) { alt.after = day.stops[r[0] - 1]?.id ?? null; alt.before = day.stops[r[1] + 1]?.id ?? null; }
    }
    if (day.alts && !Object.keys(day.alts).length) delete day.alts;
  }
  // keeps the picked option as the plain plan
  function dissolveAlt(day, id) {
    for (const s of day.stops) if (s.alt === id) delete s.alt;
    if (day.alts) delete day.alts[id];
    if (day.alts && !Object.keys(day.alts).length) delete day.alts;
  }
  function switchAlt(day, id, k) {
    const alt = day.alts?.[id];
    if (!alt || k === alt.pick || !alt.options[k]) return;
    const first = day.stops[0], at = altAt(day, id), r = altRange(day, id);
    alt.options[alt.pick].stops = r ? day.stops.splice(r[0], r[1] - r[0] + 1) : [];
    const incoming = alt.options[k].stops || [];
    for (const s of incoming) s.alt = id;
    day.stops.splice(at, 0, ...incoming);
    resetDemotedFirst(day, first);
    alt.options[k].stops = null;
    alt.pick = k;
    // the stop after the part now comes from somewhere else: its saved route choice no longer fits
    const next = day.stops[at + incoming.length];
    if (next) { delete next.routePick; delete next.routeTime; }
  }
  function resetDemotedFirst(day, first) {
    if (day.stops.indexOf(first) < 1) return;
    first.stayMin = 60;
    delete first.stayHours;
    if (first.depTime) first.legacyDepartureTime ??= first.depTime;
    delete first.depTime;
  }
  function createAlt(day, from, to) {
    const id = uid('a');
    for (let i = from; i <= to; i++) day.stops[i].alt = id;
    day.alts ||= {};
    day.alts[id] = { pick: 0, options: [{ stops: null }, { stops: [] }] };
    tidyAlts(day); // (staying on 1안: the band shows the part is there, 2안 is a tab away)
    altEnter = { id, k: null };
  }
  function addAltOption(day, id) {
    const alt = day.alts?.[id];
    if (!alt) return;
    alt.options.push({ stops: [] });
    switchAlt(day, id, alt.options.length - 1);
    altEnter = { id, k: alt.options.length - 1 };
  }
  function removeAltOption(day, id, k = day.alts?.[id]?.pick) {
    const alt = day.alts?.[id];
    if (!alt || !alt.options[k]) return;
    if (k === alt.pick) switchAlt(day, id, k === 0 ? 1 : k - 1);
    alt.options.splice(k, 1);
    if (alt.pick > k) alt.pick--;
    if (alt.options.length < 2) dissolveAlt(day, id);
  }
  // alt: where a drop put it (a part's id, or null: in none); undefined (the up/down buttons): by its neighbours
  function moveStop(day, stop, to, alt) {
    const { stops } = day;
    const from = stops.indexOf(stop);
    const reAlt = alt !== undefined && alt !== (stop.alt || null);
    if (VIEW || day !== activeDay() || from < 0 || (to === from && !reAlt) || to < 0 || to >= stops.length) return false;
    const first = stops[0];
    const previous = new Map(stops.map((s, i) => [s, stops[i - 1]]));
    stops.splice(from, 1);
    stops.splice(to, 0, stop);
    resetDemotedFirst(day, first);
    if (alt !== undefined) {
      if (alt && day.alts?.[alt]) stop.alt = alt; else delete stop.alt;
    } else {
      // into a part when put between two of its stops; out of it when put away from all of them
      const prevAlt = stops[to - 1]?.alt, nextAlt = stops[to + 1]?.alt;
      if (prevAlt && prevAlt === nextAlt) stop.alt = prevAlt;
      else if (!stop.alt || (prevAlt !== stop.alt && nextAlt !== stop.alt)) delete stop.alt;
    }
    // A saved route is tied to its two endpoints.
    stops.forEach((s, i) => {
      if (previous.get(s) === stops[i - 1]) return;
      delete s.routePick;
      delete s.routeTime;
    });
    saveState(); render();
    return true;
  }

  const DROP_GAP = 18; // px the cards below a drop point slide down (style.css .gap-before)
  function bindStopDrag() {
    const list = $('#itinerary'), panel = $('#panel'), sheetHandle = $('#sheetHandle');
    const holdMs = 500, touchSlop = 9;

    function updateDrag(drag, scroll = true) {
      const bounds = panel.getBoundingClientRect();
      const top = bounds.top + (isPhone() ? sheetHandle.offsetHeight : 0);
      const { x, y } = drag;
      // (the finger: the card floats above it; the mouse: the card stays where it was grabbed)
      drag.preview.style.transform = drag.touch
        ? `translate3d(${Math.max(8, Math.min(x - drag.previewWidth / 2, innerWidth - drag.previewWidth - 8))}px, ${y - 64}px, 0)`
        : `translate3d(${x - drag.grabX}px, ${y - drag.grabY}px, 0)`;
      drag.to = null;
      drag.line.hidden = true;
      if (drag.touch && !drag.moved) return;

      // Anywhere on the screen still drops into the list: above or below it is its first or last place
      // and scrolls it, faster the further away; left or right of it counts as the same height.
      const cursorY = Math.max(top, Math.min(y, bounds.bottom));
      const edge = 44;
      const over = Math.min(0, y - top - edge) + Math.max(0, y - bounds.bottom + edge);
      const delta = Math.max(-28, Math.min(28, over * .35));
      const before = panel.scrollTop;
      if (scroll && delta) panel.scrollTop += delta;

      // The route details between two cards belong to the same insertion point. A 1안·2안 part: above its
      // header is before it, between its cards or on its bottom row ("여기에 놓으면 2안에") is in the picked
      // option, below that row is after it.
      // (from where things were when the list folded, not where the opened gap moved them: no back and forth)
      const lineOffset = 5, listTop = list.getBoundingClientRect().top;
      let k = 0, point = null, lastBottom = 0;
      drag.targets.forEach((el, t) => {
        if (point) return;
        const r = { top: listTop + drag.base[t][0], bottom: listTop + drag.base[t][1] }, mid = (r.top + r.bottom) / 2;
        if (el.classList.contains('card')) {
          lastBottom = r.bottom;
          if (cursorY < mid) point = { to: k, alt: el.closest('.stop-row').dataset.alt || null, y: r.top - lineOffset + DROP_GAP / 2, gap: el.closest('.stop-row') };
          else k++;
        } else if (el.classList.contains('alt-head')) {
          if (cursorY < mid) point = { to: k, alt: null, y: r.top - lineOffset + DROP_GAP / 2, gap: el };
        } else if (cursorY < r.bottom) point = { to: k, alt: el.dataset.alt, zone: el };
      });
      point ||= { to: k, alt: null, y: lastBottom + lineOffset };
      drag.to = point.to;
      drag.alt = point.alt;
      for (const z of drag.zones) z.classList.toggle('drop-on', z === point.zone);
      // a new place opens: the cards from there slide down and the line sits in the gap
      const moves = drag.to !== drag.from || drag.alt !== (drag.stop.alt || null);
      const gap = moves && !point.zone ? point.gap || null : null;
      if (gap !== drag.gap) { drag.gap?.classList.remove('gap-before'); gap?.classList.add('gap-before'); drag.gap = gap; }
      if (moves && !point.zone) {
        const visibleY = Math.max(top + 2, Math.min(point.y, bounds.bottom - 3));
        drag.line.style.transform = `translateY(calc(${visibleY}px - 50%))`;
        drag.line.classList.toggle('in-alt', !!drag.alt);
        drag.line.hidden = false;
      }
      if (panel.scrollTop !== before) queueDrag(drag);
    }

    function queueDrag(drag) {
      if (drag.frame) return;
      drag.frame = requestAnimationFrame(() => {
        drag.frame = 0;
        updateDrag(drag);
      });
    }

    function finish(event, drop = false) {
      const drag = stopDrag;
      if (!drag || (event?.pointerId != null && event.pointerId !== drag.pointerId)) return;
      clearTimeout(drag.hold);
      if (drop && drag.preview) {
        drag.x = event.clientX;
        drag.y = event.clientY;
        updateDrag(drag, false);
      }
      stopDrag = null;
      cancelAnimationFrame(drag.frame);
      drag.row.classList.remove('stop-dragging');
      document.body.classList.remove('stop-drag-active');
      drag.preview?.remove();
      drag.line?.remove();
      if (!drag.touch && list.hasPointerCapture(drag.pointerId)) list.releasePointerCapture(drag.pointerId);
      const folded = list.classList.contains('reordering');
      list.classList.remove('reordering');
      drag.zones?.forEach((z) => z.classList.remove('drop-on'));
      drag.gap?.classList.remove('gap-before');
      const moved = drop && drag.to != null && moveStop(drag.day, drag.stop, drag.to, drag.alt);
      // unfolded: back where the list was, or (moved) to the stop in its new place
      if (folded && !moved) panel.scrollTop = drag.scroll0;
      if (folded && moved) {
        requestAnimationFrame(() => revealInPanel(list.querySelector(`[data-stop-id="${CSS.escape(drag.stop.id)}"]`), true));
      }
      if (!moved && drag.needsRender) render();
    }

    function begin(target, pointerId, x, y, touch) {
      if (!target.matches('.stop-drag-surface') || VIEW || stopDrag) return null;
      const row = target.closest('.stop-row'), day = activeDay();
      const from = day.stops.findIndex((s) => s.id === row.dataset.stopId);
      if (from < 0 || day.stops.length < 2) return null;
      stopDrag = { pointerId, row, day, from, stop: day.stops[from], touch, startX: x, startY: y, x, y, frame: 0 };
      return stopDrag;
    }

    function activate(drag) {
      if (isPhone() && sheetState !== 'full') setSheet('full', false);
      const card = $('.card.stop', drag.row).getBoundingClientRect();
      drag.previewWidth = drag.touch ? Math.min(card.width * .78, 230) : card.width;
      drag.grabX = drag.startX - card.left;
      drag.grabY = Math.min(drag.startY - card.top, 26); // (the lifted card is short: hold it near its top)
      // a lifted copy of the card: its number in the tag colour, the name and the address
      const tag = tagOf(drag.stop);
      drag.preview = h('div', { class: `stop-drag-preview${drag.touch ? ' touch' : ''}`, style: `width:${drag.previewWidth}px`, 'aria-hidden': 'true' },
        h('div', { class: 'sdp-card' },
          h('span', { class: 'sdp-num', style: tag ? `background:${tag.color}` : null }, drag.from + 1),
          h('span', { class: 'sdp-text' },
            h('span', { class: 'sdp-name' }, drag.stop.name),
            drag.stop.address && h('span', { class: 'sdp-addr' }, drag.stop.address)),
          tag && h('span', { class: 'sdp-tag', style: `--tag:${tag.color}` }, tagIcon(tag))));
      drag.line = h('div', { class: 'stop-drop-line', style: `left:${card.left}px;--w:${card.width}px${tag ? `;--line:${tag.color}` : ''}`, 'aria-hidden': 'true', hidden: true });
      drag.row.classList.add('stop-dragging');
      document.body.classList.add('stop-drag-active');
      document.body.append(drag.preview, drag.line);
      // Fold the list to the stops alone, and scroll so the grabbed card's slot stays under the pointer.
      drag.scroll0 = panel.scrollTop;
      list.classList.add('reordering');
      const slot = drag.row.getBoundingClientRect();
      panel.scrollTop += slot.top - (drag.startY - drag.grabY);
      // (in page order: the other stops' cards, and the parts' headers and bottom rows)
      drag.targets = [...list.querySelectorAll('.stop-row .card.stop, .alt-head, .alt-slot')].filter((c) => !drag.row.contains(c));
      drag.zones = drag.targets.filter((el) => el.classList.contains('alt-slot'));
      const listTop = list.getBoundingClientRect().top;
      drag.base = drag.targets.map((el) => { const r = el.getBoundingClientRect(); return [r.top - listTop, r.bottom - listTop]; });
    }

    list.addEventListener('pointerdown', (e) => {
      if ((e.pointerType === 'touch' && isPhone()) || !e.isPrimary || e.button !== 0) return;
      if (!begin(e.target, e.pointerId, e.clientX, e.clientY, false)) return;
      list.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    list.addEventListener('pointermove', (e) => {
      const drag = stopDrag;
      if (!drag || drag.touch || e.pointerId !== drag.pointerId) return;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (!drag.preview) {
        if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 6) return;
        activate(drag);
      }
      queueDrag(drag);
    });
    list.addEventListener('pointerup', (e) => { if (!stopDrag?.touch) finish(e, true); });
    list.addEventListener('pointercancel', (e) => { if (!stopDrag?.touch) finish(e); });
    list.addEventListener('lostpointercapture', (e) => { if (!stopDrag?.touch) finish(e); });
    list.addEventListener('touchstart', (e) => {
      if (!isPhone() || e.touches.length !== 1) return;
      const t = e.touches[0], drag = begin(e.target, t.identifier, t.clientX, t.clientY, true);
      if (!drag) return;
      drag.hold = setTimeout(() => {
        activate(drag);
        queueDrag(drag);
      }, holdMs);
    }, { passive: true });
    list.addEventListener('touchmove', (e) => {
      const drag = stopDrag;
      if (!drag?.touch) return;
      const t = e.touches[0];
      if (e.touches.length !== 1 || t.identifier !== drag.pointerId) { finish(); return; }
      drag.x = t.clientX;
      drag.y = t.clientY;
      if (!drag.preview) {
        // Keep the touched card in the DOM while this swipe moves or scrolls the sheet.
        if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) > touchSlop) clearTimeout(drag.hold);
        return;
      }
      if (e.cancelable) e.preventDefault();
      drag.moved ||= Math.hypot(drag.x - drag.startX, drag.y - drag.startY) > touchSlop;
      queueDrag(drag);
    }, { passive: false });
    list.addEventListener('touchend', (e) => {
      const drag = stopDrag;
      if (!drag?.touch) return;
      const t = Array.from(e.changedTouches).find((touch) => touch.identifier === drag.pointerId);
      if (!t) return;
      if (drag.preview && e.cancelable) e.preventDefault();
      finish({ clientX: t.clientX, clientY: t.clientY }, true);
    }, { passive: false });
    list.addEventListener('touchcancel', () => { if (stopDrag?.touch) finish(); });
    list.addEventListener('contextmenu', (e) => {
      if (isPhone() && e.target.matches('.stop-drag-surface')) e.preventDefault();
    });
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') finish(); });
    window.addEventListener('resize', () => finish());
    window.addEventListener('blur', () => finish());
  }

  function setSearchMsg(text, err) {
    const m = $('#searchMsg');
    m.textContent = text || '';
    m.classList.toggle('err', !!err);
  }

  function hideResults() { $('#searchResults').hidden = true; }

  async function onSearch(e) {
    e.preventDefault();
    const input = $('#searchInput');
    const q = input.value.trim();
    if (!q) return;
    const request = ++searchRequest;
    clearTimeout(suggestTimer);
    suggestSeq++;
    // "이름 @ 35.71, 139.79" or just "35.71, 139.79"
    const m = q.match(/^(?:(.*?)\s*@\s*)?(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (m) {
      const lat = Number(m[2]), lng = Number(m[3]);
      if (Math.abs(lat) > 90 || Math.abs(lng) > 180) { setSearchMsg('좌표 범위를 확인하세요.', true); return; }
      addStop({ name: m[1] || `지점 ${lat.toFixed(4)}, ${lng.toFixed(4)}`, lat, lng });
      input.value = ''; setSearchMsg(''); hideResults();
      return;
    }
    setSearchMsg('검색 중…');
    try {
      const lineItems = MOCK ? [] : await lineMatches(q);
      let results = [];
      try { results = await searchPlaces(q); } catch (err) { if (!lineItems.length) throw err; console.warn(err); }
      if (request !== searchRequest || input.value.trim() !== q) return;
      if (!results.length && !lineItems.length) { setSearchMsg('검색 결과가 없습니다.'); hideResults(); return; }
      const items = withLines(q, results.map((p) => ({ name: stationLabel(p.name, p.types), address: p.address, icon: 'pin', pick: () => showPlace(p) })), lineItems);
      lastSearch = { query: q, items };
      hideResults();
      setSearchMsg('');
      input.blur();
      await items[0].pick();
    } catch (err) {
      if (request !== searchRequest || input.value.trim() !== q) return;
      console.warn(err);
      setSearchMsg(err.message || String(err), true);
      hideResults();
    }
  }

  // ── search suggestions ───────────────────────────────────
  // Like Google Maps: focusing the empty box lists recently added places; typing lists suggestions
  // (Places Autocomplete, New) as you go; Enter still runs a full text search. The list shows only
  // while the box is in use.
  const LS_RECENT = 'jrm:recent';
  const RECENT_MAX = 8;
  let suggestSeq = 0, suggestTimer = null, acSession = null;
  let searchRequest = 0, lastSearch = null;

  function recentPlaces() {
    let list = load(LS_RECENT, null);
    if (!Array.isArray(list)) {
      // first use: seed from the itinerary, latest stops first
      list = [];
      for (const d of [...state.days].reverse()) for (const st of [...d.stops].reverse()) list.push(st);
    }
    const seen = new Set(), out = [];
    for (const p of list) {
      const k = p.placeId || `${p.name}@${p.lat},${p.lng}`;
      if (!p.name || p.lat == null || seen.has(k)) continue;
      seen.add(k);
      out.push({ name: p.name, address: p.address || '', lat: p.lat, lng: p.lng, placeId: p.placeId || '' });
      if (out.length >= RECENT_MAX) break;
    }
    return out;
  }
  function rememberRecent(p) {
    const list = recentPlaces().filter((r) => (p.placeId ? r.placeId !== p.placeId : r.name !== p.name));
    list.unshift({ name: p.name, address: p.address || '', lat: p.lat, lng: p.lng, placeId: p.placeId || '' });
    store(LS_RECENT, list.slice(0, RECENT_MAX));
  }

  const LIST_ICONS = {
    recent: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
    pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></svg>',
    route: '<svg viewBox="0 0 24 24"><circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="18" r="2.2"/><path d="M8 6h6a3.5 3.5 0 0 1 0 7h-4a3.5 3.5 0 0 0 0 7h6"/></svg>',
  };
  // items: [{ name, address, icon, pick }]
  function showList(title, items) {
    const ul = $('#searchResults'), input = $('#searchInput');
    if (!items.length) { hideResults(); return; }
    const choose = (it) => {
      searchRequest++;
      suggestSeq++;
      hideResults();
      setSearchMsg('');
      input.blur();
      it.pick();
    };
    const sib = (el, dir) => { let n = el[dir]; while (n && !n.classList.contains('sr-item')) n = n[dir]; return n; };
    ul.replaceChildren(
      ...(title ? [h('li', { class: 'sr-head', role: 'presentation' }, title)] : []),
      ...items.map((it) => {
        const ic = h('span', { class: 'sr-ic', 'aria-hidden': 'true' });
        ic.innerHTML = LIST_ICONS[it.icon] || '';
        return h('li', {
          tabindex: 0, role: 'option', class: 'sr-item',
          onmousedown: (ev) => ev.preventDefault(), // keep focus in the box so the list doesn't close first
          onclick: () => choose(it),
          onkeydown: (ev) => {
            if (ev.key === 'Enter') { ev.preventDefault(); choose(it); }
            if (ev.key === 'ArrowDown') { ev.preventDefault(); sib(ev.currentTarget, 'nextElementSibling')?.focus(); }
            if (ev.key === 'ArrowUp') { ev.preventDefault(); (sib(ev.currentTarget, 'previousElementSibling') || input).focus(); }
            if (ev.key === 'Escape') { hideResults(); input.focus(); }
          },
        }, ic, h('div', { class: 'sr-txt' }, h('div', { class: 'nm' }, it.name), it.address && h('div', { class: 'addr' }, it.address)));
      }));
    ul.hidden = false;
  }

  function showRecent() {
    const items = recentPlaces().map((p) => ({ name: p.name, address: p.address, icon: 'recent', pick: () => showPlace(p) }));
    if (items.length) showList('최근 추가한 장소', items); else hideResults();
  }

  async function autocomplete(q) {
    if (MOCK) {
      return (await searchPlaces(q)).map((p) => ({ name: p.name, address: p.address, icon: 'pin', pick: () => showPlace(p) }));
    }
    acSession = acSession || (crypto.randomUUID?.() || uid('ac'));
    const center = mapView?.center?.() || { lat: 35.68, lng: 139.76 };
    const ask = (extra) => fetchJson('https://places.googleapis.com/v1/places:autocomplete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': S.googleKey },
      body: JSON.stringify({
        input: q, languageCode: 'ko', regionCode: 'JP', sessionToken: acSession,
        locationBias: { circle: { center: { latitude: center.lat, longitude: center.lng }, radius: 50000 } }, ...extra,
      }),
    }, 'Places Autocomplete').then((json) => (json.suggestions || []).map((x) => x.placePrediction).filter(Boolean));
    const lineJob = lineMatches(q);
    let preds;
    try { preds = await ask(); } catch (e) { const ls = await lineJob; if (!ls.length) throw e; console.warn('autocomplete failed', e); return ls; }
    // Google's Korean station names have no 역 ("난바"), so "난바역" can list only "…난바점" shops: when
    // the plain list has no station, ask again for stations only and add them after Google's list
    // (the plain list is kept as is, "우에노역" finds 우에노 there while the station-only one misses it)
    if (wantsStation(q) && !preds.some((pp) => isRailStation(pp.types))) {
      const seen = new Set(preds.map((pp) => pp.placeId));
      try {
        preds = preds.concat((await ask({ includedPrimaryTypes: RAIL_TYPES })).filter((pp) => !seen.has(pp.placeId)).slice(0, 3));
      } catch (e) { console.warn('station suggestions failed', e); }
    }
    return withLines(q, preds.map((pp) => ({
      name: stationLabel(pp.structuredFormat?.mainText?.text || pp.text?.text || '', pp.types),
      address: pp.structuredFormat?.secondaryText?.text || '',
      icon: 'pin',
      pick: () => pickPrediction(pp),
    })), await lineJob);
  }
  // ── lines in the search box ──
  // The lines of the station data (the big city areas) by their Korean, Japanese or symbol name; one
  // entry per line however the data spells it. A query that names a line ("…선", "…線", "… line") lists
  // them first; otherwise after Google's places, whose order is kept.
  const wantsLine = (q) => /(선|線|line)\s*$/i.test(q);
  const lineSearchKey = (x) => String(x || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/(선|線|line)$/i, '');
  async function lineMatches(q) {
    const k = lineSearchKey(q);
    if (k.length < 2 && !/^[a-z]{1,2}$/i.test(k)) return [];
    await loadStations();
    if (!stationsData) return [];
    const seen = new Set(), hits = [];
    stationsData.lines.forEach((L, idx) => {
      // OSM's service variants ("湖西線・東海道本線・山陽本線 新", "JR阪和線 区間") are not lines of their own
      if (SERVICE_TAIL.test(L.n.normalize('NFKC')) || (L.n.match(/・/g) || []).length >= 2) return;
      const ja = lineTitle(L), bareJa = ja.normalize('NFKC').replace(LINE_OPS, '').replace(LINE_OPS, '');
      const ko = koOf(ja, 'line') || '';
      const bareKo = ko.replace(OPERATOR_PREFIX, '').replace(/^JR\s*/, '');
      const names = [ja, bareJa, ko, bareKo, L.ko || ''].map(lineSearchKey).filter(Boolean);
      const sym = (L.ref || '').toLowerCase();
      const rank = names.some((n) => n === k) || sym === k ? 0 : names.some((n) => n.startsWith(k)) ? 1 : k.length > 1 && names.some((n) => n.includes(k)) ? 2 : 9;
      if (rank > 2) return;
      const key = `${companyKey(L.op)}|${lineSearchKey(bareJa.replace(SERVICE_TAIL, ''))}`;
      if (seen.has(key)) return;
      seen.add(key);
      hits.push({ rank, idx, L, ko: ko || ja });
    });
    hits.sort((a, b) => a.rank - b.rank || a.ko.length - b.ko.length);
    return hits.slice(0, 4).map(({ idx, L, ko }) => ({ name: ko, address: `노선 · ${koCompany(L.op)}`, icon: 'route', pick: () => showLine(idx) }));
  }
  // a line's own name: "Subway 神戸市営地下鉄西神・山手線/北神線" → 神戸市営地下鉄西神・山手線
  const lineTitle = (L) => cleanName(L.n, 'line').replace(/^Subway\s+/i, '').replace(/\/.*$/, '').trim();
  function withLines(q, places, lines) {
    if (!lines?.length) return places;
    return wantsLine(q) ? [...lines, ...places] : [...places, ...lines];
  }
  // what was typed asks for a station ("난바역", "なんば駅", "Namba Station")
  const wantsStation = (q) => /(역|駅|station)\s*$/i.test(q);
  const RAIL_TYPES = ['train_station', 'subway_station', 'light_rail_station'];
  const isRailStation = (types) => (types || []).some((t) => RAIL_TYPES.includes(t)) && !(types || []).includes('bus_stop');
  // list label only: a station Google names without 역 reads as a district ("난바"), so 역 is added
  const stationLabel = (name, types) => (name && isRailStation(types) && !/(역|駅|station)\s*$/i.test(name) ? `${name}역` : name);

  // a suggestion carries no coordinates: fetch the place (this ends the autocomplete session), then show it
  async function pickPrediction(pp) {
    const request = ++searchRequest;
    const token = acSession; acSession = null;
    setSearchMsg('불러오는 중…');
    try {
      const qs = new URLSearchParams({ languageCode: 'ko', regionCode: 'JP', ...(token ? { sessionToken: token } : {}) });
      const d = await fetchJson(`https://places.googleapis.com/v1/places/${encodeURIComponent(pp.placeId)}?${qs}`, {
        headers: { 'X-Goog-Api-Key': S.googleKey, 'X-Goog-FieldMask': PLACE_FIELDS },
      }, 'Place Details');
      if (request !== searchRequest) return;
      setSearchMsg('');
      const p = { name: d.displayName?.text || pp.structuredFormat?.mainText?.text || '', address: d.formattedAddress || '',
        lat: d.location.latitude, lng: d.location.longitude, placeId: d.id || pp.placeId, types: pp.types };
      showPlace(p, null, d);
    } catch (e) {
      if (request !== searchRequest) return;
      console.warn(e);
      setSearchMsg(e.message || String(e), true);
    }
  }

  const COORD_RE = /^(?:.*@\s*)?-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/;
  function onSearchInput() {
    clearTimeout(suggestTimer);
    const q = $('#searchInput').value.trim();
    setSearchMsg('');
    if (!q) { suggestSeq++; showRecent(); return; }
    if (COORD_RE.test(q)) { suggestSeq++; hideResults(); return; } // coordinates: Enter adds them
    if (lastSearch?.query === q) { suggestSeq++; showList(null, lastSearch.items); return; }
    if (!MOCK && !S.googleKey) return;
    const seq = ++suggestSeq;
    suggestTimer = setTimeout(async () => {
      try {
        const items = await autocomplete(q);
        if (seq !== suggestSeq || !document.activeElement?.closest('#mapSearch')) return;
        items.push({ name: `'${q}' 검색`, address: '', icon: 'search', pick: () => $('#searchForm').requestSubmit() });
        showList(null, items);
      } catch (e) { console.warn('autocomplete failed', e); }
    }, 180);
  }

  // ── place card ───────────────────────────────────────────
  // Details come from Places API (New) Place Details; photos only when the key allows them (the Maps
  // Demo Key returns none). The card can be collapsed to its header; the choice is remembered.
  const PLACE_FIELDS = 'id,displayName,formattedAddress,location,rating,userRatingCount,primaryTypeDisplayName,primaryType,types,'
    + 'regularOpeningHours.weekdayDescriptions,currentOpeningHours.openNow,nationalPhoneNumber,websiteUri,'
    + 'googleMapsUri,editorialSummary,photos';
  let placeShown = null, stationLineShown = null;
  let placeCardCollapsed = false;

  function placeCardToggle() {
    const label = placeCardCollapsed ? '펼치기' : '접기';
    return h('button', { type: 'button', class: 'icon-btn', title: label, 'aria-label': label,
      'aria-expanded': String(!placeCardCollapsed), onclick: () => {
        placeCardCollapsed = !placeCardCollapsed;
        renderPlaceCard();
        $('#placeCard [aria-expanded]')?.focus();
      } }, icon(placeCardCollapsed ? 'down' : 'up'));
  }
  function placeCardClose() {
    return h('button', { type: 'button', class: 'icon-btn', title: '닫기', 'aria-label': '닫기', onclick: closePlace }, icon('x'));
  }
  function replacePlaceCard(card, head, ...content) {
    card.replaceChildren(head, ...(placeCardCollapsed ? [] : content));
    card.hidden = false;
  }

  // ── hover card for itinerary pins ──
  let pinTipStops = [], pinTipTimer = null, pinTipShown = null;
  const pinTipData = new Map(); // place key → { d, wiki, loading }
  const pinKey = (p) => p.placeId || `${p.name}@${p.lat},${p.lng}`;
  function attachPinTip(el, m, open) {
    if (isPhone() || !window.matchMedia('(hover: hover)').matches) return false;
    el.addEventListener('mouseenter', () => { clearTimeout(pinTipTimer); pinTipTimer = setTimeout(() => showPinTip(el, m, open), 220); });
    el.addEventListener('mouseleave', () => { clearTimeout(pinTipTimer); pinTipTimer = setTimeout(hidePinTip, 180); });
    return true;
  }
  function hidePinTip() { pinTipShown = null; $('#pinTip')?.remove(); }
  function showPinTip(el, m, open) {
    const stop = pinTipStops[m.idx];
    if (!stop) return;
    pinTipShown = { el, m, open, stop };
    const key = pinKey(stop);
    let entry = pinTipData.get(key);
    if (!entry) {
      entry = { d: null, wiki: null, loading: true };
      pinTipData.set(key, entry);
      Promise.allSettled([placeDetails(stop), wikiPhoto(stop), loadStations()]).then(([d, w]) => {
        entry.d = d.status === 'fulfilled' ? d.value : null;
        entry.wiki = w.status === 'fulfilled' ? w.value : null;
        entry.loading = false;
        if (pinTipShown?.stop === stop) renderPinTip();
      });
    }
    renderPinTip();
  }
  function renderPinTip() {
    if (!pinTipShown) return;
    const { el, m, open, stop } = pinTipShown;
    const { d, wiki, loading } = pinTipData.get(pinKey(stop)) || {};
    const wrap = $('.mapwrap');
    let tip = $('#pinTip');
    if (!tip) {
      tip = h('div', { id: 'pinTip', class: 'pin-tip', role: 'tooltip' });
      tip.addEventListener('mouseenter', () => clearTimeout(pinTipTimer));
      tip.addEventListener('mouseleave', () => { pinTipTimer = setTimeout(hidePinTip, 180); });
      wrap.append(tip);
    }
    const photo = d?.photos?.[0]?.name
      ? `https://places.googleapis.com/v1/${d.photos[0].name}/media?maxWidthPx=480&key=${encodeURIComponent(S.googleKey)}` : wiki?.src;
    const today = (new Date(Date.now() + JST).getUTCDay() + 6) % 7;
    const hours = d?.regularOpeningHours?.weekdayDescriptions?.[today]?.replace(/^[^:]+:\s*/, '');
    const st = stationsData ? stationFor(stop, d) : null;
    const lines = st ? stationLines(st).slice(0, 6) : [];
    tip.replaceChildren(...[ // (replaceChildren would print a null as text)
      photo ? h('img', { class: 'pt-photo', src: photo, alt: '', onerror: (e) => e.currentTarget.remove() }) : null,
      h('div', { class: 'pt-body' },
        h('div', { class: 'pt-head' }, h('span', { class: 'pt-no', style: m.tag ? `background:${m.tag.color}` : null }, m.label), h('b', { class: 'pt-name' }, d?.displayName?.text || stop.name)),
        (d?.rating != null || d?.primaryTypeDisplayName?.text) && h('div', { class: 'pt-sub' },
          d?.rating != null && h('span', { class: 'pt-rating' }, `★ ${d.rating.toFixed(1)}`), d?.userRatingCount != null && ` (${d.userRatingCount.toLocaleString('ko-KR')})`,
          d?.rating != null && d?.primaryTypeDisplayName?.text && ' · ', d?.primaryTypeDisplayName?.text),
        d?.editorialSummary?.text && h('div', { class: 'pt-summary' }, d.editorialSummary.text),
        (d?.formattedAddress || stop.address) && h('div', { class: 'pt-line' }, d?.formattedAddress || stop.address),
        hours && h('div', { class: 'pt-line' }, d?.currentOpeningHours?.openNow != null && h('b', { class: d.currentOpeningHours.openNow ? 'open' : 'closed' }, d.currentOpeningHours.openNow ? '영업 중 · ' : '영업 종료 · '), `오늘 ${hours}`),
        lines.length > 0 && h('div', { class: 'pt-lines' }, lines.map((L) => lineBadge(L, st))),
        loading && h('div', { class: 'pt-line pt-loading' }, '정보 불러오는 중…'),
        h('div', { class: 'pt-more' }, '눌러서 자세히 보기'))].filter(Boolean));
    tip.onclick = () => { hidePinTip(); open(); };
    // beside the pin: right of it, or left when there is no room
    const r = el.getBoundingClientRect(), w = wrap.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = r.right - w.left + 10, top = r.top - w.top + r.height / 2 - 40;
    if (left + tw > w.width - 8) left = r.left - w.left - tw - 10;
    top = Math.max(8, Math.min(top, w.height - th - 8));
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${top}px`;
  }

  async function placeDetails(p) {
    if (MOCK || !S.googleKey || VIEW || p.noDetails) return null;
    let id = p.placeId && !p.placeId.startsWith('mock-') ? p.placeId : null;
    if (!id) {
      // stops added by coordinates (or before place IDs were kept): find the place by name right there
      const j = await fetchJson('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': S.googleKey, 'X-Goog-FieldMask': 'places.id' },
        body: JSON.stringify({ textQuery: p.name, languageCode: 'ko', maxResultCount: 1,
          locationBias: { circle: { center: { latitude: p.lat, longitude: p.lng }, radius: 200 } } }),
      }, 'Places API');
      id = j.places?.[0]?.id;
      if (!id) return null;
    }
    p.placeId = p.placeId || id;
    return fetchJson(`https://places.googleapis.com/v1/places/${encodeURIComponent(id)}?languageCode=ko&regionCode=JP`, {
      headers: { 'X-Goog-Api-Key': S.googleKey, 'X-Goog-FieldMask': PLACE_FIELDS },
    }, 'Place Details');
  }

  // stopNo: set when the place is already in the itinerary (opened from a stop card or its pin)
  const wikiPhotos = new Map(); // name → { src, page } | null
  async function wikiPhoto(p) {
    const name = String(p.name || '').trim();
    if (!name || MOCK) return null;
    if (wikiPhotos.has(name)) return wikiPhotos.get(name);
    let out = null;
    try {
      const j = await fetchJson(`https://ko.wikipedia.org/w/api.php?${new URLSearchParams({
        action: 'query', format: 'json', origin: '*', redirects: '1', prop: 'pageimages|coordinates',
        piprop: 'thumbnail|name', pithumbsize: '800', titles: name,
      })}`, {}, 'Wikipedia');
      const pg = Object.values(j.query?.pages || {})[0];
      const c = pg?.coordinates?.[0];
      const near = c ? haversine({ lat: c.lat, lng: c.lon }, p) < 1500 : false;
      // logos, maps and diagrams make poor photos
      if (pg?.thumbnail?.source && near && !/logo|symbol|emblem|map|flag|\.svg/i.test(pg.pageimage || '')) {
        out = { src: pg.thumbnail.source, page: `https://ko.wikipedia.org/wiki/${encodeURIComponent(pg.title)}` };
      }
    } catch (e) { console.warn('wiki photo failed', e); return null; }
    wikiPhotos.set(name, out);
    return out;
  }

  async function showPlace(p, stopNo = null, prefetched = null) {
    // a station picked on a line card keeps that line on the map (p.fromLine: back to it); anything else clears it
    lineShown = null;
    stationLineShown = null;
    if (p.fromLine == null) clearLineMap();
    if (!stationsData) loadStations().then(() => { if (placeShown?.p === p) renderPlaceCard(); });
    if (isPhone()) setSheet('peek');
    // stops are opened from the day on screen, so that day and the stop number say which visit this is
    const dayNo = stopNo ? state.days.findIndex((d) => d.id === state.activeDayId) + 1 : null;
    placeCardCollapsed = false;
    const cur = placeShown = { p, d: null, loading: true, stopNo, dayNo };
    renderPlaceCard();
    showPlaceOnMap();
    // (no Wikipedia photo for a station: the card is about its lines)
    if (!p.station && !isRailStation(p.types)) wikiPhoto(p).then((w) => { cur.wiki = w; if (placeShown === cur && w) renderPlaceCard(); });
    try { cur.d = prefetched || await placeDetails(p); } catch (e) { console.warn(e); cur.error = e.message; }
    cur.loading = false;
    if (placeShown === cur) renderPlaceCard();
  }
  function showPlaceOnMap() {
    if (!placeShown || !mapView || (mapView instanceof MapLibreView && !mapView.map?.getSource('jrm-paths'))) return;
    const { p, stopNo } = placeShown;
    if (stopNo) { mapView.showTemp(null); mapView.focus(p); }
    else mapView.showTemp(p);
  }
  function closePlace() {
    placeShown = null;
    lineShown = null;
    stationLineShown = null;
    clearLineMap();
    renderPlaceCard();
    mapView?.showTemp?.(null);
  }

  // ── a whole line: from a station card's line row or the search box ──
  // Track and station order from data/line-shapes.json (tools/build-line-shapes.mjs, OpenStreetMap routes,
  // loaded the first time a line is shown); a line without a track there is drawn station to station.
  let lineShapesJob = null, lineShapes = null, lineShown = null; // lineShown: { idx, from: the place to go back to, loading }
  function loadLineShapes() {
    lineShapesJob ||= fetch(`data/line-shapes.json?v=${SELF_VERSION || 0}`).then((r) => r.json()).then((j) => (lineShapes = j.lines || {}))
      .catch((e) => { console.warn('line shapes', e); lineShapesJob = null; return {}; });
    return lineShapesJob;
  }
  // the line's colour as its mark shows it (the same order as the route cards' colours)
  // the colour a ride of the line has on a route card: the timetable feeds' colour of the line (line-shapes
  // `c`; OSM's colours can be far off: 常磐線 pure blue, N'EX none), else OSM's, through styleRoute (mark
  // colours, JR company colours) like a ride
  function lineColor(idx, st) {
    const L = stationsData.lines[idx];
    const o = { provider: 'transitous', steps: [{ ...lineStep(L, st), color: lineShapes?.[idx]?.c || colourHex(L.c) || COLORS.rail }], paths: [] };
    styleRoute(o);
    return o.steps[0].color || COLORS.rail;
  }
  // the line's stations in running order (the shape file), else the data's stations of the line
  function lineStations(idx, shape) {
    const order = shape?.s?.map((i) => stationsData.stations[i]).filter(Boolean);
    return order?.length ? order : stationsData.stations.filter((st) => st[5].includes(idx));
  }
  async function showLine(idx, from = null) {
    await loadStations();
    const L = stationsData?.lines[idx];
    if (!L) return;
    placeShown = null;
    stationLineShown = null;
    placeCardCollapsed = false;
    lineShown = { idx, from, loading: true };
    mapView?.showTemp?.(null);
    if (isPhone()) setSheet('peek');
    renderPlaceCard();
    const shape = (await loadLineShapes())[idx];
    if (lineShown?.idx !== idx) return; // another card opened meanwhile
    lineShown.loading = false;
    const sts = lineStations(idx, shape);
    const lines = shape?.p?.length ? shape.p.map((p) => decodePolyline(p, 5))
      : shape?.s ? [sts.map((st) => [st[3], st[4]])] : [];
    mapView?.showLine?.({ lines, stops: sts.map((st) => [st[3], st[4]]), color: lineColor(idx, sts[0]) });
    renderPlaceCard();
  }
  function clearLineMap() { mapView?.showLine?.(null); }
  function closeLine() { if (lineShown) { lineShown = null; renderPlaceCard(); } clearLineMap(); }
  function lineCard(card) {
    const { idx, from, loading } = lineShown;
    const L = stationsData.lines[idx];
    // (in running order once the shape file is in: showLine draws the card again then)
    const sts = lineStations(idx, lineShapes?.[idx]);
    const first = sts[0];
    const name = koOf(lineTitle(L), 'line') || lineTitle(L);
    const back = from && h('button', { type: 'button', class: 'icon-btn', title: '역으로', 'aria-label': '역으로', onclick: () => showPlace(from) }, icon('back'));
    const list = h('ol', { class: 'pc-stops', style: `--c:${lineColor(idx, first)}` }, sts.map((st) => {
      const p = { ...stationPlace(st), fromLine: idx };
      return h('li', null, h('button', { type: 'button', class: 'linklike', onclick: () => showPlace(p) }, p.name));
    }));
    replacePlaceCard(card,
      h('div', { class: 'pc-head' },
        back,
        h('div', { class: 'pc-title pc-line-title' }, lineBadge(L, first),
          h('div', null, h('div', { class: 'pc-name' }, name), h('div', { class: 'pc-sub' }, koCompany(L.op), ` · 역 ${sts.length}곳`))),
        placeCardToggle(), placeCardClose()),
      !placeCardCollapsed && h('div', { class: 'pc-body' }, loading && h('div', { class: 'pc-loading' }, '노선 불러오는 중…'), h('div', { class: 'pc-sec' }, '지나는 역'), list));
  }

  // ── stations: which lines stop there (data/stations.json, built from OpenStreetMap) ──
  let stationsData = null, stationsLoading = null;
  // A few OpenStreetMap lines carry a line name where the operator goes ("東海道・伊東線", "池袋線系統",
  // "名鉄線路線"): the station card then showed it as the company. Put the company back.
  function fixLineOperators(d) {
    if (!d?.lines) return d;
    const BAD = /線(系統)?$|線路線$/;
    const stationsOf = new Map();
    d.stations.forEach((st) => { for (const i of st[5]) (stationsOf.get(i) || stationsOf.set(i, []).get(i)).push(st); });
    d.lines.forEach((L, i) => {
      // OpenStreetMap's "JR常磐線" (the line through 日暮里, 上野) says JL, the local line on the Chiyoda
      // line that never comes here: it is JJ
      if (L.n === 'JR常磐線' && L.ref === 'JL') L.ref = 'JJ';
      if (!BAD.test(L.op || '')) return;
      if (/^西武/.test(L.n)) L.op = '西武鉄道';
      else if (/^名古屋鉄道|^名鉄/.test(L.n)) L.op = '名古屋鉄道';
      else if (/^都電/.test(L.n)) L.op = '東京都交通局';
      else {
        // a JR line: the JR company most of the other lines at its stations belong to
        const count = new Map();
        for (const st of stationsOf.get(i) || []) for (const j of st[5]) {
          const op = d.lines[j]?.op || '';
          if (j !== i && /旅客鉄道/.test(op)) count.set(op, (count.get(op) || 0) + 1);
        }
        const best = [...count].sort((a, b) => b[1] - a[1])[0];
        if (best) L.op = best[0];
      }
    });
    return d;
  }
  function loadStations() {
    // stations-national.json: stations.json's 2,724 stations and 325 lines (same indexes) plus the rest of
    // Japan from MLIT N02 with only their operators (st[6]: operator ids / names, st[7]: source)
    // (station-codes.json, station numbers from Wikidata, comes with it: styleRoute fills numbers from it;
    // without it the routes just keep the feed's numbers)
    if (stationsLoading) return stationsLoading;
    const codes = fetch(`data/station-codes.json?v=${SELF_VERSION || 0}`).then((r) => r.json()).then((j) => j.s || [])
      .catch((e) => { console.warn('station codes', e); return []; });
    stationsLoading = fetch(`data/stations-national.json?v=${SELF_VERSION || 0}`).then((r) => r.json())
      .then(async (d) => { d.codes = await codes; return (stationsData = fixLineOperators(d)); })
      .catch((e) => { console.warn('stations data', e); stationsLoading = null; return null; });
    return stationsLoading;
  }
  // a ride's station number the feed left out: from the station (station-codes.json) whose numbers include
  // one of the ride's line symbol ("Z" → Z01 at 渋谷), the nearest of the same name within 800 m (なんば =
  // 難波 by their reading; big stations' points lie apart), else one within 150 m (a station whose own entry
  // has no numbers must not take the next station's: 大通 is not バスセンター前's T10, 490 m off).
  // JR West writes its numbers "JR-A47": a JR West ride takes only those (京都's B01 is 近鉄's), every other
  // ride only numbers without it.
  let codeGrid = null;
  function codeNear(sym, coord, ride, name) {
    const list = stationsData?.codes;
    if (!sym || !coord || !list?.length) return null;
    const CELL = 0.01, cell = (v) => Math.floor(v / CELL);
    if (!codeGrid || codeGrid.list !== list) {
      codeGrid = { list, map: new Map() };
      for (const x of list) { const k = `${cell(x[0])},${cell(x[1])}`; (codeGrid.map.get(k) || codeGrid.map.set(k, []).get(k)).push(x); }
    }
    const re = new RegExp(`^${jrCompany(rideOperator(ride)) === 'JR西日本' ? 'JR-' : ''}${sym}-?(\\d{1,3})$`);
    const key = name ? stKey(name) : '', ko = name ? stReading(name) : null;
    // (the entry's name may lead with its operators: 東急電鉄・東京メトロ渋谷駅)
    const named = (x) => key && x[3] && (stKey(x[3]).endsWith(key) || (ko && (stReading(x[3]) || '').endsWith(ko)));
    let best = null, bestD = Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const x of codeGrid.map.get(`${cell(coord[0]) + a},${cell(coord[1]) + b}`) || []) {
      const hit = x[2].split(' ').map((c) => re.exec(c)).find(Boolean);
      if (!hit) continue;
      const dist = haversine({ lat: coord[0], lng: coord[1] }, { lat: x[0], lng: x[1] });
      if (dist <= (named(x) ? 800 : 150) && dist < bestD) { best = { s: sym, n: hit[1] }; bestD = dist; }
    }
    return best;
  }
  const stKey = (x) => String(x || '').normalize('NFKC').replace(/[〈<(（\[].*$/, '').replace(/(駅|역)$/, '').replace(/\s+/g, '').trim();
  // a line badge of the station detail map (PROTO): the symbol and short Korean name the route cards use
  // ("JY" 야마노테선, "G" 긴자선), or a JR company ("JR" JR 동일본) where the platforms' line is not known;
  // null until the station data is in
  const JR_CO = { jre: 'JR東日本', jrc: 'JR東海', jrw: 'JR西日本', jrq: 'JR九州', jrh: 'JR北海道', jrs: 'JR四国' };
  // `icon`: the mark file the route cards show (lineMark: the train's or line's own mark, else the
  // operator's logo for a line with no symbol), drawn into the badge; `sym` for a line with no file
  const SK_FILE = { jre: 'jre', jrc: 'jrc', jrw: 'jrw', jrq: 'jrk', jrh: 'jrh' };
  function stationDisplayName(st, name) {
    const prefix = st[0] === 'なんば' && st[6]?.includes('nankai') ? '난카이 ' : '';
    return prefix + String(name).replace(/(역|駅)$/, '') + '역';
  }

  // Show the station under the mark. The line name is available in the platform popup.
  function detailLineInfo(line, st, includeLineName = false) {
    if (!stationsData) { loadStations(); return null; }
    const idx = Number(line), L = stationsData.lines[idx];
    const S = st !== '' && st != null ? stationsData.stations[Number(st)] : null;
    const koStation = S && (S[1] && !N.hasJapanese(S[1]) ? S[1]
      : N.ko(S[0], learned) || (S[2] && N.romajiKo(S[2])) || koOf(S[0], 'station', [S[3], S[4]]));
    const name = S ? stationDisplayName(S, koStation || S[0]) : '';
    const wait = !!S && (!koStation || N.hasJapanese(koStation));
    if (line === 'rail:jrw:하카타미나미선') {
      return { sym: 'JR', name, lineName: '하카타미나미선', wait, icon: O.identify('JR西日本', { knownOnly: true }).find((x) => x.logo)?.logo || null };
    }
    const shinkansen = line.startsWith('sk:') ? line.split(':') : null;
    if (shinkansen) {
      const [, co, lineName] = shinkansen;
      return { sym: '', name, lineName, wait, icon: SK_FILE[co] ? `icons/lines/shinkansen-${SK_FILE[co]}.svg` : null };
    }
    // (a company, where the line isn't known: its logo, 한신)
    if (line.startsWith('op:')) {
      const d = O.identify(line.slice(3))[0];
      const operator = d?.label || d?.name || '';
      return { sym: '', name, lineName: N.hasJapanese(operator) ? koCompany(operator) : operator, wait, icon: d?.logo || null };
    }
    // (a JR company: its logo)
    if (line.startsWith('jr:')) {
      const ja = JR_CO[line.slice(3)] || 'JR';
      return { sym: 'JR', name, lineName: koCompany(ja), wait, icon: O.identify(ja, { knownOnly: true }).find((x) => x.logo)?.logo || null };
    }
    if (!L) return null;
    const title = includeLineName ? lineTitle(L) : '', ko = title && koOf(title, 'line'), translated = ko && !N.hasJapanese(ko);
    const short = translated ? ko.replace(OPERATOR_PREFIX, '').replace(OPERATOR_PREFIX, '').replace(/^(전철|철도|지하철)\s+/, '').trim() : '';
    const lineName = !short || /^(본선|지선|선|본)$/.test(short) ? (translated ? ko.replace(/^JR\s*/, '') : title) : short;
    // (where the line is, for the marks of a region: the badge's station, else the line's first)
    const step = lineStep(L, S && S[5].includes(idx) ? S : stationsData.stations.find((x) => x[5].includes(idx)));
    const sym = lineSymbol(step) || '';
    return { sym, name, lineName, wait, icon: lineIcon(step) || (!sym && operatorLogoKey(step)) || null };
  }
  // a station of the data as a place card opens it (no Google lookup)
  function stationPlace(st) {
    // (koOf: a name the dictionary lacks is looked up; the station data's Korean comes first)
    const ko = st[1] || koOf(st[0], 'station', [st[3], st[4]]);
    return { name: stationDisplayName(st, ko && !N.hasJapanese(ko) ? ko.replace(/〈.*〉$/, '') : st[0]), lat: st[3], lng: st[4], station: st, noDetails: true };
  }
  // the station a place card is about: one given by the map, or a station of the same name within 300 m
  function stationFor(p, d) {
    if (p.station) return p.station;
    if (!stationsData) return null;
    const names = [p.name, d?.displayName?.text].filter(Boolean);
    const looksStation = names.some((n) => /(역|駅)(\s|$|\()/.test(n)) || /역|station/i.test(d?.primaryTypeDisplayName?.text || '');
    if (!looksStation) return null;
    const keys = names.map(stKey);
    let best = null, bestD = 300;
    for (const st of stationsData.stations) {
      const dist = haversine(p, { lat: st[3], lng: st[4] });
      if (dist < bestD && keys.some((k) => k === stKey(st[0]) || (st[1] && k === stKey(st[1])))) { best = st; bestD = dist; }
    }
    return best;
  }
  // lines of a station, one per line: the data can list a line twice under two operator spellings
  // (東武大師線 / 東武鉄道大師線), so the name without the operator is the key. Not the symbol and
  // colour: branches share them (京王線 and 相模原線, スカイツリーライン and 大師線) and are lines of their own.
  const LINE_OPS = /^(東日本旅客鉄道|JR東日本|JR|東京地下鉄|東京メトロ|東京都交通局|都営|東武鉄道|東武|京王電鉄|京王|京成電鉄|京成|小田急電鉄|小田急|東急電鉄|東急|西武鉄道|西武|京浜急行電鉄|京急|相模鉄道|相鉄)\s*/;
  // The service type after the name ("京成電鉄 京成本線 通勤", "… 快速") is the same line too: one row,
  // under its shortest name.
  const SERVICE_TAIL = /(?:\s+(?:通勤|快速|区間|区快|特急|急行|準急|普通|各停|快特|特|新|準|みやこ路|シャトル)|各駅(?:停車)?)$/;
  function stationLines(st) {
    const byKey = new Map();
    for (const i of st[5]) {
      const L = stationsData.lines[i];
      // the operator twice ("京成電鉄 京成本線" and "京成本線" both → 本線), so the key carries the operator
      const bare = String(L.n || '').normalize('NFKC').replace(LINE_OPS, '').replace(LINE_OPS, '').replace(SERVICE_TAIL, '').trim();
      const k = /^(線|ライン)$/.test(bare) ? L.n : `${companyKey(L.op)}|${bare}`;
      const had = byKey.get(k);
      if (!had || String(L.n).length < String(had.n).length) byKey.set(k, L);
    }
    return [...byKey.values()];
  }
  // a line of the station data as a ride, placed at the station (area rules, which JR) for its mark
  const lineStep = (L, station) => ({ kind: 'rail', line: L.n, company: L.op, color: colourHex(L.c) || COLORS.rail,
    fromNo: L.ref ? { s: L.ref } : null, ...(station ? { fromCoord: [station[3], station[4]] } : {}) });
  // the same choice as a ride on a route card (lineMark): train mark, line mark, symbol, operator logo
  function lineBadge(L, station) { return lineMark(lineStep(L, station)); }
  // official station-layout pages: a search on each operator's own site finds the right page
  const OPERATOR_SITES = [
    [/東京地下鉄|東京メトロ/, 'tokyometro.jp', '도쿄메트로'], [/東京都交通局|都営/, 'kotsu.metro.tokyo.jp', '도에이'],
    [/東日本旅客鉄道|JR東日本/, 'jreast.co.jp', 'JR 동일본'], [/東海旅客鉄道|JR東海/, 'jr-central.co.jp', 'JR 도카이'],
    [/東武/, 'tobu.co.jp', '도부'], [/京成/, 'keisei.co.jp', '게이세이'], [/京王/, 'keio.co.jp', '게이오'], [/小田急/, 'odakyu.jp', '오다큐'],
    [/東急/, 'tokyu.co.jp', '도큐'], [/西武/, 'seibu-group.co.jp', '세이부'], [/京浜急行|京急/, 'keikyu.co.jp', '게이큐'],
    [/相模鉄道|相鉄/, 'sotetsu.co.jp', '소테쓰'], [/東京モノレール/, 'tokyo-monorail.co.jp', '도쿄 모노레일'], [/ゆりかもめ/, 'yurikamome.co.jp', '유리카모메'],
    [/首都圏新都市鉄道|つくばエクスプレス/, 'mir.co.jp', '쓰쿠바 익스프레스'], [/東京臨海高速鉄道|りんかい/, 'twr.co.jp', '린카이선'],
  ];
  function yardLinks(st, lines) {
    const out = [], seen = new Set();
    for (const L of lines) {
      const site = OPERATOR_SITES.find(([re]) => re.test(L.op));
      const label = site ? site[2] : koCompany(L.op);
      if (seen.has(label)) continue;
      seen.add(label);
      const q = `${st[0]}駅 構内図${site ? ` site:${site[1]}` : ` ${L.op}`}`;
      out.push(h('a', { href: `https://www.google.com/search?q=${encodeURIComponent(q)}`, target: '_blank', rel: 'noopener' }, icon('search'), `${label} 구내도`));
    }
    return out;
  }
  // operators (with marks) always; lines and station-layout links where the data has the lines
  // (most stations outside the big cities have only their operator)
  function stationSection(st) {
    const lines = stationLines(st), companies = stationCompanies(st);
    return h('div', { class: 'pc-station' },
      // PROTO: zoom into the station's detail map
      mapView?.detail?.focus && h('button', { type: 'button', class: 'station-detail-open', onclick: () => mapView.detail.focus(st, stationsData.stations.indexOf(st)) }, '역 상세지도 보기'),
      h('div', { class: 'pc-sec' }, '운영사'),
      companies.length
        ? h('ul', { class: 'pc-operators' }, companies.map((op) => h('li', null, operatorLogos(op), h('span', { title: op.label }, koCompany(op.label)))))
        : h('p', { class: 'pc-unknown' }, '운영사 정보를 확인하지 못했습니다.'),
      lines.length > 0 && h('div', { class: 'pc-sec' }, '지나는 노선'),
      // a line row opens the whole line (map zoomed out to it, its stations in order)
      lines.length > 0 && h('ul', { class: 'pc-lines' }, lines.map((L) => h('li', { class: 'pc-line-link', role: 'button', tabindex: 0, title: '노선 전체 보기',
        onclick: (e) => { if (!e.target.closest('a')) showLine(stationsData.lines.indexOf(L), placeShown?.p || stationPlace(st)); },
        onkeydown: (e) => { if (e.key === 'Enter') showLine(stationsData.lines.indexOf(L), placeShown?.p || stationPlace(st)); } }, lineBadge(L, st),
        h('span', { class: 'ln' }, koOf(lineTitle(L).replace(SERVICE_TAIL, ''), 'line') || L.n),
        h('span', { class: 'op' }, companyKo(L.op))))),
      lines.length > 0 && h('div', { class: 'pc-sec' }, '역 구내도 (공식 사이트)'),
      lines.length > 0 && h('div', { class: 'pc-yard' }, yardLinks(st, lines)));
  }

  // High-speed services share track and platforms. Keep their stop patterns separate from the physical line.
  const SHINKANSEN_TOHOKU_STOPS = '東京/上野/大宮/小山/宇都宮/那須塩原/新白河/郡山/福島/白石蔵王/仙台/古川/くりこま高原/一ノ関/水沢江刺/北上/新花巻/盛岡/いわて沼宮内/二戸/八戸/七戸十和田/新青森';
  const SHINKANSEN_TOKAIDO_STOPS = '東京/品川/新横浜/小田原/熱海/三島/新富士/静岡/掛川/浜松/豊橋/三河安城/名古屋/岐阜羽島/米原/京都/新大阪';
  const STATION_SERVICE_LINES = {
    '도호쿠 신칸센': [TOHOKU_SHINKANSEN, /^(はやぶさ|はやて|やまびこ|なすの)/, SHINKANSEN_TOHOKU_STOPS],
    '도카이도 신칸센': ['東海道新幹線', /^(のぞみ|ひかり|こだま)/, SHINKANSEN_TOKAIDO_STOPS],
    '산요 신칸센': ['山陽新幹線', /^(のぞみ|ひかり|こだま|みずほ|さくら)/, SHINKANSEN_TOKAIDO_STOPS + '/新神戸/西明石/姫路/相生/岡山/新倉敷/福山/新尾道/三原/東広島/広島/新岩国/徳山/新山口/厚狭/新下関/小倉/博多'],
    '규슈 신칸센': ['九州新幹線', /^(みずほ|さくら|つばめ)/, '博多/新鳥栖/久留米/筑後船小屋/新大牟田/新玉名/熊本/新八代/新水俣/出水/川内/鹿児島中央'],
    '니시큐슈 신칸센': ['西九州新幹線', /^かもめ/, '武雄温泉/嬉野温泉/新大村/諫早/長崎'],
    '조에쓰 신칸센': ['上越新幹線', /^(とき|たにがわ)/, '東京/上野/大宮/熊谷/本庄早稲田/高崎/上毛高原/越後湯沢/浦佐/長岡/燕三条/新潟'],
    '호쿠리쿠 신칸센': ['北陸新幹線', /^(かがやき|はくたか|あさま|つるぎ)/, '東京/上野/大宮/熊谷/本庄早稲田/高崎/安中榛名/軽井沢/佐久平/上田/長野/飯山/上越妙高/糸魚川/黒部宇奈月温泉/富山/新高岡/金沢/小松/加賀温泉/芦原温泉/福井/越前たけふ/敦賀'],
    '홋카이도 신칸센': ['北海道新幹線', /^(はやぶさ|はやて)/, '東京/上野/大宮/仙台/盛岡/いわて沼宮内/二戸/八戸/七戸十和田/新青森/奥津軽いまべつ/木古内/新函館北斗'],
    '야마가타 신칸센': ['山形新幹線', /^つばさ/, '東京/上野/大宮/宇都宮/郡山/福島/米沢/高畠/赤湯/かみのやま温泉/山形/天童/さくらんぼ東根/村山/大石田/新庄'],
    '하카타미나미선': ['博多南線', /./, '博多/博多南'],
    '아키타 신칸센': ['秋田新幹線', /^こまち/, '東京/上野/大宮/仙台/盛岡/雫石/田沢湖/角館/大曲/秋田'],
  };
  const STATION_RAIL_MODES = 'RAIL,SUBURBAN,SUBWAY,TRAM,HIGHSPEED_RAIL,LONG_DISTANCE,REGIONAL_RAIL,NIGHT_RAIL';

  function showStationLine(properties, [lng, lat]) {
    const ids = [...new Set(String(properties.lines || properties.line || '').split('|').filter(Boolean))];
    if (!ids.length) return;
    placeShown = null;
    lineShown = null;
    clearLineMap();
    mapView?.showTemp?.(null);
    if (isPhone()) setSheet('peek');
    placeCardCollapsed = false;
    const selection = stationLineShown = { ids, id: ids[0], loading: true, departures: [], point: { lat, lng }, lc: properties.lc || null };
    renderPlaceCard();
    loadStations().then((data) => {
      if (stationLineShown !== selection) return;
      selection.st = properties.st === '' || properties.st == null ? null : data?.stations[Number(properties.st)];
      if (!selection.st && data) {
        const local = data.stations.filter((st) => haversine(selection.point, { lat: st[3], lng: st[4] }) <= 500);
        const compatible = local.filter((st) => ids.some((id) => st[5].includes(Number(id)) || st[6]?.includes(id.split(':')[1])));
        selection.st = (compatible.length ? compatible : local).sort((a, b) =>
          haversine(selection.point, { lat: a[3], lng: a[4] }) - haversine(selection.point, { lat: b[3], lng: b[4] }))[0];
      }
      selectStationLine(selection, selection.id);
    });
  }

  function stationLineMeta(id, station) {
    const idx = Number(id), line = stationsData?.lines[idx];
    const info = detailLineInfo(id, station ? stationsData.stations.indexOf(station) : null, true);
    const pattern = STATION_SERVICE_LINES[line?.n === TOHOKU_SHINKANSEN ? '도호쿠 신칸센' : id.split(':')[2]];
    const operator = line?.op || JR_CO[id.split(':')[1]] || (id.startsWith('op:') ? id.slice(3) : '');
    const service = pattern?.[0] || (line && lineTitle(line));
    return { id, idx, info, line, pattern, operator, service, name: info?.lineName || service || '운영사' };
  }

  function stationLineStops(meta) {
    if (meta.pattern) return meta.pattern[2].split('/');
    return (lineShapes?.[meta.idx]?.s || []).map((i) => stationsData.stations[i]?.[0]).filter(Boolean);
  }

  function nearLineStops(meta, st) {
    const order = stationLineStops(meta);
    const names = meta.service === '山陽新幹線' && st[0] === '新大阪' ? order.slice(order.indexOf('新大阪')) : order;
    const key = stKey(st[0]), alternate = stReading(st[0]);
    const i = names.findIndex((n) => stKey(n) === key || (alternate && stReading(n) === alternate));
    if (i < 0) return [];
    const circular = meta.line?.n === 'JR山手線';
    return [names[i - 1] || (circular && names.at(-1)), names[i + 1] || (circular && names[0])].filter(Boolean);
  }

  const sameStationName = (a, b) => {
    if (stKey(a) === stKey(b)) return true;
    const reading = stReading(a);
    return !!reading && reading === stReading(b);
  };
  const stationDepartureKey = (n) => stKey(n).replace(/^(?:JR|OsakaMetro|東京メトロ|東京地下鉄|都営)[,、]*/i, '').replace(/・.*$/, '');

  // A station's stops in the timetable feeds, kept (they hardly change): the card's first request (map/stops,
  // 0.6–1.8 s) is then skipped on any later visit. [stopId…] by station and place, 30 days, latest 400.
  const LS_STATION_STOPS = 'jrm:stationstops';
  let stationStopsMemo = null;
  const transitousJson = async (endpoint, query) => {
    const r = await fetch(`https://api.transitous.org/api/v6/${endpoint}?${query}`,
      { headers: { Accept: 'application/json', 'X-Client-Id': 'japan-route-map' }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`Transitous HTTP ${r.status}`);
    return r.json();
  };
  const stationStopsPending = new Map(); // (one lookup at a time for a key: ahead-of-time and a tap share it)
  function stationStops(st, point, modes) {
    stationStopsMemo ||= load(LS_STATION_STOPS, {}) || {};
    const key = `${st[0]}/${point.lat.toFixed(3)}/${point.lng.toFixed(3)}/${modes}`;
    const had = stationStopsMemo[key];
    if (had && Date.now() - had.at < 30 * 86400000) return Promise.resolve(had.stops);
    if (!stationStopsPending.has(key)) {
      const job = lookUpStationStops(st, point, modes, key);
      stationStopsPending.set(key, job);
      job.finally(() => stationStopsPending.delete(key)).catch(() => {});
    }
    return stationStopsPending.get(key);
  }
  async function lookUpStationStops(st, point, modes, key) {
    const radius = 0.006;
    const bounds = new URLSearchParams({ min: `${point.lat - radius},${point.lng - radius}`, max: `${point.lat + radius},${point.lng + radius}`, modes });
    const places = (await transitousJson('map/stops', bounds)).filter((p) => p.stopId && sameStationName(jaPart(p.name), st[0]));
    const stopDistance = (p) => haversine(point, { lat: p.lat, lng: p.lon });
    // the nearest stops of each feed: a station can be in two (Tokyo's named one, JR's numbered one: at
    // 横浜 the nearest was the numbered one, and only one line in ten could be told apart)
    // (and up to three of one feed: JR 難波 and 南海 難波, or 博多's JR and Shinkansen stops, are each
    // their own stop in the numbered feed)
    const byFeed = new Map();
    for (const p of places.sort((a, b) => stopDistance(a) - stopDistance(b))) {
      const feed = String(p.stopId).split('_')[0], list = byFeed.get(feed) || byFeed.set(feed, []).get(feed);
      if (list.length < 3) list.push(p);
    }
    const stops = [...byFeed.values()].flatMap((list, k) => list.map((p, n) => [n, k, p]))
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2].stopId).slice(0, 6);
    stationStopsMemo[key] = { at: Date.now(), stops };
    const keys = Object.keys(stationStopsMemo);
    if (keys.length > 400) keys.sort((a, b) => stationStopsMemo[a].at - stationStopsMemo[b].at).slice(0, keys.length - 400).forEach((k) => delete stationStopsMemo[k]);
    store(LS_STATION_STOPS, stationStopsMemo);
    return stops;
  }
  // (names as "保土ケ谷 Hodogaya" in the named feed: the Japanese only, as the line data spells them)
  function plainDeparture(r) {
    if (r.place) r.place.name = jaPart(r.place.name);
    for (const x of r.nextStops || []) x.name = jaPart(x.name);
    if (r.tripTo?.name) r.tripTo.name = jaPart(r.tripTo.name);
    if (r.routeLongName) r.routeLongName = jaPart(r.routeLongName);
    return r;
  }
  // The next departures at a station from all its stops. onPart(rows so far) as each stop answers: the card
  // shows the first trains without waiting for the slowest stop. Kept 45 s for the latest 8 stations, so a
  // badge looked at (hovered) first is ready when it is opened.
  const recentDepartures = new Map();
  function stationDepartures(st, point, highspeed, onPart) {
    const modes = highspeed ? 'HIGHSPEED_RAIL' : STATION_RAIL_MODES;
    const key = `${st[0]}/${point.lat.toFixed(3)}/${point.lng.toFixed(3)}/${modes}`;
    const had = recentDepartures.get(key);
    if (had && Date.now() - had.at < 45000) return had.job;
    const usable = (r) => (r.place?.departure || r.place?.scheduledDeparture) && !r.tripCancelled && !r.cancelled &&
      !String(r.pickupDropoffType || r.place?.pickupType || '').startsWith('NOT_ALLOWED') && sameStationName(r.place.name, st[0]);
    const job = (async () => {
      const stops = await stationStops(st, point, modes);
      const rows = [];
      await Promise.all(stops.map((stopId) => transitousJson('stoptimes',
        new URLSearchParams({ stopId, n: highspeed ? '48' : '64', mode: modes, fetchStops: 'true', withAlerts: 'false' }))
        .then((j) => {
          rows.push(...(j.stopTimes || []).map(plainDeparture).filter(usable));
          onPart?.(rows.slice());
        }, () => {})));
      return rows;
    })();
    recentDepartures.set(key, { at: Date.now(), job });
    if (recentDepartures.size > 8) recentDepartures.delete(recentDepartures.keys().next().value);
    job.catch(() => { if (recentDepartures.get(key)?.job === job) recentDepartures.delete(key); });
    return job;
  }

  const bareLine = (L) => String(L?.n || '').normalize('NFKC').replace(SERVICE_TAIL, '').trim();
  // the stops of a line by their keys, once
  const servedByCache = new Map();
  const servedBy = (i) => {
    if (!servedByCache.has(i)) servedByCache.set(i, new Set((lineShapes?.[i]?.s || []).map((k) => stKey(stationsData.stations[k]?.[0])).filter(Boolean)));
    return servedByCache.get(i);
  };
  function departuresOnLine(rows, meta, st) {
    const lineName = stationDepartureKey(meta.service);
    const sym = /^[A-Z]{1,3}$/.test(meta.info?.sym || '') ? meta.info.sym : '';
    const stops = stationLineStops(meta);
    const adjacent = nearLineStops(meta, st);
    const candidates = new Map();
    const keys = (names) => new Set(names.flatMap((n) => [stKey(n), stReading(n)].filter(Boolean)));
    const served = keys(stops), neighbors = keys(adjacent);
    const contains = (set, n) => set.has(stKey(n)) || set.has(stReading(n));
    const matching = rows.filter((row) => {
      const next = (row.nextStops || []).filter((s) => !s.cancelled && !sameStationName(s.name, st[0]));
      if (!next.length) return false;
      const route = [row.routeLongName, row.routeShortName, row.displayName, row.tripShortName].filter(Boolean);
      if (meta.pattern) {
        if (!route.some((n) => meta.pattern[1].test(n))) return false;
        if (!contains(served, next[0].name)) return false;
        if (meta.service === '山陽新幹線' && SHINKANSEN_TOKAIDO_STOPS.split('/').includes(st[0])) {
          const west = keys(stops.slice(stops.indexOf('新大阪') + 1));
          return next.some((p) => contains(west, p.name));
        }
        if (meta.service === '北海道新幹線' && !['新青森', '奥津軽いまべつ', '木古内', '新函館北斗'].includes(st[0])) {
          return ['奥津軽いまべつ', '木古内', '新函館北斗'].some((n) => next.some((p) => sameStationName(n, p.name)));
        }
        return true;
      }
      if (!meta.line || row.mode === 'HIGHSPEED_RAIL') return false;
      if (lineName && route.some((n) => stationDepartureKey(n) === lineName)) return true;
      // (the named feed's trains carry the line's code: JO, JT, G …)
      if (sym && String(row.routeShortName || '').normalize('NFKC') === sym) return true;
      if (!contains(served, next[0].name)) return false;
      // (JR West's numbered feed puts the line's letter before a train's name: "Ａ快速736号" — the letter
      // and a next stop on this line; A is both 京都線 and 神戸線, the next stop tells them apart)
      const letter = LINE_LETTER.exec(String(row.routeShortName || row.displayName || '').normalize('NFKC'))?.[0];
      if (letter && sym && letter === sym) return true;
      const name = next[0].name;
      const key = stKey(name);
      if (!candidates.has(key)) {
        const from = stationsNamed(st[0], [st[3], st[4]]);
        const to = stationsNamed(name, [next[0].lat, next[0].lon]);
        const other = new Set(to.flatMap((s) => s[5]));
        candidates.set(key, [...new Set(from.flatMap((s) => s[5]))].filter((i) => other.has(i)));
      }
      const shared = candidates.get(key);
      // (the data has copies of a line under other names: "JR神戸線" and "JR神戸線 新", the same code A —
      // one line, not rivals; told apart only from other lines)
      // (and "JR鹿児島本線 区快": the same line with a service after its name)
      const own = (i) => i === meta.idx || (!!meta.line.ref && stationsData.lines[i]?.ref === meta.line.ref)
        || bareLine(stationsData.lines[i]) === bareLine(meta.line);
      if (!shared.some(own)) return false;
      if (shared.every(own)) return contains(neighbors, name) || next.slice(1, 4).some((p) => contains(served, p.name));
      // two lines part after the next stop (吉塚: 鹿児島本線 on, 福北ゆたか線 off): the stops after it say which
      const later = next.slice(1, 4).map((p) => p.name);
      if (later.length) {
        const onOwn = later.some((n) => contains(served, n));
        const onRival = shared.filter((i) => !own(i)).some((i) => later.some((n) => servedBy(i).has(stKey(n))));
        if (onOwn && !onRival) return true;
        if (onRival && !onOwn) return false;
      }
      const distance = (i) => Math.min(...[stationsData.lines[i].c, lineShapes?.[i]?.c].filter(Boolean).map((c) => hexDist(c, row.routeColor)));
      const ownDistance = Math.min(...shared.filter(own).map(distance));
      return ownDistance <= 55 && shared.every((i) => own(i) || distance(i) - ownDistance >= 15);
    });
    const seen = new Set();
    return matching.filter((row) => {
      const key = `${row.place.departure || row.place.scheduledDeparture}/${row.headsign}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 24); // (the card shows three a direction)
  }

  async function selectStationLine(selection, id) {
    const request = {};
    Object.assign(selection, { id, request, loading: true, failed: false, departures: [] });
    renderPlaceCard();
    const meta = stationLineMeta(id, selection.st);
    try {
      await Promise.all([
        meta.line && !meta.pattern && !lineShapes ? loadLineShapes().then(() => {
          if (stationLineShown === selection && selection.request === request) renderPlaceCard();
        }) : null,
        (selection.st && (meta.line || meta.pattern) ? stationDepartures(selection.st, selection.point, !!meta.pattern && !id.startsWith('rail:'), (rows) => {
          // (the first stops' trains while the others are still coming)
          if (stationLineShown !== selection || selection.request !== request) return;
          selection.departures = departuresOnLine(rows, meta, selection.st);
          if (selection.departures.length) renderPlaceCard();
        }) : Promise.resolve([]))
          .then((rows) => { request.rows = rows; }, () => { request.failed = true; }),
      ]);
      if (stationLineShown !== selection || selection.request !== request) return;
      selection.departures = selection.st ? departuresOnLine(request.rows || [], meta, selection.st) : [];
      selection.failed = !!request.failed;
    } catch (error) {
      console.warn('station departures', error);
      selection.failed = true;
    } finally {
      if (stationLineShown === selection && selection.request === request) {
        selection.loading = false;
        renderPlaceCard();
      }
    }
  }

  function stationLineTimetable(meta, st) {
    if (st[0] === '東京' && (/東日本/.test(meta.operator) || meta.pattern)) return 'https://timetables.jreast.co.jp/timetable/list1039.html';
    if (st[0] === '仙台' && /東日本|JR東日本/.test(meta.operator)) return 'https://timetables.jreast.co.jp/timetable/list0913.html';
    if (st[0] === '博多' && meta.pattern) return 'https://eki.jr-odekake.net/top?id=0910127';
    if (st[0] === '新大阪' && meta.pattern) return 'https://eki.jr-odekake.net/top?id=0610155';
    const jrSites = { JR西日本: 'jr-odekake.net', JR北海道: 'jrhokkaido.co.jp', JR九州: 'jrkyushu.co.jp', JR四国: 'jr-shikoku.co.jp' };
    const site = OPERATOR_SITES.find(([re]) => re.test(meta.operator))?.[1] || jrSites[jrCompany(meta.operator)];
    const q = [st[0] + '駅', meta.service, '時刻表', site ? `site:${site}` : meta.operator].filter(Boolean);
    return `https://www.google.com/search?q=${encodeURIComponent(q.join(' '))}`;
  }

  let stationCardNames;
  function stationLineStationName(name) {
    const key = stKey(name);
    stationCardNames ||= new Map(stationsData.stations.filter((st) => st[1] || st[2])
      .map((st) => [stKey(st[0]), st[1] || N.romajiKo(st[2])]));
    return N.ko(key, learned) || stationCardNames.get(key) || koOf(key, 'station') || key;
  }

  // ── station + line card (a line badge of the station map) ──
  // As transit apps lay it out: the station and its line in the line's colour; a strip of the line with the
  // stations either side (tap: that station); the next trains by direction, minutes away; the other lines
  // there (tap: that line); a short strip map of the line round the station.
  const inkOn = (hex) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return '#fff';
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.62 ? '#1d1d1f' : '#fff';
  };
  function stationLineColour(meta, selection) {
    if (meta.line) return lineColor(meta.idx, selection.st) || selection.lc || COLORS.rail;
    return selection.lc || COLORS.rail;
  }
  // the line's stops round the station: [names before…, the station, names after…] and its place in them
  function stationLineWindow(meta, st, each = 3) {
    const order = stationLineStops(meta);
    const key = stKey(st[0]), alternate = stReading(st[0]);
    const i = order.findIndex((n) => stKey(n) === key || (alternate && stReading(n) === alternate));
    if (i < 0) return null;
    const circular = meta.line?.n === 'JR山手線';
    const at = (k) => (circular ? order[(k + order.length) % order.length] : order[k]);
    const before = [], after = [];
    for (let k = 1; k <= each; k++) {
      const b = at(i - k), a = at(i + k);
      if (b && (circular || i - k >= 0)) before.unshift(b);
      if (a && (circular || i + k < order.length)) after.push(a);
    }
    return { before, after, name: order[i] };
  }
  // another station of the line, by name: the card moves there (and the map with it)
  function openLineNeighbour(selection, name) {
    const meta = stationLineMeta(selection.id, selection.st);
    const on = stationsData.stations.filter((s) => sameStationName(s[0], name) && (!meta.line || s[5].includes(meta.idx)));
    const here = { lat: selection.st[3], lng: selection.st[4] };
    const st = on.sort((a, b) => haversine(here, { lat: a[3], lng: a[4] }) - haversine(here, { lat: b[3], lng: b[4] }))[0];
    if (!st) return;
    selection.st = st;
    selection.point = { lat: st[3], lng: st[4] };
    mapView?.map?.easeTo?.({ center: [st[4], st[3]], duration: 600 });
    selectStationLine(selection, selection.id);
  }

  function stationLineCard(card) {
    const selection = stationLineShown;
    const { st, id, ids, loading, failed, departures } = selection;
    const meta = stationLineMeta(id, st);
    const colour = stationLineColour(meta, selection), ink = inkOn(colour);
    const stationName = st ? stationPlace(st).name : '역 · 노선 정보';
    const mark = (m, cls = 'slc-mark') => (m.info?.icon ? h('img', { class: cls, src: m.info.icon, alt: '' })
      : h('span', { class: `${cls} slc-sym`, style: `--c:${m.line ? lineColor(m.idx, st) : colour}` }, m.info?.sym || (m.name || '?').slice(0, 1)));
    const head = h('div', { class: 'pc-head' },
      h('div', { class: 'pc-title' },
        h('div', { class: 'pc-name slc-name' }, stationName, ' ', h('span', { class: 'slc-line', style: `--c:${colour}` }, meta.name)),
        h('div', { class: 'pc-sub' }, [meta.operator && koCompany(meta.operator), st && st[0]].filter(Boolean).join(' · '))),
      placeCardToggle(), placeCardClose());
    if (placeCardCollapsed) { replacePlaceCard(card, head); return; }
    if (!st) { replacePlaceCard(card, head, h('div', { class: 'pc-body' }, h('p', { class: 'pc-unknown' }, loading ? '역 정보 불러오는 중…' : '연결된 역 정보가 없습니다.'))); return; }

    const win = stationLineWindow(meta, st);
    const prev = win?.before.at(-1), next = win?.after[0];
    const hop = (name) => (name ? () => openLineNeighbour(selection, name) : null);
    const strip = h('div', { class: 'slc-strip', style: `--c:${colour};--ink:${ink}` },
      h('button', { type: 'button', class: 'slc-side prev', disabled: !prev, onclick: hop(prev), title: prev ? '이전 역' : '' }, prev && '‹ ', prev ? stationLineStationName(prev) : ''),
      h('div', { class: 'slc-here' }, mark(meta), h('b', null, stationName.replace(/역$/, ''))),
      h('button', { type: 'button', class: 'slc-side next', disabled: !next, onclick: hop(next), title: next ? '다음 역' : '' }, next ? stationLineStationName(next) : '', next && ' ›'));

    // the next trains, by the stop they call at next: the line's two directions in its order
    const nowJst = Date.now() + JST;
    const groups = new Map();
    for (const r of departures) {
      const nx = r.nextStops.find((p) => !p.cancelled && !sameStationName(p.name, st[0]));
      if (!nx) continue;
      const k = stKey(nx.name);
      (groups.get(k) || groups.set(k, { next: nx.name, rows: [] }).get(k)).rows.push(r);
    }
    const sideOf = (g) => (prev && sameStationName(g.next, prev) ? 0 : next && sameStationName(g.next, next) ? 1 : 2);
    const dirs = [...groups.values()].sort((a, b) => sideOf(a) - sideOf(b)).slice(0, 2);
    const away = (time) => {
      const t = parseIsoJst(time), min = Math.floor((t - nowJst) / 60000);
      return min <= 0 ? { text: '곧 출발', soon: true } : min < 60 ? { text: `${min}분`, soon: min <= 5 } : { text: fmtHM(t), soon: false };
    };
    const destOf = (r, nx) => jaPart(String(r.tripTo?.name || r.headsign || nx).normalize('NFKC').replace(/^\(.+?\)\s*/, ''));
    const typeOf = (r) => {
      const m = /^\((.+?)\s+[A-Za-z][^)]*\)/.exec(String(r.headsign || '').normalize('NFKC'));
      const t = m?.[1] || '';
      return t && !/^(普通|各駅停車|各停)$/.test(t) ? trainTypeKo(t) : '';
    };
    const mainDest = (g) => {
      const counts = new Map();
      for (const r of g.rows) { const d = destOf(r, g.next); counts.set(d, (counts.get(d) || 0) + 1); }
      return [...counts].sort((a, b) => b[1] - a[1])[0][0];
    };
    // (both ways to the same end, as on a loop (山手線 to 大崎 both ways): named by the next stop instead)
    const sameEnds = dirs.length === 2 && sameStationName(mainDest(dirs[0]), mainDest(dirs[1]));
    const dirCard = (g) => {
      const main = sameEnds ? g.next : mainDest(g);
      return h('div', { class: 'slc-dir' },
        h('div', { class: 'slc-dir-head' }, `${stationLineStationName(main)} 방면`),
        h('ul', null, g.rows.slice(0, 3).map((r) => {
          const when = away(r.place.departure || r.place.scheduledDeparture), type = typeOf(r);
          return h('li', { title: fmtHM(parseIsoJst(r.place.departure || r.place.scheduledDeparture)) },
            h('span', { class: 'slc-dest' }, stationLineStationName(destOf(r, g.next)), type && h('span', { class: 'slc-type' }, type)),
            h('span', { class: `slc-when${when.soon ? ' soon' : ''}` }, when.text));
        })));
    };
    const times = h('div', { class: 'slc-times' },
      h('div', { class: 'slc-times-head' },
        h('span', { class: 'slc-tag' }, '시간표'),
        h('span', { class: 'slc-now' }, `일본 ${fmtHM(nowJst)}`),
        h('button', { type: 'button', class: 'icon-btn slc-refresh', title: '새로고침', 'aria-label': '새로고침', onclick: () => { recentDepartures.clear(); selectStationLine(selection, selection.id); } }, icon('refresh'))),
      dirs.length ? h('div', { class: 'slc-dirs' }, dirs.map(dirCard))
        : h('p', { class: 'pc-unknown', role: 'status' }, loading ? '시간표 불러오는 중…' : failed ? '출발 정보를 불러오지 못했습니다.' : '해당 노선의 출발 정보를 확인할 수 없습니다.'));

    // the other lines here (the badge's own first, then the station's): one per name
    const others = [];
    const seenNames = new Set([meta.name]);
    for (const i of [...ids, ...st[5].map(String)]) {
      if (i === id) continue;
      const m = stationLineMeta(i, st);
      if (!m.name || seenNames.has(m.name)) continue;
      seenNames.add(m.name);
      others.push(m);
    }
    const transfers = others.length > 0 && h('div', { class: 'slc-transfer' },
      h('span', { class: 'slc-k' }, '환승'),
      h('div', { class: 'slc-chips' }, others.map((m) => {
        const c = m.line ? lineColor(m.idx, st) : COLORS.rail;
        return h('button', { type: 'button', class: 'slc-chip', style: `--c:${c};--ink:${inkOn(c)}`, title: `${m.name} 보기`,
          onclick: () => { if (!ids.includes(m.id)) selection.ids = [...ids, m.id]; selectStationLine(selection, m.id); } },
        m.info?.icon && h('img', { src: m.info.icon, alt: '' }), m.name);
      })));

    // the line round the station: three stops either side
    const route = win && h('div', { class: 'slc-route', style: `--c:${colour}` },
      h('div', { class: 'pc-sec' }, '노선도'),
      h('ol', null, [...win.before.map((n) => [n, false]), [win.name, true], ...win.after.map((n) => [n, false])].map(([n, here]) =>
        h('li', { class: here ? 'here' : '' },
          here ? h('span', null, stationLineStationName(n))
            : h('button', { type: 'button', onclick: hop(n) }, stationLineStationName(n))))));

    const body = h('div', { class: 'pc-body slc' },
      strip, times, transfers, route,
      h('div', { class: 'pc-links slc-links' },
        h('a', { href: stationLineTimetable(meta, st), target: '_blank', rel: 'noopener' }, '운영사 시간표', icon('ext')),
        departures.length > 0 && h('a', { href: 'https://transitous.org/sources/', target: '_blank', rel: 'noopener' }, '시간표 출처')));
    replacePlaceCard(card, head, body);
  }

  // Every visit of a place across the days: "1일차 2번, 3일차 1번"
  function visitsOf(p) {
    const same = (st) => (p.placeId && st.placeId ? st.placeId === p.placeId
      : Math.abs(st.lat - p.lat) < 1e-5 && Math.abs(st.lng - p.lng) < 1e-5);
    const out = [];
    state.days.forEach((d, di) => d.stops.forEach((st, si) => { if (same(st)) out.push(`${di + 1}일차 ${si + 1}번`); }));
    return out;
  }

  // a website shown by its domain only ("senso-ji.jp"); Google redirects and long hosts as "웹사이트"
  function siteLabel(url) {
    try {
      const host = new URL(url).hostname.replace(/^www\./, '');
      return /(^|\.)google\./.test(host) || host.length > 28 ? '웹사이트' : host;
    } catch { return '웹사이트'; }
  }

  // ── 맛집 공유: restaurants people using the site put in, with stars (worker /eats, a D1 database) ──
  // "맛집" on the map shows the ones in view; a food place's card shows how it was rated and takes stars
  // (one rating per device, its own random id; no accounts). 3 reports hide one.
  const eats = { on: false, list: [], req: 0, timer: 0, looked: new Set(), busy: false, ready: false };
  const DEVICE = (() => {
    let d = load('jrm:device', null);
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(d || '')) {
      d = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
      store('jrm:device', d);
    }
    return d;
  })();
  const eatsBase = () => CFG.naviProxy.replace(/\/+$/, '');
  const eatsFetch = async (path, body) => {
    const res = await fetch(`${eatsBase()}${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, device: DEVICE }) } : undefined);
    if (!res.ok) throw new Error(`맛집 ${res.status}`);
    return res.json();
  };
  const eatBox = (s, w, n, e) => new URLSearchParams({ min: `${s},${w}`, max: `${n},${e}`, me: DEVICE });
  function mergeEats(list, replace) {
    const byId = new Map((replace ? [] : eats.list).map((x) => [x.id, x]));
    for (const x of list) byId.set(x.id, x);
    eats.list = [...byId.values()];
  }
  const eatOf = (p, d) => eats.list.find((x) => x.id === p.eat || (x.gid && x.gid === (p.placeId || d?.id))
    || (x.name === (d?.displayName?.text || p.name) && haversine(x, p) < 60));
  const isFoodPlace = (p, d) => !!p.eat || ['food', 'cafe'].includes(tagOf(p)?.id)
    // (Google: japanese_restaurant, ramen_restaurant, coffee_shop, bakery, food_court, bar …)
    || /restaurant|food|cafe|coffee|bakery|meal_|(^|_|\s)bar(\s|$)|izakaya|diner/.test([d?.primaryType, ...(d?.types || [])].join(' '));
  function drawEats() {
    const map = mapView instanceof MapLibreView ? mapView.map : null;
    // (not isStyleLoaded(): false while any tile is still coming, and the layer was never added)
    if (!map?.style?._loaded) { if (map) map.once('load', drawEats); return; }
    if (!map.getSource('jrm-eats')) {
      map.addSource('jrm-eats', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'jrm-eats-dot', type: 'circle', source: 'jrm-eats', paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 4.5, 16, 8.5], 'circle-color': '#f76707',
        'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
      // (names from zoom 11; where they crowd, the most rated keep theirs)
      map.addLayer({ id: 'jrm-eats-label', type: 'symbol', source: 'jrm-eats', minzoom: 11, layout: {
        'symbol-sort-key': ['-', 0, ['get', 'n']],
        'text-field': ['concat', ['get', 'name'], '\n', ['get', 'score']], 'text-font': ['Noto Sans Regular'], 'text-size': 12,
        'text-anchor': 'top', 'text-offset': [0, 0.9], 'text-max-width': 9 },
        paint: { 'text-color': '#c2410c', 'text-halo-color': '#fff', 'text-halo-width': 1.6 } });
      map.on('click', 'jrm-eats-dot', (e) => {
        const it = eats.list.find((x) => x.id === e.features?.[0]?.properties.id);
        if (it) showPlace({ name: it.name, lat: it.lat, lng: it.lng, placeId: it.gid || '', eat: it.id });
      });
      map.on('mouseenter', 'jrm-eats-dot', () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'jrm-eats-dot', () => { map.getCanvas().style.cursor = ''; });
    }
    map.getSource('jrm-eats').setData({ type: 'FeatureCollection', features: eats.on ? eats.list.map((x) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [x.lng, x.lat] },
      properties: { id: x.id, name: x.name, n: x.n || 0, score: x.n > 1 ? `${x.n}명 공유` : '' } })) : [] });
  }
  // (two buttons: the chip at the map's corner on computers, an icon inside the search bar on phones)
  function eatsChip(text) {
    for (const b of document.querySelectorAll('.eats-toggle')) {
      b.setAttribute('aria-pressed', String(eats.on));
      const n = b.querySelector('.chip-n');
      if (n) n.textContent = eats.on && text != null ? text : '';
    }
  }
  // the ones in view; zoomed out, the worker sends only the best rated few
  async function fetchEats() {
    const map = mapView instanceof MapLibreView ? mapView.map : null;
    if (!eats.on || !map) return;
    const b = map.getBounds();
    const req = ++eats.req;
    try {
      const j = await eatsFetch(`/eats?${eatBox(b.getSouth(), b.getWest(), b.getNorth(), b.getEast())}`);
      if (req !== eats.req) return;
      mergeEats(j.eats, true);
      drawEats();
      eatsChip(String(j.eats.length));
    } catch (e) { console.warn(e); eatsChip('!'); }
  }
  const eatsMoved = () => { clearTimeout(eats.timer); eats.timer = setTimeout(fetchEats, 350); };
  function toggleEats(on = !eats.on) {
    const map = mapView instanceof MapLibreView ? mapView.map : null;
    eats.on = on;
    try { localStorage.setItem('jrm:eats', on ? '1' : ''); } catch { /* storage blocked */ }
    if (map) { map.off('moveend', eatsMoved); if (on) map.on('moveend', eatsMoved); }
    eatsChip(on ? '…' : '');
    if (on) fetchEats(); else drawEats();
  }
  // a food place's card: what is known about it there, looked up once
  async function lookUpEat(p) {
    const key = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
    if (eats.looked.has(key)) return;
    eats.looked.add(key);
    try {
      const j = await eatsFetch(`/eats?${eatBox(p.lat - 0.002, p.lng - 0.002, p.lat + 0.002, p.lng + 0.002)}`);
      // (that box as it is now: one taken back there is gone from the list too)
      eats.list = eats.list.filter((x) => Math.abs(x.lat - p.lat) > 0.002 || Math.abs(x.lng - p.lng) > 0.002);
      mergeEats(j.eats, false);
      if (placeShown?.p === p) renderPlaceCard();
    } catch { eats.looked.delete(key); }
  }
  async function eatAction(run) {
    if (eats.busy) return;
    eats.busy = true;
    try { await run(); } catch (e) { alert(`맛집 공유에 실패했습니다: ${e.message}`); }
    eats.busy = false;
    const p = placeShown?.p;
    if (p) { eats.looked.delete(`${p.lat.toFixed(4)},${p.lng.toFixed(4)}`); await lookUpEat(p); }
    if (eats.on) fetchEats();
  }
  // every place card: "맛집으로 공유" (one share per device; the worker still keeps it as a 5-star rating),
  // or, once shared, how many shared it and 공유 취소 / 신고
  function eatSection(p, d) {
    if (VIEW || !eats.ready) return null;
    lookUpEat(p);
    const it = eatOf(p, d), mine = !!it?.myStars, n = it?.n || 0;
    const food = tagIcon(TAGS.find((t) => t.id === 'food'));
    const share = () => eatAction(() => eatsFetch('/eats', { name: d?.displayName?.text || p.name, lat: p.lat, lng: p.lng, gid: p.placeId || d?.id || '', stars: 5 }));
    if (!n) return h('button', { type: 'button', class: 'eat-add', onclick: share }, food, '맛집으로 공유');
    return h('div', { class: 'pc-eat' },
      h('div', { class: 'eat-head' },
        h('span', { class: 'eat-badge' }, food, '공유 맛집'),
        h('span', { class: 'eat-count' }, mine ? (n > 1 ? `나 외 ${n - 1}명이 공유` : '내가 공유함') : `${n}명이 공유`)),
      h('div', { class: 'eat-rate' },
        mine
          ? h('button', { type: 'button', class: 'linklike eat-undo', onclick: () => eatAction(() => eatsFetch(`/eats/${it.id}/remove`, {})) }, '공유 취소')
          : h('button', { type: 'button', class: 'btn eat-also', onclick: share }, '나도 공유'),
        !mine && h('button', {
          type: 'button', class: 'linklike eat-report', title: '맛집이 아니거나 장난이면 신고 (여러 명이 신고하면 숨겨집니다)',
          onclick: () => { if (confirm(`"${it.name}"을(를) 신고할까요? 이 기기에서는 바로 안 보이게 됩니다.`)) eatAction(() => eatsFetch(`/eats/${it.id}/report`, {})); },
        }, '신고')));
  }

  function renderPlaceCard() {
    const card = $('#placeCard');
    if (stationLineShown) { stationLineCard(card); return; }
    if (lineShown && stationsData) { lineCard(card); return; }
    if (!placeShown) { card.hidden = true; card.replaceChildren(); return; }
    const { p, d, loading } = placeShown;
    const today = (new Date(Date.now() + JST).getUTCDay() + 6) % 7; // Google lists Monday first
    const hours = d?.regularOpeningHours?.weekdayDescriptions || [];
    const photo = d?.photos?.[0]?.name
      ? `https://places.googleapis.com/v1/${d.photos[0].name}/media?maxWidthPx=640&key=${encodeURIComponent(S.googleKey)}` : null;
    const body = placeCardCollapsed ? null : h('div', { class: 'pc-body' },
      photo && h('img', { class: 'pc-photo', src: photo, alt: '', loading: 'lazy', onerror: (e) => e.currentTarget.remove() }),
      !photo && placeShown.wiki && !stationFor(p, d) && !isRailStation(d?.types) && h('figure', { class: 'pc-fig' },
        h('img', { class: 'pc-photo', src: placeShown.wiki.src, alt: '', loading: 'lazy', onerror: (e) => e.currentTarget.parentElement.remove() }),
        h('figcaption', null, h('a', { href: placeShown.wiki.page, target: '_blank', rel: 'noopener' }, '사진: 위키백과'))),
      loading && h('div', { class: 'pc-loading' }, '정보 불러오는 중…'),
      d?.editorialSummary?.text && h('p', { class: 'pc-summary' }, d.editorialSummary.text),
      h('ul', { class: 'pc-facts' },
        (d?.formattedAddress || p.address) && h('li', null, h('span', { class: 'pc-k' }, '주소'), h('span', null, d?.formattedAddress || p.address)),
        hours.length > 0 && h('li', null, h('span', { class: 'pc-k' }, '영업'),
          h('details', { class: 'pc-hours' },
            h('summary', null,
              d?.currentOpeningHours?.openNow != null && h('b', { class: d.currentOpeningHours.openNow ? 'open' : 'closed' }, d.currentOpeningHours.openNow ? '영업 중' : '영업 종료'),
              ' ', hours[today] ? hours[today].replace(/^[^:]+:\s*/, '오늘 ') : ''),
            h('ol', null, hours.map((line, i) => h('li', { class: i === today ? 'today' : '' }, line))))),
        d?.nationalPhoneNumber && h('li', null, h('span', { class: 'pc-k' }, '전화'), h('a', { href: `tel:${d.nationalPhoneNumber}` }, d.nationalPhoneNumber)),
        d?.websiteUri && h('li', null, h('span', { class: 'pc-k' }, '웹'), h('a', { href: d.websiteUri, target: '_blank', rel: 'noopener', class: 'pc-web', title: d.websiteUri }, siteLabel(d.websiteUri), icon('ext')))),
      stationFor(p, d) && stationSection(stationFor(p, d)),
      eatSection(p, d),
      h('div', { class: 'pc-links' },
        h('a', { href: d?.googleMapsUri || `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`, target: '_blank', rel: 'noopener' }, 'Google 지도에서 보기', icon('ext')),
        h('a', { href: `https://www.google.com/search?q=${encodeURIComponent(d?.displayName?.text || p.name)}`, target: '_blank', rel: 'noopener' }, icon('search'), 'Google 검색')),
      placeShown.error && h('p', { class: 'pc-err' }, `상세 정보를 불러오지 못했습니다: ${placeShown.error}`));
    replacePlaceCard(card,
      h('div', { class: 'pc-head' },
        p.fromLine != null && h('button', { type: 'button', class: 'icon-btn', title: '노선으로', 'aria-label': '노선으로', onclick: () => showLine(p.fromLine) }, icon('back')),
        h('div', { class: 'pc-title' },
          h('div', { class: 'pc-name' }, d?.displayName?.text || p.name),
          (d?.primaryTypeDisplayName?.text || d?.rating) && h('div', { class: 'pc-sub' },
            d?.rating != null && h('span', { class: 'pc-rating' }, `★ ${d.rating.toFixed(1)}`, d.userRatingCount != null && h('span', { class: 'pc-count' }, ` (${d.userRatingCount.toLocaleString('ko-KR')})`)),
            d?.rating != null && d?.primaryTypeDisplayName?.text && ' · ',
            d?.primaryTypeDisplayName?.text)),
        placeCardToggle(), placeCardClose()),
      body,
      !placeCardCollapsed && h('div', { class: 'pc-actions' }, (() => {
        if (placeShown.stopNo) return h('div', { class: 'pc-instop' }, `${placeShown.dayNo}일차 ${placeShown.stopNo}번 장소`);
        const visits = visitsOf(p);
        return [
          visits.length > 0 && h('div', { class: 'pc-instop' }, `이미 일정에 있음 · ${visits.join(', ')}`),
          !VIEW && h('button', { type: 'button', class: 'btn primary', id: 'btnAddPlace',
            onclick: () => addPlaceToItinerary(placeShown) }, '일정에 추가'),
        ];
      })()));
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `japan-route-map-${todayStr()}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function importJson(file) {
    try {
      const data = JSON.parse(await file.text());
      if (!validState(data)) throw new Error('이 앱에서 내보낸 일정 파일(version 1)이 아닙니다.');
      const validTime = (time) => time == null || time === '' || (typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time));
      const validDate = (date) => {
        if (!date) return true;
        const stamp = Date.parse(`${date}T00:00:00Z`);
        return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === date;
      };
      if (data.days.some((day) => !validDate(day.date) || !validTime(day.startTime) || day.stops.some((stop) => !validTime(stop.depTime)))) {
        throw new Error('일정 파일의 날짜와 출발 시각을 확인하세요.');
      }
      if (!confirm(`일정 ${data.days.length}일치를 불러옵니다. 지금 일정은 덮어씁니다.`)) return;
      if (!data.days.some((d) => d.id === data.activeDayId)) data.activeDayId = data.days[0].id;
      state = data; saveState(); render();
    } catch (e) {
      alert(`불러오기 실패: ${e.message}`);
    }
  }

  function clearCache() {
    const n = Object.keys(cache).length;
    if (!confirm(`저장된 경로 ${n}건을 지우고 다시 조회할까요?`)) return;
    cache = {}; store(LS_CACHE, cache); failures.clear(); render();
  }

  // settings
  function openSettings() {
    const f = $('#settingsForm');
    for (const el of f.elements) {
      if (!el.name || !(el.name in S)) continue;
      if (el.type === 'checkbox') el.checked = !!S[el.name]; else el.value = S[el.name] ?? '';
      if (el.name === 'googleKey' && CFG.googleKey) {
        if (S.googleKey === CFG.googleKey) el.value = '';
        el.placeholder = '비워 두면 사이트 공유 키 사용';
      }
      if (el.name === 'rapidKey' && CFG.naviProxy) el.placeholder = '비워 두면 사이트 공유 중계 서버 사용';
    }
    if ($('#quotaInfo')) $('#quotaInfo').textContent = quotaText();
    $('#appVer').textContent = SELF_VERSION ? `버전 ${SELF_VERSION}` : '';
    $('#transferMsg').textContent = '';
    $('#transferOut').hidden = true;
    $('#settingsDlg').showModal();
  }
  function onSettingsClose() {
    const dlg = $('#settingsDlg');
    if (dlg.returnValue !== 'save') return;
    const routing = () => [S.useTransitous, S.useOdpt, S.useBus].join();
    const prevRouting = routing();
    for (const el of $('#settingsForm').elements) {
      if (!el.name || !(el.name in S)) continue;
      S[el.name] = el.type === 'checkbox' ? el.checked : el.value.trim();
      if (el.name === 'googleKey' && !S.googleKey && CFG.googleKey) S.googleKey = CFG.googleKey;
    }
    S.rapidHost = S.rapidHost || NAVI_HOST;
    S.autoWalkM = Number(S.autoWalkM) || 0;
    saveSettings();
    failures.clear();
    // transit answers depend on which routers (and buses) were on: fetch them again
    if (routing() !== prevRouting) {
      for (const k of Object.keys(cache)) if (k.startsWith(`${TRANSIT_KEY}|`)) delete cache[k];
      store(LS_CACHE, packCache(cache));
    }
    render();
  }

  // ── mock seed ────────────────────────────────────────────
  async function mockSeed() {
    const { places } = await fixture('places.json');
    const P = (name, extra = {}) => { const p = places.find((x) => x.name === name); // the demo keeps 'auto' legs so it shows transit as well as walking
    return newStop({ ...p, placeId: p.id, legMode: 'auto', ...extra }); };
    const base = addDays(todayStr(), 30);
    const d1 = {
      ...newDay(1, base), title: '1일차 아사쿠사·우에노',
      stops: [P('센소지', { stayMin: 60 }), P('도쿄 스카이트리', { stayMin: 90 }), P('우에노 공원', { stayMin: 60 }),
        P('아키하바라역', { stayMin: 90 }), P('도쿄역', { stayMin: 30, legMode: 'drive' }), P('긴자', { stayMin: 60, legMode: 'walk' })],
    };
    const d2 = {
      ...newDay(2, addDays(base, 1)), title: '2일차 시부야·신주쿠', startTime: '10:00',
      stops: [P('메이지 신궁', { stayMin: 60 }), P('시부야 스크램블 교차로', { stayMin: 45 }), P('신주쿠 교엔', { stayMin: 90 })],
    };
    return { version: 1, activeDayId: d1.id, days: [d1, d2] };
  }

  // ── init ─────────────────────────────────────────────────
  // ── phone layout: bottom sheet ───────────────────────────
  // Under 600px the itinerary is a sheet over a full-screen map, behaving like Google Maps' sheet:
  //  • four resting heights: handle only, peek (handle + day title), half, full;
  //  • drag anywhere on it (not on text boxes) — it follows the finger, then settles to the nearest
  //    height, or to the next one in the flick direction when released fast;
  //  • the list scrolls at half and full height; dragging down at its top also lowers the sheet;
  //  • touching or moving the map can lower the sheet to peek.
  const isPhone = () => window.matchMedia('(max-width: 599px)').matches;
  // map padding under the sheet; with the sheet full there is no room left, so keep a strip of map
  // (fitBounds fails when the paddings add up to more than the map)
  const sheetPad = (mapEl) => Math.max(0, Math.min($('#panel').getBoundingClientRect().height + 24, (mapEl?.clientHeight || viewH()) - 130 - 120));
  const SHEET_ORDER = ['collapsed', 'peek', 'half', 'full'];
  // heights follow the visible app area (100dvh), which on iOS Safari ends above the bottom toolbar
  const viewH = () => $('.layout')?.clientHeight || window.innerHeight;
  const sheetPx = (st) => ({ collapsed: 28, peek: 74 }[st] ?? Math.round(viewH() * (st === 'half' ? 0.5 : 0.88)));
  let sheetState = 'half';
  try { sheetState = localStorage.getItem('jrm:sheet') || 'half'; } catch { /* storage blocked */ }
  if (!SHEET_ORDER.includes(sheetState)) sheetState = 'half';
  const sheetShowsList = () => sheetState === 'half' || sheetState === 'full';
  let sheetMotion = null;

  function setSheet(st, animate = true) {
    if (!SHEET_ORDER.includes(st)) return;
    if (sheetMotion) {
      for (const animation of sheetMotion) animation.cancel();
      sheetMotion = null;
    }
    sheetState = st;
    try { localStorage.setItem('jrm:sheet', st); } catch { /* storage blocked */ }
    const panel = $('#panel');
    panel.parentElement.classList.toggle('sheet-settling', animate);
    panel.parentElement.style.setProperty('--sheet-h', `${sheetPx(st)}px`);
    panel.dataset.sheet = st;
    if (!sheetShowsList()) panel.scrollTop = 0;
    if (st === 'full' && isPhone() && !$('#placeCard')?.hidden) closePlace(); // it would float over the list
  }

  function lowerSheetOnMap() {
    if (!isPhone() || !sheetShowsList() || sheetMotion) return;
    const panel = $('#panel');
    if (!panel.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setSheet('peek', false);
      return;
    }
    const h = panel.getBoundingClientRect().height;
    const distance = Math.max(0, h - sheetPx('peek'));
    if (!distance) { setSheet('peek', false); return; }
    const layout = panel.parentElement;
    layout.classList.remove('sheet-settling');
    layout.style.setProperty('--sheet-h', `${h}px`);
    // Keep the list's layout stable while the map is moving.
    const keyframes = [{ transform: 'translateY(0)' }, { transform: `translateY(${distance}px)` }];
    const timing = { duration: 460, easing: 'cubic-bezier(.28, .12, .26, 1)', fill: 'forwards' };
    const animations = [panel, $('#sheetHitArea')].map((el) => el.animate(keyframes, timing));
    sheetMotion = animations;
    animations[0].onfinish = () => { if (sheetMotion === animations) setSheet('peek', false); };
  }

  function bindSheet() {
    const panel = $('#panel'), handle = $('#sheetHandle'), hitArea = $('#sheetHitArea'), layout = panel.parentElement;
    let drag = null;
    const typing = (el) => el.closest('input, textarea, select, [contenteditable]');
    const start = (e) => {
      if (!isPhone() || e.touches.length !== 1 || typing(e.target)) { drag = null; return; }
      if (sheetMotion) setSheet('peek', false);
      const t = e.touches[0];
      drag = { x0: t.clientX, y0: t.clientY, h0: panel.getBoundingClientRect().height,
        samples: [[e.timeStamp, t.clientY]], active: false, byHandle: handle.contains(e.target) || e.currentTarget === hitArea };
    };
    const move = (e) => {
      if (!drag) return;
      if (stopDrag?.preview || e.touches.length !== 1) { drag = null; return; }
      const y = e.touches[0].clientY, dy = y - drag.y0;
      drag.samples.push([e.timeStamp, y]);
      if (drag.samples.length > 5) drag.samples.shift();
      if (!drag.active) {
        if (Math.abs(e.touches[0].clientX - drag.x0) > Math.max(9, Math.abs(dy))) { drag = null; return; }
        if (Math.abs(dy) < 6) return;
        // Let the list scroll, except a downward drag starting at the top of the list.
        if (!drag.byHandle && sheetShowsList() && (dy < 0 || panel.scrollTop > 0)) { drag = null; return; }
        drag.active = true;
        layout.classList.remove('sheet-settling');
      }
      e.preventDefault();
      const h = Math.min(sheetPx('full'), Math.max(sheetPx('collapsed'), drag.h0 - dy));
      layout.style.setProperty('--sheet-h', `${h}px`);
    };
    const finish = () => {
      if (!drag?.active) { drag = null; return; }
      const [t0, y0] = drag.samples[0], [t1, y1] = drag.samples.at(-1);
      const v = t1 > t0 ? (y1 - y0) / (t1 - t0) : 0; // px/ms, positive = finger moving down
      const h = panel.getBoundingClientRect().height;
      let target;
      if (Math.abs(v) > 0.35) {
        // flick: next resting height in that direction from where the sheet is now
        const heights = SHEET_ORDER.map((st) => [st, sheetPx(st)]);
        target = v < 0 ? (heights.find(([, px]) => px > h + 8) || heights.at(-1))[0]
          : ([...heights].reverse().find(([, px]) => px < h - 8) || heights[0])[0];
      } else {
        target = SHEET_ORDER.reduce((a, b) => (Math.abs(sheetPx(b) - h) < Math.abs(sheetPx(a) - h) ? b : a));
        const travel = y1 - drag.y0;
        const adjacent = SHEET_ORDER[SHEET_ORDER.indexOf(sheetState) - Math.sign(travel)];
        if (target === sheetState && adjacent && Math.abs(travel) >= 52) target = adjacent;
      }
      drag = null;
      dragEnd = Date.now();
      setSheet(target);
    };
    let dragEnd = 0;
    const cancel = () => {
      if (drag?.active) setSheet(sheetState);
      drag = null;
    };
    for (const el of [panel, hitArea]) {
      el.addEventListener('touchstart', start, { passive: true });
      el.addEventListener('touchmove', move, { passive: false });
      el.addEventListener('touchend', finish);
      el.addEventListener('touchcancel', cancel);
    }
    const stepUp = () => setSheet(sheetState === 'full' ? 'peek' : SHEET_ORDER[SHEET_ORDER.indexOf(sheetState) + 1]);
    // The handle moves up a step when tapped, or returns from full to peek.
    const clickHandle = () => {
      if (!isPhone() || Date.now() - dragEnd < 400) return;
      stepUp();
    };
    handle.addEventListener('click', clickHandle);
    hitArea.addEventListener('click', clickHandle);
    // keyboard access to the handle: Enter/Space steps up, from full back to peek
    handle.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      stepUp();
    });
    window.addEventListener('resize', () => setSheet(sheetState, false));
    setSheet(sheetState, false);
  }

  function bindMenu() {
    const btn = $('#menuBtn'), menu = $('#mobileMenu');
    const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
      btn.setAttribute('aria-expanded', String(!menu.hidden));
    });
    menu.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      close();
      $(`#${act}`).click();
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('#mobileMenu, #menuBtn')) close(); });
  }

  function applyPanel() {
    const collapsed = !!S.panelCollapsed;
    $('.layout').classList.toggle('collapsed', collapsed);
    const t = $('#panelToggle');
    t.setAttribute('aria-expanded', String(!collapsed));
    t.title = collapsed ? '일정 펼치기' : '일정 접기';
    t.setAttribute('aria-label', t.title);
  }

  // timetable in a small window over the page (a dialog with the timetable page inside)
  function openTimetable(url, title) {
    const dlg = $('#ttDlg');
    $('#ttDlgTitle').textContent = `${title} 시간표`;
    $('#ttFrame').src = url;
    dlg.showModal();
    dlg.focus(); // not the close button: its focus ring looked like an error
  }
  function bindTimetable() {
    const dlg = $('#ttDlg');
    const close = () => dlg.close();
    $('#ttDlgClose').addEventListener('click', close);
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); }); // the backdrop
    dlg.addEventListener('close', () => { $('#ttFrame').src = 'about:blank'; });
  }

  function bindUI() {
    $('#wsCopy').addEventListener('click', () => { if (confirm('이 공유 일정을 내 일정에 날짜 탭으로 추가할까요?')) copySharedToMine(); });
    bindTimetable();
    $('#mockBadge').hidden = !MOCK;
    $('#btnSettings').addEventListener('click', openSettings);
    $('#addDayBtn').addEventListener('click', addDay);
    bindStopDrag();
    bindSheet();
    bindMenu();
    bindDayMenus();
    $('#btnShare').addEventListener('click', () => { $('#shareMsg').textContent = ''; $('#shareOut').hidden = true; $('#picMsg').textContent = ''; $('#shareDlg').showModal(); });
    // 사진으로 공유: make the picture, then share (phones: the system sheet), save or copy it
    let pic = null;
    $('#picMake').addEventListener('click', async () => {
      const btn = $('#picMake'), msg = $('#picMsg'), day = activeDay();
      btn.disabled = true;
      msg.textContent = '사진 만드는 중…';
      try {
        const canvas = await dayPicture(day, { notes: $('#picNotes').checked });
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('이미지를 만들지 못했습니다');
        if (pic?.url) URL.revokeObjectURL(pic.url);
        const name = `${(day.title || '일정').replace(/[\/:*?"<>|]+/g, ' ').trim()}.png`;
        pic = { blob, url: URL.createObjectURL(blob), file: new File([blob], name, { type: 'image/png' }), name };
        $('#picImg').src = pic.url;
        $('#picImg').hidden = false;
        $('#picEmpty').hidden = true;
        $('#picShare').hidden = !(navigator.canShare && navigator.canShare({ files: [pic.file] }));
        $('#picCopy').hidden = !(navigator.clipboard?.write && window.ClipboardItem);
        $('#picActions').hidden = false;
        msg.textContent = '';
      } catch (e) {
        console.warn(e);
        msg.textContent = `사진을 만들지 못했습니다: ${e.message || e}`;
      } finally { btn.disabled = false; }
    });
    $('#picShare').addEventListener('click', async () => {
      try { await navigator.share({ files: [pic.file], title: pic.name.replace(/\.png$/, '') }); }
      catch (e) { if (e.name !== 'AbortError') $('#picMsg').textContent = '공유하지 못했습니다.'; }
    });
    $('#picSave').addEventListener('click', () => {
      const a = h('a', { href: pic.url, download: pic.name });
      document.body.append(a); a.click(); a.remove();
    });
    $('#picCopy').addEventListener('click', async () => {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': pic.blob })]); $('#picMsg').textContent = '사진을 복사했습니다.'; }
      catch { $('#picMsg').textContent = '복사하지 못했습니다. 저장을 써 주세요.'; }
    });
    $('#shareDay').addEventListener('click', () => makeShareLink(true));
    // 공유 방식: what the two buttons make, said under the choice
    const SHARE_NOTES = {
      view: '받은 사람은 보기만 합니다. 고칠 수 없고, 열 때 경로 조회를 하지 않습니다.',
      live: '링크를 연 사람끼리(내 다른 기기도) 같은 일정을 고치고, 바로 서로에게 보입니다.',
      copy: '받은 사람이 자기 일정에 날짜 탭으로 추가해 따로 고칩니다. 서로의 수정은 보이지 않습니다.',
    };
    const shareNote = () => { $('#shareNote').textContent = SHARE_NOTES[document.querySelector('input[name="shareMode"]:checked').value]; };
    for (const r of document.querySelectorAll('input[name="shareMode"]')) r.addEventListener('change', shareNote);
    shareNote();
    // 함께 편집 and 맛집 need the worker's newer parts (a Durable Object, a D1 database): shown once it
    // answers for them, and 함께 편집 is then the default way to share
    if (CFG.naviProxy) {
      fetch(`${CFG.naviProxy.replace(/\/+$/, '')}/eats?min=0,0&max=0,0&me=${DEVICE}`).then((res) => {
        if (!res.ok) return;
        eats.ready = true;
        if (placeShown) renderPlaceCard();
        for (const b of document.querySelectorAll('.eats-toggle')) b.hidden = false;
        $('#shareModeLive').hidden = false;
        document.querySelector('input[name="shareMode"][value="live"]').checked = true;
        shareNote();
      }).catch(() => {});
    }
    $('#shareAll').addEventListener('click', () => makeShareLink(false));
    // a vertical wheel over the day tabs scrolls them sideways (mice have no horizontal wheel)
    for (const sel of ['#tabs', '#mapDays']) {
      $(sel).addEventListener('wheel', (e) => {
        const el = e.currentTarget;
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || el.scrollWidth <= el.clientWidth) return;
        el.scrollLeft += e.deltaY;
        e.preventDefault();
      }, { passive: false });
    }
    $('#btnTransferKeys').addEventListener('click', () => copyTransferLink(false));
    $('#btnTransferAll').addEventListener('click', () => copyTransferLink(true));
    $('#panelToggle').addEventListener('click', () => { S.panelCollapsed = !S.panelCollapsed; saveSettings(); applyPanel(); });
    applyPanel();
    $('#settingsDlg').addEventListener('close', onSettingsClose);
    $('#btnExport').addEventListener('click', exportJson);
    $('#btnImport').addEventListener('click', () => $('#importFile').click());
    $('#importFile').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importJson(f); });
    $('#btnClearCache').addEventListener('click', clearCache);
    $('#searchForm').addEventListener('submit', onSearch);
    // the keyboard closing (any text box) can leave the page scrolled on iPhone
    document.addEventListener('focusout', () => setTimeout(() => { if (isPhone()) resetPageScroll(); }, 50));
    window.visualViewport?.addEventListener('resize', () => { if (isPhone() && !document.activeElement?.matches('input, textarea')) resetPageScroll(); });
    window.addEventListener('scroll', () => { if (isPhone() && !document.activeElement?.matches('input, textarea')) resetPageScroll(); });
    $('#searchInput').addEventListener('input', () => { searchRequest++; onSearchInput(); });
    $('#searchInput').addEventListener('focus', () => {
      if (!$('#searchInput').value.trim()) showRecent(); else if ($('#searchResults').hidden) onSearchInput();
    });
    $('#searchInput').addEventListener('blur', () => setTimeout(() => {
      if (!document.activeElement?.closest('#mapSearch')) { suggestSeq++; hideResults(); }
    }, 120));
    $('#searchResults').addEventListener('focusout', (e) => {
      if (!e.relatedTarget?.closest('#mapSearch')) hideResults();
    });
    $('#searchInput').addEventListener('keydown', (e) => {
      // the phone layout hides the search button, so submit explicitly on the keyboard's search/Enter key
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('#searchForm').requestSubmit(); return; }
      if (e.key === 'ArrowDown' && !$('#searchResults').hidden) { e.preventDefault(); $('#searchResults li.sr-item')?.focus(); }
      if (e.key === 'Escape') hideResults();
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('#mapSearch')) hideResults(); });
  }

  // ── move keys / itinerary to another browser by link ─────
  // The payload rides in the URL fragment (#import=…), which browsers never send to the server,
  // and is removed from the address bar as soon as it is read. Keys still sit in the link itself,
  // so the dialog says to send it only to yourself.
  const PUBLIC_URL = 'https://ulgeat.github.io/japan-route-map/'; // where links made on localhost point
  const SHARED_SETTINGS = ['googleKey', 'mapId', 'rapidKey', 'rapidHost', 'naviBase', 'order', 'walkSpeed', 'unuse', 'autoWalkM', 'subwayPref',
    'useTransitous', 'useOdpt', 'useBus'];
  // bytes → binary string in slices: spreading a whole long itinerary into one call overflows the stack
  function binStr(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return bin;
  }
  const b64url = (str) => btoa(binStr(new TextEncoder().encode(str))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64url = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

  function transferLink(withState) {
    const settings = Object.fromEntries(SHARED_SETTINGS.filter((k) => S[k] !== '' && S[k] != null)
      .filter((k) => !(k === 'googleKey' && S[k] === CFG.googleKey)).map((k) => [k, S[k]]));
    const payload = { v: 1, settings };
    if (withState) payload.state = state;
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const base = local || MOCK ? PUBLIC_URL : location.origin + location.pathname;
    return `${base}#import=${b64url(JSON.stringify(payload))}`;
  }

  // ── sharing an itinerary ─────────────────────────────────
  // #share=<z|j><base64url>: the days only (no keys or settings), deflate-compressed when the browser
  // can (z) so the link stays short, plain JSON otherwise (j). Opening it adds the days to the
  // recipient's itinerary instead of replacing it.
  async function packShare(days) {
    const json = JSON.stringify({ v: 1, days });
    if (window.CompressionStream) {
      const buf = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
      let bin = '';
      new Uint8Array(buf).forEach((b) => { bin += String.fromCharCode(b); });
      return 'z' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    return 'j' + b64url(json);
  }
  async function unpackShare(code) {
    const kind = code[0], body = code.slice(1);
    if (kind === 'j') return JSON.parse(unb64url(body));
    const bytes = Uint8Array.from(atob(body.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    return JSON.parse(text);
  }

  // Routes already fetched for the shared days, packed like the local cache, so the recipient doesn't
  // spend API calls on them.
  function routesFor(days, include = () => true) {
    const out = {};
    for (const d of days) for (const leg of computeSchedule(d).legs) {
      const route = cachedRoute(leg.key);
      if (route && include(leg.key)) out[leg.key] = mapRoutes(route, packRoute);
    }
    return out;
  }
  async function storeShare(days) {
    if (!CFG.naviProxy) return null;
    const res = await fetch(`${CFG.naviProxy.replace(/\/+$/, '')}/share`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ v: 2, days, routes: routesFor(days) }),
    });
    if (!res.ok) throw new Error(`share store ${res.status}`);
    return (await res.json()).id;
  }

  async function storeLive(days) {
    if (!CFG.naviProxy) return null;
    const res = await fetch(`${CFG.naviProxy.replace(/\/+$/, '')}/live`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ days, routes: routesFor(days) }),
    });
    if (!res.ok) throw new Error(`live ${res.status}`);
    return (await res.json()).id;
  }

  // View-only payload: each leg's mode fixed and only its chosen route, plus the Korean names learned
  // for them, so the viewer needs no API at all.
  // The route is the one on screen (bus setting, pick and departure applied), keyed by its departure,
  // so one pair on two days keeps both choices.
  function viewPayload(srcDays) {
    const days = clone(srcDays), routes = {};
    for (const d of days) {
      // the plan as picked: the other options' routes were never fetched
      delete d.alts;
      for (const s of d.stops) delete s.alt;
      const legs = computeSchedule(d).legs;
      legs.forEach((leg, i) => {
        const b = d.stops[i + 1];
        b.legMode = leg.mode;
        if (leg.route?.provider === 'custom') {
          b.routePick = `custom:${leg.route.custom.id}`;
          return;
        }
        delete b.routePick;
        delete b.routeTime;
        const e = cachedRoute(leg.key);
        if (!e || !leg.route) return;
        const { times, ...shown } = leg.route; // the other departures stay home
        routes[leg.key] = mapRoutes(e.options ? { ...e, naviAdded: true, options: [shown] } : shown, packRoute);
      });
    }
    const blob = JSON.stringify(routes), names = {};
    for (const [ja, ko] of Object.entries(learned)) if (ko && blob.includes(ja)) names[ja] = ko;
    return { v: 2, view: true, days, routes, names };
  }
  async function packJson(obj) {
    const json = JSON.stringify(obj);
    if (!window.CompressionStream) return 'j' + b64url(json);
    const buf = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
    let bin = '';
    new Uint8Array(buf).forEach((b) => { bin += String.fromCharCode(b); });
    return 'z' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  async function storeJson(obj) {
    if (!CFG.naviProxy) return null;
    const res = await fetch(`${CFG.naviProxy.replace(/\/+$/, '')}/share`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj),
    });
    if (!res.ok) throw new Error(`share store ${res.status}`);
    return (await res.json()).id;
  }

  // ── 사진으로 공유: the day as one tall picture (title, its map, the timeline), always in the light theme ──
  const PIC = { w: 1080, pad: 56, ink: '#18191b', ink2: '#4a4d52', muted: '#80848b', rail: '#d0d0cb', soft: '#f1f1ee', alt: '#5b5bd6', accent: '#c8102e' };
  const picFont = (weight, px) => `${weight} ${px}px "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
  // lines that fit maxW: at spaces when it can, inside a word when one word is too long; '\n' starts a new line
  function picWrap(ctx, text, maxW) {
    const out = [];
    for (const para of String(text).split('\n')) {
      let line = '';
      for (const word of para.split(/(?<=\s)/)) {
        if (ctx.measureText(line + word).width <= maxW) { line += word; continue; }
        if (line) out.push(line.trimEnd());
        line = '';
        for (const ch of word) {
          if (ctx.measureText(line + ch).width > maxW && line) { out.push(line); line = ''; }
          line += ch;
        }
      }
      out.push(line.trimEnd());
    }
    return out;
  }
  const picImage = (src) => new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve(im.naturalWidth ? im : null);
    im.onerror = () => resolve(null);
    im.src = src;
  });
  function picRound(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
  }

  // The day's map at a fixed size, fitted to its places: a second, hidden map with the page map's style
  // (its route lines included) so the view on screen does not matter. Pins are drawn after (they are
  // HTML markers, not in the map's canvas). null without the vector map.
  async function picMap(cssW, cssH) {
    const main = mapView?.map, model = mapView?.model;
    // (not isStyleLoaded(): that is false while any tile or image is still coming, and the map was skipped)
    if (!(mapView instanceof MapLibreView) || !main || !model?.stops?.length || !window.maplibregl) return null;
    let style;
    try { style = main.getStyle(); } catch { return null; }
    if (!style?.sources) return null;
    const lines = model.paths.filter((p) => p.coords.length > 1);
    if (style.sources['jrm-paths']) {
      style.sources['jrm-paths'].data = { type: 'FeatureCollection', features: lines.map((p) => ({
        type: 'Feature', properties: { color: p.color, style: p.style || 'solid', ride: p.ride || '', rail: !!p.rail && p.style === 'solid' },
        geometry: { type: 'LineString', coordinates: p.coords.map(([lat, lng]) => [lng, lat]) },
      })) };
    }
    if (style.sources['jrm-line']) style.sources['jrm-line'].data = { type: 'FeatureCollection', features: [] };
    const box = h('div', { style: `position:fixed;left:-10000px;top:0;width:${cssW}px;height:${cssH}px`, 'aria-hidden': 'true' });
    document.body.append(box);
    const map = new window.maplibregl.Map({
      container: box, style, pixelRatio: 2, preserveDrawingBuffer: true, interactive: false, attributionControl: false,
      fadeDuration: 0, localIdeographFontFamily: 'sans-serif',
    });
    // (images the page map added itself: station marks, line badges, the walking dot)
    map.on('styleimagemissing', (e) => {
      const im = main.getImage?.(e.id);
      if (im && !map.hasImage(e.id)) try { map.addImage(e.id, im.data, { pixelRatio: im.pixelRatio, sdf: im.sdf }); } catch { /* skip */ }
    });
    const settle = (ev, ms) => new Promise((resolve) => { const t = setTimeout(resolve, ms); map.once(ev, () => { clearTimeout(t); resolve(); }); });
    try {
      await settle('load', 15000);
      const pts = [...model.stops.map((s) => [s.lng, s.lat]), ...lines.flatMap((p) => p.coords.map(([lat, lng]) => [lng, lat]))];
      const b = pts.reduce((acc, p) => acc.extend(p), new window.maplibregl.LngLatBounds(pts[0], pts[0]));
      map.fitBounds(b, { padding: 36, maxZoom: 15.5, duration: 0 });
      map.getSource('jrm-arrows')?.setData(railArrows(map, lines));
      await settle('idle', 15000);
      const shot = document.createElement('canvas');
      shot.width = map.getCanvas().width;
      shot.height = map.getCanvas().height;
      shot.getContext('2d').drawImage(map.getCanvas(), 0, 0);
      const pins = pinGroups(model.stops).map((g) => ({ ...g, at: map.project([g.lng, g.lat]) }));
      return { canvas: shot, pins, scale: shot.width / cssW };
    } catch (e) {
      console.warn('picture map', e);
      return null;
    } finally {
      map.remove();
      box.remove();
    }
  }

  // what a route between two places says in the picture: a summary and the rides (mark, name, minutes)
  function picLeg(leg) {
    const r = leg.route;
    if (!r) return { mode: leg.mode, walk: leg.mode === 'walk', text: leg.status === 'empty' ? '입력한 경로 없음'
      : leg.status === 'fail' ? '경로 없음' : '경로 찾는 중', rides: [] };
    const bits = [];
    const rides = r.steps.filter((s) => s.kind === 'rail' || s.bus || s.flight);
    const walkOnlyTransit = leg.mode === 'transit' && !rides.length;
    bits.push(`${walkOnlyTransit ? '도보' : MODE_LABEL[leg.mode] || ''} ${fmtDuration(rideMin(r))}`.trim());
    if (leg.mode === 'transit' && rides.length) bits.push(r.transfers ? `환승 ${r.transfers}회` : '환승 없음');
    if (leg.mode === 'transit' && rides.length) { const t = fareText(routeFare(r)); if (t) bits.push(`운임 ${t}`); }
    else if (r.fare != null) bits.push(`운임 ${fmtYen(r.fare)}`);
    if (r.distanceM != null && leg.mode !== 'transit') bits.push(fmtDist(r.distanceM));
    return {
      mode: leg.mode, walk: walkOnlyTransit || leg.mode === 'walk', color: rides[0]?.color,
      text: bits.join(' · '),
      rides: rides.map((s) => {
        let name;
        if (s.bus) name = `${busRouteKo(s.route, s.company)} 버스`;
        else if (s.flight) name = '항공편';
        else { const el = jk(s.line, 'line', null, ''); el?.querySelector('.ja')?.remove(); name = el?.textContent.trim() || s.line; }
        const from = koOf(s.from, 'station') || s.from, to = koOf(s.to, 'station') || s.to;
        const src = s.bus || s.flight ? null : lineIcon(s) || (!lineSymbol(s) && operatorLogoKey(s)) || null;
        return { name, sub: [from && to ? `${from} → ${to}` : '', s.min != null ? `${s.min}분` : ''].filter(Boolean).join(' · '),
          color: s.color || PIC.muted, sym: s.bus || s.flight ? '' : lineSymbol(s) || '', src };
      }),
    };
  }

  // the route's mark on the rail: a white disc with walking / car / plane / bus, or a dot of the first ride's colour
  const iconPath = (name) => new Path2D((ICONS[name].match(/ d="([^"]+)"/) || [])[1] || '');
  function picLegIcon(ctx, x, y, leg) {
    ctx.beginPath(); ctx.arc(x, y, 19, 0, Math.PI * 2);
    ctx.fillStyle = '#fff'; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = PIC.rail; ctx.stroke();
    const name = leg.walk ? 'walk' : leg.mode === 'drive' ? 'car' : null;
    if (name) {
      ctx.save(); ctx.translate(x - 12, y - 12); ctx.fillStyle = PIC.ink2; ctx.fill(iconPath(name)); ctx.restore();
    } else {
      ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fillStyle = leg.color || PIC.muted; ctx.fill();
    }
  }

  async function dayPicture(day, { notes = true } = {}) {
    const sched = computeSchedule(day);
    const W = PIC.w, P = PIC.pad, timeR = 158, dotX = 200, dotR = 24, textX = 248, textW = W - P - textX;
    const legs = sched.legs.map(picLeg);
    // the timeline: what each place and route takes, laid out once to know the height, then drawn
    const fares = sched.legs.map((l) => routeFare(l.route)).filter(Boolean);
    const fare = fares.reduce((s, f) => s + f.yen, 0), fareUnknown = fares.some((f) => f.unknown || (f.approx && !f.yen));
    const fareApprox = fares.some((f) => f.approx && f.yen);
    const moveMin = sched.legs.reduce((s, l) => s + (l.route ? rideMin(l.route) || 0 : 0), 0);
    const first = sched.stops[0]?.arr, last = sched.stops.at(-1)?.arr;
    const date = day.date ? new Date(`${day.date}T00:00:00`) : null;
    const dateText = date ? `${date.getMonth() + 1}월 ${date.getDate()}일 (${'일월화수목금토'[date.getDay()]})` : '';
    const span = first != null && last != null ? `${fmtHM(first)} ~ ${fmtHM(last)}` : '';
    // (fares known for none of the rides: no fare at all rather than "0엔"; some unknown: "+")
    const stats = [`장소 ${day.stops.length}곳`, moveMin ? `이동 ${fmtDuration(moveMin)}` : '', fare ? `운임 ${fareApprox ? '약 ' : ''}${fmtYen(fare)}${fareUnknown ? '+' : ''}` : ''].filter(Boolean).join(' · ');
    const allText = [day.title, dateText, span, stats, '일본 여행 경로 지도', ...day.stops.flatMap((s) => [s.name, notes ? s.note || '' : '', tagOf(s)?.label || '']),
      ...legs.flatMap((l) => [l.text, ...l.rides.flatMap((r) => [r.name, r.sub, r.sym])]), '0123456789:→·~ 안분'].join('');
    try { await Promise.all([400, 600, 700, 800].map((w) => document.fonts.load(picFont(w, 30), allText))); } catch { /* system font then */ }
    const map = await picMap(484, 340);
    const marks = new Map();
    await Promise.all([...new Set(legs.flatMap((l) => l.rides.map((r) => r.src)).filter(Boolean))].map(async (src) => marks.set(src, await picImage(src))));

    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    const layout = (draw, rail) => {
      let y = P;
      const text = (str, x, yy, font, color, align = 'left') => { if (!draw) return; ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic'; ctx.fillText(str, x, yy); };
      // header
      ctx.font = picFont(800, 54);
      for (const l of picWrap(ctx, day.title || '일정', W - P * 2)) { y += 62; text(l, P, y, picFont(800, 54), PIC.ink); }
      if (dateText || span) { y += 46; text([dateText, span].filter(Boolean).join('  '), P, y, picFont(500, 30), PIC.muted); }
      y += 32;
      // map
      if (map) {
        const mw = W - P * 2, mh = Math.round(mw * map.canvas.height / map.canvas.width);
        if (draw) {
          ctx.save(); picRound(ctx, P, y, mw, mh, 28); ctx.clip();
          ctx.drawImage(map.canvas, P, y, mw, mh);
          const k = mw / map.canvas.width * map.scale;
          for (const pin of map.pins) {
            const x = P + pin.at.x * k, py = y + pin.at.y * k, label = pin.label, color = pin.tag?.color || PIC.accent;
            ctx.font = picFont(800, 22);
            const pw = Math.max(40, ctx.measureText(label).width + 22);
            picRound(ctx, x - pw / 2, py - 20, pw, 40, 20);
            ctx.fillStyle = color; ctx.fill();
            ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.stroke();
            text(label, x, py + 8, picFont(800, 22), '#fff', 'center');
          }
          ctx.restore();
          picRound(ctx, P, y, mw, mh, 28); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,.08)'; ctx.stroke();
        }
        y += mh + 48;
      }
      // timeline (the rail behind the numbers first, from where the measuring pass put them)
      // (a walk is dotted, as on the map; anything else a solid line)
      if (draw && rail?.length > 1) {
        ctx.fillStyle = PIC.rail;
        rail.slice(1).forEach((to, j) => {
          const from = rail[j];
          if (!legs[j]?.walk) { ctx.fillRect(dotX - 3, from, 6, to - from); return; }
          for (let yy = from + 34; yy < to - 30; yy += 15) { ctx.beginPath(); ctx.arc(dotX, yy, 3.5, 0, Math.PI * 2); ctx.fill(); }
        });
      }
      const dots = [];
      day.stops.forEach((s, i) => {
        if (i > 0) {
          const leg = legs[i - 1];
          y += 6;
          ctx.font = picFont(600, 27);
          picWrap(ctx, leg.text, textW).forEach((l, k) => {
            y += 38;
            text(l, textX, y, picFont(600, 27), PIC.ink2);
            if (k === 0 && draw) picLegIcon(ctx, dotX, y - 9, leg); // on the rail, level with the route's line
          });
          for (const ride of leg.rides) {
            y += 16;
            const top = y, markS = 40;
            if (draw) {
              const im = ride.src && marks.get(ride.src);
              if (im) ctx.drawImage(im, textX, top, markS, markS);
              else {
                ctx.beginPath(); ctx.arc(textX + markS / 2, top + markS / 2, markS / 2, 0, Math.PI * 2); ctx.fillStyle = ride.color; ctx.fill();
                if (ride.sym) { ctx.font = picFont(800, ride.sym.length > 2 ? 14 : 18); text(ride.sym, textX + markS / 2, top + markS / 2 + 6, ctx.font, '#fff', 'center'); }
              }
            }
            ctx.font = picFont(700, 28);
            const nameLines = picWrap(ctx, ride.name, textW - markS - 14);
            nameLines.forEach((l, k) => text(l, textX + markS + 14, top + 30 + k * 36, picFont(700, 28), PIC.ink));
            y = top + 30 + (nameLines.length - 1) * 36;
            if (ride.sub) {
              ctx.font = picFont(500, 24);
              for (const l of picWrap(ctx, ride.sub, textW - markS - 14)) { y += 34; text(l, textX + markS + 14, y, picFont(500, 24), PIC.muted); }
            }
            if (draw) { ctx.fillStyle = ride.color; ctx.fillRect(textX - 8 - 6, top, 6, y - top + 6); }
          }
          y += 30;
        }
        // the place: time, number, name, tag / 1안·2안, note
        const t = sched.stops[i], tag = tagOf(s), top = y;
        const cy = top + dotR + 4;
        dots.push(cy);
        if (t.arr != null) text(fmtHM(t.arr), timeR, cy + 12, picFont(700, 32), PIC.ink, 'right');
        if (t.dep != null && t.dep !== t.arr && i < day.stops.length - 1) text(`~ ${fmtHM(t.dep)}`, timeR, cy + 48, picFont(500, 24), PIC.muted, 'right');
        if (draw) {
          ctx.beginPath(); ctx.arc(dotX, cy, dotR, 0, Math.PI * 2); ctx.fillStyle = tag?.color || PIC.accent; ctx.fill();
          ctx.lineWidth = 5; ctx.strokeStyle = '#fff'; ctx.stroke();
          text(String(i + 1), dotX, cy + 9, picFont(800, 24), '#fff', 'center');
        }
        ctx.font = picFont(750, 38);
        const nameLines = picWrap(ctx, s.name, textW);
        nameLines.forEach((l, k) => text(l, textX, cy + 13 + k * 48, picFont(750, 38), PIC.ink));
        y = cy + 13 + (nameLines.length - 1) * 48;
        const chips = [tag?.label, s.alt && day.alts?.[s.alt] ? `${day.alts[s.alt].pick + 1}안` : null].filter(Boolean);
        if (chips.length) {
          y += 18;
          let x = textX;
          chips.forEach((c, k) => {
            ctx.font = picFont(700, 22);
            const cw = ctx.measureText(c).width + 24, isAlt = k === chips.length - 1 && s.alt;
            const color = isAlt ? PIC.alt : tag?.color || PIC.muted;
            if (draw) {
              picRound(ctx, x, y, cw, 36, 18);
              ctx.fillStyle = isAlt ? PIC.alt : `${color}22`; ctx.fill();
              text(c, x + cw / 2, y + 26, picFont(700, 22), isAlt ? '#fff' : color, 'center');
            }
            x += cw + 10;
          });
          y += 36;
        }
        if (notes && s.note?.trim()) {
          // (the same space above the first line's letters as below the last's)
          ctx.font = picFont(500, 27);
          const noteLines = picWrap(ctx, s.note.trim(), textW - 40), padY = 18, lineH = 40, glyphH = 27;
          const nh = padY * 2 + (noteLines.length - 1) * lineH + glyphH;
          y += 16;
          if (draw) { picRound(ctx, textX, y, textW, nh, 16); ctx.fillStyle = PIC.soft; ctx.fill(); }
          noteLines.forEach((l, k) => text(l, textX + 20, y + padY + 22 + k * lineH, picFont(500, 27), PIC.ink2));
          y += nh;
        }
        // (so a route's line sits as far from the place above as from the place below)
        y += 14;
      });
      // footer
      y += 26;
      if (draw) { ctx.fillStyle = '#e4e4e0'; ctx.fillRect(P, y, W - P * 2, 2); }
      y += 54;
      text(stats, P, y, picFont(700, 28), PIC.ink);
      text('일본 여행 경로 지도', W - P, y, picFont(600, 24), PIC.muted, 'right');
      return { height: y + P, dots };
    };
    const measured = layout(false);
    canvas.width = W;
    canvas.height = Math.ceil(measured.height);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    layout(true, measured.dots);
    return canvas;
  }

  async function makeShareLink(onlyActive) {
    const days = onlyActive ? [activeDay()] : state.days;
    const mode = document.querySelector('input[name="shareMode"]:checked').value, together = mode === 'live';
    if (mode === 'view') { await makeViewLink(days); return; }
    $('#shareMsg').textContent = '링크 만드는 중…';
    // a live one (함께 편집: everyone with it edits the same itinerary) when the worker has rooms, else a copy
    let liveId = null, id = null;
    // (already in a live itinerary: its own link, not a second room)
    if (together && live && !onlyActive) liveId = live.id;
    else if (together) try { liveId = await storeLive(clone(days)); } catch (e) { console.warn('live sharing unavailable, sharing a copy', e); }
    if (together && !liveId) { $('#shareMsg').textContent = '함께 편집 링크를 만들지 못했습니다. 잠시 뒤 다시 해 보세요.'; return; }
    if (!liveId) try { id = await storeShare(clone(days)); } catch (e) { console.warn('share store unavailable, using a self-contained link', e); }
    // route picks and notes are part of the plan, so they travel with it
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const base = (local && !liveId) || MOCK ? PUBLIC_URL : location.origin + location.pathname + (local ? location.search : '');
    const link = liveId ? `${base}#live=${liveId}` : id ? `${base}#s=${id}` : `${base}#share=${await packShare(clone(days))}`;
    const msg = $('#shareMsg'), out = $('#shareOut');
    out.value = link; out.hidden = false; out.select();
    const what = liveId ? '함께 편집' : id ? '일정과 조회한 경로' : '일정';
    try { await navigator.clipboard.writeText(link); msg.textContent = `${days.length}일치 ${what} 링크를 복사했습니다.`; }
    catch { msg.textContent = '아래 링크를 직접 복사하세요.'; }
    if (liveId && !live) {
      // this device's own itinerary now is that room: the plain address opens it from here on, so editing
      // here edits the shared one (switched to when the dialog closes)
      store(LS_LIVE_HOME, liveId);
      $('#shareDlg').addEventListener('close', () => location.replace(link.replace(/^https?:\/\/[^/]+/, location.origin)), { once: true });
      msg.append(' 이 기기의 일정도 이 함께 편집 일정으로 바뀝니다.');
    }
  }

  async function makeViewLink(days) {
    const msg = $('#shareMsg'), out = $('#shareOut');
    msg.textContent = '링크 만드는 중…';
    const payload = viewPayload(days);
    let id = null;
    try { id = await storeJson(payload); } catch (e) { console.warn('share store unavailable, packing the view into the link', e); }
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    const base = local || MOCK ? PUBLIC_URL : location.origin + location.pathname;
    const link = id ? `${base}#v=${id}` : `${base}#view=${await packJson(payload)}`;
    out.value = link; out.hidden = false; out.select();
    const missing = payload.days.reduce((n, d) => n + d.stops.slice(1)
      .filter((b) => !(b.legMode === 'custom' && b.routePick)).length, 0) - Object.keys(payload.routes).length;
    const note = missing > 0 ? ` 경로를 아직 못 찾은 구간 ${missing}개는 받는 쪽에서도 비어 보입니다.` : '';
    try { await navigator.clipboard.writeText(link); msg.textContent = `${days.length}일치 보기 전용 링크를 복사했습니다.${note}`; }
    catch { msg.textContent = `아래 링크를 직접 복사하세요.${note}`; }
  }

  // #v=<id> (stored on the worker) or #view=<packed>: show that itinerary read-only. The hash stays,
  // so reloading shows it again; the visitor's own itinerary and cache in storage are left alone.
  async function openViewLink() {
    const k = /^#v=([A-Za-z0-9]{6,20})$/.exec(location.hash);
    const m = /^#view=([zj][A-Za-z0-9_-]+)$/.exec(location.hash);
    if (!k && !m) return false;
    let data;
    try {
      if (k) {
        if (!CFG.naviProxy) throw new Error('no store');
        const res = await fetch(`${CFG.naviProxy.replace(/\/+$/, '')}/share/${k[1]}`);
        if (!res.ok) throw new Error(`${res.status}`);
        data = await res.json();
      } else data = await unpackShare(m[1]);
    } catch { data = null; }
    if (!data || !validState({ version: 1, days: data.days })) {
      alert('보기 링크를 열 수 없습니다. 링크가 잘못됐거나 만료됐을 수 있습니다.');
      history.replaceState(null, '', location.pathname + location.search);
      return false;
    }
    VIEW = true;
    document.body.classList.add('view-only');
    $('#viewBanner').hidden = false;
    state = { version: 1, activeDayId: data.days[0].id, days: data.days };
    cache = {};
    for (const [key, packed] of Object.entries(data.routes || {})) {
      try { cache[sharedKey(key)] = mapRoutes(packed, unpackRoute); } catch { /* skip a damaged entry */ }
    }
    for (const [ja, ko] of Object.entries(data.names || {})) if (!learned[ja]) learned[ja] = ko;
    return true;
  }

  // Old viewing links can carry only a pair. The viewer keeps the stored route.
  const sharedKey = (k) => k.replace(/^tw[2-7]\|/, `${TRANSIT_KEY}|`);
  const legacyTransit = (k) => /^tw[2-7]\|/.test(k);

  // a short stable name for a #share=<code> link (the code itself can be thousands of characters)
  function linkHash(str) {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 + c, 2246822519); }
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
  }
  async function openSharedSpace() {
    const m = /^#share=([zj][A-Za-z0-9_-]+)$/.exec(location.hash);
    const k = /^#s=([A-Za-z0-9]{6,20})$/.exec(location.hash);
    if (!m && !k) return false;
    const key = `${LS_STATE}:ws:${k ? `s-${k[1]}` : `h-${linkHash(m[1])}`}`;
    const kept = load(key, null);
    let data = null;
    if (!validState(kept)) {
      try {
        if (k) {
          if (!CFG.naviProxy) throw new Error('no store');
          const res = await fetch(`${CFG.naviProxy.replace(/\/+$/, '')}/share/${k[1]}`);
          if (!res.ok) throw new Error(`${res.status}`);
          data = await res.json();
        } else data = await unpackShare(m[1]);
      } catch { data = null; }
      if (!data || !validState({ version: 1, days: data.days })) {
        alert('공유 링크를 열 수 없습니다. 링크가 잘못됐거나 만료됐을 수 있습니다.');
        history.replaceState(null, '', location.pathname + location.search);
        return false;
      }
    }
    stateKey = key;
    SHARED_WS = true;
    // opened before on this device: as left (with the visitor's own changes); else as shared
    state = validState(kept) ? kept : { version: 1, activeDayId: data.days[0].id, days: data.days };
    saveState();
    for (const [rk, packed] of Object.entries(data?.routes || {})) {
      if (legacyTransit(rk) || oldTransitGeometry(packed)) continue;
      const ck = sharedKey(rk);
      if (cache[ck]) continue;
      try { cachePut(ck, mapRoutes(packed, unpackRoute)); } catch { /* skip a damaged entry */ }
    }
    document.body.classList.add('shared-space');
    $('#wsBanner').hidden = false;
    return true;
  }
  // ── 함께 편집 (#live=<id>) ──
  // The itinerary lives in a room on the worker (a Durable Object); every device with the link is connected
  // to it and sees the others' edits at once. Whole days go back and forth: the days changed since they were
  // last sent or received go out 0.3 s after an edit, and a day another device sent replaces ours, unless we
  // changed that day and have not sent it yet (then ours goes out and is the one kept). Which day is open
  // stays each device's own. Offline, edits wait and go out when it connects again.
  let live = null; // { id, me, ws, sent: Map(day id → json as last sent / received), order, timer, retry, peers }
  const liveBase = () => CFG.naviProxy.replace(/\/+$/, '');
  const dayJson = (d) => JSON.stringify(d);
  function cachedRoute(key) { return live?.routes.get(key) || cache[key]; }
  function acceptLiveRoutes(routes) {
    let received = false;
    for (const [key, packed] of Object.entries(routes || {})) {
      // Older transit cache keys did not reliably identify a departure.
      if (legacyTransit(key) || !packed || typeof packed !== 'object') continue;
      const current = live.routes.get(key);
      if (packed.savedAt && current?.savedAt === packed.savedAt) {
        live.sentRoutes.add(key);
        continue;
      }
      try {
        const route = mapRoutes(packed, unpackRoute);
        const options = route.options || [route];
        if (!options.length || !options.every((o) => Array.isArray(o?.steps) && Array.isArray(o?.paths))) continue;
        live.sentRoutes.add(key);
        live.routes.set(key, route);
        cache[key] = route;
        received = true;
      } catch { /* skip a damaged route */ }
    }
    if (received) store(LS_CACHE, packCache(cache));
    return received;
  }
  function liveChanged() {
    if (!live) return;
    clearTimeout(live.timer);
    live.timer = setTimeout(liveSend, 300);
  }
  function liveSend() {
    if (!live?.ready || live.ws?.readyState !== WebSocket.OPEN) return;
    const routes = routesFor(state.days, (key) => !live.sentRoutes.has(key));
    for (const [key, route] of Object.entries(routes)) {
      // Each packed route fits in one WebSocket message and one storage value.
      const message = JSON.stringify({ t: 'routes', routes: { [key]: route } });
      if (message.length > 120 * 1024) continue;
      live.ws.send(message);
      live.sentRoutes.add(key);
    }
    const changed = state.days.filter((d) => live.sent.get(d.id) !== dayJson(d));
    const order = state.days.map((d) => d.id);
    if (!changed.length && order.join() === live.order) return;
    live.ws.send(JSON.stringify({ t: 'days', from: live.me, order, days: changed }));
    for (const d of changed) live.sent.set(d.id, dayJson(d));
    for (const id of [...live.sent.keys()]) if (!order.includes(id)) live.sent.delete(id);
    live.order = order.join();
  }
  // days from the room (all of them, or the ones another device changed) and the room's day order
  function liveApply(days, order) {
    const local = new Map(state.days.map((d) => [d.id, d]));
    const ours = (id) => local.has(id) && live.sent.get(id) !== dayJson(local.get(id)); // changed here, not sent
    for (const d of days) {
      if (ours(d.id)) continue;
      local.set(d.id, d);
      live.sent.set(d.id, dayJson(d));
    }
    const theirs = new Set(order), next = order.filter((id) => local.has(id)).map((id) => local.get(id));
    for (const d of state.days) {
      if (theirs.has(d.id)) continue;
      // not in the room: made here and not sent yet (keep), or removed there (drop, unless changed here)
      if (!live.sent.has(d.id) || ours(d.id)) next.push(d);
      else live.sent.delete(d.id);
    }
    live.order = order.join();
    if (!next.length) return;
    state.days = next;
    if (!state.days.some((d) => d.id === state.activeDayId)) state.activeDayId = state.days[0].id;
    store(stateKey, state);
    render();
  }
  // the banner shows for a moment when the link opens, stays while the connection is down, and goes again a
  // moment after it is back
  let liveBannerTimer = 0, liveWasOn = null;
  function liveBanner(show, ms) {
    const bar = $('#wsBanner');
    clearTimeout(liveBannerTimer);
    if (show) { bar.hidden = false; bar.classList.remove('fading'); }
    if (ms != null) {
      liveBannerTimer = setTimeout(() => {
        bar.classList.add('fading');
        liveBannerTimer = setTimeout(() => { bar.hidden = true; bar.classList.remove('fading'); }, 300);
      }, ms);
    }
  }
  function liveStatus() {
    const box = $('#wsText');
    if (!live || !box) return;
    const on = live.ws?.readyState === WebSocket.OPEN;
    if (on !== liveWasOn) {
      if (on) liveBanner(liveWasOn === false, liveWasOn === null ? 4000 : 2500);
      else if (liveWasOn !== null) liveBanner(true);
      liveWasOn = on;
    }
    box.replaceChildren(h('b', null, '함께 편집'), ' · ',
      h('span', { class: `live-dot${on ? ' on' : ''}` }), on ? (live.peers > 1 ? `${live.peers}명 보는 중` : '실시간 연결됨') : '다시 연결하는 중…');
  }
  function liveConnect() {
    if (!live) return;
    const ws = new WebSocket(`${liveBase().replace(/^http/, 'ws')}/live/${live.id}/ws`);
    live.ws = ws;
    live.ready = false;
    live.sentRoutes.clear();
    ws.onopen = () => { live.retry = 0; liveStatus(); };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'state' && Array.isArray(m.days)) {
        live.ready = true;
        liveApply(m.days, m.days.map((d) => d.id)); liveSend(); liveStatus();
      }
      else if (m.t === 'routes' && acceptLiveRoutes(m.routes) && live.ready) scheduleRender();
      else if (m.t === 'days' && m.from !== live.me && Array.isArray(m.days)) liveApply(m.days, m.order || []);
      else if (m.t === 'peers') { live.peers = m.n; liveStatus(); }
    };
    ws.onclose = () => {
      if (live.ws !== ws) return;
      live.ws = null;
      liveStatus();
      setTimeout(liveConnect, Math.min(30000, 1000 * 2 ** live.retry++));
    };
  }
  const LS_LIVE_HOME = 'jrm:liveHome';
  async function openLiveSpace() {
    // the plain address on a device that made a live link: that room
    if (!location.hash && CFG.naviProxy && load(LS_LIVE_HOME, null)) history.replaceState(null, '', `${location.pathname}${location.search}#live=${load(LS_LIVE_HOME, null)}`);
    const l = /^#live=([A-Za-z0-9]{6,20})$/.exec(location.hash);
    if (!l || !CFG.naviProxy) return false;
    const key = `${LS_STATE}:ws:l-${l[1]}`, kept = load(key, null);
    let data = null, gone = false;
    try {
      const res = await fetch(`${liveBase()}/live/${l[1]}`);
      if (res.ok) data = await res.json(); else gone = res.status === 404;
    } catch { /* offline: as kept on this device */ }
    if (gone || (!data?.days?.length && !validState(kept))) {
      if (load(LS_LIVE_HOME, null) === l[1]) store(LS_LIVE_HOME, null);
      alert('함께 편집 링크를 열 수 없습니다. 링크가 잘못됐거나 지워졌을 수 있습니다.');
      history.replaceState(null, '', location.pathname + location.search);
      return false;
    }
    const days = data?.days?.length ? data.days : kept.days;
    stateKey = key;
    SHARED_WS = true;
    state = { version: 1, activeDayId: days.some((d) => d.id === kept?.activeDayId) ? kept.activeDayId : days[0].id, days };
    store(key, state);
    live = { id: l[1], me: uid('c'), sent: new Map(days.map((d) => [d.id, dayJson(d)])), order: days.map((d) => d.id).join(),
      routes: new Map(), sentRoutes: new Set(), ready: false, retry: 0, peers: 1 };
    acceptLiveRoutes(data?.routes);
    document.body.classList.add('shared-space', 'live-space');
    $('#wsBanner').hidden = false;
    $('#wsCopy').hidden = true; // (a live itinerary is everyone's already; copying it is for 복사본 links)
    liveStatus();
    liveConnect();
    return true;
  }

  // "내 일정에 복사": the shared days added to the visitor's own itinerary (fresh ids), then go there
  function copySharedToMine() {
    const mine = load(LS_STATE, null);
    const own = validState(mine) ? mine : { version: 1, activeDayId: null, days: [] };
    const added = state.days.map((d) => ({ ...clone(d), id: uid('d'), stops: d.stops.map((p) => ({ ...clone(p), id: uid('s') })) }));
    const onlyEmpty = own.days.length <= 1 && !own.days[0]?.stops.length;
    own.days = onlyEmpty ? added : [...own.days, ...added];
    own.activeDayId = added[0].id;
    store(LS_STATE, own);
    location.href = location.pathname + location.search;
  }

  function importFromLink() {
    const m = /^#import=([A-Za-z0-9_-]+)$/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    let data;
    try { data = JSON.parse(unb64url(m[1])); } catch { alert('옮기기 링크가 올바르지 않습니다.'); return; }
    const what = [];
    if (data.settings && typeof data.settings === 'object') what.push('키와 설정');
    if (validState(data.state)) what.push(`일정 ${data.state.days.length}일치`);
    if (!what.length) return;
    const note = validState(data.state) ? '\n이 브라우저에 있던 일정은 덮어씁니다.' : '';
    if (!confirm(`링크에 담긴 ${what.join('과 ')}를 이 브라우저에 저장할까요?${note}`)) return;
    if (data.settings) {
      for (const k of SHARED_SETTINGS) if (k in data.settings) S[k] = data.settings[k];
      S.welcomeDismissed = false;
      saveSettings();
    }
    if (validState(data.state)) { state = data.state; saveState(); }
  }

  async function copyTransferLink(withState) {
    const link = transferLink(withState);
    const msg = $('#transferMsg');
    try { await navigator.clipboard.writeText(link); msg.textContent = '복사했습니다. 옮길 기기의 브라우저 주소창에 붙여 넣으세요. 키가 들어 있으니 본인에게만 보내세요.'; }
    catch { msg.textContent = '복사하지 못했습니다. 아래 링크를 직접 복사하세요.'; }
    $('#transferOut').value = link;
    $('#transferOut').hidden = false;
  }

  // ── stay on the latest deploy ────────────────────────────
  // GitHub Pages serves index.html with max-age=600, so after a deploy a browser keeps running the old
  // app for up to 10 minutes (or as long as a tab stays open). Fetch index.html bypassing the cache,
  // compare its app.js?v= with ours, and reload once if it changed. 'reload' also refreshes the HTTP
  // cache, so the reload itself gets the new page. A session flag prevents a reload loop.
  const SELF_VERSION = (document.currentScript?.src.match(/[?&]v=(\d+)/) || [])[1] || null;
  async function checkForUpdate() {
    if (!SELF_VERSION) return;
    try {
      const html = await (await fetch(location.pathname, { cache: 'reload' })).text();
      const latest = (html.match(/app\.js\?v=(\d+)/) || [])[1];
      if (!latest || latest === SELF_VERSION) return;
      const flag = `jrm:reloaded:${latest}`;
      if (sessionStorage.getItem(flag)) return;
      sessionStorage.setItem(flag, '1');
      // a plain reload can get the old page back from the browser cache (GitHub Pages caches it for
      // 10 minutes, Safari keeps it); a new query string always fetches the new one
      const q = new URLSearchParams(location.search);
      q.set('v', latest);
      location.replace(`${location.pathname}?${q}${location.hash}`);
    } catch { /* offline: keep running what we have */ }
  }

  // The page itself never zooms, only the map does (it handles its own pinch and wheel first): no Ctrl+wheel
  // or trackpad pinch on the panels, no Ctrl + + / - / 0, no Safari pinch gestures. (Pinch and double-tap on
  // touch screens: CSS touch-action; the zoom iOS does into small inputs: the viewport's maximum-scale.)
  function blockPageZoom() {
    window.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && ['+', '=', '-', '_', '0', ';'].includes(e.key)) e.preventDefault();
    });
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  }

  async function init() {
    if (!MOCK) mapStartup = prepareMap();
    blockPageZoom();
    $('#verBadge').textContent = SELF_VERSION ? `v${SELF_VERSION}` : '';
    $('#verBadgeM').textContent = SELF_VERSION ? `v${SELF_VERSION}` : '';
    // phone: the day chips sit right under the search bar wherever it is (a banner above it pushes it down)
    const search = $('#mapSearch'), form = $('#searchForm'), wrap = $('.mapwrap');
    const placeDays = () => { if (form.offsetParent) wrap.style.setProperty('--days-top', `${search.offsetTop + form.offsetTop + form.offsetHeight + 8}px`); };
    new ResizeObserver(placeDays).observe(search);
    placeDays();
    for (const b of document.querySelectorAll('.eats-toggle')) {
      b.prepend(tagIcon(TAGS.find((t) => t.id === 'food')));
      b.addEventListener('click', () => toggleEats());
    }
    checkForUpdate();
    setInterval(checkForUpdate, 5 * 60e3);
    // phones pause timers in background tabs: check again whenever the page comes back
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });
    window.addEventListener('pageshow', (e) => { if (e.persisted) checkForUpdate(); });
    bindUI();
    // a shared / view / transfer link pasted into a tab that already runs the app only changes the
    // hash, which starts nothing: start over so the link is opened
    window.addEventListener('hashchange', () => { if (/^#(s|share|v|view|import|live)=/.test(location.hash)) location.reload(); });
    state = load(LS_STATE, null);
    if (!validState(state)) {
      try { state = MOCK ? await mockSeed() : null; } catch (e) { console.warn(e); state = null; }
      state = state || { version: 1, activeDayId: null, days: [newDay(1, todayStr())] };
      saveState();
    }
    if (!(await openViewLink())) {
      importFromLink();
      if (!(await openLiveSpace())) await openSharedSpace();
    }
    if (!state.days.some((d) => d.id === state.activeDayId)) state.activeDayId = state.days[0].id;
    // The map is always OpenFreeMap (no key, no daily limit). The Google key is for place search,
    // place details and walking routes only; GoogleMapView / startGoogleMap are kept but unused.
    if (MOCK) {
      mapView = new SvgMapView($('#map'));
      render();
      showMapNote('목업 모드 · 간이 미리보기 지도입니다.');
    } else startFallbackMap('지도를 불러오지 못했습니다. 아래는 간이 미리보기입니다. 경로·시간은 그대로 맞습니다.');
  }

  init();
})();
