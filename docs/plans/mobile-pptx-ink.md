# 모바일 PPT 슬라이드 위 펜 메모 설계

상태: **주인 승인 완료(Q1~Q7 모두 권장안, 2단계 구현 완료 · [결정 0226](../tracking/decisions/0226-mobile-pptx-ink.md))** · 2026-12-06  
근거: 안드로이드 알파 의견 시트 5행(2026-11-29, 갤럭시 S21 FE / Android 16), [결정 0194](../tracking/decisions/0194-mobile-v2-track-owner-decisions.md)(PPT 발표자 노트 쓰기, PR #741), [결정 0198](../tracking/decisions/0198-mobile-read-only-ai-and-pdf-export.md)(PPT 읽기 전용 AI·가리기·PDF 내보내기), [결정 0224](../tracking/decisions/0224-mobile-logo-indigo-and-one-shape.md), [결정 0226](../tracking/decisions/0226-mobile-pptx-ink.md) · [`apps/mobile/DESIGN.md`](../../apps/mobile/DESIGN.md)  
화면 시안: `F:\ieum-scratch\mobile-alpha-1206\t5-pptx-ink\design\` (별도 HTML 시안 4종)

## 주인 결정(12-06): Q1~Q7 권장안

저장소 주인이 8절 질문 Q1~Q7을 **모두 권장안**으로 확정했다.

- **Q1**: 1차 범위는 슬라이드 위 손글씨(펜·형광펜·지우개)로 두고, 기존 발표자 노트와 같은 편집 막대(`[펜][형광펜][지우개][노트]`)에 통합한다.
- **Q2**: 저장 형식은 PC 이음오피스(`apps/slides`)와 동일한 `p:pic` 투명 2× PNG + `aislides-ink` 이름 + `descr` 점 JSON(`v:1`, 1280px 기준)으로 한다. PC `apps/slides/src/renderer/ink.ts`를 상대 경로로 직접 가져다 쓴다(복사 금지).
- **Q3**: 문서 엔진 패키지(`packages/pptx-engine`, `pptx-ops`, `pptx-render`) 수정은 **0줄**로 유지한다.
- **Q4**: `apps/mobile/src/renderer/editors/pdf/features/draw/penInput.ts`를 공용 경로 `apps/mobile/src/renderer/editors/shared/penInput.ts`로 옮겨 PDF와 PPT가 스타일러스/손가락 규칙과 기기 설정을 공유한다.
- **Q5**: 1차는 균일 굵기 + `getCoalescedEvents()` 고주사율 수집으로 구현하고, 필압 가변 굵기는 실기기 확인 뒤 후속 과제로 둔다.
- **Q6**: 상단 `[편집]`은 `[펜]` 활성(휴대폰 노트 접힘)으로, 노트 칸의 `[노트 편집]`은 `[노트]` 활성으로 시작한다.
- **Q7**: 발표 보기(`PptxShow`) 판서는 **이번 2단계에서 구현하지 않고** 후속 갈래로 남긴다.

---

## 1. 제안 해석과 권장 범위

> 사용자 제안(11-29, 갤럭시 S21 FE / Android 16):  
> "PDF·엑셀·PPT를 확인해 봤습니다. 특히 PDF에서 글씨를 추가할 수 있는 것, 서명을 넣을 수 있는 것이 좋습니다. PPT에서 PPT 시트 위에 메모를 쓸 수 있으면 좋겠습니다."

제안의 "PPT 시트 위에 메모"는 세 가지로 해석할 수 있다.

| 해석                                             | 뜻                                                                                  | 현재 상태                                                                                                   | 장단점                                                                                                                                                                    | 권장 여부                                                            |
| ------------------------------------------------ | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **(가) 슬라이드 위 손글씨(펜·형광펜·지우개)**    | 슬라이드 캔버스 위에 손가락·스타일러스로 직접 밑줄·동그라미·손글씨 메모를 쓰고 저장 | **없음** (PC `apps/slides`에는 [그리기] 탭으로 이미 있음: `ink.ts`, `InkOverlay.tsx`)                       | 직전 문장의 "PDF 서명·그리기" 경험과 가장 가깝다. 휴대폰·태블릿에서 자료 검토·강의 필기에 바로 쓰인다.                                                                    | **1차 구현 권장**                                                    |
| **(나) 메모 상자(글상자) · 검토 댓글(`<p:cm>`)** | (나-1) 슬라이드 위 텍스트 도형/포스트잇 상자 넣기, (나-2) 검토 댓글 목록 작성       | **모바일 없음** (엔진에는 `addElement`와 `comments.ts`가 이미 있고, PC `apps/slides`에 `CommentsPane` 존재) | 작은 휴대폰 화면에서 손글씨 대신 타자로 짧은 메모를 남길 수 있다. 다만 글상자는 본문 도형과 섞여 발표 때 그대로 보이고, 댓글은 슬라이드 "위"가 아니라 별도 시트 목록이다. | **보조·후속 갈래 권장** (필요 시 검토 댓글 시트를 별도 2단계로 분리) |
| **(다) 발표자 노트**                             | 슬라이드 아래/옆의 발표자 노트 칸에 글 쓰기                                         | **이미 구현됨** (결정 0194, PR #741, `PptxWorkspace.tsx` `NotesPanel`)                                      | 이미 편집·저장·되돌리기·복구 사본이 동작한다. 다만 편집 시 "발표자 노트만 편집할 수 있습니다"(`readersPptxNotesOnlyHint`)로 열려 슬라이드 위 메모 요구를 채우지 못한다.   | **기존 유지 + 통합** (편집 모드에서 펜과 나란히 전환)                |

### 권장안

- **1차 범위**: **(가) 슬라이드 위 펜·형광펜·지우개**를 기존 PPT 편집 모드(발표자 노트)에 통합한다. 편집 막대 한 줄에 `[펜] [형광펜] [지우개] [노트]`를 두어, 사용자는 한 편집 모드 안에서 슬라이드 위 필기와 발표자 노트 작성을 오간다.
- **후속 범위**: 검토 댓글(`<p:cm>`) 시트와 발표 보기(`PptxShow`) 판서는 별도 갈래로 떼어 낸다(6절·8절).

---

## 2. 저장 형식 비교와 견본 확인

PPTX(OOXML) 안에 "슬라이드 위 메모"를 저장하는 다섯 가지 형식을 비교한다. 특히 **PC 이음오피스(`apps/slides`)가 이미 [그리기] 탭에 쓰고 있는 방식(`p:pic` + `aislides-ink` + `descr` JSON)**을 후보에 넣어 비교해야 PC↔모바일 호환과 엔진 수정 여부를 정확히 판단할 수 있다.

### 2.1 형식별 호환·편집 비교표

| 저장 형식                                                                     | OOXML 구조                                                                                                                | PowerPoint (PC·모바일)                                                                                    | 한컴 한쇼                                                           | Google Slides                                       | 이음오피스 PC (`apps/slides`)                                                                                                            | 비고                                                                                                                       |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **1. 투명 PNG 그림 + 벡터 메타 (`aislides-ink`)** _(PC 이음오피스 기존 방식)_ | `<p:pic>` (2× 투명 PNG) + `p:cNvPr name="aislides-ink …"` + `descr`에 벡터 점 JSON (`v:1`)                                | **보임** (모양 그대로) · 그림 선택/이동/크기/삭제 가능 · 잉크 지우개·색 변경 불가                         | **보임** · 그림 선택/이동/삭제 가능                                 | **보임** · 그림 선택/이동/삭제 가능                 | **보임 + 그리기 지우개로 획 단위 삭제 + 이동/크기/삭제** (`ink.ts`, `InkOverlay.tsx`)                                                    | **엔진·PC 수정 0줄**. 단, 비트맵(2×)이라 과도한 확대 시 흐림, 획마다 PNG 증가(파일 크기 ↑).                                |
| **2. 자유형 도형 선 (`a:custGeom`)**                                          | `<p:sp>` + `<a:custGeom><a:pathLst><a:path fill="none">` + `<a:noFill/>` + `<a:ln cap="rnd"><a:round/>`                   | **보임** (벡터 선명) · 도형 선택/이동/삭제/색·굵기 변경/점 편집 가능 · 잉크 지우개 불가                   | **보임** · 도형 선택/이동/삭제/색·굵기 변경 가능                    | **보임** · 도형 선택/이동/삭제/선 색·굵기 변경 가능 | **보임** (`parseCustGeom`→`NodeBody` `<Path>`) · 선택/이동/삭제/색 변경 가능 · **기존 PC 그리기 지우개는 미인식**(`ink.ts` 확장 필요)    | 벡터(초경량·무한 선명). 단, **엔진 수정 필요**(`custgeom.ts`, `insert.ts`), 단일 `<a:ln>`으로 가변 필압 표현 불가.         |
| **3. PowerPoint 네이티브 잉크 (`p14:contentPart` + InkML + 대체 그림)**       | `<mc:AlternateContent><mc:Choice Requires="p14"><p:contentPart r:id>` (`ppt/ink/inkN.xml` InkML) + `<mc:Fallback><p:pic>` | **보임 + 네이티브 잉크 편집**(잉크 지우개·올가미·색 변경·잉크 재생)                                       | 최신판 일부 보임(구버전은 대체 그림 또는 미표시) · 잉크 편집 제한적 | 대체 그림 표시 또는 미표시 · 잉크 편집 불가         | **대체 그림만 보임** (`parse.ts:447-456` `p14:xfrm` 보정) · 선택→삭제만 가능 · **이동 시 `p14:xfrm` 미동기화 위험** · 그리기 지우개 불가 | **엔진 대규모 수정**. InkML + 대체 PNG 이중 저장(용량 최대). Microsoft 확장 스키마 미세 오류 시 PowerPoint 복구 경고 위험. |
| **4. 검토 댓글 (`p:cm` 클래식 / `p188:cm` 현대)**                             | `ppt/commentAuthors.xml` + `ppt/comments/commentN.xml` (`<p:cm>` + `<p:pos>`)                                             | 클래식 `<p:cm>`은 **보임**(MS 365 최신판은 구버전 댓글/변환 안내 표시, 현대 댓글 `p188:cm`은 별도 스키마) | **보임** · 조회/추가/삭제 가능                                      | **보임** · 댓글 스레드로 조회/편집                  | **보임 + 추가/답글/삭제** (`CommentsPane.tsx`, `comments.ts`)                                                                            | 슬라이드 "위" 손글씨가 아니라 별도 검토 패널 텍스트. 엔진에 클래식 `<p:cm>` 이미 구현됨.                                   |
| **5. 메모 상자(텍스트 도형)**                                                 | `<p:sp>` (`txBox="1"` 또는 `roundRect` + `fillColor`) + `<p:txBody>`                                                      | **보임 + 글/위치/색/삭제**                                                                                | **보임 + 글/위치/색/삭제**                                          | **보임 + 글/위치/색/삭제**                          | **보임 + 글/위치/색/삭제**                                                                                                               | **엔진 수정 0줄**. 본문 도형과 섞여 발표 화면에 그대로 노출됨.                                                             |

> **표의 검증 범위 구분**: 이음오피스 PC(`apps/slides`)와 `pptx-engine`·`pptx-render` 열은 저장소 소스와 테스트를 직접 읽어 확인했다. PowerPoint(PC·모바일)·한컴 한쇼·Google Slides 열은 OOXML 명세와 각 앱의 공지된 동작에 따른 정리이며, 2단계 구현 시 생성한 `.pptx` 결과물을 실제 앱에서 열어 교차 확인해야 한다(7절).

### 2.2 저장소 견본(`tests/fixtures`)과 기존 테스트 실제 확인 결과

저장소 안의 `.pptx` 견본 파일 6개를 전수 검사했다.

- `apps/shell/build/shell-new/blank.pptx` (5,518B)
- `packages/pptx-engine/tests/fixtures/01_standard_business.pptx` (32,396B, 슬라이드 5장, 그림 1개)
- `packages/pptx-engine/tests/fixtures/05_unicode_cjk_emoji.pptx` (28,318B, 슬라이드 1장)
- `packages/pptx-engine/tests/fixtures/notes/01-formatted-notes.pptx` (10,649B, 슬라이드 2장, 노트 1장)
- `packages/pptx-engine/tests/fixtures/notes/02-empty-br-notes.pptx` (9,517B, 슬라이드 2장, 노트 1장)
- `packages/pptx-engine/tests/fixtures/notes/03-no-notes-deck.pptx` (6,944B, 슬라이드 2장)

**확인 사실**:

1. 6개 `.pptx` 견본 모두에 `custGeom`, `p:contentPart`(InkML), `aislides-ink`, `<p:cm>`, `mc:AlternateContent`가 들어 있지 않다(`custGeom=False`, `ink=False`, `cm=False`, `ac=False`). 실제 Microsoft PowerPoint가 생성한 잉크/현대 댓글 외부 견본 파일은 현재 저장소에 없다.
2. 대신 각 형식에 대한 엔진·PC 합성 테스트가 저장소에 존재하며, 코드로 다음을 확인했다.
   - **PC 기존 잉크(`aislides-ink`)**: `apps/slides/tests/ink.test.ts:79-150`에서 `addPicture(name: 'aislides-ink …', descr: payload)` → `savePptx` → `openPptx` → `buildRenderSlide` → `inkNodesOf` → `inkNodeHitTest` 전체 왕복이 이미 검증되어 있다. 악성 `descr` 방어(최대 20,000점, `width ≤ 200`, 비유한 좌표 거부)도 구현되어 있다(`apps/slides/src/renderer/ink.ts:58-104`).
   - **자유형 `a:custGeom`**: `packages/pptx-engine/tests/custgeom-write.test.ts:30-106`에서 `custGeomXml` + `setShapeCustomGeometry` 왕복을 검증한다. 단, `custgeom.ts:488`이 `<a:path w="…" h="…">`에 `fill="none"` 속성을 쓰지 않아 열린 선(polyline)으로 쓰면 `parseCustGeom`이 `strokePath`가 아닌 `path`로 분류한다(`custgeom.ts:307-312`).
   - **PowerPoint 잉크(`p14:contentPart`)**: `packages/pptx-engine/tests/ink-fallback.test.ts:1-21`과 `parse.ts:447-456`은 `mc:Choice`의 `p:contentPart/p14:xfrm` 좌표를 가져와 `mc:Fallback`의 `p:pic`에 덮어쓰는 **읽기 전용 fallback**만 다룬다. `resource-cleanup.ts:60`의 `OWNED_RESOURCE_PREFIXES`에 `'ppt/ink/'`가 등록되어 있어, 기존 PowerPoint 잉크 요소를 삭제하면 연결된 `ppt/ink/` 파트는 정리된다.
   - **클래식 댓글(`<p:cm>`)**: `packages/pptx-engine/tests/notes-comments.test.ts:64-129`에서 `addSlideComment` → `savePptx` → `openPptx` → `deleteSlideComment`(마지막 댓글 삭제 시 파트·rels·`[Content_Types]` override 회수까지) 왕복이 검증되어 있다.

### 2.3 권장 저장 형식

**1안(권장): PC 이음오피스 기존 방식인 `p:pic` 투명 2× PNG + `aislides-ink` `descr` JSON**

- **근거 1 (엔진 무수정 원칙)**: `CLAUDE.md` 4번("문서 엔진의 동작과 문서 안에 저장되는 식별자를 바꾸지 않는다")과 `docs/standards.md`를 어기지 않고 **문서 엔진 수정 0줄**로 구현할 수 있다.
- **근거 2 (PC↔모바일 양방향 지우개 호환)**: PC 이음오피스에서 그린 잉크를 모바일 지우개로 지우고, 모바일에서 그린 잉크를 PC [그리기] 지우개로 지우는 양방향 호환이 코드 수정 없이 즉시 성립한다.
- **근거 3 (외부 앱 표시 확실성)**: 투명 PNG 그림은 PowerPoint(PC·모바일)·한쇼·Google Slides·Keynote·PDF 내보내기 어디서나 모양이 어긋나지 않고 파일 복구 경고를 유발하지 않는다.
- **용량·성능 완화책**:
  - `strokeBounds`로 획의 실제 경계 상자(여백 `width/2 + 1px`)만 잘라 2× 해상도로 래스터화한다(PC `ink.ts:221-252`와 동일, 전체 슬라이드 크기 PNG를 만들지 않는다).
  - 짧은 1획 기준 보통 2~12KB 수준이다. 한 슬라이드에 50획을 써도 ~300KB 안팎이며, 지우개로 지우면 `deleteElement` → `cleanupDeletedElementResources`가 미참조 `ppt/media/imageN.png`를 즉시 회수한다(`resource-cleanup.ts:316-322`).
  - 고해상도 확대 시 약간 흐려지는 한계는 있으나, 모바일 메모 용도(표시·밑줄·간단한 필기)에서는 실용상 충분하다.

**2안(차선): 자유형 `a:custGeom` 선**

- 주인이 "벡터 선명도·최소 파일 크기·PowerPoint에서 선 색/굵기 재편집"을 PC 지우개 즉시 호환 및 엔진 무수정보다 우선한다면 2안을 택할 수 있다. 이 경우 3.2절의 최소 엔진 수정과 PC `apps/slides` 수정을 함께 승인받아야 한다.

---

## 3. 문서 엔진·연산·렌더 수정 범위

문서 엔진 패키지(`packages/pptx-engine`, `packages/pptx-ops`, `packages/pptx-render`) 수정은 저장소 주인 확인 사항이다.

### 3.1 권장안(1안: `p:pic` + `aislides-ink`) 선택 시

| 패키지                 | 수정할 파일 | 수정 줄 수 | 이유                                                                                                                                                                                                                                   |
| ---------------------- | ----------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/pptx-engine` | **없음**    | **0줄**    | `addPicture` (`src/insert.ts:599-631`), `deleteElement` (`src/insert.ts:638-649`), `cleanupDeletedElementResources` (`src/resource-cleanup.ts:316-322`), `savePptx`/`commitSaved` (`src/index.ts:747-840`)가 이미 공개 API로 존재한다. |
| `packages/pptx-ops`    | **없음**    | **0줄**    | 모바일 PPTX 편집기는 `deck.ts`에서 `@genoffice/pptx-engine`을 직접 호출한다(`notes.ts`와 동일 경로). `pptx-ops`에도 `addPicture`·`deleteElements`가 이미 등록되어 있다.                                                                |
| `packages/pptx-render` | **없음**    | **0줄**    | `buildPicture`가 `name`과 `descr`을 `PictureRenderNode`로 그대로 전달한다(`apps/slides/tests/ink.test.ts:108-116`).                                                                                                                    |

#### 모바일 Node 대역(`pptxNodeShims`) 점검

`apps/mobile/src/renderer/editors/readers/build/pptxNodeShims.ts`와 `node-shims/`를 확인한 결과:

- `addPicture` → `addImageMediaAndRel` + `creationIdXml()`은 `Buffer.from`, `globalThis.crypto.randomUUID()`만 사용한다.
  - `Buffer`는 `pptxNodeShims.ts:96`이 `node-shims/buffer.ts`로 주입하고, `randomUUID`는 브라우저 `globalThis.crypto.randomUUID()`가 직접 동작한다.
  - **주의**: 구형 WebView나 비보안 컨텍스트에서 `globalThis.crypto.randomUUID`가 없을 경우 `xml-utils.ts:129`가 호출 실패할 수 있다. Android Tauri(`http://tauri.localhost` / `https://tauri.localhost`)와 iOS Tauri(`tauri://localhost`)는 모두 secure context지만, jsdom 시험 환경과 구형 웹뷰 방어를 위해 모바일 부팅 시 polyfill 존재 여부를 단위 시험으로 확인한다.
- `deleteElement` → `cleanupDeletedElementResources`는 `Buffer.from`, `Map`, 정규식만 쓰므로 `node:zlib`·`node:fs`에 닿지 않는다.
- PNG 인코딩은 Node `zlib`가 아니라 **WebView Canvas2D `canvas.toDataURL('image/png')` / `toBlob('image/png')`**가 수행하므로 `node-shims/zlib.ts`를 건드릴 필요가 없다.

#### 모바일 가리기(`REDACT_EXT_URI`) 안전 경계 점검 (중요 발견)

현재 `apps/mobile/src/renderer/editors/readers/pptx/deck.ts:242-259`의 `marksAtOpen(index)`는 슬라이드 파트(`ppt/slides/slideN.xml`)에 열 때 가리기 표시(`REDACT_EXT_URI`)가 있었고 `archive.entries.get(slide.path)`의 바이트가 원본과 달라지면 `markedPartChanged: true`를 돌려주어 읽기 전용 AI 전송을 차단한다(`pptxAiText.ts:193-195`).

- `addPicture` / `deleteElement`는 기존 요소의 `anchor.originalXml`을 건드리지 않고 새 `<p:pic>`만 추가·제거하므로 기존 텍스트 런의 `<a:extLst>` 가리기 표식을 손상시키지 않는다.
- 단, `savePptx` 뒤 `commitSaved`를 부르거나, 되돌리기(`undo`)를 위해 `archive.entries`에 슬라이드 XML을 쓰면 `sameBytes(openedEntries.get(slide.path), archive.entries.get(slide.path))`가 `false`가 되어 **가리기가 있던 슬라이드에 잉크를 그린 뒤 AI 읽기가 불필요하게 막히는 오탐**이 발생할 수 있다.
- **대응(모바일 레이어 `deck.ts`만 수정, 엔진 무수정)**:
  1. 잉크 편집 중에는 `slide.elements` 모델 변경과 `archive.entries`(추가된 `ppt/media/imageN.png`, `rels`, `[Content_Types].xml`)만 다루고, 슬라이드 XML의 가리기 텍스트 런 바이트는 열 때의 `openedEntries` 기준으로 변경되지 않았음을 보장한다.
  2. `deck.ts`의 `marksAtOpen`에서 `slide.path` 비교 시, 잉크 편집(요소 추가/삭제)만 일어난 슬라이드는 기존 요소의 `anchor.originalXml`이 열 때와 동일하므로, `partXml(index).slide`는 `patchSlideXml(slide)`(현재 라이브 XML)를 돌려주고 `redactPptxPartXml`이 여전히 모든 가리기 표식을 정상 해석할 수 있는지 검증한다(기존 가리기 표식이 하나라도 유실되면 `RedactionMarkError`로 닫힌 실패 유지).
  3. 특히 **가리기 표식이 붙은 기존 그림**은 `aislides-ink`가 아니므로 모바일 지우개가 절대로 건드리지 않는다(`inkNodesOf`가 `name.startsWith('aislides-ink')` + 유효 `descr` JSON만 대상).

### 3.2 대안(2안: 자유형 `a:custGeom` 선) 선택 시 최소 엔진 수정 범위

만약 주인이 2안(벡터 `a:custGeom`)을 선택하면 아래 **최소 범위**의 엔진 수정 승인이 필요하다.

| 패키지                 | 파일                                                 | 필요한 최소 변경                                                                                                                                                                                               | 까닭                                                                                                                                                                       |
| ---------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/pptx-engine` | `src/custgeom.ts`                                    | `CustGeomPath`에 `fill?: 'none'` 옵션 추가, `custGeomXml`에서 `<a:path w="…" h="…" fill="none">` 출력                                                                                                          | 열린 자유형 선이 채움 경로로 오해받지 않도록 OOXML `fill="none"` 명시. 기존 `parseCustGeom`(`custgeom.ts:307-312`)은 `fill="none"`일 때 `strokePath`로 분류해 이미 처리함. |
| `packages/pptx-engine` | `src/insert.ts`                                      | `NewElementOptions`에 `customGeometry?: CustGeomPath`, `noFill?: boolean`, `stroke.cap`/`stroke.join`, `name?: string`, `descr?: string`, `noTextBody?: boolean` 지원(또는 `addFreehandStroke` 전용 함수 추가) | 현재 `buildSpXml`(`insert.ts:180-208`)은 `prstGeom`과 빈 `<p:txBody>`를 강제하고 `<a:noFill/>`·`cap="rnd"`·`<a:round/>`·`name`/`descr`을 쓰지 못함.                        |
| `packages/pptx-engine` | `src/index.ts`                                       | 추가된 옵션/함수 re-export                                                                                                                                                                                     | 외부 패키지(`apps/mobile`, `apps/slides`, `pptx-ops`) 노출                                                                                                                 |
| `packages/pptx-ops`    | `src/ops/insert-ops.ts`, `src/prompts/ops/insert.md` | (PC/CLI와 계약 동기화 시) `addElement`에 위 선택 필드 검증·문서 추가                                                                                                                                           | `tests/op-docs-sync.test.ts` 일치 유지                                                                                                                                     |
| `packages/pptx-render` | **없음**                                             | 0줄                                                                                                                                                                                                            | `build-slide.ts:406-410`과 `fill.ts:115-126`이 `strokePathData`, `cap`, `join`, `#RRGGBBAA` 알파를 이미 지원함.                                                            |
| `apps/slides`          | `src/renderer/ink.ts`, `src/renderer/NodeBody.tsx`   | `inkNodesOf`가 `shape` + `aislides-ink` `descr`도 인식하도록 확장; `NodeBody.tsx:595` `<Path>`에 `hitStrokeWidth={Math.max(sw, 12)}` 추가                                                                      | PC 그리기 지우개 호환 및 얇은 자유형 선 클릭 선택성 확보.                                                                                                                  |

### 3.3 대안(3안: `p14:contentPart` + InkML) 선택 시 (비권장)

`packages/pptx-engine/src/inkml.ts`(신규), `parse.ts`, `index.ts`, `xml-utils.ts` 등에 InkML 파서·직렬화기·`p14:contentPart`·`mc:AlternateContent` + Fallback PNG 생성기를 모두 신설해야 하며, `apps/slides`도 InkML 이동 시 `p14:xfrm` 동기화와 지우개 인식을 새로 짜야 한다. 원본 GenOffice와의 괴리가 가장 크고 PowerPoint 스키마 오류 위험이 높아 비권장한다.

### 3.4 바꾸지 않은 슬라이드의 저장 바이트 동일성 검증 방법

`packages/pptx-engine/src/index.ts:849-879` (`buildZip`)는 `slideIsDirty(s)`가 거짓인 슬라이드를 패치하지 않고 `archive.entries`의 원본 `Uint8Array`를 그대로 zip에 넣는다.

구현 단계에서 `packages/pptx-engine/tests/patch.test.ts:28-68`과 `apps/mobile/tests/readers-pptx-notes-edit.test.tsx` 패턴을 따라 아래 4개 자동화 단언으로 검증한다.

1. **무변경 저장 동일성**: 5장짜리 견본(`01_standard_business.pptx`)과 노트 포함 견본(`notes/01-formatted-notes.pptx`)을 열어 아무것도 그리지 않고 저장 → zip 안 모든 파트 바이트가 원본과 `Buffer.equals`로 바이트 단위 동일.
2. **비편집 슬라이드 바이트 불변**: 슬라이드 1에만 펜·형광펜 획을 추가하고 저장 → `ppt/slides/slide2.xml`~`slide5.xml`, 각 `_rels/slideN.xml.rels`, `ppt/notesSlides/*`, `ppt/presentation.xml`, `ppt/theme/*`, `ppt/slideLayouts/*`, `ppt/slideMasters/*`의 파트 바이트가 원본과 바이트 단위 동일.
3. **편집 슬라이드 안 기존 도형 바이트 불변**: 잉크를 추가한 `slide1.xml`을 열어 기존 텍스트·그림 요소의 `anchor.originalXml` 바이트 조각이 한 글자도 바뀌지 않고 그대로 들어 있는지 확인(`rebuilt.includes(otherEl.anchor.originalXml)`).
4. **전체 삭제·되돌리기 시 자원 회수 및 원복**: 슬라이드 1에 잉크 2획 추가 후 지우개로 모두 삭제(또는 되돌리기) → 저장 결과에 새 `ppt/media/imageN.png`가 남지 않고, `slide1.xml.rels`의 잉크 관계가 제거되며, `slide1.xml`의 `spTree` 내용이 원본과 일치하는지 확인. (참고: `[Content_Types].xml`에 `<Default Extension="png" .../>`가 원래 없던 덱에서 추가된 경우, 되돌리기 스냅샷은 `archive.entries` diff로 `[Content_Types].xml`까지 원본 바이트로 복원한다.)

---

## 4. PC 슬라이드 편집기(`apps/slides`)에서의 모습

권장안(1안: `p:pic` 투명 2× PNG + `aislides-ink` `descr` JSON)으로 모바일에서 저장한 `.pptx`를 PC 이음오피스(`apps/slides`)에서 열었을 때의 동작을 코드 기준으로 확인했다.

| PC 기능                               | 동작                                                                                                                                                                                                                                    | 근거 파일:줄                                                                                                        |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **편집 캔버스·축소판 표시**           | 일반 `PictureRenderNode`로 즉시 표시. 형광펜 투명도(`0.45`)는 PNG 알파 채널에 구워져 있어 어두운/밝은 슬라이드 위에서 동일하게 보임.                                                                                                    | `apps/slides/src/renderer/NodeBody.tsx:141-296`, `SlideThumb.tsx:61-63`                                             |
| **그리기 탭 지우개로 획 삭제**        | **즉시 동작(PC 코드 수정 0줄).** `InkOverlay` → `inkNodesOf(slide)`가 `name.startsWith('aislides-ink')`와 `decodeInkPayload(descr)`를 읽어 획 단위 선분 거리 히트 테스트(`inkNodeHitTest`)로 드래그 삭제.                               | `apps/slides/src/renderer/ink.ts:107-119, 182-198`, `InkOverlay.tsx:53-66`, `arrange-actions.ts:389-402`            |
| **선택 도구로 이동·크기·회전·Delete** | 일반 그림처럼 선택 틀이 붙어 이동·크기 조절·회전·복사·삭제 가능. 이동·크기 조절 뒤에도 `inkNodeHitTest`가 `orig.w / node.box.w` 비율로 좌표를 역산하므로 지우개가 계속 맞음.                                                            | `apps/slides/src/renderer/ink.ts:182-198`, `SlideCanvas.tsx`                                                        |
| **선택 창(`SelectionPane`)**          | `aislides-ink <타임스탬프>` 이름으로 목록에 표시되어 눈 아이콘(숨기기/보이기)·앞으로/뒤로 보내기·이름 바꾸기 가능.                                                                                                                      | `apps/slides/src/renderer/components/SelectionPane.tsx:167-180`                                                     |
| **발표 화면·PDF/PNG 내보내기·인쇄**   | `SlideThumb` / `AnimatedSlideStage`가 슬라이드 노드를 그대로 그리므로 PC 발표 화면·PDF·PNG·인쇄와 **모바일 PDF 내보내기(`pptxPdfExport.tsx`)** 모두에 잉크가 자동 포함됨.                                                               | `apps/mobile/src/renderer/editors/readers/pptx/pptxPdfExport.tsx:77-79`                                             |
| **좌표계 일치**                       | PC `FIT_WIDTH = 1280`(`app-constants.ts`)과 모바일 `PPTX_RENDER_WIDTH_PX = 1280`(`pptxDocument.ts:26`)이 **정확히 일치**. 모바일이 1280px 기준으로 `rasterizeStroke`·`encodeInkPayload`를 생성하면 PC에서 그린 획과 픽셀 단위까지 동일. | `apps/mobile/src/renderer/editors/readers/pptx/pptxDocument.ts:26`, `apps/slides/src/main/slides-main.ts:4179-4197` |

> **참고**: PC에서 그린 잉크를 모바일에서 열었을 때도 동일하게 보이고, 모바일 지우개로 획 단위 삭제가 가능하다.

---

## 5. 모바일 화면 흐름과 조작

[`apps/mobile/DESIGN.md`](../../apps/mobile/DESIGN.md)(결정 0224)의 규칙을 예외 없이 따른다.

- 강조색은 로고 인디고(`--m-accent`: 밝게 `#4338CA` / 어둡게 `#A5B4FC`), 고른 도구 표시는 `--m-selected-bg` + `--m-accent` 2px 고리 한 가지 모양만 쓴다.
- 채움 단추(`[편집]`/`[완료]`)는 `--m-primary` 그대로 쓴다.
- **아래쪽 막대는 한 번에 하나만** 둔다(편집 막대 위에 색/굵기 막대를 두 줄로 쌓지 않는다).
- 그라데이션·유리 흐림(`backdrop-filter`)·이모지 아이콘·강조 띠를 쓰지 않는다. 모든 터치 영역은 `--m-hit`(48px) 이상, 간격은 `--m-space-*` 토큰만 쓴다.

### 5.1 화면 상태 전환 흐름

1. **보기 모드(기본)** — 지금과 동일
   - 상단 바: `[←]` · 문서 이름 + 저장 상태 · `[공유]` `[편집]` · `[⋯]`
   - 본문: `SlideStage`(스와이프·가장자리 탭 넘기기, 두 손가락 4× 확대) + 접힘 가능한 `NotesPanel`
   - 아래쪽 떠 있는 줄(1줄): 왼쪽 `PageIndicator`(`< 3 / 12 >`), 오른쪽 `FloatingTools`(`찾기`, `발표`, 태블릿은 `목록`, AI 켜짐 시 원형 `AI`).
2. **편집 모드 진입**
   - 상단 `[편집]` 클릭 → **기본 도구 `[펜]` 활성** (노트 패널은 휴대폰에서 접힘 유지하여 슬라이드 필기 영역 최대화; 태블릿은 기존 열림 상태 유지).
   - `NotesPanel` 안의 `[노트 편집]` 또는 빈 노트 영역 클릭 → **기본 도구 `[노트]` 활성** (기존 V8 발표자 노트 작성 흐름 그대로 유지).
   - 상단 바(공용 `EditorShell` 규칙 그대로): `[←]` · 문서 이름 + 저장 상태 · `[되돌리기]` `[다시]` `[완료]` · `[⋯]`
   - 아래쪽 막대(1줄, `EditBar`): **`[펜]` `[형광펜]` `[지우개]` `[노트]`** (+ AI 켜짐 시 공용 원형 `[AI]`).
     - `[노트]`가 선택되어 휴대폰 소프트 키보드가 올라오면, `EditBar` 대신 노트 입력란이 키보드 위로 올라간다(`--m-kb`, 기존 V8 `pptxReader.css:17-19`와 동일, 막대 1개 규칙 유지).
3. **펜·형광펜 설정 (색·굵기·손가락 스위치·모두 지우기)**
   - **진입**: 이미 선택된 `[펜]` 또는 `[형광펜]` 단추를 한 번 더 누르거나, 스테이지 좌하단/우하단(떠 있는 줄 없는 편집 영역 모서리)에 놓이는 작은 설정 칩(PDF `m-pdf-draw-chip` 패턴: 현재 도구 아이콘 + 색 점)을 누른다.
   - **모양**: **비모달 하단 시트(`Sheet modal={false}`)** — PDF의 `DrawSheet.tsx`와 동일한 구조(2026-12-07 결정 0229로 PDF 쪽은 펜 막대 `PenBar.tsx`와 작은 창으로 바뀌었다). 시트가 열려 있어도 슬라이드를 보면서 색·굵기를 고르고 바로 캔버스에 그리기 시작하면 시트가 자동으로 닫힌다(또는 손잡이/`[×]`로 닫기).
   - **항목**:
     - 색 견본(`ds/Swatch`, 48px 터치 영역): 펜 6색(검정 `#111111`, 빨강 `#D13438`, 파랑 `#0070C0`, 초록 `#008A3E`, 주황 `#E67E22`, 보라 `#7030A0`) / 형광펜 4색(노랑 `#FFE600`, 연두 `#7CFC00`, 하늘 `#4FC3F7`, 분홍 `#FF80AB`, 투명도 `0.45`). 문서 데이터 색이므로 테마가 바꾸지 않는다(`docs/standards.md` "화면 색").
     - 굵기(`ds/ChoiceGroup`, `layout="row"`): 펜 4단계(`1.5`, `3`, `5`, `8`px @1280px 기준) / 형광펜 3단계(`12`, `20`, `30`px @1280px 기준).
     - 지우개 선택 시: 색·굵기 대신 한 줄 안내("지울 선 위를 문지르세요")와 위험 텍스트 단추 `[이 슬라이드 잉크 모두 지우기]`(확인 없이 바로 실행하되 **단일 되돌리기 단계**로 즉시 복구 가능 + 토스트 알림).
     - 스위치(`mobile-switch`): **"손가락으로도 그리기"** (스타일러스가 한 번이라도 감지된 기기에서 의미 설명 표시; PDF `DrawSheet.tsx:131-144`와 동일).
4. **슬라이드 넘기기 (편집 모드 중)**
   - 캔버스 아래(편집 막대 위)에 별도 막대를 쌓지 않기 위해, 슬라이드 이동은 두 가지 길로 제공한다.
     1. **스테이지 위쪽(또는 아래 모서리) 컴팩트 쪽 알약 `< 3 / 12 >`**: `PptxWorkspace.tsx:521`의 기존 `PageIndicator`를 캔버스 내부 여백(슬라이드 아래 빈 캔버스 영역, 편집 막대와 분리)에 두되, 휴대폰 세로에서 슬라이드와 편집 막대 사이에 겹치지 않게 배치한다. 알약 중앙을 누르면 `PptxSlideListSheet`가 열려 어느 슬라이드로든 바로 이동한다.
     2. **스타일러스 사용 시 손가락 좌우 스와이프**: 스타일러스 모드(펜 감지 + "손가락으로도 그리기" 꺼짐)에서는 손가락 1개 좌우 스와이프로 슬라이드를 바로 넘기고, 스타일러스로는 곧장 필기한다.
     3. **도구 해제(탐색 상태)**: 활성화된 `[펜]`/`[형광펜]`/`[지우개]`를 다시 눌러 끄면(또는 보기 모드) 손가락 스와이프로 넘길 수 있다. 단, "이미 선택된 `[펜]`을 다시 누르면 설정 시트 열기"와 충돌하지 않도록 **설정 칩 클릭 → 설정 시트 열기, `[펜]` 재클릭 → 펜 끄기(손가락 탐색)**로 동작을 명확히 분리한다(PDF `useDrawFeature.tsx:109-138`와 완전히 같은 규칙: 처음 `[펜]` 켤 때만 설정 시트가 1회 열리고, 이후 재클릭은 도구 끄기, 설정 변경은 칩으로 열기).
5. **되돌리기 · 다시 하기 · 저장 · 복구 사본**
   - **통합 Undo/Redo 스택** (`pptxDocument.ts`): 기존의 노트 전용 `NoteHistoryEntry`를 `PptxHistoryEntry`로 일반화한다.
     - 노트 편집: 기존과 동일하게 `archive.entries` 스냅샷(`before`/`after`).
     - 잉크 추가(1획) / 지우개 드래그(1회 드래그로 지운 모든 획을 한 단계로 묶음) / 이 슬라이드 잉크 모두 지우기(1단계): 대상 `slideIndex`, 수정 전후 `slide.elements` 복제본 + 변경된 `archive.entries`(추가/삭제된 `ppt/media/imageN.png`, `rels`, `[Content_Types].xml`)의 `before`/`after` 맵을 기록한다.
     - `PPTX_UNDO_LIMIT = 50` 유지. Undo/Redo가 다른 슬라이드의 이력이면 그 슬라이드로 자동 이동하고(`pptxDocument.ts:488`), 해당 슬라이드의 `RenderSlide` 캐시와 `media` URL을 무효화한 뒤 다시 그린다.
   - **저장·복구·공유**: 기존 `pptxKind.tsx`의 `save` / `writeRecovery` / `share` / `exportPdf` 흐름을 그대로 탄다!
     - 획이 확정(`pointerup`)될 때마다 `onContentChanged()` → `host.markDirty(true)` + `host.contentChanged()` 호출(자동 복구 사본 타이머가 동작).
     - `[완료]` 클릭 → 바뀐 것이 있으면 원본에 저장 후 보기 모드로 전환(읽기 전용·받은 파일은 자동으로 다른 이름으로 저장).
     - 편집 중 `[←]`(또는 Android 시스템 뒤로 가기) → 저장하지 않고 보기 모드로 나가며, `dirty` 상태와 상단 "저장 안 됨" 표시 유지(`apps/mobile/AGENTS.md` 공용 셸 규칙).
     - **저장 중 입력 보호(결정 0193 #9)**: 저장 직전 `editRevision`을 기록하고, 저장이 진행되는 동안 새 획이 그려지면 저장 완료 후에도 `stillDirty = true`로 남긴다(`pptxKind.tsx:142-178` 기존 메커니즘 그대로 적용).

### 5.2 손가락 넘기기와 그리기의 충돌 해소 (`slideGestures.ts` × `PptxInkLayer`)

현재 `slideGestures.ts:153-193`은 단일 포인터 드래그를 스와이프/탭(1×) 또는 팬(확대 시)으로, 두 손가락을 핀치 확대(최대 4×)로 처리한다. 펜 레이어가 올라오면 아래와 같이 포인터를 명확히 중재한다.

| 입력 상태                                                                      | 손가락 1개                                                                                    | 손가락 2개                                                                           | 스타일러스 (`pointerType === 'pen'`)                              | 손바닥 (펜 접촉 중 터치)                                              |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| **보기 모드 / 편집 도구 꺼짐**                                                 | 스와이프 넘기기(1×) · 팬(확대 시) · 가장자리 탭                                               | 핀치 확대/축소 (1×~4×)                                                               | 스와이프/탭 (단, 옵션: 스타일러스 닿으면 자동 펜 진입은 2차 검토) | 무시                                                                  |
| **펜·형광펜·지우개 활성 + 펜 미사용 기기** (또는 "손가락으로도 그리기" ON)     | **그리기 / 지우개** (스와이프·가장자리 탭 차단)                                               | **핀치 확대/축소 + 두 손가락 팬** (직전 1손가락 라이브 획은 `abortLive`로 즉시 취소) | **그리기 / 지우개** (감지 즉시 `penSeen = true` 기록)             | `block` (펜 닿아 있는 동안 터치 차단)                                 |
| **펜·형광펜·지우개 활성 + 펜 감지된 기기** ("손가락으로도 그리기" OFF, 기본값) | **스와이프 넘기기(1×) · 팬(확대 시)** (`route: 'pass'`) — 가장자리 탭은 오작동 방지를 위해 끔 | **핀치 확대/축소** (`route: 'pass'`)                                                 | **그리기 / 지우개** (`route: 'draw'`)                             | `block` (펜 닿아 있는 동안 터치 차단 + `touchstart` `preventDefault`) |

#### 좌표 변환과 확대 중 그리기

- `PptxInkLayer`(`<svg>`)는 `SlideStage` 안의 **`.mobile-pptx-zoom` 내부, `<PptxSlide>` 바로 위**에 같은 `width × height`로 배치한다.
- 포인터 좌표 `(clientX, clientY)`를 슬라이드 기준 좌표(`0..1280`, `0..1280*aspect`)로 바꾸는 공식:
  ```ts
  const rect = svgRef.current.getBoundingClientRect() // zoom과 pan이 이미 반영된 화면 사각형
  const scale = rect.width > 0 ? PPTX_RENDER_WIDTH_PX / rect.width : 1
  const x = (clientX - rect.left) * scale
  const y = (clientY - rect.top) * scale
  ```
- 이 방식은 PC `InkOverlay.tsx:46-51`과 정확히 같으며, 휴대폰에서 **2×~4×로 확대한 뒤 세밀하게 글씨를 써도 1280px 슬라이드 좌표에 오차 없이 안착**한다!
- 확대 중 두 손가락으로 화면을 옮기려면 `slideGestures.ts`에 **두 손가락 중심점 이동(two-finger pan)**을 보강한다(현재 `slideGestures.ts:175-183`은 핀치 거리 비율만 반영하고 중심점 이동을 반영하지 않음 → 확대 후 손가락 그리기 모드에서 화면을 이동하려면 두 손가락 팬이 꼭 필요하다!).

### 5.3 스타일러스(S펜·Apple Pencil) 압력과 지연 대응

- **고주사율 샘플링**: `e.nativeEvent.getCoalescedEvents?.()`로 프레임 사이 스타일러스 점을 모두 수집한다(PDF `DrawPageLayer.tsx:263`과 동일). 0.8px 미만 중복 점은 필터링(`InkOverlay.tsx:92`)해 `descr` JSON 크기를 줄인다.
- **팜 리젝션**: PDF `DrawPageLayer.tsx:199-212`의 `touchstart` 리스너(`touchType === 'stylus' || router.penDown()`일 때 `preventDefault()` + `stopPropagation()`)와 `penInput.ts`의 `abortLive`(손바닥이 먼저 닿아 그려지던 획을 펜이 닿는 순간 취소)를 그대로 적용한다.
- **필압(`PointerEvent.pressure`) 처리**:
  - **1차(권장)**: 균일 굵기(PC `ink.ts`와 100% 동일, `descr` `v: 1` 그대로). 이유: 실기기 S펜/Apple Pencil 없이 압력 곡선·최소/최대 굵기 감도를 검증할 수 없고, iOS WKWebView/Android WebView별 `pressure` 보고 특성이 다르다.
  - **2차(확장 경로 미리 확보)**: `p:pic` PNG 래스터 방식은 2차에 필압을 추가할 때 **엔진이나 파일 형식을 바꿀 필요 없이** Canvas2D에 가변 굵기 리본 폴리곤을 그려 넣고 `descr` JSON에 선택 필드 `pr?: number[]`만 덧붙이면 된다(PC `decodeInkPayload`는 미지 필드를 무시하므로 기존 PC 판과 하위 호환 유지!).

### 5.4 휴대폰(`<840px`)과 태블릿(`≥840px`)의 차이

| 항목                 | 휴대폰 (`compact`/`medium`, `<840px`)                                                         | 태블릿·폴드·DeX (`expanded`/`large`, `≥840px`)                                                                           |
| -------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **레이아웃**         | 세로 배치: 슬라이드 스테이지가 화면 대부분을 차지, 노트는 `[노트]` 선택 시 아래쪽 패널로 열림 | 가로 분할(`data-notes="side"`): 왼쪽 넓은 슬라이드 캔버스 + 오른쪽 360px 노트 패널(접기 가능, 노트 보며 필기 가능)       |
| **주 입력**          | 손가락 그리기 기본 → **두 손가락 확대(최대 4×)+두 손가락 팬**이 핵심                          | 스타일러스(S펜·Apple Pencil) 비중 높음 → 첫 펜 접촉 후 **펜=필기, 손가락=넘기기·확대** 자동 분리                         |
| **지우개 판정 반경** | 터치 `14px` (손가락 끝 굵기 보정, PDF `DrawPageLayer.tsx:20`과 동일)                          | 펜/마우스 `8px`, 터치 `14px`                                                                                             |
| **펜 설정 시트**     | 하단 비모달 `Sheet` (화면 폭 100%)                                                            | 하단 비모달 `Sheet` (중앙 정렬 최대 폭 제한, 또는 오른쪽 패널과 겹치지 않는 비모달 시트)                                 |
| **쪽 이동**          | 캔버스 아래 컴팩트 `PageIndicator` (`< 3 / 12 >`)                                             | 캔버스 아래 `PageIndicator` + 외부 키보드 `←`/`→`/`PageUp`/`PageDown` (`PptxWorkspace.tsx:388-401`, 텍스트 입력 중 제외) |

### 5.5 PDF 그리기 부품(`editors/pdf/features/draw/`) 재사용 분석

| PDF 파일 / PC 파일                            | 재사용 가능성                      | 방법 및 경계 유의사항                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `editors/pdf/features/draw/penInput.ts`       | **100% 그대로 재사용 가능**        | PDF 의존 0줄. 순수 상태 머신(`createPenInputRouter`, `loadPenPrefs`, `savePenPrefs`). 트랙 격리 규칙(`apps/mobile/AGENTS.md`)상 `editors/readers/`가 `editors/pdf/`를 직접 import하면 안 되므로, **공용 경로 `editors/shared/penInput.ts`로 추출**(키를 인자로 받거나 `ieum-mobile-pen-input`으로 기기 공용화 — PDF에서 S펜을 한 번 쓰면 PPT에서도 바로 인식!). 공용 파일 변경은 사전 승인 후 별도 커밋. |
| `apps/slides/src/renderer/ink.ts`             | **100% 그대로 재사용 가능**        | DOM Canvas2D와 `@genoffice/pptx-render` 타입만 사용(Electron/Node 의존 0줄). `SlideThumb.tsx`처럼 상대 경로 import로 `encodeInkPayload`, `decodeInkPayload`, `inkNodesOf`, `inkNodeHitTest`, `strokeBounds`, `strokePathD`, `rasterizeStroke`, `INK_NAME_PREFIX`, `HIGHLIGHTER_ALPHA`를 그대로 쓴다. **PC 코드 수정 0줄!**                                                                               |
| `editors/pdf/features/draw/DrawSheet.tsx`     | **UI 패턴·`ds/` 부품 구조 재사용** | PDF 전용 `DrawingInput`·사각/타원/화살표 도형과 묶여 있어 직접 import는 어렵다. `Sheet modal={false}`, `ChoiceGroup`, `Swatch`, `mobile-switch` 조합과 CSS 클래스를 따라 `PptxInkSheet.tsx`를 작성한다.                                                                                                                                                                                                  |
| `editors/pdf/features/draw/DrawPageLayer.tsx` | **입력 패턴 이식**                 | PDF 좌표(`pdfToView`/`viewToPdf`)에 묶여 있어 직접 import 불가. `getCoalescedEvents()`, `touchstart` 팜 리젝션, 지우개 `gestureKey` 묶음(1드래그 = 1 Undo), 터치 `14px`/펜 `8px` 반경 패턴을 `PptxInkLayer.tsx`에 그대로 적용한다.                                                                                                                                                                       |
| `editors/pdf/features/draw/drawGeometry.ts`   | **불필요**                         | PPT 잉크 히트 테스트는 이미 `apps/slides/src/renderer/ink.ts`의 `strokeHitTest`·`inkNodeHitTest`가 동일한 선분 거리 계산을 제공한다.                                                                                                                                                                                                                                                                     |

---

## 6. 발표 보기(`PptxShow.tsx`)에서의 펜 (별도 갈래)

발표 중 판서는 일반 편집 모드의 필기와 목적·조작이 다르므로 **2단계 별도 갈래**로 분리해 설계한다.

### 6.1 PC 발표자 보기와의 관계

PC `apps/slides/src/renderer/components/PresenterView.tsx:144-207`과 `ShowInk.tsx`는 빨간 펜과 레이저 포인터를 제공하되, 슬라이드를 넘길 때 잉크를 비우고 파일에 저장하지 않는다. 반면 모바일 `PptxShow.tsx`는 단일 화면 전체 화면 발표(외부 모니터 프로젝터 미러링 포함)이므로, 청중 앞에서 강조 표시를 하고 끝난 뒤 판서를 남길지 고를 수 있으면 실용성이 크다.

### 6.2 발표 중 판서 흐름

- **도구 진입**: `PptxShow` 화면 하단 가운데(또는 우하단)에 조용한 작은 도구 알약(불투명 어두운 표면 `#1E1E1E` + `--m-elev-2`, `backdrop-filter` 미사용)을 둔다: `[펜]` `[형광펜]` `[레이저]` `[지우개]` `[모두 지우기]`. 3초간 조작이 없으면(도구 꺼짐 상태일 때) 자동 숨김, 화면 상단/하단 가장자리 탭으로 다시 보임.
- **손짓 충돌 규칙**:
  - 도구 꺼짐(기본): 지금 `PptxShow.tsx:116-125` 그대로 탭(왼쪽 1/3 이전, 나머지 다음)·스와이프로 슬라이드 넘기기.
  - `[펜]`/`[형광펜]`/`[지우개]` 켜짐: 터치·펜 드래그는 판서/지우기, 슬라이드 넘기기는 하단 알약의 `<` `>` 단추 또는 스타일러스 모드에서의 손가락 스와이프.
  - `[레이저]` 켜짐: 누르고 움직이는 동안 빨간 점(및 0.4초 꼬리 잔상)만 보이고 저장 대상에 쌓이지 않음.
- **발표 중 유지 범위**: 발표가 끝날 때까지 **슬라이드별 메모리 Map**에 판서를 유지해 이전 슬라이드로 돌아가도 방금 적은 표시가 남아 있게 한다(발표 중 `deck` 모델을 바로 오염시키지 않음).
- **발표 종료 시 저장 여부**:
  - 발표 중 적은 판서가 **0획**이면 아무것도 묻지 않고 바로 닫는다.
  - 판서가 **1획 이상**이면 종료 전 확인 시트(`Sheet`): **"발표 중 적은 메모를 슬라이드에 남길까요?"** — **`[남기기]`** / **`[버리기]`** / `[취소]`.
    - `[남기기]`: 메모리 판서를 1안 형식(`p:pic` `aislides-ink`)으로 각 슬라이드에 일괄 커밋(단일 Undo 묶음 또는 슬라이드별 커밋) → `markDirty(true)` 상태로 편집기 복귀(원본 쓰기 권한이 없는 파일은 저장 시 기존처럼 "다른 이름으로 저장" 흐름으로 이어짐).
    - `[버리기]`: 메모리 판서 폐기, 문서 `dirty` 상태 변화 없음.

---

## 7. 시험 범위와 일의 양

### 7.1 실기기 없이 시험할 수 있는 것 vs 없는 것

| 구분                               | 항목                                                                                                                                               | 검증 수단                                                |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| **실기기 없이 자동화 가능**        | 1안(`p:pic` `aislides-ink`) 추가·삭제·저장·재열기 왕복 및 미수정 슬라이드 파트 바이트 동일성                                                       | Vitest (Node) — `01_standard_business.pptx` 등 실제 견본 |
|                                    | 지우개·Undo 시 `ppt/media`·`rels`·`[Content_Types]` 정리(고아 자원 0개)                                                                            | Vitest (Node)                                            |
|                                    | PC↔모바일 양방향 호환(모바일 생성 `.pptx`를 PC `inkNodesOf`·`inkNodeHitTest`로 인식·삭제)                                                          | Vitest (Node) 교차 테스트                                |
|                                    | 가리기(`REDACT_EXT_URI`) 슬라이드에 잉크 추가 시 가리기 표식 보존 및 AI 안전성                                                                     | Vitest (`readers-pptx-ai.test.ts` 확장)                  |
|                                    | `penInput` 상태 머신(손가락→펜 전환, 팜 리젝션, 두 손가락 확대 취소) & `slideGestures` 확대 좌표 역산                                              | Vitest (jsdom)                                           |
|                                    | `PptxWorkspace` 편집 막대·비모달 시트·Undo/Redo·저장 중 입력·복구 사본·22개 언어·`ds-guard`·`check:theme-colors`                                   | Vitest + `tools/check-*.mjs`                             |
|                                    | Android WebView 실제 Canvas2D PNG 래스터화·터치 드래그·저장 후 재열기·화면 캡처                                                                    | Android 에뮬레이터 + Playwright `_android`               |
| **실기기·실앱 필수 (자동화 불가)** | **S펜·Apple Pencil 실하드웨어**: 실제 `pointerType === 'pen'`, 팜 리젝션 체감, 호버, iOS `getCoalescedEvents` 동작                                 | 갤럭시 탭/울트라 + iPad 실기기                           |
|                                    | **외부 오피스 앱 교차 열기**: 저장한 `.pptx`를 실제 Microsoft PowerPoint(PC·모바일)·한컴 한쇼·Google Slides에서 열어 표시·삭제·복구 경고 없음 확인 | 사람 직접 열기 확인                                      |
|                                    | **실기기 필기 지연(FPS)·메모리(OOM)**: 갤럭시 S21 FE / iPhone에서 다수 획(50~100획) + 큰 덱(50장+)의 체감 지연과 메모리 한계                       | 실기기 테스트                                            |

### 7.2 일의 양 추정 (에이전트 작업 공간 × 시간)

| 선택안                                                                          | 작업 공간 수               | 예상 시간      | 내역                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------- | -------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1단계 구현 — 권장안(1안 `p:pic` `aislides-ink`, 편집 모드 펜·형광펜·지우개)** | **1개** (`mfb-pptx-ink`)   | **4~6시간**    | 공용 `penInput` 추출(0.5h) + `deck.ts`/`pptxDocument.ts` 잉크 추가/삭제/통합 Undo/가리기 보정(1.5h) + `slideGestures` 두 손가락 팬 + `PptxInkLayer`/`PptxInkSheet`/`PptxWorkspace` 편집 막대 통합(1.5h) + 22개 언어·단위/교차 테스트(1h) + Android 에뮬레이터 검증(1h) |
| **2단계 갈래 — 발표 보기(`PptxShow`) 판서**                                     | **1개** (후속)             | **2~3시간**    | `PptxShow` 임시 판서·레이저·도구 알약·종료 시 남기기/버리기 시트 + 테스트 + 에뮬레이터                                                                                                                                                                                 |
| _(참고)_ 대안 2안(`a:custGeom` 벡터)으로 변경 시                                | **2개** (엔진·PC + 모바일) | **7~10시간**   | 위 1단계 + `pptx-engine`(`custgeom.ts`, `insert.ts`)·스키마 검사 + PC `apps/slides`(`ink.ts`, `NodeBody.tsx`) 수정 및 회귀 검증                                                                                                                                        |
| _(참고)_ 대안 3안(`p14:contentPart` InkML)으로 변경 시                          | **2~3개**                  | **16~24시간+** | InkML 생성/파서 신설 + Fallback 이중 생성 + PC `p14:xfrm` 동기화 + 실 MS PowerPoint 반복 교차 검증                                                                                                                                                                     |

---

## 8. 주인에게 물을 것

2단계(구현)를 시작하기 전에 아래 일곱 가지를 결정해 주면 된다. 각 항목에 권장안과 버린 대안을 함께 적었다.

### Q1. "PPT 시트 위에 메모"의 1차 구현 범위

- **권장안**: **슬라이드 위 손글씨(펜·형광펜·지우개)**를 1차로 구현하고, 기존 발표자 노트와 같은 편집 모드(`[펜][형광펜][지우개][노트]`)에 통합한다. 검토 댓글(`<p:cm>`) 시트와 메모 상자는 필요 시 후속 갈래로 둔다.
- **버린 대안**:
  - 검토 댓글(`<p:cm>`)만 넣는 안: 사용자가 칭찬한 "PDF 글씨 추가·서명" 경험과 동떨어진다.
  - 펜 + 메모 상자 + 댓글을 1차에 한꺼번에 넣는 안: 편집 막대가 복잡해지고(`DESIGN.md` 간결성 저해) 작업량이 2배 이상 늘어난다.

### Q2. 저장 형식

- **권장안**: **PC 이음오피스(`apps/slides`)와 동일한 `p:pic` 투명 2× PNG + `aislides-ink` `descr` JSON** (엔진·PC 수정 0줄, PC 그리기 지우개와 양방향 즉시 호환, 주요 외부 뷰어에서 표준 그림으로 동일하게 표시).
- **버린 대안**:
  - **자유형 `a:custGeom` 선**: 벡터라 선명하고 가볍지만, `pptx-engine`(`custgeom.ts`, `insert.ts`)과 PC `apps/slides`(`ink.ts`, `NodeBody.tsx`) 수정이 필요하고 단일 `<a:ln>`으로 추후 필압을 표현하기 어렵다.
  - **PowerPoint 네이티브 잉크(`p14:contentPart` + InkML + 대체 그림)**: PowerPoint 잉크 지우개는 되지만 엔진 대규모 수정, PNG+InkML 이중 저장, 이음오피스 PC 미지원, MS PowerPoint 실검증 없이 파일 복구 경고 위험이 크다.

### Q3. 문서 엔진 패키지(`packages/pptx-engine`·`pptx-ops`·`pptx-render`) 수정 여부

- **권장안**: Q2 권장안(1안)을 택해 **엔진 패키지 수정 0줄**로 진행한다.
- **버린 대안**: Q2에서 `a:custGeom`(2안)을 택할 경우, `packages/pptx-engine/src/custgeom.ts`·`insert.ts`·`index.ts` 최소 수정에 대한 사전 승인을 받고 진행한다(3.2절).

### Q4. 공용 `penInput.ts` 위치 (트랙 경계)

- **권장안**: `apps/mobile/src/renderer/editors/pdf/features/draw/penInput.ts`를 공용 경로 `apps/mobile/src/renderer/editors/shared/penInput.ts`로 옮겨 PDF와 PPT가 **같은 스타일러스/손가락 구분 규칙과 기기 설정**을 공유한다(공용 경로 변경은 별도 작은 커밋).
- **버린 대안**: `editors/readers/pptx/`에 복사해 두는 안 — 트랙 파일만 건드리지만 PDF에서 S펜을 인식한 상태가 PPT에 이어지지 않고 코드가 중복된다.

### Q5. 스타일러스 필압(가변 굵기) 1차 포함 여부

- **권장안**: **1차는 PC와 동일한 균일 굵기** + `getCoalescedEvents()` 고주사율 수집으로 안정화하고, 필압 가변 굵기는 실기기 S펜/Apple Pencil 확인 뒤 2차로 추가한다(1안 PNG 방식이라 2차 추가 시 파일 형식 호환 깨짐 없음).
- **버린 대안**: 1차부터 `PointerEvent.pressure` 기반 가변 굵기를 넣는 안 — 실기기 없이 감도 튜닝이 불가능해 오히려 필기감이 어색해질 위험이 있다.

### Q6. 상단 `[편집]`을 눌렀을 때의 기본 도구

- **권장안**: 상단 `[편집]`을 누르면 **`[펜]` 활성**(노트 접힘 유지, 슬라이드 넓게 보임)으로 시작하고, 노트 칸의 `[노트 편집]`을 누르면 **`[노트]` 활성**으로 시작한다.
- **버린 대안**: 상단 `[편집]`에서도 기존처럼 `[노트]`가 먼저 열리게 하는 안 — 슬라이드 필기를 하려는 사용자가 매번 `[펜]`을 한 번 더 눌러야 한다.

### Q7. 발표 보기(`PptxShow`)에서의 펜(판서) 시점과 종료 동작

- **권장안**: 발표 보기 판서는 **2단계 별도 갈래**로 분리하고, 구현 시 발표 중 판서는 메모리에 임시 유지 → **발표 종료 시 판서가 있으면 `[남기기]` / `[버리기]` 확인 시트**를 띄운다.
- **버린 대안**:
  - 1단계에 묶어 한 번에 구현하는 안: 작업·검증 범위가 커져 알파 대응이 늦어진다.
  - 발표 종료 시 묻지 않고 무조건 버리거나 자동 저장하는 안: 남기고 싶은 판서를 잃거나(전자의 위험), 발표 중 테스트 선이 원본을 오염시킨다(후자의 위험).
