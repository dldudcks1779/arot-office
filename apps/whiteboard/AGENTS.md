# apps/whiteboard (`@genoffice/whiteboard`)

범용 로컬 화이트보드 편집기다. `.whiteboard` ZIP 컨테이너를 열고 고치고 저장하며, Excalidraw(`.excalidraw`, `.excalidraw.png`, `.excalidraw.svg`) 가져오기, PDF 쪽 배경 가져오기(`pdfjs-dist`), 발표 모드(`F5`), PNG·SVG·PDF 내보내기·인쇄, 그리고 공용 AI 패널을 제공한다. 문서 모델·ZIP 저장/검증·편집 계획·선언형 템플릿 배치·Excalidraw 변환은 순수 Rust(WebAssembly) 엔진(`packages/whiteboard-engine`)이 맡는다.

## 맡은 범위

- 메인 프로세스(`src/main/`). 셸이 상대 경로로 가져와 셸 번들 안에서 돈다.
  - `whiteboard-main.ts`: 보기 만들기(`createWhiteboardView`, `createWhiteboardHiddenWindow`), 열기·거절, 저장 두 단계(`whiteboard:save-target` → `whiteboard:save`, 원자적 쓰기·저장 충돌 검사·변경 없을 때 무쓰기), 닫기 확인(`requestWhiteboardClose`), Excalidraw 가져오기(제목 없는 탭, `dirty: false`, 첫 저장 시 원본 옆 `<이름>.whiteboard` 제안, 원본 무수정), PDF/그림 파일 고르기 및 드롭 읽기, 링크 열기(`safeExternalUrl`, `http:`/`https:`/`mailto:`만), 메뉴·내보내기·인쇄 전달, 복구 사본 계약 등록. 파일이 있는 보드의 복구 사본은 열 때 `resolveRecoveryOnOpen`으로 묻는다(셸은 파일 탭에 결정을 건네지 않는다).
  - `link-preview.ts`: 링크 카드의 선택적 미리보기 가져오기(기본 꺼짐, 체크 시에만 1회 `fetchWithSsrfGuard`, 쿠키 없음, 래스터 이미지만 `.whiteboard` 안에 내장).
  - `export-main.ts`·`export-paths.ts`·`print-document.ts`: PNG·SVG·PDF 내보내기 및 인쇄(밝은 용지 색 고정, 앱 다크 테마와 무관). 선택지가 모두 기본값이면 앱 안 프린터로도 쪽 그림을 만들지 않고 인쇄 문서를 그대로 보낸다(`writePlainPages`, 결정 0163 보완).
  - `headless-main.ts`: `--headless-export <file.whiteboard> --to pdf|png|svg --out <path> [--page <n>]` 처리(`exportWhiteboardHeadless`).
  - `open-check.ts`: 셸이 탭을 열기 전에 묻는 `.whiteboard`·`.excalidraw*` 검사(`whiteboardOpenRefusal`, `excalidrawOpenRefusal`).
  - `mcp-queries.ts`: 앱 안 MCP용 읽기/적용/바이트 조회(`whiteboardReadText`, `whiteboardReadPage`, `whiteboardApplyOps`, `whiteboardReadBytes`).
  - `recovery-main.ts`·`ai-attachments.ts`·`ai-image.ts`·`handoff-main.ts`·`i18n-main.ts`.
- preload(`src/preload/index.ts`): `window.whiteboardApi`와 공용 셸 다리(`aiOfficeEditorChoice`, `aiOfficeSplit`, `projectApi` 등)를 노출한다.
- 화면(`src/renderer/`):
  - `App.tsx`·`PrintDialog.tsx`·`components/WhiteboardEditor.tsx`: React + SVG 인터랙티브 캔버스(자유형 + 고정형 페이지 혼합, 9종 오브젝트, 도형 8종, 스티커 19종, 필압 펜/형광펜, PDF 쪽 배경 가져오기, 링크 카드 클릭 시 기본 브라우저 열기, Excalidraw 생략 배너, 발표 모드 `F5`), 공용 `SimplePrintDialog` 기반 인쇄 창(프린터·매수·한 벌씩·양면·쪽 배치).
  - `document/session.ts`: Rust WASM 아카이브 세션, 실행 취소/다시 하기 스택(AI 턴 되돌리기·사용자 편집 보호 포함), 무변경 저장 감지.
  - `export/render-svg.ts`·`export/pdf-import.ts`: 테마 불변 밝은 SVG/PNG 렌더러 및 지연 로드 `pdfjs-dist` PDF 페이지 래스터라이저.
  - `ai/`: `@genoffice/ui` 공용 AI 패널(`useAiSendGate`, `AiChangesCard`, `AiModelPicker`, `aiVisible`, `AiQuestionCard`, `AiNextSteps`, `AiQualityBadge`), AI 턴 직후 정적 품질 점검(`whiteboard-qc.ts`), `<whiteboard_page>` 텍스트 표 + 비전 지원 모델일 때 밝은 PNG 자동 첨부(미지원 모델은 조용히 텍스트 전용 폴백), 6개 도구(`read_board`, `edit_board`, `apply_template`, `search_images`, `insert_image`, `generate_image`) + `ask_questions`, 도구 1회 호출 = 실행 취소 1단계(all-or-nothing) + 비파괴 강조 표시.
  - `timeline/whiteboard-timeline-adapter.ts`·`tweaks/`: 영구 버전 타임라인(`commitDocument` 단일 실행 취소 복원·SVG 미리보기)과 AI 없이 동작하는 스타일 미세 조정 패널(`WhiteboardTweaksPanel`, AI 끄기 상태에서도 사용 가능).
  - `i18n/`: 22개 언어(`app/`·`ai/` 각 22개 파일).

## 맡지 않는 것 (경계)

- `.whiteboard` ZIP I/O, 안전 관문, 편집 계획, 선언형 템플릿 레이아웃, 마크다운 개요 추출, Excalidraw 변환은 `packages/whiteboard-engine`의 범위다.
- 탭·창·메뉴·홈 카드·빠른 미리보기·만들기 창·앱 안 MCP 서버 등록·OS 파일 연결은 `apps/shell`의 범위다.

## 항상 지켜야 하는 것

- **열기·편집·내보내기·인쇄·발표 중 외부 네트워크 요청 0건.** 링크 카드도 기본은 로컬 메타데이터뿐이며, 사용자가 "미리보기 이미지·제목 가져오기"를 명시적으로 체크했을 때만 1회 SSRF 가드 요청을 보낸다.
- **링크 클릭은 `http:`·`https:`·`mailto:`만 허용한다.** 메인 프로세스가 `safeExternalUrl`로 다시 검사한다.
- **Excalidraw 원본은 절대 덮어쓰지 않는다.** 가져온 탭은 `dirty: false`·제목 없음으로 시작하고, 첫 저장은 같은 폴더의 `<이름>.whiteboard`를 제안한다.
- **UI 크롬은 `@genoffice/ui` 토큰만 쓰고(`check:theme-colors`), 보드 용지·오브젝트·PNG·SVG·PDF·인쇄 출력은 앱 다크 테마와 무관하게 항상 밝은 색을 유지한다.**
- **창구 이름은 `whiteboard:`로 시작한다.** 공용 `ai:*`·구독 창구는 여기서 등록하지 않는다.
- **AI 끄기(`aiVisible(useAppChoice(window.aiOfficeEditorChoice))`)를 따른다.** AI가 꺼지면 AI 패널과 레일을 그리지 않는다.
- **기본 스킬 `whiteboard`가 이 편집기의 도구·연산·페이지 형식·도형·스티커·색상표·템플릿 예시를 적는다**(`apps/shell/resources/builtin-skills/whiteboard`). 도구나 연산·형식·도형·스티커·색상표를 바꾸면 그 본문도 고친다(`tests/builtin-skill.test.ts`가 지킨다, 결정 0132).
- 문구는 22개 언어 모두 채우고, 제품 이름은 `GenOffice`로 적는다.

## 테스트

- `npm run test -w @genoffice/whiteboard`, `npm run typecheck -w @genoffice/whiteboard`, `npm run build -w @genoffice/whiteboard`.
- 보안/저장 불변량(`tests/main-security.test.ts`), 캔버스 세션/무변경 저장/링크/다크테마(`tests/canvas.test.ts`), AI 도구/실행취소/비전 폴백(`tests/ai-tools.test.ts`), 기본 스킬(`tests/builtin-skill.test.ts`).
