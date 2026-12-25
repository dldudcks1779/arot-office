# scan-engine

## 맡은 범위

모바일(Android·iOS)과 PC(향후 WASM 연동)가 함께 쓰는 기기 안 문서·책 스캔 처리 엔진(순수 Rust)이다. 파일 시스템이나 네트워크에 닿지 않고 메모리 바이트(`&[u8]`)와 직렬화 가능한 설정값만으로 동작한다.

1단계 기능:

- JPEG·PNG 읽기, EXIF 방향 반영, JPEG 쓰기(`codec.rs`)
- 네 점 원근 바로잡기와 ±45° 미세 회전, 90° 회전(`geometry.rs`, `bitmap.rs`)
- 보기 모양 4종(`original`, `clear`, `gray`, `bw`)(`looks.rs`)
- 화질별 크기 줄이기·JPEG 압축(`original`: 줄이지 않음, `balanced`: 긴 변 2400·JPEG 85, `compact`: 긴 변 1600·JPEG 75, 작은 그림은 키우지 않음)과 축소판 생성
- 고전 영상처리 기반 문서 모서리 찾기(네 점과 신뢰값, 모델 없음)(`detect.rs`)
- 원본 해시 + 원본 설정 + 쪽 설정에서 정규화한 SHA-256 열쇠 만들기(`key.rs`)

2단계(책 스캔) 기능:

- 실시간 미리보기 쪽 테두리 찾기(쪽 사각형 1~2개, 책등 선, 프레임 간 안정도·장면 변화량, 촬영 안내)(`live.rs`)
- 책등(중앙 접힘선) 찾기, 두 쪽 나누기, 한 쪽/두 쪽 저절로 판단(`spine.rs`)
- 모델 없는 휜 쪽 펴기(적응형 이진화 → 세로 띠 글줄 추적 → 매끄러운 2차원 다항 곡면 맞춤 → 정수 평면 재표본)(`dewarp.rs`)
- 가장자리 손가락 지우기(살색 영역 분할 → 글자 덮음 판정 → 주변 종이 색 메움)(`finger.rs`)
- 앞 쪽과 같은 쪽인지 판정(조명 변화·약한 흔들림에 강한 32×32 국소 대비 지문과 다중 이동 NCC)(`duplicate.rs`)
- 실패 시 동작과 판정값(`RenderDiagnostics`: `dewarpFailed`, `splitFailed`, `fingerOverText`)
- 2단계 조율값 상수 모음(`tuning.rs`, 명세 §14)

## 공개 형태

- 설정 구조체(JSON 직렬화, `formatVersion = 1` 포함):
  - `SourceSettings`: `formatVersion`, `kind`(`document`|`book`), `layout`(`single`|`spread`), `split`(정규화 `[0, 1]` 선 `topX`/`bottomX`, 선택), `finger`(bool), `order`(`left-first`|`right-first`)
  - `PageSettings`: `formatVersion`, `part`(`whole`|`left`|`right`), `quad`(EXIF 바로 세운 원본 기준 정규화 `[0.0, 1.0]` 시계 방향 네 점 `topLeft`, `topRight`, `bottomRight`, `bottomLeft`, 선택), `fineRotation`(도, ±45), `rotation90`(`0`|`90`|`180`|`270`), `look`(`original`|`clear`|`gray`|`bw`)
  - `Quality`: `original` | `balanced` | `compact`
- 1단계 공개 함수:
  - `render(source_bytes, source, page, quality) -> Result<RenderOutput, ScanError>`: 모든 설정이 처음 값이고 `Quality::Original`이면 헤더만 검사한 뒤 원본 바이트를 그대로 돌려준다(`diagnostics.passthrough == true`). 책·두 쪽 설정이면 나누기 → 손가락 지우기 → 펴기 → 회전 → 보기 모양 순으로 처리하며 실패 시 판정값을 채운다(펴기 실패 → 원근만 적용 + `dewarpFailed`, 나누기 실패 → 한 쪽으로 남김 + `splitFailed`, 손가락이 글자를 덮음 → 메울 수 있는 부분만 메우고 `fingerOverText`).
  - `thumbnail(source_bytes, source, page, max_long_side) -> Result<RenderOutput, ScanError>`: 축소판 JPEG와 판정값을 만든다(작은 그림은 키우지 않음).
  - `detect_document(image_bytes) -> Result<DocumentDetection, ScanError>`: 문서 테두리 네 점(`quad`), 신뢰값(`confidence`, `0.0..=1.0`), 찾음 여부(`found`)를 돌려준다. 못 찾으면 전체 영역(`Quad::full_frame()`, `found = false`, `confidence = 0.0`).
  - `cache_key(source_sha256, source, page) -> String`: OCR 결과 보관용 정규화 SHA-256 64자리 소문자 16진 열쇠.
  - `render_cache_key(source_sha256, source, page, quality) -> String`: 화질별 처리 결과 캐시용 열쇠.
- 2단계 공개 함수·모듈:
  - `detect_live_preview(image_bytes, layout_hint, prev_frame)` / `detect_live_preview_rgb(rgb, width, height, layout_hint, prev_frame) -> Result<LiveDetection, ScanError>`: 미리보기 프레임에서 쪽 사각형 1~2개(`pages`), 책등 선(`spine`), 배치(`detectedLayout`), 신뢰값(`confidence`), 안정도(`stability`), 장면 변화량(`sceneChange`), 안내(`guidance`), 다음 프레임 비교용 상태(`frameState`)를 돌려준다.
  - `detect_spine(image_bytes) -> Result<SpineDetection, ScanError>`: 펼친 책의 책등 선과 신뢰값을 찾는다.
  - `classify_page_layout(image_bytes)` / `classify_page_layout_rgb(rgb, width, height) -> Result<LayoutClassification, ScanError>`: 한 쪽(`single`)인지 펼친 두 쪽(`spread`)인지 신뢰값과 책등 선을 함께 돌려준다.
  - `page_fingerprint(image_bytes)` / `page_fingerprint_rgb(rgb, width, height) -> Result<PageFingerprint, ScanError>`, `compare_page_fingerprints(a, b) -> DuplicateCheck`, `check_possible_duplicate(image_a, image_b) -> Result<DuplicateCheck, ScanError>`: 두 원본의 유사도와 "앞 쪽과 같을 수 있음" 판정.
  - `tuning`: 2단계 조율값 상수 모듈(명세 §14).

## 결정성 규칙 (기기·대상 간 바이트 일치)

같은 원본 바이트와 같은 설정값이면 x86_64, Android·iOS ARM64, `wasm32-unknown-unknown`에서 같은 출력 바이트가 나오도록 아래 경로를 강제한다.

- **JPEG 해독**: `zune-jpeg`를 `DecoderOptions::default().set_use_unsafe(false)`로 호출해 AVX2·NEON 경로를 끄고, 모든 아키텍처가 동일한 순수 Rust 스칼라 정수 IDCT와 색 변환을 탄다.
- **JPEG 부호화**: `image` 크레이트 내장 순수 Rust 고정소수 DCT(`i32`)와 고정 허프만 표(`JpegEncoder`)를 사용한다.
- **기하 변환**: 호모그래피 3×3 행렬은 표준 IEEE-754 사칙연산(`+ - * /`, FMA 미사용)으로 푼 뒤 `Q28` 정수(`i128`)로 양자화하고, 픽셀 루프와 이중선형 보간(`Q8`)은 100% 정수 연산으로 수행한다. 미세 회전의 `sin`/`cos`은 플랫폼 `libm`을 부르지 않고 `[-45°, +45°]` 범위에서 오차 `< 1e-16`인 7항 테일러 다항식으로 계산해 `Q24` 정수로 양자화한다.
- **휜 쪽 펴기(`dewarp.rs`)**: 적분 영상 기반 Sauvola 이진화, 연결 요소 정리, 세로 띠 글줄 추적은 모두 정수 연산이다. 8매개변수 곡면 맞춤(8×8 가우스 소거 + Huber IRLS)은 표준 IEEE-754 사칙연산만 쓰며, 픽셀 재표본 전에 계수를 `Q16` 정수(`i128`)로 양자화해 픽셀 루프를 100% 정수 다항식 평가 + `Q8` 이중선형 보간으로 돌린다.
- **책등·손가락·미리보기·중복 판정(`spine.rs`, `finger.rs`, `live.rs`, `duplicate.rs`)**: 이동 평균·고역 잉크 분리, BT.601 정수 YCbCr 살색 판정, 형태학 필터, 국소 대비 지문, 정수 다중 이동 NCC가 모두 정수 연산(`i32`/`i64`/`u64`/`i128`)으로 동작하며 출력 좌표와 점수는 `1e-6` 또는 `1e-3` 단위로 양자화한다.
- **보기 모양·크기 줄이기·모서리 찾기**: Rec.601 회색 변환(`19595 R + 38470 G + 7471 B`), 조명 추정·나누기·대비 곡선, 적분 영상 기반 Sauvola 이진화, 면적 상자 축소, 형태학 닫힘·Sobel·Otsu·Canny·볼록 껍질·사각형 단순화가 모두 정수 연산(`u32`/`u64`/`i64`/`i128`)으로만 동작한다.
- **열쇠 정규화**: 부동소수 좌표는 `1e-6` 정수, 회전각은 `1e-3`도 정수로 양자화하고 `-0.0`을 `0`으로 맞춘다.

위 구조 때문에 wasm32 실행기가 없는 환경에서도 x86_64와 wasm32가 동일한 정수 연산 경로를 실행함이 정적으로 보장된다.

## 맡지 않는 것 (경계)

- 파일 시스템 입출력, 묶음 저장소 관리, OCR 호출, UI 렌더링, 네트워크 호출은 맡지 않는다.
- PC PDF 압축(`packages/pdf-ops`의 compress)은 건드리지 않는다.
- `pkg/`(wasm-bindgen 묶음)와 JS 빌드 스크립트는 만들지 않고 `wasm32-unknown-unknown` 빌드 가능성만 유지한다.

## 알고리즘 출처

- 적응형 이진화(`Look::Bw`, 펴기 글줄 분할): J. Sauvola & M. Pietikainen, "Adaptive document image binarization", _Pattern Recognition_ 33(2), 2000 (64비트 적분 영상 기반 정수 구현).
- 전역 문턱값(문서 영역 후보 추출): N. Otsu, "A Threshold Selection Method from Gray-Level Histograms", _IEEE Trans. Systems, Man, and Cybernetics_ 9(1), 1979.
- 볼록 껍질 및 사각형 단순화: A. M. Andrew monotone chain (1979) + 최소 삼각형 면적 꼭짓점 제거(Visvalingam-Whyatt, 1993).
- 회색 휘도·YCbCr 변환 계수: ITU-R BT.601 (16비트 고정소수 근사).
- 휜 쪽 펴기(글줄 기반 곡면 모형 맞춤 및 재표본):
  - H. Cao, X. Ding, and C. Liu, "A Cylindrical Surface Model to Rectify the Bound Document Image", _ICCV_, 2003.
  - B. Fu, M. Wu, R. Li, W. Li, Z. Xu, and C. Yang, "A Model-Based Book Dewarping Method Using Text Line Detection", _CBDAR_, 2007.
  - G. Meng, C. Pan, N. Zheng, C. Sun, and S. Xiang, "Metric Rectification of Curved Document Images", _IEEE TPAMI_ 34(4), 2012.
- 가장자리 살색 분할(손가락 지우기): D. Chai and K. N. Ngan, "Face Segmentation Using Skin-Color Map in Videophone Applications", _IEEE TCSVT_ 9(4), 1999.
- 의존 크레이트 라이선스는 `deny.toml` 허용 목록(MIT·Apache-2.0·BSD·Zlib 계열)을 지킨다. 외부 코드 복사 없이 위 논문의 수식을 직접 구현했다.

## 시험

- 단위·통합 시험: `cargo test --manifest-path packages/scan-engine/Cargo.toml`
- wasm32 빌드 검사: `cargo check --manifest-path packages/scan-engine/Cargo.toml --target wasm32-unknown-unknown`
- 정적 검사: `cargo clippy --manifest-path packages/scan-engine/Cargo.toml --all-targets -- -D warnings`
- 라이선스 검사: `cargo deny check licenses --manifest-path packages/scan-engine/Cargo.toml`
- 시험 그림은 시험 코드가 합성해서 만든다. 실제 사진이나 책 이미지는 저장소에 넣지 않는다.
