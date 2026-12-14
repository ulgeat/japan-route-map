'use strict';
globalThis.JRMPicture = ({ MODE_LABEL, h, ICONS, fmtHM, fmtDuration, fmtDist, fmtYen, mapView, tagOf, rideMin, routeFare, fareText, koOf, jk, computeSchedule, pinGroups, railArrows, MapLibreView, lineSymbol, lineIcon, operatorLogoKey, busRouteKo }) => {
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
  return { dayPicture };
};
