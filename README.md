# arot-office

Windows x64와 macOS용 개인 문서 편집기입니다. 홈에서 편집기를 고르거나 파일을 창에 끌어 놓으세요.

| 편집기 | 열기 | 문서 저장 |
| --- | --- | --- |
| 한글 | HWP, HWPX | HWPX |
| Excel | XLS, XLSX | XLSX |
| PowerPoint | PPT, PPTX | PPTX |
| Word | DOC, DOCX | DOCX |

구형 파일은 원본을 유지하고 같은 폴더에 새 형식으로 저장합니다. 같은 파일명이 있으면 번호를 붙입니다. 기존 문서를 덮어쓰기 전에 백업을 만듭니다. 복잡한 문서의 레이아웃, 글꼴, 매크로와 일부 개체는 원본과 달라질 수 있으므로 원본을 보관하세요.

[사용 안내](사용%20안내.md)에서 설치 파일 선택, 단축키, 백업 사본을 여는 방법과 호환성 제한을 확인할 수 있습니다.

## 빌드

Node.js 22, Rust stable, Windows MSVC 또는 macOS Xcode 명령줄 도구가 필요합니다. 루트에서 npm ci를 실행하세요. Windows에서는 다음 명령을 PowerShell에서 실행하세요.

~~~powershell
npm.cmd run native:build -w @genoffice/file-parse
foreach ($app in 'hwp','docs','sheets','slides','shell') { npm.cmd run build -w "@genoffice/$app" }
npm.cmd run notices
Push-Location apps/shell
& ..\..\node_modules\.bin\electron-builder.cmd --win --config arot.cjs --publish never
Pop-Location
node tools/arot-smoke.cjs apps/shell/release-arot/win-unpacked/arot-office.exe
~~~

macOS 빌드와 검증은 .github/workflows/arot-mac.yml에 있습니다. 비공개 저장소에서 수동 실행합니다. 배포용 인증서 및 Apple 공증은 포함하지 않습니다. 이전 프로젝트의 워크플로는 docs/upstream-workflows에 참고용으로 보관했습니다.

## 설치본 검사

[버전 1.0.0 검증 결과](검증%20결과.md)에서 운영체제별 통과 범위와 미확인 항목을 볼 수 있습니다.

Windows에서는 빌드 후 루트에서 아래 명령을 실행하세요. 저장 테스트는 임시 프로필과 공개 예제 사본만 사용합니다. 복구 테스트는 테스트용 프로세스를 비정상 종료한 뒤 다시 실행합니다.

~~~powershell
node tools/arot-smoke.cjs apps/shell/release-arot/win-unpacked/arot-office.exe --drop
node tools/arot-hwp-flow.cjs
node tools/arot-office-formats.cjs
node tools/arot-recovery.cjs
~~~

Mac에서는 비공개 빌드의 보관 기간 안에 arot-verify.yml 워크플로를 수동 실행하고 해당 빌드의 실행 ID를 입력합니다. Apple Silicon, Intel 두 환경에서 DMG를 마운트하고, 앱을 임시 폴더에 복사한 뒤 편집 및 저장을 검사합니다. Windows에서 프로젝트를 다시 빌드할 때 기존 실행본은 먼저 종료하세요.

## 출처와 변경 내역

[pblsketch/ieumoffice](https://github.com/pblsketch/ieumoffice/tree/afa2755a72c1499b60841f8a037d54cdb6e3ef77)를 바탕으로 개인용으로 수정했습니다. GenOffice의 Apache-2.0 라이선스와 고지를 유지합니다. 원본 설명은 README.upstream.md, 라이선스와 고지는 LICENSE 및 NOTICE에서 확인할 수 있습니다.

arot-office 변경 사항은 네 가지 편집기 구성, 한국어 시작 화면과 문서 탭, 앱 식별자와 아이콘, 구형 문서 열기, 저장 형식과 백업, 전용 설치 및 검증 절차입니다. 제품명은 호환 문서 종류를 나타내며 각 회사의 공식 제품이 아닙니다.
