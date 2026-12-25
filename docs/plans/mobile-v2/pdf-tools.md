# 모바일 2판 V3 — PDF 도구 다섯 (인쇄 준비 넷과 배경 겹치기)

상태: **확정 (주인 승인 2026-12-02, 2단계 구현 진행)** · 갈래: `V3` · 가지: `feat/mobile-v2-pdf-tools` · 바탕: `docs/plans/mobile-scope.md` A-1, `docs/plans/mobile-v2/README.md`, `docs/plans/mobile-v1/T3.md`, `docs/plans/mobile-v1/DSN.md`, 결정 0180·0193·0194.

---

## 1. 목적과 범위

모바일 1판(T3)에서 빠졌던 PC "PDF 도구"의 나머지 2판 묶음 다섯 가지를 모바일 [도구] 탭과 전체 화면 PDF 도구 흐름에 더한다.

- **인쇄 준비(4개)**
  1. **양면 인쇄 맞추기**(`duplex`): PDF 하나 이상을 받아 파일마다 빈 페이지로 짝수(또는 모아찍기 장 단위 배수)를 맞춘 뒤 차례로 하나로 합친다.
  2. **페이지 모아찍기**(`nup`): PDF 한 파일의 여러 페이지를 한 장(2·4·6·8·9·16)에 배치한다. 배치 순서(가로·세로)와 구분선 표시를 고른다.
  3. **페이지 크기**(`pageSize`): PDF 한 파일의 모든 페이지를 한 용지 크기(A3·A4·A5·Letter·Legal)로 맞춘다.
  4. **페이지 분할**(`splitPages`): PDF 한 파일의 각 페이지를 격자(2·4·9)로 잘라 여러 페이지로 나눈 PDF 한 파일을 만든다.
- **꾸미기(1개)** 5. **배경 겹치기**(`overlay`): 문서 PDF 한 파일과 배경으로 쓸 PDF 한 파일을 따로 골라, 배경 PDF의 한 페이지를 문서의 모든 페이지 또는 고른 페이지의 내용 뒤·앞에 겹친다.

### 지키는 약속 (1판 T3와 같음)

- **결과는 늘 새 파일**이고 원본 파일은 바꾸지 않는다. 결과 파일 이름은 PC 규칙(`원본-duplex.pdf`, `원본-2up.pdf`, `원본-A4.pdf`, `원본-split.pdf`, `원본-background.pdf`)을 그대로 따른다.
- **기기 안에서만 처리**하며 바깥으로 파일을 보내지 않는다.
- **AI를 쓰지 않는다.** AI를 꺼 둔 상태에서도 똑같이 동작한다.
- **PC와 같은 결과**를 낸다. `@genoffice/pdf-ops` 공용 함수와 PC `save-pdf.ts`의 바이트 동일 거울 함수를 사용한다.
- **권한 창 없음**: 파일은 시스템 파일 선택 창(`<input type="file">`)으로만 받는다.
- 편집기 고르기에서 "PDF 도구"를 끄면 기존 1판 도구와 함께 숨는다.

### 하지 않는 것 (범위 밖)

- **PC 4단계(v2, 결정 0165)의 추가 도구 6개**: 페이지 구성(`organize`), 교차 병합(`interleave`), 스캔 PDF OCR(`ocr`), 문서를 PDF로 변환(`docsToPdf`), 이미지 내보내기(`pdfToImages`), PDF 변환(`convertFromPdf`)은 V3 범위가 아니다.
- **단건 도구 일괄 처리(여러 파일 한꺼번에 처리)**: `nup`·`pageSize`·`splitPages`·`overlay`는 PC에서는 여러 파일을 넣으면 일괄 처리하지만, 모바일에서는 1판 단건 도구들과 같이 1건씩 처리한다.
- **도구 화면 안 암호 즉시 해제**: 1판 T3와 같이 암호 걸린 PDF는 문제 안내를 보이고 먼저 "암호 풀기"를 쓰게 한다.
- **도구 목록 검색창·최근 도구·결과 이어쓰기**: 목록과 결과 시트 구조는 1판 T3를 유지한다(결과 이어쓰기는 8절에서 주인 확인).
- **문서 스캔(V2)**: `tools/scan/`은 V2 갈래 자리이므로 손대지 않는다.
- **PDF 편집기 안 메뉴에서 도구 열기**: 1판과 같이 홈 [도구] 탭과 [+] 만들기 시트에서만 들어간다.

---

## 2. PC 기능과의 대응표

근거: `apps/shell/src/renderer/src/pdf-tools/PdfToolsWindow.tsx`, `apps/shell/src/main/pdf-tools/tools.ts`, `apps/pdf/src/main/save-pdf.ts`.

| PC 기능                                                                                                                                                                          | 모바일 V3           | 차이·빼는 까닭                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **양면 인쇄 맞추기**(`duplex`): PDF 1개 이상, 순서 이동·빼기, `sheetPages`(`[1,2,4,6,8,9,16]`, 기본 `1` = 모아찍지 않음)                                                         | 넣음                | 같음. 모바일은 시스템 선택 창과 `[위로][아래로][빼기]` 단추(48px)로 순서를 바꾼다.                                                           |
| **페이지 모아찍기**(`nup`): PDF 1개, `perSheet`(`2,4,6,8,9,16`, 기본 `2`), `direction`(가로·세로, 기본 가로), `separator`(구분선, 기본 끔)                                       | 넣음                | 옵션과 기본값, 결과 바이트가 PC와 같다. PC의 여러 파일 일괄 처리는 뺀다(아래 참고).                                                          |
| **페이지 크기**(`pageSize`): PDF 1개, `paper`(`A3·A4·A5·Letter·Legal`, 기본 `A4`)                                                                                                | 넣음                | 옵션과 기본값, 결과 바이트가 PC와 같다.                                                                                                      |
| **페이지 분할**(`splitPages`): PDF 1개, `perPage`(`2,4,9`, 기본 `2`)                                                                                                             | 넣음                | 옵션과 기본값, 결과 바이트가 PC와 같다.                                                                                                      |
| **배경 겹치기**(`overlay`): 문서 PDF 1개 + 배경 PDF 1개, `layer`(내용 뒤에·앞에, 기본 뒤), `backgroundPage`(배경이 2쪽 이상일 때 1..N, 기본 1), `applyPages`(비우면 모든 페이지) | 넣음                | 문서 PDF 구획과 배경 PDF 구획을 세로 두 구획으로 나눠 각각 고른다. 옵션·기본값·결과 바이트는 PC와 같다.                                      |
| **일괄 처리(Batch)** (`nup`·`pageSize`·`splitPages`·`overlay`에 여러 PDF 넣기)                                                                                                   | 뺌                  | 모바일 OS(SAF/Files)에는 폴더 단위 일괄 저장 창이 없고, 1판 T3의 다른 단건 도구(`rotate`, `reverse`, `stripAnnots` 등)도 모두 단건 기준이다. |
| **도구 안 암호 즉시 해제**                                                                                                                                                       | 뺌                  | 1판 T3 도구 13개 전체가 암호 PDF를 막고 "암호 풀기"로 안내하는 규칙을 쓴다. V3에서도 일관성을 유지한다.                                      |
| **끌어다 놓기(Drag & Drop) / 1GB 입력 상한**                                                                                                                                     | 다르게 가져옴       | 모바일은 시스템 선택 창만 쓰고, 고정 용량 상한 대신 메모리 부족 시 "이 기기에서 처리하기에 파일이 너무 큽니다"로 안내한다(1판 규칙).         |
| **저장 위치 대화상자 / 폴더 열기 / 탭에서 열기**                                                                                                                                 | 다르게 가져옴       | 결과는 메모리에 두고 결과 시트의 `[열기]`(이름 없는 문서로 PDF 편집기 열기)·`[공유]`·`[다른 곳에 저장]`으로 마무리한다(1판 규칙).            |
| **결과 이어쓰기**(`continueWith`, 예: 양면 인쇄 맞추기 → 모아찍기)                                                                                                               | 기본 뺌 (주인 확인) | 18개 도구 공통 결과 시트를 바꾸는 일이라 8절에서 주인 의견을 묻는다.                                                                         |
| **도구 아이콘 5종** (`IconDuplex`, `IconMergePages`, `IconPageSize`, `IconSplitPages`, `IconOverlay`)                                                                            | 넣음                | PC `apps/pdf/src/renderer/icons.tsx`의 같은 선 경로를 `SvgIcon`으로 옮겨 PC와 같은 모양을 유지한다.                                          |

---

## 3. 화면 흐름

### 3.1 들어가는 길

1. **홈 [도구] 탭**(`home/ToolsTab.tsx` → `tools/ToolsList.tsx`): 기존 네 묶음(`페이지 정리`, `변환`, `용량·보안`, `정리하기`) 아래, `PDF 편집기에서` 위에 두 묶음(`인쇄 준비`, `꾸미기`)이 나타난다. 도구 카드를 누르면 그 도구의 파일 고르기 단계로 전체 화면(`PdfToolsFlow`)이 열린다.
2. **홈 [+] 만들기 시트 → "PDF 도구"**: 전체 화면 목록(`start: { kind: 'menu' }`)에서 같은 도구 목록을 보고 고른다.

### 3.2 단계별 화면과 동작

전체 흐름은 1판 `PdfToolsFlow`와 같다:
`도구 고르기` → `파일 고르기` → `옵션 시트` → `처리 중` → `결과 시트`.
모든 단계와 시트·확인 창은 `useBackLayer`에 쌓여 뒤로 가기가 한 층씩 닫힌다.

#### (1) 파일 고르기 단계 (`FilesStep.tsx`)

- **`nup` · `pageSize` · `splitPages`** (단일 PDF)
  - 1판의 `rotate`·`extract`와 같은 화면이다.
  - 파일 없음: 빈 상태(`EmptyState`, 도구 아이콘 `xl` + `"작업할 PDF를 하나 고르세요."`), 아래 고정 줄(`StickyActions`)에 `[파일 더하기]`(secondary)와 비활성 `[다음]`(primary).
  - 파일 고름: 파일 행(파일 이름, `크기 · N페이지`, 암호·손상이면 `ProblemNote` 빨간 안내) + 아래 고정 줄 `[다른 PDF 고르기]` · `[다음]`.
- **`duplex`** (PDF 1개 이상)
  - 안내 문구: `"하나 이상 고르세요. 위에서부터 차례로 합칩니다."` (`pdfToolsHintDuplex`).
  - 파일 1개만 골라도 `[다음]`이 켜진다(`toolMinInputs('duplex') === 1`).
  - 각 파일 행 오른쪽에 `[위로][아래로][빼기]`(`IconButton`, 48px)가 있어 합칠 순서를 바꿀 수 있다. 아래 고정 줄은 `[파일 더하기]` · `[다음]`.
- **`overlay`** (문서 PDF 1개 + 배경 PDF 1개 — **새 두 칸 배치**)
  - 상단 안내: `"겹칠 문서를 고르고, 배경으로 쓸 PDF를 따로 고르세요."` (`pdfToolsHintOverlay`).
  - **첫째 구획 — 겹칠 문서**(`pdfToolsLabelDocument`):
    - 비어 있으면 빈 안내와 `[PDF 고르기]`(secondary, 48px) 단추.
    - 골랐으면 파일 행(이름, `크기 · N페이지`, 문제 시 `ProblemNote`) + `[다른 PDF 고르기]`(secondary) 단추.
  - **둘째 구획 — 배경으로 쓸 PDF**(`pdfToolsLabelBackground`):
    - 비어 있으면 빈 안내와 `[배경 PDF 고르기]`(secondary, 48px) 단추.
    - 골랐으면 파일 행(이름, `크기 · N페이지`, 문제 시 `ProblemNote`) + `[다른 배경 PDF 고르기]`(secondary) 단추.
  - **아래 고정 줄(`StickyActions`)**: 주 동작 `[다음]`(primary) 하나만 둔다. 문서 PDF와 배경 PDF **둘 다** 검사를 마치고 사용할 수 있을 때(`ok`)만 켜진다. 둘 중 하나가 암호 PDF이거나 읽을 수 없으면 해당 구획의 파일 행 안에 이유를 보이고 `[다음]`은 꺼 둔다.

#### (2) 옵션 시트 (`OptionsSheet.tsx` + `tools/options/forms.tsx`)

모든 옵션 시트는 하단 모달 `Sheet`(`initialDetent="medium"`, 손잡이로 `large`까지 확장 가능)로 열리고, 스크롤 영역 맨 아래에 `StickyActions`의 `[만들기]`(primary) 단추가 고정된다.

| 도구                           | 시트 안 조작부 (위에서 아래 순서)                                                                                                                                                                                                                                                                                                                                          | 기본값                                                       | 오류 표시                                                          |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------ |
| **양면 인쇄 맞추기**(`duplex`) | `ChoiceGroup`("나중에 한 면에 모아찍을 페이지 수", 첫 항목 `"모아찍지 않음"` 전체 폭 + `2, 4, 6, 8, 9, 16` 2열×3줄) → `Note`("양면으로 인쇄하면 파일마다 새 종이의 앞면에서 시작합니다.")                                                                                                                                                                                  | `sheetPages: 1`                                              | 없음                                                               |
| **페이지 모아찍기**(`nup`)     | `ChoiceGroup`("한 장당 페이지 수", `2, 4, 6, 8, 9, 16` 2열×3줄) → `ChoiceGroup`("배치 순서", `가로` · `세로` 2열) → `ToggleRow`("구분선 표시", `ds/` `SwitchRow`)                                                                                                                                                                                                          | `perSheet: 2`, `direction: 'horizontal'`, `separator: false` | 없음                                                               |
| **페이지 크기**(`pageSize`)    | `ChoiceGroup`("용지", `A3, A4, A5, Letter, Legal` 2열)                                                                                                                                                                                                                                                                                                                     | `paper: 'A4'`                                                | 없음                                                               |
| **페이지 분할**(`splitPages`)  | `ChoiceGroup`("한 페이지를 나눌 수", `2, 4, 9` 3열 1줄 — 숫자 한 자리라 390px에서도 칸당 100px 이상 확보)                                                                                                                                                                                                                                                                  | `perPage: 2`                                                 | 없음                                                               |
| **배경 겹치기**(`overlay`)     | `ChoiceGroup`("놓을 곳", `내용 뒤에` · `내용 앞에` 2열) → _(배경 PDF가 2페이지 이상일 때만)_ 숫자 입력 `TextField`("배경으로 쓸 페이지", `inputMode="numeric"`, 1..배경쪽수, 힌트 `N페이지`) → `TextField`("겹칠 페이지 (비우면 모든 페이지)", placeholder `1-문서쪽수`, 힌트 `M페이지`) → `Note`("배경 페이지는 각 페이지 크기에 맞춰 비율을 지킨 채 줄이거나 늘립니다.") | `layer: 'behind'`, `backgroundPage: 1`, `applyPages: ''`     | 잘못된 페이지 범위면 입력칸 아래 `ProblemNote`(`pdfToolsErrRange`) |

- `overlay`에서 배경 PDF를 다른 파일로 바꾸면, 이전 `backgroundPage`가 새 배경 PDF의 페이지 수보다 클 때 `1`로 되돌린다(PC `PdfToolsWindow.tsx` 658–660줄과 같음).

#### (3) 처리 중 (`RunningStep.tsx`)

- `duplex`: 입력 파일을 한 파일씩 읽어 합치면서 `done / total` 진행 막대(`LinearProgress`)를 갱신한다.
- `nup` · `pageSize` · `splitPages` · `overlay`: 흐르는 진행 막대(`LinearProgress`)를 보인다.
- 공통: `[멈추기]` 단추(누르면 워커 즉시 종료 후 옵션 시트로 복귀, `"멈췄습니다."` 토스트), 처리 중 뒤로 가기 시 확인 창(`"처리를 멈출까요?"`), 처리 중 화면 꺼짐 막기(`useKeepScreenOn`).

#### (4) 결과 시트 (`ResultSheet.tsx`)

- 다섯 도구 모두 결과는 **PDF 파일 1개**다.
- 1판의 단일 결과 시트를 그대로 쓴다: `"새 파일을 만들었습니다: {name}"`, 파일 크기, `[열기]`(PDF 편집기 켜짐 시)·`[공유]`·`[다른 곳에 저장]`.
- 저장도 공유도 하지 않고 닫거나 `[열기]`로 나가려 할 때 `"저장하지 않은 결과는 사라집니다."` 확인 창을 띄운다.

### 3.3 휴대폰(390px)과 태블릿(820px 이상) 차이

디자인 시스템 4절과 결정 0193의 창 크기 기준(`compact < 600px`, `medium 600–839px`, `expanded 840–1199px`, `large ≥ 1200px`)을 그대로 따른다.

| 화면                                | 휴대폰 (`390px`, `compact`)                                                  | 태블릿 (`820px`, `medium` / `840px+`, `expanded`)                                                     |
| ----------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 홈 [도구] 탭                        | 아래 탭 막대(`[최근][폴더][도구][설정]`), 좌우 여백 16px, 떠 있는 `[+]` 단추 | 왼쪽 레일(`80px`), 좌우 여백 24px, `840px` 이상은 본문 폭 최대 `720px`(`--m-content-max`) 가운데 정렬 |
| 전체 화면 도구 흐름(`PdfToolsFlow`) | 화면 폭 100%, 좌우 여백 16px, 아래 `StickyActions` 고정                      | 본문 최대 `720px` 가운데 정렬(`.pdf-tools-flow-body > *` 기존 규칙 유지)                              |
| 옵션 시트 · 결과 시트               | 화면 아래 폭 100%, 높이 50dvh(`medium`) → 끌어 올려 `large`                  | `600px` 이상에서 최대 폭 `640px` 가운데 정렬(`m-system.css` 기존 규칙 유지)                           |
| 배경 겹치기 파일 고르기             | 두 구획(겹칠 문서 / 배경으로 쓸 PDF) 세로 1열                                | 같은 세로 1열(`max-width: 720px` 가운데 정렬)로 유지해 1판 파일 단계와 일관성 유지                    |

---

## 4. 데이터 흐름과 PC 결과 동일성

### 4.1 파일 읽기·처리·저장

- **읽기**: `<input type="file">`로 받은 `File`을 `ToolFile`(`readBytes(): Promise<Uint8Array>`)로 감싼다. 바이트는 워커가 `need-input` 메시지로 요청할 때만 읽고 `ArrayBuffer` 전송(transfer)으로 넘긴다.
  - `duplex`는 새 `duplexMergeFrom(inputs: AsyncIterable<Uint8Array>, multiple: number)`로 **파일을 하나씩** 읽어 합친다(`mergePdfInOrder`와 같은 패턴).
  - `overlay`는 `files[0]`(문서)과 `files[1]`(배경) 두 파일을 읽어 검사한 뒤 `overlayPdfBytes`에 넘긴다.
  - `nup` · `pageSize` · `splitPages`는 `files[0]` 한 파일만 읽는다.
- **처리**: 모든 계산은 기존 ES 모듈 Web Worker(`apps/mobile/src/renderer/tools/engine/worker.ts` → `core.ts`)에서 `pdf-lib`로만 수행한다. PDFium·qpdf WASM은 이 다섯 도구에서 불러오지 않는다(따라서 WASM 메모리 부담이 없다).
- **저장·공유**: 결과 바이트는 메모리에만 두고, 사용자가 누를 때 기존 1판 명령 `mobile_pdf_tools_save_copy`·`mobile_pdf_tools_share`(`commands/pdf_tools.rs`) 또는 `openUntitledCopy`를 부른다. 열린 문서 세션·최근 목록·복구 사본은 건드리지 않는다.

### 4.2 PC와 바이트 단위로 같은 결과 보장

| 도구         | PC 실행 코드                                                                               | 모바일 실행 코드                                                                                        | PC와 같은 결과인지 확인하는 방법                                                                                                                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `duplex`     | `@genoffice/pdf-ops` `duplexMergeBytes`                                                    | `@genoffice/pdf-ops` `duplexMergeFrom` (`duplexMergeBytes`가 `duplexMergeFrom`을 호출)                  | `apps/shell/tests/pdf-tools-golden.test.ts`(PC 기존 SHA-256 기준선) + `apps/mobile/tests/pdf-tools-engine.test.ts`에서 PC `runPdfTool`과 SHA-256 비교                                                                                                                    |
| `overlay`    | `@genoffice/pdf-ops` `overlayPdfBytes`                                                     | **완전히 같은 함수** (`overlayPdfBytes`)                                                                | 위와 같음 (뒤/앞, 배경 페이지 선택, 부분 페이지, 회전 페이지, 빈 배경 페이지 포함)                                                                                                                                                                                       |
| `nup`        | `apps/pdf/src/main/save-pdf.ts` `mergePagesBytes` (+ `mergeGrid`)                          | `packages/pdf-ops/src/mirror-pages.ts` 거울 함수 `mergePagesPdf` → `mirrorPageEngine.mergePagesBytes`   | `packages/pdf-ops/tests/mirror-pages.test.ts`에서 `Date`를 고정하고 PC `save-pdf.ts` 원래 함수와 **바이트 단위(`Buffer.equals`) 비교**. 빈 페이지 포함 문서(양면 인쇄 맞추기 결과 등), 0°/90°/180°/270° 회전 페이지, 2·4·6·8·9·16, 가로·세로, 구분선 켜짐·꺼짐 모두 대조 |
| `pageSize`   | `apps/pdf/src/main/save-pdf.ts` `setPageSizeBytes`                                         | `packages/pdf-ops/src/mirror-pages.ts` 거울 함수 `setPdfPageSize` → `mirrorPageEngine.setPageSizeBytes` | 같은 `mirror-pages.test.ts`에서 PC `save-pdf.ts`와 바이트 비교. A3·A4·A5·Letter·Legal, 이미 같은 크기(건너뜀), 회전 90°/270°(가로·세로 뒤집기), 주석·양식 포함 문서 대조                                                                                                 |
| `splitPages` | `apps/pdf/src/main/save-pdf.ts` `splitPagesBytes` (+ `mergeGrid`, `displayFracToUserRect`) | `packages/pdf-ops/src/mirror-pages.ts` 거울 함수 `splitPdfPages` → `mirrorPageEngine.splitPagesBytes`   | 같은 `mirror-pages.test.ts`에서 PC `save-pdf.ts`와 바이트 비교. 2·4·9, 회전 0°/90°/180°/270°, MediaBox와 CropBox가 다른 페이지 대조                                                                                                                                      |

- **거울 함수를 쓰는 까닭(최후 수단)**: `duplex`와 `overlay`는 이미 `@genoffice/pdf-ops`의 공용 함수(`print-prep.ts`·`overlay.ts`)라 PC와 완전히 같은 코드를 그대로 부른다. 반면 `nup`·`pageSize`·`splitPages`의 원본 함수는 `apps/pdf/src/main/save-pdf.ts` 안에 들어 있고, 그 파일은 맨 위에서 `node:fs/promises`와 PC 메인 모듈(`atomic-write`·`pdf-crypt`·`redaction` 등)을 끌어오며 원본 GenOffice와 공유한다. `apps/pdf` PC 코드를 고치거나 분리할 수 없고, 모바일 엔진은 `apps/pdf/src/main`·`node:*`를 가져올 수 없다(`apps/mobile/tests/pdf-tools-engine.test.ts` import 검사). 그래서 1판 T3(결정 후보 1, `mergePdfInOrder`·`extractPdfPages`·`rotateAllPdfPages`·`removePdfPages`)와 같은 방식으로 `packages/pdf-ops/src/mirror-pages.ts`에 세 거울 함수를 두고, `packages/pdf-ops/tests/mirror-pages.test.ts`가 PC `save-pdf.ts` 원래 함수와 같은 입력으로 바이트 단위(`Buffer.equals`) 비교를 매번 수행한다.
- **기존 `core.ts`의 두 가지 한계 해결**:
  1. 현재 `core.ts` 315줄은 `toolTakesMany(tool) ? files : files.slice(0, 1)`이라 `overlay`(2개 파일: 문서+배경)의 두 번째 파일이 잘리고, 326줄 `checkOptions(tool, raw, pages)`에 `backgroundPages`를 넘기지 않는다. → `overlay`는 `files.slice(0, 2)`를 쓰고, 두 번째 파일도 `inspectToolInput`으로 검사해 `backgroundPages`를 `checkOptions('overlay', raw, pages, backgroundPages)`에 넘긴 뒤 `runPdfTool('overlay', [first(), bgBytes], ...)`를 부른다.
  2. 현재 `core.ts` 280줄의 `default` 분기는 `[bytes]` 한 파일만 `runPdfTool`에 넘겨 `duplex`가 여러 파일을 합치지 못한다. → `case 'duplex'` 분기를 추가해 `duplexMergeFrom(oneAtATime(...), 2 * (options.sheetPages ?? 1))`으로 한 파일씩 읽고 진행률을 알린다.

---

## 5. 고칠 파일 목록과 공용 파일 영향

### 5.1 갈래 자리 안 파일 (`packages/pdf-ops/**` + 1판 T3 자리)

| 파일                                                     | 하는 일                                                                                                                                                                |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/pdf-ops/src/print-prep.ts`                     | `duplexMergeFrom(inputs, multiple)` 추가, `duplexMergeBytes`가 이를 부르게 정리(PC 결과 바이트 동일)                                                                   |
| `packages/pdf-ops/src/mirror-pages.ts`                   | `mergePagesPdf`, `setPdfPageSize`, `splitPdfPages`(및 내부 헬퍼 `mergeGrid`, `displayFracToUserRect`) 추가, `mirrorPageEngine`의 세 메서드 연결                        |
| `packages/pdf-ops/tests/mirror-pages.test.ts`            | 세 거울 함수의 PC `save-pdf.ts` 바이트 동일성 시험 추가, `mirrorPageEngine`의 세 메서드 `undefined` 기대를 실함수 대조로 갱신                                          |
| `apps/mobile/src/renderer/tools/catalog.ts`              | **V2 스캔과 나눠 쓰는 공용 파일**(아래 5.2절에 고칠 줄 명시)                                                                                                           |
| `apps/mobile/src/renderer/tools/engine/core.ts`          | `duplex` 다중 입력(`duplexMergeFrom` + 진행률), `overlay` 2입력(`backgroundPages` 검사 + `checkOptions` 4번째 인자 + `runPdfTool`) 분기 추가                           |
| `apps/mobile/src/renderer/tools/flow/Flow.tsx`           | `overlay`의 배경 PDF 상태(`backgroundEntry`)·검사(`inspect`)·교체·`validate(..., backgroundPageCount)`·실행 시 `[doc, bg]` 전달, `backgroundPage` 범위 보정            |
| `apps/mobile/src/renderer/tools/flow/FilesStep.tsx`      | `hintKey`에 `duplex`·`overlay` 추가, `overlay` 전용 두 구획(겹칠 문서 + 배경으로 쓸 PDF)과 별도 파일 입력 추가                                                         |
| `apps/mobile/src/renderer/tools/options/index.ts`        | `ToolOptionsFormProps`에 `backgroundPageCount?: number` 추가, `initialToolOptions`에 다섯 도구 기본값 추가(`duplex`, `nup`, `pageSize`, `splitPages`, `overlay`)       |
| `apps/mobile/src/renderer/tools/options/forms.tsx`       | `DuplexForm`, `NupForm`, `PageSizeForm`, `SplitPagesForm`, `OverlayForm` 추가                                                                                          |
| `apps/mobile/src/renderer/tools/options/fields.tsx`      | (선택) `ChoiceGroup`의 첫 항목 전체 폭 옵션(`wideFirst?: boolean`) 또는 3열 옵션 지원                                                                                  |
| `apps/mobile/src/renderer/tools/options/options.css`     | `ChoiceGroup` 2열 첫 항목 전체 폭 / 3열 규칙, `overlay` 두 구획 간격(토큰만 사용)                                                                                      |
| `apps/mobile/src/renderer/tools/pdfTools.css`            | `overlay` 파일 두 구획 소제목·빈 카드 배치 규칙(토큰만 사용)                                                                                                           |
| `apps/mobile/src/renderer/components/icons/pdfTools.tsx` | `PdfToolsIconId`와 `pdfToolsIcons`에 `duplex`, `nup`, `pageSize`, `splitPages`, `overlay` 아이콘 5개 추가(PC `apps/pdf/src/renderer/icons.tsx`와 같은 경로, `SvgIcon`) |
| `apps/mobile/src/renderer/i18n/pdfTools/<22개 언어>.ts`  | PC `apps/shell/src/renderer/src/i18n/pdf-tools/<언어>.ts`에서 33개 키 재사용 + 모바일 전용 1개 키(`pdfToolsLabelDocument`) 22개 언어 추가                              |
| `apps/mobile/tests/pdf-tools-engine.test.ts`             | 다섯 도구의 PC 대비 바이트 동일성, `duplex` 순차 읽기·진행률, `overlay` 배경 검증·빈 배경·부분 페이지, `duplex → nup` 연계 시험 추가                                   |
| `apps/mobile/tests/pdf-tools-flow.test.tsx`              | `duplex` 1개/여러 개 흐름, `overlay` 두 칸 고르기·암호 배경 거절·교체·실행 흐름, 18개 도구 목록 노출 시험 추가                                                         |
| `apps/mobile/tests/pdf-tools-options.test.tsx`           | 다섯 도구 옵션 폼 기본값·변경·`checkOptions` 통과·`overlay` 배경 1쪽/다쪽 분기·잘못된 `applyPages` 오류 시험 추가                                                      |
| `apps/mobile/tests/pdf-tools-i18n.test.ts`               | `REUSED_PC_KEYS`(33개), `MOBILE_ONLY_KEYS`(1개), `MOBILE_TOOL_IDS`(5개) 목록 갱신                                                                                      |

### 5.2 나란히 하지 않는 공용 파일 (`docs/plans/mobile-v2/README.md`)

`README.md`의 "나란히 하지 않는 것" 목록 중 이 갈래가 건드리는 파일은 **`apps/mobile/src/renderer/tools/catalog.ts` 하나**다(V2 스캔과 공유).
순서 표상 V3는 1단계 첫 묶음(`V1·V3·V6`)이고 V2 스캔은 둘째 묶음(`V4·V5·V2`)이므로 V3가 먼저 들어가고 V2가 그 위에 스캔 항목을 올린다.

`apps/mobile/src/renderer/tools/catalog.ts`(전체 83줄)에서 V3가 고칠 정확한 줄:

- **10–25줄 (`MobilePdfToolId`)**: 유니온에 `'duplex' | 'nup' | 'pageSize' | 'splitPages' | 'overlay'` 5개 추가.
- **33–41줄 (`TOOL_GROUPS`)**: 기존 네 묶음(`pdfToolsGroupOrganize`, `pdfToolsGroupConvert`, `pdfToolsGroupSizeSecurity`, `pdfToolsGroupClean`) 아래에 다음 두 묶음 추가(주인 결정에 따라 순서 조정 가능):
  - `{ titleKey: 'pdfToolsGroupPrint', tools: ['duplex', 'nup', 'pageSize', 'splitPages'] }`
  - `{ titleKey: 'pdfToolsGroupDecorate', tools: ['overlay'] }`
- **50–64줄 (`NAME_KEYS`)**: `duplex: 'pdfToolsToolDuplex'`, `nup: 'pdfToolsToolNup'`, `pageSize: 'pdfToolsToolPageSize'`, `splitPages: 'pdfToolsToolSplitPages'`, `overlay: 'pdfToolsToolOverlay'` 5줄 추가.
- **66–80줄 (`DESC_KEYS`)**: `duplex: 'pdfToolsDescDuplex'`, `nup: 'pdfToolsDescNup'`, `pageSize: 'pdfToolsDescPageSize'`, `splitPages: 'pdfToolsDescSplitPages'`, `overlay: 'pdfToolsDescOverlay'` 5줄 추가.

그 밖의 공용 파일(`App.tsx`, `shell/**`, `ds/**`, `home/homeTabs.ts`, `src-tauri/**`, `packages/mobile-bridge/**`, `apps/pdf/**`, `apps/shell/**`)은 고치지 않는다.

### 5.3 문구 키 목록 (22개 언어)

- **PC 도구 창 문구 그대로 재사용(33개, 번역 작업 없음, 22개 언어 일치 시험 통과)**
  - 묶음: `groupPrint`, `groupDecorate`
  - 도구·설명: `toolDuplex`, `descDuplex`, `toolNup`, `descNup`, `toolPageSize`, `descPageSize`, `toolSplitPages`, `descSplitPages`, `toolOverlay`, `descOverlay`
  - 파일 단계: `hintDuplex`, `hintOverlay`, `labelBackground`, `pickBackground`, `replaceBackground`
  - 옵션: `optSheetPages`, `optNoNup`, `noteDuplex`, `optPerSheet`, `optDirection`, `optHorizontal`, `optVertical`, `optSeparator`, `optPerPage`, `optLayer`, `optBehind`, `optFront`, `optBackgroundPage`, `optApplyPages`, `noteOverlay`
  - (참고: `optPaper`, `pickFiles`, `replaceFile`, `errRange`, `pageCount`, `pageCountOne`은 1판에 이미 들어 있다.)
- **모바일 전용 새 키(1개, 22개 언어 작성)**
  - `pdfToolsLabelDocument`: `"겹칠 문서"` (en: `"Document PDF"`) — 배경 겹치기 파일 단계에서 문서 구획과 배경 구획을 구분하는 소제목.

---

## 6. 새 의존 · 권한 · 기기 밖 전송 · 새 문서 형식

| 항목                                           | 필요 여부 | 까닭                                                                                                                             |
| ---------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 새 npm 의존                                    | **없음**  | 다섯 도구 모두 이미 설치된 `pdf-lib`(`packages/pdf-ops`)만 쓴다.                                                                 |
| 새 Rust · Kotlin · Swift 의존 및 네이티브 코드 | **없음**  | 저장·공유는 1판의 `mobile_pdf_tools_save_copy`·`mobile_pdf_tools_share`를 그대로 쓴다.                                           |
| 새 OS 권한                                     | **없음**  | 시스템 파일 선택 창(`<input type="file">`)만 사용한다.                                                                           |
| 기기 밖으로 나가는 데이터                      | **없음**  | 기기 안에서만 계산하며 AI·네트워크 호출이 전혀 없다. `PRIVACY.md` 변경 불필요.                                                   |
| 새 문서 형식 등록                              | **없음**  | `.pdf`만 다룬다. `native-config/`·`session.rs` 변경 불필요.                                                                      |
| 문서 엔진·PC 앱 동작 변경                      | **없음**  | `apps/pdf/src/main/save-pdf.ts`를 고치지 않는다. `packages/pdf-ops/src/print-prep.ts`의 리팩터링도 PC 결과 바이트가 완전히 같다. |

---

## 7. 시험 계획과 실기기 확인 항목

### 7.1 자동 시험

| 시험 파일                                      | 지키는 것                                                                                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/pdf-ops/tests/mirror-pages.test.ts`  | `mergePagesPdf`, `setPdfPageSize`, `splitPdfPages`가 PC `apps/pdf/src/main/save-pdf.ts` 원래 함수와 **바이트 단위로 같음**(일반·회전 0/90/180/270·빈 페이지·CropBox·양식·객체 스트림)                         |
| `apps/shell/tests/pdf-tools-golden.test.ts`    | PC 기준선 표(160항목)를 고치지 않고 끝까지 통과(`print-prep.ts` 리팩터링이 PC 결과를 1바이트도 바꾸지 않음)                                                                                                   |
| `apps/mobile/tests/pdf-tools-engine.test.ts`   | 모바일 엔진 코어에서 다섯 도구 각각 PC `runPdfTool`과 SHA-256 동일, `duplex` 순차 파일 읽기·진행률, `duplex → nup` 연계, `overlay` 배경 검증·암호 배경 거절·빈 배경·부분 페이지, 화면 코드에 `pdf-lib` 미포함 |
| `apps/mobile/tests/pdf-tools-options.test.tsx` | 다섯 도구 옵션 폼의 초기값(PC 기본값과 같음), 선택 변경 → `checkOptions` 통과, `overlay` 배경 1쪽일 때 `backgroundPage` 숨김 / 2쪽 이상일 때 노출 및 범위 고정, 잘못된 `applyPages` 필드 오류 표시            |
| `apps/mobile/tests/pdf-tools-flow.test.tsx`    | 도구 목록 6묶음 18개 도구 + 편집·서명 카드, `duplex` 1개 파일로 `[다음]` 활성화 및 순서 이동, `overlay` 문서·배경 둘 다 골라야 `[다음]` 활성화·한쪽 문제 파일 표시·교체·뒤로 가기 쌓기·결과 시트              |
| `apps/mobile/tests/pdf-tools-i18n.test.ts`     | 22개 언어(`tr` 포함) 모두 PC 재사용 키 33개 값 일치, 새 키 누락 없음, 아이콘 19개(`18 + edit`) 존재                                                                                                           |
| `apps/mobile/tests/ds-guard.test.ts`           | 선 아이콘 크기 토큰, z-index·그림자 토큰, 고른 상태 토큰 규칙 위반 0건                                                                                                                                        |
| 공용 검사                                      | `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run check:theme-colors`, `npm run check:english-comments`, `npm run check:lang-count`, `npm run check:no-genspark`, `npm run licenses`      |

### 7.2 실기기에서만 볼 수 있는 것

1. **Android·iOS에서 `overlay`의 두 `<input type="file">` 연속 선택**: 문서 PDF를 고른 뒤 바로 배경 PDF를 고를 때 OS 파일 선택 창이 매번 정상적으로 열리고 이전 선택 파일 참조가 끊기지 않는지.
2. **Android·iOS에서 `duplex` 여러 PDF 한꺼번에 고르기(`<input multiple>`)**: 여러 PDF를 골라 순서를 바꾸고 합칠 때 큰 파일 메모리(특히 iOS 웹뷰 1.5~2GB 한도).
3. **200% OS 글자 크기에서 옵션 시트 줄 바꿈**: 특히 `duplex`의 `"모아찍지 않음"`과 `overlay`의 두 구획 카드, `nup`의 2열 선택지와 `SwitchRow`가 잘리지 않고 아래 고정 `[만들기]` 단추가 겹치지 않는지.
4. **결과 PDF의 OS 인쇄(Android 인쇄 서비스 / iOS AirPrint) 및 PDF 편집기 열기**: 양면 인쇄 맞추기 → 페이지 모아찍기 결과를 실제 PDF 편집기로 열어 빈 페이지와 구분선·회전 보정이 기대대로 보이는지.

---

## 8. 주인 결정 (2026-12-02 확정)

네 가지 모두 권장안으로 확정되었다.

1. **도구 목록에서 "인쇄 준비"·"꾸미기" 묶음의 위치**: **확정(권장안)** — 기존 1판 네 묶음(`페이지 정리` → `변환` → `용량·보안` → `정리하기`) 아래, `PDF 편집기에서` 위에 둔다.
2. **배경 겹치기(`overlay`)의 "배경으로 쓸 페이지" 조작 방식**: **확정(권장안)** — 배경 PDF가 2쪽 이상일 때 `SplitForm`과 같은 숫자 `TextField`(`inputMode="numeric"`, 아래에 `N페이지` 힌트)를 쓴다.
3. **양면 인쇄 맞추기(`duplex`)의 "모아찍을 페이지 수" 7개 선택지 배치**: **확정(권장안)** — `"모아찍지 않음"` 한 줄 전체 폭 + `2, 4, 6, 8, 9, 16` 2열 × 3줄로 놓는다.
4. **결과 시트 "다른 도구로 이어쓰기"**: **확정(권장안)** — V3에서는 1판 결과 시트(`[열기][공유][다른 곳에 저장]`)를 그대로 유지한다.

---

## 9. 일의 크기

- **작업 규모**: 에이전트 작업 공간 1개 × **약 1~1.5일** (작음~중간).
  - `packages/pdf-ops` 거울 함수 3개 + `duplexMergeFrom` + 바이트 동일성 시험: 약 2~3시간
  - 모바일 엔진(`core.ts`) + `overlay` 두 칸 파일 단계 + 옵션 폼 5개 + 아이콘 5개 + 22개 언어 i18n: 약 3~4시간
  - 단위·통합 시험 + 390/820px 미리보기 확인 + 전체 검사: 약 2~3시간
- **병목·주의점**:
  - `tools/catalog.ts`가 V2 스캔과 겹치므로 V3가 먼저 들어가고 V2가 뒤이어야 한다(2판 README 순서와 일치).
  - `apps/mobile/tests/pdf-tools-i18n.test.ts`는 22개 언어 전체를 엄격하게 검사하므로 새 모바일 키(`pdfToolsLabelDocument`)는 22개 언어(`tr` 포함)를 모두 자연스럽게 채워야 한다.
  - `packages/pdf-ops/src/mirror-pages.ts`의 거울 함수 3개는 회전(`/Rotate`)·빈 페이지(`!p.node.Contents()`)·`CropBox` 계산이 PC `save-pdf.ts`와 1글자라도 어긋나면 바이트 비교 시험이 실패하므로 `save-pdf.ts` 구현을 그대로 옮기고 다양한 표본으로 고정한다.
