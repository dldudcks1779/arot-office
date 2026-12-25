# 0216. 기본 AI의 Codex는 권한 프로필을 확인한 뒤 요청한다(Windows는 MXC 격리로)

2026-12-05

## 맥락

Codex의 자체 셸 도구를 끌 수 없어 기본 AI는 `genoffice` 권한 프로필로 셸 읽기를 운영체제 경로와 해당 실행의 임시 폴더로 좁힌다. 기존 코드는 프로필을 확인하지 못하면 디스크 읽기를 허용하는 `read-only` 격리로 다시 열었다. 쓰기를 막더라도 기본 AI의 요청과 관계없는 파일을 읽을 수 있었다.

앱이 확인하는 `thread/start.activePermissionProfile`은 Codex 0.127.0의 응답 형식에는 없고 0.128.0부터 있다. Windows는 버전과 관계없이 사정이 달랐다. 기본(권한 상승) 격리가 `:root` 읽기가 없는 프로필을 거절해서, Windows의 기본 AI는 늘 `read-only`로 내려가 있었다. 2026-12-05 이 PC(Windows 11, Codex 0.174.0)에서 실제 구독으로 확인했다. 기본 격리로는 프로필이 확인되지 않았다. `windows.sandbox="mxc"`로 띄우자 프로필이 확인되고 답이 왔다(에이전트 모드가 이미 쓰는 격리, engineering-notes).

## 결정

- Windows에서는 기본 AI의 Codex app-server를 `windows.sandbox="mxc"`로 띄운다(`codexAppServerLaunchArgs`). 그림 스레드도 같은 프로세스를 쓴다.
- 기본 AI는 `thread/start` 응답에서 지정한 프로필을 확인하고 MCP 서버가 꺼진 것을 검사한 뒤에만 모델에 입력을 보낸다. 프로필을 확인하지 못한 스레드의 ID가 있으면 정리를 요청한다.
- Mac·Linux에서 프로필 시작 요청이 실패하거나 확인되지 않으면 기존 `needs-update` 안내로 멈춘다. 이미 구체적인 `AiRunError`로 확인된 실패는 그 오류를 그대로 전달한다.
- Windows에서 MXC를 쓸 수 없어 프로필이 확인되지 않으면 예전처럼 `read-only` 격리로 계속한다. MXC가 없는 Windows는 Codex 버전을 올려도 프로필을 받을 수 없으므로, 멈추면 그 PC에서 Codex를 아예 쓸 수 없게 되기 때문이다.

## 버린 대안

- 모든 운영체제에서 멈추기: MXC가 없는 Windows의 Codex 채팅이 막히고, 안내하는 업데이트로도 풀리지 않는다.
- 지금처럼 두기: Windows 사용자 대부분이 넓은 읽기 범위로 계속 돈다.

## 원본과 다른 점

원본에서 받아온 채팅 스레드 시작 코드는 권한 프로필을 확인하지 못하면 어느 운영체제에서나 `sandbox: 'read-only'`로 재시도하고, Windows 격리를 지정하지 않았다. 이 결정의 적용 범위는 기본 AI의 대화와 같은 브리지를 타는 일회성 응답이다. 에이전트 모드는 결정 0032, 그림 한 장은 결정 0145를 따른다.

## 결과

- Windows에서 MXC가 있는 PC는 기본 AI의 Codex 읽기가 플랫폼 경로와 임시 폴더로 좁아진다.
- Mac·Linux에서 0.127.0 이하처럼 프로필 ID를 반환하지 않는 설치본은 Codex 업데이트가 필요하다.
- MXC가 없는 Windows는 예전처럼 넓은 읽기 범위로 남는다(findings).
