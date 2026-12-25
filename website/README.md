# arot-office 다운로드 홈페이지

[arot-office.web.app](https://arot-office.web.app/)은 Firebase Hosting의 정적 사이트입니다. 사이트에는 설치 파일이나 인증 정보가 없습니다. 홈페이지의 다운로드 버튼과 앱의 자동 업데이트는 같은 공개 GitHub 저장소를 사용합니다.

## 앱 버전 올리기

[릴리스 절차](../README.md#새-버전-배포)에 따라 세 가지 설치 파일을 모두 올린 뒤 최신 정식 버전으로 지정하세요. 태그는 `vX.Y.Z` 형식입니다.

- Windows x64 — `arot-office-Setup-X.Y.Z-x64.exe`
- Apple Silicon — `arot-office-X.Y.Z-arm64.dmg`
- Intel Mac — `arot-office-X.Y.Z-x64.dmg`

페이지를 열면 GitHub의 `releases/latest`를 조회합니다. 열어 둔 페이지에서도 약 5분 간격으로 확인합니다. 초안과 사전 릴리스, 중복 또는 누락된 파일, 이름이나 주소가 일치하지 않는 파일은 직접 연결하지 않습니다. 조회가 안 될 때 버튼은 GitHub의 최신 릴리스 목록을 엽니다. 배포된 페이지의 앱 버전 변경에는 별도 작업이 필요 없습니다.

## 홈페이지 자체 수정하기

- 홈페이지 파일은 `public/`에 있으며 별도 빌드 단계가 없습니다. 웹 글꼴은 프로젝트의 Pretendard Variable에서 필요한 문자만 남긴 Arot Site Sans입니다. 새 문자는 시스템 글꼴로 보완됩니다. [글꼴 라이선스](public/font-license.txt)를 유지하세요.
- 저장소 루트에서 `python -m http.server 5013 --bind 127.0.0.1 --directory website/public`을 실행하고 다른 터미널에서 `node website/test/browser.cjs`로 두 화면 크기와 릴리스 응답을 검사합니다. Playwright와 Chrome을 사용합니다.
- `website` 폴더에서 `firebase deploy --project arot-office --only hosting`으로 웹 파일만 배포합니다.
- 저장소 루트에서 `node website/test/live.cjs`로 공개 사이트의 다운로드를 확인합니다. 이 검사는 파일명을 확인한 다음 다운로드를 취소합니다. 전체 설치 파일의 해시를 확인하려면 `node tools/arot-update-feed.cjs --all`을 사용합니다.
