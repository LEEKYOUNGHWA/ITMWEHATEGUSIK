# 돌려돌려돌림판

같은 모임방에서 주변 카페와 식당을 추첨하고 결과와 대화를 공유합니다.

## 로컬 실행

[설계 문서](http://localhost:3001/design) · [개발 DB](https://supabase.com/dashboard/project/yjbukoljhaxigahsphbv)

Node.js 24 이상과 npm을 준비합니다. Windows에서는 %LOCALAPPDATA%\itmwehategusik\.env.dev에 DEV_SUPABASE_SECRET_KEY를 설정합니다. 개발 프로젝트 전용 키만 사용합니다. 다른 OS에서는 ~/.config/itmwehategusik/.env.dev를 사용합니다. 저장소 루트에서 실행합니다.

```sh
npm ci
npm run dev
```

[방 선택 화면](http://localhost:3001/)에서 **강서타워** 또는 **원서빌딩**을 선택하세요. 왼쪽 위 집 아이콘이나 방 이름을 누르면 목록으로 돌아옵니다.

- **방 만들기**에서 이름과 주소를 입력하고 지도에 핀을 찍습니다. 현재 위치나 좌표 입력도 가능합니다. 생성 후 위치는 고정됩니다.
- **방 주소**는 `/gangseo`, `/wonseo` 형식입니다. 뒤에 `/coffee`, `/lunch`, `/dinner`를 붙이면 해당 화면으로 바로 이동합니다.
- **추첨**은 반경 0~2 km 안에서 진행합니다. 등록한 가게만 보려면 노출 모드를, 공공데이터 후보까지 포함하려면 전체 랜덤을 선택하세요.
- **모바일**에서는 하단 메뉴로 돌림판, 지도, 기록·채팅을 전환합니다. HTTPS 배포 후 크롬의 홈 화면에 추가 기능으로 설치하면 방 목록에서 시작합니다.

## 식당 데이터

두 환경 모두 Supabase에서 식당을 조회합니다. [상가정보](https://www.data.go.kr/data/15083033/fileData.do)의 서울 또는 부산 CSV로 개발 DB를 갱신할 때만 아래 명령을 사용합니다.

`node scripts/import-seoul.mjs "서울.csv" --dev seoul` 또는 `node scripts/import-seoul.mjs "부산.csv" --dev busan`

업종 분류는 config/source-categories.json, 기본 좌표는 shared/places.mjs에서 관리합니다.

사용 기술, 무료 한도, ERD는 [설계 문서](DESIGN.md)에 있습니다.

## 개발과 검증

`dev`에서 작업하고 `npm test`, `npm run build`, `git diff --check`를 실행합니다. PowerShell에서 클라우드용 화면을 빌드하려면 먼저 `$env:VITE_WHEEL_CLOUD='1'`을 설정합니다.

## 운영

[서비스](https://itmwehategusik.vercel.app) · [Vercel](https://vercel.com/wehategusik/itmwehategusik) · [Supabase](https://supabase.com/dashboard/project/vtbwsnhncpqmhvmlizms) · [작업 규칙](AGENTS.md)

- **주소** — 기존 `/itm` 링크는 `/gangseo`로 이동합니다. 데이터와 이력 보존을 위해 저장 키는 `itm`을 유지합니다.
- **접근** — 방 목록은 공개됩니다. 브라우저 쿠키로 사용자를 구분하며 방 정보에 접속자 IP가 표시됩니다.
- **환경변수** — 운영용 `SUPABASE_URL`과 `SUPABASE_SECRET_KEY`는 Vercel Production 서버에만 둡니다. Git과 `VITE_` 변수에 키를 넣지 않습니다.
- **서울 자료 갱신** — `node scripts/import-seoul.mjs "서울.csv"`로 건수를 확인합니다. 운영 반영 시에만 서버 환경변수를 설정하고 `--publish`를 추가합니다. 수기 가게는 별도 테이블에 보존합니다.
- **저장** — 분리 테이블 전환을 완료했습니다. wheel_room은 보존용이며 이전 앱으로 롤백해도 이후 기록은 복사되지 않습니다.
- **배포** — 검증한 `dev`를 PR로 `main`에 병합하면 Vercel이 자동 배포합니다. `/api/health`, 방 목록, 이력과 채팅 동기화를 확인합니다.

[주아 글꼴](https://github.com/google/fonts/tree/main/ofl/jua) © 2018 The Jua Project Authors. 배포 시 [SIL OFL 1.1 원문](public/fonts/Jua-OFL.txt)을 포함합니다.
