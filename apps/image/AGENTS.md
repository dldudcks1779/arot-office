# apps/image (`@genoffice/image`)

이미지 뷰어와 편집기다. PNG·JPEG·WebP·GIF·BMP를 열고 PNG·JPEG·WebP로 저장한다. 픽셀 계산은 모두 `packages/image-engine`(Rust WebAssembly)이 한다. 계획과 남은 일은 `docs/plans/image-editor.md`, 결정은 0245에 있다.

**0.14.4부터 설치본에 들어간다(결정 0265).** 스위치는 `release.json`이고, 셸은 `src/main/image-editor-on.ts`의 `imageEditorOn()`으로 묻는다. 끄려면 `release.json`과 `apps/shell/build/installer.nsh`의 `GENOFFICE_IMAGE_RELEASED`, Store 목록(`apps/shell/build/msstore/AppxManifest.xml`)의 이미지 항목을 함께 되돌린다.

## 맡은 범위

- 메인 프로세스(`src/main/image-main.ts`): 보기 만들기, 열기 전 검사(`imageOpenRefusal`), 파일 읽기와 원자적 쓰기, 같은 폴더의 앞뒤 이미지, 닫기 확인, 복구 사본. 픽셀을 풀지 않는다.
- 화면(`src/renderer/`)
  - `engine/`: 워커(`worker.ts`), 요청을 순서대로 주고받는 창구(`client.ts`), 열린 이미지의 상태(`image-document.ts`).
  - `draw/`: 글자·화살표·사각형(`annotation.ts`), 자르기 틀(`crop.ts`), 확대와 이동(`viewport.ts`), 캔버스에 그리기(`paint.ts`). 화면 부품 없이 시험할 수 있는 순수 코드다.
  - `use-notes.ts`: 손에 든 글자·도형을 레이어로 만들기까지.
  - `components/`, `App.tsx`: 리본, 옆 창, 무대, 저장 창.
  - `ai/`: AI 창. 모델에게 보이는 그림과 설명(`look.ts`), 모델의 명령을 엔진 명령으로(`edit-commands.ts`), 그림 생성의 앞뒤(`generate.ts`), 도구와 지시문(`image-skill.ts`), 화면에 손대는 유일한 통로(`host.ts`). `AiPanel.tsx`·`AiDock.tsx`는 다른 편집기와 같은 공용 부품으로 짠다.
- 얼굴 가리기(결정 0251): `src/renderer/faces/`. 가릴 자리와 가리는 명령(`face-marks.ts`), 화면에 미리 보이기(`paint-covers.ts`), 직접 그린 스티커(`stickers.ts`), 한 장과 여러 장이 같이 쓰는 옆 창(`FaceControls.tsx`), 여러 장의 화면(`FaceBatch.tsx`)과 여러 장에서 찾기(`face-photos.ts`). 여러 장의 파일은 `src/main/photos-main.ts`가 읽고 쓴다.
- 인쇄: `src/main/print-main.ts`와 `components/PrintDialog.tsx`. 종이에 놓는 규칙은 `shared/print-page.ts` 하나다. 나머지는 모든 편집기가 함께 쓰는 인쇄 배치(`packages/print-layout`)다.
- AI 창의 메인 쪽: 첨부 읽기(`src/main/ai-attachments.ts`), 그림 생성(`src/main/ai-image.ts`). 공용 `ai:*` 통로는 `apps/docs`가 등록한다.
- 문구: 화면은 `src/renderer/i18n/app/`, AI 창은 `i18n/ai/`, 대화 상자는 `src/main/i18n/`. 각 22개 언어.

탭·메뉴·홈 목록·파일 연결은 `apps/shell`이 맡는다.

## 항상 지켜야 하는 것

- **엔진은 워커에서만 부른다.** 큰 사진은 호출 하나가 몇 초 걸린다.
- **바뀐 것이 없는 저장은 파일을 쓰지 않는다.** 움직이는 이미지, GIF, BMP는 원래 파일에 덮어쓰지 않고 새 파일로 저장한다.
- **메인 프로세스는 저장할 바이트가 고른 형식인지 다시 본다**(`sniffFormat`).
- 슬라이더를 움직이는 동안은 `ImageDocument.tryOut`으로 줄인 미리보기만 보인다. 처리 중에는 가장 마지막 값만 기억한다. 적용하지 않고 다른 도구로 넘어가거나 저장하면 보이던 대로 적용한다. Esc나 실행 취소는 버린다.
- 글자·화살표·사각형은 하나가 레이어 하나이고, 다시 고칠 값은 레이어의 `meta`에 있다. 크기 바꾸기·회전·뒤집기를 하면 엔진이 `meta`를 지우므로 더는 고칠 수 없다(되돌리면 다시 고칠 수 있다).
- 얼굴 가리기:
  - 화면에 가려져 보이면 저장한 파일에도 가려져 있어야 한다. 그래서 적용하지 않고 저장하거나 다른 도구로 가도 가려지고, 가린 표시가 떠 있는 동안은 저장하지 않은 변경으로 친다.
  - 화면에는 파일 경로를 넘기지 않는다. 여러 장의 결과는 새 폴더에만 쓰고 어떤 파일에도 덮어쓰지 않는다.
  - 모두 찾았다고 말하지 않는다. 확인하라는 안내와 보지 않은 사진을 묻는 창을 빼지 않는다.
- 클립보드의 이미지는 파일 없는 새 탭으로 연다(`createImageView(undefined, pasted)`, 셸의 `openClipboardPicture`). 처음부터 저장하지 않은 변경이고 복구 사본이 있다. 글이 함께 복사된 것(표, 슬라이드)은 글을 뜻하므로 열지 않는다(`@genoffice/electron-utils/pasted-picture`).
- 저장 창은 고른 대로 실제로 만들어 본 파일의 용량을 보이고, 저장할 때 그 파일을 그대로 쓴다(`ImageDocument.encode`). 한 번 고른 방식(용량, 사진 정보 빼기)은 그 그림을 다시 저장할 때도 지킨다. 뺀 촬영 위치가 다음 저장에서 되살아나면 안 된다.
- 여러 장을 다루는 화면은 `src/renderer/photos/`의 목록(`photo-list.ts`)과 틀(`PhotoDialog.tsx`)을 같이 쓴다: 얼굴 가리기, 이어붙이기(`stitch.ts`), 크기와 형식(`convert.ts`). 원본에는 쓰지 않는다. 결과는 새 폴더에 저장하거나 새 탭으로 연다.
- 펜과 형광펜은 레이어가 아니라 엔진의 `stroke` 명령으로 사진에 그린다. 앞 획을 처리하는 동안에도 다음 획을 받는다(`addStroke`). 번호는 글자처럼 따로 남는 표시다.
- 자동 저장은 두지 않는다. JPEG는 저장할 때마다 화질이 떨어지고, 원래 사진은 사용자가 저장을 누를 때만 바뀌어야 한다.
- 이미지에 들어가는 색(글자·도형 색표)은 앱 테마를 따르지 않는다.
- `shared/formats.ts`의 확장자 목록을 바꾸면 셸의 `IMAGE_RE`, `LAUNCHABLE_EXTS`, 열기 창 목록, `installer.nsh`도 맞춘다.

AI 창:

- 얼굴은 `cover_faces`가 엔진으로 찾아 가린다. 모델은 빠진 얼굴과 번호판·이름표를 `mosaic`으로 잇는다.
- **모델에게는 줄인 사본만 보낸다.** 사진 정보(EXIF)와 파일 경로는 보내지 않는다. 제공자가 말없이 다시 줄이면 모델이 말하는 좌표가 어긋나므로, 크기 상한(`look.ts`)을 올리지 않는다.
- 모델의 좌표와 길이는 그 사본의 픽셀이다. 앞 명령이 자르거나 돌린 뒤의 좌표는 그때의 그림 기준이다. 실제 픽셀을 쓰는 것은 크기 바꾸기뿐이다.
- 도구 호출 하나가 되돌리기 한 번이다. 거절되면 아무것도 바뀌지 않고, 몇 번째 명령이 왜 안 되는지 모델에게 돌려준다.
- 모델이 답하는 사이 사용자가 다른 이미지로 넘어가거나 모양을 바꾸면 그 편집은 거절한다.
- 가리는 모자이크의 기본 칸은 고른 곳 긴 변의 1/6이다. 1/10이면 얼굴을 알아볼 수 있었다(실제 구독으로 확인).
- 도구 결과에는 그림을 실을 수 없다. 모델은 고친 결과를 다음 메시지에서야 본다. 지시문도 그렇게 말한다.
- 새 메시지를 보낼 때 앞서 보낸 사본은 대화에서 뺀다. 낡은 그림이고, 남겨 두면 대화가 크기 상한을 넘겨 매번 요약 요청이 나간다.
- 그림 생성 결과는 레이어로 얹지 않고 사진에 그려 넣는다(`stamp`). 얹으면 다음 보정과 모자이크가 그 부분만 비켜 간다.
- 화면을 못 보는 모델에도 AI 창은 열린다. 그때는 그림을 보내지 않고, 볼 수 없다는 것을 모델에게 알린다(`vision.ts`).

## 시험

- `npm run test -w @genoffice/image`, `npm run typecheck -w @genoffice/image`, `npm run build -w @genoffice/image`
- AI 흐름은 `"image-ai\.spec"`이 본다. PC 안의 가짜 서버가 대화 모델과 그림 모델을 대신하므로 구독을 쓰지 않는다.
- 앱에서: `E2E_NO_VIDEO=1 npx playwright test --config e2e/playwright.config.ts "image-editor\.spec"`. 먼저 이 앱과 셸을 빌드한다. 확장자까지 적는다. 작업 폴더 이름이 `image-editor`면 앞부분만으로는 모든 시험이 걸린다.
