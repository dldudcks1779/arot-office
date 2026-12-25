# 0232. 설치본에 공용 Python 하나를 싣는다

- 날짜: 2026-12-08
- 상태: 확정(저장소 주인이 싣기와 꾸러미 범위, 에이전트 창의 순서를 정함)
- 관련 결정: 0131(공개 문서 스킬 넷, 이 결정이 일부를 바꾼다), 0032(에이전트 모드), 0233(한글 고수 기본 스킬), 0234(일반 AI 창의 한글 고수 만들기)

## 맥락

결정 0131은 "앱은 Python이나 LibreOffice를 싣지 않고 설치해 주지도 않는다"였다. 에이전트 창의 `docx`·`pptx`·`xlsx`·`pdf` 스킬은 사용자 PC의 Python으로 돌았고, 없으면 그 단계가 실패했다.

2026-12-08 저장소 주인이 에이전트 창에서 외부 한글 문서 스킬 한글 고수(hangeul-gosu)를 시험했다. 결과물이 한컴 한글과 이음오피스에서 같게 보였고, 지금 한글 스킬보다 훨씬 낫다고 판단했다(결정 0233). 한글 고수는 Python으로 돈다. 주인은 두 가지를 바랐다.

- 업데이트하면 따로 설치하지 않고 바로 쓴다.
- 인터넷이 막힌 기관 PC(망분리)에서도 쓴다.

## 결정

1. **설치본에 Python 하나를 싣는다.** CPython 3.12.16이다. python-build-standalone 릴리스 20261201의 `install_only_stripped` 판을 쓴다. 대상은 Windows x64, macOS arm64·x64, Linux x64다.
2. **꾸러미는 정해 둔 것만 넣는다.**
   - 한글 고수가 쓰는 9개: Pillow, lxml, resvg-py, qrcode, numpy, olefile, pypdf, xlrd, python-hwpx.
   - 기본 스킬 `docx`·`pptx`·`xlsx`·`pdf`의 스크립트와 안내문이 쓰는 것: defusedxml, openpyxl, pdfplumber, pypdfium2, reportlab, python-docx, python-pptx, XlsxWriter.
   - 이들이 기대는 꾸러미(cffi, cryptography 등)도 함께 넣는다. 전체 목록과 판은 `apps/shell/build/bundled-python.lock.json`에 있다.
   - **pandas와 markitdown은 넣지 않는다**(주인 결정, 2026-12-08). 둘만으로 설치 파일이 약 26MB 커진다. 필요하면 에이전트 창에서 AI가 따로 설치를 시도한다.
   - LibreOffice·pandoc·Poppler처럼 Python 꾸러미가 아닌 프로그램은 넣지 않는다.
3. **판과 해시를 고정한다.** 런타임 묶음은 주소와 SHA-256으로, 꾸러미는 판과 해시로 고정한다. 꾸러미는 `--no-deps --require-hashes --only-binary`로 넣는다. 준비는 `tools/prepare-bundled-python.mjs`가 하고, 결과(`apps/shell/python-runtime/<운영체제>-<CPU>`)를 설치본의 `resources/python`에 복사한다. pip, C 헤더, Tcl/Tk, 시험 폴더, 바이트코드 캐시는 뺀다. macOS·Linux에서는 `_dbm` 모듈(Berkeley DB)도 뺀다.
4. **크기.** Windows에서 압축 약 34MB, 풀면 약 136MB다.
5. **앱은 이 Python을 내려받거나 설치하지 않는다.** 설치본에 든 것만 쓴다. 터미널 PATH에 올리지 않는다. 에이전트 세션과 앱 내부에서만 쓴다.
6. **실행마다 자체 점검을 한다.** 앱이 켜질 때 배경에서 필수 꾸러미 9개(`lxml`, `PIL`, `numpy`, `resvg_py`, `hwpx`, `pypdf`, `docx`, `pptx`, `openpyxl`)를 import해 본다. 제한 시간은 90초다. 결과는 그 실행 동안 바뀌지 않는다. 스킬 목록, 도구 노출, 에이전트 세션 환경은 점검이 끝나기를 기다렸다가 같은 결과를 쓴다.
   - 통과하지 못하면 "쓸 수 없음"이다. 백신이 격리했거나, 그 운영체제판에 넣지 못했거나, 파일이 깨진 경우다. 이때는 결정 0233의 대체 스킬이 돌아온다.
   - `IEUM_BUNDLED_PYTHON_OFF=1`이면 점검 없이 "쓸 수 없음"이다. 시험용이다.
7. **에이전트 창에서는 내장 Python이 먼저다**(주인 선택). 점검을 통과했으면 Claude·Codex·Antigravity 세션의 PATH 맨 앞에 Python 폴더를 둔다. 그래서 `python`·`python3`이 내장 Python을 가리킨다. Windows에는 `python3.exe` 사본을, macOS·Linux에는 `python`·`python3` 링크를 둔다. Windows의 `py` 실행기는 PATH를 따르지 않으므로 바꾸지 않는다. PC에 따로 설치한 Python의 꾸러미는 에이전트 창에서 보이지 않아도 된다(주인이 받아들임). 보안 쪽 규칙은 `docs/security.md`의 "에이전트 모드"에 있다.
8. **Windows 설치본은 Python 없이 만들지 않는다.** 준비가 실패하면 패키징이 멈춘다. `IEUM_ALLOW_NO_PYTHON=1`을 주면 경고와 함께 Python 없이 만든다. macOS·Linux는 준비가 실패하면 경고를 내고 Python 없이 만든다(주인 선택). 그 판은 대체 동작으로 돈다.
9. **macOS에서는 서명을 확인한다.** 패키징의 서명 단계가 Python의 모든 Mach-O 파일에 서명한다. 서명 뒤 검사가 파일마다 서명(배포판은 Developer ID와 강화 런타임)을 확인하고, 하나라도 빠지면 빌드가 실패한다. Mac 빌드 워크플로는 Python의 CPU 종류도 확인한다.
10. **고지.** `NOTICE`의 "Bundled Python runtime"에 Python과 넣은 꾸러미의 라이선스를 모두 적는다.

## 버린 대안

- **처음 쓸 때 내려받기.** 설치본은 작아진다. 그러나 망분리 PC에서 실패한다. 배경에서 스스로 내려받지 않는다는 규칙과도 맞지 않는다.
- **0131을 그대로 두기.** 사용자 PC에 Python과 꾸러미가 있어야 한다. "업데이트하면 바로"가 되지 않는다.
- **한글 고수 엔진을 앱 언어(TypeScript)로 옮기기.** 일이 너무 크다. 원 저장소가 바뀔 때 따라가기도 어렵다.
- **pandas·markitdown까지 넣기.** 설치 파일이 약 26MB 더 커진다. 기본 스킬이 꼭 쓰지는 않는다.

## 결과

- 설치본이 Windows 기준 압축 약 34MB 커진다.
- 결정 0131의 "앱은 Python을 싣지 않는다"는 이 결정으로 바뀐다. LibreOffice·pandoc·Poppler는 여전히 싣지 않는다.
- 패키징할 때 대상마다 처음 한 번은 인터넷이 있어야 한다(런타임 묶음과 꾸러미를 받는다). 같은 고정 파일로 다시 만들면 받지 않는다. 절차는 `docs/operations.md`의 "내장 Python"에 있다.
- 사람이 확인할 것(`docs/tracking/status.md`): Mac CI의 서명·공증, Mac·Linux 실기 동작, macOS 12의 pypdfium2, Windows SmartScreen·백신의 `python.exe` 처리.
- 시험: `apps/shell/tests/bundled-python.test.ts`, `apps/shell/tests/agent/agent-command-env.test.ts`, `packages/ai-provider/tests/agent-session-command-env.test.ts`.
