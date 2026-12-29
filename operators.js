'use strict';
(() => {
  // One identity resolver is used by the map, place cards and route cards.
  const rows = [
    ['metro','도쿄메트로','Metro','東京地下鉄|東京メトロ|^東京メト$|Tokyo Metro','metro'],
    ['toei','도에이','都営','東京都交通局|^東京都$|都営|Toei','toei'],
    ['jre','JR 동일본','JR東','東日本旅客|JR[ -]?(東日本|East)|East Japan Railway','jre'],
    ['jrc','JR 도카이','JR東海','東海旅客|JR[ -]?(東海(?!交通事業)|Central(?! Transport))|Central Japan Railway','jrc'],
    ['jrw','JR 서일본','JR西','西日本旅客|JR[ -]?(西日本|West)|Japan Rail West|West Japan Railway|アーバンネットワーク','jrw'],
    ['jrh','JR 홋카이도','JR北','北海道旅客|JR[ -]?(北海道|Hokkaido)','jrh'],
    ['jrq','JR 규슈','JR九州','九州旅客|JR[ -]?(九州|Kyushu)','jrq'],
    ['jrs','JR 시코쿠','JR四国','四国旅客|JR[ -]?(四国|Shikoku)','jrs'],
    ['osaka','오사카메트로','Osaka','大阪市高速電気軌道|大阪市交通局|大阪メトロ|Osaka Metro','osaka'],
    ['sapporo','삿포로시 교통국','札幌','札幌市交通局|^札幌市$|Sapporo.*(Subway|Transportation)','sapporo'],
    ['sapporo-tram','삿포로시 교통사업진흥공사','札幌市電','札幌市交通事業振興公社',''],
    ['kyoto','교토시 교통국','京都','京都市交通局|^京都市$|京都市営地下鉄|Kyoto.*(Subway|Transportation)','kyoto'],
    ['nagoya','나고야시 교통국','名古屋','名古屋市交通局|名古屋市営|^名古屋市$|Nagoya.*(Subway|Transportation)','nagoya'],
    ['fukuoka','후쿠오카시 교통국','福岡','福岡市交通局|^福岡市$|福岡市地下鉄|Fukuoka.*(Subway|Transportation)','fukuoka'],
    ['sendai','센다이시 교통국','仙台','仙台市交通局|^仙台市$|仙台市営地下鉄|Sendai.*(Subway|Transportation)','sendai'],
    ['okinawa','오키나와 도시 모노레일','ゆい','沖縄都市モノレール|ゆいレール|Okinawa.*Monorail','okinawa'],
    ['hankyu','한큐 전철','阪急','阪急電鉄|Hankyu Railway','hankyu'],
    ['hanshin','한신 전철','阪神','阪神電気鉄道|阪神電鉄|Hanshin.*Railway','hanshin'],
    ['kintetsu','긴테쓰','近鉄','近畿日本鉄道|Kintetsu','kintetsu'],
    ['nankai','난카이 전철','南海','南海電気鉄道|南海電鉄|^南海鉄道$|Nankai','nankai'],
    ['keihan','게이한 전철','京阪','京阪電気鉄道|Keihan','keihan'],
    ['meitetsu','메이테쓰','名鉄','名古屋鉄道|名鉄線路線|Meitetsu|Nagoya Railroad','meitetsu'],
    ['hiroden','히로시마 전철','広電','広島電鉄|Hiroshima Electric Railway','hiroden'],
    ['sotetsu','소테쓰','相鉄','相模鉄道|相鉄|Sotetsu|Sagami Railway','sotetsu'],
    ['keio','게이오 전철','京王','京王|Keio.*(Railway|Corporation)',''],
    ['keisei','게이세이 전철','京成','京成|Keisei','keisei'],
    ['keikyu','게이큐','京急','京浜急行|京急|Keikyu','keikyu'],
    ['tobu','도부 철도','東武','東武|Tobu','tobu'],
    ['tokyu','도큐 전철','東急','東急|東京急行|Tokyu','tokyu'],
    ['odakyu','오다큐 전철','小田急','小田急|Odakyu','odakyu'],
    ['seibu','세이부 철도','西武','西武|Seibu|^池袋線系統$|^国分寺線系統$|^多摩湖線系統$','seibu'],
    ['monorail','도쿄 모노레일','東京MO','東京モノレール|Tokyo Monorail','monorail'],
    ['tx','쓰쿠바 익스프레스','TX','首都圏新都市|つくばエクスプレス|Tsukuba Express','tx'],
    ['hokuso','호쿠소 철도','北総','北総|Hokuso','hokuso'],
    ['rinkai','도쿄 임해 고속철도','りんかい','東京臨海|りんかい|Tokyo Waterfront','rinkai'],
    ['yurikamome','유리카모메','ゆりかもめ','ゆりかもめ|Yurikamome',''],
    ['yokohama','요코하마시 교통국','横浜市','横浜市交通局|^横浜市$|横浜市営|Yokohama.*(Subway|Transportation)',''],
    ['kobe','고베시 교통국','神戸市','神戸市交通局|^神戸市$|Kobe Municipal',''],
    ['kobe-new','고베 신교통','神戸新交通','神戸新交通|Kobe New Transit',''],
    ['osaka-monorail','오사카 모노레일','大阪MO','大阪モノレール|大阪高速鉄道|Osaka Monorail',''],
    ['nishitetsu','니시테쓰','西鉄','西日本鉄道|Nishitetsu|Nishi-Nippon Railroad',''],
    ['sanyo','산요 전철','山陽','山陽電気鉄道|Sanyo Electric',''],
    ['hankai','한카이 전차','阪堺','阪堺電気軌道|阪堺電車|Hankai',''],
    ['kobe-railway','고베 전철','神鉄','神戸電鉄|Kobe Electric Railway',''],
    ['keifuku','게이후쿠 전철','嵐電','京福電気鉄道|Keifuku|嵐電',''],
    ['eizan','에이잔 전철','叡山','叡山電鉄|Eizan',''],
    ['kitakyu','기타오사카 급행','北急','北大阪急行|Kita-Osaka',''],
    ['enoden','에노시마 전철','江ノ電','江ノ島電鉄|江ノ電|Enoshima Electric',''],
    ['hiroshima-rapid','히로시마 고속교통','広島高速','Hiroshima Rapid Transit|広島高速交通',''],
    ['tama-monorail','다마 도시 모노레일','多摩MO','多摩都市モノレール|Tokyo Tama Intercity',''],
    ['kantetsu','간토 철도','関鉄','関東鉄道|^関鉄$|Kanto Railway',''],
    ['aitetsu','아이노카제 도야마 철도','あいの風','あいの風とやま鉄道|Ainokaze',''],
    ['ir-ishikawa','IR 이시카와 철도','IR','IRいしかわ鉄道|IR Ishikawa',''],
    ['hapi-line','하피라인 후쿠이','ハピライン','ハピラインふくい|Hapi-Line',''],
  ];
  const definitions=rows.map(([id,label,short,pattern,asset])=>({id,label,short,pattern,re:new RegExp(pattern,'i'),logo:asset?'icons/operators/'+asset+'.svg':null}));
  const byId=new Map(definitions.map(d=>[d.id,d]));
  const normalize=name=>String(name||'').normalize('NFKC').replace(/一般財団法人|一般社団法人|株式会社|有限会社|\(株\)|\s/g,'').trim();
  const exactAliases=new Map();
  for(const entry of (typeof window==='undefined'?globalThis:window).JRMOperatorCatalog||[]){
    let op=byId.get(entry.id);
    if(op){if(entry.logo)Object.assign(op,{logo:entry.logo,source:entry.source});}
    else{op={id:entry.id,label:entry.label||entry.name,short:entry.short||entry.name,logo:entry.logo,source:entry.source,re:/$a/};definitions.push(op);byId.set(op.id,op);}
    for(const alias of [entry.name,...entry.aliases||[]])exactAliases.set(normalize(alias),op);
  }
  // svg: the company's file as published; logo: the same cut and sized for the app (tools/build-marks.mjs)
  for(const op of definitions)if(op.logo){op.svg=op.logo;op.logo='icons/operators/fit/'+op.id+'.webp';}
  function hash(s){let h=2166136261;for(const ch of s){h^=ch.codePointAt(0);h=Math.imul(h,16777619);}return(h>>>0).toString(36);}
  function fallback(name){const label=String(name||'').normalize('NFKC').trim();return{id:'other-'+hash(label),label,short:label.replace(/株式会社|有限会社|一般財団法人|一般社団法人/g,'').trim().slice(0,6)||label.slice(0,6),logo:null};}
  function identify(name,{knownOnly=false}={}) {
    const text=String(name||'').normalize('NFKC').trim();if(!text)return [];
    if(byId.has(text))return [byId.get(text)];
    const out=[];
    for(const atom of text.split(/[;\/／、]+|,(?!\s*(?:Ltd|Inc|Co)\b)/i).map(s=>s.trim()).filter(Boolean)){
      if(/^(?:Ltd|Inc|Co)\.?$/i.test(atom))continue;
      const exact=exactAliases.get(normalize(atom));
      const matches=exact?[exact]:definitions.filter(d=>d.re.test(atom));
      out.push(...(matches.length?matches:knownOnly?[]:[fallback(atom)]));
    }
    return [...new Map(out.map(d=>[d.id,d])).values()];
  }
  function stationOperators(st,data){
    const direct=(st[6]||[]).flatMap(name=>identify(name));
    const lineOps=(st[5]||[]).map(i=>data.lines[i]?.op).filter(Boolean).flatMap(name=>identify(name,{knownOnly:true}));
    const known=[...direct,...lineOps].filter(d=>byId.has(d.id));
    const debris=new Set(['Tojoouter','モノレール浜松町','北松江線','JR','日本旅客鉄道']);
    return [...new Map([...direct,...lineOps].filter(d=>!debris.has(d.label)||!known.length).map(d=>[d.id,d])).values()];
  }
  (typeof window==='undefined'?globalThis:window).JRMOperators={definitions,byId,identify,stationOperators,fallback,normalize};
})();
