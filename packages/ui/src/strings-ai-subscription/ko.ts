import type { zh } from './zh'

export const ko = {
  aiAssistant: 'AI 도우미',
  cardChecking: '확인 중…',
  cardNotInstalled: '설치되지 않음',
  cardSignedOut: '로그인 필요',
  cardSigningIn: '로그인하는 중…',
  cardReady: '연결됨',
  cardReadyPlan: '연결됨 · {plan}',
  cardMetered: '구독이 아닌 방식으로 로그인됨',
  cardMeteredAccepted: '사용 중 · 쓴 만큼 요금 발생',
  cardError: '연결을 확인하지 못했습니다',
  cardErrNeedsUpdate: '이 PC의 {provider} 프로그램 버전이 낮습니다. 업데이트한 뒤 다시 확인하세요.',
  cardErrNeedsUpdateVersion:
    '이 PC의 {provider} 프로그램({version})이 오래되었습니다. {minimum} 이상이 필요합니다. 터미널에서 {command}를 실행한 뒤 다시 확인하세요.',
  cardErrNeedsUpdatePath: '이 앱이 실행하는 파일:',
  cardErrNeedsUpdateWindows:
    'WSL(Ubuntu)이나 다른 폴더에 설치된 {provider}를 업데이트해도 이 파일은 바뀌지 않습니다. Windows PowerShell에서 {command}를 실행하세요.',
  claudeDesktopNote:
    'Claude 데스크톱 앱은 이 앱이 실행하는 Claude Code가 아닙니다. Claude Code는 터미널에서 쓰는 별도 프로그램이라, 데스크톱 앱을 설치하거나 업데이트해도 바뀌지 않습니다.',
  cardErrTimeout: '{provider} 프로그램이 제때 응답하지 않았습니다. 잠시 뒤 다시 확인하세요.',
  cardErrFailed: '{provider} 연결을 확인하는 중에 문제가 생겼습니다. 다시 확인해 보세요.',
  actionInstall: '설치',
  actionLogin: '로그인',
  actionLoginWindow: '브라우저가 열리지 않았나요?',
  actionLoginWithCode: '브라우저에 코드가 나왔나요?',
  actionLoginBrowser: '브라우저에서 다시 로그인',
  actionRecheck: '다시 확인',
  actionAcceptMetered: '그래도 사용',
  actionInstallHelp: '공식 설치 안내',
  actionOpenSettings: '설정 열기',
  actionDismiss: '닫기',
  actionSwitchAccount: '다른 계정으로 로그인',
  actionLogout: '로그아웃',
  installNote: '{vendor}의 공식 설치 명령이 새 터미널 창에서 실행됩니다.',
  loginNote: '열리는 로그인 화면은 {vendor}의 것입니다.',
  signingInBrowserNote:
    '열린 브라우저에서 {vendor} 계정으로 로그인하고 허용을 누르세요. 끝나면 저절로 연결됩니다.',
  signingInWindowNote:
    '방금 열린 로그인 창 맨 위의 안내를 따라 주세요. 브라우저에 새로 열린 {vendor} 로그인 화면에서 로그인하면 창이 저절로 닫히고 연결됩니다. 먼저 열려 있던 로그인 화면은 더 이상 쓰이지 않으니 닫으세요.',
  meteredWarning: '구독이 아니라 쓴 만큼 요금이 나갑니다.',
  meteredMeaning:
    'API 키나 종량제 계정으로 로그인되어 있거나, 로그인 방식을 확인하지 못한 상태입니다. "그래도 사용"을 누르면 이 연결로 AI를 쓰게 되고, 요청할 때마다 그 계정에 요금이 청구됩니다.',
  connectTitle: 'AI를 쓰려면 먼저 연결하세요',
  connectBody:
    '이미 쓰고 있는 Claude, ChatGPT 또는 Google Antigravity 구독으로 AI를 씁니다. API 키는 필요 없습니다.',
  connectProviderTitle: '{provider} 연결을 지금 쓸 수 없습니다',
  connectRequestHeld:
    '연결되면 방금 보낸 요청을 이어서 보냅니다. 입력한 글을 고치면 저절로 보내지 않습니다.',
  connectKeyBody:
    '{provider} 설정이 아직 끝나지 않았습니다. 설정에서 마무리하거나 다른 AI를 선택하세요.',
  errNotConnected:
    '연결된 AI가 없습니다. Claude·ChatGPT·Codex·Antigravity 구독이나 무료 AI를 먼저 연결하세요.',
  errNotInstalled: '이 PC에서 {provider} 프로그램을 찾지 못했습니다.',
  errSignedOut: '{provider} 로그인이 풀렸습니다. 다시 로그인한 뒤 계속하세요.',
  errRateLimit: '{provider} 구독 한도를 모두 썼습니다.',
  errRateLimitReset: '{provider} 구독 한도를 모두 썼습니다. {time}에 초기화됩니다.',
  errChatGptAppLimit:
    'ChatGPT에서 이 앱이 쓸 수 있는 사용량을 다 썼습니다. 요금제 전체의 한도이거나 이 앱에 정해 둔 한도일 수 있습니다. ChatGPT 설정 → 사용량에서 확인하세요.',
  errUnsafeTools:
    '{provider} 프로그램이 자체 도구를 켠 채로 시작되어, 안전을 위해 실행을 멈췄습니다.',
  errMeteredNotAccepted:
    '{provider} 연결은 쓴 만큼 요금이 나가는 로그인인데 아직 허용하지 않았습니다. 연결 설정에서 "그래도 사용"을 눌러야 쓸 수 있습니다.',
  errNeedsUpdate:
    '{provider} 프로그램 버전이 낮아 이 기능을 쓸 수 없습니다. 업데이트한 뒤 다시 시도하세요.',
  errHeadlessLimit: '자동 호출의 시간당 한도에 도달했습니다.',
  errHeadlessLimitReset: '자동 호출의 시간당 한도에 도달했습니다. {time}부터 다시 가능합니다.',
  connectFreeHint: '구독이 없어도 설정에서 무료 AI를 1분 안에 연결할 수 있습니다.',
  actionConnectFree: 'API 키로 연결',
  errFreeLimit:
    '오늘 쓸 수 있는 무료 사용량을 다 썼습니다. 내일 다시 쓰거나 설정에서 다른 AI를 고르세요.',
  errFreeLimitReset: '오늘 쓸 수 있는 무료 사용량을 다 썼습니다. {time}부터 다시 쓸 수 있습니다.',
  errFreeTierModel:
    '이 모델은 무료 등급이 없어서 무료 키로는 쓸 수 없습니다. 무료로 쓸 수 있는 모델(Flash 등)을 고르거나, 그 회사의 콘솔에서 결제를 켜세요.',
  continueWith: '{provider}로 계속',
  continueMeteredNote: '{provider} 연결은 구독이 아닙니다. 계속하면 쓴 만큼 요금이 나갑니다.',
  usageLine: '{percent}% 사용 · {time}에 초기화',
  usageWindowFiveHour: '5시간 한도',
  usageWindowSevenDay: '7일 한도',
  noticeTitle: '구독으로 AI를 쓰기 전에',
  noticeSend:
    '문서 내용과 대화는 사용자 본인 계정으로 Anthropic, OpenAI 또는 Google에 전송됩니다. 요청마다 "스스로 쓰기"로 둔 스킬의 이름·제목·설명이 함께 가고, 쓰는 스킬의 글과 AI가 읽은 스킬 파일도 함께 전송됩니다.',
  noticeTraining: '그 내용이 AI 학습에 쓰이는지는 해당 회사의 사용자 계정 설정에 따라 정해집니다.',
  noticeCodexHistory:
    '이 앱은 Codex의 대화 기록 저장을 꺼 둡니다. 다만 Codex가 자체 진단 로그를 이 PC에 남길 수 있습니다.',
  noticePdfWholeDocument:
    'PDF 편집기에서는 AI 페이지 읽기와 문서 번역 때 페이지 그림과 문서 전체의 글이 보내질 수 있습니다.',
  noticeAck: '확인',
  codexNotice: '앱에서 Codex 구독을 쓰는 것은 OpenAI가 공식 권장하는 방식이 아닙니다.',
  truncatedNotice: '입력이 너무 길어 일부를 잘라내고 보냈습니다.',
  pickerAuto: '자동',
  pickerAutoUsing: '자동 · {provider}',
  pickerAutoUsingModel: '자동 · {provider} · {model}',
  pickerDefaultModel: '기본 모델',
  pickerDefaultModelNamed: '기본 모델 · {model}',
  pickerSubscription: '구독',
  pickerPaid: '유료',
  pickerPaidTitle: '구독이 아니라 쓴 만큼 요금이 나가는 연결입니다',
  pickerNotConnected: 'AI 연결',
  guideQuestion: '지금 쓰고 있는 AI가 있나요?',
  guidePathClaudeTitle: 'Claude 유료 구독이 있어요',
  guidePathClaudeBody:
    'Pro 또는 Max 요금제가 있어야 합니다. 무료 Claude 계정으로는 연결되지 않습니다.',
  guidePathCodexTitle: 'ChatGPT를 써요',
  guidePathCodexBody:
    'ChatGPT 계정으로 OpenAI의 Codex 프로그램에 로그인해서 씁니다. 무료 요금제는 쓸 수 있는 양이 적습니다.',
  guidePathFreeTitle: '아직 없어요',
  guidePathFreeBody:
    '무료 AI를 1분 안에 연결할 수 있습니다. 무료로 쓰는 동안 보낸 내용은 그 회사의 AI 개선에 쓰일 수 있습니다.',
  guideBack: '다른 방법 고르기',
  guideBadgeReady: '연결됨',
  guideBadgeInstalled: '설치됨',
  guideBadgeCheck: '확인 필요',
  guideStepsLabel: '연결 단계',
  stepInstall: '프로그램 설치',
  stepLogin: '로그인',
  stepReady: '연결 완료',
  installReturnNote:
    '설치 창에는 내려받는 몇 분 동안 아무것도 나오지 않을 수 있습니다. 창을 닫지 말고 기다리세요. 설치가 끝나면 이 화면으로 돌아오세요. 앱이 저절로 다시 확인합니다.',
  loginHowNote:
    '누르면 브라우저가 열립니다. {vendor} 계정으로 로그인하고 허용을 누르면 저절로 연결됩니다.',
  signingInStalledNote:
    '브라우저에 로그인 화면이 열리지 않았다면 아래 버튼으로 로그인 창을 여세요. 브라우저에서 로그인하는 중이라면 누르지 말고 마저 끝내세요. 버튼을 누르면 하던 로그인은 멈추고 처음부터 다시 시작합니다.',
  actionLoginWindowOpen: '로그인 창 열기',
  loginUnfinishedNote:
    '로그인이 끝나지 않았습니다. 브라우저에 코드가 나왔다면 코드를 붙여 넣을 창이 필요합니다. 창을 열어 그 안내대로 다시 로그인하세요. 이미 나온 코드는 쓰이지 않습니다.',
  loginWindowTitle: '{provider} 로그인',
  loginWindowIntro:
    '이 창은 {provider} 프로그램의 로그인 창입니다. 아래에 이어지는 영어 글은 {provider} 프로그램이 보여 주는 안내입니다.',
  loginWindowStepBrowser:
    '브라우저에 {vendor} 로그인 화면이 열리면 로그인하고 허용을 누르세요. 끝나면 이 창은 저절로 닫힙니다.',
  loginWindowStepAddress:
    '브라우저가 열리지 않으면 아래의 https://로 시작하는 주소를 마우스로 끌어 선택하고, 마우스 오른쪽 버튼을 눌러 복사하세요. 그 주소를 브라우저 주소창에 붙여 넣으면 로그인 화면이 열립니다.',
  loginWindowStepCode:
    '로그인한 뒤 브라우저에 코드가 나오면 코드 전체를 복사하세요(복사 버튼이 있으면 그것을 누르세요). 이 창 안에서 마우스 오른쪽 버튼을 한 번 눌러 붙여 넣고 Enter를 누르세요. 붙여 넣은 코드가 화면에 보이지 않는 것이 정상입니다.',
  loginWindowStepInvalid:
    '"Invalid code"가 나오면 코드가 덜 복사된 것입니다. 창을 닫지 말고 코드를 다시 복사해 붙여 넣으세요.',
  loginWindowClosing:
    '로그인이 끝나지 않았습니다. 위에 나온 내용을 확인했으면 Enter를 눌러 창을 닫으세요. 다시 하려면 로그인 버튼을 다시 누르세요.',
  actionCancelLogin: '로그인 취소',
  actionUpdate: '업데이트',
  updateNote:
    '누르면 {vendor}의 공식 업데이트가 새 창에서 실행됩니다. 창에서 업데이트가 끝나면 이 화면으로 돌아오세요.',
  guideInfoHint:
    '그래도 안 되나요? 연결 정보를 복사해서 도와줄 사람에게 보내세요. 계정과 파일 경로는 들어가지 않습니다.',
  actionCopyInfo: '도움 요청용 정보 복사',
  copyInfoDone: '복사했습니다',
  actionConnectHelp: '연결하는 방법 화면으로 보기',
  guidePathChatGptBody:
    'ChatGPT 계정으로 로그인하면 그 요금제 안에서 씁니다. 프로그램을 설치하지 않아도 됩니다. 무료 요금제는 쓸 수 있는 양이 적습니다.',
  guideUseCodex: '이 PC에서 Codex 프로그램을 이미 쓰고 있나요? Codex로 연결',
  guideUseDirect: 'Codex 없이 앱에서 바로 연결',
  chatgptLoginNote:
    '누르면 브라우저에 ChatGPT 로그인 화면이 열립니다. 로그인한 뒤 이 앱이 ChatGPT 요금제를 쓰도록 허용하면 저절로 연결됩니다.',
  chatgptLoginUnfinishedNote:
    '로그인이 끝나지 않았습니다. 다시 누르면 처음부터 시작합니다. ChatGPT 요금제 사용을 허용해야 연결됩니다.',
  chatgptLoginNoPlanNote:
    'ChatGPT 로그인은 됐지만 이 앱이 요금제를 쓰는 허용을 받지 못했습니다. 다시 누르고 허용 화면에서 요금제 사용을 허용하세요. 허용했는데도 이렇다면, 이 계정(회사·학교에서 관리하는 계정 등)이나 요금제에는 OpenAI가 이 사용을 열지 않았을 수 있습니다. 그럴 때는 Codex 프로그램으로 연결할 수 있습니다.',
  chatgptLoginDeniedNote:
    '브라우저에서는 로그인했지만 OpenAI가 이 연결을 받아 주지 않았거나, 돌아온 답이 확인되지 않았습니다. 이 PC의 날짜와 시각이 맞는지 확인한 뒤 다시 누르면 처음부터 시작합니다.',
  chatgptLoginNetworkNote:
    'OpenAI에 연결하지 못했거나 브라우저를 열지 못해 로그인을 마치지 못했습니다. 인터넷 연결(회사망, VPN, 프록시 포함)을 확인하고 다시 누르세요.',
  chatgptLoginWorkspacePolicyNote:
    '이 ChatGPT 계정은 회사나 학교가 관리하는 작업 공간에 속해 있어, OpenAI가 이 앱에서 작업 공간의 ChatGPT 요금제를 쓰는 것을 허용하지 않습니다. 작업 공간 관리자가 이 앱을 허용할 수 있는 설정은 없어서 다시 로그인해도 결과가 같습니다. 개인 ChatGPT 계정(Go, Plus, Pro)으로 로그인하거나, Codex 카드로 연결해 보세요.',
  chatgptLoginNotAllowedNote:
    '이 앱이 ChatGPT 요금제를 쓰도록 허용하지 않았거나, 브라우저가 로그인 실패로 돌아왔습니다. 다시 누르고 로그인한 뒤 허용 화면에서 허용하세요.',
  chatgptSigningInNote:
    '열린 브라우저에서 ChatGPT 계정으로 로그인하고, 이 앱이 요금제를 쓰도록 허용하세요. 끝나면 저절로 연결됩니다.',
  chatgptPlanNote:
    '이 앱에서 쓰는 AI는 ChatGPT 요금제 안에서 처리됩니다. 연결을 끊으면 이 앱에서만 끊기고, 이 PC의 다른 프로그램은 그대로입니다.',
  actionContinueWithChatGpt: 'ChatGPT로 계속',
  actionManageUsage: '사용량 관리',
  browserPageDoneTitle: '앱에서 마무리하는 중',
  browserPageDoneBody:
    '이 탭을 닫고 앱으로 돌아가세요. 앱에서 연결을 마무리하고 결과를 알려 드립니다.',
  browserPageFailedTitle: '연결하지 못했습니다',
  browserPageFailedBody: '앱으로 돌아가 다시 시도하세요.',
  cardOff: '이 앱에서 꺼 둠',
  offNote:
    '이 앱은 {provider} 프로그램을 실행하지도, 상태를 묻지도 않습니다. 이 PC의 {provider} 로그인과 터미널에서 쓰는 것은 그대로입니다.',
  offElsewhereNote: '설정 → AI에서 다시 쓸 수 있습니다.',
  offSwitchNote:
    '"이 앱에서 쓰지 않기"는 이 PC의 {provider} 로그인을 그대로 두고 이 앱에서만 멈춥니다. 로그아웃은 PC 전체에 적용됩니다.',
  actionTurnOff: '이 앱에서 쓰지 않기',
  actionTurnOn: '다시 쓰기',
  connectOffTitle: '{provider}를 이 앱에서 꺼 두었습니다',
  connectOffBody: '설정 → AI의 {provider} 카드에서 "다시 쓰기"를 누르거나 다른 AI를 고르세요.',
  errOffInApp:
    '{provider}를 이 앱에서 꺼 두어 실행하지 않았습니다. 설정 → AI에서 다시 쓸 수 있습니다.',
  guideBadgeOff: '꺼 둠',
  guidePathAntigravityTitle: 'Google Antigravity를 써요',
  guidePathAntigravityBody:
    'Google 계정으로 Antigravity 프로그램에 로그인해서 Google AI 요금제를 씁니다.',
  antigravityCardNote:
    '기본 AI 창과 에이전트 모드에서 Antigravity CLI의 공식 ACP 프로토콜로 동작합니다. Google 약관에 따라 Google 직원과 계약자가 주고받은 내용을 볼 수 있고 제품 개선에 쓰일 수 있으니, 비밀 자료는 보내지 마세요. 제품 개선에 쓸지는 Antigravity 설정에서 정합니다. 18세 이상만 쓸 수 있습니다. 이 앱에서 실행할 때는 요금제 한도를 넘어도 AI 크레딧을 쓰지 않습니다.',
  copilotCardNote:
    '시험 중인 연결입니다. ‘자동’은 이 연결을 고르지 않으니, 쓰려면 직접 고르세요. 기본 AI 창에서만 동작합니다. 쓴 만큼 Copilot 요금제의 AI 크레딧이 줄고, 무료 요금제는 한도에 금방 닿을 수 있습니다. 개인 요금제는 GitHub 설정에서 끄지 않으면 주고받은 내용이 모델 학습에 쓰일 수 있으니, 비밀 자료는 보내지 마세요. GitHub CLI에 로그인돼 있으면 그 로그인을 씁니다. Google 드라이브 문서는 이 연결로 보내지 않습니다.',
  errChatOnly:
    '{provider} 연결은 AI 대화에서만 쓸 수 있습니다. 이 작업에는 설정 → AI에서 다른 AI를 고르세요.',
  freeSolarDesc:
    '로그인이나 API 키 없이 하루 대화 100회까지 무료로 씁니다. 긴 작업은 여러 번으로 셀 수 있습니다. 켜야만 쓰이고, 다른 AI에서 저절로 넘어가지 않습니다.',
  freeSolarTurnOn: '켜기',
  freeSolarTurnOff: '끄기',
  freeSolarOn: '켜짐',
  freeSolarOff: '꺼짐',
  freeSolarStarting: '시작하는 중…',
  freeSolarQuota: '오늘 남은 무료 대화: {remaining}/{limit}회 (한국 시각 자정에 초기화)',
  freeSolarPrivacy:
    '켜면 대화 내용과 이 설치의 무료 사용 토큰이 Solar Free 서비스로 전송됩니다. 서비스는 접속 주소로 국가와 네트워크를 판단합니다. 선택 동의를 하지 않으면 대화 내용을 저장하지 않습니다.',
  errSolarDaily: '오늘의 무료 대화를 모두 썼습니다. 한국 시각 자정에 초기화됩니다.',
  errSolarDailyReset: '오늘의 무료 대화를 모두 썼습니다. {time}부터 다시 쓸 수 있습니다.',
  errSolarNetworkDaily:
    '이 네트워크의 오늘 무료 사용량이 모두 소진되었습니다. 다른 네트워크에서 쓰거나 한국 시각 자정 뒤에 다시 쓸 수 있습니다.',
  errSolarMonth: '이번 달 Solar Free 제공량이 모두 소진되었습니다. 다음 달에 다시 쓸 수 있습니다.',
  errSolarShared:
    '오늘은 여러 네트워크에서 사용되어 이 네트워크에서는 무료 사용이 제한되었습니다. 오늘 쓰던 네트워크에서는 계속 쓸 수 있습니다.',
  errSolarTooNew: '무료 사용이 잠시 제한되었습니다. 몇 시간 뒤에 다시 시도하세요.',
  errSolarRevoked: '무료 사용 권한이 해제되었습니다. 설정 → AI에서 Solar Free를 다시 켜 보세요.',
  errSolarRegion: '지금은 해외에서 Solar Free를 새로 시작할 수 없습니다. 잠시 후 다시 시도하세요.',
  errSolarNetwork: '지금 쓰는 네트워크(클라우드·호스팅)에서는 Solar Free를 쓸 수 없습니다.',
  errSolarInstallLimit:
    '이 네트워크에서 설치가 너무 많아 무료 사용을 시작할 수 없습니다. 내일 다시 시도하세요.',
  errSolarPaused: 'Solar Free 제공이 일시 중지되었습니다. 앱을 다시 켜면 다시 확인합니다.',
  errSolarInstallsPaused: '지금은 Solar Free를 새로 시작할 수 없습니다. 잠시 후 다시 시도하세요.',
  errSolarTooLarge: '내용이 너무 깁니다. 대화를 줄여 다시 시도하세요.',
  errSolarRejected: '요청을 처리하지 못했습니다. 내용을 줄이거나 그림을 빼고 다시 시도하세요.',
  errSolarFailed: '요청을 처리하지 못했습니다.',
  errSolarUnavailable: '일시적인 오류가 발생했습니다. 잠시 후 다시 시도하세요.',
  errSolarUnreachable: 'Solar Free 서비스에 연결하지 못했습니다. 인터넷 연결을 확인하세요.',
  errSolarOffTopic:
    'Solar Free는 이 앱의 문서 작업에만 쓸 수 있습니다. 문서에 관한 요청이었다면 “이 문서에서”를 넣어 다시 보내 주세요.',
  connectFreeSolarTitle: 'Solar Free가 꺼져 있습니다',
  connectFreeSolarBody:
    '설정 → AI에서 Solar Free를 켜면 로그인 없이 바로 쓸 수 있습니다. 다른 AI를 골라도 됩니다.',
  freeSolarQuotaLine: '오늘 무료 대화 {limit}회 중 {remaining}회 남음',
  freeSolarQuotaTip: '오늘 무료 대화 {remaining}회 남음',
  freeSolarStatusOn: '연결됨',
  freeSolarStatusInUse: '연결됨 · 사용 중',
  freeSolarStatusOff: '연결 안 됨',
  freeSolarBadgeFree: '무료',
  freeSolarBadgeKey: '키 사용',
  freeSolarKeyOpen: '내 Upstage 키로 쓰기',
  freeSolarKeyTitle: 'Upstage API 키',
  freeSolarKeyMake: '키 만들기',
  freeSolarKeyConnect: '연결',
  freeSolarKeyCost: '내 Upstage 키로 쓰면 Upstage 계정에 요금이 나갑니다.',
  freeSolarKeyInUse: '내 Upstage 키 · 하루 한도 없음, Upstage 계정에 요금이 나갑니다',
  freeSolarKeyDisconnect: '키 연결 해제',
  freeSolarKeyInvalid: '이 키는 쓸 수 없습니다. 복사한 키가 맞는지 확인하세요.',
  freeSolarKeyNetwork: '키를 확인하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 누르세요.',
  freeSolarOtherAi: '다른 AI 설정',
  freeSolarExhausted:
    '오늘 쓸 수 있는 Solar Free 대화 {limit}회를 다 썼습니다. {time}부터 다시 무료로 쓸 수 있습니다.',
  freeSolarStartTitle: 'Solar Free로 시작',
  freeSolarStartBody:
    '키도 가입도 필요 없고, 하루 대화 100회까지 무료입니다. 긴 작업은 여러 번으로 셀 수 있습니다. AI에 보낸 내용은 Upstage로 전송되며, 선택 동의를 하지 않으면 대화 내용을 저장하지 않습니다.',
  guideOtherFreeTitle: '다른 무료 AI 연결',
  guideOtherFreeBody: 'OpenRouter나 Google Gemini를 연결합니다.',
  freeSolarSectionTitle: '무료로 쓰기',
  freeSolarSectionBody:
    '구독이 없어도 무료 AI를 연결해 바로 쓸 수 있습니다. 하루에 쓸 수 있는 양에 한도가 있습니다.',
  freeSolarProvidedBy: 'Upstage가 제공하는 무료 AI',
  freeSolarOfferTitle: 'Solar Free로 바로 보낼까요?',
  freeSolarOfferBody:
    '로그인 없이 하루 대화 100회까지 무료입니다. 긴 작업은 여러 번으로 셀 수 있습니다. 보낸 내용은 Upstage로 전송되며, 선택 동의를 하지 않으면 대화 내용을 저장하지 않습니다.',
  freeSolarOfferSend: 'Solar Free로 보내기',
  freeSolarOfferOther: '다른 AI 연결',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: '수집 주체: 업스테이지',
  freeSolarNoticeLead:
    'Solar Free 제공을 위해 다음 정보가 동의 여부와 관계없이 자동으로 수집됩니다.',
  freeSolarNoticeItems:
    '항목: 접속 정보(IP), 앱 설치 토큰, 서비스 이용 기록\n목적: Solar Free 인증, 사용 한도 관리, 부정 사용 방지\n보유 기간: 1년',
  freeSolarPrivacyPolicy: '개인정보처리방침',
  freeSolarDataLead:
    '아래 두 항목에 모두 동의해야 대화 내용을 저장합니다. 동의하지 않으면 대화 내용은 답을 만드는 데만 쓰고 저장하지 않습니다.',
  freeSolarDataAll: '선택 항목 모두 동의',
  freeSolarDataUse: '[선택] 1. 대화 내용 활용 동의',
  freeSolarDataUseDetail:
    '대화 내용(요청과 응답)을 저장해 서비스 진단, 모델 평가, 모델 학습에 씁니다.\n보유 기간: 1년\n학습에 반영된 모델은 지우지 않습니다.\n동의를 거부할 수 있으며, 거부해도 Solar Free 이용에 제한이 없습니다.',
  freeSolarDataUseTerms: '이용약관 제22조',
  freeSolarDataPersonal: '[선택] 2. 개인정보 수집 및 이용 동의',
  freeSolarDataPersonalDetail:
    '항목: 대화 내용에 들어 있는 개인정보\n목적: 서비스 진단, 모델 평가, 모델 학습\n전화번호, 이메일 같은 개인정보는 가린 뒤 저장합니다.\n보유 기간: 1년\n동의를 거부할 수 있으며, 거부해도 Solar Free 이용에 제한이 없습니다.',
  freeSolarDataDetails: '자세히',
  freeSolarDataWithdraw:
    '설정에서 언제든 끌 수 있습니다. 끄면 그 뒤로 저장하지 않고, 5일이 지나면 저장된 원본 데이터를 지웁니다.',
  freeSolarDataNoDrive: '동의를 켠 동안에는 Google 드라이브 파일을 Solar Free로 보내지 않습니다.',
  freeSolarDataAgreedOn: '{date}에 동의함',
  freeSolarDataWithdrawn: '지금부터 저장하지 않습니다. 저장된 원본 데이터는 5일 뒤 지웁니다.',
  freeSolarMinAge:
    'Solar Free는 만 14세 이상만 쓸 수 있습니다. 만 14세 미만은 법정대리인의 동의가 필요합니다.',
  freeSolarTermsName: '업스테이지 이용약관',
  freeSolarTermsPress: '[{button}] 단추를 누르면 {terms}에 동의하는 것으로 봅니다.',
} satisfies Record<keyof typeof zh, string>
