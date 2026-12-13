'use strict';
// Web worker for the OpenFreeMap fallback map: rewrites each vector tile so labels can be shown in
// Korean. For every feature with a Japanese `name` it adds `name:jrm` = its Korean name, taking the
// Korean from, in order: the tile's own name:ko, names.js (dictionary + kana rules), the tile's
// hiragana reading (name:ja-Hira), a known ending ("…病院" → "… 병원"), the romanised reading
// (name:ja_rm, name:latin: "Kotobuki 4-chome" → 고토부키 4초메), names the page translated later.
// Names it still can't read are reported to the page ({ missing }) so it can have them translated. The tile is edited at the protobuf level (Mapbox Vector Tile 2.1): unchanged
// fields are copied byte for byte, features get one extra tag pair.
self.window = self;
importScripts(`names.js${self.location?.search || ''}`); // same version as this worker
const N = self.JRMNames;
let learned = {};

// ── Korean for one name ──
// Generic words at the end are translated, the name before them is read:
// "吉原公園" → 요시와라 공원, "東武浅草駅前" → 도부아사쿠사역 앞, "浅草六丁目" → 아사쿠사 6초메.
// [suffix, its kana (to cut from the hiragana reading), Korean, joiner]
const SUFFIXES = [
  ['児童遊園', 'じどうゆうえん', '어린이 놀이터', ' '], ['駐車場', 'ちゅうしゃじょう', '주차장', ' '], ['駐輪場', 'ちゅうりんじょう', '자전거 주차장', ' '],
  ['公園', 'こうえん', '공원', ' '], ['庭園', 'ていえん', '정원', ' '], ['広場', 'ひろば', '광장', ' '], ['緑地', 'りょくち', '녹지', ' '],
  ['駅前', 'えきまえ', '역 앞', ''], ['駅', 'えき', '역', ''], ['停留場', 'ていりゅうじょう', '정류장', ' '], ['交差点', 'こうさてん', '교차로', ' '],
  ['神社', 'じんじゃ', '신사', ' '], ['教会', 'きょうかい', '교회', ' '],
  ['病院', 'びょういん', '병원', ' '], ['診療所', 'しんりょうじょ', '진료소', ' '], ['医院', 'いいん', '의원', ' '],
  ['小学校', 'しょうがっこう', '초등학교', ' '], ['中学校', 'ちゅうがっこう', '중학교', ' '], ['高等学校', 'こうとうがっこう', '고등학교', ' '],
  ['高校', 'こうこう', '고등학교', ' '], ['大学', 'だいがく', '대학교', ' '], ['幼稚園', 'ようちえん', '유치원', ' '], ['保育園', 'ほいくえん', '어린이집', ' '],
  ['図書館', 'としょかん', '도서관', ' '], ['美術館', 'びじゅつかん', '미술관', ' '], ['博物館', 'はくぶつかん', '박물관', ' '], ['会館', 'かいかん', '회관', ' '],
  ['郵便局', 'ゆうびんきょく', '우체국', ' '], ['交番', 'こうばん', '파출소', ' '], ['警察署', 'けいさつしょ', '경찰서', ' '], ['消防署', 'しょうぼうしょ', '소방서', ' '],
  ['区役所', 'くやくしょ', '구청', ' '], ['銀行', 'ぎんこう', '은행', ' '], ['商店街', 'しょうてんがい', '상점가', ' '],
  ['通り', 'どおり', '도리', ''], ['川', 'がわ', '강', ''], ['運河', 'うんが', '운하', ' '], ['池', 'いけ', '연못', ' '],
  ['入口', 'いりぐち', '입구', ' '], ['出口', 'でぐち', '출구', ' '], ['ホテル', 'ほてる', '호텔', ' '], ['ビル', 'びる', '빌딩', ' '],
];
const KANJI_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function kanjiNumber(s) {
  if (/^\d+$/.test(s)) return Number(s);
  let n = 0, cur = 0;
  for (const c of s) {
    if (c === '十') { n += (cur || 1) * 10; cur = 0; } else if (KANJI_NUM[c]) cur = KANJI_NUM[c]; else return null;
  }
  return n + cur;
}
const toHira = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
// Korean for the name part (no generic word left): its own Korean / names.js / the reading
function headKo(head, hiraHead) {
  const k = plain(head);
  if (k) return k;
  if (hiraHead) { const h = N.kanaToHangul(hiraHead); if (h && !isJa(h)) return h; }
  return null;
}
function structured(name, hira) {
  // subway exits: "三ノ輪駅 1番出入口" → 1번 출구, "A4出口" → A4 출구
  const ex = /([A-Za-z]?\d+[a-z]?)\s*番?\s*(出入口|出口|口)$/.exec(name);
  if (ex && /(出入口|出口|番口)$/.test(name)) return `${ex[1]}${/^[A-Za-z]/.test(ex[1]) ? '' : '번'} 출구`;
  // 浅草六丁目 → 아사쿠사 6초메 (the reading has the number in kana, so the head is read from names.js)
  const m = /^(.+?)([一二三四五六七八九十]+|\d+)丁目$/.exec(name);
  if (m) {
    const n = kanjiNumber(m[2]);
    const head = headKo(m[1], null);
    if (head && n) return `${head} ${n}초메`;
  }
  const hr = hira ? toHira(hira) : null;
  for (const [ja, kana, kor, join] of SUFFIXES) {
    if (!name.endsWith(ja) || name.length === ja.length) continue;
    const head = name.slice(0, -ja.length);
    const hiraHead = hr && hr.endsWith(kana) ? hr.slice(0, -kana.length) : (hr && ja === '川' && hr.endsWith('かわ') ? hr.slice(0, -2) : null);
    const k = headKo(head, hiraHead);
    if (k) return `${k}${join}${kor}`;
  }
  return null;
}

const ENDINGS = [
  ['駐車場', '주차장'], ['駐輪場', '자전거 주차장'], ['病院', '병원'], ['クリニック', '클리닉'], ['診療所', '진료소'],
  ['整形外科', '정형외과'], ['耳鼻咽喉科', '이비인후과'], ['眼科', '안과'], ['歯科', '치과'], ['内科', '내과'], ['皮膚科', '피부과'],
  ['公園', '공원'], ['児童遊園', '어린이 놀이터'], ['神社', '신사'], ['稲荷', '이나리'], ['寺', '사'], ['教会', '교회'],
  ['小学校', '초등학교'], ['中学校', '중학교'], ['高等学校', '고등학교'], ['高校', '고등학교'], ['大学', '대학'], ['幼稚園', '유치원'], ['保育園', '어린이집'],
  ['図書館', '도서관'], ['美術館', '미술관'], ['博物館', '박물관'], ['郵便局', '우체국'], ['交番', '파출소'], ['警察署', '경찰서'], ['消防署', '소방서'],
  ['区役所', '구청'], ['銀行', '은행'], ['商店街', '상점가'], ['通り', '도리'], ['橋', '바시'], ['駅前', '역 앞'], ['駅', '역'], ['ホテル', '호텔'],
];
const WHOLE = { 駐車場: '주차장', 駐輪場: '자전거 주차장', 公衆トイレ: '공중화장실', トイレ: '화장실', コンビニ: '편의점', 交番: '파출소' };
// Romanised reading → Korean, word by word: "Minami-3-jo-Higashi 3-chome" → 미나미 3조 히가시 3초메,
// "Ueno Park" → 우에노 공원. Anything that isn't Hepburn (an English description such as "Main hall
// of the Imperial Domicile") fails as a whole, so no half-read label is made.
// several-word generic names first ("Elementary School" → 초등학교)
const EN_PHRASES = [[/junior high school/gi, '중학교'], [/elementary school/gi, '초등학교'], [/high school/gi, '고등학교'],
  [/memorial hospital/gi, '기념병원'], [/general hospital/gi, '종합병원'], [/post office/gi, '우체국'], [/police box/gi, '파출소'],
  [/city hall/gi, '시청'], [/ward office/gi, '구청'], [/bus terminal/gi, '버스 터미널'], [/bus stop/gi, '버스 정류장']];
const EN_WORDS = { kindergarten: '유치원', nursery: '어린이집', school: '학교', university: '대학교', college: '대학', clinic: '의원', library: '도서관',
  museum: '박물관', station: '역', park: '공원', garden: '정원', gardens: '정원', shrine: '신사', temple: '절', bridge: '다리',
  river: '강', pond: '연못', hospital: '병원', exit: '출구', entrance: '입구', gate: '문', line: '선', tower: '타워' };
function latinKo(latin) {
  const t = String(latin || '').normalize('NFC').trim();
  if (!t || /[^A-Za-z0-9À-ɏ\s\-'.]/.test(t)) return null;
  const out = [];
  let x = t;
  for (const [re, ko] of EN_PHRASES) x = x.replace(re, ` ${ko} `);
  const words = x.trim().split(/\s+/);
  for (let w = 0; w < words.length; w++) {
    const word = words[w], lower = word.toLowerCase().replace(/\.$/, '');
    if (/^[가-힣]+$/.test(word)) { if (!out.length) return null; out.push(word); continue; }
    if (EN_WORDS[lower] != null) {
      const prev = out.at(-1) || '';
      // "Sensō-ji Temple", "Meiji Jingū Shrine": the reading already says temple / shrine
      if ((lower === 'temple' && /(지|데라|인)$/.test(prev)) || (lower === 'shrine' && /(진자|구|진구|샤)$/.test(prev))) continue;
      if (!out.length) return null; // "Station Hotel …": English, not a reading
      out.push(EN_WORDS[lower]);
      continue;
    }
    const parts = word.split('-').filter(Boolean);
    let piece = '';
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i], pl = p.toLowerCase();
      if (/^\d+$/.test(p)) { piece += `${piece ? ' ' : ''}${p}`; continue; }
      if (/^ch[oō]me$/.test(pl) && /\d$/.test(piece)) { piece += '초메'; continue; }
      if (/^j[oō]$/.test(pl) && /\d$/.test(piece)) { piece += '조'; continue; }
      if (/^(ji|dera|in|gu|jing[uū]|jinja)$/.test(pl) && piece && !/\d$/.test(piece)) { const k = N.romajiKo(pl); if (!k) return null; piece += k; continue; }
      const k = N.romajiKo(p);
      if (!k) return null;
      piece += `${piece ? ' ' : ''}${k}`;
    }
    if (piece) out.push(piece);
  }
  const ko = out.join(' ').replace(/\s+/g, ' ').trim();
  return ko && /[가-힣]/.test(ko) ? ko : null;
}
const isJa = (s) => N.hasJapanese(s);
const plain = (s) => { const k = N.ko(s, learned); return k && !isJa(k) ? k : null; };
function koFor(name, ko, hira, latin) {
  if (ko && !isJa(ko)) return N.fixKo(name, ko);
  if (learned[name]) return N.fixKo(name, learned[name]);
  if (WHOLE[name]) return WHOLE[name];
  const st = structured(name, hira);
  if (st) return st;
  const k = plain(name);
  if (k) return /駅$/.test(name) && !/역$/.test(k) ? `${k}역` : k;
  if (hira) { const h = N.kanaToHangul(hira); if (h && !isJa(h)) return h; }
  for (const [ja, kor] of ENDINGS) {
    if (!name.endsWith(ja) || name.length === ja.length) continue;
    const head = plain(name.slice(0, -ja.length));
    if (head) return `${head} ${kor}`;
  }
  // the romanised reading, for a name whose Japanese is all kanji (except katakana loanwords, where
  // the "romanisation" is usually the English word)
  if (latin && !/[ァ-ヺー]{2,}/.test(name)) { const l = latinKo(latin); if (l) return /駅$/.test(name) && !/역$/.test(l) ? `${l}역` : l; }
  return null;
}
// Deduplicate per tile. The page only requests translations for visible tiles.
const reported = new Set();
let missing = [];
// and those of each tile (url → Set, recent tiles): when the page sends names for some, only the tiles
// holding them are rewritten again, and the page is told which (a translation batch used to redraw
// every tile in view)
const unread = new Map(), UNREAD_MAX = 400;
let tileUnread = null; // the set being filled while a tile is rewritten
const REPORT_LAYERS = /^(poi|place|park|water_name|transportation_name|aerodrome_label|mountain_peak)$/;
// Only these get Korean (user's choice, v134): towns and districts, big roads, water, airports. Shops,
// restaurants and other POIs keep their Japanese names: rewriting every label about doubled the time a
// new area took to draw. (Stations are drawn from the app's own station data, not from these tiles.)
const KO_LAYERS = /^(place|transportation_name|water_name|waterway|aerodrome_label)$/;
const BIG_ROADS = /^(motorway|trunk|primary|secondary)$/;
// the layer's name without decoding the rest of it (field 1 of a Layer message)
function layerNameOf(buf, from, to) {
  const f = fields(buf, from, to).find((x) => x.field === 1);
  return f ? dec.decode(buf.subarray(f.dataStart, f.dataEnd)) : '';
}

// ── protobuf ──
function readVarint(buf, pos) {
  let val = 0, shift = 0, b;
  do { b = buf[pos.i++]; val += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80);
  return val;
}
// fields of a message: [{ field, wire, start, end, val? }] (start/end = whole field incl. tag)
function fields(buf, from = 0, to = buf.length) {
  const out = [], pos = { i: from };
  while (pos.i < to) {
    const start = pos.i, tag = readVarint(buf, pos), field = Math.floor(tag / 8), wire = tag & 7;
    let val = null, dataStart = null, dataEnd = null;
    if (wire === 0) val = readVarint(buf, pos);
    else if (wire === 1) pos.i += 8;
    else if (wire === 5) pos.i += 4;
    else if (wire === 2) { const len = readVarint(buf, pos); dataStart = pos.i; pos.i += len; dataEnd = pos.i; }
    else throw new Error(`wire ${wire}`);
    out.push({ field, wire, start, end: pos.i, val, dataStart, dataEnd });
  }
  return out;
}
class Writer {
  constructor() { this.parts = []; this.len = 0; }
  bytes(u8) { this.parts.push(u8); this.len += u8.length; }
  varint(v) { const a = []; while (v >= 0x80) { a.push((v % 128) | 0x80); v = Math.floor(v / 128); } a.push(v); this.bytes(Uint8Array.from(a)); }
  lenField(field, u8) { this.varint(field * 8 + 2); this.varint(u8.length); this.bytes(u8); }
  done() { const out = new Uint8Array(this.len); let o = 0; for (const p of this.parts) { out.set(p, o); o += p.length; } return out; }
}
const dec = new TextDecoder(), enc = new TextEncoder();

function rewriteLayer(buf, from, to) {
  const fs = fields(buf, from, to);
  const keys = [], values = [];
  let layerName = '';
  for (const f of fs) {
    if (f.field === 1) layerName = dec.decode(buf.subarray(f.dataStart, f.dataEnd));
    if (f.field === 3) keys.push(dec.decode(buf.subarray(f.dataStart, f.dataEnd)));
    if (f.field === 4) {
      const vf = fields(buf, f.dataStart, f.dataEnd).find((x) => x.field === 1);
      values.push(vf ? dec.decode(buf.subarray(vf.dataStart, vf.dataEnd)) : null);
    }
  }
  const kName = keys.indexOf('name');
  if (kName < 0) return null;
  const kKo = keys.indexOf('name:ko'), kHira = keys.indexOf('name:ja-Hira');
  const kRm = keys.indexOf('name:ja_rm'), kLatin = keys.indexOf('name:latin'), kClass = keys.indexOf('class');
  const kNew = keys.length; // index of the key we add
  const newValues = [], newValueIdx = new Map();
  const w = new Writer();
  let changed = false;
  for (const f of fs) {
    if (f.field !== 2) { w.bytes(buf.subarray(f.start, f.end)); continue; }
    const ff = fields(buf, f.dataStart, f.dataEnd);
    const tf = ff.find((x) => x.field === 2);
    const tags = [];
    if (tf) { const p = { i: tf.dataStart }; while (p.i < tf.dataEnd) tags.push(readVarint(buf, p)); }
    let name = null, ko = null, hira = null, rm = null, latin = null, cls = '';
    for (let i = 0; i + 1 < tags.length; i += 2) {
      if (tags[i] === kName) name = values[tags[i + 1]];
      else if (tags[i] === kKo) ko = values[tags[i + 1]];
      else if (tags[i] === kHira) hira = values[tags[i + 1]];
      else if (tags[i] === kRm) rm = values[tags[i + 1]];
      else if (tags[i] === kLatin) latin = values[tags[i + 1]];
      else if (tags[i] === kClass) cls = values[tags[i + 1]] || '';
    }
    // small roads keep their Japanese names
    if (layerName === 'transportation_name' && !BIG_ROADS.test(cls)) { w.bytes(buf.subarray(f.start, f.end)); continue; }
    const ja = name && isJa(name) ? name.normalize('NFKC') : null;
    const k = ja ? koFor(ja, ko, hira, rm || latin) : null;
    if (ja && !k) tileUnread?.add(ja);
    if (ja && !k && layerName && REPORT_LAYERS.test(layerName) && !reported.has(ja) && ja.length <= 40) {
      reported.add(ja);
      missing.push({ ja, kind: `${layerName}${cls ? `:${cls}` : ''}` });
    }
    if (!k || k === name) { w.bytes(buf.subarray(f.start, f.end)); continue; }
    const label = k;
    if (!newValueIdx.has(label)) { newValueIdx.set(label, values.length + newValues.length); newValues.push(label); }
    const tw = new Writer();
    for (const t of tags) tw.varint(t);
    tw.varint(kNew); tw.varint(newValueIdx.get(label));
    const fw = new Writer();
    for (const x of ff) { if (x.field === 2) continue; fw.bytes(buf.subarray(x.start, x.end)); }
    fw.lenField(2, tw.done());
    w.lenField(2, fw.done());
    changed = true;
  }
  if (!changed) return null;
  w.lenField(3, enc.encode('name:jrm'));
  for (const v of newValues) { const vw = new Writer(); vw.lenField(1, enc.encode(v)); w.lenField(4, vw.done()); }
  return w.done();
}

// The Japanese letters of a z14 tile's labels (its places, shops, roads), for the page to draw ahead
// while the map is idle (each new letter is drawn on the page's main thread the first time a label
// needs it: a burst of them as the shop labels come in, zooming in). Read from the layers' value
// tables, without decoding a feature; each letter sent once.
const LETTER_LAYERS = /^(poi|place|transportation_name|water_name|aerodrome_label)$/;
const lettersSent = new Set();
let collectLetters = true;
let letters = '';
function lettersOf(buf, from, to) {
  for (const f of fields(buf, from, to)) {
    if (f.field !== 4) continue;
    const vf = fields(buf, f.dataStart, f.dataEnd).find((x) => x.field === 1);
    if (!vf) continue;
    for (const ch of dec.decode(buf.subarray(vf.dataStart, vf.dataEnd))) {
      if (ch.charCodeAt(0) < 0x2e80 || lettersSent.has(ch)) continue;
      lettersSent.add(ch); letters += ch;
    }
  }
}
function rewriteTile(u8, z) {
  const w = new Writer();
  for (const f of fields(u8)) {
    const ln = f.field === 3 ? layerNameOf(u8, f.dataStart, f.dataEnd) : '';
    if (collectLetters && z >= 14 && LETTER_LAYERS.test(ln)) lettersOf(u8, f.dataStart, f.dataEnd);
    if (f.field === 3 && KO_LAYERS.test(ln)) {
      const layer = rewriteLayer(u8, f.dataStart, f.dataEnd);
      if (layer) { w.lenField(3, layer); continue; }
    }
    w.bytes(u8.subarray(f.start, f.end));
  }
  return w.done();
}

// Caches, newest last (Map order): the tiles as fetched (a redraw after new names, a tile asked again,
// a tile fetched ahead of the map do not go to the network) and the tiles as rewritten (cleared when
// names arrive, since a rewrite may then come out different).
const RAW_MAX = 120, DONE_MAX = 80; // dense city tiles are 100–300 KB: a few tens of MB at most
const raw = new Map(), done = new Map(), inflight = new Map();
const keep = (m, k, v, max) => { m.delete(k); m.set(k, v); if (m.size > max) m.delete(m.keys().next().value); };
function fetchRaw(url) {
  if (raw.has(url)) { const v = raw.get(url); keep(raw, url, v, RAW_MAX); return Promise.resolve(v); }
  if (inflight.has(url)) return inflight.get(url);
  const job = fetch(url).then((res) => {
    if (!res.ok) throw new Error(`${res.status}`);
    return res.arrayBuffer();
  }).then((b) => { const u8 = new Uint8Array(b); keep(raw, url, u8, RAW_MAX); return u8; })
    .finally(() => inflight.delete(url));
  inflight.set(url, job);
  return job;
}

self.onmessage = async (e) => {
  if (typeof e.data.collectLetters === 'boolean') { collectLetters = e.data.collectLetters; return; }
  const { id, url, names, prefetch } = e.data;
  if (names) {
    const fresh = Object.keys(names).filter((k) => learned[k] !== names[k]);
    learned = { ...learned, ...names };
    const stale = [];
    for (const [u, set] of unread) {
      if (!fresh.some((k) => set.has(k))) continue;
      stale.push(u); done.delete(u);
      for (const k of fresh) set.delete(k);
    }
    if (stale.length) self.postMessage({ refresh: stale });
    return;
  }
  if (prefetch) { for (const u of prefetch) fetchRaw(u).catch(() => {}); return; } // tiles ahead of the map
  try {
    let out = done.get(url);
    if (!out) {
      const u8 = await fetchRaw(url);
      tileUnread = new Set();
      const z = Number(/\/(\d+)\/\d+\/\d+\.pbf/.exec(url)?.[1]);
      try { out = rewriteTile(u8, z); } catch (err) { out = u8; /* keep the original tile */ }
      keep(unread, url, tileUnread, UNREAD_MAX);
      tileUnread = null;
      keep(done, url, out, DONE_MAX);
    }
    const copy = out.slice(); // the cached bytes stay; a copy is handed over
    self.postMessage({ id, data: copy.buffer }, [copy.buffer]);
    if (missing.length) { self.postMessage({ missing, url }); missing = []; reported.clear(); }
    if (letters) { self.postMessage({ letters }); letters = ''; }
  } catch (err) {
    self.postMessage({ id, error: String(err.message || err) });
  }
};
