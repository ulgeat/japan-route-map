import TinySDF from './tiny-sdf-2.1.0.mjs';

const fonts = new Map();
// Fixed slots bound disk use. A collision is a cache miss, never a font substitution.
const database = new Promise((resolve) => {
  const open = indexedDB.open('jrm-map-glyphs-v1', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('glyphs');
  open.onsuccess = () => resolve(open.result);
  open.onerror = open.onblocked = () => resolve(null);
}).catch(() => null);

async function readBatch(slots) {
  const db = await database;
  if (!db) return [];
  const tx = db.transaction('glyphs');
  const requests = slots.map((slot) => tx.objectStore('glyphs').get(slot));
  return new Promise((resolve) => {
    tx.oncomplete = () => resolve(requests.map((r) => r.result));
    tx.onabort = () => resolve([]);
  });
}

self.onmessage = async ({ data: { id, stack, options, codes } }) => {
  try {
    let sdf = fonts.get(stack);
    if (!sdf) {
      sdf = new TinySDF(options);
      sdf.ctx.font = options.font;
      fonts.set(stack, sdf);
    }
    const key = JSON.stringify([stack, options, navigator.language, navigator.userAgent]);
    let hash = 0;
    for (const ch of key) hash = Math.imul(hash, 31) + ch.charCodeAt(0);
    const slots = codes.map((code) => (hash + code) & 8191);
    let timer;
    const hits = await Promise.race([
      readBatch(slots).catch(() => []),
      new Promise((resolve) => { timer = setTimeout(() => resolve([]), 80); }),
    ]);
    clearTimeout(timer);
    const fresh = [];
    const glyphs = codes.map((code, i) => {
      const hit = hits[i];
      if (hit?.key === key && hit.code === code) return [code, hit.glyph];
      fresh.push(i);
      return [code, sdf.draw(String.fromCodePoint(code))];
    });
    // IndexedDB clones the pixels synchronously before postMessage transfers them.
    if (fresh.length && hits.length) {
      try {
        const store = (await database).transaction('glyphs', 'readwrite').objectStore('glyphs');
        for (const i of fresh) store.put({ key, code: codes[i], glyph: glyphs[i][1] }, slots[i]);
      } catch { /* storage unavailable, the map still has its in-memory cache */ }
    }
    self.postMessage({ id, glyphs }, glyphs.map(([, glyph]) => glyph.data.buffer));
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
