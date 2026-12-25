# V4. 한글 쪽 보기 표 구조 편집

상태: **구현 확정(2026-12-02).** 주인이 설계와 질문 4건(모두 권장안)을 승인해 구현한다.

관련 문서: [모바일 2판 계획](README.md) · [모바일 기능 범위](../mobile-scope.md) · [모바일 디자인 시스템](../mobile-design-system.md) · [DSN](../mobile-v1/DSN.md) · 결정 [0193](../../tracking/decisions/0193-mobile-v2-base-floating-row-and-test-app.md) · 결정 [0194](../../tracking/decisions/0194-mobile-v2-track-owner-decisions.md) · [PC 한글 편집기](../../../apps/hwp/AGENTS.md) · [모바일 앱](../../../apps/mobile/AGENTS.md)

---

## 1. 목적과 범위

### 목적

모바일 1판의 한글 편집기는 쪽 화면에서 새 표를 넣고 칸 안 글자를 고칠 수 있지만, 이미 있는 표의 행·열을 늘리거나 줄이고, 칸을 합치거나 나누고, 행 높이·열 너비를 같게 맞추는 **표 구조 편집**을 할 수 없었다.

V4 갈래는 **한글 쪽 화면의 편집 모드**에서 PC 한글 편집기와 **같은 엔진 명령과 저장 경로**로 표 구조 편집을 제공한다. 휴대폰·태블릿에서 표 양식을 수정해 `.hwp`·`.hwpx`로 저장해도 PC와 같은 결과를 낸다.

### 한다 (V4 범위)

1. **행·열 넣기**: 현재 칸 기준 위에 행 넣기, 아래에 행 넣기(병합된 칸 아래에서는 병합을 늘리지 않고 아래쪽 새 행으로 넣는 PC 규칙 그대로), 왼쪽에 열 넣기, 오른쪽에 열 넣기.
2. **행·열 지우기 · 표 지우기**: 현재 행(또는 셀 블록이 걸친 행) 지우기, 현재 열(또는 셀 블록이 걸친 열) 지우기, 표 전체 지우기. 마지막 1행·1열만 남았을 때는 행·열 지우기를 비활성화한다(PC와 동일).
3. **터치 칸 선택(셀 블록)**: 모바일 터치 화면에서는 손가락 끌기가 스크롤에 쓰이고 `F5` 키가 없다. 칸 합치기·선택 범위 크기 맞추기·선택 칸 일괄 나누기를 쓰려면 여러 칸을 고르는 터치 조작이 필수다.
   - 표 시트의 `[칸 선택]` 토글, 표 위 시작/끝 모서리 손잡이 끌기, 끝 칸 탭으로 직사각형 범위 확장, 빠른 범위 단추(`[현재 칸]`·`[행 전체]`·`[열 전체]`·`[표 전체]`)를 제공한다.
4. **칸 합치기**: 두 칸 이상 선택됐을 때 선택한 직사각형 범위의 칸을 하나로 합친다.
5. **칸 나누기**: 모바일 시트에서 줄 수(1~~256)·칸 수(1~~256)·`줄 높이를 같게 나누기`·`칸을 합친 뒤 나누기`(단일 병합 칸일 때)를 고르고 나눈다.
6. **같은 크기로**: `열 너비 같게`와 `행 높이 같게`. 커서만 있으면 표 전체, 셀 블록이 잡혀 있으면 선택한 칸 범위에 PC와 같은 계산(`table-sizes.mjs`·`equalizeTableCells`)을 적용한다.
7. **표 안의 표(중첩 표) · 글상자 안의 표**: PC의 경로 명령(`nestedTableCommand`, 엔진 패치 0055)을 그대로 타므로 안쪽 표에도 행·열·합치기·나누기·같은 크기·안쪽 표 지우기가 동작한다.
8. **보기 모드·보호 문서 규칙 유지(결정 0193)**: 보기 모드, 읽기 전용, 암호·배포용, 양식 모드(`isFormMode`), 잃은 문서(`lost`)에서는 표 구조 도구를 숨기고 `attachStudioReadOnlyGuard`를 건드리지 않는다. 글상자 자체는 표로 취급하지 않는다(`isTableCellPosition`).

### 하지 않는다 (V4 범위 밖)

- **한글 읽기(흐름) 보기에서의 표 구조 편집**: 흐름 보기는 글자·문단 서식 편집까지만 맡는다(디자인 시스템 5.3). 표 구조 편집은 쪽 화면에서 한다.
- **칸 테두리·배경색·대각선·세로 정렬·표/셀 속성 창**: 서식 영역이며 표 구조 범위 밖이다.
- **표 나누기(`table:split`), 표 붙이기(`table:attach`), 표 캡션, 블록 계산식(합계·평균·곱), 행/열 바꿈, 표 자동 채우기, 테두리 끌기로 개별 칸 크기 조절**: 후속 범위로 남긴다.
- **그림 배치**: 2판 2단계 별도 갈래 몫이다.
- **문서 엔진(`vendor/rhwp-core`) 및 저장 직렬화 변경**: 기존 엔진 패치(0027·0041·0042·0055)와 저장 경로를 그대로 쓴다.

---

## 2. PC 기능과의 대응표

근거: `apps/hwp/studio-plugin/hancom-keys.mjs`, `apps/hwp/studio-plugin/table-sizes.mjs`, `rhwp-studio`의 `command/commands/table.ts`.

| PC 한글 편집기 기능                                      | Studio 명령 / 경로                                                     | V4 모바일 반영              | 까닭                                                                                                                                                                     |
| -------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 위에 행 넣기                                             | `table:insert-row-above`                                               | **넣음**                    | 표 구조 기본 동작                                                                                                                                                        |
| 아래에 행 넣기(병합 칸 보정 포함)                        | `table:insert-row-below` (`insertRowBelow`)                            | **넣음**                    | 표 구조 기본 동작. PC 패치 `studio-merged-row-below` 경로 공유                                                                                                           |
| 왼쪽에 열 넣기                                           | `table:insert-col-left`                                                | **넣음**                    | 표 구조 기본 동작                                                                                                                                                        |
| 오른쪽에 열 넣기                                         | `table:insert-col-right`                                               | **넣음**                    | 표 구조 기본 동작                                                                                                                                                        |
| 줄/칸 추가 대화상자(여러 개 한 번에)                     | `table:insert-row-col` (`opensDialog`)                                 | **뺌**                      | 모바일에서는 위/아래/좌/우 단추를 바로 누르는 편이 빠름. 데스크톱 팝업 노출 금지                                                                                         |
| 행 지우기                                                | `table:delete-row` (+ 블록 다중 행 삭제)                               | **넣음**                    | 표 구조 기본 동작. 1행 남음·전체 행 선택 시 비활성화                                                                                                                     |
| 열 지우기                                                | `table:delete-col` (+ 블록 다중 열 삭제)                               | **넣음**                    | 표 구조 기본 동작. 1열 남음·전체 열 선택 시 비활성화                                                                                                                     |
| 줄/칸 지우기 대화상자                                    | `table:delete-row-col` (`opensDialog`)                                 | **뺌**                      | 행 지우기·열 지우기 두 줄로 직접 제공                                                                                                                                    |
| 표 지우기(중첩 표 포함)                                  | `table:delete` (`studio-nested-table-command`)                         | **넣음**                    | 마지막 1행·1열을 지우려 할 때의 자연스러운 대안                                                                                                                          |
| 셀 블록 선택(`F5`·`F7`·`F8`·마우스 끌기)                 | `cursor.enterCellSelectionMode`, `setCellSelectionAnchor/Focus`        | **모바일 방식으로 넣음**    | 터치에는 `F5`와 마우스 끌기가 없음 → `[칸 선택]` 토글·손잡이 끌기·끝 칸 탭·`[행 전체]`/`[열 전체]`/`[표 전체]`                                                           |
| 칸 합치기(`M`)                                           | `table:cell-merge`                                                     | **넣음**                    | 2칸 이상 직사각형 블록 선택 시 활성                                                                                                                                      |
| 칸 나누기(`S`)                                           | `table:cell-split` (`CellSplitDialog`)                                 | **모바일 시트로 넣음**      | PC 팝업(340px, 50px 숫자 칸, 2개 언어)은 터치 부적합 → 모바일 `Sheet` + `Stepper` + `SwitchRow`에서 같은 엔진 호출(`splitTableCellInto` / `splitTableCellsInRange`) 실행 |
| 열 너비 같게(`W`)                                        | `table:cell-width-equal` (`equalizeTableCells`)                        | **넣음**                    | PC `table-sizes.mjs`와 같은 계산. 거절 사유는 모바일 토스트로 안내                                                                                                       |
| 행 높이 같게(`H`)                                        | `table:cell-height-equal` (`equalizeTableCells`)                       | **넣음**                    | PC `table-sizes.mjs`와 같은 계산. 거절 사유는 모바일 토스트로 안내                                                                                                       |
| 표 넣기 대화상자                                         | `table:create` (`TableCreateDialog`)                                   | **기존 유지(질문 4 참고)**  | 1판에 이미 연결됨. 모바일 시트 교체 여부는 주인 결정 사항                                                                                                                |
| 칸 테두리·배경(`L`/`C`/`B`/`F`), 표/셀 속성(`P`)         | `table:border-*`, `table:cell-props`                                   | **뺌**                      | V4 범위(표 구조) 밖. 서식 갈래 몫                                                                                                                                        |
| 표 나누기·붙이기·캡션·블록 계산식·행/열 바꿈·자동 채우기 | `table:split`, `table:attach`, `table:formula`, `table:transpose-*` 등 | **뺌**                      | V4 범위 밖                                                                                                                                                               |
| 테두리 끌기·`Ctrl`/`Alt`/`Shift`+화살표 크기 조절        | 마우스/키보드 직접 조작                                                | **외장 키보드만 기존 유지** | 터치 테두리 끌기는 좁은 화면에서 오작동 위험. 외장 키보드 단축키는 studio가 이미 처리                                                                                    |

---

## 3. 화면 흐름

### 들어가기와 조건

1. **보기 모드(결정 0193 준수)**:
   - 한글 쪽 화면 보기 모드에서는 표를 눌러도 편집 막대·표 단추·칸 선택 손잡이가 뜨지 않는다. `attachStudioReadOnlyGuard`가 모든 누름·끌기·키를 막는 규칙은 그대로 유지한다.
   - 사용자가 상단 바 `[편집]`을 누르면 편집 모드로 들어간다(보기에서 마지막으로 누른 글 자리가 표 칸 안이면 그 칸에 커서가 놓인다).
2. **편집 모드 — 커서가 표 안에 들어갈 때**:
   - `mobile-table-structure.mjs`가 studio의 커서·선택 상태 변화를 감지해 `ieum:mobile-table-state` 이벤트로 모바일 호스트에 알린다.
   - 커서가 표 칸 안에 있고(글상자 자체 제외, 양식 모드 제외) 편집 가능할 때, **편집 도구 막대(`EditBar`)의 맨 앞**에 **`[표]`** 펼침 단추(`IconTable` + `"표"`, `aria-expanded`)와 구분선이 나타난다.
   - 커서가 표 밖(본문·글상자 자체·머리말/꼬리말·각주)으로 나가면 `[표]` 단추가 사라지고, 열려 있던 표 시트·칸 나누기 시트도 자동으로 닫힌다.
   - 참고: 커서가 표 밖에 있을 때 새 표를 넣는 `[표 넣기]`는 기존 `[+]` 넣기 시트와 빠른 막대 끝에 그대로 둔다.
3. **읽기(흐름) 보기에서**:
   - 흐름 보기에서는 표 구조 단추를 띄우지 않는다. 표 구조를 고치려면 상단 `[⋯]` 또는 보기 전환으로 쪽 화면에 들어와 편집한다.

### 표 구조 시트 (`HwpTableSheet`)

`[표]` 단추를 누르면 **`modal={false}`** 하단 시트가 열린다. 뒤의 문서 표가 가려지지 않고 그대로 만질 수 있다.

```
┌─────────────────────────────────────────┐
│               ───────                   │  ← 손잡이(끌어 높이 조절·내려 닫기)
│  표 구조                            [×] │
├─────────────────────────────────────────┤
│  2행 1열 · 4행 × 3열        [칸 선택]   │  ← 위치 요약 + 칸 선택 토글 버튼(48px)
│  (칸 선택 켬일 때만 아래 빠른 선택 줄 표시) │
│  [현재 칸] [행 전체] [열 전체] [표 전체] │
├─────────────────────────────────────────┤
│  행·열 넣기                             │
│  [위에 행] [아래에 행] [왼쪽 열] [오른쪽 열] │  ← ActionTiles (64px)
│                                         │
│  칸 합치기·나누기                       │
│  [칸 합치기]            [칸 나누기…]    │  ← ActionTiles (합치기는 2칸+ 선택 시 활성)
│  칸을 합치려면 [칸 선택]으로 두 칸 이상 골라 주세요. │  ← 단일 칸일 때만 표시
│                                         │
│  같은 크기로                            │
│  [열 너비 같게]         [행 높이 같게]  │  ← ActionTiles
│  표 전체에 적용됩니다 (블록 시: 선택한 칸에 적용됩니다) │
│                                         │
│  지우기                                 │
│  [행 지우기]                            │  ← ActionList (danger, 1행 남으면 비활성)
│  [열 지우기]                            │  ← ActionList (danger, 1열 남으면 비활성)
│  [표 지우기]                            │  ← ActionList (danger)
└─────────────────────────────────────────┘
```

- 모든 조작부는 `--m-hit`(48px) 이상, `ActionTiles`·`ActionList`·`Button`·`Stepper`·`SwitchRow` 등 `ds/` 부품만 사용한다.
- 색은 의미 토큰만 쓰고, 강조 띠(왼쪽 색 막대 등)를 두지 않는다.
- 실행 직후:
  - 행·열 넣기 / 지우기 / 같은 크기로 / 칸 합치기는 **즉시 적용**되고, 시트는 열린 채 유지해 연속 편집(예: 행 3개 연달아 넣기, 합친 뒤 너비 같게)을 바로 이어 갈 수 있게 한다.
  - 표 지우기를 누르면 표가 지워지고 커서가 본문으로 나가므로 표 시트가 자동으로 닫히며, 하단 `Toast`에 `"표를 지웠습니다."`와 **`[되돌리기]`** 단추(8초, 디자인 시스템 5.8·5.9)를 띄운다.
  - 실패하거나 엔진이 거절한 경우(예: 합친 칸이 블록 경계에 걸려 같은 크기 불가, 글이 같은 높이에 안 들어감, 중첩 표 제한 등)에는 문서를 바꾸지 않고 22개 언어 모바일 `Toast`로 이유를 알린다.

### 터치 칸 선택(셀 블록) 흐름

1. 사용자가 표 시트 머리에서 **`[칸 선택]`**을 누른다.
   - `mobile-table-structure.mjs`가 `cursor.enterCellSelectionMode()` + `advanceCellSelectionPhase()`를 호출해 현재 칸을 1칸 블록으로 잡는다.
   - 가상 키보드는 내리고(`blur`), 글자 길게 누르기 선택(`HwpPageSelection`)은 일시 정지한다.
2. **범위 넓히기 (세 가지 길)**:
   - **길 A — 모서리 손잡이 끌기**: `HwpCellSelection`이 선택한 블록의 좌상단·우하단에 48×48 누름 영역의 원형 손잡이를 띄운다. 손잡이를 끌어 다른 칸으로 옮기면 `hitTest`로 대상 칸의 `(row, col)`을 찾아 `setCellSelectionAnchor` / `setCellSelectionFocus`를 갱신한다. 화면 가장자리에 닿으면 `HwpPageSelection`과 같은 자동 스크롤을 돌린다.
   - **길 B — 끝 칸 탭**: 칸 선택 모드에서 같은 표의 다른 칸을 한 번 탭하면 시작 칸부터 탭한 칸까지 직사각형으로 선택된다(좁은 칸에서 끌기보다 정확함).
   - **길 C — 빠른 범위 단추**: 표 시트 안 `[현재 칸]` · `[행 전체]` · `[열 전체]` · `[표 전체]`를 눌러 한 번에 선택한다.
3. **표 시트를 닫은 뒤에도 선택 유지**:
   - 사용자가 표를 넓게 보려고 표 시트를 닫으면, 선택 범위 위(또는 아래)에 `ds/SelectionMenu`로 짧은 떠 있는 메뉴(`[합치기]`, `[나누기]`, `[표 도구]`, `[해제]`)를 띄운다.
4. **선택 해제와 뒤로 가기 쌓기(디자인 시스템 5.11)**:
   - 표 밖을 누르거나 `[선택 해제]`를 누르거나 Android/iOS 뒤로 가기를 누르면 선택이 풀린다.
   - 뒤로 가기 순서: **칸 나누기 시트 닫기 → 표 구조 시트 닫기 → 칸 선택 해제 → 편집 모드 끝내기 → 문서 나가기**.
   - `[완료]` 또는 편집 모드 나가기 시에는 `closeDialogs()`와 함께 칸 선택도 자동으로 해제한다.

### 칸 나누기 시트 (`HwpCellSplitSheet`)

표 시트(또는 떠 있는 셀 메뉴)에서 **`[칸 나누기…]`**를 누르면 `modal={true}`, `initialDetent="auto"` 시트가 열린다.

- **대상 안내**(여러 칸 선택 중일 때만): `선택한 2행 × 2열의 각 칸을 나눕니다.`
- **줄 수**: `Stepper` (1~256, 기본값 `1`, `−` / `1` / `+`)
- **칸 수**: `Stepper` (1~256, 기본값 `2`, `−` / `2` / `+`)
- **줄 높이를 같게 나누기**: `SwitchRow` (기본 꺼짐)
- **칸을 합친 뒤 나누기**: `SwitchRow` (기본 꺼짐. 단일 병합 칸 `rowSpan > 1 || colSpan > 1`일 때만 보이고 활성. 일반 1×1 칸이나 다중 칸 선택에서는 숨김)
- **아래 고정 줄(`StickyActions`)**: `[취소]`(`secondary`) · `[나누기]`(`primary`, 줄 수·칸 수가 모두 `1`이면 비활성).
- `[나누기]`를 누르면 칸 나누기 시트가 닫히고 즉시 나누기가 실행되며, 실행 취소 한 단계로 묶인다.

### 휴대폰(390px)과 태블릿(820px 이상) 차이

| 창 너비(`data-window`)          | 편집 막대(`EditBar`) 위치                                              | 표 구조 시트 배치                                                                       | 칸 나누기 시트                                 |
| ------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `compact` (< 600px, 예: 390px)  | 화면 하단(키보드 위), `[표]`가 스크롤 앞쪽에 표시                      | 하단 non-modal `Sheet` (전체 폭, `auto`/최대 50~85dvh)                                  | 하단 modal `Sheet` (전체 폭)                   |
| `medium` (600~839px, 예: 820px) | 화면 하단(키보드 위), `[표]` 표시                                      | 하단 가운데 non-modal `Sheet` (`max-width: 640px`, 기존 `m-system.css` 규칙 그대로)     | 하단 가운데 modal `Sheet` (`max-width: 640px`) |
| `expanded` / `large` (≥ 840px)  | 상단 바 아래(`edge="top"`, `showLabel: true`), `[표]` 글자와 함께 표시 | **확정**: 오른쪽 360px 도킹 패널(문서를 가리지 않고 나란히 배치, AI 패널과 번갈아 표시) | 가운데 modal `Sheet` (`max-width: 640px`)      |

- **외장 키보드(태블릿·폴드)**: 편집 모드에서 studio가 이미 `hancom-keys.mjs`의 단축키(`F5`, `M`, `S`, `W`, `H`, `Ctrl+Enter`, `Ctrl+Backspace`)를 처리한다. 키보드로 표 상태가 바뀌면 `ieum:mobile-table-state` 이벤트로 모바일 표 시트와 선택 표시가 즉시 맞춰진다.

---

## 4. 데이터와 PC 저장 동일성

### 파일 읽기·편집·저장 경로

- **읽기·저장 경로는 1판과 100% 같다.** `hwpKind.tsx`의 `startHwpDocument` → `HwpMobileEditor`(Canvas2D `rhwp-studio` iframe) → `MobileHwpEditorPort`(`exportHwp` / `exportHwpx` / `exportHwpVerify`) → Rust `src-tauri/src/hwp/`(원본 백업, OLE2/ZIP 검증, 저장 보정).
- **새 저장 형식이나 별도 변환이 없다.** 모든 표 구조 편집은 `rhwp-studio` 안에서 `ih.executeOperation({ kind: 'snapshot', ... })`으로 실행되어:
  1. `edit:undo` / `edit:redo` 한 단계로 기록되고,
  2. `document-dirty-changed`(`ieum:dirty-changed`)가 즉시 발사되어 `hwpKind.tsx`의 변경 수(`changes`)와 `studioEditedRef`가 올라가며,
  3. 저장 전 `beginSave()` / `settleDirty()` / `inputGate` 보호 규칙(결정 0193의 8~12번)을 그대로 따른다.
  4. 편집 중 읽기(흐름) 보기로 전환할 때는 기존 `leavePageEditor`가 studio에서 바이트를 내보내 흐름 화면을 다시 그리므로, 바뀐 표 구조가 흐름 보기에도 그대로 반영된다.

### PC와 같은 엔진 명령 사용

| 동작                                | 실행 경로 (`apps/hwp/studio-plugin/mobile-table-structure.mjs`)                                                                                                                                        | PC와의 일치                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| 위에/아래에 행, 왼쪽/오른쪽 열 넣기 | `dispatcher.dispatch('table:insert-row-above' \| 'table:insert-row-below' \| 'table:insert-col-left' \| 'table:insert-col-right')`                                                                     | **완전 동일** (`studio-merged-row-below`, `nestedTableCommand` 경유)                      |
| 단일 행/열 지우기                   | `dispatcher.dispatch('table:delete-row' \| 'table:delete-col')`                                                                                                                                        | **완전 동일** (1행·1열 남음 사전 차단 + `nestedTableCommand` 경유)                        |
| 다중 선택 행/열 지우기              | `nestedTableCommand('table:delete-row', services)`로 감싼 서비스에서 `ih.executeOperation` 단일 스냅샷으로 뒤 행/열부터 `deleteTableRow`/`deleteTableColumn` + 커서 보정                               | PC `input-handler.ts:5935` 셀 블록 행/열 삭제와 **같은 엔진 호출·순서**                   |
| 표 지우기                           | `dispatcher.dispatch('table:delete')`                                                                                                                                                                  | **완전 동일** (`studio-nested-table-command` 경유, 중첩 표는 안쪽 표만 삭제)              |
| 칸 합치기                           | `dispatcher.dispatch('table:cell-merge')`                                                                                                                                                              | **완전 동일** (`mergeTableCells` / `mergeTableCellsByPath`)                               |
| 칸 나누기                           | `nestedTableCommand('table:cell-split', services)`로 감싼 서비스에서 `ih.executeOperation({ kind: 'snapshot', operationType: 'splitTableCell' })` → `splitTableCellsInRange` 또는 `splitTableCellInto` | PC `table:cell-split` 대화상자 `onApply`와 **동일한 WASM 호출·인수·스냅샷**               |
| 열 너비/행 높이 같게                | `nestedTableCommand('table:cell-width-equal' \| 'table:cell-height-equal', services)` 위에서 `equalizeTableCells`와 같은 연산 호출(단, 거절 시 studio 토스트 대신 사유 코드를 반환)                    | PC `hancom-keys.mjs` `equalizeTableCells` + `table-sizes.mjs`와 **동일한 계산·엔진 호출** |

### PC와 같은 결과인지 확인하는 방법

1. **엔진 바이트·구조 대조 시험(자동화)**: 같은 견본 `.hwp`/`.hwpx`(일반 표, 병합 칸이 있는 표, 표 안의 표, 글상자 안의 표)에 대해 PC `dispatcher` 경로와 모바일 `mobile-table-structure.mjs` 경로로 각각 행·열 넣기/지우기·합치기·나누기·같은 크기를 실행한 뒤, `getTableDimensions`·`getCellInfo`·`getCellProperties`(너비·높이·span)·`exportHwpx()`(구역 XML의 `<hp:tbl>` 구조)가 일치하는지 자동 시험으로 검증한다.
2. **저장 검증(`exportHwpVerify`) 통과 확인**: 꽉 찬 쪽의 글자처럼 취급 표에 행을 넣은 뒤 `.hwp` 저장 검증이 통과하는지(패치 0042 회귀 방지) 확인한다.
3. **되돌리기 왕복 확인**: 각 표 구조 편집 직후 `edit:undo`를 실행하면 편집 전 행·열 수와 셀 배치가 정확히 복원되는지 확인한다.

---

## 5. 고칠 파일 목록

### 갈래 자리 안 (새 파일 + 갈래 소유 파일)

| 파일                                                                              | 역할                                                                                                                                                                          |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/hwp/studio-plugin/mobile-table-structure.mjs` _(새 파일)_                   | 표 상태 읽기(`readMobileTableState`), 셀 선택 제어(anchor/focus/범위/좌표 hitTest·사각형 계산), 표 구조 명령 실행(`mobileTableAction`), `ieum:mobile-table-state` 이벤트 발신 |
| `apps/mobile/src/renderer/editors/hwpTableModel.ts` _(새 파일)_                   | 표 상태·명령·결과 타입, 버튼 활성/비활성 순수 판정 함수, 셀 손잡이 좌표·자동 스크롤·메뉴 위치 계산                                                                            |
| `apps/mobile/src/renderer/editors/hwpTableIcons.tsx` _(새 파일)_                  | `ds/Icon` 기반 표 구조 선 아이콘 12종(행/열 넣기·지우기, 합치기, 나누기, 너비/높이 같게, 칸 선택, 표 지우기)                                                                  |
| `apps/mobile/src/renderer/editors/HwpTableSheet.tsx` _(새 파일)_                  | 표 구조 non-modal 시트(및 태블릿 840px+ 오른쪽 패널 본문 공용)                                                                                                                |
| `apps/mobile/src/renderer/editors/HwpCellSplitSheet.tsx` _(새 파일)_              | 칸 나누기 modal 시트(`Stepper` + `SwitchRow` + `StickyActions`)                                                                                                               |
| `apps/mobile/src/renderer/editors/HwpCellSelection.tsx` _(새 파일)_               | 표 위 셀 블록 시작/끝 48px 터치 손잡이, 끝 칸 탭 처리, 시트 닫힘 시 떠 있는 `SelectionMenu`                                                                                   |
| `apps/mobile/src/renderer/editors/HwpTableSheet.css` _(새 파일)_                  | 표 시트·칸 나누기 시트·셀 선택 손잡이 스타일(토큰만 사용, `ds-guard` 준수)                                                                                                    |
| `apps/mobile/src/renderer/i18n/hwpTable/*.ts` _(새 폴더, 22개 언어 + `index.ts`)_ | `zh.ts` 기준 22개 언어 문구 조각 파일(`hwpSelection.ts`와 같이 `strings.ts`를 건드리지 않고 독립 제공)                                                                        |
| `apps/mobile/tests/hwp-table-model.test.ts` _(새 파일)_                           | 표 상태 판정·활성/비활성·손잡이 좌표·다중 행/열 삭제 경계 단위 시험                                                                                                           |
| `apps/mobile/tests/hwp-table-ui.test.tsx` _(새 파일)_                             | 표 시트·칸 나누기 시트·셀 선택·뒤로 가기 쌓기·보기 모드 차단·토스트 통합 시험                                                                                                 |
| `apps/hwp/tests/mobile-table-structure.test.ts` _(새 파일)_                       | `mobile-table-structure.mjs`와 PC 명령 결과 일치, 중첩 표·병합 셀·거절 사유·실행 취소 단위 시험                                                                               |

### 공용 파일(나눠 쓰는 파일) — 고칠 줄과 까닭

README의 "나란히 하지 않는 것"에서 `hwpKind.tsx`·`HwpMobileEditor.tsx`는 **표(V4, 1단계)**와 **그림 배치(2단계)**가 나눠 쓴다. 지금 1단계에서는 겹치는 갈래가 없으며, 결정 0194의 4번에서 `hwpKind.tsx` 수정이 승인됐다.

| 공용 파일                                                      | 고칠 줄(현재 기준)                                                                                                                                                                                                           | 변경 내용과 까닭                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/mobile/src/renderer/editors/hwpKind.tsx`                 | 24~~56줄(import), 964~~970줄(상태), 1144~~1205줄(`quickActions`), 1283~~1295줄(`onDone`/`onExitEdit`), 1372~~1388줄(`<HwpMobileEditor>` props), 1403~~1437줄(시트 렌더)                                                      | 커서가 표 안에 있을 때 `quickActions` 맨 앞에 `[표]` 펼침 단추를 넣고, `HwpTableSheet`·`HwpCellSplitSheet`를 띄우며, 편집 종료·문서 잃음·읽기 화면 전환 시 표 시트와 셀 선택을 닫는다. (태블릿 840px+ 오른쪽 패널 채택 시 1366~1389줄 감싸는 flex 줄 추가)                                                                |
| `apps/mobile/src/renderer/editors/HwpMobileEditor.tsx`         | 29~~31줄(import), 84~~137줄(Handle·Props), 141~~147줄(이벤트 상수), 965~~1006·1064~~1108줄(iframe 이벤트 구독), 1300~~1356줄(imperative 메서드), 1376~1384줄(`<HwpCellSelection>` 렌더 및 `HwpPageSelection` `enabled` 조건) | `ieum:mobile-table-state` 수신, `readMobileTableState`·`mobileTableAction` 호출 다리, `<HwpCellSelection>` 배치, 셀 선택 중 글자 길게 누르기 선택 일시 정지                                                                                                                                                               |
| `apps/hwp/studio-plugin/agent-plugin.mjs` _(PC 공용 플러그인)_ | 32줄(import), 8983~~8995줄(명령 등록 및 모바일 전용 상태 알림 연결), 13219~~13224줄(`readMobileTableState`·`mobileTableAction` 메서드 노출)                                                                                  | `mobileTextSelection`과 정확히 같은 방식으로 `mobile-table-structure.mjs`를 `rhwp-studio`의 `services`에 잇는다. **PC 동작은 바꾸지 않는다**(모바일 호스트가 해당 메서드를 부를 때와 `host=ieum-mobile`일 때만 동작). 단, `apps/hwp/public/studio` 재빌드(`npm run studio -w @genoffice/hwp`)가 필요하다. _(질문 1 참고)_ |
| `apps/hwp/studio-plugin/hancom-keys.mjs` _(PC 공용)_           | 3655~3809줄(`equalizeTableCells`)                                                                                                                                                                                            | **확정**: `equalizeTableCells`에 선택 콜백 옵션 `{ onMessage }` 1개를 추가한다(기본값은 기존 `tellUser` 그대로라 PC 동작 0% 변경, 이를 시험으로 보인다). 모바일이 거절 사유 코드를 받아 22개 언어 토스트로 띄운다.                                                                                                        |

**고치지 않는 공용 파일**:

- `apps/mobile/src/renderer/shell/EditorShell.tsx`: `EditorQuickActionItem`이 이미 `showLabel`·`expanded`·`icon`을 지원하므로 고치지 않는다.
- `apps/mobile/src/renderer/editors/HwpPageSelection.tsx`: `enabled` 속성이 이미 있어 고치지 않는다.
- `apps/mobile/src/renderer/editors/hwpPluginReads.ts`: 읽기 메서드 이름을 `readMobileTableState`로 지으면 기존 정규식 `^((read|list)[A-Z]\w*|...)`에 자동 포함되므로 고치지 않는다.
- `apps/mobile/src/renderer/i18n/strings.ts`, 기본 사전, `styles/mobile-tokens.css`, `components/MobileIcons.tsx`, `vendor/rhwp-core`, `apps/hwp/scripts/rhwp-patches.mjs`: 모두 고치지 않는다.

---

## 6. 새 의존·권한·외부 전송·문서 형식 등록

| 항목                                               | 필요 여부 | 까닭                                                  |
| -------------------------------------------------- | --------- | ----------------------------------------------------- |
| 새 의존 (npm · Rust · Kotlin · Swift)              | **없음**  | 기존 `@rhwp/editor`, `rhwp-studio`, `ds/` 부품만 사용 |
| 새 권한 (Android · iOS · Tauri capabilities)       | **없음**  | 화면 편집 조작만 추가                                 |
| 기기 밖으로 나가는 데이터                          | **없음**  | 오프라인 로컬 WASM 엔진 안에서만 처리                 |
| 새 문서 형식 등록 (MIME · UTI · `MobileDocFormat`) | **없음**  | 기존 `.hwp`·`.hwpx` 형식 그대로                       |

---

## 7. 시험 계획

### 자동 시험으로 지키는 것

1. **`apps/hwp/tests/mobile-table-structure.test.ts`**:
   - 일반 표·병합 칸이 있는 표·표 안의 표(중첩 표)·글상자 안의 표에서 행/열 넣기·지우기·합치기·나누기·열 너비 같게·행 높이 같게가 PC 명령 경로와 **같은 엔진 결과(행·열 수, 셀 좌표·span·크기, 직렬화 XML)**를 내는지 확인.
   - 1행·1열만 남은 표에서 행/열 지우기 거절, 글상자 자체(`isTextBox && depth === 1`)·양식 모드에서 표 상태 `null` 반환 확인.
   - 합친 칸 경계 침범·글 높이 초과 등 `equalizeTableCells` 거절 시 사유 코드 반환과 문서 무변경 확인.
   - 모든 표 구조 편집이 실행 취소 1단계로 되돌아가는지 확인.
2. **`apps/mobile/tests/hwp-table-model.test.ts`**:
   - `inTable`·`inCellSelectionMode`·`hasMultiCellSelection`·`rowCount`·`colCount`·`isMergedCell` 조합별 버튼 활성/비활성 판정.
   - 셀 선택 손잡이 좌표 경계, 자동 스크롤 속도, 떠 있는 셀 메뉴 위치 계산.
3. **`apps/mobile/tests/hwp-table-ui.test.tsx`**:
   - 보기 모드에서는 `[표]` 단추·시트·셀 손잡이가 절대 나타나지 않음(결정 0193 회귀 방지).
   - 편집 모드에서 표 안 진입 시 `[표]` 단추 출현, 표 밖 이동·편집 종료(`[완료]`/뒤로)·읽기 화면 전환·문서 잃음 시 시트와 셀 선택 자동 해제.
   - 뒤로 가기 쌓기 순서: 칸 나누기 시트 → 표 시트 → 셀 선택 해제 → 편집 종료.
   - 칸 나누기 시트에서 줄 1·칸 1일 때 `[나누기]` 비활성, 일반 칸에서 "칸을 합친 뒤 나누기" 숨김, 병합 칸에서 표시.
   - 표 지우기 후 8초 되돌리기 토스트 표시 및 `[되돌리기]` 동작.
   - `inputGate`가 닫힌 동안(저장·보기 전환 중) `mobileTableAction` 거절, `readMobileTableState` 허용 확인.
4. **기존 공용 가드 시험 통과**:
   - `ds-guard.test.ts`(토큰·아이콘 크기·z-index·그림자·고른 상태), `check:theme-colors`, `check:english-comments`, `check:lang-count`, 22개 언어 키 일치 시험.

### 실기기에서만 볼 수 있는 것

- Android WebView · iOS WKWebView에서 표 안의 좁은 칸(예: 5열 이상 공문서 양식)을 핀치 확대하지 않은 상태와 확대한 상태에서 **셀 선택 손잡이 끌기와 끝 칸 탭의 정확도** 및 **스크롤과 손잡이 끌기 간 충돌 여부**.
- `[칸 선택]`을 켤 때 가상 키보드가 매끄럽게 내려가고 시트 높이가 튀지 않는지(`--m-kb` 전환).
- 표 구조 편집 후 저장한 `.hwp`·`.hwpx` 파일을 PC 이음오피스 및 외부 한글 프로그램에서 열어 쪽 수·칸 크기·병합이 같은지 확인.
- 200% OS 글자 크기 설정에서 표 시트 타일과 `Stepper` 줄이 깨지지 않고 줄 바꿈되는지 확인.

---

## 8. 주인 결정 (2026-12-02, 4건 모두 권장안 채택)

1. **PC 공용 파일(`agent-plugin.mjs`·`hancom-keys.mjs`) 최소 연결 — 채택(권장안)**
   - `agent-plugin.mjs`에 `mobileTextSelection`과 같은 자리의 최소 연결과 `hancom-keys.mjs` `equalizeTableCells`에 선택 콜백 인자 1개를 둔다. PC 기본 동작은 그대로 유지하고 이를 자동 시험으로 보인다. `apps/hwp/studio-plugin` 변경 후 `npm run studio -w @genoffice/hwp`로 studio를 재빌드한다.

2. **태블릿(840px 이상)에서 표 구조 시트의 자리 — 채택(권장안)**
   - 840px 이상(`expanded`·`large`)에서는 **오른쪽 360px 도킹 패널**로 열어 표를 가리지 않고 편집한다(AI 패널이 열리면 표 패널을 닫고 번갈아 표시). 820px 등 `medium`(600~839px)에서는 기존 규칙대로 가운데 하단 시트(`max-width: 640px`)를 쓴다.

3. **표 지우기 동작 방식 — 채택(권장안)**
   - 확인 창 없이 **즉시 지우고 8초 `[되돌리기]` 알림(토스트)**을 띄운다.

4. **표 넣기(`table:create`) 대화상자 교체 여부 — 채택(권장안)**
   - 이번 V4 구현에서는 빼고 별도 작은 보강으로 분리한다.

---

## 9. 일의 크기

- **에이전트 작업 공간 × 시간**: 작업 공간 1개(`feat/mobile-v2-hwp-table`), 구현 + 단위/통합 시험 + 22개 언어 문구 + studio 재빌드까지 약 **1.5~2일**.
  - 플러그인(`mobile-table-structure.mjs` + `agent-plugin.mjs` 연결 + PC 대조 시험): 0.5일
  - 모바일 UI(`HwpTableSheet`, `HwpCellSplitSheet`, `HwpCellSelection`, 아이콘, CSS, `hwpKind`/`HwpMobileEditor` 연결): 0.7일
  - 22개 언어 문구, 통합 시험(`ds-guard` 포함), studio 재빌드 및 검증: 0.5일
- **병목**:
  1. `apps/hwp/studio-plugin/` 수정 뒤 `npm run studio -w @genoffice/hwp` 재빌드(작업 사본에서는 `docs/engineering-notes.md`의 캐시 경로 주의).
  2. 실기기(Android·iOS)에서 좁은 표 칸의 터치 손잡이 끌기·끝 칸 탭 감도와 스크롤 간섭 확인.
  3. 2단계 그림 배치 갈래가 들어오기 전에 `hwpKind.tsx`·`HwpMobileEditor.tsx` 변경을 먼저 정리해 병합해야 충돌이 없다.
