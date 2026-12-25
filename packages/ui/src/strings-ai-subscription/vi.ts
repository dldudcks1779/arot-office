import type { zh } from './zh'

export const vi = {
  aiAssistant: 'Trợ lý AI',
  cardChecking: 'Đang kiểm tra…',
  cardNotInstalled: 'Chưa cài đặt',
  cardSignedOut: 'Chưa đăng nhập',
  cardSigningIn: 'Đang đăng nhập…',
  cardReady: 'Đã kết nối',
  cardReadyPlan: 'Đã kết nối · {plan}',
  cardMetered: 'Đã đăng nhập nhưng không phải bằng gói đăng ký',
  cardMeteredAccepted: 'Đang dùng · tính phí theo mức sử dụng',
  cardError: 'Không kiểm tra được kết nối',
  cardErrNeedsUpdate:
    'Chương trình {provider} trên máy tính này quá cũ. Hãy cập nhật rồi kiểm tra lại.',
  cardErrNeedsUpdateVersion:
    'Chương trình {provider} trên máy tính này ({version}) quá cũ; cần phiên bản {minimum} trở lên. Hãy chạy {command} trong terminal rồi kiểm tra lại.',
  cardErrNeedsUpdatePath: 'Tệp mà ứng dụng này chạy:',
  cardErrNeedsUpdateWindows:
    'Cập nhật {provider} trong WSL (Ubuntu) hoặc ở thư mục khác không làm thay đổi tệp này. Hãy chạy {command} trong Windows PowerShell.',
  claudeDesktopNote:
    'Ứng dụng Claude cho máy tính không phải là Claude Code mà ứng dụng này chạy. Claude Code là một chương trình riêng dùng trong terminal, nên cài đặt hay cập nhật ứng dụng máy tính không làm thay đổi nó.',
  cardErrTimeout: 'Chương trình {provider} không trả lời kịp thời. Hãy kiểm tra lại sau giây lát.',
  cardErrFailed: 'Đã xảy ra sự cố khi kiểm tra {provider}. Hãy kiểm tra lại.',
  actionInstall: 'Cài đặt',
  actionLogin: 'Đăng nhập',
  actionLoginWindow: 'Trình duyệt không mở?',
  actionLoginWithCode: 'Trình duyệt hiện mã?',
  actionLoginBrowser: 'Đăng nhập trong trình duyệt',
  actionRecheck: 'Kiểm tra lại',
  actionAcceptMetered: 'Vẫn sử dụng',
  actionInstallHelp: 'Hướng dẫn cài đặt chính thức',
  actionOpenSettings: 'Mở cài đặt',
  actionDismiss: 'Đóng',
  actionSwitchAccount: 'Đăng nhập bằng tài khoản khác',
  actionLogout: 'Đăng xuất',
  installNote: 'Lệnh cài đặt chính thức của {vendor} sẽ chạy trong một cửa sổ terminal mới.',
  loginNote: 'Trang đăng nhập được mở ra là của {vendor}.',
  signingInBrowserNote:
    'Đăng nhập vào tài khoản {vendor} của bạn trong trình duyệt vừa mở và cho phép truy cập. Khi xong, kết nối sẽ tự hoàn tất.',
  signingInWindowNote:
    'Hãy làm theo hướng dẫn ở đầu cửa sổ đăng nhập vừa mở. Đăng nhập trên trang {vendor} vừa mở trong trình duyệt: khi đó cửa sổ sẽ tự đóng và kết nối hoàn tất. Trang đăng nhập đã mở từ trước không còn dùng được nữa; hãy đóng trang đó.',
  meteredWarning: 'Đây không phải gói đăng ký: bạn bị tính phí theo mức sử dụng.',
  meteredMeaning:
    'Lần đăng nhập này dùng khóa API hoặc tài khoản trả phí theo mức sử dụng, hoặc không xác định được loại đăng nhập. Chọn "Vẫn sử dụng" để AI chạy qua kết nối này, và mỗi yêu cầu sẽ được tính vào tài khoản đó.',
  connectTitle: 'Kết nối AI để bắt đầu',
  connectBody:
    'AI chạy bằng gói đăng ký Claude, ChatGPT hoặc Google Antigravity mà bạn đã có. Không cần khóa API.',
  connectProviderTitle: 'Kết nối {provider} hiện chưa dùng được',
  connectRequestHeld:
    'Yêu cầu của bạn sẽ được gửi khi kết nối hoạt động. Nếu bạn sửa nội dung, yêu cầu sẽ không được gửi tự động.',
  connectKeyBody:
    'Thiết lập {provider} chưa hoàn tất. Hãy hoàn tất trong Cài đặt hoặc chọn AI khác.',
  errNotConnected:
    'Chưa có AI nào được kết nối. Hãy kết nối gói Claude, ChatGPT, Codex hoặc Antigravity, hoặc một AI miễn phí trước.',
  errNotInstalled: 'Không tìm thấy chương trình {provider} trên máy tính này.',
  errSignedOut: 'Phiên đăng nhập {provider} đã hết hạn. Hãy đăng nhập lại để tiếp tục.',
  errRateLimit: 'Đã dùng hết giới hạn của gói đăng ký {provider}.',
  errRateLimitReset:
    'Đã dùng hết giới hạn của gói đăng ký {provider}. Giới hạn sẽ được đặt lại lúc {time}.',
  errChatGptAppLimit:
    'Ứng dụng này đã dùng hết lượng ChatGPT mà nó được dùng. Đó có thể là giới hạn của cả gói hoặc giới hạn đặt riêng cho ứng dụng này. Hãy kiểm tra trong ChatGPT tại Cài đặt → Mức sử dụng.',
  errUnsafeTools:
    'Chương trình {provider} khởi động khi các công cụ riêng của nó vẫn bật, nên lượt chạy đã bị dừng để đảm bảo an toàn.',
  errMeteredNotAccepted:
    'Kết nối {provider} bị tính phí theo mức sử dụng và bạn chưa cho phép. Chọn "Vẫn sử dụng" trong phần cài đặt kết nối để dùng.',
  errNeedsUpdate:
    'Chương trình {provider} quá cũ nên không dùng được tính năng này. Hãy cập nhật rồi thử lại.',
  errHeadlessLimit: 'Đã đạt giới hạn mỗi giờ cho các yêu cầu tự động.',
  errHeadlessLimitReset:
    'Đã đạt giới hạn mỗi giờ cho các yêu cầu tự động. Có thể gửi lại yêu cầu lúc {time}.',
  connectFreeHint:
    'Chưa có gói đăng ký? Bạn có thể kết nối AI miễn phí trong Cài đặt chỉ trong khoảng một phút.',
  actionConnectFree: 'Kết nối bằng khóa API',
  errFreeLimit:
    'Đã dùng hết lượt miễn phí hôm nay. Hãy thử lại vào ngày mai hoặc chọn AI khác trong Cài đặt.',
  errFreeLimitReset: 'Đã dùng hết lượt miễn phí hôm nay. Bạn có thể dùng lại lúc {time}.',
  errFreeTierModel:
    'Mô hình này không có gói miễn phí nên khóa miễn phí không dùng được. Hãy chọn mô hình có trong gói miễn phí (ví dụ mô hình Flash) hoặc bật thanh toán trong bảng điều khiển của nhà cung cấp.',
  continueWith: 'Tiếp tục với {provider}',
  continueMeteredNote:
    'Kết nối {provider} không phải gói đăng ký: tiếp tục sẽ bị tính phí theo mức sử dụng.',
  usageLine: 'Đã dùng {percent}% · đặt lại lúc {time}',
  usageWindowFiveHour: 'Giới hạn 5 giờ',
  usageWindowSevenDay: 'Giới hạn 7 ngày',
  noticeTitle: 'Trước khi dùng AI bằng gói đăng ký của bạn',
  noticeSend:
    'Nội dung tài liệu và cuộc trò chuyện được gửi đến Anthropic, OpenAI hoặc Google bằng chính tài khoản của bạn. Mỗi yêu cầu còn kèm tên, tiêu đề và mô tả của mọi kỹ năng đặt ở "AI tự quyết định"; kỹ năng đang dùng và các tệp kỹ năng mà AI đọc cũng được gửi kèm.',
  noticeTraining:
    'Nội dung đó có được dùng để huấn luyện AI hay không tùy thuộc vào cài đặt tài khoản của bạn tại công ty đó.',
  noticeCodexHistory:
    'Ứng dụng này tắt việc lưu lịch sử trò chuyện của Codex, nhưng Codex vẫn có thể lưu nhật ký chẩn đoán riêng trên máy tính này.',
  noticePdfWholeDocument:
    'Trong trình chỉnh sửa PDF, tính năng đọc trang bằng AI và dịch tài liệu có thể gửi hình ảnh các trang và toàn bộ văn bản của tài liệu.',
  noticeAck: 'Đã hiểu',
  codexNotice:
    'Dùng gói đăng ký Codex bên trong một ứng dụng không phải là cách được OpenAI chính thức khuyến nghị.',
  truncatedNotice: 'Nội dung nhập quá dài nên một phần đã bị cắt bớt trước khi gửi.',
  pickerAuto: 'Tự động',
  pickerAutoUsing: 'Tự động · {provider}',
  pickerAutoUsingModel: 'Tự động · {provider} · {model}',
  pickerDefaultModel: 'Mô hình mặc định',
  pickerDefaultModelNamed: 'Mô hình mặc định · {model}',
  pickerSubscription: 'Gói đăng ký',
  pickerPaid: 'Trả phí',
  pickerPaidTitle: 'Tính phí theo mức sử dụng, không nằm trong gói đăng ký',
  pickerNotConnected: 'Kết nối AI',
  guideQuestion: 'Bạn đang dùng AI nào?',
  guidePathClaudeTitle: 'Tôi có gói đăng ký Claude trả phí',
  guidePathClaudeBody: 'Cần có gói Pro hoặc Max. Tài khoản Claude miễn phí không kết nối được.',
  guidePathCodexTitle: 'Tôi dùng ChatGPT',
  guidePathCodexBody:
    'Đăng nhập vào chương trình Codex của OpenAI bằng tài khoản ChatGPT của bạn. Gói miễn phí chỉ cho dùng một ít.',
  guidePathFreeTitle: 'Tôi chưa có cái nào',
  guidePathFreeBody:
    'Kết nối AI miễn phí trong khoảng một phút. Trong thời gian dùng miễn phí, nội dung bạn gửi có thể được dùng để cải thiện AI của công ty đó.',
  guideBack: 'Chọn cách khác',
  guideBadgeReady: 'Đã kết nối',
  guideBadgeInstalled: 'Đã cài đặt',
  guideBadgeCheck: 'Cần kiểm tra',
  guideStepsLabel: 'Các bước kết nối',
  stepInstall: 'Cài đặt chương trình',
  stepLogin: 'Đăng nhập',
  stepReady: 'Đã kết nối',
  installReturnNote:
    'Trong lúc tải xuống, cửa sổ đó có thể không hiện gì trong vài phút. Đừng đóng nó. Khi cài đặt xong, hãy quay lại màn hình này. Ứng dụng sẽ tự kiểm tra lại.',
  loginHowNote:
    'Khi bạn nhấn, trình duyệt sẽ mở ra. Đăng nhập bằng tài khoản {vendor} của bạn rồi nhấn Cho phép, kết nối sẽ tự hoàn tất.',
  signingInStalledNote:
    'Nếu trình duyệt không mở trang đăng nhập nào, hãy mở cửa sổ đăng nhập bằng nút bên dưới. Nếu bạn vẫn đang đăng nhập trong trình duyệt, đừng nhấn nút mà hãy hoàn tất ở đó: nút này sẽ dừng lần đăng nhập đó và bắt đầu lại từ đầu.',
  actionLoginWindowOpen: 'Mở cửa sổ đăng nhập',
  loginUnfinishedNote:
    'Quá trình đăng nhập chưa hoàn tất. Nếu trình duyệt hiện mã, bạn cần dán mã vào cửa sổ đăng nhập: hãy mở cửa sổ đó và đăng nhập lại tại đó. Mã hiện trước đó không còn dùng được.',
  loginWindowTitle: 'Đăng nhập {provider}',
  loginWindowIntro:
    'Đây là cửa sổ đăng nhập của chương trình {provider}. Đoạn tiếng Anh bên dưới là hướng dẫn của chương trình {provider}.',
  loginWindowStepBrowser:
    'Khi trang đăng nhập {vendor} mở trong trình duyệt, hãy đăng nhập và cho phép truy cập. Sau đó cửa sổ này sẽ tự đóng.',
  loginWindowStepAddress:
    'Nếu trình duyệt không mở, hãy kéo chuột để chọn địa chỉ bắt đầu bằng https:// ở bên dưới, rồi nhấp chuột phải để sao chép. Dán địa chỉ đó vào thanh địa chỉ của trình duyệt để mở trang đăng nhập.',
  loginWindowStepCode:
    'Nếu sau khi đăng nhập trình duyệt hiện một mã, hãy sao chép toàn bộ mã (nếu có nút sao chép thì dùng nút đó). Nhấp chuột phải một lần bên trong cửa sổ này để dán, rồi nhấn Enter. Mã đã dán không hiện ra là bình thường.',
  loginWindowStepInvalid:
    'Nếu thấy "Invalid code", tức là mã chưa được sao chép đầy đủ. Đừng đóng cửa sổ này, hãy sao chép lại mã rồi dán.',
  loginWindowClosing:
    'Đăng nhập chưa hoàn tất. Đọc xong các thông báo ở trên, hãy nhấn Enter để đóng cửa sổ này. Để thử lại, hãy nhấn lại nút đăng nhập.',
  actionCancelLogin: 'Hủy đăng nhập',
  actionUpdate: 'Cập nhật',
  updateNote:
    'Khi bạn nhấn, bản cập nhật chính thức của {vendor} sẽ chạy trong một cửa sổ mới. Khi cập nhật xong ở đó, hãy quay lại màn hình này.',
  guideInfoHint:
    'Vẫn chưa được? Hãy sao chép thông tin kết nối và gửi cho người đang giúp bạn. Thông tin này không chứa tài khoản hay đường dẫn tệp.',
  actionCopyInfo: 'Sao chép thông tin để nhờ hỗ trợ',
  copyInfoDone: 'Đã sao chép',
  actionConnectHelp: 'Xem từng bước trên màn hình (trang tiếng Hàn)',
  guidePathChatGptBody:
    'Đăng nhập bằng tài khoản ChatGPT và dùng gói của bạn. Không cần cài đặt gì. Gói miễn phí chỉ cho dùng một ít.',
  guideUseCodex: 'Đã dùng chương trình Codex trên máy tính này? Kết nối bằng Codex',
  guideUseDirect: 'Kết nối trực tiếp trong ứng dụng, không cần Codex',
  chatgptLoginNote:
    'Trang đăng nhập ChatGPT sẽ mở trong trình duyệt. Hãy đăng nhập và cho phép ứng dụng này dùng gói ChatGPT của bạn; kết nối sẽ tự hoàn tất.',
  chatgptLoginUnfinishedNote:
    'Quá trình đăng nhập chưa hoàn tất. Nhấn lại để bắt đầu lại từ đầu. Bạn cần cho phép dùng gói ChatGPT của mình thì mới kết nối được.',
  chatgptLoginNoPlanNote:
    'Bạn đã đăng nhập ChatGPT, nhưng ứng dụng này chưa được phép dùng gói của bạn. Nhấn lại và cho phép dùng gói ở trang cấp quyền. Nếu bạn đã cho phép, có thể OpenAI không mở cách dùng này cho tài khoản của bạn (ví dụ tài khoản do công ty hoặc trường học quản lý) hoặc cho gói của bạn. Khi đó bạn có thể kết nối bằng chương trình Codex.',
  chatgptLoginDeniedNote:
    'Bạn đã đăng nhập trong trình duyệt, nhưng OpenAI không chấp nhận kết nối này, hoặc không kiểm tra được phản hồi trả về. Hãy kiểm tra ngày giờ của máy tính này cho đúng, rồi nhấn lại để bắt đầu lại từ đầu.',
  chatgptLoginNetworkNote:
    'Không thể hoàn tất đăng nhập: không kết nối được tới OpenAI hoặc không mở được trình duyệt. Hãy kiểm tra kết nối internet (kể cả mạng công ty, VPN hoặc proxy), rồi nhấn lại.',
  chatgptLoginWorkspacePolicyNote:
    'Tài khoản ChatGPT này thuộc một không gian làm việc do công ty hoặc trường học quản lý, và OpenAI không cho phép ứng dụng dùng gói ChatGPT của không gian làm việc. Quản trị viên không gian làm việc không có cài đặt nào để cho phép ứng dụng này, nên đăng nhập lại sẽ không giúp được. Hãy đăng nhập bằng tài khoản ChatGPT cá nhân (Go, Plus hoặc Pro), hoặc kết nối qua thẻ Codex.',
  chatgptLoginNotAllowedNote:
    'Bạn chưa cho phép ứng dụng này dùng gói ChatGPT của bạn, hoặc trình duyệt quay lại từ bước đăng nhập với lỗi. Nhấn lại, đăng nhập rồi cho phép ở trang cấp quyền.',
  chatgptSigningInNote:
    'Đăng nhập bằng tài khoản ChatGPT trong trình duyệt vừa mở và cho phép ứng dụng này dùng gói của bạn. Kết nối sẽ tự hoàn tất.',
  chatgptPlanNote:
    'AI trong ứng dụng này chạy bằng gói ChatGPT của bạn. Ngắt kết nối chỉ có tác dụng với ứng dụng này; các chương trình khác trên máy tính này vẫn giữ trạng thái đăng nhập.',
  actionContinueWithChatGpt: 'Tiếp tục với ChatGPT',
  actionManageUsage: 'Quản lý mức sử dụng',
  browserPageDoneTitle: 'Đang hoàn tất trong ứng dụng',
  browserPageDoneBody:
    'Hãy đóng thẻ này và quay lại ứng dụng. Ứng dụng sẽ hoàn tất kết nối và cho bạn biết kết quả.',
  browserPageFailedTitle: 'Không kết nối được',
  browserPageFailedBody: 'Hãy quay lại ứng dụng và thử lại.',
  cardOff: 'Đã tắt trong ứng dụng này',
  offNote:
    'Ứng dụng này không chạy chương trình {provider} và cũng không kiểm tra trạng thái của nó. Đăng nhập {provider} trên máy tính này và việc dùng nó trong terminal vẫn giữ nguyên.',
  offElsewhereNote: 'Bạn có thể dùng lại trong Cài đặt → AI.',
  offSwitchNote:
    '"Không dùng trong ứng dụng này" giữ nguyên đăng nhập {provider} trên máy tính này và chỉ dừng trong ứng dụng này. Đăng xuất áp dụng cho cả máy tính.',
  actionTurnOff: 'Không dùng trong ứng dụng này',
  actionTurnOn: 'Dùng lại',
  connectOffTitle: '{provider} đang tắt trong ứng dụng này',
  connectOffBody: 'Nhấn "Dùng lại" trên thẻ {provider} trong Cài đặt → AI, hoặc chọn AI khác.',
  errOffInApp:
    '{provider} đang tắt trong ứng dụng này nên không có gì được chạy. Bạn có thể dùng lại trong Cài đặt → AI.',
  guideBadgeOff: 'Đã tắt',
  guidePathAntigravityTitle: 'Tôi dùng Google Antigravity',
  guidePathAntigravityBody:
    'Đăng nhập vào chương trình Antigravity của Google bằng tài khoản Google để dùng gói Google AI của bạn.',
  antigravityCardNote:
    'Chạy trong bảng AI và chế độ Tác tử qua giao thức ACP chính thức của Antigravity CLI. Theo điều khoản của Google, nhân viên và nhà thầu của Google có thể xem nội dung trao đổi, và nội dung có thể được dùng để cải thiện sản phẩm Google, vì vậy đừng gửi tài liệu mật. Việc dùng để cải thiện được đặt trong cài đặt Antigravity. Chỉ dành cho người từ 18 tuổi trở lên. Khi chạy từ ứng dụng này, tín dụng AI không bị dùng sau khi hết hạn mức gói.',
  copilotCardNote:
    'Kết nối này đang được thử nghiệm. Chế độ “Tự động” không chọn kết nối này, nên hãy tự chọn nếu muốn dùng. Chỉ hoạt động trong bảng AI. Mỗi yêu cầu sẽ tiêu tốn tín dụng AI của gói Copilot, và gói miễn phí có thể nhanh chóng chạm giới hạn. Với gói cá nhân, nội dung bạn trao đổi có thể được dùng để huấn luyện mô hình trừ khi bạn tắt trong cài đặt GitHub, vì vậy đừng gửi tài liệu mật. Nếu bạn đã đăng nhập GitHub CLI, thông tin đăng nhập đó sẽ được dùng. Tài liệu trên Google Drive không được gửi qua kết nối này.',
  errChatOnly:
    'Kết nối {provider} chỉ dùng được trong trò chuyện AI. Với việc này, hãy chọn AI khác trong Cài đặt → AI.',
  freeSolarDesc:
    'Tối đa 100 cuộc trò chuyện miễn phí mỗi ngày, không cần đăng nhập hay khóa API. Một tác vụ dài có thể được tính là nhiều cuộc trò chuyện. Chỉ được dùng khi đang bật, và không AI nào khác tự chuyển sang nó.',
  freeSolarTurnOn: 'Bật',
  freeSolarTurnOff: 'Tắt',
  freeSolarOn: 'Đang bật',
  freeSolarOff: 'Đang tắt',
  freeSolarStarting: 'Đang khởi động…',
  freeSolarQuota:
    'Số cuộc trò chuyện miễn phí còn lại hôm nay: {remaining}/{limit} (đặt lại lúc nửa đêm giờ Hàn Quốc)',
  freeSolarPrivacy:
    'Khi bật, nội dung trò chuyện và mã sử dụng miễn phí của bản cài đặt này được gửi tới dịch vụ Solar Free. Dịch vụ xác định quốc gia và mạng từ địa chỉ kết nối. Nếu không đồng ý tùy chọn, nội dung trò chuyện sẽ không được lưu.',
  errSolarDaily:
    'Đã dùng hết lượt trò chuyện miễn phí hôm nay. Sẽ đặt lại lúc nửa đêm giờ Hàn Quốc.',
  errSolarDailyReset:
    'Đã dùng hết lượt trò chuyện miễn phí hôm nay. Bạn có thể dùng lại từ {time}.',
  errSolarNetworkDaily:
    'Mức dùng miễn phí hôm nay của mạng này đã hết. Hãy dùng mạng khác hoặc thử lại sau nửa đêm giờ Hàn Quốc.',
  errSolarMonth: 'Hạn mức Solar Free của tháng này đã hết. Bạn có thể dùng lại vào tháng sau.',
  errSolarShared:
    'Việc dùng miễn phí bị giới hạn trên mạng này vì hôm nay đã dùng từ nhiều mạng. Bạn vẫn dùng được trên các mạng đã dùng hôm nay.',
  errSolarTooNew: 'Việc dùng miễn phí tạm thời bị giới hạn. Hãy thử lại sau vài giờ.',
  errSolarRevoked: 'Quyền dùng miễn phí đã bị thu hồi. Hãy bật lại Solar Free trong Cài đặt → AI.',
  errSolarRegion: 'Hiện không thể bắt đầu dùng Solar Free từ nước ngoài. Hãy thử lại sau.',
  errSolarNetwork: 'Không thể dùng Solar Free trên mạng này (đám mây hoặc lưu trữ).',
  errSolarInstallLimit:
    'Quá nhiều bản cài đặt trên mạng này đã bắt đầu dùng miễn phí. Hãy thử lại vào ngày mai.',
  errSolarPaused: 'Solar Free đang tạm dừng. Sẽ kiểm tra lại khi ứng dụng khởi động lần sau.',
  errSolarInstallsPaused: 'Hiện không thể bắt đầu dùng Solar Free. Hãy thử lại sau.',
  errSolarTooLarge: 'Nội dung quá dài. Hãy rút ngắn cuộc trò chuyện rồi thử lại.',
  errSolarRejected: 'Không thể xử lý yêu cầu. Hãy rút ngắn nội dung hoặc bỏ hình ảnh rồi thử lại.',
  errSolarFailed: 'Không thể xử lý yêu cầu.',
  errSolarUnavailable: 'Đã xảy ra lỗi tạm thời. Hãy thử lại sau giây lát.',
  errSolarUnreachable: 'Không kết nối được tới Solar Free. Hãy kiểm tra kết nối Internet.',
  errSolarOffTopic:
    'Solar Free chỉ dùng cho công việc tài liệu trong ứng dụng này. Nếu yêu cầu của bạn là về tài liệu, hãy thêm “trong tài liệu này” rồi gửi lại.',
  connectFreeSolarTitle: 'Solar Free đang tắt',
  connectFreeSolarBody:
    'Bật Solar Free trong Cài đặt → AI để dùng ngay mà không cần đăng nhập. Bạn cũng có thể chọn AI khác.',
  freeSolarQuotaLine: 'Hôm nay còn {remaining}/{limit} cuộc trò chuyện miễn phí',
  freeSolarQuotaTip: 'Hôm nay còn {remaining} cuộc trò chuyện miễn phí',
  freeSolarStatusOn: 'Đã kết nối',
  freeSolarStatusInUse: 'Đã kết nối · đang dùng',
  freeSolarStatusOff: 'Chưa kết nối',
  freeSolarBadgeFree: 'Miễn phí',
  freeSolarBadgeKey: 'Khóa riêng',
  freeSolarKeyOpen: 'Dùng khóa Upstage của tôi',
  freeSolarKeyTitle: 'Khóa API Upstage',
  freeSolarKeyMake: 'Tạo khóa',
  freeSolarKeyConnect: 'Kết nối',
  freeSolarKeyCost: 'Dùng khóa Upstage của bạn thì tài khoản Upstage của bạn bị tính phí.',
  freeSolarKeyInUse:
    'Khóa Upstage của bạn · không giới hạn mỗi ngày, tính phí vào tài khoản Upstage',
  freeSolarKeyDisconnect: 'Ngắt kết nối khóa',
  freeSolarKeyInvalid: 'Không thể dùng khóa này. Hãy kiểm tra bạn đã sao chép đủ khóa.',
  freeSolarKeyNetwork: 'Không kiểm tra được khóa. Hãy kiểm tra kết nối Internet rồi bấm lại.',
  freeSolarOtherAi: 'Cài đặt AI khác',
  freeSolarExhausted:
    'Đã dùng hết {limit} cuộc trò chuyện Solar Free hôm nay. Bạn có thể dùng miễn phí lại từ {time}.',
  freeSolarStartTitle: 'Bắt đầu với Solar Free',
  freeSolarStartBody:
    'Không cần khóa, không cần đăng ký, miễn phí tới 100 cuộc trò chuyện mỗi ngày. Một tác vụ dài có thể được tính là nhiều cuộc trò chuyện. Nội dung gửi cho AI được chuyển tới Upstage; nếu không đồng ý tùy chọn, nội dung trò chuyện sẽ không được lưu.',
  guideOtherFreeTitle: 'Kết nối AI miễn phí khác',
  guideOtherFreeBody: 'Kết nối OpenRouter hoặc Google Gemini.',
  freeSolarSectionTitle: 'Dùng miễn phí',
  freeSolarSectionBody:
    'Không cần gói đăng ký, bạn vẫn có thể kết nối AI miễn phí và dùng ngay. Có giới hạn mỗi ngày.',
  freeSolarProvidedBy: 'AI miễn phí do Upstage cung cấp',
  freeSolarOfferTitle: 'Gửi ngay bằng Solar Free?',
  freeSolarOfferBody:
    'Miễn phí tối đa 100 cuộc trò chuyện mỗi ngày, không cần đăng nhập. Một tác vụ dài có thể được tính là nhiều cuộc trò chuyện. Nội dung bạn gửi được chuyển đến Upstage; nếu không đồng ý tùy chọn, nội dung trò chuyện sẽ không được lưu.',
  freeSolarOfferSend: 'Gửi bằng Solar Free',
  freeSolarOfferOther: 'Kết nối AI khác',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: 'Bên thu thập: Upstage',
  freeSolarNoticeLead:
    'Để cung cấp Solar Free, các thông tin sau được tự động thu thập, dù bạn có đồng ý hay không.',
  freeSolarNoticeItems:
    'Mục: thông tin kết nối (IP), mã cài đặt ứng dụng, lịch sử sử dụng dịch vụ\nMục đích: xác thực Solar Free, quản lý giới hạn sử dụng, ngăn chặn sử dụng gian lận\nThời gian lưu giữ: 1 năm',
  freeSolarPrivacyPolicy: 'Chính sách quyền riêng tư',
  freeSolarDataLead:
    'Nội dung trò chuyện chỉ được lưu khi bạn đồng ý cả hai mục dưới đây. Nếu không đồng ý, nội dung trò chuyện chỉ được dùng để tạo câu trả lời và không được lưu.',
  freeSolarDataAll: 'Đồng ý tất cả các mục tùy chọn',
  freeSolarDataUse: '[Tùy chọn] 1. Đồng ý sử dụng nội dung trò chuyện',
  freeSolarDataUseDetail:
    'Nội dung trò chuyện (yêu cầu và phản hồi) được lưu và dùng để chẩn đoán dịch vụ, đánh giá mô hình và huấn luyện mô hình.\nThời gian lưu giữ: 1 năm\nMô hình đã được huấn luyện bằng dữ liệu này sẽ không bị xóa.\nBạn có thể từ chối đồng ý; việc từ chối không hạn chế việc sử dụng Solar Free.',
  freeSolarDataUseTerms: 'Điều khoản dịch vụ, Điều 22',
  freeSolarDataPersonal: '[Tùy chọn] 2. Đồng ý thu thập và sử dụng thông tin cá nhân',
  freeSolarDataPersonalDetail:
    'Mục: thông tin cá nhân có trong nội dung trò chuyện\nMục đích: chẩn đoán dịch vụ, đánh giá mô hình, huấn luyện mô hình\nThông tin cá nhân như số điện thoại, email được che đi trước khi lưu.\nThời gian lưu giữ: 1 năm\nBạn có thể từ chối đồng ý; việc từ chối không hạn chế việc sử dụng Solar Free.',
  freeSolarDataDetails: 'Chi tiết',
  freeSolarDataWithdraw:
    'Bạn có thể tắt trong Cài đặt bất cứ lúc nào. Khi tắt, sẽ không lưu thêm nữa, và dữ liệu gốc đã lưu sẽ bị xóa sau 5 ngày.',
  freeSolarDataNoDrive: 'Trong khi bạn đồng ý, tệp Google Drive sẽ không được gửi tới Solar Free.',
  freeSolarDataAgreedOn: 'Đã đồng ý ngày {date}',
  freeSolarDataWithdrawn: 'Từ giờ sẽ không lưu nữa. Dữ liệu gốc đã lưu sẽ bị xóa sau 5 ngày.',
  freeSolarMinAge:
    'Solar Free chỉ dành cho người từ đủ 14 tuổi trở lên. Người dưới 14 tuổi cần có sự đồng ý của người đại diện theo pháp luật.',
  freeSolarTermsName: 'Điều khoản dịch vụ của Upstage',
  freeSolarTermsPress: 'Khi nhấn [{button}], bạn được xem là đã đồng ý với {terms}.',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
