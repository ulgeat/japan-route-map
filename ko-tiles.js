'use strict';
// Web worker for the OpenFreeMap fallback map: rewrites each vector tile so labels can be shown in
// Korean. For every feature with a Japanese `name` it adds `name:jrm` = its Korean name, taking the
// Korean from, in order: the tile's own name:ko, names.js (dictionary + kana rules), the tile's
// hiragana reading (name:ja-Hira), a known ending ("…病院" → "… 병원"). Features it can't read keep
// the Japanese only. The tile is edited at the protobuf level (Mapbox Vector Tile 2.1): unchanged
// fields are copied byte for byte, features get one extra tag pair.
self.window = self;
importScripts(`names.js${self.location?.search || ''}`); // same version as this worker
const N = self.JRMNames;
let learned = {};

// ── Korean for one name ──
const ENDINGS = [
  ['駐車場', '주차장'], ['駐輪場', '자전거 주차장'], ['病院', '병원'], ['クリニック', '클리닉'], ['診療所', '진료소'],
  ['整形外科', '정형외과'], ['耳鼻咽喉科', '이비인후과'], ['眼科', '안과'], ['歯科', '치과'], ['内科', '내과'], ['皮膚科', '피부과'],
  ['公園', '공원'], ['児童遊園', '어린이 놀이터'], ['神社', '신사'], ['稲荷', '이나리'], ['寺', '사'], ['教会', '교회'],
  ['小学校', '초등학교'], ['中学校', '중학교'], ['高等学校', '고등학교'], ['高校', '고등학교'], ['大学', '대학'], ['幼稚園', '유치원'], ['保育園', '어린이집'],
  ['図書館', '도서관'], ['美術館', '미술관'], ['博物館', '박물관'], ['郵便局', '우체국'], ['交番', '파출소'], ['警察署', '경찰서'], ['消防署', '소방서'],
  ['区役所', '구청'], ['銀行', '은행'], ['商店街', '상점가'], ['通り', '도리'], ['橋', '바시'], ['駅前', '역 앞'], ['駅', '역'], ['ホテル', '호텔'],
];
const WHOLE = { 駐車場: '주차장', 駐輪場: '자전거 주차장', 公衆トイレ: '공중화장실', トイレ: '화장실', コンビニ: '편의점', 交番: '파출소' };
const isJa = (s) => N.hasJapanese(s);
const plain = (s) => { const k = N.ko(s, learned); return k && !isJa(k) ? k : null; };
function koFor(name, ko, hira) {
  if (ko && !isJa(ko)) return ko;
  if (WHOLE[name]) return WHOLE[name];
  const k = plain(name);
  if (k) return /駅$/.test(name) && !/역$/.test(k) ? `${k}역` : k;
  if (hira) { const h = N.kanaToHangul(hira); if (h && !isJa(h)) return h; }
  for (const [ja, kor] of ENDINGS) {
    if (!name.endsWith(ja) || name.length === ja.length) continue;
    const head = plain(name.slice(0, -ja.length));
    if (head) return `${head} ${kor}`;
  }
  return null;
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
  for (const f of fs) {
    if (f.field === 3) keys.push(dec.decode(buf.subarray(f.dataStart, f.dataEnd)));
    if (f.field === 4) {
      const vf = fields(buf, f.dataStart, f.dataEnd).find((x) => x.field === 1);
      values.push(vf ? dec.decode(buf.subarray(vf.dataStart, vf.dataEnd)) : null);
    }
  }
  const kName = keys.indexOf('name');
  if (kName < 0) return null;
  const kKo = keys.indexOf('name:ko'), kHira = keys.indexOf('name:ja-Hira');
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
    let name = null, ko = null, hira = null;
    for (let i = 0; i + 1 < tags.length; i += 2) {
      if (tags[i] === kName) name = values[tags[i + 1]];
      else if (tags[i] === kKo) ko = values[tags[i + 1]];
      else if (tags[i] === kHira) hira = values[tags[i + 1]];
    }
    const k = name && isJa(name) ? koFor(name.normalize('NFKC'), ko, hira) : null;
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

function rewriteTile(u8) {
  const w = new Writer();
  for (const f of fields(u8)) {
    if (f.field === 3) {
      const layer = rewriteLayer(u8, f.dataStart, f.dataEnd);
      if (layer) { w.lenField(3, layer); continue; }
    }
    w.bytes(u8.subarray(f.start, f.end));
  }
  return w.done();
}

self.onmessage = async (e) => {
  const { id, url, names } = e.data;
  if (names) { learned = names; return; }
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status}`);
    let u8 = new Uint8Array(await res.arrayBuffer());
    try { u8 = rewriteTile(u8); } catch (err) { /* keep the original tile */ }
    self.postMessage({ id, data: u8.buffer }, [u8.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err.message || err) });
  }
};
