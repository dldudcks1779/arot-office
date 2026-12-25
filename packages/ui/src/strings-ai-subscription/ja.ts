import type { zh } from './zh'

export const ja = {
  aiAssistant: 'AI アシスタント',
  cardChecking: '確認中…',
  cardNotInstalled: '未インストール',
  cardSignedOut: '未ログイン',
  cardSigningIn: 'ログイン中…',
  cardReady: '接続済み',
  cardReadyPlan: '接続済み · {plan}',
  cardMetered: 'ログイン済みですが、サブスクリプションではありません',
  cardMeteredAccepted: '使用中 · 従量課金',
  cardError: '接続を確認できませんでした',
  cardErrNeedsUpdate:
    'この PC の {provider} のプログラムが古すぎます。更新してから、もう一度確認してください。',
  cardErrNeedsUpdateVersion:
    'この PC の {provider} のプログラム（{version}）が古すぎます。{minimum} 以降が必要です。ターミナルで {command} を実行してから、もう一度確認してください。',
  cardErrNeedsUpdatePath: 'このアプリが実行するファイル:',
  cardErrNeedsUpdateWindows:
    'WSL（Ubuntu）や別のフォルダーにある {provider} を更新しても、このファイルは変わりません。Windows PowerShell で {command} を実行してください。',
  claudeDesktopNote:
    'Claude デスクトップアプリは、このアプリが実行する Claude Code ではありません。Claude Code はターミナルで使う別のプログラムなので、デスクトップアプリをインストールまたは更新しても変わりません。',
  cardErrTimeout:
    '{provider} のプログラムから時間内に応答がありませんでした。しばらくしてから、もう一度確認してください。',
  cardErrFailed: '{provider} の確認中に問題が発生しました。もう一度確認してください。',
  actionInstall: 'インストール',
  actionLogin: 'ログイン',
  actionLoginWindow: 'ブラウザーが開きませんか？',
  actionLoginWithCode: 'ブラウザにコードが表示されましたか？',
  actionLoginBrowser: 'ブラウザでやり直す',
  actionRecheck: '再確認',
  actionAcceptMetered: 'それでも使用',
  actionInstallHelp: '公式のインストール手順',
  actionOpenSettings: '設定を開く',
  actionDismiss: '閉じる',
  actionSwitchAccount: '別のアカウントでログイン',
  actionLogout: 'ログアウト',
  installNote: '{vendor} の公式インストールコマンドが新しいターミナルウィンドウで実行されます。',
  loginNote: '開くログイン画面は {vendor} のものです。',
  signingInBrowserNote:
    '開いたブラウザーで {vendor} のアカウントにログインし、アクセスを許可してください。終わると自動で接続されます。',
  signingInWindowNote:
    'いま開いたログインウィンドウの上部にある案内に従ってください。ブラウザーで新しく開いた {vendor} のログイン画面でログインすると、ウィンドウが自動で閉じて接続されます。前から開いていたログイン画面はもう使えないので、閉じてください。',
  meteredWarning: 'サブスクリプションではなく、使った分だけ料金が発生します。',
  meteredMeaning:
    'API キーまたは従量課金のアカウントでログインしているか、ログイン方法を確認できませんでした。「それでも使用」を選ぶと AI がこの接続で動作し、リクエストのたびにそのアカウントへ課金されます。',
  connectTitle: 'AI を接続して始めましょう',
  connectBody:
    'すでにお持ちの Claude、ChatGPT、または Google Antigravity のサブスクリプションで AI が動きます。API キーは不要です。',
  connectProviderTitle: '{provider} の接続は現在使用できません',
  connectRequestHeld:
    '接続できたら、先ほどの依頼を続けて送信します。入力内容を変更すると自動では送信しません。',
  connectKeyBody:
    '{provider} の設定がまだ完了していません。設定で完了するか、別の AI を選んでください。',
  errNotConnected:
    '接続された AI がありません。Claude・ChatGPT・Codex・Antigravity のサブスクリプション、または無料 AI を先に接続してください。',
  errNotInstalled: 'この PC で {provider} のプログラムが見つかりませんでした。',
  errSignedOut: '{provider} のログインが切れました。もう一度ログインしてから続けてください。',
  errRateLimit: '{provider} のサブスクリプションの上限に達しました。',
  errRateLimitReset:
    '{provider} のサブスクリプションの上限に達しました。{time} にリセットされます。',
  errChatGptAppLimit:
    'このアプリが使える ChatGPT の利用量を使い切りました。プラン全体の上限か、このアプリ用に設定した上限の可能性があります。ChatGPT の「設定 → 利用状況」で確認してください。',
  errUnsafeTools:
    '{provider} のプログラムが独自のツールを有効にしたまま起動したため、安全のため実行を停止しました。',
  errMeteredNotAccepted:
    '{provider} の接続は従量課金のログインで、まだ許可されていません。接続設定で「それでも使用」を選ぶと使えます。',
  errNeedsUpdate:
    '{provider} のプログラムが古く、この機能を利用できません。更新してからもう一度お試しください。',
  errHeadlessLimit: '自動呼び出しの 1 時間あたりの上限に達しました。',
  errHeadlessLimitReset:
    '自動呼び出しの 1 時間あたりの上限に達しました。{time} から再び利用できます。',
  connectFreeHint: 'サブスクリプションがなくても、設定から 1 分ほどで無料の AI を接続できます。',
  actionConnectFree: 'API キーで接続',
  errFreeLimit:
    '今日の無料利用分を使い切りました。明日もう一度お試しいただくか、設定で別の AI を選んでください。',
  errFreeLimitReset: '今日の無料利用分を使い切りました。{time} から再び利用できます。',
  errFreeTierModel:
    'このモデルには無料枠がないため、無料のキーでは使えません。無料枠で使えるモデル（Flash など）を選ぶか、提供元のコンソールで課金を有効にしてください。',
  continueWith: '{provider} で続行',
  continueMeteredNote:
    '{provider} の接続はサブスクリプションではありません。続行すると使った分だけ料金が発生します。',
  usageLine: '{percent}% 使用 · {time} にリセット',
  usageWindowFiveHour: '5 時間の上限',
  usageWindowSevenDay: '7 日間の上限',
  noticeTitle: 'サブスクリプションで AI を使う前に',
  noticeSend:
    '文書の内容と会話は、ご自身のアカウントで Anthropic、OpenAI、または Google に送信されます。リクエストごとに「AI に任せる」にしたスキルの名前・タイトル・説明も送られ、使うスキルの内容と、AI が読んだスキルのファイルも一緒に送信されます。',
  noticeTraining:
    'その内容が AI の学習に使われるかどうかは、その会社でのご自身のアカウント設定によって決まります。',
  noticeCodexHistory:
    'このアプリは Codex の会話履歴の保存をオフにしますが、Codex が独自の診断ログをこの PC に残す場合があります。',
  noticePdfWholeDocument:
    'PDF エディターでは、AI によるページの読み取りと文書の翻訳で、ページの画像と文書全体のテキストが送信されることがあります。',
  noticeAck: 'わかりました',
  codexNotice:
    'アプリ内で Codex のサブスクリプションを使うことは、OpenAI が公式に推奨している方法ではありません。',
  truncatedNotice: '入力が長すぎたため、一部を切り詰めて送信しました。',
  pickerAuto: '自動',
  pickerAutoUsing: '自動 · {provider}',
  pickerAutoUsingModel: '自動 · {provider} · {model}',
  pickerDefaultModel: '既定のモデル',
  pickerDefaultModelNamed: '既定のモデル · {model}',
  pickerSubscription: 'サブスクリプション',
  pickerPaid: '有料',
  pickerPaidTitle: 'サブスクリプション対象外で、使った分だけ課金されます',
  pickerNotConnected: 'AI を接続',
  guideQuestion: 'いま使っている AI はありますか？',
  guidePathClaudeTitle: 'Claude の有料サブスクリプションがあります',
  guidePathClaudeBody:
    'Pro または Max プランが必要です。無料の Claude アカウントでは接続できません。',
  guidePathCodexTitle: 'ChatGPT を使っています',
  guidePathCodexBody:
    'ChatGPT のアカウントで OpenAI の Codex プログラムにログインして使います。無料プランで使える量はわずかです。',
  guidePathFreeTitle: 'まだありません',
  guidePathFreeBody:
    '無料の AI を 1 分ほどで接続できます。無料で使っている間に送った内容は、その会社の AI の改善に使われることがあります。',
  guideBack: '別の方法を選ぶ',
  guideBadgeReady: '接続済み',
  guideBadgeInstalled: 'インストール済み',
  guideBadgeCheck: '要確認',
  guideStepsLabel: '接続の手順',
  stepInstall: 'プログラムのインストール',
  stepLogin: 'ログイン',
  stepReady: '接続完了',
  installReturnNote:
    'ダウンロード中の数分間、そのウィンドウには何も表示されないことがあります。閉じずにお待ちください。インストールが終わったら、この画面に戻ってください。アプリが自動でもう一度確認します。',
  loginHowNote:
    '押すとブラウザーが開きます。{vendor} のアカウントでログインして「許可」を押すと、自動で接続されます。',
  signingInStalledNote:
    'ブラウザーにログイン画面が開かなかった場合は、下のボタンでログインウィンドウを開いてください。ブラウザーでログインしている途中なら、ボタンは押さずにそのまま最後まで進めてください。ボタンを押すと、進めていたログインは止まり、最初からやり直しになります。',
  actionLoginWindowOpen: 'ログインウィンドウを開く',
  loginUnfinishedNote:
    'ログインが完了していません。ブラウザにコードが表示された場合は、ログインウィンドウに貼り付ける必要があります。ウィンドウを開き、その案内に沿ってやり直してください。前に表示されたコードは使えません。',
  loginWindowTitle: '{provider} ログイン',
  loginWindowIntro:
    'このウィンドウは {provider} のプログラムのログインウィンドウです。この下に続く英語の文章は、{provider} のプログラムが表示する案内です。',
  loginWindowStepBrowser:
    'ブラウザーで {vendor} のログイン画面が開いたら、ログインしてアクセスを許可してください。終わるとこのウィンドウは自動で閉じます。',
  loginWindowStepAddress:
    'ブラウザーが開かない場合は、下にある https:// で始まるアドレスをマウスでドラッグして選択し、右クリックしてコピーしてください。そのアドレスをブラウザーのアドレスバーに貼り付けると、ログイン画面が開きます。',
  loginWindowStepCode:
    'ログイン後にブラウザーにコードが表示されたら、コード全体をコピーしてください（コピーボタンがあればそれを押してください）。このウィンドウ内で一度右クリックして貼り付け、Enter キーを押してください。貼り付けたコードが画面に表示されないのは正常です。',
  loginWindowStepInvalid:
    '"Invalid code" と表示された場合は、コードが最後までコピーされていません。ウィンドウを閉じずに、コードをもう一度コピーして貼り付けてください。',
  loginWindowClosing:
    'ログインが完了しませんでした。上に表示された内容を確認したら、Enter キーを押してこのウィンドウを閉じてください。もう一度試すには、ログインボタンをもう一度押してください。',
  actionCancelLogin: 'ログインをキャンセル',
  actionUpdate: '更新',
  updateNote:
    '押すと {vendor} の公式の更新が新しいウィンドウで実行されます。そのウィンドウで更新が終わったら、この画面に戻ってください。',
  guideInfoHint:
    'それでもうまくいきませんか？接続情報をコピーして、手伝ってくれる人に送ってください。アカウントとファイルのパスは含まれません。',
  actionCopyInfo: 'サポート用の情報をコピー',
  copyInfoDone: 'コピーしました',
  actionConnectHelp: '手順を画面で見る（韓国語のページ）',
  guidePathChatGptBody:
    'ChatGPT のアカウントでログインし、そのプランの範囲で使います。インストールは不要です。無料プランで使える量はわずかです。',
  guideUseCodex: 'この PC で Codex プログラムをすでに使っていますか？Codex で接続',
  guideUseDirect: 'Codex を使わず、アプリで直接接続',
  chatgptLoginNote:
    'ブラウザーで ChatGPT のログイン画面が開きます。ログインして、このアプリが ChatGPT のプランを使うことを許可すると、自動で接続されます。',
  chatgptLoginUnfinishedNote:
    'ログインが完了していません。もう一度押すと最初からやり直します。接続するには、ChatGPT のプランの使用を許可する必要があります。',
  chatgptLoginNoPlanNote:
    'ChatGPT へのログインはできましたが、このアプリがプランを使う許可を得られませんでした。もう一度押し、許可の画面でプランの使用を許可してください。許可したのにこうなる場合は、このアカウント（会社や学校が管理するアカウントなど）やプランでは OpenAI がこの使い方を提供していない可能性があります。その場合は Codex プログラムで接続できます。',
  chatgptLoginDeniedNote:
    'ブラウザーではログインしましたが、OpenAI がこの接続を受け付けなかったか、返ってきた応答を確認できませんでした。この PC の日付と時刻が正しいか確かめてから、もう一度押して最初からやり直してください。',
  chatgptLoginNetworkNote:
    'OpenAI に接続できなかったか、ブラウザーを開けなかったため、ログインを完了できませんでした。インターネット接続（社内ネットワーク、VPN、プロキシを含む）を確認してから、もう一度押してください。',
  chatgptLoginWorkspacePolicyNote:
    'この ChatGPT アカウントは会社や学校が管理するワークスペースに属しているため、OpenAI はこのアプリでワークスペースの ChatGPT プランを使うことを許可していません。ワークスペースの管理者がこのアプリを許可する設定はないため、もう一度ログインしても結果は同じです。個人の ChatGPT アカウント(Go、Plus、Pro)でログインするか、Codex カードから接続してください。',
  chatgptLoginNotAllowedNote:
    'このアプリに ChatGPT のプランの使用を許可しなかったか、ブラウザーがログイン失敗として戻ってきました。もう一度押してログインし、許可の画面で許可してください。',
  chatgptSigningInNote:
    '開いたブラウザーで ChatGPT のアカウントにログインし、このアプリがプランを使うことを許可してください。終わると自動で接続されます。',
  chatgptPlanNote:
    'このアプリの AI は ChatGPT のプランの範囲で動きます。接続を解除しても切れるのはこのアプリだけで、この PC のほかのプログラムはログインしたままです。',
  actionContinueWithChatGpt: 'ChatGPT で続行',
  actionManageUsage: '使用量を管理',
  browserPageDoneTitle: 'アプリで仕上げています',
  browserPageDoneBody:
    'このタブを閉じてアプリに戻ってください。アプリが接続を仕上げて結果を表示します。',
  browserPageFailedTitle: '接続できませんでした',
  browserPageFailedBody: 'アプリに戻ってもう一度お試しください。',
  cardOff: 'このアプリではオフ',
  offNote:
    'このアプリは {provider} のプログラムを実行せず、状態の確認もしません。この PC の {provider} のサインインと、ターミナルでの利用はそのままです。',
  offElsewhereNote: '設定 → AI で再び使えるようにできます。',
  offSwitchNote:
    '「このアプリでは使わない」は、この PC の {provider} のサインインをそのままにして、このアプリでだけ止めます。ログアウトは PC 全体に適用されます。',
  actionTurnOff: 'このアプリでは使わない',
  actionTurnOn: '再び使う',
  connectOffTitle: '{provider} はこのアプリではオフになっています',
  connectOffBody:
    '設定 → AI の {provider} のカードで「再び使う」を押すか、別の AI を選んでください。',
  errOffInApp:
    '{provider} はこのアプリでオフになっているため、実行しませんでした。設定 → AI で再び使えるようにできます。',
  guideBadgeOff: 'オフ',
  guidePathAntigravityTitle: 'Google Antigravity を使っています',
  guidePathAntigravityBody:
    'Google アカウントで Google の Antigravity プログラムにサインインし、Google AI プランを使います。',
  antigravityCardNote:
    'AI パネルとエージェントモードで公式の Antigravity CLI ACP プロトコルにより動作します。Google の規約により、やり取りした内容を Google の従業員や委託業者が閲覧することがあり、製品の改善に使われることがあります。機密資料は送らないでください。改善に使うかどうかは Antigravity の設定で決められます。18 歳以上の方のみ利用できます。このアプリから実行するときは、プランの上限を超えても AI クレジットを使いません。',
  copilotCardNote:
    '試験中の接続です。「自動」では選ばれないため、使うときは自分で選んでください。AI パネルでのみ動作します。使った分だけ Copilot プランの AI クレジットが減り、無料プランではすぐに上限に達することがあります。個人プランでは、GitHub の設定でオフにしない限り、やり取りした内容がモデルの学習に使われることがあります。機密資料は送らないでください。GitHub CLI にログインしている場合は、そのログインを使います。 Google ドライブの文書はこの接続では送信しません。',
  errChatOnly:
    '{provider} の接続は AI チャットでのみ使えます。この作業には設定 → AI で別の AI を選んでください。',
  freeSolarDesc:
    'ログインもAPIキーも不要で、1日100回まで無料で会話できます。長い作業は複数回と数えられることがあります。オンにしたときだけ使われ、他のAIから自動で切り替わることはありません。',
  freeSolarTurnOn: 'オンにする',
  freeSolarTurnOff: 'オフにする',
  freeSolarOn: 'オン',
  freeSolarOff: 'オフ',
  freeSolarStarting: '開始中…',
  freeSolarQuota: '今日の残り無料会話: {remaining}/{limit}回（韓国時間の午前0時にリセット）',
  freeSolarPrivacy:
    'オンにすると、会話の内容とこのインストールの無料利用トークンが Solar Free サービスに送信されます。サービスは接続元アドレスから国とネットワークを判断します。任意の同意をしない場合、会話の内容は保存されません。',
  errSolarDaily: '今日の無料会話をすべて使いました。韓国時間の午前0時にリセットされます。',
  errSolarDailyReset: '今日の無料会話をすべて使いました。{time}から再び使えます。',
  errSolarNetworkDaily:
    'このネットワークの今日の無料利用分を使い切りました。別のネットワークで使うか、韓国時間の午前0時以降にもう一度お試しください。',
  errSolarMonth: '今月のSolar Free 提供分を使い切りました。来月また使えます。',
  errSolarShared:
    '今日は複数のネットワークで使われたため、このネットワークでは無料利用が制限されました。今日すでに使ったネットワークでは引き続き使えます。',
  errSolarTooNew: '無料利用がしばらく制限されています。数時間後にもう一度お試しください。',
  errSolarRevoked:
    '無料利用の権限が取り消されました。設定 → AI でSolar Free をもう一度オンにしてください。',
  errSolarRegion:
    '現在、海外からSolar Free を新たに開始することはできません。しばらくしてからお試しください。',
  errSolarNetwork: 'このネットワーク（クラウド・ホスティング）ではSolar Free を使えません。',
  errSolarInstallLimit:
    'このネットワークでのインストールが多すぎるため、無料利用を開始できません。明日もう一度お試しください。',
  errSolarPaused: 'Solar Free の提供は一時停止中です。次にアプリを起動したときに再確認します。',
  errSolarInstallsPaused:
    '現在、Solar Free を新たに開始できません。しばらくしてからお試しください。',
  errSolarTooLarge: '内容が長すぎます。会話を短くしてもう一度お試しください。',
  errSolarRejected:
    'リクエストを処理できませんでした。内容を短くするか画像を外して、もう一度お試しください。',
  errSolarFailed: 'リクエストを処理できませんでした。',
  errSolarUnavailable: '一時的なエラーが発生しました。しばらくしてからお試しください。',
  errSolarUnreachable:
    'Solar Free サービスに接続できませんでした。インターネット接続を確認してください。',
  errSolarOffTopic:
    'Solar Free はこのアプリの文書作業専用です。文書に関する依頼だった場合は、「この文書で」と書き添えてもう一度送ってください。',
  connectFreeSolarTitle: 'Solar Free はオフになっています',
  connectFreeSolarBody:
    '設定 → AI でSolar Free をオンにすると、ログインなしですぐに使えます。他のAIを選ぶこともできます。',
  freeSolarQuotaLine: '今日の無料会話 残り {remaining}/{limit}回',
  freeSolarQuotaTip: '今日の無料会話 残り {remaining}回',
  freeSolarStatusOn: '接続済み',
  freeSolarStatusInUse: '接続済み · 使用中',
  freeSolarStatusOff: '未接続',
  freeSolarBadgeFree: '無料',
  freeSolarBadgeKey: '自分のキー',
  freeSolarKeyOpen: '自分の Upstage キーで使う',
  freeSolarKeyTitle: 'Upstage API キー',
  freeSolarKeyMake: 'キーを作成',
  freeSolarKeyConnect: '接続',
  freeSolarKeyCost: '自分の Upstage キーで使うと、Upstage アカウントに料金がかかります。',
  freeSolarKeyInUse: '自分の Upstage キー · 1日の上限なし、Upstage アカウントに料金がかかります',
  freeSolarKeyDisconnect: 'キーの接続を解除',
  freeSolarKeyInvalid: 'このキーは使えません。コピーしたキーが正しいか確認してください。',
  freeSolarKeyNetwork:
    'キーを確認できませんでした。インターネット接続を確認してから、もう一度押してください。',
  freeSolarOtherAi: '他のAIを設定',
  freeSolarExhausted:
    '今日使える Solar Free の会話 {limit}回を使い切りました。{time}から再び無料で使えます。',
  freeSolarStartTitle: 'Solar Free で始める',
  freeSolarStartBody:
    'キーも登録も不要で、1日の会話100回まで無料です。長い作業は複数回と数えられることがあります。AIに送った内容は Upstage に送信され、任意の同意をしない場合は会話の内容を保存しません。',
  guideOtherFreeTitle: '他の無料AIを接続',
  guideOtherFreeBody: 'OpenRouter または Google Gemini を接続します。',
  freeSolarSectionTitle: '無料で使う',
  freeSolarSectionBody:
    'サブスクリプションがなくても、無料のAIを接続してすぐに使えます。1日に使える量には上限があります。',
  freeSolarProvidedBy: 'Upstage が提供する無料AI',
  freeSolarOfferTitle: 'Solar Free ですぐに送信しますか？',
  freeSolarOfferBody:
    'ログインなしで1日の会話100回まで無料です。長い作業は複数回と数えられることがあります。送信した内容は Upstage に送られ、任意の同意をしない場合は会話の内容を保存しません。',
  freeSolarOfferSend: 'Solar Free で送信',
  freeSolarOfferOther: '別の AI を接続',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: '収集者：Upstage',
  freeSolarNoticeLead:
    'Solar Free の提供のため、同意の有無にかかわらず次の情報が自動的に収集されます。',
  freeSolarNoticeItems:
    '項目：接続情報（IP）、アプリのインストールトークン、サービス利用記録\n目的：Solar Free の認証、利用上限の管理、不正利用の防止\n保有期間：1年',
  freeSolarPrivacyPolicy: 'プライバシーポリシー',
  freeSolarDataLead:
    '下の2つの項目に両方同意した場合にのみ、会話の内容を保存します。同意しない場合、会話の内容は回答の作成にのみ使われ、保存されません。',
  freeSolarDataAll: '任意項目にすべて同意',
  freeSolarDataUse: '[任意] 1. 会話内容の活用への同意',
  freeSolarDataUseDetail:
    '会話の内容（リクエストと応答）を保存し、サービスの診断、モデルの評価、モデルの学習に使います。\n保有期間：1年\n学習に反映されたモデルは削除しません。\n同意を拒否でき、拒否しても Solar Free の利用に制限はありません。',
  freeSolarDataUseTerms: '利用規約 第22条',
  freeSolarDataPersonal: '[任意] 2. 個人情報の収集・利用への同意',
  freeSolarDataPersonalDetail:
    '項目：会話の内容に含まれる個人情報\n目的：サービスの診断、モデルの評価、モデルの学習\n電話番号やメールアドレスなどの個人情報は、伏せてから保存します。\n保有期間：1年\n同意を拒否でき、拒否しても Solar Free の利用に制限はありません。',
  freeSolarDataDetails: '詳しく',
  freeSolarDataWithdraw:
    '設定でいつでもオフにできます。オフにするとそれ以降は保存せず、5日が過ぎると保存された元のデータを削除します。',
  freeSolarDataNoDrive: '同意している間は、Google ドライブのファイルを Solar Free に送りません。',
  freeSolarDataAgreedOn: '{date}に同意済み',
  freeSolarDataWithdrawn: '今後は保存しません。保存された元のデータは5日後に削除します。',
  freeSolarMinAge:
    'Solar Free を使えるのは満 14 歳以上の方だけです。満 14 歳未満の利用には法定代理人の同意が必要です。',
  freeSolarTermsName: 'Upstage 利用規約',
  freeSolarTermsPress: '[{button}] を押すと、{terms}に同意したものとみなします。',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
