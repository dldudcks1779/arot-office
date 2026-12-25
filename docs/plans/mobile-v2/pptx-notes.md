# V8 — PPT 발표자 노트 쓰기 (모바일 2판)

상태: **2단계 구현 중 (2026-12-02, 주인 답 확정)** · 갈래 가지 `feat/mobile-v2-pptx-notes` · 자리 `apps/mobile/src/renderer/editors/readers/pptx/**`, `packages/pptx-engine/src/notes.ts`(결정 0194의 2번 범위만).

근거: [모바일 2판 README](README.md), [모바일 기능 범위](../mobile-scope.md), [모바일 디자인 시스템](../mobile-design-system.md), [DSN](../mobile-v1/DSN.md), [T5 1판 기록](../mobile-v1/T5.md), 결정 [0193](../../tracking/decisions/0193-mobile-v2-base-floating-row-and-test-app.md)·[0194](../../tracking/decisions/0194-mobile-v2-track-owner-decisions.md).

---

## 1. 목적과 범위

모바일 1판의 PowerPoint(`.pptx`) 화면은 읽기 전용이었다. 발표 직전이나 이동 중에 휴대폰·태블릿에서 슬라이드를 넘겨 보며 쪽마다 발표자 노트를 적거나 고치고 바로 저장할 수 있게 한다.

### 한다

- 모바일 PPT 읽기 화면에서 현재 슬라이드의 발표자 노트를 열고, 고치고(줄바꿈 포함 평문), 실행 취소·다시 실행하고, 원래 `.pptx` 파일에 저장한다.
- 노트가 없던 슬라이드에도 새 노트를 적어 저장한다(`notesSlide`·`notesMaster`·관계·`[Content_Types].xml` 자동 생성).
- 저장 안 한 고침이 있으면 공용 껍데기의 저장 상태 표시(`● 저장 안 됨`), 미저장 확인 창, 자동 복구 사본(2초 멈춤·30초 주기·백그라운드), 다른 이름으로 저장, 고친 사본 공유를 모두 따른다.
- 고친 노트는 같은 세션의 슬라이드 찾기(`PptxSearchSheet`)에도 즉시 반영된다.
- `packages/pptx-engine/src/notes.ts`를 **결정 0194의 2번 범위 안에서만** 좁게 고친다.
  - 속성이 붙은 문단(`<a:p …>`)과 자체 닫힘 빈 문단(`<a:p/>`)을 빠뜨리지 않고 읽는다.
  - 노트를 저장할 때 바꾸지 않은 문단의 XML과 `<a:bodyPr>`·`<a:lstStyle>`·`<a:pPr>`·`<a:rPr>`·`<a:endParaRPr>` 서식을 지킨다.

### 하지 않는다

- 슬라이드 본문(도형·글상자·표·그림·차트·순서·숨기기·배경) 편집 — 2판 2단계(PPT 편집).
- 새 `.pptx` 만들기(`createFormats` 없음) — 2판 2단계.
- 노트 글자 서식(굵게·색·글머리표) 직접 지정 — PC 슬라이드 편집기와 같이 평문 `<textarea>` 입력만 제공한다(단, 파일에 이미 있던 노트 서식은 지킨다).
- PPT AI 도구(`hasAi: false`), 발표 화면(`PptxShow`) 안에서의 발표자 노트 보기·편집, 암호 걸린 `.pptx` 풀기, 슬라이드 댓글(`<p:cm>`).
- `ensureNotesMaster`·`createNotesSlide`의 구조 변경이나 `notes.ts` 밖 엔진 패키지 수정(필요해 보이면 8절 질문으로 남기고 주인 결정 뒤에 한다).

### PC 기능과의 대응표 (`apps/slides`)

| PC 슬라이드 편집기 (`apps/slides`)                         | 모바일 V8                            | 까닭                                                               |
| ---------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------ |
| 아래 노트 칸 접기/펼치기 (`showNotes`)                     | 넣음 (`NotesPanel`, 열림 상태 기억)  | 1판 그대로 유지. 840px 이상은 오른쪽 패널                          |
| 평문 `<textarea>`로 현재 슬라이드 노트 편집                | 넣음 (`<textarea>`, 줄바꿈 `\n`)     | 같은 평문 계약(`getSlideNotes` / `setSlideNotes`)                  |
| 미반영 초안 보관(`notes-draft.ts`), 쪽 전환·블러·저장 반영 | 넣음 (컨트롤러에 초안·기준선 유지)   | 한글 조합·쪽 넘김·설정 덮임에서도 글이 안 날아가게                 |
| 실행 취소 / 다시 실행 (스냅숏)                             | 넣음 (노트 전용 되돌리기 50단계)     | 노트 외 슬라이드 요소는 안 바뀌므로 노트 텍스트·쪽 이력으로 경량화 |
| 원본 저장 / 다른 이름으로 저장 / 복구 사본                 | 넣음 (공용 `EditorShell` + `App`)    | `savePptx`로 같은 엔진 출력 → PC와 같은 XML                        |
| `setNotes` op 및 연산 기록(`pptx-ops`)                     | 뺌 (`setSlideNotes` 직접 호출)       | 모바일에 AI·협업 저널이 없음. 엔진 함수는 PC `setNotes`와 동일     |
| 노트 칸 경계선 마우스 끌기 높이 조절(`notesHeight`)        | 뺌 (자동 flex 배치)                  | 터치 화면에서는 키보드 높이에 맞춰 자동 조절이 자연스러움          |
| 발표자 보기(`PresenterView`)의 노트 표시·폭 조절           | 뺌                                   | 모바일 1판 발표 화면은 전체 화면 청중 보기만 있음                  |
| 노트 페이지 인쇄 (`slidesPrintHtml`)                       | 뺌 (기존 슬라이드 PDF 내보내기 유지) | 1판 PDF 내보내기는 슬라이드 그림 기준                              |

---

## 2. 엔진 수정: `packages/pptx-engine/src/notes.ts` 줄 단위 분석과 견본 대조

### 2.1 지금 동작과 고칠 곳 (줄 단위)

| 줄 번호      | 지금 코드 (`packages/pptx-engine/src/notes.ts`)                            | 문제                                                                                                                                                                                                  | 고칠 내용 (결정 0194의 2번 범위)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------ | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 60           | `xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)`                                  | `<p:sp>`에 속성(`useBgFill` 등)이 있으면 본문 자리표시자를 못 찾음                                                                                                                                    | `<p:sp(?:\s[^>]*)?>[\s\S]*?<\/p:sp>`로 속성 있는 `<p:sp …>`도 인식(참고: 기존 `type=["']body["']` 판정은 그대로)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 77–86        | `getSlideNotes`: `/<a:p>([\s\S]*?)<\/a:p>/g` (79줄)                        | ① `<a:p xmlns:…>` 등 **속성 있는 `<a:p …>` 문단을 통째로 건너뜀** → 화면에 빈칸으로 보이고 저장 시 영구 소실.<br>② 자체 닫힘 빈 문단 `<a:p/>`도 건너뛰어 빈 줄이 사라짐.                              | 문단 추출 도우미 `extractParagraphs(txInner)`로 교체:<br>`/<a:p(?:\s[^>]*)?\/>\|<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/g`<br>- `<a:pPr>`는 태그 끝 경계(`[\s/>]`)로 절대 잡히지 않음.<br>- `<a:p/>`는 빈 문자열 `''` 문단으로 읽음.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 89–102       | `buildNotesTxBody(text)`: `<p:txBody><a:bodyPr/><a:lstStyle/>…</p:txBody>` | `<a:bodyPr>`·`<a:lstStyle>`·`<a:pPr>`·`<a:rPr>`·`<a:endParaRPr>`를 **전부 버리고** `lang="zh-CN"` 문단으로 통째 재생성                                                                                | `patchNotesTxBody(existingTxBody, text)` 추가:<br>① `<p:txBody>` 안의 첫 `<a:p` 앞(`txPrefix`: `<a:bodyPr>`·`<a:lstStyle>`)과 마지막 `</a:p>`/`<a:p/>` 뒤(`txSuffix`)를 **바이트 그대로 보존**(문단·`bodyPr`가 모두 없으면 `<a:bodyPr/>` 보강).<br>② 기존 문단 배열과 새 줄 배열을 **앞/뒤 공통 일치(prefix/suffix) + LCS**로 맞춘다.<br>③ **글이 안 바뀐 문단**은 원래 `<a:p…>…</a:p>` XML을 **바이트 그대로 유지**.<br>④ **글이 바뀐 문단**은 원래 `<a:p …>` 여는 태그, `<a:pPr>…</a:pPr>`, `<a:endParaRPr…/>`를 보존하고, `<a:br>`·`<a:fld>`는 그대로 둔 채 그 사이의 `<a:r>` 런에서만 글을 맞춘다(맞출 수 없을 때만 문단을 다시 쓰되 `<a:br>`은 유지, `<a:hlinkClick>`는 제거).<br>⑤ **새로 추가된 문단**은 직전(또는 첫) 기존 문단의 `<a:pPr>`·`<a:rPr>`·`<a:endParaRPr>`(링크 제외)를 본뜬다.<br>⑥ DrawingML `<a:t>`는 스키마상 속성을 받지 않으므로 `xml:space` 없이 평문 `<a:t>`에 앞뒤 공백을 그대로 쓴다. |
| 113–133      | `setSlideNotes(opened, slideIndex, text)`                                  | ① 노트가 없던 쪽에 `text === ''`로 불러도 `notesMaster`·`notesSlide`를 불필요하게 생성.<br>② 기존 노트와 글이 똑같아도 `<p:txBody>`를 통째 덮어씀.<br>③ 126줄이 항상 `buildNotesTxBody(text)`로 교체. | ① `notesPath === null && isAllEmpty(text)`이면 아무 파트도 만들지 않고 `true` 반환.<br>② 기존 `notesPath`가 있고 `normalizeLines(기존) === normalizeLines(text)`이면 `archive.entries`를 건드리지 않고 `true` 반환(바이트 동일).<br>③ 기존 `body`가 있으면 `patchNotesTxBody(기존 txBody, text)`로 패치. `body`가 없을 때만 `NOTES_BODY_SP_OPEN` + 새 `txBody` 삽입.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 93·97·98·247 | `lang="zh-CN"` 고정                                                        | 노트가 없던 쪽에 새로 쓸 때 한글·영문 덱에도 중국어(`zh-CN`)가 박힘                                                                                                                                   | **확정(Q2 안 A)** — 기존 노트는 원래 `lang` 유지. 새 노트는 덱의 `defaultTextStyle`/슬라이드에서 `lang` 추론, 없으면 `lang` 생략(`zh-CN` 고정값 제거; PC 저장 결과 변화도 전후 대조에 포함).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 168–171      | `appendRelationship`: `xml.replace('</Relationships>', ...)`               | 문자열 치환 인자라 `$&` 위험은 없지만(경로가 고정), 자체 닫힘 `<Relationships .../>`일 때 삽입 실패 가능                                                                                              | 필요 시 콜백 치환 + 자체 닫힘 대응 여부 검토(결정 0194 범위 밖이면 건드리지 않음)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 177–262      | `ensureNotesMaster`, `createNotesSlide`                                    | 최소 구조 생성(아래 3절 상세)                                                                                                                                                                         | **그대로 유지** (결정 0194의 2번 범위 밖; 실제 PowerPoint 확인 뒤 이상 시 별도 승인 요청)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

> **결정 0194의 2번 범위 밖 항목(고치지 않고 주인 질문으로 남김):**
>
> - 문단 안 강제 줄바꿈 `<a:br/>`(Shift+Enter)을 `getSlideNotes`에서 `\n`으로 읽을지(Q3). 안 고친 문단은 바이트 그대로이므로 `<a:br/>`이 그대로 보존된다.
> - `notesMaster1.xml`에 자리표시자·`<p:notesStyle>`을 추가할지(Q4).
> - `lang="zh-CN"` 기본값을 바꿀지(Q2).

### 2.2 저장소 기존 견본 조사 결과

저장소에 추적 중인 `.pptx` 파일 전체(`git ls-files "*.pptx"`)를 열어서 확인했다.

| 파일 경로                                                       | 슬라이드 수 | `notesSlides/` | `notesMasters/` | 비고                                 |
| --------------------------------------------------------------- | ----------- | -------------- | --------------- | ------------------------------------ |
| `packages/pptx-engine/tests/fixtures/01_standard_business.pptx` | 5           | 없음           | 없음            | `presentation.xml`에 `notesSz` 있음  |
| `packages/pptx-engine/tests/fixtures/05_unicode_cjk_emoji.pptx` | 1           | 없음           | 없음            | `presentation.xml`에 `notesSz` 있음  |
| `apps/shell/build/shell-new/blank.pptx`                         | 1           | 없음           | 없음            | `createBlankPptx()`와 같은 최소 구조 |

**저장소 안에 PowerPoint·한컴 쇼·구글 슬라이드가 만든 노트가 이미 들어 있는 `.pptx` 견본은 없다.** 기존 시험(`speaker-notes.test.ts`, `readers-pptx-adapter.test.ts`)은 `createBlankPptx()`나 `pptxgenjs`로 노트를 즉석 생성하고 있었다.

따라서 아래 2.3절에 ① `pptxgenjs` 실제 실행으로 확인한 현재 출력과, ② PowerPoint·한컴 쇼·구글 슬라이드가 만드는 대표 `notesSlide` XML 구조별 **고치기 전후 PC 저장 결과 대조**를 먼저 정리한다. 구현 단계 시작 전에 실제 프로그램에서 만든 견본 `.pptx` 확보 여부는 주인 질문 Q5로 남긴다.

### 2.3 고치기 전후 견본 대조 (PC 저장 결과 변화)

`apps/slides`(PC)와 모바일 V8은 둘 다 `@genoffice/pptx-engine`의 `setSlideNotes` + `savePptx`를 쓰므로, `notes.ts`를 고치면 **PC의 노트 저장 결과도 아래 표와 같이 달라진다.**

#### 견본 1 — `pptxgenjs` 생성 노트 (실제 실행 확인됨)

- **원본 `notesSlide1.xml`의 `<p:txBody>`**:
  ```xml
  <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>Line 1
  Line 2</a:t></a:r><a:endParaRPr lang="en-US" dirty="0"/></a:p></p:txBody>
  ```
- **편집**: `'Line 1\nLine 2 edited'`로 저장
- **고치기 전 (PC 현재 결과)**:
  ```xml
  <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="zh-CN" dirty="0"/><a:t>Line 1</a:t></a:r></a:p><a:p><a:r><a:rPr lang="zh-CN" dirty="0"/><a:t>Line 2 edited</a:t></a:r></a:p></p:txBody>
  ```
- 결과: 원래 `lang="en-US"`와 `<a:endParaRPr lang="en-US" dirty="0"/>`가 사라지고 `lang="zh-CN"`으로 덮어씌워짐.
- **고친 뒤 (PC·모바일 공통 결과)**:
  ```xml
  <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>Line 1</a:t></a:r><a:endParaRPr lang="en-US" dirty="0"/></a:p><a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>Line 2 edited</a:t></a:r><a:endParaRPr lang="en-US" dirty="0"/></a:p></p:txBody>
  ```
- 결과: `lang="en-US"`와 `<a:endParaRPr>` 유지.

#### 견본 2 — 합성 서식 견본(`01-formatted-notes.pptx`): 글머리표 + 굵은 빨강 강조 + 속성 있는 `<a:p …>`

- **원본 `<p:txBody>`** (문단 3개: P0 굵은 빨강 제목, P1 글머리표+혼합 런, P2 속성 붙은 문단 `<a:p xmlns:a="…">`):
  ```xml
  <p:txBody>
    <a:bodyPr wrap="square"/>
    <a:lstStyle><a:lvl1pPr marL="228600" indent="-228600"/></a:lstStyle>
    <a:p><a:pPr algn="l"/><a:r><a:rPr lang="ko-KR" sz="1400" b="1"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill></a:rPr><a:t>인사말</a:t></a:r><a:endParaRPr lang="ko-KR"/></a:p>
    <a:p><a:pPr lvl="1"><a:buChar char="•"/></a:pPr><a:r><a:rPr lang="ko-KR" sz="1200"/><a:t>핵심 수치: </a:t></a:r><a:r><a:rPr lang="ko-KR" sz="1200" b="1"/><a:t>42%</a:t></a:r><a:endParaRPr lang="ko-KR"/></a:p>
    <a:p xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:r><a:rPr lang="ko-KR" i="1"/><a:t>질의응답 5분</a:t></a:r><a:endParaRPr lang="ko-KR"/></a:p>
  </p:txBody>
  ```
- **편집**: P1의 `42%`만 `45%`로 고침(P0·P2는 손대지 않음).
- **고치기 전 (PC 현재 결과)**:
  - `getSlideNotes`가 P2(`<a:p xmlns:a="…">`)를 **아예 읽지 못해** `"인사말\n핵심 수치: 42%"`만 반환.
  - 저장 시 P2 `"질의응답 5분"`이 **영구 삭제**되고, `<a:bodyPr wrap="square"/>`, `<a:lstStyle>`, P0의 빨강·굵게, P1의 글머리표·혼합 굵게가 **모두 사라지며** 전 문단이 `lang="zh-CN"` 평문으로 바뀜.
- **고친 뒤 (PC·모바일 공통 결과)**:
  - `getSlideNotes`가 P0·P1·P2 세 줄 모두 읽음(`"인사말\n핵심 수치: 42%\n질의응답 5분"`).
  - `<a:bodyPr wrap="square"/>`와 `<a:lstStyle>` **바이트 그대로 유지**.
  - P0(`인사말`)과 P2(`<a:p xmlns:a="…">…질의응답 5분…</a:p>`) **바이트 그대로 유지**.
  - P1은 `<a:pPr lvl="1"><a:buChar char="•"/></a:pPr>`, 첫 런 `<a:t>핵심 수치: </a:t>`, 둘째 런의 `b="1"`을 유지한 채 `42%` → `45%`만 교체.

#### 견본 3 — 합성 빈 줄·줄바꿈 견본(`02-empty-br-notes.pptx`): 동아시아 글꼴 + 빈 줄(`<a:p/>`) + `<a:br>`

- **원본 `<p:txBody>`**: `<a:rPr lang="ko-KR" sz="1200"><a:ea typeface="함초롬바탕"/></a:rPr>`, 문단 사이 빈 줄 `<a:p/>`, 강제 줄바꿈 `<a:br>`.
- **편집**: 마지막 줄 뒤에 새 문단 1줄 추가.
- **고치기 전**: `<a:p/>`가 읽기에 빠져 빈 줄이 붙어 버리고, 저장 시 함초롬바탕·`sz="1200"`·`lang="ko-KR"`·`<a:br>`이 모두 사라지고 `lang="zh-CN"`으로 교체.
- **고친 뒤**: `<a:p/>`를 빈 줄 `""`로 읽어 문단 간격 유지, 안 고친 문단·`<a:p/>`·`<a:br>`은 바이트 그대로, 새로 붙은 줄은 직전 문단의 `<a:rPr>`(`lang="ko-KR"`, `함초롬바탕`)을 이어받음.

#### 견본 4 — 앞뒤 공백·속성 순서 다른 `<p:ph>`

- **원본 `<p:txBody>`**: `<p:ph idx="1" type="body"/>`, `<a:t>  들여쓰기 메모</a:t>`, `<a:rPr lang="ko-KR" sz="1400"><a:latin typeface="Arial"/><a:ea typeface="Noto Sans KR"/></a:rPr>`.
- **편집**: 같은 내용으로 저장(변경 없음) 또는 한 줄 수정.
- **고치기 전**: 변경 없이 `setSlideNotes`가 불려도 `<p:txBody>` 전체가 `lang="zh-CN"`으로 덮어쓰임.
- **고친 뒤**: 변경 없으면 `notesSlide` 파트 바이트 100% 동일. 수정 시에도 DrawingML 스키마에 맞게 평문 `<a:t>`에 앞뒤 공백을 그대로 유지하고 글꼴·언어 속성을 유지.

#### PC 기존 시험에 미치는 영향

- `packages/pptx-engine/tests/speaker-notes.test.ts`, `notes-comments.test.ts`, `schema-safe-patches-wave2.test.ts`, `packages/cli/tests/pptx-crlf-line-breaks.test.ts`, `apps/slides/tests/` 중 **`lang="zh-CN"`을 단언하는 노트 시험은 없다**(전체 저장소 `git grep` 확인 완료).
- 기존 시험은 모두 통과하며, 새 동작(속성 있는 `<a:p …>`, `<a:p/>`, 서식·안 고친 문단 바이트 보존, 변경 없음 무수정)을 지키는 회귀 시험을 `packages/pptx-engine/tests/`에 추가한다.

---

## 3. 노트가 없던 쪽에 새 노트를 만들 때와 PowerPoint 호환 확인

### 3.1 `notes.ts`가 추가·수정하는 패키지 파트 전체

슬라이드 `ppt/slides/slideK.xml`에 `notesSlide` 관계가 없을 때 `setSlideNotes(opened, K-1, text)`(`text`가 비어 있지 않을 때)가 하는 일은 다음과 같다(`notes.ts` 177–262줄).

1. **노트 마스터 확인·생성 (`ensureNotesMaster`, 177–222줄)** — 덱에 `ppt/notesMasters/notesMaster*.xml`이 하나도 없을 때만 1회 실행:
   - 새 파트 `ppt/notesMasters/notesMaster1.xml` 추가 (`<p:notesMaster>` + 빈 `<p:cSld><p:spTree>…</p:spTree></p:cSld>` + `<p:clrMap …/>`).
   - `[Content_Types].xml`에 `<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>` 추가.
   - `ppt/notesMasters/_rels/notesMaster1.xml.rels` 생성 → 기존 `ppt/theme/themeN.xml`과 `theme` 관계 연결.
   - `ppt/_rels/presentation.xml.rels`에 `notesMaster` → `notesMasters/notesMaster1.xml` 관계(`rId{max+1}`) 추가.
   - `ppt/presentation.xml`에 `<p:notesMasterIdLst><p:notesMasterId r:id="…"/></p:notesMasterIdLst>` 삽입(`</p:sldMasterIdLst>` 바로 뒤, 또는 기존 빈 `<p:notesMasterIdLst/>` 치환 — `pml.xsd` `CT_Presentation` 순서 `sldMasterIdLst → notesMasterIdLst → handoutMasterIdLst → sldIdLst → sldSz → notesSz` 준수).
2. **노트 슬라이드 생성 (`createNotesSlide`, 225–262줄)**:
   - 기존 `notesSlideN.xml` 최대 번호 + 1로 `ppt/notesSlides/notesSlide{N}.xml` 생성(`sldImg` 자리표시자 `id="2"` + `body` 자리표시자 `id="3" idx="1"` + `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>`).
   - `[Content_Types].xml`에 `<Override PartName="/ppt/notesSlides/notesSlide{N}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>` 추가.
   - `ppt/notesSlides/_rels/notesSlide{N}.xml.rels` 생성 → `rId1`: `notesMaster` → `../notesMasters/notesMaster1.xml`, `rId2`: `slide` → `../slides/slide{K}.xml`.
   - `ppt/slides/_rels/slide{K}.xml.rels`에 `notesSlide` → `../notesSlides/notesSlide{N}.xml` 관계 추가.
3. **본문 쓰기 (`setSlideNotes`, 122–132줄)**:
   - 생성된 `notesSlide{N}.xml`의 `body` 자리표시자 `<p:txBody>`에 노트 글을 쓰고 `archive.entries`에 저장.
4. **지켜야 할 경계**:
   - 노트를 쓰지 않은 다른 슬라이드에는 `notesSlide`를 만들지 않으며, 다른 모든 파트(`slide*.xml`, 그림, 미디어, 기존 `notesSlide`)는 원본 바이트 그대로다.
   - 노트가 없던 슬라이드에서 노트를 열었다가 아무것도 쓰지 않고 닫거나 빈 문자열만 남겼을 때는 `notesMaster`·`notesSlide`를 만들지 않는다(2.1절 무수정 가드).

### 3.2 PowerPoint에서 오류 없이 열리는지 확인하는 방법

| 단계 | 도구 / 환경                                                                                            | 확인 항목                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | OOXML XSD 스키마 검사 (`tools/ooxml-validate/validate-pptx.mjs`, `xmllint` + `pml.xsd`·`dml-main.xsd`) | `presentation.xml`, `notesMaster1.xml`, `notesSlideN.xml`, 모든 `.rels`, `[Content_Types].xml`의 문법·자식 순서·속성 범위가 ISO/IEC 29500-4 Transitional 스키마 오류 0건인지. (Windows 로컬에 `xmllint`가 없으므로 **CI Linux 실행에서 필수 통과 확인**.)                                                                                                                                                                                                                                                                      |
| 2    | 왕복·바이트 동일 시험 (`packages/pptx-engine/tests/`)                                                  | ① 노트가 없던 `01_standard_business.pptx`·`createBlankPptx()`의 1번 쪽에만 노트 추가 → 저장 → 재열기 시 노트 일치, 2~5번 쪽 무수정.<br>② 기존 노트 있는 덱에서 1문단만 수정 → 안 고친 문단·파트 바이트 동일.<br>③ 모바일 대역(`pptxNodeShims`) 경유 `savePptx` 출력의 XML 파트들이 Node `savePptx`와 바이트 동일.                                                                                                                                                                                                              |
| 3    | PC 이음오피스 슬라이드 편집기 (`apps/slides`)                                                          | 모바일에서 저장한 `.pptx`를 PC에서 열어 슬라이드 그림·발표자 노트 칸·발표자 보기(`PresenterView`)가 정상 표시되고 다시 저장되는지.                                                                                                                                                                                                                                                                                                                                                                                             |
| 4    | 실제 Microsoft PowerPoint (주인 PC / 수동 확인)                                                        | 노트가 없던 덱(`01_standard_business.pptx` 및 PowerPoint에서 만든 노트 없는 덱)에 모바일 코드로 노트를 추가해 저장한 파일을 **Microsoft PowerPoint에서 직접 열기**:<br>- "복구" 경고 창 없이 바로 열리는지<br>- 기본 보기의 아래 발표자 노트 칸에 한글·줄바꿈·특수문자(`& < >`)가 제대로 보이는지<br>- PowerPoint에서 노트를 이어서 고치고 다시 저장되는지<br>- **보기 → 슬라이드 노트(노트 페이지)**에서 페이지가 깨지지 않는지(최소형 `notesMaster1.xml`의 자리표시자 부재가 문제를 일으키면 Q4에 따라 별도 엔진 수정 논의). |

---

## 4. 모바일 화면 흐름

### 4.1 진입·편집·저장·나가기 흐름 (권장안: 공용 `editable: true` 기반)

```
[홈 / 다른 앱에서 열기]
   │
   ▼
[PPT 읽기 화면 — 보기 모드] (1판과 동일한 첫 화면)
   ├─ 상단 바: [‹] [PPT 아이콘] 발표자료.pptx   [공유] [편집] [⋯]
   ├─ 본문: 슬라이드(밀기·가장자리·두 손가락 확대) + 쪽 알약(‹ 1 / 6 ›) + 접기/펼치기 [노트] 칸
   ├─ (840px 미만) 아래 떠 있는 보기 도구: [찾기] [발표]
   ├─ (840px 이상) 상단 바에 [목록][찾기][발표], 오른쪽 360px 칸에 [노트]
   │
   │  들어가는 길 둘:
   │  ① 상단 바 [편집] 누름  ──▶  노트 칸이 닫혀 있었으면 자동으로 열고 편집 모드 진입
   │  ② 노트 칸 안의 [고치기] / 빈 노트 안내 누름  ──▶  onEnterEdit()로 같은 편집 모드 진입
   ▼
[노트 편집 모드] (`mode === 'edit'`, `showDefaultEditToolbar={false}`)
   ├─ 상단 바: [‹] 발표자료.pptx / (저장됨 · ● 저장 안 됨 · 저장 중)   [↶][↷] [완료] [⋯]
   ├─ 본문:
   │   ├─ 슬라이드 미리보기(여전히 밀기·쪽 알약 ‹ ›로 다른 슬라이드로 이동 가능 — 슬라이드 도형은 편집 안 함)
   │   └─ 노트 칸(항상 열림): 머리 줄("노트" + 키보드 내리기 [⌄]) + <textarea> ("발표자 노트를 입력하세요")
   ├─ 편집 중 다른 슬라이드로 이동(‹ › / 밀기 / 슬라이드 목록):
   │   └─ 현재 쪽의 초안을 확정(flush)해 컨트롤러·엔진에 반영한 뒤 다음 쪽 노트를 로드
   ├─ 저장:
   │   ├─ 상단 [완료]: 초안 확정 → 바뀐 것이 있으면 원본에 저장(읽기 전용·받은 파일이면 다른 이름으로 저장) → 성공 시 보기 모드로 복귀
   │   ├─ 상단 ● 저장 안 됨 누름: 편집 모드 유지한 채 즉시 저장
   │   ├─ [⋯] → 다른 이름으로 저장: 새 `.pptx`로 저장
   │   └─ 2초 멈춤 / 30초 주기 / 앱 백그라운드: 공용 `writeRecovery`로 복구 사본 자동 기록
   └─ 나가기:
       ├─ 편집 모드에서 [‹] / Android 뒤로: 저장 없이 보기 모드로 돌아감(● 저장 안 됨 유지)
       ├─ 보기 모드에서 [‹] (미저장 변경 있음): 공용 `UnsavedModal`([저장] / [저장 안 함] / [취소])
       └─ 보기 모드에서 [공유]: 미저장 변경이 있으면 고친 바이트(`mode: 'edited'`)를 임시 사본으로 공유(원본 무수정), 없으면 `mode: 'original'`
```

- **0장 덱 / 열기 실패**: `doc.editable = false`로 두어 편집 진입점을 숨긴다.
- **읽기 전용 / 받은 파일**: `App.tsx`의 기존 `enterEdit()`가 "받은 파일은 저장할 때 다른 이름으로 저장합니다" 안내(`homeRunSaveAsReceived`)를 띄우고, 저장 시 `saveAsFileBytes`로 넘어간다(마크다운·HTML과 같은 흐름).
- **슬라이드 본문 편집 오해 방지**: 편집 모드에서 노트 칸이 비어 있으면 안내 글(`"발표자 노트를 입력하세요"`), 편집 모드 처음 진입 시 1회 짧은 안내 띠 또는 노트 머리 보조 글(`"발표자 노트만 편집할 수 있습니다"`)로 범위를 명확히 알린다(강조 띠 없음, 의미 토큰 글자만).

### 4.2 한글 조합 (IME) 보호 규칙

모바일 Android·iOS 한국어 입력기(IME)에서 한글 마지막 글자가 잘리거나 커서가 튀는 문제를 막기 위해 아래 네 가지를 지킨다.

1. **조합 중 DOM 값 되쓰기 금지**: `<textarea>`에 `onCompositionStart` / `onCompositionEnd`로 `composingRef`를 추적한다. 입력 중에는 React가 `value`를 정규화(줄바꿈 치환·끝 공백 자르기 등)해 되덮지 않는다. `setSlideNotes`(XML 패치)는 매 자모마다 호출하지 않고 초안(`draft`)에만 담는다.
2. **쪽 전환·[완료]·[저장]·[↶]/[↷]·문서 전환 전 조합 확정(`flushDraft`)**:
   - 슬라이드 넘기기(`‹`/`›`/밀기/목록), `[완료]`, `● 저장 안 됨`, `[↶]`/`[↷]`, `doc.changesKnown()` 직전에 `flushDraft()`를 부른다.
   - `composingRef.current === true`이면 `textarea.blur()`로 OS IME에 조합 확정을 요청하고 `compositionend`(최대 150ms 안전 타임아웃)를 기다린 뒤 **`textareaRef.current.value`를 직접 읽어** 컨트롤러에 확정한다.
3. **실행 취소(Undo/Redo) 경계**:
   - 조합 중(`isComposing`)에는 되돌리기 이력을 쌓지 않는다. `compositionend`, 입력 멈춤(600ms), 줄바꿈, 쪽 전환, 블러 시점에 스냅숏을 쌓는다(최대 50단계).
   - `[↶]`/`[↷]`를 누르면 그 단계가 속한 슬라이드로 자동 이동하고 해당 노트 텍스트를 복원한다.
4. **저장 중 추가 입력 보존 (결정 0193의 9번)**:
   - 컨트롤러가 단조 증가 `editRevision`을 가진다. `save()` 시작 시 `savedRev = controller.editRevision()`을 기록하고, 비동기 `savePptx` + `saveFileBytes`가 끝난 뒤 `host.markDirty(controller.editRevision() !== savedRev)`로 판정한다. 저장 도중에 글자를 더 치면 `dirty`가 유지된다.
   - 설정 화면 덮임(`EditorLayer covered={true}`): 초안과 되돌리기 이력은 `PptxController`(문서 클로저)에 있으므로 설정에 다녀와도 입력 글이 그대로 남는다.

### 4.3 휴대폰(390px)과 태블릿(840px 이상) 차이

> `useViewportLayout.ts` 기준: `compact < 600px`, `medium 600–839px`, `expanded 840–1199px`, `large ≥ 1200px`. 옆 패널 전환(`isTablet`) 기준은 **840px**이다. (820px 세로 태블릿은 `medium`이라 아래 배치, 840px 이상 가로 태블릿·폴드는 `expanded`라 오른쪽 패널 배치.)

| 항목               | 휴대폰 (`compact` 390px / `medium` <840px)                                                                                                                                                     | 태블릿 (`expanded` ≥840px, `large` ≥1200px)                                                                   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 노트 칸 자리       | 슬라이드 아래 (`data-notes="below"`)                                                                                                                                                           | 슬라이드 오른쪽 고정 열 (`data-notes="side"`, 폭 `--m-panel-w: 360px`)                                        |
| 보기 모드 도구     | 아래 떠 있는 줄(`FloatingTools`: 찾기·발표), 쪽 알약(`‹ 1 / 6 ›`)은 슬라이드 아래 자기 줄                                                                                                      | 상단 바에 보기 도구(목록·찾기·발표), 쪽 알약은 슬라이드 아래 왼쪽                                             |
| 편집 모드 배치     | 아래 떠 있는 줄 숨김 → `.mobile-pptx` 아래 여백을 `var(--m-kb)`로 전환.<br>슬라이드는 위쪽에서 줄어들고(최소 ~140px 유지) 노트 `<textarea>`가 키보드 바로 위에서 스크롤(최소 160px 이상 확보). | 오른쪽 360px 패널 전체 높이를 `<textarea>`가 채움(아래 여백 `var(--m-kb)`). 슬라이드와 나란히 보며 노트 작성. |
| 키보드 내리기      | 노트 머리 줄 오른쪽에 `[⌄]`(`IconKeyboardHide`, 48×48) 단추 표시(`--m-kb > 0`일 때)                                                                                                            | 외장 키보드 전제(터치 키보드가 뜰 때도 같은 `[⌄]` 제공)                                                       |
| 가로 폰(`h < 480`) | 폭이 600px 이상이고 높이 < 480px이면 `data-notes="side"`로 전환해 슬라이드·입력칸 세로 압착 방지                                                                                               | 해당 없음                                                                                                     |
| 외장 키보드 단축키 | `<textarea>` 초점 중에는 `ArrowLeft`/`ArrowRight`/`PageUp`/`PageDown`이 슬라이드를 넘기지 않음(이미 207줄 가드 존재)                                                                           | 동일. `<textarea>` 밖에서는 화살표로 슬라이드 넘김, `Ctrl/Cmd+S` 저장은 추후 셸 규칙 따름                     |

---

## 5. 데이터: 읽기·쓰기·저장·복구·공유와 PC 동일성

### 5.1 읽기·편집·저장 데이터 흐름

1. **열기 (`pptxKind.tsx` → `pptxDocument.ts` → `deck.ts`)**:
   - 일반 열기: `client.readFileBytes(session.sessionId)` → `base64` → `openDeck(bytes)` → `@genoffice/pptx-engine`의 `openPptx(bytes)`.
   - **복구 사본 되살리기**: `open({ recoveryBytesBase64 })`가 넘어오면 `readFileBytes` 대신 `recoveryBytesBase64`로 `openDeck`을 연다(1판 `pptxKind.tsx`는 `recoveryBytesBase64`를 읽지 않았으므로 V8에서 반드시 지원!).
2. **노트 쓰기 (`deck.ts` → `pptx-engine`)**:
   - `deck.setSlideNotes(index, text)`가 `@genoffice/pptx-engine`의 `setSlideNotes(opened, index, text)`를 **그대로 호출**한다.
   - `setSlideNotes`는 `opened.archive.entries`의 해당 `notesSlide*.xml`(신규 시 `notesMaster1.xml`·`.rels`·`presentation.xml`·`[Content_Types].xml`)만 교체한다.
   - `deck.ts`는 `slideNotes(index)` 조회 시 방금 쓴 내용을 `getSlideNotes`로 바로 읽어오므로 `PptxSearchSheet`와 `NotesPanel`이 항상 같은 진실 원천을 본다.
3. **직렬화 (`deck.ts` → `savePptx`)**:
   - `deck.saveBytes()`가 `@genoffice/pptx-engine`의 `savePptx(opened)`를 **그대로 호출**해 `Uint8Array`를 만든다.
   - 검증 결과: `savePptx` → `buildZip`은 `stripStaleEmbeddedFonts`(노트만 고치면 `editedGlyphDemand`가 `null`이라 무동작) + `JSZip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } })`만 사용한다. **`node:fs`·`node:zlib`·`node:stream/promises`에 닿지 않으므로 기존 `editors/readers/build/pptxNodeShims.ts`를 고치지 않고 모바일 WebView에서 그대로 동작한다.**
   - `Uint8Array` → `base64` 변환은 큰 배열에서 스택 오버플로를 피하도록 32KB 청크 루프(`bytesToBase64`)로 처리한다.
   - 직렬화 작업은 컨트롤러 안에서 직렬 큐로 묶어 `save`와 `writeRecovery`가 동시에 `savePptx`를 부르지 않게 한다.
4. **원본 저장 / 다른 이름으로 저장 / 복구 사본 / 공유**:
   - **원본 저장**: `client.saveFileBytes(session.sessionId, base64)` (`READ_ONLY_URI` 반환 시 `saveAs`로 전환, `USER_CANCELLED`는 조용히 취소).
   - **다른 이름으로 저장**: `forceSaveAs || !session.writable || session.ephemeral`일 때 `client.saveAsFileBytes({ sessionId, suggestedName: session.name, format: 'pptx', bytesBase64 })` → `host.updateSession({ session: nextSession, dirty: ..., isUntitled: false })`.
   - **복구 사본**: `doc.writeRecovery` → `client.recoveryWrite({ docKey, format: 'pptx', title: session.name, bytesBase64 })`. `App.tsx`의 `orderRecovery`가 이미 `mobile_save_file_bytes`·`mobile_save_as_file_bytes`·`mobile_recovery_write`·`mobile_recovery_discard` 순서를 보장한다.
   - **공유**: `doc.dirty`가 `false`이면 1판 그대로 `mode: 'original'`(원본 바이트 바로 공유, `savePptx` 생략), `doc.dirty`가 `true`이면 `saveBytes()` 결과를 `mode: 'edited'`로 임시 사본 공유(원본 무수정).
   - **큰 `.pptx` 파일 저장 (고정 상한 없음)**: main의 `MobilePluginFileBridge::write_uri_bytes_atomic`(`apps/mobile/src-tauri/plugins/tauri-plugin-ieum-mobile/src/lib.rs`)가 이미 바이트를 `<cache>/ieum-tmp/home/write/`에 기록한 뒤 `write_uri_from_file` → `writeUriFromFile`(파일 경로 인자)로 스트리밍한다(`read_uri_bytes`·`share_file_bytes`도 파일 경로 통로). 따라서 Kotlin 플러그인의 2,000만 자(약 14.9MB) 문자열 한도는 이미 사라졌으며, V8은 고정 크기 상한으로 저장을 미리 거절하지 않는다. WebView↔Rust IPC까지 파일 청크로 나누는 별도 명령은 공용 파일(`recoveryOrder.ts`·`documentClient.ts`) 수정이 필요하므로 갈래 안에서 건드리지 않고, 기존 `client.saveFileBytes`·`client.saveAsFileBytes`를 그대로 쓰며 쓰기 실패 시 원본을 건드리지 않고 `dirty`를 유지한 채 오류 토스트를 띄운다.

### 5.2 PC와 같은 결과인지 확인하는 방법

- 모바일 V8과 PC(`apps/slides`)는 모두 `@genoffice/pptx-engine`의 **같은 `openPptx` · `setSlideNotes` · `savePptx`** 함수를 부른다.
- 단위 시험(`apps/mobile/tests/readers-pptx-adapter.test.ts` 패턴 그대로): Node 자식 프로세스(`node --import tsx`, 대역 없음)와 모바일 대역(`pptxNodeShims` 경유 jsdom)에서 **같은 입력 `.pptx` + 같은 `setSlideNotes` 호출 → `savePptx`**를 실행한 뒤, 두 결과 ZIP을 풀어 **모든 파트 목록과 각 파트의 바이트(특히 `notesSlide*.xml`, `notesMaster1.xml`, `presentation.xml`, `.rels`, `[Content_Types].xml`)가 100% 동일함**을 자동 검증한다.

---

## 6. 고칠 파일 목록과 공용 파일 영향

### 6.1 갈래 자리 안에서 고칠 파일

| 구분         | 경로                                                                                                                                                  | 할 일                                                                                                                                                                                |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 엔진(제한)   | `packages/pptx-engine/src/notes.ts`                                                                                                                   | 결정 0194의 2번 범위만: 속성 있는 `<a:p …>`·`<a:p/>` 읽기, 서식·무수정 문단 보존                                                                                                     |
| 엔진 시험    | `packages/pptx-engine/tests/speaker-notes.test.ts` (또는 새 시험)                                                                                     | 전후 견본 대조, 속성 문단·서식 보존·무수정 바이트 동일·신규 파트 생성 회귀 시험                                                                                                      |
| 모바일 PPT   | `apps/mobile/src/renderer/editors/readers/pptx/deck.ts`                                                                                               | `setSlideNotes`·`saveBytes` 노출                                                                                                                                                     |
| 모바일 PPT   | `apps/mobile/src/renderer/editors/readers/pptx/pptxDocument.ts`                                                                                       | 초안(`draft`)·기준선·`editRevision`·노트 Undo/Redo(50단계)·`setNotes`·`saveBytes`                                                                                                    |
| 모바일 PPT   | `apps/mobile/src/renderer/editors/readers/pptx/pptxKind.tsx`                                                                                          | `editable: true`, `recoveryBytesBase64` 열기, `save`·`writeRecovery`·`changesKnown`·`share`(edited/original)                                                                         |
| 모바일 PPT   | `apps/mobile/src/renderer/editors/readers/pptx/PptxWorkspace.tsx`                                                                                     | `NotesPanel` 보기/편집 전환, `<textarea>` IME 보호·`flushDraft`, 상단 `[↶][↷]`(`quickActions`), `showDefaultEditToolbar={false}`                                                     |
| 모바일 PPT   | `apps/mobile/src/renderer/editors/readers/pptx/pptxReader.css`                                                                                        | 편집 모드 `<textarea>`·키보드 여백(`--m-kb`)·가로 폰 대응 스타일(토큰만 사용)                                                                                                        |
| 문구(22언어) | `apps/mobile/src/renderer/i18n/readers/*.ts` (22개 언어 파일)                                                                                         | 새 키 약 8–10개 (`readersPptxNotesPlaceholder`, `readersPptxNotesEdit`, `readersPptxNotesOnlyHint`, `readersPptxSaveTooLarge`, `readersPptxSaveFailed` 등, `zh.ts` 기준 `satisfies`) |
| 모바일 시험  | `apps/mobile/tests/readers-pptx-view.test.tsx`, `readers-pptx-adapter.test.ts`, `readers-registry.test.ts` (및 새 `readers-pptx-notes-edit.test.tsx`) | `editable: true` 갱신, 노트 편집·IME 조합·쪽 전환·Undo/Redo·저장·복구·공유·PC 바이트 동등 시험                                                                                       |

### 6.2 공용 파일·다른 갈래와의 겹침

- **공용 파일 수정 없음**: `App.tsx`, `shell/EditorShell.tsx`, `recoveryOrder.ts`, `documentClient.ts`, `packages/mobile-bridge/**`, `apps/mobile/src-tauri/**`, `apps/mobile/native-config/**`, `editors/readers/build/**` 모두 **고치지 않는다.** (단, Q1에서 안 B를 고르면 `EditorShell.tsx`에 선택 prop이 필요하다.)
- **README "나란히 하지 않는 것" 확인**: `editors/readers/**`는 2판 2단계의 **EPUB 고치기**와 같은 폴더지만, 1단계 8개 갈래(V1–V8) 안에서는 V8만 `editors/readers/**`를 고치므로 1단계 갈래끼리는 겹치지 않는다. (`i18n/readers/**`도 V8만 건드린다.)

---

## 7. 새 의존 · 새 권한 · 기기 밖 전송 · 새 문서 형식

| 항목                          | 필요 여부 | 까닭                                                                                                                                                        |
| ----------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 새 npm 의존                   | **없음**  | `@genoffice/pptx-engine`, `jszip`, `buffer`, `@noble/hashes`가 1판 T5에 이미 설치됨                                                                         |
| 새 Rust / Kotlin / Swift 의존 | **없음**  | 기존 `mobile_save_file_bytes`·`mobile_save_as_file_bytes`·`mobile_recovery_*`·`mobile_share_file` 재사용                                                    |
| 새 OS 권한                    | **없음**  | 시스템 파일 선택 창(SAF / Files)만 사용                                                                                                                     |
| 기기 밖으로 나가는 데이터     | **없음**  | 파일 읽기·편집·저장·복구 모두 기기 안에서만 처리. AI 없음(`hasAi: false`). `PRIVACY.md` 변경 불필요                                                         |
| 새 문서 형식 등록             | **없음**  | `.pptx`는 1판 T5에서 Android(VIEW·EDIT·SEND)·iOS에 이미 등록됨(iOS `CFBundleTypeRole`은 1판 Word와 같이 `Viewer` 유지, 전체 슬라이드 편집 시 `Editor` 전환) |

---

## 8. 시험 계획과 실기기 한계

### 8.1 자동 시험으로 지키는 것 (실기기 없이 가능)

| 시험 위치                                                                     | 검증 내용                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/pptx-engine/tests/speaker-notes.test.ts` (확장)                     | ① 속성 있는 `<a:p …>`·`<a:p/>` 읽기.<br>② 기존 서식(`<a:bodyPr>`·`<a:lstStyle>`·`<a:pPr>`·`<a:rPr>`·`<a:endParaRPr>`·글머리표·색·굵게·혼합 런·`<a:br>`·`<a:fld>`) 보존.<br>③ 안 고친 문단·안 고친 슬라이드 바이트 동일.<br>④ 변경 없음 `setSlideNotes` 시 파트 바이트 동일.<br>⑤ 문단 추가·삭제·전체 지우기·앞뒤 공백(평문 `<a:t>`, `xml:space` 없음)·특수문자(`$&`, `<`, `&`)·스키마 순서(`txBody`/`bodyPr`).<br>⑥ 노트가 없던 쪽에 새 노트 추가 시 `notesMaster1.xml`·`notesSlideN.xml`·rels·`presentation.xml`·`[Content_Types].xml` 정합성.                                                                                                               |
| `packages/pptx-engine/tests/schema-safe-patches-wave2.test.ts` (CI `xmllint`) | 서식 있는 노트 수정 + 노트가 없던 덱에 새 노트 생성 결과를 `validate-pptx.mjs`(`pml.xsd`·`dml-main.xsd`)로 스키마 검증(오류 0건).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `apps/mobile/tests/readers-pptx-adapter.test.ts` (확장)                       | 모바일 대역(`pptxNodeShims`)으로 `openDeck` → `setSlideNotes` → `saveBytes`한 ZIP의 모든 파트가 Node 실행(`openPptx` → `setSlideNotes` → `savePptx`)과 바이트 동일.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `apps/mobile/tests/readers-pptx-notes-edit.test.tsx` (신규)                   | ① 보기 → `[편집]` / 노트 누르기로 편집 진입.<br>② 여러 슬라이드 오가며 노트 수정 → 각 쪽 독립 보존.<br>③ `compositionstart` 도중 쪽 넘김 / `[완료]` / `[↶]` 시 조합 확정 후 마지막 글자 유지.<br>④ `[↶]`/`[↷]` 되돌리기·다시 하기(쪽 이동 포함).<br>⑤ 저장 중 추가 입력 시 `dirty` 유지(결정 0193의 9번).<br>⑥ 읽기 전용·받은 파일 → `saveAsFileBytes` 전환, 저장 실패(대용량 등) 시 `dirty` 유지 + 알림.<br>⑦ `writeRecovery` → `recoveryBytesBase64`로 되살리기 왕복.<br>⑧ `dirty` 공유(`mode: 'edited'`) vs 무수정 공유(`mode: 'original'`).<br>⑨ 설정 화면 덮임(`EditorLayer covered`) 뒤 초안 유지.<br>⑩ `PptxSearchSheet`가 방금 고친 노트를 즉시 검색. |
| 저장소 공통 검사                                                              | `typecheck`, `lint`, `format:check`, `ds-guard`, `i18n-bundles`, `check:theme-colors`, `check:english-comments`, `check:lang-count`, `check:no-genspark`, `licenses`, 모바일 웹 번들 빌드.                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

### 8.2 실기기 없이 시험할 수 없는 것 (실기기·외부 프로그램 확인 필요)

| 항목                                                         | 왜 실기기/외부 확인이 필요한가                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Android·iOS 한국어 입력기(IME) 실동작**                    | jsdom의 `compositionstart`/`compositionend` 시뮬레이션은 실제 모바일 IME의 자동완성·블러 타이밍·자모 조합 커밋과 다름. 마지막 한글 음절 유실·커서 튐·iOS 16px 미만 자동 확대 없음을 실기기에서 확인해야 함.                                                                         |
| **가상 키보드 높이(`--m-kb`)와 슬라이드+입력칸 비율**        | Android edge-to-edge 및 iOS WKWebView의 실제 키보드 높이에서 슬라이드 미리보기와 `<textarea>` 스크롤이 겹치지 않는지, 상단 바가 밀리지 않는지 확인.                                                                                                                                 |
| **Android SAF 덮어쓰기 및 15MB 안팎 큰 `.pptx` 저장**        | 실제 문서 제공자(내 파일·Google 드라이브)에 덮어쓰기·다른 이름으로 저장·원본 보존 확인. 15MB 초과 파일의 다리 실패 메시지와 메모리(OOM) 확인.                                                                                                                                       |
| **iPhone WKWebView 메모리·복구 사본**                        | 사진이 많은 `.pptx`를 연 채 `savePptx` + `base64` 생성 시 순간 메모리 증가가 iOS 1.5~2GB 한도 안에서 견디는지.                                                                                                                                                                      |
| **실제 Microsoft PowerPoint / 한컴 쇼 / 구글 슬라이드 호환** | ① 노트가 없던 파일에 새 노트를 넣은 `.pptx`가 PowerPoint에서 복구 경고 없이 열리고, 기본 보기·노트 페이지 보기가 정상인지.<br>② PowerPoint·한컴·구글 슬라이드에서 서식 있게 만든 노트를 V8로 고쳐 저장한 뒤 원래 프로그램에서 다시 열었을 때 안 고친 서식·글머리표·색이 그대로인지. |

---

## 9. 주인 결정 (2026-12-02 확정, 모두 권장안)

| #   | 물음                                                                                         | 확정 결정                                                                                                                                                                                                                                                                                                                   |
| --- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | **노트 편집 진입 방식**: 공용 상단 바의 `[편집]`/`[완료]`를 그대로 쓸지?                     | **안 A 확정**: `pptxEditorKind.editable = true`로 공용 `[편집]`/`[완료]`·`● 저장 안 됨`·`[⋯] 다른 이름으로 저장`·복구 사본을 그대로 쓰고(공용 파일 수정 없음), 편집 모드에서 노트 칸을 자동 개방 + "발표자 노트만 편집할 수 있습니다" 보조 글을 표시한다.                                                                   |
| Q2  | **노트가 없던 쪽에 새로 만들 때의 `lang` 속성** (`notes.ts` 93·97·98·247줄의 `lang="zh-CN"`) | **안 A 확정**: 기존 노트는 원래 `lang` 유지. 새 노트는 덱의 `defaultTextStyle`/슬라이드에서 언어를 추론하고 없으면 `lang` 생략(`zh-CN` 고정값 제거). PC 저장 결과도 바뀌므로 전후 대조에 포함한다.                                                                                                                          |
| Q3  | **문단 안 강제 줄바꿈 `<a:br/>` 읽기 처리** (결정 0194 범위 경계)                            | **안 A 확정**: `<a:br/>` 읽기는 바꾸지 않는다(결정 0194 범위 준수). 고치지 않은 문단은 바이트 그대로 보존된다.                                                                                                                                                                                                              |
| Q4  | **새로 만든 `notesMaster1.xml` 구조** (`ensureNotesMaster`)                                  | **안 A 확정**: 현행 최소형(`pml.xsd` 통과)을 유지한다. 구현 뒤 주인 PC PowerPoint(기본 보기·노트 페이지 보기)로 확인해 문제가 있을 때만 별도 엔진 수정을 논의한다.                                                                                                                                                          |
| Q5  | **구현 전 견본 대조용 `.pptx` 파일**                                                         | **합성 견본 확정**: 서식 있는 노트(굵게·색·글꼴·글머리표·여러 문단·속성 있는 `<a:p>`·`<a:br/>`)가 든 작은 `.pptx` 3개를 합성해 저장소 시험 견본(`packages/pptx-engine/tests/fixtures/notes/`)으로 두고 전후 대조한다. 결과 파일은 `F:\ieum-scratch\mobile-v2-base\pptx-notes-check\`에 남겨 주인 PC PowerPoint 확인에 쓴다. |

---

## 10. 일의 크기와 병목

- **예상 규모**: 에이전트 작업 공간 1개 × **약 1~1.5일**(구현·단위/통합 시험·22개 언어 문구·검사 통과).
  - 1단계(엔진 `notes.ts` 수정 + 전후 견본 대조 시험): 약 0.3일
  - 2단계(모바일 `deck.ts`·`pptxDocument.ts`·`pptxKind.tsx` 저장/복구/공유/Undo + PC 바이트 동등 시험): 약 0.4일
  - 3단계(모바일 `PptxWorkspace.tsx`·`pptxReader.css` UI/IME + 22개 언어 문구 + 화면 통합 시험·검사): 약 0.5일
- **병목**:
  1. 실제 Microsoft PowerPoint·한컴 쇼·구글 슬라이드 견본 대조 및 PowerPoint 열기 수동 확인(주인 PC 필요).
  2. CI 환경(`xmllint` 있는 Linux)에서 `validate-pptx.mjs` 스키마 검증 통과 확인.
  3. 실기기(Android·iOS) 한글 IME 조합 및 키보드 높이·대용량 저장 확인.

---

## 11. 새 화면 시안 (저장소 밖 임시 폴더)

시안 HTML·그림은 `F:\ieum-scratch\mobile-v2-base\design\pptx-notes\index.html`에서 볼 수 있다.

- `01-phone-view-notes-open-light.png` (390×844, 밝게): 보기 모드에서 노트 칸 펼침 + `[편집]`/`[고치기]` 진입점.
- `02-phone-edit-notes-light.png` (390×844, 밝게): 편집 모드(키보드 열림 상태, 상단 `● 저장 안 됨`·`[↶][↷]`·`[완료]`, 슬라이드 미리보기 + 노트 `<textarea>`).
- `03-phone-edit-empty-light.png` (390×844, 밝게): 노트가 없던 슬라이드에서 새 노트 작성 시작 화면.
- `04-phone-edit-notes-dark.png` (390×844, 어둡게): 편집 모드 어두운 테마(슬라이드 본문은 흰 문서 그대로 유지, 틀만 어두운 토큰).
- `05-tablet-edit-notes-light.png` (840×700, 밝게): 태블릿(`expanded` 840px) 오른쪽 360px 노트 패널 편집 화면.
- `06-tablet-edit-notes-dark.png` (840×700, 어둡게): 태블릿(`expanded` 840px) 어두운 테마.
