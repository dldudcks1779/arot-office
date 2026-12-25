# 결정 0226: 모바일 PPT 슬라이드 위 자유형 펜 메모 저장 형식과 편집 통합

- 상태: 확정(주인 승인 2026-12-06, Q1~Q7 모두 권장안)
- 관련 문서: [모바일 PPT 슬라이드 위 펜 메모 설계](../../plans/mobile-pptx-ink.md), [결정 0194](0194-mobile-v2-track-owner-decisions.md), [결정 0198](0198-mobile-read-only-ai-and-pdf-export.md), [결정 0224](0224-mobile-logo-indigo-and-one-shape.md)

## 맥락

안드로이드 알파 테스트(2026-11-29, 갤럭시 S21 FE / Android 16)에서 PDF의 글씨 추가·서명 경험을 칭찬하며 "PPT에서 PPT 시트 위에 메모를 쓸 수 있으면 좋겠습니다"라는 의견이 접수되었다. 모바일 PPT 편집기는 결정 0194(PR #741)로 발표자 노트 편집만 제공하고 있었다.

문서 엔진(`packages/pptx-engine`, `pptx-ops`, `pptx-render`)은 원본 GenOffice와의 호환성과 저장 바이트 보존 때문에 함부로 고치지 않는 것이 원칙이다. 한편 PC 이음오피스(`apps/slides`)는 이미 `apps/slides/src/renderer/ink.ts`로 자유형 잉크를 투명 2× PNG `<p:pic>` + `aislides-ink` 이름 + 1280px 기준 벡터 점 JSON `descr`(`v:1`)으로 저장하고 있었다.

## 결정

1. **1차 범위와 편집 막대 통합(Q1·Q6)**: 슬라이드 위 손글씨(펜·형광펜·지우개)를 기존 발표자 노트 편집 모드에 통합해 한 줄 편집 막대(`[펜][형광펜][지우개][노트]`)를 둔다. 상단 `[편집]`은 `[펜]` 활성(휴대폰 노트 접힘)으로, 노트 칸의 `[고치기]`는 `[노트]` 활성으로 진입한다.
2. **저장 형식과 엔진 무수정(Q2·Q3)**: PC `apps/slides`와 동일한 `p:pic` 투명 2× PNG + `aislides-ink` + `descr` JSON(`v:1`, 1280px 기준)을 사용한다. PC `apps/slides/src/renderer/ink.ts`를 상대 경로로 직접 import(복사 금지)하며 `packages/pptx-*` 엔진 수정은 0줄로 유지한다.
3. **공용 펜 입력 라우터(Q4)**: `apps/mobile/src/renderer/editors/pdf/features/draw/penInput.ts`를 공용 경로 `apps/mobile/src/renderer/editors/shared/penInput.ts`로 옮겨 PDF와 PPT가 스타일러스/손가락 구분 규칙과 기기 설정(`PEN_PREFS_KEY`)을 공유한다.
4. **필압과 입력(Q5)**: 1차는 균일 굵기 + `getCoalescedEvents()` 고주사율 수집으로 안정화하고, 필압 가변 굵기는 실기기 확인 후 후속으로 둔다. 확대 중 두 손가락 팬을 `slideGestures.ts`에 보강한다.
5. **가리기 안전 경계**: `deck.ts` `marksAtOpen`은 슬라이드 파트의 변경이 순수 잉크 추가/삭제뿐이고 기존 비잉크·가리기 요소의 원본 XML이 바이트 단위로 유지된 경우에만 AI 읽기를 허용하며, 그 외 변경이나 가리기 표식 손상은 닫힌 실패(`RedactionMarkError`)를 유지한다.
6. **발표 보기 판서 분리(Q7)**: `PptxShow` 중 판서 및 종료 시 `[남기기]`/`[버리기]` 시트는 이번 단계에 넣지 않고 별도 후속 갈래로 남긴다.

## 버린 대안

- **자유형 `a:custGeom` 선**: 벡터라 선명하지만 `packages/pptx-engine`(`custgeom.ts`, `insert.ts`)와 PC `apps/slides` 수정이 필요하고 단일 `<a:ln>`으로 추후 필압 표현이 어렵다.
- **PowerPoint 네이티브 잉크(`p14:contentPart` + InkML + 대체 그림)**: 엔진 대규모 수정, PNG+InkML 이중 저장, 이음오피스 PC 미지원, PowerPoint 복구 경고 위험이 크다.
- **검토 댓글(`<p:cm>`) 단독 구현**: 사용자가 요청한 "PDF 글씨 추가·서명 같은 시트 위 메모" 경험과 거리가 멀다.

## 결과

- 문서 엔진과 PC `apps/slides` 코드를 한 줄도 고치지 않고 모바일↔PC 양방향 잉크 표시·획 단위 지우개 호환과 비편집 슬라이드 바이트 동일성을 확보한다.
- 획마다 경계 상자 크롭 PNG가 추가되므로 대용량 필기 시 파일 크기가 커질 수 있으며, 지우개·되돌리기 시 엔진의 미참조 미디어 정리가 고아 PNG를 즉시 회수한다.
