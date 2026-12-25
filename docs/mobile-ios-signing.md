# 모바일 iOS 서명과 TestFlight 안내

이음오피스 모바일(`com.ieumoffice.mobile`)의 App Store용 IPA는 GitHub Actions `Mobile iOS TestFlight`(`.github/workflows/mobile-ios-testflight.yml`)를 손으로 실행해 만든다. Mac은 필요 없다. 풀 리퀘스트나 푸시로는 실행되지 않는다.

## 1. 저장소 Secret

| Secret 이름                   | 값                                                         | 언제 필요한가     |
| ----------------------------- | ---------------------------------------------------------- | ----------------- |
| `IOS_CERTIFICATE`             | Apple Distribution 인증서와 개인 키를 담은 `.p12`의 Base64 | 빌드              |
| `IOS_CERTIFICATE_PASSWORD`    | 그 `.p12`의 비밀번호                                       | 빌드              |
| `IOS_MOBILE_PROVISION`        | App Store용 프로비저닝 프로파일의 Base64                   | 빌드              |
| `APP_STORE_CONNECT_KEY_ID`    | App Store Connect API 키의 키 ID                           | TestFlight 올리기 |
| `APP_STORE_CONNECT_ISSUER_ID` | API 키 목록 위에 보이는 Issuer ID                          | TestFlight 올리기 |
| `APP_STORE_CONNECT_KEY_P8`    | 내려받은 `.p8` 파일의 글 전체                              | TestFlight 올리기 |

`.p12`, `.p8`, 비밀번호, 개인 키는 저장소에 커밋하지 않고 대화나 이슈에 붙이지 않는다. `.p8`은 한 번만 내려받을 수 있다.

## 2. 인증서 만들기(Windows)

Git Bash에서 저장소 밖의 폴더로 옮겨 실행한다.

```bash
openssl genrsa -out ios-dist.key 2048
openssl req -new -key ios-dist.key -out ios-dist.csr -subj "//CN=IeumOffice Distribution\C=KR"
```

1. [인증서 화면](https://developer.apple.com/account/resources/certificates/list)에서 **Apple Distribution**을 골라 `ios-dist.csr`을 올리고 `distribution.cer`을 받는다.
2. `.p12`로 묶는다. 비밀번호를 물으면 정한 값을 넣는다. macOS가 읽도록 옛 암호화 방식(`-legacy`)을 쓴다.

   ```bash
   openssl x509 -inform DER -in distribution.cer -out distribution.pem
   openssl pkcs12 -export -legacy -inkey ios-dist.key -in distribution.pem -out ios-dist.p12
   ```

3. [프로파일 화면](https://developer.apple.com/account/resources/profiles/list)에서 **App Store Connect** 종류로 `com.ieumoffice.mobile`과 위 인증서를 골라 만들고 받는다.
4. Secret을 등록한다.

   ```bash
   base64 -w0 ios-dist.p12 | gh secret set IOS_CERTIFICATE --repo pblsketch/ieumoffice
   base64 -w0 IeumOffice_App_Store.mobileprovision | gh secret set IOS_MOBILE_PROVISION --repo pblsketch/ieumoffice
   gh secret set IOS_CERTIFICATE_PASSWORD --repo pblsketch/ieumoffice
   ```

인증서와 프로파일은 1년마다 새로 만든다.

## 3. App Store Connect API 키

1. 계정 소유자가 App Store Connect → 사용자 및 액세스 → 통합에서 API **액세스 요청**을 한다.
2. 팀 키를 만들고 역할은 **앱 관리**로 한다. 빌드 올리기에 관리자 권한은 필요 없다.
3. 키 ID, Issuer ID, `.p8`을 위 Secret에 넣는다.

## 4. 실행

1. App Store Connect에 앱(`com.ieumoffice.mobile`)이 있어야 올릴 수 있다.
2. Actions → **Mobile iOS TestFlight** → **Run workflow**. 처음에는 `upload_testflight`를 끄고 IPA만 만들어 본다. TestFlight 올리기는 `main`에서 실행할 때만 된다(다른 가지에서 켜면 시작하자마자 멈춘다). GitHub의 Apple Silicon 실행기가 15분 안에 배정되지 않아 작업이 취소되면 `runner`를 `macos-15-intel`로 골라 다시 돌린다. 같은 arm64 IPA가 나오고, Intel 이미지에서는 설치된 가장 새 Xcode를 고르며 iOS SDK가 26보다 낮으면 멈춘다.
3. 빌드 번호(`CFBundleVersion`)는 실행 번호로 저절로 오른다. 앱 버전은 `tauri.conf.json`의 값이며, `tauri.ios.conf.json`에 버전이 있으면 iOS 빌드에서 그 값을 사용한다. **App Store에 새 버전을 낼 때마다 `tauri.ios.conf.json`의 `version`을 올린다.** Android 버전 이름은 `tauri.conf.json`의 값이니 두 값을 함께 올려 같게 둔다. 앱의 새 버전 알림(결정 0230)은 App Store의 버전 글자와 설치된 앱의 버전 글자를 견주므로, 버전이 같으면 사용자에게 알리지 않고, 앱에 적힌 버전이 App Store보다 낮으면 업데이트한 뒤에도 계속 알린다.
4. 올린 뒤에는 TestFlight 시험을 기다리지 않고 바로 App Store 심사를 낸다(`docs/releasing.ko.md` 14번). TestFlight는 빌드를 넘기는 길로만 쓴다. 실기기로 먼저 보고 싶으면 내부 테스트 그룹에 Apple 계정을 넣어 설치할 수 있다.

## 5. Codemagic으로 빌드하기

GitHub의 macOS 실행기가 몇 시간씩 배정되지 않을 때는 같은 빌드를 Codemagic(`codemagic.yaml`의 `ios-testflight`)에서 돌린다. Mac은 필요 없다. 무료 등급은 매달 Mac mini M2 500분이고 한 번에 120분까지 돈다.

1. Codemagic에 GitHub 계정으로 가입하고 이 저장소를 앱으로 더한다(설정 방식: `codemagic.yaml`).
2. 앱 설정의 Environment variables에 `ios_signing` 그룹을 만들고 1절의 여섯 값을 같은 이름으로 넣는다. 모두 Secure로 둔다.
3. 빌드는 Codemagic 화면의 "Start new build"나 API(`POST https://api.codemagic.io/builds`, 머리글 `x-auth-token`)로 시작한다. 푸시나 풀 리퀘스트로는 돌지 않는다.
4. TestFlight에 올리려면 main에서 시작하고 변수 `UPLOAD_TESTFLIGHT=true`를 준다. 다른 가지는 IPA만 만들어 산출물로 남긴다.

- 서명 값은 그룹째 모든 단계에 들어오므로, 의존성 설치·웹 빌드·iOS 프로젝트 만들기 단계는 `env -u`로 여섯 값을 빼고 실행한다. 빌드 단계는 App Store Connect 키를 빼고, 올리기 단계만 키를 쓴다.
- 빌드 번호(`CFBundleVersion`)는 Codemagic 빌드 번호에 100을 더한다. GitHub Actions에서 이미 올린 번호보다 커야 하기 때문이다.
