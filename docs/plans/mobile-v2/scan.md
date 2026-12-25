# 모바일 2판 V2 — 문서 스캔과 기기 안 글자 인식 설계

상태: **확정 (주인 승인 2026-12-02, 2단계 구현 진행)** · 가지 `feat/mobile-v2-scan` · 기준: [mobile-scope.md](../mobile-scope.md) D-1, [mobile-v2/README.md](README.md), [mobile-design-system.md](../mobile-design-system.md), [DSN](../mobile-v1/DSN.md), [결정 0193](../../tracking/decisions/0193-mobile-v2-base-floating-row-and-test-app.md), [결정 0194](../../tracking/decisions/0194-mobile-v2-track-owner-decisions.md).

---

## 1. 목적과 약속

종이 문서(시험지·공문·영수증·유인물)를 휴대폰·태블릿 카메라로 찍어 보정된 PDF·JPEG·글자 파일로 만드는 **모바일 전용 도구**다.

- **기기 안에서만 처리한다.** 찍은 사진, 보정된 쪽 이미지, 인식한 글자는 앱이 기기 밖으로 보내지 않는다.
- **AI를 쓰지 않는다.** 글자 인식(OCR)도 기기 안 모델만 쓰며, 설정의 "AI 사용"이 꺼져 있어도 그대로 동작한다.
- **결과는 늘 새 파일이다.** 열린 문서 세션·최근 목록·복구 사본을 건드리지 않는다.
- **Android ML Kit 지표 고지(결정 0194).** Android는 Google ML Kit(문서 스캐너·글자 인식)을 쓴다. 사진과 인식 글자는 나가지 않지만 ML Kit SDK가 사용·진단 지표를 Google로 보내며 끄는 방법이 없다. 이 사실을 `PRIVACY.md`·`README`·Google Play 데이터 보안 신고에 사실대로 적고, 스캔을 처음 누를 때 안내와 `[사진에서 가져오기]` 대안을 보인다. iOS는 Apple OS 내장 기능(`VisionKit`·`Vision`)만 쓰므로 ML Kit을 넣지 않는다.

---

## 2. 범위와 PC 기능 대응표

### 한다 (V2 1단계)

- **문서 모드 스캔**: OS 문서 스캐너 호출(Android ML Kit 문서 스캐너, iOS VisionKit `VNDocumentCameraViewController`) — 한 장·여러 장 연속 촬영, 모서리 찾기, 자동 촬영, 원근 바로잡기, 필터, (Android) 그림자·얼룩·손가락 지우기.
- **스캔 검토·정리**: 찍은 쪽 축소판 목록에서 순서 바꾸기, 90° 회전, 지우기, `[이어 찍기]`(OS 스캐너를 다시 열어 뒤에 쪽 덧붙이기).
- **기기 안 글자 인식(선택, 기본 켜짐)**: Android ML Kit Text Recognition v2(한국어+라틴), iOS Vision `VNRecognizeTextRequest`(한국어+영어; iOS 15 제약은 6.1절 참고). 인식한 글자를 **보이지 않는 글자 층(PDF render mode 3)**으로 PDF에 구워 넣는다.
- **저장 모양 세 가지**:
  1. **PDF(기본)**: 쪽 이미지 + (글자 인식 켜짐 시) 검색·복사 가능한 보이지 않는 글자 층.
  2. **쪽마다 JPEG**: 1장이면 단일 `.jpg`, 여러 장이면 쪽별 `.jpg` + ZIP 하나로 공유/저장.
  3. **글자만(`.txt` 또는 `.md`)**: 글자 인식이 켜져 있을 때만 고를 수 있으며, 인식된 글자가 없으면 거절 안내.
- **결과 시트**: `[열기]`(PDF 편집기에서 이름 없는 문서로 열어 서명·주석·편집 바로 가능) · `[공유]` · `[다른 곳에 저장]` + `[이어 찍기]`.
- **첫 사용 안내와 대체 길**: Android 첫 사용 안내 시트(ML Kit 지표 고지), 권한 거절·미지원 기기(Google Play 서비스 없음, Android RAM 1.7 GB 미만, 카메라 없음)에서 `[사진에서 가져오기]`로 막힘 없이 이어가기.
- **진입점**: 홈 `[도구]` 탭 맨 위 카드, 홈 `[+]` 만들기 시트. 편집기 고르기에서 "PDF 도구"를 끄면 스캔도 모두 숨는다. (PDF 편집기 `[쪽 정리]` 시트의 "스캔해서 넣기"는 주인 결정 5에 따라 이번 PR에서 제외하고 후속 PR로 분리한다.)

### 하지 않는다 (V2 1단계 범위 밖)

- **책 스캔 모드**(휜 쪽 펴기, 두 쪽 나누기, 손가락 메우기, 쪽 넘김 자동 촬영): 2판 2단계 → [`scan-upgrade.md`](../scan-upgrade.md)에서 구현.
- **앱 아이콘 길게 누르기 바로가기("스캔")**: 2판 2단계(`mobile-v2/README.md`) → [`scan-upgrade.md`](../scan-upgrade.md)에서 구현.
- **기존 스캔 PDF에 나중에 글자 인식 일괄 적용**(PC "PDF 도구 > 스캔 PDF 글자 인식"): 이번 갈래 밖. 필요하면 PDF 도구 후속 항목으로 분리 → [`scan-upgrade.md`](../scan-upgrade.md)에서 구현.
- **PDF 편집기 `[쪽 정리]` "스캔해서 넣기"**: 이번 PR에서 제외하고 V2 병합 뒤 별도 PR로 분리(주인 결정 5) → [`scan-upgrade.md`](../scan-upgrade.md)에서 구현.
- **클라우드 OCR·AI 정리·외부 저장소 직접 업로드**: 약속 위반.

### PC 기능과의 대응표

| 기능                     | PC (`apps/pdf`, `apps/shell`)                                                                            | 모바일 V2 스캔                                                                         | 까닭                                                                                      |
| ------------------------ | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 카메라로 종이 문서 스캔  | 없음                                                                                                     | **모바일 전용(D-1)** — Android ML Kit / iOS VisionKit                                  | 휴대폰 카메라로 바로 찍는 모바일 전용 흐름                                                |
| 이미지 여러 장 → PDF     | PDF 도구 "이미지로 PDF 만들기"(`@genoffice/pdf-ops` `imagesToPdfBytes`)                                  | **같은 엔진 재사용** — 스캔된 JPEG와 사진 가져오기 모두 같은 함수로 PDF 생성           | 결과 PDF 구조·용지·회전 규칙을 PC와 같게 유지                                             |
| 기기 안 글자 인식(OCR)   | `apps/pdf/src/main/ocr.ts` (Windows.Media.Ocr / macOS Vision 도우미 프로세스)                            | **모바일 OS OCR** — Android ML Kit 한국어 v2 / iOS Vision `VNRecognizeTextRequest`     | 모바일은 외부 보조 프로세스 실행 불가(`mobile-scope.md`), OS/SDK 내장 기기 안 인식기 사용 |
| 보이지 않는 글자 층 굽기 | `apps/pdf/src/shared/ocr-bake.ts` + `apps/pdf/src/main/text-edit.ts` (`applyTextInserts`, render mode 3) | **PC 코드 그대로 재사용** — `ocr-bake.ts`와 모바일 PDF 엔진 워커(`editors/pdf/engine`) | 찾기·복사·선택과 PC "스캔 PDF 글자 편집" 호환을 바이트 구조 수준에서 보장                 |
| 스캔 PDF 글자 편집       | PDF 편집기 "스캔 글자 편집"(`scan-edit.ts`)                                                              | 결과 시트 `[열기]` → 모바일 PDF 편집기에서 주석·서명·글상자·쪽 작업 바로 수행          | 스캔 도구 자체는 편집기가 아니므로 PDF 편집기로 넘김                                      |
| PDF 편집기 쪽 가져오기   | `[쪽 정리] → 쪽 가져오기`(`insertPdfBytes`)                                                              | `[쪽 정리] → 스캔해서 넣기` → 기존 `ImportSheet` 위치 고르기 후 `insertPdfBytes`       | 기존 쪽 가져오기와 같은 저장·위치 확인 흐름 유지                                          |

---

## 3. 화면 흐름

새 화면은 모두 `apps/mobile/src/renderer/ds/` 부품(`ListRow`, `Button`, `IconButton`, `ChoiceGroup`, `SwitchRow`, `EmptyState`, `StickyActions`, `InlineNotice`, `LinearProgress`, `PageThumbGrid`, `Sheet`, `ConfirmDialog`)과 의미 토큰만 쓴다. 누르는 영역은 모두 `--m-hit`(48px) 이상, 강조 띠(왼쪽 색 막대 등)는 두지 않는다. 뒤로 가기는 모두 `useBackLayer` 쌓기에 올린다.

### 3.1 진입점

1. **홈 `[도구]` 탭**: 맨 위 첫 묶음("스캔")의 **"문서 스캔"** 카드(`ListRow`). 편집기 고르기에서 "PDF 도구"를 끄면 탭과 함께 숨는다.
2. **홈 `[+]` 만들기 시트(`HomeCreateSheet`)**: 보조 동작 격자(`파일 열기`, `PDF 도구`, `폴더 추가`)에 **"문서 스캔"** 항목 추가(`pdfToolsReady`일 때만 표시).
3. **PDF 편집기 `[쪽 정리]` 시트(`PagesSheet`, 선택 — 9절 질문 5)**: `쪽 가져오기` 옆에 **"스캔해서 넣기"** 동작 추가(편집 모드이고 파일에 쓸 수 있을 때만 보임).

### 3.2 단계별 화면과 동작

```
[문서 스캔 누름]
   │
   ├─ (Android 처음 1회) ──▶ [첫 사용 안내 시트 (ML Kit 지표 고지)]
   │                            ├─ [문서 스캔 시작] ──▶ 안내 확인 기록 후 OS 스캐너 실행
   │                            ├─ [사진에서 가져오기] ──▶ 사진 선택 창 (ML Kit 미호출)
   │                            └─ [취소] / 뒤로 ──▶ 이전 화면
   │
   ├─ (권한 거절 · 미지원 기기) ──▶ [스캔 불가 안내 화면 (EmptyState)]
   │                                  ├─ [사진에서 가져오기] (주 동작)
   │                                  └─ [다시 시도] (iOS 권한 거절 외의 일시 오류 시)
   │
   ▼
[OS 문서 스캐너 화면] (Android ML Kit 풀스크린 / iOS VNDocumentCameraViewController)
   ├─ 취소(찍은 쪽 0장) ──▶ 이전 화면(또는 검토 화면으로 복귀)
   ▼ (1장 이상 완료)
[스캔 검토·설정 화면] (전체 화면 레이어)
   ├─ 쪽 축소판 격자: 누르면 선택, [앞으로][뒤로][90° 회전][지우기] + [+ 이어 찍기]
   ├─ 파일 이름 입력칸 (기본값: "스캔 YYYY-MM-DD HH-mm")
   ├─ 저장 모양 선택 (ChoiceGroup): [PDF (기본)] [쪽마다 JPEG] [글자만 (.txt)] [글자만 (.md)]
   ├─ 글자 인식 스위치 (SwitchRow, 기본 켜짐): "기기 안에서 글자를 읽어 찾고 복사할 수 있게 합니다"
   └─ 아래 고정 줄 (StickyActions): [취소]  [만들기 (primary)]
   ▼ ([만들기] 누름)
[처리 화면] (LinearProgress + [멈추기], 화면 꺼짐 막기)
   ├─ 1단계(글자 인식 켜짐 시): "글자를 읽는 중… 2 / 4"
   ├─ 2단계: "PDF를 만드는 중…" (이미지→PDF + 보이지 않는 글자 층 굽기)
   └─ [멈추기] ──▶ 확인 창("처리를 멈출까요?") ──▶ 검토 화면으로 복귀
   ▼ (완료)
[결과 시트] (Sheet, T3 ResultSheet 패턴)
   ├─ 단일 파일(PDF / 1장 JPEG / .txt / .md): [열기] [공유] [다른 곳에 저장] + [이어 찍기]
   ├─ 여러 장 JPEG: [ZIP 하나로 모두 공유] [ZIP 하나로 모두 저장] + 쪽별 행([공유][저장]) + [이어 찍기]
   └─ 저장·공유 없이 닫기 ──▶ 버리기 확인 창("저장하지 않은 스캔 결과는 사라집니다.")
```

- **첫 사용 안내(Android, 결정 0194)**:
  - 문구 핵심: "찍은 사진과 읽은 글자는 이 기기 안에서만 처리하고 밖으로 보내지 않습니다. 다만 Android 문서 스캐너와 글자 인식에 쓰이는 Google ML Kit이 기기 정보, 앱 버전, 오류 코드 같은 사용 지표를 Google로 보냅니다."
  - 빠져나가는 길: `[사진에서 가져오기]`(ML Kit을 호출하지 않고 시스템 사진 선택 창으로 PDF 만들기)와 `[닫기]`. 강제 동의나 설정 이동 유도 없음(디자인 시스템 5.14).
  - iOS에서는 ML Kit을 쓰지 않으므로 이 지표 고지 시트를 띄우지 않는다. 대신 OS 카메라 권한 창이 `[문서 스캔]`을 처음 누른 순간에 뜬다(첫 실행에서는 묻지 않음).
- **권한 거절·미지원 기기 상태**:
  - **iOS 카메라 권한 거절**: `EmptyState`로 "카메라를 허락하면 문서를 스캔할 수 있어요." + 보조 설명("카메라 없이도 사진첩에서 여러 장을 골라 PDF로 만들 수 있어요.") + 주 단추 `[사진에서 가져오기]`. 설정 앱으로 강제 유도하지 않는다(디자인 시스템 5.14, Apple 5.1.1).
  - **Android Google Play 서비스 없음 / RAM 1.7 GB 미만 / 카메라 없음**: `EmptyState`로 "이 기기에서는 문서 스캐너를 쓸 수 없어요." + 구체적 사유 한 줄 + 주 단추 `[사진에서 가져오기]`.
  - **Android 첫 스캔 오프라인(ML Kit 동적 모듈 미설치)**: 스캐너 모듈이 아직 내려받아지지 않은 오프라인 상태면 "처음 한 번은 스캐너 구성 요소를 내려받기 위해 인터넷이 필요해요." 안내 + `[다시 시도]` + `[사진에서 가져오기]`. OCR 모듈만 오프라인으로 못 내려받은 경우에는 "글자 인식 없이 PDF로 만들기" 선택지를 함께 제공한다.
- **저장 모양과 글자 인식 스위치의 연동**:
  - 저장 모양이 `PDF`일 때: 글자 인식 스위치 켜짐(기본)이면 보이지 않는 글자 층을 굽고, 끄면 이미지 PDF만 만든다.
  - 저장 모양이 `쪽마다 JPEG`일 때: 글자 인식 스위치는 비활성(꺼짐 표시 + 힌트 "JPEG 그림에는 글자 층을 넣지 않습니다").
  - 저장 모양이 `글자만 (.txt)` 또는 `글자만 (.md)`일 때: 글자 인식은 필수(켜짐 고정). 인식된 글자가 한 글자도 없으면 T3 `toText`와 같은 오류 안내("이 스캔에서 글자를 찾지 못했습니다.")를 보이고 검토 화면에 남는다.
- **PDF 편집기 "스캔해서 넣기" 흐름(선택)**:
  - `PagesSheet`에서 `[스캔해서 넣기]` 누름 → (Android 첫 사용 시 안내) → OS 문서 스캐너 → 찍은 쪽을 PDF(+선택적 글자 인식)로 생성 → 기존 `ImportSheet`("어디에 넣을까요?": 맨 앞 / N쪽 뒤 / 맨 끝 + 편집 저장 후 삽입 안내) → 기존 `runPdfImport`로 열린 PDF에 삽입.

### 3.3 휴대폰(390px)과 태블릿(820px 이상) 배치 차이

디자인 시스템 4절(`data-window="compact|medium|expanded|large"`)과 결정 0193을 따른다.

| 화면                          | 휴대폰 (`compact`, 390px)                                                                                                      | 태블릿 (`medium` 600–839px · `expanded` 840px+)                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| 홈 `[도구]` 탭                | 아래 탭 바(`64px`) + 단일 열 카드 목록                                                                                         | 왼쪽 레일(`80px`) + `840px+`에서는 본문 최대 `--m-content-max`(`720px`) 가운데 정렬 |
| 첫 사용 안내 시트 / 결과 시트 | 하단 시트 전체 폭(`border-top-radius: 20px`)                                                                                   | 최대 폭 `640px` 가운데 하단 시트(`m-system.css` 기본 규칙)                          |
| 스캔 검토·설정 화면           | 단일 열, 쪽 축소판 가로 넘김 줄(한 화면에 쪽 목록·파일 이름·저장 모양·글자 인식 스위치가 함께 보임), 아래 `StickyActions` 고정 | 본문 최대 `720px` 가운데 정렬, 쪽 축소판 4열 격자, 아래 `StickyActions` 고정        |
| OS 문서 스캐너                | OS 전체 화면(Android Activity / iOS `VNDocumentCameraViewController`)                                                          | OS 전체 화면/모달(플랫폼이 태블릿 회전·카메라 비율 자동 처리)                       |

---

## 4. 데이터 흐름과 PC 결과 동일성

### 4.1 임시 파일과 메모리 관리

- **임시 폴더**: `<cache>/ieum-tmp/scan/<scanSessionId>/` (`page-001.jpg`, `page-002.jpg`, …).
  - `ieum-tmp/` 아래에 두므로 T6의 저장 공간 관리(`Settings → Storage`)와 앱 시작 시 오래된 임시 파일 정리에 저절로 포함된다(`storage/home/disk.rs`).
  - 스캔 검토 화면을 닫거나 새 스캔을 시작할 때 Rust 명령 `mobile_scan_discard_session`이 즉시 `<scanSessionId>` 폴더를 삭제한다.
  - WebView에는 파일 경로를 직접 넘기지 않고 불투명 ID(`sessionId`, `pageId`)와 축소판 데이터(긴 변 `320px` JPEG)만 넘겨 WebView OOM을 막는다(iPhone 웹뷰 메모리 한도 1.5~2 GB 고려).
- **스캔 이미지 크기와 품질**:
  - Android ML Kit: `GmsDocumentScannerOptions`에서 `RESULT_FORMAT_JPEG` + `SCANNER_MODE_FULL`로 받아 앱 캐시 임시 폴더로 복사한 뒤 ML Kit 임시 URI 정리.
  - iOS VisionKit: `VNDocumentCameraScan.imageOfPage(at: i)`를 긴 변 최대 `2480px`(A4 300 dpi 수준) 이하로 제한하고 JPEG 품질 `0.88`로 임시 폴더에 저장(iPhone 고해상도 촬영 시 메모리 폭증 방지).

### 4.2 기기 안 글자 인식(OCR) 공통 출력 형식

Android와 iOS 네이티브 OCR 결과를 모두 PC `apps/pdf/src/shared/ocr-bake.ts`의 `NormalizedOcrLine`과 **완전히 같은 형식**으로 정규화한다.

```ts
export interface NormalizedOcrLine {
  text: string
  /** Normalized bottom-left bounding box [0..1] in display orientation */
  box: { x0: number; y0: number; x1: number; y1: number }
  confidence?: number
}
```

- **Android (ML Kit Text Recognition v2)**:
  - `InputImage.fromFilePath(context, fileUri)` → `TextRecognition.getClient(KoreanTextRecognizerOptions.Builder().build())`.
  - ML Kit `Text.Line.boundingBox`는 좌상단 원점 픽셀 좌표 `(left, top, right, bottom)`이다.
  - 정규화(좌하단 원점): `x0 = left / imgW`, `x1 = right / imgW`, `y0 = 1 - bottom / imgH`, `y1 = 1 - top / imgH` (모두 `[0, 1]`로 클램프).
- **iOS (Apple Vision `VNRecognizeTextRequest`)**:
  - `VNImageRequestHandler(url: pageUrl, options: [:])` → `VNRecognizeTextRequest`.
  - iOS 16+: `revision = VNRecognizeTextRequestRevision3`, `recognitionLevel = .accurate`, `usesLanguageCorrection = true`, `recognitionLanguages = ["ko-KR", "en-US"]` (앱 UI 언어가 일본어·중국어 등 Vision 지원 언어면 맨 앞에 추가).
  - iOS 15: `recognitionLevel = .accurate`, `recognitionLanguages = ["en-US"]` (한국어 미지원 — 화면에 안내).
  - Vision `VNRecognizedTextObservation.boundingBox`는 이미 **좌하단 원점 `[0..1]` 정규화 좌표**이므로 그대로 `x0 = minX`, `y0 = minY`, `x1 = maxX`, `y1 = maxY`, `confidence = candidate.confidence`로 변환한다.

### 4.3 PDF 생성과 보이지 않는 글자 층 굽기 (PC 동일성 보장)

1. **이미지 → PDF 생성**:
   - PC "이미지로 PDF 만들기"와 모바일 T3가 이미 공유하는 `@genoffice/pdf-ops`의 `imagesToPdfBytes` / `imagesToPdfFrom`을 그대로 쓴다.
   - 기본 용지는 **원본 그림 크기 그대로**(`paper: 'image'`, `margin: 'none'`, 72 dpi 기준 또는 A4 폭 595.28pt 맞춤 — 스캔 문서가 인쇄·보기에서 A4 비율로 자연스럽게 나오도록 `paper: 'a4'`, `margin: 'none'`을 기본으로 권장. 9절 참고).
   - 검토 화면에서 사용자가 90° 회전한 쪽은 `imagesToPdf`에 회전값을 넘겨 원본 JPEG 재인코딩 없이 PDF 쪽 회전을 반영한다.
2. **보이지 않는 글자 층 굽기 (글자 인식 켜짐 시)**:
   - PC의 순수 모듈 `apps/pdf/src/shared/ocr-bake.ts`의 `ocrLinesToWords(lines, geom)` + `buildOcrBakeInserts(pageIndex, words, geom)`를 그대로 호출해 `TextInsertInput[]`(`invisible: true`, PDF render mode 3)를 만든다.
   - 이미 모바일 PDF 편집기에 들어 있는 모바일 PDF 엔진 워커(`apps/mobile/src/renderer/editors/pdf/engine/`)가 PC `apps/pdf/src/main/text-edit.ts`의 `applyTextInserts`(PDFium WASM + `hb-subset.wasm` + 번들 한글 글꼴 `GenOfficeSansKR`)를 그대로 실행한다.
   - **따라서 스캔으로 만든 PDF의 보이지 않는 글자 층은 PC "스캔 PDF 글자 인식"이 만든 PDF와 같은 구조(render mode 3, 부분 집합 임베디드 글꼴, 같은 줄·칸 분리 규칙)를 가진다.**
   - PC PDF 편집기, 모바일 PDF 편집기, 외부 PDF 뷰어에서 찾기(`Ctrl+F`), 글자 선택·복사, PC "스캔 PDF 글자 편집"이 모두 동작한다.
3. **PC와 같은 결과인지 확인하는 방법**:
   - 자동 대조 시험(`apps/mobile/tests/scan-pdf-parity.test.ts`): 동일한 견본 JPEG 2장(한글+영문 혼합) + 고정된 `NormalizedOcrLine[]`을 모바일 스캔 파이프라인과 PC `imagesToPdfBytes` + `buildOcrBakeInserts` + `applyTextInserts`에 각각 통과시킨 뒤:
     - 글자 인식 꺼짐: 생성된 PDF 바이트가 PC `imagesToPdfBytes`와 SHA-256 일치.
     - 글자 인식 켜짐: PDFium `FPDFText_LoadPage`로 추출한 쪽별 글자 문자열과 문자 경계 상자, `FPDFTextObj_GetTextRenderMode === 3` 여부가 PC 결과와 일치하고, PDF.js `getTextContent`에서 같은 검색어가 찾아지는지 확인.
4. **결과 저장·공유와 기본 이름**:
   - 기본 이름: `"스캔 2026-12-02 14-03"` (22개 언어 `scanDefaultNamePrefix` + 기기 로컬 시각 `YYYY-MM-DD HH-mm`, 확장자는 저장 모양에 따라 `.pdf` / `.jpg` / `.txt` / `.md`, 여러 장 JPEG는 `스캔 2026-12-02 14-03-01.jpg` …, ZIP은 `스캔 2026-12-02 14-03.zip`).
   - 저장·공유 명령: `commands/scan.rs`의 `mobile_scan_save_copy`·`mobile_scan_share`(허용 MIME: `application/pdf`, `image/jpeg`, `text/plain`, `text/markdown`, `application/zip`). T3 `commands/pdf_tools.rs`와 같이 `NativeFileBridge`만 호출해 열린 문서 세션·최근 목록·복구 사본을 건드리지 않는다.

---

## 5. 고칠 파일 목록과 공용 파일 충돌 관리

### 5.1 V2 스캔 갈래 자리 안 (충돌 없음)

| 영역                         | 파일 경로                                                                                                                                                                                                         | 하는 일                                                                                                                                                |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 화면 폴더                    | `apps/mobile/src/renderer/tools/scan/**` (`index.ts`, `ScanFlow.tsx`, `ScanNoticeSheet.tsx`, `ScanReviewStep.tsx`, `ScanUnavailableView.tsx`, `ScanResultSheet.tsx`, `scanEngine.ts`, `scan.css`)                 | 스캔 전체 흐름, 첫 사용 안내, 검토·옵션, 처리, 결과 시트, 워커 연결                                                                                    |
| 문구 (22개 언어)             | `apps/mobile/src/renderer/i18n/scan/{zh,ko,en,…22개}.ts`                                                                                                                                                          | 키 앞머리 `scan…` (22개 언어 전체, `tr` 포함)                                                                                                          |
| 아이콘                       | `apps/mobile/src/renderer/components/icons/scan.tsx`                                                                                                                                                              | 스캔·카메라·회전·이어 찍기·사진 가져오기 아이콘(`SvgIcon` 사용)                                                                                        |
| 빌드·전역 선언               | `apps/mobile/config/tracks/scan.ts`, `apps/mobile/src/env/scan.d.ts`                                                                                                                                              | 필요 시 빌드 별칭·선언(지금은 빈 상태 유지 가능)                                                                                                       |
| 다리 모듈                    | `packages/mobile-bridge/src/scan/index.ts`                                                                                                                                                                        | `checkScanCapability`, `launchDocumentScanner`, `readScanPage`, `recognizeScanPageText`, `discardScanSession`, `saveScanResultCopy`, `shareScanResult` |
| Rust 명령                    | `apps/mobile/src-tauri/src/commands/scan.rs` (+ 하위 `commands/scan/` 필요 시)                                                                                                                                    | 스캔 세션 상태·임시 파일 관리, 네이티브 스캔/OCR 호출, 결과 저장·공유                                                                                  |
| Rust 등록 (표시 주석 아래)   | `apps/mobile/src-tauri/src/lib.rs` (`// V2 scan state`, `// V2 scan`), `Cargo.toml`(`# V2 scan`, 새 의존 없음)                                                                                                    | 스캔 상태·명령 등록                                                                                                                                    |
| 네이티브 플러그인 (새 파일)  | `apps/mobile/src-tauri/plugins/tauri-plugin-ieum-mobile/src/scan.rs`, `android/.../IeumScanPlugin.kt`, `ios/Sources/IeumScanPlugin.swift`                                                                         | Android ML Kit 스캐너·OCR, iOS VisionKit·Vision·권한 확인, 호스트 테스트 스텁(`HostScanBridge`)                                                        |
| 플랫폼 선언 (표시 주석 아래) | `src-tauri/plugins/tauri-plugin-ieum-mobile/android/src/main/AndroidManifest.xml`(`<!-- V2 scan permissions -->`, 권한 추가 없음), `native-config/ios/Info-fragment.plist`(`<!-- V2 scan usage descriptions -->`) | iOS `NSCameraUsageDescription` 선언                                                                                                                    |
| 시험 (새 파일)               | `apps/mobile/tests/scan-*.test.ts(x)`, `packages/mobile-bridge/tests/scan.test.ts`, `tauri-plugin-ieum-mobile/tests/scan.rs`                                                                                      | 흐름·상태·다리·PC 대조·고지·접근성·Rust 단위 시험                                                                                                      |

### 5.2 공용 파일 수정이 필요한 곳과 충돌 관리

`docs/plans/mobile-v2/README.md`의 "나란히 하지 않는 것"과 기존 보호 파일을 기준으로 정리했다. 공용 파일 수정은 구현 시 **따로 커밋**한다.

| 공용 파일                                                                                                            | 고칠 줄과 까닭                                                                                                                                                                                                                                   | 충돌·주의 사항                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/mobile/src/renderer/tools/catalog.ts`, `ToolsList.tsx`, `home/ToolsTab.tsx`                                    | 홈 `[도구]` 탭 맨 위에 "문서 스캔" 카드 표시 및 스캔 흐름 열기                                                                                                                                                                                   | **README "나란히 하지 않는 것" — V3 PDF 도구(PR #733, 병합 대기)와 `tools/catalog.ts`를 나눠 쓴다.** V3가 먼저 `feat/mobile-v2-base`에 병합된 뒤 리베이스하여 반영한다. 스캔은 `MobilePdfToolId`에 섞지 않고 별도 상단 카드/묶음으로 분리하면 충돌 줄 수를 최소화할 수 있다 |
| `apps/mobile/src/renderer/home/frame/HomeCreateSheet.tsx`, `HomeAppLayer` / 홈 연결부                                | `[+]` 만들기 시트에 "문서 스캔" 단추 추가(`pdfToolsReady`일 때만)                                                                                                                                                                                | 다른 2판 갈래와 겹치지 않음                                                                                                                                                                                                                                                 |
| `apps/mobile/src/renderer/editors/pdf/engine/core.ts`                                                                | `bakeOcrText(bytes, inserts)` 연산 1개 추가(기존 `applyTextInserts` 호출, PC 파일 무수정)                                                                                                                                                        | V7(PDF 영구 가림)이 같은 폴더의 `edit/`을 고치므로 `core.ts` 변경은 10줄 이내로 최소화하고 V7과 순서 확인                                                                                                                                                                   |
| `apps/mobile/src/renderer/editors/pdf/features/pages/PagesSheet.tsx`, `usePagesFeature.tsx`                          | (선택, 9절 질문 5) PDF 편집기 `[쪽 정리]`에 "스캔해서 넣기" 추가                                                                                                                                                                                 | V7과 같은 `editors/pdf/` 하위이므로 질문 5 결정에 따라 이번 PR 또는 후속 PR로 분리                                                                                                                                                                                          |
| `apps/mobile/src-tauri/plugins/tauri-plugin-ieum-mobile/src/lib.rs`, `android/build.gradle.kts`, `ios/Package.swift` | `init_scan()` 플러그인 등록(`ieum-scan`), Android ML Kit Gradle 의존 2줄 추가("deps:" 커밋), iOS `VisionKit`·`Vision`·`AVFoundation` 링크(시스템 프레임워크라 `Package.swift` 변경 없이 `import`만으로 링크 가능, 필요 시 `linkerSettings` 명시) | 기존 `ieum-file`·`ieum-auth` 패턴과 동일하게 `ieum-scan`을 별도 플러그인으로 분리해 충돌 방지                                                                                                                                                                               |
| `PRIVACY.md`, `README.md`, `README.en.md`, `NOTICE`                                                                  | Android ML Kit 지표 전송 사실 고지 및 ML Kit 약관 고지(결정 0194)                                                                                                                                                                                | 이 갈래가 직접 고침(`README.md` 쓰는 법 명시). PC 정책 문구는 건드리지 않음                                                                                                                                                                                                 |
| `apps/mobile/src-tauri/capabilities/default.json`, `apps/mobile/tests/input-access.test.tsx`                         | **수정 불필요.** `ieum-scan`도 `ieum-file`·`ieum-auth`처럼 Rust `commands/scan.rs`를 거쳐 `run_mobile_plugin`으로 부르고 WebView 플러그인 리스너를 쓰지 않으므로 `capabilities`는 `["core:default"]` 그대로 유지된다                             | `tests/input-access.test.tsx`의 capability 고정 검사와 충돌 없음                                                                                                                                                                                                            |

> **첫 사용 안내 확인 여부 저장**: 기존 `prefs.tipsSeen` 문자열 배열(`storage/prefs.rs`·`home/prefsStore.ts`)에 `'scanMlKitNotice:v1'`을 기록하면 `prefs.rs`·`transport.ts` 스키마를 건드리지 않아도 된다. (단, 9절 질문 1에서 "설정 > 정보나 개인정보에서 동의 상태 초기화"가 필요해지면 `prefs.rs`에 전용 필드를 둔다.)

---

## 6. 스토어 담당 전달 자료 (의존 · 권한 · 전송 자료 · 시험 범위)

이 절의 (1)~(4)는 Google Play Console·App Store Connect 제출 담당자에게 그대로 전달할 수 있게 공식 문서 기준으로 정리했다.

### 6.1 (1) 새 의존과 버전

| 플랫폼 / 층                 | 의존 이름                                                            | 버전                                                                          | 전달 방식 · 용량 영향                                                                                                                                     | 라이선스 / 약관                                                                                 | 까닭과 제약                                                                                                                                                                  |
| --------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Android (Gradle)**        | `com.google.android.gms:play-services-mlkit-document-scanner`        | `16.0.0` (2025-09-29 정식판, Google Maven `google()`)                         | Google Play 서비스 동적 전달(thin/unbundled). 앱 APK/AAB 증가 **약 300 KB**                                                                               | **Google APIs Terms of Service / ML Kit Terms of Service** (독점 SDK 바이너리, Apache-2.0 아님) | 자동 촬영·원근 보정·필터·얼룩/손가락 지우기, 앱 카메라 권한 불필요. `minSdk >= 21`(이 앱 `26` 충족), 기기 총 RAM **1.7 GB 이상**, Google Play 서비스 필요                    |
| **Android (Gradle)**        | `com.google.android.gms:play-services-mlkit-text-recognition-korean` | `16.0.2` (2026-10-26, Google Maven `google()`)                                | Google Play 서비스 동적 전달(unbundled). 앱 APK/AAB 증가 **약 260 KB** (bundled `com.google.mlkit:text-recognition-korean:16.0.1`은 ABI당 ~4 MB라 미채택) | **Google APIs Terms of Service / ML Kit Terms of Service**                                      | 기기 안 한국어+라틴 문자 인식. 네이티브 `.so`를 앱에 직접 싣지 않아 **Android 15+ 16 KB 페이지 정렬**(`zipalign -c -P 16`) 위험을 줄임                                       |
| **iOS (시스템 프레임워크)** | `VisionKit` (`VNDocumentCameraViewController`)                       | Apple iOS SDK 내장 (iOS 13.0+)                                                | OS 내장 (앱 용량 증가 **0 KB**, 외부 전송 없음)                                                                                                           | Apple SDK (시스템 프레임워크)                                                                   | 모서리 찾기·원근 보정·필터·연속 촬영 내장. 화면 UI는 OS 고정                                                                                                                 |
| **iOS (시스템 프레임워크)** | `Vision` (`VNRecognizeTextRequest`)                                  | Apple iOS SDK 내장 (iOS 13.0+, **한국어 `ko-KR`은 `Revision 3` = iOS 16.0+**) | OS 내장 (앱 용량 증가 **0 KB**, 외부 전송 없음)                                                                                                           | Apple SDK (시스템 프레임워크)                                                                   | 기기 안 OCR. 이 앱의 현재 `minimumSystemVersion`은 `15.0`이므로 iOS 15에서는 영문·숫자만 인식하고 안내 문구 표시(또는 9절 질문 3으로 16.0 상향 검토)                         |
| **iOS (시스템 프레임워크)** | `AVFoundation` (`AVCaptureDevice`)                                   | Apple iOS SDK 내장                                                            | OS 내장 (앱 용량 증가 **0 KB**)                                                                                                                           | Apple SDK (시스템 프레임워크)                                                                   | 카메라 권한 상태 확인(`.authorized`/`.denied`/`.restricted`/`.notDetermined`) 및 요청                                                                                        |
| **Rust (`Cargo.toml`)**     | **없음**                                                             | —                                                                             | —                                                                                                                                                         | —                                                                                               | 기존 `tauri`, `serde`, `serde_json`, `base64`, `uuid` 그대로 사용. `cargo-deny` 허용 목록 변경 없음                                                                          |
| **npm (`package.json`)**    | **없음**                                                             | —                                                                             | —                                                                                                                                                         | —                                                                                               | 기존 `@genoffice/pdf-ops`, `pdf-lib`, `@embedpdf/pdfium`, `jszip`, `harfbuzzjs`, `@genoffice/font-metrics` 및 `apps/pdf` 공유 순수 모듈 재사용. `npm run licenses` 변경 없음 |

- **라이선스·고지 주의**: `npm run licenses`와 `cargo-deny`는 Gradle 의존을 검사하지 않는다. ML Kit 두 아티팩트는 오픈소스가 아니라 Google SDK 약관 적용 대상이므로, 구현 시 `NOTICE`와 모바일 서드파티 고지 목록에 Google ML Kit 약관 고지를 직접 추가한다.
- **Play 16 KB 페이지 정렬 확인**: Gradle 의존 추가 뒤 CI(`mobile-build.yml`)의 `zipalign -c -P 16 4`와 `aapt2 dump`로 최종 APK/AAB에 16 KB 미정렬 `.so`가 섞이지 않았는지 확인한다.

### 6.2 (2) 새 권한 · 플랫폼 선언 · 문서 형식 등록

| 항목                                                  | Android                                                                                                                                                                                 | iOS                                                                                                                                                                           | Tauri Capabilities                  |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| **카메라 권한**                                       | **선언하지 않음** (`android.permission.CAMERA` 없음, `<uses-feature android:name="android.hardware.camera" />` 없음). ML Kit 문서 스캐너가 Google Play 서비스의 카메라 흐름을 대신 사용 | **`NSCameraUsageDescription` 필수 선언** (`apps/mobile/native-config/ios/Info-fragment.plist`의 `<!-- V2 scan usage descriptions -->` 아래). 누락 시 스캐너 호출 즉시 앱 종료 | 변경 없음 (`["core:default"]` 유지) |
| **사진·저장소 권한**                                  | **없음** (사진에서 가져오기는 시스템 선택 창 / SAF 사용)                                                                                                                                | **없음** (시스템 사진 선택 창 / `UIDocumentPicker` 사용)                                                                                                                      | 변경 없음                           |
| **네트워크 권한**                                     | 앱에 이미 Tauri 기본 `INTERNET` 권한 존재. 별도 추가 없음                                                                                                                               | `NSLocalNetworkUsageDescription` 추가하지 않음(`apply-native-config.mjs` 금지 유지)                                                                                           | 변경 없음                           |
| **ML Kit 사전 다운로드 메타데이터**                   | `com.google.mlkit.vision.DEPENDENCIES`는 **넣지 않음(권장)** — 앱 설치 시가 아니라 스캔 첫 실행 때만 Play 서비스에서 모델 다운로드(9절 질문 6)                                          | 해당 없음(ML Kit 미포함)                                                                                                                                                      | —                                   |
| **iOS 개인정보 매니페스트 (`PrivacyInfo.xcprivacy`)** | —                                                                                                                                                                                       | **변경 없음.** `NSPrivacyTracking = false`, `NSPrivacyCollectedDataTypes = []`, 기존 `FileTimestamp` 외 새 Required Reason API 없음                                           | —                                   |
| **새 문서 형식 등록**                                 | **없음** (결과는 이미 등록된 `.pdf`, `.jpg`, `.txt`, `.md`, `.zip`)                                                                                                                     | **없음**                                                                                                                                                                      | —                                   |

- **iOS `Info-fragment.plist` 추가 예정 XML** (`<!-- V2 scan usage descriptions -->` 바로 아래):
  ```xml
  <key>NSCameraUsageDescription</key>
  <string>IeumOffice uses the camera to scan paper documents into PDF files on your device. Photos are never uploaded.</string>
  ```
  - **현지화 참고**: 현재 `apps/mobile/scripts/apply-native-config.mjs`는 `InfoPlist.strings`를 아직 생성하지 않는다. 한국어 등 22개 언어에서 OS 카메라 권한 창 설명을 현지화하려면 `native-config/ios/lproj/<lang>.lproj/InfoPlist.strings` 주입을 추가하거나(권장: 최소 `ko.lproj`·`en.lproj`, 가능하면 22개 언어), 1차에서는 영어 문구를 쓰고 후속으로 `InfoPlist.strings`를 붙인다. 한국어 문구: `"종이 문서를 스캔해 기기 안에서 PDF로 만들기 위해 카메라를 사용합니다. 찍은 사진은 밖으로 보내지 않습니다."`
- **Android 매니페스트 병합 검증 필수**: `tauri-plugin-ieum-mobile` 매니페스트에서 `com.google.mlkit.common.internal.MlKitInitProvider`를 `tools:node="remove"`로 제거해 앱 시작 시 자동 초기화를 막는다. 시제품 APK/AAB에서 `aapt2 dump permissions`·`aapt2 dump xmltree`와 병합된 `AndroidManifest.xml`을 직접 확인해 `MlKitInitProvider`가 제거됐는지와 전이 권한(`ACCESS_NETWORK_STATE` 등)을 스토어 담당에게 보고한다.

### 6.3 (3) ML Kit 기기 밖 전송 자료 (공식 문서 근거)와 고지·신고 초안

#### 공식 문서 근거

1. **Google ML Kit — Prepare for Google Play's data disclosure requirements** (`https://developers.google.com/ml-kit/android-data-disclosure`)
2. **Google ML Kit — Terms & Privacy** (`https://developers.google.com/ml-kit/terms`)
3. **Google ML Kit — Document Scanner (Android)** (`https://developers.google.com/ml-kit/vision/doc-scanner/android`)
4. **Google ML Kit — Text Recognition v2 (Android)** (`https://developers.google.com/ml-kit/vision/text-recognition/v2/android`)

공식 문서가 밝히는 전송 자료와 성격:

| 구분                                       | 내용                                                                                                                                                             | 목적 (Google 공식 분류)                       | 전송 보안 · 공유                         |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------- |
| **사용자 입력·결과 (사진·문서·인식 글자)** | **전송하지 않음.** 촬영 이미지·보정 페이지·OCR 결과 텍스트는 모두 기기 안에서만 처리됨                                                                           | —                                             | 기기 밖으로 나가지 않음                  |
| **기기 정보**                              | 제조사, 모델명, OS 버전·빌드, 사용 가능한 ML 하드웨어 가속기 정보                                                                                                | 진단(Diagnostics) 및 사용 분석(Analytics)     | HTTPS(TLS) 암호화 전송 · 제3자 공유 없음 |
| **앱 정보**                                | 앱 패키지 이름(`com.ieumoffice.mobile`), 앱 버전                                                                                                                 | 진단 및 사용 분석                             | HTTPS 암호화 전송 · 제3자 공유 없음      |
| **기기 또는 기타 식별자**                  | Google Play 서비스 기반 "thin(unbundled)" 기능(문서 스캐너·unbundled 글자 인식)의 진단·분석용 **설치별/기기 식별자** (개인 사용자를 고유 식별하려는 용도가 아님) | 진단 및 사용 분석                             | HTTPS 암호화 전송 · 제3자 공유 없음      |
| **API 성능·이용 지표**                     | 기능 버전, 이벤트 유형(초기화·모델 다운로드·인식·자원 해제), API 설정(이미지 형식·해상도 등), 입출력 크기, 지연/성능 수치, 오류 코드                             | 성능 측정, 디버깅, 유지보수·개선, 오남용 탐지 | HTTPS 암호화 전송 · 제3자 공유 없음      |
| **모델·구성 갱신 통신**                    | 버그 수정, 모델 내려받기·갱신, 하드웨어 가속기 호환성 목록 확인을 위해 주기적으로 Google 서버에 접속                                                             | 앱 기능 유지·모델 전달                        | HTTPS 암호화 전송                        |

- **끄는 방법**: 공개 ML Kit Android 문서에 이 지표 전송을 끄는 설정·API가 없다.
- **전송 시작 시점**: **앱을 켤 때는 ML Kit이 초기화되지 않고, 사용자가 문서 스캔(또는 기기 안 글자 인식)을 처음 쓸 때만 초기화된다.** 플러그인 매니페스트에서 `com.google.mlkit.common.internal.MlKitInitProvider`를 `tools:node="remove"`로 제거하고, `MlKitScanRuntime` 진입 시점(스캔·OCR 실제 시작 직전)에만 `com.google.mlkit.common.MlKit.initialize(applicationContext)`를 한 번 호출한다. 전이 의존성인 `datatransport` 컴포넌트(`TransportBackendDiscovery`·`JobInfoSchedulerService`·`AlarmManagerSchedulerBroadcastReceiver`)도 앱 시작 시 자동 실행되지 않으므로, 스캔을 쓰지 않는 사용자에게는 ML Kit 초기화·지표 전송 경로가 동작하지 않는다(단, 스캔을 사용한 뒤 오프라인 등으로 대기 중인 이벤트가 남으면 이후 `JobScheduler`가 전송할 수 있다). 실제 네트워크 패킷/로그 실측은 조율 세션이 에뮬레이터로 확인한다.
- **iOS**: ML Kit을 넣지 않으므로 위 전송이 **전혀 없다**. App Store 개인정보 보호 라벨("수집되지 않는 데이터")은 그대로 유지된다.

#### `PRIVACY.md` 추가 문구 초안 (영어, 기존 `## IeumOffice Mobile` 절 수정)

1. `## IeumOffice Mobile (Android and iOS)` 도입부 수정안(기존 "no analytics, no telemetry" 문장을 사실에 맞게 정정):

   > The mobile app has no accounts, no ads, and no IeumOffice-operated analytics or telemetry, and sends nothing to IeumOffice or its maintainers, except a report of an AI answer that you choose to send (see the table below). On **Android**, the built-in Document Scan feature uses Google ML Kit, which is not initialized when you open the app and is initialized only the first time you start Document Scan (or on-device text recognition). It runs image scanning and text recognition on your device, but once initialized it sends SDK diagnostic and usage metrics directly to Google (see the table below). On **iOS**, Document Scan uses Apple's built-in VisionKit and Vision frameworks and sends nothing.

2. `### What leaves your mobile device` 표 추가 행 초안:
   > | You use **Document Scan** (or on-device text recognition) on **Android** | Your scanned photos, PDFs, and recognized text stay on your device and are never uploaded. Google ML Kit is not initialized when you open the app; it is initialized only the first time you start Document Scan or on-device text recognition. Once used, the **Google ML Kit** Android SDKs (`play-services-mlkit-document-scanner` and `play-services-mlkit-text-recognition-korean`) automatically send diagnostic and usage metrics: device information (manufacturer, model, OS version/build, ML hardware accelerators), app package name and version, a per-installation identifier used for thin-feature diagnostics, API configuration (such as image format and resolution), feature version, event types, input/output sizes, performance metrics, and error codes; and may contact Google Play services to download or update on-device models. ML Kit provides no switch to turn off these metrics | **Google** (Google ML Kit / Google Play services), encrypted in transit over HTTPS. Governed by Google's ML Kit Terms & Privacy (`developers.google.com/ml-kit/terms`). Not used on iOS |

#### `README.md` / `README.en.md` 추가 문구 초안

- **한국어 (`README.md` 개인정보 절)**:
  > 모바일 앱의 문서 스캔 기능은 찍은 사진과 인식한 글자를 기기 안에서만 처리하고 밖으로 보내지 않습니다. 다만 Android판은 Google ML Kit(문서 스캐너·글자 인식)을 쓰며, ML Kit SDK가 기기 정보·앱 버전·설치별 진단 식별자·성능·API 설정·입출력 크기·오류 코드 같은 사용 지표를 Google로 보냅니다(끄는 기능 없음). iOS판은 Apple 내장 기능을 써서 지표를 보내지 않습니다. 자세한 내용은 [PRIVACY.md](PRIVACY.md)에 있습니다.
- **영어 (`README.en.md` Privacy section)**:
  > Document Scan in the mobile app processes scanned photos and recognized text strictly on your device and never uploads them. On Android, Document Scan uses Google ML Kit, whose SDK sends diagnostic and usage metrics (device info, app version, per-installation diagnostic identifier, performance, API configuration, input/output sizes, and error codes) directly to Google with no opt-out switch. On iOS, Document Scan uses Apple's built-in frameworks and sends no metrics. See [PRIVACY.md](PRIVACY.md) for details.

#### Google Play Console **데이터 보안(Data safety)** 신고 초안 (Android)

> 아래 표는 Google 공식 가이드(`developers.google.com/ml-kit/android-data-disclosure`)에 따른 **ML Kit 추가분**이다. 기존 1판 신고 항목(예: 사용자가 선택한 AI 답변 신고)과 합산해 최종 제출한다.

| Google Play 질문 / 항목                                        | 신고 값 (초안)                                                                                         | 근거 · 비고                                                                                        |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| 앱에서 필수 사용자 데이터 유형을 수집하거나 공유하나요?        | **예 (수집함)**                                                                                        | ML Kit Android SDK가 진단·분석 지표를 Google로 자동 수집                                           |
| 수집되는 모든 사용자 데이터가 전송 중에 암호화되나요?          | **예**                                                                                                 | ML Kit 지표는 HTTPS(TLS)로 암호화 전송                                                             |
| 사용자가 데이터 삭제를 요청할 수 있는 방법을 제공하나요?       | 계정 생성 기능이 없는 앱 — 해당 없음(단, 설치별 진단 식별자는 앱 삭제 시 초기화됨)                     | 이음오피스 모바일은 계정이 없음                                                                    |
| **수집 데이터 유형 1: 앱 정보 및 성능 → 진단(Diagnostics)**    | **수집함** / 공유 안 함 / 일시적 처리 아님 / 사용자가 선택 해제 불가(필수) / 목적: **분석(Analytics)** | 기기 정보(제조사·모델·OS·가속기), API 설정·버전, 입출력 크기, 지연·성능 수치, 오류 코드            |
| **수집 데이터 유형 2: 기기 또는 기타 ID(Device or other IDs)** | **수집함** / 공유 안 함 / 일시적 처리 아님 / 사용자가 선택 해제 불가(필수) / 목적: **분석(Analytics)** | Play 서비스 기반 thin ML Kit 기능의 설치별/기기 진단 식별자(개인 사용자 특정 목적 아님)            |
| **사진 및 동영상 / 파일 및 문서**                              | **수집 안 함 · 공유 안 함**                                                                            | 스캔 사진·PDF·인식 글자는 기기 안에서만 처리되며 외부 전송 없음                                    |
| **제3자 공유(Shared)**                                         | **공유 안 함**                                                                                         | Google 공식 문서: ML Kit은 수집 지표를 제3자에게 전송하지 않으며 서비스 제공자(Google) 처리에 해당 |

- **스토어 담당 확인 사항**: Android 최종 APK/AAB에서 `play-services-mlkit-*` 전이 의존성이 Google Play 서비스의 다른 데이터 유형(예: Crash logs)을 수집하는지 시제품과 Play Console Pre-launch Report에서 함께 확인한다.

### 6.4 (4) 실기기 없이 시험할 수 있는 것과 없는 것

| 구분                          | 실기기 **없이** 시험 가능 (PC·CI·jsdom·Playwright·Cargo)                                                                                                                                                                                                                                                                                                                                                 | **실기기에서만** 시험 가능 (Android 실기기 · iPhone/iPad 실기기)                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **UI·접근성·테마**            | • 스캔 흐름 전체(첫 사용 안내 → 검토·정렬·회전·삭제 → 옵션·유효성 → 진행·멈추기 → 결과 시트 → 버리기 확인) 단위·통합 시험(Vitest/jsdom)<br>• `ds-guard`·색 토큰·48px 터치 영역·22개 언어 키 일치(`i18n-bundles`)<br>• 390px·820px 밝게·어둡게·200% 글자 크기 화면 확인(Playwright)<br>• 뒤로 가기 쌓기(`useBackLayer`) 동작                                                                              | • OS 문서 스캐너 화면과 앱 웹뷰 사이의 화면 전환·회전·상태 표시줄/안전 영역 복원<br>• TalkBack / VoiceOver 낭독 순서와 초점 복귀<br>• 카메라 권한 거절 후 앱 재진입·사진 선택 창 복귀                                                                                                                                                                                                                                  |
| **PDF 생성·OCR 굽기·PC 호환** | • `imagesToPdfBytes` 결과 PC SHA-256 일치 시험<br>• 고정 `NormalizedOcrLine[]` → `ocrLinesToWords` → `buildOcrBakeInserts` → 모바일 PDF 엔진 워커(`applyTextInserts`) 굽기 및 PC 대조 시험<br>• PDFium `FPDFText_LoadPage` 추출·렌더 모드 3(`INVISIBLE`) 확인·PDF.js 검색 일치<br>• 글자만(`.txt`/`.md`) 포맷, 빈 OCR 거절, JPEG 다쪽 ZIP 묶기                                                           | • 실제 종이 문서(영수증·한글 공문·표·저조도·그림자·손가락) 촬영 시 모서리 감지·원근 보정·얼룩/손가락 지우기 품질<br>• 실제 Android ML Kit / iOS Vision의 한글·영문 혼용 인식 정확도와 좌표(박스) 정렬(선택·복사 위치가 실제 글자 위에 맞는지)<br>• 20~50쪽 연속 스캔 + OCR 굽기 시 iPhone WKWebView 메모리 안정성(OOM 여부)                                                                                            |
| **네이티브·권한·빌드**        | • Rust `commands/scan.rs` 세션 생성·정리·경로 탈출 차단·MIME 검증·저장/공유(`HostScanBridge`·`HostFileBridge`)<br>• `@genoffice/mobile-bridge/scan` 계약 시험<br>• `apply-native-config.mjs` idempotency 및 `native-config-slots.test.ts`<br>• CI에서 Android Gradle(`aarch64`) APK 빌드 + `zipalign -c -P 16 4` + `aapt2 dump permissions`<br>• CI macOS에서 iOS Swift/Rust 컴파일(`aarch64-apple-ios`) | • **Android ML Kit 지표 전송 시점 실측**(앱 시작 직후 vs 첫 스캔 호출 시, `MlKitInitProvider` 동작)<br>• Android Play 서비스 동적 모델 첫 다운로드 지연·진행·오프라인 실패 처리<br>• Google Play 서비스 없는 기기 또는 RAM < 1.7 GB 기기에서의 `UNSUPPORTED` 폴백<br>• iOS 15(한국어 OCR 미지원 안내) vs iOS 16+(한국어+영어 OCR) 실동작<br>• iOS 실제 카메라 권한 창(`NSCameraUsageDescription`) 표시 및 거절 시 동작 |

---

## 7. 시험 계획

1. **다리·Rust 단위 시험**:
   - `tauri-plugin-ieum-mobile/tests/scan.rs`: `HostScanBridge`로 스캔 성공·취소·미지원·권한 거절·OCR 결과 정규화 검증.
   - `apps/mobile/src-tauri/src/commands/scan.rs` 내 단위 시험: 임시 폴더 경로 탈출 차단, 세션 닫기 시 임시 파일 즉시 삭제, 허용 MIME 5종 외 거절, 열린 문서 세션·최근 목록·복구 사본 무변경 검증.
   - `packages/mobile-bridge/tests/scan.test.ts`: 명령 이름·인자·오류 코드(`USER_CANCELLED`, `PERMISSION_DENIED`, `UNSUPPORTED`) 매핑 검증.
2. **PC 동일성·PDF 엔진 시험**:
   - `apps/mobile/tests/scan-pdf-parity.test.ts`: 견본 이미지 2장 + 고정 한글/영문 OCR 줄 데이터로 모바일과 PC 결과를 비교(이미지 PDF 바이트 일치, OCR PDF의 render mode 3·추출 텍스트·좌표·PDF.js 검색 일치).
3. **화면·흐름·접근성 시험**:
   - `apps/mobile/tests/scan-flow.test.tsx`: Android 첫 사용 안내 1회 노출 및 `[사진에서 가져오기]` 우회, iOS 안내 생략, 권한 거절/미지원 `EmptyState`, 쪽 순서 바꾸기·회전·삭제·이어 찍기, 저장 모양별 글자 인식 스위치 연동, 처리 중 `[멈추기]` 확인, 결과 시트 `[열기][공유][다른 곳에 저장][이어 찍기]`와 버리기 확인.
   - 기존 저장소 검사 전체 통과: `ds-guard.test.ts`, `i18n-bundles.test.ts`(22개 언어), `native-config-slots.test.ts`, `input-access.test.tsx`, `check:theme-colors`, `check:english-comments`, `check:lang-count`, `check:no-genspark`, `cargo-deny`.
4. **실기기 시제품 검증 (구현 1단계 게이트)**:
   - 본격 UI 완성 전 최소 시제품(2판 시험 앱 `IEUM_ANDROID_V2_TEST=1`)으로 Android 실기기에서 **(a) ML Kit 지표 전송 시점**, **(b) Play 서비스 모델 다운로드와 16 KB 정렬**, **(c) 한글 OCR 좌표 정확도**를 먼저 확인해 주인에게 보고한다.

---

## 8. 시안 목록 (`F:\ieum-scratch\mobile-v2-base\design\scan\`)

실제 앱 토큰 CSS(`mobile-tokens.css`·`ds/ds.css`·`pdfTools.css`·`options.css`·`homeFrame.css`)로 그린 정적 시안과 `index.html`을 `F:\ieum-scratch\mobile-v2-base\design\scan\`에 둔다(저장소에 넣지 않음).

1. `01-tools-tab-scan-390-light` / `01-tools-tab-scan-820-light`: 홈 `[도구]` 탭 맨 위에 "문서 스캔" 카드가 놓인 모습(휴대폰·태블릿).
2. `02-first-use-notice-390-light` / `02-first-use-notice-390-dark`: Android 첫 사용 안내 시트(ML Kit 지표 고지 + `[문서 스캔 시작]` + `[사진에서 가져오기]`).
3. `03-review-options-390-light` / `03-review-options-390-dark` / `03-review-options-820-light`: 스캔 완료 뒤 검토·설정 화면(축소판 3쪽, 순서·회전·삭제·`+ 이어 찍기`, 파일 이름, 저장 모양 4종, 글자 인식 스위치, 아래 고정 줄).
4. `04-processing-390-light`: 글자 인식·PDF 생성 진행 화면(`LinearProgress` + `[멈추기]`).
5. `05-result-pdf-390-light` / `05-result-jpeg-multi-390-light`: 결과 시트(PDF 단일 결과 + `[이어 찍기]`, 여러 장 JPEG 결과 + ZIP 공유/저장).
6. `06-unavailable-fallback-390-light`: 카메라 권한 거절 / 미지원 기기 안내(`EmptyState` + `[사진에서 가져오기]`).

---

## 9. 주인 결정 기록 (2026-12-02, 6건 모두 권장안 확정)

구현 전 질문 6건에 대해 주인이 모두 권장안(선택지 A)을 확정했다.

1. **Android ML Kit 첫 사용 안내와 지표 전송 시점 — 선택지 A 확정**
   - ML Kit 연결은 스캔 기능 안에서만 지연 초기화한다.
   - 빌드한 APK의 병합 매니페스트에서 `MlKitInitProvider`가 앱 시작 때 도는지 확인하고, 앱 시작 때 돈다면 끄는 방법(`tools:node="remove"` 등)과 영향을 조사해 보고한다. 실제 지표 전송 시점 실측은 조율 세션이 에뮬레이터로 진행한다.
   - 스캔 첫 실행 때만 지표가 나간다면 첫 사용 안내 시트(`[문서 스캔 시작]` / `[사진에서 가져오기]`)로 고지하고 확인 기록(`prefs.tipsSeen`)을 남긴다. 앱 시작 때부터 나가면 멈추고 다시 결정한다.
2. **Android ML Kit 글자 인식 언어 모듈 범위 — 선택지 A 확정**
   - `com.google.android.gms:play-services-mlkit-text-recognition-korean:16.0.2` 하나만 넣는다(한국어+라틴/영문 동시 인식).
3. **iOS 15 지원 정책 — 선택지 A 확정**
   - `minimumSystemVersion` `15.0`을 유지한다. iOS 16 이상은 한국어+영어 OCR, iOS 15는 스캔은 그대로 되고 영문·숫자 OCR만 지원하며 글자 인식 스위치 아래에 안내를 보인다.
4. **`[사진에서 가져오기]` 대체 길의 동작 — 선택지 A 확정**
   - 권한 거절·미지원 기기에서는 `[사진에서 가져오기]`로 사진을 스캔 검토 화면에 불러와 회전·순서 바꾸기·기기 안 OCR·PDF/글자만 저장까지 그대로 쓸 수 있게 한다.
   - 단, Android 첫 사용 안내 시트에서 ML Kit을 쓰지 않기 위해 `[사진에서 가져오기]`를 고른 경우에는 ML Kit을 호출하지 않고 OCR 없이 이미지→PDF(검토 화면에서 OCR 비활성 또는 이미지 PDF 생성)로 진행한다.
5. **PDF 편집기 `[쪽 정리] → 스캔해서 넣기` 포함 시점 — 선택지 A 확정**
   - 이번 PR에서 제외하고 별도 후속 PR로 분리한다(`apps/mobile/src/renderer/editors/pdf/features/pages/` 무수정).
6. **스캔 PDF의 기본 용지 크기와 Android 모델 사전 다운로드 — 권장안 확정**
   - 기본 용지 크기는 A4 폭 맞춤(`paper: 'a4'`, `margin: 'none'`, 쪽 비율에 맞춰 세로/가로 결정).
   - Android `com.google.mlkit.vision.DEPENDENCIES` 메타데이터는 넣지 않고 스캔 첫 사용 때 Play 서비스에서 동적 다운로드한다.
   - 승인된 새 의존: `com.google.android.gms:play-services-mlkit-document-scanner:16.0.0`, `com.google.android.gms:play-services-mlkit-text-recognition-korean:16.0.2`, iOS 시스템 `VisionKit`·`Vision`·`AVFoundation`.
   - 승인된 새 선언: iOS `NSCameraUsageDescription` 1개(플랫폼 문자열 규칙대로).

---

## 10. 일의 크기와 병목

| 단계                                    | 작업 내용                                                                                                                                                             | 예상 크기 (에이전트 작업 공간 × 시간) | 병목 · 선행 조건                                                                                 |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **0. 실기기 시제품 (게이트)**           | `ieum-scan` 최소 Kotlin/Swift 플러그인 + ML Kit 2종 의존 + 지표 전송 시점 실측 + `aapt2` 권한/16 KB 확인                                                              | 1공간 × 0.5~1일                       | **Android 실기기**(GMS 포함, 2판 시험 앱 설치) 및 네트워크 확인, **macOS/Xcode + iPhone 실기기** |
| **1. 네이티브·Rust·다리**               | Kotlin(`IeumScanPlugin.kt`) + Swift(`IeumScanPlugin.swift`) + Rust(`commands/scan.rs`, 임시 폴더 정리·저장/공유) + `@genoffice/mobile-bridge/scan` + 호스트 스텁 시험 | 1공간 × 1.5일                         | iOS 실기기 테스트(시뮬레이터는 카메라·`VNDocumentCameraViewController` 미지원)                   |
| **2. PDF·OCR 굽기 워커 & PC 대조 시험** | `ocr-bake.ts` + `editors/pdf/engine` 연결, `.txt`/`.md`/다쪽 JPEG+ZIP 출력, PC 대조 시험                                                                              | 1공간 × 1일                           | `editors/pdf/engine/core.ts` 10줄 추가(V7과 순서 확인)                                           |
| **3. 화면·22개 언어·문서**              | `tools/scan/` 화면(안내·검토·진행·결과·미지원), `i18n/scan/` 22개 언어, `tools/catalog.ts`·`HomeCreateSheet` 연결, `PRIVACY.md`·`README`·`NOTICE` 고지                | 1공간 × 1.5일                         | **V3 PDF 도구(PR #733) 병합 완료 대기**(`tools/catalog.ts` 공유)                                 |
| **4. 실기기 종합 확인·스토어 검수**     | Android(GMS 유/무, 저메모리, 오프라인) · iOS(권한 허용/거절, iOS 16+ 한글 OCR, 대량 스캔 메모리) 확인 + Play 데이터 보안 제출 검토                                    | 1공간 × 1일                           | 실기기 2종(Android·iOS) 확보, 스토어 담당 검토                                                   |

**총 예상**: 1개 작업 공간 기준 **약 5~6일**(코드 구현 4일 + 시제품·실기기 검증 1.5~2일). 가장 큰 병목은 **(1) Android 실기기 ML Kit 지표 전송 시점 실측**, **(2) iPhone 실기기 카메라/VisionKit 검증**, **(3) V3 PR #733과의 `tools/catalog.ts` 병합 순서**다.
