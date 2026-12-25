import type { zh } from './zh'

export const tr = {
  aiAssistant: 'AI Asistanı',
  cardChecking: 'Denetleniyor…',
  cardNotInstalled: 'Yüklü değil',
  cardSignedOut: 'Oturum açılmadı',
  cardSigningIn: 'Oturum açılıyor…',
  cardReady: 'Bağlı',
  cardReadyPlan: 'Bağlı · {plan}',
  cardMetered: 'Oturum açıldı, ancak abonelikle değil',
  cardMeteredAccepted: 'Kullanımda · kullanım başına ücretlendirilir',
  cardError: 'Bağlantı denetlenemedi',
  cardErrNeedsUpdate:
    'Bu bilgisayardaki {provider} programı çok eski. Güncelleyip yeniden denetleyin.',
  cardErrNeedsUpdateVersion:
    'Bu bilgisayardaki {provider} programı ({version}) çok eski; {minimum} veya daha yeni bir sürüm gerekiyor. Bir terminalde {command} komutunu çalıştırıp yeniden denetleyin.',
  cardErrNeedsUpdatePath: 'Bu uygulamanın çalıştırdığı dosya:',
  cardErrNeedsUpdateWindows:
    '{provider} programını WSL (Ubuntu) içinde veya başka bir klasörde güncellemek bu dosyayı değiştirmez. {command} komutunu Windows PowerShell’de çalıştırın.',
  claudeDesktopNote:
    'Claude masaüstü uygulaması, bu uygulamanın çalıştırdığı Claude Code değildir. Claude Code terminalde kullanılan ayrı bir programdır; bu yüzden masaüstü uygulamasını yüklemek veya güncellemek onu değiştirmez.',
  cardErrTimeout: '{provider} programı zamanında yanıt vermedi. Birazdan yeniden denetleyin.',
  cardErrFailed: '{provider} denetlenirken bir sorun oluştu. Yeniden denetleyin.',
  actionInstall: 'Yükle',
  actionLogin: 'Oturum aç',
  actionLoginWindow: 'Tarayıcı açılmadı mı?',
  actionLoginWithCode: 'Tarayıcı bir kod mu gösterdi?',
  actionLoginBrowser: 'Bunun yerine tarayıcıda oturum aç',
  actionRecheck: 'Yeniden denetle',
  actionAcceptMetered: 'Yine de kullan',
  actionInstallHelp: 'Resmî yükleme kılavuzu',
  actionOpenSettings: 'Ayarları aç',
  actionDismiss: 'Kapat',
  actionSwitchAccount: 'Başka bir hesapla oturum aç',
  actionLogout: 'Oturumu kapat',
  installNote: '{vendor} için resmî yükleme komutu yeni bir terminal penceresinde çalışır.',
  loginNote: 'Açılan oturum açma sayfası {vendor} şirketinin kendi sayfasıdır.',
  signingInBrowserNote:
    'Açılan tarayıcıda {vendor} hesabınızla oturum açın ve erişime izin verin. Bitirdiğinizde kendiliğinden bağlanır.',
  signingInWindowNote:
    'Yeni açılan oturum açma penceresinin üstündeki kılavuzu izleyin. Tarayıcınızda açılan {vendor} sayfasında oturum açın: pencere sonra kapanır ve bağlanırsınız. Daha önce açık olan bir oturum açma sayfası artık çalışmaz; onu kapatın.',
  meteredWarning: 'Bu bir abonelik değil: kullandığınız kadar ücretlendirilirsiniz.',
  meteredMeaning:
    'Bu oturum bir API anahtarı, kullanım başına ödeme yapan bir hesap ya da türü doğrulanamayan bir oturum olabilir. “Yine de kullan” AI’ın bu bağlantıyla çalışmasına izin verir ve her istek o hesaba faturalandırılır.',
  connectTitle: 'Başlamak için bir AI bağlayın',
  connectBody:
    'AI, zaten sahip olduğunuz Claude, ChatGPT veya Google Antigravity aboneliğinizle çalışır. API anahtarı gerekmez.',
  connectProviderTitle: '{provider} bağlantısı şu anda kullanılamıyor',
  connectRequestHeld:
    'Bağlantı çalıştığında isteğiniz gönderilecek. Metni değiştirirseniz otomatik olarak gönderilmez.',
  connectKeyBody:
    '{provider} kurulumu tamamlanmadı. Ayarlar’da tamamlayın veya başka bir AI seçin.',
  errNotConnected:
    'Bağlı bir AI yok. Önce bir Claude, ChatGPT, Codex veya Antigravity aboneliği ya da ücretsiz bir AI bağlayın.',
  errNotInstalled: 'Bu bilgisayarda {provider} programı bulunamadı.',
  errSignedOut: '{provider} oturumunun süresi doldu. Devam etmek için yeniden oturum açın.',
  errRateLimit: '{provider} abonelik kotası tükendi.',
  errRateLimitReset: '{provider} abonelik kotası tükendi. {time} itibarıyla sıfırlanır.',
  errChatGptAppLimit:
    'Bu uygulama kullanabileceği ChatGPT kullanımını bitirdi. Sınır, planınızın tamamına ait olabilir ya da bu uygulama için belirlenmiş olabilir. ChatGPT’de Ayarlar → Kullanım bölümüne bakın.',
  errUnsafeTools:
    '{provider} programı kendi araçları açıkken başladı, bu yüzden güvenlik için çalışma durduruldu.',
  errMeteredNotAccepted:
    '{provider} bağlantısı henüz izin vermediğiniz, kullanım başına ödeme yapan bir oturum. Kullanmak için bağlantı ayarlarında “Yine de kullan” seçeneğini seçin.',
  errNeedsUpdate: '{provider} programı bu özellik için çok eski. Güncelleyip yeniden deneyin.',
  errHeadlessLimit: 'Otomatik istekler için saatlik sınıra ulaşıldı.',
  errHeadlessLimitReset:
    'Otomatik istekler için saatlik sınıra ulaşıldı. {time} itibarıyla yeniden istek gönderilebilir.',
  connectFreeHint:
    'Aboneliğiniz yok mu? Ayarlar’da yaklaşık bir dakikada ücretsiz bir AI bağlayabilirsiniz.',
  actionConnectFree: 'API anahtarıyla bağlan',
  errFreeLimit:
    'Bugünkü ücretsiz kullanım hakkı tükendi. Yarın yeniden deneyin veya Ayarlar’da başka bir AI seçin.',
  errFreeLimitReset:
    'Bugünkü ücretsiz kullanım hakkı tükendi. {time} itibarıyla yeniden kullanabilirsiniz.',
  errFreeTierModel:
    'Bu modelin ücretsiz katmanı yok, bu yüzden ücretsiz bir anahtar onu kullanamaz. Ücretsiz katmanın kapsadığı bir model seçin (örneğin bir Flash modeli) ya da sağlayıcının konsolunda faturalandırmayı açın.',
  continueWith: '{provider} ile devam et',
  continueMeteredNote:
    '{provider} bağlantısı bir abonelik değil: devam etmek kullanım başına ücretlendirilir.',
  usageLine: '%{percent} kullanıldı · {time} itibarıyla sıfırlanır',
  usageWindowFiveHour: '5 saatlik sınır',
  usageWindowSevenDay: '7 günlük sınır',
  noticeTitle: 'AI’ı aboneliğinizle kullanmadan önce',
  noticeSend:
    'Belge içeriği ve sohbetiniz kendi hesabınız üzerinden Anthropic, OpenAI veya Google’a gönderilir. Her istek ayrıca “AI karar verir” olarak ayarlanmış her becerinin adını, başlığını ve açıklamasını taşır; kullanımdaki beceriler ve AI’ın okuduğu beceri dosyaları da bunlarla birlikte gider.',
  noticeTraining:
    'Bu içeriğin AI eğitmek için kullanılıp kullanılmayacağına o şirketteki kendi hesap ayarlarınız karar verir.',
  noticeCodexHistory:
    'Bu uygulama Codex’te sohbet geçmişi kaydetmeyi kapatır, ancak Codex yine de bu bilgisayarda kendi tanılama günlüklerini tutabilir.',
  noticePdfWholeDocument:
    'PDF düzenleyicide AI ile sayfa okuma ve belge çevirisi, sayfa görüntülerini ve belgenin tüm metnini gönderebilir.',
  noticeAck: 'Anladım',
  codexNotice:
    'Bir uygulama içinde Codex aboneliği kullanmak OpenAI’ın resmî olarak önerdiği bir yöntem değildir.',
  truncatedNotice: 'Giriş çok uzundu, bu yüzden gönderilmeden önce bir kısmı kesildi.',
  pickerAuto: 'Otomatik',
  pickerAutoUsing: 'Otomatik · {provider}',
  pickerAutoUsingModel: 'Otomatik · {provider} · {model}',
  pickerDefaultModel: 'Varsayılan model',
  pickerDefaultModelNamed: 'Varsayılan model · {model}',
  pickerSubscription: 'Abonelik',
  pickerPaid: 'Ücretli',
  pickerPaidTitle: 'Kullanım başına ücretlendirilir, abonelik kapsamında değildir',
  pickerNotConnected: 'AI bağla',
  guideQuestion: 'Hangi AI’ı zaten kullanıyorsunuz?',
  guidePathClaudeTitle: 'Claude için ödeme yapıyorum',
  guidePathClaudeBody: 'Pro veya Max planı gerekir. Ücretsiz bir Claude hesabı bağlanamaz.',
  guidePathCodexTitle: 'ChatGPT kullanıyorum',
  guidePathCodexBody:
    'ChatGPT hesabınızla OpenAI’ın Codex programında oturum açın. Ücretsiz plan yalnızca az bir kullanıma izin verir.',
  guidePathFreeTitle: 'Henüz hiçbiri',
  guidePathFreeBody:
    'Yaklaşık bir dakikada ücretsiz bir AI bağlayın. Ücretsiz kullanırken gönderdikleriniz o şirketin AI’ını geliştirmek için kullanılabilir.',
  guideBack: 'Başka bir yol seç',
  guideBadgeReady: 'Bağlı',
  guideBadgeInstalled: 'Yüklü',
  guideBadgeCheck: 'Dikkat gerekiyor',
  guideStepsLabel: 'Bağlantı adımları',
  stepInstall: 'Programı yükle',
  stepLogin: 'Oturum aç',
  stepReady: 'Bağlı',
  installReturnNote:
    'İndirme sırasında o pencere birkaç dakika hiçbir şey göstermeyebilir. Pencereyi kapatmayın. Yükleme bittiğinde buraya dönün. Uygulama kendiliğinden yeniden denetler.',
  loginHowNote:
    'Düğmeye bastığınızda bir tarayıcı açılır. {vendor} hesabınızla oturum açıp İzin ver’e basın; bağlantı kendiliğinden tamamlanır.',
  signingInStalledNote:
    'Tarayıcınızda hiçbir oturum açma sayfası açılmadıysa aşağıdaki düğmeyle oturum açma penceresini açın. Hâlâ tarayıcıda oturum açıyorsanız bunun yerine orada bitirin: düğme o oturum açmayı durdurup baştan başlatır.',
  actionLoginWindowOpen: 'Oturum açma penceresini aç',
  loginUnfinishedNote:
    'Oturum açma tamamlanmadı. Tarayıcı bir kod gösterdiyse kodun oturum açma penceresine yapıştırılması gerekir: pencereyi açıp orada yeniden oturum açın. Daha önce gösterilen bir kod artık çalışmaz.',
  loginWindowTitle: '{provider} oturum açma',
  loginWindowIntro:
    'Bu, {provider} programının oturum açma penceresidir. Aşağıdaki İngilizce metin {provider} programından gelir.',
  loginWindowStepBrowser:
    '{vendor} oturum açma sayfası tarayıcınızda açıldığında oturum açın ve erişime izin verin. Bu pencere sonra kendiliğinden kapanır.',
  loginWindowStepAddress:
    'Tarayıcı açılmadıysa aşağıda https:// ile başlayan adresin üzerinden fareyle geçerek seçin, sonra kopyalamak için sağ tıklayın. Oturum açma sayfasını açmak için tarayıcınızın adres çubuğuna yapıştırın.',
  loginWindowStepCode:
    'Oturum açtıktan sonra tarayıcı bir kod gösterirse kodun tamamını kopyalayın (kopyalama düğmesi varsa onu kullanın). Bu pencerenin içine bir kez sağ tıklayıp yapıştırın, sonra Enter’a basın. Yapıştırılan kodun görünmemesi normaldir.',
  loginWindowStepInvalid:
    'Eğer “Invalid code” görürseniz kod tam kopyalanmamıştır. Bu pencereyi açık tutun, kodu yeniden kopyalayıp yapıştırın.',
  loginWindowClosing:
    'Oturum açma tamamlanmadı. Yukarıdaki iletileri okuduktan sonra bu pencereyi kapatmak için Enter’a basın. Yeniden denemek için oturum açma düğmesine yeniden basın.',
  actionCancelLogin: 'Oturum açmayı iptal et',
  actionUpdate: 'Güncelle',
  updateNote:
    '{vendor} için resmî güncelleme bastığınızda yeni bir pencerede çalışır. Orada bittiğinde buraya dönün.',
  guideInfoHint:
    'Hâlâ takıldınız mı? Bağlantı ayrıntılarını kopyalayıp size yardım edene gönderin. Bunlarda hesap ve dosya yolu yoktur.',
  actionCopyInfo: 'Yardım için ayrıntıları kopyala',
  copyInfoDone: 'Kopyalandı',
  actionConnectHelp: 'Her adımı ekranda görün (sayfa Korece)',
  guidePathChatGptBody:
    'ChatGPT hesabınızla oturum açıp planınızı kullanın. Yüklenecek bir şey yok. Ücretsiz plan yalnızca az bir kullanıma izin verir.',
  guideUseCodex: 'Bu bilgisayarda Codex programını zaten kullanıyor musunuz? Codex ile bağlanın',
  guideUseDirect: 'Codex olmadan doğrudan uygulamada bağlanın',
  chatgptLoginNote:
    'Tarayıcınızda bir ChatGPT oturum açma sayfası açılır. Oturum açın ve bu uygulamanın ChatGPT planınızı kullanmasına izin verin; bağlantı kendiliğinden tamamlanır.',
  chatgptLoginUnfinishedNote:
    'Oturum açma tamamlanmadı. Baştan başlamak için yeniden basın. Bağlantı için ChatGPT planınızın kullanılmasına izin vermeniz gerekir.',
  chatgptLoginNoPlanNote:
    'ChatGPT’de oturum açtınız, ancak bu uygulamanın planınızı kullanmasına izin verilmedi. Yeniden basın ve onay sayfasında plan kullanımına izin verin. İzin verdiyseniz OpenAI bunu hesabınız (örneğin bir şirket veya okul tarafından yönetilen bir hesap) ya da planınız için sunmuyor olabilir. Bunun yerine Codex programıyla bağlanabilirsiniz.',
  chatgptLoginDeniedNote:
    'Tarayıcıda oturum açtınız, ancak OpenAI bu bağlantıyı kabul etmedi ya da yanıtı denetlenemedi. Bu bilgisayarın tarih ve saatinin doğru olduğundan emin olun, ardından baştan başlamak için yeniden basın.',
  chatgptLoginNetworkNote:
    'Oturum açma tamamlanamadı: OpenAI’a ulaşılamadı ya da tarayıcı açılmadı. İnternet bağlantısını (şirket ağı, VPN veya proxy dahil) denetleyin, ardından yeniden basın.',
  chatgptLoginWorkspacePolicyNote:
    'Bu ChatGPT hesabı bir şirket veya okulun yönettiği bir çalışma alanına ait ve OpenAI uygulamaların bir çalışma alanının ChatGPT planını kullanmasına izin vermiyor. Çalışma alanı yöneticisinin buna izin verecek bir ayarı yok, bu yüzden yeniden oturum açmak işe yaramaz. Kişisel bir ChatGPT hesabıyla (Go, Plus veya Pro) oturum açın ya da bunun yerine Codex kartı üzerinden bağlanın.',
  chatgptLoginNotAllowedNote:
    'Bu uygulamanın ChatGPT planınızı kullanmasına izin verilmedi ya da tarayıcı oturum açmadan bir hatayla döndü. Yeniden basın, oturum açın ve onay sayfasında izin verin.',
  chatgptSigningInNote:
    'Açılan tarayıcıda ChatGPT hesabınızla oturum açın ve bu uygulamanın planınızı kullanmasına izin verin. Bağlantı kendiliğinden tamamlanır.',
  chatgptPlanNote:
    'Bu uygulamadaki AI, ChatGPT planınızla çalışır. Bağlantıyı kesmek yalnızca bu uygulama için onu sonlandırır; bu bilgisayardaki diğer programların oturumu açık kalır.',
  actionContinueWithChatGpt: 'ChatGPT ile devam et',
  actionManageUsage: 'Kullanımı yönet',
  browserPageDoneTitle: 'Uygulamada tamamlanıyor',
  browserPageDoneBody:
    'Bu sekmeyi kapatıp uygulamaya dönün. Uygulama bağlantıyı tamamlar ve size sonucu gösterir.',
  browserPageFailedTitle: 'Bağlantı kurulamadı',
  browserPageFailedBody: 'Uygulamaya dönüp yeniden deneyin.',
  cardOff: 'Bu uygulamada kapalı',
  offNote:
    'Bu uygulama {provider} programını ne çalıştırır ne de denetler. Bu bilgisayardaki {provider} oturumu ve terminaldeki kullanımı olduğu gibi kalır.',
  offElsewhereNote: 'Ayarlar → AI bölümünden yeniden açabilirsiniz.',
  offSwitchNote:
    '"Bu uygulamada kullanma" bu bilgisayardaki {provider} oturumunu korur ve yalnızca bu uygulamayı durdurur. Oturumu kapatmak tüm bilgisayar için geçerlidir.',
  actionTurnOff: 'Bu uygulamada kullanma',
  actionTurnOn: 'Yeniden kullan',
  connectOffTitle: '{provider} bu uygulamada kapalı',
  connectOffBody:
    'Ayarlar → AI bölümündeki {provider} kartında "Yeniden kullan" düğmesine basın ya da başka bir AI seçin.',
  errOffInApp:
    '{provider} bu uygulamada kapalı, bu yüzden hiçbir şey çalıştırılmadı. Ayarlar → AI bölümünden yeniden açabilirsiniz.',
  guideBadgeOff: 'Kapalı',
  guidePathAntigravityTitle: 'Google Antigravity kullanıyorum',
  guidePathAntigravityBody:
    'Google AI planınızı kullanmak için Google hesabınızla Google’ın Antigravity programında oturum açın.',
  antigravityCardNote:
    'AI panelinde ve Ajan modunda resmi Antigravity CLI ACP protokolü üzerinden çalışır. Google’ın şartlarına göre Google çalışanları ve yüklenicileri paylaşılan içeriği görebilir ve içerik Google ürünlerini geliştirmek için kullanılabilir; bu yüzden gizli materyal göndermeyin. Geliştirme için kullanılıp kullanılmayacağı Antigravity ayarlarından belirlenir. Yalnızca 18 yaş ve üzeri içindir. Bu uygulamadan çalıştırıldığında plan sınırı aşılsa da AI kredisi harcanmaz.',
  copilotCardNote:
    'Bu bağlantı deneme aşamasındadır. “Otomatik” bunu seçmez; kullanmak için kendiniz seçin. Yalnızca yapay zekâ panelinde çalışır. Her istek Copilot planınızın yapay zekâ kredilerinden harcar ve ücretsiz plan sınırına çabuk ulaşabilir. Bireysel planlarda, GitHub ayarlarından kapatmadığınız sürece paylaştıklarınız modelleri eğitmek için kullanılabilir; bu nedenle gizli belgeler göndermeyin. GitHub CLI’de oturumunuz açıksa o oturum kullanılır. Google Drive belgeleri bu bağlantı üzerinden gönderilmez.',
  errChatOnly:
    '{provider} bağlantısı yalnızca AI sohbetinde çalışır. Bu iş için Ayarlar → AI bölümünden başka bir AI seçin.',
  freeSolarDesc:
    'Oturum açmadan ve API anahtarı olmadan günde 100 ücretsiz sohbete kadar. Uzun bir görev birkaç sohbet sayılabilir. Yalnızca açıkken kullanılır ve başka bir yapay zekâ kendiliğinden ona geçmez.',
  freeSolarTurnOn: 'Aç',
  freeSolarTurnOff: 'Kapat',
  freeSolarOn: 'Açık',
  freeSolarOff: 'Kapalı',
  freeSolarStarting: 'Başlatılıyor…',
  freeSolarQuota:
    'Bugün kalan ücretsiz sohbet: {remaining}/{limit} (Kore saatiyle gece yarısı sıfırlanır)',
  freeSolarPrivacy:
    'Açıkken sohbetiniz ve bu kurulumun ücretsiz kullanım belirteci Solar Free hizmetine gönderilir. Hizmet ülkeyi ve ağı bağlantı adresinden belirler. İsteğe bağlı onay vermezseniz sohbetleriniz saklanmaz.',
  errSolarDaily: 'Bugünkü ücretsiz sohbetler bitti. Kore saatiyle gece yarısı sıfırlanır.',
  errSolarDailyReset:
    'Bugünkü ücretsiz sohbetler bitti. {time} itibarıyla yeniden kullanabilirsiniz.',
  errSolarNetworkDaily:
    'Bu ağın bugünkü ücretsiz kullanımı bitti. Başka bir ağ kullanın veya Kore saatiyle gece yarısından sonra yeniden deneyin.',
  errSolarMonth: 'Bu ayın Solar Free kotası bitti. Gelecek ay yeniden kullanabilirsiniz.',
  errSolarShared:
    'Bugün birden fazla ağdan kullanıldığı için ücretsiz kullanım bu ağda sınırlandı. Bugün daha önce kullandığınız ağlarda çalışmaya devam eder.',
  errSolarTooNew: 'Ücretsiz kullanım bir süre sınırlandı. Birkaç saat sonra yeniden deneyin.',
  errSolarRevoked:
    "Ücretsiz kullanım izni geri alındı. Ayarlar → Yapay Zekâ bölümünden Solar Free'yi yeniden açın.",
  errSolarRegion:
    'Şu anda yurt dışından Solar Free yeni başlatılamıyor. Daha sonra yeniden deneyin.',
  errSolarNetwork: 'Bu ağda (bulut veya barındırma) Solar Free kullanılamaz.',
  errSolarInstallLimit:
    'Bu ağda çok fazla kurulum ücretsiz kullanımı başlattı. Yarın yeniden deneyin.',
  errSolarPaused: 'Solar Free duraklatıldı. Uygulama bir sonraki açılışında yeniden denetlenir.',
  errSolarInstallsPaused: 'Solar Free şu anda başlatılamıyor. Daha sonra yeniden deneyin.',
  errSolarTooLarge: 'İçerik çok uzun. Sohbeti kısaltıp yeniden deneyin.',
  errSolarRejected: 'İstek işlenemedi. İçeriği kısaltın veya görselleri çıkarıp yeniden deneyin.',
  errSolarFailed: 'İstek işlenemedi.',
  errSolarUnavailable: 'Geçici bir hata oluştu. Birazdan yeniden deneyin.',
  errSolarUnreachable: "Solar Free'ye ulaşılamadı. İnternet bağlantınızı denetleyin.",
  errSolarOffTopic:
    'Solar Free yalnızca bu uygulamadaki belge işleri içindir. İsteğiniz belgeyle ilgiliyse “bu belgede” ifadesini ekleyip yeniden gönderin.',
  connectFreeSolarTitle: 'Solar Free kapalı',
  connectFreeSolarBody:
    "Oturum açmadan hemen kullanmak için Ayarlar → Yapay Zekâ bölümünden Solar Free'yi açın. Başka bir yapay zekâ da seçebilirsiniz.",
  freeSolarQuotaLine: 'Bugün {limit} ücretsiz sohbetin {remaining} tanesi kaldı',
  freeSolarQuotaTip: 'Bugün {remaining} ücretsiz sohbet kaldı',
  freeSolarStatusOn: 'Bağlı',
  freeSolarStatusInUse: 'Bağlı · kullanımda',
  freeSolarStatusOff: 'Bağlı değil',
  freeSolarBadgeFree: 'Ücretsiz',
  freeSolarBadgeKey: 'Kendi anahtarı',
  freeSolarKeyOpen: 'Kendi Upstage anahtarımı kullan',
  freeSolarKeyTitle: 'Upstage API anahtarı',
  freeSolarKeyMake: 'Anahtar oluştur',
  freeSolarKeyConnect: 'Bağlan',
  freeSolarKeyCost: 'Kendi Upstage anahtarınızla Upstage hesabınızdan ücret alınır.',
  freeSolarKeyInUse: 'Upstage anahtarınız · günlük sınır yok, Upstage hesabınızdan ücretlendirilir',
  freeSolarKeyDisconnect: 'Anahtar bağlantısını kes',
  freeSolarKeyInvalid: 'Bu anahtar kullanılamaz. Anahtarın tamamını kopyaladığınızı denetleyin.',
  freeSolarKeyNetwork: 'Anahtar denetlenemedi. İnternet bağlantınızı denetleyip yeniden basın.',
  freeSolarOtherAi: 'Diğer yapay zekâ ayarları',
  freeSolarExhausted:
    'Bugünkü {limit} Solar Free sohbeti bitti. {time} itibarıyla yeniden ücretsiz kullanabilirsiniz.',
  freeSolarStartTitle: 'Solar Free ile başlayın',
  freeSolarStartBody:
    "Anahtar ve kayıt gerekmez, günde 100 sohbete kadar ücretsiz. Uzun bir görev birkaç sohbet sayılabilir. Yapay zekâya gönderdikleriniz Upstage'e gider; isteğe bağlı onay vermezseniz sohbetleriniz saklanmaz.",
  guideOtherFreeTitle: 'Başka bir ücretsiz yapay zekâ bağlayın',
  guideOtherFreeBody: 'OpenRouter veya Google Gemini bağlayın.',
  freeSolarSectionTitle: 'Ücretsiz kullan',
  freeSolarSectionBody:
    'Abonelik olmadan da ücretsiz bir yapay zekâ bağlayıp hemen kullanabilirsiniz. Günlük bir sınır vardır.',
  freeSolarProvidedBy: "Upstage'in sunduğu ücretsiz yapay zekâ",
  freeSolarOfferTitle: 'Şimdi Solar Free ile gönderilsin mi?',
  freeSolarOfferBody:
    "Oturum açmadan günde 100 sohbete kadar ücretsiz. Uzun bir görev birkaç sohbet sayılabilir. Gönderdikleriniz Upstage'e gider; isteğe bağlı onay vermezseniz sohbetleriniz saklanmaz.",
  freeSolarOfferSend: 'Solar Free ile gönder',
  freeSolarOfferOther: 'Başka bir yapay zekâ bağla',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: 'Toplayan: Upstage',
  freeSolarNoticeLead:
    'Solar Free hizmetinin sunulması için aşağıdaki bilgiler, onay verip vermemenizden bağımsız olarak otomatik toplanır.',
  freeSolarNoticeItems:
    'Öğeler: bağlantı bilgileri (IP), uygulama kurulum belirteci, hizmet kullanım kayıtları\nAmaç: Solar Free kimlik doğrulaması, kullanım sınırı yönetimi, kötüye kullanımın önlenmesi\nSaklama süresi: 1 yıl',
  freeSolarPrivacyPolicy: 'Gizlilik Politikası',
  freeSolarDataLead:
    'Sohbetleriniz yalnızca aşağıdaki iki maddeye de onay verirseniz saklanır. Onay vermezseniz sohbetleriniz yalnızca yanıt üretmek için kullanılır ve saklanmaz.',
  freeSolarDataAll: 'Tüm isteğe bağlı maddeleri onaylıyorum',
  freeSolarDataUse: '[İsteğe bağlı] 1. Sohbetlerin kullanılmasına onay',
  freeSolarDataUseDetail:
    'Sohbetleriniz (istekler ve yanıtlar) saklanır; hizmet teşhisi, model değerlendirmesi ve model eğitimi için kullanılır.\nSaklama süresi: 1 yıl\nEğitimine yansıtıldığı modeller silinmez.\nOnay vermeyi reddedebilirsiniz; reddetmeniz Solar Free kullanımınızı kısıtlamaz.',
  freeSolarDataUseTerms: 'Hizmet Koşulları, Madde 22',
  freeSolarDataPersonal: '[İsteğe bağlı] 2. Kişisel verilerin toplanmasına ve kullanılmasına onay',
  freeSolarDataPersonalDetail:
    'Öğeler: sohbetlerinizde bulunan kişisel veriler\nAmaç: hizmet teşhisi, model değerlendirmesi, model eğitimi\nTelefon numarası ve e-posta adresi gibi kişisel veriler saklanmadan önce gizlenir.\nSaklama süresi: 1 yıl\nOnay vermeyi reddedebilirsiniz; reddetmeniz Solar Free kullanımınızı kısıtlamaz.',
  freeSolarDataDetails: 'Ayrıntılar',
  freeSolarDataWithdraw:
    'Bunu Ayarlar’dan istediğiniz zaman kapatabilirsiniz. Kapattıktan sonra hiçbir şey saklanmaz ve saklanan özgün veriler 5 gün sonra silinir.',
  freeSolarDataNoDrive: 'Onay açıkken Google Drive dosyaları Solar Free’ye gönderilmez.',
  freeSolarDataAgreedOn: '{date} tarihinde onaylandı',
  freeSolarDataWithdrawn:
    'Bundan sonra hiçbir şey saklanmaz. Saklanan özgün veriler 5 gün sonra silinir.',
  freeSolarMinAge:
    'Solar Free yalnızca 14 yaş ve üzeri içindir. 14 yaşından küçükler için yasal temsilcinin onayı gerekir.',
  freeSolarTermsName: 'Upstage Hizmet Koşulları',
  freeSolarTermsPress: '[{button}] düğmesine basarak {terms}nı kabul etmiş sayılırsınız.',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
