# 새 버전 내는 절차 (Windows, Mac, Linux)

이음오피스(IeumOffice)의 새 버전을 만들어 GitHub에 올리는 순서입니다. 위에서부터 차례대로 하면 됩니다.

설치된 앱은 공개 저장소 `pblsketch/ieumoffice`의 **릴리스(Releases)** 를 보고 스스로 업데이트합니다. 그래서 "새 버전을 낸다"는 것은 설치 파일을 만들어 그 저장소의 릴리스에 올리는 일입니다. 따로 운영하는 서버나 비밀 키는 없습니다.

저장소는 2026-11-08에 `pblsketch/openoffice`에서 지금 이름으로 바뀌었습니다. 그 전에 설치한 앱은 옛 이름으로 업데이트를 묻고 GitHub가 새 이름으로 넘겨주므로, `pblsketch/openoffice`라는 저장소를 새로 만들지 않습니다. 새로 만들면 옛 앱이 업데이트를 받지 못합니다.

> **에이전트에게 맡길 때.** Claude Code 같은 에이전트로 릴리스를 맡기면 `.claude/skills/release-ieumoffice/SKILL.md`를 함께 읽게 합니다. 승인 없이는 게시하지 않는 규칙, 릴리스 본문 윤문, 업데이트 창 확인 절차가 그 스킬에 있습니다.

> **"확인 필요" 표시에 대하여.** 이 문서는 저장소의 설정과 스크립트, 업데이트 라이브러리(electron-updater 6.8.9, electron-builder 26.15.3)의 실제 코드를 읽고 일부는 직접 실행해 확인한 내용으로 썼습니다. 다만 문서를 쓰는 시점에는 릴리스가 하나도 없어서, 설치 파일을 끝까지 만들어 올리고 실제로 업데이트되는지까지는 해 보지 못했습니다. 그런 부분은 **확인 필요**라고 적어 두었습니다. 첫 릴리스 때 직접 확인하고, 확인한 뒤에는 표시를 지워 주세요.

---

## 1. 공개 배포 전에 약관 확인

### Anthropic 상업 약관(Commercial Terms)에 동의했는지 확인

- 약관: <https://www.anthropic.com/legal/commercial-terms>
- 이 앱은 사용자 PC에 설치된 Claude Code를 실행해서 AI 기능을 제공합니다. 그런 제품을 다른 사람에게 배포하는 것에 대한 약관 동의는 **개발자 본인의 의무**이고, 코드로 대신할 수 없습니다. 그래서 매번 이 항목을 가장 먼저 확인합니다.
- 동의하지 않았다면 여기서 멈춥니다. 아래 단계로 넘어가지 않습니다.

### Google Antigravity 약관이 바뀌지 않았는지 확인

- 약관: <https://antigravity.google/terms/>, FAQ: <https://antigravity.google/docs/faq>
- 남용 금지 조항("Do not abuse, harm, …")이 고치지 않은 `agy`를 ACP로 감싸는 제3자 UI를 여전히 허용하는지 봅니다. 이 조항은 2026-11-30과 12-01 사이에 금지에서 허용으로 바뀐 적이 있습니다(결정 0192).
- 달라졌으면 여기서 멈추고 결정 0192와 견줍니다.

### GitHub Copilot 연결을 배포해도 되는지 확인

- 처음 배포하기 전에 저장소 주인이 [GitHub Copilot 약관](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features)과 [Copilot CLI 문서](https://docs.github.com/en/copilot)를 읽고, 고치지 않은 CLI를 다른 프로그램이 ACP로 부르는 것이 여전히 되는지 봅니다(결정 0267).
- 달라졌으면 여기서 멈춥니다.

## 2. 준비물 확인 (처음 한 번, 그리고 PC가 바뀌었을 때)

| 필요한 것          | 확인 방법                                                                                 |
| ------------------ | ----------------------------------------------------------------------------------------- |
| Node.js와 npm      | 터미널에서 `node --version`, `npm --version` (이 문서는 Node 24, npm 11에서 확인했습니다) |
| 저장소의 부품 설치 | 저장소 폴더에서 `npm ci` 를 한 번 실행해 둔 상태                                          |
| Rust (`cargo`)     | 터미널에서 `cargo --version`                                                              |
| Windows 10/11 SDK  | `C:\Program Files (x86)\Windows Kits\10\UnionMetadata` 폴더가 있는지                      |

**Rust는 PATH에 있어야 합니다.** 엑셀 처리 프로그램을 Rust로 만들기 때문입니다. `cargo --version`이 "찾을 수 없다"고 나오면, 빌드할 터미널에서 먼저 아래를 실행합니다(이 PC에서는 Rust가 설치되어 있어도 PATH에는 없었습니다).

```powershell
# PowerShell
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
```

```bash
# Git Bash
export PATH="$HOME/.cargo/bin:$PATH"
```

Windows SDK는 스캔 문서 글자 인식 도우미(`win-ocr.exe`)를 만들 때 쓰입니다. 없으면 설치 파일 만들기가 "install the Windows 10/11 SDK"라는 메시지와 함께 멈춥니다.

## 3. 버전 번호 올리기

버전 번호는 **`apps/shell/package.json`의 `"version"`** 한 곳에서 정해집니다. 앱의 "정보" 화면에 보이는 버전, 설치 파일 이름, 업데이트 판단이 모두 이 값을 씁니다.

1. `apps/shell/package.json`을 열어 `"version"`을 새 번호로 바꿉니다. 예: `"0.11.0"` → `"0.11.1"`.
2. `package-lock.json`에서 `"apps/shell": {` 바로 아래의 `"version"`도 같은 번호로 바꿉니다. (이 값은 앱 동작에는 쓰이지 않지만, 맞춰 두지 않으면 다음에 `npm install`을 할 때 파일이 저절로 바뀌어 헷갈립니다.)
3. 바꾼 두 파일을 커밋하고 GitHub에 올립니다(push). 릴리스의 태그가 이 커밋을 가리키게 하기 위해서입니다.

지켜야 할 것:

- 번호는 `숫자.숫자.숫자` 모양이어야 합니다(예: `0.11.1`, `1.0.0`). 베타 버전만 뒤에 `-beta.1`처럼 붙일 수 있습니다(9번). 다른 모양이면 업데이트 확인이 실패합니다.
- **반드시 이전 릴리스보다 큰 번호**여야 합니다. 같거나 작으면 설치된 앱이 "새 버전 없음"으로 봅니다. 한 번 올린 번호는 다시 쓰지 않습니다.
- 저장소 맨 위 `package.json`의 `"version"`(`0.1.0`)은 앱 버전과 관계없습니다. 건드리지 않습니다.
- 앱에 함께 들어가는 터미널 명령어가 알려 주는 버전은 설치 파일을 만들 때 앱 버전에 맞춰 자동으로 다시 만들어집니다. 따로 할 일이 없습니다.

## 4. 설치 파일 만들기

**GitHub Actions로 만들기 (권장, 결정 0056).** Mac·Linux처럼 GitHub의 Windows 빌드 기계가 만들고, 설치 파일과 `latest.yml`에 "이 저장소의 이 커밋에서 만들었다"는 출처 증명을 붙입니다. 사용자는 `gh attestation verify IeumOffice-Setup-<버전>.exe --repo pblsketch/ieumoffice`로 확인할 수 있습니다. 저장소 이름을 바꾸기 전(0.12.11까지)에 낸 파일의 증명에는 옛 이름이 적혀 있어서, 새 이름으로 맞지 않으면 `--repo pblsketch/openoffice`로 확인합니다.

1. 6번대로 릴리스를 **본문만으로** 먼저 공개합니다. 프리릴리스를 거치지 않고 바로 정식 공개합니다("Set as a pre-release"는 체크하지 않고 "Set as the latest release"를 체크). 파일은 아직 올리지 않습니다. 파일이 붙기 전까지 설치된 앱은 받을 것이 없다고 보고 조용히 넘어가고, 사이트의 내려받기 버튼은 릴리스 페이지로 갑니다.
2. **Actions** 탭 → **Windows build** → **Run workflow**에서 가지는 `main`, **release_tag** 칸에 그 태그(예: `v0.12.4`)를 적고 실행합니다.
3. 빌드, 검사(묶인 프로그램, `latest.yml`의 버전과 파일 이름, **서명이 없는지**), 창 없는 내보내기 시험이 모두 통과하면 설치 파일, `.blockmap`, `latest.yml`이 그 릴리스에 저절로 붙습니다. 이 순간부터 모든 사용자에게 나갑니다. 빌드한 버전과 태그가 다르면 붙이지 않고 멈춥니다.
4. 릴리스 페이지에서 세 파일이 붙었는지 보고, 5번대로 설치본을 확인합니다. 옛 버전이 설치된 PC가 있으면 ☰ → **업데이트 확인…** 으로 업데이트가 끝까지 되는지도 봅니다. 문제가 보이면 10번을 따릅니다.

빌드나 검사가 실패해 파일이 하나도 붙지 않았다면, 그 릴리스와 태그를 지워 직전 릴리스가 다시 "최신"이 되게 하고 고친 뒤 처음부터 다시 합니다. 받은 사람이 없으므로 같은 번호를 다시 써도 됩니다.

### Microsoft Store 업데이트

정식 릴리스 때 위의 **Windows build**에 태그를 한 번 입력합니다. EXE가 붙은 뒤 같은 빌드에서 만든 x64 MSIX를 이음오피스(`9N4S71CQXZWH`) 심사에 제출합니다. 예를 들어 `v0.14.2`는 `0.14.2.0`입니다. 최신 정식 릴리스의 태그와 실행한 커밋이 같아야 합니다. PR, 베타, 태그 없는 빌드는 제출하지 않습니다. GitHub 릴리스만 만들거나 수동으로 EXE만 올려도 스토어에 전송되지 않습니다.

**최초 연결**

1. GitHub 저장소 Settings → Environments에서 `microsoft-store`를 만들고 Deployment branches and tags를 **Selected branches and tags**로 설정합니다. 브랜치 `main`만 허용합니다.
2. [Partner Center에 연결된 Microsoft Entra 테넌트](https://learn.microsoft.com/windows/apps/publish/msstore-dev-cli/github-actions)에 배포 전용 앱을 등록합니다. Partner Center의 사용자 관리에서 이 앱에 Manager 역할을 부여합니다.
3. Entra 앱의 페더레이션 자격 증명에 발급자 `https://token.actions.githubusercontent.com`, 대상 `api://AzureADTokenExchange`, 주체 `repo:pblsketch@239486537/ieumoffice@1416407565:environment:microsoft-store`를 등록합니다. 이 저장소는 [숫자 ID가 포함된 주체](https://docs.github.com/en/actions/reference/security/oidc)를 씁니다. 이름을 바꾸면 `gh api repos/pblsketch/ieumoffice/actions/oidc/customization/sub`의 `sub_claim_prefix`를 다시 확인합니다.
4. GitHub의 위 환경 변수에 디렉터리 ID를 `MSSTORE_TENANT_ID`, 애플리케이션 ID를 `MSSTORE_CLIENT_ID`로 등록합니다. 장기 키는 필요 없습니다.
5. **Windows build**를 `main`에서 태그 없이 **check_store**만 켜서 실행합니다. 로그의 기존 스토어 버전을 확인합니다. 이 검사는 제출을 생성하지 않습니다.

**확인과 복구**

- 두 환경 변수가 모두 비어 있으면 심사 요청을 건너뛰고 작업 요약에 경고를 남깁니다. 연결 후에는 `Store accepted the submission` 로그로 심사 요청 접수를 확인합니다. 승인 후 바로 게시하도록 요청하며, 실제 게시 여부는 Partner Center에서 확인합니다. 기존 EXE 사용자는 기존 앱 업데이트를, 스토어 설치자는 Microsoft Store 업데이트를 받습니다.
- 스토어만 실패하면 이미 올라간 GitHub 릴리스와 태그를 유지합니다. 기존 초안이나 심사 중인 제출은 자동으로 삭제하지 않습니다. 제출 ID가 기록됐다면 Partner Center에서 해당 건부터 확인합니다. 초안이 없고 아직 게시되지 않았다면 연결을 고친 뒤 실패한 제출 작업만 다시 실행합니다.
- 빌드 결과의 `ieumoffice-store-x64`에 있는 MSIX는 14일간 보관합니다. 필요하면 Partner Center에서 같은 제품의 업데이트에 수동으로 제출합니다. 서명 전 MSIX는 홈페이지에 올리지 않습니다.

### Windows 빌드 설정

**Google 드라이브 클라이언트.** 세 빌드(Windows·macOS·Linux)는 저장소 secrets의 `GENOFFICE_GOOGLE_CLIENT_ID`와 `GENOFFICE_GOOGLE_CLIENT_SECRET`을 앱 빌드와 묶기 단계에 넘깁니다(결정 0033, 0085). 두 값이 없으면 빌드는 그대로 끝나지만 설치본에 드라이브 기능이 빠집니다. 값은 저장소 주인이 `gh secret set GENOFFICE_GOOGLE_CLIENT_ID --repo pblsketch/ieumoffice`처럼 직접 넣고, 커밋이나 로그에 남기지 않습니다.

release_tag를 비워 두면 결과물(`ieumoffice-windows-x64`)만 남습니다. **처음 한 번은 이렇게 돌려** 내려받은 설치 파일이 손으로 만든 것과 똑같이 설치되고 동작하는지 확인합니다. _(확인 필요: 이 워크플로는 아직 Actions에서 돌려 보지 않았습니다. 첫 실행에서 확인한 뒤 이 표시를 지워 주세요.)_

Actions를 쓸 수 없을 때는 아래처럼 이 PC에서 만듭니다. 이렇게 올린 파일에는 출처 증명이 없습니다.

저장소 맨 위 폴더에서, 2번의 Rust PATH 설정을 한 **같은 터미널**로 아래 세 가지를 순서대로 실행합니다.

**(1) 엑셀 처리 프로그램을 먼저 만듭니다.**

```powershell
npm run native:build -w @genoffice/sheets
```

**(2) 만든 파일을 설치 파일 도구가 찾는 자리에 복사합니다.**

Windows에서 만들면 결과가 `target\release`에 생기는데, 설치 파일 도구는 `target\x86_64-pc-windows-gnu\release`에서 찾습니다. 복사해 두지 않으면 (3)이 "win extraResources source missing"이라며 멈춥니다.

```powershell
# PowerShell
New-Item -ItemType Directory -Force apps\sheets\native\xlsx-engine\target\x86_64-pc-windows-gnu\release
Copy-Item apps\sheets\native\xlsx-engine\target\release\xlsx-sidecar.exe apps\sheets\native\xlsx-engine\target\x86_64-pc-windows-gnu\release\ -Force
```

```bash
# Git Bash
mkdir -p apps/sheets/native/xlsx-engine/target/x86_64-pc-windows-gnu/release
cp apps/sheets/native/xlsx-engine/target/release/xlsx-sidecar.exe apps/sheets/native/xlsx-engine/target/x86_64-pc-windows-gnu/release/
```

버전을 낼 때마다 (1)과 (2)를 다시 합니다. 예전에 복사해 둔 파일이 남아 있으면 옛 프로그램이 설치 파일에 들어갑니다.

**(3) 설치 파일을 만듭니다.**

```powershell
npm run dist:win -- -- --publish never
```

- `--` 를 **두 번** 씁니다. `npm run dist:win`이 안에서 명령을 한 번 더 부르기 때문에, 한 번만 쓰면 `--publish never`가 설치 파일 도구까지 전달되지 않습니다. (PowerShell, 명령 프롬프트, Git Bash 모두에서 두 번 써야 제대로 전달되는 것을 확인했습니다.)
- `--publish never`는 **"만들기만 하고 GitHub에 올리지는 마라"** 는 뜻입니다. 설정에 업데이트 주소로 GitHub 저장소가 적혀 있어서, 이 옵션이 없으면 환경에 따라 도구가 스스로 올리려 할 수 있습니다(`CI` 같은 환경 변수가 켜져 있거나 태그 빌드로 인식될 때). 그때 `GH_TOKEN` 같은 토큰이 없으면 빌드 전체가 실패로 끝나고, 토큰이 있으면 확인도 하기 전에 릴리스가 만들어집니다. 그래서 항상 붙입니다. 올리는 일은 6번에서 손으로 합니다.
- 시간이 꽤 걸립니다. 모든 앱을 다시 만들고 나서 설치 파일을 묶습니다.
- 설치 파일에는 `LICENSE.txt`, `NOTICE.txt`, `THIRD-PARTY-NOTICES.txt`가 들어갑니다. 고지 파일에 Rust 부품 목록이 빠져 있으면 묶기 직전에 `IEUM_RELEASE=1`로 다시 만들고, 그래도 빠지면 빌드를 멈춥니다. 한글 엔진(rhwp) 부품 목록은 처음 한 번 rhwp 저장소에서 목록 파일만 내려받으므로 `cargo`, `git`, 인터넷이 필요합니다(결정 0052).

**서명에 관한 주의.** `CSC_LINK`, `WIN_CSC_LINK`, `GENOFFICE_WIN_SIGN_MODE` 환경 변수가 **없는 상태로** 만듭니다(문서를 쓸 때 이 PC에는 없었습니다). `CSC_LINK`나 `WIN_CSC_LINK`에 인증서가 지정되어 있으면 도구가 설치 파일에 서명을 하고, "이 게시자가 서명한 업데이트만 받는다"는 조건을 앱에 넣습니다. 그런 버전이 한 번 배포되면 그 뒤에 서명 없이 만든 버전으로는 업데이트되지 않습니다. `GENOFFICE_WIN_SIGN_MODE`는 원본 프로젝트의 서명 절차를 켜는 값이라 이 저장소에서는 쓰지 않습니다.

## 5. 만들어진 파일 확인

결과는 **`apps/shell/release`** 폴더에 생깁니다. (`BUILD_DIR` 환경 변수를 정해 두었다면 그 폴더입니다.)

| 파일                                    | 설명                                                                                                    | 릴리스에 올리나                                            |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `IeumOffice-Setup-<버전>.exe`           | 설치 파일                                                                                               | **올린다 (필수)**                                          |
| `latest.yml`                            | 설치된 앱이 읽는 안내 파일. 버전 번호, 설치 파일 이름, 파일이 손상되지 않았는지 확인하는 값이 들어 있다 | **올린다 (필수)**                                          |
| `IeumOffice-Setup-<버전>.exe.blockmap`  | 바뀐 부분만 받게 해 주는 보조 파일. Windows 앱은 이것으로 설치 파일의 바뀐 부분만 받는다(결정 0166)     | **올린다.** 빠지면 다음 업데이트가 설치 파일 전체를 받는다 |
| `win-unpacked` 폴더, `builder-*.yml` 등 | 만드는 과정에서 생긴 것                                                                                 | 올리지 않는다                                              |

올리기 전에 확인합니다.

1. `latest.yml`을 메모장으로 열어 `version:` 이 3번에서 정한 번호인지 봅니다.
2. 같은 파일의 `path:` 에 적힌 이름이 설치 파일 이름과 **글자 하나까지** 같은지 봅니다.
3. 설치 파일을 실행해 설치하고, 앱이 뜨는지, 설정 → 정보의 버전이 새 번호인지 봅니다.
4. 탐색기에서 `.odt` 파일을 오른쪽 단추로 눌러 "연결 프로그램"에 이음오피스가 있는지, 골랐을 때 워드 탭으로 열리는지 봅니다. `.odt`를 두 번 눌렀을 때 열리는 프로그램(한컴 등)은 설치 전과 같아야 합니다. _(확인 필요: ODT 등록을 더한 뒤 아직 설치본으로 확인하지 않았습니다. 확인한 뒤 이 표시를 지워 주세요.)_

지켜야 할 것:

- **설치 파일과 `latest.yml`은 반드시 같은 빌드에서 나온 한 쌍**이어야 합니다. 설치 파일만 다시 만들고 `latest.yml`은 예전 것을 올리면, 설치된 앱이 "파일이 손상되었다"고 판단해 업데이트에 실패합니다.
- 파일 이름을 바꾸지 않습니다.

> **확인함(0.12.2, 2026-10-20):** `apps/shell/release`에 `IeumOffice-Setup-<버전>.exe`, `IeumOffice-Setup-<버전>.exe.blockmap`, `latest.yml`, `builder-debug.yml`, `win-unpacked`가 생깁니다. 위 표의 이름과 같습니다.

## 6. GitHub 릴리스 만들기

1. <https://github.com/pblsketch/ieumoffice/releases/new> 를 엽니다.
2. **태그**: `v` + 버전 번호. 예: 버전이 `0.11.1`이면 `v0.11.1`. "Choose a tag"에 직접 적고 "Create new tag on publish"를 고릅니다. 대상(Target)은 3번에서 올린 커밋이 있는 브랜치입니다.
3. **제목**: 알아보기 쉬운 이름(예: `v0.11.1`). **설명**: 바뀐 점.
   - 설명은 웹 페이지와 **앱의 업데이트 창** 모두에 그대로 나옵니다(앱은 본문을 번역하지 않습니다).
   - 첫 문단은 한두 줄 요약을 적습니다. 창에서 가장 먼저 보입니다.
   - `## 새로 들어간 것`, `## 고친 것` 같은 절을 목록으로 적습니다. `## 설치` 같은 수동 설치 안내는 본문 맨 아래에 둡니다. 앱에서는 스크롤을 내려야 보입니다. `## 설치`에는 그 릴리스에 올리는 Windows, Mac, Linux 설치 파일을 모두 적습니다. Windows는 [Microsoft Store](https://apps.microsoft.com/detail/9N4S71CQXZWH) 판을 먼저 적고 설치 파일을 그다음에 적습니다. Store 판은 경고 창 없이 설치되고 Store가 업데이트합니다. 소개 사이트도 Store를 기본 내려받기로 둡니다. 앱의 업데이트 창은 링크를 글자로만 보여 주므로 주소 없이도 뜻이 통하게 씁니다. Store 판은 심사를 거쳐 조금 늦게 올라옵니다.
   - 본문 초안을 다 쓴 뒤 **humanize-korean 스킬로 윤문**합니다. 이 글은 사용자가 앱에서 그대로 읽는 글이므로, AI 티와 번역투를 걷어내고 사람이 쓴 문장으로 다듬습니다.
   - 이번 버전에 직접 기여한 분이 있으면 `## 도움 주신 분` 절을 `## 설치` 앞에 두고 GitHub 핸들을 링크합니다. 실명·이메일은 본인 동의 없이 적지 않습니다. 전체 목록은 [CONTRIBUTORS.md](../CONTRIBUTORS.md)에 있습니다.
4. 파일을 끌어다 놓습니다: **설치 파일**, **`latest.yml`**, **`.blockmap`**. 세 파일이 다 올라갈 때까지 기다립니다. `.blockmap`이 없으면 업데이트가 실패하지는 않지만, 이 버전으로 올리는 사람과 이 버전에서 다음 버전으로 올리는 사람이 설치 파일 전체를 받습니다.
5. 아래 두 가지를 확인합니다.
   - "Set as a pre-release"는 **체크하지 않습니다.**
   - "Set as the latest release"는 **체크합니다.**
6. **"Publish release"** 를 누릅니다. "Save draft"가 아닙니다.

(GitHub 화면의 영어 문구는 바뀔 수 있습니다. 뜻이 같은 항목을 찾으면 됩니다.)

왜 이렇게 하나:

- **태그 이름.** 앱은 GitHub가 "최신 릴리스"라고 알려 주는 태그에서 `latest.yml`을 받습니다. 태그를 `v0.11.1` 모양으로 맞춰 두면 앱의 "다운로드 페이지 열기" 링크와 베타 채널(아래 8번)이 올바르게 동작합니다.
- **초안(draft)은 보이지 않습니다.** 초안은 저장소 주인에게만 보이는 상태라, 설치된 앱은 그 릴리스가 있는지 알 수 없습니다.
- **프리릴리스(pre-release)는 일반 사용자에게 가지 않습니다.** GitHub는 프리릴리스를 "최신 릴리스"로 치지 않고, 앱의 기본 채널(안정 버전)은 "최신 릴리스"만 봅니다.
- **`latest.yml`이 빠지면** 앱은 그 릴리스에서 받을 것이 없다고 보고 조용히 넘어갑니다. 오류 창은 뜨지 않지만 업데이트도 되지 않습니다.

올린 뒤 바로 확인합니다. 브라우저에서 아래 주소를 열었을 때 `latest.yml`이 내려받아지면 됩니다.

```
https://github.com/pblsketch/ieumoffice/releases/latest/download/latest.yml
```

(릴리스가 하나도 없던 2026-10-13에는 이 주소가 "404 찾을 수 없음"이었습니다.)

## 7. 사용자에게는 어떻게 보이나

- **처음 설치할 때 "알 수 없는 게시자" 경고가 뜹니다.** 설치 파일에 서명이 없기 때문입니다. Windows가 파란 "Windows의 PC 보호" 창을 띄우면 "추가 정보" → "실행"을 눌러야 설치가 시작됩니다. 내려받는 곳에 이 안내를 적어 두세요. _(확인 필요: 창의 정확한 문구는 Windows 버전에 따라 다를 수 있습니다. 첫 릴리스 때 직접 보고 안내문을 맞추세요.)_
- **서명이 없어도 자동 업데이트는 됩니다.** 앱에는 "특정 게시자가 서명한 파일만 받는다"는 조건이 들어 있지 않습니다. 대신 `latest.yml`에 적힌 확인 값과 내려받은 파일이 일치하는지를 검사합니다.
- 설치된 앱은 **켜고 15초 뒤에 한 번, 그 뒤로는 4시간마다** 새 버전을 확인합니다. 새 버전이 있으면 업데이트 창이 뜨고, "지금 업데이트" → 다 받으면 "다시 시작 및 설치" 순서로 진행됩니다.
- 사용자가 직접 확인하려면 탭 줄의 메뉴 버튼(☰) → **업데이트 확인…** 을 누릅니다. Mac은 메뉴 막대의 앱 이름 메뉴 또는 **도움말 → 업데이트 확인…** 입니다.
- 릴리스가 하나도 없거나, 인터넷이 안 되거나, 확인이 실패해도 **오류 창은 뜨지 않고 앱은 그대로 쓸 수 있습니다.** 사용자가 직접 "업데이트 확인…"을 눌렀을 때만 "최신 버전입니다" 또는 "업데이트를 확인할 수 없습니다"라고 알려 줍니다.
- 자동 업데이트가 두 번 연속 실패하면 업데이트 창이 "다운로드 페이지 열기" 버튼으로 바뀌고, 누르면 저장소의 릴리스 페이지가 열립니다. 거기서 설치 파일을 받아 직접 설치하면 됩니다.
- 새 버전이 있으면 업데이트 창에 바뀐 점이 나옵니다. 길면 스크롤하고, "GitHub에서 전체 보기"로 릴리스 페이지를 열 수 있습니다. 여러 버전을 건너뛴 사용자는 그 사이 릴리스의 본문도 함께 봅니다.

## 8. 정식 공개 전에 혼자 먼저 받아 보기 (선택, 기본 절차 아님)

기본 절차는 프리릴리스를 거치지 않고 바로 정식 공개합니다(2026-11-01부터). 업데이트 장치를 크게 고친 버전처럼 모든 사용자에게 나가기 전에 설치본으로 꼭 확인해야 할 때만, 아래처럼 **베타 채널**로 먼저 혼자 받아 봅니다. 프리릴리스로 올린 버전은 "베타 버전" 채널을 고른 앱에만 보이기 때문입니다. 이때는 4번의 1에서 "Set as a pre-release"를 체크해 공개합니다.

준비: 옛 버전 A가 설치된 PC. (예: 지금 쓰고 있는 `0.11.0`. 3~5번으로 만든 설치 파일로 설치한 것이어야 합니다. 개발용으로 띄운 앱은 업데이트를 하지 않습니다.)

1. 3~5번대로 새 버전 B(예: `0.11.1`)의 설치 파일을 만듭니다. **B를 이 PC에 설치하지는 않습니다.**
2. 6번대로 릴리스를 만들되, 이번에는 **"Set as a pre-release"를 체크**하고 Publish 합니다.
3. A가 설치된 앱을 켭니다. 15초쯤 기다려도 **아무 창도 뜨지 않아야** 합니다(안정 버전 채널에는 프리릴리스가 보이지 않습니다).
4. 설정 → 정보 → **업데이트 채널**을 **"베타 버전"** 으로 바꿉니다. 바꾸는 즉시 앱이 다시 확인합니다.
5. 업데이트 창이 뜨고 현재 버전 A와 새 버전 B가 보이는지 확인합니다.
6. **"지금 업데이트"** 를 누릅니다. 진행률이 올라가고, 끝나면 버튼이 **"다시 시작 및 설치"** 로 바뀝니다.
7. **"다시 시작 및 설치"** 를 누릅니다. 앱이 닫히고 설치가 진행된 뒤 다시 켜집니다.
8. 설정 → 정보에서 버전이 B인지 확인합니다. 열어 두었던 문서와 설정이 그대로인지도 봅니다.
9. 문제가 없으면 GitHub에서 그 릴리스를 "Edit" 하여 **"Set as a pre-release" 체크를 풀고 "Set as the latest release"를 체크**한 뒤 저장합니다. 이제 모든 사용자에게 나갑니다.
10. 확인용으로 바꿨던 업데이트 채널을 **"안정 버전"** 으로 되돌립니다.

> **확인함(0.12.2, 2026-10-20):** 공식 0.12.1 설치본(채널 "베타 버전")이 프리릴리스 `v0.12.2`를 찾아 내려받고, "다시 시작 및 설치"로 0.12.2가 되었습니다. 현재 사용자용 설치라 "이 앱이 디바이스를 변경하도록 허용하시겠어요?"는 묻지 않았고, 앱이 스스로 다시 켜졌으며 최근 문서와 설정이 남았습니다. 3단계(안정 채널에서 아무 창도 뜨지 않음)는 그 PC의 채널이 이미 베타여서 앱으로는 보지 못했고, `releases/latest`가 0.12.1을 가리키는 것으로 대신 확인했습니다. "모든 사용자용"으로 설치한 PC에서는 권한 확인 창이 뜰 수 있습니다.

**가장 첫 릴리스 때.** 저장소에 릴리스가 하나도 없어도 같은 방법을 씁니다. 버전 A로 설치 파일을 만들어 이 PC에 설치만 해 두고(GitHub에는 올리지 않습니다), 번호를 올린 버전 B를 프리릴리스로 올려 위 순서대로 확인합니다. 그러면 처음으로 공개되는 버전은 B가 됩니다.

잘 안 될 때 볼 곳:

- 내려받다 만 업데이트 파일은 `%LOCALAPPDATA%\ieumoffice-updater` 폴더에 있습니다. 이 폴더를 지우고 다시 시도해도 됩니다.
- 업데이트 창이 아예 안 뜨면: 릴리스가 초안이 아닌지, `latest.yml`이 올라가 있는지, `latest.yml`의 `version`이 설치된 버전보다 큰지 순서대로 확인합니다.
- "업데이트 다운로드에 실패했습니다"가 나오면: 릴리스에 올린 설치 파일 이름이 `latest.yml`의 `path`와 같은지, 두 파일이 같은 빌드에서 나온 것인지 확인합니다.

## 9. 베타 버전을 따로 내고 싶을 때 (선택)

일부 사용자에게만 먼저 내보내려면:

1. 6번에서 **"Set as a pre-release"를 체크**해서 올립니다. 올리는 파일은 똑같이 설치 파일과 `latest.yml`입니다.
2. 버전 번호는 평소처럼 `0.12.0`으로 해도 되고, `0.12.0-beta.1`처럼 해도 됩니다. 뒤의 것으로 하면 태그도 `v0.12.0-beta.1`로 맞춥니다.
3. 받는 사람은 설정 → 정보 → 업데이트 채널을 "베타 버전"으로 바꿔야 합니다.

주의: `0.12.0-beta.1` 같은 버전을 "Set as a pre-release" 체크 없이 올리면 **모든 사용자에게** 나갑니다. 베타는 반드시 체크하세요.

## 10. 문제가 있는 버전을 내보냈을 때

- 설치된 앱은 **더 큰 번호로만** 업데이트합니다. 낮은 번호로 되돌려 주는 방법은 없습니다.
- 그러니 고친 뒤 **번호를 하나 더 올려** 새 릴리스를 냅니다(예: `0.11.1`에 문제가 있으면 `0.11.2`).
- 그동안 더 퍼지지 않게 하려면 문제 있는 릴리스를 GitHub에서 "Edit" → "Set as a pre-release"로 바꾸거나 삭제합니다. 그러면 직전 릴리스가 다시 "최신"이 되고, 아직 업데이트하지 않은 사용자에게는 더 나가지 않습니다. 이미 업데이트한 사용자는 `0.11.2`가 나올 때까지 그대로입니다. _(확인 필요: 프리릴리스로 바꾼 뒤 6번 끝의 `latest.yml` 주소가 직전 버전의 것을 내려 주는지 직접 열어 확인하세요.)_

## 11. Mac 설치 파일

Mac판은 Apple Silicon용과 Intel용을 함께 내고, Developer ID로 서명해 Apple의 공증까지 받습니다(결정 0196, 0065, 0167). 저장소 비밀값 `MAC_CSC_LINK`·`MAC_CSC_KEY_PASSWORD`(인증서)와 `APP_STORE_CONNECT_*`(공증 키)가 있어야 합니다. `MAC_CSC_LINK`가 없으면 빌드는 ad hoc 서명으로 끝나고 경고를 남깁니다. 공증 때문에 빌드가 몇 분 더 걸립니다. 한 번의 빌드에서 둘이 같이 나옵니다. Windows 설치 파일과 **같은 릴리스**에 함께 올립니다. Mac이 없어도 됩니다. GitHub의 Mac 빌드 기계가 만듭니다.

**자동으로 올리기 (권장).** 6번까지 끝내 Windows 파일로 릴리스를 먼저 공개한 뒤, **Actions** 탭 → **macOS build** → **Run workflow**에서 가지는 `main`, **release_tag** 칸에 그 릴리스의 태그(예: `v0.12.1`)를 적고 실행합니다. **runner**는 기본값 `macos-15-intel`(Intel 실행기)을 그대로 둡니다(아래). 빌드와 검사가 모두 통과하면 dmg, zip, `latest-mac.yml`이 그 릴리스에 저절로 붙습니다. 다음 경우에는 아무것도 올리지 않고 멈춥니다.

- 가지가 `main`이 아닐 때
- 그런 태그의 릴리스가 없을 때(초안도 아니고 공개된 릴리스여야 합니다)
- 빌드한 버전과 태그가 다를 때(예: 앱은 `0.12.0`인데 태그는 `v0.12.1`)

끝나면 릴리스 페이지에서 Mac 파일 다섯 개(dmg 둘, zip 둘, `latest-mac.yml`)가 붙었는지 확인합니다.

**기본은 Intel 실행기입니다.** 2026-11월 말부터 GitHub의 Apple Silicon 실행기(`macos-15`)는 거의 잡히지 않아, 재실행(`mac-build-retry.yml`)까지 "The job was not acquired by Runner"로 끝나기 일쑤였습니다. 그래서 0.14.2를 Intel 실행기로 냈고, 0.14.3부터 **runner**의 기본값을 `macos-15-intel`로 바꿨습니다. GitHub의 Intel Mac 풀은 따로 돌아 대기가 짧고, 공개 저장소라 무료입니다. 두 dmg·두 zip·`latest-mac.yml`을 똑같이 만들고 서명·공증·CPU 검사·업데이트 zip 검사도 같습니다. 다만 Intel Mac은 arm64 코드를 실행하지 못해 Apple Silicon 앱을 띄워 보는 검사만 건너뜁니다(경고로 남김). 두 앱을 모두 띄워 봐야 하는 변경(묶는 방식·서명 설정)이면 **runner**를 `macos-15`로 골라 Apple Silicon 실행기를 기다립니다.

**GitHub의 Mac 실행기가 잡히지 않을 때 (Codemagic).** 실행이 15분 기다리다 "The job was not acquired by Runner" 로 취소되면, Codemagic의 `mac-desktop` 워크플로(`codemagic.yaml`, 앱 `6b10ca83301ce6206029d4e9`)로 같은 빌드와 검사를 돌립니다. 변수 그룹 `mac_signing`·`ios_signing`·`google_drive`(드라이브 클라이언트)를 씁니다. 릴리스 태그의 코드로 빌드하려면 태그에서 가지를 만들어 그 가지를 빌드합니다. 결과의 dmg 둘, zip 둘, `latest-mac.yml`을 내려받아 `gh release upload <태그> … --repo pblsketch/ieumoffice`로 붙입니다. 올리기 전에 `latest-mac.yml`의 `version:`이 태그와 같은지, zip 둘의 크기·sha512가 yml과 같은지 봅니다(dmg 값은 다를 수 있습니다, findings). 이렇게 올린 Mac 파일에는 GitHub 출처 증명이 붙지 않습니다. 0.13.5를 이렇게 냈습니다.

**손으로 올리기.** release_tag를 비워 두면 결과를 내려받아 직접 올립니다.

1. 3번에서 버전을 올린 커밋을 push한 뒤, GitHub 저장소의 **Actions** 탭 → 왼쪽의 **macOS build** → **Run workflow**를 누릅니다. 가지는 그 커밋이 있는 가지를 고릅니다.
2. 40~70분쯤 뒤 초록색 체크가 뜨면 그 실행을 열고, 아래 **Artifacts**의 `ieumoffice-mac`을 내려받아 압축을 풉니다. 빨간색이면 올리지 않습니다. 빌드가 앱을 실제로 띄워 보는 검사까지 하기 때문에(Intel 실행기에서는 Intel판만, `macos-15`에서는 두 앱 모두), 실패했다면 그 버전의 Mac판에 문제가 있는 것입니다.
3. 안에 든 파일을 확인합니다.

| 파일                                          | 설명                                                                   | 릴리스에 올리나    |
| --------------------------------------------- | ---------------------------------------------------------------------- | ------------------ |
| `IeumOffice-<버전>-arm64.dmg`                 | Apple Silicon Mac 사용자가 받는 설치 파일                              | **올린다 (필수)**  |
| `IeumOffice-<버전>-x64.dmg`                   | Intel Mac 사용자가 받는 설치 파일                                      | **올린다 (필수)**  |
| `latest-mac.yml` (베타 번호면 `beta-mac.yml`) | Mac 앱이 새 버전을 알아보는 안내 파일. Windows의 `latest.yml`과 다르다 | **올린다 (필수)**  |
| `IeumOffice-<버전>-arm64-mac.zip`             | Apple Silicon 앱을 zip으로 묶은 것. Mac 앱이 업데이트로 받는다         | **올린다 (필수)**  |
| `IeumOffice-<버전>-mac.zip`                   | Intel 앱을 zip으로 묶은 것. Mac 앱이 업데이트로 받는다                 | **올린다 (필수)**  |
| `*.blockmap`                                  | 보조 파일                                                              | 올리지 않아도 된다 |

4. 6번에서 만든(또는 만들) 릴리스를 "Edit"하여 위 파일을 끌어다 놓고 저장합니다. Windows 파일과 이름이 겹치지 않으므로 함께 둡니다.
5. `latest-mac.yml`을 메모장으로 열어 `version:`이 이번 번호인지 봅니다.

알아 둘 것:

- **Mac 앱은 zip을 받아 스스로를 바꿔 끼웁니다(결정 0097).** 서명이 없으면 Mac의 업데이트 장치가 설치를 거부하므로, 앱이 `latest-mac.yml`이 가리키는 zip을 받아 직접 설치합니다. 그래서 `latest-mac.yml`이나 zip 두 개 중 하나라도 빠뜨리면 Mac 사용자는 새 버전을 받지 못합니다. 손으로 올릴 때는 `latest-mac.yml`의 `sha512`가 올린 zip과 같은 빌드의 것이어야 합니다(같은 실행의 파일을 함께 올립니다).
- 이 기능이 처음 들어간 버전의 릴리스 본문 설치 안내에는 "Mac은 이번 한 번만 새 dmg로 덮어 설치하면 다음부터 앱이 스스로 업데이트한다"고 적습니다.
- 0.13.5부터 서명·공증된 Mac판은 처음 열 때 "확인할 수 없는 개발자" 경고가 뜨지 않습니다. 0.13.4 이하를 직접 설치한 경우의 대처는 README의 "Mac"에 있습니다.
- 사이트의 Mac 내려받기 단추는 `-arm64.dmg`를 고릅니다. Intel용 링크는 13번에서 사이트에 함께 둡니다.
- Mac판의 동작은 저장소 주인이 직접 확인할 수 없습니다. Mac 사용자에게서 들어온 보고를 `docs/tracking/status.md`에 적습니다.

> **확인 필요:** 이 절차는 빌드 설정과 업데이트 라이브러리의 코드를 읽고 쓴 것입니다. 첫 Mac 빌드 때 3번의 파일 이름이 실제와 같은지 확인하세요.

## 12. Linux 설치 파일

Linux판(64비트 x64)은 Windows·Mac 설치 파일과 **같은 릴리스**에 함께 올립니다. GitHub의 Ubuntu 빌드 기계가 만듭니다.

**자동으로 올리기 (권장).** 6번까지 끝내 릴리스를 먼저 공개한 뒤, **Actions** 탭 → **Linux build** → **Run workflow**에서 가지는 `main`, **release_tag** 칸에 그 릴리스의 태그(예: `v0.12.1`)를 적고 실행합니다. 빌드와 검사가 모두 통과하면 `AppImage`, `deb`, `rpm`, `latest-linux.yml`이 그 릴리스에 저절로 붙습니다.

**손으로 올리기.** release_tag를 비워 두면 실행 결과의 **Artifacts**에서 `ieumoffice-linux-x64`를 내려받아 직접 올립니다.

| 파일                                                   | 설명                                                                     | 릴리스에 올리나   |
| ------------------------------------------------------ | ------------------------------------------------------------------------ | ----------------- |
| `IeumOffice-<버전>.AppImage`                           | 설치 없이 실행하는 단일 파일. 스스로 업데이트한다                        | **올린다 (필수)** |
| `ieumoffice_<버전>_amd64.deb`                          | Ubuntu·Debian용 패키지(`/opt/IeumOffice`에 설치, `/usr/bin/ieumoffice`)  | **올린다 (필수)** |
| `ieumoffice-<버전>.x86_64.rpm`                         | Fedora·RHEL·openSUSE용 패키지                                            | **올린다**        |
| `ieumoffice-cli_<버전>_linux-x64.tar.gz` (+ `.sha256`) | 데스크톱 앱 없이 도는 명령줄 묶음(Linux x64). 에이전트 샌드박스·서버용   | **올린다**        |
| `latest-linux.yml` (베타 번호면 `beta-linux.yml`)      | Linux 앱이 새 버전을 알아보는 안내 파일. `AppImage` 자동 업데이트에 쓴다 | **올린다 (필수)** |

알아 둘 것:

- **`AppImage`는 스스로 업데이트하고, `deb`·`rpm`은 새 버전을 알려 주기만 합니다.** `deb`·`rpm`으로 설치한 앱은 `/opt/IeumOffice`가 관리자 권한 폴더여서 스스로 덮어쓰지 않고, 업데이트 창에서 "다운로드 페이지 열기"로 안내합니다. `latest-linux.yml`을 올려 두어야 새 버전을 알아봅니다.
- **명령줄 묶음은 설치 스크립트와 함께 냅니다.** 사이트의 `install.sh`(원본은 `packaging/cli/install.sh`)의 `DEFAULT_VERSION`을 이번 버전으로 고쳐 사이트에 올려야 `curl … | sh`가 새 버전을 설치합니다. 묶음은 Electron·GTK 없이 돌고, PDF·한글·웹 명령은 가상 메모리 상한(`ulimit -v`)이 낮으면 크래시 대신 `resource_limit`으로 답합니다(`packaging/cli/README.md`).
- Linux판의 동작은 저장소 주인이 직접 확인할 수 없습니다. Linux 사용자에게서 들어온 보고를 `docs/tracking/status.md`에 적습니다.

## 13. 소개 사이트에 업데이트 소식 올리기 (정식 공개 뒤, 매번)

소개 사이트 https://ieumoffice.com 의 내려받기 버튼은 GitHub의 최신 릴리스를 스스로 찾으므로 손댈 것이 없습니다. 그러나 **업데이트 소식은 손으로 더해야** 합니다. 더하지 않으면 사이트의 "새 버전" 안내가 지난 버전에 머뭅니다.

1. 사이트 저장소는 앱 저장소 밖의 `E:\github\ieumoffice-site`(GitHub `pblsketch/ieumoffice-site`)입니다. 그 저장소 `README.md`의 **"새 버전을 낸 뒤"** 를 처음부터 따라 합니다.
2. 고칠 것은 두 곳입니다. **업데이트 페이지**(`/updates`) 맨 위에 새 버전 항목을 하나 더하고(앞 버전 항목은 그대로 둡니다), **메인의 한 줄 안내**의 버전 번호와 기능 이름을 바꿉니다. 바뀐 기능과 어긋나는 다른 칸의 문장도 고칩니다.
3. 내용은 6번에서 윤문한 릴리스 본문의 "새로 들어간 것"에서 체감이 큰 것만 고릅니다. 전체 목록은 GitHub 릴리스로 잇습니다.
4. 문구는 humanizer로 검토하고, 추상적인 말이나 전문 용어는 일반 사용자가 바로 알아듣는 말로 바꿉니다.
5. 캡처는 이번 버전으로 빌드한 앱(`apps/*/out`이 이번 빌드인 작업 사본)으로 찍습니다. 개인 계정·최근 파일이 찍히지 않도록 사이트의 캡처 스크립트가 빈 임시 프로필로 띄웁니다.
6. 사이트 저장소의 `main`에 push하는 순간 공개됩니다. **push 전에 저장소 주인이 바뀐 글과 화면을 확인합니다.**
7. 배포 뒤 `/updates`의 새 항목, 메인의 한 줄 안내, Windows·Mac 내려받기 버튼이 새 버전을 가리키는지 봅니다.
8. **사이트의 질문 도우미("궁금한 점 묻기")가 새 버전을 따라갔는지 봅니다.** 도우미는 이 저장소 최신 릴리스 태그의 한국어 도움말·README·PRIVACY.md와 사이트 페이지로 답합니다. 사이트 저장소의 GitHub Actions "Question helper knowledge base"가 6번의 push 때와 매일 새벽에 지식베이스를 다시 만들어 커밋합니다. 그 실행이 초록인지, 사이트 저장소 `lib/kb-data.js` 첫 줄의 버전이 새 태그인지 확인합니다. 빨간 실행이면 실행 기록의 ✗ 줄이 무엇이 빠졌는지 알려 줍니다. 도움말이 크게 바뀐 버전이면 사이트 저장소 README "질문 도우미"대로 답까지 시험합니다.

## 14. 모바일 앱 내기 (Google Play, App Store)

**테스트 트랙을 거치지 않고 바로 정식 배포합니다**(저장소 주인 결정, 2026-12-20). 두 스토어 모두 테스트를 거칠 의무는 없습니다. Google Play의 비공개 테스트는 정식 출시 권한을 얻기 위한 조건이었고 2026-12-20에 승인됐습니다. TestFlight 시험도 애플 심사의 조건이 아닙니다.

1. `tauri.conf.json`과 `tauri.ios.conf.json`의 버전을 같은 값으로 올리고, 앱의 새 소식을 22개 언어로 넣어 main에 병합합니다. **자동 검사(CI)는 모두 통과해야 합니다.** 건너뛰는 것은 스토어의 테스트 단계이지 자동 검사가 아닙니다.
2. **Android.** 그 커밋의 `Mobile Build`가 만든 AAB를 Play Console의 **프로덕션** 트랙에 올리고 전체 출시(100%)로 검토를 보냅니다. 내부·비공개 테스트 트랙에는 올리지 않습니다.
3. **iOS.** 먼저 그 커밋(네이티브 코드가 바뀌지 않았으면 마지막으로 바꾼 커밋)의 `Mobile iOS link`가 초록인지 봅니다. `Mobile Build`는 iPhone용을 링크하지 않으므로, 그것만 초록이어서는 iPhone 빌드가 되는지 알 수 없습니다. 이어서 main에서 `Mobile iOS TestFlight`를 `upload_testflight`를 켜고 실행합니다. 이름과 달리 애플에 빌드를 넘기는 유일한 길이라 이 단계는 남습니다. 빌드 처리가 끝나면 TestFlight 시험을 기다리지 않고 App Store 버전에 붙여 바로 심사를 냅니다. 공개 방식은 통과 뒤 자동 공개입니다.
4. App Store에는 심사 중인 버전을 하나만 둘 수 있습니다. 앞 버전이 아직 심사 대기면 그 심사를 취소하고 버전 번호를 바꿔 다시 냅니다.
5. 심사를 기다리는 동안이나 공개된 뒤에 실기기로 확인합니다. 큰 결함이 나오면 공개 전에는 심사를 취소하고, 공개 뒤에는 번호를 하나 더 올려 고친 판을 냅니다.
6. 새 약관 동의, 요금, 법적 선언 화면이 나오면 멈추고 저장소 주인에게 묻습니다.

테스트 트랙이나 단계적 출시는 저장소 주인이 그 버전에 쓰라고 할 때만 씁니다. 시뮬레이터와 Android에서 통과해도 iPhone에서만 나는 결함이 있을 수 있습니다(`docs/engineering-notes.md`의 "모바일 iOS 실기기의 폴더 주소 두 가지"). 확인하지 못한 것은 병합 글과 보고에 적습니다.

---

## 한눈에 보기

```text
0. Anthropic 상업 약관 동의 확인, Google Antigravity 약관 변경 확인
1. apps/shell/package.json 과 package-lock.json 의 버전 올리기 → 커밋, push
2. (손 빌드일 때만) Rust PATH 설정
3. GitHub 릴리스: 태그 v<버전>, 본문만, pre-release 체크 없이 latest 로 → Publish (프리릴리스 단계 없음)
4. Actions → Windows build → Run workflow(main, release_tag) → 설치 파일·latest.yml 이 그 릴리스에 붙었는지 확인 (붙는 순간 모든 사용자에게 나감)
   (Actions 를 못 쓰면: native:build → xlsx-sidecar.exe 복사 → npm run dist:win -- -- --publish never → 두 파일 손으로 올리기)
5. 설치해서 버전과 .odt "연결 프로그램" 확인, 옛 버전 앱이 있으면 ☰ → 업데이트 확인… 으로 끝까지 되는지 확인
6. (Mac) Actions → macOS build → Run workflow → 결과의 dmg, zip, latest-mac.yml 을 같은 릴리스에 올리기
7. (Linux) Actions → Linux build → Run workflow → 결과의 AppImage, deb, rpm, latest-linux.yml 을 같은 릴리스에 올리기
8. 소개 사이트(ieumoffice-site): /updates 맨 위에 새 버전 항목 + 메인 한 줄 안내 고치기 → 확인 받고 push → 사이트에서 확인 → 질문 도우미 지식베이스 자동 갱신(Actions)
9. docs/tracking/status.md 에 기준 버전과 확인한 내용 기록
* 모바일: 버전 올리기 → CI 통과 → Play 프로덕션 전체 출시, App Store 심사 제출(테스트 트랙을 거치지 않음, 14번)
```
