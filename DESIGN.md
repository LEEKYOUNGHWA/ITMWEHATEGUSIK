# 돌려돌려돌림판 설계

방마다 하나의 좌표를 고정합니다. 같은 방에 들어온 사람은 같은 추첨 결과와 대화를 보고, 다른 방에서는 별도의 기록을 봅니다.

## 01 시스템 구조

<div class="flow"><div>브라우저<small>Vue · Leaflet</small></div><b>⇄</b><div>Node.js<small>HTTP · WebSocket</small></div><b>⇄</b><div>Supabase<small>PostgreSQL · Realtime</small></div></div>

브라우저는 화면을 그립니다. 서버는 후보를 계산하고 당첨자를 정합니다. DB에 변경을 저장한 뒤 같은 방의 브라우저에 결과를 보냅니다.

| 환경 | 서버 진입점 | 저장소 |
| --- | --- | --- |
| 개발 | `scripts/dev-local.mjs` · 3001번 | 개발용 Supabase |
| 운영 | Vercel · `api/ws.js` | 운영용 Supabase |
| 테스트 | Node 테스트 러너 | 격리된 메모리와 임시 테스트 자료 |

두 환경은 같은 서버 모듈을 사용하지만 데이터와 키를 공유하지 않습니다. 브라우저에는 서버 키가 전달되지 않습니다.

## 02 페이지 지도

| 주소 | 화면 | 동작 |
| --- | --- | --- |
| [/](/) | 방 선택 | 목록 조회와 방 만들기 |
| [/gangseo](/gangseo) | 강서타워 | 독립된 후보와 이력 |
| [/wonseo](/wonseo) | 원서빌딩 | 독립된 후보와 이력 |
| `/:room/coffee` | 커피방 | 카페 추첨 |
| `/:room/lunch` | 점심방 | 식당 추첨 |
| `/:room/dinner` | 회식방 | 회식 후보 추첨 |
| `/:room/places` | 가게 관리 | 수기 등록과 노출 여부 |
| `/:room/profile` | 내 정보 | 이름과 접속 이력 |
| `/:room/settings` | 환경설정 | 테마와 효과 |
| `/:room?result=ID` | 결과 공유 | 저장된 한 건 조회 |

`:room`에는 방 주소를 넣습니다. 예전 `/itm` 링크는 `/gangseo`로 이동합니다. 모바일에서는 하단 메뉴로 지도와 돌림판, 기록·채팅을 전환합니다.

## 03 API

방별 HTTP 요청은 `X-Wheel-Space` 헤더로 방을 지정합니다. 생략하면 강서타워를 사용합니다. 프로필은 브라우저의 HttpOnly 쿠키와 연결합니다.

| 메서드 | 경로 | 용도 |
| --- | --- | --- |
| GET · POST | `/api/workspaces` | 목록 조회 · 방 생성 |
| GET | `/api/session` | 기기 쿠키 발급 |
| GET | `/api/health` | 상태 및 접속자 수 |
| GET | `/api/state` | 현재 방 상태 |
| GET | `/api/places`, `/api/places/map` | 검색 목록 · 지도 후보 |
| GET | `/api/timeline/history`, `/api/timeline/chat` | 기록 페이지 조회 |
| GET · PATCH | `/api/me`, `/api/me/preferences` | 내 정보와 설정 |
| GET | `/api/me/connections` | 내 접속 내역 |
| PATCH · DELETE | `/api/chat/:id` | 본인 메시지 수정 · 삭제 |
| GET | `/api/results/:id`, `/api/sharing-config` | 공유 결과 · 공유 설정 |

### 방 생성 요청 예시

```json
{
  "slug": "team-a",
  "name": "기획팀",
  "location": {
    "name": "본사 앞",
    "lat": 37.579228,
    "lng": 126.988435
  }
}
```

생성 성공은 201, 잘못된 좌표는 400, 중복 주소는 409입니다. 방을 만든 후에는 좌표를 바꾸는 API가 없습니다. `location`은 필수이며, 방 만들기 화면은 기존 방들의 위치를 DB에서 읽어 선택지로 보여줍니다.

## 04 실시간 추첨

<div class="flow"><div>참여<small>join → welcome</small></div><b>→</b><div>추첨<small>spin → 회전</small></div><b>→</b><div>결과<small>result → 이력</small></div></div>

1. `/api/ws?space=gangseo`로 연결하고 `join`을 보냅니다.
2. 서버가 방의 좌표를 기준으로 주변 2km를 조회하고 업종·노출·선택한 반경으로 후보를 거릅니다.
3. 전체 랜덤에서는 전체 후보 중 당첨자를 정하고 최대 12곳을 돌림판에 표시합니다.
4. 서버가 시작 시각과 회전 각도를 저장합니다. 동시에 요청이 들어오면 DB 버전을 비교해 중복 반영을 막습니다.
5. 회전이 끝나면 결과를 이력에 저장하고 전달합니다. 같은 서버는 직접 전송하고 다른 서버는 Realtime을 이용합니다.

`chat`은 대화를 저장하고 `cursor`는 위치를 전달합니다. 커서 이동을 매번 DB에 기록하지 않습니다. 같은 공인 IP에서도 브라우저 쿠키로 사람을 구분하며, 같은 브라우저의 여러 탭은 한 사람으로 묶습니다.

| 커서와 효과 | 동작 |
| --- | --- |
| 전송 주기 | 5명까지 0.25초, 인원이 늘면 최대 1초 |
| 다른 서버로 전달 | 2초마다 묶어서 전송, 13명부터 간격 증가 |
| 따라다니는 돈 | 받은 커서 위치에 각 브라우저가 그림. 추가 전송 없음 |
| 클릭하면 터지는 돈 | 클릭한 사람의 화면에만 표시 |

## 05 데이터 관계

<div class="flow"><div>workspaces<small>방 · 고정 좌표</small></div><b>1:N</b><div>rooms<small>커피 · 점심 · 회식</small></div><b>1:1</b><div>room_state<small>진행 중인 회전</small></div></div>

| 기준 | 관계 | 연결 데이터 |
| --- | --- | --- |
| workspaces | 1:N | users · restaurants |
| users | 1:N | connections · 작성한 chat_messages |
| rooms | N:M | room_restaurants를 통해 restaurants 연결 |
| rooms | 1:N | spin_history에 추첨 시점의 가게와 참여자 저장 |
| workspaces | 1:1 | wheel_sync에서 revision과 동기화 상태 관리 |
| source_release | 배치 선택 | source_restaurants의 공통 업소 원본 |

### ERD

[![데이터베이스 ERD](public/erd.svg)](public/erd.svg)

그림을 누르면 크게 볼 수 있습니다. 주요 열만 표시했으며 전체 정의는 `supabase/migrations`에 있습니다.

방마다 `workspace_id`를 구분합니다. 방 위치는 코드에 두지 않고 `workspaces`와 `locations`에 저장합니다. 서울·부산 공공데이터는 방마다 복제하지 않습니다. 수기 등록 가게와 업종별 노출 설정은 공공데이터 갱신과 별도로 유지합니다.

## 06 운영과 복구

- **저장** — `wheel_read`로 읽고 `wheel_apply`로 변경분을 반영합니다. 버전 충돌이 발생하면 최신 상태에서 다시 계산합니다.
- **이관** — 기존 `wheel_room`은 보존용입니다. 현재 기록은 분리 테이블에만 쌓입니다. 앱을 이전 버전으로 되돌려도 이전 저장소에 새 기록이 복사되지 않습니다.
- **배포** — 개발 브랜치에서 테스트와 빌드를 거친 뒤 검토한 변경을 main으로 병합하면 Vercel이 배포합니다.
- **점검** — 두 방의 상태와 좌표, 후보 수, 채팅과 추첨 동기화를 확인합니다. 사용량은 DB 용량과 외부 전송량을 구분해 확인합니다.

## 07 사용 기술과 무료 한도

### 사용 기술

| 구분 | 기술 | 용도 |
| --- | --- | --- |
| 화면 | Vue 3 · Vue Router 4 · Vite 7 | 화면 구성과 빌드 |
| 지도 | Leaflet 1.9 · OpenStreetMap | 방 위치와 가게 표시 |
| 서버 | Node.js 24 이상 · ws 8 | HTTP와 WebSocket |
| 저장 | Supabase PostgreSQL · Realtime | 데이터 보관과 서버 간 전달 |
| 배포 | Vercel Functions · 서울 리전(icn1) | 화면과 서버 운영 |
| 가게 자료 | 소상공인시장진흥공단 상가정보 | 서울·부산 후보 |
| 문서 | marked | 이 문서를 화면으로 변환 |

네이버 검색과 카카오맵은 링크로만 연결하며 API 키를 쓰지 않습니다.

### 외부 서비스 무료 한도

2026-12-22에 공식 문서에서 확인한 값입니다. Vercel은 Hobby 플랜 기준입니다.

| 서비스 | 항목 | 무료 한도 |
| --- | --- | --- |
| Supabase | DB 용량 | 프로젝트당 500 MB |
| Supabase | 외부 전송량 | 월 5 GB (캐시 전송 5 GB 별도) |
| Supabase | Realtime 메시지 | 월 200만 건 · 초당 100건 |
| Supabase | Realtime 동시 연결 | 200개 |
| Supabase | 활성 프로젝트 | 2개 · 1주 미사용 시 일시 정지 |
| Supabase | 자동 백업 | 없음 |
| Vercel | 함수 CPU | 월 4시간 |
| Vercel | 함수 메모리 | 월 360 GB-시간 |
| Vercel | 함수 호출 | 월 100만 회 |
| Vercel | 데이터 전송 | 월 100 GB |
| Vercel | 함수 1회 실행 | 최대 300초 |
| Vercel | 배포 | 하루 100회 |
| OpenStreetMap | 지도 타일 | 수치 없음 · 가용성 보장 없음 · 출처 표시 필수 |

Vercel Hobby는 한도를 넘으면 대부분 30일이 지나야 해당 기능을 다시 쓸 수 있습니다. Hobby는 개인 또는 비상업 용도로만 쓸 수 있으므로 회사 업무용으로 확대할 때는 [Vercel 약관](https://vercel.com/legal/terms)을 먼저 확인합니다.

### 앱에서 미리 막는 한도

| 항목 | 앱 한도 | 도달하면 |
| --- | --- | --- |
| 서버 간 커서 메시지 | 하루 24,000건 (30일 72만 건) | 다른 서버 사람의 커서만 중단 |
| 커서 전송량 | 하루 약 1 GB | 커서 공유 중단 |
| 방 동시 연결 | 64개 | 새 연결 거절 |
| WebSocket 연결 | 275초 | 자동으로 다시 연결 |
| 채팅 한 건 | 2,000자 | 전송 거절 |

커서 한도는 모든 방이 함께 쓰며 매일 오전 9시(한국 시간)에 초기화됩니다. 커서가 멈춰도 채팅과 추첨은 계속 동작합니다. 채팅과 추첨 메시지는 이 한도에 포함하지 않습니다.

Supabase SQL Editor에서 사용량을 확인합니다.

```sql
select day, messages, bytes from public.wheel_budget;
select pg_size_pretty(pg_database_size(current_database()));
```

출처: [Supabase 요금](https://supabase.com/pricing) · [Realtime 한도](https://supabase.com/docs/guides/realtime/limits) · [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Vercel 함수](https://vercel.com/docs/functions/limitations) · [Vercel 한도](https://vercel.com/docs/limits) · [OSM 타일 정책](https://operations.osmfoundation.org/policies/tiles/)

문서 구성은 [arc42](https://arc42.org/overview/)와 [C4](https://c4model.com/diagrams)를 참고했습니다.
