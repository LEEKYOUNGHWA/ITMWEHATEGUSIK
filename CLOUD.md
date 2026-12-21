# Vercel과 Supabase 운영

[서비스](https://itmwehategusik.vercel.app) · [Vercel](https://vercel.com/wehategusik/itmwehategusik) · [Supabase](https://supabase.com/dashboard/project/vtbwsnhncpqmhvmlizms)

## 배포

- 로컬은 Node.js 26에서 `npm ci`, `npm run dev`로 시작한다. http://localhost:3001 과 .dev-data는 운영 DB와 분리되어 있다.
- 변경은 dev에서 작업한다. `npm test`, `npm run build`, `git diff --check`를 통과한 후 원격 dev 변경을 반영한다. 검토한 dev를 main에 병합하면 Vercel이 자동 배포한다. 기존 PC의 자동 배포 감시가 실행 중이면 그쪽도 main을 따라간다.
- 첫 클라우드 배포는 작업 폴더에서 Vercel CLI로 수행했다. 이번 변경이 원격에 반영되기 전에 예전 구조의 main을 배포하면 실시간 연결이 끊길 수 있다.
- 연결한 작업 폴더에서 직접 배포할 때는 `vercel deploy --prod`를 실행한다. 이 명령은 미커밋 파일도 반영하므로 대상 파일을 확인한다. 장애 시 Vercel의 Deployments에서 이전 정상 배포를 선택한다. DB는 별도로 유지된다.
- 환경변수 SUPABASE_URL과 SUPABASE_SECRET_KEY는 Production에만 등록했다. Preview에는 운영 DB를 연결하지 않았다. 별도의 미리보기 DB가 필요하면 독립 프로젝트에 supabase/migrations의 SQL을 적용하고 해당 환경에만 전용 키를 설정한다. VITE_ 접두어가 붙은 변수에는 키를 넣지 않는다.
- .env.local은 로컬 전용 비밀 파일이다. 이 폴더는 OneDrive 아래 있으므로 파일을 공유하지 않는다. 파일이 노출되면 Supabase에서 새 키를 발급해 Vercel에 교체하고 재배포한 후 기존 키를 폐기한다.

## 저장과 실시간 연결

- api/ws.js에서 Vercel 웹소켓과 HTTP API를 처리한다. 브라우저는 HttpOnly 쿠키로 구분한다. 쿠키를 삭제하면 다른 사용자로 인식한다. 링크를 아는 사람은 참여와 식당 편집이 가능하다.
- 서버가 Supabase의 wheel_room 한 행에 방과 파일 상태를 저장한다. 변경은 revision 일치 시에만 반영한다. Vercel 인스턴스가 바뀌면 최신 상태를 읽는다. 큰 채팅 기록을 계속 유지할 때는 별도 테이블로 분리하는 것이 좋다.
- 최초 목록은 config/restaurants.json이다. 개발용 예시 가게, 기존 PC의 data 폴더, 서울 원본 CSV는 업로드하지 않는다. 커피방과 회식방은 정보등록방에서 후보를 각각 두 곳 이상 등록하고 반경과 노출 조건을 확인한다. 서버에서 CSV 재적용은 로컬에서만 가능하다.
- 같은 서버의 마우스 이동은 Supabase Realtime을 거치지 않는다. 다른 서버에는 최신 좌표를 묶어 전송한다. UTC 자정(한국 시간 오전 9시)에 일일 예산을 갱신한다. 서버 간 마우스 메시지는 하루 최대 24,000건으로 계산하고, 웹소켓 마우스 전송에는 하루 합계 최대 10억 바이트를 100만 바이트씩 할당한다. 프레임당 256바이트로 계산하며 실제 사용량과 차이가 있다.
- 예산이 소진되면 해당 마우스 전송을 멈춘다. 이 제한은 채팅, 추첨, DB 조회, 정적 파일과 서버 실행량에 적용되지 않는다. Vercel Usage와 Supabase Usage에서 총량을 확인한다. Supabase SQL Editor에서 아래 쿼리로 마우스 예산과 저장 크기를 확인할 수 있다.

```sql
select day, messages, bytes from public.wheel_budget;
select revision, pg_column_size(state) as stored_bytes from public.wheel_room;
```

## 점검

배포 후 /api/health의 ok 값, 서로 다른 브라우저의 접속자 목록과 커서, 채팅, 추첨 동기화를 확인한다. 무료 DB가 비활성으로 일시 중지되면 Supabase 대시보드에서 재개한다.
