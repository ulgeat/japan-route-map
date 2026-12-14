# 일본 여행 경로 지도

하루 일정의 장소를 순서대로 잇고, 구간마다 대중교통·도보·자동차 경로를 실제 선으로 그려 주는 정적 사이트입니다. Google 내 지도에서는 일본 대중교통 경로를 저장할 수 없어서 만들었습니다.

- 대중교통: [Transitous](https://transitous.org/)(공개 GTFS 시간표를 모은 무료 길찾기, 키 없음). 실패하면 도쿄는 도에이 시간표(ODPT)로 직접 길찾기. 운임은 도에이 경로에만 있습니다.
- 도보·자동차: Google Routes API, 한도를 넘으면 OpenStreetMap 경로
- 지도: [OpenFreeMap](https://openfreemap.org/)(OpenStreetMap, 키·한도 없음). 장소 검색·정보: Google Places API (New)
- 개인 일정은 브라우저에 저장합니다. 링크 공유와 공동 편집에는 Cloudflare Worker를 사용합니다.

## 바로 둘러보기 (키 없이)

주소 뒤에 `?mock=1`을 붙이면 `fixtures/`의 목업 응답으로 동작합니다. 목업 모드 데이터는 실제 일정과 따로 저장됩니다.

- `?mock=1&fail=transit` 대중교통 조회 실패 화면 확인 (`walk`, `drive`도 가능, 쉼표로 여러 개)

로컬에서 열 때는 `fixtures/`를 fetch해야 하므로 파일을 더블클릭하지 말고 간단한 서버를 띄웁니다.

```
python -m http.server 8000
# http://localhost:8000/?mock=1
```

## 키 준비

### 1. Google Maps Platform 키

1. [Google Cloud 콘솔](https://console.cloud.google.com/)에서 프로젝트를 만들고 결제 계정을 연결합니다. 카드 없이 시작하려면 [Maps Demo Key](https://developers.google.com/maps/demo-key)를 먼저 시도해 볼 수 있습니다(개인 Gmail 계정, 일일 한도 있음).
2. **API 및 서비스 → 라이브러리**에서 다음 두 가지를 사용 설정합니다. 지도는 OpenFreeMap이라 Maps JavaScript API는 필요 없습니다.
   - Places API (New)
   - Routes API
3. **사용자 인증 정보 → API 키 만들기** 후 키를 제한합니다.
   - 애플리케이션 제한: HTTP 리퍼러
     - `https://<github-username>.github.io/*`
     - `http://localhost:*/*`
   - API 제한: 위 두 API만

### 2. RapidAPI 키 (NAVITIME, 지금은 쓰지 않음)

대중교통은 Transitous로 바뀌어 NAVITIME은 더 호출하지 않습니다. 아래는 예전 설정 기록입니다.

1. [NAVITIME Route(totalnavi)](https://rapidapi.com/navitimejapan-navitimejapan/api/navitime-route-totalnavi)에서 요금제를 골라 구독합니다. 무료(Basic) 요금제는 **월 500회, 넘으면 차단**(과금 없음)입니다. 남은 호출 수는 사이트 설정 창에 표시됩니다.
2. 엔드포인트 화면의 코드 스니펫에서 `x-rapidapi-key`와 `x-rapidapi-host`를 확인합니다. host 기본값은 `navitime-route-totalnavi.p.rapidapi.com`입니다.

### 3. 사이트에 입력

오른쪽 위 **설정**에 Google API 키를 넣고 저장합니다.

## 사용법

- **날짜 탭**: `+ 날짜`로 추가, 휴지통 아이콘으로 삭제. 탭마다 날짜와 출발 시각을 정합니다.
- **장소 추가**: 아래 검색창에서 검색 후 선택. 키 없이 좌표로 넣으려면 `도톤보리 @ 34.6687, 135.5013`처럼 입력합니다.
- **끌어서 지우기**: 일정의 장소를 끌어 컴퓨터는 지도 위에, 휴대폰은 일정 시트 위 "여기에 놓아 삭제"에 놓으면 지워집니다. 실행 취소로 되돌릴 수 있습니다.
- **원하는 자리에 바로 넣기**: 검색 결과나 장소 카드의 이름을 일정 목록의 장소 사이로 끌어다 놓습니다(휴대폰은 길게 누른 뒤 끌기). 목록 밖에 놓거나(휴대폰은 일정 시트 위 "여기에 놓아 취소") Esc를 누르면 취소됩니다. 끄는 중에 1안·2안 탭 위에 잠깐 머무르면 그 안이 열려 그 안에 넣을 수 있습니다. 그냥 누르면 예전처럼 장소 정보가 열립니다.
- **순서·출발 시각·메모**: 장소 카드에서 바꿉니다. 출발 시각을 비워 두면 도착 1시간 뒤로 자동 계산되고, 직접 고르면 그 시각으로 고정됩니다. 앞 구간이 늦어 도착이 출발보다 늦으면 빨간 글씨로 알려 줍니다.
- **역·노선 이름**: "도쿄메트로 긴자선 (東京メトロ銀座線)"처럼 한글 뒤 괄호에 원래 이름을 씁니다. 내장 사전, 일본어 위키백과의 한국어판 문서 제목, Google 장소 검색의 한국어 이름 순서로 찾고, 모두 실패하면 일본어만 보여 줍니다. 찾은 이름은 `jrm:names`에 저장해 다시 찾지 않습니다.
- **후보 경로**: 같은 노선을 시간만 달리 타는 편은 한 후보로 묶고(열차 번호가 다른 같은 특급·신칸센도 하나), 지정한 출발 시각에 가장 빨리 도착하는 편을 보여 줍니다. 각 승차 구간의 [시간표]로 그 역의 하루 시간표를 볼 수 있습니다. 자동 선택은 **도착 시각** 기준입니다: 가장 빨리 도착하는 후보보다 10분 넘게 늦지 않은 후보 중, 특급권이 필요 없는 열차, 환승이 적은 경로, 도에이·도쿄메트로 비중(지하철 우선), 이른 도착 순으로 고릅니다. 신칸센·유료 특급이 든 후보에는 "특급권 필요" 꼬리표가 붙습니다.
- **(예전 NAVITIME 방식)** NAVITIME은 그럴듯한 경로가 있는 만큼만 주므로 짧은 구간은 더 적게 옵니다. 받은 후보는 하나도 빼지 않고 모두 보여 줍니다. NAVITIME은 "스카이라이너로 게이세이 우에노까지 간 뒤 10분 걷기" 같은 경로를 주지 않고 짧은 환승을 붙이므로, 갈아타는 역에서 목적지까지 3km 이내면 그 역에서 내려 걷는 후보(꼬리표 "걸어서 연결", 도보는 Google 경로)를 최대 5개 더 만듭니다. 스카이라이너처럼 NAVITIME이 중간역(닛포리)에서 내리게 하고 종착역(게이세이 우에노)까지 타는 후보는 주지 않는 경우, 종착역을 목적지로 한 번 더 조회해서 "종착역까지 타고 걷기" 후보를 추가합니다(이때만 NAVITIME 1회 추가). 자동 선택은 Google 지도처럼 직통 우선입니다. 가장 빠른 경로보다 10분 넘게 느리지 않은 후보 중 환승이 적은 경로, 그다음 도에이·도쿄메트로 비중(지하철 우선이 켜져 있을 때), 그다음 짧은 이동 시간 순으로 고릅니다. 소요 시간은 첫 열차를 기다리는 시간을 뺀 이동 시간이고, 기다리는 시간은 따로 표시합니다. 칩을 눌러 직접 고를 수 있고, 설정에서 지하철 우선을 끌 수 있습니다.
- **일정 패널 접기**: 지도 왼쪽 가장자리의 손잡이를 누르면 일정 패널이 왼쪽으로 접히고 지도가 넓어집니다.
- **이동 수단**: 구간마다 `자동 / 대중교통 / 도보 / 자동차`를 고릅니다. 새로 추가한 장소는 도보가 기본입니다. 자동은 직선거리 800m 미만이면 도보, 이상이면 대중교통입니다(설정에서 변경).
- **공유**: 상단 "공유"에서 한 날짜 또는 전체 일정 링크를 만듭니다. 기본인 보기 전용 링크는 일정과 조회해 둔 경로를 보여 줍니다. 보기 전용을 끄면 받는 사람은 별도 공간에서 편집하거나 "내 일정에 복사"할 수 있습니다. 일반 공유 링크에는 API 키나 설정이 들어가지 않습니다.
- **내보내기·가져오기**: 일정을 JSON 파일로 저장하고 다시 불러옵니다.
- **캐시 비우기**: 저장해 둔 경로 응답을 지우고 다시 조회합니다.

## 도에이 시간표 길찾기 (ODPT)

Transitous가 실패하거나 결과가 없을 때, **도에이 지하철·도덴 아라카와선·닛포리 도네리 라이너·도에이 버스의 실제 시간표**로 직접 길찾기를 합니다(`odpt.js`, RAPTOR 알고리즘). 출발지와 목적지가 모두 도에이역에서 900m(도보 약 15분) 이내여야 합니다. 자정~03시에는 전날 영업일의 막차(24시대)도 함께 찾습니다. 설정에서 끌 수 있습니다.

- 데이터: 공공교통 오픈데이터센터(ODPT) 공개 데이터, 도쿄도 교통국 제공, **CC BY 4.0**. `node tools/build-toei.mjs`로 받아 `data/toei.json`(약 760KB)으로 압축합니다. 시간표가 바뀌면 다시 실행하세요.
- 도쿄메트로 데이터는 ODPT 개발자 가입 후 키가 있어야 받을 수 있어 아직 들어 있지 않습니다.
- 일본 공휴일은 구분하지 않습니다(평일 공휴일에도 평일 시간표).

## 공유 키: 누가 열어도 사이트 주인의 API로 동작

방문자가 키를 넣지 않아도 동작하도록 `config.js`에 사이트 공용 설정이 있습니다. 방문자가 설정에 자기 키를 넣으면 그쪽이 우선입니다.

- `googleKey`: Google 지도·장소·경로용 키. 브라우저용 지도 키는 페이지에 공개되는 것을 전제로 합니다. 결제가 연결된 키라면 Google Cloud 콘솔에서 웹사이트 제한(`https://ulgeat.github.io/*`, `http://localhost:*/*`)과 API 제한을 꼭 거세요. 지금 쓰는 Maps Demo Key는 제한 설정이 없지만 하루 한도만 있고 결제가 없습니다.
- `naviProxy`: NAVITIME 중계 서버(Cloudflare Worker) 주소. RapidAPI 키는 페이지에 넣지 않고 Worker 비밀값 `RAPIDAPI_KEY`(Production)에만 둡니다. 코드는 `worker/navitime-proxy.js`이며, 이 사이트와 localhost에서 온 `route_transit`·`shape_transit` 요청만 전달하고 다른 출처는 403으로 거부합니다.

Worker를 다시 배포하려면: Cloudflare 대시보드 → Workers & Pages → jrm-navitime → Edit code에 `worker/navitime-proxy.js` 내용을 붙여 넣고 Deploy.

## 알아 둘 한계

- **시각은 공개 시간표 기준입니다.** 지연·운휴는 반영하지 않습니다. 실시간 확인은 구간마다 있는 **Google 지도에서 열기** 링크로 하세요.
- 역 상세지도에서 승강장을 누르면 연결된 노선과 층을 볼 수 있습니다. 실제 승강장 도형이 없는 곳은 N02 철도 자료를 바탕으로 표시하며, 승강장을 누르면 추정 위치인지 확인할 수 있습니다. 역 마크를 누르면 노선별 인접역과 출발 정보가 검색창 아래에 열립니다.
- Transitous 열차 경로는 노선도 선로가 있으면 정차 순서와 선형을 대조해 보정합니다. 오사카메트로 경로는 [일본 국토교통성 철도 데이터 N02 2025](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html)(CC BY 4.0)의 노선별 역 구간과 선로를 대조합니다. 도쿄역의 야마노테선은 [JR 동일본 구내도](https://www.jreast.co.jp/estation/stations/1039.html)에 따라 방향별 선로를 연결합니다. 출입구에서 선로까지의 연결은 도보 점선으로 표시합니다.
- Google API(Directions, Routes)는 일본 대중교통 경로를 돌려주지 않습니다.
- 대중교통 경로는 출발 시각별로 저장합니다(같은 구간을 하루에 두 번 가도 따로). 2주가 지난 경로는 다시 조회합니다.
- 운임은 도에이 시간표 경로에만 있고 IC 카드(Suica 등) 기준입니다. 일부 구간 운임만 알면 "확인된 운임"으로 따로 표시합니다.
- 도쿄 밖 도시는 상위 자료가 노선을 열차 번호로만 주는 경우가 있어, 역 자료(`data/stations.json`, OpenStreetMap)로 노선 이름·기호·색을 추정합니다.
- 노선 전체 보기(역 카드의 노선 줄, 노선 이름 검색)의 선로 모양과 역 순서는 `data/line-shapes.json`(© OpenStreetMap contributors, ODbL)입니다. 역 자료가 있는 도시권의 노선만 됩니다. 노선 색은 경로 카드와 같은 시간표 자료(Transitous)의 노선 색을 씁니다.
- 시간표 자료에 역 번호가 없거나(오사카 메트로) 직통하는 다른 회사 번호가 붙어 오는 역(한조몬선 시부야의 DT01)은 `data/station-codes.json`(Wikidata, CC0)에서 그 노선의 번호를 찾아 씁니다.
- 조회에 실패하거나 키가 없는 구간은 옅은 점선 직선으로 잇고, 그 뒤 시각은 `?`로 표시합니다.

## 브라우저에서 NAVITIME이 막힐 때 (CORS)

2026년 12월 확인 결과 RapidAPI는 브라우저 직접 호출을 허용하므로 보통은 필요 없습니다. 나중에 막히면 구간 카드에 "요청이 브라우저에서 차단되었습니다"가 뜹니다. 이때는 작은 프록시를 두고 **설정 → 프록시 주소**에 넣습니다. 예: Cloudflare Workers

```js
export default {
  async fetch(req) {
    const origin = req.headers.get('Origin') || '';
    const allow = origin.endsWith('.github.io') || origin.startsWith('http://localhost');
    const cors = {
      'Access-Control-Allow-Origin': allow ? origin : 'null',
      'Access-Control-Allow-Headers': 'x-rapidapi-key, x-rapidapi-host',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(req.url);
    const upstream = 'https://navitime-route-totalnavi.p.rapidapi.com' + url.pathname + url.search;
    const res = await fetch(upstream, {
      headers: {
        'x-rapidapi-key': req.headers.get('x-rapidapi-key'),
        'x-rapidapi-host': 'navitime-route-totalnavi.p.rapidapi.com',
      },
    });
    return new Response(res.body, { status: res.status, headers: { ...cors, 'Content-Type': 'application/json' } });
  },
};
```

## 배포 (GitHub Pages)

1. 이 폴더를 GitHub 저장소로 올립니다.
2. 저장소 **Settings → Pages → Build and deployment**에서 Source를 `Deploy from a branch`, 브랜치를 `main` / `(root)`로 고릅니다.
3. `https://<github-username>.github.io/<저장소 이름>/`에서 열립니다. 빌드 단계는 없습니다(`.nojekyll` 포함).

공동 편집을 업데이트할 때는 `worker/`에서 `npx wrangler deploy`로 Worker를 먼저 배포하고 정적 파일을 함께 업데이트합니다. 기존 탭은 저장 중인 일정을 내보낸 후 새로고침합니다. 새 클라이언트는 프로토콜 2가 확인되기 전까지 서버에 일정을 보내지 않습니다.

## 저장과 복구

- 일정과 경로 캐시는 IndexedDB의 `jrm-itineraries/records`에 저장합니다. 기존 localStorage 항목은 해당 일정을 처음 열 때 옮기고 쓰기가 완료된 후에만 원본을 지웁니다. 설정과 키는 localStorage에 유지됩니다.
- 저장에 실패하면 경로 캐시를 비우고 한 번 더 저장합니다. 계속 실패하면 화면 하단에서 JSON 백업 또는 다시 저장을 선택하세요. 정상 저장 시에는 알림을 표시하지 않습니다.
- 설정에서 ‘이전 일정 백업 다운로드’를 눌러 최근 백업 5개 중 하나를 JSON으로 받고 ‘가져오기’로 복원합니다. 변경 시 약 1분 간격으로 기록하며 파일 가져오기, 실행 취소, 다른 사람의 변경 적용 등에서는 추가로 기록합니다. 사이트 데이터를 삭제하면 백업도 사라집니다.
- 상단바 공유 버튼 왼쪽(컴퓨터)의 실행 취소·다시 실행 버튼이나 키보드 단축키로 최대 50단계까지 되돌리거나 다시 실행합니다. 단축키는 Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z 또는 Ctrl+Y입니다. 입력창 안에서는 브라우저 기본 기능을 사용합니다. 새로고침하거나 상대방의 변경이 적용되면 실행 취소 기록이 초기화됩니다.
- 공동 편집은 마지막으로 확인한 서버 버전과 현재 변경을 기기에 같이 저장합니다. 재접속하면 날짜와 장소 ID별로 변경을 합칩니다. 같은 필드를 다르게 고치거나 한쪽에서 삭제한 장소를 다른 쪽에서 수정하면 선택 창이 열립니다. 공동 일정으로 이전 버전을 가져오면 다른 참여자에게도 변경이 전송됩니다.

## 파일 구성

```
index.html   마크업
style.css    스타일 (라이트·다크, 600px 미만은 지도 위·일정 아래)
app.js       화면, 지도, 검색과 API 연결
schedule.js  일본 시각, 일정 계산과 형식 검사
route-codec.js  경로 압축, 복원과 캐시 키
fares.js     운임 계산
day-picture.js  일정 이미지 출력
itinerary-store.js / save-status.js  저장과 복구
live-sync.js / worker/navitime-proxy.js  공동 편집과 버전 확인
edit-history.js  실행 취소와 다시 실행
fixtures/    ?mock=1 에서 쓰는 목업 응답
```

목업 모드는 일정과 경로 키에 `:mock`을 붙여 분리합니다. Node.js 24에서 `node --test tests/*.test.mjs`로 회귀 테스트를 실행합니다.

## 아이콘 출처

- 노선 마크(`icons/lines/`): Wikimedia Commons의 파일을 그대로 내려받았습니다(대부분 퍼블릭 도메인, 도덴 아라카와선 마크는 CC BY-SA 4.0). 파일별 원본 링크는 [`icons/lines/CREDITS.md`](icons/lines/CREDITS.md)에 있습니다. 파일이 없는 노선은 노선 색 원에 기호를 그려 대신합니다.
- 역 번호 아이콘(도쿄메트로·도부·게이오·오다큐): 화면에 표시할 때 Wikimedia Commons에서 불러옵니다(`Special:FilePath`). 불러오지 못하거나 파일이 없는 회사(도에이·JR·게이세이 등)는 직접 그린 배지로 표시합니다.
- 운영사 로고(`icons/operators/`): Wikimedia Commons 파일이며, 글자가 붙은 로고는 왼쪽 마크 부분만 보이도록 SVG 표시 영역(viewBox)을 잘랐습니다. 출처와 라이선스는 [`icons/operators/CREDITS.md`](icons/operators/CREDITS.md)에 있습니다. 로고는 각 회사의 상표입니다.
