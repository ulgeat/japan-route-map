'use strict';
// Station timetable for one line (and direction) at one stop, opened in the app's timetable window from
// a ride's "시간표" button: timetable.html?stop=<stopId>&route=<routeId>&dir=<directionId>&date=YYYY-MM-DD
// &at=HH:MM&name=<station, Japanese>&line=<line name>&color=#rrggbb
// The per-trip feed (jp-japan-rail: one route id per train) has no line id to filter on; it comes as
// &via=<stopId we get off at>&agency=<operator>&rc=<route colour>: the trains of that operator and colour
// that call at our stop (MOTIS fetchStops), which is also the direction.
// date is the service day (03:00–03:00) and at may run past 24:00 ("24:30" = 00:30 the next morning).
// Data: Transitous stoptimes (MOTIS over public GTFS feeds), paged through the service day.
(() => {
  const API = 'https://api.transitous.org/api/v6/stoptimes';
  const $ = (s) => document.querySelector(s);
  const P = new URLSearchParams(location.search);
  if (P.get('embed') === '1') document.body.classList.add('embed');
  const N = window.JRMNames;
  let learned = {};
  try { learned = JSON.parse(localStorage.getItem('jrm:names:v2') || '{}'); } catch { /* storage blocked */ }

  const MIN = 60e3;
  const pad = (n) => String(n).padStart(2, '0');
  const jstNow = () => new Date(Date.now() + 9 * 3600e3);
  const todayJst = () => jstNow().toISOString().slice(0, 10);
  const validDate = (d) => /^\d{4}-\d\d-\d\d$/.test(d || '') && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
  const jaPart = (x) => {
    const t = String(x || '').normalize('NFKC').trim();
    const m = /^(.*?[\u3040-\u30ff\u3400-\u9fff〉）)][^\s]*)\s+[A-Za-z\u00c0-\u024f(][^\u3040-\u30ff\u3400-\u9fff]*$/.exec(t);
    return (m ? m[1] : t).trim();
  };
  // Korean as the app does it: whole name (also "日本橋(大阪府)" → 닛폰바시), else piece by piece;
  // Japanese left where nothing is known
  function ko(ja, kind = 'station') {
    if (!ja) return '';
    const exact = N.exact(ja) || N.fixKo(ja, learned[String(ja).normalize('NFKC').trim()]);
    if (exact) return exact;
    const bare = kind === 'station' ? String(ja).normalize('NFKC').replace(/\s*\([^()]*\)$/, '') : ja;
    const whole = N.ko(bare, learned);
    if (whole && !N.hasJapanese(whole)) return whole;
    const parts = N.koParts(bare, learned, { hanja: kind === 'line' });
    const out = N.joinParts(parts, (p) => p.ko ?? p.ja);
    return out || bare;
  }
  const TYPES = { 普通: '보통', 各駅停車: '각역정차', 各停: '각역정차', 快速: '쾌속', 急行: '급행', 準急: '준급', 特急: '특급', 区間準急: '구간준급',
    区間急行: '구간급행', 通勤快速: '통근쾌속', 特別快速: '특별쾌속', 快速急行: '쾌속급행', 快特: '쾌특', 通勤急行: '통근급행', 通勤準急: '통근준급',
    特快: '특쾌', 中央特快: '주오 특쾌', 青梅特快: '오메 특쾌', 通勤特快: '통근 특쾌', 新幹線: '신칸센' };
  const TYPE_WORDS = [['有料', '유료'], ['特急', '특급'], ['急行', '급행'], ['快速', '쾌속'], ['快特', '쾌특'], ['特快', '특쾌'], ['準急', '준급'], ['普通', '보통'],
    ['各駅停車', '각역정차'], ['区間', '구간'], ['通勤', '통근'], ['特別', '특별'], ['直通', '직통'], ['臨時', '임시'], ['新幹線', '신칸센'], ['新', '신'],
    ['中央', '주오'], ['青梅', '오메'],
    ['スカイライナー', '스카이라이너'], ['ライナー', '라이너'], ['アクセス', '액세스'], ['エアポート', '에어포트'], ['エクスプレス', '익스프레스']];
  function typeKo(t) {
    if (!t) return '';
    if (TYPES[t]) return TYPES[t];
    const parts = [];
    let rest = t;
    while (rest) {
      const w = TYPE_WORDS.find(([k]) => rest.startsWith(k));
      if (w) { parts.push(w[1]); rest = rest.slice(w[0].length); continue; }
      const kana = /^[゠-ヿー]+/.exec(rest)?.[0];
      if (kana) { parts.push(N.kanaToHangul(kana) || kana); rest = rest.slice(kana.length); continue; }
      parts.push(ko(rest, 'line')); // train words read as hanja (特 → 특), never left in Japanese
      break;
    }
    return parts.join(' ');
  }
  // "光が丘 Hikarigaoka": Korean from the Japanese, else from the romaji (→ 히카리가오카)
  function koWithRomaji(full) {
    const t = String(full || '').normalize('NFKC').trim();
    const ja = jaPart(t), en = t.slice(ja.length).replace(/\(.*?\)/g, '').trim();
    const k = ko(ja.replace(/〈.*〉$/, ''));
    if (k && !N.hasJapanese(k)) return k;
    return (en && N.romajiKo(en)) || k || ja;
  }
  function parseHeadsign(hs) {
    const t = String(hs || '').normalize('NFKC');
    const m = /^\((.+?)\s+[A-Za-z][^)]*\)\s*/.exec(t);
    const type = m ? m[1] : '';
    const rest = m ? t.slice(m[0].length) : t;
    return { type, typeKo: typeKo(type), dest: jaPart(rest), destKo: koWithRomaji(rest) };
  }

  const stop = P.get('stop'), route = P.get('route');
  const via = P.get('via'), agency = P.get('agency'), rc = (P.get('rc') || '').toLowerCase();
  const tripMode = !route && !!via;
  let dir = tripMode ? 'trip' : P.get('dir');
  const at = P.get('at') || '';
  const color = /^#[0-9a-f]{3,8}$/i.test(P.get('color') || '') ? P.get('color') : '#888888';
  // text on the line colour: dark on light colours (総武線 yellow), white on the rest
  const ink = (() => {
    const m = /^#([0-9a-f]{6})$/i.exec(color);
    if (!m) return '#fff';
    const n = parseInt(m[1], 16);
    return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 165 ? '#1c1d21' : '#fff';
  })();
  document.documentElement.style.setProperty('--line', color);
  document.documentElement.style.setProperty('--ink', ink);
  $('#date').value = validDate(P.get('date')) ? P.get('date') : todayJst();
  $('#date').addEventListener('change', (e) => {
    if (!validDate(e.target.value)) return; // cleared or half typed: keep the shown day
    P.set('date', e.target.value); P.delete('at'); location.search = P.toString();
  });

  // marks as on the route card: official line mark image, else the symbol in a ring; bus: a bus mark
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text != null ? { textContent: text } : {});
  const ring = (sym) => el('span', `lring${sym.length > 1 ? ' sq' : ''}`, sym);
  function drawMark(sym) {
    const box = $('#mark');
    if (P.get('bus')) {
      const b = el('span', 'lbus');
      b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 16c0 .88.39 1.67 1 2.22V20c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h8v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1.78c.61-.55 1-1.34 1-2.22V6c0-3.5-3.58-4-8-4s-8 .5-8 4v10zm3.5 1c-.83 0-1.5-.67-1.5-1.5S6.67 14 7.5 14s1.5.67 1.5 1.5S8.33 17 7.5 17zm9 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm1.5-6H6V6h12v5z"/></svg>';
      box.replaceChildren(b);
      return;
    }
    const icon = P.get('icon');
    if (icon && /^icons\/lines\/[\w-]+\.svg$/.test(icon)) {
      const img = el('img');
      img.src = icon; img.alt = sym || '';
      img.onerror = () => box.replaceChildren(sym ? ring(sym) : el('span', 'lring'));
      box.replaceChildren(img);
      return;
    }
    box.replaceChildren(sym ? ring(sym) : el('span', 'lring'));
  }
  drawMark(P.get('sym') || '');
  // station number as on the signs: S 09, Mb 03 (Commons image for Metro / Tobu / Keio / Odakyu, else drawn)
  const no = /^([A-Z][A-Za-z]{0,2})-(\d+)$/.exec(P.get('no') || '');
  if (no) {
    const drawn = () => { const b = el('span', `stno${no[1].length > 1 ? ' sq' : ''}`); b.append(el('b', null, no[1]), el('i', null, no[2])); return b; };
    const src = P.get('noimg') || '';
    if (/^https:\/\/commons\.wikimedia\.org\//.test(src)) {
      const img = el('img', 'stno-img');
      img.src = src; img.alt = `${no[1]}${no[2]}`;
      img.onerror = () => img.replaceWith(drawn());
      $('#stno').replaceChildren(img);
    } else $('#stno').replaceChildren(drawn());
  }

  // Title: the station's Korean name. Until it is known (Korean dictionary, else the romaji in the
  // data), a neutral "역 시간표" — never a made-up name.
  const stName = jaPart(P.get('name') || '');
  const stKo = ko(stName.replace(/〈.*〉$/, ''));
  const lineJa = jaPart(P.get('line') || '');
  const lineKo = /[가-힣]/.test(lineJa) ? lineJa : ko(lineJa, 'line');
  const busLine = /버스/.test(lineKo) || !!P.get('bus');
  let named = false;
  function setStation(k) {
    if (!k || N.hasJapanese(k)) return;
    named = true;
    $('#title').textContent = `${k}${/역$|정류장$/.test(k) || busLine ? '' : '역'}`;
    document.title = `${$('#title').textContent} 시간표${lineKo ? ` · ${lineKo}` : ''}`;
  }
  $('#title').textContent = busLine ? '정류장 시간표' : '역 시간표';
  setStation(stKo);

  const MAX_PAGES = 30; // a big station runs to 9 pages of 500; this only guards against a loop
  let partial = false;
  async function fetchDay(date) {
    // a service day runs from 03:00 to 03:00: the last trains after midnight belong to it, and the
    // ones just after midnight of this date belong to the day before
    if (!validDate(date)) date = todayJst();
    const start = new Date(`${date}T03:00:00+09:00`);
    const end = new Date(start.getTime() + 24 * 3600e3);
    const all = [];
    let cursor = null;
    partial = false;
    for (let page = 0; ; page++) {
      if (page === MAX_PAGES) { partial = true; break; }
      const q = new URLSearchParams({ stopId: stop, n: tripMode ? '300' : '500' });
      if (tripMode) q.set('fetchStops', 'true');
      if (cursor) q.set('pageCursor', cursor); else q.set('time', start.toISOString());
      const res = await fetch(`${API}?${q}`, { headers: { Accept: 'application/json', 'X-Client-Id': 'japan-route-map' } });
      if (!res.ok) throw new Error(`Transitous ${res.status}`);
      const j = await res.json();
      const list = j.stopTimes || [];
      all.push(...list);
      const last = list.at(-1)?.place?.departure;
      if (!list.length || !j.nextPageCursor || (last && new Date(last) >= end)) break;
      cursor = j.nextPageCursor;
    }
    return all.filter((s) => {
      const t = new Date(s.place?.departure || s.place?.scheduledDeparture || 0);
      return t >= start && t < end && s.place?.departure && !s.tripCancelled && !s.cancelled;
    });
  }

  // Short labels for destinations that differ: the shortest start of each name no other name shares
  // (나카노사카우에 / 나카노후지미초 → 나카노사 / 나카노후, 나리타 / 나리타 공항 → 나리타 / 나리타공)
  function shortNames(names) {
    const out = new Map();
    const flat = names.map((n) => n.replace(/\s+/g, ''));
    names.forEach((n, i) => {
      const f = flat[i];
      let L = Math.min(2, f.length);
      while (L < f.length && flat.some((g, j) => j !== i && g.slice(0, L) === f.slice(0, L))) L++;
      out.set(n, f.slice(0, L));
    });
    return out;
  }

  function render(rows) {
    const svcDate = validDate($('#date').value) ? $('#date').value : todayJst();
    const svcStart = Date.parse(`${svcDate}T00:00:00+09:00`);
    const minOf = (s) => Math.round((Date.parse(s.place.departure) - svcStart) / MIN); // 180 … 1619
    const rcOf = (s) => String(s.routeColor || '').toLowerCase();
    const mine = tripMode
      ? rows.filter((s) => (!agency || s.agencyName === agency) && (!rc || rcOf(s) === rc) && (s.nextStops || []).some((x) => x.stopId === via))
      : rows.filter((s) => s.routeId === route);
    if (!mine.length) { $('#table').replaceChildren(el('p', 'msg', '이 날짜에 이 노선의 출발 정보가 없습니다.')); return; }
    const dirOf = (s) => (tripMode ? 'trip' : s.directionId ?? '0');
    // directions: named after their most common destination
    const dirs = new Map();
    for (const s of mine) {
      const d = dirOf(s), h = parseHeadsign(s.headsign);
      const e = dirs.get(d) || dirs.set(d, new Map()).get(d);
      e.set(h.destKo, (e.get(h.destKo) || 0) + 1);
    }
    const atMin = /^\d\d:\d\d$/.test(at) ? Number(at.slice(0, 2)) * 60 + Number(at.slice(3)) : -1;
    if (!dirs.has(dir)) {
      // no direction given: the one with a train at the ride's departure time, else the first
      const hit = atMin >= 0 && mine.find((s) => Math.abs(minOf(s) - atMin) <= 1);
      dir = hit ? dirOf(hit) : [...dirs.keys()][0];
    }
    const top = (d) => [...dirs.get(d)].sort((x, y) => y[1] - x[1])[0][0];
    $('#dirs').replaceChildren(...[...dirs.keys()].map((d) => {
      const b = el('button', d === dir ? 'on' : '', `${top(d)} 방면`);
      b.type = 'button';
      b.onclick = () => { dir = d; render(rows); };
      return b;
    }));
    if (!named) setStation(koWithRomaji(mine[0].place?.name || stName));
    if (!named) document.title = `${$('#title').textContent}${lineKo ? ` · ${lineKo}` : ''}`;
    const dow = '일월화수목금토'[new Date(`${svcDate}T00:00:00Z`).getUTCDay()];
    $('#sub').textContent = `${lineKo || ko(jaPart(mine[0].routeLongName), 'line')} · ${tripMode ? '내릴 역에 서는 열차' : `${top(dir)} 방면`} · ${svcDate.slice(5).replace('-', '/')}(${dow})`;

    const list = mine.filter((s) => dirOf(s) === dir).map((s) => {
      const t = minOf(s);
      return { t, hh: Math.floor(t / 60), mm: t % 60, ...parseHeadsign(s.headsign) };
    }).sort((a, b) => a.t - b.t);
    const mainDest = top(dir);
    const others = [...new Set(list.map((x) => x.destKo).filter((d) => d !== mainDest))];
    const short = shortNames(others);
    const legendItem = (b, text) => { const s = el('span'); if (b) s.append(el('b', null, b)); s.append(text); return s; };
    $('#legend').replaceChildren(...[
      legendItem(null, `표시 없음: ${mainDest}행`),
      ...others.map((d) => legendItem(short.get(d), `${d}행`)),
      list.some((x) => x.typeKo && !/보통|각역정차/.test(x.typeKo)) && legendItem(null, '빨간 글자: 급행·쾌속 등 (아래 작은 글씨에 종류)'),
      partial && legendItem(null, '출발이 너무 많아 늦은 시각 일부가 빠졌을 수 있습니다'),
    ].filter(Boolean));

    const nowMin = Math.floor((Date.now() - svcStart) / MIN);
    const now = nowMin >= 180 && nowMin < 180 + 1440 ? nowMin : -1;
    // the ride's train: the same minute, else the nearest within 3 minutes (feeds can differ by one)
    let mineMin = -1;
    if (atMin >= 0) {
      const best = list.reduce((b, x) => (Math.abs(x.t - atMin) < Math.abs(b - atMin) ? x.t : b), Infinity);
      if (Math.abs(best - atMin) <= 3) mineMin = best;
    }
    const byHour = new Map();
    for (const x of list) (byHour.get(x.hh) || byHour.set(x.hh, []).get(x.hh)).push(x);
    const table = document.createElement('table');
    for (const [hh, xs] of byHour) {
      const tr = table.insertRow();
      if (now >= 0 && Math.floor(now / 60) === hh) tr.className = 'now';
      const th = tr.insertCell(); th.className = 'h'; th.textContent = pad(hh % 24);
      const td = tr.insertCell();
      const box = el('div', 'mins');
      for (const x of xs) {
        const fast = x.typeKo && !/보통|각역정차/.test(x.typeKo);
        const m = el('div', `m${fast ? ' fast' : ''}${x.t === mineMin ? ' mine' : ''}${now >= 0 && x.t < now ? ' past' : ''}`, pad(x.mm));
        const notes = [x.destKo !== mainDest ? short.get(x.destKo) : '', fast ? x.typeKo : ''].filter(Boolean).join('·');
        if (notes) m.append(el('small', null, notes));
        m.title = `${pad(hh % 24)}:${pad(x.mm)} ${x.typeKo ? `${x.typeKo} ` : ''}${x.destKo}행`;
        box.append(m);
      }
      td.append(box);
    }
    $('#table').replaceChildren(table);
    table.querySelector('.m.mine')?.scrollIntoView({ block: 'center' });
  }

  // Names still in Japanese (feeds without romaji: 手稲): their Korean Wikipedia title, as the app
  // looks them up, saved with the app's learned names; then the table is drawn again
  async function lookUpNames(rows) {
    const want = new Set();
    for (const s of rows) {
      const d = parseHeadsign(s.headsign);
      if (N.hasJapanese(d.destKo)) want.add(d.dest.replace(/\s*\([^()]*\)$/, ''));
    }
    if (!named && stName) want.add(stName.replace(/\s*\([^()]*\)$/, ''));
    const names = [...want].filter((x) => x && !(x in learned)).slice(0, 40);
    if (!names.length) return false;
    const title = (ja) => `${ja}駅`;
    const q = new URLSearchParams({ action: 'query', titles: names.map(title).join('|'), prop: 'langlinks', lllang: 'ko',
      redirects: '1', format: 'json', formatversion: '2', origin: '*' });
    const j = await (await fetch(`https://ja.wikipedia.org/w/api.php?${q}`)).json();
    const back = {};
    for (const x of j.query?.normalized || []) back[x.to] = x.from;
    for (const x of j.query?.redirects || []) back[x.to] = back[x.from] || x.from;
    let found = false;
    for (const p of j.query?.pages || []) {
      const k = p.langlinks?.[0]?.title;
      const ja = (back[p.title] || p.title).replace(/駅$/, '');
      const clean = k && k.replace(/\s*\([^)]*\)$/, '').replace(/역$/, '').trim();
      if (clean && /[가-힣]/.test(clean) && !N.hasJapanese(clean)) { learned[ja] = clean; found = true; }
    }
    if (found) {
      try {
        const cur = JSON.parse(localStorage.getItem('jrm:names:v2') || '{}');
        localStorage.setItem('jrm:names:v2', JSON.stringify({ ...cur, ...learned }));
      } catch { /* storage blocked */ }
    }
    return found;
  }

  if (!stop || (!route && !via)) { $('#table').replaceChildren(el('p', 'msg', '시간표 정보가 없습니다.')); return; }
  fetchDay($('#date').value).then((rows) => {
    render(rows);
    lookUpNames(rows).then((more) => { if (more) render(rows); }).catch((e) => console.warn('name lookup failed', e));
  }).catch((e) => {
    console.warn(e);
    $('#table').replaceChildren(el('p', 'msg', '시간표를 불러오지 못했습니다. 잠시 후 다시 열어 주세요.'));
  });
})();
