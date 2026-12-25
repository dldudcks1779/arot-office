# V5. 모바일 엑셀 칸 메뉴 교체와 조건부 서식

상태: **설계 확정 · 구현 진행 (2026-12-02)**
가지: `feat/mobile-v2-sheets` · 기준: `main`(2판 바탕 + PR #734 포함) · 자리: 1판 T1 자리(`editors/sheets/**`, `i18n/sheets/**`, `components/icons/sheets.tsx`)
참고: [모바일 2판 계획](README.md), [모바일 기능 범위](../mobile-scope.md), [모바일 디자인 시스템](../mobile-design-system.md), [DSN](../mobile-v1/DSN.md), [T1 계획](../mobile-v1/T1.md), 결정 [0183](../../tracking/decisions/0183-mobile-v1-sheets-editor.md)·[0193](../../tracking/decisions/0193-mobile-v2-base-floating-row-and-test-app.md)·[0194](../../tracking/decisions/0194-mobile-v2-track-owner-decisions.md), 병합된 PR #734(`fix/mobile-excel-typed-numbers`).

---

## 1. 목적과 범위

### 목적

1. **칸 길게 누르기·우클릭 메뉴를 우리 디자인 시스템(`ds/`) 시트로 교체한다.**
   1판에서는 편집 모드에서 칸을 길게 누르면 Univer 기본 메뉴가 떴다. 이 메뉴는 우리 색·글자·48px 터치 규칙과 어긋나고, 항목을 누르면 Univer가 숨은 칸 입력에 초점을 주어 가상 키보드가 불필요하게 올라올 수 있으며([T1.md](../mobile-v1/T1.md) 5절), 모바일에 없는 범위 보호 편집 항목 등이 섞여 있었다. 이를 우리 공용 `Sheet`와 `ds/` 부품으로 바꾸어 머리글 메뉴(`HeaderMenuSheet`)·도구 시트(`ToolbarSheets`)와 모양과 동작을 맞춘다.
2. **조건부 서식을 모바일에서 보고 고치고 지울 수 있게 한다.**
   1판에서는 파일에 들어 있던 조건부 서식을 보기만 할 수 있었다. 2판 V5에서 규칙 목록 확인, 새 규칙 추가, 기존 규칙 수정, 우선순위 이동, 규칙 삭제·범위/시트 지우기를 지원한다. **저장 결과는 PC와 같다.**

### 한다

- Univer 기본 컨텍스트 메뉴 비활성화(`contextMenu: false`) 및 우리 칸 메뉴 시트(`CellMenuSheet`) 도입
- 칸 영역 길게 누르기(500ms, 이동 ≤ 10px, 두 손가락 확대·손잡이 끌기 제외)와 태블릿/마우스 우클릭(`contextmenu`)으로 칸 메뉴 열기(기존 다중 선택 유지·선택 밖 누름은 해당 칸/병합 범위 선택)
- 칸 메뉴 핵심 동작: 잘라내기·복사·붙여넣기, 선택하여 붙여넣기(값·수식·서식·열 너비·테두리 제외), 지우기(내용·서식·모두), 삽입·삭제(행·열 및 셀 밀기), 셀 서식 열기, 조건부 서식 열기, 선택한 셀 기준 필터(값·채우기 색·글꼴 색·필터 지우기)
- 조건부 서식 관리 시트: 선택 범위/현재 시트 기준 규칙 목록, 규칙 미리보기 견본, 우선순위 위·아래 이동, 개별 삭제, 범위/시트 전체 규칙 지우기
- 조건부 서식 규칙 만들기·고치기: OOXML로 PC와 똑같이 저장되는 4개 유형 전체
  - 셀 강조(숫자 8종·텍스트 10종·중복/고유·상위/하위 N개·N%·평균 4종·사용자 지정 수식, 빠른 서식 프리셋 및 채우기·글자색·굵게·기울임·밑줄·취소선)
  - 데이터 막대(최소/최대 기준·색·값 표시)
  - 색조(2색조/3색조 프리셋·단계별 기준·색)
  - 아이콘 집합(OOXML 저장 가능 17종, 정순/역순, 값 표시, 기준치)
  - 공통: 적용 범위(A1 표기), `참이면 중지(stopIfTrue)`
- PC `App.tsx`의 조건부 서식 저장 가능 규칙 게이트(`CF_RULE_COMMAND_PATTERN` → `iconSetSaveable`, `cfRuleUnsaveableReason`)를 모바일 `journal/editJournal.ts`에 동일하게 적용
- PR #734(`fix/mobile-excel-typed-numbers`)의 편집 막기(`editHold` + 유효성 검사 대기 `busy()`), 시트 보호(`protectionGuard`), 유효성 검사 중단(`validationStop`), 되돌리기 복원(`undoRestore`)과 완전 연동
- 도구 시트 하단 안내 문구(`sheetsToolbarViewOnly`, 22개 언어)에서 "조건부 서식" 제외("차트·피벗 표는 보기만 됩니다…")
- 신규 화면 문구 22개 언어(`LANGS` 전체, `tr` 포함) 및 선 아이콘 추가

### 하지 않는다

- 차트·피벗 표·도형·그림·스파크라인 보기/편집(2판 2단계, 결정 0194)
- OOXML 기본 스키마가 담지 못하는 조건부 서식 규칙 편집: 날짜 조건(`timePeriod`), 평균과 같음/다름, x14 전용 아이콘 집합(`3Triangles`·`3Stars`·`5Boxes` 등), 개별 아이콘 섞기, 음수 막대 색(PC도 차단함)
- 기존 파일의 x14 확장 조건부 서식 블록 부분 수정(PC `xlsx-cf.ts`와 같이 손대지 않은 블록은 그대로 보존하고, 통째 삭제는 허용하되 부분 수정은 저장 게이트에서 차단)
- 스레드 댓글(새 메모·회신·해결), 이름 정의, 하이퍼링크, 함수 삽입, 드롭다운 목록에서 선택 대화 상자(모바일 전용 화면 없음)
- 칸 메뉴에 AI 항목 추가(디자인 시스템 6절 D1: AI는 선택 메뉴에 끼우지 않고 [AI] 단추로만 진입)
- 문서 엔진(`apps/sheets/native/xlsx-engine`, `packages/xlsx-gateway`), PC 앱 코드(`apps/sheets/**`), 공용 셸·`ds/` 수정

---

## 2. PC 기능과의 대응표

### 2.1 칸 오른쪽 클릭 메뉴(PC) ↔ 모바일 칸 메뉴

PC는 Univer 기본 `MAIN_AREA` 메뉴 위에 `apps/sheets/src/renderer/cell-context-menu.ts` 항목을 합쳐 보여 준다. 모바일 대응은 다음과 같다.

| PC 칸 메뉴 항목                                               | 모바일 V5                | 실행 경로(PC와 동일)                                                                                                                            | 넣거나 뺀 까닭                                                                                  |
| ------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 잘라내기 / 복사 / 붙여넣기                                    | **넣음** (맨 위 3타일)   | `univer.command.cut` / `copy` / `paste`                                                                                                         | 가장 자주 쓰는 핵심 동작. 48px 이상 3등분 타일로 배치                                           |
| 선택하여 붙여넣기(값만·수식만·서식만·열 너비만·테두리만 제외) | **넣음** (하위 화면)     | `sheet.command.paste-value` / `paste-formula` / `paste-format` / `paste-col-width` / `paste-besides-border`                                     | PC `ribbon-actions.ts`와 같은 명령. 연산/전치 대화 상자는 2단계로 남김                          |
| 지우기(내용·서식·모두)                                        | **넣음** (하위 화면)     | `sheet.command.clear-selection-content` / `format` / `all`                                                                                      | PC 리본·Univer 메뉴와 같은 명령                                                                 |
| 삽입(위에 행·왼쪽에 열·셀 오른쪽/아래로 밀기)                 | **넣음** (하위 화면, Q4) | `insert-row-here`, `insert-col-here`, `sheet.command.insert-range-move-right/down-confirm`                                                      | 행·열은 기존 리본 명령, 셀 밀기는 Univer 명령(`editJournal` `RANGE_SHIFT_COMMAND_PATTERN` 지원) |
| 삭제(행·열·셀 왼쪽/위로 밀기)                                 | **넣음** (하위 화면, Q4) | `delete-row-here`, `delete-col-here`, `sheet.command.delete-range-move-left/up-confirm`                                                         | 위와 같음                                                                                       |
| 셀 서식…                                                      | **넣음** (바로가기)      | 기존 `[셀 서식]` 도구 시트(`ToolbarPanel = 'format'`) 열기                                                                                      | 별도 대화 상자 대신 모바일 서식 시트로 연결                                                     |
| 조건부 서식(PC는 리본)                                        | **넣음** (바로가기)      | 새 조건부 서식 시트(`ToolbarPanel = 'conditionalFormat'`) 열기                                                                                  | 범위 선택 직후 길게 눌러 바로 조건부 서식을 거는 모바일 단축 동선                               |
| 필터(선택한 셀 값·채우기 색·글꼴 색·필터 지우기)              | **넣음** (하위 화면)     | PC `cell-context-menu.ts`의 필터 로직(`SmartToggleSheetsFilterCommand` + `SetSheetsFilterCriteriaCommand` / `ClearSheetsFilterCriteriaCommand`) | 스트리밍 중이면 기존 `FullLoadSheet`로 전체 불러오기 제안 후 실행                               |
| 표시 형식 ▸                                                   | **뺌**                   | —                                                                                                                                               | `셀 서식` 바로가기 안에 이미 1회 탭으로 있어 중복 최소화                                        |
| 틀 고정                                                       | **뺌**                   | —                                                                                                                                               | 상단 [⋯] → `보기`(`ViewMenuSheet`)에 이미 있음                                                  |
| AI에게 묻기                                                   | **뺌**                   | —                                                                                                                                               | 디자인 시스템 6절 D1 규칙: AI를 선택 메뉴에 끼우지 않음                                         |
| 그림/도형 붙여넣기                                            | **뺌**                   | —                                                                                                                                               | 2판 1단계에서 그림·도형 편집 미지원(결정 0194)                                                  |
| 새 메모·회신·삭제·해결(스레드 댓글)                           | **뺌**                   | —                                                                                                                                               | 모바일에 스레드 댓글 화면 없음(`README-slots.md`)                                               |
| 드롭다운 목록에서 선택…                                       | **뺌**                   | —                                                                                                                                               | 터치에서 Univer 드롭다운 팝업이 작음. 유효성 목록은 칸 화살표로 동작                            |
| 이름 정의 / 링크 / 함수 삽입                                  | **뺌**                   | —                                                                                                                                               | 모바일 전용 편집 화면이 아직 없음                                                               |
| 범위 보호 추가·편집·보기                                      | **뺌**                   | —                                                                                                                                               | 시트 보호는 읽기·차단만 지원(PR #734), 보호 편집 화면 없음                                      |

### 2.2 조건부 서식(PC) ↔ 모바일 조건부 서식

PC는 리본의 `조건부 서식`(`cf-open`)이 Univer 데스크톱 사이드바(`sheet.operation.open.conditional.formatting.panel`)를 연다. 모바일에서는 `UniverSheetsConditionalFormattingMobileUIPlugin`이 렌더링만 맡고 편집 UI를 제공하지 않으므로, 우리 `ds/` 시트로 규칙 관리·편집 화면을 만들고 Univer CF 명령 6종을 직접 호출한다.

| PC 조건부 서식 기능                                                   | 모바일 V5               | 실행 명령(PC와 동일)                                                              | 넣거나 뺀 까닭                                                                         |
| --------------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 규칙 목록(선택 영역 / 현재 시트 필터)                                 | **넣음**                | `worksheet.getConditionalFormattingRules()` 읽기                                  | 규칙을 보고 고치는 기본 진입점                                                         |
| 새 규칙 추가 / 기존 규칙 수정                                         | **넣음**                | `sheet.command.add-conditional-rule` / `set-conditional-rule`                     | 편집 기록(`CF_MUTATIONS`)·실행 취소·저장이 PC와 완전히 동일                            |
| 규칙 우선순위 변경(순서 이동)                                         | **넣음** (위/아래 단추) | `sheet.command.move-conditional-rule`                                             | 터치 끌기 대신 48px ↑/↓ 단추로 오조작 방지 + 접근성 확보                               |
| 개별 규칙 삭제                                                        | **넣음**                | `sheet.command.delete-conditional-rule`                                           | 규칙 목록 항목의 삭제 단추(바로 실행 + 실행 취소 가능)                                 |
| 선택 영역 / 시트 전체 규칙 지우기                                     | **넣음**                | `sheet.command.clear-range-conditional-rule` / `clear-worksheet-conditional-rule` | 시트 전체 지우기는 확인 창(`ConfirmDialog`) 후 실행                                    |
| 셀 강조(숫자 8·텍스트 10·중복/고유·상위/하위·평균 4·수식)             | **넣음**                | 위 `add/set-conditional-rule`                                                     | `xlsx-cf.ts`가 저장 가능한 모든 강조 규칙                                              |
| 데이터 막대 / 색조(2·3색)                                             | **넣음**                | 위 `add/set-conditional-rule`                                                     | OOXML 기본 스키마 범위(단색 막대, 2·3색조) 전체 지원                                   |
| 아이콘 집합(OOXML 17종, 정순/역순, 값 숨김, 기준치)                   | **넣음** (Q3)           | 위 `add/set-conditional-rule`                                                     | `xlsx-cf.ts` `OOXML_ICON_SETS` 17종만 노출해 저장 실패 원천 차단                       |
| 날짜 조건(`timePeriod`), 평균 같음/다름, x14 아이콘 집합, 혼합 아이콘 | **뺌**                  | —                                                                                 | `xlsx-cf.ts`에서 저장 불가라 PC도 `CF_RULE_COMMAND_PATTERN` 게이트로 차단함            |
| AI 조건부 서식(`add_conditional_format`, `clear_conditional_formats`) | **넣음 (Q2 확정)**      | `op-executor.ts` 경로 재사용                                                      | V5에서 함께 열기(`ai/phoneLimits.ts` 제한 해제 + `ai/protectedPlan.ts` 보호 판정 연동) |

---

## 3. 화면 흐름

### 3.1 칸 메뉴(`CellMenuSheet`) 흐름

1. **진입**
   - **편집 모드(터치)**: 격자의 칸 영역(`viewMain`, `viewMainLeft`, `viewMainTop`, `viewLeftTop`)을 500ms 이상 이동 ≤ 10px로 길게 누른다. 두 손가락 확대 중, 모서리 손잡이 끌기 중, 칸 텍스트 편집기 열림(`cellEditing === true`) 중에는 열지 않는다.
   - **편집 모드(태블릿 마우스/트랙패드)**: 칸 영역에서 오른쪽 클릭(`contextmenu`) → 기본 메뉴를 막고 `CellMenuSheet`를 연다(머리글 영역 우클릭은 기존 `HeaderMenuSheet`).
   - **보기 모드 (Q1 확정)**: 길게 누르기·우클릭 시 **[복사]** 한 줄짜리 읽기 전용 메뉴만 표시한다(`viewModeGuard`가 편집 명령을 막음).
   - **선택 규칙**: 누른 칸이 이미 현재 선택 범위 안에 있으면 그 다중 선택을 그대로 유지한다. 선택 밖의 칸을 누르면 해당 칸(병합된 칸이면 병합 전체 범위)으로 선택을 옮긴 뒤 메뉴를 연다.
2. **메인 화면(`CellMenuSheet`, `modal={true}`)**
   - **제목**: 선택 범위 A1 표기(예: `B4`, `B4:D10`). 닫기(`×`) 단추.
   - **빠른 동작 3타일(가로 1줄)**: `[잘라내기]` · `[복사]` · `[붙여넣기]`. 각각 높이 56px(≥ 48px), 아이콘(`size="m"`) + 글자.
   - **동작 목록(`ActionList`, 모든 줄 아이콘 + 48px 이상)**:
     - `선택하여 붙여넣기` → 오른쪽 화살표(▸), 같은 시트 안 하위 화면으로 전환
     - `지우기` → 하위 화면(`내용 지우기`, `서식 지우기`, `모두 지우기`(위험))
     - `삽입 · 삭제` → 하위 화면(위에 행 넣기, 왼쪽에 열 넣기, 셀 오른쪽/아래로 밀기, 행 지우기, 열 지우기, 셀 왼쪽/위로 밀기)
     - 구분선
     - `셀 서식` → 칸 메뉴를 닫고 `[셀 서식]` 시트 열기
     - `조건부 서식` → 칸 메뉴를 닫고 조건부 서식 관리 시트 열기
     - `필터` → 하위 화면(선택한 셀 값으로 필터링, 채우기 색으로 필터링, 글꼴 색으로 필터링, 필터 지우기)
3. **실행 후 동작**
   - 항목을 누르면 시트를 닫고 Univer 명령을 실행한다.
   - Univer의 `layoutService.focus()`를 부르지 않고 `keyboardHold.ts` 규칙을 지키므로 **가상 키보드가 올라오지 않는다.**
   - 실행이 저장 중·유효성 검사 대기 중(`busy()`)이나 시트 보호(`protectionGuard`)에 막히면 명령이 취소되고 기존 토스트로 까닭을 알린다.

### 3.2 조건부 서식(`ConditionalFormatSheet`) 흐름

1. **진입 (2곳)**
   - 아래 편집 도구 막대 `[셀 서식]` 시트 안 `조건부 서식` 줄(`ListRow`, 현재 선택 영역에 걸린 규칙 수 배지 표시, 예: `규칙 2개`)
   - 칸 메뉴(`CellMenuSheet`)의 `조건부 서식` 줄
2. **규칙 목록 화면(`modal={false}`, 뒤 격자가 보임)**
   - **제목**: `조건부 서식`
   - **보기 범위 선택(`ChoiceGroup`, `layout="row"`)**: `[선택 영역 (B4:D10)]` / `[현재 시트]`
   - **규칙 카드 목록** (우선순위 순, 위가 높은 우선순위):
     - 왼쪽: **서식 미리보기 견본** (강조 규칙은 `가나` 글자 + 채우기/글자색/굵게·기울임·밑줄·취소선, 데이터 막대는 막대 그래픽, 색조는 그라데이션 띠, 아이콘 집합은 대표 아이콘 3~5개)
     - 가운데: **규칙 요약 2줄** (예: 첫 줄 `셀 값이 100보다 큼`, 둘째 줄 `적용 범위 B2:B20 · 참이면 중지`)
     - 오른쪽/아래 조작 줄(각 48×48px): `[↑]`(우선순위 올리기), `[↓]`(내리기), `[삭제]`(위험 톤)
     - 카드 본문을 누르면 **규칙 편집 화면**으로 이동
     - x14 확장 연동 규칙에는 보조 문구(`확장 규칙 · 삭제만 가능`)를 표시해 수정 시 저장 불가 혼란을 줄인다.
   - **규칙이 없을 때**: 공용 `EmptyState`(아이콘 xl + `적용된 조건부 서식이 없습니다` + `[+ 새 규칙]`)
   - **아래 고정 동작 줄(`StickyActions`)**: `[규칙 지우기]`(보조, 규칙 있을 때 활성) · `[+ 새 규칙]`(주 동작 `primary`)
3. **규칙 만들기 / 고치기 화면(같은 시트 안 뒤로 가기 `‹ 조건부 서식`)**
   - **적용 범위 입력**: A1 표기 텍스트 입력(기본값: 현재 선택 범위, 예 `B2:B20`). 잘못된 주소면 입력 아래 오류 문구 표시하고 `[적용]` 비활성.
   - **규칙 유형(`ChoiceGroup`, 4칸 2×2)**: `[셀 강조]` · `[데이터 막대]` · `[색조]` · `[아이콘 집합]` (기존 규칙 편집 시에도 유형 전환 가능)
   - **유형별 설정**:
     - **셀 강조**:
       - 조건 종류 선택(목록/칩): `숫자` · `텍스트` · `중복/고유` · `상위/하위` · `평균` · `수식`
       - 세부 연산자 선택 + 값 입력란 1~2개(예: `보다 큼`, 값 `100` / `사이`, 최솟값·최댓값 / `포함`, 텍스트 / `수식`, `=B2>100`)
       - 강조 서식: 빠른 프리셋 5종(`빨강 강조`, `노랑 강조`, `녹색 강조`, `연한 빨강 채우기`, `빨강 글자`) + 직접 설정(채우기 색 `Swatch`, 글자 색 `Swatch`, `B`/`I`/`U`/`S` 토글) + 실시간 미리보기 상자(`가나 123`)
     - **데이터 막대**:
       - 막대 색 견본(`Swatch`) + `값 표시` 스위치(`SwitchRow`) + 최솟값/최댓값 기준(`자동(최솟값/최댓값)`·`숫자`·`백분율`·`백분위수`·`수식`)
     - **색조**:
       - `2색조` / `3색조` 전환 + 대표 프리셋 6종(녹-노-빨, 빨-노-녹, 녹-흰-빨, 빨-흰-녹, 파-흰-빨, 흰-녹) + 각 단계(최소·중간·최대) 기준 및 색 견본
     - **아이콘 집합**:
       - OOXML 저장 가능 17종 선택 목록(각 세트 아이콘 미리보기 표시) + `아이콘 순서 반전` 스위치 + `값 표시` 스위치 + 구간별 기준(`>=` / `>`, 형식, 값)
   - **공통 옵션**: `참이면 중지` 스위치(`SwitchRow`)
   - **아래 고정 동작 줄(`StickyActions`)**: `[취소]` · `[적용]`(주 동작). 적용을 누르면 저장 가능 여부(`cfRuleUnsaveableReason` / `iconSetSaveable`)를 검증한 뒤 `AddCfCommand` 또는 `SetCfCommand`를 실행하고 목록 화면으로 돌아간다.
4. **규칙 지우기 흐름**
   - 목록의 `[규칙 지우기]` → 선택 시트(`ActionList`):
     - `선택 영역의 규칙 지우기` → 바로 실행(`ClearRangeCfCommand`) + 실행 취소 가능
     - `이 시트의 모든 규칙 지우기` → 확인 창(`ConfirmDialog`: "이 시트의 조건부 서식 N개를 모두 지울까요?" / `[지우기]`) 후 실행(`ClearWorksheetCfCommand`)

### 3.3 휴대폰(390px)과 태블릿(820px 이상) 차이

| 화면 크기(`data-window`)        | 칸 메뉴(`CellMenuSheet`)                                               | 조건부 서식(`ConditionalFormatSheet`)                                                                           | 진입 방식                                      |
| ------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `compact` (< 600px, 예: 390px)  | 화면 아래 전체 폭 `modal` 시트(`initialDetent="auto"`, 최대 높이 제한) | 아래 편집 도구 막대 위 전체 폭 `modal={false}` 시트(`medium`/`large` 두 멈춤). 뒤 격자 스크롤·색 변화 확인 가능 | 길게 누르기(500ms) / `[셀 서식]` 시트          |
| `medium` (600–839px, 예: 820px) | 하단 가운데 최대 640px `modal` 시트(`m-system.css` 공용 규칙)          | 하단 가운데 최대 640px `modal={false}` 시트. 양옆과 위쪽 격자 확인 가능                                         | 길게 누르기 / 우클릭 / `[셀 서식]` 시트        |
| `expanded`·`large` (≥ 840px)    | 위와 동일(가운데 최대 640px 시트)                                      | 공용 `Sheet`(하단 가운데 최대 640px, `modal={false}`) 그대로 사용 (Q5 확정)                                     | 길게 누르기 / 마우스 우클릭 / `[셀 서식]` 시트 |

---

## 4. 데이터, 저장 동일성 및 PR #734 연동

### 4.1 읽기·편집·저장의 PC 동일성

- **읽기**: 이미 `univer-sync.ts`의 `applyConditionalRules`가 `.xlsx`에서 읽어 온 조건부 서식을 Univer 모델에 올리고, `UniverSheetsConditionalFormattingMobileUIPlugin`과 PC 보정 모듈 3종(`cf-duplicate-key`, `cf-empty-fast-path`, `cf-formula-fold`)이 화면에 그린다.
- **편집과 실행 취소**: 우리 조건부 서식 UI는 Univer CF 명령 6종(`AddCfCommand`, `SetCfCommand`, `DeleteCfCommand`, `MoveCfCommand`, `ClearRangeCfCommand`, `ClearWorksheetCfCommand`)만 실행한다. Univer 실행 취소 스택이 그대로 쌓이므로 상단 바 `[↶]`/`[↷]`가 PC와 동일하게 동작한다.
- **편집 기록과 게이트**:
  - `journal/editJournal.ts`에는 이미 `CF_MUTATIONS → recordCfChange(state.editJournal, subUnitId)`가 연결돼 있다(346행).
  - 1판에서 빠져 있던 PC `App.tsx`의 `CF_RULE_COMMAND_PATTERN` 게이트(3526–3547행)를 `journal/editJournal.ts`의 `installEditGate`에 그대로 추가한다(`@genoffice/xlsx-gateway/gateway/xlsx-cf`의 `iconSetSaveable`, `cfRuleUnsaveableReason` 직접 호출).
  - 인덱싱 완료 전 규칙 편집 방지: 시트 보호 가드가 `effectiveSheetProtection === null`일 때 이미 차단(`appProtectionNeedsIndexed`)하며, 추가로 `state.decorationsPendingSheets.has(sheetId)`인 경우에도 규칙이 덮어써지지 않게 차단한다.
- **저장**: `save/documentSlot.ts` → PC `handleSave` → `collectCfStates(runtime, state)` → `writeWorkbookTo` → `saveWorkbookViaSidecar` → `packages/xlsx-gateway/src/gateway/xlsx-cf.ts` (`applyCfRules` + `buildDxfXml`). PC와 **완전히 같은 코드 경로와 같은 Rust 엔진**을 거치므로 생성되는 `<conditionalFormatting>`·`<cfRule>`·`<dxf>` XML과 우선순위가 PC와 같다.
- **동일성 확인 방법**: 같은 견본 `.xlsx`에 PC 편집기(또는 PC `applyAiConditionalFormat` / Univer CF 명령)와 모바일 V5가 같은 규칙을 추가·수정·순서 변경·삭제한 뒤 저장해, 두 결과 파일의 `xl/worksheets/sheet*.xml`의 `<conditionalFormatting>` 블록과 `xl/styles.xml`의 `<dxfs>` 항목이 구조·속성·우선순위까지 같은지, 그리고 양쪽 엔진이 오류 없이 다시 여는지 자동 시험으로 대조한다.

### 4.2 PR #734(`fix/mobile-excel-typed-numbers`)와의 맞물림

PR #734가 도입하는 안전장치들과 V5는 다음 지점에서 정확히 맞물린다(`origin/fix/mobile-excel-typed-numbers` 코드 대조 완료).

| PR #734 장치                                                | 파일(PR #734)                                                     | V5 연동 설계                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 저장 중 + 유효성 대기 편집 막기(`busy()`, `refuseBusy()`)   | `grid/editHold.ts`, `grid/mobileGrid.ts`, `grid/viewModeGuard.ts` | ① `viewModeGuard`가 `held: busy`로 `journalListensTo` 전체(CF·붙여넣기·지우기·삽입/삭제·필터 모두 포함)를 명령 단계에서 차단. ② `CellMenuSheet`와 `ConditionalFormatSheet`도 편집 동작 실행 전에 `grid.isBusy()`(또는 `edits.held()`)를 확인하고 `refuseBusy()`와 같은 안내를 띄워, 저장/유효성 대기 중 시트가 조용히 닫히며 아무 일도 안 일어나는 혼란을 방지.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 시트 보호 판정(`installProtectionGuard`)                    | `grid/protectionGuard.ts` (+ PC `sheet-protection.ts`)            | ① `CutCommand.id` 별칭(`sheet.command.cut`)과 `ISheetClipboardService.onBeforePaste` 훅이 이미 있어 칸 메뉴의 잘라내기·붙여넣기·선택하여 붙여넣기 전체가 자동 보호됨. ② PC `sheet-protection.ts`의 `formatCells` 목록에 CF 명령 5종(`add`/`set`/`delete`/`clear-range`/`clear-worksheet`)은 있지만 **`sheet.command.move-conditional-rule`(`MoveCfCommand.id`)이 빠져 있음** → 모바일 `protectionGuard.ts`의 `COMMAND_ALIASES`에 `['sheet.command.move-conditional-rule', 'sheet.command.set-conditional-rule']`를 추가해 PC 파일을 고치지 않고 보호 시트의 규칙 순서 변경까지 차단. ③ 셀 밀기 비확인 명령(`insert-range-move-*`, `delete-range-move-*`)을 쓸 경우 `-confirm` 별칭도 `COMMAND_ALIASES`에 함께 등록. ④ 보호 시트에서는 칸 메뉴의 `복사`만 통과하고 나머지 편집 항목은 보호 안내 토스트로 차단. |
| 유효성 검사 중단·복원(`validationStop`, `undoRestore`)      | `grid/validationStop.ts`, `journal/undoRestore.ts`                | 칸 메뉴에서 붙여넣기·내용 지우기 실행 시 `validationStop`이 Stop 규칙 위반 값을 되돌리고, 유효성 응답 대기 중(`validation.waiting()`)에는 칸 메뉴·조건부 서식 편집 모두 `busy()`로 막혀 값과 복원 사이에 끼어들지 못함.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| AI 계획 보호·유효성 검사(`protectedPlan`, `validationPlan`) | `ai/protectedPlan.ts`, `ai/sheetsAgent.ts`                        | Q2에서 AI 조건부 서식 연산(`add_conditional_format`, `clear_conditional_formats`)을 열기로 정하면 `protectedPlan.ts`의 `OP_COMMANDS`에 두 연산을 각각 `['sheet.command.add-conditional-rule']`, `['sheet.command.clear-range-conditional-rule']`로 등록해 보호 시트 AI 실행도 일관되게 차단.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

> **구현 순서 의존**: PR #734가 `mobileGrid.ts`, `createMobileUniver.ts`, `viewModeGuard.ts`, `protectionGuard.ts`, `SheetsGridView.tsx`, `editJournal.ts`, `i18n/sheets/grid/*`를 수정하므로, V5 구현 단계는 **PR #734가 main에 병합된 뒤** 그 커밋을 받아(`rebase`/`merge`) 시작한다.

---

## 5. 고칠 파일 목록과 충돌 점검

### 5.1 갈래 자리 안 파일 (1판 T1 자리)

| 구분                   | 경로 (`apps/mobile/src/renderer/` 기준)                                                                                                                                                                                  | 하는 일                                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **칸 메뉴 (신규)**     | `editors/sheets/grid/cellMenu.ts`                                                                                                                                                                                        | 칸 영역 좌표 판정(`cellAt`), 선택 유지/단일·병합 칸 선택, 칸 메뉴 명령 실행기(복사·잘라내기·붙여넣기·선택하여 붙여넣기·지우기·삽입/삭제·필터)                                               |
| **칸 메뉴 (신규)**     | `editors/sheets/grid/CellMenuSheet.tsx`                                                                                                                                                                                  | 우리 `Sheet` + `ds/` 부품 기반 칸 메뉴 시트(3타일 + `ActionList` + 하위 화면 3종)                                                                                                           |
| **칸 메뉴 (수정)**     | `editors/sheets/grid/createMobileUniver.ts`                                                                                                                                                                              | `UniverMobileUIPlugin`의 `contextMenu: false`로 Univer 기본 메뉴 비활성화                                                                                                                   |
| **칸 메뉴 (수정)**     | `editors/sheets/grid/gestureLayer.ts`                                                                                                                                                                                    | 칸 영역 길게 누르기(500ms) + 태블릿/마우스 우클릭(`contextmenu`) 감지, 손잡이·확대·칸 편집 중 제외                                                                                          |
| **칸 메뉴 (수정)**     | `editors/sheets/grid/mobileGrid.ts`                                                                                                                                                                                      | `onCellMenu` 콜백 연결, `isBusy()` 노출(PR #734 `busy()`), `viewModeGuard` 연동                                                                                                             |
| **칸 메뉴 (수정)**     | `editors/sheets/grid/viewModeGuard.ts`                                                                                                                                                                                   | Univer 컨텍스트 메뉴는 항상 비활성 유지, 보기 모드 편집 차단 규칙 유지                                                                                                                      |
| **칸 메뉴 (수정)**     | `editors/sheets/grid/protectionGuard.ts`                                                                                                                                                                                 | PR #734 기반 위 `MoveCfCommand.id`(및 필요 시 range-shift) `COMMAND_ALIASES` 추가                                                                                                           |
| **칸 메뉴 (수정)**     | `editors/sheets/grid/SheetsGridView.tsx`                                                                                                                                                                                 | `CellMenuSheet` 마운트, "셀 서식"·"조건부 서식" 바로가기 콜백 전달                                                                                                                          |
| **칸 메뉴 (수정)**     | `editors/sheets/grid/grid.css`                                                                                                                                                                                           | 칸 메뉴 3타일·하위 화면 스타일(토큰만 사용)                                                                                                                                                 |
| **조건부 서식 (신규)** | `editors/sheets/toolbar/cfModel.ts`                                                                                                                                                                                      | Univer CF 규칙 읽기/요약/미리보기 변환, A1 범위 파싱·검증, OOXML 저장 가능 4유형 규칙 생성기(`AddCfCommand`·`SetCfCommand` 페이로드), 프리셋 정의(강조 5종·색조 6종·OOXML 아이콘 집합 17종) |
| **조건부 서식 (신규)** | `editors/sheets/toolbar/ConditionalFormatSheet.tsx`                                                                                                                                                                      | 조건부 서식 관리 목록(범위 필터·견본·↑↓·삭제·지우기) + 규칙 만들기/고치기 편집 화면 + 시트 전체 지우기 확인 창                                                                              |
| **조건부 서식 (수정)** | `editors/sheets/toolbar/panels.ts`                                                                                                                                                                                       | `ToolbarPanel`에 `'conditionalFormat'` 추가                                                                                                                                                 |
| **조건부 서식 (수정)** | `editors/sheets/toolbar/groups.ts`                                                                                                                                                                                       | `[셀 서식]` 그룹에 `conditionalFormat` 피커 줄 추가                                                                                                                                         |
| **조건부 서식 (수정)** | `editors/sheets/toolbar/ToolbarSheets.tsx`                                                                                                                                                                               | `'conditionalFormat'` 패널 렌더링 및 `[셀 서식]` 줄의 현재 선택 규칙 개수 배지 표시                                                                                                         |
| **조건부 서식 (수정)** | `editors/sheets/toolbar/workspaceSlot.tsx`                                                                                                                                                                               | 칸 메뉴에서 `format` / `conditionalFormat` 시트를 직접 열 수 있도록 상태 공유(또는 `SheetsWorkspace.tsx`를 통해 연결)                                                                       |
| **조건부 서식 (수정)** | `editors/sheets/toolbar/toolbar.css`                                                                                                                                                                                     | 조건부 서식 규칙 카드·견본·편집 폼 스타일(토큰만 사용)                                                                                                                                      |
| **편집 기록 (수정)**   | `editors/sheets/journal/editJournal.ts`                                                                                                                                                                                  | PC `App.tsx`의 `CF_RULE_COMMAND_PATTERN` 게이트(`iconSetSaveable`, `cfRuleUnsaveableReason`) 및 `decorationsPendingSheets` 가드 추가                                                        |
| **편집 기록 (수정)**   | `editors/sheets/journal/pcJournalModules.ts`                                                                                                                                                                             | `pcAppConstants`에 `CF_RULE_COMMAND_PATTERN` 타입 노출                                                                                                                                      |
| **작업 공간 (수정)**   | `editors/sheets/workspace/SheetsWorkspace.tsx`, `workspace/slots.ts`                                                                                                                                                     | `SheetsGridView`의 칸 메뉴에서 `ToolbarSheets`의 `format`/`conditionalFormat` 시트를 여는 얇은 콜백 연결                                                                                    |
| **AI (Q2 선택 시)**    | `editors/sheets/ai/phoneLimits.ts`, `ai/protectedPlan.ts`                                                                                                                                                                | `add_conditional_format`·`clear_conditional_formats` 제한 해제 및 보호 판정 등록                                                                                                            |
| **아이콘 (수정)**      | `components/icons/sheets.tsx`                                                                                                                                                                                            | 칸 메뉴·조건부 서식용 선 아이콘(`SvgIcon` 기반, `size="m"` 규칙 준수)                                                                                                                       |
| **문구 (수정)**        | `i18n/sheets/grid/*.ts`, `i18n/sheets/toolbar/*.ts` (22개 언어 × 2)                                                                                                                                                      | 칸 메뉴 문구, 조건부 서식 문구, `sheetsToolbarViewOnly` 문구 수정(조건부 서식 제외)                                                                                                         |
| **문서 (수정)**        | `editors/sheets/README-slots.md`                                                                                                                                                                                         | 2판 V5 변경 사항 반영(구현 단계에서)                                                                                                                                                        |
| **시험 (신규/수정)**   | `apps/mobile/tests/sheets-cell-menu.test.tsx`, `sheets-cf-model.test.ts`, `sheets-cf-sheet.test.tsx`, `sheets-cf-save-parity.test.ts`, 기존 `sheets-toolbar-pc-modules.test.ts`·`sheets-pc-journal-modules.test.ts` 갱신 | 아래 7절 시험 계획                                                                                                                                                                          |

### 5.2 공용 파일 및 "나란히 하지 않는 것" 확인

- **공용 파일 변경: 없음.** `App.tsx`, `shell/**`, `ds/**`, `components/Sheet.tsx`, `packages/xlsx-gateway/**`, `apps/sheets/**`, Rust(`src-tauri/**`), 네이티브 설정(`native-config/**`)은 한 줄도 고치지 않는다.
- **[README.md](README.md) "나란히 하지 않는 것" 점검**:
  - `editors/sheets/toolbar`·`journal`·`ai/phoneLimits.ts`는 2단계의 **차트·피벗·엑셀 AI 도구**와 겹친다. 지금 1단계에서 나란히 도는 V4(한글 표)·V2(스캔)와는 파일이 하나도 겹치지 않는다.
  - 병합 대기 중인 **PR #734(`fix/mobile-excel-typed-numbers`)**와는 `editors/sheets/grid/*`·`journal/*`·`ai/*`·`i18n/sheets/grid/*`가 겹치므로 PR #734 병합 이후에 구현을 얹는다.

---

## 6. 새 의존, 권한, 기기 밖 전송, 문서 형식

- **새 의존(npm·Rust·Kotlin·Swift)**: **없음.** `@univerjs/sheets-conditional-formatting`, `@univerjs/sheets-conditional-formatting-ui`, `@univerjs/sheets-ui`, `@genoffice/xlsx-gateway`가 이미 설치·등록되어 있다.
- **새 권한**: **없음.**
- **기기 밖으로 나가는 데이터**: **없음.** (모든 조건부 서식 평가·저장 및 클립보드 동작은 기기 안에서만 수행)
- **새 문서 형식 등록**: **없음.**

---

## 7. 시험 계획과 실기기 확인 항목

### 7.1 자동 시험(vitest / 검사 스크립트)

1. **칸 메뉴 손짓·선택(`tests/sheets-cell-menu.test.tsx`)**
   - 편집 모드에서 칸 500ms 길게 누르기·우클릭 시 `CellMenuSheet`가 열리고, Univer `IContextMenuService`는 열리지 않음
   - 다중 범위(`B4:D10`) 안 칸을 길게 누르면 범위 유지, 범위 밖(또는 병합 칸)을 길게 누르면 해당 칸/병합 범위로 선택 전환
   - 이동 > 10px, 두 손가락 확대, 손잡이 근처, 칸 텍스트 편집 중에는 칸 메뉴가 열리지 않음
   - 잘라내기·복사·붙여넣기·선택하여 붙여넣기 5종·지우기 3종·삽입/삭제·필터가 PC와 같은 Univer 명령을 보냄
   - 메뉴 실행 뒤 숨은 칸 입력의 `inputmode="none"`이 유지되어 가상 키보드가 올라오지 않음
   - PR #734 연동: 저장 중(`edits.held()`) 및 유효성 응답 대기 중(`validation.waiting()`)에 모든 편집 항목이 차단되고 안내 토스트 표시; 보호 시트에서 `복사`는 통과하고 `잘라내기`·`붙여넣기`·`지우기`·`삽입/삭제`는 보호 안내로 차단
2. **조건부 서식 모델·게이트(`tests/sheets-cf-model.test.ts`)**
   - 4개 유형(셀 강조 6개 하위 유형, 데이터 막대, 2·3색조, OOXML 17종 아이콘 집합) 각각이 유효한 Univer 규칙을 만들고 `cfRuleUnsaveableReason`이 `null`을 반환
   - A1 범위 파서·검증(단일 칸, 범위, 쉼표 구분 복수 범위, 잘못된 주소 거절)
   - `editJournal.ts`의 `CF_RULE_COMMAND_PATTERN` 게이트가 저장 불가 규칙(`timePeriod`, 평균 `equal`/`notEqual`, x14 아이콘 집합 `3Triangles`, 혼합 아이콘)을 취소하고 PC 안내 문구를 냄
   - 보호 시트에서 `MoveCfCommand` 포함 CF 명령 6종 모두 `protectionGuard`가 차단
3. **조건부 서식 화면(`tests/sheets-cf-sheet.test.tsx`)**
   - `[셀 서식]`과 칸 메뉴 두 진입점에서 열림, 선택 영역/현재 시트 필터 전환
   - 규칙 추가·수정·우선순위 ↑↓ 이동·개별 삭제·범위 지우기·시트 전체 지우기(확인 창 포함)
   - 저장 중·유효성 대기 중(`busy()`)에 적용/이동/삭제/지우기 차단
   - `modal={false}`로 열려 뒤 격자 상호작용 유지, 뒤로 가기 쌓기(`BackStack`) 순서 확인
4. **PC 저장 동일성 왕복 시험(`tests/sheets-cf-save-parity.test.ts`)**
   - 실제 Rust 엑셀 엔진 + `writeWorkbookTo` + `xlsx-cf.ts`로 4개 유형(강조·막대·색조·아이콘 집합) 추가 → 저장 → 재열기, 수정 → 저장, 우선순위 이동 → 저장, 삭제·지우기 → 저장, 실행 취소 후 저장까지 왕복 검증
   - 같은 규칙을 PC 경로로 저장한 결과와 `xl/worksheets/sheet1.xml`의 `<conditionalFormatting>`·`xl/styles.xml`의 `<dxfs>` 대조
   - x14 연동 규칙이 든 견본에서 다른 규칙을 추가해도 기존 x14 블록이 그대로 보존되고, x14 블록 통째 삭제 시 base·x14 쌍이 함께 제거됨을 확인
5. **기존 저장소 검사**
   - `tests/ds-guard.test.ts`, `tests/i18n-bundles.test.ts`, `npm run typecheck -w @genoffice/mobile`, `npm run check:theme-colors`, `npm run check:english-comments`, `npm run check:lang-count`, `npm run build -w @genoffice/mobile`

### 7.2 실기기에서만 볼 수 있는 것

- Android·iOS 실제 터치에서 500ms 길게 누르기 감각과 스크롤·모서리 손잡이 끌기와의 오인 여부
- OS 시스템 클립보드(다른 앱 ↔ 이음오피스)와 Univer 복사·붙여넣기 연동(특히 iOS WKWebView의 클립보드 붙여넣기 허용 팝업 동작)
- 칸 메뉴에서 붙여넣기·지우기·삽입 실행 직후 Android/iOS 실제 가상 키보드가 올라오지 않는지
- 태블릿 외장 마우스/트랙패드 오른쪽 클릭 및 외장 키보드 `Esc` 닫기
- OS 글자 크기 200% 및 다크 테마에서 규칙 카드·아이콘 집합 목록·3타일 버튼의 줄 바꿈과 48px 누를 영역

---

## 8. 주인 결정 (2026-12-02 확정, 모두 권장안 A)

| #      | 정할 것                                                                                         | 확정안                                                                                           | 비고                                                                                      |
| ------ | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| **Q1** | **보기 모드에서 칸 길게 누르기 메뉴**                                                           | **A 확정:** 보기 모드에서도 길게 누르기·우클릭 시 **[복사]** 한 줄짜리 읽기 전용 메뉴 표시       | `viewModeGuard`가 편집 명령을 막으므로 안전. 한글·PDF 보기 모드 복사와 통일               |
| **Q2** | **엑셀 AI의 조건부 서식 연산(`add_conditional_format`, `clear_conditional_formats`) 함께 열기** | **A 확정:** V5에서 `ai/phoneLimits.ts` 제한을 풀고 `ai/protectedPlan.ts` 보호 판정까지 함께 연결 | AI 기본 꺼짐 원칙 유지, 보호·막기 판정을 동일하게 거침                                    |
| **Q3** | **아이콘 집합(`iconSet`) 노출 범위**                                                            | **A 확정:** OOXML 저장 가능 **17종 전체** 노출(정순/역순·값 숨김·기준치 포함)                    | `xlsx-cf.ts`의 `OOXML_ICON_SETS` 17종과 일치                                              |
| **Q4** | **칸 메뉴 `삽입·삭제`에 셀 4방향 밀기 포함 여부**                                               | **A 확정:** 행·열 넣기/지우기 + 셀 4방향 밀기(오른쪽·아래·왼쪽·위) 모두 포함                     | 1판 Univer 칸 메뉴 기능을 잃지 않음. 보호 판정은 `protectionGuard.ts` `COMMAND_ALIASES`로 |
| **Q5** | **태블릿(≥ 840px) 조건부 서식 시트 배치**                                                       | **A 확정:** 공용 `Sheet`(하단 가운데 최대 640px, `modal={false}`) 그대로 사용                    | `ToolbarSheets`와 동일, 공용 `Sheet.tsx`·`EditorShell.tsx` 무수정                         |

---

## 9. 일의 크기와 병목

- **작업 묶음(에이전트 작업 공간 × 예상 시간)**
  1. **W1. 칸 메뉴 교체 + 손짓·보호·보류 연동** (`grid/cellMenu.ts`, `CellMenuSheet.tsx`, `gestureLayer.ts`, `createMobileUniver.ts`, `mobileGrid.ts`, `protectionGuard.ts`, `SheetsGridView.tsx`, `grid.css`, 단위 시험): 약 1~1.5일
  2. **W2. 조건부 서식 모델·게이트·관리/편집 UI** (`toolbar/cfModel.ts`, `ConditionalFormatSheet.tsx`, `groups.ts`, `panels.ts`, `ToolbarSheets.tsx`, `journal/editJournal.ts`, `toolbar.css`, 단위·왕복 저장 시험): 약 2~2.5일
  3. **W3. 22개 언어 문구·아이콘·(Q2 시 AI 연동)·마무리 검사** (`i18n/sheets/{grid,toolbar}/*.ts`, `components/icons/sheets.tsx`, `ai/phoneLimits.ts`·`protectedPlan.ts`, `ds-guard`·빌드·미리보기): 약 0.5~1일
  - **합계**: 에이전트 1개 작업 공간 기준 약 **3.5~5일** (W1과 W2는 `SheetsGridView`·`ToolbarSheets` 연결부만 맞춰 두면 순차 또는 2묶음으로 깔끔히 진행 가능).
- **병목과 주의점**
  - **PR #734 병합 대기**: `mobileGrid.ts`·`protectionGuard.ts`·`viewModeGuard.ts`·`editJournal.ts`가 겹치므로 PR #734 병합 직후 기준을 맞춰 구현한다.
  - **22개 언어 문구 분량**: 조건부 서식의 조건·연산자·유형 문구가 많다. PC `apps/sheets/src/renderer/i18n/`에 이미 있는 22개 언어 문자열(복사·붙여넣기·선택하여 붙여넣기·지우기·필터·조건부 서식 등)을 최대한 재사용해 신규 키 수를 줄인다.
  - **실기기 확인**: iOS WKWebView 클립보드 붙여넣기 동작과 가상 키보드 억제 여부는 에뮬레이터/미리보기로 완전히 대신할 수 없어 실기기 확인이 필요하다.
