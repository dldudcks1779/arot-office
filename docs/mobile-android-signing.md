# 모바일 Android 고정 서명 및 Google Play 내부 테스트 안내

이음오피스 모바일(`com.ieumoffice.mobile`)의 Android 빌드(`.apk` / `.aab`)는 GitHub Actions(`.github/workflows/mobile-build.yml`)에서 고정 업로드 키스토어로 자동 서명됩니다.

## 1. 고정 서명 키 (GitHub Secrets)

다음 4개 Secret이 저장소에 등록되어 있으면 `Mobile Build` 워크플로가 자동으로 **고정 릴리스 서명 APK**와 **Google Play 업로드용 서명 AAB**를 함께 빌드합니다.

| Secret 이름                 | 설명                                           |
| --------------------------- | ---------------------------------------------- |
| `ANDROID_KEYSTORE_BASE64`   | PKCS12 업로드 키스토어 파일의 Base64 인코딩 값 |
| `ANDROID_KEYSTORE_PASSWORD` | 키스토어 비밀번호                              |
| `ANDROID_KEY_ALIAS`         | 서명 키 별칭(`ieumoffice-upload`)              |
| `ANDROID_KEY_PASSWORD`      | 키 비밀번호                                    |

- 4개 Secret이 없는 포크 PR에서는 임시 테스트 키로 APK만 서명해 CI 검증을 유지합니다.
- 매 CI 실행마다 `versionCode`는 `1000 + GITHUB_RUN_NUMBER`로 자동 증가하므로 Google Play 버전 코드 충돌이 나지 않습니다.
- 버전 이름(`versionName`)은 `apps/mobile/src-tauri/tauri.conf.json`의 `version`입니다. iOS 버전(`tauri.ios.conf.json`)과 같은 값으로 함께 올립니다.
- 원본 키스토어 파일과 비밀번호는 저장소에 절대 커밋하지 않고, 오프라인 암호화 백업으로만 보관합니다.

## 2. Google Play 내부 테스트 연결 절차

> **새 버전은 테스트 트랙을 거치지 않고 프로덕션에 바로 낸다**(2026-12-20, `docs/releasing.ko.md` 14번). 아래는 앱을 처음 등록할 때와, 저장소 주인이 테스트 트랙을 쓰라고 할 때의 절차다.

1. [Google Play Console](https://play.google.com/console)에서 앱을 새로 만들고 패키지 이름 `com.ieumoffice.mobile`에 GitHub Actions 아티팩트 **`ieumoffice-mobile-android-aab`**(`ieumoffice-mobile-arm64.aab`)를 **최초 1회 수동 업로드**합니다. (Google Play 정책상 앱의 첫 AAB 업로드는 콘솔에서 직접 해야 합니다.)
2. 내부 테스트 트랙에 테스터 이메일 목록을 등록하고 초대 링크로 폰에 설치합니다.
3. 이후 자동 업로드를 켜려면:
   - Google Cloud에서 서비스 계정을 만들고 JSON 키를 발급합니다.
   - Play Console → **사용자 및 권한**에서 해당 서비스 계정에 앱 출시 관리 권한을 부여합니다.
   - GitHub 저장소 Secrets에 `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` 이름으로 JSON 전문을 등록합니다.
4. GitHub Actions → **Mobile Build** → **Run workflow**에서 `publish_play_internal: true`를 선택해 실행하면 서명된 AAB가 내부 테스트 트랙으로 자동 업로드됩니다.
   - 앱이 아직 Play Console에 정식 등록되기 전(초안 상태)이면 `release_status`를 `draft`로 두고, 등록 완료 뒤에는 `completed`로 선택합니다.
   - 올리기는 `refs/heads/main`에서만 되고, 묶음의 식별자가 `com.ieumoffice.mobile`인지 확인한 뒤에만 올라간다(아래 3절).

## 3. 2판 시험 앱과 Play 막기

모바일 2판은 `feat/mobile-v2-base`에 모은다. 휴대폰에서는 1판과 나란히 설치되는 시험 앱으로 확인한다(결정 [0193](tracking/decisions/0193-mobile-v2-base-floating-row-and-test-app.md)).

### 시험 앱 만들기 (Android만)

1. `apps/mobile`에서 `src-tauri/gen/android`가 없으면 `tauri android init --ci`를 먼저 돌린다.
2. 환경 변수 `IEUM_ANDROID_V2_TEST=1`을 주고 `node scripts/apply-native-config.mjs android`를 돌린다. 값은 `1`·`true`가 켬, 없음·빈 값·`0`·`false`가 끔이고, 그 밖의 값은 오류로 멈춘다. 이 값은 Gradle이 아니라 이 스크립트가 읽으므로 **빌드 바로 앞에** 돌린다.
3. 디버그 APK로 빌드한다(`tauri android build --debug --apk`). 이 PC의 디버그 키로 서명되므로 시험 앱끼리 덮어 설치된다.

| 항목             | 시험 앱                                                      | 켜지 않은 빌드(1판, 정식 2판)        |
| ---------------- | ------------------------------------------------------------ | ------------------------------------ |
| 이름             | 이음오피스 2판 시험                                          | 지금 이름                            |
| 식별자           | `com.ieumoffice.mobile.v2test`(Gradle `applicationIdSuffix`) | `com.ieumoffice.mobile`              |
| 파일 제공자 이름 | `com.ieumoffice.mobile.v2test.fileprovider`                  | `com.ieumoffice.mobile.fileprovider` |

`tauri.conf.json`의 이름과 식별자, Kotlin 패키지, 플러그인 등록 이름, 키 별칭은 바뀌지 않는다. 값 없이 스크립트를 다시 돌리면 만들어진 프로젝트가 원래대로 돌아온다(`tests/v2-test-app.test.ts`). 식별자가 다르므로 시험 앱으로 1판 자료를 이어받는지는 볼 수 없다.

### Play 막기 (`.github/workflows/mobile-build.yml`)

- `feat/mobile-v2`로 시작하는 가지와, 그 가지에서 오거나 그 가지로 여는 PR에서는 배포 키 Secret을 넘기지 않고 서명된 AAB를 만들거나 올려 두지 않는다(`IEUM_MOBILE_V2_REF`). 검사와 APK 빌드는 그대로 돈다.
- 내부 테스트 올리기는 손으로 실행한 `refs/heads/main`에서만 된다. 그 전에 AAB의 식별자를 `aapt2`로 읽어 `com.ieumoffice.mobile`이 아니면 멈춘다.
- 워크플로 파일 이름을 바꾸지 않는다. `versionCode`가 실행 번호에서 나오므로 이름을 바꾸면 번호가 뒤로 간다.
