# pdf-ops (`@genoffice/pdf-ops`)

## 맡은 범위

PC "PDF 도구" 창과 모바일 [도구] 화면이 함께 쓰는 PDF 도구 처리 코드다(모바일 1판 T3, 결정 0030의 도구 모음). 바이트를 받아 바이트를 돌려주는 함수들이다: 도구 규칙(`checkOptions`, `outputNames`, `runPdfTool` …), 분할, 페이지 범위, 이미지로 PDF, 양면 인쇄·배경 겹치기, 주석 지우기, 용량 줄이기, 빈 페이지 찾기, 복구, 암호 걸기·풀기(qpdf), PDFium 문서 열기, 그리고 모바일용 거울 함수(병합·추출·회전·쪽 지우기·텍스트 읽기).

공개 이름과 입출력의 약속은 `docs/plans/mobile-v1/T3.md`의 "공용 패키지 약속" 절에 있다.

## 맡지 않는 것 (경계)

- 파일 읽기·쓰기, 저장 창, 작업 프로세스, 진행 IPC는 부르는 쪽(PC 셸의 `apps/shell/src/main/pdf-tools/`, 모바일의 `apps/mobile/src/renderer/tools/engine/`)이 한다.
- PDFium과 qpdf는 이 패키지가 불러오지 않는다. 부르는 쪽이 만든 모듈을 넣어 준다(PC는 Node에서 wasm 파일을 읽고, 모바일은 앱 묶음의 wasm 주소로 부른다).
- 그림 해독·크기 조정·JPEG 인코딩(`ImageRecoder`)도 부르는 쪽이 넣는다(PC는 Chromium `nativeImage`, 모바일은 웹뷰 캔버스).
- `apps/pdf/src/main/save-pdf.ts`·`read-text.ts`·`text-edit.ts`는 원본(GenOffice)에서 함께 받아오는 파일이라 여기로 옮기지 않는다. 모바일이 필요한 그 함수는 같은 결과를 내는 거울 함수(`mirror-pages.ts`, `mirror-text.ts`)로 둔다.
- 개인정보 가리기(`piiMask`, 결정 0243)는 **규칙과 이름만** 여기서 정한다(`checkOptions`가 찾기 세션 id와 결과 종류를 보고 `none-chosen`으로 거절, `outputNames`가 `-지움.pdf`·`-가명.txt`). 찾기·가리기·잔여 검사는 이 패키지에 없고 `apps/pdf/src/main/pii-*.ts`가 한다. `runPdfTool`은 `piiMask`를 "runs as a job"으로 던진다. 찾기 전에는 만들 것이 없으므로 이 도구는 `piiFindId` 없이는 시작할 수 없다.

## 항상 지켜야 하는 것

- `src/**`는 Node 내장 모듈(`node:*`, `fs`, `path`, `crypto`, `zlib`, `buffer`, `os`, `module`, `process`), `electron`을 가져오지 않고, 전역 `Buffer`·`process`·`require`·`__dirname`·`__filename`을 쓰지 않고, `apps/` 아래 파일을 가져오지 않는다. 네트워크(`fetch`, `XMLHttpRequest`, `WebSocket`)를 쓰지 않는다. `tests/no-node.test.ts`가 지킨다.
- PC 결과는 이 패키지로 옮기기 전과 같다. `apps/shell/tests/pdf-tools-golden.test.ts`의 기록 표를 바꾸지 않는다. PC 결과를 일부러 바꾸기로 저장소 주인이 정했을 때만 그 시험 파일에 적힌 방법으로 다시 기록한다(2026-12-18 모아찍기 6개가 첫 예다).
- 거울 함수는 PC 원래 함수와 같은 바이트(텍스트는 같은 글자)를 낸다. `tests/mirror-pages.test.ts`·`tests/mirror-text.test.ts`가 원래 함수와 맞춰 본다. 원본 받아오기로 원래 함수가 바뀌어 이 시험이 깨지면 거울 함수를 같이 고친다.
- 페이지를 다른 장에 얹는 도구(`nup`)는 페이지 내용만 옮긴다. 그래서 양식 값과 주석을 먼저 페이지에 그려 넣는다(엔진의 `flattenAnnotsBytes`, `annot-flatten.ts`). 한글 값은 저장할 때 글자 그림 없이 `NeedAppearances`만 남으므로, 부르는 쪽이 준 글꼴로 먼저 그린다(`drawFieldValues`). PC와 모바일 엔진에 모두 있다.
- 원래 자리(`apps/pdf/src/main/*.ts` 등)에서 옮긴 이름은 그 자리에서 같은 이름으로 다시 내보낸다. 가져오는 쪽은 고치지 않는다.

## 시험과 검사

- `npm run typecheck -w @genoffice/pdf-ops`, `npm run test -w @genoffice/pdf-ops`
- PC 쪽: `apps/pdf`, `apps/shell`의 vitest 전부, `npm run build -w @genoffice/shell`

## 거울 함수와 대조 시험

| 거울 함수(pdf-ops)                    | PC 원래 함수                                 | 대조 시험                                     |
| ------------------------------------- | -------------------------------------------- | --------------------------------------------- |
| `mergePdfInOrder(inputs)`             | `save-pdf.ts` `mergePdfBytes(first, others)` | `tests/mirror-pages.test.ts`                  |
| `extractPdfPages(bytes, pages)`       | `save-pdf.ts` `extractPagesBytes`            | `tests/mirror-pages.test.ts`                  |
| `rotateAllPdfPages(bytes, delta)`     | `applySaveRequest`에 `rotations`만           | `tests/mirror-pages.test.ts`                  |
| `removePdfPages(bytes, pages)`        | `applySaveRequest`에 `deletedPages`만        | `tests/mirror-pages.test.ts`                  |
| `readPdfTextWith(m, bytes, options?)` | `read-text.ts` `readPdfText`                 | `tests/mirror-text.test.ts`                   |
| `mirrorPageEngine(loadPdfium)`        | PC 셸 `tools.ts`의 `pcPageEngine`            | `tests/tools.test.ts`(`runPdfTool` 결과 비교) |

## 진입점과 pdf-lib

- `.`(`src/index.ts`)는 모든 모듈을 내보낸다. pdf-lib을 쓰는 모듈(`tools.ts`의 실행기, `split.ts`, `images.ts`, `compress.ts` …)도 들어 있다. 패키지는 `"sideEffects": false`다.
- 화면·preload 코드는 pdf-lib 없는 진입점만 가져온다: `./tool-ids`(도구 id·선택지·옵션 형·용량 단계), `./tool-rules`(`checkOptions`, `outputNames`, 입력 수, `splitPlanFromOptions`, `PdfToolRefusal` …), `./split-plan`(분할 계획·이름), `./page-range`, `./locked-annot`(다른 앱이 잠근 주석인지 가리는 규칙. 편집기도 이것을 쓴다). 이 다섯은 pdf-lib·다른 무거운 모듈을 가져오지 않는다. pdf-lib 모듈을 여기에 섞으면 PC 도구 창 화면 묶음(0.35MB → 1.1MB)과 모바일 도구 화면 덩어리가 다시 커진다.
- 모듈 사이에서 같은 이름을 두 번 내보내지 않는다(`index.ts`가 `export *`로 모은다).
