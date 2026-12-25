# 0196 — Mac판은 Developer ID로 서명하고 공증한다

> 결정 0031의 "서명" 부분과 "택하지 않은 것"의 Apple 개발자 프로그램 가입 항목을 대신한다. 결정 0097의 업데이트 방식(받은 zip으로 바꿔 끼우기)은 이번에는 그대로 둔다.

## 맥락

결정 0031에서 저장소 주인은 Apple 개발자 프로그램(연 99달러)에 가입하지 않기로 했다. 그래서 Mac판은 ad hoc 서명만 하고 공증하지 않았다. 그 결과 사용자는 처음 열 때 "확인할 수 없는 개발자" 경고를 보고 시스템 설정에서 "그래도 열기"를 눌러야 했다. macOS가 버전마다 다른 앱으로 보아 업데이트 뒤 폴더 접근이나 키체인 암호를 다시 묻기도 했다. Squirrel.Mac은 서명 없는 앱을 업데이트하지 않아서, 앱이 받은 zip으로 스스로를 바꿔 끼우게 했다(결정 0097).

2026-12-03 저장소 주인이 iOS 앱(TestFlight) 때문에 Apple 개발자 프로그램에 가입했고, 같은 계정으로 Mac판에도 서명하기로 했다.

## 결정

- **서명.** 릴리스 빌드(`mac-build.yml`)는 "Developer ID Application: Junil Park (7WD2WB9YBH)" 인증서로 서명한다. hardened runtime을 켜고, 권한은 `build/entitlements.mac.plist`(JIT, 서명 안 된 실행 메모리)만 둔다. dmg에도 서명한다.
- **공증.** 앱은 electron-builder가, dmg는 `build/notarize-dmg.js`가 Apple에 공증을 받고 그 결과를 붙인다(staple). 공증에는 TestFlight에 쓰는 App Store Connect API 키(`APP_STORE_CONNECT_*` 비밀값)를 그대로 쓴다.
- **켜는 조건.** 빌드 설정은 `GENOFFICE_MAC_SIGN=1`일 때만 Developer ID로 서명한다. 워크플로는 `MAC_CSC_LINK` 비밀값이 있을 때만 이 값을 켠다. 비밀값이 없는 빌드(다른 사람 저장소에서 온 PR, 인증서가 없는 PC의 빌드)는 지금처럼 ad hoc 서명으로 남는다.
- **비밀값.** `MAC_CSC_LINK`는 인증서·개인 키·Apple Developer ID G2 중간 인증서를 묶은 `.p12`의 Base64이고, `MAC_CSC_KEY_PASSWORD`는 그 비밀번호다. 원본 파일은 저장소 주인 PC의 `E:\ieum-ios-signing\mac\`에 있다. 비밀값은 `Package` 단계에만 들어가고, 공증 키 파일은 그 단계가 끝나면 지운다. 인증서는 electron-builder의 `CSC_LINK`로 넘기지 않는다. 26.15.3은 자기가 만든 임시 키체인을 `.p12` 비밀번호로 열려다 실패한다. 그래서 `build/mac-ci-keychain.sh`가 키체인을 직접 만들어 `CSC_KEYCHAIN`과 `CSC_NAME`으로 넘기고, 단계가 끝나면 지운다.
- **빌드 기계.** GitHub의 Mac 실행기가 몇 시간씩 배정되지 않을 때가 있어, 같은 빌드와 검사를 Codemagic(`codemagic.yaml`의 `mac-desktop`, 변수 그룹 `mac_signing`)에서도 돌릴 수 있다. 그쪽 결과는 확인용이다. Google 드라이브 연결 정보가 없어 릴리스에는 GitHub 빌드를 붙인다.
- **검사.** 서명한 빌드는 서명자, hardened runtime, Gatekeeper가 "Notarized Developer ID"로 받아들이는지, 앱과 dmg에 공증 결과가 붙었는지를 확인한다. ad hoc 빌드는 지금처럼 `Signature=adhoc`를 확인한다.
- **업데이트.** 결정 0097의 바꿔 끼우기를 그대로 쓴다. 이미 ad hoc 판을 쓰는 사람도 같은 길로 첫 서명판을 받는다. Squirrel.Mac으로 돌아가는 일은 서명판이 한 번 나간 뒤 따로 정한다.
- **안내.** README의 Mac 설치 안내("그래도 열기")는 첫 서명판을 공개할 때 고친다. 그 전에 고치면 지금 받을 수 있는 판과 어긋난다.

## 택하지 않은 것

- **Squirrel.Mac으로 바로 돌아가기.** 지금 ad hoc 판에는 Squirrel.Mac이 업데이트를 설치하지 못하므로, 첫 서명판으로 넘어오는 길은 어차피 0097의 바꿔 끼우기다. 두 가지를 한 번에 바꾸면 Mac에서 확인할 수 없는 저장소 주인이 문제를 가려내기 어렵다.
- **App Store용 Mac 앱.** 샌드박스 안에서 구독 프로그램을 실행할 수 없다.
- **인증서를 API로 만들기.** Developer ID 인증서는 계정 주인만 만들 수 있어서 API가 거절했다(403). 개발자 사이트에서 만들었다.

## 결과

- 첫 서명판부터 Mac 사용자는 경고 없이 앱을 연다. 업데이트 뒤 권한을 다시 묻는 일이 줄어든다(같은 서명자).
- 공증은 빌드마다 몇 분을 더 쓴다. Apple 공증 서비스가 느리거나 멈추면 Mac 빌드가 실패한다.
- 인증서는 2028-01-02에 끝난다. 그 전에 새로 만들어 비밀값을 바꾼다. 개인 키를 잃거나 새면 개발자 사이트에서 인증서를 폐기하고 새로 만든다.
- 실제 Mac에서 경고 없이 열리는지는 Mac 사용자의 보고로 확인한다.
- 시험(`apps/shell/tests/update-feed-config.test.ts`)이 두 서명 방식의 설정을 지킨다.
