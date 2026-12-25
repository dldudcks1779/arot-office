# V6 — HTML 요소 복제·옮기기·서식 (모바일 2판 설계)

상태: **주인 결정 반영(2026-12-02), 2단계 구현 중.**  
자리: 모바일 1판 T4 자리(`apps/mobile/src/renderer/editors/html/`, `i18n/web/`, `components/icons/web.tsx`, `config/tracks/web.ts`).  
기준 문서: [2판 계획](README.md), [모바일 기능 범위](../mobile-scope.md), [모바일 디자인 시스템](../mobile-design-system.md), [DSN](../mobile-v1/DSN.md), [1판 T4 기록](../mobile-v1/T4.md), [결정 0193](../../tracking/decisions/0193-mobile-v2-base-floating-row-and-test-app.md), [결정 0194](../../tracking/decisions/0194-mobile-v2-track-owner-decisions.md).

---

## 1. 목적과 범위

### 목적

모바일 1판(T4)의 HTML 편집기는 미리보기에서 요소를 눌러 **글 고치기**와 **지우기**, 그리고 **소스 직접 편집**까지만 제공한다. 모바일 2판 V6에서는 PC HTML 편집기(`apps/html`)와 같은 원문 Patch 기반의 **요소 복제·옮기기·서식 변경**과 **상위 요소 경로 선택**을 더해, 휴대폰과 태블릿에서도 HTML 소스를 직접 고치지 않고 문서를 시각적으로 다듬을 수 있게 한다.

### 한다 (V6 범위)

1. **요소 고르기와 상위 요소 경로 선택(Breadcrumb)**
   - 스크립트를 막은 미리보기 틀(`sandbox="allow-same-origin"`) 안에서 손가락으로 요소를 눌러 고른다.
   - `<html>`·`<head>`·`<body>` 바탕을 누르면 PC 검사기(`inspector.js`)와 같이 선택을 푼다(구조 요소가 잘못 선택돼 지우기·복제·이동 거절 알림을 만나는 1판의 불편을 없앤다).
   - 안쪽 요소(예: 카드 안의 `<h2>`)를 눌렀을 때 바깥 감싸개(`div.card`, `section`)를 바로 고를 수 있도록 **요소 경로 띠**(`main › section › div.card › h2`)를 보인다.
2. **요소 복제**
   - 고른 요소 바로 뒤에 같은 HTML 조각을 그대로 복제한다(PC `App.tsx`의 `duplicateSelected`와 같은 `insert_html` `after` 연산, 되돌리기 1단계).
   - `<html>`·`<head>`·`<body>`는 복제하지 않는다.
3. **요소 옮기기**
   - **위로·아래로 한 칸 옮기기**: PC `document/move-target.ts`의 `moveTarget(map, sid, -1 | 1)`과 `move` 연산을 그대로 써서 이웃 형제 너머로, 끝자리에서는 부모 바깥으로 옮긴다(`li`·`tr`·`td` 등 표·목록 부품은 부모 안에 머무름).
   - **손가락으로 자유 위치 끌어 옮기기**(주인 질문 Q1의 권장안 채택 시): 스크립트를 넣지 않고 부모가 틀 문서에 붙인 포인터 처리기와 겹침 층(overlay)의 놓을 자리 선(drop indicator)으로 원하는 위치의 앞·뒤(`before`/`after`)에 옮긴다.
   - 옮긴 뒤에도 고름이 옮겨진 요소를 따라가므로 연속 이동과 후속 서식 편집이 끊기지 않는다.
4. **요소 서식(글자·상자·크기·그림)**
   - 고른 요소의 현재 계산된 스타일(`getComputedStyle`과 인라인 `style`)을 부모가 틀 문서에서 직접 읽어 서식 시트(태블릿 840px 이상은 오른쪽 패널)에 반영한다.
   - **일반(글자·상자) 요소**: 굵게(`font-weight`), 기울임(`font-style`), 글자 크기(`font-size`), 글자색(`color`), 맞춤 정렬(`text-align`), 배경색(`background-color`, 그라디언트 위에서는 PC `backgroundPickStyles`와 같이 `background-image: none` 함께 기록), 안쪽 여백(`padding`), 모서리 둥글기(`border-radius`), 불투명도(`opacity`), 너비·높이(`width`·`height`), 사용자 지정 CSS 한 줄 입력(주인 질문 Q2).
   - **그림(`<img>`) 요소**: 좌우 반전, 상하 반전, 왼쪽·오른쪽 90° 회전(PC `image-style.ts`), 왼쪽·가운데·오른쪽 맞춤(`imageAlignStyles`), 채움 방식(`object-fit`), 대체 글(`alt`, `set_attr`), 너비·높이(가로세로 비율 고정 스위치, 크기 초기화).
   - 모든 서식 변경은 PC `ops.ts`의 `set_style`·`set_attr`로 원문 Patch를 적용하면서, 미리보기 틀은 통째로 다시 불러오지 않고(in-place 반영) 해당 요소의 `style` 속성만 즉시 갱신해 깜빡임과 스크롤 튐을 막는다.

### 하지 않는다 (V6 범위 밖)

- **여러 요소 동시 선택**(Shift+클릭, 영역 끌기): 터치 화면에서 조작 복잡도가 크고 단일 요소 편집이 중심이다.
- **미리보기 본문 안 직접 `contenteditable` 인라인 타자 편집**: 모바일 한글 조합 안정성과 1판의 `HtmlTextEditSheet` 흐름을 유지한다.
- **요소 모서리 8방향 끌기 크기 조절 손잡이**: 390px 화면에서 48px 터치 영역이 작은 요소를 가려 오조작 위험이 크다. 크기 조절은 서식 시트의 너비·높이 입력으로 대신한다.
- **새 요소 삽입 메뉴**(제목·단락·표·그림 등 `insert-presets.ts`): 이번 갈래 범위는 복제·옮기기·서식이다. 삽입은 별도 갈래로 둔다.
- **그림 파일 바꾸기·자르기·배경 제거**: 모바일에는 문서 옆 `assets/` 로컬 폴더 쓰기 권한이 없다(1판 T4 한계).
- **문서 전체 스타일 미세 조정(`HtmlTweaksPanel`)·실무 템플릿 5종·발표 보기·인쇄 용지/슬라이드 레일·수식 삽입**: V6 범위 밖이다.
- **마크다운 편집기·HTML 내보내기(Word/ODT/PDF)·HTML AI 도구 변경**: 기존 1판 구현을 그대로 유지한다(단, V6로 고친 원문이 저장·공유·내보내기·AI에 그대로 이어진다).

### PC HTML 편집기(`apps/html`)와의 대응표

| PC 기능(`apps/html`)                                                        | 모바일 V6           | 처리 방식과 까닭                                                                                                                                  |
| --------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 미리보기 클릭 선택 (`inspector.js`)                                         | **넣음**            | 스크립트를 넣지 않고 `sandbox="allow-same-origin"` 유지. 부모가 틀 문서에 붙인 이벤트로 처리                                                      |
| 요소 경로 띠 (`Breadcrumb.tsx`)                                             | **넣음**            | `ancestorsOf`와 `label()` 규칙을 그대로 써서 편집 막대 위 가로 스크롤 띠로 제공                                                                   |
| 요소 복제 (`duplicateSelected`)                                             | **넣음**            | PC와 같은 `insert_html(after, "\n" + raw)` 한 번의 Patch                                                                                          |
| 위·아래 한 칸 옮기기 (`FloatToolbar` + `moveTarget`)                        | **넣음**            | PC `move-target.ts`를 고치지 않고 직접 가져와 `move` 연산 컴파일                                                                                  |
| 요소 끌어 옮기기 (`inspector.js` grip + `dropTargetAt`)                     | **선택지(Q1 권장)** | PC 규칙(`TABLE_LIST_PARTS`, 가로/세로 배치 판정, 3px 놓을 자리 선)을 부모 겹침 층으로 구현                                                        |
| 글자 서식 (`FloatToolbar` + `StylePanel`)                                   | **넣음**            | 비모달 서식 시트(840px 이상 오른쪽 패널)에 `ds/` 부품(`Stepper`, `ChoiceGroup`, `Swatch`, `Button`)으로 배치                                      |
| 그림 서식 (`ImageTools` + `ImageSection`: 반전·회전·정렬·맞춤·대체 글·크기) | **넣음**            | PC `image-style.ts`를 무수정 재사용. `<img>`를 고르면 서식 시트가 그림 구획으로 자동 전환                                                         |
| 사용자 지정 CSS 입력 (`StylePanel` + `parseDeclarations`)                   | **선택지(Q2 권장)** | PC `float-position.ts`의 `parseDeclarations` 재사용. 시트 맨 아래 접힘 영역에 배치                                                                |
| 다중 선택(Shift+클릭, Alt+영역 끌기)                                        | **뺌**              | 휴대폰 터치에서 오조작과 복잡도가 큼(Q5 확인)                                                                                                     |
| 본문 더블클릭 인라인 타자 편집                                              | **뺌**              | 모바일 IME 조합 깨짐 방지. 1판의 `[글 고치기]` 시트 유지                                                                                          |
| 8방향 크기 조절 손잡이                                                      | **뺌**              | 390px 화면에서 48px 터치 영역이 요소 본문을 가림. 서식 시트 너비·높이로 대체                                                                      |
| 그림 바꾸기·자르기·배경 제거                                                | **뺌**              | 문서 폴더 `assets/` 상대 경로 저장 권한 부재                                                                                                      |
| 요소별 AI 바로 묻기(`AiAskPopover`)                                         | **뺌**              | 모바일 디자인 시스템 6절(AI는 기본 꺼짐, 글자·요소 선택 메뉴에 AI를 끼우지 않음). AI가 켜져 있을 때만 막대의 공용 `[AI]` 단추와 `[숨기기]`가 동작 |
| 문서 전체 미세 조정(`HtmlTweaksPanel`), 발표, 용지/슬라이드 레일, 수식      | **뺌**              | V6 범위 밖                                                                                                                                        |

---

## 2. 화면 흐름

### 진입과 모드 전환

1. **보기 모드(기본)**
   - 1판과 완전히 같다. 상단 바는 `[‹] 문서 이름 [공유] [편집] [⋯]`.
   - 요소를 눌러도 선택되지 않고, 링크 이동·양식 제출만 막는다.
   - AI가 꺼져 있으면(기본값) AI 단추와 숨기기 진입점이 자리째 없다.
2. **편집 모드 진입 (`[편집]` 누르기)**
   - 상단 바가 `[‹] 문서 이름 (저장 상태) [↶][↷] [완료]`로 바뀐다.
   - 요소를 아직 고르지 않았을 때:
     - 휴대폰/중간 창(`<840px`): 아래 편집 막대(`EditBar`)에 `[소스]`만 보인다(오른쪽 고정 칸은 키보드 잠금, 그리고 AI가 켜진 경우에만 `[AI]`).
     - 태블릿(`≥840px`): 상단 바 바로 아래에 상단 편집 막대(`edge="top"`)가 나타난다.
     - 미리보기 안의 요소를 한 번 누르면 고름 상자가 나타나고 편집 도구가 열린다.

### 요소를 골랐을 때의 조작 흐름

1. **선택 표시(미리보기 위 겹침 층)**
   - 고른 요소 주위에 브랜드 색 테두리 상자(`.web-html-selection`)가 그려진다.
   - (Q1 선택지 B 채택 시) 선택 상자 바깥쪽 상단 또는 왼쪽 여유 공간에 **끌기 손잡이(`⋮⋮`, 누를 영역 48×48px)**가 함께 뜬다. 화면 가장자리 24px 안에는 손잡이를 놓지 않으며(디자인 시스템 5.3), 왼쪽 공간이 좁으면 선택 상자 위쪽 가운데로 옮겨 배치한다.
2. **요소 경로 띠 (Breadcrumb bar)**
   - 요소를 고르면 편집 막대 바로 위(태블릿 840px 이상은 상단 편집 막대 바로 아래)에 48px 높이의 가로 스크롤 경로 띠가 열린다.
   - 예: `[main] › [section.hero] › [div.card] › [h2]` (현재 선택은 `--m-selected-bg` + `--m-selected-fg`와 `aria-current="true"`).
   - 조상 칩을 누르면 즉시 그 상위 요소로 선택이 바뀐다.
   - 오른쪽 끝에 선택 해제(`×`, 48×48px) 단추를 두어, 꽉 찬 레이아웃에서도 언제든 선택을 풀 수 있게 한다.
3. **편집 막대(`EditBar`) 항목 구성**
   - 요소를 고른 동안 편집 막대에 다음 순서로 동작이 나타난다(가로 스크롤 1줄, 누를 영역 48px 이상):
     - `[소스]` · `[글 고치기]`(그림 `<img>`일 때는 `[대체 글]` 또는 서식 시트 안내) · **`[서식]`** · **`[복제]`** · **`[위로]`** · **`[아래로]`** · `[지우기]` · (AI 켬일 때만) `[숨기기 / 숨김 풀기]`
   - `[서식]` 단추는 토글형(`kind: 'disclosure'`, `aria-expanded`)으로 서식 시트/패널을 열고 닫는다.
   - `[복제]`를 누르면 즉시 복제 Patch가 적용되고, "요소를 복제했습니다." 토스트를 보인다.
   - `[위로]`·`[아래로]`를 누르면 즉시 한 칸 이동하고, 이동한 요소가 화면 밖으로 나가면 부드럽게 그 자리로 스크롤한다. 더 이상 갈 곳이 없으면 비활성화(Q4 선택지 A) 또는 "더 이상 옮길 수 없습니다." 토스트(Q4 선택지 B)로 알린다.
4. **손가락 끌어 옮기기 흐름 (Q1 선택지 B 채택 시)**
   - 선택 상자의 끌기 손잡이(`⋮⋮`)를 누르고 6px 이상 끌면 이동 모드가 시작된다.
   - 원본 요소 위치에는 옅은 점선 자리 표시가 남고, 손가락 아래의 놓을 수 있는 요소 경계에 굵은 삽입 안내선(3px, `--color-border-brand`)이 가로(세로 흐름) 또는 세로(flex 가로·grid·인라인)로 그려진다.
   - 손가락이 미리보기 상·하단 48px 안에 머물면 틀이 자동으로 천천히 스크롤된다.
   - 손을 떼면 PC `compileOps`의 `move(sid, position, ref_sid)` 한 번으로 커밋되고, 취소 영역(원래 위치 또는 두 손가락/cancel)에서는 아무것도 바꾸지 않는다.
   - 손잡이가 아닌 본문 영역의 한 손가락 밀기는 평소와 똑같이 페이지 스크롤로 동작한다.
5. **서식 시트 / 태블릿 오른쪽 서식 패널**
   - **`[서식]`을 누르면 비모달(non-modal) 서식 시트가 열린다.**
   - **비모달인 까닭**: 서식을 바꾸는 동안 위쪽 미리보기에서 바뀐 글자 크기·색·배경·여백이 즉시 보이고, 시트를 닫지 않은 채 미리보기에서 다른 요소를 눌러 바로 그 요소의 서식으로 갈아탈 수 있다.
   - **시트 구성(일반 요소)**:
     - 머리말: `서식 · <h2.title>` + `[닫기]`
     - **글자 구획**:
       - 굵게(`B`)·기울임(`I`) 토글 단추(`Button` `pressed`)
       - 글자 크기 `Stepper`(− / `24px` / +, 2px 단위, 최소 8px, 값 부분을 누르거나 옆 직접 입력 없이 단계 조절 + 태블릿/직접 입력용 숫자 칸)
       - 정렬 `ChoiceGroup`(왼쪽·가운데·오른쪽·양쪽, `layout="row"`, `activation="manual"`)
       - 글자색 `Swatch` 줄(기본/지우기 + 대표 문서 색 10종 + 직접 색 입력 `<input type="color">`)
     - **상자 구획**:
       - 배경색 `Swatch` 줄(없음 + 대표 색 10종 + 직접 색 입력)
       - 안쪽 여백(`padding`) `Stepper`(0~~120px, 4px 단위) · 모서리(`border-radius`) `Stepper`(0~~64px, 2px 단위)
       - 불투명도(`opacity`) `Stepper`(0%~~100%, 10% 단위; 저장은 CSS `0`~~`1`)
     - **크기 구획**:
       - 너비(`width`)·높이(`height`) px 숫자 입력 + `[자동]`(속성 제거, `null`) 단추
     - **고급 구획(접힘, Q2 권장안)**:
       - 사용자 지정 스타일 입력 칸(`letter-spacing: 1px; border: 1px solid #cbd5e1`) + `[적용]`
   - **시트 구성(그림 `<img>` 요소)**:
     - **변형 구획**: `[좌우 반전]` `[상하 반전]` `[왼쪽 90°]` `[오른쪽 90°]` (`ActionTiles` 4칸)
     - **정렬·채움 구획**:
       - 위치 맞춤 `ChoiceGroup`(왼쪽·가운데·오른쪽, `activation="manual"`)
       - 채움 방식 `ChoiceGroup`(늘리기·전체 표시·잘라서 채우기·원본 크기, `activation="manual"`)
     - **크기·대체 글 구획**:
       - 너비·높이 px 입력 + `SwitchRow`("가로세로 비율 고정", 기본 켬) + `[원래 크기로]`(`width: null, height: null`)
       - 대체 글(`alt`) 입력 칸 + `[적용]`(또는 포커스 벗어날 때 커밋)
   - **뒤로 가기 쌓기(`BackStack`) 순서**: 서식 시트 닫기 → 요소 선택 해제 → 편집 모드 끝(보기로) → 문서 닫기.

### 휴대폰(390px)과 태블릿(820px·840px 이상) 차이

| 창 구분 (`data-window`)                       | 편집 막대                                          | 요소 경로 띠                     | 서식 화면                                                                                                 | 본문 폭                                          |
| --------------------------------------------- | -------------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `compact` (`<600px`, 예: 390px)               | 화면 맨 아래 고정(`EditBar`)                       | 편집 막대 바로 위 가로 스크롤 띠 | 아래쪽 **비모달 하단 시트**(`Sheet`, `modal={false}`, 높이 50% / 끌어서 크게)                             | 화면 폭 100% (제한 없음)                         |
| `medium` (`600~839px`, 예: 820px)             | 화면 맨 아래 고정(`EditBar`)                       | 편집 막대 바로 위 가로 스크롤 띠 | 아래쪽 **가운데 정렬 비모달 시트**(최대 폭 `640px`, `m-system.css` 기존 규칙)                             | 화면 폭 100%                                     |
| `expanded` (`840~1199px`)·`large` (`≥1200px`) | 상단 바 바로 아래(`EditBar edge="top"`, 글자 표시) | 상단 편집 막대 바로 아래 띠      | 미리보기 오른쪽 **고정 서식 패널**(폭 `--m-panel-w: 360px`, `.web-html-viewport` 안에서 가로 나란히 배치) | 남은 폭 100% (결정 0193: HTML 본문 폭 제한 없음) |

> **태블릿 AI 패널과의 공존**: AI가 꺼져 있으면(기본) AI 패널 자체가 없다. AI가 켜져 있고 `≥840px`에서 오른쪽 AI 패널과 서식 패널이 동시에 열릴 경우, 840px 창에서 문서 폭이 과도하게 좁아지지 않도록 서식 패널은 `flex-shrink: 0; width: var(--m-panel-w)`로 두고 AI 패널이 열릴 때 서식 패널을 닫거나 좁은 폭에서는 하단 시트로 내린다.

---

## 3. 데이터와 PC 저장 동일성

### 읽기·편집·저장 경로

- **읽기와 저장**: 1판 T4의 `packages/mobile-bridge/src/html/`(`html-document.ts`, `text-envelope.ts`, `text-sessions.ts`)를 그대로 쓴다. 열 때 BOM과 줄 끝(CRLF/LF)을 기억하고, 저장·다른 이름으로 저장·공유·복구 사본 때 다시 입힌다. UTF-8이 아니면 읽기 전용(`editable: false`)으로 열려 V6 편집 기능도 함께 잠긴다.
- **모든 V6 편집은 PC 단일 Patch 경로를 통과한다**:
  1. **복제**: PC `App.tsx`의 `duplicateSelected`와 같은 `{ op: 'insert_html', sid, position: 'after', html: '\n' + source.slice(entry.range[0], entry.range[1]) }`.
  2. **위·아래 옮기기**: PC `apps/html/src/renderer/document/move-target.ts`의 `moveTarget(map, sid, dir)` → `{ op: 'move', sid, position, ref_sid }`.
  3. **끌어 옮기기**: 부모 겹침 층이 판정한 `(position: 'before' | 'after', ref_sid)` → `{ op: 'move', sid, position, ref_sid }`.
  4. **서식**: PC `background-style.ts`·`image-style.ts`·`float-position.ts`로 만든 스타일 객체 → `{ op: 'set_style', sid, styles }`, 그림 `alt`는 `{ op: 'set_attr', sid, name: 'alt', value }`.
  5. 위 연산은 모두 PC `apps/html/src/renderer/document/ops.ts`의 `compileOps(source, map, ops)` → `patch.ts`의 `validatePatchSet` + `applyPatches` 한 곳을 거친다. 원문을 파싱해 다시 직렬화하지 않으므로, 손대지 않은 마크업·주석·`<script>`·`<style>`·가림 표시(`data-gx-redact`)·수식(`data-gx-math`)이 글자 그대로 남는다.

### 미리보기 사본과 실시간 반영(깜빡임·스크롤 튐 방지)

- **보안 경계 유지**: 미리보기 틀은 계속 `sandbox="allow-same-origin"`(스크립트 금지)과 `PREVIEW_CSP`를 유지한다. `inspector.js`는 주입하지 않는다.
- **미리보기 `srcDoc` 갱신 분리(`frameRevision`)**:
  - **구조가 바뀌지 않는 서식 편집(`set_style`, `set_attr` on `alt`)**:
    - 원문에는 즉시 Patch를 적용한다(되돌리기 1단계; 연속 `+/-` 누름은 600ms 안의 같은 속성 변경을 한 되돌리기 단계로 묶거나 각 누름마다 기록하되, 저장·복구 사본·AI·내보내기는 항상 최신 원문을 즉시 본다 — PC처럼 미커밋 `pendingStyles` 때문에 저장 직전 누락이 생길 여지를 없앤다).
    - 동시에 `frameRevision`은 올리지 않고, 부모가 `frameDocument.querySelector('[data-gx-sid="..."]')`의 `style` 속성(또는 `alt` 속성)을 방금 갱신된 원문 시작 태그의 실제 속성 값과 똑같이 직접 반영한 뒤 선택 상자를 다시 잰다. 이렇게 하면 `!important`·속성 제거(`null`)·축약 속성 우선순위까지 `srcDoc`를 다시 불러온 결과와 100% 같아지면서 화면 깜빡임과 스크롤 초기화가 전혀 없다.
  - **구조가 바뀌는 편집(`duplicate`, `move`, `remove`, `set_text`, `undo`, `redo`, 소스 편집)**:
    - `frameRevision`을 올려 `srcDoc`를 다시 싣되, 교체 직전 틀의 `scrollLeft`·`scrollTop`을 기록해 두고 `DOMContentLoaded` 직후 복원한다.
  - **이동·복제 뒤 선택 추적**:
    - `move`는 삭제+삽입 두 Patch라 기존 `mapOffsetThroughPatches`가 `null`을 돌려준다. PC `App.tsx:718-742`와 같은 방식(삽입된 Patch 범위의 앞뒤 공백을 잘라 PC `parse-map.ts`의 `elementCovering(nextMap, from, to)`로 찾기)을 `htmlElementEdit.ts`에 추가해 옮긴 요소(또는 복제본, Q3 결정에 따름)를 정확히 다시 고른다.

### `src-tauri/src/commands/html.rs` 검토 결과

- `apps/mobile/src-tauri/src/commands/html.rs`는 새 파일 내보내기 명령(`mobile_web_save_new_file`)과 허용 MIME 목록(`WEB_EXPORT_MIMES`: `.docx`·`.odt`·`.hwpx`)만 담당하며, 2판 계획에서 마인드맵 내보내기·변환과 나눠 쓰는 파일로 지정돼 있다.
- V6는 HTML 파일 자체의 편집 기능이며, HTML 저장은 공용 파일 세션 명령(`mobile_save_file_bytes`·`mobile_save_as_file_bytes`)을 쓰고, 내보내기 형식(Word·ODT·PDF)도 기존과 동일하다.
- 따라서 **`src-tauri/src/commands/html.rs`는 전혀 건드리지 않는다.** 마인드맵(V1) 등 다른 2판 갈래와 파일 충돌이 없다.

### PC와 같은 결과인지 확인하는 방법

- **PC 대조 단위 시험(`tests/web-html-v2-parity.test.ts`)**:
  - 동일한 원본 HTML(한글·엔티티·`<script>`·`<style>`·`data-gx-redact`·인라인 style 단일/이중 따옴표·그라디언트 배경·`<img>`·표·목록 포함)에 대해, PC `apps/html`과 같은 연산 순서(복제 → 위로/아래로 이동 → 지정 위치 이동 → 굵게/기울임/크기/글자색/배경색/정렬/여백/모서리/불투명도/너비·높이/사용자 지정 CSS → `<img>` 회전·반전·정렬·채움·대체 글 → 되돌리기)를 모바일 편집 함수와 PC `compileOps`+`applyPatches`에 각각 실행해 **결과 문자열과 최종 저장 바이트(BOM·CRLF 포함)가 1바이트도 다르지 않음을 검증**한다.
  - 저장·내보내기(Word·ODT·PDF) 결과에 `data-gx-sid`나 CSP meta, 선택 상자 마크업이 한 글자도 섞이지 않음을 함께 검증한다.

---

## 4. 고칠 파일 목록과 공용 파일 영향

### 갈래 자리 안 (T4 자리, 다른 갈래와 충돌 없음)

| 파일                                                                        | 변경 내용                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/mobile/src/renderer/editors/html/htmlElementEdit.ts`                  | `compileDuplicate`, `compileMoveStep`(`moveTarget` 사용), `compileMoveTo`, `compileStyleEdit`, `compileAttrEdit`, `findMovedEntry`(`elementCovering` 사용), `canMoveStep` 추가                                                        |
| `apps/mobile/src/renderer/editors/html/htmlComputedStyle.ts` _(신규)_       | 스크립트 없는 틀 요소에서 `ComputedSnapshot`을 읽어 오는 순수 도우미(`readElementSnapshot`, RGB→hex 변환, px 반올림 — PC `inspector.js`와 같은 규칙)                                                                                  |
| `apps/mobile/src/renderer/editors/html/htmlDragDrop.ts` _(신규, Q1 B/C 시)_ | 부모 쪽 포인터/터치 끌기 상태 기계, `dropTargetAt`(`TABLE_LIST_PARTS`·가로/세로 배치 판정·zoom 보정), 가장자리 24px 회피, 위/아래 자동 스크롤                                                                                         |
| `apps/mobile/src/renderer/editors/html/HtmlBreadcrumbBar.tsx` _(신규)_      | 선택 요소의 조상 경로 띠(`ancestorsOf` + PC `label()` 규칙) + 선택 해제 단추                                                                                                                                                          |
| `apps/mobile/src/renderer/editors/html/HtmlStyleSheet.tsx` _(신규)_         | 일반 요소·그림(`<img>`) 요소 비모달 서식 시트 및 태블릿(840px+) 오른쪽 패널 본문(`ds/` 부품 사용)                                                                                                                                     |
| `apps/mobile/src/renderer/editors/html/htmlStyleSheet.css` _(신규)_         | 경로 띠·서식 시트·태블릿 오른쪽 패널·끌기 손잡이/삽입선 스타일(의미 토큰·`--m-*`만 사용, `ds-guard` 통과)                                                                                                                             |
| `apps/mobile/src/renderer/editors/html/HtmlPreviewFrame.tsx`                | `<body>` 누름 시 선택 해제, in-place 스타일 동기화 명령/콜백, `srcDoc` 재로드 시 스크롤 위치 복원, 끌기 손잡이·삽입 안내선 겹침 층(Q1 B/C 시)                                                                                         |
| `apps/mobile/src/renderer/editors/html/htmlDocument.tsx`                    | 복제·위/아래 이동·끌어 옮기기·서식 상태 연결, `frameRevision` 분리, `HtmlBreadcrumbBar`·`HtmlStyleSheet` 배치, 편집 막대 항목 확장                                                                                                    |
| `apps/mobile/src/renderer/editors/html/htmlEditor.css`                      | 태블릿(`expanded`/`large`) 가로 분할(미리보기 + 오른쪽 서식 패널) 규칙, 선택 손잡이·놓을 자리 선 스타일                                                                                                                               |
| `apps/mobile/src/renderer/components/icons/web.tsx`                         | 새 선 아이콘 추가(`IconWebDuplicate`, `IconWebMoveUp`, `IconWebMoveDown`, `IconWebStyle`, `IconWebDragHandle`, `IconWebFlipH`, `IconWebFlipV`, `IconWebRotateLeft`, `IconWebRotateRight`, 정렬 아이콘 등 — 모두 `SvgIcon` + `iconPx`) |
| `apps/mobile/src/renderer/i18n/web/<22개 언어>.ts`                          | `webHtml…` 키 추가(22개 언어 모두 번역, `zh.ts` 기준 `satisfies` 일치)                                                                                                                                                                |
| `apps/mobile/tests/web-html-*.test.ts(x)` _(신규 시험 추가)_                | PC 저장 동일성, 복제·이동·서식 단위/화면 시험, 끌기 판정 시험                                                                                                                                                                         |

### 공용 파일 검토 (`docs/plans/mobile-v2/README.md`의 "나란히 하지 않는 것" 대조)

- **`apps/mobile/src-tauri/src/commands/html.rs`**: **고치지 않음.** V1(마인드맵)과 충돌 없음.
- **PC 파일(`apps/html/**`)**: **고치지 않음.** `document/ops.ts`, `document/parse-map.ts`, `document/patch.ts`, `document/move-target.ts`, `document/background-style.ts`, `document/image-style.ts`, `document/float-position.ts`, `document/insert-presets.ts`를 상대 경로로 읽기만 한다.
- **`apps/mobile/src/renderer/ds/`**: **고치지 않음.** 이미 있는 `EditBar`, `Button`, `IconButton`, `ChoiceGroup`, `Swatch`, `Stepper`, `ActionTiles`, `SwitchRow`, `Icon`과 `components/Sheet.tsx`를 그대로 쓴다.
- **`apps/mobile/src/renderer/shell/EditorShell.tsx`** _(조건부 — Q4 선택지 A 승인 시에만)_:
  - 바꿀 곳: `EditorQuickActionItem` 인터페이스(약 75~97행)에 `readonly disabled?: boolean` 1줄 추가, `barItem()`(271행)과 `sheetTile()`(286행)에서 `disabled: item.disabled` 전달(총 3줄).
  - 까닭: 맨 위/맨 아래 요소에서 `[위로]`·`[아래로]` 단추를 회색 비활성화로 표시하기 위함(`ds/EditBar.tsx`는 이미 `disabled`를 지원함).
  - README의 "나란히 하지 않는 것"과 겹치지 않으나 공용 셸 파일이므로 Q4 승인 시 별도 커밋으로 분리한다. Q4 선택지 B를 고르면 공용 파일 변경은 **0건**이다.

---

## 5. 새 의존·권한·외부 전송·문서 형식

- **새 의존 (npm·Rust·Kotlin·Swift)**: **없음.** (이미 설치된 `parse5`, `@genoffice/ui`, PC `apps/html` 순수 TS 모듈만 사용)
- **새 OS 권한**: **없음.**
- **기기 밖으로 나가는 데이터**: **없음.** (모든 편집은 기기 메모리 안 원문 문자열에서만 동작. AI 기본 꺼짐 유지)
- **새 문서 형식 등록**: **없음.** (`.html`·`.htm`은 1판 T4에서 이미 등록됨)

---

## 6. 시험 계획과 실기기 확인 항목

### 자동 시험 (구현 단계에서 추가)

1. **연산·PC 동일성 시험 (`tests/web-html-v2-ops.test.ts`)**
   - 복제(`compileDuplicate`): 일반 요소·줄 전체 요소·인라인 요소·구조 요소(`html`/`head`/`body`) 거절·원본 나머지 바이트 무변경 확인.
   - 위·아래 옮기기(`compileMoveStep`): 형제 간 이동, 첫/끝 자리에서 부모 밖으로 이동, `li`·`tr`·`td`의 부모 경계 유지(`TABLE_LIST_PARTS`), `moveTarget` PC 결과와 바이트 일치.
   - 지정 위치 이동(`compileMoveTo`): `before`·`after`, 자기 자신·자손으로 이동 거절.
   - 서식(`compileStyleEdit`, `compileAttrEdit`): 글자·배경(그라디언트 위 `background-image: none` 포함)·크기·상자·그림 반전/회전/정렬(`parseImageTransform` 연속 조합)·`alt`·사용자 지정 CSS(`parseDeclarations`), 단일/이중 따옴표 `style` 속성 이스케이프 보존, 속성 제거(`null`) 시 빈 `style=""` 정리.
   - 선택 추적(`findMovedEntry`): 이동·복제·되돌리기 뒤 선택이 정확히 목표 요소를 가리키는지 확인.
   - **PC 대조 시험**: 동일 시나리오를 PC 경로와 나란히 돌려 UTF-8 + BOM/CRLF 저장 바이트가 완전히 같음을 확인.
2. **틀·스냅샷·끌기 시험 (`tests/web-html-v2-preview.test.tsx`)**
   - `<body>` 클릭 시 선택 해제.
   - `readElementSnapshot`이 `rgb(...)`/`rgba(..., 0)`/소수 px/`<img>` 속성을 PC `inspector.js`와 같은 형식으로 읽는지 확인.
   - in-place 스타일 갱신 시 `<iframe srcDoc>`가 바뀌지 않고, 대상 요소의 `style` 속성만 원문과 같게 갱신되며, 되돌리기·소스 전환 뒤에도 일관되는지 확인.
   - 끌기 판정(`dropTargetAt`): 세로 블록·flex 가로·grid·표/목록 부품(`li`는 `li`끼리만, 블록은 `<ul>`/`<table>` 바깥으로), 자기 자손 제외, 24px 가장자리 회피.
3. **화면·접근성·디자인 시스템 시험 (`tests/web-html-v2-ui.test.tsx`)**
   - 요소 선택 → 경로 띠 표시 → 조상 칩 누르기로 상위 요소 선택.
   - 편집 막대 `[서식]` → 비모달 시트 열림(390px)·오른쪽 패널 열림(840px+), `<img>` 선택 시 그림 서식 구획 전환.
   - AI 꺼짐 상태에서 AI·숨기기 항목이 전혀 그려지지 않음.
   - 뒤로 가기 순서: 서식 시트 → 선택 해제 → 편집 종료.
   - 기존 검사 전체 통과: `tests/ds-guard.test.ts`, `tests/i18n-bundles.test.ts`, `npm run check:theme-colors`, `npm run check:english-comments`, `npm run typecheck -w @genoffice/mobile`.

### 실기기(Android·iOS)에서만 볼 수 있는 것

- **스크립트를 막은 iframe 안의 터치·포인터 전달**(특히 실제 iPhone WKWebView, `findings.md` 기록 항목):
  - 부모가 `frameDocument`에 붙인 `click`·`pointerdown`·`pointermove`가 WKWebView에서 정상 도달하는지, 끌기 손잡이 조작 중 페이지 스크롤(`touch-action: none`)이 확실히 잠기는지.
- **확대(두 손가락 핀치 `style.zoom`) 상태에서의 좌표 정합성**:
  - 확대된 HTML 문서에서 선택 상자, 끌기 손잡이, 놓을 자리 삽입선(3px), `elementsFromPoint` 좌표가 Android WebView와 iOS WKWebView 양쪽에서 어긋나지 않는지.
- **비모달 서식 시트가 열린 상태에서 가상 키보드 겹침**:
  - 너비·높이 숫자 칸이나 대체 글·사용자 지정 CSS 칸을 눌렀을 때 시트가 키보드 위로 올라오고(`--m-kb`) 입력 칸이 가려지지 않는지.
- **긴 HTML 문서에서 `srcDoc` 재로드(이동·복제) 직후 스크롤 복원**:
  - 외부 이미지나 웹폰트가 늦게 불러와지는 페이지에서 스크롤이 튀지 않는지.
- **어두운 테마 + OS 글자 크기 200%**:
  - 어두운 서식 시트 위 검정/흰색 색 견본 둘레 대비, 경로 띠와 막대 단추의 48px 터치 영역과 줄 바꿈.

---

## 7. 주인 결정 (확정, 2026-12-02)

- **Q1 → B안 확정**: 눌러 고르기 + 막대의 `[위로][아래로]` 단추 + 선택 상자의 48px 끌기 손잡이(`⋮⋮`)로 자유 위치 이동(가장자리 24px 회피, 위/아래 자동 스크롤).
- **Q2 → A안 확정**: 글자·상자·크기·그림 서식(PC 핵심 전체) + 접힌 `[고급]` 사용자 지정 CSS 한 줄(`parseDeclarations`).
- **Q3 → A안 확정**: 요소를 복제한 직후 새로 만든 복제본을 선택하고 그 자리로 스크롤.
- **Q4 → A안 확정**: 공용 `EditorShell.tsx`의 `EditorQuickActionItem`에 `disabled?: boolean`을 추가(공용 파일 변경은 별도 커밋으로 분리).
- **Q5 → 권장안 확정**: 단일 요소 선택만 지원(다중 선택 제외), 미리보기 빈 바탕(`<body>`)을 누르면 선택 해제.
- **서식 연타 되돌리기 묶기 규칙**: 같은 요소(`start`·`tag`)에 같은 스타일 속성 묶음을 `800ms` 안에 연달아 고치면(예: 글자 크기 `+`·`-` 연타, 안쪽 여백·모서리·불투명도 조절) 최초 변경 전 원문을 되돌리기 1단계로 유지한다. 다른 요소·다른 속성·다른 편집·되돌리기/다시 실행·`800ms` 경과 뒤에는 새 되돌리기 단계를 쌓는다. (저장·복구 사본·AI·내보내기는 항상 즉시 최신 원문을 본다.)

---

## 8. 일의 크기와 병목

- **규모**: 에이전트 작업 공간 **1개**, 예상 시간 **약 1.5~2.5일** (Q1 B안 기준; A안이면 약 1일).
  - 1단계 (0.5일): `htmlElementEdit.ts` 연산 확장(복제·이동·서식·선택 추적) + `htmlComputedStyle.ts` + PC 바이트 동일성 시험.
  - 2단계 (0.5~0.7일): `HtmlBreadcrumbBar`, `HtmlStyleSheet`(일반·그림, 비모달 시트 + 840px+ 오른쪽 패널), in-place 스타일 반영 + 스크롤 복원, 22개 언어 문구·아이콘.
  - 3단계 (0.5~0.8일): (Q1 B안 시) `htmlDragDrop.ts` + `HtmlPreviewFrame` 겹침 층 손잡이/삽입선/자동 스크롤 + 화면·접근성 시험.
  - 4단계 (0.3일): 390px·820px·840px+ 밝게/어둡게 확인, 전체 검사(`ds-guard`, `i18n-bundles`, `theme-colors`, `typecheck`).
- **병목과 주의점**:
  1. **iOS WKWebView 실기기 확인**: 스크립트를 막은 iframe 안의 터치·포인터 끌기와 `style.zoom` 좌표 정렬은 데스크톱 Chromium이나 jsdom에서 완전히 검증할 수 없어 실기기 확인이 필수다.
  2. **in-place 스타일 반영과 `style` 속성 일치**: PC는 `pendingStyles` 600ms 디바운스 후 `inPlace` 커밋을 쓰지만, 모바일은 즉시 Patch를 적용하면서 DOM의 `style` 속성을 원문과 맞추는 편이 복구 사본·저장 안전성이 높다. 다만 연타(`+`/`-`) 시 undo 스택이 지나치게 쌓이지 않도록 짧은 시간 안의 같은 속성 연속 조정 묶기 정책을 단위 시험으로 단단히 잡아야 한다.
  3. **22개 언어 문구**: 새로 추가되는 약 35~45개 `webHtml…` 키를 22개 언어에 정확히 번역·검증해야 한다(PC `apps/html/src/renderer/i18n/app/*.ts`에 이미 22개 언어 번역이 있는 용어가 많아 재사용 가능).
