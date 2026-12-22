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
| [/gangseo](/gangseo) | 강서타워 | 기존 데이터 키 `itm` 유지 |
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

생성 성공은 201, 잘못된 좌표는 400, 중복 주소는 409입니다. 방을 만든 후에는 좌표를 바꾸는 API가 없습니다.

## 04 실시간 추첨

<div class="flow"><div>참여<small>join → welcome</small></div><b>→</b><div>추첨<small>spin → 회전</small></div><b>→</b><div>결과<small>result → 이력</small></div></div>

1. `/api/ws?space=gangseo`로 연결하고 `join`을 보냅니다.
2. 서버가 방의 좌표를 기준으로 주변 2km를 조회하고 업종·노출·선택한 반경으로 후보를 거릅니다.
3. 전체 랜덤에서는 전체 후보 중 당첨자를 정하고 최대 12곳을 돌림판에 표시합니다.
4. 서버가 시작 시각과 회전 각도를 저장합니다. 동시에 요청이 들어오면 DB 버전을 비교해 중복 반영을 막습니다.
5. 회전이 끝나면 결과를 이력에 저장하고 전달합니다. 같은 서버는 직접 전송하고 다른 서버는 Realtime을 이용합니다.

`chat`은 대화를 저장하고 `cursor`는 위치를 전달합니다. 커서 이동을 매번 DB에 기록하지 않습니다. 같은 공인 IP에서도 브라우저 쿠키로 프로필을 구분하고 각 연결의 커서를 따로 표시합니다.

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

방마다 `workspace_id`를 구분합니다. 서울·부산 공공데이터는 방마다 복제하지 않습니다. 수기 등록 가게와 업종별 노출 설정은 공공데이터 갱신과 별도로 유지합니다.

## 06 운영과 복구

- **저장** — `wheel_read`로 읽고 `wheel_apply`로 변경분을 반영합니다. 버전 충돌이 발생하면 최신 상태에서 다시 계산합니다.
- **이관** — 기존 `wheel_room`은 보존용입니다. 현재 기록은 분리 테이블에만 쌓입니다. 앱을 이전 버전으로 되돌려도 이전 저장소에 새 기록이 복사되지 않습니다.
- **배포** — 개발 브랜치에서 테스트와 빌드를 거친 뒤 검토한 변경을 main으로 병합하면 Vercel이 배포합니다.
- **점검** — 두 방의 상태와 좌표, 후보 수, 채팅과 추첨 동기화를 확인합니다. 사용량은 DB 용량과 외부 전송량을 구분해 확인합니다.

문서 구성은 [arc42](https://arc42.org/overview/)와 [C4](https://c4model.com/diagrams)를 참고했습니다.
