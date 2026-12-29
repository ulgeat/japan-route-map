import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/navitime-proxy.js';

const URL_ = 'https://w/exits?start=35.71,139.79&goal=35.68,139.76&start_time=2027-01-01T09:00:00';
const ask = (env, url = URL_) => worker.fetch(new Request(url, { headers: { Origin: 'http://localhost:8000' } }), env);
function setup(left, status = 200) {
  const db = new Map(), calls = [];
  const SHARES = { get: async (k, type) => { const v = db.get(k) ?? null; return v && type === 'json' ? JSON.parse(v) : v; }, put: async (k, v) => { db.set(k, v); } };
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response(status === 200 ? '{"items":[]}' : 'no', { status, headers: {
      'x-ratelimit-requests-limit': '500', 'x-ratelimit-requests-remaining': String(left), 'x-ratelimit-requests-reset': '1000' } });
  };
  return { db, calls, env: { RAPIDAPI_KEY: 'k', SHARES } };
}

test('exits: one upstream call per pair, whatever the time', async () => {
  const { env, calls } = setup(400);
  assert.equal((await ask(env)).status, 200);
  const again = await ask(env, URL_.replace('T09', 'T18'));
  assert.deepEqual(await again.json(), { items: [] });
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].includes('shape'));
});

test('exits: the last calls of the month are held back until the reset', async () => {
  const { env, db, calls } = setup(99);
  await ask(env);
  const other = URL_.replace('35.71', '35.72');
  assert.equal((await ask(env, other)).status, 429);
  assert.equal(calls.length, 1);
  db.set('ex-quota', JSON.stringify({ left: 0, resetAt: Date.now() - 1 }));
  assert.equal((await ask(env, other)).status, 200);
});

test('exits: failures are not kept, bad places never reach NAVITIME', async () => {
  const { env, db, calls } = setup(400, 500);
  assert.equal((await ask(env)).status, 500);
  assert.ok(![...db.keys()].some((k) => k.startsWith('ex:')));
  assert.equal((await ask(env, URL_.replace('35.71', '95.71'))).status, 400);
  assert.equal(calls.length, 1);
});

test('app: exits take one call, and fall back when the relay has no /exits', async () => {
  const src = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('  async function fetchNavGates('), src.indexOf('  function ensureNavExits('));
  const run = async (relay, naviGet) => {
    const calls = [];
    const f = new Function('naviViaRelay', 'naviGet', 'fmtLocalIso', 'NAVI_CANDIDATES', 'navGates', 'normalizeNavitime', `${body};return fetchNavGates;`)(
      () => relay, async (path) => { calls.push(path); return naviGet(path); }, () => 't', 10, (o) => o, (item) => item);
    return { calls, result: await f({}, {}, 0).catch((e) => e) };
  };
  const ok = () => ({ items: [1] });
  assert.deepEqual(await run(true, ok), { calls: ['/exits'], result: [1] });
  assert.deepEqual(await run(false, ok), { calls: ['/route_transit'], result: [1] });
  const old = await run(true, (p) => { if (p === '/exits') throw new Error('NAVITIME 404: not found'); return ok(); });
  assert.deepEqual(old, { calls: ['/exits', '/route_transit'], result: [1] });
  const held = await run(true, () => { throw new Error('NAVITIME 429: held'); });
  assert.deepEqual(held.calls, ['/exits']);
});
