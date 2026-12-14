'use strict';
globalThis.JRMFares = ({ params, fmtYen, haversine, companyKey, jrNear, getStations }) => {
  // ── fares where the timetable feed has none (Transitous): estimated from each operator's distance table ──
  // [up to km, IC fare in yen]…, distance = the ride's track length (its line on the map). JR rides one after
  // another make one fare (JR's through fare); each other operator charges its own; Tokyo Metro and Toei in
  // a row are 70 yen less (their transfer discount). Operators with no table here count as unknown.
  // JR West 幹線 (also used for JR Central / Kyushu / Hokkaido / Shikoku) and its Osaka 電車特定区間, from
  // jr-group.jp/nishinihon-fare (2026-12); JR East from 2026-03-14 (its tables to 40 km; beyond, JR West's
  // scaled by their 40 km ratio 715/680: Tokyo–Totsuka 41 km comes out 810 for the real 803).
  const JRW_FARES = [[3,150],[6,190],[10,200],[15,240],[20,330],[25,420],[30,510],[35,590],[40,680],[45,770],[50,860],[60,990],[70,1170],[80,1340],[90,1520],[100,1690],[120,1980],[140,2310],[160,2640],[180,3080],[200,3410],[220,3740],[240,4070],[260,4510],[280,4840],[300,5170],[320,5500],[340,5720],[360,6050],[380,6380],[400,6600],[420,6930],[440,7150],[460,7480],[480,7700],[500,8030],[520,8360],[540,8580],[560,8910],[580,9130],[600,9460],[640,9790],[680,10010],[720,10340],[760,10670],[800,11000],[840,11330],[880,11550],[920,11880],[960,12210],[1000,12540],[1040,12870],[1080,13200],[1120,13420],[1160,13750],[1200,14080],[1240,14410],[1280,14740],[1320,15070],[1360,15290],[1400,15620],[1440,15950],[1480,16280],[1520,16610],[1560,16830],[1600,17160],[1640,17490],[1680,17820],[1720,18150],[1760,18480],[1800,18700],[1840,19030],[1880,19360],[1920,19690],[1960,20020],[2000,20240],[2040,20570],[2080,20900],[2120,21230],[2160,21560],[2200,21890],[2240,22110],[2280,22440],[2320,22770],[2360,23100],[2400,23430],[2440,23650],[2480,23980],[2520,24310],[2560,24640],[2600,24970],[2640,25300],[2680,25520],[2720,25850],[2760,26180],[2800,26510],[2840,26840],[2880,27060],[2920,27390],[2960,27720],[3000,28050],[3040,28380],[3080,28710],[3120,28930],[3160,29260],[3200,29590],[3240,29920],[3280,30250],[3320,30580],[3360,30800],[3400,31130]];
  const JRW_OSAKA_FARES = [[3,150],[6,180],[10,200],[15,240],[20,320],[25,410],[30,490],[35,580],[40,660],[45,750],[50,840],[60,960],[70,1120],[80,1300],[90,1460],[100,1640],[120,1880],[140,2210],[160,2540],[180,2870],[200,3200],[220,3640],[240,3970],[260,4300],[280,4630],[300,4960],[320,5290],[340,5510],[360,5840],[380,6060],[400,6390]];
  const JRE_FARES = [[3,155],[6,199],[10,209],[15,253],[20,341],[25,440],[30,528],[35,616],[40,715]];
  const FARE_TABLES = {
    metro: [[6,178],[11,209],[19,252],[27,293],[40,324]], // Tokyo Metro
    toei: [[4,178],[9,220],[15,272],[21,325],[27,377],[46,430]], // Toei subway
    osaka: [[3,190],[7,240],[13,290],[19,340],[9999,390]], // Osaka Metro
    // the rest from each operator's Japanese Wikipedia fare table (IC where it has one), 2026-12-09
    keio: [[4,140],[6,160],[9,188],[12,209],[15,230],[19,273],[24,314],[30,356],[37,388],[44,409],[52,430]],
    odakyu: [[6,167],[9,199],[13,230],[17,261],[21,293],[25,324],[29,356],[33,387],[37,429],[41,472],[46,513],[51,555],[56,607],[61,649],[66,692],[71,743],[76,796],[81,848],[83,901]],
    tokyu: [[3,140],[7,180],[11,227],[15,250],[20,288],[25,309],[30,347],[35,381],[40,430],[45,469],[50,500],[56,531]],
    seibu: [[4,169],[8,207],[12,245],[16,284],[20,323],[24,362],[28,402],[32,442],[36,483],[40,521],[44,557],[48,592],[52,627],[56,657],[60,683],[64,709],[68,735],[72,758],[76,781],[81,800]],
    tobu: [[4,157],[7,178],[10,209],[15,261],[20,324],[25,377],[30,429],[35,481],[40,534],[45,607],[50,670],[60,743],[70,827],[80,912],[90,995],[100,1089],[120,1225],[140,1393],[178,1581]],
    keisei: [[3,146],[5,167],[10,199],[15,272],[20,335],[25,387],[30,450],[35,502],[40,555],[45,618],[50,681],[55,743],[60,796],[65,859],[70,912]],
    keikyu: [[3,150],[6,180],[10,228],[15,277],[20,313],[25,347],[30,403],[35,455],[40,510],[45,566],[50,650],[55,667],[60,710],[67,740]],
    sotetsu: [[7,188],[11,209],[15,241],[19,272],[23,293],[26,324]],
    tx: [[3,180],[5,230],[7,271],[9,320],[11,362],[13,412],[15,454],[18,513],[21,574],[24,626],[27,688],[30,741],[33,800],[36,853],[39,913],[42,966],[45,1018],[48,1070],[51,1123],[54,1175],[57,1227],[59,1280]],
    rinkai: [[3,210],[6,272],[9,335],[13,398]],
    yurikamome: [[2,189],[5,251],[8,325],[15,388]],
    monorail: [[1.5,177],[4.5,229],[7.5,317],[10.5,388],[13.5,458],[17.8,519]],
    yokohama: [[3,210],[7,242],[11,272],[15,304],[19,335],[23,367],[27,398],[31,430],[35,462],[39,492],[43,524],[45,555]],
    hankyu: [[4,170],[9,200],[14,240],[19,280],[26,290],[33,330],[42,390],[51,410],[60,480],[70,540],[76,640]],
    hanshin: [[4,160],[8,200],[13,250],[18,280],[24,300],[30,320],[34,330]],
    keihan: [[3,180],[7,240],[12,320],[17,360],[22,400],[28,420],[34,440],[40,460],[46,480],[52,490],[54,500]],
    kintetsu: [[3,180],[6,240],[10,300],[14,360],[18,430],[22,490],[26,530],[30,590],[35,680],[40,760],[45,830],[50,910],[55,1000],[60,1070],[65,1140],[70,1210],[75,1290],[80,1370],[85,1450],[90,1530],[95,1600],[100,1670],[110,1740],[120,1880],[130,2040],[140,2170],[150,2310],[160,2430],[170,2560],[180,2710],[190,2860],[200,3000],[210,3130],[220,3280],[230,3410],[240,3560],[250,3690]],
    nankai: [[3,180],[7,240],[11,290],[15,370],[19,420],[23,490],[27,540],[31,610],[35,650],[39,690],[44,740],[49,790],[54,850],[59,880],[64,930],[69,970],[74,1010],[80,1060],[86,1090],[92,1140],[98,1190],[104,1230],[110,1280],[116,1320],[122,1360],[128,1400]],
    meitetsu: [[3,180],[4,210],[7,250],[8,270],[12,330],[16,400],[20,460],[24,510],[28,570],[32,630],[36,690],[40,750],[44,830],[48,900],[52,980],[56,1050],[60,1120],[64,1190],[68,1270],[72,1320],[76,1380],[80,1430],[85,1500],[90,1550],[95,1610],[100,1670],[110,1760],[120,1860],[130,1950],[143,2050]],
    kyoto: [[3,220],[7,260],[11,290],[15,330],[9999,360]], // Kyoto subway
    nagoya: [[3,210],[7,240],[11,270],[15,310],[9999,340]], // Nagoya subway
    fukuoka: [[3,210],[7,260],[11,300],[15,340],[19,360],[9999,380]], // Fukuoka subway
    kitakyu: [[2,100],[4,130],[6,140],[8,160],[10,180]], // Kita-Osaka Kyuko
  };
  // (feeds that name an operator in English: to the ids above)
  const FARE_ALIASES = [[/keio/i, 'keio'], [/odakyu/i, 'odakyu'], [/tokyu/i, 'tokyu'], [/seibu/i, 'seibu'], [/tobu/i, 'tobu'],
    [/keisei/i, 'keisei'], [/keikyu|keihin kyuko/i, 'keikyu'], [/sotetsu|sagami railway/i, 'sotetsu'], [/tsukuba|metropolitan intercity/i, 'tx'],
    [/rinkai/i, 'rinkai'], [/yurikamome/i, 'yurikamome'], [/monorail/i, 'monorail'], [/yokohama.*(subway|municipal|transportation)/i, 'yokohama'], [/hankyu/i, 'hankyu'],
    [/hanshin/i, 'hanshin'], [/keihan/i, 'keihan'], [/kintetsu|kinki nippon/i, 'kintetsu'], [/nankai/i, 'nankai'], [/meitetsu|nagoya railroad/i, 'meitetsu'],
    [/kyoto.*(subway|municipal)/i, 'kyoto'], [/nagoya.*(subway|municipal)/i, 'nagoya'], [/fukuoka.*(subway|municipal)/i, 'fukuoka'], [/kita.?osaka/i, 'kitakyu']];
  const tableFare = (table, km) => (table.find(([k]) => km <= k) || table.at(-1))[1];
  function jrFare(company, km, at) {
    if (company === 'jre') return km <= 40 ? tableFare(JRE_FARES, km) : Math.round(tableFare(JRW_FARES, km) * 715 / 680);
    const osaka = at && at[0] > 34.3 && at[0] < 35.1 && at[1] > 135 && at[1] < 135.9;
    return tableFare(company === 'jrw' && osaka && km <= 400 ? JRW_OSAKA_FARES : JRW_FARES, km);
  }
  const pathKm = (coords = []) => coords.reduce((sum, p, i) => (i ? sum + haversine({ lat: coords[i - 1][0], lng: coords[i - 1][1] }, { lat: p[0], lng: p[1] }) : 0), 0) / 1000;
  // which fare a ride pays: 'jre' / 'jrw' / … (any JR), or an operator with a table, else null
  function fareOperator(s) {
    let id = companyKey(s.company);
    if (!FARE_TABLES[id] && !/^jr/.test(id || '')) id = FARE_ALIASES.find(([re]) => re.test(s.company || ''))?.[1] || id;
    if (!id || !(/^jr/.test(id) || FARE_TABLES[id])) {
      if (!/^JR$/i.test(String(s.company || '').trim())) return null;
      // (the numbered feed calls every JR company "JR": the one at the station, else east or west of Atami)
      id = (getStations() && s.fromCoord && companyKey(jrNear(s.fromCoord))) || (s.fromCoord?.[1] > 139 ? 'jre' : 'jrw');
    }
    return /^jr/.test(id) || FARE_TABLES[id] ? id : null;
  }
  // Through services: a train of one operator runs on into another's line (a Tokyu train from Jiyugaoka to
  // Ikebukuro is on Tokyo Metro from Shibuya), and each pays its own part. Where they meet: [a, b, station].
  const THROUGH_AT = [['tokyu', 'metro', '渋谷'], ['tokyu', 'metro', '中目黒'], ['tokyu', 'metro', '目黒'], ['tokyu', 'toei', '目黒'],
    ['tobu', 'metro', '和光市'], ['tobu', 'metro', '北千住'], ['tobu', 'metro', '押上'], ['seibu', 'metro', '小竹向原'],
    ['odakyu', 'metro', '代々木上原'], ['jre', 'metro', '中野'], ['jre', 'metro', '西船橋'], ['jre', 'metro', '綾瀬'],
    ['toei', 'keisei', '押上'], ['toei', 'keikyu', '泉岳寺'], ['toei', 'keio', '新宿'], ['sotetsu', 'tokyu', '新横浜'],
    ['sotetsu', 'jre', '羽沢横浜国大'], ['hankyu', 'osaka', '天神橋筋六丁目'], ['kintetsu', 'osaka', '長田'],
    ['kitakyu', 'osaka', '江坂'], ['hanshin', 'kintetsu', '大阪難波']];
  const opsNear = (c) => new Set(getStations().stations
    .filter((st) => haversine({ lat: c[0], lng: c[1] }, { lat: st[3], lng: st[4] }) < 350).flatMap((st) => st[6] || []));
  // [[operator, km]…]: the ride as one part, or split where it ran on into the other operator's line
  function throughParts(s, op, km, coords) {
    if (!getStations() || !s.fromCoord || !s.toCoord || !coords?.length) return [[op, km]];
    const from = opsNear(s.fromCoord), to = opsNear(s.toCoord);
    if (from.has(op) === to.has(op)) return [[op, km]];
    const pair = (x) => THROUGH_AT.filter(([a, b]) => (a === op && b === x) || (b === op && a === x));
    const other = [...(from.has(op) ? to : from)].find((x) => pair(x).length);
    if (!other) return [[op, km]];
    // (the meeting stations the line passes; a train boarded on its own line ran on after the last one it passed
    // (Jiyugaoka → Nakameguro → Shibuya: Shibuya), one boarded on the other line came onto its own at the first)
    const passed = [];
    for (const [, , name] of pair(other)) {
      for (const st of getStations().stations) {
        if (st[0] !== name || (!st[6]?.includes(op) && !st[6]?.includes(other))) continue;
        let near = null;
        coords.forEach((p, i) => {
          const d = haversine({ lat: p[0], lng: p[1] }, { lat: st[3], lng: st[4] });
          if (d < 500 && (!near || d < near.d)) near = { d, i };
        });
        if (near) passed.push(near.i);
      }
    }
    const best = passed.length ? { i: from.has(op) ? Math.max(...passed) : Math.min(...passed) } : null;
    if (!best || best.i === 0 || best.i === coords.length - 1) return [[op, km]];
    const first = Math.min(km, pathKm(coords.slice(0, best.i + 1)));
    return from.has(op) ? [[op, first], [other, km - first]] : [[other, first], [op, km - first]];
  }
  // (the airport lines' 加算運賃: JR Hineno–Kansai Airport 220, Nankai 230)
  const nearKix = (c) => c && haversine({ lat: c[0], lng: c[1] }, { lat: 34.4347, lng: 135.2440 }) < 2500;

  // { yen, approx, unknown } for a route: its own fare when it has one, else the estimate; null for no rides
  const fareMemo = new WeakMap();
  function routeFare(r) {
    if (!r) return null;
    if (r.fare != null) return { yen: r.fare, approx: false, unknown: 0 };
    if (fareMemo.has(r)) return fareMemo.get(r);
    const rides = (r.steps || []).filter((s) => s.kind === 'rail' && !s.flight);
    const solids = (r.paths || []).filter((p) => p.style === 'solid'); // (the k-th ride is the k-th solid line)
    let yen = 0, unknown = 0, group = null, last = null;
    const parts = [];
    const close = () => {
      if (!group) return;
      // (fares go by whole km, rounded up; the line on the map measures a little over the official km
      // (Jiyugaoka–Shibuya 7.03 for 7.0), which must not tip it into the next band)
      const km = Math.max(1, Math.ceil(group.km - 0.15));
      yen += group.sys === 'jr' ? jrFare(group.co, km, group.at) : tableFare(FARE_TABLES[group.sys], km);
      if (group.kix) yen += group.sys === 'jr' ? 220 : group.sys === 'nankai' ? 230 : 0;
      if ((last === 'metro' && group.sys === 'toei') || (last === 'toei' && group.sys === 'metro')) yen -= 70;
      last = group.sys;
      group = null;
    };
    rides.forEach((s, k) => {
      if (s.bus) { close(); last = null; if (s.fare) yen += s.fare; else unknown++; return; }
      const co = fareOperator(s);
      if (!co) { close(); last = null; unknown++; return; }
      const coords = solids[k]?.coords, km = s.distanceM ? s.distanceM / 1000 : pathKm(coords);
      const kix = nearKix(s.fromCoord) || nearKix(s.toCoord);
      for (const [op, part] of throughParts(s, co, km, coords)) {
        parts.push(`${op} ${part.toFixed(2)}km`);
        const sys = /^jr/.test(op) ? 'jr' : op;
        if (group?.sys === sys) { group.km += part; group.kix ||= kix; }
        else { close(); group = { sys, co: op, km: part, at: s.fromCoord, kix }; }
      }
    });
    close();
    const out = rides.length ? { yen, approx: true, unknown, ...(params.has('debug') && { parts }) } : null;
    if (getStations() || !rides.some((s) => /^JR$/i.test(String(s.company || '').trim()))) fareMemo.set(r, out);
    return out;
  }
  // a fare for display: "178엔", "약 178엔", "약 178엔+" (some rides not counted), or null
  const fareText = (f) => (f && (f.yen || !f.approx) ? `${f.approx ? '약 ' : ''}${fmtYen(f.yen)}${f.unknown ? '+' : ''}` : null);
  return { routeFare, fareText };
};
