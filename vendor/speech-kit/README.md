# vendor/speech-kit — 말을 받아 적는 프로그램

녹음 노트와 영상 편집기의 자동 자막이 함께 쓴다(`packages/speech`). PC 안에서만 돌고, 소리를 밖으로 보내지 않는다. 이 폴더에는 프로그램 코드를 두지 않는다. 판과 해시만 둔다(결정 0250, 0261).

| 파일          | 내용                                                                                               |
| ------------- | -------------------------------------------------------------------------------------------------- |
| `kit.json`    | 공통 패키지, 말소리 찾는 모델(`detector`), 운영체제별 패키지, 주소, 무결성 해시, 뺄 목록(`remove`) |
| `prepare.mjs` | 빌드 단계. `packages/speech/out/kit/<운영체제>-<칩>/`에 놓는다(Windows 약 17MB)                    |
| `licenses/`   | 말소리 찾는 모델과, 앱이 나중에 받는 두 모델의 라이선스와 고지. 묶음에 함께 들어간다               |
| `.cache/`     | 내려받은 묶음. git에 넣지 않는다                                                                   |

- 프로그램은 transcribe.cpp(npm `transcribe-cpp`, MIT)이고, 그것이 쓰는 `koffi`(MIT)와 말소리를 찾는 작은 모델 Silero VAD 6.2(MIT, 1.2MB)가 함께 든다.
- `npm run build -w @genoffice/video`가 부른다. 같은 설정으로 만든 결과가 있으면 아무것도 하지 않는다. 해시가 다르거나 프로그램이 떠지지 않으면 빌드가 실패한다.
- 다른 칩의 설치본을 함께 만들 때는 `--platform darwin --arch arm64`처럼 준다. 이때는 프로그램을 띄워 보지 않는다.
- `kit.json`에 없는 운영체제에서는 아무것도 놓지 않는다. 그러면 앱이 "이 기기에서는 글로 옮길 수 없다"로 본다.

## 빼는 것

- 그래픽 칩으로 계산하는 부분(`ggml-vulkan`)을 뺀다. 43MB인데, 내장 그래픽에서 CPU와 걸린 시간이 거의 같았다(6분을 19초와 22초).
- `koffi`의 `src/`는 실행할 때 읽으므로 빼지 않는다.

## 모델

큰 모델 둘은 여기에 없다. 처음 쓸 때 물어보고 한 번 받는다. 파일, 주소, 해시는 `packages/speech/src/models.ts`에 있다. 받아쓰기는 Cohere Transcribe 2 Nano(Apache-2.0, 386MB), 화자 나누기는 Nemotron 3 Diarization(OpenMDW-1.1, 109MB)이다. 둘 다 이 프로그램이 읽는 꼴로 바꿔 올린 것이고, 올린 사람이 파일을 바꿔도 같은 것을 받도록 커밋과 해시를 함께 고정한다. `licenses/`의 화자 모델 원문은 같은 커밋에서 가져왔다.

## 알아 둘 것

- Windows에서는 Visual C++ 재배포 패키지 14.40 이상이 있어야 한다. 그보다 낮으면 프로그램이 오류 없이 꺼진다. 설치본은 엔진 옆에 런타임 DLL 셋을 함께 싣는다(`apps/shell/voice-packaging.cjs`).
- 받아 적는 일은 따로 띄운 프로세스(`packages/speech/host/run.mjs`)에서 한다. 여기서 죽어도 앱은 그대로다.

## 판 올리기

1. `kit.json`의 판, 주소, 해시를 함께 바꾼다. 해시는 `npm view <이름>@<판> dist.integrity`로 본다. 운영체제별 패키지의 판은 `transcribe-cpp`와 같아야 한다.
2. `node vendor/speech-kit/prepare.mjs` 뒤에 `npm test -w @genoffice/speech`와 `npm test -w @genoffice/video`, 그리고 `packages/speech/scripts/check-models.ts`.
3. 앱에서 한국어 영상의 자막을 만들어 시각과 글이 맞는지 본다.
