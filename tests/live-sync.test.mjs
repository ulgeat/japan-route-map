import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../live-sync.js';
import { LiveRoom } from '../worker/navitime-proxy.js';

const original = [{ id: 'day', stops: [{ id: 'a', stayMin: 30 }, { id: 'b', stayMin: 30 }] }];
const change = (index, minutes = 60) => {
  const days = structuredClone(original);
  days[0].stops[index].stayMin = minutes;
  return days;
};
const unexpected = () => assert.fail('independent changes must not conflict');
const client = () => JRMSync.create(structuredClone(original), 1, unexpected);

async function setup() {
  const db = new Map();
  const sockets = [[], []].map(inbox => ({ inbox, send: raw => inbox.push(JSON.parse(raw)) }));
  const storage = {
    transaction: callback => callback(storage),
    get: async key => Array.isArray(key) ? new Map(key.map(k => [k, db.get(k)])) : db.get(key),
    put: async values => Object.entries(values).forEach(([k,v]) => db.set(k, v)),
    delete: async keys => keys.forEach(k => db.delete(k)),
  };
  const room = new LiveRoom({ storage, getWebSockets: () => sockets, blockConcurrencyWhile: fn => fn() });
  await room.putDays(original, ['day'], null);
  return { room, sockets, send: (i, m) => room.webSocketMessage(sockets[i], JSON.stringify(m)) };
}

test('simultaneous edits on distinct stops survive stale revision and retry', async () => {
  const { room, sockets: [a, b], send } = await setup();
  const left = client(), right = client();
  const first = left.next(change(0)), second = right.next(change(1));
  await send(0, first);
  await send(1, second);
  left.receive(a.inbox.shift(), change(0));
  let mine = change(1);
  for (const m of b.inbox.splice(0)) mine = right.receive(m, mine);
  assert.equal(right.rev, 2);
  await send(1, right.next(mine));
  right.receive(b.inbox.shift(), mine);
  const final = left.receive(a.inbox.shift(), change(0));
  assert.deepEqual(final[0].stops.map(s => s.stayMin), [60,60]);
  assert.deepEqual((await room.snapshot(false)).days, final);
  assert.equal(right.next(mine), null);
});

test('typing after send remains dirty after acknowledgement', () => {
  const c = client();
  c.next(change(0));
  const newer = change(0, 75);
  assert.equal(c.next(newer), null);
  c.receive({t:'ack', rev:2}, newer);
  assert.equal(c.next(newer).days[0].stops[0].stayMin, 75);
});

test('offline changes merge with new fields and inserted stops after reload', () => {
  const remote = structuredClone(original);
  remote[0].stops[0].note = 'train';
  remote[0].stops.splice(1,0,{id:'new'});
  const c = client();
  const result = c.receive({ t:'state', days:remote, rev:3 }, change(0));
  assert.deepEqual(result[0].stops.map(s=>s.id), ['a','new','b']);
  assert.deepEqual(result[0].stops[0], { id:'a', stayMin:60, note:'train' });
  assert.equal(c.next(result).rev,3);
});

test('user decides same-field conflict and delete vs edit', () => {
  const local = change(1), remote = change(1, 90);
  for (const keep of [true,false]) {
    assert.deepEqual(JRMSync.merge(original,local,remote,()=>keep),keep ? local : remote);
    const removed = structuredClone(original);
    removed[0].stops.pop();
    assert.deepEqual(JRMSync.merge(original,removed,remote,()=>keep),keep ? removed : remote);
  }
});

test('invalid edits never partially commit', async () => {
  const {room, sockets:[a], send} = await setup();
  for (const order of [[], ['unknown'], ['day','day']]) {
    await send(0, {t:'edit', rev:1, days:[], order});
    assert.equal(a.inbox.shift().t,'error');
  }
  await send(0,{t:'edit',rev:1,days:[{...original[0], title:'일'.repeat(50000)}],order:['day']});
  assert.equal(a.inbox.shift().t,'error');
  assert.deepEqual(await room.snapshot(false), {rev:1,days:original});
});
