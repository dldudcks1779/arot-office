# image-engine

## 맡은 범위

사진·그림 편집기의 핵심 엔진을 순수 Rust로 작성해 WebAssembly(`pkg/image_engine_bg.wasm`)로 묶은 패키지다.

- 파일 읽기(PNG·JPEG·WebP·GIF·BMP)와 쓰기(PNG·JPEG·WebP). 휴대전화 사진의 방향 표시를 풀어 세우고, 색 프로필과 EXIF를 이어 준다(`rust/src/codec.rs`). EXIF에 든 작은 미리보기 그림은 열 때 지운다(`rust/src/exif.rs`).
- 정한 용량 안으로 저장하기(`fit.rs`). JPEG는 품질을 먼저 낮추고(70까지), 모자라면 그림 크기를 줄인다. PNG·WebP는 손실 없이 쓰므로 크기만 줄인다.
- 레이어 더미와 합치기(`document.rs`), 자르기·회전·수평 맞추기·뒤집기·크기(`geometry.rs`), 색 보정과 필터(`filters.rs`), 배경 제거(`cutout.rs`).
- 얼굴 찾기(`faces.rs`)와 그 모델을 돌리는 계산(`face_net.rs`). 모델은 `rust/model/`에 공개된 파일 그대로 있다(결정 0251). 사람을 알아보는 일은 하지 않는다.
- 작은 것 지우기(`erase.rs`). 주변에서 닮은 조각을 찾아 채운다. 난수를 쓰지만 시작값이 늘 같아 결과도 같다.
- 손으로 그은 선(`stroke.rs`). 선이 지나간 픽셀을 한 번씩만 센다.
- 편집 명령(`command.rs`)과 되돌리기(`session.rs`). 화면의 클릭, AI 도구 호출, 앞으로의 명령줄이 모두 같은 JSON 명령을 보낸다.
- 줄인 사본으로 하는 미리보기(`Session::preview`).

## 맡지 않는 것 (경계)

- 파일 시스템, 네트워크, 화면, 글자 그리기는 맡지 않는다. 글자와 화살표는 화면이 그려 픽셀로 넘기고(`addResource`), 다시 고칠 때 쓸 값은 레이어의 `meta`에 글 그대로 둔다. 엔진은 `meta`를 해석하지 않는다.
- AVIF·SVG처럼 브라우저만 읽는 형식은 화면이 풀어 `ImageSession.fromPixels`로 넘긴다.
- 화면 문구는 앱이 만든다. 엔진의 오류 글은 영어이고 모델과 로그가 읽는다. 앱은 `code`로 번역한다.

## 항상 지켜야 하는 것

- 명령 목록 하나가 되돌리기 한 번이다. 하나라도 실패하면 그림과 기록은 그대로이고, 오류의 `index`가 실패한 명령을 가리킨다.
- **명령은 같은 그림에 늘 같은 결과를 내야 한다.** 되돌리기는 이전 픽셀을 다 들고 있지 않고 명령을 다시 실행한다. 시각, 난수, 기기마다 다른 값을 쓰는 명령을 더하면 되돌리기가 다른 그림을 낸다.
- 되돌리기 단계 수에는 상한이 없다. `setCacheBytes`는 미리 들고 있을 메모리일 뿐이고, 넘치면 먼 상태부터 버리고 필요할 때 다시 계산한다.
- 명령의 길이 값(좌표, 반지름, 모자이크 칸)은 늘 원래 크기의 픽셀이다. 미리보기에서 줄이는 일은 `Context`가 한다. 길이를 받는 명령을 더하면 `ctx.at`·`ctx.length`·`ctx.rect`를 거친다.
- 범위를 벗어난 값은 조용히 자르지 않고 거절한다. AI가 고쳐 다시 보낼 수 있게 허용 범위를 오류에 적는다.
- `cutout.rs`는 워드·PPT·PDF 편집기의 `cutout.ts`와 같은 결과를 내야 한다. 한쪽을 고치면 넷을 함께 고친다(`tests/engine.test.ts`가 PDF 편집기 것과 대조한다).
- `src/index.ts`와 `src/types.ts`에는 `node:*` import, `Buffer`, `require`를 두지 않는다(`tests/browser-safety.test.ts`).
- `rust/Cargo.toml`, `rust/Cargo.lock`, `rust/src/**/*.rs`, `rust/model/`을 고쳤으면 `node tools/build-image-engine.mjs`로 `pkg/`를 갱신한다(`tests/freshness.test.ts`).
- 모든 Rust 크레이트는 `rust/deny.toml` 허용 라이선스 안에 있어야 한다.
- **EXIF의 미리보기 그림을 되살리지 않는다.** 고치기 전의 사진이라, 남기면 모자이크로 가린 얼굴이 저장한 파일에서 그대로 나온다.

## 알려진 한계

- 채널마다 8비트로 다룬다. 더 깊은 그림은 열 때 `source().deep`이 참이고, 저장하면 8비트가 된다.
- 움직이는 그림은 첫 장만 연다. `source().animated`가 참이면 원래 파일에 덮어쓰지 않아야 한다.
- 색 프로필은 바꾸지 않고 저장할 때 그대로 붙인다. 넓은 색 영역 사진은 화면에서 조금 탁하게 보일 수 있다.
- 호출은 동기다. 큰 사진의 필터와 저장은 몇 초 걸리므로 화면은 워커에서 부른다.
- 화면 크기·회전·뒤집기를 하면 레이어의 `meta`가 지워진다. 글자 그림과 값이 더는 맞지 않기 때문이다. 자르기는 지우지 않는다.

## 테스트

- Rust: `cargo test --manifest-path packages/image-engine/rust/Cargo.toml`. CI는 돌리지 않으므로 Rust를 고치면 직접 돌린다.
- `rust/tests/golden.json`은 다섯 필터를 옮겨 온 원래 코드가 낸 결과를 기록한 것이다(출처는 `NOTICE`). 빠르게 고쳐도 이 값에서 벗어나지 않는지 본다. 허용 오차는 `golden.rs`에 필터마다 적혀 있고 1을 넘기지 않는다.
- `rust/tests/faces-golden.json`은 ONNX Runtime이 같은 모델로 낸 값이다. `face_net.rs`를 고쳐도 여기서 벗어나지 않아야 한다. 무엇을 찾는지는 그려 넣은 얼굴로 본다. 저장소에 실제 사람의 사진을 넣지 않는다.
- 찾는 기준(`FOUND`)과 보는 크기를 바꾸면 실제 사진으로 다시 잰다. 놓친 얼굴이 잘못 찾은 곳보다 나쁘다.
- TypeScript: `npm run test -w @genoffice/image-engine && npm run typecheck -w @genoffice/image-engine`
