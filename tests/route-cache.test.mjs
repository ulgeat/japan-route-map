import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../schedule.js';
import '../route-codec.js';

const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const TRANSIT_KEY = /const TRANSIT_KEY = '(\w+)'/.exec(src)[1];
const { jstMs, fmtLocalIso } = JRMSchedule({ JST: 9 * 3600e3, MIN: 60e3, pad: (n) => String(n).padStart(2, '0'), resolveLeg: () => ({}) });
const { cacheKey, packCache, unpackCache } = JRMCodec({ TRANSIT_KEY, TRANSIT_GEOMETRY_VERSION: 10, fmtLocalIso });
const body = src.slice(src.indexOf('  const TIMES_PER_PAIR'), src.indexOf('  // ── fixtures (mock mode)'));
const a = { lat: 35.1, lng: 139.1 }, b = { lat: 35.2, lng: 139.2 };
const keyAt = (date, time) => cacheKey('transit', a, b, jstMs(date, time));

function setup(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-01T00:00:00Z') });
  const cache = {};
  const cachePut = new Function('cache', 'live', 'liveChanged', 'persistCache', 'TRANSIT_KEY', `${body};return cachePut;`)(cache, null, () => {}, () => {}, TRANSIT_KEY);
  return { cache, put: (key) => { t.mock.timers.tick(1000); cachePut(key, { options: [] }); } };
}

test('the same ride on every day of a trip keeps each day, also after a reload', (t) => {
  const { cache, put } = setup(t);
  const keys = Array.from({ length: 10 }, (_, i) => keyAt(`2027-01-${String(i + 1).padStart(2, '0')}`, '09:00'));
  keys.forEach(put);
  assert.deepEqual(Object.keys(cache), keys);
  assert.deepEqual(Object.keys(unpackCache(JSON.parse(JSON.stringify(packCache(cache))))), keys);
});

test('departures tried on one day are still limited to the latest four', (t) => {
  const { cache, put } = setup(t);
  const other = keyAt('2027-01-02', '09:00');
  put(other);
  const keys = ['09:00', '09:10', '09:20', '09:30', '09:40', '09:50'].map((time) => keyAt('2027-01-01', time));
  keys.forEach(put);
  assert.deepEqual(Object.keys(cache), [other, ...keys.slice(-4)]);
});
