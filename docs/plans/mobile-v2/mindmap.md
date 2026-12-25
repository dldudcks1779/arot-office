# 모바일 2판 V1 — 마인드맵 편집기 설계

상태: **설계 승인·구현 진행(2026-12-02).** 주인 답(Q1~Q6 모두 A, `.xmind` 문서 형식 등록 승인, 새 외부 의존 없음)을 반영해 구현한다. 실기기 확인(M0)은 조율 세션이 에뮬레이터로 진행한다.

근거 문서: [모바일 기능 범위](../mobile-scope.md), [모바일 디자인 시스템](../mobile-design-system.md), [DSN](../mobile-v1/DSN.md), [모바일 2판 계획](README.md), 결정 [0180](../../tracking/decisions/0180-mobile-scope-and-design-system.md)·[0193](../../tracking/decisions/0193-mobile-v2-base-floating-row-and-test-app.md)·[0194](../../tracking/decisions/0194-mobile-v2-track-owner-decisions.md), PC 마인드맵(`apps/mindmap/AGENTS.md`) 및 파일 엔진(`packages/xmind-engine/AGENTS.md`).

---

## 1. 목적과 범위

### 목적

휴대폰과 태블릿에서 `.xmind` 마인드맵 파일을 열고, 보고, 손가락으로 고치고, 원본을 잃지 않은 채 저장·내보내기·발표까지 한 앱 안에서 끝낸다. 파일 해석·저장 엔진(`@genoffice/xmind-engine`)과 지도 그리기 엔진(`mind-elixir@5.15.1` + PC `apps/mindmap`의 그리기·맞추기 코드)을 PC와 그대로 함께 써서, **PC와 모바일이 같은 문서를 같은 모양으로 열고 같은 바이트 규칙으로 저장**하게 한다.

### 1단계 범위 (한다)

- **파일 열기·만들기·저장·복구**
  - 새 마인드맵 만들기(홈 새 문서 카드 `"새 마인드맵"`, `[+]` 만들기 시트, 첫 시트·중심 주제·기본 테마 `"종이"`).
  - `.xmind` 열기(파일 고르기, 최근·폴더·즐겨찾기, 다른 앱에서 열기·공유로 받기).
  - 열기 5결과(`ok`, `legacy-format`, `encrypted`, `unreadable`, `rejected`) PC와 동일 판정·안내. `ok`가 아닌 파일은 열지 않고 절대 쓰지 않는다.
  - 원래 파일 저장·다른 이름으로 저장(바뀐 것이 없으면 **원본 바이트 그대로**, 모르는 요소 보존).
  - 자동 복구 사본(유휴 2초·주기·백그라운드, 공용 `orderRecovery` 경로).
  - 홈·폴더 목록의 미리보기 그림(`Thumbnails/thumbnail.png` 추출, 암호 파일 제외).
- **보기와 탐색**
  - 보기 우선 열기(`EditorShell`, `mode: 'view'`).
  - 한 손가락 이동, 두 손가락 확대/축소, 화면 맞춤(`zoomFit`), 가지 접기/펴기(`+`/`−`), 모두 접기/펴기.
  - 여러 시트 전환(시트 전환 막대), 웹 링크 누르기(OS 브라우저 열기), 메모 꼬리표 누르기(읽기 전용 메모 시트).
- **터치 편집**
  - 토픽 고르기, 빠른 추가 알약(`[+ 하위]` `[+ 형제]`), 제목 고치기(두 번 누르기·`[고치기]` 단추, 한글 조합 보호), 토픽 삭제(보이지 않는 요소가 딸린 경우 확인 창).
  - 길게 눌러 가지 끌어 옮기기, 시트 추가·이름 바꾸기·삭제(마지막 시트 거절·삭제 전 확인 창), 실행 취소/다시 실행(시트별 200단계, 원본 나무 사본 복원).
  - 토픽 붙임 요소: 메모(시트에서 고치기), 라벨(쉼표 구분 입력 시트), 웹 링크(주소 입력 시트, `xmind:`·`xap:` 거절, 열리지 않을 주소 사전 안내), 그림 넣기/지우기(시스템 사진 선택 창 → PNG·JPG·GIF 10MB까지, 다른 사진 형식은 PNG로 변환해 `resources/`에 저장).
- **서식·테마·배치**
  - 글자 서식(글자 크기 `pt`, 굵게·기울임꼴·밑줄·취소선, 글자 색, 정렬, 영문 대소문자, 제목 고치는 중 선택한 글자 일부 서식).
  - 가지 선 서식(모양 6종·색·굵기·선 종류 6종, 트리/타임라인에서는 모양 잠금)과 토픽 채우기, 서식 복사·서식 지우기.
  - 요약·경계 추가/삭제 및 서식(요약 괄호 8종, 경계 모양 7종·선 색·채우기 색), 파일에 이미 있는 연결선의 제목·서식 편집(세부 범위는 9절 Q2 확인).
  - 지도 테마 96종(뼈대 4 × 색 띠 8 × 바탕 3) + 지도 전체 선 설정 2종(끝이 가늘어지는 선, 가지마다 다른 색) — 시트별 저장.
  - 배치 6종(양쪽·오른쪽·왼쪽·아래·트리·타임라인). 모르는 원래 배치는 대신 그리되 사용자가 고르기 전까지 파일 값을 유지.
- **내보내기·공유·인쇄**
  - 공유 시트: 원본(`.xmind`), 이미지(PNG, 현재 시트), PDF(현재 시트), 마크다운 개요(`.md`, 파일 전체).
  - 새 파일로 저장(`[⋯]`): PNG, SVG, 마크다운 개요(`.md`).
  - 시스템 인쇄(현재 시트, 가로 A4 한 쪽, 공용 `@genoffice/mobile-bridge/print` 3 MiB 청크 스테이징).
- **발표 모드**
  - 전체화면 레이어(상단 바·편집 막대·시트 탭 숨김, 지도 바탕색 채움, `zoomFit`, 한 번 누르면 최소 닫기/시트 넘김/맞춤 조작부 토글, 화면 꺼짐 방지 설정 연동).

### 1단계 범위 밖 (하지 않는다)과 2단계 자리

- **AI 도우미(2단계)**: 이번 범위에서 뺀다. `EditorKind.hasAi = false`로 두어 AI 단추와 AI 시트가 자리째 보이지 않는다(AI 기본 꺼짐 규칙 준수). 다만 `EditorShell`의 `aiEnabled`·`aiPanelContent` 계약과 `MapController.edit()` 단일 편집 통로를 그대로 유지해, 2단계에서 `createAiRun`만 연결하면 PC의 `mindmap-skill`과 `mm-ai-changed` 표시를 곧바로 붙일 수 있게 자리를 둔다.
- **개요 보기·개요 편집(2단계)**: `README.md`의 2단계 항목이다. 1단계에서는 넣지 않되, 보기 모드 떠 있는 줄(`FloatingTools`)과 840px 이상 머리 줄 도구 배열에 `[개요]` 전환이 들어갈 자리를 고려한다.
- **연결선 새로 그리기·곡선 손잡이 끌기(2단계)**: 두 토픽을 차례로 고르며 베지어 제어점을 끄는 터치 UX는 2단계로 둔다(기존 파일의 연결선 그리기·보존은 1단계부터 유지; Q2 확인).
- **링크 미리보기 외부 페이지 읽기**: 외부 사이트로 HTTP 요청을 보내므로 1단계에서 제외한다(전송 자료 0건 유지).
- **토픽 상자 폭 손잡이 끌기(`topic-resize.ts`)**: 마우스 호버 전제 기능이라 1단계에서 끈다. 파일에 적힌 `customWidth`는 그대로 그려지고 보존된다.
- **FreeMind·Freeplane(`.mm`) 가져오기**: 1단계 제외 권장, 2단계 후보(Q1 확인).
- **PC 전용 기능**: 이 문서로 다른 문서 만들기(모바일 생성 넘겨주기 없음), 클립보드 그림 붙여넣기·바탕화면 파일 끌어 놓기(시스템 사진 선택 창으로 대체), 고급 모아찍기/소책자 인쇄(OS 인쇄로 대체), 30초 원본 자동 저장 토글(모바일은 복구 사본 자동 + `[완료]`/상태 눌러 저장 규칙).

---

## 2. PC 기능과의 대응표

근거: `apps/mindmap/AGENTS.md`, `apps/mindmap/src/renderer/components/Toolbar.tsx`·`FormatPanel.tsx`·`ThemePanel.tsx`·`ExportMenu.tsx`.

| PC 기능                                            | 모바일 V1        | 방식 / 뺀 까닭                                                                                                                                      |
| -------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.xmind` 열기(5결과 판정)·새 지도                  | 넣음             | `@genoffice/xmind-engine` 그대로 사용. 홈 카드 `"새 마인드맵"`·파일 선택·다른 앱에서 열기                                                           |
| `.mm` 가져오기                                     | 보류(Q1)         | 1단계는 `.xmind`에 집중 권장. PC `freemind.ts`가 순수 코드라 나중에 바로 연결 가능                                                                  |
| 저장·다른 이름으로 저장·원본 바이트 보존           | 넣음             | `DocumentSession.saveBytes` 그대로 사용. 상단 바 저장 상태 눌러 저장·`[완료]` 저장                                                                  |
| 30초 복구 사본(기준선 사본, 입력 중 건너뜀)        | 모바일 방식      | 공용 `App.tsx` 복구 타이머(2초 유휴·주기·백그라운드) + `orderRecovery` + `session.recoveryBytes()`                                                  |
| 시트 탭(전환·추가·이름 바꾸기·삭제)                | 모바일 방식      | 엑셀 `SheetSwitcher`와 같은 48px 가로 밀기 시트 막대. 편집 모드에서 `+` 추가, 활성 탭 다시 누르면 이름 바꾸기·삭제 시트                             |
| 토픽 추가(하위·형제)·제목 고치기·삭제              | 모바일 방식      | 고른 토픽 아래 빠른 추가 알약(`[+ 하위]` `[+ 형제]`) + 아래 `EditBar` + 두 번 누르기 편집. 외장 키보드에서는 PC 단축키(Tab·Enter·F2·Space·Del) 지원 |
| 가지 끌어 옮기기                                   | 넣음             | `mind-elixir` 내장 터치 길게 누르기(500ms) 끌기. 실기기에서 이동·확대와 충돌 여부 먼저 검증                                                         |
| 접기/펴기·모두 접기/펴기                           | 넣음             | 토픽 끝 `+`/`−` 누르기, `[⋯]` 메뉴에 모두 접기·모두 펴기                                                                                            |
| 실행 취소/다시 실행(시트별 200단계)                | 넣음             | 편집 모드 상단 바 고정 `[↶]` `[↷]` + 외장 키보드 Ctrl/Cmd+Z·Y                                                                                       |
| 여러 토픽 고르기(Shift/Ctrl/빈 곳 끌기)            | 뺌(1단계)        | 터치에서 빈 곳 끌기는 지도 이동이다. 1단계는 단일 토픽(및 외장 키보드 선택) 중심. 다중 선택 모드는 필요 확인 후 2단계                               |
| 토픽 상자 폭 끌기(`topic-resize`)                  | 뺌               | 마우스 호버 전제. 파일의 `customWidth` 표시·보존은 그대로 유지                                                                                      |
| 글자 서식(크기·B/I/U/S·색·정렬·대소문자·일부 글자) | 모바일 방식      | `[Aa]` 비모달 서식 시트(840px 이상 오른쪽 360px 패널). `글자 \| 선` 전환 구조 PC와 동일                                                             |
| 글꼴 고르기(시스템 설치 글꼴)                      | 뺌(보존)         | 모바일 OS는 설치 글꼴 목록을 웹뷰에 내주지 않음(`mobile-scope.md` B). 파일의 글꼴은 보존하고 화면은 번들/OS 글꼴 사용                               |
| 가지 선 서식(모양·색·굵기·선 종류)                 | 모바일 방식      | 서식 시트 `[선]` 탭. 트리·타임라인에서 모양 잠금 규칙 PC와 동일                                                                                     |
| 서식 복사·서식 지우기                              | 넣음             | 서식 시트 맨 위 두 단추. 서식 복사 켜면 알림 띠("서식을 적용할 토픽을 누르세요" + `[끝내기]`)                                                       |
| 요약 추가·삭제·괄호 서식(8종)                      | 넣음(Q2)         | `[+]` 넣기 시트에서 요약 넣기, 요약 고르면 서식 시트에 괄호 모양 8종 표시                                                                           |
| 경계 추가·삭제·제목·서식(7종·선/채움)              | 넣음(Q2)         | `[+]` 넣기 시트에서 경계 넣기, 경계 누르면 서식 시트에 모양·선/채움 색 표시                                                                         |
| 연결선 표시·보존 / 새로 그리기·곡선 끌기           | 표시·보존(2단계) | 기존 연결선 표시·보존·제목/서식 편집은 유지, 새로 그리기·곡선 손잡이 끌기는 2단계(Q2)                                                               |
| 메모 패널                                          | 모바일 방식      | 보기: 메모 꼬리표 누르면 읽기 시트. 편집: `[+]` 또는 꼬리표 누르면 메모 입력 시트(닫기/저장 시 한 단계 반영)                                        |
| 라벨·웹 링크 대화 상자                             | 모바일 방식      | `[+]` 넣기 시트 → 라벨 입력 시트(쉼표 구분) / 링크 입력 시트(`safeExternalUrl` 안내, `xmind:`/`xap:` 거절)                                          |
| 링크 미리보기(외부 웹 요청)                        | 뺌               | 1단계 기기 밖 전송 0건 유지                                                                                                                         |
| 그림 넣기·지우기                                   | 모바일 방식      | `[+]` 넣기 시트 → 시스템 사진 선택 창(`pickPicture.ts` 패턴, 10MB, PNG·JPG·GIF 외 PNG 재인코딩). 지우기는 선택 토픽 메뉴/넣기 시트                  |
| 표식(우선순위·진행·깃발·별) 표시                   | 넣음             | PC `markers.ts` 그대로 표시(자체 그림). 붙이기/떼기는 PC에도 없음                                                                                   |
| 지도 테마 96종 + 가늘어지는 선·가지마다 다른 색    | 모바일 방식      | 테마·배치 시트(840px 이상 오른쪽 패널). 뼈대 4·색 띠 8·바탕 3·스위치 2, 시트별 저장                                                                 |
| 배치 6종(양쪽·오른쪽·왼쪽·아래·트리·타임라인)      | 모바일 방식      | 테마·배치 시트 맨 위 또는 `[⋯]` → 배치 선택지 6종                                                                                                   |
| 내보내기(PNG·SVG·PDF·마크다운 개요)                | 모바일 방식      | `[공유]` 공유 시트(원본·PNG·PDF·개요) + `[⋯]` 새 파일로 저장(PNG·SVG·개요)                                                                          |
| 인쇄(가로 A4 한 쪽)                                | 모바일 방식      | `[⋯]` "현재 시트 인쇄" → 공용 `@genoffice/mobile-bridge/print` → OS 인쇄(Android PrintManager / iOS AirPrint)                                       |
| 발표 모드(F5 전체화면)                             | 모바일 방식      | 보기 도구 `[발표]` 또는 `[⋯]` "발표 시작" → 전체화면 레이어 + `zoomFit` + 화면 꺼짐 방지                                                            |
| AI 창·도구 7종·스킬                                | 2단계            | `hasAi: false`. `EditorShell`과 `MapController.edit()` 자리만 확보                                                                                  |
| 이 문서로 다른 문서 만들기                         | 뺌               | 모바일에 문서 묶음 기반 생성 흐름 없음                                                                                                              |

---

## 3. 화면 흐름과 반응형 배치

### 진입 경로

1. **홈 화면**: 최근 탭 새 문서 카드 줄의 `"새 마인드맵"`(`.xmind`) 또는 오른쪽 아래 `[+]` 만들기 시트 → 새 제목 없는 `.xmind` 생성 → **편집 모드**가 아니라 공통 규칙에 따라 열되, 새 문서는 `App.tsx`의 `openLoadedSession` 규칙대로(제목 없는 새 문서는 바로 편집 가능 상태, 기존 파일은 보기 모드) 연다.
2. **파일 열기 / 최근 / 폴더 / 즐겨찾기**: `.xmind` 파일 선택 → 열기(300ms 넘으면 `DocSkeleton`) → **보기 모드**로 열림.
3. **다른 앱에서 열기 / 공유로 받기**: Android `VIEW`·`EDIT`·`SEND`, iOS `CFBundleDocumentTypes`로 수신 → **보기 모드** + "받은 파일" 알림.
4. **설정 › 편집기 켜고 끄기**: `"마인드맵"` 스위치로 켜고 끌 수 있음(`EditorKind.labelKey: 'mindmapKindLabel'`). 끄면 홈 카드·만들기 시트에서 숨고, 파일을 열려고 하면 공용 `confirmEditorOn` 확인 창이 뜬다.

### 보기 모드 (`mode === 'view'`)

- **상단 바(`EditorShell`)**: `[‹]` · `[마인드맵 아이콘] 파일 이름` · `[공유]` `[편집]` `[⋯]`
- **알림 띠(`InlineNotice`, 필요 시)**:
  - 보존만 하는 요소가 있으면: `"이 파일에는 여기서 보이지 않는 요소가 N개 있습니다. 저장해도 지워지지 않습니다."`
  - 알아보지 못한 테마가 있으면: `"이 지도는 여기서 기본 모양으로 보입니다. 파일의 테마는 바뀌지 않습니다."`
- **지도 캔버스**:
  - `MapController`가 `editable: false`로 동작한다.
  - 한 손가락 끌기: 지도 이동. 두 손가락 벌리기/오므리기: 확대/축소(`0.2x`~`3.0x`).
  - 가지 끝 `+`/`−` 누르기: 접기/펴기(화면 보기용; 파일 변경 아님).
  - 토픽의 웹 링크 칩 누르기: `safeExternalUrl` 통과한 `http(s)`·`mailto`만 `openExternalUrl`로 OS 브라우저 열기.
  - 토픽의 메모 칩 누르기: 읽기 전용 메모 하단 시트 열기.
  - 빈 곳 한 번 누르기: `FloatingRow` 숨김/보임 토글(840px 미만, 지도 이동·확대 중에는 숨김).
  - 지도의 색은 **문서 내용**이므로 앱이 어두운 테마여도 지도 바탕과 토픽 색은 파일의 테마 색(`--mm-*`)을 그대로 유지한다.
- **아래 시트 전환 막대**: 시트가 2개 이상일 때만 표시(높이 48px, 가로 밀기, 좌우 24px 가장자리 여백으로 시스템 뒤로 가기 손짓 보호). 시트 1개뿐인 보기 모드에서는 숨겨 지도 면적을 넓힌다.
- **떠 있는 줄(`FloatingRow`)**:
  - 840px 미만: 시트 막대 위 오른쪽 끝(`--m-floating-bottom` 보정, 엑셀과 같은 규칙)에 `[맞춤]`(배율이 어긋나거나 이동했을 때 또는 상시)과 `[발표]` 알약(`FloatingTools`). AI는 1단계 꺼짐이므로 원형 단추 없음. 2단계에 `[개요]`와 `[AI]`가 이 줄에 들어온다.
  - 840px 이상: `[맞춤]`·`[발표]` 보기 도구가 상단 바 머리 줄로 이동(`EditorShell` 자동 처리).

### 편집 모드 (`mode === 'edit'`)

- **상단 바(`EditorShell`)**: `[‹]` · `파일 이름` / `● 저장됨·저장 안 됨·저장 중·저장 못 함` · `[↶]` `[↷]` `[완료]`
- **토픽 선택과 빠른 추가 알약**:
  - 토픽을 한 번 누르면 선택(강조 테두리, `--m-selected-ring`).
  - 선택된 토픽이 화면에 보이고 제목 입력 중이 아닐 때, 토픽 아래(화면 아래쪽에 가까우면 위)에 **빠른 추가 알약**(`[+ 하위]` `[+ 형제]`, 높이 48px, `--m-elev-2`, 화면 좌우 경계 안으로 클램프)을 띄운다. 중심 토픽에서는 `[+ 하위]`만 보인다.
  - 이미 선택된 토픽을 두 번 누르거나 아래 막대의 `[고치기]`를 누르면 제목 입력이 열린다.
  - 토픽을 500ms 길게 누르면 가지 끌어 옮기기 시작(놓을 자리 미리보기 표시).
  - 서식 복사 중에는 지도 위에 `InlineNotice`("서식을 적용할 토픽을 누르세요" + `[끝내기]`)를 보인다.
- **아래 시트 전환 막대**: 편집 모드에서는 시트가 1개여도 표시(`+` 시트 추가 단추 포함). 현재 활성 시트 탭을 다시 누르면 **시트 관리 시트**(이름 바꾸기 입력 + 시트 삭제 위험 단추; 마지막 시트는 삭제 비활성)가 열린다.
- **아래 편집 도구 막대(`ds/EditBar`, 높이 56px, `EditorShell` 공용 막대 활용)**:
  - 가로 밀기 영역(`quickActions`): `[+ 하위]` · `[+ 형제]` · `[고치기]` · `[지우기]` · `[테마·배치]` · `[메모]`
  - 오른쪽 고정 칸(`trailing`): `[+]`(넣기 시트 열기) · `[Aa]`(서식 시트 열기). 2단계에서 `[AI]` 원형이 맨 끝에 붙는다.
  - `keyboardLockable={false}`(글 문서가 아니므로 키보드 잠금 단추 숨김; 제목 입력 중 키보드가 뜨면 `EditorShell`의 `[키보드 내리기]`만 표시).
- **하단 시트 / 태블릿 오른쪽 패널**:
  - **서식 시트(`[Aa]`, 비모달 `modal: false`)**: 뒤 지도를 계속 눌러 다른 토픽을 고르며 연속으로 서식을 바꿀 수 있다.
    - 토픽 선택 시: 상단 `[서식 복사]` `[서식 지우기]` + `[글자 | 선]` 선택지(`ChoiceGroup`, 마지막 선택 기억).
      - `글자` 탭: 글자 크기 `Stepper`(− / N pt / +), 모양 토글(`B` `I` `U` `S`, `aria-pressed`), 정렬 `ChoiceGroup`(왼쪽·가운데·오른쪽), 글자 색 `Swatch` 묶음(테마대로 + 테마 색 + 표준 색), 영문 대소문자 `ChoiceGroup`.
      - `선` 탭: 선 모양 타일 6종(트리·타임라인에서는 잠금 안내), 선 굵기 선택지(1·2·3·4·6 pt), 선 종류 6종, 선 색 `Swatch`, 토픽 채우기 색 `Swatch`.
    - 요약 선택 시: 요약 괄호 모양 8종.
    - 경계 선택 시: 경계 모양 7종 + 선 색 + 채우기 색(없음 포함) + 경계 제목 고치기·경계 지우기.
    - 기존 연결선 선택 시: 연결선 모양 4종 + 시작/끝 화살표 + 선 색·굵기·선 종류 + 제목 고치기.
  - **넣기 시트(`[+]`, 모달)**: `ActionTiles` 격자 — `메모`, `라벨`, `링크`, `그림 넣기`(그림이 이미 있으면 `그림 바꾸기`·`그림 지우기`), `요약`, `경계`(Q2에 따름).
  - **테마·배치 시트(비모달)**: `배치` 6종 `ChoiceGroup`(`activation="manual"`), `모양(뼈대)` 4종 미리보기 타일, `색 띠` 8종 견본, `바탕` 3종(밝게·어둡게·옅은 색), `선` 스위치 2개(`SwitchRow`: 끝이 가늘어지는 선, 가지마다 다른 색). 시트 아래 안내: `"테마는 시트마다 따로 고릅니다."`
  - **메모 / 라벨 / 링크 시트(모달)**: 입력란(`textarea`/`input`) + 보조 안내 + `[지우기]`/`[적용]` 단추.
  - **더보기 시트(`[⋯]`, 모달 `ActionList`, 모든 줄 아이콘 필수)**:
    - 문서 도구: `배치와 테마`, `모두 접기`, `모두 펴기`, `발표 시작`.
    - 파일·보내기: `다른 이름으로 저장`, `공유`(원본·PNG·PDF·개요 시트), `PDF로 공유`(현재 시트), `현재 시트 인쇄`, `이미지(PNG)로 저장`, `이미지(SVG)로 저장`, `마크다운 개요로 저장`.

### 발표 모드

- 보기 도구의 `[발표]` 또는 `[⋯]`의 `"발표 시작"`을 누르면 열린다(편집 중이면 열려 있는 제목 입력 상자를 먼저 확정하고 들어간다).
- `PptxShow`와 같은 전체화면 레이어(`role="dialog"`, `aria-modal="true"`, `useBackLayer`, `useEditorKeys`, `useKeepScreenOn`)를 쓴다.
- 바탕은 현재 시트의 지도 테마 바탕색(`--mm-ground`)으로 채워 화면 전체가 하나의 캔버스가 된다.
- 들어오면 `zoomFit()`으로 현재 시트 전체를 화면에 맞춘다.
- 한 번 누르면 최소 조작부가 페이드로 나타났다 3초 뒤 숨는다: 오른쪽 위 `[×]` 닫기(48px 원형), 아래 중앙 `[‹ 시트 1 / 2 ›]`(시트 2개 이상일 때)·`[맞춤]`.
- 두 손가락 확대·이동과 가지 접기/펴기(`+`/`−`)는 발표 중에도 동작하며, 토픽 편집·끌기·삭제는 잠긴다(Q6 확인).
- 외장 키보드: `Esc`·`F5`로 종료, `PageUp`/`PageDown`으로 시트 이동. Android 시스템 뒤로 가기로 종료.

### 창 크기별 차이 (디자인 시스템 4절 준수)

| `data-window`        | 창 너비                | 보기 도구 위치          | 서식·테마 패널                                 | 모달 시트(더보기·공유·메모)  | 지도 캔버스 폭 |
| -------------------- | ---------------------- | ----------------------- | ---------------------------------------------- | ---------------------------- | -------------- |
| `compact`            | < 600px (시안 390px)   | 떠 있는 줄(오른쪽 아래) | 아래 비모달 하단 시트(50dvh / 끌어서 크게)     | 화면 전체 폭 하단 시트       | 전체 폭        |
| `medium`             | 600–839px (시안 820px) | 떠 있는 줄(오른쪽 아래) | 가운데 하단 시트(최대 640px)                   | 가운데 하단 시트(최대 640px) | 전체 폭        |
| `expanded` / `large` | ≥ 840px (시안 900px)   | 상단 바 머리 줄         | 지도 오른쪽 고정 패널(폭 360px, 지도와 나란히) | 가운데 하단 시트(최대 640px) | 남은 전체 폭   |

가로 휴대폰(높이 < 480px)에서는 `mobile-design-system.md` 4절대로 상단 바 48px, 비모달 서식·테마 시트를 오른쪽 360px 패널로 연다.

### 뒤로 가기 쌓기(`BackStack`) 순서

`useBackLayer` 하나에 순서대로 쌓여 한 번에 한 단계씩 닫힌다.

1. 발표 모드 레이어 / 모달 시트(메모·라벨·링크·공유·더보기·삭제 확인)
2. 비모달 시트/패널(서식·테마·배치)
3. 서식 복사 모드 종료 / 제목 편집 확정
4. 편집 모드 → 보기 모드(저장하지 않음, `dirty` 유지)
5. 편집 화면 → 홈(미저장 변경이 있으면 공용 저장 확인 창)

---

## 4. 데이터, 저장, 내보내기와 PC 동등성

### 열기와 세션 구조

```
시스템 파일 선택 / SAF / Files
  → Rust mobile_read_file_bytes (원본 .xmind 바이트 base64)
  → 웹뷰 base64ToBytes
  → @genoffice/xmind-engine openXmind(bytes)
      ├─ 'legacy-format' | 'encrypted' | 'unreadable' | 'rejected'
      │     → MobileCommandError throw → 열기 거부 (세션 전환 안 함, 파일 불변)
      └─ 'ok' → DocumentSession(doc, originalBytes)  ← PC apps/mindmap/src/renderer/document/session.ts 재사용
```

- **새 마인드맵**: `isUntitled && !recoveryBytesBase64 && bytes.byteLength === 0`이면 PC `newMap()`(`createXmindDocument` + 기본 테마 `"종이"`, 22개 언어 `"시트 1"`·`"중심 주제"`)으로 `DocumentSession`을 만든다.
- **시트별 컨트롤러**: PC와 동일하게 시트마다 `MapController` 인스턴스를 1개씩 두고 처음 볼 때 생성한다. 시트 간 되돌리기 기록이 섞이지 않는다.
- **엔진 공유**: `@genoffice/xmind-engine`은 순수 TypeScript(Node·DOM 의존 없음, `browser-safety.test.ts`로 검증됨)이므로 모바일 WebView에서 코드 한 줄 고치지 않고 그대로 돈다.
- **PC 그리기·맞추기 코드 재사용**: `apps/mindmap/src/renderer/`의 `document/{session,convert,open,sheet-actions,link-input,thumbnail}.ts`, `map/{controller,decorate,branches,look,style-values,markers,images,text-format,title-runs,line-resolve,line-format,relations,relationship-shapes,summary-shapes,boundary-shapes,boundary-edit,boundary-title,boundary-room,format-painter,map-targets,text-guard,timeline-keys}.ts`, `components/format-model.ts`, `export/{snapshot,render,resample}.ts`를 직접 가져다 쓴다.

### PC `MapController` 최소 확장 (결정 0194의 4번 승인 범위)

`apps/mindmap/src/renderer/map/controller.ts`에 아래 **선택 속성**만 추가한다. 모든 기본값은 현재 PC 동작 그대로(`true`)이므로 PC 호출부는 한 줄도 바뀌지 않고 PC 테스트가 그대로 통과한다.

| 추가 항목                                    | 기본값(PC) | 모바일 사용                                                                                                                                                  |
| -------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MapControllerOptions.editable?: boolean`    | `true`     | 보기 모드 진입 시 `false`                                                                                                                                    |
| `MapControllerOptions.contextMenu?: boolean` | `true`     | 모바일 `false`(PC 우클릭 메뉴 대신 모바일 시트 사용)                                                                                                         |
| `MapControllerOptions.topicResize?: boolean` | `true`     | 모바일 `false`(마우스 호버 폭 손잡이 비활성)                                                                                                                 |
| `MapControllerOptions.multiSelect?: boolean` | `true`     | 모바일 `false`(1단계 단일 선택)                                                                                                                              |
| `controller.setEditable(on: boolean): void`  | —          | 보기 ↔ 편집 전환·발표 모드 진입 시 동적 잠금/해제. `false`일 때 제목 편집·경계 더블클릭·서식 복사·끌기·삭제를 막고 이동·확대·접기/펴기·링크/메모 조회만 허용 |

### 저장·복구 사본·글 잃지 않기 규칙 (결정 0193의 8~12번 준수)

1. **원본 바이트 보존**: `DocumentSession.saveBytes({ thumbnail })`는 바뀐 것이 없으면 `baseline`(원본 바이트)을 바이트 단위 그대로 돌려준다. 고쳤다가 실행 취소로 되돌린 경우도 원본 바이트 그대로다.
2. **저장 직전 입력 확정**: 저장(`save`)·공유(`share`)·내보내기·발표 진입 전에 열린 제목 입력 상자를 `commitEdit()`으로 확정한다. **한글 조합 중(`composing`)에는 저장을 바로 진행하지 않고 조합 종료를 기다리거나 보류**해 조합 중인 글자가 잘리지 않게 한다.
3. **저장 도중 새 편집 보호**: 저장 시작 시점의 변경 세대 번호(`revision`)를 기록하고, 비동기 파일 쓰기가 끝난 뒤에도 `revision`이 같을 때만 `host.markDirty(false)`를 부른다. 저장하는 동안 새 편집이 들어왔으면 `dirty`를 유지한다.
4. **미리보기 그림(`Thumbnails/thumbnail.png`)**: 내용이 실제로 바뀐 저장에서만 첫 시트로 최대 800×600 PNG를 만들어 넣는다. 실패하거나 4초를 넘기면 그림 없이 저장해 파일의 예전 미리보기 그림을 보존한다(PC `thumbnailForSave`와 동일).
5. **복구 사본**: `session.recoveryBytes()`(기준선에서 연 사본 문서로 만들어 `dirty`와 비교 기준을 건드리지 않음) → `client.recoveryWrite({ docKey, format: 'xmind', title, bytesBase64 })`. 제목을 치는 중에는 건너뛰고, 300토픽 이상 큰 지도는 입력이 멈춘 뒤 쓴다. 공용 `orderRecovery`·`documentClient`의 기존 명령(`mobile_save_file_bytes`, `mobile_save_as_file_bytes`, `mobile_recovery_write`)을 그대로 쓰므로 별도 순서 규칙 수정이 필요 없다.

### 내보내기와 인쇄 (PC와 같은 결과 보장)

| 출력                          | 생성 방법                                                                                                                                                                                                                                                                                                                                                                                                                            | PC와 같은지 확인                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| **마크다운 개요(`.md`)**      | `@genoffice/xmind-engine`의 `sheetsToOutline` 직접 호출                                                                                                                                                                                                                                                                                                                                                                              | UTF-8 바이트 단위 100% 동일                                                            |
| **SVG(`.svg`)**               | PC `export/snapshot.ts` + `export/render.ts`의 `snapshotSvg` + XML 선언 + `isMapSvg` 검사                                                                                                                                                                                                                                                                                                                                            | 같은 DOM 복사·세정·스타일 규칙 → 구조·색·글자 동일(앱 밝기 무관)                       |
| **PNG(`.png`)**               | **1차(Android/iOS 공통 시도)**: PC `snapshotPng`(`foreignObject` SVG → `data:` 이미지 → Canvas 2D `toBlob`, 2x 배율, 16384px/48Mpx 상한). **iOS 시제품에서 WKWebView 캔버스 오염·그림 누락이 확인되면** Q4에 따라 Swift 오프스크린 `WKWebView.takeSnapshot`으로 대체                                                                                                                                                                 | 밝은 앱·어두운 앱 결과 동일, 외부 주소·스크립트 0건, 픽셀/치수 대조                    |
| **PDF(`.pdf`) / 시스템 인쇄** | **그림 PDF(래스터 PDF)** 방식. PC `snapshotPage`(가로 A4 297×209.5mm, 여백 10mm, 지도 바탕색 `--mm-ground`, 최대 2배 맞춤)와 같은 배치 계산(`pageFit`)을 쓰고, `pageFit.scale × (300 / 96)`(약 300dpi, 상한은 PC `pictureScale` 그대로)로 그린 PNG를 `pdf-lib`로 가로 A4 한 쪽에 지도 바탕색 사각형과 함께 배치 → `@genoffice/mobile-bridge/print` 3 MiB 청크 스테이징(벡터 PDF가 아니라 그림 PDF이므로 텍스트 선택은 지원하지 않음) | 가로 A4 한 쪽, 지도 바탕색·여백·비율 PC `pageFit`과 일치, ~300dpi 해상도, 앱 밝기 무관 |

### 홈·폴더 썸네일 (Rust)

`apps/mobile/src-tauri/src/storage/thumbnails.rs`의 `extract_thumbnail_from_bytes`에 `MobileDocFormat::Xmind` 분기를 추가한다.

1. 기존 `open_safe_zip`으로 ZIP 안전 검사(항목 수 10,000 이하, 압축비 100 이하).
2. `manifest.json`(512KB 상한)을 읽어 `"encryption-data"`가 있으면 암호 파일로 보고 즉시 `ThumbnailPayload::None` 반환(암호 문서 썸네일 금지 정책 준수).
3. `Thumbnails/thumbnail.png`(4MB 상한)를 읽어 `detect_image_mime` 통과 시 `ThumbnailPayload::Image` 반환. 없으면 `ThumbnailPayload::None`.

---

## 5. 고칠 파일 목록과 충돌 점검

### V1 마인드맵 갈래 자리 안 (다른 갈래와 충돌 없음)

| 경로                                                            | 하는 일                                                                                                                                                                                                              |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/mobile/src/renderer/editors/mindmap/index.ts`             | `mindmapEditorKinds` 배열에 `mindmapEditorKind` 등록                                                                                                                                                                 |
| `apps/mobile/src/renderer/editors/mindmap/kind.ts`              | `EditorKind` 구현(`id: 'mindmap'`, `formats: ['xmind']`, `openExtensions: ['xmind']`, `createFormats: ['xmind']`, `labelKey: 'mindmapKindLabel'`, `editable: true`, `hasAi: false`, `recoveryFormat: () => 'xmind'`) |
| `apps/mobile/src/renderer/editors/mindmap/document.ts`          | `DocumentSession` 생명주기, 저장(`save`/`saveAs`), 복구 사본(`writeRecovery`), 공유·내보내기·인쇄, `dispose`                                                                                                         |
| `apps/mobile/src/renderer/editors/mindmap/MindmapWorkspace.tsx` | `EditorShell` 연결, 보기/편집 전환, `FloatingRow` 알림, 시트 막대, 빠른 추가 알약, 시트/태블릿 오른쪽 패널 조정                                                                                                      |
| `apps/mobile/src/renderer/editors/mindmap/MindmapCanvas.tsx`    | 시트별 `MapController` 마운트·해제, 터치 손짓 보호(24px 가장자리, 두 손가락 확대와 `FloatingRow` 연동), 제목 입력 IME 보호                                                                                           |
| `apps/mobile/src/renderer/editors/mindmap/QuickAddBar.tsx`      | 고른 토픽 아래/위 빠른 추가 알약(`[+ 하위]` `[+ 형제]`)                                                                                                                                                              |
| `apps/mobile/src/renderer/editors/mindmap/SheetSwitcher.tsx`    | 48px 가로 밀기 시트 전환 막대 + 시트 이름 바꾸기·삭제 시트                                                                                                                                                           |
| `apps/mobile/src/renderer/editors/mindmap/FormatSheet.tsx`      | `ds/` 부품으로 만든 비모달 서식 시트/태블릿 오른쪽 패널(`글자 \| 선`, 요약, 경계, 연결선)                                                                                                                            |
| `apps/mobile/src/renderer/editors/mindmap/ThemeLayoutSheet.tsx` | 테마 96종 + 배치 6종 + 선 스위치 2종 시트/패널                                                                                                                                                                       |
| `apps/mobile/src/renderer/editors/mindmap/TopicFieldSheets.tsx` | 메모·라벨·링크 시트 + 읽기 전용 메모 시트 + 그림 넣기(`pickPicture`)                                                                                                                                                 |
| `apps/mobile/src/renderer/editors/mindmap/ShareExportSheet.tsx` | 공유 시트(원본 `.xmind` / PNG / PDF / 마크다운 개요)                                                                                                                                                                 |
| `apps/mobile/src/renderer/editors/mindmap/MindmapPresent.tsx`   | 전체화면 발표 모드 레이어(`useBackLayer`, `useEditorKeys`, `useKeepScreenOn`)                                                                                                                                        |
| `apps/mobile/src/renderer/editors/mindmap/exportMap.ts`         | PNG·SVG·PDF·마크다운 개요 생성 및 썸네일 생성 래퍼                                                                                                                                                                   |
| `apps/mobile/src/renderer/editors/mindmap/mindmap.css`          | 모바일 마인드맵 틀 스타일(토큰만 사용, `ds-guard` 통과)                                                                                                                                                              |
| `apps/mobile/src/renderer/i18n/mindmap/<22개 언어>.ts`          | `mindmap…` 앞머리 22개 언어 문구(`zh.ts` 기준, `tr` 포함)                                                                                                                                                            |
| `apps/mobile/src/renderer/components/icons/mindmap.tsx`         | `mindmapDocTypeIcons`에 `xmind` 아이콘(`file-mindmap.svg` 재사용/복사) + 마인드맵 전용 `SvgIcon`                                                                                                                     |
| `apps/mobile/config/tracks/mindmap.ts`                          | 필요 시 Vite/Vitest 별칭(`mind-elixir` CSS 등)                                                                                                                                                                       |
| `packages/mobile-bridge/src/mindmap/index.ts`                   | `saveMindmapExport`·`shareMindmapExport` Tauri 명령 감싸개                                                                                                                                                           |
| `apps/mobile/src-tauri/src/commands/mindmap.rs`                 | `mobile_mindmap_save_export`·`mobile_mindmap_share_export`(허용 MIME: `image/png`, `image/svg+xml`, `text/markdown`; 기존 세션·최근·복구 사본 안 건드림)                                                             |
| `apps/mobile/src-tauri/src/lib.rs`                              | `// V1 mindmap state`·`// V1 mindmap` 표시 주석 바로 아래 줄 추가                                                                                                                                                    |
| `apps/mobile/native-config/android/intent-filters-fragment.xml` | `<!-- V1 mindmap MIME types -->` 아래 2곳(VIEW/EDIT, SEND)                                                                                                                                                           |
| `apps/mobile/native-config/ios/Info-fragment.plist`             | `<!-- V1 mindmap document types -->`·`<!-- V1 mindmap imported types -->` 아래                                                                                                                                       |
| `apps/mobile/tests/mindmap-*.test.ts(x)`                        | V1 단위·통합·PC 동등성 시험                                                                                                                                                                                          |

### 공용 파일 변경 (승인 후 별도 커밋)

`docs/plans/mobile-v2/README.md`의 "쓰는 법"과 결정 0194에 명시된 공용 파일이다.

| 파일                                                               | 바꿀 줄과 내용                                                                           | 까닭                                                                 | "나란히 하지 않는 것" 겹침                            |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------- |
| `packages/mobile-bridge/src/transport.ts`                          | `MobileDocFormat`에 `\| 'xmind'` 1줄 추가                                                | 형식 타입 등록                                                       | 없음 (2판 바탕에서 형식 추가 시 별도 커밋하기로 정함) |
| `packages/mobile-bridge/src/print/index.ts`                        | `KNOWN_DOC_EXT_RE`에 `\|xmind` 추가                                                      | PDF 제안 이름(`foo.xmind` → `foo.pdf`)                               | 없음                                                  |
| `apps/mobile/src-tauri/src/storage/session.rs`                     | `MobileDocFormat::Xmind` 추가(`from_known_name`, `ext`, `mime`)                          | Rust 열기·저장·공유 형식 인식                                        | 없음                                                  |
| `apps/mobile/src-tauri/src/storage/home/mod.rs`                    | `DOCUMENT_EXTENSIONS`에 `"xmind"` 추가                                                   | 폴더 탭·수신 파일에서 `.xmind` 인식                                  | 없음                                                  |
| `apps/mobile/src-tauri/src/storage/thumbnails.rs`                  | `extract_thumbnail_from_bytes`에 `MobileDocFormat::Xmind` 분기 추가                      | 홈·폴더 카드 미리보기 그림 표시                                      | 없음                                                  |
| `apps/mobile/package.json`                                         | `"@genoffice/xmind-engine": "*"`, `"mind-elixir": "5.15.1"` 추가 (`deps:` 커밋)          | 엔진과 그리기 라이브러리 연결                                        | 없음                                                  |
| `apps/mindmap/src/renderer/map/controller.ts`                      | `MapControllerOptions` 선택지 4개 + `setEditable()` 메서드 추가 (**결정 0194 4번 승인**) | 보기/편집 모드 잠금, PC 우클릭 메뉴·호버 손잡이 끄기. PC 기본값 불변 | 없음                                                  |
| `apps/mobile/src/renderer/home/frame/HomeChips.tsx` _(Q5 선택 시)_ | `if (chip.family === 'xmind') return t('mindmapKindLabel')` 1줄                          | 최근 목록 거르개 칩에 `"XMIND"` 대신 `"마인드맵"` 표시               | 없음                                                  |

- **`src-tauri/src/commands/html.rs`의 `WEB_EXPORT_MIMES`는 건드리지 않는다(Q3 권장안).** README의 "나란히 하지 않는 것" 항목(마인드맵 내보내기와 변환·번역)과의 충돌을 처음부터 없애기 위해 `commands/mindmap.rs`에 전용 내보내기 명령을 둔다.
- **절대 건드리지 않는 파일**: `packages/xmind-engine/**`(수정 없음), `App.tsx`, `shell/**`, `editors/registry.ts`, `editors/editorKind.ts`, `ds/**`(현재 `ds/` 부품으로 모든 화면을 구성 가능. 빠진 부품이 생기면 별도 승인·커밋).

---

## 6. 새 의존, 새 권한, 전송 자료, 문서 형식 등록

| 항목                       | 필요 여부 | 내용과 까닭                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **새 외부 npm 의존**       | **없음**  | `apps/mobile/package.json`에 내부 패키지 `@genoffice/xmind-engine`과 이미 루트에 고정된 `mind-elixir@5.15.1`(MIT, 의존성 0개, 약 121KB ESM)만 연결. `package-lock.json`에 새 외부 패키지 유입 없음.                                                                                                                                                                                                                                                                                                                                                                                                                |
| **새 Rust 의존**           | **없음**  | 기존 `zip`, `serde_json`, `base64`, `tauri` 그대로 사용.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **새 Kotlin / Swift 의존** | **없음**  | 1차 기본안은 네이티브 코드 추가 없음. iOS 시제품에서 `foreignObject` 캔버스 실패 시에도 외부 SDK 없이 OS 기본 `WebKit`/`UIKit`만 사용(Q4).                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **새 권한**                | **없음**  | 파일 열기·저장은 SAF/Files 선택 창, 그림 넣기는 사진 선택 창, 인쇄·공유는 OS 시트, 화면 켜짐 유지는 기존 `mobile_home_keep_screen_on` 사용.                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **기기 밖 전송 자료**      | **없음**  | 열기·편집·저장·내보내기·인쇄 모두 기기 내부 처리. 링크 미리보기 외부 요청 제외, AI 2단계 제외. 사람이 웹 링크를 직접 눌러 OS 브라우저를 여는 동작만 기존 `openExternalUrl` 경로 사용. `PRIVACY.md` 변경 불필요.                                                                                                                                                                                                                                                                                                                                                                                                    |
| **새 문서 형식 등록**      | **필요**  | Android `intent-filters-fragment.xml`(VIEW·EDIT 및 SEND 두 곳): `application/vnd.xmind.workbook`, `application/x-xmind` (참고: 일부 앱이 `.xmind`를 `application/octet-stream` 또는 `application/zip`으로 넘기므로, 이미 기본 필터에 있는 `application/octet-stream` + Rust 확장자 판별로 수신). iOS `Info-fragment.plist`: `CFBundleDocumentTypes`에 `org.xmind.openformat.xmind`(`CFBundleTypeRole: Editor`, `LSHandlerRank: Alternate`) + `UTImportedTypeDeclarations`에 `org.xmind.openformat.xmind`(`public.zip-archive` 준수, 확장자 `xmind`, MIME `application/vnd.xmind.workbook`, `application/x-xmind`). |

---

## 7. 시험 계획과 실기기 확인 항목

### 자동 시험 (Vitest + Rust `cargo test`)

1. **원본 바이트·엔진 계약(`mindmap-save.test.ts`)**:
   - 열어 아무것도 안 고치고 저장 → 원본과 바이트 단위 일치.
   - 토픽 추가/제목 변경 뒤 실행 취소로 원복하고 저장 → 원본과 바이트 단위 일치.
   - 모르는 요소(떠 있는 토픽, 말풍선, 요약 아래 가지, 모르는 테마/배치/키)가 있는 파일에서 다른 토픽만 고쳐 저장 → 모르는 요소 100% 보존.
   - 열기 5결과(`legacy-format`, `encrypted`, `unreadable`, `rejected`)가 모두 열기 거절·파일 미수정으로 끝남.
   - 저장 도중 새 편집이 들어오면 `dirty`가 유지되고, 조합 중 저장 보류 및 복구 사본 순서(`orderRecovery`)가 지켜짐.
2. **`MapController` 확장과 회귀(`apps/mindmap` 기존 테스트 전체 + 신규)**:
   - 기본 옵션(PC)에서 기존 `apps/mindmap` 단위 테스트 전체 통과.
   - `editable: false` 및 `setEditable(false)` 전환 시 제목 편집·삭제·경계 더블클릭·서식 복사가 차단되고 접기/펴기·선택·이동·확대는 유지됨.
3. **모바일 화면·흐름(`mindmap-workspace.test.tsx`)**:
   - 보기 우선 열기, `[편집]` → `[완료]` 저장, 뒤로 가기 쌓기 순서(시트 → 선택 해제 → 보기 → 미저장 확인).
   - 빠른 추가 알약(`[+ 하위]` `[+ 형제]`), 서식 시트(`글자 | 선`), 테마·배치 시트, 메모/라벨/링크 시트, 시트 추가/이름 바꾸기/삭제(마지막 시트 거절).
   - 발표 모드 진입/종료(`Esc`, 닫기, 뒤로 가기), AI 진입점 부재(`hasAi: false`), `FloatingRow` 연동.
4. **PC 내보내기 대조(`mindmap-export.test.ts`)**:
   - 같은 `.xmind` 파일로 모바일과 PC가 만든 마크다운 개요가 글자 단위 동일.
   - SVG 출력에 `<script>`·외부 주소·편집용 크롬(`selected`, `me-epd`, `#input-box`)이 없고, 앱 밝기(`light`/`dark`)와 무관하게 동일.
   - PDF 출력이 유효한 가로 A4 한 쪽 PDF이며 `pageFit` 치수와 지도 바탕색이 일치.
5. **Rust 백엔드(`cargo test`)**:
   - `MobileDocFormat::Xmind` 확장자/MIME 왕복, `DOCUMENT_EXTENSIONS` 인식.
   - `extract_thumbnail_from_bytes`: 정상 `.xmind`에서 `Thumbnails/thumbnail.png` 추출, 암호화(`encryption-data`) `.xmind`는 `None`, ZIP 폭탄/경로 이탈 거절.
   - `mobile_mindmap_save_export`·`mobile_mindmap_share_export`: 허용 MIME 3종 통과, 그 외 MIME 거절, 열린 세션·최근 목록·복구 사본 불변.
6. **저장소 공용 게이트**:
   - `ds-guard.test.ts`, `i18n-bundles.test.ts`(22개 언어), `native-config-slots.test.ts`, `open-gate.test.tsx`, `check:theme-colors`, `check:english-comments`, `check:no-genspark`, `npm run licenses`.

### 실기기에서만 볼 수 있는 것 (구현 전 시제품 포함)

`docs/plans/mobile-v2/README.md`의 "먼저 할 것"대로, 본 구현에 앞서 **최소 시제품으로 1~3번을 먼저 실기기에서 확인**한다.

1. **한글 조합 입력(Android 삼성 키보드·Gboard / iOS 기본 키보드)**: `mind-elixir`의 `#input-box`(`contenteditable="plaintext-only"` + `title-runs.ts`)에서 한글 조합 중 굵게/색 단추 누르기, 엔터 확정, `[완료]` 누르기, 바깥 탭 시 마지막 글자가 떨어지거나 두 번 들어가지 않는지. 문제가 크면 제목 입력만 모바일 전용 `<input>`/`<textarea>` 오버레이로 빼는 대안을 시제품 단계에서 확정한다.
2. **터치 손짓 충돌**: 한 손가락 지도 이동, 두 손가락 확대/축소, 500ms 길게 눌러 가지 옮기기, 화면 좌우 24px 시스템 뒤로 가기 손짓이 서로 방해하지 않는지.
3. **iOS WKWebView 그림(PNG)·PDF 내보내기**: `snapshotPng`(`<foreignObject>` → Canvas `toBlob`)가 실제 iPhone WKWebView에서 캔버스 오염 없이, 내장 `resources/` 그림과 한글 글꼴까지 선명하게 그려지는지.
4. **외부 앱 열기·공유 수신**: 메신저·메일·Files 앱에서 `.xmind`를 누르거나 공유했을 때 이음오피스가 목록에 뜨고 정상 열리는지(`application/zip`·`application/octet-stream` 케이스 포함).
5. **대형 지도 성능과 메모리**: 토픽 300–500개 + 그림 여러 장이 든 `.xmind`에서 확대/축소 프레임, 복구 사본 쓰기 지연, iPhone 웹뷰 메모리(1.5–2GB 한도).
6. **접근성**: OS 글자 크기 200%, TalkBack/VoiceOver 초점 순서, 어두운 테마에서 밝은 지도/어두운 지도 대비.

---

## 8. 시안 목록

시안 HTML과 스크린샷은 `F:\ieum-scratch\mobile-v2-base\design\mindmap\`에 있다(`index.html`에서 한 번에 확인). 모든 시안은 `packages/ui/src/tokens.css`, `apps/mobile/src/renderer/styles/mobile-tokens.css` 하위 스타일, `apps/mobile/src/renderer/ds/ds.css`를 직접 불러 쓰고, 누르는 영역 48px 이상·강조 띠 없음·AI 기본 꺼짐(AI 단추 없음) 규칙을 지켰다.

| 파일                                  | 크기·테마        | 보여 주는 화면                                                                                              |
| ------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------- |
| `01-view-390-light.png`               | 390×844 · 밝게   | 보기 화면(기본 열기): 상단 바, `종이` 테마 지도, 시트 전환 막대, 떠 있는 `[맞춤]` `[발표]`                  |
| `02-edit-390-light.png`               | 390×844 · 밝게   | 편집 화면: 토픽 선택, 빠른 추가 알약(`[+ 하위]` `[+ 형제]`), 시트 막대(`+`), 아래 `EditBar`                 |
| `03-edit-390-dark.png`                | 390×844 · 어둡게 | 편집 화면(어두운 앱 테마): 앱 틀만 어둡고 지도 본체는 문서 색(`종이 · 밝게`)을 그대로 유지                  |
| `04-format-sheet-390-light.png`       | 390×844 · 밝게   | 비모달 서식 하단 시트: `서식 복사`/`지우기`, `글자 \| 선` 전환, 크기 Stepper, B/I/U/S, 정렬, 글자 색 Swatch |
| `05-theme-layout-sheet-390-light.png` | 390×844 · 밝게   | 테마·배치 하단 시트: 배치 6종, 뼈대 4종, 색 띠 8종, 바탕 3종, 선 스위치 2개                                 |
| `06-more-export-sheet-390-light.png`  | 390×844 · 밝게   | 더보기 `[⋯]` 모달 시트: 문서 도구(배치·테마·모두 접기/펴기·발표) + 파일·내보내기(PNG·SVG·PDF·개요·인쇄)     |
| `07-present-390-light.png`            | 390×844 · 밝게   | 발표 모드: 전체화면 지도 맞춤, 한 번 눌렀을 때 나타나는 최소 `[×]`·`[시트 1/2]`·`[맞춤]`                    |
| `08-tablet-820-light.png`             | 820×1024 · 밝게  | 중간 창(`medium`, 820px): 넓은 지도 캔버스 + 가운데 정렬(최대 640px) 서식 시트                              |
| `09-tablet-900-dark.png`              | 900×720 · 어둡게 | 넓은 창(`expanded`, ≥840px, 어둡게): 지도와 오른쪽 360px 서식 패널 나란히 배치                              |

---

## 9. 주인 결정 반영 결과

구현 전에 확인한 여섯 가지 모두 **A(권장안)**로 확정됐다(2026-12-02).

1. **Q1. FreeMind·Freeplane(`.mm`) 가져오기**: **확정 A** — 1단계는 `.xmind`만 구현하고 `.mm` 가져오기는 2단계로 둔다.
2. **Q2. 요약·경계·연결선 1단계 범위**: **확정 A** — 파일의 기존 연결선·요약·경계는 모두 PC처럼 그리고 보존한다. 요약·경계는 추가·삭제·서식까지 1단계, 연결선은 기존 것의 제목·서식 편집만 1단계(새로 그리기·곡선 손잡이 끌기는 2단계).
3. **Q3. 내보내기(PNG·SVG·마크다운 개요) Rust 명령 자리**: **확정 A** — V1 자리인 `commands/mindmap.rs`에 전용 명령(`mobile_mindmap_save_export`, `mobile_mindmap_share_export`)을 두고 `commands/html.rs`의 `WEB_EXPORT_MIMES`는 건드리지 않는다.
4. **Q4. iOS WKWebView PNG/PDF 대안**: **확정 A** — PC `snapshotPng`로 먼저 구현하고, iOS 실기기에서 막히면 외부 의존 없이 OS 기본 스냅샷 보조 호출로 보강한다.
5. **Q5. 홈 최근 목록 거르개 칩(`HomeChips.tsx`)**: **확정 A** — `HomeChips.tsx`에 `xmind` 분기를 더해 22개 언어 `"마인드맵"`으로 표시한다.
6. **Q6. 발표 모드 중 가지 접기/펴기**: **확정 A** — 발표 중에도 `+`/`−` 접기/펴기와 두 손가락 확대·이동을 허용하고 편집·삭제·끌기는 잠근다.
7. **새 문서 형식 등록 및 새 의존**: `.xmind` 문서 형식 등록(Android/iOS) 승인, 새 외부 의존 없음(`mind-elixir@5.15.1` 기존 고정본 재사용).

---

## 10. 일의 크기와 병목

- **작업 단위**: 에이전트 작업 공간 1개(`v2-mindmap` 단독, 공용 파일 변경분만 선행 커밋).
- **단계별 예상 크기**:
  1. **M0 실기기 시제품 (0.5~1일)**: 한글 조합 입력, 터치 이동/확대/끌기, iOS `foreignObject` PNG/PDF 검증.
  2. **M1 뼈대와 열기·보기·저장·복구 (1~1.5일)**: 공용 형식 등록(`transport.ts`, `session.rs`, `home/mod.rs`, `thumbnails.rs`, `print/index.ts`, `native-config`), `MapController` 선택지 확장, `xmind-engine` 열기/저장/복구 사본, 시트 전환 막대, 보기 모드.
  3. **M2 터치 편집·서식·테마·배치·붙임 요소 (2~2.5일)**: 빠른 추가 알약, 제목 편집(IME), `EditBar`, 서식 시트/태블릿 패널(`글자 | 선`, 요약·경계·연결선), 테마 96종·배치 6종 시트, 메모·라벨·링크·그림 넣기, 시트 추가/이름 바꾸기/삭제.
  4. **M3 내보내기·공유·인쇄·발표·마무리 (1.5~2일)**: PNG/SVG/PDF/마크다운 개요 내보내기·공유, OS 인쇄, 발표 모드, 22개 언어 문구, 단위·통합·대조 시험 및 공용 게이트 통과.
  - **합계**: 약 **5~7일**(에이전트 1명 기준, iOS 네이티브 스냅샷이 필요하면 +1~1.5일).
- **핵심 병목**:
  1. **실기기 한글 조합과 iOS `foreignObject` 확인(M0)**: iOS 실기기(또는 Mac 시뮬레이터)가 없으면 Q4 확정과 한글 IME 검증이 뒤로 밀린다.
  2. **공용 파일 선행 커밋**: `MobileDocFormat`과 Rust `session.rs`·`home/mod.rs`·`thumbnails.rs` 및 `MapController` 확장은 다른 갈래와 겹치기 전에 먼저 깔끔하게 나눠 커밋해야 한다.
