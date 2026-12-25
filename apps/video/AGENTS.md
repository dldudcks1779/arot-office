# apps/video (`@genoffice/video`)

영상 편집기다. 배포 전 시험 중이다(결정 0247). 컷, 자막, 효과가 든 영상을 고쳐 MP4로 내보낸다. **편집 도구와 FFmpeg는 설치본에 넣지 않고, 사람이 설정에서 추가한다**(결정 0254). 설치본에서는 `release.json`의 `released`가 `true`가 되기 전까지 추가하는 줄도 보이지 않고, 잇는 코드만 껍데기 앱 번들에 꺼진 채로 든다. 시험 방법과 배포 조건은 `docs/plans/video-editor.md` 4절.

## 맡은 범위

편집 화면과 프로젝트 형식은 공개된 편집 도구(MIT)의 것이다. 도구는 저장소에 싣지 않고 빌드할 때 받아 `out/kit/`에 놓는다(`vendor/video-kit/README.md`). 여기에는 잇는 코드만 있다.

- `host/`: 유틸리티 프로세스에서 도는 평범한 JavaScript. 도구를 실행 중에 불러오므로 묶지 않는다.
  - `studio-host.mjs`: 도구의 로컬 서버를 127.0.0.1의 빈 포트에 띄우고 앱의 요청에 답한다.
  - `guard.cjs`: 바깥 연결과 정해 두지 않은 프로그램을 막는다. 하위 Node 프로세스에도 `NODE_OPTIONS`로 실린다.
  - `editor-page.mjs`: 도구의 화면에 앱의 언어와 밝기를 넣고, 도구 제작사의 메뉴와 단추, 내용이 없는 자료 탭, 눌러도 실패하는 것(`NOT_WORKING`: 얼굴 보정, 커버, 브라우저로 그리는 내보내기)을 숨긴다. 내보내기 단추는 앱의 내보내기를 부른다. AI가 저장한 영상을 화면이 알아보게 한다(`knowOwnEdits`).
  - `film-ops.mjs`(순수), `film-edit.mjs`(파일): AI가 부르는 편집 명령과 되돌리기.
  - `library.mjs`: 이음오피스의 전환과 필터 목록. 빌드가 도구의 자료실에 합치고, AI 명령과 지침도 이 목록을 쓴다. 바꾸면 `tools/video-library-pictures.cjs`로 그림을 다시 그린다.
  - `sounds.mjs`: 효과음과 음악의 목록(`sounds/sounds.json`)을 읽고, 프로젝트의 `assets/<slug>.ogg`가 어느 소리인지 알아본다.
  - `sound-library.mjs`: 앱의 효과음과 음악을 도구의 자료실에 보인다. 빌드가 도구의 `studio/server/library.mjs`에 넣은 고리가 실행 중에 `globalThis.ieumSounds`(`index`, `locate`, `fetches`, `fetch`)를 묻는다. 무엇이 있는지는 앱에서 읽으므로 효과음 하나를 바꿔도 묶음을 다시 내지 않는다. 폴더 밖으로 나가는 자리(`..`, 절대 경로, 밖을 가리키는 링크)는 없는 것으로 답한다. 받지 않은 음악은 없는 것으로 답하고, 도구가 받으려 하면 앱의 메인 프로세스에 맡긴다(`src/main/music-fetch.ts`).
  - `film-sound.mjs`(순수): 배경 음악을 영상에 맞추는 규칙. 넣기(재생 헤드부터 그림의 끝까지, 반복·자르기, 서서히, 0.35배), 길이 따라가기, 말할 때 줄이기(클립의 `volume`이 기본 크기, 크기 선은 줄이는 비율), 손으로 고친 것 알아보기(크기 쪽과 길이 쪽을 따로, `data-ieum-music-*` 표시와 지문). 잠긴 트랙의 음악은 그대로 두되 그림의 끝에서만 자른다. 말이 들릴 수 있는 클립의 규칙은 여기 하나(`canHoldSpeech`)이고, 듣기·기다리기·줄이기가 모두 이것을 쓴다. 같은 입력이면 같은 결과다.
  - `music-fit.mjs`: 그 규칙을 편집에 잇는다. 사람의 편집은 도구 서버의 쓰기 고리(`globalThis.ieumFilmEdit`)에서, AI의 편집은 `film-edit.mjs`의 한 단계 안에서 맞춘다. 듣기가 끝난 뒤의 줄이기는 따로 한 단계다. 되돌리기와 함께 돌아가면 안 되는 기록(줄이기 남음·끝남·받지 않음)은 프로젝트의 `.ieum/music.json`에 둔다.
  - `background-color.mjs`: 한 색 배경의 색을 영상 한 장면의 가장자리에서 읽는다. 사람이 켤 때와 AI의 `remove_color`가 함께 쓴다.
  - `own-words.mjs`: 도구의 화면 글 대신 보일 우리 글.
  - `titles.mjs`: 제목의 꾸밈, 움직임, 글꼴 목록. `film-titles.mjs`: AI의 제목 명령(`add_title`, `edit_title`). 사람이 꾸밈을 눌러 넣은 것과 같은 클립을 만든다.
  - `film-sounds.mjs`: AI의 효과음·음악 명령(`add_sound`, `lay_music`)과, AI가 읽는 표의 소리 목록과 곡마다의 상태(`soundsTable`). 곡은 사람이 음악 탭에서 넣은 것과 같게 깔고(`music-fit.mjs`의 `lay`), 듣기는 그 단계가 써진 뒤에 시작한다(`laid`). "말할 때 음악 줄이기"는 AI 도구 `dip_music`과 파일 메뉴(`dipVideoMusic` → 서버의 `dipMusic`)가 같은 일을 한다.
  - `film-looks.mjs`: AI의 전환·필터 명령. 계산은 도구의 코드(`out/kit/edit-model.mjs`)가 한다.
  - `speech.mjs`: 도구의 "이 PC의 서비스" 자리에 앱의 받아쓰기를 넣고(`hearWith`), AI의 자막 만들기를 처리한다. 음악을 줄이려고 들은 말(`createSpeechHearing`)은 `.vtt`가 아니라 프로젝트의 `.ieum/speech/`에 둔다. 도구는 `.vtt`가 생기면 자막 트랙을 스스로 만들기 때문이다. 나중에 자막을 시키면 들어 둔 말을 쓴다. 들어 둔 말을 읽는 곳(`heardSoFar`)과 클립의 `src`를 파일 경로로 바꾸는 곳(`srcFile`, 도구와 같은 규칙)도 여기 하나다. 소리가 없는 영상은 한 번 들여다보고 "말 없음"으로 기록해 다시 보지 않는다. 실제로 받아 적는 것은 `packages/speech`다.
  - `fast-export.mjs`, `frame-check.mjs`: 내보내기. 컷과 자막, 제목만 있는 구간은 FFmpeg가 파일에서 바로 읽고, 효과가 있는 구간은 숨은 창이 그린다. `title-overlays.mjs`: 제목을 영상에서 떼어 내 투명한 그림으로 얹는다. 가만히 있는 동안은 한 장, 움직이는 동안만 프레임마다 한 장이다.
- `sounds/`: 효과음 목록(`sounds.json`), 효과음 파일과 파형 그림, 음악의 파형 그림. 앱과 함께 실리고(설치본은 `modules/video/sounds`, `IEUM_VIDEO_SOUNDS`) 묶음에는 들지 않는다. 음악 파일은 처음 쓸 때 받아 `<userData>/video/sounds/`(`IEUM_VIDEO_MUSIC`)에 둔다. 묶음 폴더(`video/addon/`) 밖이라 묶음을 새로 받아도 남는다.
- `src/main/`: 탭, 전용 세션, 서버와 주고받기, 숨은 창(`film-page.ts`), 주소 규칙(`video-guard.ts`), 설정에서 추가한 묶음(`addon.ts`: 받기·확인·풀기·지우기), 서버를 끝낼 때(`linger.ts`), 받아쓰기(`speech.ts`: 묻기·받기·멈추기·지우기. 모델과 차례는 `packages/speech`에서 녹음 노트와 함께 쓴다), 음악 받기(`music-fetch.ts`: 목록에 고정한 우리 GitHub 릴리스 주소에서만, 크기와 SHA-256을 확인. 개발 실행에서만 `IEUM_VIDEO_MUSIC_FROM`이 가리키는 이 PC의 폴더에서 가져온다. 설치본은 이 값을 보지 않는다). 껍데기 앱의 메인 번들에 함께 묶인다.
- `src/renderer/`: 편집 화면 틀(iframe), 공용 AI 창, 내보내기 상태 줄, 받아쓰기 질문과 진행(`SpeechStatus.tsx`).

## 지킬 것

- 묶음은 `release.json`에 적힌 크기와 SHA-256이 맞을 때만 푼다. 다 푼 폴더에만 `.ready`가 있고, 없으면 없는 것으로 친다. 사람이 누르지 않았는데 받지 않는다.
- 묶음은 편집 도구(`out/kit`)와 FFmpeg다. `host/`, `src/`는 앱에 실린다. `vendor/video-kit`, `apps/video/library`, `host/library.mjs`·`titles.mjs`·`film-looks.mjs`처럼 `out/kit`을 바꾸는 것을 고치면 배포 뒤에는 새 묶음을 내야 하고, 추가한 사람이 다시 받아야 한다. 효과음과 음악을 자료실에 보이고 음악을 받는 고리(`CHANGES`의 "the app's sounds", "the app's music" 항목)와 음악 맞춤의 고리(사람의 편집에서 맞추기, 그 단계를 되돌리기, 앱의 단계를 화면 기록에 넣기)도 도구를 바꾸므로, 이미 추가한 사람에게는 다음 묶음과 함께 간다. 그 전의 묶음에서는 효과음·음악 탭이 비어 있다. 소리 자체(`sounds/`)는 앱에 실리므로 바꿔도 새 묶음이 필요 없다.
- 효과음과 음악은 CC0로 공개된 녹음이거나 우리가 계산으로 만든 것(`tools/video-sounds/synth.mjs`)만 싣는다. "무료"·로열티 프리·CC BY는 안 된다. AI 생성 서비스(ElevenLabs, Fish Audio 등)의 결과물은 약관상 라이브러리로 배포할 수 없어 쓰지 않는다. 소리마다 출처 페이지, 작가, 원본의 SHA-256을 `sounds.json`에 적는다. 소리를 고치면 `tools/video-sounds/prepare.mjs`로 크기를 다시 맞춘다.
- 음악 맞춤은 사람이 손으로 바꾼 쪽을 덮어쓰지 않는다. 크기(전체 크기, 크기 선, 서서히)를 바꾸면 말할 때 줄이기만, 길이나 자리를 바꾸면 길이 따라가기만 멈춘다. 다른 클립을 겨눈 편집이 음악을 함께 자른 것은 손으로 고친 것이 아니다. 내장 음악은 영상의 그림보다 길어지지 않는다.
- 음악을 줄이려고 말을 들어도 자막 트랙이 생기면 안 된다. 묻지 않은 자막이다.
- 사람의 편집과 그에 따른 음악 맞춤은 화면의 Ctrl+Z 한 번에 함께 돌아가야 한다. 화면은 되돌리기 전에 그 편집의 쓰기가 끝나기를 기다리고, 서버가 실제로 쓴 영상으로 되돌리기를 다시 만든다. 이 고리를 고치면 실제 앱에서 넣은 직후·자른 직후 바로 되돌리기를 다시 본다.
- 서버는 마지막 탭이 닫히고 20초 뒤, 남은 일(내보내기 등)이 없을 때 스스로 끝난다. 새 일을 `ask` 밖에서 시키면 일하는 중에 끝날 수 있다.
- 마이크는 편집 화면의 녹음에만 준다(`isAllowedVideoPermission`). 녹음은 프로젝트의 `assets/`에만 남고 밖으로 나가지 않는다. 카메라와 화면 녹화, 영상 안에 든 웹 페이지의 요청은 거절한다.
- 말소리는 PC 안에서만 받아 적는다(결정 0250). 소리도 받아 적은 글도 바깥 받아쓰기 서비스로 보내지 않는다. 밖으로 나가는 것은 모델을 한 번 받는 요청뿐이고, 사용자가 [받기]를 누른 뒤에만 간다. AI는 `caption_speech` 도구로 같은 일을 시키고, 같은 질문이 뜬다.
- 말소리로 만든 자막은 손대지 않은 동안 컷을 따라 다시 만들어진다. AI의 편집도 자막 줄을 직접 옮기지 않고 같은 일을 시킨 뒤에(`syncSpeechCaptions`) 그 결과까지 한 단계로 기억한다. 따로 옮기면 잘린 말이 자막에 남고, 되돌리기도 막힌다.
- 영상의 시각은 1000분의 1초로 저장된다. 편집 명령의 계산도 그 단위로 한다(`tidy`). 더 잘게 계산하면 자른 자리에 0.001초짜리 조각이 남는다.
- AI에게 영상의 장면과 소리를 보내지 않는다. 클립 표, 자막 글, 소재 파일 이름만 간다. 이것을 바꾸면 `PRIVACY.md`와 첫 연결 안내도 바꿔야 한다.
- 편집 명령 한 묶음은 전부 되거나 하나도 되지 않는다. 사람이 그 사이에 고쳤으면 쓰지 않는다.
- FFmpeg로 바로 읽은 프레임은 화면이 그린 프레임과 견줘서 같을 때만 쓴다(`frame-check.mjs`). 기준값을 풀기 전에 한 프레임 늦음, 색조 5%, 2픽셀 밀림이 여전히 걸리는지 본다.
- 필터가 걸린 소재는 화면을 열기 전에 필터를 입힌 사본을 먼저 만든다(`filteredFootage`). 화면이 먼저 열리면 그리는 도중에 사본으로 바뀌면서 전환 모양이 사라진다.
- FFmpeg의 영상 → RGB 빠른 변환은 폭이 16의 배수가 아니면(1080 세로 영상) 오른쪽 몇 픽셀을 검게 남긴다. RGB로 바꿀 때는 `accurate_rnd+full_chroma_int`를 쓴다.

## 실행과 시험

```
npm run build -w @genoffice/video && npm run build -w @genoffice/shell
node tools/video-trial.mjs <폴더>          # 설치된 앱과 따로 된 설정·프로젝트로 띄운다(--build면 먼저 다시 빌드)
IEUM_VIDEO=1 npx electron apps/shell      # 직접 띄울 때. IEUM_VIDEO_KIT(다른 도구 폴더), IEUM_VIDEO_LIBRARY,
                                          # IEUM_VIDEO_FFMPEG, IEUM_VIDEO_TRACE=1은 선택
npm test -w @genoffice/video
node vendor/video-kit/pack.mjs            # 추가할 묶음을 만든다. 개발 실행의 설정에 [추가]가 생긴다(--quick은 빠르게)
```

시험 창을 화면 밖에 두면 Windows가 가려진 창으로 보아 편집 화면이 멈춘다. `--disable-features=CalculateNativeWinOcclusion`을 준다.
