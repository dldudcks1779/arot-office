# 0214. 사용자 MCP 주소의 열쇠를 봉인하고 평문 연결을 검증한 주소에 묶는다

- 날짜 2026-12-05
- 상태 채택
- 관련 결정 [0100](0100-user-mcp-servers.md)

## 맥락

사용자 MCP 주소의 쿼리는 등록 파일과 설정 화면에 그대로 보였다. 평문 HTTP는 이름을 풀어 사설망인지 확인한 뒤 Electron에 요청을 맡겼다. Electron은 연결할 때 자체 주소 풀이 또는 시스템 프록시를 사용했다.

## 결정

- 쿼리 매개변수 이름을 URL 디코딩한 뒤 소문자로 바꾸고 밑줄과 붙임표를 빼서 비교한다. 판정 목록은 `key`, `apikey`, `token`, `accesstoken`, `refreshtoken`, `idtoken`, `authtoken`, `bearertoken`, `secret`, `clientsecret`, `password`, `passwd`, `auth`, `authorization`, `sig`, `signature`, `credential`, `credentials`, `xamzcredential`, `xamzsignature`, `xamzsecuritytoken`, `xgoogcredential`, `xgoogsignature`다.
- 값이 있는 자리를 `__IEUM_MCP_SECRET_<순번>__`으로 바꾸고, 원래 값은 `urlQuerySecrets`에서 기존 운영체제 봉인으로 보관한다. 순번은 디코딩한 같은 이름이 나온 차례다. 쿼리 순서와 인코딩은 유지한다. 평문으로 저장된 값은 파일을 처음 읽을 때 원자적으로 옮긴다. 봉인을 쓸 수 없으면 값은 메모리에만 남고 앱을 다시 켜면 다시 넣어야 한다.
- 설정 화면과 붙여넣기 미리보기는 가린 주소를 쓴다. 같은 출처에서 자리표시를 그대로 보내면 그 자리에 연결된 값을 유지한다. 다른 출처에는 이어 주지 않는다. 연결 객체를 만들 때 메인 프로세스에서 복원한다. OAuth 탐색에 건네는 주소에는 해당 매개변수를 빼고, 시스템 프록시를 조회할 때에는 가린 주소를 쓴다.
- 평문 HTTP는 기존처럼 루프백과 사설망 허용 범위만 쓴다. 이름 풀이 결과를 모두 판정하고, 통과한 결과만 Node의 실제 연결에 넘긴다. IP 주소는 판정한 그대로 연결하고, 등록한 호스트를 HTTP `Host`에 쓴다. Electron의 시스템 프록시 판정이 `DIRECT`인 경우에만 붙는다. 프록시를 요구하는 평문 경로는 연결을 거절한다. OAuth의 HTTP 요청도 같은 전송을 거친다. HTTPS는 Electron 전송과 시스템 프록시를 계속 쓴다.

## 원본과 다른 점

사용자 MCP의 보관과 통신은 이음오피스의 사용자 MCP 허브에 있는 기능이다. 수정 범위는 껍데기 앱의 허브와 전송부다.

## 결과

이름으로 판정하는 목록에 속하는 값이 주소에 있을 때 설정 파일과 설정 화면에 자리표시가 남는다. 평문 전송에 프록시가 필요한 서버는 HTTPS나 시스템 프록시의 직접 연결 설정이 필요하다.
