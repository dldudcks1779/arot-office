# 모바일 다중 문서 키워드 문장 검색 설계

상태: **확정 (2026-12-06, 주인 결정 반영)** · 2026-12-06  
근거 제안: 안드로이드 알파 의견 시트 8행 (2026-11-29, Galaxy S21 Ultra, 업무용)

> **주인 결정 (12-06): Q1~Q7 모두 권장안대로 확정.**
>
> - **Q1 진입점**: 홈 상단 앱 바 돋보기 + 폴더/기기문서 상단 돋보기 (하단 4탭 유지).
> - **Q2 로컬 색인**: 검색한 폴더만 `<app_data>/search-index/`(OS 백업 제외)에 온디맨드 압축 저장, 폴더 해제 시 자동 삭제·30일/용량 LRU 정리·`설정 → 저장 공간`에서 수동 삭제.
> - **Q3 형식 범위**: 모바일이 여는 14개 형식 전체 지원, 비편집 형식(`.doc`/`.ppt`/`.odt`)은 1차 제외.
> - **Q4 가리기 관계**: 온디바이스 사용자 직접 검색은 가린 글도 찾되 색인에 AI 격리 경계(`ai_readable = false`)를 둔다.
> - **Q5 매칭 규칙**: 기본 OR + 부분 일치(한글 조사 자동 대응) + 띄어쓰기 무시 기본 끔(토글) + 키워드 묶음 저장 지원.
> - **Q6 출시 순서**: 순수 Rust 추출·검색 코어를 공용 구조로 짜고 모바일 먼저 구현.
> - **Q7 스캔 PDF**: 건너뛴 문서 시트 + `[열기]`로 안내, 자동 OCR 미실행.

> "지정된 폴더 안에 2개 이상의 문서가 있을 때 특정 키워드가 들어간 문장을 검색하는 기능. PDF-XChange Viewer를 좋아하는 이유가 이 기능 때문입니다. 프로젝트 때 고객사에게서 몇십~몇백 개 문서를 받는데, 수많은 문서에서 특정 키워드(확인, 승인, 무조건, 필수, 협의, 문의 등)가 든 문장을 '우선' 검토해야 할 때가 많습니다."

이 문서는 **1단계(설계와 화면 시안)** 결과물이다. 주인이 마지막 절의 질문에 답한 뒤 2단계 구현을 진행한다. 기존 문서 엔진(`packages/*-engine`, `rhwp` 패치)의 동작과 저장 결과는 건드리지 않는다.

---

## 1. 찾을 범위를 고르는 방법

모바일 운영체제는 앱이 임의 경로를 자유롭게 훑는 것을 막는다. 현재 앱(`tauri-plugin-ieum-mobile`, `HomeService`)에 이미 들어 있는 세 가지 접근 경로를 그대로 바탕으로 삼고, **하위 폴더를 한 번에 순회하는 네이티브 호출만** 덧붙인다.

### 1.1 사용자가 고를 수 있는 검색 범위 4가지

1. **연결된 폴더 (Android SAF 트리 / iOS 보안 범위 책갈피)**
   - **지금 보고 있는 폴더에서 바로 찾기**: `FolderBrowser`(`apps/mobile/src/renderer/home/folders/FolderBrowser.tsx`) 상단 경로 막대의 돋보기를 누르면 현재 폴더(하위 경로 `subPath` 포함)가 범위로 미리 채워진 검색 화면이 열린다.
   - **연결된 폴더 목록에서 고르기**: 검색 화면의 범위 시트에서 `folders.json`에 등록된 폴더 중 하나를 고른다.
   - **새 폴더 골라 찾기**: 아직 연결하지 않은 폴더를 시스템 폴더 선택 창(Android `ACTION_OPEN_DOCUMENT_TREE`, iOS `UIDocumentPickerViewController` 폴더 모드)으로 고른다. 결과를 눌러 문서를 열려면 권한이 살아 있어야 하므로, 고른 폴더는 기존 `link_folder` 흐름으로 연결 폴더에 등록한다(필요 시 "검색 끝나면 연결 해제" 옵션은 추후 검토).
   - **하위 폴더 포함 스위치**: 기본 **켬** (`includeSubfolders: true`). 프로젝트 폴더 안에 `01_기본문서/`, `02_산출물/`처럼 하위 폴더가 나뉘어 있는 경우가 흔하다.
2. **이 기기의 문서 (Android 11+ `MANAGE_EXTERNAL_STORAGE` 선택 권한, 결정 0218)**
   - 권한이 허용된 Android 11+ 기기에서는 두 가지 단위를 제공한다.
     - **이 기기의 문서 전체**: `MediaStore.Files`에서 앱이 여는 형식의 모든 문서 검색.
     - **기기 문서 안 특정 폴더**: `DeviceDoc.location`(`RELATIVE_PATH`, 예: `Download/고객사A`, `Documents/제안서`) 접두사로 묶어 고른 폴더(하위 포함)만 검색. 별도 SAF 트리 권한을 다시 받지 않아도 된다.
   - 권한이 꺼져 있거나 Android 10 이하·iOS에서는 이 항목을 숨기거나 기존과 같은 선택 권한 안내만 보인다.
3. **최근 문서 / 즐겨찾기(그룹)**
   - `recent.json`(`apps/mobile/src-tauri/src/storage/recent.rs`)과 `favorites.json`(`apps/mobile/src-tauri/src/storage/home/stores.rs`)에 등록된 문서를 한꺼번에 검색한다.
   - 권한이 만료된 항목(`ephemeral`·취소된 URI)은 조용히 버리지 않고 "건너뛴 문서" 목록에 `권한 만료`로 집계한다.

### 1.2 지금 앱에 있는 것 vs 새로 필요한 네이티브 코드

| 구분                             | Android (`IeumFilePlugin.kt`, `DeviceDocs.kt`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | iOS (`IeumFilePlugin.swift`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Rust / 브리지 (`fs.rs`, `storage/home/`)                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **이미 있는 것 (그대로 재사용)** | · `pickFolder` (`ACTION_OPEN_DOCUMENT_TREE`, 영속 읽기/쓰기 권한, `IeumFilePlugin.kt:833-879`)<br>· `releaseFolder`, `checkFolderGrant`<br>· `listFolder` (1단계 자식 조회, `916-955`)<br>· `copyUriToFile` (크기 제한 없는 스트리밍 복사, `1277-1314`)<br>· `openPersistentUri` (단일·트리·MediaStore URI 열기, `699-756`)<br>· `deviceDocsAccess`, `requestDeviceDocsAccess`, `listDeviceDocs` (`DeviceDocs.kt:54-99`, `RELATIVE_PATH` 포함)                                                                                                                                                         | · `pickFolder` (`UIDocumentPickerViewController(forOpeningContentTypes: [.folder])`, 보안 범위 책갈피, `IeumFilePlugin.swift:874-912`)<br>· `resolveBookmark` (만료 책갈피 자동 갱신, `1396-1439`)<br>· `ieum-tree:<bookmark>#<rel>` 토큰 규칙 (`1284-1287`)<br>· `listFolder` (1단계 조회, `947-1013`)<br>· `copyUriToFile` (`NSFileCoordinator` 기반, `537-588`)                                                                                                                                                                                                                                                                                                                                                                                                      | · `NativeFileBridge` 트레잇 (`fs.rs:268-426`) 및 `HostFileBridge` 테스트 구현<br>· `HomeService` 폴더/기기문서/최근/즐겨찾기 저장소 및 불투명 ID 매핑 (`storage/home/mod.rs`)<br>· `MobileDocFormat::from_known_name` (`storage/session.rs:27-60`)                                                                                                                                                     |
| **새로 필요한 것**               | · **`walkFolderTree(uri, subPath, exts, recursive)`**: 현재 `listFolder`는 1단계만 조회하고 매 호출마다 루트부터 `subPath`를 다시 밟아 O(깊이) SAF 질의가 발생한다. `DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, docId)`를 큐(BFS)로 한 번에 순회하며 숨김(`.`)·깊이 폭주·순환 방어, 지원 확장자 필터, `(uri, name, relativePath, sizeBytes, modifiedMs)` 반환.<br>· **(선택) `readUriRange(uri, offset, len)`**: 대용량 PDF를 `PDF.js` 범위 읽기로 스트리밍할 때 파일 전체를 캐시에 복사하지 않고 필요한 바이트만 읽기 위함(`copyUriToFile` 이후 로컬 파일 `seek+read`로도 대체 가능). | · **`walkFolderTree(uri, subPath, exts, recursive)`**: 단일 `startAccessingSecurityScopedResource()` 범위 안에서 `FileManager.default.enumerator(at:includingPropertiesForKeys:options:[.skipsHiddenFiles, .skipsPackageDescendants])`로 순회.<br>· **iCloud 미다운로드 판정 (필수)**: `URLResourceKey.ubiquitousItemDownloadingStatusKey`가 `.notDownloaded`인 파일은 **열지 않고 건너뜀(`cloudOnly`)** 처리한다. 무작정 읽으면 셀룰러 데이터로 수백 MB가 자동 다운로드되며 검색이 멈춘다(PC `apps/shell/src/main/projects/cloud-files.ts`와 같은 원칙).<br>· **`extractPdfTextByPage(srcPath)` (권장)**: 이미 링크된 `PDFKit`(`IeumFilePlugin.swift:3`)으로 페이지마다 `autoreleasepool` 안에서 `page.string`을 뽑아 WebView 메모리(1.5~2GB 한도)를 전혀 쓰지 않는다. | · `NativeFileBridge::walk_folder_tree` (+ `HostFileBridge` 구현)<br>· `NativeFileBridge::extract_pdf_pages` (iOS 전용 기본값 `Unsupported`, Android/호스트는 워커 경로 사용)<br>· `NativeWalkedFile` 구조체 (`uri`, `name`, `relative_path`, `size_bytes`, `modified_ms`, `cloud_only`)<br>· `src-tauri/src/search/` 모듈 및 `commands/search.rs` (`mobile_doc_search_*` 명령, 취소 토큰, 이벤트 방출) |

---

## 2. 형식별 글 뽑기 전략

### 2.1 지금 모바일 코드에 이미 있는 뽑기·찾기 자산 감사

| 기존 파일                                                                                                                                                                   | 하는 일                                                                                                                                                                                                                   | 다중 문서 폴더 검색 재사용성                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/file-parse/native/parse-sidecar/src/extract/*.rs`                                                                                                                 | 순수 Rust (`lib.rs` 노출). `docx`, `xlsx`, `xlsm`, `pptx`, `odt`, `epub`, `xmind`, `doc`, `ppt`, `csv`, `tsv`, `xml`, `log`, `py` 추출 + ZIP 폭탄 관문 + `encoding_rs` 한글(EUC-KR/CP949) 인코딩 판정 (`text.rs:149-196`) | **최상 (배치 추출 핵심)**. 외부 C 의존이 없고 `apps/mobile/src-tauri/Cargo.toml`의 `cfb`·`flate2(rust_backend)`·`quick-xml`과도 호환된다. 단, 현재는 평문 1덩어리만 반환하므로 위치 정보(쪽/시트·셀/슬라이드/장/문단)를 함께 내는 구조화 추출 함수를 덧붙여 공유한다. |
| `packages/hwp5-wasm/src/lib.rs`                                                                                                                                             | 이미 `apps/mobile/src-tauri/Cargo.toml:25`에 `rlib`로 링크됨. HWP 5 OLE2 헤더 판정(`inspect_hwp5_inner`), 스트림 해제(`read_stream_inner`), 레코드 분해(`parse_records_inner`)                                            | **최상 (HWP 5 순수 Rust 추출 기반)**. `HWPTAG_PARA_TEXT`(태그 67)의 UTF-16LE 본문만 훑으면 `rhwp` WASM(12MB, 인스턴스당 40~80MB 힙)을 띄우지 않고 수백 개 `.hwp`를 초당 수십 개씩 뽑을 수 있다.                                                                       |
| `packages/pdf-ops/src/mirror-text.ts` + `apps/mobile/src/renderer/tools/engine/assets.ts`                                                                                   | 모바일에 이미 번들된 `pdfium.wasm`(약 4.6MB)으로 쪽별 `{ page, chars, text, hasTextLayer }` 추출(`readPdfTextWith`), 한글 자간 줄바꿈 보정(`joinSameLineBreaks`) 포함                                                     | **최상 (Android PDF 배치 추출)**. 새 바이너리·라이선스 증가 0바이트. 결정 0160 실측상 `pdfjs-dist` 대비 4배 이상 빠르고 한국어 비임베드 CMap(`UniKS-UTF16-H`)을 정확히 읽는다.                                                                                        |
| `apps/mobile/src/renderer/editors/markdownFind.ts`                                                                                                                          | 원문/렌더 DOM 텍스트 매칭 및 CSS Custom Highlight (`findInSource`, `findInRenderedText`, `paintFindHighlights`)                                                                                                           | **편집기 이동·강조에 직접 재사용** (이미 `docx/read/Workspace.tsx`도 공유 중). 배치 스캔 자체는 Rust 스트리밍이 담당.                                                                                                                                                 |
| `apps/mobile/src/renderer/editors/pdf/view/PdfSearchBar.tsx` + `apps/pdf/src/renderer/search.ts`                                                                            | 열린 PDF의 쪽별 텍스트 인덱스 + 좌표 사각형(`SearchMatch.rects`) 강조                                                                                                                                                     | **편집기 이동·강조에 직접 재사용**.                                                                                                                                                                                                                                   |
| `apps/mobile/src/renderer/editors/sheets/toolbar/find.ts`                                                                                                                   | 열린 통합 문서 검색 및 `revealHit(runtime, lazyWorkbookRef, hit)` 셀 이동                                                                                                                                                 | **`revealHit`을 편집기 이동에 직접 재사용**. 배치 스캔은 Rust `xlsx.rs` / `calamine`이 담당.                                                                                                                                                                          |
| `apps/mobile/src/renderer/editors/docx/docxAiText.ts`, `readers/pptx/pptxAiText.ts`·`pptxSearch.ts`, `readers/epub/epubAiText.ts`·`search.ts`, `mindmap/mindmapAiReader.ts` | 이미 편집기에 올라온 파싱 모델(WebView 메모리)에서 텍스트 추출                                                                                                                                                            | **배치 스캔에는 부적합**. 문서마다 JS 엔진(`docx-engine`, `pptx-engine`, `epub-engine`, `mind-elixir`)을 부팅하면 수백 개 폴더에서 OOM·지연이 크다. 대신 각 편집기의 **문서 열기 후 위치 이동**에만 기존 `search.ts`/`goTo`를 활용한다.                               |

### 2.2 형식별 추출 경로와 위치 좌표 설계

모바일에 등록된 14개 형식(`MobileDocFormat`, `apps/mobile/src-tauri/src/storage/session.rs:7-22`)을 기준으로 한다.

| 형식                                                         | 추출 엔진                                                                                                                                                                                                                                                                                           | 메모리·스트리밍 방식                                                                                                                                          | 함께 기록하는 위치 좌표                                                                               | 암호·특수 문서 처리                                                                                                                                                                                                                       |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PDF (`.pdf`)**                                             | · **Android**: 번들 PDFium WASM 워커 (`readPdfTextWith`, `packages/pdf-ops/src/mirror-text.ts`) + 대용량(기기 여유 메모리 기준 임계치 초과) 시 `PDF.js` `PDFDataRangeTransport` 자동 전환<br>· **iOS**: 네이티브 `PDFKit` (`PDFDocument(url:)`, 쪽마다 `autoreleasepool`), 실패 시 PDFium 워커 폴백 | · Rust → WebView 전달은 base64 금지, Tauri **원시 바이너리 `ipc::Response`** 또는 캐시 파일 범위 읽기<br>· 한 번에 PDF 1개만 열어 쪽 단위로 추출 후 즉시 해제 | `{ kind: 'pdf', page: 1..N }`                                                                         | · `FPDF_ERR_PASSWORD` / `doc.isLocked` → 건너뜀(`encrypted`)<br>· `chars == 0` 쪽만 있으면 → 건너뜀(`scannedPdf`)                                                                                                                         |
| **한글 (`.hwp`)**                                            | **순수 Rust** (`hwp5-wasm` `inspect_hwp5_inner` + `read_stream_inner` + `parse_records_inner` 위의 `HWPTAG_PARA_TEXT` 디코더)                                                                                                                                                                       | `cfb::CompoundFile<File>`로 `/FileHeader`와 `/BodyText/Section*`만 읽고 `/BinData/*`(그림)는 읽지 않음                                                        | `{ kind: 'hwp', section, para, inTable }`                                                             | · `encrypted == true` → 건너뜀(`encrypted`)<br>· `distribution == true`(배포용 `ViewText`) → 1차는 건너뜀(`distribution`) 또는 배포용 SHA-1/AES 복호화 추후 지원<br>· HWP 3 (`HWP Document File` 평문 서명) → 건너뜀(`legacyFormat`) 안내 |
| **한글 (`.hwpx`)**                                           | **순수 Rust** (`zip` + `quick-xml` 스트리밍: `Contents/content.hpf` 순서대로 `Contents/section*.xml`의 `<hp:p>`·`<hp:t>` 읽기)                                                                                                                                                                      | ZIP 중앙 디렉터리로 `Contents/section*.xml`만 스트리밍 해제, `BinData/*` 건너뜀                                                                               | `{ kind: 'hwp', section, para, inTable }`                                                             | · `META-INF/manifest.xml`에 `encryption-data` 있으면 → 건너뜀(`encrypted`)<br>· `distribute="1"` → 배포용 안내(읽기 가능하면 읽되 편집 제한 표시)                                                                                         |
| **워드 (`.docx`)**                                           | **순수 Rust** (`parse-sidecar` `extract/docx.rs` 확장: 문단·표·각주·머리말·꼬리말 스트리밍)                                                                                                                                                                                                         | `word/media/*` 건너뛰고 XML 파트만 스트리밍                                                                                                                   | `{ kind: 'docx', blockIndex, snippetHint }`                                                           | OLE2 `EncryptedPackage` 감지 시 → 건너뜀(`encrypted`)                                                                                                                                                                                     |
| **엑셀 (`.xlsx`, `.xlsm`)**                                  | **순수 Rust** (`parse-sidecar` `extract/xlsx.rs` 확장: `sharedStrings.xml` + `sheet*.xml` 스트리밍)                                                                                                                                                                                                 | 셀 단위 스트리밍(`quick-xml::Reader`, DOM 미생성)                                                                                                             | `{ kind: 'sheet', sheetIndex, sheetName, row, col, cellRef }` (예: `보안점검 · D14`)                  | OLE2 `EncryptedPackage` → 건너뜀(`encrypted`)                                                                                                                                                                                             |
| **옛 엑셀 (`.xls`)**                                         | **순수 Rust** (이미 모바일 Rust에 정적 링크된 `sheets/engine-lib`의 `calamine` 경로 재사용, `apps/mobile/src-tauri/src/sheets/engine-lib/`)                                                                                                                                                         | 시트·행 순차 순회                                                                                                                                             | `{ kind: 'sheet', sheetIndex, sheetName, row, col, cellRef }`                                         | 암호(`FILEPASS`) 감지 시 → 건너뜀(`encrypted`)                                                                                                                                                                                            |
| **파워포인트 (`.pptx`)**                                     | **순수 Rust** (`parse-sidecar` `extract/pptx.rs` 확장: `presentation.xml` 순서 슬라이드 본문 + 발표자 노트 + 댓글)                                                                                                                                                                                  | `ppt/media/*` 건너뛰고 슬라이드 XML만 스트리밍                                                                                                                | `{ kind: 'pptx', slideIndex, inNotes }`                                                               | OLE2 `EncryptedPackage` → 건너뜀(`encrypted`)                                                                                                                                                                                             |
| **텍스트·마크다운·CSV (`.txt`, `.md`, `.markdown`, `.csv`)** | **순수 Rust** (`BufReader<File>` 256KB 청크 스트리밍 + `parse-sidecar` `extract/text.rs`의 `decode_csv_bytes` 인코딩 휴리스틱을 `.txt`/`.md`에도 확대 적용: UTF-8 BOM → UTF-16 BOM/무BOM → strict UTF-8 → EUC-KR/CP949 한국어 휴리스틱 → GB18030/Shift-JIS/Win-1252)                                | 256KB 청크 + 문장 경계 이월 버퍼(수백 MB 로그도 <2MB RAM)                                                                                                     | · MD/TXT: `{ kind: 'text', line, charOffset }`<br>· CSV: `{ kind: 'sheet', sheetIndex: 0, row, col }` | UTF-32 BOM → 건너뜀(`unsupportedEncoding`)                                                                                                                                                                                                |
| **HTML (`.html`, `.htm`)**                                   | **순수 Rust** (스트리밍 태그 제거 + `<script>`/`<style>` 건너뛰기 + HTML 엔티티 디코드 + 블록 경계마다 줄바꿈)                                                                                                                                                                                      | 256KB 청크 스트리밍                                                                                                                                           | `{ kind: 'html', textHint, occurrence }`                                                              | 비UTF-8 인코딩도 `text.rs` 휴리스틱 적용                                                                                                                                                                                                  |
| **전자책 (`.epub`)**                                         | **순수 Rust** (`parse-sidecar` `extract/epub.rs`: spine 순서 XHTML 스트리밍)                                                                                                                                                                                                                        | 그림·글꼴 파트 건너뛰고 XHTML만 해제                                                                                                                          | `{ kind: 'epub', spineIndex, textHint }`                                                              | DRM(`encryption.xml`) → 건너뜀(`encrypted`)                                                                                                                                                                                               |
| **마인드맵 (`.xmind`)**                                      | **순수 Rust** (`parse-sidecar` `extract/xmind.rs` 확장: `content.json` 시트·토픽 제목·메모·라벨)                                                                                                                                                                                                    | `resources/*` 건너뛰고 `content.json`만 읽기                                                                                                                  | `{ kind: 'xmind', sheetIndex, topicId }`                                                              | 암호/구형식 → 건너뜀(`encrypted`/`unsupported`)                                                                                                                                                                                           |
| **모바일 비편집 형식 (`.doc`, `.ppt`, `.odt`)**              | `parse-sidecar`에 이미 순수 Rust 추출기가 있으나 모바일 편집기가 열지 못함(`mobile-scope.md`)                                                                                                                                                                                                       | —                                                                                                                                                             | **1차 제외 권장** (Q3에서 "문장 보기 전용" 포함 여부 선택)                                            | —                                                                                                                                                                                                                                         |

> **참고 (`.txt` 인코딩 보강)**: PC `parse-sidecar/src/extract/text.rs:32-54`의 `decode_text_bytes`는 UTF-8이 아니면 바로 `WINDOWS_1252`로 풀어, 한국 Windows에서 만든 CP949/EUC-KR `.txt`가 깨질 수 있다. 반면 같은 파일 `149-196`의 `decode_csv_bytes`에는 이미 700자 빈도 기반 `looks_korean` + `EUC_KR` 판정이 있다. 모바일 문서 검색에서는 `.txt`/`.md`/`.html`에도 이 `EUC_KR`/레거시 인코딩 휴리스틱을 적용한다.

### 2.3 스캔 PDF(글자가 없는 PDF) 감지와 안내

- **감지 기준**:
  - **완전 스캔 PDF**: `pageCount > 0`이고 모든 쪽의 `hasTextLayer == false` (또는 공백 제외 추출 글자 수 합계 `0`).
  - **부분 스캔 PDF**: 일부 쪽에는 텍스트가 있고 일부 쪽은 이미지 전용인 경우(예: 계약서 본문은 텍스트, 끝쪽 사업자등록증·날인 페이지는 스캔). 텍스트가 있는 쪽은 정상 검색하되, 결과 문서 메타에 `"이미지 전용 N쪽 제외"` 표시를 남긴다.
- **알리는 방법**:
  - 결과 상단 요약 줄에 **`스캔 PDF 등 N개 건너뜀 ›`** 단추를 둔다(시안 2·3 참고).
  - 누르면 하단 `Sheet`가 열리며 사유별 묶음(`글자가 없는 스캔 PDF`, `암호로 보호된 문서`, `클라우드에 있는 문서`, `읽지 못한 문서`)으로 파일 이름·폴더·쪽 수와 `[열기]` 동작을 보여 준다.
- **자동 OCR을 하지 않는 이유**:
  - 수백 쪽 PDF에 자동 OCR을 돌리면 수십 분이 걸리고 배터리가 급감한다.
  - 무엇보다 Android의 기기 안 OCR(Google ML Kit)은 초기화 즉시 SDK 진단·사용 지표를 Google로 전송하므로(`PRIVACY.md:618-623`, 결정 0194), 사용자가 명시적으로 스캔/OCR을 누르지 않은 폴더 검색에서는 절대 초기화하지 않는다.

---

## 3. 여러 단어 동시 찾기·문장 단위 결과·한글 처리

### 3.1 다중 키워드 입력과 매칭 규칙

- **입력 방식**: 쉼표(`,`), 줄바꿈, 또는 Enter로 키워드를 나누어 칩으로 추가한다. 예: `확인, 승인, 무조건, 필수, 협의, 문의`를 한 번에 붙여 넣으면 즉시 6개 칩으로 쪼개진다.
- **일치 조건**:
  - **기본값 — 하나라도 포함 (OR)**: 제안자의 핵심 용도("여러 주의 키워드 중 하나라도 들어간 문장을 빠짐없이 뽑아 우선 검토")에 맞춘다.
  - **전환 칩 — 모두 포함 (AND)**: 같은 문장 안에 입력한 키워드가 모두 들어 있는 경우만 추린다(예: `승인` + `기한`).
  - **제외 키워드 (`-단어`)**: `-미확인`, `-예시`처럼 앞에 `-`를 붙인 칩은 해당 단어가 든 문장을 결과에서 뺀다(PC `tokenize.ts:113` 문법과 통일).
- **자주 쓰는 키워드 묶음 (프리셋)**: 업무 사용자가 매 프로젝트마다 6~10개 키워드를 다시 치지 않도록 로컬(`prefs` 또는 `search-presets.json`)에 이름 붙인 묶음을 저장·불러오기 할 수 있다(예: "고객사 우선 검토", "계약·일정 주의사항").

### 3.2 문장 단위 분리 규칙

PDF·한글·워드·엑셀이 섞인 실무 문서에서 깨끗한 문장을 뽑으려면 단순 `.` 자르기로는 날짜(`2026.12.06`)와 조항 번호(`1. 계약기간`)가 죄다 쪼개진다.

1. **1차 블록 경계**: 줄바꿈(`\n`), 문단 끝, 표 셀/행 경계(`|`, 탭), 슬라이드 글상자 경계는 항상 문장 경계로 삼는다. (PDF의 줄 끝 단순 행바꿈은 `joinSameLineBreaks` 이후 문장 종결 부호가 없고 다음 줄이 이어질 때 공백으로 합쳐 문장이 반으로 잘리지 않게 한다.)
2. **2차 문장 종결 부호**: `.`, `?`, `!`, `。`, `？`, `！`, `…` 뒤에 공백·닫는 따옴표/괄호·줄 끝이 올 때 문장을 나눈다.
3. **오분리 방지 예외 (절대 자르지 않음)**:
   - 숫자 소수점·버전·금액: `\d+\.\d+` (`3.14`, `v2.1.0`)
   - 날짜 표기: `\d{4}\.\s*\d{1,2}\.\s*\d{1,2}\.?` (`2026.12.06`, `2026. 12. 6.`)
   - 번호 매김·조항 머리말: 줄 시작의 `\d{1,3}\.\s`, `[가-힣]\.\s`, `[A-Za-z]\.\s`, `제\d+\.\d+조`
   - 흔한 영문 약어: `Dr.`, `Mr.`, `Ms.`, `No.`, `Fig.`, `Ref.`, `etc.`, `e.g.`, `i.e.`, `vs.`, `Co.`, `Ltd.`, `Inc.`
   - URL / 이메일: `http(s)://...`, `user@domain.co.kr`
4. **긴 비종결 줄 처리**: 마침표 없이 400자가 넘는 표 행·법률 조항·CSV 줄은 매칭 자체는 전체 문자열로 수행하고, 화면 표시만 첫 일치 지점 기준 앞 60자 · 뒤 140자 창(`…` 말줄임)으로 줄여 보여 준다.
5. **한 문장 안 다중 키워드 중복 제거**: 한 문장에 `승인`과 `필수`가 함께 들어 있으면 문장을 두 번 나열하지 않고 **한 번만 표시**하되, 두 키워드를 모두 강조하고 결과 필터 집계(`필수`, `승인`)에는 각각 포함한다.

### 3.3 한글 조사·띄어쓰기·대소문자·유니코드 처리

| 항목                      | 기본 동작                        | 선택 옵션                       | 구현 근거                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------- | -------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **한글 조사·어미·파생어** | **부분 문자열 일치 (기본 켬)**   | "단어 단위 일치" 토글 (기본 끔) | 교착어인 한국어는 `확인`으로 검색해도 `확인합니다·확인이·확인서·재확인`을 모두 찾아야 업무 검토 누락이 없다. 형태소 분석기(사전 수십 MB) 없이도 부분 일치로 조사를 100% 포괄한다. "단어 단위 일치"를 켤 때는 영문·숫자는 유니코드 단어 경계(`\b`)를 쓰고, 한글은 앞 경계만 비한글로 제한하고 뒤에는 조사(`은/는/이/가/을/를/에/에서/으로/로/와/과/의/도/만/까지/부터/에게/보다/처럼/마다/이나/나/서/며`)를 허용한다. |
| **띄어쓰기**              | **원문 띄어쓰기 존중 (기본 끔)** | "띄어쓰기 무시" 토글 (기본 끔)  | 실무 문서의 `사전 승인` vs `사전승인` 변형을 잡기 위해 옵션을 둔다. 켤 때는 블록 텍스트에서 공백을 제거한 사본과 `compactIdx -> origIdx` 오프셋 표를 함께 만들어, 일치 구간을 원문 문장의 정확한 글자 위치로 역매핑해 강조한다.                                                                                                                                                                                      |
| **대소문자**              | **구분 안 함 (기본 켬)**         | "대소문자 구분" 토글 (기본 끔)  | PC `foldText`(`tokenize.ts:50`)와 모바일 `markdownFind.ts:7` 기본값과 동일.                                                                                                                                                                                                                                                                                                                                          |
| **유니코드 정규화**       | **NFKC 항상 적용**               | —                               | 전각 문자(`ＡＢＣ`, `１２３`)를 반각으로 접고, 특히 **macOS/iOS에서 온 NFD 분해 한글(`ㅎㅏㄴㄱㅡㄹ`)을 NFC 완성형(`한글`)으로 조합**해 iOS/Mac 공유 문서에서 한글 검색이 실패하는 고질적 버그를 원천 차단한다.                                                                                                                                                                                                       |

---

## 4. 성능·색인·백그라운드·휴대폰 메모리 설계

### 4.1 규모별 예상 소요 시간 (기준: 문서 300개 · 400 MB — PDF 120개 + HWP/HWPX 80개 + DOCX/XLSX/PPTX/TXT 100개)

| 단계                                        | 매번 읽기 (색인 없음)     | 온디맨드 로컬 색인 (권장안) | 비고                                                                                  |
| ------------------------------------------- | ------------------------- | --------------------------- | ------------------------------------------------------------------------------------- |
| **폴더 트리 나열 (`walkFolderTree`)**       | 0.4 ~ 1.2초               | 0.4 ~ 1.2초                 | SAF는 파일 수 비례; `MediaStore`는 <0.1초                                             |
| **처음 찾기 — 첫 결과 표시**                | **< 0.5초** (스트리밍)    | **< 0.5초** (스트리밍)      | 문서 1개 끝날 때마다 즉시 화면에 표시                                                 |
| **처음 찾기 — 전체 완료**                   | 15 ~ 30초                 | 16 ~ 32초 (쓰기 +1초)       | Rust 비PDF 180개 ≈ 2~~5초 + PDF 120개 ≈ 10~~25초(Android PDFium) / 5~15초(iOS PDFKit) |
| **같은 폴더 2회차 찾기 (키워드 변경/추가)** | **15 ~ 30초 (매번 반복)** | **0.2 ~ 0.8초**             | `(sizeBytes, modifiedMs)` 비교 후 변경된 파일만 재추출                                |

실무에서는 한 번 찾고 끝내지 않고 키워드를 계속 바꿔 가며(`확인, 승인` → `위약금, 지체상금` → `보안, 외주`) 같은 고객사 폴더를 5~~10번 거듭 뒤진다. 매번 20~~30초를 기다리면 실사용성이 크게 떨어진다.

### 4.2 온디맨드 로컬 텍스트 캐시(색인) 설계

- **원칙**: 앱 시작 시나 백그라운드에서 저절로 전체 기기를 색인하지 않는다(배터리·발열·프라이버시 방지). **사용자가 직접 검색을 실행한 폴더/범위의 텍스트만** 추출하면서 동시에 로컬 캐시에 적재한다.
- **저장 위치**: `<app_data>/search-index/doc-search.sqlite` (SQLite WAL 모드, `rusqlite` bundled-sqlite3 또는 경량 로컬 파일 스토어 — 라이선스 Public Domain/MIT 확인 후 `npm run licenses` 통과).
  - 앱 캐시(`<cache>`)가 아닌 `<app_data>`에 두어 OS가 수시로 날리지 않게 하되, Android `allowBackup="false"`(결정 0197)와 iOS `NSURLIsExcludedFromBackupKey = true`로 **클라우드 백업에서 완전 제외**한다.
- **저장 구조**:
  - `docs(doc_key PRIMARY KEY, scope_id, name, rel_path, format, size_bytes, modified_ms, extractor_ver, status, page_count, scanned_pages, last_used_ms)`
  - `blocks(doc_key, seq, loc_json, text_z)` — 문단·쪽·시트·슬라이드 단위의 추출 텍스트를 **DEFLATE(`flate2` 이미 보유)로 압축**해 저장한다.
  - 선택적으로 FTS5 2-gram/1-gram 테이블(PC `file-index/tokenize.ts`와 같은 방식)을 함께 두면 수천 개 문서에서도 후보 문서 필터링이 50ms 미만으로 끝나고, 후보 문서의 `blocks`만 복원해 정확한 문장 분리·부분 일치·띄어쓰기 무시·위치 하이라이트를 수행한다.
- **용량과 자동/수동 지우기**:
  - 그림·글꼴을 빼고 순수 글자만 DEFLATE 압축하므로 원본 400 MB 폴더의 색인은 보통 **3~12 MB**(원본의 1~3%)다.
  - **자동 정리**:
    1. 연결 폴더를 해제(`unlink_folder`, `storage/home/mod.rs:776`)하면 해당 `scope_id` 색인을 즉시 삭제한다.
    2. 최근 30일간 검색하지 않은 폴더의 색인은 다음 검색 시작 시 정리하고, 전체 색인 용량이 기기 여유 공간의 2%(또는 사용자 설정 상한, 기본 100 MB)를 넘으면 가장 오래 안 쓴 폴더부터 LRU로 비운다.
  - **수동 정리**: `설정 → 저장 공간`(`StorageSection.tsx`)에 **"문서 검색 색인 · XX MB [지우기]"** 줄을 추가해 한 번에 비울 수 있게 한다.
- **암호·배포용·스캔 PDF**: 암호가 걸렸거나 복호화가 필요한 문서는 **본문을 절대 색인하지 않으며**, 상태(`encrypted`/`scannedPdf`)와 메타 `(sizeBytes, modifiedMs)`만 남겨 매번 다시 열려는 낭비만 막는다.

### 4.3 휴대폰 메모리 기준의 한도 없는 처리 ("고정 상한으로 자르지 않는다 — 같은 일을 싸게")

PC 색인의 `MAX_EXTRACT_BYTES = 64 MiB`나 `MAX_BODY_CHARS = 1_000_000`, 모바일 PPTX 찾기의 `PPTX_SEARCH_LIMIT = 500` 같은 **고정 상한으로 자르지 않는다.** 3~~4 GB RAM Android 기기와 1.5~~2 GB WebView 한도의 iPhone에서도 안전하게 끝까지 돌도록 파이프라인 비용 자체를 낮춘다.

1. **파일 스트리밍 & 1파일 작업 규칙**:
   - ZIP(`docx`/`hwpx`/`xlsx`/`pptx`/`epub`/`xmind`)과 OLE2(`hwp`/`xls`)는 캐시 임시 파일(`<cache>/ieum-tmp/search/work-<slot>`)에 **한 번에 1~2개만** 복사하고, 디스크 `File + Seek`로 **글자 파트(XML/`BodyText`)만** 읽는다. 300 MB짜리 사진 가득한 PPTX·HWP도 실사용 메모리는 **< 2 MB**다. 추출이 끝나면 `TempFileGuard`(RAII)가 임시 파일을 즉시 삭제한다.
   - 평문(`.txt`/`.md`/`.csv`/`.html`)은 256 KB 청크로 흘려 읽으며 문장 경계 단위로 매칭한다.
2. **동시성 제한**:
   - Rust 비PDF 워커: `min(2, available_parallelism / 2)` (보통 2스레드).
   - PDF 추출 워커: **동시 1개 직렬** (PDFium WASM 힙·iOS PDFKit 메모리 피크 방지).
3. **대용량 PDF의 적응형 처리 (고정 바이트 컷 없음)**:
   - iOS: `PDFDocument(url:)`는 파일 매핑 기반이라 크기와 무관하게 쪽마다 `autoreleasepool`로 해제하며 처리한다.
   - Android: 일반 PDF는 번들 `pdfium.wasm` 워커로 **원시 바이너리 `ipc::Response`**(base64 0회)를 넘겨 빠르게 처리한다. 기기 가용 메모리 대비 큰 PDF(예: `fileSize > min(32 MiB, availRam / 12)`)는 자동으로 `PDF.js`의 `PDFDataRangeTransport` 스트리밍 경로(64 KB 범위 요청)로 전환해 파일 전체를 WASM 메모리에 올리지 않는다.
   - 만약 비정상 PDF 1개에서 WASM `RangeError`/OOM이 나면 그 워커만 종료·재생성하고 해당 파일만 `읽기 실패(메모리 부족)`로 기록한 뒤 나머지 문서 검색을 계속한다.
4. **결과 전송·렌더링 가상화 (무한 결과 허용)**:
   - 일치 문장이 5,000건이 나와도 WebView에 5,000건을 한꺼번에 보내지 않는다.
   - 전체 결과는 Rust 검색 세션(또는 SQLite 임시 테이블)이 쥐고, WebView에는 문서별 요약 + **처음 3문장**만 스트리밍 전송한다(`mobile:doc-search-event`, 120ms 간격 배치 방출).
   - 사용자가 `[나머지 N개 문장 더 보기]`를 누르거나 스크롤할 때 페이지 단위로 요청(`mobile_doc_search_page`)하므로, WebView JS 힙은 결과 수와 무관하게 **20 MB 이하**로 유지된다.

### 4.4 백그라운드·취소·진행 표시

- **진행 표시**: `LinearProgress` + `"문서 찾는 중 · 142 / 318개 · 현재 파일명"` + 실시간 일치 건수 + `[중지]` 단추.
- **즉시 취소**: `[중지]`, 뒤로 가기(`useBackLayer`), 키워드 수정 시 `searchId`의 `AtomicBool`을 세워 Rust 워커와 PDF 워커를 즉시 중단한다. 그 시점까지 찾은 결과는 버리지 않고 `"중지됨 · 142 / 318개까지 확인"` 상태로 그대로 열람할 수 있다.
- **화면 꺼짐 방지**: 수백 개 폴더 스캔 중 OS가 화면을 끄고 프로세스를 잠재우지 않도록 검색이 도는 동안 기존 `useKeepScreenOn(client, searching)`(`apps/mobile/src/renderer/home/keepScreenOn.ts`)을 건다(T3 PDF 도구와 같은 방식).
- **앱 전환(백그라운드 진입)**: 이미 추출 완료된 파일은 색인에 커밋되므로, OS가 백그라운드에서 작업을 멈추더라도 앱에 돌아와 `[이어서 찾기]`를 누르면 앞부분을 다시 읽지 않고 남은 파일부터 이어 간다.

---

## 5. 결과 화면과 "그 자리로 가기" 설계

### 5.1 화면 구성과 `apps/mobile/DESIGN.md`(결정 0224) 준수

화면 시안 HTML 4장을 `F:\ieum-scratch\mobile-alpha-1206\t4-doc-search\design\`에 작성했다 (`index.html`에서 밝게/어둡게 전환 확인 가능).

- **`01-phone-search-setup.html`**: 검색 범위 선택, 다중 키워드 칩 입력, OR/AND 전환, 자주 쓰는 키워드 묶음, 범위·옵션 하단 시트.
- **`02-phone-results-and-progress.html`**: 검색 진행 중 스트리밍 결과 표시·[중지], 검색 완료 후 키워드 필터 칩·건너뛴 문서 안내·문서별 묶음 문장 목록.
- **`03-phone-skipped-and-jump.html`**: 건너뛴 문서(스캔 PDF·암호 문서) 하단 시트, 문장을 눌러 편집기 해당 자리(7쪽)로 열린 화면과 검색 결과 복귀 흐름.
- **`04-tablet-split-results.html`**: 태블릿(`≥840px`, `expanded`) 좌우 2단(왼쪽 문서 목록 360px + 오른쪽 선택 문서의 전체 문장 `--m-measure` 40rem 제한·앞뒤 문맥 보기).

**`DESIGN.md` 규칙 적용 확인**:

- **색**: 채움 주 단추(`[문장 찾기]`)는 `--m-primary`(`#232425`/`#E4E4E4`) 한 화면에 1개. 로고 인디고(`--m-accent`: `#4338CA`/`#A5B4FC`)는 고른 칩·선택 행(`--m-selected-bg` + 2px 고리), 글 단추, 진행 막대, 문장 안 키워드 강조에만 절제 사용. 그라데이션·유리 효과(`backdrop-filter`)·이모지·카드 왼쪽 강조 띠·카드 안 카드 일절 없음.
- **목록 모양**: 문서별 묶음은 "문서 묶음 제목(형식 아이콘·파일명·상대 폴더·일치 수) + 테두리 한 겹(`1px solid var(--border)`, `12px`) 안의 문장 줄들" 한 모양.
- **터치·여백·글자**: 모든 단추·행 `≥48px`(`--m-hit`), 좌우 여백 compact `16px` / medium+ `24px`, `ds/` 선 아이콘(`16/20/24px`, 굵기 `1.85`), Pretendard rem 글자 크기(200% 확대 대응 줄바꿈).
- **검색 결과 보존·빠른 복귀**: 문장을 눌러 편집기를 열어도 **검색 화면 상태(결과 목록·필터·스크롤 위치)를 메모리 스토어에 유지**하고, 편집기 상단 바 `[←]`를 누르면 홈이 아니라 **방금 보던 검색 결과 그 자리로** 돌아온다. 고객사 문서 20개를 차례로 열어 검토하는 작업에서 매번 다시 검색하는 불편을 없앤다.

### 5.2 휴대폰(`compact`, `<840px`) vs 태블릿(`expanded`/`large`, `≥840px`) 차이

| 요소                 | 휴대폰 (`<840px`)                                             | 태블릿·폴드·DeX (`≥840px`)                                                                                  |
| -------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **레이아웃**         | 단일 열 세로 흐름 (설정 → 결과 전체 화면)                     | 상단 통합 검색·범위 막대 + **좌우 2단(Master 360px / Detail flex 1)**                                       |
| **문서별 문장 표시** | 문서마다 처음 3문장 표시 + `[나머지 N개 문장 더 보기]` 펼치기 | 왼쪽에서 문서를 고르면 오른쪽에 **그 문서의 전체 일치 문장** 표시 (최대 폭 `--m-measure` 40rem 가운데 정렬) |
| **앞뒤 문맥**        | 간결한 1문장 표시 (탭하면 바로 편집기 해당 자리로 열기)       | 문장 위아래로 인접 문장(흐린 보조색) 미리 보기 + `[N쪽 이 자리로 열기 ›]`                                   |
| **키워드·옵션 접근** | 상단 요약 바 탭 또는 `[옵션]` 시트                            | 상단 바에 범위·키워드 칩·`[다시 찾기]` 상시 노출                                                            |

### 5.3 형식별 "그 자리로 가기" 가능 여부 표

공통 연결: `EditorOpenRequest`(`apps/mobile/src/renderer/editors/editorKind.ts:53-59`)와 `HomeHost.openSession`(`home/homeHost.ts:13`)에 선택 필드 `initialLocation?: DocumentJumpTarget`을 추가한다. 각 편집기는 문서 로드가 끝난 직후 1회만 이동·강조를 실행한다.

| 형식                                             | 그 자리로 가기 | 도착 정밀도                                                                                               | 재사용할 기존 모바일 코드 (`파일:줄`)                                                                                                                               | 추가 구현 사항                                                                                                                                            |
| ------------------------------------------------ | -------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PDF (`.pdf`)**                                 | **완전 지원**  | 해당 **쪽** + 문장 내 키워드 **사각형 강조** + 화면 상단 1/3 스크롤                                       | `editors/pdf/view/PdfViewer.tsx:73-77` (`scrollToPage`, `scrollToPageRect`), `PdfSearchBar.tsx:30-37` (`searchPdf`)                                                 | 열기 직후 대상 쪽 1쪽만 `searchIndex`로 키워드 사각형을 찾아 `scrollToPageRect` + `hitsByPage` 강조 적용                                                  |
| **한글 (`.hwp`, `.hwpx`)**                       | **지원**       | **구역·문단** 이동(쪽 보기·읽기 보기 모두) + 키워드 **글자 강조**                                         | `editors/HwpFlowView.tsx:40` (`flowRef.reveal`), `editors/hwpKind.tsx:934-958` (`revealCheckedPlace` → `callPlugin('reveal', { sec, para, path, offset, length })`) | · 본문 문단: `(sec, para, offset, length)` 직접 전달<br>· 표 칸/글상자: 1차는 문서 안 텍스트 매칭으로 블록 찾기, 읽기 보기 CSS Custom Highlight 강조 추가 |
| **워드 (`.docx`)**                               | **지원**       | 흐름 보기: **정확한 문단 스크롤 + 키워드 강조**<br>쪽 보기: 해당 **쪽 이동** (또는 흐름 보기로 이동 안내) | `editors/docx/read/Workspace.tsx:36-47` (`findInRenderedText`, `paintFindHighlights`, `scrollIntoView`)                                                             | `Workspace` 마운트 후 `initialLocation`의 문장·키워드로 `findInRenderedText` 실행 및 n번째 일치로 스크롤                                                  |
| **엑셀 (`.xlsx`, `.xlsm`, `.xls`, `.csv`)**      | **완전 지원**  | **시트 전환 + 정확한 셀(`D14`) 스크롤·선택**                                                              | `editors/sheets/toolbar/find.ts:194-227` (`revealHit`: 시트 전환 + `ensureLazyRangeLoaded` + `scrollToCell` + `activate`)                                           | `sheetName`/`sheetIndex` → `sheetId` 매핑 후 기존 `revealHit` 그대로 호출                                                                                 |
| **파워포인트 (`.pptx`)**                         | **부분 지원**  | 해당 **슬라이드 이동** + 노트 일치 시 **발표자 노트 자동 펼침** (슬라이드 내부 도형 글자 강조는 미지원)   | `editors/readers/pptx/PptxWorkspace.tsx:407` (`controller.goTo(slideIndex)`), `pptxSearch.ts:4`                                                                     | `initialLocation.slideIndex`로 `goTo`, `inNotes`이면 `controller.setNotesOpen(true)`                                                                      |
| **마크다운·텍스트 (`.md`, `.markdown`, `.txt`)** | **완전 지원**  | 보기: **정확한 렌더 구간 스크롤 + 강조**<br>편집: **정확한 오프셋 선택·스크롤**                           | `editors/markdownFind.ts:191-268` (`findInRenderedText`, `paintFindHighlights`), `MarkdownMobileEditor.tsx:50` (`selectRange`)                                      | 열기 직후 `initialLocation` 전달해 `paintFindHighlights` + `blockOf().scrollIntoView({ block: 'center' })`                                                |
| **HTML (`.html`, `.htm`)**                       | **지원**       | 미리보기: **텍스트 구간 스크롤 + 강조**<br>소스: 오프셋 이동                                              | `editors/html/htmlDocument.tsx:316` (`selectElement`), `HtmlPreviewFrame` (`sandbox="allow-same-origin"`)                                                           | 미리보기 `iframe` 로드 완료 뒤 `findInRenderedText` + `paintFindHighlights` 적용                                                                          |
| **전자책 (`.epub`)**                             | **완전 지원**  | 해당 **장(spine) 이동 + 정확한 글자 범위 강조**                                                           | `editors/readers/epub/EpubWorkspace.tsx:589,1184` (`goTo(spineIndex, { kind: 'hit', start, length })`)                                                              | 열기 직후 `spineIndex` 장을 열고 문장/키워드 오프셋을 계산해 기존 `goTo(..., { kind: 'hit' })` 호출                                                       |
| **마인드맵 (`.xmind`)**                          | **지원**       | 해당 **시트 전환 + 토픽 선택·화면 가운데 맞춤**                                                           | `editors/mindmap/MindmapWorkspace.tsx:91-104` (`doc.session.tabs()`, `activeController`)                                                                            | `activeSheetKey` 전환 + `topicId` 선택·센터링 호출 추가                                                                                                   |
| **비편집 형식 (`.doc`, `.ppt`, `.odt`)**         | **미지원**     | 모바일에 해당 편집기 없음                                                                                 | —                                                                                                                                                                   | 1차 검색 대상에서 제외(포함 시 문장 미리보기만 가능, 앱 안 열기 불가)                                                                                     |

---

## 6. 개인정보·보안

1. **100% 기기 안 처리 (네트워크 0건)**: 파일 읽기, 텍스트 추출, 문장 검색, 색인 저장·조회는 모두 기기 안에서만 돌며 서버·AI·검색 API·ML Kit로 어떤 내용도 보내지 않는다.
2. **불투명 ID 경계 유지**: `HomeService`(`apps/mobile/src-tauri/src/storage/home/mod.rs:5-7`)와 똑같이 Android SAF URI, `content://media/...`, iOS 보안 책갈피, 임시 파일 경로는 Rust 안에만 머물고 WebView에는 불투명 `docId`와 표시용 파일명·상대 폴더명만 전달한다.
3. **OS 클라우드 백업 제외 & 임시 파일 즉시 삭제**:
   - Android는 이미 `allowBackup="false"`와 `@xml/ieum_backup_rules`로 앱 데이터 백업을 막고 있다(결정 0197).
   - iOS는 `<app_data>/search-index/` 폴더에 `NSURLIsExcludedFromBackupKey = true`를 설정한다.
   - `<cache>/ieum-tmp/search/`의 작업 사본은 파일 1개 추출이 끝나는 즉시 삭제하고 앱 시작 시 잔여물을 비운다.
4. **암호화·배포용 문서 보호**: 암호가 걸린 문서는 풀거나 색인하지 않으며, 건너뛴 목록에 파일 이름과 사유만 표시한다.
5. **민감정보 가리기와의 관계**:
   - _(참고: 작업 지시서에 "민감정보 가리기 결정 0138"으로 적혀 있으나, 저장소의 결정 0138은 API 모델 목록 하루 주기 재조회 결정이고, 다른 파일 읽기에서의 민감정보 가리기 결정은 **[결정 0016](../tracking/decisions/0016-redaction-on-cross-file-reads.md)** 과 **[결정 0201](../tracking/decisions/0201-docx-redaction-in-cross-file-reads.md)** 이다.)_
   - PC 홈 색인(`apps/shell/src/main/file-index/store.ts:21-27`)은 색인 발췌를 **AI 묻기·지식 베이스·외부 재정렬 모델로 전송**하므로, 결정 0016·0201에 따라 색인 단계부터 가린 글자를 `{{이름}}`으로 치환하고 해석 불가 시 닫힌 쪽으로 실패(색인 거부)한다.
   - 반면 모바일 다중 문서 검색은 **AI와 네트워크를 전혀 쓰지 않고 사용자가 자기 기기 문서를 직접 검색하는 도구**다. 여기서 가리기 표시가 붙은 문장이 검색에서 빠지면 계약·검토 누락이 생길 수 있다.
   - **설계 경계(권장안)**: 모바일 검색 색인에는 `ai_readable = false` 경계를 두어 **모바일 AI 경로가 이 색인을 절대 읽지 못하게 코드와 구조로 격리**하고, 사람의 로컬 검색에서는 원문 그대로 검색한다. 훗날 2판에서 모바일 AI에 "폴더 검색 도구"를 붙일 때는 이 색인을 재사용하지 않고 결정 0016·0201에 따른 별도 가리기 추출 경로를 거치게 한다. (반대 대안은 Q4에서 주인에게 확인한다.)
6. **`PRIVACY.md` 반영 초안**:
   - `## IeumOffice Mobile` → `File access` 단락에 아래 내용 추가:
     > When you run **Document Search** across a linked folder, your device documents, or recent files, the app reads those files locally on your device to find matching sentences. Nothing is sent over the network, AI is not called, and on-device OCR (ML Kit) is not initialized.
   - `### What stays on your mobile device` 목록에 아래 항목 추가:
     > - **Local document search index** (`search-index/` in the app's private data directory, excluded from OS cloud backups): compressed plain text and sentence positions extracted only from folders you searched, so repeat searches are fast. Password-protected documents are never indexed, and this index is never sent to AI or any server. Unlinking a folder deletes its share automatically, and you can delete the entire search index at any time under **Settings → Storage**.

---

## 7. PC와의 관계

- **PC에 이미 있는 부품**:
  - `packages/file-parse/native/parse-sidecar` (순수 Rust 라이브러리 `lib.rs`): `.docx`, `.xlsx`, `.xlsm`, `.pptx`, `.odt`, `.epub`, `.xmind`, `.doc`, `.ppt`, `.csv`/평문 추출 + ZIP 폭탄 검사 + CJK 2-gram/1-gram 토크나이저.
  - `packages/pdf-ops/src/mirror-text.ts`: PDFium 쪽별 텍스트 추출 + 한글 줄바꿈 보정.
  - `packages/hwp5-wasm`: HWP 5 OLE2 컨테이너·레코드 파서.
  - `apps/shell/src/main/file-index/`: PC 홈 검색(SQLite FTS5). 다만 PC 홈 검색은 **파일당 150자 발췌 1개만** 보여 주는 파일 찾기 도구이지, 여러 키워드(OR)로 **문서 안의 모든 일치 문장을 뽑아 그 자리로 점프하는** PDF-XChange 방식 검토 도구가 아니다.
- **공용화 전략**:
  - `packages/file-parse/native/parse-sidecar`의 순수 Rust 추출기를 그대로 라이브러리 의존(또는 공용 하위 크레이트 `packages/file-parse/native/doc-extract`)으로 분리·확장해 **모바일과 PC가 같은 추출 코드를 공유**한다. (`ieum-parse-sidecar` 실행 파일의 기존 JSON 프로토콜·출력은 1바이트도 바꾸지 않는다.)
  - HWP 5/HWPX 순수 Rust 추출기와 문장 분리기·다중 키워드 매칭기도 이 순수 Rust 크레이트에 둔다.
- **출시 순서**: **모바일 먼저 구현(1차)**한다. 추출·검색 코어가 순수 Rust 공용 크레이트로 분리되어 있으므로, 2차에서 PC 홈/사이드바에 "폴더 안 키워드 문장 검색" 화면을 추가할 때 백엔드 로직을 거의 그대로 재사용할 수 있다.

---

## 8. 일의 양과 병목

기존 모바일 트랙 분업 방식(`apps/mobile/AGENTS.md`)을 따라 독립 작업 트리(worktree) 5~6개로 나눌 수 있다.

| 작업 트랙                               | 맡은 범위                                                                                                                                                                                                      | 작업 공간 | 예상 시간 (에이전트 기준) | 선행 의존           |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------- | ------------------- |
| **W1. 네이티브 트리 순회 & 브리지**     | Android `walkFolderTree` (Kotlin), iOS `walkFolderTree` + `PDFKit` 페이지 추출 (Swift), `NativeFileBridge`/`HostFileBridge`, `@genoffice/mobile-bridge/search`                                                 | 1개       | 4 ~ 6시간                 | 없음                |
| **W2. Rust 추출·문장 검색·색인 엔진**   | `parse-sidecar` 라이브러리 연동(구조화 블록 추출) + HWP5/HWPX 순수 Rust 추출 + `text.rs` CP949 확대 + 문장 분리기·다중 키워드 매칭 + SQLite 온디맨드 캐시 + `mobile_doc_search_*` 명령·이벤트 + 저장 공간 정리 | 1개       | 8 ~ 12시간                | W1 트레잇 계약 확정 |
| **W3. Android PDF 워커 파이프라인**     | `packages/pdf-ops/src/mirror-text.ts` 연동 검색 전용 Web Worker + 원시 바이너리 `ipc::Response` + 대용량 `PDF.js` range 폴백 + OOM 워커 복구 + 스캔 PDF 분류                                                   | 1개       | 4 ~ 6시간                 | W2 프로토콜 계약    |
| **W4. 검색·결과 UI + 22개 언어 + 설정** | 휴대폰/태블릿 반응형 검색 화면(`ds/` 부품, `DESIGN.md` 준수), 스트리밍 진행·취소, 문서별 문장 목록·필터·건너뛴 문서 시트, 프리셋, `StorageSection` 색인 지우기, 22개 언어 문구                                 | 1개       | 6 ~ 9시간                 | W2 IPC 계약         |
| **W5. 편집기별 "그 자리로 가기" 연결**  | `EditorOpenRequest.initialLocation` + `HomeHost.openSession` 확장 + 검색 결과 상태 유지·복귀 + 10개 편집기 이동/강조 연결                                                                                      | 1개       | 6 ~ 8시간                 | W4 계약 확정        |
| **W6. 통합·실기기 검증·문서**           | 대용량(300파일/400MB) 벤치마크, Android 에뮬레이터 E2E, iOS 시뮬레이터 빌드, `PRIVACY.md`·22개 언어 도움말 갱신                                                                                                | 1개       | 4 ~ 6시간                 | W1~W5 병합 후       |

- **총 작업량**: 병렬 진행 시 **에이전트 작업 공간 5개 × 약 1.5~~2일(총 투입 약 32~~47시간)** + 통합·검증 1일.
- **주요 병목**:
  1. **Android 에뮬레이터 1대 제약**: SAF `ACTION_OPEN_DOCUMENT_TREE` 다단계 폴더 순회, `MANAGE_EXTERNAL_STORAGE` 기기 문서 검색, 수백 개 파일 I/O·메모리 실측은 에뮬레이터/실기기에서 직렬로 검증해야 한다.
  2. **iOS 실기기·Mac 빌드 부재**: Windows 환경에서는 Swift 코드(`FileManager.enumerator`, `ubiquitousItemDownloadingStatusKey`, `PDFKit`)를 로컬 빌드할 수 없으므로 GitHub Actions(`mobile-ios-sim.yml`)와 실제 iPhone/iPad 확인(주인)이 마지막 관문이다.
  3. **실전 HWP 5 문서 검증**: 공문서·계약서 특유의 표·글상자·각주·필드 제어문자에서 순수 Rust HWP 5 추출기가 `rhwp`와 글자 누락 없이 일치하는지 교차 회귀 시험이 필요하다.

---

## 9. 주인에게 물을 것

2단계 구현에 들어가기 전에 아래 7가지를 결정해 주시면 됩니다.

### Q1. 검색 화면 진입점을 어디에 둘까요?

- **권장안**: **홈 상단 앱 바 오른쪽에 돋보기 아이콘 단추**를 두고(최근·폴더 탭 어디서든 1탭 접근), 폴더 화면(`FolderBrowser`·`DeviceDocsBrowser`) 상단에도 같은 돋보기를 두어 **지금 보고 있는 폴더 범위로 바로 열기**. 하단 탭은 4개(`[최근][폴더][도구][설정]`) 그대로 유지한다.
- **버린 대안**:
  - 하단에 5번째 탭 `[검색]` 추가: 390px 휴대폰 하단 탭이 5칸으로 좁아지고 22개 언어(독일어·러시아어 등)에서 탭 라벨이 잘린다.
  - `[도구]` 탭 안의 카드 하나로 숨기기: "문서 찾기"를 쓰려고 도구 탭까지 들어가는 단계가 길고, 폴더를 보다가 바로 검색하는 흐름이 끊긴다.

### Q2. 같은 폴더 재검색을 위해 로컬 텍스트 색인(캐시)을 둘까요?

- **권장안**: **온디맨드 로컬 색인**. 처음 검색한 폴더만 `<app_data>/search-index/`(OS 클라우드 백업 제외)에 압축 텍스트를 저장해, 2회차 검색(키워드 변경·추가)을 20초 → 0.5초로 줄인다. 폴더 연결 해제 시 자동 삭제, 30일 미사용/용량 초과 시 LRU 정리, `설정 → 저장 공간`에서 수동 삭제 제공. 앱 시작 시 자동 백그라운드 색인은 하지 않는다.
- **버린 대안**:
  - 색인 없이 매번 새로 읽기: 고객사 폴더(300개)에서 키워드만 하나 추가해도 매번 20~30초를 기다려야 해 실무 검토 흐름이 답답하다.
  - 앱 시작 시 연결 폴더 전체 자동 백그라운드 색인: 검색을 안 쓰는 사용자의 배터리·발열·저장 공간을 불필요하게 소모한다.

### Q3. 1단계 지원 형식 범위와 비편집 형식(`.doc`, `.ppt`, `.odt`) 처리는 어떻게 할까요?

- **권장안**: 모바일이 열 수 있는 **14개 형식 전체**(`.pdf`, `.hwp`, `.hwpx`, `.docx`, `.xlsx`, `.xlsm`, `.xls`, `.csv`, `.pptx`, `.md`, `.txt`, `.html`, `.epub`, `.xmind`)를 1단계에서 추출·검색하고 편집기 이동까지 연결한다. 모바일 편집기가 없는 `.doc`/`.ppt`/`.odt`는 1단계에서 제외한다.
- **버린 대안**:
  - `.doc`/`.ppt`/`.odt`도 "문장 미리보기 전용"으로 포함: 결과를 눌러도 앱 안에서 열리지 않아 "왜 안 열리냐"는 혼란이 생긴다.
  - PDF·HWP·DOCX·XLSX·TXT 5종만 먼저 출시: `parse-sidecar`에 이미 PPTX·EPUB·XMIND·CSV Rust 추출기가 있어 14종으로 넓히는 추가 비용이 작다.

### Q4. 민감정보 가리기(결정 0016·0201)가 적용된 문서를 어떻게 검색할까요?

- **권장안**: **온디바이스 사용자 직접 검색은 가린 글자도 포함해 검색하되, 색인을 AI 경로와 완전히 분리(`ai_readable = false`)**한다. 사용자가 자기 폰에서 계약서를 검토할 때 AI용 가리기 표시 때문에 핵심 문장이 누락되면 안 되며, 결과는 기기 밖으로 전혀 나가지 않는다. 향후 모바일 AI에 폴더 검색 도구가 생기면 그때 결정 0016·0201을 따르는 별도 AI 읽기 경로를 쓴다.
- **버린 대안**:
  - PC 홈 색인처럼 검색 색인 단계부터 6개 형식의 가리기 표시를 적용하고 해석 실패 시 문서 전체를 건너뛰기(닫힌 쪽 실패): 네트워크·AI와 무관한 로컬 검색에서 사용자가 원하는 문장이 빠지고, 6개 형식 가리기 파서를 모바일 Rust/TS에 모두 중복 구현해야 한다.

### Q5. 다중 키워드 기본 조건, 띄어쓰기 무시, 키워드 묶음 저장을 어떻게 둘까요?

- **권장안**: **기본 OR(하나라도 포함)** + **부분 일치(한글 조사 자동 대응)** + **띄어쓰기 무시 기본 끔(옵션 토글 제공)** + **자주 쓰는 키워드 묶음(프리셋) 저장 지원**.
- **버린 대안**:
  - 기본 AND: `확인, 승인, 무조건, 필수, 협의, 문의`를 넣었을 때 6단어가 한 문장에 다 든 경우만 찾아 결과 0건이 된다.
  - 띄어쓰기 무시 기본 켬: `가계약`과 `가 계약` 외에 의도치 않은 오탐(`이 상` → `이상`)이 늘고 강조 구간 계산 비용이 커진다. 토글로 켜게 하는 편이 예측 가능하다.
  - 프리셋 생략: 업무 사용자가 매번 5~10개 검토 키워드를 손으로 다시 쳐야 한다.

### Q6. 모바일 먼저 구현할까요, PC에도 같은 문장 검색을 동시에 넣을까요?

- **권장안**: **순수 Rust 추출·문장 검색 코어는 공용 구조로 짜되, UI와 연동은 모바일 먼저 구현**한다. PC 역수입(홈/사이드바의 PDF-XChange식 다중 키워드 문장 검색)은 모바일 검증 뒤 별도 작업으로 진행한다.
- **버린 대안**:
  - 모바일과 PC UI를 동시에 구현: Electron IPC·홈 검색 화면·기존 FTS5 색인과의 관계까지 범위가 2배로 커져 알파 피드백 대응이 늦어진다.

### Q7. 글자가 없는 스캔 PDF를 발견했을 때 어떻게 안내할까요?

- **권장안**: 1단계에서는 **"글자가 없는 스캔 PDF N개 건너뜀" 요약 단추 → 건너뛴 문서 시트(파일명·쪽 수·[열기])**로 투명하게 안내한다. 자동 OCR은 돌리지 않는다(배터리·시간 + Android ML Kit 텔레메트리 동의 원칙).
- **버린 대안**:
  - 스캔 PDF를 검색 화면에서 바로 기기 OCR로 이어 붙이기: Android에서 ML Kit 동의 흐름과 수십~수백 쪽 처리 대기열 UX가 별도 기능 수준으로 커지므로, 2단계 이후 별도 연계로 미루는 편이 안전하다.
