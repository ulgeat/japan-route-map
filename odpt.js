'use strict';
// Timetable router over ODPT data (data/toei.json, built by tools/build-toei.mjs).
// RAPTOR (Delling, Pajor, Werneck 2012): round k finds the earliest arrival at every stop using at most
// k rides. Walking: origin → stations within ACCESS_M, footpaths between stations within FOOT_M
// (line changes at the same station are footpaths too), stations within ACCESS_M → goal.
// Times are minutes after 00:00 of the service day in Japan time.
window.JRMOdpt = (() => {
  const ACCESS_M = 1200, FOOT_M = 400, MAX_ROUNDS = 5;
  const WALK_M_PER_MIN = 80, DETOUR = 1.3; // straight line → street distance

  let data = null, loading = null;

  function haversine(a, b) {
    const R = 6371e3, rad = Math.PI / 180;
    const dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  const walkMin = (m) => Math.max(1, Math.ceil((m * DETOUR) / WALK_M_PER_MIN));

  function prepare(raw) {
    const stations = raw.stations.map(([name, lat, lng, code, line]) => ({ name, lat, lng, code, line }));
    const routesAt = stations.map(() => []);           // stop → [[patternIdx, position], …]
    raw.patterns.forEach((p, pi) => p.stops.forEach((s, pos) => routesAt[s].push([pi, pos])));
    const foot = stations.map(() => []);                // stop → [[otherStop, minutes], …]
    for (let i = 0; i < stations.length; i++) {
      for (let j = 0; j < stations.length; j++) {
        if (i === j) continue;
        const d = haversine([stations[i].lat, stations[i].lng], [stations[j].lat, stations[j].lng]);
        // same name = same station complex: at least 3 minutes to change lines
        if (d <= FOOT_M || stations[i].name === stations[j].name) foot[i].push([j, Math.max(3, walkMin(d))]);
      }
    }
    const fare = new Map(raw.fares.map(([a, b, ic, ticket]) => [`${a}-${b}`, { ic, ticket }]));
    return { ...raw, stations, routesAt, foot, fare };
  }

  async function load(url = 'data/toei.json') {
    if (data) return data;
    loading ||= fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); })
      .then((raw) => (data = prepare(raw)));
    return loading;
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
    const D = data, n = D.stations.length, cals = calendarsFor(dateStr);
    const accessM = opts.accessM ?? ACCESS_M;
    const o = [origin.lat, origin.lng], g = [goal.lat, goal.lng];
    const access = [], egress = new Map();
    D.stations.forEach((s, i) => {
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
    const from = rides[0].stops[0], to = rides.at(-1).stops.at(-1);
    return { legs, dep: legs[0].dep, arr: legs.at(-1).arr, fare: D.fare.get(`${from}-${to}`) || null };
  }

  return {
    load, plan,
    station: (i) => data?.stations[i],
    line: (i) => data?.lines[i],
    get ready() { return !!data; },
  };
})();
