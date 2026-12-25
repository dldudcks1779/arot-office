# 모바일 2판

상태: **바탕 구현됨(2026-12-01), 주인 확인 2를 거쳐 main에 넣음(2026-12-02). 갈래의 기능은 시작하지 않았다.** 갈래마다 설계를 따로 하고, 화면이 새로 생기는 갈래는 구현 전에 시안을 먼저 주인에게 보인다.

범위는 [mobile-scope.md](../mobile-scope.md), 화면 규칙은 [mobile-design-system.md](../mobile-design-system.md)와 [DSN](../mobile-v1/DSN.md), 결정은 [0193](../../tracking/decisions/0193-mobile-v2-base-floating-row-and-test-app.md)(바탕)와 [0194](../../tracking/decisions/0194-mobile-v2-track-owner-decisions.md)(갈래)이다.

## 가지와 받아 오기

- 2판은 `feat/mobile-v2-base`에 모은다. 1판을 공개할 때까지 main에 넣지 않고, 넣는 때는 주인이 정한다.
- 1판은 오류, 저장 문제, 스토어 심사 요구만 main에서 고친다. 화면 모양 의견은 2판에 모은다. 2판 가지는 main을 받아 온다.
- 결정 번호와 엔진 패치 번호는 main이 먼저다. 겹치면 2판 쪽 번호와 링크·시험 이름을 바꾼다.
- **갈래의 가지 이름은 `feat/mobile-v2-…`로 짓는다**(예: `feat/mobile-v2-mindmap`). 배포 키를 막는 조건(`mobile-build.yml`의 `IEUM_MOBILE_V2_REF`)이 가지 이름이 `feat/mobile-v2`로 시작하는지만 본다. PR은 온 가지와 받는 가지 가운데 하나만 맞아도 막힌다. 다른 이름의 가지에서 직접 돌린 빌드는 막히지 않는다.
- 휴대폰 확인은 2판 시험 앱으로 한다(`IEUM_ANDROID_V2_TEST=1`, [안내](../../mobile-android-signing.md)). 2판 가지의 빌드는 Play·TestFlight에 올리지 않는다.

## 바탕에서 한 것

- 모든 화면을 `ds/` 부품과 토큰으로 바꾸고 `ds-guard`의 허용·고정 목록을 없앴다.
- 쪽 알약과 보기 도구의 자리, 숨김과 보임, 문서 끝 여백을 한 곳에서 정한다(디자인 시스템 5.15).
- 설정을 홈 탭 안에 그리고, 새 문서 이름을 "새 ○○"로 통일했다.
- 마인드맵·스캔의 빈 자리, 2판 시험 앱, 2판 가지의 CI와 Play 막기를 넣었다.
- 글을 잃는 길을 막았다: 잃은 한글 편집 화면, 설정을 여는 동안, 늦게 온 바이트, 저장 중의 입력, 다른 이름으로 저장 중 떠나기, 복구 사본의 순서(결정 0193의 8~12번).
- 낭독 프로그램과 외부 키보드 여부를 읽는 명령 하나(`mobile_input_access`)를 더했다.

## 갈래

| ID  | 갈래                                                 | 자리                                                                                   | 먼저 할 것                                        |
| --- | ---------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------- |
| V1  | 마인드맵(`.xmind`)                                   | 새 자리(아래 표)                                                                       | 실기기 한글 조합과 손짓, iOS 그림 내보내기 시제품 |
| V2  | 문서 스캔(Android ML Kit, iOS VisionKit)과 글자 인식 | 새 자리(아래 표)                                                                       | 실기기 시제품, 지표가 나가기 시작하는 때 확인     |
| V3  | PDF 도구 다섯(인쇄 준비 넷과 배경 겹치기)            | 1판 T3 자리, `packages/pdf-ops/**`                                                     | —                                                 |
| V4  | 한글 쪽 보기 표 구조(행·열·합치기·나누기·같은 크기)  | `editors/Hwp*.tsx`, `editors/hwpKind.tsx`, `apps/hwp/studio-plugin/mobile-*`           | —                                                 |
| V5  | 엑셀 칸 메뉴 교체와 조건부 서식                      | 1판 T1 자리                                                                            | —                                                 |
| V6  | HTML 요소 복제·옮기기·서식                           | 1판 T4 자리                                                                            | —                                                 |
| V7  | PDF 영구 가림                                        | 1판 T2 자리                                                                            | PC와 같은 결과인지 보는 시험                      |
| V8  | PPT 발표자 노트 쓰기                                 | `editors/readers/pptx/**`, `packages/pptx-engine/src/notes.ts`(결정 0194의 2번 범위만) | 고치기 전후 견본 대조                             |

경로의 기준은 [1판 README](../mobile-v1/README.md)와 같다.

**순서(1단계):** V1·V3·V6 → V4·V5·V2 → V7·V8. 한 번에 셋까지 나란히 한다. 에뮬레이터는 한 번에 한 세션만 쓴다.

**2단계:** 마인드맵 개요·AI·연결선, 워드 쪽 편집·`.odt`·AI, AI 도구 확장과 글 스킬, 읽기 도우미, 변환, 한글 그림 배치, 화이트보드, 책 스캔, PPT 편집, 엑셀 차트(보기부터)·피벗, EPUB 고치기·번역, `@` 문서와 주소형 MCP, 다이어그램, iOS 공유 확장·앱 바로가기·홈 위젯. ChatGPT 바로 연결은 뺐다(결정 0194).

**나란히 하지 않는 것(같은 파일을 고침):**

- `hwpKind.tsx`·`HwpMobileEditor.tsx`: 표와 그림 배치
- `editors/sheets/toolbar`·`journal`·`ai/phoneLimits.ts`: 조건부 서식과 차트·피벗·엑셀 AI 도구
- `editors/pdf/edit`·`view/PdfTextSelection.tsx`: 가림과 읽기 도우미·변환
- `editors/readers/**`: EPUB 고치기와 PPT 노트
- `src-tauri/src/commands/html.rs`의 저장 허용 형식(`WEB_EXPORT_MIMES`): 마인드맵 내보내기와 변환·번역
- `ai/useMobileAi.ts`·`components/AiSheetPanel.tsx`: 스킬, `@` 문서, MCP
- `tools/catalog.ts`: 스캔과 PDF 도구

## 새 자리 (마인드맵·스캔)

자리는 비어 있고 공용 파일에는 이미 이어 두었다. 갈래는 자기 파일을 채우고, 공용 파일에는 표시 주석 바로 아래에만 줄을 더한다.

| 자리                                              | V1 마인드맵                                                                                             | V2 스캔                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 편집기 종류(등록표)                               | `editors/mindmap/index.ts`의 `mindmapEditorKinds`(`registry.ts`의 `// V1 mindmap`에서 이미 펼침)        | —                                                                                                                                    |
| 화면 폴더                                         | `editors/mindmap/`                                                                                      | `tools/scan/`(지금은 빈 `index.ts`)                                                                                                  |
| 화면 문구(22개 언어)                              | `i18n/mindmap/`, 키 앞머리 `mindmap…`                                                                   | `i18n/scan/`, 키 앞머리 `scan…`                                                                                                      |
| 아이콘                                            | `components/icons/mindmap.tsx`                                                                          | `components/icons/scan.tsx`                                                                                                          |
| 빌드 설정                                         | `apps/mobile/config/tracks/mindmap.ts`                                                                  | `apps/mobile/config/tracks/scan.ts`                                                                                                  |
| 전역 선언                                         | `apps/mobile/src/env/mindmap.d.ts`                                                                      | `apps/mobile/src/env/scan.d.ts`                                                                                                      |
| 다리 모듈                                         | `packages/mobile-bridge/src/mindmap/index.ts` → `./mindmap`                                             | `packages/mobile-bridge/src/scan/index.ts` → `./scan`                                                                                |
| Rust 명령 파일                                    | `commands/mindmap.rs`                                                                                   | `commands/scan.rs`                                                                                                                   |
| Rust 관리 상태(`lib.rs`)                          | `// V1 mindmap state`                                                                                   | `// V2 scan state`                                                                                                                   |
| Rust 명령 등록(`lib.rs`)                          | `// V1 mindmap`                                                                                         | `// V2 scan`                                                                                                                         |
| Rust 의존(`Cargo.toml`)                           | `# V1 mindmap`                                                                                          | `# V2 scan`                                                                                                                          |
| Android 선언                                      | `native-config/android/intent-filters-fragment.xml`의 `<!-- V1 mindmap MIME types -->`(VIEW·SEND 두 곳) | `src-tauri/plugins/tauri-plugin-ieum-mobile/android/src/main/AndroidManifest.xml`의 `<!-- V2 scan permissions -->`(지금은 권한 없음) |
| iOS 선언(`native-config/ios/Info-fragment.plist`) | `<!-- V1 mindmap document types -->`, `<!-- V1 mindmap imported types -->`                              | `<!-- V2 scan usage descriptions -->`                                                                                                |

### 쓰는 법

- **마인드맵:** `mindmapEditorKinds`에 종류를 넣는 것만으로는 `.xmind`가 열리지 않는다. 문서 형식을 함께 더해야 한다. 다리 `transport.ts`의 `MobileDocFormat`, Rust `storage/session.rs`의 형식 목록과 `storage/home/mod.rs`의 `DOCUMENT_EXTENSIONS`가 그곳이고, 형식을 아는 다른 파일(썸네일, 인쇄, 홈 카드)도 본다. 이 공용 파일들은 갈래가 시작할 때 고칠 줄을 적고 승인을 받아 따로 커밋한다. 화면은 `EditorShell`과 `ds/`로 그리고, 스크롤하는 보기 화면은 떠 있는 줄에 알린다(`apps/mobile/AGENTS.md`의 "디자인 시스템 부품").
- **스캔:** 자리는 화면 폴더·다리·Rust 명령까지고 홈 [도구] 목록에는 이어 두지 않았다. 목록에 넣을 때 `tools/catalog.ts`를 고치므로 V3과 차례를 정한다. 카메라 권한과 ML Kit 의존은 이 갈래가 표시 주석 아래에 넣고, 의존은 "deps:" 커밋으로 따로 둔다. `tests/input-access.test.tsx`는 앱 권한이 늘지 않았는지 `capabilities`를 고정해 보므로, 스캔에 필요한 만큼만 까닭과 함께 고친다. `PRIVACY.md`는 이 갈래가 고친다.
- 문구·아이콘·빌드 설정을 쓰는 규칙은 1판과 같다(`apps/mobile/AGENTS.md`의 "1판 트랙 자리").

## 공통 규약

1판의 [공통 규약](../mobile-v1/README.md)을 그대로 따른다. 다른 것은 PR의 기준 가지(`feat/mobile-v2-base`)와 다음 둘이다.

- 새 화면은 처음부터 `ds/` 부품을 쓴다. `ds-guard`에는 허용 목록이 없으므로 새 파일도 바로 검사된다.
- `ds/`에 빠진 부품은 갈래 폴더에서 따로 만들지 않고 `ds/`에 더한다. 여러 갈래가 함께 쓰는 파일이라 따로 커밋하고 알린다.
