# ink-engine

## 맡은 범위

PDF 편집기(모바일·PC)의 손글씨 계산을 순수 Rust로 작성해 WebAssembly(`pkg/ink_engine_bg.wasm`)로 묶은 패키지다. 화면이 부르고, 저장 코드는 이 패키지 없이 돈다(윤곽과 점별 굵기는 화면이 계산해 저장 요청에 싣는다).

- 떨림 보정과 예측(`rust/src/smooth.rs`). 계산은 `ink-stroke-modeler-rs`(MIT/Apache, 그대로 씀)가 하고, 이 파일은 세기(낮음·중간·높음)별 값을 고르고 멈춤·같은 점 반복·거꾸로 가는 시각을 걸러 먹인다. 획은 늘 펜을 뗀 점에서 끝난다. 선이 뗀 점에 다가가기를 마친 자리에서 자르고, 남은 거리를 그 앞의 선에 나눠 편다. 그래서 끝에 틈도 없고, 펜이 긋지 않은 갈고리도 생기지 않는다. 펜이 떼기 직전 300ms 안에 65도 넘게 꺾었으면, 그 꺾인 자리에서 선이 멀어지는 자름은 받지 않는다(작은 되돌림 획이 사라지지 않게). 선이 꺾인 곳을 돌기 전에 펜을 떼었으면 구부리지 않고 뗀 점까지 곧게 잇는다. 이때 이미 내준 점이 바뀔 수 있다(아래 `finish`). 예측 점은 화면에만 쓰고 저장하지 않는다.
- 윤곽(`outline.rs`). 화이트보드 엔진 `stroke.rs`의 필압 곡선과 법선 방식을 옮겼다. 만년필은 필압으로 굵기가 바뀌고, 볼펜은 일정하고 끝이 둥글며, 형광펜은 일정하고 끝이 평평하다. 점 하나는 원이다. 40도 넘게 꺾이는 점과 펜 굵기보다 짧게 굽는 점은 둥글게 잇는다. 윤곽은 닫힌 다각형 하나이고, 점(원)까지 모두 같은 방향으로 감긴다(넣은 좌표에서 넓이 부호가 음수). 그래서 하나가 겹치거나 여러 윤곽을 한 경로로 모아 nonzero로 칠해도 구멍이 없다. 화면 좌표에서 만든 윤곽은 PDF 좌표로 옮길 때 뒤집히므로, PDF 좌표에서 바로 만든 윤곽은 점 순서를 거꾸로 해야 방향이 맞는다(`apps/pdf`의 `inkOutlineFromWidths`). 점마다 굵기(`widths`)를 함께 낸다.
- 점 줄이기(`simplify.rs`, Ramer–Douglas–Peucker). PaperCraft `crates/geom`의 `rdp_indices`를 옮겼다(출처는 파일 머리와 `NOTICE`). 남길 점의 번호를 낸다. 펜 획은 `simplify_stroke`가 자리와 함께 굵기도 본다. 자리만 보고 줄이면 곧은 획에 양 끝점만 남아 필압이 사라진다.
- 도형 인식(`shape.rs`). PaperCraft `shape_recognition.rs`를 옮겼다(출처는 파일 머리와 `NOTICE`). 직선·화살표·네모(돌림 포함)·원/타원·세모만 내고, 그 밖은 `null`(그대로 둠)이다. 글자를 도형으로 바꾸지 않으려고, 벌어진 틈이 둘레의 12%를 넘으면 닫힌 모양으로 보지 않고, 줄기나 꼬리나 모서리가 타원을 벗어나는 획은 타원으로 보지 않는다(`leaves_the_ellipse`). 손 형광펜의 곧은 선은 `straightLine`이다.
- 지우개(`erase.rs`). 획 단위는 닿은 대상의 번호(`hitTargets`), 부분 지우개는 남은 조각(`eraseParts`)이다. 잘린 조각은 원래 점과 자른 끝만 남기고, 점별 굵기를 자른 자리에서 보간해 이어 준다.
- 올가미(`lasso.rs`, 이 저장소에서 새로 씀). 획은 길이, 상자·다각형은 넓이의 몇 할이 고리 안에 있는지 보고 기준(기본 0.6) 이상이면 고른다. 고리를 두 번 둘러도 안쪽은 안쪽이다(감긴 수가 0이 아니면 안).
- 묶음 계획(`group.rs`). 같은 쪽에서 같은 도구·색·기준 굵기로 이어 쓴 획을 한 주석으로 묶는다. 간격(기본 2초)이나 거리(기본 쪽의 긴 변의 20%)가 넘거나 다른 펜 획이 끼면 끊는다.

## 맡지 않는 것 (경계)

- 그리기, 저장, 지문(`/FP`) 계산은 맡지 않는다. 지문은 `apps/pdf/src/shared/`의 TS가 한다.
- 화면 좌표와 PDF 좌표의 변환은 부르는 쪽이 한다. 떨림 보정은 CSS 픽셀을 기준으로 값을 잡았다(다른 단위면 `unitsPerPx`). 도형 인식의 기준 길이는 PDF 점(100% 배율의 CSS 픽셀)이다(다른 단위면 `unitScale`).
- 대상 고르기(어떤 주석이 지우개·올가미 대상인지, 서명·메모 달린 형광펜 보호)는 부르는 쪽이 정한다. 이 패키지는 받은 대상만 계산한다.

## 공개 API (`src/index.ts`)

- `initInkEngine(moduleOrPath?)`: 한 번 부르면 되고, 다시 불러도 된다. 인자가 없으면 Vite가 내보낸 WASM을 URL로 싣는다. Node 시험은 `@genoffice/ink-engine/node`의 `ensureInkEngineSync()`.
- `new InkSmoother(strength, { unitsPerPx })` → `begin`·`extend`는 새 점 `[x, y, t, p, …]`, `finish(x, y, tMs, pressure)`는 `{ replaced, samples }`(앞서 내준 마지막 점 `replaced`개를 버리고 `samples`를 붙인다), `predict()`는 예측 점, 다 쓰면 `dispose()`. 한꺼번에는 `smoothStroke(samples, strength)`.
- `strokeOutline([x, y, p, …], { width, tool, usePressure })` → `{ polygon: [x, y, …], widths }`.
- `simplifyStroke([x, y, p, …], { width, tool, usePressure, epsilon })` → 저장할 점 `[x, y, p, …]`. 모바일과 PC가 다 쓴 획을 이것으로 줄이고, 같은 `width`·`tool`·`usePressure`를 `strokeOutline`에 넘긴다.
- `simplifyIndices(points, stride, epsilon)` → 남길 번호(자리만 본다. 윤곽을 그릴 펜 획에는 쓰지 않는다).
- `recognizeShape([x, y, …], { includeLine, unitScale })` → `RecognizedShape | null`. `straightLine([x, y, …])` → `[x1, y1, x2, y2] | null`.
- `hitTargets(targets, trail)`, `eraseParts(paths, trail)`. 자취는 `[x, y, 반지름, …]`이고 차례로 이어 캡슐로 본다.
- `lassoSelect([x, y, …], targets, ratio = 0.6)`.
- `planGroups(strokes, { gapMs, distanceRatio })` → 번호 묶음의 목록(쓴 차례).

## 항상 지켜야 하는 것

- 같은 입력에 늘 같은 결과를 낸다. 시각·난수·기기마다 다른 값을 쓰지 않는다.
- 고정 상한(획 수, 점 수)으로 성능을 맞추지 않는다. 획이 많은 쪽에서는 부르는 쪽이 상자로 먼저 걸러 보낸다.
- `src/index.ts`와 `src/types.ts`에는 `node:*` import, `Buffer`, `require`를 두지 않는다(`tests/browser-safety.test.ts`). Node 전용 코드는 `src/node.ts`에만 둔다.
- `rust/Cargo.toml`, `rust/Cargo.lock`, `rust/src/**/*.rs`를 고쳤으면 `node tools/build-ink-engine.mjs`로 `pkg/`를 갱신한다(`tests/freshness.test.ts`).
- 옮겨 온 코드(`shape.rs`, `erase.rs`, `geom.rs`의 일부, `outline.rs`)의 출처 표기를 지우지 않는다. 새로 옮겨 오는 코드는 MIT·BSD·Apache·MPL만이고, 파일 머리와 `NOTICE`에 적는다. GPL/AGPL 필기 앱과 tldraw의 코드는 읽지도 옮기지도 않는다.
- 모든 Rust 크레이트는 `rust/deny.toml` 허용 라이선스 안에 있어야 한다.
- SIMD를 켜지 않는다. 모바일 WebView에서도 돈다.

## 싣는 곳

- 모바일(`apps/mobile`)과 PC PDF(`apps/pdf`) 모두 번들 설정이 따로 필요 없다. Vite가 `new URL('ink_engine_bg.wasm', import.meta.url)`을 보고 WASM을 내보낸다(`tests/bundle.test.ts`가 확인).
- jsdom은 그 URL을 읽지 못하므로 시험에서는 미리 싣는다. 모바일은 PDF 트랙(`apps/mobile/config/tracks/pdf.ts`)의 `tests/pdf-ink-engine.setup.ts`, PC는 `apps/pdf/vitest.config.ts`의 `tests/ink-engine.setup.ts`다.

## 조정할 수 있는 값

- 떨림 보정 세기별 값(`smooth.rs`의 `params_for`), 획 끝 맞추기(`smooth.rs`의 `ARRIVED_PX`·`TOWARDS_COS`·`END_SPREAD`·`TURN_PX`·`TURN_COS`·`TURN_LOST_PX`·`LAG_MS`), 둥글게 이을 꺾임(`outline.rs`의 `JOIN_COS`), 만년필 필압 곡선(`outline.rs`의 `fountain_width`, 압력 1에서 기준 굵기), 점을 줄일 때 눈감는 굵기 차이(`simplify.rs`의 `WIDTH_TOLERANCE`, 펜 굵기의 4%), 타원을 벗어난 정도(`shape.rs`의 `MAX_STRAY`·`MAX_ACROSS`), 부분 지우개의 닿음 거리(자취 반지름 + 잉크 폭의 1/4), 올가미 기준, 묶음 간격·거리. 실기기에서 손에 맞춰 바꾼다. 바꾸면 Rust 시험의 기대값도 함께 본다.

## 테스트

- Rust: `cargo test --manifest-path packages/ink-engine/rust/Cargo.toml`. CI는 돌리지 않으므로 Rust를 고치면 직접 돌린다.
- TypeScript: `npm run test -w @genoffice/ink-engine && npm run typecheck -w @genoffice/ink-engine`. WASM을 거친 왕복(`engine.test.ts`), Vite 번들(`bundle.test.ts`), 지문·경로 누출(`freshness.test.ts`)을 본다.
