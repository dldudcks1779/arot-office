import type { zh } from './zh'

export const en = {
  aiAssistant: 'AI Assistant',
  cardChecking: 'Checking…',
  cardNotInstalled: 'Not installed',
  cardSignedOut: 'Not signed in',
  cardSigningIn: 'Signing in…',
  cardReady: 'Connected',
  cardReadyPlan: 'Connected · {plan}',
  cardMetered: 'Signed in, but not with a subscription',
  cardMeteredAccepted: 'In use · charged by usage',
  cardError: 'The connection could not be checked',
  cardErrNeedsUpdate: 'The {provider} program on this PC is too old. Update it, then check again.',
  cardErrNeedsUpdateVersion:
    'The {provider} program on this PC ({version}) is too old; {minimum} or newer is needed. Run {command} in a terminal, then check again.',
  cardErrNeedsUpdatePath: 'The file this app runs:',
  cardErrNeedsUpdateWindows:
    'Updating {provider} inside WSL (Ubuntu) or in another folder does not change this file. Run {command} in Windows PowerShell.',
  claudeDesktopNote:
    'The Claude desktop app is not Claude Code, which this app runs. Claude Code is a separate program used in a terminal, so installing or updating the desktop app does not change it.',
  cardErrTimeout: 'The {provider} program did not answer in time. Check again in a moment.',
  cardErrFailed: 'Something went wrong while checking {provider}. Check again.',
  actionInstall: 'Install',
  actionLogin: 'Sign in',
  actionLoginWindow: 'Browser did not open?',
  actionLoginWithCode: 'Browser showed a code?',
  actionLoginBrowser: 'Sign in in the browser instead',
  actionRecheck: 'Check again',
  actionAcceptMetered: 'Use anyway',
  actionInstallHelp: 'Official install guide',
  actionOpenSettings: 'Open settings',
  actionDismiss: 'Dismiss',
  actionSwitchAccount: 'Sign in with another account',
  actionLogout: 'Sign out',
  installNote: "{vendor}'s official install command runs in a new terminal window.",
  loginNote: "The sign-in page that opens is {vendor}'s own.",
  signingInBrowserNote:
    'Sign in to your {vendor} account in the browser that opened and allow access. It connects by itself when you are done.',
  signingInWindowNote:
    'Follow the guide at the top of the sign-in window that just opened. Sign in on the {vendor} page that opened in your browser: the window then closes and you are connected. A sign-in page that was open before no longer works; close it.',
  meteredWarning: 'This is not a subscription: you are charged for what you use.',
  meteredMeaning:
    'This login is an API key or a pay-as-you-go account, or its type could not be confirmed. "Use anyway" lets AI run on this connection, and every request is billed to that account.',
  connectTitle: 'Connect an AI to get started',
  connectBody:
    'AI runs on the Claude, ChatGPT, or Google Antigravity subscription you already have. No API key is needed.',
  connectProviderTitle: 'The {provider} connection cannot be used right now',
  connectRequestHeld:
    'Your request will be sent once the connection works. If you change the text, it will not be sent automatically.',
  connectKeyBody:
    'The {provider} setup is not finished. Complete it in Settings, or choose another AI.',
  errNotConnected:
    'No AI is connected. Connect a Claude, ChatGPT, Codex, or Antigravity subscription, or a free AI, first.',
  errNotInstalled: 'The {provider} program was not found on this PC.',
  errSignedOut: 'The {provider} sign-in has expired. Sign in again to continue.',
  errRateLimit: 'The {provider} subscription limit has been used up.',
  errRateLimitReset: 'The {provider} subscription limit has been used up. It resets at {time}.',
  errChatGptAppLimit:
    'This app has used up the ChatGPT usage it can draw on. The limit may be your whole plan’s or one set for this app. Check Settings → Usage in ChatGPT.',
  errUnsafeTools:
    'The {provider} program started with its own tools turned on, so the run was stopped for safety.',
  errMeteredNotAccepted:
    'The {provider} connection is a pay-as-you-go login that you have not allowed yet. Choose "Use anyway" in the connection settings to use it.',
  errNeedsUpdate: 'The {provider} program is too old for this feature. Update it and try again.',
  errHeadlessLimit: 'The hourly limit for automatic requests has been reached.',
  errHeadlessLimitReset:
    'The hourly limit for automatic requests has been reached. Requests are possible again at {time}.',
  connectFreeHint:
    'Without a subscription, you can connect a free AI in Settings in about a minute.',
  actionConnectFree: 'Connect with an API key',
  errFreeLimit:
    "Today's free allowance is used up. Try again tomorrow, or choose another AI in Settings.",
  errFreeLimitReset: "Today's free allowance is used up. You can use it again at {time}.",
  errFreeTierModel:
    "This model has no free tier, so a free key cannot use it. Pick a model the free tier covers (such as a Flash model), or turn on billing in the provider's console.",
  continueWith: 'Continue with {provider}',
  continueMeteredNote:
    'The {provider} connection is not a subscription: continuing is charged by usage.',
  usageLine: '{percent}% used · resets at {time}',
  usageWindowFiveHour: '5-hour limit',
  usageWindowSevenDay: '7-day limit',
  noticeTitle: 'Before you use AI with your subscription',
  noticeSend:
    'Document content and your conversation are sent to Anthropic, OpenAI, or Google under your own account. Each request also carries the name, title and description of every skill set to “AI decides”; skills in use, and skill files the AI reads, go along with them.',
  noticeTraining:
    'Whether that content is used to train AI is decided by your own account settings at that company.',
  noticeCodexHistory:
    'This app turns off conversation history saving in Codex, but Codex may still keep its own diagnostic logs on this PC.',
  noticePdfWholeDocument:
    'In the PDF editor, AI page reading and document translation may send page images and the whole text of the document.',
  noticeAck: 'Got it',
  codexNotice:
    'Using a Codex subscription inside an app is not a method officially recommended by OpenAI.',
  truncatedNotice: 'The input was too long, so part of it was cut off before sending.',
  pickerAuto: 'Automatic',
  pickerAutoUsing: 'Automatic · {provider}',
  pickerAutoUsingModel: 'Automatic · {provider} · {model}',
  pickerDefaultModel: 'Default model',
  pickerDefaultModelNamed: 'Default model · {model}',
  pickerSubscription: 'Subscription',
  pickerPaid: 'Paid',
  pickerPaidTitle: 'Charged by usage, not covered by a subscription',
  pickerNotConnected: 'Connect AI',
  guideQuestion: 'Which AI do you already use?',
  guidePathClaudeTitle: 'I pay for Claude',
  guidePathClaudeBody: 'Needs a Pro or Max plan. A free Claude account cannot connect.',
  guidePathCodexTitle: 'I use ChatGPT',
  guidePathCodexBody:
    "Sign in to OpenAI's Codex program with your ChatGPT account. The free plan allows only a little use.",
  guidePathFreeTitle: 'None of these yet',
  guidePathFreeBody:
    "Connect a free AI in about a minute. While you use it for free, what you send may be used to improve that company's AI.",
  guideBack: 'Choose another way',
  guideBadgeReady: 'Connected',
  guideBadgeInstalled: 'Installed',
  guideBadgeCheck: 'Needs attention',
  guideStepsLabel: 'Connection steps',
  stepInstall: 'Install the program',
  stepLogin: 'Sign in',
  stepReady: 'Connected',
  installReturnNote:
    'That window may show nothing for a few minutes while it downloads. Leave it open. When the install has finished, come back here. The app checks again by itself.',
  loginHowNote:
    'A browser opens when you press it. Sign in with your {vendor} account and press Allow; the connection finishes by itself.',
  signingInStalledNote:
    'If no sign-in page opened in your browser, open the sign-in window with the button below. If you are still signing in in the browser, finish there instead: the button stops that sign-in and starts over.',
  actionLoginWindowOpen: 'Open the sign-in window',
  loginUnfinishedNote:
    'The sign-in did not finish. If the browser showed a code, it has to be pasted into the sign-in window: open the window and sign in again there. A code shown earlier no longer works.',
  loginWindowTitle: '{provider} sign-in',
  loginWindowIntro:
    'This is the sign-in window of the {provider} program. The English text below comes from the {provider} program.',
  loginWindowStepBrowser:
    'When the {vendor} sign-in page opens in your browser, sign in and allow access. This window then closes by itself.',
  loginWindowStepAddress:
    "If no browser opened, drag over the address below that starts with https:// to select it, then right-click to copy it. Paste it into your browser's address bar to open the sign-in page.",
  loginWindowStepCode:
    'If the browser shows a code after you sign in, copy the whole code (use its copy button if there is one). Right-click once inside this window to paste it, then press Enter. It is normal that the pasted code does not appear.',
  loginWindowStepInvalid:
    'If you see "Invalid code", the code was not copied in full. Keep this window open, copy the code again, and paste it.',
  loginWindowClosing:
    'The sign-in did not finish. When you have read the messages above, press Enter to close this window. To try again, press the sign-in button again.',
  actionCancelLogin: 'Cancel sign-in',
  actionUpdate: 'Update',
  updateNote:
    "{vendor}'s official update runs in a new window when you press it. When it has finished there, come back here.",
  guideInfoHint:
    'Still stuck? Copy the connection details and send them to whoever is helping you. They contain no account and no file paths.',
  actionCopyInfo: 'Copy details for help',
  copyInfoDone: 'Copied',
  actionConnectHelp: 'See each step on screen (page in Korean)',
  guidePathChatGptBody:
    'Sign in with your ChatGPT account and use your plan. Nothing to install. The free plan allows only a little use.',
  guideUseCodex: 'Already use the Codex program on this PC? Connect with Codex',
  guideUseDirect: 'Connect directly in the app, without Codex',
  chatgptLoginNote:
    'A ChatGPT sign-in page opens in your browser. Sign in and allow this app to use your ChatGPT plan; the connection finishes by itself.',
  chatgptLoginUnfinishedNote:
    'The sign-in did not finish. Press it again to start over. The connection needs you to allow use of your ChatGPT plan.',
  chatgptLoginNoPlanNote:
    'You signed in to ChatGPT, but this app was not allowed to use your plan. Press it again and allow plan use on the consent page. If you did allow it, OpenAI may not offer this for your account (for example one managed by a company or school) or your plan. You can connect with the Codex program instead.',
  chatgptLoginDeniedNote:
    'You signed in in the browser, but OpenAI did not accept this connection, or its answer could not be checked. Make sure the date and time on this PC are right, then press it again to start over.',
  chatgptLoginNetworkNote:
    'The sign-in could not finish: OpenAI could not be reached, or no browser opened. Check the internet connection (including a company network, VPN or proxy), then press it again.',
  chatgptLoginWorkspacePolicyNote:
    'This ChatGPT account belongs to a workspace run by a company or school, and OpenAI does not let apps use a workspace’s ChatGPT plan. The workspace admin has no setting to allow it, so signing in again will not help. Sign in with a personal ChatGPT account (Go, Plus, or Pro), or connect through the Codex card instead.',
  chatgptLoginNotAllowedNote:
    'This app was not allowed to use your ChatGPT plan, or the browser came back from the sign-in with a failure. Press it again, sign in, and allow it on the consent page.',
  chatgptSigningInNote:
    'Sign in with your ChatGPT account in the browser that opened, and allow this app to use your plan. The connection finishes by itself.',
  chatgptPlanNote:
    'AI in this app runs on your ChatGPT plan. Disconnecting ends it for this app only; other programs on this PC stay signed in.',
  actionContinueWithChatGpt: 'Continue with ChatGPT',
  actionManageUsage: 'Manage usage',
  browserPageDoneTitle: 'Finishing in the app',
  browserPageDoneBody:
    'Close this tab and go back to the app. The app finishes the connection and shows you the result.',
  browserPageFailedTitle: 'The connection was not made',
  browserPageFailedBody: 'Go back to the app and try again.',
  cardOff: 'Off in this app',
  offNote:
    'This app neither runs the {provider} program nor checks on it. The {provider} sign-in on this PC, and its use in a terminal, stay as they are.',
  offElsewhereNote: 'You can turn it back on in Settings → AI.',
  offSwitchNote:
    '"Don\'t use in this app" keeps the {provider} sign-in on this PC and stops only this app. Sign out applies to the whole PC.',
  actionTurnOff: "Don't use in this app",
  actionTurnOn: 'Use again',
  connectOffTitle: '{provider} is turned off in this app',
  connectOffBody:
    'Press "Use again" on the {provider} card in Settings → AI, or choose another AI.',
  errOffInApp:
    '{provider} is turned off in this app, so nothing was run. You can turn it back on in Settings → AI.',
  guideBadgeOff: 'Off',
  guidePathAntigravityTitle: 'I use Google Antigravity',
  guidePathAntigravityBody:
    "Sign in to Google's Antigravity program with your Google account to use your Google AI plan.",
  antigravityCardNote:
    'Runs in the AI panel and Agent mode through the official Antigravity CLI ACP protocol. Under Google’s terms, Google employees and contractors may view what you exchange, and it may be used to improve Google products, so do not send confidential material. Whether it is used for improvement is set in Antigravity settings. For ages 18 and over. Runs from this app do not spend AI credits after your plan limit is reached.',
  copilotCardNote:
    'This connection is a trial. “Automatic” does not choose it, so select it yourself to use it. It works in the AI panel only. Each request spends the AI credits of your Copilot plan, and a free plan can reach its limit quickly. On individual plans, what you exchange may be used to train models unless you turn that off in GitHub settings, so do not send confidential material. If you are signed in to the GitHub CLI, that sign-in is used. Google Drive documents are not sent over this connection.',
  errChatOnly:
    'The {provider} connection works only in the AI chat. For this task, choose another AI in Settings → AI.',
  freeSolarDesc:
    'Up to 100 free conversations a day, with no sign-in and no API key. A long task can count as several conversations. It is used only while it is on, and no other AI switches to it on its own.',
  freeSolarTurnOn: 'Turn on',
  freeSolarTurnOff: 'Turn off',
  freeSolarOn: 'On',
  freeSolarOff: 'Off',
  freeSolarStarting: 'Starting…',
  freeSolarQuota:
    'Free conversations left today: {remaining}/{limit} (resets at midnight Korea time)',
  freeSolarPrivacy:
    "While it is on, your conversation and this installation's free-use token are sent to the Solar Free service. The service judges the country and network from the connecting address. Without the optional consent, your conversations are not stored.",
  errSolarDaily: "Today's free conversations are used up. They reset at midnight Korea time.",
  errSolarDailyReset: "Today's free conversations are used up. You can use it again at {time}.",
  errSolarNetworkDaily:
    "This network's free use for today is used up. Use another network, or try again after midnight Korea time.",
  errSolarMonth: "This month's Solar Free allowance is used up. You can use it again next month.",
  errSolarShared:
    'Free use is limited on this network because it was used from several networks today. It still works on the networks you used earlier today.',
  errSolarTooNew: 'Free use is limited for a while. Try again in a few hours.',
  errSolarRevoked: 'Free use was withdrawn. Try turning Solar Free on again in Settings → AI.',
  errSolarRegion: 'Solar Free cannot be started from outside Korea right now. Try again later.',
  errSolarNetwork: 'Solar Free cannot be used on this network (cloud or hosting).',
  errSolarInstallLimit:
    'Too many installations on this network started free use. Try again tomorrow.',
  errSolarPaused: 'Solar Free is paused. It is checked again when the app starts next.',
  errSolarInstallsPaused: 'Solar Free cannot be started right now. Try again later.',
  errSolarTooLarge: 'The content is too long. Shorten the conversation and try again.',
  errSolarRejected:
    'The request could not be processed. Shorten the content or leave out images, then try again.',
  errSolarFailed: 'The request could not be processed.',
  errSolarUnavailable: 'A temporary error occurred. Try again shortly.',
  errSolarUnreachable: 'Solar Free could not be reached. Check your internet connection.',
  errSolarOffTopic:
    'Solar Free works only for document work in this app. If your request was about the document, say “in this document” and send it again.',
  connectFreeSolarTitle: 'Solar Free is turned off',
  connectFreeSolarBody:
    'Turn on Solar Free in Settings → AI to use it right away, with no sign-in. You can also choose another AI.',
  freeSolarQuotaLine: '{remaining} of {limit} free conversations left today',
  freeSolarQuotaTip: '{remaining} free conversations left today',
  freeSolarStatusOn: 'Connected',
  freeSolarStatusInUse: 'Connected · in use',
  freeSolarStatusOff: 'Not connected',
  freeSolarBadgeFree: 'Free',
  freeSolarBadgeKey: 'Own key',
  freeSolarKeyOpen: 'Use my own Upstage key',
  freeSolarKeyTitle: 'Upstage API key',
  freeSolarKeyMake: 'Make a key',
  freeSolarKeyConnect: 'Connect',
  freeSolarKeyCost: 'With your own Upstage key, your Upstage account is charged.',
  freeSolarKeyInUse: 'Your Upstage key · no daily limit, charged to your Upstage account',
  freeSolarKeyDisconnect: 'Disconnect key',
  freeSolarKeyInvalid: 'This key cannot be used. Check that you copied the whole key.',
  freeSolarKeyNetwork:
    'The key could not be checked. Check your internet connection and press again.',
  freeSolarOtherAi: 'Other AI settings',
  freeSolarExhausted:
    "Today's {limit} Solar Free conversations are used up. You can use it free again from {time}.",
  freeSolarStartTitle: 'Start with Solar Free',
  freeSolarStartBody:
    'No key and no sign-up, free up to 100 conversations a day. A long task can count as several conversations. What you send to the AI goes to Upstage; without the optional consent, your conversations are not stored.',
  guideOtherFreeTitle: 'Connect another free AI',
  guideOtherFreeBody: 'Connect OpenRouter or Google Gemini.',
  freeSolarSectionTitle: 'Use for free',
  freeSolarSectionBody:
    'Without a subscription you can connect a free AI and use it right away. There is a daily limit.',
  freeSolarProvidedBy: 'Free AI provided by Upstage',
  freeSolarOfferTitle: 'Send it with Solar Free now?',
  freeSolarOfferBody:
    'Free up to 100 conversations a day, with no sign-in. A long task can count as several conversations. What you send goes to Upstage; without the optional consent, your conversations are not stored.',
  freeSolarOfferSend: 'Send with Solar Free',
  freeSolarOfferOther: 'Connect another AI',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: 'Collected by: Upstage',
  freeSolarNoticeLead:
    'To provide Solar Free, the following information is collected automatically, whether or not you consent.',
  freeSolarNoticeItems:
    'Items: connection information (IP), app install token, service usage records\nPurpose: Solar Free authentication, usage limit management, prevention of misuse\nRetention period: 1 year',
  freeSolarPrivacyPolicy: 'Privacy Policy',
  freeSolarDataLead:
    'Your conversations are stored only if you agree to both items below. If you do not, your conversations are used only to produce answers and are not stored.',
  freeSolarDataAll: 'Agree to all optional items',
  freeSolarDataUse: '[Optional] 1. Consent to the use of conversations',
  freeSolarDataUseDetail:
    'Your conversations (requests and responses) are stored and used for service diagnosis, model evaluation and model training.\nRetention period: 1 year\nModels the conversations were used to train are not deleted.\nYou may refuse to consent; refusing does not limit your use of Solar Free.',
  freeSolarDataUseTerms: 'Terms of Service, Article 22',
  freeSolarDataPersonal: '[Optional] 2. Consent to the collection and use of personal information',
  freeSolarDataPersonalDetail:
    'Items: personal information contained in your conversations\nPurpose: service diagnosis, model evaluation, model training\nPersonal information such as phone numbers and email addresses is masked before it is stored.\nRetention period: 1 year\nYou may refuse to consent; refusing does not limit your use of Solar Free.',
  freeSolarDataDetails: 'Details',
  freeSolarDataWithdraw:
    'You can turn these off in Settings at any time. Once off, nothing more is stored, and the stored original data is deleted after 5 days.',
  freeSolarDataNoDrive: 'While you consent, Google Drive files are not sent to Solar Free.',
  freeSolarDataAgreedOn: 'Agreed on {date}',
  freeSolarDataWithdrawn:
    'From now on nothing is stored. The stored original data will be deleted in 5 days.',
  freeSolarMinAge:
    'Solar Free is only for people aged 14 or over. Use under 14 needs the consent of a legal guardian.',
  freeSolarTermsName: "Upstage's Terms of Service",
  freeSolarTermsPress: 'By pressing [{button}], you agree to {terms}.',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
