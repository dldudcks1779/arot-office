# 운영

배포하는 운영체제는 Windows, Mac(Apple Silicon·Intel), Linux(x64)다(결정 0031, 0065, 0167). Mac판은 Apple 개발자 서명 없이 GitHub Actions의 Mac 빌드 기계에서 두 가지를 함께 만들고, Mac·Linux판은 사용자들의 보고로 확인한다.

## 처음 한 번

필요한 것: Node 22.12 이상(npm 10 이상), Rust(`cargo`), 설치 파일을 만들려면 Windows 10/11 SDK.

```bash
git clone https://github.com/pblsketch/ieumoffice.git
cd ieumoffice
export PATH="$HOME/.cargo/bin:$PATH"   # cargo가 PATH에 없을 때(Git Bash). 엑셀 처리 프로그램 빌드에 필요
npm ci                                  # 잠금 파일 그대로 설치. 용량이 크다
npm run fixtures                        # 테스트용 문서 만들기. 테스트보다 먼저
npm run native:build -w @genoffice/sheets      # 엑셀 처리 프로그램(Rust) 빌드
npm run native:build -w @genoffice/file-parse  # 문서 텍스트 추출 사이드카(`ieum-parse-sidecar`, Rust) 빌드
```

- `npm ci` 대신 `npm install`을 쓰면 잠금 파일이 바뀔 수 있다. 의존성을 실제로 바꿀 때만 쓴다.
- 커밋하려면 저장소에 작성자 정보를 넣는다. 주소는 GitHub의 비공개 주소를 쓴다(`git config user.email "<계정>@users.noreply.github.com"`).

## 개발과 실행

| 하려는 일                         | 명령                                | 알아 둘 것                                                          |
| --------------------------------- | ----------------------------------- | ------------------------------------------------------------------- |
| 모든 편집기와 앱 창을 개발 모드로 | `npm run dev`                       | preload를 고쳤으면 다시 빌드해야 화면이 뜬다                        |
| 전체를 빌드해서 앱 실행           | `npm run shell`                     | 편집기들, 명령어, 껍데기 앱 순으로 빌드한 뒤 실행                   |
| 전체 빌드만                       | `npm run build:all`                 | 화면 확인 스크립트(`npm run test:e2e`)는 이 결과물을 띄운다         |
| 껍데기 앱만 다시 빌드             | `npm run build -w @genoffice/shell` | 편집기 뒷단(`apps/*/src/main`)을 고친 뒤에는 이것까지 해야 반영된다 |

개발·시험 실행은 설치본과 다른 데이터 폴더(`%APPDATA%\IeumOffice-Dev`)를 쓴다. 설치본은 `%APPDATA%\IeumOffice`다.

## 검사

```bash
npm run typecheck
npx eslint . --ignore-pattern "<저장소 안의 다른 작업 사본 폴더>/**"   # 사본이 없으면 npm run lint
npm run format:check
npm run licenses
npm run check:theme-colors
npm run check:english-comments
npm run check:help-langs
npm run check:lang-count
npm run check:skill-version
npm run check:no-genspark
```

테스트는 작업 공간별로 돌린다. `npm test`는 첫 실패에서 멈추는데, Windows에서는 원본 코드 그대로도 실패하는 테스트가 있기 때문이다.

```bash
npm run test -w @genoffice/ai-provider      # 작업 공간 하나
cd apps/sheets && npx vitest run            # 엑셀 편집기: Rust 빌드를 건너뛰고 테스트만
cd apps/shell && npx vitest run tests/<파일>.test.ts   # 파일 하나만
```

- 실패가 나오면 그 파일만 따로 다시 돌려 본다. 여러 작업을 동시에 돌릴 때만 시간 초과로 떨어지는 테스트가 있다.
- `npm run test:parallel`(`tools/run-workspace-tests.mjs`)은 같은 작업 공간들을 2개씩 동시에 돌린다. 출력은 작업 공간별로 모아 보여 주고, 끝에 작업 공간마다 걸린 시간과 성공 여부 표가 나온다. 동시 실행 수는 `TEST_JOBS=<n>`, 작업 공간마다의 vitest 워커 수는 `VITEST_MAX_WORKERS`로 바꾼다. 빠르지만 다른 일이 도는 PC에서는 시간 초과가 날 수 있으므로, 합치기 전 검사는 `npm test`로 한다.
- CI는 같은 러너 안에서는 한 번에 하나씩 돌리되, `TEST_SHARD=<번호>/<전체>`(예: `2/4`)로 작업 공간을 4개 러너에 나눠 돌린다. 작업 공간이 새로 생기면 루트 `test` 스크립트에만 넣으면 어느 한 조각에 자동으로 들어간다. `TEST_SHARD_LIST=1`을 함께 주면 그 조각의 작업 공간 목록만 출력한다.
- 원본 코드에서도 실패하던 테스트인지는 손대지 않은 원본 사본에서 같은 파일을 돌려 확인한다. 짐작으로 넘기지 않는다.

## 환경변수

| 이름                                                            | 역할                                                                                                               | 쓰이는 곳                                                                                                         |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `GENOFFICE_USER_DATA`                                           | 데이터 폴더를 다른 곳으로 돌린다                                                                                   | 앱, 명령어. 화면 확인 스크립트가 임시 폴더를 줄 때 쓴다                                                           |
| `GENOFFICE_LANG`                                                | 화면 언어를 강제한다                                                                                               | 앱. 화면 확인 스크립트는 기본으로 영어를 준다                                                                     |
| `GENOFFICE_AI_SETTINGS`                                         | 명령어가 읽을 AI 설정 파일 위치                                                                                    | 명령어, MCP                                                                                                       |
| `GENOFFICE_APP_BIN`                                             | 명령어가 띄울 앱 실행 파일 위치                                                                                    | 명령어(화면이 필요한 변환)                                                                                        |
| `GENOFFICE_ALLOWED_ROOTS`                                       | 명령어가 읽고 쓸 수 있는 폴더를 제한한다(PATH처럼 여러 개)                                                         | 명령어, MCP                                                                                                       |
| `GENOFFICE_AUDIT_LOG`                                           | 명령어 실행 기록의 위치. `off`면 끈다                                                                              | 명령어                                                                                                            |
| `GENOFFICE_MCP_TOKEN`                                           | `ieumoffice mcp --http`가 요청마다 요구할 값. `--token`이 없을 때 읽는다                                           | MCP                                                                                                               |
| `GENOFFICE_TRUST_PROXY_HEADERS`                                 | `1`이면 HTTP MCP 서버가 앞단 프록시가 붙인 `X-Forwarded-*` 머리글을 믿는다. 믿을 수 있는 프록시 뒤에서만 켠다      | MCP(`--http`)                                                                                                     |
| `GENOFFICE_AUTH_DIR`                                            | `~/.ieumoffice` 대신 쓸 폴더. 명령어 실행 기록과 명령어 위치 기록이 여기로 간다                                    | 명령어, 앱                                                                                                        |
| `GENOFFICE_HOME`                                                | 에이전트 설정 폴더를 찾을 때의 홈 폴더                                                                             | 명령어(`mcp install`, 스킬 설치)                                                                                  |
| `GENOFFICE_MCP_COMPACT_SCHEMAS`                                 | MCP 도구 설명을 짧게 낸다                                                                                          | MCP                                                                                                               |
| `GENOFFICE_GOOGLE_CLIENT_ID` / `GENOFFICE_GOOGLE_CLIENT_SECRET` | 껍데기 앱을 빌드할 때 넣는 Google OAuth 클라이언트(결정 0033). 없으면 드라이브 기능이 빠진다. 저장소에 적지 않는다 | 빌드(`npm run build -w @genoffice/shell`, `build:all`, 설치 파일 만들기)                                          |
| `XLSX_SIDECAR_PATH`                                             | 엑셀 처리 프로그램의 위치를 바꾼다. 설치본과 엑셀 편집기 테스트에는 듣지 않는다                                    | 혼자 띄운 엑셀 편집기, 명령어                                                                                     |
| `GENOFFICE_PARSE_SIDECAR`                                       | `0` 또는 `off`면 `ieum-parse-sidecar`(Rust)를 끄고 TypeScript 추출·탐색·토큰화로 내린다                            | `packages/file-parse`, `apps/shell` 파일 색인                                                                     |
| `GENOFFICE_PARSE_SIDECAR_PATH`                                  | `ieum-parse-sidecar` 실행 파일의 경로를 직접 지정한다(시험·개발용)                                                 | `packages/file-parse`                                                                                             |
| `GENOFFICE_PDF_PDFIUM`                                          | `0` 또는 `off`면 PDF 텍스트 추출의 PDFium WASM 기본 경로를 끄고 `pdfjs-dist`로 내린다                              | `packages/file-parse`                                                                                             |
| `GENOFFICE_PDFIUM_WASM_PATH`                                    | PDF 텍스트 추출에 쓸 `pdfium.wasm` 파일의 경로를 직접 지정한다(시험·개발용)                                        | `packages/file-parse`                                                                                             |
| `GENOFFICE_HWP5_WASM`                                           | `0` 또는 `off`면 `@genoffice/hwp5-wasm`을 끄고 JS `cfb` 경로로 내린다                                              | `apps/hwp` 메인, `packages/cli`(`hwp apply`)                                                                      |
| `GENOFFICE_HWP5_WASM_PATH`                                      | `hwp5_bg.wasm` 파일의 경로를 직접 지정한다                                                                         | `apps/hwp` 메인, `packages/cli`                                                                                   |
| `GENOFFICE_PRINT_LAYOUT_RUST`                                   | `0` 또는 `off`면 고급 인쇄 배치의 Rust WASM을 끄고 기존 JS(`pdf-lib`·`node:zlib`) 경로로 내린다                    | `packages/print-layout`                                                                                           |
| `GENOFFICE_PRINT_LAYOUT_WASM_PATH`                              | `print_layout_bg.wasm` 파일의 경로를 직접 지정한다(시험·개발용)                                                    | `packages/print-layout`                                                                                           |
| `GENOFFICE_WHITEBOARD_WASM_PATH`                                | `whiteboard_engine_bg.wasm` 파일의 경로를 직접 지정한다(시험·개발용)                                               | `packages/whiteboard-engine`                                                                                      |
| `IEUM_BUNDLED_PYTHON_OFF`                                       | `1`이면 내장 Python을 "쓸 수 없음"으로 본다(결정 0232). 한글 고수가 빠지고 대체 스킬이 돌아온다. 시험용            | 앱                                                                                                                |
| `IEUM_ALLOW_NO_PYTHON`                                          | `1`이면 Windows 설치본을 내장 Python 없이 만든다. 없으면 Python 준비가 실패할 때 패키징이 멈춘다                   | 빌드(`dist:win`)                                                                                                  |
| `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY`                      | 프록시                                                                                                             | 앱이 직접 보내는 요청, 명령어. 구독 프로그램에는 이 변수가 그대로 전달된다(프로그램이 따르는지는 확인하지 않았다) |

이름에 `GENOFFICE_`가 남아 있는 것은 일부러다. 내부 이름은 원본과 같게 둔다.

## 실제 구독으로 확인하기

구독 연동을 고쳤으면 테스트만으로 끝내지 않고 이 PC의 실제 구독으로 확인한다. 사용자의 한도를 쓰는 일이므로 필요한 횟수만 한다.

1. `npm run build:all`
2. 빌드된 앱을 임시 데이터 폴더로 띄운다(`e2e/helpers.ts`의 `launchShell`). 제공자와 모델은 그 폴더의 `ai-settings.json`에 미리 적는다. 예: `{ "provider": "claude-code", "providers": { "claude-code": { "apiKey": "", "model": "haiku" } }, "subscriptionNoticeSeen": true }`. 확인에는 가장 작은 모델을 쓴다.
3. 확인할 것: Claude로 도구 호출이 든 대화 한 번(문서에 문단을 넣게 하고 **한 번만** 들어갔는지 본다), Claude로 사진이 든 대화 한 번, Codex로 도구 호출이 든 대화 한 번, 실행 중 중단했을 때와 실행 중 앱을 껐을 때 앱의 하위 프로세스에 `claude`·`codex`가 남지 않는지.
4. 하위 프로세스는 앱 프로세스의 자손만 센다. 같은 PC에서 사람이 따로 쓰는 Claude·Codex와 구분해야 한다.

## Google 드라이브 준비하기 (저장소 주인)

드라이브 연결(결정 0033, 0085)에는 저장소 주인의 Google Cloud 프로젝트가 있어야 한다. Google API 약관에 동의하는 일이라 주인만 한다.

1. [Google Cloud 콘솔](https://console.cloud.google.com/)에서 프로젝트를 만들고 **Google Drive API**를 켠다.
2. **Google 인증 플랫폼 → 브랜딩**: 앱 이름(이음오피스), 지원 이메일, 홈페이지(`https://ieumoffice.vercel.app`), 개인정보 처리방침(`PRIVACY.md`를 소개 사이트에 올린 주소). 승인된 도메인에 홈페이지 도메인을 넣는다.
3. **대상**: 사용자 유형 "외부". 처음에는 게시 상태를 "테스트"로 두고 시험할 Google 계정을 테스트 사용자로 넣는다(100명까지). 테스트 상태의 로그인은 7일마다 끊긴다.
4. **데이터 액세스**: 범위 `https://www.googleapis.com/auth/drive.file` 하나를 넣는다. 일반 등급이다. Google 선택 창(`trigger_onepick`)은 이 범위 하나만 허락한다. **Google Picker API**를 켤 필요는 없다(선택 창이 OAuth 동의 화면 안에서 뜬다).
5. **클라이언트**: 유형 "데스크톱 앱"으로 만들고 클라이언트 ID와 비밀값을 받는다.
6. 빌드할 때 두 값을 환경변수로 준다. 예(Git Bash): `GENOFFICE_GOOGLE_CLIENT_ID=… GENOFFICE_GOOGLE_CLIENT_SECRET=… npm run build:all`. 값은 저장소, 커밋, 로그에 남기지 않는다.
7. 공개 전: 게시 상태를 "프로덕션"으로 바꾼다. `drive.file`은 일반 등급이라 브랜딩 검증(Search Console의 도메인 소유 확인, 홈페이지와 같은 도메인의 개인정보 처리방침)만 있으면 되고, 제한 권한의 시연 영상과 연간 보안 심사(CASA)는 없다. 예전에 `drive`로 낸 검증 신청이 남아 있으면 데이터 액세스에서 `drive`를 빼고 Google에 범위를 좁혔다고 답한다. 검증이 끝나기 전에는 공개 설치 파일에 클라이언트를 넣지 않는다.

확인할 것(시험 계정으로): 학습 확인에 체크하기 전에는 연결 버튼이 눌리지 않는지, 연결, "Google 드라이브에서 고르기"로 Google 선택 창이 뜨고 고른 파일(여러 개)이 탭으로 열리는지, "고른 파일" 목록과 그 안의 검색, PDF·워드·Google 문서 열기, Google 문서 저장 때 Office 파일이 같은 폴더나 내 드라이브에 생기는지, 두 번째 고르기 뒤에도 처음 고른 파일이 열리는지, 저장 뒤 드라이브에 올라갔는지, 다른 곳에서 고친 뒤 저장할 때의 질문, 보기 전용 파일 저장, AI 창의 "드라이브에서 찾아 요약해 줘", 드라이브를 읽은 대화에서 웹 검색이 거절되는지, 연결 끊기 뒤 Google 계정의 "서드 파티 앱" 목록에서 사라졌는지.

## 무료 모델 점검

OpenRouter 무료 연결에서 고를 수 있는 모델은 `packages/ai-provider/src/free-ai.ts`의 `OPENROUTER_FREE_MODELS`다. 무료 모델은 예고 없이 생기고 사라지므로 두 단계로 살핀다.

1. **목록 확인(매주, 자동).** `.github/workflows/free-models.yml`이 월요일 오전 9시에 OpenRouter의 공개 모델 목록과 비교한다. 키를 쓰지 않고 무료 요청도 쓰지 않는다. 앱이 보여 주는 모델이 사라졌거나 도구 호출 지원이 꺼졌으면 실행이 실패로 끝나고 실행 결과 요약에 보고서가 남는다. 실패한 예약 실행은 GitHub이 저장소 주인에게 메일로 알린다. 시험해 볼 새 무료 모델은 같은 요약과 알림 줄에 남고 실행은 통과한다(결정 0138). 후보는 거의 매주 생겨서, 후보로도 실패하던 때에는 모델이 사라졌다는 실패가 그 사이에 묻혔다. 이 PC에서는 `npm run free-models:check`로 같은 보고서를 본다.
2. **앱에서 시험(사람이).** `npm run build:all` 뒤 `npm run free-models:trial`. 후보마다 도구 하나짜리 짧은 요청을 보내고, 통과하면 빌드된 앱의 워드 편집기에서 두 요청(문단 넣기, 제목 바꾸고 요약 목록 넣기)을 시킨 뒤 결과를 표로 낸다. 모델 이름을 붙이면 그 모델만, `--listed`를 붙이면 앱이 지금 보여 주는 모델을 다시 시험한다.

- 시험은 설치된 앱에 저장된 OpenRouter 키(`%APPDATA%/IeumOffice/ai-settings.json`)로 하고 그 키의 하루 무료 요청을 쓴다. 키는 화면에 찍히지 않는다. 앱이 봉인한 키(결정 0063)는 이 저장소의 빌드(없으면 설치된 앱)를 `--reveal-ai-secrets`로 띄워 풀고, 그 프로세스와 앱 시험의 환경에만 둔다. 풀지 못하면 시험을 시작하지 않는다. 봉인된 글자를 키로 보내면 모든 후보가 401로 떨어진 것으로 적히기 때문이다. 모델 하나에 짧은 확인 1번, 앱 시험 약 12번이 든다. 남은 수가 모자라면 그 모델은 건너뛴다.
- 통과한 모델은 실행기가 알려 주는 대로 `OPENROUTER_FREE_MODELS`에 더한다. 순서가 곧 새 연결의 기본 모델 순위이므로 맨 앞은 함부로 바꾸지 않는다.
- 떨어진 모델은 실행기가 `tools/free-models-rejected.json`에 날짜·이유와 함께 적는다. 거기 있는 모델은 매주 확인에서 후보로 다시 나오지 않는다. 다시 시험하려면 그 줄을 지운다.
- 앱의 선택기는 시험하지 않은 `:free` 모델도 시험된 모델 뒤에 보이고, 떨어진 모델만 뺀다(결정 0148). 앱은 떨어진 모델을 `packages/ai-provider/src/free-ai.ts`의 `OPENROUTER_REJECTED_FREE_MODELS`로 갖는다. JSON에 줄을 더하거나 지우면 그 상수도 같이 고친다. 다르면 `free-ai.test.ts`가 실패한다.
- 앱이 보여 주는 모델이 사라졌다는 보고가 오면 목록에서 빼고 `RETIRED_MODELS`(`packages/ai-provider/src/providers.ts`)에 다음 모델로 가는 줄을 넣은 뒤 새 버전을 낸다. 그 전에도 앱은 OpenRouter 목록을 받으면 그 모델을 선택기에서 감추고, 그 모델로 연결된 사람을 남아 있는 첫 모델로 옮긴다(결정 0138). 이 동작이 없는 예전 판에서는 그 모델을 고른 사용자가 실패를 본다.

## Windows 설치 파일 만들기

```bash
export PATH="$HOME/.cargo/bin:$PATH"
npm run native:build -w @genoffice/sheets
npm run native:build -w @genoffice/file-parse
# 만들어진 apps/sheets/native/xlsx-engine/target/release/xlsx-sidecar.exe 를
#   apps/sheets/native/xlsx-engine/target/x86_64-pc-windows-gnu/release/ 로 복사한다
# ieum-parse-sidecar.exe 는 target/release/ 경로를 그대로 읽으므로 복사하지 않아도 된다
npm run dist:win -- -- --publish never
```

- 결과물은 `apps/shell/release`에 생긴다. 설치 파일 `IeumOffice-Setup-<버전>.exe`와 `latest.yml`.
- `--publish never`를 빼면 빌드 도구가 GitHub에 올리려 한다.
- 스캔 문서 글자 인식 도우미(`win-ocr.exe`)가 이 과정에서 컴파일된다. Windows SDK가 없으면 여기서 멈춘다.
- 설치 파일에는 서명이 없다. 설치할 때 Windows가 "알 수 없는 게시자" 경고를 띄운다.
- 패키징이 내장 Python을 준비한다(아래 "내장 Python"). 대상마다 처음 한 번은 인터넷이 있어야 한다. 준비가 실패하면 Windows 패키징은 멈춘다.

## 성장 기록

이용자 수는 앱이 보내는 통계가 없으므로, GitHub가 공개하는 배포 신호로만 본다.
`npm run growth`를 실행하면 그날의 기록(릴리스 다운로드 수, 스타, 포크)을
`docs/tracking/growth-history.json`에 더하고, 소개 문서의 배지가 읽는 요약을
`docs/tracking/growth-latest.json`에 쓴다. GitHub Actions의 Growth 워크플로우가
한 시간마다(매시 17분) 같은 일을 하고, 바뀐 것이 있으면 기록 커밋 하나를 `main`에
쌓는다. `growth-history.json`은 하루에 한 줄을 유지한다. 같은 날 다시 기록하면 그날
줄을 덮어쓰므로, 그날의 마지막 기록이 하루치로 남는다. 소개 문서의 배지를 실시간에
가깝게 두려는 것이며, 소개 사이트는 같은 값을 GitHub API에서 직접 읽는다.

```bash
npm run growth           # 그날 기록을 더한다(수동 실행)
npm run growth:report    # 전일 대비 증감과 7일 추이 보기
```

숫자의 뜻:

- 다운로드 합계는 설치 파일 전체 합계다. Windows 설치 수는 `.exe`, macOS 설치 수는
  `.dmg`와 `.zip`, Linux 설치 수는 `.AppImage`·`.deb`·`.rpm`을 더한 것이다.
- 업데이트 확인(`latest*.yml` 내려받기)은 설치된 앱의 자동 업데이트 확인 횟수다.
  설치 수와 섞어 보지 않는다.
- 같은 PC에서의 재설치도 설치 수에 더해진다. 정확한 이용자 수가 아니라 추이다.

주 확인 루틴: `npm run growth:report`로 7일 Windows 설치 추이를 본다. 숫자가
눈에 띄게 자라면 소개 문서의 배지를 더 눈에 띄는 자리로 옮기는 것을 생각한다.

## Mac 설치 파일 만들기

저장소 주인에게 Mac이 없으므로 GitHub Actions에서 만든다.

1. GitHub 저장소의 Actions 탭 → **macOS build** → **Run workflow**. 가지는 릴리스 태그가 가리킬 커밋이 있는 가지를 고른다.
2. 끝나면 실행 결과의 Artifacts에서 `ieumoffice-mac`을 내려받는다. 안에 `IeumOffice-<버전>-arm64.dmg`, `IeumOffice-<버전>-x64.dmg`, `IeumOffice-<버전>-arm64-mac.zip`, `IeumOffice-<버전>-mac.zip`(Intel), `latest-mac.yml`(베타 버전 번호면 `beta-mac.yml`)이 있다.

- 빌드는 `GENOFFICE_MAC_X64=1`로 두 앱을 묶는다. 두 앱이 한 자리를 나눠 쓰는 엑셀 처리 프로그램, 문서 추출 사이드카(`ieum-parse-sidecar`), 글자 인식 도우미는 두 CPU를 담은 파일(`native:build:universal`, lipo)이어야 한다. 빌드는 두 앱 모두 ad hoc 서명이 되었는지, 들어 있는 프로그램이 그 앱의 CPU를 담는지 검사하고, 두 앱을 창 없이 띄워(Intel판은 Rosetta로) Markdown·CSV 파일을 PDF로 내보내 본다. 하나라도 실패하면 결과를 올리지 않는다.
- 비밀 값을 쓰지 않는다. **release_tag**를 적고 `main`에서 실행하면, 빌드가 통과한 뒤 그 태그의 이미 공개된 릴리스에 dmg, zip, `latest-mac.yml`을 붙인다(빌드한 버전과 태그가 같을 때만). 비워 두면 결과물만 남는다. 순서는 `docs/releasing.ko.md`의 "Mac 설치 파일"이다.
- Mac에서 직접 만들 때: `npm ci`, `npm run build:all`, `npm run dist:mac -w @genoffice/shell -- --publish never`(Apple Silicon만). Intel용까지 묶으려면 그 전에 `npm run native:build:universal -w @genoffice/sheets`와 `npm run native:build:universal -w @genoffice/file-parse`를 하고 `GENOFFICE_MAC_X64=1`을 켠다. 루트의 `npm run dist:mac`은 원본의 경로라 쓰지 않는다.

## Linux 설치 파일 만들기

GitHub Actions에서 만든다.

1. GitHub 저장소의 Actions 탭 → **Linux build** → **Run workflow**. 가지는 릴리스 태그가 가리킬 커밋이 있는 가지를 고른다.
2. 끝나면 실행 결과의 Artifacts에서 `ieumoffice-linux-x64`를 내려받는다. 안에 `IeumOffice-<버전>.AppImage`, `ieumoffice_<버전>_amd64.deb`, `ieumoffice-<버전>.x86_64.rpm`, `latest-linux.yml`(베타 버전 번호면 `beta-linux.yml`)이 있다.

- 빌드는 앱 실행 파일, 엑셀 처리 프로그램, 터미널 명령어가 실행 가능하게 들어갔는지 검사하고, deb의 의존성이 Ubuntu 24.04(64비트 time_t 전환으로 `t64` 이름이 쓰이는 곳)에서도 풀리는지 확인한 뒤, 만든 앱을 Xvfb 아래에서 창 없이 띄워 Markdown·CSV 파일을 PDF로 내보내 본다. 하나라도 실패하면 결과를 올리지 않는다.
- 엑셀 처리 프로그램과 문서 추출 사이드카(`ieum-parse-sidecar`)는 빌드 기계의 glibc가 아니라 glibc 2.28 기준으로 링크한다(`cargo zigbuild`, 기준 값은 워크플로의 `LINUX_GLIBC_FLOOR`). 빌드는 묶음 안의 실행 파일과 라이브러리가 모두 이 기준 안의 glibc만 요구하는지 보고, Ubuntu 20.04 컨테이너에 deb를 깔아 CSV를 내보내 본다.
- 비밀 값을 쓰지 않는다. **release_tag**를 적고 `main`에서 실행하면, 빌드가 통과한 뒤 그 태그의 이미 공개된 릴리스에 AppImage, deb, rpm, `latest-linux.yml`을 붙인다(빌드한 버전과 태그가 같을 때만). 비워 두면 결과물만 남는다. 순서는 `docs/releasing.ko.md`의 "Linux 설치 파일"이다.
- Linux(x64)에서 직접 만들 때(`rpm` 패키지가 설치되어 있어야 한다): `npm ci`, `npm run build:all`, `npm run dist:linux -w @genoffice/shell -- --publish never`.

## 내장 Python (결정 0232)

설치본에 싣는 Python과 꾸러미는 `apps/shell/build/bundled-python.lock.json` 하나가 정한다. 런타임 묶음(python-build-standalone)의 주소와 SHA-256, 꾸러미마다 판과 해시, 자체 점검에서 import할 모듈(`selfCheck`)이 들어 있다. 기대는 꾸러미까지 모두 적는다. pip는 `--no-deps --require-hashes --only-binary`로 돈다.

- **준비.** 패키징(`electron-builder`의 `beforePack`)이 대상마다 `node tools/prepare-bundled-python.mjs --platform <운영체제> --arch <CPU>`를 돌린다. 결과는 `apps/shell/python-runtime/<운영체제>-<CPU>`(git에 넣지 않음)이고, 설치본의 `resources/python`으로 복사된다. 손으로 미리 돌려 둘 수도 있다.
- **처음 한 번은 인터넷이 필요하다.** 런타임 묶음과 꾸러미를 받는다. 받은 것은 `apps/shell/python-runtime/.cache`에 두고, 같은 고정 파일로 다시 돌리면 아무것도 받지 않는다. 다른 운영체제·CPU 판을 만들 때는 이 PC용 런타임을 먼저 받아 pip를 돌린다.
- **실패하면.** Windows는 패키징이 멈춘다(`IEUM_ALLOW_NO_PYTHON=1`이면 Python 없이 만든다). macOS·Linux는 경고를 내고 Python 없이 만든다. 그 판은 대체 스킬로 돈다. 빌드 기록에서 `WARNING: the bundled Python runtime`을 찾아본다.
- **macOS 서명.** 서명 뒤 검사가 Python의 모든 Mach-O 파일을 `codesign --verify --strict`로 본다. 배포판(`GENOFFICE_MAC_SIGN=1`)은 Developer ID와 강화 런타임까지 본다. Mac 빌드 워크플로는 Python의 CPU 종류도 확인한다.
- **판 올리기.**
  1. `bundled-python.lock.json`의 `python`·`release`와 런타임 주소·SHA-256, 꾸러미의 `version`을 고친다. 꾸러미를 더하면 그것이 기대는 꾸러미도 함께 적는다.
  2. `node tools/prepare-bundled-python.mjs --lock`으로 꾸러미 해시를 PyPI에서 다시 받는다.
  3. `node tools/prepare-bundled-python.mjs`로 이 PC용을 만들어 자체 점검이 통과하는지 본다.
  4. `selfCheck`를 바꿨으면 `apps/shell/src/main/bundled-python/bundled-python.ts`의 `SELF_CHECK_MODULES`도 같게 고친다(시험이 둘을 맞춰 본다).
  5. `NOTICE`의 "Bundled Python runtime"에 판과 라이선스를 고친다.
  6. 설치본 크기 변화를 기록한다(지금 Windows 압축 약 34MB).
- pypdfium2는 macOS 13 이상용 휠만 있어 macOS 판은 `macosx_13_0`을 기준으로 받는다. macOS 12에서는 그 꾸러미가 뜨지 않을 수 있다(`docs/tracking/status.md`).

## 새 버전 내기

순서:

1. **공개 배포 전에 Anthropic 상업 약관에 동의했는지 확인한다.** 저장소 주인이 직접 해야 하는 일이고, 동의하지 않았으면 여기서 멈춘다.
2. 버전 번호를 올리고 설치 파일을 만든다.
3. GitHub 릴리스를 `v<버전>` 태그로 만들고 `IeumOffice-Setup-<버전>.exe`와 `latest.yml`을 올린다. 초안이 아니라 공개로 낸다.
4. 설치된 앱은 켠 직후 한 번, 그 뒤 4시간마다 릴리스를 확인한다.

## 원본의 개선 받아오기

원본의 문서 엔진 쪽 커밋을 하나씩 골라 옮긴다. 원본 가지를 통째로 합치지 않는다. 통째로 합치면 걷어낸 제작사 연결과 화면이 한꺼번에 되돌아온다.

```bash
git remote add upstream <원본 저장소 주소>     # 처음 한 번. 주소는 소개 문서의 출처 단락에 있다
git fetch upstream
# 엔진 폴더에 닿은 원본 커밋만 본다
git log --oneline HEAD..upstream/main -- packages/docx-engine packages/pptx-engine packages/pptx-ops \
  packages/pptx-render packages/xlsx-gateway packages/pdf2docx packages/html2docx packages/file-parse \
  packages/zip-gate packages/font-metrics apps/sheets/native
git checkout -b sync/<날짜>
git cherry-pick -x <커밋>                      # 하나씩. -x가 원본 커밋 번호를 커밋 글에 남긴다
npm run check:no-genspark                      # 원본에서 다시 딸려 온 제작사 표기·연결을 여기서 잡는다
npm run typecheck
```

- 엔진 밖의 파일까지 고치는 커밋은 엔진 쪽 변경만 받는다. 화면 문구 파일, 껍데기 앱의 뒷단, AI 연결부에서 충돌이 나면 이 프로젝트의 것을 남긴다.
- 원본이 화면 문구 키를 늘렸으면 22개 언어 모두에 들어왔는지 형 검사로 확인한다.
- 옮긴 뒤 위의 검사 전체와, 건드린 엔진 패키지의 테스트를 돌린다.
- `packages/pdf2docx`(결정 0058)에는 원본과 다른 동작이 있다. `packages/docx-engine`(결정 0092)은 지금 원본과 같지만, 다시 고치게 되면 같은 절에 적는다. 그 패키지의 `AGENTS.md` "원본과 다른 점"에 적힌 시험이 옮긴 뒤에도 통과하는지 본다. 충돌이 나면 그 목록의 동작을 남긴다. 원본이 같은 수정을 받아들였으면 그 항목을 지운다.
- `packages/pptx-engine`·`packages/pptx-ops`에도 원본과 다른 동작이 있다(결정 0094: 강조 색·문자 간격 쓰기, 도형 숨기기·이름). 두 패키지의 `AGENTS.md` "원본과 다른 점"의 시험으로 같은 확인을 한다.
- HTML·슬라이드 편집기의 옛 질문 도구 `ask_clarification`과 그 카드(`ClarifyCard`, 슬라이드 `question-card-adapter.ts`)는 이 프로젝트에서 없앴다(결정 0164). 원본에는 남아 있으니, 원본의 AI 쪽 변경이 그 도구를 다시 들고 오면 받지 않는다. 질문은 공용 `ask_questions`(A2UI v1.0 카드) 하나로 한다.
- `packages/xlsx-gateway`에도 원본과 다른 동작이 있다(결정 0112: 한셀 `styles.xml`의 호환 블록 보존). 같은 방식으로 그 패키지 `AGENTS.md` "원본과 다른 점"의 시험을 돌린다.

## 한글 고수 사본 다시 맞추기 (결정 0233)

기본 스킬 `hangeul-gosu`(`apps/shell/resources/builtin-skills/hangeul-gosu`)의 바탕 커밋은 `builtin-skills.json`의 `commit`, 릴리스 판은 `NOTICE`에 있다. 첫 자동 동기화의 바탕은 3.7.0에 활동지·형성평가 PR #8까지 합친 `eacb9d8`이다. 이음오피스 전용 안내 두 곳을 빼면 이 커밋과 같다.

### 자동으로 업데이트 PR 만들기

1. `Sync hangeul-gosu`가 매일 한국 시각 09:17에 `yoorrard/hangeul-gosu`의 최신 정식 릴리스를 확인한다. 바로 확인하려면 GitHub Actions에서 이 작업의 `Run workflow`로 `main`을 고른다. 같은 판에 이미 PR이 있거나 이전 판을 검토 중이면 건너뛴다. 닫은 판을 다시 받으려면 기존 PR을 다시 연다.
2. 원본 커밋과 사본을 대조하고 이음오피스 안내를 보존한다. 내장 Python 의존성, 라이선스, 로컬 수정이나 예상하지 못한 파일 때문에 실패하면 실행 로그를 보고 아래 수동 절차로 검토한다. 원본 `VERSION`이 태그와 다르면 태그를 기준으로 삼고 PR에 알린다.
3. 읽기 전용 작업에서 기본 스킬 등록과 생성 도구 테스트를 돌리고 내장 Python으로 보고서·활동지·형성평가지를 만들어 본문 제목과 점검 결과를 확인한다. 쓰기 작업은 같은 Git 트리를 다시 만들고 비교한 뒤 `automation/hangeul-gosu-v…` 가지로 PR만 연다. 저장소 Actions 설정에서 GitHub Actions의 PR 생성·승인이 허용되어야 한다. 작업은 PR을 승인하거나 합치지 않는다.
4. PR에서 `Approve workflows to run`으로 전체 CI를 실행하고 결과와 변경 내용을 검토한다. 앱에는 다음 배포 때 반영된다.

### 충돌이나 의존성 변경을 직접 검토할 때

1. 원 저장소가 PR을 받으면 그 커밋을, 아니면 `ieum/combined`를 새 바탕에 다시 얹은 커밋을 고른다.
2. 그 커밋의 저장소 파일을 줄바꿈 변환 없이 사본 폴더에 덮어쓴다. 다음은 빼고 둔다: `docs/images`, `tools/rhwp_www`, `install.*`, `tools/setup_renderer.*`, `requirements.txt`, `.claude-plugin/`, `gemini-extension.json`, `.github/`, `.gitignore`, `samples/images`(다른 회사 AI 그림 서비스의 약관을 따르는 그림).
3. 이음오피스 쪽 파일을 지킨다. `SKILL.md` 앞머리의 `metadata.ieum-editors: hwp`와 그 바로 뒤의 "이음오피스에서" 절, `ieumoffice-basic.md`다. 원 저장소가 받지 않은 변경이 있으면 그것도 남긴다.
4. 꾸러미가 바뀌었으면(`requirements.txt`) 위 "내장 Python"의 판 올리기를 한다.
5. `builtin-skills.json`의 `commit`과 `NOTICE`의 바탕 커밋·고친 내용을 고친다. 원 저장소가 모든 변경을 받아 이음오피스 쪽 파일만 다르면 `NOTICE`의 고친 내용을 그만큼 줄인다.
6. `apps/shell/tests/user-skills-gosu-builtin.test.ts`, `apps/shell/tests/gosu-build.test.ts`, `e2e/hwp-build-document.spec.ts`를 돌린다.

`.prettierignore`가 이 폴더의 서식 변경을 막는다.

## 한글 엔진(rhwp) 다시 빌드하기

한글 편집기와 한글 파일 읽기가 쓰는 엔진은 `vendor/rhwp-core`에 빌드해 둔 것이다(결정 0050). 앱을 빌드할 때는 Rust가 필요 없다. 패치를 바꾸거나 rhwp 태그를 올릴 때만 다시 빌드한다.

```bash
export PATH="$HOME/.cargo/bin:$PATH"
cargo install wasm-pack --version 0.15.0 --locked   # 처음 한 번
node tools/build-rhwp-core.mjs                      # 태그 받기 → 커밋 확인 → patches 적용 → wasm-pack → 파일과 해시 갱신
npm run test -w @genoffice/hwp                      # 엔진 시험(engine-layout)과 편집기 시험
```

- 패치는 `vendor/rhwp-core/patches/`에 번호 순으로 두고 `package.json`의 `rhwp.patches`에 적는다. 만드는 방법은 같은 태그를 받은 rhwp 사본에서 커밋한 뒤 `git format-patch`로 뽑는 것이다.
- 패치 묶음이 바뀌면 `package.json`의 버전(`0.8.7-ieum.N`)을 올리고 `package-lock.json`의 같은 항목도 고친다.
- 빌드에는 10분 남짓 걸린다. 빌드 뒤 `rhwp.js`·`rhwp.d.ts`가 npm의 같은 버전과 같은지, WASM에 이 PC의 사용자 폴더 경로가 없는지 본다(스크립트가 경로를 검사한다).

## HWP 5 컨테이너 WASM(`hwp5-wasm`) 다시 빌드하기

HWP 5 OLE2 컨테이너 읽기·다시 쓰기·변경 추적 스트림 제거를 맡는 `packages/hwp5-wasm`은 미리 빌드해 `packages/hwp5-wasm/pkg/`에 커밋해 둔다(결정 0156). 일반 앱 빌드(`npm run build:all`)와 CI는 `wasm-pack`을 돌리지 않는다. `packages/hwp5-wasm/src/**/*.rs`, `Cargo.toml`, `Cargo.lock`을 고쳤을 때만 다시 빌드한다.

```bash
export PATH="$HOME/.cargo/bin:$PATH"
cargo install wasm-pack --version 0.15.0 --locked   # 처음 한 번
node tools/build-hwp5-wasm.mjs                      # wasm-pack --target web --release → 경로 치환·누출 검사 → pkg/manifest.json 갱신
npm run test -w @genoffice/hwp5-wasm                # freshness(소스·WASM SHA-256)와 경로 누출·기능 시험
```

- `pkg/manifest.json`의 `sourceSha256`과 `wasmSha256`이 맞지 않으면 `packages/hwp5-wasm/tests/freshness.test.ts`가 실패한다. 소스를 고친 뒤 재빌드 없이 커밋하지 않는다.

## 고급 인쇄 배치 WASM(`print-layout-wasm`) 다시 빌드하기

고급 인쇄 배치의 PDF 쪽 재배치·가로 면 회전·회색조 PDF 생성·픽셀 변환·PNG 인코딩을 맡는 `packages/print-layout/wasm`은 미리 빌드해 `packages/print-layout/wasm/pkg/`에 커밋해 둔다(결정 0158). 일반 앱 빌드(`npm run build:all`)와 CI는 `wasm-pack`을 돌리지 않는다. `packages/print-layout/wasm/src/**/*.rs`, `Cargo.toml`, `Cargo.lock`을 고쳤을 때만 다시 빌드한다.

```bash
export PATH="$HOME/.cargo/bin:$PATH"
cargo install wasm-pack --version 0.15.0 --locked   # 처음 한 번
node tools/build-print-layout-wasm.mjs              # wasm-pack --target web --release → 경로 치환·누출 검사 → pkg/manifest.json 갱신
npm run test -w @genoffice/print-layout             # freshness(소스·WASM SHA-256), 경로 누출, JS 차분·폴백 시험
```

- `wasm/pkg/manifest.json`의 `sourceSha256`과 `wasmSha256`이 맞지 않으면 `packages/print-layout/tests/wasm-freshness.test.ts`가 실패한다. 소스를 고친 뒤 재빌드 없이 커밋하지 않는다.

## 화이트보드 엔진 WASM(`whiteboard-engine`) 다시 빌드하기

`.whiteboard` ZIP 입출력·안전 관문·편집 계획·선언형 템플릿 배치·Excalidraw 가져오기를 맡는 `packages/whiteboard-engine/rust`는 미리 빌드해 `packages/whiteboard-engine/pkg/`에 커밋해 둔다. 일반 앱 빌드(`npm run build:all`)와 CI는 `wasm-pack`을 돌리지 않는다. `packages/whiteboard-engine/rust/src/**/*.rs`, `Cargo.toml`, `Cargo.lock`을 고쳤을 때만 다시 빌드한다.

```bash
export PATH="$HOME/.cargo/bin:$PATH"
cargo install wasm-pack --version 0.15.0 --locked   # 처음 한 번
node tools/build-whiteboard-engine.mjs              # wasm-pack --target web --release → 경로 치환·누출 검사 → pkg/manifest.json 갱신
npm run test -w @genoffice/whiteboard-engine        # freshness(소스·WASM SHA-256), 경로 누출, 엔진 기능 시험
```

- `pkg/manifest.json`의 `sourceSha256`과 `wasmSha256`이 맞지 않으면 `packages/whiteboard-engine/tests/freshness.test.ts`가 실패한다. 소스를 고친 뒤 재빌드 없이 커밋하지 않는다.

## 사진·그림 엔진 WASM(`image-engine`) 다시 빌드하기

레이어, 편집 명령, 되돌리기, 필터, 그림 파일 읽기·쓰기를 맡는 `packages/image-engine/rust`는 미리 빌드해 `packages/image-engine/pkg/`에 커밋해 둔다. 일반 앱 빌드와 CI는 `wasm-pack`을 돌리지 않는다. `packages/image-engine/rust/src/**/*.rs`, `Cargo.toml`, `Cargo.lock`을 고쳤을 때만 다시 빌드한다.

```bash
cargo test --manifest-path packages/image-engine/rust/Cargo.toml   # CI가 돌리지 않는다. 먼저 돌린다
node tools/build-image-engine.mjs                   # wasm-pack --target web --release(SIMD 켬) → 경로 치환·누출 검사 → pkg/manifest.json 갱신
npm run test -w @genoffice/image-engine             # freshness(소스·WASM SHA-256), 경로 누출, 엔진 기능, 배경 제거 대조 시험
```

- `pkg/manifest.json`의 `sourceSha256`과 `wasmSha256`이 맞지 않으면 `packages/image-engine/tests/freshness.test.ts`가 실패한다. 소스를 고친 뒤 재빌드 없이 커밋하지 않는다.

## 필기 계산 WASM(`ink-engine`) 다시 빌드하기

PDF 편집기(모바일·PC)의 떨림 보정, 윤곽, 점 줄이기, 도형 인식, 지우개, 올가미, 묶음 계획을 맡는 `packages/ink-engine/rust`는 미리 빌드해 `packages/ink-engine/pkg/`에 커밋해 둔다. 일반 앱 빌드와 CI는 `wasm-pack`을 돌리지 않는다. `packages/ink-engine/rust/src/**/*.rs`, `Cargo.toml`, `Cargo.lock`을 고쳤을 때만 다시 빌드한다.

```bash
cargo test --manifest-path packages/ink-engine/rust/Cargo.toml   # CI가 돌리지 않는다. 먼저 돌린다
node tools/build-ink-engine.mjs                   # wasm-pack --target web --release(SIMD 끔) → 경로 치환·누출 검사 → pkg/manifest.json 갱신
npm run test -w @genoffice/ink-engine             # freshness(소스·WASM SHA-256), 경로 누출, WASM 왕복, Vite 번들 시험
```

- `pkg/manifest.json`의 `sourceSha256`과 `wasmSha256`이 맞지 않으면 `packages/ink-engine/tests/freshness.test.ts`가 실패한다. 소스를 고친 뒤 재빌드 없이 커밋하지 않는다.
- `cargo`가 만든 `packages/ink-engine/rust/target/`은 커밋하지 않는다(`packages/ink-engine/.gitignore`).

## 녹음 노트의 프로그램과 엔진 (결정 0260, 0261)

녹음 노트는 켜져 있다(`apps/voice/release.json`). 개발 실행에서는 프로그램과 엔진을 직접 만들어야 한다. Rust와 CMake가 필요하다. Windows에서는 Visual Studio Build Tools에 든 CMake와 Ninja를 빌드 스크립트가 찾아 쓰고, Linux에는 ALSA 헤더(`libasound2-dev`)도 있어야 한다.

```bash
export PATH="$HOME/.cargo/bin:$PATH"
npm run native:build -w @genoffice/voice-recorder   # 녹음기와 소리 도구(native/target/release)
node vendor/speech-kit/prepare.mjs                  # 받아쓰기 엔진을 받아 packages/speech/out/kit에 놓는다
npm run test -w @genoffice/voice-recorder           # 6~10분. 소리 파일을 마이크처럼 튼다
node apps/voice/scripts/check-sounds.mjs            # 실제 Electron에서 소리 파일 풀기. Linux는 xvfb-run으로
```

- **개발 실행은 녹음기를 스스로 찾지 않는다.** `target/release`의 녹음기는 실제 마이크를 연다. 녹음을 해 보려면 시험용 녹음기(`target/debug`)의 전체 경로를 `IEUM_VOICE_RECORDER`에, 마이크 대신 틀 소리 파일을 `IEUM_VOICE_TEST_INPUT`에 적는다. 시험용 녹음기는 `npm run native:test -w @genoffice/voice-recorder`가 만든다.
- **모델로 재기.** `packages/speech/scripts/check-models.ts`가 무음에서 글이 나오지 않는지, 속도, 메모리, 끊었다 잇기를 본다. 쓰는 법은 파일 맨 위에 있다. 저장소에 사람의 음성을 넣지 않는다.
- **설치 프로그램의 시험은 GitHub의 Windows 기계에서만 한다.** 설치·제거 프로그램은 다른 프로그램을 끝낸다. `installer.nsh`를 고쳤으면 `windows-build.yml`을 돌려 "Install over a running app…" 단계를 본다.
- **휴대폰.** iPhone의 녹음기는 `ci/voice-ios` 가지에 올리면 `voice-ios.yml`이 시뮬레이터에서 시험한다. 라이브러리마다 일부러 패닉을 내 보는 검사(`unwind`)도 여기서 돈다. 나머지는 `apps/mobile/AGENTS.md`에 있다.

켤 때의 순서(저장소 주인이 정한 뒤). 1~6은 한 가지에서 함께 하고, 시험이 모두 통과한 뒤 합친다. 2026-12-21에 이 순서로 켰다. 다시 끄려면 그 커밋들을 되돌린다.

1. `apps/voice/release.json`과 `apps/mobile/voice-release.json`을 `true`로 바꾸고, `apps/shell/build/installer.nsh`의 `GENOFFICE_VOICE_RELEASED`를 켠다. 셋이 어긋나면 시험이 실패한다. 휴대폰만 켜면 "PC로 보내 옮기세요"가 없는 기능을 가리킨다.
2. `packages/agent-core/src/skill-editors.ts`의 `SKILL_EDITORS`에 `'voice'`를 넣는다. 넣지 않으면 `packages/ui/tests/editors-skill-scope.test.ts`가 실패한다.
3. 켜면 실패하는 시험을 켠 상태에 맞춘다.
   - PC: `apps/shell/tests/voice-notes-on.test.ts`("are not released yet"), `apps/shell/tests/third-party-notices.test.ts`(크레이트 줄이 9에서 10으로 늘고, `beforePack`이 녹음기 프로그램을 찾는다), `apps/shell/tests/packaged-cli-version.test.ts`(같은 까닭). 뒤의 둘은 `voiceReleased`를 시험이 넣어 주게 고친다.
   - 모바일: `home-help`, `track-build`, `native-config-slots`, `native-backup-and-name`, `voice-recorder-native`의 다섯 시험은 이제 `apps/mobile/voice-release.json`을 따라 켜도 꺼도 통과한다. 바꿀 것은 스위치 한 줄이다.
4. 도움말을 옮긴다. `apps/shell/src/renderer/src/i18n/help/held/voice.*.md`(22개)와 `held/img/voice-*.png`를 `topics/`와 `topics/img/`로 옮긴다. 앱 안에서는 옮기지 않아도 보이지만, 소개 사이트의 질문 도우미는 `topics/`만 읽는다.
5. "배포 전"과 "on trial" 표시를 지운다. `PRIVACY.md`, `docs/contracts.md`, `docs/architecture.md`, `docs/business-rules.md`, `docs/security.md`, `CLAUDE.md`와 `AGENTS.md`의 목록, `apps/voice/AGENTS.md`, `docs/plans/voice-note.md`, `docs/tracking/status.md`에서 녹음 노트 줄을 찾아 고친다. README의 기능 목록에 녹음 노트를 더한다.
6. `npm run notices`로 고지를 다시 만들어 녹음 노트 절이 나오는지 본다.
7. 세 운영체제의 설치 파일 빌드를 돌린다. `tools/prepare-voice.mjs`가 프로그램과 엔진을 만들고, `tools/check-voice-packaged.mjs`가 모두 들어갔는지 본다. 꺼져 있으면 하나도 없는지 본다.
   - Codemagic `mac-desktop`에는 CMake를 설치하는 단계가 없다(iOS 워크플로에만 있다). opus를 빌드하려면 먼저 더한다.
   - Mac: universal 프로그램(`lipo`)과 두 프로그램의 `audio-input` 권한을 본다. 서명된 앱 안의 utilityProcess에서 엔진 라이브러리가 라이브러리 검증을 통과하는지 본다(`check-voice-packaged`는 보통 Node로만 엔진을 돌린다).
   - Linux: 녹음기를 앱 데이터 폴더로 옮겨 쓰는 것(`packages/voice-recorder/src/program.ts`)을 본다.
   - Windows: VC 런타임 DLL이 들어갔는지 본다.
   - Windows: 녹음 중에 손으로 설치하면 설치 프로그램이 기본 문구(`$(appRunning)`)만 보인다. 확인을 누르면 녹음이 저장되고 끝난다는 문구를 `installer.nsh`에 언어마다 넣는다. 설치 프로그램은 경고를 오류로 보므로 빠진 언어가 있으면 빌드가 멈춘다. `windows-build.yml`로 확인한다.
   - Mac 녹음기 시험은 스위치와 상관없이 일회용 작업으로 돌린다. 마지막으로 초록이었던 것은 `3c1da0ec5`(실행 50682119767)이고, 그 뒤 녹음기가 바뀌었으니 켜기 전에 한 번 더 돌린다.
8. Microsoft Store 판의 업데이트는 NSIS의 "녹음 먼저 마치기"를 거치지 않는다. 대신 꾸러미가 쓰이는 동안 업데이트를 미룬다(`AppxManifest.xml`의 `uap17:UpdateWhileInUse`, Windows 11 24H2부터). 실제 스토어 설치본에서 미뤄지는지, 녹음기가 앱의 작업(job)에서 떨어져 나가는지 확인한다(`findings.md`).
9. 스토어와 사이트를 맞춘다.
   - Google Play: 포그라운드 서비스 신고 둘과 시연 영상, Data safety. 신고는 `microphone`(`:recorder`, 녹음 중 알림과 [마치기])과 `dataSync`(`:hearing`, 기기 안 받아쓰기, 하루 6시간 제한)다. `dataSync`에는 모델 내려받기도 든다. 쓰임새, 설명, 영상에 보일 것, 데이터 보안 양식에서 볼 것은 `docs/plans/voice-note.md` 14절에 있다.
   - App Store: 개인정보 라벨과 배경 오디오 설명. 마이크 문구(`NSMicrophoneUsageDescription`)는 `voice-fragment.plist`(영어)와 21개 `*.lproj/InfoPlist.voice.strings`에 있다. 배경 모드는 `audio` 하나이고 녹음을 이어 가는 데만 쓴다.
   - Microsoft Store: 마이크 선언.
   - 소개 사이트의 처리방침(마이크, Hugging Face와 사본 주소). 스토어에 내기 전에 먼저 게시한다. `/updates`와 지식베이스는 릴리스 뒤다.
10. 새 버전 소식에 실제 기기에서 보지 못한 것(Mac, Linux, iPhone 전체, 갤럭시 S21의 남은 항목, Windows에서 손으로 하지 않은 것)을 그대로 적는다.

## draw.io 판 올리기

다이어그램 편집기가 싣는 draw.io는 저장소에 없다. 빌드(`npm run build -w @genoffice/diagram`, 개발 실행 포함)가 `vendor/drawio/drawio.json`에 적힌 판의 `draw.war`를 받아 해시를 확인하고, 뺄 목록을 적용하고, `js/extensions.min.js`에서 ELK·libavoid 구간을 잘라낸 뒤 `apps/diagram/out/drawio/`에 놓는다(결정 0103). 판은 v32.6.9로 시작했다. draw.io는 거의 매주 새 판을 내지만 따라 올리지 않는다. 올릴 까닭(고친 결함, 필요한 기능)이 있을 때 따로 일을 잡아 올린다. 자세한 절차와 목록은 `vendor/drawio/README.md`에 있다.

```bash
# 1. drawio.json의 version·url을 새 판으로 바꾸고, 새 draw.war의 sha256·size를 적는다
node vendor/drawio/prepare.mjs        # 2. 받기 → 해시 확인 → 빼기 → 잘라내기. 잘라내기가 실패하거나 결과 해시가 다르면 멈춘다
npm run licenses                      # 3. 싣는 파일이 inventory.json에 다 있고 모두 허용 목록 안인지
npm run notices                       # 4. THIRD-PARTY-NOTICES.txt의 draw.io 절 확인
npm run test -w @genoffice/diagram
npm run build -w @genoffice/shell     # 5. 빌드한 앱에서 편집기 확인
```

- **잘라내기를 다시 본다.** 새 `js/extensions.min.js` 안에서 ELK(`js/elk/drawio-elk.min.js`)와 libavoid(`js/libavoid-js/libavoid.min.js`, `libavoid-routing.js`)가 각각 정확히 한 번, 독립 파일과 바이트로 같게 나와야 한다. 찾지 못하면 그 파일이 세 부품을 어떻게 담는지 보고 `drawio.json`의 `cut`을 고친다. 결과 해시가 다르다고 나오면, 잘린 것이 그 세 구간뿐인지 확인한 뒤 알려 준 값을 `cut[].sha256`에 적는다. 잘라내기는 저장소 주인이 승인한 예외 하나뿐이다. 다른 파일을 고치거나 자르는 길로 넓히지 않는다.
- **라이선스 검사가 새 부품을 알리면** 라이선스를 직접 확인해 `vendor/drawio/inventory.json`에 적는다. 허용 목록 밖이면 `remove`로 뺀다. 빼서 열기·고치기·저장·내보내기·Mermaid 가운데 하나가 깨지면 멈추고 저장소 주인에게 묻는다. 판을 올린 뒤 아무 파일에도 걸리지 않는 항목이 남으면 검사가 실패하니 지운다.
- `vendor/drawio/LICENSE`를 새 태그의 것으로 바꾼다.
- **편집기를 손으로 확인한다.** 빌드한 앱에서 다이어그램을 열고 고치고 저장하고 다시 연다. PNG·SVG·PDF 내보내기, 인쇄, AI 창의 Mermaid 넣기, `.vsdx` 가져오기, 어두운 테마, 언어 바꾸기를 해 본다. 다이어그램 E2E(`e2e/diagram-*.spec.ts`)가 바깥 요청 0건을 본다. draw.io가 메뉴 동작 이름을 바꾸면 숨길 목록(`apps/diagram/src/shared/drawio-start.ts`)이 빠뜨릴 수 있으니, 메뉴에 바깥으로 가는 항목이 다시 보이지 않는지 본다.
- 캐시는 `vendor/drawio/.cache/<판>/draw.war`다. 예전 판의 캐시는 지워도 된다.
