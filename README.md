<!-- Modified for arot-office from IeumOffice / GenOffice (Apache-2.0). -->

# arot-office

Windows x64와 macOS에서 네 종류의 문서를 한 창에 열고 편집하는 데스크톱 앱입니다. 홈에서 새 문서를 만들거나 파일을 창에 끌어 놓으세요. 일반 문서 편집은 오프라인에서도 가능합니다.

[공식 홈페이지에서 다운로드](https://arot-office.web.app/) · [GitHub 릴리스](https://github.com/dldudcks1779/arot-office/releases/latest) · [설치와 사용 안내](사용%20안내.md) · [개인정보 처리 안내](PRIVACY.md)

**1.2.0부터 GitHub 로그인 없이 업데이트할 수 있습니다.** 1.0.0 또는 1.1.0을 사용 중이라면 최신 설치 파일로 한 번 직접 설치하세요. 1.1.0에서 업데이트 전용으로 발급한 개인용 액세스 토큰은 [GitHub 토큰 관리](https://github.com/settings/personal-access-tokens)에서 폐기하세요.

Windows 배포 인증서 서명, Apple Developer ID 서명과 공증이 없는 빌드입니다. Mac 앱에는 임시 서명만 있습니다. 운영체제가 설치나 실행을 차단할 수 있습니다.

## 지원 문서

| 편집기 | 열기 | 문서 저장 |
| --- | --- | --- |
| 한글 문서 | HWP, HWPX | HWPX |
| 스프레드시트 | XLS, XLSX | XLSX |
| 프레젠테이션 | PPT, PPTX | PPTX |
| 워드 문서 | DOC, DOCX | DOCX |

구형 파일은 원본을 유지하고 같은 폴더에 새 형식으로 저장합니다. 같은 파일명이 있으면 번호를 붙입니다. 기존 문서를 연 뒤 처음 덮어쓰기 전에 백업을 만듭니다. 복잡한 문서의 레이아웃, 글꼴, 매크로와 일부 개체는 원본과 달라질 수 있으므로 원본을 보관하세요.

## 자동 업데이트

**홈 → 설정 → 업데이트**에서 현재 버전과 진행 상황을 확인할 수 있습니다. 자동 업데이트는 기본으로 켜져 있습니다. 앱을 시작하고 약 12초 뒤, 이후 6시간마다 [공개 저장소의 최신 정식 릴리스](https://github.com/dldudcks1779/arot-office/releases/latest)를 확인합니다. 새 버전이 있으면 기기에 맞는 파일을 받아 크기와 SHA-256을 확인한 뒤 앱을 정상 종료할 때 설치합니다.

바로 설치하려면 작업을 저장하고 **다시 시작 및 설치**를 누르세요. 자동 업데이트를 꺼 두면 **지금 확인**으로 새 버전을 받은 뒤 **다시 시작 및 설치**를 눌러야 적용됩니다. [업데이트 문제 해결](사용%20안내.md#자동-업데이트)에서 설치 실패 시 대처 방법을 확인하세요.

## 새 버전 배포

[홈페이지](website/README.md)는 GitHub의 최신 정식 릴리스에서 아래 이름의 설치 파일 세 개를 자동으로 연결합니다. 앱 버전을 올릴 때 홈페이지를 다시 배포할 필요가 없습니다.

1. `apps/shell/package.json`과 루트 `package-lock.json`의 `apps/shell` 버전을 함께 올립니다. 예를 들어 1.2.1로 변경한 뒤 같은 커밋에서 세 설치 파일을 빌드합니다.
2. [릴리스 작성](https://github.com/dldudcks1779/arot-office/releases/new)에서 해당 커밋에 `v1.2.1`처럼 `v`와 숫자 세 부분으로 태그를 붙입니다. 설치 파일 이름의 버전도 태그와 일치해야 합니다.
   - `arot-office-Setup-1.2.1-x64.exe`
   - `arot-office-1.2.1-arm64.dmg`
   - `arot-office-1.2.1-x64.dmg`
3. 세 파일을 모두 올리고 각 파일의 크기와 SHA-256을 빌드 결과와 대조합니다. **Set as the latest release**를 선택하고 정식 게시합니다. 초안과 사전 릴리스는 자동 업데이트 대상에서 제외됩니다.

업데이트 클라이언트는 공개 상태의 `dldudcks1779/arot-office`와 저장소 ID를 확인합니다. 최신 정식 릴리스가 현재 버전보다 높을 때만 설치 파일을 받습니다. GitHub에서 제공하는 SHA-256은 다운로드한 파일이 등록된 파일과 일치하는지 확인하는 데 쓰이며 배포자의 신원까지 증명하지는 않습니다. 릴리스 게시 권한을 제한하고 계정을 보호하세요. 이 프로젝트를 포크해 배포한다면 업데이트 대상과 저장소 ID를 먼저 검토하세요.

## 빌드

Node.js 22, Rust stable, Windows MSVC 또는 macOS Xcode 명령줄 도구가 필요합니다. 저장소 루트에서 `npm ci`를 실행하세요. Windows에서는 다음 명령을 PowerShell에서 실행하세요.

~~~powershell
npm.cmd run native:build -w @genoffice/file-parse
foreach ($app in 'hwp','docs','sheets','slides','shell') { npm.cmd run build -w "@genoffice/$app" }
npm.cmd run notices
Push-Location apps/shell
& ..\..\node_modules\.bin\electron-builder.cmd --win --config arot.cjs --publish never
Pop-Location
node tools/arot-smoke.cjs apps/shell/release-arot/win-unpacked/arot-office.exe
~~~

macOS용 두 DMG는 [Mac 빌드 워크플로](.github/workflows/arot-mac.yml)를 `main`에서 수동 실행해 만듭니다. 빌드 결과는 하루 동안 보관합니다. 위의 Windows 빌드 명령과 Mac 워크플로는 설치 파일을 릴리스에 자동 게시하지 않습니다.

## 설치본 검사

[1.1.0 업데이트 검사](업데이트%20검증.md)와 [1.0.0 문서 편집 검사](검증%20결과.md)는 이전 버전의 기록입니다. 현재 버전은 아래 절차로 별도 검사하세요.

Windows에서는 빌드 후 루트에서 아래 명령을 실행하세요. 저장 테스트는 임시 프로필과 공개 예제 사본만 사용합니다. 복구 테스트는 테스트용 프로세스를 비정상 종료한 뒤 다시 실행합니다.

~~~powershell
node tools/arot-smoke.cjs apps/shell/release-arot/win-unpacked/arot-office.exe --drop
node tools/arot-hwp-flow.cjs
node tools/arot-office-formats.cjs
node tools/arot-recovery.cjs
node tools/arot-update-ui.cjs apps/shell/release-arot/win-unpacked/arot-office.exe
~~~

업데이트 화면 검사는 시험용 응답으로 시작 시 자동 확인과 수동 확인, 설정 전환, 네트워크 오류 복구를 검사합니다. 공개 정식 릴리스의 실제 파일은 `node tools/arot-update-feed.cjs --all`로 세 종류 모두 내려받아 검증할 수 있습니다. 이 명령은 설치 파일을 실행하지 않습니다.

Mac에서는 빌드 결과의 보관 기간 안에 [설치본 검사 워크플로](.github/workflows/arot-verify.yml)에 Mac 빌드 실행 ID를 입력하세요. 전체 검사는 Apple Silicon과 Intel Mac에서 각각 앱을 임시 폴더에 복사한 뒤 문서 편집과 업데이트 동작을 확인합니다. [Windows 설치 검사](.github/workflows/arot-win-update.yml)는 공개한 설치 파일의 GitHub 에셋 ID와 빌드한 파일의 SHA-256을 받아 임시 Windows 환경에서 실행합니다.

## 출처와 변경 내역

arot-office는 [IeumOffice](https://github.com/pblsketch/ieumoffice/tree/afa2755a72c1499b60841f8a037d54cdb6e3ef77)를 수정한 독립 배포판입니다. IeumOffice는 Mainfunc, Inc.의 GenOffice를 바탕으로 만든 프로젝트입니다. 원본과 수정본에 적용되는 Apache License 2.0 및 고지는 [LICENSE](LICENSE)와 [NOTICE](NOTICE)를 참고하세요. [원본 안내](README.upstream.md)는 원작의 기능을 설명합니다.

이 배포판에서는 네 편집기 구성, 한국어 홈과 문서 탭, 파일 열기와 저장, 백업과 복구, 앱 식별자와 아이콘, 설치 파일, 업데이트 및 검증 절차를 수정했습니다. 한글 문서 편집기는 [rhwp](https://github.com/edwardkim/rhwp)의 MIT 라이선스 코드를 사용합니다.

본 제품은 한컴의 HWP 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.

arot-office는 원작 개발자, 한글과컴퓨터 및 Microsoft와 독립적으로 배포하며 이들의 후원이나 보증을 받지 않습니다. 상표는 각 소유자에게 귀속됩니다. 소프트웨어는 현 상태로 제공하며 모든 문서의 호환성이나 특정 용도에 적합함을 보증하지 않습니다.
