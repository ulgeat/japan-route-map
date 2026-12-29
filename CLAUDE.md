# 일본 여행 경로 지도 (japan-route-map)

하루 일정에 들어간 장소를 순서대로 잇고, 구간마다 대중교통·도보·자동차 경로를 실제 선으로 그려 주는 지도 사이트. GitHub Pages에 올리는 정적 사이트로 만든다. 백엔드 없음.

만드는 이유: Google 내 지도(My Maps)에서 경로를 저장하면 도보·자동차·자전거만 고를 수 있어서, 일본 여행 일정을 대중교통 기준으로 한 장의 지도에 정리할 수가 없다.

이 문서는 claude.ai 대화에서 조사·결정한 내용을 Claude Code로 넘기기 위해 정리한 것이다. 1~6단계는 구현했다(아래 6절 확인 결과 참고).

---

## 1. 반드시 알고 시작할 제약

### Google API로는 일본 대중교통 경로를 받을 수 없다
- Directions API(레거시)와 Routes API 모두 일본 구간에 `TRANSIT`을 요청하면 빈 결과가 온다. Directions API는 `available_travel_modes`에 `TRANSIT`이 빠진 채 `ZERO_RESULTS`를 돌려주고, 도보·자동차·자전거는 정상 동작한다(2026년 7월 일본 개발자 보고).
- Routes API도 마찬가지로 일본 대부분의 구간이 빈 응답이고, 일부는 HTTP 200에 대중교통 단계가 하나도 없는 도보 경로로 대체돼 온다(다른 개발자들의 2026년 보고 여러 건).
- Google 지도 앱·웹에서는 일본 대중교통이 나오지만 API에는 열려 있지 않다. 그러니 대중교통 경로 데이터는 Google이 아닌 곳에서 가져와야 한다.
- Routes API의 대중교통 모드는 원래 경유지(intermediate waypoints)를 지원하지 않는다. 어느 제공자를 쓰든 구간(A→B, B→C …)마다 따로 요청해서 이어 붙이는 구조로 간다.

### 대중교통 데이터: NAVITIME Route(totalnavi) on RapidAPI
- 대중교통+도보로 문 앞에서 문 앞까지 경로와 요금을 계산한다. 회사 구분 없이 경로 하나로 돌려주므로 JR·지하철·사철을 따로 처리할 필요가 없다. 응답 구간마다 운행 회사, 노선명, 추천 노선 색, 구간 운임이 붙어 온다.
- **실제 시간표가 아니다.** RapidAPI 버전은 NAVITIME이 자체 산출한 추정 시간으로 검색한다. 지연·운휴 반영 없음.
- **버스 없음.** RapidAPI 버전은 버스 검색을 제공하지 않는다. 시간표·버스 데이터는 NAVITIME에 별도 문의(유료 계약).
- 그래서 이 사이트가 정확하게 보여 주는 범위는 "어느 노선을 타고 어디서 갈아타는지, 운임, 대략적인 소요시간"이다. 실제 출발 시각은 구간별 "Google 지도에서 열기" 링크로 앱에서 확인한다. 이 한계는 UI에도 짧게 표시한다(예: 시각 옆에 "추정").

### 검토했다가 보류한 대안
- 駅すぱあと API: 무료 플랜이 있지만 이용 신청이 필요하다. 무료 플랜에서 시간표 기반 탐색이 되는지는 확인 못 함. NAVITIME이 막히면 다음 후보.
- ODPT(공공교통 오픈데이터): 도에이 등은 시간표·지연·열차 위치까지 주지만 경로 탐색 엔진이 아니라 원자료다. 환승 경로 계산을 직접 구현해야 하고 지역도 도쿄권 중심이라 보류.

### Claude 아티팩트로는 안 됨
claude.ai 아티팩트 페이지는 CSP 때문에 외부 스크립트(maps.googleapis.com)와 외부 fetch가 막혀 있다. 그래서 GitHub Pages로 간다.

---

## 2. 구조

```
index.html        단일 페이지 (마크업 + 스타일 + 스크립트를 나눠도 되지만 빌드 단계는 두지 않는다)
app.js            상태, 렌더링, API 호출
style.css
fixtures/         키 없이 개발하기 위한 목업 응답 (navitime_route_transit.json, routes_walk.json 등)
README.md         사용법, 키 발급 방법
.nojekyll
```

- 프레임워크 없이 바닐라 JS. 정적 파일만으로 동작해야 한다.
- API 키는 **코드에 넣지 않는다.** 사용자가 설정 창에 입력하면 `localStorage`에만 저장한다. 저장소에 키가 들어가면 안 된다.
- `?mock=1`이면 `fixtures/`의 응답을 써서 키 없이 화면과 로직을 개발·테스트할 수 있게 한다.

### 사용하는 API

| 용도 | API | 키 |
|---|---|---|
| 지도, 마커, 선 | Maps JavaScript API (`importLibrary`) | Google |
| 장소 검색 | Places API (New): JS `Place.searchByText`, 실패 시 REST `places:searchText` | Google |
| 도보·자동차 경로 | Routes API REST `directions/v2:computeRoutes` (`WALK`, `DRIVE`) | Google |
| 대중교통 경로·형상 | NAVITIME `/route_transit` (+ 필요 시 `/shape_transit`) | RapidAPI |
| 실시간 확인용 링크 | Google Maps URL `travelmode=transit` | 없음 |

레거시 `DirectionsService`와 레거시 Places Autocomplete는 쓰지 않는다. 신규 프로젝트에서는 쓸 수 없고 Maps Demo Key도 지원하지 않는다.

---

## 3. API 상세

### NAVITIME `/route_transit` (RapidAPI)

```
GET https://navitime-route-totalnavi.p.rapidapi.com/route_transit
  ?start=35.7148,139.7967          # 위도,경도
  &goal=35.6984,139.7731
  &start_time=2027-01-10T10:00:00  # 일본 현지 시각(JST = KST와 같은 UTC+9)
  &limit=1
  &shape=true                      # 응답에 shapes(GeoJSON) 포함
  &shape_color=railway_line        # 노선 색으로 형상 색칠
  &datum=wgs84&coord_unit=degree
headers:
  x-rapidapi-key: <사용자 키>
  x-rapidapi-host: navitime-route-totalnavi.p.rapidapi.com
```

- `start_time`, `goal_time`, `first_operation`, `last_operation` 중 정확히 하나만 넣는다.
- 쓸 만한 옵션: `unuse`(이용 안 할 수단, 마침표 구분. 예: `superexpress_train.domestic_flight`), `order`(`time_optimized` 기본, `fare`, `transit` 등), `walk_speed`(3.0–8.0 km/h), `limit`(1–10).
- 경로 내 경유지(`via`, 최대 10개)도 있지만 구간별 표시와 체류시간 계산을 위해 구간마다 따로 호출한다.

응답에서 쓰는 필드:

```
items[0].summary.move
  from_time, to_time        "2019-10-01T08:01:00+09:00" 형식
  time                      총 소요(분)
  distance, walk_distance   m
  transit_count             환승 횟수
  fare                      { "unit_<요금구분ID>": 금액 }
  move_types                사용 수단 목록
items[0].sections[]         point / move가 번갈아 나옴
  point: name, coord{lat,lon}, gateway(출입구), numbering(역 번호)
  move:  move(walk, local_train, rapid_train, express_train, superexpress_train, ...),
         line_name("徒歩" 포함), from_time, to_time, time, distance,
         transport{ name, color, company{id,name}, destination{name}, fare, links[] }
items[0].shapes             FeatureCollection (shape=true일 때)
  features[].geometry       LineString, 좌표는 [경도, 위도] 순서
  features[].properties     ways("walk" | "transport"), inline{color, width, line_style}, outline{...}
```

`shape=true`가 RapidAPI 버전에서 안 먹으면 같은 파라미터로 `/shape_transit?...&format=geojson&options=transport_shape&shape_color=railway_line`을 추가 호출한다. `options=transport_shape`가 없으면 도보 형상만 온다.

### Google Routes API (도보·자동차)

```
POST https://routes.googleapis.com/directions/v2:computeRoutes
headers:
  Content-Type: application/json
  X-Goog-Api-Key: <키>
  X-Goog-FieldMask: routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline
body:
  { "origin": {"location": {"latLng": {"latitude": .., "longitude": ..}}},
    "destination": {...},
    "travelMode": "WALK" | "DRIVE",
    "languageCode": "ko" }
```

`duration`은 `"754s"` 같은 문자열. 인코딩된 polyline은 직접 디코더를 짜거나 `geometry` 라이브러리의 `encoding.decodePath`를 쓴다.

### Google Maps URL (키 불필요)

```
https://www.google.com/maps/dir/?api=1
  &origin=LAT,LNG&origin_place_id=<id>
  &destination=LAT,LNG&destination_place_id=<id>
  &travelmode=transit
```

모든 대중교통 구간에 붙인다. NAVITIME 키가 없거나 조회가 실패한 구간에서는 이 링크가 유일한 대중교통 정보다.

---

## 4. 데이터 모델 (localStorage `jrm:v1`)

```js
{
  version: 1,
  activeDayId: "d1",
  days: [{
    id: "d1",
    title: "1일차 아사쿠사·우에노",
    date: "2027-01-10",
    startTime: "09:00",
    stops: [{
      id: "s1", name: "센소지", placeId: "...", lat: 35.7148, lng: 139.7967,
      address: "...", stayMin: 60, note: "",
      legMode: "auto"   // 이전 지점에서 여기로 오는 구간: auto | transit | walk | drive
    }]
  }]
}
```

경로 캐시는 따로 `jrm:cache`에 둔다. 키는 `mode|lat1,lng1|lat2,lng2`(소수점 5자리). 값은 제공자와 무관하게 정규화한 형태로 저장한다.

```js
{ provider: "navitime" | "google" | "fallback",
  durationMin, distanceM, transfers, fare,
  requestedDep: "2027-01-10T10:00:00",
  steps: [{ kind: "walk" | "rail", line, company, color, from, to, dep, arr, min }],
  paths: [{ coords: [[lat,lng], ...], color, style: "solid" | "dashed" }] }
```

NAVITIME은 추정 시간 기반이라 출발 시각이 달라져도 경로와 소요시간은 같다고 보고, 캐시를 재사용하면서 시각만 `요청 출발시각 - requestedDep`만큼 평행이동한다. 무료 쿼터를 아끼는 게 목적이다.

---

## 5. 동작 규칙

- **시각 이어 계산**: 첫 지점 도착 = 그날 `startTime`. 각 지점 출발 = 도착 + `stayMin`. 다음 지점 도착 = 출발 + 구간 소요시간(대중교통은 NAVITIME `to_time`을 평행이동한 값).
- **auto 모드**: 두 지점 직선거리가 800m 미만이면 도보, 이상이면 대중교통. 기준값은 설정에서 바꿀 수 있게.
- **실패 처리**: 대중교통 조회 실패나 키 없음이면 점선 직선으로 잇고 구간 카드에 "경로 없음 · Google 지도에서 열기"를 띄운다. 시각 계산은 그 구간을 비워 두고 이후 시각에 "?"를 표시한다.
- **선 스타일**: 전철 구간은 노선 색 실선(흰 외곽선), 도보는 회색 점선, 자동차는 진한 실선, 실패 구간은 옅은 점선. 지점 마커는 번호 표시(AdvancedMarkerElement, `mapId: "DEMO_MAP_ID"` 또는 본인 Map ID).
- **구간 카드**: 소요시간, 환승 횟수, 운임, 노선 칩(노선 색 + "東京メトロ銀座線" 같은 노선명 + 회사명), 시각 옆 "추정" 표시, Google 지도 링크.
- 지점 추가(검색), 순서 변경, 삭제, 체류시간 수정, 날짜 탭 추가·삭제.
- JSON 내보내기·가져오기(파일 다운로드/업로드), 캐시 비우기.
- 레이아웃: 넓은 화면은 왼쪽 일정 패널 + 오른쪽 지도. 600px 미만은 지도 위, 일정 아래.

---

## 6. 시작 전에 확인할 것 (실제 키로)

아래는 문서만 보고 정한 것이라 첫 호출에서 확인해야 한다.

1. RapidAPI에서 NAVITIME Route(totalnavi)를 구독하고 대시보드 코드 스니펫에서 host 문자열과 엔드포인트 경로를 확인. 요금제(무료 쿼터)는 대화에서 확인하지 못했다.
2. `route_transit`의 `shape=true`가 RapidAPI 버전에서도 `shapes`를 돌려주는지.
3. 브라우저에서 RapidAPI를 직접 호출할 때 CORS가 허용되는지. 막히면 Cloudflare Workers 같은 작은 프록시가 필요해진다.
4. `fare`의 `unit_*` 키가 각각 무엇(IC 운임, 승차권 운임)인지 `/fare_table`로 확인. `unit_0`이 보통 운임일 것으로 추정.
5. 사철 커버리지: 京成, 東武, 小田急, 阪急, 近鉄 등이 섞인 구간이 회사·노선명과 함께 제대로 나오는지.
6. Google 키: 카드 없이 받는 Maps Demo Key로 시작할 수 있다(개인 Gmail 계정 필요, 일일 한도 있음, 지원 기능은 Maps JS 지도·마커·선, Place 클래스, Places API (New), Geocoding, Compute Routes). 한국에서 발급되는지는 확인 못 함. 안 되면 일반 키(결제 계정 필요, SKU별 월 무료 사용량 있음).
7. Google Cloud 콘솔에서 Maps JavaScript API, Places API (New), Routes API 사용 설정. 키는 HTTP 리퍼러를 `https://<github-username>.github.io/*`와 `http://localhost:*/*`로 제한.
8. Places·Routes REST를 브라우저에서 바로 호출할 때 CORS 문제가 없는지. 문제가 있으면 장소 검색은 JS `Place.searchByText`로, 경로는 JS `Route` 클래스로 바꾼다.

### 확인 결과 (2026-12-01, 실제 키)

- 1: host `navitime-route-totalnavi.p.rapidapi.com`, `/route_transit` 그대로. 무료 플랜 월 500회 hard limit. 응답 헤더 `x-ratelimit-requests-remaining`으로 남은 횟수를 알 수 있다(앱이 `jrm:quota`에 저장해 설정 창에 표시).
- 2: `shape=true`로 `shapes`(FeatureCollection)가 온다. `properties.ways`는 `walk`/`transport`. 도보 형상 색은 `#02FA47`, 출발·도착 연결선은 `line_style: "auxiliary"`.
- 3: CORS 허용됨(preflight 포함). 프록시 불필요.
- 4: `unit_0` = 승차권, `unit_48` = IC, `unit_1xx` = 정기권. `summary.move.reference_fare.lowest_total_ic / lowest_total_ticket`도 온다. 앱은 IC 운임을 표시.
- `transport.destination`은 없고 방면은 `transport.links[0].way`("銀座,渋谷")에 있다.
- 8: Places `places:searchText`, Routes `computeRoutes` 모두 브라우저 REST 호출 정상. 한국어 검색 정상.
- 5(사철 커버리지)는 아직 확인 안 함.
- `lang=ko`, `lang=en`은 RapidAPI 계약에서 막혀 있다(`400 bad usage on this contract : Multilingual`). 그래서 한국어 이름은 `names.js`(사전 + 가나 표기 규칙) → 일본어 위키백과 langlinks(`lllang=ko`, 키 불필요, CORS `origin=*`) → Places `searchText`(`languageCode: ko`, 역만) 순서로 만들고 `jrm:names`에 저장한다. Google Cloud Translation은 Demo Key에서 403이고, 번역기는 고유명사를 뜻으로 옮겨서 쓰지 않는다.
- 같은 이름의 역은 위키백과 제목이 `神田駅 (東京都)` 형식이고 NAVITIME은 `神田(東京都)`로 준다.
- 구간 운임이 0이면 같은 회사 다음 구간에 합산된 것(통과 운임)이다.
- `limit`은 1–10, 한 번 호출로 후보 여러 개를 받는다(쿼터 1회). 회사·노선 지정 파라미터는 없어서 도에이·메트로 우선은 클라이언트에서 고른다(app.js `defaultOption`). 도보만 하는 후보도 섞여 온다.
- 도에이 회사명은 `東京都交通局`, 방면 표기에 `押上〔スカイツリー前〕`처럼 〔〕 괄호를 쓴다.
- headless Chrome에서 `--timeout` 모드는 외부 fetch 응답을 처리하지 않는 경우가 있다. 검증 스크린샷은 `--virtual-time-budget`을 쓴다.

---

## 7. 작업 순서

1. 정적 뼈대, 데이터 모델, localStorage 저장, 날짜 탭과 지점 목록 UI (지도 없이, `?mock=1`)
2. Google 지도 로드, 장소 검색으로 지점 추가, 번호 마커
3. 도보·자동차 구간 (Routes API) + 선 그리기
4. 대중교통 구간 (NAVITIME) + 노선 색 형상 + 구간 카드 + 시각 이어 계산
5. 캐시, 실패 처리, Google 지도 링크, 내보내기·가져오기, 모바일 레이아웃
6. 키 없이 열었을 때의 첫 화면(설정 안내), README 작성
7. GitHub 저장소에 올리고 Settings → Pages에서 `main` 브랜치 루트로 배포

---

## 참고 링크

- Directions API transit ZERO_RESULTS (일본, 2026-07): https://discuss.google.dev/t/directions-api-transit-mode-returns-zero-results/378267
- Routes API 일본 대중교통 실패 보고: https://github.com/jyje/mungchilog/issues/85 , https://github.com/Lilstanie/AI_TRIP_PLANNER/pull/83 , https://github.com/wanyiyeh/ai-travel-agent/pull/96
- Routes API 대중교통 경로(경유지 미지원): https://developers.google.com/maps/documentation/routes/transit-route
- NAVITIME Route(totalnavi) on RapidAPI: https://rapidapi.com/navitimejapan-navitimejapan/api/navitime-route-totalnavi
- NAVITIME `/route_transit` 사양: https://api-sdk.navitime.co.jp/api/specs/api_guide/route_transit.html
- NAVITIME `/shape_transit` 사양: https://api-sdk.navitime.co.jp/api/specs/api_guide/shape_transit.html
- Maps Demo Key: https://mapsplatform.google.com/maps-demo-key/ , https://developers.google.com/maps/demo-key
- 駅すぱあと API 무료 플랜 신청: https://qiita.com/chocode/items/01e3d9762112dcdc598c
- ODPT(공공교통 오픈데이터): https://www.odpt.org/

## 아이콘

- 노선 마크는 Wikimedia Commons PD 파일을 `icons/lines/<회사>-<기호>.svg`로 저장해 쓴다(`app.js` `LINE_ICON_SETS`). 기호만으로는 회사가 겹치므로(오사카메트로 M 등) 노선·회사 이름이 맞을 때만 쓴다.
- 역 번호 표지는 직접 그리지 않고 Commons의 역별 공식 파일을 쓴다. 목록은 `station-signs.js`(`tools/build-station-signs.mjs`가 만듦): 값이 `''`이면 저장소의 `icons/stations/<기호>-<번호>.webp`, 아니면 Commons 이미지 서버에서 바로 불러 여백을 자른다(`loadSign`). 회사·기호는 도구의 `SETS`와 `app.js` `STATION_ICON_SETS` 둘 다에 넣는다. 받을 때(`--download`)는 `CONTACT`에 사이트 주소를 넣는다(사용자 허락): 연락처 없는 User-Agent는 Commons가 막고(429, 로봇 정책), 연락처가 있어도 둘씩 받으면 곧 429라 한 장씩 받는다(전부 약 35분). 파일이 없는 역은 번호를 글자로만(`.stno-text`).
- Commons 다운로드는 연락처가 든 User-Agent가 없으면 429로 막힌다.

## ODPT 시간표 길찾기

- 공개 API(`api-public.odpt.org`, 키 불필요, CORS `*`)에는 도에이만 있다. 도쿄메트로는 빈 배열 → 개발자 키 필요.
- 덤프: `/api/v4/odpt:TrainTimetable.json` 등은 302로 Azure blob에 리다이렉트(약 27MB). `tools/build-toei.mjs`가 `data/toei.json`으로 압축.
- 도에이 데이터 라이선스 CC BY 4.0(ODPT 카탈로그). README와 설정 창에 출처 표시.
- `odpt.js`: RAPTOR, 최대 5라운드, 역 900m 이내 도보 접근(앱에서 지정), 400m 이내·같은 이름 역은 환승 도보(최소 3분). 운임은 첫 승차역→마지막 하차역 `RailwayFare`.
- 앱: `fetchTransit` → ODPT 결과가 있으면 그것(provider 'odpt'), 없으면 NAVITIME. 출발 시각이 바뀌면 ODPT 결과는 로컬에서 다시 계산.

## 도에이 버스 (ODPT)

- 공개 API 덤프(`odpt:BusroutePattern`, `BusstopPole`, `BusTimetable`, `BusroutePatternFare`, `Calendar`)는 도에이 버스만 있다(노선 패턴 757, 정류장 3,690, 운행 58,983). 원본 시간표 351MB → `tools/build-toei-bus.mjs`가 `data/toei-bus.json`(2.95MB, gzip 0.3MB)로 압축.
- 버스 시간표의 캘린더는 `Specific.Toei.77-171` 같은 영업소별 코드이고, `odpt:Calendar`에 실제 운행 날짜 목록(몇 주치)이 있다. 목록 밖 날짜는 같은 요일의 가장 최근 날짜를 빌려 쓴다(odpt.js `busCalsFor`).
- 운임은 패턴별 최빈 IC 운임(23구 균일 210엔). 지하철 운임과 따로 더한다.
- 버스는 지하철·NAVITIME 후보를 대체하지 않고 후보로만 더한다(app.js `fetchTransit`, `busOptions`). 지하철+버스 탐색과 버스만 탐색을 둘 다 돌려 합친다. 버스만 탐색이 없으면 지하철이 같은 탑승 횟수로 더 빨리 도착할 때 직통 버스가 빠진다.
- 이미 캐시된 구간에는 `refreshBus`가 버스 후보를 로컬에서 붙이고, 출발 시각이 바뀌면 다시 계산한다(API 호출 없음).

## Maps Demo Key 한도

- 하루 지도 로드(Maps JavaScript 2D) 한도가 있다. 다 쓰면 콘솔에 "Maps Demo Key limit reached"가 뜨고 `gm_authFailure`가 호출된다 → app.js `startFallbackMap`이 OpenFreeMap(MapLibre GL, 키·한도 없음)으로 바꾸고, 그것도 실패하면 간이 SVG 지도. Google 키가 없을 때도 OpenFreeMap.
- OpenFreeMap 타일의 `name:ko`는 구·역·큰 도로·강 정도에만 있다(도쿄 z14 타일에서 이름 있는 것의 약 10%). 라벨 한국어는 `ko-tiles.js`(웹 워커)가 만든다: 타일을 `jrmko://` 프로토콜로 받아 protobuf 수준에서 지형지물마다 `name:jrm`(한국어)을 추가. 출처 순서: 타일의 name:ko → names.js → 타일의 name:ja-Hira 가나 읽기 → 흔한 끝말(病院→병원 등). 도쿄 z14 타일 기준 일본어 이름의 약 37%가 한국어로 나온다(타일당 약 56ms).
- 역: liberty 스타일의 poi_transit은 class "rail"을 찾지만 타일은 "railway"(subclass station/subway/tram_stop)라 역이 안 보인다. app.js가 jrm-station-label(z13~, 회색 네모 아이콘 + 이름, 아이콘끼리 겹치면 하나만), jrm-exits(z17~, subway_entrance) 레이어를 직접 추가.
- `googleLook`이 liberty 색을 Google 지도풍으로 바꾼다(배경·공원·물·도로·건물 평면, 버스 정류장 아이콘 숨김, 가게 아이콘은 z16~).
- headless Chrome의 `--virtual-time-budget`에서는 MapLibre 스타일이 끝까지 로드되지 않는다. MapLibre 검증은 puppeteer-core로 실시간 실행.
- 검증 스크린샷을 실제 지도로 여러 번 찍으면 공유 키 한도를 빠르게 쓴다. 지도와 무관한 검증은 키 없이(`?mock=1` 또는 키 없는 설정) 한다.

## 역별 노선 (OpenStreetMap)

- `tools/build-stations.mjs`가 Overpass API 응답(간토 bbox의 route 릴레이 + 정차 노드 + railway=station)으로 `data/stations.json`(역 1,239개, 노선 134개, 약 100KB)을 만든다. 데이터 © OpenStreetMap contributors (ODbL).
- route 릴레이는 방향·급행별로 따로 있어서 운영사 + 노선 이름(각역정차/快速 등 제거)으로 합친다. 노선 기호(ref)로 합치면 안 된다: 도부 TS는 스카이트리 라인과 다이시선이 같이 쓴다.
- overpass-api.de가 자주 502(용량 초과)를 준다. 지수 백오프로 재시도.
- 앱: OpenFreeMap 역 라벨 아래에 운영사 로고(icons/operators, 최대 4개, SVG를 viewBox 기준 고정 높이로 래스터화해 addImage, format의 image 섹션), 역을 누르면 장소 카드(구글 조회 없음)에 "지나는 노선"과 운영사별 구내도 검색 링크(`<역>駅 構内図 site:<운영사 도메인>`). Google 지도의 장소 카드도 역이면(이름이 역/駅이거나 유형이 역) 300m 안 같은 이름 역의 노선을 보여준다.
- 장소(POI): 타일의 rank는 역·버스 정류장이 앞이라 poi_r1(rank 1–6)이 거의 교통시설뿐이다. `googleLook`이 poi_r*를 숨기고 종류별 레이어로 바꾼다: 명소·절·신사·박물관·공원·백화점 z14~, 식당·카페·가게·호텔 z15.5~, 나머지 z16.5~ (bus/railway/entrance 제외, 같은 종류 안에서는 rank 순). 동네 이름(label_other)은 z15.8~. 디버그: `?debug`면 `window.__jrmMap`.

## Transitous (대중교통 1순위)

- `https://api.transitous.org/api/v6/plan` (MOTIS, 공개 GTFS 모음, 무료, 키 없음, CORS `*`, 헤더 `X-Client-Id: japan-route-map`). 도쿄: JR 동일본, 도쿄메트로, 도에이(지하철·버스), TX, 사철, 게이오 버스 등 실제 시간표. 운임·출구·하차 위치는 없다.
- 이름은 "清澄白河 Kiyosumi-shirakawa"처럼 일본어+영어 → `jaPart`로 일본어만. 헤드사인 "(急行 Express) 中央林間 Chūō-rinkan" → 열차 종류 + 행선지. stopCode(TS03, A-20)는 역 번호 배지. legGeometry precision 6.
- 같은 열차가 겹치는 피드에서 두 번 올 수 있어 승차 노선+시각으로 중복 제거.
- `fetchTransit`: Transitous → (실패/결과 없음) 도에이 시간표 → NAVITIME. Transitous 항목은 ODPT처럼 출발 시각이 바뀌면 다시 조회하고, "NAVITIME 경로도 찾기"로 운임·출구가 있는 후보를 더할 수 있다. 버스가 이미 들어 있어 `refreshBus`는 건너뛴다.
- 대중교통 캐시 키는 `tw3|…`(Transitous 도입 시 `tw2`에서 올림). 예전 공유 링크의 `tw2` 경로는 `sharedKey`로 옮겨 받는다.

## 역 시간표 페이지 (timetable.html)

- 구간의 [시간표] 버튼 → 화면 안 작은 창(#ttDlg, 폰은 아래에서 올라오는 시트)에 iframe으로 `timetable.html?stop=&route=&dir=&date=&at=&name=&line=&color=`. Transitous `/api/v6/stoptimes?stopId=…&time=…&n=500`을 `pageCursor`로 이어 받아 하루(03:00~다음 날 03:00) 출발을 모으고 routeId·directionId로 거른다. 한 역(부모 역)의 모든 노선이 섞여 오므로 routeId 필터가 필요하다.
- Transitous 구간 step에 `stopId`, `routeId`, `dirId`를 저장한다(이때 대중교통 캐시 키를 `tw4`로 올림).
- 이름은 "光が丘 Hikarigaoka"처럼 로마자가 같이 오므로, 한국어 사전에 없으면 `N.romajiKo`(헵번 로마자 → 가나 → 한글)로 만든다. 앱은 `learnFromRomaji`로 learned 이름 사전에 저장해 다른 화면과 시간표 페이지가 같이 쓴다.
- 캐시: 묶인 경로의 다른 편(`times[].paths`)도 polyline으로 압축해야 한다. 압축 안 하면 localStorage가 넘쳐 다른 일차 경로가 지워지고 다시 조회됐다.
- Transitous에는 JR이 두 피드로 온다. 하나는 이름·기호·역 번호가 있고(JR総武快速線, JO, stopCode), 다른 하나(agency "JR")는 routeShortName이 "9441490" 같은 숫자이고 이름·stopCode가 없으며 shape가 되돌아가며 겹친다(8km 구간에 24km). `lineBetween`이 두 역이 같이 지나는 노선을 stations.json에서 찾아 이름을 붙이고, `badShape`(되돌기 2회 이상 또는 역 잇기보다 1.6배+1km 넘게 김)면 지나는 역을 이은 선으로 그린다. 같은 승하차역의 이름 있는 경로가 있으면 숫자 피드 경로는 뺀다. 숫자 피드 구간은 같은 응답의 이름 있는 피드에서 같은 노선 기호(JO 등)의 색·선로 모양(`shapeAlong`으로 두 역 사이만 잘라 씀)·역 번호를 빌려 오고(`collectRefs`), 없으면 JR 공식 색표(`JR_COLORS`)와 역 잇기 선. 운영사는 OSM의 법인명(東日本旅客鉄道) 대신 JR東日本으로 바꿔 공식 마크·로고와 맞춘다.
- 숫자 JR 피드는 열차 한 편마다 routeId가 따로라서 그 routeId로 시간표를 만들면 1편만 나온다. 그 구간의 [시간표]는 이름 있는 쌍둥이 피드의 역(stopId)·노선(routeId)으로 열고, 방향은 같은 노선의 이름 있는 열차가 두 역을 지나는 순서로 정한다(`collectRefs`의 trips). 쌍둥이가 없으면 버튼을 숨긴다. 시간표 페이지는 방향이 없으면 탈 시각에 열차가 있는 방향을, 탈 열차는 같은 분이 없으면 ±3분 안 가장 가까운 편을 표시한다. 대중교통 캐시 키 `tw5`.
- Transitous(MOTIS)는 도착 시각만 최적화한다. 같은 열차가 서는 역 여러 곳이 비슷하게 가까우면 첫 역에서 타서, 열차가 출발지 앞을 되짚어 지나가는 경로가 나온다(호텔→馬喰横山 승차, 열차가 3분 뒤 岩本町 통과). `trimBacktrack`이 첫 승차를 출발지에서 걸어서 80m 이내로 차이 나는 마지막 정차역으로, 마지막 하차를 목적지에 비슷하게 가까운 첫 정차역으로 옮기고(도착이 늦어지지 않을 때만), 바뀐 도보는 OSM 길 모양으로 다시 그린다. 대중교통 캐시 키 `tw6`.
- 구간 하나가 통째로 쓸모없는 경우도 있다(副都心線으로 明治神宮前 → 千代田線 한 정거장 表参道 → 두 역 사이 목적지로 되걸음). `dropNeedlessRides`가 `trimBacktrack` 전에: 마지막 노선의 출발역(갈아타는 역)이 목적지까지 내리는 역과 비슷하게(120m 이내 차이) 가까우면 그 노선을 빼고 바로 걷게 하고(도착이 3분 넘게 늦어지면 안 함), 둘째 노선의 출발역이 출발지에서 첫 노선 출발역과 비슷하게 가까우면 첫 노선을 뺀다. 대중교통 캐시 키 `tw7`.

## 오류 조사 반영 (v117)

- **시각 경계 변환**: 앱 내부 시각은 "일본 현지 시각을 UTC처럼" 둔 밀리초다(`jstMs`). Transitous는 진짜 UTC를 주고받으므로 요청 `time`은 `depMs - JST`, 응답은 `utcToWall`이 모든 `…Z` 시각에 9시간을 더한 뒤 나머지 코드가 쓴다. 이전에는 일본 09:00 대신 18:00 열차를 조회하고 09:xx로 표시하고 있었다.
- **대중교통 캐시 키는 출발 시각별**: `tw8|A|B|2026-12-03T09:00`(`cacheKey(mode, a, b, depMs)`, `pairKey`는 시각 없는 쌍). 같은 구간을 하루 두 번 가면 따로 저장되고, 한 쌍에 최근 4개까지(`TIMES_PER_PAIR`). 2주 지난 항목은 다시 조회. 라우터·버스 설정을 바꾸면 대중교통 캐시를 비운다. 보기 전용 링크는 화면에 보이는 경로(버스 설정·선택·출발편 적용, `times` 제외)를 출발 시각 키로 담는다. 예전(tw2~tw7) 링크는 보기에서만 쌍 키로 대체 사용.
- **기본 선택은 도착 시각 기준**(`arriveMin` = 요청 출발→도착). 가장 빨리 도착하는 후보보다 10분 이내 중 특급권 불필요(`isPaid`: 신칸센·특급·라이너·라피트 등) → 환승 → 지하철 비중 → 도착 순. 같은 열차 서비스의 번호만 다른 편(`エアポート147号`/`165号`)과 같은 두 역 사이 신칸센은 한 후보로 묶는다(`routeKey`). `routeSig`에는 소요시간을 넣지 않는다(출발 시각이 바뀌어도 직접 고른 노선 유지).
- **열차마다 routeId가 다른 피드(jp-japan-rail_)**: 도쿄 밖은 이 피드뿐인 경우가 많다. 이름 있는 쌍둥이가 없으면 시간표는 trip 모드: `timetable.html?stop&via=<내릴 역 stopId>&agency&rc=<노선색>` → `stoptimes?fetchStops=true`의 `nextStops`에 내릴 역이 있는 같은 회사·같은 색 열차. 이 피드는 사철 특급도 운영사 "JR"로 주므로 `TRAIN_OPERATORS`로 보정(라피트 → 난카이). 노선명은 `cleanLine`(`%0a` 뒤 구간 설명, `東武東武` 중복 접두어 제거).
- `lineBetween`은 피드의 노선색과 가까운 OSM 노선을 우선한다. `data/stations.json`은 간토 외에 간사이·삿포로·나고야·후쿠오카·센다이·히로시마·나하도 포함(`tools/build-stations.mjs`에 상자 좌표, 여러 Overpass 응답 병합). Overpass 본 서버가 502/504를 자주 주면 `maps.mail.ru/osm/tools/overpass` 미러가 응답했다.
- 역 번호: `Mb03`(마루노우치 지선)처럼 소문자 포함 허용. 공용 정류장의 다른 노선 번호(도카이도선 승차에 붙은 `JU01`)는 노선 기호와 안 맞으면 버린다.
- 시간표 창: 영업일 03:00~03:00, 자정 뒤 열차는 전날 페이지에 `at=24:30`으로 연다. 페이지는 영업일 끝까지(안전 상한 30). 행선지 약어는 서로 겹치지 않는 가장 짧은 앞부분(`shortNames`). 강조색 위 글자는 밝기에 따라 검정/흰색(`--ink`). 남은 일본어 이름은 위키백과로 찾아 `jrm:names:v2`에 같이 저장.
- ODPT: 03시 전 출발은 전날 영업일의 24시대 열차도 찾는다. 운임 쌍이 없는 다른 요금 체계 환승(지하철↔도덴)은 승차별 운임 합.
- 대체 지도 역: 타일의 역 레이어(`jrm-station-tiles`)를 항상 두고, 역 자료가 있는 0.1° 칸 안에서는 숨겨 자료 레이어(`jrm-station-label`)가 보이게 한다. 경로선은 두 레이어 아래.

## 지도 라벨 한국어 (v119)

- `ko-tiles.js`가 사전·가나·끝말로 못 읽는 이름은 타일의 로마자(`name:ja_rm`, 없으면 `name:latin`)를 토막마다 `N.romajiKo`로 읽는다(`latinKo`: "Kita-6-jo-Higashi 5-chome" → 기타 6조 히가시 5초메, "Taisho Elementary School" → 다이쇼 초등학교). 헵번식이 아닌 토막이 하나라도 있으면(영어 설명문) 통째로 버린다. 가타카나 외래어 이름은 로마자가 영어 단어라 쓰지 않는다. 일본 타일의 `name:latin`은 병음이 아니라 로마자 읽기·영어명이다(2026-12 확인).
- 그래도 못 읽은 이름(poi·place·도로 등)은 워커가 `{ missing }`으로 페이지에 알리고, 페이지가 Worker `POST /translate`로 묶어 보낸다. Worker는 KV(SHARES, 키 `tr:<이름>`)에 먼저 찾고 없으면 Gemini(`GEMINI_API_KEY`) 또는 Workers AI(`AI` 바인딩)로 번역해 저장한다. 둘 다 없으면 501 → 앱은 그 방문 동안 묻지 않는다. 결과는 learned 사전에 넣고 워커에 보낸 뒤 `setTiles`로 타일을 다시 읽어 지도에 반영(`refreshKoTiles`). 경로 카드에서 나중에 알게 된 이름도 같은 방식으로 지도에 반영(`syncMapNames`).
- 역·노선 이름 조회 순서: 사전 → 위키백과 → /translate → Places(역만).
- 도에이 역은 ODPT 공개 자료에 가나가 없고 영문명(Hakusan)이 있어 `data/toei.json` 역 6번째 칸에 넣고 로마자로 읽는다.
- 가나 읽기에서 おお·とお의 두 번째 オ는 쓰지 않는다(오도리, 오사카).
- 千葉는 표기법(어두 ち → 지)과 달리 한국에서 흔히 쓰는 **치바**로 적는다(사용자 요청). 사전, 가나(단어 첫 チバ), 저장된 이름·위키백과·OSM name:ko 모두 `N.fixKo`로 지바 → 치바. 도쿄·교토 등 다른 어두 규칙은 그대로.

## v121~v122

- v121: 옛 캐시 정리 정규식(`tw\d?`)이 현재 키 `tw8`까지 지워 새로고침마다 전부 재조회하던 버그 수정. 정리 대상은 `tw|tw[2-7]`만. 출발 시각이 아직 없는 대중교통 구간은 앞 구간이 올 때까지 조회하지 않는다(`ensureRoutes`의 `earlierComing`). 캐시 키·형식을 바꾸면 브라우저에서 새로고침·일차 전환 후 GET /plan 수를 꼭 센다(OPTIONS 사전 요청은 빼고).
- v122: 공유 링크(`#s=<id>`, `#share=<code>`)는 내 일정에 합치지 않고 **링크별 공간**으로 연다: 저장 키 `jrm:v1:ws:s-<id>` / `jrm:v1:ws:h-<해시>`(`openSharedSpace`, `stateKey`). 해시는 주소에 남겨 새로고침해도 같은 공간. 배너(#wsBanner)에 "내 일정에 복사"(새 id로 내 일정에 추가) / "내 일정으로". 열린 탭에 링크를 붙여 넣으면 hashchange로 다시 시작.
- v122: `lineBetween`이 이름이 달라도 한글 읽기가 같으면 같은 역으로 본다(피드 難波 = OSM なんば). 공통 노선이 없으면(두 노선을 이어 달리는 열차) 같은 운영사의 두 노선 이름으로 붙인다(`南海空港線・南海本線` 등).
- v122: 날짜 탭 가로 스크롤바: Chrome은 `scrollbar-width`가 지정되면 화살표 달린 굵은 기본 스크롤바를 그려 + 버튼과 높이가 어긋났다. webkit 6px 막대, + 버튼은 탭 줄 윗선(36px)에 맞춤.

## 다음 세션 인계 (2026-12-03 기준, v122)

- 사이트: https://ulgeat.github.io/japan-route-map/ (main 브랜치 = 배포). 커밋 작성자 `ulgeat <352942044+ulgeat@users.noreply.github.com>`, 트레일러 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. 사용자 이메일은 커밋·외부 요청에 넣지 않는다.
- 사용자에게는 항상 한국어로 답한다(영어·일본어 금지). 테스트는 Google 지도 요청을 막고 OpenFreeMap으로(공유 Demo Key 한도). 노드에서 Transitous를 부를 때는 User-Agent를 붙여야 한다(없으면 403).
- **번역 Worker (2026-12-03 완료)**: jrm-navitime에 현재 `worker/navitime-proxy.js` 배포, `GEMINI_API_KEY` 설정. `/translate`가 번역하고 KV에 저장(두 번째 요청은 KV에서 0.5초). Worker 코드를 바꾸면 사용자가 대시보드 Edit code에 붙여 넣어 배포해야 한다(클립보드에 복사해 주면 편함). "Update your Wrangler configuration" 안내는 무시해도 됨.
- 간사이 공항 → 난바 파크스 "경로 없음"은 v122 코드로는 재현되지 않았다(여러 날짜·시각 모두 4~5개 후보). 가장 유력한 원인은 v117~v120의 새로고침 재조회 버그로 Transitous 요청이 몰린 것. 다시 생기면 그 구간 카드의 오류 문구와 장소 좌표를 받아 재현할 것. 간사이 공항을 Google 장소로 고르면 섬 가운데 좌표라 역까지 30분 넘게 걷는 경로가 나온다(개선 여지).
- 감사 자료: `C:\Users\chris\japan-route-map-audit` (보고서 2개 + `.audit/` 저장 응답). 재현 스크립트 복사본은 세션 임시 폴더에 있었으므로 새 세션에서는 `.audit/harness.mjs`의 root를 실제 저장소로 바꿔 쓰면 된다.

## v123

- 역 검색: Google의 한국어 역 이름에는 "역"이 없다(難波駅 → "난바", 新宿駅 → "신주쿠"). 그래서 "난바역" 자동완성은 "…난바점" 가게만 준다. 검색어가 역/駅/station으로 끝나고 결과에 역(train/subway/light_rail_station)이 없을 때만 역 종류로 한 번 더 물어 Google 목록 **뒤에** 붙인다(자동완성 `includedPrimaryTypes`, Enter 검색 `includedType: transit_station`). Google 순서는 바꾸지 않는다(사용자 요청: 역을 위로 올리거나 유사도로 다시 정렬하지 않음, 역 자료(stations.json) 후보도 섞지 않음). 역 종류로만 물으면 "우에노"처럼 정작 그 역이 빠지기도 해서 항상 일반 결과가 먼저다. 목록 표시에만 "역"을 붙인다(`stationLabel`).
- 대중교통: Google의 간사이 국제공항 좌표(34.43200,135.23660, 터미널 안)는 Transitous가 거리망에 잇지 못해 긴 도보를 허용해도 결과 0개(100m 옆은 정상). 두 번 다 탈것이 없으면 1.5km 안 가장 가까운 역(stations.json)을 출발·도착으로 다시 묻고, 원래 지점까지는 직선 도보(`walkFromPoints`, `walkMinFor` 시간). OSM 도보 길찾기도 그 지점에서 4.6km로 돌아서 모양은 다시 그리지 않는다.
- 간사이 시간표(jp-japan-rail 등)는 2027-02-28까지만 있다(2026-12-03 확인). 도쿄는 4월에도 있음. 3월 이후 간사이 일정은 "시간표 자료 없음"으로 실패한다.

## v124

- 열차 이름 번역: names.js가 그리스 문자(ラピートβ56号)를 통과시키고, 大和路·関空·紀州路·阪和 단어 추가. 사전에 없는 이름은 Worker `/translate`가 맡는데, 배포된 Worker는 아직 옛 버전이라 `/translate`가 404(2026-12-03 확인) → 앱은 그 방문 동안 번역을 끈다. 사용자가 Worker를 다시 배포하고 GEMINI_API_KEY나 AI 바인딩을 넣어야 한다.
- Worker 번역 모델은 `gemini-3.5-flash-lite`. `gemini-2.5-flash-lite`는 전에 2.5를 쓴 키만 쓸 수 있어 새 키는 빈 결과였다(2026-12-03). 번역이 실패하면 `/translate` 응답에 `error`가 같이 온다(앱은 names만 읽음).
- JR 서일본(jp-japan-rail 피드)은 열차 이름 앞에 노선 기호 글자를 붙인다(`Ｑ大和路快速353号`). `LINE_LETTER`로 기호(Q)를 마크에 쓰고 이름(cleanName)에서는 뺀다. 저장된 경로에도 적용되게 그릴 때 처리한다.
- 노선 기호가 없는 열차(はるか 등)는 빈 동그라미 대신 운영사 로고(`operatorLogoKey`). 이 피드는 회사를 그냥 "JR"로 주므로 승차·하차역 400m 안 stations.json 역의 `…旅客鉄道` 운영사로 어느 JR인지 정한다(역 자료는 필요할 때 한 번 불러오고 다시 그림). 난카이·긴테쓰 등은 로고 파일이 없어 라피트는 마크 없음.

## v125 노선 기호·색 (도쿄 밖)

- `styleRoute`(그릴 때 한 번, `styled: 1`)가 Transitous 경로의 탈것마다 기호(`s.sym`)와 색을 보정하고, 같은 순서의 실선 경로 색도 바꾼다. 저장된 경로에도 적용(재조회 없음). 역 번호·LINE_SYMBOLS·LINE_LETTER로 기호가 있으면 건드리지 않는다.
- 기호 출처: `OFFICIAL_LINES`(JR 서일본 A~W, 오사카메트로 M~P, 센다이 N/T, 난카이 전부 NK, 게이한 KH, 히로덴 노선 번호) → 아니면 두 역이 같이 지나는 OSM 노선의 ref/colour(`lineBetween`) → 다른 회사 선로로 직통하는 열차(사카이스지선→한큐, 메이테쓰 공항선→본선)는 탄 역의 같은 회사 노선(내린 역도 역 자료에 있을 때만: 삿포로 노면전차 すすきの가 지하철 N으로 잡히던 것 방지).
- 이름에 두 노선이 든 경우("JR京都線・JR宝塚線", OSM ref G는 잘못)는 두 역이 같이 지나는 노선들의 ref 다수결.
- 색: 피드 색이 없거나 기본색(#5b7db1)이면 공식/OSM 색, OFFICIAL_LINES에 색이 있으면 피드 색과 많이 다를 때(hexDist ≥ 90)도 공식 색.
- 이름 붙은 열차(はるか, 신칸센)는 노선 기호가 없다 → 운영사 로고(JR만 파일 있음). 오키나와 모노레일·히로시마/삿포로 노면전차 "열차"(역 자료에 없음)는 마크 없음.

## v126 공식 노선 마크·로고 (도쿄 밖)

- Commons에서 받은 노선 마크 107개(`icons/lines/`): JR 서일본 긴키 A~W(`jrw-`), JR 도카이 CA·CE·CF·CG·CI·CJ, JR 규슈 JA~JK, 오사카메트로, 교토·고베·나고야·삿포로·후쿠오카 지하철, 긴테쓰 A~Z, 메이테쓰 2글자, 한신 HS, 게이한 KH, 한큐(노선별 3종), 난카이(본선·공항선·고야선·센보쿠선 그림). 운영사 로고 17개(`icons/operators/`). 출처·라이선스는 각 CREDITS.md(CC BY-SA/BY는 저작자 표기). Commons는 연달아 받으면 429 → Retry-After만큼 기다려 다시.
- `lineIconKey`: `REGION_ICON_SETS`(운영사 + 기호, 한큐·난카이는 노선 이름으로 파일)를 먼저, 그다음 도쿄 `LINE_ICON_SETS`. 피드의 "JR"은 `jrNear`로 어느 JR인지 정한다. JR 동일본 마크는 다른 JR(규슈 JA 등)에 쓰지 않는다. JR 서일본 긴키 글자는 탄 곳이 긴키 상자 안일 때만(히로시마·오카야마도 같은 글자를 씀), 좌표가 없으면(역 카드) 노선 이름으로.
- `ICON_COLORS`: 각 마크 파일에서 읽은 주 색. `styleRoute`(STYLE_VER 2)가 마크가 있는 탈것의 칩·지도 선 색을 마크 색으로 맞춘다(hexDist ≥ 40일 때). 도쿄 마크는 대상 아님.
- 센다이 지하철·히로시마 노면전차·오키나와 모노레일은 노선 마크 파일이 없어 그린 동그라미(센다이) 또는 운영사 로고.

## v127

- v123의 "가까운 역에서 다시 찾기"가 양쪽 끝을 한꺼번에 옮겨, 멀쩡한 도착지(난바)까지 역→목적지 직선 도보가 됐다. 이제 출발지만 → 도착지만 → 양쪽 순서로 시도.
- 첫·마지막 도보가 OSM에서 크게 돌면(거리 > 직선 × 1.6 + 200m; 난카이 난바 → 메트로 난바 408m를 1,132m, OSRM도 1,296m) Google Routes WALK를 그 두 점에 한 번 묻고, 더 짧고 시간도 짧으면 그 모양·시간으로 바꾼다(`shortenLongWalks`, `jrm:gwalk`에 최근 300쌍). 키 없거나 실패하면 OSM 그대로. 새로 조회하는 경로에만 적용(저장된 경로는 캐시 비우기 후).
- 열차 이름 띄어쓰기(names.js `ko` 끝): 한글과 그리스 문자 사이, 이름과 끝의 "N호" 사이 → "라피트 β 56호", "하루카 14호", "야마토지 쾌속 353호".

## v128

- 일차 탭(패널 탭·지도 위 탭)을 우클릭(안드로이드는 길게 누르기)하면 작은 메뉴(#dayMenu)에 "이 일차 삭제" → 누르면 바로 그 일차를 지운다(메뉴가 확인 역할, confirm 없음). 보고 있던 일차는 그대로, 지운 게 보던 일차면 앞 일차로. 일차가 하나뿐이거나 보기 전용이면 메뉴 없음. Esc·바깥 클릭·스크롤·창 크기 변경으로 닫힘. 헤더 휴지통은 그대로(confirm). `deleteDay(day, ask)`.

## v129 지도는 항상 OpenFreeMap

- 사용자 결정: Google 지도 대신 OpenFreeMap(MapLibre). `init`이 키와 상관없이 `startFallbackMap`(OFM → 실패 시 SVG). Google 키는 장소 검색(Places REST `searchText`·autocomplete), 장소 정보, 도보·자동차 경로(Routes), 긴 도보 보정에만 쓴다. Maps JavaScript 스크립트는 불러오지 않는다(`searchGoogle`도 REST만). `GoogleMapView`·`startGoogleMap`·`loadGoogleMaps`는 남겨 두었지만 호출되지 않는다.
- 위의 "Maps Demo Key 한도" 절의 지도 로드 한도는 이제 해당 없음(Places·Routes 한도는 그대로).

## v130 역 운영사 마크 (수정본 `japan-route-map-osm-20261203`의 「운영사 마크 적용 방법.md」대로 병합)

- `operator-catalog.js`(`window.JRMOperatorCatalog`, 회사별 id·별칭·마크 경로·출처) + `operators.js`(`window.JRMOperators.identify(name)`, `stationOperators(st, data)`)를 app.js보다 먼저 불러온다. 옛 `OPERATOR_LOGOS` 정규식 목록은 없앴다. 마크 이미지는 수정본 `dist/icons/operators/`(본사 로고 + `marks/` 156개, 출처는 그 CREDITS.md)로 바꿨다. v126에서 넣었던 osakametro·kyotosubway 등 중복 로고는 지웠다(해석기는 osaka·kyoto·nagoya·fukuoka·sendai·okinawa·jrq를 씀).
- 역 자료는 `data/stations-national.json`: stations.json의 2,724역·325노선(같은 인덱스) + 국토교통성 N02의 전국 역(노선 `[]`, 운영사만 st[6], 출처 st[7]) = 9,219개. 운영사 189종 중 188종에 마크, 미확인 역 111개. 생성 도구는 수정본 폴더의 tools에 있다. `data/stations.json`은 tools/build-stations.mjs 산출물로 남겨 둠.
- 노선 없는 전국 지점(공항 터미널 안 셔틀 정류장 등)이 기존 로직을 흔들지 않게: `nearStation`(공항 재시도)과 직통 열차 운영사 노선 판정은 노선이 있는 역만 본다. 노선 기호·색 결과는 v126과 같음(감사 응답 전체 비교).
- 지도: 역 이름 아래에 그 역의 모든 운영사 마크(개수 제한 없음, 네 개마다 줄바꿈), 미확인은 "?", 마크 없는 회사는 이름 배지(`fallbackOperatorImage`). 마크 파일은 합쳐 4.7MB(사진을 품은 SVG 몇 개가 각 680KB)라 수정본처럼 한꺼번에 받지 않고, z13.5 이상에서 화면 안 역의 마크만 moveend마다 받아 `addImage` 후 source를 다시 setData(`addOperatorLogos(map, ops)`). 받지 않은 마크 이름은 feature에 넣지 않는다(이미지 없음 경고 방지).
- 역 카드: "운영사" 목록(마크 + 이름)을 항상, 노선·구내도는 노선이 있을 때만. 경로 카드의 회사명 글자는 기존대로 `koOf` 한국어, 로고만 해석기(`knownOnly`, 모르는 회사는 배지 없음). 노선 기호 없는 열차의 운영사 로고(`operatorLogoKey`)도 해석기의 로고 경로.

## v131 렉: 번역 때마다 지도 타일 전체 재로드

- 번역 Worker가 켜진 뒤(2026-12-03 오후) 새 동네를 볼 때 번역 묶음(120개)이 1.5초마다 오고, 묶음마다 `refreshKoTiles`가 `setTiles`로 화면의 타일을 전부 다시 읽었다(30초에 7번). 이제 묶음이 더 오는 중이면 미루고(`mapNamesPending`), 지도가 움직이는 중이면 moveend 뒤로, 최소 10초 간격, 계속 오더라도 20초 안에는 한 번(`KO_REFRESH_MAX_WAIT`). 측정: 둘러보기 30초 7회 → 1회, 한곳 40초 대기 1회.
- 한 방문에서 이미 물어본 이름은 다시 묻지 않는다(`mapAskedNames`; 번역 못 한 이름이 재로드마다 다시 요청되던 것).
- v129→v130(전국 역 9,219개, 역 마크)은 헤드리스 측정에서 지도 idle 시간·롱태스크·일차 전환 모두 차이 없음.

## v132 지도 끊김: 한글·일본어 글리프를 서버에서

- 사용자: "지도 끌기·확대에서 끊김". 실제 GPU(Iris Xe) 헤드리스로 프레임 측정: 이미 본 곳은 60fps, **처음 보는 곳을 확대할 때** 한 프레임 250~570ms 멈춤. CPU 프로파일: MapLibre의 로컬 CJK 글리프 생성(TinySDF, `measureText`·`getImageData`·`_drawGlyph`)이 메인 스레드를 점유. 한국어+일본어 두 줄 라벨이라 새 글자가 많다. 역 레이어·전국 역 데이터·타일 역 레이어 껐다 켜도 차이 없음.
- `new ml.Map({ localIdeographFontFamily: false })` → 글리프를 OpenFreeMap 글꼴 서버(한글·한자·가나 범위 제공, 범위당 ~190KB, gzip, 7일 캐시)에서 받아 워커가 처리. 최악 프레임 567 → 117ms, 오사카·교토는 끊김 없음. 첫 방문 글리프 다운로드 0.76MB → 약 4.8MB(이후 캐시). `?glyphs=local`이면 예전 방식(비교용).
- 측정 스크립트 요령: GPU 사용은 puppeteer `args: ['--use-angle=d3d11', '--enable-gpu']`, rAF 간격으로 50ms 넘는 프레임을 센다. 'idle'을 기다릴 때는 시간 상한을 둘 것(가끔 안 옴).

## v133 렌더링 최적화 (사용자가 준 분석 4항목 적용)

- 역 마크: `icons/operators/sprite.png`+`.json`(로고 189개를 36px 높이로 한 장에, 426KB; `tools/build-marks.mjs`로 생성, puppeteer-core 필요)을 한 번 받아 `addImage`. 역 GeoJSON은 마크 이름까지 넣어 **한 번만** 만들고 moveend의 `loadMarks`/`setData`는 없앴다(v130의 이동마다 전국 9,219역 재배치가 원인). 스프라이트에 없는 마크만 SVG로 따로.
- 글리프: 기본값을 다시 로컬(`localIdeographFontFamily: 'sans-serif'`)로. 사용자: 멈춤보다 "그려지는 게 느린" 것이 문제 — 서버 글리프는 새 글자 범위를 받아야 라벨이 나온다. `?glyphs=server`로 비교 가능.
- 전국 자료(`nationalCoverage`)가 있으면 타일 역 레이어(`jrm-station-tiles`)와 `stationCover`의 `within` 필터를 만들지 않는다.
- 번역 후 타일 재로드는 v131 그대로(멈춘 뒤, 10초 간격, 20초 상한).
- 측정(새 구역 8곳을 z16으로 이동해 idle까지, 실제 GPU·175% 배율): 한국어 라벨 타일 처리(`jrmko://` 재작성 + 스타일)가 있으면 총 23~25초, `?ko=off`(원본 OpenFreeMap)면 11~15초. 번역을 막아도 같고, ko 작업자를 3개로 늘려도 같아서(계산량이 병목이 아님) 풀은 넣지 않았다. 네트워크 편차가 커서 재작성과 스타일 중 어느 쪽인지는 아직 못 가림. `?ko=off`는 비교용으로 남김.

## v134 한국어 라벨 범위 축소 (사용자 선택 "(가)")

- `ko-tiles.js`가 `place`·`transportation_name`(motorway·trunk·primary·secondary만)·`water_name`·`waterway`·`aerodrome_label` 레이어에만 `name:jrm`을 붙인다(`KO_LAYERS`, `BIG_ROADS`). 가게·음식점 등 `poi`는 일본어 그대로(타일에 원래 name:ko가 있으면 그것은 나옴). 역 이름은 앱의 역 레이어가 그리므로 영향 없음.
- 측정(실제 OpenFreeMap z14 타일 4장 — 신주쿠·시부야·난바·우메다): 타일당 재작성 62.0ms → 13.4ms, 번역 서버로 보낼 이름 2,476 → 47. 새 구역 그리기 시간은 `?ko=off`와 비슷해짐(네트워크 편차가 커서 그 측정은 참고용).

## v135 노선 기호·색 빈틈 메우기

- 점검 방법: stations-national.json의 노선 325개를 경로 step처럼 만들어(`JR`+이름, 회사, 흰색) `styleRoute`·`lineSymbol`·`lineIcon`을 돌려 센다. 결과: 공식 마크 97→223, 그린 글자 마크 8→71, 기호 없음 220→31(원래 기호 없는 노선: 소토보선·나리타선·지바 모노레일·오키나와 모노레일 등), 색 없음 0. 감사 응답 전체 결과는 변화 없음.
- `lineSymbol`: LINE_SYMBOLS 다음에 `osmRef`(같은 이름·같은 회사의 OSM 노선 ref; 이름 앞 "JR" 유무 무시). LINE_SYMBOLS를 먼저 두는 이유: OSM의 `JR常磐線`은 ref가 JL로 잘못돼 있다. 규칙 수정: `常磐快速線`→JJ(사용자 스크린샷: 조반 쾌속선 빈 동그라미), `(?<!西武)有楽町線`, `(?<!新)横浜線`, `(?<!北大阪急行電鉄)南北線`, 추가 `阪急`→HK, `名鉄瀬戸線`→ST, `北大阪急行`→M.
- 색: 마크 색(ICON_COLORS, 도쿄 밖)과 다르면 마크 색. 그 외 색이 없거나 기본색·거의 흰색이면 도쿄 마크 색(TOKYO_MARK_COLORS, 이 경우에만 — 게이큐 KK 마크의 주 색은 파랑이라 이미 있는 색은 덮지 않음) → JR_COLORS → OSM 노선 색 → JR 회사 대표색 → 기본 철도색. `cssHex`가 OSM의 3자리 색(#fc6)도 읽는다. `STYLE_VER` 3(저장된 경로도 다시 보정).

## v136 역 카드 정리 (시나가와역 스크린샷)

- 열차 자체의 마크 `TRAIN_MARKS`: 이름에 成田エクスプレス/N'EX → `icons/lines/jr-NEX.svg`(Commons PD 역 표지). 노선 기호보다 먼저(`lineIconKey`), 칩에서는 흰 판(`pill-op`) 위에.
- OSM 운영사 칸에 노선 이름이 든 8개 노선(東海道・伊東線, 池袋線系統, 名鉄線路線, 川越線 …)을 `loadStations` 때 `fixLineOperators`로 고친다: 西武→西武鉄道, 名鉄→名古屋鉄道, 都電→東京都交通局, 그 밖(JR)은 그 노선 역들의 다른 노선 중 가장 많은 `…旅客鉄道`.
- `companyKo`는 JR 회사를 브랜드로(東日本旅客鉄道 → JR東日本 → "JR 동일본", "동일본여객철도" 아님).
- names.js: 久里浜 구리하마, 根岸 네기시.

## v137 신칸센 마크, 역 카드 이름 갱신

- 열린 역(장소) 카드는 `render()`에 포함되지 않아, 이름 조회(위키백과 → /translate)가 끝나도 한자 그대로였다("JR宇都宮線"). `runNameLookup` 끝에서 `renderPlaceCard()`. 번역 Worker는 宇都宮線에 빈 결과, 위키백과는 우쓰노미야선. names.js에 宇都宮 추가.
- `trainMark(s)`(TRAIN_MARKS 대체): N'EX, 그리고 신칸센(`s.highspeed` 또는 이름에 新幹線) → `icons/lines/shinkansen-{jre,jrc,jrw,jrk,jrh}.svg`(Commons, CC BY-SA 4.0). 회사는 노선 이름(東海道/山陽/九州/北海道) → 열차 이름(のぞみ·ひかり·こだま=JR도카이, みずほ·さくら·つばめ·かもめ=JR규슈) → 탄 곳의 JR 회사 → JR 동일본.

## v138 이름 조각이 긴 문서 제목을 받던 문제 (닛포리·도네리 라이너)

- `日暮里・舎人ライナー`가 "닛포리·도쿄도 교통국 닛포리·도네리 라이너"로 나왔다: 조각 "舎人ライナー"의 위키백과 검색이 "東京都交通局日暮里・舎人ライナー" 문서에 걸려 그 한국어 제목을 받았다. `wikiSearchKo`는 이제 찾는 이름에 ・가 없는데 문서 제목에 ・가 있으면 버린다. 이미 저장된 이런 이름(일본어엔 ・ 없고 한국어엔 ·)은 불러올 때 지워 다시 찾게 한다. names.js: 舎人, 東京都交通局(노선 이름 앞, "도쿄도 교통국 ").
- 역 카드 `stationLines`: 회사 이름을 두 번 떼고(京成電鉄 京成本線 / 京成本線) 끝의 열차 종별(通勤·快速·快特 …)도 떼어 같은 노선은 한 줄, 가장 짧은 이름으로. 키에 회사를 넣어 다른 회사의 "本線"끼리 합쳐지지 않게.
- OSM `JR常磐線`의 ref JL(각역정차, 닛포리·우에노에 안 섬)을 `fixLineOperators`에서 JJ로.

## v139 이름 번역 일반화, 마크 간격

- 일본어 회사 이름이 그대로 나오던 곳(역 카드 운영사 목록 `op.label`, 구내도 링크 `L.op`)을 `koCompany(ja)` 하나로: JR은 브랜드(JR 동일본), 그 밖은 `koOf`(사전 → 위키백과 → /translate, 찾으면 카드 다시 그림). 지도 역 클릭 이름도 `koOf`. 점검: 큰 역 12곳(신주쿠·시부야·우에노·이케부쿠로·요코하마·오미야·나고야·교토·난바·덴노지·하카타·센다이) 카드에서 괄호 원어(.ja) 밖 일본어 0.
- names.js: "…전철/철도/교통국" 바로 뒤에 한글이 이어지면 띄움(오다큐 전철 오다와라선), "철도선"은 붙임.
- CSS: 역 카드 노선 목록에서 그린 글자 마크(.lmark)의 전역 margin-right 7px 때문에 글자 마크 옆 이름만 멀었다 → 목록 안에서는 0, 두 글자(.sq) 마크는 폭 자동.

## v140 마크 없는 노선 0

- 역 카드·핀 카드의 노선 마크(`lineBadge(L, station)`)도 경로 카드와 같은 `lineMark` 순서: 열차 마크(N'EX·신칸센) → 공식 노선 마크 → 기호로 그린 마크 → 운영사 로고(해석기) → 노선 이름 첫 글자(`drawnMark`, 빈 동그라미 없음). `lineStep`에 역 좌표를 넣어 지역 규칙·JR 구분에 쓴다.
- `areaSymbol`: 東北本線은 북위 37° 남쪽(上野~黒磯)이면 JU, 센다이 쪽은 기호 없음(→ JR 동일본 로고).
- 신칸센: Commons의 공식 마크는 회사별 5종뿐(역 표지도 회사별). 10개 노선을 회사로: 東北·上越·山形·秋田(+はやぶさ·こまち·つばさ…) JR동일본, 北陸(かがやき·はくたか·あさま)은 138.27°E(上越妙高) 동쪽 JR동일본·서쪽 JR서일본, つるぎ JR서일본, 東海道 JR도카이, 山陽 JR서일본, 九州·西九州 JR규슈, 北海道 JR홋카이도.
- 점검(stations-national 노선 325개를 각자의 첫 역에 놓고): 공식 마크 222, 기호 마크 67, 운영사 로고 34, 첫 글자 2, 빈 마크 0.

## v141 라벨은 경로선 위

- 경로선(jrm-casing·jrm-solid·jrm-dots)을 스타일의 **첫 symbol 레이어 아래**에 넣는다: 도로·건물 위, 모든 라벨(도로 번호, 지명·가게·건물 이름, 역 이름·마크, 출구) 아래. 전에는 역 레이어 아래에만 넣어 다른 라벨을 가렸다. 핀은 HTML 마커라 항상 위.
- v142: OpenFreeMap 스타일은 다리(bridge_*)·건물(building)·경계(boundary_*)를 첫 라벨 뒤에 둔다 → v141 방식으론 건물·고가도로가 경로선을 덮었다. 이제 경로선은 마지막 바탕(비-symbol) 레이어 바로 뒤, 그 앞에 있던 라벨들은 `moveLayer`로 경로선 위로. 검증: 경로선 위 바탕 레이어 0, 경로선 아래 라벨 0.

## v143 렌더링 최적화 2 (사용자 선택 1·2·3·4·6·9·10)

- `maxTileCacheSize: 200`. 건물 레이어 `fill-outline-color` 제거.
- ko-tiles.js 작업자 캐시: 원본 타일(최근 120개)과 재작성 결과(최근 80개, 이름이 들어오면 비움). 번역 반영 재로드·같은 타일 재요청·미리 받은 타일은 네트워크 없이.
- 미리 받기(`prefetchAhead`): moveend마다 방금 이동(120px 이상, z12+)과 같은 방향·거리 앞쪽에서 새로 보일 타일 최대 6개를 작업자 원본 캐시로. 같은 방향 8번 끌기 측정: 다 그려질 때까지 합계 12.5~22.5초 → 6.3~10.3초. `?noprefetch`로 끌 수 있음(비교용).
- 역 레이어를 정적 벡터 타일로: `tools/build-station-tiles.mjs`(npm i --no-save geojson-vt@3 vt-pbf@3)가 `data/station-tiles/12/x/y.pbf` 2,380개(752KB)와 `index.json`(타일 키, maxOps, 운영사 190곳)을 만든다. 이름(ko)·마크(o0…)·환승 여부(major)를 빌드 때 계산(fixLineOperators와 같은 보정 포함) → 브라우저는 시작 때 9,219역의 운영사 해석·GeoJSON 타일링을 하지 않는다. `jrmst://` 프로토콜은 index에 없는 타일(바다 등)을 요청 없이 빈 타일로. 타일이 없으면 예전처럼 GeoJSON(buffer 64). 역 데이터나 operators/names를 바꾸면 이 도구를 다시 돌릴 것.
- 역 레이어 두 개: `jrm-station-major`(z12~14, 노선 또는 운영사 2개 이상만), `jrm-station-label`(z14~, 전부). 이름은 원래 z14부터.
- 측정은 네트워크 편차가 커서(같은 조건 기준이 12.8~28.4초) 새 구역 순간이동 테스트로는 차이를 못 가림. 같은 회차 비교로 v143이 같거나 빠름.
- v144: 같은 회사가 데이터에 여러 표기("東京地下鉄", "Tokyo Metro")로 있어 회사 이름이 섞이고(Tokyo Metro / 도쿄메트로) 같은 노선이 두 줄로 나왔다. `koCompany`는 operators.js가 아는 회사면 그 한국어 이름, `stationLines`의 묶음 키는 `companyKey`(operators.js id). 큰 역 12곳 카드에서 영어 회사명·중복 노선·괄호 밖 일본어 0.

## v145 노선 전체 보기, 일정 구간 강조

- 노선 모양·역 순서 `data/line-shapes.json`: `tools/build-line-shapes.mjs <overpass 응답들>`이 stations-national.json 노선(같은 인덱스, build-stations.mjs와 같은 접기 규칙)마다 OSM 선로(way별 polyline, 약 8m 단순화)와 운행 순서 역 목록(정차역이 가장 많은 route; 노선 역의 70% 미만이면 가까운 역끼리 이어 순서를 만듦)을 만든다. Overpass 질의는 도구 머리말에 있다(`out geom`, 상자는 build-stations.mjs와 같음). kumi 미러는 오류를 HTML 200으로 주니 JSON인지 확인할 것. MLIT N02는 노선 이름이 OSM과 달라(「3号線銀座線」) 짝짓기가 어렵고 OSM으로 충분해서 쓰지 않았다. 처음 노선을 열 때만 받는다.
- 역 카드의 노선 줄(`.pc-line-link`)이나 검색의 노선 결과 → `showLine(idx, from)`: 장소 카드 자리에 노선 카드(`lineCard`: 마크, 이름, 회사, 운행 순서 역 목록 — 역을 누르면 역 카드, 뒤로 버튼으로 노선 카드), 지도는 노선 색(`lineColor`, 마크 색 우선)으로 `jrm-line` 레이어에 그리고 카드 오른쪽에 맞춰 fitBounds. 노선을 보는 동안 일정 경로선은 옅게(0.25). 닫기·다른 장소 열기로 지움.
- 노선 검색(`lineMatches`): 한국어·일본어·기호(JY) 이름, 정확히 같음 > 앞부분 > 포함, 회사+이름으로 중복 제거, 최대 4개. 검색어가 선/線/line으로 끝나면 Google 결과 앞, 아니면 뒤(Google 순서는 그대로). OSM의 운행 계통 변형(끝이 新·区間 등, ・가 2개 이상)은 뺀다. Google 요청이 실패해도 노선 결과는 나온다.
- 역 장소 카드에는 위키백과 사진을 넣지 않는다(사용자 요청): 지도 역(`p.station`)·자동완성 유형이 역이면 받지도 않고, 카드에서 `stationFor`·유형으로 역이면 그리지 않는다.
- 일정의 열차 줄(`.hl-able`)을 누르면 그 구간(leg)을 강조하고 지도를 그 구간에 맞춘다(`highlightLeg`, 경로선 feature의 `leg` 속성). 다시 누르기·Esc·지도 빈 곳 클릭으로 해제. 다른 일차로 가면 자동 해제.
- v146(사용자: "다른 건 흐리게 하는 게 아니라 있는 걸 더 강조"): 다른 구간은 건드리지 않는다. 지도는 고른 것을 `jrm-hl-glow`(노선 색 번짐)·`jrm-hl-casing`·`jrm-hl-solid`(굵게)로 위에 한 번 더 그린다(`routeStyle`이 필터만 바꿈). 목록은 고른 열차 줄에 노선 색 테두리·옅은 바탕(`--ride`, 어두운 노선 색도 보이게 글자색을 섞음), 왼쪽 노선 막대를 넓게.
- v147(사용자: 도보 강조가 이상함, 환승은 누른 그 구간만): 강조 단위는 구간(leg)이 아니라 **탄 것 하나**(`highlightRide` = `rideKey(leg.key, k)`). 그 구간의 k번째 탈것 = 경로의 k번째 solid 선(styleRoute와 같은 대응), renderMap이 선마다 `ride` 속성을 붙인다. 도보는 강조하지 않는다(v146의 도보 번짐·큰 점 레이어 삭제).

## v148 도보 점, 역 번호, 노선 색 (사용자 스크린샷 3장)

- **도보 점선**: MapLibre의 `line-dasharray`([0, 2], 둥근 끝)는 정수 줌 기준으로 깔리고 사이 줌에서 늘어나서 z16.5 같은 줌에서 점이 길쭉한 대시가 됐다(전부터 그랬음, z16/16.5/17 비교로 확인). `jrm-dots`를 symbol 레이어로: SDF 동그라미 이미지 `jrm-dot`를 `symbol-placement: line`, 화면 간격 고정(`symbol-spacing` z10 6px → z15 10px, 크기 3→5px)으로 찍는다. 투명도는 `icon-opacity`.
- 같은 길로 왔다 가는 도보(장소에 도착한 길로 다시 나감)가 두 줄로 겹쳐 점이 어긋나 뭉쳐 보였다 → `oneWalkPerStreet`(renderMap, 그리기만): 뒤 도보에서 앞 도보 7m 안으로 15m 넘게 겹치는 부분을 뺀다.
- **역 번호**: 직통 운행 끝 역은 피드가 다른 회사 번호를 준다(한조몬선 渋谷 DT01, 押上 TS03, 도자이선 西船橋 TR01). 오사카 메트로 피드는 번호가 아예 없다. `tools/build-station-codes.mjs`가 Wikidata P296(CC0)로 `data/station-codes.json`([lat, lng, "Z01 G01 F16 DT01", 이름], 4,281역)을 만들고, `loadStations`가 같이 받아 `stationsData.codes`. `styleRoute`(STYLE_VER 4)가 번호 없는 승하차역에 `codeNear(sym, coord, ride, name)`: 그 노선 기호의 번호를 가진 항목 중 이름이 같으면(읽기 비교, 운영사 접두 허용) 800m, 아니면 150m 안 가장 가까운 것. JR 서일본 승차는 "JR-" 붙은 번호만(교토 B01은 긴테쓰), 그 밖은 안 붙은 것만. 피드 번호 검사 `fits`는 기호가 같거나 지선 소문자(Mb)만 통과(TR01을 T선에 붙이지 않음). 감사 응답 533개 승차: 바뀐 건 번호 추가뿐(252개), 기호·색 변화 0. 大通(도자이선)은 Wikidata 항목에 번호가 없어 비워 둠(옆 역 T10을 붙이지 않게 150m 제한).
- **노선 색**: 노선 카드 색이 OSM 색이라 경로 카드와 달랐다(N'EX 색 없음 → 기본 파랑, 常磐線 #0000FF, 横須賀線 남색). `tools/build-line-shapes.mjs --trips <파일들>`: Transitous `/api/v1/map/trips`(상자 0.4° 이하, 아니면 422)의 열차 구간을 두 역이 같은 노선에 매칭해 색 투표 — 이름이 기호면 OSM ref와 같을 때 3표(도쿄 통합 피드, 공식 색), 이름이 노선명에 들어 있으면 1표, 기호 없는 노선은 도쿄 피드의 tripId 노선(JR-East.Sotobo)이 대부분 그 노선 역 사이를 달리고 다른 노선(같은 이름 제외)에 그만큼 달리지 않을 때. 결과 `c`(130개 노선). 앱 `lineColor(idx, st)` = 그 색(없으면 OSM)을 승차처럼 `styleRoute`에 통과시킨 색 → 경로 카드와 같은 색. 도쿄 밖은 피드가 열차 번호뿐이라 마크 색·공식 표(OFFICIAL_LINES)로. 색 자료가 어디에도 없는 10개 노선(디즈니 리조트 라인, 한카이 전차 등)은 기본색.
- `JR_WEST`에 アーバンネットワーク(OSM 일부 노선의 운영사 칸) 추가, OFFICIAL_LINES에 北大阪急行(M, 御堂筋線 빨강).
- 남은 것: N'EX처럼 갈래가 여러 개인 노선은 역 목록이 갈래끼리 섞인다(가장 긴 운행 순서에 나머지를 끼워 넣는 방식의 한계).

## 프로토타입: 역 상세지도 (브랜치 proto/station-detail, 미배포, 로컬 http://localhost:8767)

- 자료: 수정본(`japan-route-map-osm-20261203`)의 OSM 구내 자료 타일(Geofabrik 2026-12-01, 전국 9,219역 반경 600m, z14 타일을 4×4 gzip 묶음 2,590개, 합계 8MB + 색인 219KB(gzip 75KB))를 `data/station-detail/`로(우리 `data/station-tiles/`는 역 라벨 타일이라 경로를 바꿈). 읽기는 수정본의 `station-tiles.js`(+ `station-tiles-worker.js`: 다운로드·압축 해제·Cache API 64묶음) 그대로, `jrmstation://` 프로토콜.
- **그리기는 새로**(`station-detail.js`; 사용자: 원본이 못생겼다 → 네이버 지도처럼). 역 몸체를 노선 색 한 덩어리로: 승강장(면·선)을 옆 선로의 노선 색으로(자료에 색은 선로에만 있어 브라우저에서 `lineColours`: 승강장 중심에서 40 m 안 가장 가까운 색 있는 선로, 통로·계단·구내 공간은 250 m 안 가장 가까운 승강장 색 → `setFeatureState({lc})`, 소스 `promoteId: 'osm'`; 못 찾으면 파랑 #3b82d6), 승강장 0.85 + 흰 테두리(신주쿠처럼 나란한 승강장 구분), 통로는 같은 색 선, 구내 공간은 그 색 12%. 선로는 노선 색 가는 선. 승강장 번호 "5·6번선" 흰 글씨(`index-of`/`slice`로 ; → ·). 출구: 번호마다 캔버스로 그린 배지 이미지(`exitBadge`, `styleimagemissing`로 처음 필요할 때; 페이지 글꼴 Pretendard 700, 화면 배율 PR, 글자 정확히 가운데; 두 글자까지 노란 원, 그보다 길면 캡슐; 얇은 테두리 + 옅은 그림자; 앱의 빈 이미지 대체 처리기는 `jrm-sd-x:`를 건너뜀 — 안 그러면 1×1 빈 그림이 먼저 들어가 배지가 안 보였다). 일본어 번호는 짧은 한국어로(`exitText`: 北口→북, 南口2→남2, 北7→북7, EV専用→EV, 괄호·앞의 영어 건물명 제거), 閉鎖中은 회색 배지. 팝업 제목도 한국어로만 만든다(OSM label은 "新宿駅A1出入口" 같은 일본어가 많음). **항상 그림**(allow-overlap; 전에는 가게 라벨과 겹치면 빠져 오모테산도 5개 중 3개만), 번호 없고 연결된 출구는 노란 점(z17.6+). 시설(z18+): 회색 원 + 흰 그림(엘리베이터·에스컬레이터·계단·개찰), 엘리베이터 칸 회색. 라벨 레이어는 맨 위(`ON_TOP`; `top`이 비면 기본값 `under`로 떨어져 경로선·가게 아이콘 아래로 갔던 버그). z16.4~ 서서히. 층 버튼(오른쪽 세로): 고른 층 진하게, 층 정보 없는 것 0.55, 다른 층 0.2. 출구·시설 클릭 → 팝업(층·휠체어). 역 카드 "역 상세지도 보기"(z18.3).
- 배경지도 정리(z17+ 겹침): `tunnel_path_pedestrian` maxzoom 17, 도로 번호 상자(`highway-shield-*`)에서 class=path(보행로 ref "京王 新宿駅;地下2階;2番線") 제외, `highway-name-path`에서 역 안 이름(駅·番線·階·改札·出口…) 제외, 우리 `jrm-exits` 숨김.
- 측정(실제 GPU, 신주쿠·도쿄역·우메다 z14→18 확대, 같은 조건 2회씩): 50 ms 넘는 프레임·다 그려지기까지 시간 상세지도 켬/끔 차이 없음(3.7~4.2 s 둘 다). 다운로드: 큰 역 하나에 그 묶음+주변 150~330 KB, 색인 75 KB 한 번. 붙여 준 분석의 "z15~17 15~30% 지연"은 재현되지 않음.
- 확인한 사실: GitHub Pages는 HTTP Range 지원(206) → PMTiles로 바꿀 수 있음(지금 묶음 방식도 충분).
- 최적화(사용자가 붙여 준 분석 검토, 측정 후): 역 색은 브라우저 계산 대신 **자료에 구움** — `tools/bake-station-detail-colours.mjs`(npm i --no-save @mapbox/vector-tile@1 pbf@3 vt-pbf@3)가 전국 묶음을 풀어 승강장(40 m 안 색 있는 선로)·통로·계단·구내 공간(250 m 안 승강장, 아니면 120 m 안 선로)에 `lc`를 넣고, 바뀐 묶음은 새 해시 이름으로 저장·manifest 갱신(색 있는 승강장 1,729개 — 나머지는 OSM 선로에 노선 색이 없는 작은 역; 112묶음 다시 씀). `station-tiles.js`의 manifest 주소 `?v=lc1`. 앱은 `['get','lc']`만 읽음(`lineColours`·`setFeatureState`·`promoteId` 삭제 → 처음 그릴 때 기본 파랑에서 노선 색으로 바뀌던 깜빡임도 없어짐). 층 목록은 승강장·통로 2개 레이어만, 300 ms·움직이는 중엔 안 함. 구내 공간 레이어는 z15부터 켜고 z16.4까지 투명(확대 중에 타일을 미리 읽게). 출구 배지는 측정 캔버스 하나를 재사용하고 흐림 그림자 대신 옅은 바깥 원. 상세지도가 켜지면 `jrm-exits`를 아예 만들지 않음. 측정(신주쿠·도쿄역 z17.5 이동·확대 16번): station-detail.js와 그 호출(setFeatureState·queryRenderedFeatures) 약 50 ms → 3 ms, 최악 프레임 33~84 → 17 ms. KO_LABEL 범위 축소 제안은 앞서 측정에서 효과 없어 넣지 않음.
- 노선 표시·JR 색·출구 통일(사용자: 네이버처럼 구내도에 무슨 노선인지, 번호 없는 출구도 같은 크기·같은 줌, 노선 모르면 JR 회사 색): `bake-station-detail-colours.mjs`가 (1) 색 있는 선로가 없는 승강장은 400 m 안 JR 역(stations-national st[6]의 jre·jrc·jrw·jrq·jrh·jrs)의 회사 색(JR_BRAND_COLORS와 같음)으로, (2) 승강장마다 500 m 안 역들의 노선 중 승강장 색과 가장 가까운(hexDist < 70; 노선 색은 line-shapes `c` 또는 OSM) 노선 인덱스를 찾고, (3) 같은 노선 승강장을 350 m 안끼리 묶어 그 가운데에 점 하나(kind "line", `line` = 노선 인덱스 또는 "jr:<회사>", `lc`)를 넣는다(다시 돌리면 옛 점은 지움). 결과: 배지 3,884개, 색 있는 승강장 1,729 → 7,509 / 11,320. 앱: `jrm-sd-line`(z17+)이 `styleimagemissing`으로 배지 그림(`lineBadge`: 흰 둥근 라벨에 노선 색 원 + 흰 기호, 옆에 한국어 이름) — 기호·이름은 앱의 `detailLineInfo`(경로 카드와 같은 `lineSymbol`·`koOf`, 회사·"전철" 앞말 뗌; JR 회사는 "JR" 원 + "동일본"), 역 자료 전이면 나중에 다시 그림. 번호 없는(연결된) 출구도 같은 노란 원(안에 ↗)·같은 z16.8. 앱의 빈 이미지 대체는 `jrm-sd-` 전부 건너뜀. 한계: 도쿄역 신칸센처럼 JR 회사가 여럿인 역은 st[6]의 첫 JR 회사 색.
- 노선 배지 2차(사용자: 네이버처럼 거의 똑같이, 구내도와 같이 뜨게, 출구 화살표 빼기, 구내도 색과 노선 색이 다른 역, 이상한 위치, 이름을 마크 아래로·더 크게): 배지는 흰 테두리 노선 색 원(26px) + 흰 기호, 그 **아래** 진한 이름(흰 외곽선, 상자 없음); 기호 없는 노선(신칸센 등)은 흰 바탕·노선 색 테두리·노선 색 글씨 꼬리표. z16.4(구내도와 같이), 원 가운데가 승강장 위(`icon-anchor: top` + 위로 offset). 배지 레이어는 moveend마다 맨 위로(`raise`, 역 이름 마크와 겹쳐 빠지던 것). 번호 없는 출구는 빈 노란 원. 도구: (1) 승강장의 노선을 **옆 선로의 기호 → 이름 → 색** 순서로(이름은 `nameKey`: names.js로 일본어를 읽고 회사·"전철" 앞말·끝 "선" 제거, 츄/주·치/지·본선 맞춤), 같은 기호 노선이 여럿이면(中央線·青梅線 JC) 선로 이름이 맞는 것, 없으면 역이 많은 것; (2) 선로는 **승강장과 나란한 것만**(긴 축과 20° 안; 밑을 가로지르는 지하철 선로를 잡아 신주쿠 JR 승강장이 야마노테 색이 되던 것); (3) 노선을 찾으면 승강장 색 = 그 노선의 공식 색(경로 카드와 같은 line-shapes `c`) → 배지 색과 구내도 색이 같음; (4) 배지 위치: 같은 역 안 배지끼리 90 m 넘게 떨어지도록 각자 승강장의 가운데 → 양끝 쪽 순서로 자리를 고름(가운데에 모여 서로 가리던 것); 같은 기호는 한 역에 하나(常磐線·常磐快速線 = JJ). 도구는 이제 다시 돌려도 같은 결과(옛 `lc`는 다시 찾지 못하면 지움), 빈 값은 안 씀(빈 속성 하나로 도쿄역 타일 전체가 읽히지 않았음). `--probe lng,lat`이면 그 근처 승강장이 어떻게 노선을 받았는지 출력만. 결과: 배지 4,439, 기호로 628·이름 1,741·색 332·JR 회사 5,275. 한계: 우에노 게이힌토호쿠 승강장은 선로 이름이 東北本線이라 "도호쿠본선" 꼬리표.
- 노선 배지 3차(사용자: 마크+이름을 승강장 네모 가운데, 겹치면 하나를 조금 옮기기; 마크는 이미 있는 SVG로): 마크는 경로 카드와 같은 파일 — 앱 `detailLineInfo`가 `icon`(`lineIcon` = 열차·노선 마크, 기호 없으면 `operatorLogoKey` 운영사 로고, JR 회사 배지는 그 회사 로고)을 주고, station-detail.js가 SVG를 한 번 불러와(`markImage`) 배지 캔버스에 그린다(그동안은 빈 1px 이미지, 다 오면 remove/add). 파일 없는 노선만 그린 원. 넓은 로고(가로/세로 > 1.15)는 흰 꼬리표 위에(초록 승강장 위 JR 동일본 로고). 지역 규칙(JR 서일본 긴키 글자 등)용 위치는 그 노선의 첫 역. 위치(도구): 그 노선 승강장들만의 직사각형(긴 축 기준) 가운데 — 폭이 60 m를 넘거나 가운데가 승강장 길이 밖이면 그 가운데에 가장 가까운 승강장의 가운데. 먼저 놓인 배지와 z16.8에서 겹치면(배지 크기: 원 26px + 이름 폭 추정, 아래 35px) 승강장 긴 축을 따라 4 m씩 양쪽으로 가장 가까운 안 겹치는 자리(승강장 위만); 승강장이 짧아 안 되면(오모테산도 긴자·한조몬 같은 섬식) z17.5, z18.2 기준으로. 순서는 승강장 많은 노선부터, JR 회사 배지는 마지막. 결과: 4,439개 중 옮김 173, 그래도 겹침 4. `--probe`는 그 근처 배지 위치와 옮긴 결과도 출력.
- 재구성(사용자: 神田 스크린샷, "오류 많으니 완성도 높게, 렉 조심", "마크 더 가까이 붙여도 돼"):
  - **노선 찾기 순서**(도구): 옆 선로의 기호 → 이름(괄호 안 노선 먼저: "도카이도 본선 (요코스카선)" → 요코스카선) → 가장 가까운 선로가 이름 없는 측선이면 승강장 가장자리 선로들 → 신칸센 이름("…신칸센/新幹線": 노선 자료엔 東北新幹線뿐이라 `sk:<회사>:<한국어 이름>`, 회사는 이름으로, 北陸은 경도로; "산요 신칸센·하카타미나미선·…"은 첫 신칸센만) → 선로 색 → **노선 모양**(line-shapes.json의 OSM 노선 선로가 승강장과 나란히 15 m 안: 이름 없는 JR 선로 1,133개) → 없으면 가장 가까운 역(400 m)의 운영사: JR뿐이거나 섞였으면 JR 회사 `jr:`, 한 회사뿐이면 `op:<id>`(그 회사 로고·한국어 이름, 大阪梅田 한신이 JR 서일본으로 나오던 것). JR 회사 승강장이 200 m 안 같은 회사 신칸센 옆이면 그 신칸센(京都).
  - **섬식 승강장 두 노선**: 가장자리(폴리곤 3.5 m, 선 6 m 안) 선로마다 노선을 읽어, 같은 회사(JR은 한 집안)이고 같은 층(OSM 층이 둘 다 있으면)일 때만 두 번째 노선(神田 JY+JK, 66개). 주 노선은 층을 안 봄(神田 中央線 승강장 1층·선로 2층처럼 고르지 않음).
  - **배지 위치**: 노선 승강장들 가운데에 가장 가까운 **승강장 하나의 가운데**(승강장 사이 선로 위 X). 겹치면 그 노선 승강장들 위 4 m 간격 자리 중 가장 가까운 안 겹치는 곳; 겹침은 배지 실제 크기(마크 26px, 이름 13.2px/글자, 위 13·아래 31px, 간격 3px)로 z17.2 → 안 되면 z17.8 → z18.4. 순서: 그 승강장 색의 노선 먼저, 회사 배지(jr:/op:) 마지막.
  - **출구**: 번호 없으면 이름의 방향(東口 → 동, 神田駅北口 → 북, JR中央東口 → 중앙동, 新宿駅A1出入口 → A1)으로, 이름에 口가 있으면 연결 안 된 것도 표시. 같은 번호 20 m 안·번호 없는 것 6 m 안 중복은 도구에서 뺌(105개, 京都 C1 두 개).
  - **통로**: 층 정보 없는 통로(역 둘레 보도: 神田 中央通り)는 가늘고 회색, 나머지도 0.7로 연하게.
  - **앱**: `detailLineInfo`가 `sk:`(회사 신칸센 마크 `shinkansen-<jre|jrc|jrw|jrk|jrh>.svg`), `op:`(운영사 로고·이름) 처리, 이름이 "본선"뿐이면 회사 붙임(게이큐 본선), 이름 조회 중이면 `wait` → station-detail.js가 마크만 먼저 그리고 2.5초마다 최대 12번 다시(이름 오면 다시 그림).
  - **렉**: 배지 이미지 교체(마크·이름 도착)는 모아서 지도가 멈춘 뒤 한 번에(`swap`/`flushSwaps`; 교체마다 라벨 배치를 다시 하므로). 16번 이동 측정: 50 ms 넘는 프레임 0~3(구내도 끔 0~8과 같은 수준), station-detail.js 자체 1~2 ms.
  - 결과: 배지 5,348, 노선 찾은 승강장 9,482 / 11,320(이전 7,976). 도구 산출: `lines by symbol … by shape … other company …`.
- 굽기 도구를 저장소 폴더에서 돌리면 Node가 매번 다른 묶음에서 0xC0000409로 죽었다(HEAD 도구도 같음, 헤드리스 셸 환경 문제로 보임). 필요한 파일(data/station-detail, stations-national, line-shapes, names.js, tools/line-colours·n02-stations)을 임시 폴더에 복사해 거기서 돌리고, 새 묶음과 manifest만 저장소로 복사하면 끝까지 돈다.
- v337 출구 조회 호출 줄이기: `ensureNavExits`가 `fetchNavitime` 전체(종점 추가 조회·Google 도보 최대 5번)를 부르던 것을 `fetchNavGates` 한 번으로. 중계 서버를 쓰면 Worker `GET /exits`(두 지점마다 KV에 60일 보관해 방문자 모두가 같이 씀, 월 잔량 100회 미만이면 429), 자기 키를 쓰거나 Worker에 `/exits`가 아직 없으면(404) `/route_transit` 한 번. 공유 보관은 Worker를 다시 배포해야 켜진다. 달이 바뀌어도 옛 잔량 기록 때문에 조회가 계속 막히던 것도 고침. 테스트 `tests/nav-exits.test.mjs`.
- v337 같은 구간을 여러 날 타면 앞 날짜 경로가 지워지던 것: `cachePut`이 두 지점마다 최근 4개만 남겨서, 5일 이상 같은 구간을 타면 앞 날짜를 다시 조회하고 공유 링크에서도 빠졌다. 이제 날짜마다 4개(`TIMES_PER_PAIR`). 캐시 키·형식은 그대로. 테스트 `tests/route-cache.test.mjs`.
- v338 마크는 공식 파일만(사용자: "마크는 항상 공식을 참고해야지", 잘된 예 = 도쿄메트로 F15·F16): 앱이 비슷하게 그리던 노선 기호 고리·역 번호 배지(`drawnMark`·`drawnBadge`, 구내도의 색 원, 시간표의 `ring`)를 전부 지웠다. 순서는 공식 노선 마크 → 회사 로고(가로로 길면 `.wide`) → 글자. 역 번호는 도에이 A·I·S·E, JR 동일본, 도큐, 소테쓰, 게이큐, 게이세이, 에노덴, 쇼난모노레일, 미나토미라이 등도 공식 표지를 부른다. 노선 마크 18개 추가(`icons/lines/CREDITS.md`). `__jrmStationLine.marks(s, no)`(`?debug`)로 한 탈것의 마크를 확인. 점검: 540개 노선 모두 마크나 로고가 있음.
- v338 구내도 전수 점검(사용자: 가마쿠라역 에노덴, "일반화해서"): (1) 승강장 14,611개 중 3,262개(210개 노선)가 기본 청회색 → 일본어 위키백과 노선 문서의 路線色(`tools/line-colours-wiki.json`, `apply-wiki-colours.mjs`)로 683개(60개)까지 줄임; 남은 노선은 문서에 색이 없다. (2) 법정 노선명으로 배정된 승강장 → 실제 표지 노선(센다가야 JC → JB, 센겐다이 TI → TS, 이마미야에비스 난카이 본선 → 고야선 등; 굽기 도구 `RIDDEN_AS`와 신주쿠 1~4·우에노 5·6·다마코 3번선). 모든 노선에 자동으로 적용하면 게이세이나리타·고우·가나메초가 틀리므로 짝 목록만 쓴다. (3) 노선 모양이 자기 승강장 위를 지나던 곳 1,096 / 6,417 → 10: `tools/snap-line-shapes.mjs`가 역 구간을 실제 OSM 선로에 맞춘다(line-shapes 1.26 → 1.77 MB). 앱의 자르기 함수로 2,443개 구간을 전후 비교해 잃은 것 0.
- 데이터를 다시 만들 때 순서: stations-national·line-shapes → `apply-wiki-colours` → `snap-line-shapes` → `build-line-colours` → `bake-station-detail-colours`. Transitous는 도구의 User-Agent에 앱 이름·버전·연락처를 요구하고 대량 조회를 금한다.
- v339 마크가 늦게 뜨던 것(사용자: 구내도 확대·일정의 마크 로딩이 너무 늦다). 원인: (1) 역 번호 표지를 Commons `Special:FilePath`로 불러 하나마다 캐시 안 되는 redirect 2번, 0.9~1.5초, → 받아 둔 52개는 저장소에서, 나머지 1,427개는 이미지 서버 주소로 바로(redirect 없음, 캐시됨). JR 표지는 파일 높이의 69%에만 그려져 있어 작아 보였다 → 여백을 자름. (2) 구내도 배지는 이름표로 먼저 그린 뒤 마크 파일을 받고, 지도가 멈춘 다음 조금씩 바꿔 그렸다 → `icons/marks.webp`(+`.json`, 노선 마크와 노선 있는 회사 로고 한 장)를 지도와 함께 받아 처음부터 마크로 그린다(그 전에 확대하면 개별 파일과 먼저 온 쪽). (3) 구내도 자료는 z15.5에서 멈춘 뒤에야 받았다 → 확대하는 중(z14~)과 그날 탈것의 타고 내리는 역(`detail.prefetch`)을 미리. 배지 완성(헤드리스, 지연 60ms): 가마쿠라 1034 → 710, 우에노 1229 → 777, 우메다 1374 → 642 ms.
- v339 로고 크기(사용자: JR 동일본 로고가 너무 큼, "일반화해서"): 파일마다 비율(0.6~17:1)과 여백이 달라 높이를 같게 하면 보이는 크기가 제각각이었다. `tools/build-marks.mjs`가 로고 189개의 여백을 자르고 넓이가 비슷하게 맞춰 `icons/operators/fit/<id>.webp`로 만든다(CSS는 높이 하나). 지도 역 이름 아래 로고(sprite)도 같은 규칙. `operators.js`의 `logo`는 이 파일, `svg`는 원본. 마크·로고를 바꾸면 이 도구를 다시 돌릴 것.
- v339 출구 이름 뒤의 일본어 괄호를 뺌("2번 출구로 나가기"); 원문은 마우스를 올리면 나온다.
- v340 역 번호 표지를 모두 저장소(`icons/stations/`)에 둠: Commons 서버가 느리거나 막혀도 뜬다.
- v341 역 번호 표지 598개 추가(모두 2,077개): 세이부, 난카이(NK01~45)·센보쿠, 메이테쓰, 삿포로·요코하마 지하철, 린카이선, 사이타마고속, 도요고속, 와타라세, 긴테쓰 일부(F 노선 등). 기호가 겹치는 회사는 파일 이름 앞에 `meitetsu-`·`sapporo-`·`yokohama-`·`kintetsu-`(`STATION_ICON_SETS`의 `pre`). SL은 시사이드라인이 아니라 신케이세이 표지라 게이세이로 옮김. 둥근 표지의 불투명한 흰 모서리는 굽는 도구가 투명하게 만든다. 찾아봤지만 Commons에 역별 파일이 없는 곳(번호는 글자): 오사카메트로, 한큐, 한신, 게이한, JR 서일본·도카이·규슈·시코쿠·홋카이도, 나고야·교토·고베·후쿠오카 지하철, 쓰쿠바 익스프레스. 이름만 같은 파일에 주의: `M-36.svg`·`OR_10.svg`·`K-11.svg`는 미국 도로 표지판, `… (rail).png`는 선로 배치도, `LS-L05.svg`는 역 상징 그림.

## 렌더링 최적화 3 (PROTO, 사용자가 준 분석 두 편 적용 → 측정)

측정: `perfbench.mjs`(세션 임시 폴더) — 타일을 HTTP 캐시에 데운 뒤 새로 열어 7개 장면(z12·z13·z15.65 끌기, 신주쿠 z13.2→15.7 첫 확대, 4초 멈춘 뒤 15.7→17.3, 이케부쿠로 13.5→14.7, 우에노 구내도 16→17.6)마다 프레임·50 ms 넘는 프레임·심볼 배치 확정·TinySDF 글자 수·`styleimagemissing`·CPU 상위 함수. 기준은 HEAD를 다른 포트에 띄워 비교(**8768은 다른 작업의 서버였음**: 비교 전 `curl …/index.html`로 버전 확인할 것).
- 원인: 끌기는 이미 부드러움(최악 17–33 ms). 렉은 **첫 확대에서 한글·일본어 글자를 페이지에서 그리는 것**(TinySDF: `measureText`·`getImageData`·거리장; 신주쿠 z13→15.7 약 1,100–1,500자). MapLibre는 레이어 라벨을 minzoom을 내림한 정수 줌에서 준비 → 15.5·15.8 시작 레이어도 z15에 글자를 만든다.
- 적용(유지):
  - 동네 이름(`label_other`) 15.8 → **16**, 골목 이름(`highway-name-path`) 15.5 → **16**: z15 첫 확대 글자 Italic 215 → 55.
  - 도로번호 표지판: 고속·국도급(motorway·trunk·primary)만 z14 전, 나머지는 `<id>-minor` 레이어로 z14부터(z12 도쿄 약 65 → 50개).
  - `road_minor` z13.5부터(그 전엔 폭 0), `road_minor_casing` z13부터.
  - **글자 미리 그리기**(`lettersAhead`): ko-tiles.js가 z14 타일의 poi·place·도로·물·공항 레이어 값 문자열에서 한자·가나를 뽑아(지물 해석 없이) 처음 보는 글자만 페이지로 보내고, 페이지는 `requestIdleCallback`마다 2자씩(지도가 움직이면 쉼) `map.style.glyphManager.getGlyphs({'Noto Sans Regular': …})`로 MapLibre 글자 캐시에 넣는다(비공개 API: 없으면 아무것도 안 함). `?letters=0`으로 끔.
  - **구내도 출구 배지 공유·미리 그리기**: 도구가 출구마다 `xk`(한국어 표시 글자, 폐쇄면 뒤에 `!`)를 구움 → 이미지 id가 표기와 무관(OSM 873가지 → 518가지). 흔한 75개(∅, 1–21, A1–C7, 남·북·동·서…; 출구의 92%)를 유휴 시간에 미리 그림.
  - **번역은 바뀐 타일만**: 워커가 타일마다 못 읽은 이름을 기억(`unread`, 최근 400장), 번역이 오면 그 이름이 든 타일만 결과 캐시에서 지우고 `{refresh: urls}` → 앱이 `map.refreshTiles(source, [{z,x,y}])`(MapLibre 5.24 공개 API). 전에는 묶음마다 결과 캐시 전체 삭제 + `setTiles`로 소스 전체 재로드. 대기 간격 10 s → 5 s, 최대 20 s → 15 s. `?korefresh=all`이면 예전 방식. 디버그(`?debug`)에서 `window.__jrmKo`(unread·learn·worker)로 시험.
- 결과(기준 HEAD → 적용, 3회 범위): 신주쿠 첫 확대 최악 300–317 → 250–267 ms; 4초 멈춘 뒤 15.7→17.3 최악 150–183 → 83–133 ms, 50 ms 넘는 프레임 3–4 → 2–3, 새 글자 402 → 243, 배지 그리기 131 → 70. 끌기·경계·우에노는 같음(이미 부드러움). 번역: 화면에 해당 이름이 없으면 재로드 0(전에는 전부); z14처럼 묶음 이름이 화면 타일 대부분에 흩어지면 다시 읽는 수는 같음.
- **해 보고 뺀 것**: 상점 라벨을 타일 rank로 단계 분할(z15.5 rank ≤20 …) → 글자 생성이 z16·17로 옮겨갈 뿐이고, rank가 z14 타일 전체 기준이라 z16 신주쿠 상점 라벨 40개 → 3개로 지도가 비었음. 건물 z14 → 측정 이득 없고, Liberty가 건물을 도로 위에 그려 z13에서 골목망이 다 드러남. `fadeDuration: 0`은 분석대로 배치 확정이 늘어 넣지 않음. 자체 타일·Cache API는 범위 밖.

## v234 장소 태그, 일정 끌기 (Claude)

- 장소(stop)에 `tag`: `TAGS`(명소·전망대·음식점·카페·쇼핑·신사·절·공원·자연·박물관·미술관·숙소·역·공항, 각각 색과 아이콘). 지도 핀은 태그 색 + 오른쪽 위 흰 원에 아이콘(`pinEl(label, tag)`), 목록 번호·핀 툴팁 번호도 태그 색. 태그 없으면 예전 빨간 핀.
- 새로 추가할 때 자동 지정(`guessTag`): Place Details `primaryType` → `types`(PLACE_FIELDS에 추가) → 자동완성 `types` → 이름 낱말(`NAME_TAGS`). `s.tag`가 없는 예전 장소는 그릴 때만 이름으로 추측(저장 안 함), `''`는 "태그 없음"을 직접 고른 것. 카드의 태그 칩(없으면 주소 뒤 흐린 "태그" 버튼)을 누르면 `tagMenu`. 공유 링크는 days를 통째로 담으므로 태그도 같이 간다.
- 일정 끌기(컴퓨터): 패널 밖(지도 위·화면 위아래)으로 나가도 계속 끌린다. 가로는 무시하고 세로를 패널 안으로 붙여 위치를 정하며, 패널 위·아래를 벗어나면 벗어난 만큼 빠르게(최대 28px/프레임) 스크롤. 시작 기준은 6px 이동(방향 무관).
- 끌기 모양: 원래 자리는 점선 빈칸, 들린 카드(`.sdp-card`: 태그 색 번호·이름·주소·태그 아이콘, 살짝 기울고 그림자)가 잡은 위치 그대로 따라온다(폰은 손가락 위, 화면 안으로 고정). 놓일 자리는 앞에 고리가 달린 선.
- v235(사용자: 선이 늦게 따라오고 못생김, 태그 없는 카드 여백, 핀 모양도 태그마다): 놓을 자리 선의 transform 전환(0.08 s)이 늦게 따라오던 원인 → 없앰. 선은 끄는 장소의 태그 색 둥근 막대(4px) + 옅은 번짐. 태그 없는 장소의 "태그" 버튼은 카드 오른쪽 위 버튼들(위·아래·삭제) 옆 아이콘으로(전에는 주소 뒤 투명 칩이 줄바꿈돼 빈 줄을 만듦). 핀 모양 `TAG_SHAPES`(명소 별꼴, 전망대 삼각형, 음식점 육각형, 카페 물방울, 쇼핑 마름모, 신사·절 팔각형, 공원 꽃, 박물관 박공 건물, 숙소 방패, 역 둥근 사각형; SVG에 흰 테두리, 번호 위치 `ty`), 간이 SVG 지도와 태그 고르기 창에도 같은 모양. 여러 번 들르는 곳("1, 5")은 태그 색 알약. 폰 끌기 카드에도 주소.
- v236(사용자: 선이 아직 많이 늦음, 핀 모양이 직관적이지 않음): 늦은 원인은 그리기가 아니라 자리 규칙 — 카드 사이에 경로 설명이 길어서 1번 카드를 아래로 끌면 커서가 약 450px 내려간 뒤에야 다음 카드 가운데를 넘어 선이 처음 나타났다(측정). 끄는 동안 목록을 장소 카드만 남게 접는다(`.itinerary.reordering`: 구간 숨김, 카드는 이름 줄만; 접을 때 잡은 카드 자리가 포인터 아래 오게 스크롤, 놓으면 펼치고 안 옮겼으면 원래 스크롤, 옮겼으면 그 장소를 가운데로). 측정: 선이 커서에서 30px 안. 핀: 임의 도형(v235) 대신 **태그 아이콘 자체가 핀**(태그 색, 흰 테두리, 38px) + 오른쪽 아래 흰 번호 배지. 간이 SVG 지도·태그 고르기 창도 같은 아이콘.
- v238(사용자: 끌기는 이 방식 유지, 태그 없을 때 크게 보이는 "태그" 버튼은 두되 카드가 늘지 않게 오른쪽 빈 곳에): 태그 없는 카드의 "태그" 버튼(테두리 칩, 항상 보임)은 주소 줄 오른쪽 끝(`.stop-meta`는 줄바꿈 없음, 긴 주소는 자기 칸 안에서 접힘), 주소가 없으면 이름 줄의 위·아래·삭제 버튼 왼쪽. 측정: 태그 있는 카드와 없는 카드 높이 같음(149px).
- 출구 칩 `電気街口`(아키하바라)이 사전에 뜻 번역 "전기가 출구"로 들어 있었다 → 다른 출구(야에스·하치코·쇼와도리)처럼 읽기로 "덴키가이 출구"(names.js EXACT).
- v239: "태그" 버튼 오른쪽 여백을 메모 칸 오른쪽 끝에 맞춤(.stop-meta padding-right 6px). 주소 없는 장소는 출발 줄 오른쪽 끝에(마지막 장소처럼 출발 줄이 없으면 이름 줄).
- v240: 지도 번호 배지를 목록 번호처럼 태그 색 원 + 흰 굵은 숫자(22px, 흰 테두리 2px, 그림자). 전에는 흰 바탕에 태그 색 글씨 18px라 잘 안 보였다. 간이 SVG 지도도 같게.
- v242: 아이콘 핀의 `position: relative`가 MapLibre 마커의 `position: absolute`를 덮어써서 핀들이 제자리 대신 앞 핀 아래로 차례로 밀려(핀당 약 38px) 놓였다 → 확대·축소 때 좌표와 따로 움직임. 지도 마커에는 position을 걸지 않는다(`.pin.icon-pin:not(.maplibregl-marker)`에만 relative). 측정: 3단계 축소 중 핀과 제 좌표 차이 133px → 0~1px.
- v243(사용자: 마크가 큼): 아이콘 핀 38 → 30px, 번호 배지 22 → 19px(글자 12.5 → 11px, 흰 테두리 1.75px).
- v244(사용자: 지도를 끌었다 놓으면 마크가 들썩임): 헤드리스로는 위치 흔들림이 재현되지 않음(놓은 뒤 0.6px 이내, 마커 DOM 교체 0). 새 핀에만 있던 두 가지를 없앰: 마우스 올림 확대(지도를 핀 근처에서 끌면 놓을 때 커졌다 돌아옴)와 CSS `filter: drop-shadow`(멈출 때 다시 그려짐). 그림자는 `pinMark`가 아이콘을 0.7 아래에 반투명 검정 테두리로 한 번 더 그려서.
- v245: 그래도 미세하게 들썩임 → MapLibre 마커는 기본으로 정수 픽셀에 붙고 지도는 소수점으로 미끄러져, 놓은 뒤 천천히 멈출 때 가는 아이콘이 지도에 대해 0.5px씩 떨렸다. `new Marker({ subpixelPositioning: true })`(5.24.1에 있음). 측정: 끄는 중·놓은 뒤 핀과 제 좌표 차이 0.4~0.6px → 0.
- v246 역+노선 카드(구내도 노선 배지를 누르면 뜨는 카드, `stationLineCard`; 사용자: 너무 못생김 → 카카오맵 지하철 카드처럼): 제목 "역 이름 + 노선 이름(노선 색)", 아래 운영사·일본어 이름. 노선 색 띠(`.slc-strip`)에 ‹ 이전역 · [마크 이 역] · 다음역 › (누르면 그 역으로 카드와 지도 이동, `openLineNeighbour`). 출발은 다음 정차역으로 두 방향을 나눠 카드 두 개(`.slc-dir`, 방면 = 가장 많은 종점, 두 방향 종점이 같으면(야마노테 오사키) 다음 정차역), 방향마다 3편: 종점 + 열차 종별(보통 외, 빨간 테두리 칩) + "N분"(5분 이내·곧 출발은 빨강, 60분 넘으면 시각), 새로고침 버튼. 환승: 그 역의 다른 노선을 노선 색 칩으로(누르면 그 노선). 노선도: 앞뒤 3역(`stationLineWindow`, 야마노테는 순환), 누르면 그 역. 노선 색은 `lineColor`, 없으면 배지의 `lc`. 출발 후보는 8 → 24편(방향별 3편). 옛 `.pc-rail*` 스타일·노선 탭은 지움.
- v247 역+노선 카드 시간표가 비던 문제(사용자: 시간표가 안 나오는 게 많다). 측정 도구: `?debug`의 `window.__jrmStationLine`(meta·departures·onLine·data·load)으로 큰 역 25곳의 모든 노선을 돌려 셈 — 162개 중 121개가 0편이었다. 원인과 수정:
  - 이름이 같은 정류장 중 **가장 가까운 한 곳**만 물었다. 큰 역은 피드가 둘(도쿄 이름 있는 피드 `jp-tokyo-rail_…`는 노선 기호 JK·KK가 붙고, 전국 번호 피드 `jp-japan-rail_…`는 9440700 같은 번호뿐)이고, 横浜에선 번호 피드가 더 가까워 거의 못 가렸다. 이제 피드마다 가까운 정류장 3곳까지(전체 6곳) 묻고 합친다(난카이 難波·JR 難波, 博多 JR·신칸센이 한 피드 안의 다른 정류장).
  - 이름 있는 피드는 "横浜 Yokohama", "JR横須賀線 JR Yokosuka Line"처럼 영어가 붙어 이름 비교가 다 빗나갔다 → 받자마자 정류장·다음 정차역·종점·노선 이름을 `jaPart`로.
  - 노선 기호가 같으면 그 노선(routeShortName = 이 노선 기호 JO·JT·G…).
  - JR 서일본 번호 피드: 열차 이름 앞 노선 글자(`LINE_LETTER`, "Ａ快速736号" → A)와 다음 정차역이 이 노선 역일 때.
  - 같은 노선의 다른 이름 사본(같은 ref, 또는 끝에 区快·新 같은 종별만 붙은 이름: "JR神戸線 新", "JR鹿児島本線 区快")은 경쟁 노선으로 치지 않음. 이 피드의 색은 노선이 아니라 열차 종별 색이라 색 비교가 틀렸다.
  - 다음 정차역을 여러 노선이 같이 지나면 그다음 1~3역이 어느 노선 역인지로 가림(`servedBy`).
  - 결과: 0편 노선 121 → 7(나리타 익스프레스·湖西線처럼 64편 창에 안 드는 드문 열차, 上野東京ライン처럼 기호 없는 노선). 남은 한계: 博多 鹿児島本線 북쪽(吉塚)은 노선 자료에 博多 북쪽 역이 없어 남행만, 난카이 본선 카드에 같은 선로를 쓰는 고야선 열차도 섞임.
- v252 역+노선 카드 빠르게(사용자: 불러오는 게 느림). 측정: 카드 시간은 거의 다 Transitous 두 번 연속(정류장 찾기 `map/stops` 0.6–2.0 s → 출발 `stoptimes` 0.7–2.1 s), 노선 고르기 계산은 0.3 s 이하. 바꾼 것:
  - 역의 정류장 목록을 localStorage `jrm:stationstops`(역·자리·modes별, 30일, 최근 400)에 저장 → 다음부터 첫 요청 생략(`stationStops`, 같은 키 동시 조회는 하나로).
  - 역 상세지도가 보일 때(z16.4+) 지도가 멈추고 **다 그려진 뒤**(`idle`; moveend 순간엔 배지 타일이 아직 없어 하나도 못 찾았음) 화면 안 배지 최대 6개의 역 정류장을 미리 찾음. 네트워크만(작은 JSON), 렌더링 영향 없음.
  - 마우스를 배지에 올리면 그 역 출발을 미리 받음(최근 8역 45초 보관, `recentDepartures`).
  - 정류장마다 답이 오는 대로 카드에 먼저 표시(`onPart`), 가장 느린 정류장을 기다리지 않음.
  - 1.3 MB `line-shapes.json` 미리 받기는 해 봤다가 뺌(측정상 이득 없음: 카드 열 때 0.1 s, 대신 파싱이 지도를 잠깐 막을 수 있음).
  - 결과(배지를 누른 뒤 열차가 보일 때까지): 肥後橋 2.3 → 0.7 s, 新宿·横浜 3.6–4.0 → 2.0–2.2 s. 큰 역이 남은 2 s는 Transitous가 그 정류장에 처음 답하는 시간(차갑게 2.4 s, 그다음 0.35 s; 요청 열차 수 n과 무관).
- v254 묶음 배지("JC JK / 칸다역")의 마크를 따로 누르기(사용자: 구분되어 클릭되게, 최적화까지). 배지는 그림 한 장이라 어디를 눌러도 첫 노선만 열렸다. `markLineAt`(station-detail.js): 클릭 지점을 배지 가운데(feature 좌표의 화면 위치) 기준으로 현재 `icon-size`(15.5 0.55 → 18.5 1.08, 레이어와 같은 표)로 나눠 그림 좌표로 바꾸고, `groupedBadge` 배치(마크 32 px, 한 줄 4개, 가운데 정렬, 위 여백 4 px, 그 아래 역 이름)로 몇 번째 마크인지 → `distinctMarks` 순서의 그 노선을 `lines` 맨 앞에 두고 `onLine`. 이름 부분을 누르면 예전처럼 첫 노선. 클릭이 이미 찾은 feature로 계산만(추가 queryRenderedFeatures 없음). 마우스를 마크 위에 올리면 캔버스 title에 "주오선 열기"(기존 rAF 한 번짜리 hover 검사에 얹음). 검증: 神田 z17·17.8·18.6에서 왼쪽 → 주오선, 오른쪽 → 게이힌토호쿠선·네기시선.
- v253 1안·2안(사용자: 하루 일정 중 일부 구간에 1안·2안을 같이 저장해 두고 지도·시간표에서 하나를 골라 보기). 데이터: `day.alts[id] = { pick, options: [{ stops }…], after, before }`. **고른 안의 장소는 `day.stops` 안에 연달아 있고 `s.alt = id`**(그 option의 stops는 null), 다른 안은 option에 보관. 안을 바꾸면(`switchAlt`) 그 구간을 통째로 갈아 끼우므로 시간 계산·경로·지도·공유는 손대지 않고 고른 안 기준으로 동작. 빈 안은 앞뒤 장소(after/before)로 자리를 기억(`altAt`). `tidyAlts`(render마다): 없는 alt 표시 지우기, 안이 하나뿐이면 풀기, 구간은 한 덩어리(떨어진 장소는 구간에서 빠짐), after/before 갱신.
  - 만들기(사용자: 범위 고르기·"+ 장소" 켜고 끄기 방식이 별로 → 구간 밑에 장소 추가 칸): 경로 첫 줄 오른쪽 "⑂ 다른 안"(그 경로가 들어가는 장소가 아직 어느 구간에도 없을 때) → 그 장소 하나가 1안, 빈 2안으로 바로 바뀜(`createAlt`). 구간 맨 아래 칸(`altSlot`): "+ N안에 장소 추가"(누르면 검색창에 포커스, 다음에 고르는 장소 하나가 그 안의 끝으로 — `altInsert`, 넣으면 꺼짐; 다시 누르면 취소)와 "다음 장소 ‘…’ 넣기"(구간 바로 뒤 장소를 이 안으로). 빈 안이면 "들를 곳 없이 바로 다음 장소로 갑니다." 구간 머리(`altHead`): 1안·2안 탭(장소 수), +(안 추가, 최대 5), ✓(이 안으로 정하기: 다른 안 지움), 휴지통(이 안 지우기). 보라 띠 = 머리·들어가는 경로·장소·추가 칸(나가는 경로는 띠 밖).
  - v256(사용자: "다른 안" 말고 "안 추가", 장소 추가가 불편 → 끌어서 넣기, 2안을 보고 있으면 2안에): 버튼 이름 "안 추가". "다음 장소 넣기" 버튼은 없앰. 끌기(`bindStopDrag`)의 놓을 자리 후보가 장소 카드 + 구간 머리(`.alt-head`) + 구간 맨 아래 칸(`.alt-slot`, 끄는 동안 "여기에 놓으면 N안에 들어갑니다"로 바뀌고 위에 오면 `drop-on` 강조): 머리 가운데보다 위 = 구간 앞(밖), 구간 카드 앞 = 그 안, 맨 아래 칸 위 = 그 안의 끝, 그 아래 = 구간 뒤(밖). 빈 안에도 놓을 수 있다. `moveStop(day, stop, to, alt)`: 끌기는 alt를 직접 정함(같은 자리라도 안만 바뀌면 이동으로 침), 위·아래 버튼은 예전처럼 이웃으로. 구간 안쪽 놓을 선은 보라. 검증(헤드리스 마우스 끌기): 빈 2안 칸에 놓기 → 2안, 구간 첫 카드 앞 → 2안 맨 앞, 칸 아래 → 빠짐, 머리 위 → 구간 앞, 1안은 그대로.
  - v257(사용자: 사이에 들어갈 때 애니메이션, 문구는 설명형 말고 깔끔하게): 놓을 자리가 생기면 그 행부터 18px 벌어짐(`.gap-before`: 구간 안은 padding-top이라 보라 띠가 안 끊김, 구간 머리는 margin-top 22px, 0.14 s). 판정은 접힌 순간의 위치(`drag.base`, 목록 기준)로 해서 벌어진 틈 때문에 자리가 왔다 갔다 하지 않음, 선은 틈 가운데. 맨 아래 칸 위에 오면 보라로 채워지고 살짝 커짐. 문구: 칸 "여기에 놓아 N안에 추가", 버튼 "+ N안에 장소 추가"(누르면 "검색해서 고르기 · 취소"), 빈 안 설명 문구 삭제. 놓을 선은 들고 있는 카드 아래(z-index 79 < 80; 역 태그의 까만 선이 카드 위로 지나가던 것).
  - v258(사용자: "N안에 장소 추가"를 눌러도 반응이 적어 버그처럼 보임 → 버튼 없애기): 검색해서 구간에 바로 넣는 기능(`altInsert`)을 지움. 장소는 끌어서 넣고, 검색으로 추가한 장소는 일정 끝에 생기므로 끌어 옮긴다. 구간 맨 아래 칸(`altSlot`)은 끄는 동안에만 보이는 "여기에 놓아 N안에 추가" 자리뿐.
  - v259(사용자: 휴지통만으론 뭘 지우는지 모름, "안 추가"보다 직관적인 이름, 끌 때 원래 자리 번호에 선이 비침): 휴지통 → "🗑 N안 지우기" 글자 버튼(`.alt-del`). 경로 버튼 → "⑂ 대안 추가"(title "○○ 대신 갈 곳(2안) 만들기"; 11px로 걷기 구간 첫 줄에 들어감, 대중교통처럼 긴 줄은 다음 줄). 끄는 장소 원래 자리의 번호는 opacity 대신 바탕색 막(`.stop-dragging .num::after`, 띠 안은 --alt-band)으로 흐리게 → 뒤의 세로선이 비치지 않음.
  - v260(사용자: 대안 추가가 그 장소 위 경로에 있어 무엇의 대안인지 안 맞음): "⑂ 대안 추가"를 장소 카드 오른쪽 위 버튼들(위·아래·삭제) 앞으로(컴퓨터는 마우스를 올릴 때 보임, 폰은 항상). 누르면 그 장소가 1안, 빈 2안. 경로 줄 버튼은 없앰.
  - v261(사용자: 보라 띠로 생긴 걸 아니 대안 추가해도 1안에 머물기, 메모 엔터로 줄바꿈): `createAlt`가 2안으로 넘어가지 않음. 메모는 `textarea`(엔터 = 줄바꿈), 높이는 CSS `field-sizing: content`, 그 기능이 없는 브라우저는 `rows` = 줄 수. 빈 메모 높이는 전과 같은 28px.
  - v262: 대안 머리의 ✓ → "확정" 글자 버튼(`.alt-keep`, 보라 옅은 바탕).
  - v264(사용자: 안 옆 숫자 지우기, 안이 3개면 확정·지우기가 둘째 줄로 떨어져 비어 보임): 탭은 "1안 2안 3안 +"만(장소 수는 마우스 올림 제목에). 확정·지우기는 오른쪽 끝 ⋯ 버튼(`.alt-more`)의 작은 메뉴(`altMenu`: "✓ N안으로 확정", "🗑 N안 지우기"(빨강); 누르기·바깥 클릭·Esc·패널 스크롤로 닫힘) → 머리는 안이 5개여도 한 줄.
  - v265(사용자: 아직 비어 보임 → 탭을 늘려도 됨, 안 탭 우클릭으로 메뉴): 탭이 머리 줄 남은 폭을 같은 폭으로 나눠 채움(`.alt-tab` flex 1, "+"·⋯는 작게). 탭을 우클릭(안드로이드는 길게 누르기)하면 그 안의 메뉴 — 보고 있지 않은 안도 확정(`switchAlt` 후 풀기)·지우기(`removeAltOption(day, id, k)`, 보고 있는 안의 장소는 그대로). 메뉴가 열린 채 다른 탭을 우클릭하면 그 탭 메뉴로 바뀜.
  - v266(사용자: 좀 부드럽게 추가되게): 방금 만든 구간·안을 `altEnter`({id, k})로 표시해 그 렌더에서만 애니메이션. 대안 추가: 띠 바탕·왼쪽 선이 0.36 s 동안 차오르고 머리 줄이 높이 0에서 펼쳐짐(`alt-band-in`, `alt-head-in`). + 안 추가: 새 탭이 flex-grow 0에서 커지며(옆 탭은 같이 줄어듦) 나타남(`alt-tab-in`, 0.28 s). 동작 줄이기 설정이면 없음.
  - v267(사용자: 지울 때도 서서히): `altLeave(id, k, then)`가 먼저 애니메이션하고 끝나면 실제로 지움 — 안 지우기(안이 3개 이상)는 그 탭이 줄어들며 사라짐(0.24 s), 확정·마지막 대안 지우기로 구간이 풀리면 띠 바탕이 빠지고 머리가 접힘(0.32 s).
  - 운임·이동 시간은 위 일정 요약이 고른 안 기준으로 다시 계산(사용자: 탭마다 말고 안을 누르면 위에서 바뀌게).
  - 순서 바꾸기(`moveStop`, 끌기·위아래 버튼): 같은 구간 장소 둘 사이에 놓으면 그 구간으로, 구간 장소가 구간 밖(양옆 모두 다른 곳)으로 가면 빠짐.
  - 보기 전용 링크(`viewPayload`)는 고른 안만(다른 안의 경로는 받은 적이 없어서). 편집 공유는 days를 통째로 담으므로 안도 같이 간다.
  - 검증(헤드리스, `?debug`의 `__jrmAddStop`): 만들기 → 2안에 2곳 → 1안 ↔ 2안 왕복 시 장소·지도 핀 그대로, 3안 추가·삭제, 구간 밖 추가는 끝에, 아래 버튼으로 구간에서 빼기, 확정 후 alts 없음. 폰 375px에서 머리가 한 줄, 다크 모드.

## v262 사진으로 공유 (사용자 의견: 공유할 때 사진으로도)

- 공유 창(#shareDlg) 아래 "사진으로 공유": [메모 넣기] 체크, "이 날짜 사진 만들기" → 미리 보기 + 공유하기(Web Share API, 파일을 공유할 수 있을 때만 보임: 폰은 카카오톡 등 공유창, Windows Chrome도 됨) · 저장(PNG 다운로드) · 복사(ClipboardItem).
- `dayPicture(day, {notes})`: 폭 1080px 세로 한 장, 항상 밝은 테마. 제목·날짜(요일)·시작~끝 → 그날 지도(둥근 모서리) → 시간표(시각, 태그 색 번호, 이름, 태그·"N안" 칩, 메모 상자; 구간: 수단·시간·환승·운임·거리, 탄 것마다 노선 마크(앱과 같은 SVG `lineIcon`, 없으면 노선 색 원 + 기호)·이름·"A → B · N분"과 노선 색 막대) → 아래 장소 수·이동·운임(운임을 아는 승차가 없으면 빼고, 일부만 알면 "+")과 "일본 여행 경로 지도". 캔버스에 직접 그림(html2canvas 같은 라이브러리 없음), 글자는 Pretendard(`document.fonts.load`로 쓰는 글자의 부분 글꼴을 먼저 받음). 두 번 돌림: 한 번은 높이만 재고, 그다음 그림.
- 지도(`picMap`): 화면 지도와 무관하게 같은 모양이 나오게, 숨긴 상자(484×340 CSS px, pixelRatio 2, preserveDrawingBuffer)에 화면 지도의 `getStyle()`(경로 소스 데이터는 `mapView.model`로 채움)로 새 지도를 띄워 그날 장소·경로에 맞춘 뒤 idle에 캔버스를 복사하고 지움. 화면 지도가 addImage로 넣은 그림은 `styleimagemissing`에서 화면 지도의 `getImage`로 복사. 핀은 HTML 마커라 캔버스에 직접(태그 색 알약 + 번호, "1, 5" 묶음 그대로). 벡터 지도가 아니면(SVG 대체) 지도 없이.
- 측정: 장소 5곳·대중교통 3구간 하루 2.1초, 1080×2325.
- v267: 공유 창의 미리 보기 상자에 `hidden`을 걸었지만 `.pic-out { display: flex }`가 덮어써 처음부터 빈 이미지(깨진 아이콘)가 보였다 → 만들기 전엔 "사진 미리 보기" 글자 자리(`.pic-empty`), 공유·저장·복사는 만든 뒤에(`#picActions`). `.pic-out [hidden]`은 display none.
- v267 사진 경로 줄(사용자: 애매한 띄우기): 경로 글이 위 장소와 멀고(58px) 아래와 가까워(40px) 어느 쪽 것인지 애매 → 장소 뒤 여백 30 → 14로 위아래를 맞추고, 세로선 위 경로 첫 줄 높이에 수단 표시(`picLegIcon`: 흰 원 + 도보·자동차 아이콘(ICONS 경로를 Path2D로) 또는 첫 탈것 색 점). 도보 구간의 세로선은 점선. 지도: `isStyleLoaded()`는 타일·그림이 오는 중이면 false라 지도가 통째로 빠진 적이 있음 → 스타일만 있으면 씀.
- 사진 메모 상자: 위아래 여백을 같게(첫 줄 글자 위 = 마지막 줄 글자 아래 18px; 전에는 아래만 넓어 어색했음). 운임을 아는 승차가 없으면 합계에 운임을 안 씀("운임 0엔+" 대신).

## v269 운임 추정 (사용자: 운임이 "–"로 나옴)

- Transitous(대중교통 1순위)는 운임을 주지 않는다: plan 응답에 fare 필드 없음(도쿄·오사카 확인), 원본 GTFS(mkuran.pl 도쿄 철도, jbb.ghsq.de JR 전국)에도 fare_* 파일 없음(2026-12-09).
- `routeFare(r)` → { yen, approx, unknown }: 경로에 운임이 있으면(NAVITIME·ODPT) 그대로, 없으면 회사별 거리 운임표(IC)로 추정. 탄 거리 = 그 탈것의 지도 선 길이(k번째 탈것 = k번째 solid 경로, `pathKm`). 이어 탄 JR은 한 운임(통산), 다른 회사는 각자, 메트로↔도에이 이어 타면 −70엔. 운임표가 없는 회사·버스(운임 없는)는 unknown(합계에 "+").
- 표: JR 서일본 간선(JR 도카이·규슈·홋카이도·시코쿠도 이것으로)과 오사카 전차특정구간(오사카 근처 상자 안 승차) — jr-group.jp/nishinihon-fare 전체(간선 111구간, 3,400km까지); JR 동일본 2026-03-14 개정 IC 40km까지(3:155 6:199 10:209 15:253 20:341 25:440 30:528 35:616 40:715, 공식 PDF는 403이라 블로그 정리본), 그 뒤는 JR 서일본 표 × 715/680(도쿄–도쓰카 41km 810, 실제 803). 도쿄메트로 6:178 11:209 19:252 27:293 40:324, 도에이 4:178 9:220 15:272 21:325 27:377 46:430, 오사카메트로 3:190 7:240 13:290 19:340 이상 390. 회사 판별 `fareOperator`(operators.js id; 그냥 "JR"은 `jrNear`, 역 자료 전이면 경도 139°로 동/서).
- 표시: 경로 카드 "운임 약 253엔"(.fare-est, 제목에 추정·빠진 승차 수), 일정 요약 "운임(추정) 약 1,424엔", 사진도 같게(`fareText`). 신칸센·특급은 승차권 운임만(특급권 별도, 카드의 "특급권 필요" 표시는 그대로).
- 검증(Transitous 실제 경로): 신주쿠→도쿄 253, 도쿄→아사쿠사 199+178=377, 아사쿠사→요코하마 178+616=794, 우메다→난바 240, 난바→덴노지 240.
- v270~v274 사철·다른 도시 지하철(사용자: 해줘): 위키백과 일본어판 각 회사 문서의 운임 절(API `action=parse&prop=wikitext`로 원문을 받아 표를 읽음, 2026-12-09)에서 IC 운임표 — 게이오, 오다큐, 도큐, 세이부(2026-03 개정), 도부, 게이세이 본선, 게이큐, 소테쓰, TX, 린카이, 도쿄 모노레일, 요코하마 지하철, 한큐, 한신, 게이한(게이한선 열; 표가 칸 병합으로 오쓰선과 엇갈려 손으로 풂), 긴테쓰, 난카이, 메이테쓰(운임계산키로 기준이라 근사), 교토·나고야·후쿠오카 지하철, 기타큐. 영어 이름 피드는 `FARE_ALIASES`. 유리카모메·삿포로·고베 지하철은 표를 못 찾아 모름("+").
- 직통 운행(`throughParts`): 도큐 열차가 시부야부터 메트로로 들어가는 것처럼, 승차역·하차역 중 한쪽만 그 회사 역(역 자료 st[6])이면 `THROUGH_AT`(도큐↔메트로 시부야·나카메구로·메구로, 세이부↔메트로 고타케무카이하라, 도에이↔게이큐 센가쿠지 등 21곳)의 접속역에서 선 길이를 나눠 각자 운임. 접속역은 지나간 것 중 자기 회사 쪽에서 탔으면 마지막, 반대면 처음(지유가오카→나카메구로→시부야: 시부야).
- 간사이공항 가산 운임: 승하차가 공항 2.5km 안이면 JR +220, 난카이 +230(난바→공항 970, 실제와 같음).
- 거리 올림: 선 길이가 공식 km보다 조금 길게 재져(지유가오카–시부야 7.03 / 7.0) 다음 구간으로 넘어갔다 → `ceil(km − 0.15)`.
- 검증: 시모키타자와→시부야 게이오 140, 시부야→지유가오카 도큐 180, 지유가오카→이케부쿠로 도큐 180 + 메트로 209 = 389, 우메다→가와라마치 한큐 410, 나라→난바 긴테쓰 680, 난바→간사이공항 970. `?debug`이면 경로 카드 운임에 data-parts(회사·잰 km).

## v275 화면(UI) 확대 막기 (사용자: 지도 말고 UI 자체가 확대될 때가 있음)

- viewport `maximum-scale=1, user-scalable=no`(iOS가 16px보다 작은 입력칸에 포커스할 때 저절로 확대하던 것도 막힘). `html, body { touch-action: pan-x pan-y }`: 화면 핀치·두 번 탭 확대 없음(지도 캔버스는 MapLibre가 touch-action none으로 직접 처리). `blockPageZoom`(init): Ctrl+휠·트랙패드 핀치(wheel + ctrlKey)는 window 버블 단계에서 preventDefault(지도 위는 지도가 먼저 받아 지도 확대), Ctrl/⌘ + + − 0 막음, Safari gesturestart/change/end 막음.
- 검증(헤드리스): 컴퓨터 패널 위 Ctrl+휠·Ctrl+＋ 취소됨, 지도 위 Ctrl+휠은 지도 12 → 12.76; 폰 지도 핀치 12 → 13.7, 화면 배율 1. 헤드리스 폰 흉내는 수정 전에도 패널 핀치로 화면이 커지지 않아 폰 화면 확대 차단 자체는 실기기로 확인할 것.

## v276~v278 함께 편집(실시간), 맛집 공유 (사용자: 링크로 실시간 공유, 맛집을 넣어 두고 근처 맛집 켜면 뜨게)

- 워커(`worker/navitime-proxy.js`)에 추가, 배포는 `worker/wrangler.toml`로 `wrangler deploy`(Durable Object 클래스는 마이그레이션이 필요해 대시보드 붙여넣기로는 안 됨). 로컬 시험: scratchpad의 wrangler로 `wrangler dev --local --port 8787`, 앱은 `?debug&worker=http://127.0.0.1:8787`(localhost 주소만 받음).
- 함께 편집: 공유 창에서 "보기 전용"을 끄고 만든 링크 = `#live=<id>`(워커에 /live가 없으면 예전처럼 #s= 복사본). `POST /live`가 Durable Object `LiveRoom`(SQLite, 무료 플랜) 하나를 만들고 일차마다 저장('d:<id>', 순서·rev는 'meta', 공유 때 경로는 'r:<key>'). 앱(`openLiveSpace`)은 열 때 `GET /live/<id>`로 최신을 받고 `/live/<id>/ws` WebSocket에 붙는다. 저장(`saveState` → `liveChanged`) 0.3 s 뒤 바뀐 일차만 보냄(`liveSend`, 마지막으로 보내거나 받은 JSON과 비교), 받은 일차는 바로 반영(`liveApply`) — 단 여기서 고치고 아직 안 보낸 일차는 우리 것을 남기고 보냄. 순서는 방의 것, 여기서 새로 만든(안 보낸) 일차는 유지, 방에서 지워진 일차는 지움. 보고 있는 일차는 기기마다. 끊기면 1·2·4… 30 s 간격 재연결. 띠(#wsText)에 "함께 편집 · N명 보는 중"/"실시간 연결됨"/"다시 연결하는 중…". 검증(헤드리스 두 브라우저 + 로컬 워커): A 장소 추가 → B 0.34 s, B 메모 → A 0.42 s, 나중에 연 C에 둘 다.
- 맛집 공유: D1 `DB`(테이블 eats·eat_stars·eat_reports, 첫 요청 때 CREATE IF NOT EXISTS). 기기 id(`jrm:device`, 무작위 24자) 하나에 가게마다 별점 하나. 같은 가게 = Google place id, 없으면 같은 이름 60 m 안. 신고 3번이면 숨김, 신고한 기기에는 바로 안 보임. 내 별점 취소(아무도 안 남으면 가게도 지움). 지도 왼쪽 위 "맛집" 칩(`toggleEats`): 켜면 화면 안(z11+, 1° 상자까지) 것을 moveend마다 `GET /eats`로, 레이어 `jrm-eats-dot`(주황 원)·`jrm-eats-label`(z14.5+ 이름과 ★평균·N명), 누르면 장소 카드. 음식점·카페 장소 카드(`isFoodPlace`: 태그 food/cafe 또는 Google 유형)에 "공유 맛집 ★평균 · N명"과 별 5개(누르면 그 별점으로 공유), 취소·신고. 맛집을 안 켜도 카드를 열면 그 근처를 한 번 조회(`lookUpEat`).
- `isStyleLoaded()`는 타일이 오는 중이면 false라 레이어 추가를 건너뛰었다 → `map.style._loaded`로.
- v279(사용자: 맛집 버튼 여백·위치 이상, 오른쪽에; 함께 편집이 어디 있는지 모름): 맛집 칩 36px 높이·좌우 여백 맞춤, 컴퓨터는 검색창 오른쪽 8px에 세로 가운데(검색창 44px), 폰은 검색창 아래 줄 오른쪽 끝. 공유 창에 "함께 편집" 칸과 "함께 편집 링크 만들기" 버튼을 따로 둠(`makeShareLink(false, true)`). 보기 전용을 끈 링크는 예전처럼 복사본(#s=).
- v280(사용자: 함께 편집을 일정 공유 안에, 맛집은 완전 오른쪽 = 설정 아래): 공유 창 맨 위에 방식 선택(보기만 / 함께 편집 / 복사본, `input[name=shareMode]`, 아래 설명 `#shareNote`), 그 아래 "이 날짜만 / 전체 일정 링크 만들기"가 고른 방식으로 만듦. 보기 전용 체크박스와 따로 있던 함께 편집 칸은 없앰(워커가 없으면 함께 편집 선택지 숨김). 맛집 칩은 `.mapwrap` 오른쪽 위(top 16 = 검색창과 세로 가운데, right 12), 패널을 접으면 일차 전환(.map-days)이 그 왼쪽(right 112)으로, 폰은 검색창 아래 줄 오른쪽.
- v281(사용자: 확대 안 해도 몇 개만 보이게): 줌·범위 제한 없앰. 워커 `/eats`는 범위가 0.25°보다 넓으면 별점 준 사람 수·평균 순 상위 40곳만(`EATS_WIDE`), 좁으면 300곳. 이름 라벨은 줌 11부터, 겹치면 별점 많은 곳이 남음(`symbol-sort-key` = −n). 워커도 바뀜(배포 필요).
- v282(사용자: 공유 방식 아래 여백 정리, 기본을 함께 편집으로): 설명 줄 여백 줄임(min-height 없앰, 위 −6px). 시작할 때 워커 `/eats`를 한 번 물어 되면(Durable Object·D1이 배포된 워커) 맛집 칩과 "함께 편집" 선택지를 보이고 기본을 함께 편집으로, 안 되면 둘 다 숨기고 기본 보기만 — 워커 배포 전에 사이트에 올려도 깨진 기능이 안 보임.
- 2026-12-09 워커 배포(wrangler 4, `cd worker && wrangler deploy --keep-vars`; 로그인은 사용자 PowerShell에서 `& ".../wrangler.cmd" login`, 계정 0814eunsu@gmail.com). D1 `jrm-eats`(apac) 새로 만듦, KV `jrm-share`는 그대로. `--keep-vars`: 대시보드의 GEMINI_API_KEY(일반 텍스트 변수)를 지우지 않게. 배포 뒤 확인: /eats·/live·/translate·NAVITIME 중계 모두 정상, 사이트에 맛집 칩과 함께 편집(기본) 보임, 링크로 연 두 번째 기기 "함께 편집 · 실시간 연결됨". Git Bash curl로 일본어를 보내면 글자가 깨져 /translate가 빈 결과 — node fetch로 시험할 것.
- v283~284(사용자: 맛집 추가는 어떻게?): 모든 장소 카드에 "맛집으로 공유"(점선 주황 버튼) → 누르면 별 5개, 별을 누르면 공유. 음식점·카페(태그 또는 Google 유형: *restaurant*, coffee, bakery, bar, izakaya …; 전에는 japanese_restaurant를 못 잡았다)나 이미 누가 공유한 곳은 별이 바로. 워커에 /eats가 있을 때만(`eats.ready`).
- 2026-12-09 GEMINI_API_KEY를 일반 변수 → 비밀로(같은 이름이라 `secret put`이 막혀, --keep-vars 없이 배포해 변수를 지운 뒤 넣음). 이제 키는 RAPIDAPI_KEY와 함께 둘 다 비밀, `wrangler deploy`만 하면 됨.
- 주의: eatadd 시험이 Google 요청을 막지 않아 Place Details를 썼고, 그때 이미 'GetPlaceRequest per day' 한도 초과(429)였다. 헤드리스 시험은 googleapis를 막을 것.
- v285~286(사용자: 폰에서 맛집이 가려지고 운임 칸 버그): 폰에서 일차 칩 줄(.map-days, 화면 폭 전체 가로 스크롤)이 맛집 칩을 덮었다 → 칩 줄을 right 92px에서 끝내고(끝은 22px 흐림 마스크) 맛집 칩을 그 줄 오른쪽 끝(높이 34px, z 6). 운임 칸 "약 621엔 +5구간 미확인"이 옆 "일정 끝" 칸 위로 넘침 → "약 621엔+" 아래 줄에 "5구간 모름"(.stat-note, 말줄임). 유리카모메 운임표 추가(위키 'ゆりかもめ (企業)': 2:189 5:251 8:325 15:388) — 오다이바 구간이 "모름"이던 주원인.
- v287~288(사용자: 폰 칩 줄 끝 흐림 빼기, 운임 한 줄로, 맛집은 검색창 안에): 흐림 마스크·"○구간 모름" 줄 없앰("약 621엔+"만). 폰 맛집은 검색창 오른쪽 끝 안의 34px 둥근 아이콘 버튼(글자 `.chip-label`·개수 숨김, 켜면 주황), 검색 입력 오른쪽 여백 48px, 일차 칩 줄은 다시 화면 폭 전체. 컴퓨터는 그대로 지도 오른쪽 위 "🍴 맛집" 칩.
- v289~290(사용자: 별점 말고 그냥 공유): 맛집은 "맛집으로 공유" 버튼 하나(서버엔 5점 하나로 저장, 워커 변경 없음). 공유된 곳 카드: "공유 맛집 · N명이 공유"(내가 했으면 "내가 공유함"/"나 외 N명이 공유") + "나도 공유"·"신고" 또는 "공유 취소". 지도 라벨은 이름(2명 이상이면 "N명 공유"). 버그: 공유를 취소해 서버에서 사라진 곳이 목록에 남아 "내가 공유함"이 그대로였다 → 카드 조회 때 그 근처 상자를 비우고 새로 채움.
- v291~293(사용자 스크린샷: 함께 편집 띠 위에 맛집 아이콘이 겹침, "제발 생각하고 고쳐줘"): 원인은 폰 아이콘을 검색창 안처럼 보이게 화면 위 고정 거리(top 18px)에 절대 위치시킨 것 — 위에 띠가 생겨 검색창이 밀리면 아이콘만 남아 띠를 가림. 일차 칩 줄(top 68px 고정)도 같은 이유로 밀린 검색창에 덮였다. 고침: 폰 맛집 버튼은 검색 폼 안의 실제 요소(`.eats-in-search`, 컴퓨터 칩 `#eatsToggle`과 함께 `.eats-toggle`로 다룸), 일차 칩 줄 top은 ResizeObserver로 검색 폼 아래 8px(`--days-top`). 함께 편집 띠: "내 일정에 복사" 숨김(복사본 띠엔 그대로), 열 때 4초 보이고 사라짐, 연결이 끊기면 다시 나오고 다시 연결되면 2.5초 뒤 사라짐(`liveBanner`). 검증: 폰 393px 다크 모드에서 띠 있을 때·없을 때 아이콘이 폼 안·맨 위, 칩 줄이 폼 아래, 보기 전용 링크, 컴퓨터 칩; 시험 워커를 껐다 켜 재연결 띠 확인.
- 교훈: 다른 요소에 붙어 보여야 하는 것은 고정 좌표로 흉내 내지 말고 그 요소 안에 넣거나 그 위치를 재서 따라가게 할 것. 폰 레이아웃은 띠(함께 편집·보기 전용)가 있는 상태도 시험할 것.
- v294(사용자: 이동 수단 바꿀 때마다 지도가 움직임): 구간의 수단 선택과 경로 후보 고르기가 `refitItinerary()`(새 경로가 오면 그날 전체에 지도 다시 맞춤)를 불렀다 → `keepMapView()`(강조·미리보기만 지움)로. 장소 추가·대안 전환 등은 그대로 다시 맞춤. 검증: 지도를 옮겨 둔 뒤 대중교통→자동차→도보로 바꿔도 중심·줌 그대로, 경로는 바뀜.
- v295(사용자: 장소 추가해도 지도가 움직임): `refitItinerary`와 그 장치(mapFitRevision, refitDayId)를 없앰. 편집(장소 추가, 수단·경로, 1안·2안 만들기·전환·확정·지우기)은 모두 `keepMapView`(강조·미리보기만 지움). 지도가 그날에 맞춰지는 건 날짜가 바뀔 때(fitKey = day.id)뿐. 검증: 지도를 옮겨 둔 뒤 수단 3번·장소 추가·대안 추가 후에도 중심·줌 그대로, 다른 날로 갔다 오면 맞춰짐.
- v296(사용자: 번역 문제 많다 — 요코하마역 카드에 横浜高速鉄道みなとみらい21線, 相模鉄道いずみ野線, 京急逗子線・本線・空港線가 일본어): 단어 사전으로는 전국 노선 528개 중 350개가 안 됐다(나머지는 실행 중 위키백과·번역기 조회에 기댐). 그리고 조회가 한 번 빈손이면 learned에 ''로 영구 기억해 다시 묻지 않았다. 고침: (1) 350개를 워커 번역기(Gemini)로 한 번에 번역 — 회사 접두는 앱 표기로(近畿日本鉄道 → 긴테쓰, 相模鉄道 → 소테쓰 …) 따로 붙이고, 결과를 검토해 틀린 것(武豊線 "，게토요선", 伊予鉄道 "이요테도르" 등 ~90개)을 손으로 고치고 표기 통일(…센→선, 덴테쓰→전철, 고사쿠/고삭→강삭선) → names.js `LINES`(EXACT에 합침). 이제 528개 전부 한국어. (2) 빈손 기억은 3일 뒤 다시 조회(`jrm:names:miss` 시각), 날짜 없는 옛 빈손은 바로 다시 조회.
- 구글 번역 API는 앱에 없음(구글 키는 Places용). 번역기는 워커의 Gemini.
- v297(사용자: 원본에서 함께 편집 링크를 만든 뒤 원본에서 고친 게 함께 편집에 반영 안 됨): 원본(LS_STATE)과 방은 따로였다(링크 만들 때 복사). 이제 원본에서 함께 편집 링크를 만들면 그 기기의 `jrm:liveHome` = 방 id, 공유 창을 닫으면 그 방으로 바뀌고, 이후 그냥 주소로 열어도 `openLiveSpace`가 #live=로 바꿔 연다(방이 없어지면 해제). 이미 함께 편집 중에 링크를 만들면 새 방 대신 지금 방 링크. 끝내기 메뉴는 사용자가 원치 않음. 검증(배포 워커): 원본에서 링크 → 닫으면 #live=, 원본에서 추가 → 다른 기기에 보임, 그냥 주소로 다시 열어도 방, 다른 기기 추가가 보임.
- 시험 주의: scratchpad/wr에 `npm i puppeteer-core`를 따로 하면 wrangler 실행이 깨졌다(exit 127). 로컬 워커가 안 뜨면 배포 워커로 시험(`?worker` 없이).
- v298(사용자: 일차를 마우스로 끌어 순서 바꾸기): 일정 패널 일차 탭과 지도 위 일차 칩(`.map-day`)에 HTML5 드래그(`dayDrag`): 다른 탭 위 왼쪽/오른쪽 절반에 따라 앞/뒤에 놓임(주황 세로선), 끄는 탭은 흐리게. state.days 순서만 바뀜(제목·날짜는 그대로), 함께 편집이면 순서도 전파. 마우스 전용(터치 끌기는 없음). 검증: A를 C 뒤로 → B C A D, D를 B 앞으로 → D B C A, 저장됨.
- v299~300(사용자: 끈 위치에서 벌어지는 효과, 놓일 자리가 보이게): 끄는 동안 끄는 탭 자리가 점선 빈칸(.day-dragging, 글자 숨김)이 되어 탭 줄 안에서 실제로 옮겨 다니고 다른 탭은 FLIP으로 0.18 s 미끄러져 비켜남(`slideTabs`). 다른 탭 위에 오면 빈칸이 그 탭 반대편으로 한 번만 이동(왔다 갔다 없음). 탭 줄 전체(`dayDropZone`: #tabs, #mapDays)가 놓기 영역 — 놓으면 보이는 순서대로 저장, 줄 밖에 놓거나 Esc면 원래대로. 시험: 퍼피티어 drag interception, drop 전에 dragOver를 한 번 더 보내야 함(브라우저는 계속 보냄).
- v301(사용자: 조금만 끌어도 일차가 왔다 갔다, 정신없음): 원인 — 끄는 동안 탭 DOM 순서를 실제로 바꾸고 FLIP으로 미끄러뜨려, 움직이는 탭이 포인터 아래로 들어와 다시 옮기기를 반복. 고침: 끄는 동안 순서를 안 바꿈. 놓일 자리 = 끌기 시작할 때 잰 탭 위치로 계산(`dayDragSpot`: 포인터 높이에 가장 가까운 줄, 그 줄에서 가운데가 포인터 왼쪽인 탭 수), 표시 = 그 자리 양옆 탭만 ∓6px 벌어지고 사이에 세로선(`.day-drop-mark`), 끄는 탭은 흐리게. 놓을 때 한 번만 순서 변경. 검증: 천천히 24걸음 끌 때 선 위치가 한 방향으로만(133 → 200, 133 → 66 → −2).
- v302(사용자: 일차 많을 때 앞 일차를 뒤로 못 옮김 — 끝에 대면 넘어가게): 탭 줄(옆으로 스크롤)에서 끄는 동안 양 끝 56px(줄 폭 1/4 이하) 안에 두면 그쪽으로 스크롤, 끝에 가까울수록 빠르게(dragover마다). 탭 위치·놓일 자리·세로선은 줄 안 좌표(scrollLeft 포함)로 계산해 스크롤 중에도 맞음. 검증: 14일, 1일차를 오른쪽 끝에 대고 있으니 끝까지 스크롤(765/765), 놓자 2…14 1.
- v303(사용자: 인식 범위 훨씬 늘려 달라): 끌기를 탭 줄 요소가 아니라 window의 dragover/drop에서 받음(`dayDragOver`/`dayDragDrop`): 줄 위아래 90px 띠 안이면 좌우 어디든(줄 밖이면 가장 가까운 줄 안 위치로 자리 계산), 그 밖이면 선이 사라지고 놓아도 그대로. 자동 스크롤 구역 = 줄 양끝 1/3(최대 140px)과 그 바깥 전부, 멀수록 빠르게(최대 30px/이벤트). 검증: 줄 오른쪽 밖 300px·아래 60px에 대고 있으니 끝까지 스크롤, 놓자 맨 끝; 아래 40px는 선 보임, 300px는 안 보임. (퍼피티어: 새 요소 위 첫 dragOver는 dragenter만 — 두 번 보내야 함.)
- v305~307 경로 직접 입력(사용자 제안 정리): 대중교통 구간의 경로 후보 아래(후보 0개·경로 없음 구간 포함) "+ 경로 직접 입력" → 폼(수단 버스/열차/도보/택시·자동차/기타, 이름, 시간 = 걸리는 시간(분) 또는 출발·도착 시각, 더 넣기: 승차·하차·운임·시간표 링크) → "저장하고 선택". 저장은 도착 장소 `b.customRoutes`([{ id, from: 출발 장소 좌표 키, kind, name, min | dep+arr, board, alight, fare, url }]), 선택은 `b.routePick = 'custom:<id>'`. `resolveLeg`가 출발 장소가 같은 것만 후보 끝에 붙이고(자동 선택은 고르지 않음), 시각 고정 편은 그 시각까지 기다림/넘기면 `missed` → "10:11 출발편을 탈 수 없음"(그때는 지금부터 소요 시간). 카드: "직접 입력" 표시, 탄 것 한 줄(수단·이름·정류장·시각·운임 또는 미입력·시간표 링크·수정·삭제), 지도는 두 장소를 잇는 보라 점선. 수단 바꾸면 직접 입력 선택 해제. 보기 전용 링크에도 유지(viewPayload가 routePick을 남김). 시각 계산 주의: 앱의 ms는 일본 벽시계를 UTC 칸에 담은 값(jstMs) — 자정은 floor(ms/일)·일.
- 같은 커밋에 다른 곳에서 한 미커밋 변경(오사카 메트로 노선 추정 `osakaMetroLine`, names.js 2줄)이 함께 들어감(사용자 허락).
- v326(사용자: 실행 취소·다시 실행 버튼을 다시, 미니멀 SVG 아이콘으로): v325에서 지운 ↶↷ 글자 버튼 대신 선 아이콘 버튼 두 쌍(`[data-edit=undo|redo]`, `edit-history.js`가 둘 다 갱신). 컴퓨터는 상단바 공유 버튼 왼쪽(뒤에 1px 구분선), 폰은 상단바가 없으므로 일정 시트 손잡이 줄 오른쪽(`.sheet-tools`: 높이 0 sticky 줄이라 시트 높이·끌기 계산은 그대로, 접힌 시트에선 숨김). 날짜 탭 줄은 건드리지 않음. 테두리·바탕 없음, 마우스 올리면 surface-2, 누르면 아이콘이 그 방향으로 살짝 기울고, 끄면 muted + 아이콘 0.45. 툴팁은 0.4초 뒤 "실행 취소 Ctrl+Z"(Mac은 Cmd, 다시 실행은 Windows Ctrl+Y·Mac Cmd+Shift+Z), 키보드 포커스면 바로. 단축키로 되돌리면 해당 버튼이 한 번 눌린 듯 반응(`.hit`). 보기 전용이면 숨김. 검증(헤드리스 `?mock=1`, 컴퓨터·폰 × 밝은·어두운): 수정 → 버튼 클릭·탭/Ctrl+Z/Ctrl+Shift+Z/Ctrl+Y 모두 제목 되돌림·되살림, 폰 탭으로 시트가 움직이지 않음.
- v328(사용자: 검색 결과를 일정 사이로 바로 끌어 넣기, 1안·2안 탭 위에 머무르면 바뀌게, 장소 카드에서도): 새 끌기 시스템 없이 `bindStopDrag`를 넓힘. 끌기 상태에 `adding`(목록 밖에서 온 새 장소, `from = -1`, `stop` 없음) 추가, 놓으면 `insertStop(day, stop, to, alt)`(옮기기는 그대로 `moveStop`). 출발점은 `placeDraggable(el, getPlace, info)`: 검색 목록의 장소 항목(`showList`의 `grab`/`place`; 자동완성은 좌표가 없어 끌기가 시작될 때 `predictionPlace`로 Place Details를 받음 — 클릭과 같은 요청 수, 놓을 때 아직이면 "불러오는 중…" 뒤에 넣음)과 장소 카드 이름(`.pc-grab`, 일정에 이미 있는 장소 카드·보기 전용은 제외). 마우스는 6px 움직이면, 손가락은 500ms 길게 누르면 끌기(일정 카드 끌기와 같음), 그냥 누르면 예전처럼 장소 정보. 끌기가 끝나면 그 클릭은 삼킴. 새 장소는 패널 위에서만 놓임: 밖이면 선 없이 카드가 흐려지고(`.off`) 놓으면 취소, Esc도 취소. 시작할 때 접힌 패널은 펼치고, 폰은 시트를 full, 검색 목록·장소 카드는 흐리게(폰은 숨김), 폰 키보드가 닫혀 높이만 바뀌면 취소하지 않고 다시 잼. 떠 있는 카드 번호 자리는 "+"(태그 색), 놓을 선·틈·자동 스크롤·1안·2안 칸은 일정 끌기 그대로. 넣으면 검색창 비우고 장소 카드 닫고 최근 장소에 기록, 그 카드로 스크롤. **안 탭 위에 머무르기**(새 장소·일정 카드 끌기 모두): 다른 안 탭 위 650ms(탭 아래 보라 막대가 차오름, `.springing`) → `switchAlt` 후 끄는 중에 다시 그림(`render`는 끄는 중엔 막혀 있어 잠깐 풀고 부름), 놓을 자리 다시 잼. 끄는 장소가 그 구간의 장소면 들고 나감(다른 안으로 옮기기). 처음 바꾸기 전 일차를 `structuredClone`해 두고, 아무 데도 안 놓으면 그대로 되돌림 — 놓으면 안 바꾸기+넣기가 한 번의 저장 = 실행 취소 한 번. 탭 판정은 놓을 자리처럼 접힌 순간의 위치(`drag.tabs`): 화면 위치로 판정하면 탭 바로 위를 지날 때 머리 위에 틈이 열려 탭이 22px 내려가 손 밑에서 도망갔다(헤드리스에서 재현), 탭 위에서는 틈·선을 안 염. 검증(헤드리스 `?mock=1`, 컴퓨터·폰 × 밝은·어두운, `dragtest.mjs` 세션 임시 폴더): 클릭은 장소 카드, 2번째 자리에 넣기, 실행 취소·다시 실행, 밖에 놓기·Esc 취소, 장소 카드 이름 끌기(폰은 카드가 닫혀도 터치가 이어짐), 2안 탭에 머무르기 → 2안 칸에 넣기 → 실행 취소 한 번에 1안·넣기 전으로, 2안 연 뒤 취소하면 1안으로, 1안 장소를 2안으로 옮기기 모두 통과.
- v329(사용자: 폰의 실행 취소·다시 실행 화살표가 못생김 → 폰은 없애기): 시트 손잡이 줄의 `.sheet-tools` 버튼 쌍과 그 CSS를 지움. 실행 취소 버튼은 컴퓨터 상단바에만(폰은 상단바가 없어 버튼 없음).
- v329 이어서(사용자: 폰은 끌기 시작할 때 키보드 내리기, 위 공간이 좁으니 휴지통이나 "여기에 놓아 버리기"; 기존 일정도 끌어서 버리기; 진동·빨강 등 가장 컴팩트하고 직관적으로): 끌기 중 작은 알약 하나(`.drop-zone`, `zoneHit`) — 새 장소(폰만): X "여기에 놓아 취소", 기존 장소(컴퓨터·폰): 휴지통 "여기에 놓아 삭제". 보이는 건 작은 알약, 실제 범위는 넓게: 폰은 시트 위 공간 전부(알약은 그 공간 세로 가운데), 컴퓨터는 지도 위쪽 96px 띠(알약은 지도 가운데 위). 들어가면 알약이 빨강(accent)으로 커지고 폰은 12ms 진동, 떠 있는 카드는 흐려짐(`.trash`/`.off`), 놓을 선·틈은 닫힘. 알약이 떠 있는 동안 검색창·일차 칩·맛집 칩은 0.25로(`.drop-zone-active`). 삭제는 `removeDragged`(안 탭으로 다른 안을 열며 들고 나온 장소도), 실행 취소 한 번에 복구. 폰 새 장소 끌기 시작 때 검색창 blur → 키보드 내려감(높이만 바뀐 resize는 취소하지 않고 다음 프레임에 다시 잼). **버그 수정**: 일정 카드 마우스 끌기가 `list.setPointerCapture`에 기대는데 캡처가 실제로 잡히지 않아(헤드리스에서 `hasPointerCapture` false) 포인터가 목록 밖으로 나가면 이벤트가 끊겼다 → 새 장소 끌기와 같은 `follow(drag)`(window의 pointermove/up/cancel, 끝나면 클릭 삼킴)로 따라감, `lostpointercapture` 종료 제거. 검증: dragtest 10번(기존 장소를 삭제 칸에 → 지워짐, 실행 취소로 복구), 폰 취소 칸 불·키보드 내림, 컴퓨터·폰 × 밝은·어두운 모두 통과.
- v330~331(사용자: 컴퓨터는 그냥 지도 위에 놓으면 버리기 + 살짝 효과, "여기에 놓아 삭제"가 잘 안 보임, 끌던 일정을 제자리에 둘 때 효과가 없음): 컴퓨터는 알약 없이 기존 장소를 지도(.mapwrap) 위 어디에 놓아도 삭제(`overMap`; 지도 위에 있는 동안 `.drop-over-map` → 지도에 accent 7% 붉은 막 + 안쪽 테두리, 카드는 흐려지고 작아지며 테두리 빨강). 새 장소는 그대로 패널 밖이면 취소. 폰 알약은 평소에도 진한 바탕(`--text` 바탕·`--bg` 글자, 굵게, 그림자 진하게)으로, 떠 있는 카드보다 위(z 81), 칸 안에서는 카드를 0.3으로 흐려 알약이 읽히게. 제자리: 끄는 장소가 자기 자리 위면 빈칸이 태그 색 실선·옅은 바탕에 카드 내용을 0.45로 보여 줌(`.stop-dragging.home`, 선·틈 없음), 거기 놓으면 카드가 짧게 자리 잡는 효과(`.settle`, 0.34 s, 동작 줄이기면 없음). 검증: dragtest 11번(자기 자리 위 `.home`·선 없음, 놓으면 `.settle`·순서 그대로) 포함 컴퓨터·폰 × 밝은·어두운 모두 통과.
- v332(사용자: 제자리에 놓을 때 깜빡거림): 매 프레임 `home` 클래스를 지웠다가 다시 붙였고 그 사이 위치 측정이 스타일을 갱신해 전환이 매번 다시 시작됐다 → `updateDrag`가 `place()`를 부른 뒤 한 번만 `toggle('home', drag.home)`. 놓을 때 효과는 크기 변화 없이 태그 색 테두리가 0.6 s 동안 사라지기만(`--settle`). 검증: 제자리 위 8번 움직이는 동안 그 줄의 class 변경 1번(MutationObserver), 컴퓨터·폰 × 밝은·어두운 dragtest 전부 통과.
