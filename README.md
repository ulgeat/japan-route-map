# 일본 여행 경로 지도

하루 일정의 장소를 순서대로 잇고, 구간마다 대중교통·도보·자동차 경로를 실제 선으로 그려 주는 정적 사이트입니다. Google 내 지도에서는 일본 대중교통 경로를 저장할 수 없어서 만들었습니다.

- 대중교통: NAVITIME Route(totalnavi, RapidAPI). 노선 색, 노선명, 회사, 운임, 환승 횟수
- 도보·자동차: Google Routes API
- 지도와 장소 검색: Google Maps JavaScript API, Places API (New)
- 백엔드 없음. 키는 브라우저 localStorage에만 저장됩니다.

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
2. **API 및 서비스 → 라이브러리**에서 다음 세 가지를 사용 설정합니다.
   - Maps JavaScript API
   - Places API (New)
   - Routes API
3. **사용자 인증 정보 → API 키 만들기** 후 키를 제한합니다.
   - 애플리케이션 제한: HTTP 리퍼러
     - `https://<github-username>.github.io/*`
     - `http://localhost:*/*`
   - API 제한: 위 세 API만
4. 번호 마커는 Advanced Marker를 쓰므로 Map ID가 필요합니다. 비워 두면 `DEMO_MAP_ID`를 씁니다. 지도 스타일을 바꾸고 싶으면 콘솔의 **지도 관리**에서 Map ID를 만들어 넣습니다.

### 2. RapidAPI 키 (NAVITIME)

1. [NAVITIME Route(totalnavi)](https://rapidapi.com/navitimejapan-navitimejapan/api/navitime-route-totalnavi)에서 요금제를 골라 구독합니다. 무료(Basic) 요금제는 **월 500회, 넘으면 차단**(과금 없음)입니다. 남은 호출 수는 사이트 설정 창에 표시됩니다.
2. 엔드포인트 화면의 코드 스니펫에서 `x-rapidapi-key`와 `x-rapidapi-host`를 확인합니다. host 기본값은 `navitime-route-totalnavi.p.rapidapi.com`입니다.

### 3. 사이트에 입력

오른쪽 위 **설정**에 두 키를 넣고 저장합니다.

## 사용법

- **날짜 탭**: `+ 날짜`로 추가, 휴지통 아이콘으로 삭제. 탭마다 날짜와 출발 시각을 정합니다.
- **장소 추가**: 아래 검색창에서 검색 후 선택. 키 없이 좌표로 넣으려면 `도톤보리 @ 34.6687, 135.5013`처럼 입력합니다.
- **순서·출발 시각·메모**: 장소 카드에서 바꿉니다. 출발 시각을 비워 두면 도착 1시간 뒤로 자동 계산되고, 직접 고르면 그 시각으로 고정됩니다. 앞 구간이 늦어 도착이 출발보다 늦으면 빨간 글씨로 알려 줍니다.
- **역·노선 이름**: "도쿄메트로 긴자선 (東京メトロ銀座線)"처럼 한글 뒤 괄호에 원래 이름을 씁니다. 내장 사전, 일본어 위키백과의 한국어판 문서 제목, Google 장소 검색의 한국어 이름 순서로 찾고, 모두 실패하면 일본어만 보여 줍니다. 찾은 이름은 `jrm:names`에 저장해 다시 찾지 않습니다.
- **후보 경로**: 대중교통 구간마다 후보를 최대 10개 받아 목록으로 보여 줍니다(호출 1회). NAVITIME은 그럴듯한 경로가 있는 만큼만 주므로 짧은 구간은 더 적게 옵니다. 받은 후보는 하나도 빼지 않고 모두 보여 줍니다. NAVITIME은 "스카이라이너로 게이세이 우에노까지 간 뒤 10분 걷기" 같은 경로를 주지 않고 짧은 환승을 붙이므로, 갈아타는 역에서 목적지까지 3km 이내면 그 역에서 내려 걷는 후보(꼬리표 "걸어서 연결", 도보는 Google 경로)를 최대 5개 더 만듭니다. 스카이라이너처럼 NAVITIME이 중간역(닛포리)에서 내리게 하고 종착역(게이세이 우에노)까지 타는 후보는 주지 않는 경우, 종착역을 목적지로 한 번 더 조회해서 "종착역까지 타고 걷기" 후보를 추가합니다(이때만 NAVITIME 1회 추가). 자동 선택은 Google 지도처럼 직통 우선입니다. 가장 빠른 경로보다 10분 넘게 느리지 않은 후보 중 환승이 적은 경로, 그다음 도에이·도쿄메트로 비중(지하철 우선이 켜져 있을 때), 그다음 짧은 이동 시간 순으로 고릅니다. 소요 시간은 첫 열차를 기다리는 시간을 뺀 이동 시간이고, 기다리는 시간은 따로 표시합니다. 칩을 눌러 직접 고를 수 있고, 설정에서 지하철 우선을 끌 수 있습니다.
- **일정 패널 접기**: 지도 왼쪽 가장자리의 손잡이를 누르면 일정 패널이 왼쪽으로 접히고 지도가 넓어집니다.
- **이동 수단**: 구간마다 `자동 / 대중교통 / 도보 / 자동차`를 고릅니다. 새로 추가한 장소는 도보가 기본입니다. 자동은 직선거리 800m 미만이면 도보, 이상이면 대중교통입니다(설정에서 변경).
- **공유**: 상단 "공유" → "이 날짜만" 또는 "전체 일정" 링크를 만들어 보냅니다. 링크에는 일정만 압축해 담기고 키나 설정은 들어가지 않습니다. 받는 사람이 열면 확인 후 자기 일정에 날짜 탭으로 추가됩니다(기존 일정은 그대로). 공유 키로 동작하므로 받는 사람은 키가 없어도 됩니다.
- **내보내기·가져오기**: 일정을 JSON 파일로 저장하고 다시 불러옵니다.
- **캐시 비우기**: 저장해 둔 경로 응답을 지우고 다시 조회합니다.

## 도에이 시간표 길찾기 (ODPT)

대중교통 구간은 먼저 **도에이 지하철·도덴 아라카와선·닛포리 도네리 라이너의 실제 시간표**로 직접 길찾기를 합니다(`odpt.js`, RAPTOR 알고리즘). 출발지와 목적지가 모두 도에이역에서 900m(도보 약 15분) 이내면 이 방법으로 찾고, NAVITIME은 호출하지 않습니다. 결과에는 "시간표" 표시가 붙고, "NAVITIME 경로도 찾기"로 다른 회사 노선 후보를 더할 수 있습니다. 찾지 못하면 NAVITIME으로 넘어갑니다. 설정에서 끌 수 있습니다.

- 데이터: 공공교통 오픈데이터센터(ODPT) 공개 데이터, 도쿄도 교통국 제공, **CC BY 4.0**. `node tools/build-toei.mjs`로 받아 `data/toei.json`(약 760KB)으로 압축합니다. 시간표가 바뀌면 다시 실행하세요.
- 도쿄메트로 데이터는 ODPT 개발자 가입 후 키가 있어야 받을 수 있어 아직 들어 있지 않습니다.
- 일본 공휴일은 구분하지 않습니다(평일 공휴일에도 평일 시간표).

## 공유 키: 누가 열어도 사이트 주인의 API로 동작

방문자가 키를 넣지 않아도 동작하도록 `config.js`에 사이트 공용 설정이 있습니다. 방문자가 설정에 자기 키를 넣으면 그쪽이 우선입니다.

- `googleKey`: Google 지도·장소·경로용 키. 브라우저용 지도 키는 페이지에 공개되는 것을 전제로 합니다. 결제가 연결된 키라면 Google Cloud 콘솔에서 웹사이트 제한(`https://ulgeat.github.io/*`, `http://localhost:*/*`)과 API 제한을 꼭 거세요. 지금 쓰는 Maps Demo Key는 제한 설정이 없지만 하루 한도만 있고 결제가 없습니다.
- `naviProxy`: NAVITIME 중계 서버(Cloudflare Worker) 주소. RapidAPI 키는 페이지에 넣지 않고 Worker 비밀값 `RAPIDAPI_KEY`(Production)에만 둡니다. 코드는 `worker/navitime-proxy.js`이며, 이 사이트와 localhost에서 온 `route_transit`·`shape_transit` 요청만 전달하고 다른 출처는 403으로 거부합니다.

Worker를 다시 배포하려면: Cloudflare 대시보드 → Workers & Pages → jrm-navitime → Edit code에 `worker/navitime-proxy.js` 내용을 붙여 넣고 Deploy.

## 알아 둘 한계

- **시각은 추정입니다.** RapidAPI 버전 NAVITIME은 실제 시간표가 아니라 NAVITIME이 산출한 추정 시간으로 검색합니다. 지연·운휴도 반영하지 않습니다. 실제 출발 시각은 구간마다 있는 **Google 지도에서 열기** 링크로 확인하세요.
- **버스는 나오지 않습니다.** RapidAPI 버전은 버스 검색을 제공하지 않습니다.
- Google API(Directions, Routes)는 일본 대중교통 경로를 돌려주지 않습니다. 그래서 대중교통은 NAVITIME만 씁니다.
- 대중교통 경로는 출발 시각이 바뀌어도 같은 결과를 재사용하고 시각만 평행이동합니다(무료 쿼터 절약). 다시 조회하려면 캐시를 비웁니다.
- 운임은 IC 카드(Suica 등) 기준입니다. 응답의 `unit_48`이 IC 운임, `unit_0`이 승차권 운임이고, 승차권 운임은 금액에 마우스를 올리면 보입니다.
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

## 파일 구성

```
index.html   마크업
style.css    스타일 (라이트·다크, 600px 미만은 지도 위·일정 아래)
app.js       상태, 렌더링, API 호출
fixtures/    ?mock=1 에서 쓰는 목업 응답
```

저장 위치(localStorage): 일정 `jrm:v1`, 경로 캐시 `jrm:cache`, 설정과 키 `jrm:settings`. 목업 모드는 `:mock`이 붙은 별도 키를 씁니다.

## 아이콘 출처

- 노선 마크(`icons/lines/`): Wikimedia Commons의 파일을 그대로 내려받았습니다(대부분 퍼블릭 도메인, 도덴 아라카와선 마크는 CC BY-SA 4.0). 파일별 원본 링크는 [`icons/lines/CREDITS.md`](icons/lines/CREDITS.md)에 있습니다. 파일이 없는 노선은 노선 색 원에 기호를 그려 대신합니다.
- 역 번호 아이콘(도쿄메트로·도부·게이오·오다큐): 화면에 표시할 때 Wikimedia Commons에서 불러옵니다(`Special:FilePath`). 불러오지 못하거나 파일이 없는 회사(도에이·JR·게이세이 등)는 직접 그린 배지로 표시합니다.
- 운영사 로고(`icons/operators/`): Wikimedia Commons 파일이며, 글자가 붙은 로고는 왼쪽 마크 부분만 보이도록 SVG 표시 영역(viewBox)을 잘랐습니다. 출처와 라이선스는 [`icons/operators/CREDITS.md`](icons/operators/CREDITS.md)에 있습니다. 로고는 각 회사의 상표입니다.
