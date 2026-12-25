# 0227. 모바일 여러 문서 키워드 문장 찾기

- 날짜: 2026-12-06
- 상태: 확정 (주인 결정 Q1~Q7 반영)
- 관련 계획: `docs/plans/mobile-doc-search.md`
- 관련 결정: 0016, 0091, 0180, 0181, 0197, 0201, 0218, 0224

## 맥락

이음오피스 모바일 알파 피드백에서 PDF-XChange Viewer처럼 폴더 안의 여러 문서를 한꺼번에 뒤져 여러 키워드가 들어간 문장을 문서별로 모아 보고, 누르면 해당 문서의 그 자리로 바로 여는 기능이 요청됐다. 모바일은 제한된 메모리, Android SAF의 파일별 IPC 왕복 비용, iOS 보안 범위 북마크 및 iCloud 미다운로드 파일, 14종 문서 형식(HWP·HWPX 포함), 그리고 AI 가리기 경계(결정 0016·0201)와 OS 백업 제외(결정 0197)를 모두 지켜야 한다.

## 결정

1. **진입점(Q1)**: 하단 4개 탭 구조는 유지하고, 홈 상단 앱 바 돋보기 버튼(전체 연결 폴더 + 기기 문서 범위)과 폴더 탐색 화면·기기 문서 화면 경로 줄의 돋보기 버튼(현재 폴더/하위 폴더 범위)으로 진입한다.
2. **온디맨드 기기 안 색인(Q2)**: 백그라운드 전체 크롤링 대신 사용자가 검색을 실행한 문서만 `<app_data>/search-index/`에 DEFLATE 압축 JSON 형태로 저장한다.
   - Android 백업 제외(`fullBackupContent`/`dataExtractionRules`)와 iOS `NSURLIsExcludedFromBackupKey = true`를 모두 적용한다.
   - 암호화·배포용 문서는 색인에 절대 저장하지 않는다.
   - 폴더 연결을 해제(`mobile_home_unlink_folder`)하면 해당 폴더의 색인을 즉시 삭제한다.
   - 30일 미사용 만료와 128 MiB LRU 정리를 수행하고, `설정 → 저장 공간`에서 색인 크기 확인 및 수동 비우기를 제공한다.
3. **지원 형식(Q3)**: 모바일에서 열 수 있는 14종(`.hwp`, `.hwpx`, `.md`, `.txt`, `.pdf`, `.html`, `.xlsx`, `.xlsm`, `.xls`, `.csv`, `.epub`, `.pptx`, `.docx`, `.xmind`) 전체를 대상으로 한다. 모바일이 열지 못하는 `.doc`, `.ppt`, `.odt`는 제외한다.
4. **로컬 검색과 AI 격리(Q4)**: 사용자가 직접 자기 기기 문서를 찾는 기능은 원문 그대로 검색하되, 검색 색인(`aiReadable: false`)과 검색 명령은 AI 릴레이·도구·컨텍스트에서 완전히 격리한다. 다른 파일 읽기에서의 AI 가리기(결정 0016·0201)는 기존 경로를 그대로 지킨다.
5. **문장 분리·검색 규칙(Q5)**: 기본은 여러 키워드 **OR + 부분 일치**(한국어 조사 자동 대응)이며, **모두 포함(AND)**, **`-제외어`**, **띄어쓰기 무시 토글**(기본 꺼짐), **단어 전체 일치**, **대소문자 구분**을 제공한다. 유니코드 **NFKC + NFD(macOS 자모 분해) 정규화**를 기본 적용하며, 자주 쓰는 키워드 묶음(프리셋) 저장을 지원한다. 소수점·날짜·법령 조항(`제3조.`/`1.`)·약어(`Dr.`/`Inc.`)·URL에서 문장을 잘못 끊지 않고, 긴 문단은 220자 안팎 윈도로 잘라 강조한다.
6. **순수 Rust 코어와 모바일 우선 UI(Q6)**: 글 뽑기·문장 나누기·매칭·색인은 순수 Rust(`apps/mobile/src-tauri/src/search/`)로 구현해 데스크톱 공유가 가능하게 설계하되, UI는 모바일에 먼저 올린다.
   - HWP 5는 `rhwp` WASM(28 MB)을 매 파일 부팅하지 않고, 기존 `cfb` + `flate2`(rust_backend 유지) + `hwp5-wasm` 상수로 `/BodyText/Section*`만 스트리밍 파싱하고 `/BinData/*`를 건너뛴다.
   - OOXML(DOCX·XLSX·XLSM·PPTX)·HWPX·EPUB·XMIND·BIFF8(`.xls`)·CSV·HTML·TXT(UTF-8/UTF-16/CP949)도 고정 파일 크기·추출 길이·매치 수 상한 없이 스트리밍·페이지네이션으로 처리한다.
   - PDF는 iOS에서 네이티브 `PDFKit`(`extractPdfPages`)을 사용하고, Android에서는 직렬화된 WebView PDFium 워커(`@embedpdf/pdfium` + `@genoffice/pdf-ops`)와 대용량(≥32 MiB)/OOM 시 `PDF.js` 256 KB 범위 스트리밍 폴백을 사용한다.
7. **스캔 PDF 처리(Q7)**: 텍스트 층이 없는 스캔 PDF는 자동 OCR을 돌리지 않고 건너뛴 문서 시트(`textlessPdf`)에 모아 `[열기]`로 바로 이동할 수 있게 한다.
8. **네이티브 폴더 순회**: Android는 SAF `walkFolderTree`로 단일 브리지 호출에서 반복 BFS 순회(깊이 64·순환 방지·숨김 폴더 건너뜀)하고, iOS는 단일 보안 범위로 `FileManager.enumerator`를 돌며 iCloud 미다운로드 파일(`ubiquitousItemDownloadingStatus == .notDownloaded`)은 내려받지 않고 `cloudOnly`로 건너뛴다.

## 버린 대안

- **SQLite / FTS5 색인**: 네이티브 C 라이브러리 의존성과 APK 크기 증가가 크고, 한국어 조사 부분 일치·띄어쓰기 무시 검색에는 결국 원문 블록 재스캔이 필요하므로 기존 `flate2`(rust_backend) + `serde_json` 기반 압축 블록 캐시가 훨씬 가볍고 정확하다.
- **검색 시 매 HWP 파일마다 `rhwp` WASM 부팅**: 파일당 메모리·초기화 비용이 커 수백 개 문서 검색에서 OOM 위험이 높다.
- **스캔 PDF 자동 OCR**: Android ML Kit 초기화로 Google 진단 메트릭 전송이 발생하고 배터리·발열이 커지므로 금지했다.
- **고정 크기/결과 상한으로 잘라내기**: 대용량 문서 누락을 막기 위해 스트리밍 추출, 256 KB 청크, PDF 범위 스트리밍, 50건 인라인 + 페이지네이션(`get_page`)을 선택했다.

## 결과

- 신규 Rust 의존성은 `encoding_rs = "0.8"`과 `unicode-normalization = "0.1"` 두 개뿐이며(모두 MIT/Apache-2.0, C 의존성 없음), `flate2`의 `rust_backend`와 기존 HWP/HWPX 압축 일치 테스트가 그대로 유지된다.
- 10개 모바일 편집기(PDF·HWP/HWPX·DOCX·XLSX/XLSM/XLS/CSV·PPTX·MD/TXT·HTML·EPUB·XMIND) 모두 `initialLocation`을 통해 검색 문장의 위치로 바로 이동하고, 뒤로 가면 직전 검색 결과 화면과 스크롤 위치로 돌아온다.
