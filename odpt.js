'use strict';
// Timetable router over ODPT data (data/toei.json, built by tools/build-toei.mjs).
// RAPTOR (Delling, Pajor, Werneck 2012): round k finds the earliest arrival at every stop using at most
// k rides. Walking: origin → stations within ACCESS_M, footpaths between stations within FOOT_M
// (line changes at the same station are footpaths too), stations within ACCESS_M → goal.
// Times are minutes after 00:00 of the service day in Japan time.
// Toei Bus (data/toei-bus.json, tools/build-toei-bus.mjs) is merged in as extra stops, lines and
// patterns marked bus: true; plan(…, { bus: false }) ignores them.
window.JRMOdpt = (() => {
  const ACCESS_M = 1200, FOOT_M = 400, MAX_ROUNDS = 5;
  const WALK_M_PER_MIN = 80, DETOUR = 1.3; // straight line → street distance

  const BUS_COLOR = '#1f9d55';
  let data = null, loading = null;

  function haversine(a, b) {
    const R = 6371e3, rad = Math.PI / 180;
    const dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  const walkMin = (m) => Math.max(1, Math.ceil((m * DETOUR) / WALK_M_PER_MIN));

  function prepare(raw, bus) {
    const stations = raw.stations.map(([name, lat, lng, code, line, en]) => ({ name, lat, lng, code, line, en: en || null }));
    const lines = raw.lines.slice();
    const patterns = raw.patterns.slice();
    const busCals = [];
    if (bus) {
      const s0 = stations.length, l0 = lines.length;
      for (const [name, kana, lat, lng] of bus.poles) stations.push({ name, kana, lat, lng, code: '', line: -1, bus: true });
      for (const r of bus.routes) lines.push({ id: `bus:${r}`, name: r, code: r, color: BUS_COLOR, bus: true });
      bus.cals.forEach(([type, days]) => busCals.push({ type, days: new Set(days ? days.split(',') : []) }));
      for (const p of bus.patterns) {
        const stops = p.s.map((x) => s0 + x);
        const trips = {};
        for (const [ci, list] of Object.entries(p.t)) {
          // [t0, Δ…] → absolute times, then the destination stop like the rail trips carry
          trips[`b${ci}`] = list.map((d) => { const out = [d[0]]; for (let i = 1; i < d.length; i++) out.push(out[i - 1] + d[i]); out.push(stops.at(-1)); return out; });
        }
        patterns.push({ line: l0 + p.r, stops, trips, bus: true, fare: p.f, dest: p.d });
      }
    }
    const routesAt = stations.map(() => []);           // stop → [[patternIdx, position], …]
    patterns.forEach((p, pi) => p.stops.forEach((s, pos) => routesAt[s].push([pi, pos])));
    // footpaths between stops within FOOT_M (grid buckets keep this fast with ~4,000 stops);
    // same name = same station complex: at least 3 minutes to change lines
    const foot = stations.map(() => []);                // stop → [[otherStop, minutes], …]
    const CELL = 0.005, grid = new Map(), cell = (v) => Math.floor(v / CELL);
    stations.forEach((st, i) => { const k = `${cell(st.lat)},${cell(st.lng)}`; (grid.get(k) || grid.set(k, []).get(k)).push(i); });
    stations.forEach((st, i) => {
      const ci = cell(st.lat), cj = cell(st.lng);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        for (const j of grid.get(`${ci + di},${cj + dj}`) || []) {
          if (i === j) continue;
          const d = haversine([st.lat, st.lng], [stations[j].lat, stations[j].lng]);
          if (d <= FOOT_M) foot[i].push([j, Math.max(st.bus && stations[j].bus ? 1 : 3, walkMin(d))]);
        }
      }
    });
    stations.forEach((st, i) => {
      if (st.bus) return;
      stations.forEach((o, j) => {
        if (i !== j && !o.bus && o.name === st.name && !foot[i].some(([x]) => x === j)) {
          foot[i].push([j, Math.max(3, walkMin(haversine([st.lat, st.lng], [o.lat, o.lng])))]);
        }
      });
    });
    const fare = new Map(raw.fares.map(([a, b, ic, ticket]) => [`${a}-${b}`, { ic, ticket }]));
    return { ...raw, stations, lines, patterns, routesAt, foot, fare, busCals };
  }

  const getJson = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); });
  async function load(url = 'data/toei.json', busUrl = 'data/toei-bus.json') {
    if (data) return data;
    loading ||= Promise.all([getJson(url), getJson(busUrl).catch((e) => { console.warn('Toei Bus data unavailable', e); return null; })])
      .then(([raw, bus]) => (data = prepare(raw, bus)));
    return loading;
  }

  // Bus calendars running on a date. The data lists the actual dates for a few weeks ahead; a date
  // outside them borrows the latest listed date on the same weekday (holidays then count as that weekday).
  function busCalsFor(dateStr) {
    const cals = data.busCals;
    if (!cals.length) return [];
    const on = (d) => cals.map((c, i) => (c.days.has(d) ? `b${i}` : null)).filter(Boolean);
    const direct = on(dateStr);
    if (direct.length) return direct;
    const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
    const all = [...new Set(cals.flatMap((c) => [...c.days]))].sort();
    const want = dow(dateStr), type = want === 0 ? 'ho' : want === 6 ? 'sa' : 'wk';
    for (let i = all.length - 1; i >= 0; i--) {
      const d = all[i];
      if (dow(d) !== want) continue;
      const ids = cals.map((c, k) => (c.days.has(d) && c.type === type ? `b${k}` : null)).filter(Boolean);
      if (ids.length) return ids;
    }
    return [];
  }

  // Japanese calendar for a date: weekday / Saturday / Sunday. (National holidays are not known here,
  // so a holiday on a weekday uses the weekday timetable.)
  function calendarsFor(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (dow === 0) return ['ho', 'sh'];
    if (dow === 6) return ['sa', 'sh'];
    return ['wk'];
  }

  // Earliest trip of a pattern leaving position `pos` at or after `t`, across the day's calendars.
  function earliestTrip(p, cals, pos, t) {
    let best = null;
    for (const c of cals) {
      const trips = p.trips[c];
      if (!trips) continue;
      let lo = 0, hi = trips.length; // trips are sorted by first departure; no overtaking within a pattern
      while (lo < hi) { const mid = (lo + hi) >> 1; if (trips[mid][pos] < t) lo = mid + 1; else hi = mid; }
      for (let i = lo; i < trips.length; i++) { // guard against small overtakes: take the true minimum
        if (trips[i][pos] >= t) { if (!best || trips[i][pos] < best[pos]) best = trips[i]; break; }
      }
    }
    return best;
  }

  // Returns journeys (one per number of rides that improves the arrival), earliest arrival first.
  // origin/goal: { lat, lng }; departMin: minutes after 00:00 of dateStr.
  function plan(origin, goal, departMin, dateStr, opts = {}) {
    // opts.bus: false = subway only, true = subway + bus, 'only' = bus only
    const useBus = opts.bus !== false && D_hasBus(), busOnly = useBus && opts.bus === 'only';
    const D = data, n = D.stations.length, cals = [...calendarsFor(dateStr), ...(useBus ? busCalsFor(dateStr) : [])];
    const accessM = opts.accessM ?? ACCESS_M;
    const o = [origin.lat, origin.lng], g = [goal.lat, goal.lng];
    const access = [], egress = new Map();
    D.stations.forEach((s, i) => {
      if (s.bus ? !useBus : busOnly) return;
      const da = haversine(o, [s.lat, s.lng]); if (da <= accessM) access.push([i, walkMin(da), Math.round(da * DETOUR)]);
      const de = haversine([s.lat, s.lng], g); if (de <= accessM) egress.set(i, [walkMin(de), Math.round(de * DETOUR)]);
    });
    if (!access.length || !egress.size) return [];

    const INF = 1e9;
    const best = new Array(n).fill(INF);
    const tau = [new Array(n).fill(INF)];
    const label = [new Array(n).fill(null)]; // { kind: 'access'|'ride'|'foot', … }
    let marked = new Set();
    for (const [s, w, dist] of access) {
      const t = departMin + w;
      if (t < tau[0][s]) { tau[0][s] = t; best[s] = t; label[0][s] = { kind: 'access', walk: w, dist }; marked.add(s); }
    }
    const results = [];
    let bestArrival = INF;

    for (let k = 1; k <= MAX_ROUNDS && marked.size; k++) {
      tau[k] = tau[k - 1].slice();
      label[k] = new Array(n).fill(null);
      const queue = new Map();
      for (const s of marked) for (const [pi, pos] of D.routesAt[s]) {
        if (D.patterns[pi].bus ? !useBus : busOnly) continue;
        if (!queue.has(pi) || pos < queue.get(pi)) queue.set(pi, pos);
      }
      const newly = new Set();
      for (const [pi, start] of queue) {
        const p = D.patterns[pi];
        let trip = null, boardPos = -1;
        for (let pos = start; pos < p.stops.length; pos++) {
          const s = p.stops[pos];
          if (trip) {
            const arr = trip[pos];
            if (arr < best[s] && arr < bestArrival) {
              tau[k][s] = arr; best[s] = arr;
              label[k][s] = { kind: 'ride', pattern: pi, trip, boardPos, alightPos: pos };
              newly.add(s);
            }
          }
          const ready = tau[k - 1][s];
          if (ready < INF && (!trip || ready <= trip[pos])) {
            const t = earliestTrip(p, cals, pos, ready);
            if (t && (!trip || t[pos] < trip[pos])) { trip = t; boardPos = pos; }
          }
        }
      }
      // footpaths from stops reached by a ride in this round
      for (const s of [...newly]) for (const [s2, w] of D.foot[s]) {
        const t = tau[k][s] + w;
        if (t < best[s2] && t < bestArrival) {
          tau[k][s2] = t; best[s2] = t; label[k][s2] = { kind: 'foot', from: s, walk: w };
          newly.add(s2);
        }
      }
      marked = newly;
      // reach the goal from this round
      let roundBest = null;
      for (const [s, [w, dist]] of egress) {
        if (tau[k][s] >= INF || !label[k][s]) continue;
        const arr = tau[k][s] + w;
        if (!roundBest || arr < roundBest.arr) roundBest = { arr, stop: s, walk: w, dist };
      }
      if (roundBest && roundBest.arr < bestArrival) {
        bestArrival = roundBest.arr;
        results.push(reconstruct(k, roundBest, label, departMin));
      }
    }
    return results.filter(Boolean).sort((a, b) => a.arr - b.arr);
  }

  function reconstruct(k, end, label, departMin) {
    const D = data, legs = [];
    legs.unshift({ type: 'walk', fromStop: end.stop, toStop: null, min: end.walk, dist: end.dist });
    let s = end.stop, round = k;
    while (round >= 0) {
      const lab = label[round][s];
      if (!lab) return null;
      if (lab.kind === 'access') {
        legs.unshift({ type: 'walk', fromStop: null, toStop: s, min: lab.walk, dist: lab.dist });
        break;
      }
      if (lab.kind === 'foot') {
        legs.unshift({ type: 'walk', fromStop: lab.from, toStop: s, min: lab.walk, dist: null });
        s = lab.from;
        continue;
      }
      const p = D.patterns[lab.pattern];
      legs.unshift({
        type: 'ride', line: p.line, stops: p.stops.slice(lab.boardPos, lab.alightPos + 1),
        dep: lab.trip[lab.boardPos], arr: lab.trip[lab.alightPos], dest: lab.trip.at(-1),
        bus: !!p.bus, busFare: p.bus ? p.fare : null, busDest: p.bus ? p.dest : null,
      });
      s = p.stops[lab.boardPos];
      round -= 1;
    }
    // walking times: the first walk starts at departMin; later ones follow the ride before them
    let t = departMin;
    for (const leg of legs) {
      if (leg.type === 'ride') { t = leg.arr; continue; }
      leg.dep = t; leg.arr = t + leg.min; t = leg.arr;
    }
    const rides = legs.filter((l) => l.type === 'ride');
    if (!rides.length) return null;
    // leave so the first train is caught: shift the first walk to end at the first departure
    const first = legs[0];
    if (first.type === 'walk') { first.arr = rides[0].dep; first.dep = first.arr - first.min; }
    // Toei subway fare by first boarding → last alighting on the subway; each bus ride pays its own
    const rail = rides.filter((r) => !r.bus);
    const busFare = rides.filter((r) => r.bus).reduce((sum, r) => sum + (r.busFare || 0), 0);
    // Subway ↔ Toden / Nippori-Toneri Liner are separate fare systems with no through fare in the data:
    // then each ride pays its own (still unknown if one of those is missing)
    const pairFare = (a, b) => D.fare.get(`${a}-${b}`) || null;
    const perRide = () => {
      const fs = rail.map((r) => pairFare(r.stops[0], r.stops.at(-1)));
      return fs.every(Boolean) ? fs.reduce((t, f) => ({ ic: t.ic + f.ic, ticket: t.ticket + f.ticket }), { ic: 0, ticket: 0 }) : null;
    };
    const railFare = rail.length ? pairFare(rail[0].stops[0], rail.at(-1).stops.at(-1)) || (rail.length > 1 ? perRide() : null) : { ic: 0, ticket: 0 };
    const fare = railFare ? { ic: railFare.ic + busFare, ticket: railFare.ticket + busFare } : null;
    return { legs, dep: legs[0].dep, arr: legs.at(-1).arr, fare, hasBus: rides.some((r) => r.bus) };
  }

  function D_hasBus() { return !!data?.busCals?.length; }

  return {
    load, plan, BUS_COLOR,
    station: (i) => data?.stations[i],
    line: (i) => data?.lines[i],
    get ready() { return !!data; },
  };
})();
