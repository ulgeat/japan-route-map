import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../schedule.js';
import '../route-codec.js';
import '../fares.js';

const schedule = JRMSchedule({
  JST: 9 * 3600000, MIN: 60000, pad: n => String(n).padStart(2, '0'),
  resolveLeg: (_, __, start) => ({ arrMs: start + 15 * 60000 })
});

test('a trip past midnight preserves the Japanese date and stay time', () => {
  const result = schedule.computeSchedule({
    date: '2026-12-31', startTime: '23:55', startIsDeparture: true,
    stops: [{}, {stayMin:20}, {}]
  });
  assert.equal(schedule.fmtIsoJst(result.stops[2].arr), '2027-01-01T00:45:00+09:00');
  assert.equal(schedule.parseIsoJst('2026-12-31T15:45:00Z'),result.stops[2].arr);
});

test('packed routes retain geometry for alternative departure times', () => {
  const codec = JRMCodec({ TRANSIT_KEY:'tw8', TRANSIT_GEOMETRY_VERSION:10, fmtLocalIso:schedule.fmtLocalIso });
  const paths = [{coords:[[35.689,139.691],[35.602,139.685]]}];
  const cache = { 'walk|a|b': { options:[{ paths, times:[{ paths }] }] } };
  const packed = codec.packCache(cache);
  assert.equal(typeof packed['walk|a|b'].options[0].times[0].paths[0].coords,'string');
  assert.deepEqual(codec.unpackCache(packed),cache);
});

test('fare module preserves provided fares and computes JR estimates', () => {
  const fares = JRMFares({
    params:new URLSearchParams(), companyKey:()=> 'jre', getStations:()=>null,
    fmtYen:n=>n+'엔'
  });
  assert.equal(fares.fareText(fares.routeFare({fare:230})), '230엔');
  const estimated = fares.routeFare({steps:[{kind:'rail', distanceM:5000}]});
  assert.deepEqual(estimated, {yen:199, approx:true, unknown:0});
});
