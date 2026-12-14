'use strict';
globalThis.JRMSchedule = ({ JST, MIN, pad, resolveLeg }) => {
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
  const hmMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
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
  return { jstMs, parseIsoJst, fmtLocalIso, fmtIsoJst, fmtHM, todayStr, addDays, fmtDuration, fmtDist, fmtYen, fmtDateShort, hmMin, dayDeparture, computeSchedule, validState };
};
