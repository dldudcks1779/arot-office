# DSN — 모바일 1판 디자인 시스템 (토큰 층·공용 부품·쓰는 규칙)

상태: **앞 단계 끝(2026-11-26)** — 토큰 층, 토큰 파일 나누기, 공용 부품 `ds/`, 지키는 시험. **뒤 단계**(화면 갈아끼우기)는 **2판 바탕에서 끝났다(2026-12-01, 가지 `feat/mobile-v2-base`, main에 없음)**. 모든 화면이 부품을 쓰고 허용 목록이 없다. 11-26 뒤 휴대폰 의견으로 바뀐 곳은 지금 화면에 맞춰 이 문서를 고쳤다(결정 [0193](../../tracking/decisions/0193-mobile-v2-base-floating-row-and-test-app.md)).

확정 디자인 시스템([mobile-design-system.md](../mobile-design-system.md), 결정 0180)을 바꾸지 않고 그 위에 쌓는다. 점검 근거는 390·820·1280px, 밝게·어둡게 미리보기 한 바퀴(11-26)다.

## 왜

트랙 여섯은 색·글자·간격 토큰을 잘 지켰다. 직접 색 0건, 직접 글자 크기도 사실상 0건이다. 그런데 같은 역할의 화면 조각이 트랙마다 다른 모양이 되었다.

- 고른 것 표시가 다섯 가지다(채움, 두꺼운 테두리, 바깥 고리, 파란 테두리, 흰 고리).
- 선 아이콘 크기가 열다섯 가지다(14~38px).
- 빈 상태가 네 모양이다.
- 보기 도구와 쪽 표시가 세 가지다.
- 누를 영역이 48px에 못 미치는 곳이 여섯 군데다(저장 상태 15px, 거르개 칩 32px, 스위치 24px, AI 보내기 38px, [편집]·[완료] 40px, 선택 상자 36px).
- 도구 탭은 좌우 여백이 0이다.
- 설정 탭이 다른 화면으로 열려서 태블릿에서 레일이 사라진다.
- 말풍선이 편집 막대와 AI 입력칸을 가린다.
- 넓은 창에서 줄 길이에 제한이 없다.

## 확정 시스템과 다르게 푼 곳 (주인 승인 11-26)

| 무엇                     | 확정 시스템                    | 여기서                                                                                                                                                                                              |
| ------------------------ | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 주 동작 색(3.6)          | 껍데기 강조색 = 파랑           | 채움 단추·스위치 켬·[+]·빈 상태 주 단추는 PC와 같은 진한 색(`--m-primary`). 파랑(`--m-accent`)은 지금 위치(탭·레일)와 바 안 글 단추에만                                                             |
| 보기 모드 아래 도구(5.6) | EPUB·PPT는 "아래 막대"         | 떠 있는 줄 하나(`FloatingRow`): 쪽 알약(`PageIndicator`)은 시작 쪽, 보기 도구(`FloatingTools`, 원형과 글자 알약)는 끝 쪽. 840px 이상은 보기 도구가 머리 줄에 있다. **주인 11-26, 결정 0193로 고침** |
| 넓은 창                  | (정하지 않음)                  | 840px 이상에서 한글 읽기·마크다운·EPUB 스크롤은 최대 `--m-measure`(40rem), 홈·폴더·도구·설정은 최대 `--m-content-max`(720px)로 가운데. HTML은 제한 없음, 워드 읽기·편집은 70ch(결정 0193)           |
| 편집기별 강조색(3.6, D4) | 편집기는 PC 그 편집기의 강조색 | **이번에는 넣지 않는다.** 모든 편집기가 `--m-accent` 하나를 쓴다(남은 것 1)                                                                                                                         |
| 설정 탭                  | 홈 아래 탭의 하나              | 홈 탭 안에 그려서 레일·아래 탭이 남고, 뒤로 가기는 직전 탭으로 간다. 편집 화면에서 들어올 때와 홈에 탭이 하나도 없을 때만 뒤로 가기 화면                                                            |

## 토큰 파일

`styles/mobile-tokens.css`는 가져오기 목록이다. 첫 줄은 `@genoffice/ui/tokens.css`이고, 그 뒤 열한 파일을 원래 순서대로 가져온다. 순서를 바꾸면 겹침 순서가 바뀐다. 나누기 전후로 빌드한 CSS는 바이트까지 같았다.

| 순서 | 파일                    | 든 것                                                                                                                        | 뒤 단계에서 고치는 쪽 |
| ---- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| 1    | `styles/m-tokens.css`   | `:root` 토큰, 기본 요소 규칙                                                                                                 | 디자인 시스템         |
| 2    | `styles/m-layout.css`   | 전체 높이 화면 틀, 공용 단추(`mobile-btn-*`, `mobile-icon-btn`, `mobile-touch-btn`)                                          | 디자인 시스템         |
| 3    | `styles/m-home.css`     | 홈 카드·최근 목록, 공용 `mobile-card`·`mobile-section-title`·`mobile-section-heading`·`mobile-empty-state`·`mobile-list-row` | T6 자리               |
| 4    | `shell/shell.css`       | 편집 껍데기, 아래 서식 막대                                                                                                  | 셸                    |
| 5    | `styles/m-sheet.css`    | 하단 시트·확인 창, `mobile-menu-row-btn`                                                                                     | 디자인 시스템         |
| 6    | `styles/m-ai.css`       | AI 창                                                                                                                        | T7 자리               |
| 7    | `styles/m-settings.css` | 설정 조작부, `mobile-set-*`, `mobile-switch`                                                                                 | T6 자리               |
| 8    | `shell/editors.css`     | 마크다운·한글 편집기 틀, `mobile-spinner`                                                                                    | 셸                    |
| 9    | `styles/m-system.css`   | 누를 영역, 창 크기 구분, 움직임 줄이기, 시트 멈춤                                                                            | 디자인 시스템         |
| 10   | `shell/appbar.css`      | 상단 바, 알림 동작, 서식 판                                                                                                  | 셸                    |
| 11   | `shell/hwp-sheets.css`  | 한글 흐름 보기, 메모·선택지·문서 점검 시트, `mobile-choice-btn`                                                              | 셸                    |

공용 클래스는 이름은 공용이지만 화면 절 파일 안에 있다(3·7·8·11). `shell/*.css`는 S0이 막아 둔 `shell/**` 아래라 주인 승인(11-26)으로 만들었다.

## 더한 토큰 (`styles/m-tokens.css`)

이름이 약속이고 숫자는 조정 가능한 기본값이다. 색은 `packages/ui` 토큰을 `var()`로만 가리키므로 밝게·어둡게·시스템 따르기를 따로 적지 않는다.

| 묶음           | 토큰                                                             | 값                                                                                 | 쓰임                                                                                                                                                 |
| -------------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 선 아이콘 크기 | `--m-icon-s` / `-m` / `-l` / `-xl`                               | 16 / 20 / 24 / 32px                                                                | s 줄 안 보조(칩·배지), m 모든 바·막대·목록 줄, l 떠 있는 단추, xl 빈 상태·첫 실행. 기준은 `ds/sizes.ts`의 `ICON_SIZE`이고 토큰은 그 거울이다         |
| 선 굵기        | `--m-icon-stroke`                                                | 1.85                                                                               | 크기마다 바꾸지 않는다                                                                                                                               |
| 높이           | `--m-btn-h` / `--m-control-h` / `--m-row-h`                      | 48 / 48 / 56px                                                                     | 단추 / 입력·선택 상자 / 한 줄 줄. 바 안 글 단추의 보이는 높이는 기존 `--m-icon-btn`(40), 칩은 기존 `--m-control-s`(32). 누를 영역은 늘 `--m-hit`(48) |
| 주 동작        | `--m-primary` / `--m-on-primary`                                 | `--color-btn-primary` / `--color-btn-primary-text`                                 | 채움 단추·스위치 켬·[+]·빈 상태 주 단추                                                                                                              |
| 지금 위치      | `--m-current`                                                    | `var(--m-accent)`                                                                  | 지금 탭, 목차 지금 장, PPT 지금 슬라이드                                                                                                             |
| 고른 것        | `--m-selected-bg` / `-fg` / `-ring` / `-ring-w` / `-border`      | `--active-bg` / `--text-primary` / `--color-btn-primary` / 2px / `--border-strong` | 규칙 1                                                                                                                                               |
| 그림자         | `--m-elev-0` … `-3`                                              | `none` / `--shadow-sm` / `--shadow-menu` / `--shadow-modal-strong`                 | 0 바·막대·카드, 1 떠 있는 단추·알약, 2 붙은 메뉴·말풍선, 3 시트·확인 창                                                                              |
| 폭             | `--m-measure` / `--m-content-max`                                | 40rem / 720px                                                                      | 본문 글 / 목록·설정·도구 화면(840px 이상)                                                                                                            |
| 떠 있는 줄     | `--m-floating-bottom` / `-inset` / `-h` / `--m-floating-tools-w` | 아래 안전 영역 + 16px / 16px / 48px / 0                                            | 떠 있는 도구와 쪽 표시의 자리. 2판 바탕부터 `FloatingRow`가 읽는다(`--m-floating-tools-w`는 이제 쓰는 곳이 없다)                                     |
| 겹침(쪽 안)    | `--m-z-page-1` … `-5`                                            | 1 … 5                                                                              | 지금 쪽 위 겹침층의 숫자를 그대로 이름으로. 바꿔도 쌓이는 순서는 같다                                                                                |
| 겹침(화면)     | `--m-z-floating` / `--m-z-tip`                                   | 15 / 60                                                                            | 떠 있는 도구·쪽 표시 / 말풍선(시트·확인 창 위)                                                                                                       |

## 쓰는 규칙

1. **고른 것은 두 모양뿐이다.**
   - 목록 줄·칩·메뉴 줄·탭 안 선택은 바탕 `--m-selected-bg`와 글 `--m-selected-fg`. 칩은 테두리 `--m-selected-border`도 쓴다.
   - 선택지 타일과 칸 나눔은 안쪽 고리(`--m-selected-ring-w` `--m-selected-ring`).
   - 색 견본은 바깥 고리. 고르지 않은 견본에도 1px 둘레가 있어 어두운 시트 위 검정 견본이 보인다.
   - "지금 열린 것"은 고른 것과 따로 `--m-current`와 `aria-current`로 나타낸다.
   - 색만으로 알리지 않는다. `aria-pressed`·`aria-checked`·`aria-selected`·`aria-current` 중 맞는 것을 단다.
2. **선 아이콘은 네 크기만 쓴다.** 숫자 대신 크기 이름(`<Icon size="m">`, 숫자를 받는 아이콘 함수에는 `iconPx('m')`)을 쓰고, 같은 역할은 같은 크기다. 형식 그림(`DocTypeIcon`)과 제품 아이콘(`IeumAppIcon`)은 그림이라 제외한다.
3. **누를 영역은 48×48 이상, 서로 8px 이상 떨어진다.** 스위치가 있는 설정 줄은 줄 전체가 누를 영역이다. 저장 상태 글도 48 높이다.
4. **탭 화면 머리(`ScreenHeader`)는 하나다.** 제목·설명 한 줄·오른쪽 동작으로 이뤄진다. 좌우 여백은 600px 미만 16px, 그 이상 24px이고, 840px 이상에서는 `--m-content-max` 안에서 가운데에 둔다.
5. **설정 묶음(`SettingsGroup`)의 머리는 카드 밖에, 설명은 카드 아래에 둔다.** 첫 묶음에도 머리가 있다. 줄 높이는 한 줄 `--m-row-h`, 두 줄 `--m-list-item-h`다.
6. **빈 상태(`EmptyState`)는 한 모양이다.** 아이콘(xl)·제목·설명·주 단추 하나·보조 단추 하나로 이뤄진다. 화면에서는 점선 카드, 시트 안에서는 테두리 없이 그린다.
7. **단계 화면의 주 단추는 아래 고정 줄(`StickyActions`)에 둔다.** 첫 실행, PDF 도구의 [다음]·[실행]이 그렇다. 보조 동작은 같은 줄의 선·글 단추나 머리 오른쪽에 둔다.
8. **진행 표시는 세 부품이다.**
   - `Spinner`: 300ms가 넘을 때만 보인다.
   - `LinearProgress`: 시트·단계 화면 안에서 [멈추기]와 함께 쓴다. 양을 모르면 흐르는 막대로 그린다.
   - `DocSkeleton`: 문서 열기가 300ms를 넘으면 쪽 모양 자리표시를 보인다.
9. **더보기·문서 메뉴(`ActionList`)는 모든 줄에 아이콘이 있다.** 아이콘이 없는 줄은 그려지지 않는다. 다른 회사 로고·앱 아이콘은 쓰지 않는다.
10. **상단 바 이름은 가운데를 줄이고 확장자를 남긴다.**
11. **쪽 알약(`PageIndicator`)은 시작 쪽, 보기 도구(`FloatingTools`)는 끝 쪽에 둔다.** 자리·넘침·숨김은 `FloatingRow`가 정하고 화면은 알리기만 한다([디자인 시스템 5.15](../mobile-design-system.md)). 840px 이상에서는 보기 도구가 머리 줄에 있다.
12. **말풍선은 한 화면에 하나다.** 시트·확인 창·AI 창·키보드가 열려 있거나 다른 말풍선이 떠 있으면 미룬다(`canShowTip`). 막대·입력칸·주 단추를 가리는 자리에는 띄우지 않는다(`pickTipBox`가 null이면 띄우지 않음).
13. **넓은 창(840px 이상)에서 본문 글은 `--m-measure`, 목록·설정·도구 화면은 `--m-content-max`로 가운데에 둔다.** HTML은 제한하지 않고, 워드는 70ch다. 한글 흐름 보기의 좌우 여백은 0이 되지 않는다.
14. **그림자는 `--m-elev-*`만 쓴다.** 바·막대·카드에는 그림자가 없다. 번짐 없는 고리(`[inset] 0 0 0 Npx var(…)`)는 테두리 대용이라 허용한다. 반투명 면은 쓰지 않는다.
15. **강조 띠(왼쪽 색 막대 등)를 넣지 않는다.**
16. **겉모습은 하나다.** 토큰과 부품에 `ios`·`android` 갈래를 두지 않는다.

## 공용 부품 (`apps/mobile/src/renderer/ds/`)

부품은 글을 갖지 않는다. 이름·설명·단추 글은 부르는 쪽 트랙이 자기 문구 묶음에서 넘긴다. 기존 공용 클래스가 있는 것은 그 클래스를 그리고, 새 모양은 `ds/ds.css`의 `ds-*` 클래스에만 둔다(이 파일을 실어도 기존 `mobile-*` 모양은 바뀌지 않는다). `ds/index.ts`를 가져와야 `ds.css`가 묶음에 들어간다.

| 부품                                                                                                           | 그리는 것                                                                                                                                                              | 상태·접근성                                                                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Icon`, `iconPx`, `ICON_SIZE`                                                                                  | `SvgIcon` + 크기 이름                                                                                                                                                  | 장식 `aria-hidden`                                                                                                                                                                                                         |
| `Button`                                                                                                       | `mobile-touch-btn` + `mobile-btn-primary`/`secondary`/`ghost`/`danger-text`                                                                                            | 기본·눌림·끔·기다림(`aria-busy`, 폭 유지, 돌림표), 켜고 끄면 `aria-pressed`. 긴 글은 줄을 바꾼다                                                                                                                           |
| `IconButton`                                                                                                   | `mobile-icon-btn`(둥근 모양 `ds-icon-btn-round`)                                                                                                                       | 이름 필수, 토글이면 `aria-pressed`                                                                                                                                                                                         |
| `Chip`                                                                                                         | `home-frame-chip` + 누를 영역 48                                                                                                                                       | `aria-pressed`                                                                                                                                                                                                             |
| `ChoiceGroup`                                                                                                  | `mobile-choice-btn` 타일·칸 나눔                                                                                                                                       | `radiogroup`/`radio`, `aria-checked`, 화살표로 옮김, 끈 타일 건너뜀. `layout`(`grid`·`row`·`pair`), `tiles`(타일 폭). `activation="manual"`은 화살표로 초점만 옮긴다. **고르면 문서가 바로 바뀌는 묶음은 `manual`을 쓴다** |
| `Swatch`                                                                                                       | 문서 색 견본                                                                                                                                                           | 색 이름, `aria-pressed`. `showLabel`이면 이름을 보인다                                                                                                                                                                     |
| `Switch`, `SwitchRow`                                                                                          | `input[type=checkbox][role=switch].mobile-switch`, 줄은 `label.mobile-set-row`                                                                                         | 켬·끔·끔(누를 수 없음)                                                                                                                                                                                                     |
| `SettingsGroup`                                                                                                | `h2.mobile-section-heading` + `.mobile-set-card`(줄이 곧바로 아래) + 설명                                                                                              | S0 설정 시험의 모양 그대로                                                                                                                                                                                                 |
| `ListRow`                                                                                                      | 한 줄·두 줄                                                                                                                                                            | 고름 `aria-pressed`, 지금 `aria-current`, 위험, 끔                                                                                                                                                                         |
| `ActionList`                                                                                                   | `mobile-menu-stack` + `mobile-menu-row-btn`                                                                                                                            | 기존 메뉴 줄과 같은 단추 목록, 아이콘 없는 줄은 그리지 않음                                                                                                                                                                |
| `ScreenHeader`                                                                                                 | 제목 `h1`                                                                                                                                                              | —                                                                                                                                                                                                                          |
| `EmptyState`                                                                                                   | `mobile-empty-state` + `mobile-empty-icon`                                                                                                                             | 제목 `h2`                                                                                                                                                                                                                  |
| `StickyActions`                                                                                                | 아래 고정 줄(키보드·안전 영역 위)                                                                                                                                      | —                                                                                                                                                                                                                          |
| `InlineNotice`                                                                                                 | 문서 위 알림 띠                                                                                                                                                        | `role="status"`                                                                                                                                                                                                            |
| `FloatingRow`                                                                                                  | 문서 영역. 알약과 도구의 자리·넘침·보임을 한 곳에서 정한다(판정은 순수 함수 `floatingRowLayout`·`floatingVisibility`)                                                  | 숨은 것도 낭독 순서와 초점에서 빠지지 않고, 초점이 가면 보인다                                                                                                                                                             |
| `FloatingVisibilityProvider`, `FloatingSurface`, `useFloatingSurface`, `useFloatingReporter`, `FloatingFreeze` | 편집기가 스크롤·선택·확대·누르기를 알리는 길(아래)                                                                                                                     | 듣기만 하고 이벤트를 막지 않는다                                                                                                                                                                                           |
| `FloatingTools`                                                                                                | 원형 단추와 글자 알약(`showLabel`·`shortLabel`), AI 원형(`tone="ai"`, `busy`). 나타났다 사라지는 도구는 `sizingItems`에 늘 넣어 자리를 재게 한다                       | `toolbar` 이름, 글을 숨겨도 낭독 이름은 `label`                                                                                                                                                                            |
| `PageIndicator`                                                                                                | 쪽 알약. `text`·`label`·`detail`·`icon`·`onPress`·`previous`/`next`. `row="own"`은 편집기가 따로 비운 줄(PPT), `steps="physical"`은 화면 언어를 따르지 않는 좌우(EPUB) | 가운데는 단추나 글, ‹ ›는 형제 단추. 숫자는 어느 언어에서나 왼쪽부터                                                                                                                                                       |
| `EditBar`, `EditBarButton`, `ActionTiles`                                                                      | 편집 막대(단추·켜고 끄기·펼치기·구분·끼워 넣기)와 서식·넣기 시트의 타일                                                                                                | `toolbar`, `aria-pressed`·`aria-expanded`. 눌러도 글 초점을 빼앗지 않는다                                                                                                                                                  |
| `SelectionLayer`, `SelectionHandles`, `SelectionMenu`                                                          | 한글·PDF의 선택 손잡이와 떠 있는 메뉴의 모양. 자리 계산과 동작은 편집기에 남는다                                                                                       | 손잡이마다 이름                                                                                                                                                                                                            |
| `Stepper`                                                                                                      | −/값/+                                                                                                                                                                 | 값 이름, 최소·최대에서 끔(`max`는 없어도 됨)                                                                                                                                                                               |
| `PageThumbGrid`                                                                                                | 쪽·슬라이드 미리보기 격자                                                                                                                                              | 지금 쪽 `aria-current`                                                                                                                                                                                                     |
| `PageThumbList`                                                                                                | `PageThumbGrid`의 긴 문서판. 보이는 줄만 만들고, 지금 쪽을 따라가고, 사람이 미는 동안은 그대로 둔다(결정 0264)                                                         | 목록 이름, 칸마다 몇 번째인지, 지금 쪽 `aria-current="page"`, Tab은 한 번이고 화살표로 옮긴다                                                                                                                              |
| `Spinner`, `LinearProgress`, `DocSkeleton`                                                                     | 진행. 자리표시가 이어질 때는 `DocSkeleton`의 `since`로 연 때부터 한 번만 기다린다                                                                                      | `progressbar`, 자리표시는 `status`, 300ms 지연                                                                                                                                                                             |
| `canShowTip`, `pickTipBox`                                                                                     | 말풍선 자리 판정                                                                                                                                                       | —                                                                                                                                                                                                                          |

**떠 있는 줄의 약속.** 공통 틀(`shell/EditorShell.tsx`)이 문서 영역을 `FloatingVisibilityProvider`와 `FloatingRow`로 감싸고 보기 도구를 그린다. 편집기는 그 안에서 `PageIndicator`만 그리고 자리를 계산하지 않는다. `EditorKind`에는 자리를 더하지 않는다. 문서 끝에 비울 자리는 CSS `var(--ds-floating-reserved, 0px)`이나 틀(iframe) 문서를 위한 `useFloatingRow().reservedPx`로 읽는다. 화면 표시에만 쓰고 문서에는 넣지 않는다.

**떠 있는 줄에 알리기.** 스크롤하는 보기 화면은 아래 하나를 쓴다. `FloatingVisibilityProvider` 밖에서는 아무 일도 하지 않는다.

- `useFloatingSurface(ref, options, active)`: 스크롤하는 요소를 지켜본다. 셸을 스스로 그리는 편집기는 셸의 자식으로 `<FloatingSurface target={ref} … />`를 둔다.
- `useFloatingReporter().attach(요소나 틀 문서, options)`: 같은 출처 iframe의 문서를 지켜볼 때 쓴다. 떼는 함수를 돌려준다. 붙이면 보이는 상태로 시작한다.
- `options`: `nested`(안쪽 상자의 스크롤도 셈), `progress`(나아가는 방향이 위에서 아래가 아닐 때, 세로쓰기 EPUB), `selection: 'reported'`(선택을 편집기가 `selecting()`으로 알림), `isBlank`(빈 곳인지, 링크·단추·`data-own-tap`은 이미 빈 곳이 아님), `onDoubleTap`(한 번 누르기는 기다리지 않음).
- 코드로 스크롤하기 **바로 전에** `programScroll()`을 부른다(찾기, 목차, 쪽 이동, 읽던 자리). 이벤트 없이 크기가 바뀌면 `refresh()`, 두 손가락 확대는 `zooming(true/false)`.
- 스스로 스크롤을 그리는 보기(엑셀 격자)는 `scrolled({ delta, fromStart, fromEnd })`, 쪽을 넘기는 책은 아무것도 붙이지 않고 `toggle()`을 쓴다.
- 시트·확인 창·메뉴(`role`이 `dialog`·`alertdialog`·`menu`)가 열려 있으면 저절로 멈춘다. 대화 상자가 아닌 찾기 막대는 문서 영역 안에 `<FloatingFreeze active />`를 둔다. iframe 안에서 열린 층은 저절로 멈추지 않는다.
- 거리와 시간은 `FLOATING_TUNING`(`ds/floatingVisibility.ts`) 하나에 있다.

## 지키는 시험

- `apps/mobile/tests/ds-guard.test.ts` — 화면 코드 전체를 훑는다.
  - (a) 선 아이콘(대문자로 시작하는 부품)에 숫자 크기를 적으면 위반이다(`size={20}`, `size="20"`, 여러 줄 포함). 식, HTML 요소(`<input size>`), `data-size`는 위반이 아니다. `ds/` 안도 검사한다.
  - (b) z-index는 토큰(`auto`·`0`·`-1`은 허용), 그림자는 `--m-elev-*`이거나 번짐 없는 고리여야 한다.
  - (c) 고른 상태 규칙(`[aria-pressed='true']` 등, `:not(…)` 안은 빼고 본다)의 바탕·글·테두리(`border` 묶음 포함)·고리 색이 고른 것·지금·주 동작 토큰만 써야 한다. 스위치 `:checked`는 대상이 아니다.
  - 앞 단계 때 있던 허용 목록(선 아이콘 46, 겹침·그림자 19, 고른 것 11)과 병합 때의 고정 목록은 2판 바탕에서 모두 비우고 파일째 지웠다. `tests/ds-guard/`에는 비교 도구(`lib/pins.ts`)만 남았고, 화면 묶음의 목록 파일이 다시 생기면 실패한다. 새 파일도 처음부터 검사받는다.
- `apps/mobile/tests/ds-components.test.tsx` — 부품의 상태·접근성, `ICON_SIZE` = `--m-icon-*`, `ds.css`는 `ds-*`만, 움직임 줄이기·줄 바꿈 규칙, `ds/`의 가져오기(React, 자기 파일, `svgIcon`만).
- `apps/mobile/tests/ds-floating-row.test.tsx`(자리와 넘침), `ds-floating-visibility.test.tsx`(숨김과 보임), `floating-shell.test.tsx`·`floating-editors.test.tsx`·`sheets-floating.test.tsx`·`web-html-floating.test.tsx`(화면 연결), `ds-shell.test.tsx`·`ds-home.test.tsx`·`ds-readers.test.tsx`.

## 뒤 단계에서 한 일 (2판 바탕)

아래 표는 11-26의 계획이다. 모두 2판 바탕에서 끝났다(2026-12-01). 워드와 엑셀도 함께 바꿨다. 계획과 달라진 것은 결정 0193에 있다.

| 순서 | 자리                 | 할 일                                                                                                                                                                                                                                                                       |
| ---- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | 공용 클래스          | `mobile-btn-*`, `mobile-switch`, `mobile-choice-btn`, `mobile-empty-state`, `mobile-card`, `mobile-section-title`, `mobile-list-row`를 새 토큰으로 다시 그린다(고른 것·높이·그림자·단추 전환 120ms)                                                                         |
| 2    | 셸·한글(승인된 파일) | 상단 바 이름 가운데 말줄임·저장 상태와 [편집]·[완료] 누를 영역 48, 보기 도구 `FloatingTools`, 더보기 "문서 점검" 아이콘, 흐름 보기 좌우 여백·`--m-measure`, 한글 열기 `DocSkeleton`, 메모·쪽 번호·문서 점검 시트 부품화. 커밋 글에 `approved out-of-track edit`             |
| 2    | T6 홈·설정           | 칩 누를 영역, 탭 화면 머리, 설정 묶음 규칙·`SwitchRow`·선택 상자 48, `EmptyState`, 읽기 전용 띠 `InlineNotice`, 첫 실행 다시 배치(아래 고정 주 단추·단계 점, 권한 창 없음 그대로), 말풍선 규칙, 새 문서 카드 이름 "새 ○○"(22개 언어), 설정을 홈 탭 안으로(`App.tsx` 승인됨) |
| 2    | T2 PDF               | 고른 것 표시, 색 견본 `Swatch`, 쪽 알약·맞춤 단추, z-index → `--m-z-page-N`, 아이콘 크기                                                                                                                                                                                    |
| 2    | T3 PDF 도구          | 도구 탭 머리·여백, `StickyActions`, `EmptyState`, `LinearProgress`                                                                                                                                                                                                          |
| 2    | T4 HTML·마크다운     | 더보기 줄 아이콘, 시트 선택 표시, HTML 편집 막대 배치, 본문 폭                                                                                                                                                                                                              |
| 2    | T5 EPUB·PPT          | `FloatingTools`·`PageIndicator`, 읽기 설정 `ChoiceGroup`, 지금 장·슬라이드 `--m-current`, `DocSkeleton`, 본문 폭, 제목 규칙                                                                                                                                                 |
| 2    | T7 AI                | AI 창 `EmptyState`, 보내기·입력칸 48, 모델 고름, 설정 AI 절                                                                                                                                                                                                                 |
| 3    | 마무리               | 빠진 토큰·부품 더하기, `mobile-filter-pill`(쓰는 곳 없음) 지우기, 허용 목록 비우기, `apps/mobile/AGENTS.md` 절, 390·820·1280 밝게·어둡게 전후 그림 비교                                                                                                                     |

## 남은 것

1. **편집기별 강조색**(확정 시스템 3.6·D4)이 없다. PC 편집기 강조색을 옮기려면 세 테마 값을 새로 정해야 하고 `packages/ui`를 건드릴 수 있어 이번에 넣지 않았다.
2. **기기에서 볼 것**:
   - 칩·스위치 줄의 실제 누를 영역
   - 어둡게에서 켠 스위치와 검정 색 견본 둘레의 대비
   - 글자 크기 200%에서 칩·선택지·아래 고정 줄의 줄 바꿈
   - 키보드가 뜰 때 아래 고정 줄의 자리
3. **실제 iPhone**: 스크립트를 막은 틀(HTML·EPUB)의 누르기와 스크롤 알림([findings](../../tracking/findings.md)).
