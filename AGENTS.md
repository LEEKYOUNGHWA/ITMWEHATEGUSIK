# 사람과 AI가 함께 따르는 현재 작업 규칙

실행·데이터·배포 절차는 README.md를 따른다.

## 브랜치와 배포

- Vercel은 main 병합 시 자동 배포한다. 기존 PC 배포 감시는 .deploy/releases와 3000번을 사용한다. 미커밋 로컬 코드는 서비스에 반영되지 않는다.
- 브랜치는 dev와 main 두 개를 사용한다. 사람과 AI 모두 dev에서 직접 개발·커밋·푸시하고, 검증한 변경을 dev에서 main으로 병합한다. 별도 기능 브랜치는 만들지 않는다.
- 시작 전 git branch --show-current, git status --short, git diff로 기존 변경을 확인한다. 사용자 변경을 보존하고 작업 파일만 스테이징한다. config/restaurants.json의 기존 사용자 변경을 임의로 포함하지 않는다.
- 깨끗한 폴더에서 작업을 시작할 때 dev 전환 → git pull --ff-only origin dev 순서를 따른다. 원격 dev가 없으면 공유 브랜치 게시 여부를 먼저 확인한다. 미커밋 변경을 임의의 reset/clean/복구/stash로 지우거나 숨기지 않는다.
- 여러 사람이 dev에 푸시하므로 푸시 전 git fetch origin 후 origin/dev를 병합하여 다른 사람의 변경을 반영하고 충돌을 해결·재검증한다. 강제 푸시하지 않는다.
- dev 푸시는 서비스 배포가 아니다. 검증한 dev를 main 대상 PR로 검토·병합하고 main에 푸시하면 배포를 유발한다. 커밋·푸시·main 병합은 사용자가 요청한 범위를 따른다.
- 일반 개발을 위해 3000번 서버나 자동 배포 감시를 종료·재시작하지 않는다.

## 개발 DB와 검증

- npm ci 후 npm run dev로 실행한다. http://localhost:3001 에서 개발 전용 Supabase를 사용하며 운영 키나 파일 저장소로 대체하지 않는다.
- 키는 저장소 밖에 둔다. .dev-data, data, .deploy, CSV, 비밀 파일은 커밋하거나 푸시하지 않는다.
- npm test는 외부 DB 없이 격리해 실행한다. 변경에 맞는 테스트와 빌드를 수행하고 git diff --check로 확인한다.
- 실제 운영 데이터를 테스트 자료로 사용하지 않는다. 이전 PC 배포 감시는 일반 개발 중에 조작하지 않는다.
