'use strict';
globalThis.JRMCodec = ({ TRANSIT_KEY, TRANSIT_GEOMETRY_VERSION, fmtLocalIso }) => {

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

  // Paths are kept as [[lat, lng], …] in memory and as encoded polyline strings in IndexedDB.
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
  // cache
  // Transit answers are timetables, so they are kept per departure: the same
  // pair twice a day (hotel → station at 9:00 and at 18:00) has two entries instead of one that is
  // refetched back and forth. Walk / drive don't depend on the time.
  const pairKey = (mode, a, b) => `${mode === 'transit' ? TRANSIT_KEY : mode}|${(+a.lat).toFixed(5)},${(+a.lng).toFixed(5)}|${(+b.lat).toFixed(5)},${(+b.lng).toFixed(5)}`;
  const cacheKey = (mode, a, b, depMs) => pairKey(mode, a, b) + (mode === 'transit' && depMs != null ? `|${fmtLocalIso(depMs).slice(0, 16)}` : '');
  return { encodePolyline, decodePolyline, mapRoutes, packRoute, unpackRoute, packCache, unpackCache, oldTransitGeometry, pairKey, cacheKey };
};
