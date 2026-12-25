import type { zh } from './zh'

export const ms = {
  aiAssistant: 'Pembantu AI',
  cardChecking: 'Sedang menyemak…',
  cardNotInstalled: 'Belum dipasang',
  cardSignedOut: 'Belum log masuk',
  cardSigningIn: 'Sedang log masuk…',
  cardReady: 'Disambungkan',
  cardReadyPlan: 'Disambungkan · {plan}',
  cardMetered: 'Sudah log masuk, tetapi bukan dengan langganan',
  cardMeteredAccepted: 'Sedang digunakan · dicaj mengikut penggunaan',
  cardError: 'Sambungan tidak dapat disemak',
  cardErrNeedsUpdate:
    'Program {provider} pada PC ini terlalu lama. Kemas kini, kemudian semak semula.',
  cardErrNeedsUpdateVersion:
    'Program {provider} pada PC ini ({version}) terlalu lama; versi {minimum} atau lebih baharu diperlukan. Jalankan {command} dalam terminal, kemudian semak semula.',
  cardErrNeedsUpdatePath: 'Fail yang dijalankan oleh aplikasi ini:',
  cardErrNeedsUpdateWindows:
    'Mengemas kini {provider} di dalam WSL (Ubuntu) atau dalam folder lain tidak mengubah fail ini. Jalankan {command} dalam Windows PowerShell.',
  claudeDesktopNote:
    'Aplikasi desktop Claude bukan Claude Code yang dijalankan oleh aplikasi ini. Claude Code ialah program berasingan yang digunakan dalam terminal, jadi memasang atau mengemas kini aplikasi desktop tidak mengubahnya.',
  cardErrTimeout:
    'Program {provider} tidak menjawab dalam masa yang ditetapkan. Semak semula sebentar lagi.',
  cardErrFailed: 'Masalah berlaku semasa menyemak {provider}. Semak semula.',
  actionInstall: 'Pasang',
  actionLogin: 'Log masuk',
  actionLoginWindow: 'Pelayar tidak dibuka?',
  actionLoginWithCode: 'Pelayar menunjukkan kod?',
  actionLoginBrowser: 'Log masuk melalui pelayar',
  actionRecheck: 'Semak semula',
  actionAcceptMetered: 'Guna juga',
  actionInstallHelp: 'Panduan pemasangan rasmi',
  actionOpenSettings: 'Buka tetapan',
  actionDismiss: 'Tutup',
  actionSwitchAccount: 'Log masuk dengan akaun lain',
  actionLogout: 'Log keluar',
  installNote: 'Arahan pemasangan rasmi {vendor} dijalankan dalam tetingkap terminal baharu.',
  loginNote: 'Halaman log masuk yang dibuka ialah milik {vendor}.',
  signingInBrowserNote:
    'Log masuk ke akaun {vendor} anda dalam pelayar yang dibuka, kemudian benarkan akses. Sambungan akan dibuat sendiri apabila selesai.',
  signingInWindowNote:
    'Ikut panduan di bahagian atas tetingkap log masuk yang baru dibuka. Log masuk di halaman {vendor} yang dibuka dalam pelayar anda: tetingkap itu kemudian ditutup sendiri dan anda disambungkan. Halaman log masuk yang dibuka sebelum ini tidak berfungsi lagi; tutup halaman itu.',
  meteredWarning: 'Ini bukan langganan: anda dicaj mengikut penggunaan.',
  meteredMeaning:
    'Log masuk ini menggunakan kunci API atau akaun bayar ikut guna, atau jenisnya tidak dapat disahkan. Dengan "Guna juga", AI berjalan melalui sambungan ini dan setiap permintaan dicaj kepada akaun tersebut.',
  connectTitle: 'Sambungkan AI untuk bermula',
  connectBody:
    'AI berjalan dengan langganan Claude, ChatGPT atau Google Antigravity yang sudah anda miliki. Tiada kunci API diperlukan.',
  connectProviderTitle: 'Sambungan {provider} tidak boleh digunakan sekarang',
  connectRequestHeld:
    'Permintaan anda akan dihantar sebaik sahaja sambungan berfungsi. Jika anda mengubah teks, ia tidak akan dihantar secara automatik.',
  connectKeyBody:
    'Persediaan {provider} belum selesai. Lengkapkannya dalam Tetapan, atau pilih AI lain.',
  errNotConnected:
    'Tiada AI yang disambungkan. Sambungkan langganan Claude, ChatGPT, Codex atau Antigravity, atau AI percuma terlebih dahulu.',
  errNotInstalled: 'Program {provider} tidak ditemui pada PC ini.',
  errSignedOut: 'Log masuk {provider} telah tamat. Log masuk semula untuk meneruskan.',
  errRateLimit: 'Had langganan {provider} telah habis digunakan.',
  errRateLimitReset:
    'Had langganan {provider} telah habis digunakan. Had ditetapkan semula pada {time}.',
  errChatGptAppLimit:
    'Apl ini telah menghabiskan penggunaan ChatGPT yang boleh digunakannya. Had itu mungkin had seluruh pelan anda atau had yang ditetapkan untuk apl ini. Semak dalam ChatGPT di Tetapan → Penggunaan.',
  errUnsafeTools:
    'Program {provider} bermula dengan alatnya sendiri masih aktif, jadi proses dihentikan demi keselamatan.',
  errMeteredNotAccepted:
    'Sambungan {provider} dicaj mengikut penggunaan dan anda belum membenarkannya. Pilih "Guna juga" dalam tetapan sambungan untuk menggunakannya.',
  errNeedsUpdate: 'Program {provider} terlalu lama untuk ciri ini. Kemas kini dan cuba lagi.',
  errHeadlessLimit: 'Had sejam bagi permintaan automatik telah dicapai.',
  errHeadlessLimitReset:
    'Had sejam bagi permintaan automatik telah dicapai. Permintaan boleh dibuat semula pada {time}.',
  connectFreeHint:
    'Tiada langganan? Anda boleh menyambungkan AI percuma dalam Tetapan dalam masa kira-kira seminit.',
  actionConnectFree: 'Sambung dengan kunci API',
  errFreeLimit:
    'Peruntukan percuma hari ini telah habis. Cuba lagi esok, atau pilih AI lain dalam Tetapan.',
  errFreeLimitReset:
    'Peruntukan percuma hari ini telah habis. Anda boleh menggunakannya semula pada {time}.',
  errFreeTierModel:
    'Model ini tiada peringkat percuma, jadi kunci percuma tidak boleh menggunakannya. Pilih model yang termasuk dalam peringkat percuma (contohnya model Flash), atau hidupkan pengebilan dalam konsol penyedia.',
  continueWith: 'Teruskan dengan {provider}',
  continueMeteredNote:
    'Sambungan {provider} bukan langganan: meneruskan akan dicaj mengikut penggunaan.',
  usageLine: '{percent}% digunakan · ditetapkan semula pada {time}',
  usageWindowFiveHour: 'Had 5 jam',
  usageWindowSevenDay: 'Had 7 hari',
  noticeTitle: 'Sebelum menggunakan AI dengan langganan anda',
  noticeSend:
    'Kandungan dokumen dan perbualan anda dihantar kepada Anthropic, OpenAI atau Google di bawah akaun anda sendiri. Setiap permintaan juga membawa nama, tajuk dan penerangan setiap kemahiran yang ditetapkan kepada "AI tentukan"; kemahiran yang digunakan dan fail kemahiran yang dibaca oleh AI turut dihantar.',
  noticeTraining:
    'Sama ada kandungan itu digunakan untuk melatih AI ditentukan oleh tetapan akaun anda sendiri di syarikat tersebut.',
  noticeCodexHistory:
    'Aplikasi ini mematikan penyimpanan sejarah perbualan Codex, tetapi Codex mungkin masih menyimpan log diagnostiknya sendiri pada PC ini.',
  noticePdfWholeDocument:
    'Dalam editor PDF, bacaan halaman dengan AI dan terjemahan dokumen mungkin menghantar imej halaman dan seluruh teks dokumen.',
  noticeAck: 'Faham',
  codexNotice:
    'Menggunakan langganan Codex di dalam aplikasi bukan kaedah yang disyorkan secara rasmi oleh OpenAI.',
  truncatedNotice: 'Input terlalu panjang, jadi sebahagiannya dipotong sebelum dihantar.',
  pickerAuto: 'Automatik',
  pickerAutoUsing: 'Automatik · {provider}',
  pickerAutoUsingModel: 'Automatik · {provider} · {model}',
  pickerDefaultModel: 'Model lalai',
  pickerDefaultModelNamed: 'Model lalai · {model}',
  pickerSubscription: 'Langganan',
  pickerPaid: 'Berbayar',
  pickerPaidTitle: 'Dicaj mengikut penggunaan, tidak diliputi langganan',
  pickerNotConnected: 'Sambungkan AI',
  guideQuestion: 'AI mana yang sudah anda gunakan?',
  guidePathClaudeTitle: 'Saya ada langganan Claude berbayar',
  guidePathClaudeBody:
    'Memerlukan pelan Pro atau Max. Akaun Claude percuma tidak boleh disambungkan.',
  guidePathCodexTitle: 'Saya guna ChatGPT',
  guidePathCodexBody:
    'Log masuk ke program Codex OpenAI dengan akaun ChatGPT anda. Pelan percuma hanya membenarkan sedikit penggunaan.',
  guidePathFreeTitle: 'Belum ada mana-mana',
  guidePathFreeBody:
    'Sambungkan AI percuma dalam masa kira-kira seminit. Semasa anda menggunakannya secara percuma, kandungan yang anda hantar mungkin digunakan untuk menambah baik AI syarikat itu.',
  guideBack: 'Pilih cara lain',
  guideBadgeReady: 'Disambungkan',
  guideBadgeInstalled: 'Dipasang',
  guideBadgeCheck: 'Perlu disemak',
  guideStepsLabel: 'Langkah sambungan',
  stepInstall: 'Pasang program',
  stepLogin: 'Log masuk',
  stepReady: 'Disambungkan',
  installReturnNote:
    'Semasa memuat turun, tetingkap itu mungkin tidak memaparkan apa-apa selama beberapa minit. Biarkan ia terbuka. Apabila pemasangan selesai, kembali ke sini. Aplikasi akan menyemak semula dengan sendiri.',
  loginHowNote:
    'Pelayar akan dibuka apabila anda menekannya. Log masuk dengan akaun {vendor} anda dan tekan Benarkan; sambungan akan selesai dengan sendiri.',
  signingInStalledNote:
    'Jika tiada halaman log masuk dibuka dalam pelayar anda, buka tetingkap log masuk dengan butang di bawah. Jika anda masih sedang log masuk dalam pelayar, selesaikan di sana sahaja: butang ini menghentikan log masuk itu dan bermula semula dari awal.',
  actionLoginWindowOpen: 'Buka tetingkap log masuk',
  loginUnfinishedNote:
    'Log masuk tidak selesai. Jika pelayar menunjukkan kod, kod itu perlu ditampal di tetingkap log masuk: buka tetingkap itu dan log masuk semula di sana. Kod yang dipaparkan sebelum ini tidak lagi berfungsi.',
  loginWindowTitle: 'Log masuk {provider}',
  loginWindowIntro:
    'Ini tetingkap log masuk program {provider}. Teks bahasa Inggeris di bawah datang daripada program {provider}.',
  loginWindowStepBrowser:
    'Apabila halaman log masuk {vendor} dibuka dalam pelayar anda, log masuk dan benarkan akses. Tetingkap ini kemudian akan ditutup sendiri.',
  loginWindowStepAddress:
    'Jika pelayar tidak dibuka, seret tetikus pada alamat di bawah yang bermula dengan https:// untuk memilihnya, kemudian klik kanan untuk menyalinnya. Tampalkan alamat itu ke bar alamat pelayar untuk membuka halaman log masuk.',
  loginWindowStepCode:
    'Jika pelayar menunjukkan kod selepas anda log masuk, salin keseluruhan kod itu (gunakan butang salinnya jika ada). Klik kanan sekali di dalam tetingkap ini untuk menampalnya, kemudian tekan Enter. Kod yang ditampal memang tidak kelihatan; itu perkara biasa.',
  loginWindowStepInvalid:
    'Jika anda nampak "Invalid code", kod itu tidak disalin sepenuhnya. Biarkan tetingkap ini terbuka, salin kod itu sekali lagi dan tampalkannya.',
  loginWindowClosing:
    'Log masuk tidak selesai. Selepas anda membaca mesej di atas, tekan Enter untuk menutup tetingkap ini. Untuk mencuba lagi, tekan butang log masuk sekali lagi.',
  actionCancelLogin: 'Batalkan log masuk',
  actionUpdate: 'Kemas kini',
  updateNote:
    'Apabila anda menekannya, kemas kini rasmi {vendor} dijalankan dalam tetingkap baharu. Apabila selesai di sana, kembali ke sini.',
  guideInfoHint:
    'Masih tidak berjaya? Salin maklumat sambungan dan hantar kepada orang yang membantu anda. Maklumat ini tidak mengandungi akaun atau laluan fail.',
  actionCopyInfo: 'Salin maklumat untuk bantuan',
  copyInfoDone: 'Disalin',
  actionConnectHelp: 'Lihat setiap langkah pada skrin (halaman dalam bahasa Korea)',
  guidePathChatGptBody:
    'Log masuk dengan akaun ChatGPT anda dan gunakan pelan anda. Tiada apa-apa perlu dipasang. Pelan percuma hanya membenarkan sedikit penggunaan.',
  guideUseCodex: 'Sudah menggunakan program Codex pada PC ini? Sambung dengan Codex',
  guideUseDirect: 'Sambung terus dalam aplikasi, tanpa Codex',
  chatgptLoginNote:
    'Halaman log masuk ChatGPT akan dibuka dalam pelayar anda. Log masuk dan benarkan aplikasi ini menggunakan pelan ChatGPT anda; sambungan akan dibuat sendiri.',
  chatgptLoginUnfinishedNote:
    'Log masuk tidak selesai. Tekan sekali lagi untuk bermula semula. Untuk menyambung, anda perlu membenarkan penggunaan pelan ChatGPT anda.',
  chatgptLoginNoPlanNote:
    'Anda sudah log masuk ke ChatGPT, tetapi aplikasi ini tidak mendapat kebenaran untuk menggunakan pelan anda. Tekan sekali lagi dan benarkan penggunaan pelan di halaman kebenaran. Jika anda sudah membenarkannya, mungkin OpenAI tidak menawarkan penggunaan ini untuk akaun anda (contohnya akaun yang diurus oleh syarikat atau sekolah) atau pelan anda. Dalam hal itu, anda boleh menyambung dengan program Codex.',
  chatgptLoginDeniedNote:
    'Anda sudah log masuk dalam pelayar, tetapi OpenAI tidak menerima sambungan ini, atau jawapannya tidak dapat disemak. Pastikan tarikh dan masa PC ini betul, kemudian tekan sekali lagi untuk bermula semula.',
  chatgptLoginNetworkNote:
    'Log masuk tidak dapat diselesaikan: OpenAI tidak dapat dihubungi atau tiada pelayar dibuka. Semak sambungan internet (termasuk rangkaian syarikat, VPN atau proksi), kemudian tekan sekali lagi.',
  chatgptLoginWorkspacePolicyNote:
    'Akaun ChatGPT ini tergolong ruang kerja yang diurus oleh syarikat atau sekolah, dan OpenAI tidak membenarkan aplikasi menggunakan pelan ChatGPT ruang kerja. Pentadbir ruang kerja tiada tetapan untuk membenarkan aplikasi ini, jadi log masuk semula tidak akan membantu. Log masuk dengan akaun ChatGPT peribadi (Go, Plus, atau Pro), atau sambung melalui kad Codex.',
  chatgptLoginNotAllowedNote:
    'Anda tidak membenarkan aplikasi ini menggunakan pelan ChatGPT anda, atau pelayar kembali daripada log masuk dengan kegagalan. Tekan sekali lagi, log masuk dan benarkan di halaman kebenaran.',
  chatgptSigningInNote:
    'Log masuk dengan akaun ChatGPT anda dalam pelayar yang dibuka, kemudian benarkan aplikasi ini menggunakan pelan anda. Sambungan akan dibuat sendiri.',
  chatgptPlanNote:
    'AI dalam aplikasi ini berjalan pada pelan ChatGPT anda. Memutuskan sambungan hanya menamatkannya untuk aplikasi ini; program lain pada PC ini kekal log masuk.',
  actionContinueWithChatGpt: 'Teruskan dengan ChatGPT',
  actionManageUsage: 'Urus penggunaan',
  browserPageDoneTitle: 'Diselesaikan dalam aplikasi',
  browserPageDoneBody:
    'Tutup tab ini dan kembali ke aplikasi. Aplikasi menyelesaikan sambungan dan menunjukkan hasilnya.',
  browserPageFailedTitle: 'Sambungan tidak berjaya',
  browserPageFailedBody: 'Kembali ke aplikasi dan cuba lagi.',
  cardOff: 'Dimatikan dalam aplikasi ini',
  offNote:
    'Aplikasi ini tidak menjalankan program {provider} dan tidak menyemak statusnya. Log masuk {provider} pada PC ini dan penggunaannya dalam terminal kekal seperti biasa.',
  offElsewhereNote: 'Anda boleh menggunakannya semula di Tetapan → AI.',
  offSwitchNote:
    '"Jangan guna dalam aplikasi ini" mengekalkan log masuk {provider} pada PC ini dan hanya menghentikan aplikasi ini. Log keluar terpakai pada seluruh PC.',
  actionTurnOff: 'Jangan guna dalam aplikasi ini',
  actionTurnOn: 'Guna semula',
  connectOffTitle: '{provider} dimatikan dalam aplikasi ini',
  connectOffBody: 'Tekan "Guna semula" pada kad {provider} di Tetapan → AI, atau pilih AI lain.',
  errOffInApp:
    '{provider} dimatikan dalam aplikasi ini, jadi tiada apa yang dijalankan. Anda boleh menggunakannya semula di Tetapan → AI.',
  guideBadgeOff: 'Dimatikan',
  guidePathAntigravityTitle: 'Saya guna Google Antigravity',
  guidePathAntigravityBody:
    'Log masuk ke program Antigravity daripada Google dengan akaun Google anda untuk menggunakan pelan Google AI anda.',
  antigravityCardNote:
    'Berjalan dalam panel AI dan mod Ejen melalui protokol ACP rasmi Antigravity CLI. Menurut terma Google, pekerja dan kontraktor Google boleh melihat kandungan yang ditukar, dan kandungan itu boleh digunakan untuk menambah baik produk Google, jadi jangan hantar bahan sulit. Penggunaan untuk penambahbaikan ditetapkan dalam tetapan Antigravity. Hanya untuk umur 18 tahun ke atas. Apabila dijalankan daripada aplikasi ini, kredit AI tidak digunakan selepas had pelan dicapai.',
  copilotCardNote:
    'Sambungan ini masih dalam percubaan. “Automatik” tidak memilihnya, jadi pilih sendiri untuk menggunakannya. Ia hanya berfungsi dalam panel AI. Setiap permintaan menggunakan kredit AI pelan Copilot anda, dan pelan percuma boleh cepat mencapai hadnya. Bagi pelan individu, kandungan yang anda hantar dan terima mungkin digunakan untuk melatih model melainkan anda mematikannya dalam tetapan GitHub, jadi jangan hantar bahan sulit. Jika anda telah log masuk ke GitHub CLI, log masuk itu digunakan. Dokumen Google Drive tidak dihantar melalui sambungan ini.',
  errChatOnly:
    'Sambungan {provider} hanya berfungsi dalam sembang AI. Untuk tugas ini, pilih AI lain di Tetapan → AI.',
  freeSolarDesc:
    'Sehingga 100 perbualan percuma sehari, tanpa log masuk dan tanpa kunci API. Tugasan panjang boleh dikira sebagai beberapa perbualan. Ia hanya digunakan semasa dihidupkan, dan tiada AI lain bertukar kepadanya dengan sendiri.',
  freeSolarTurnOn: 'Hidupkan',
  freeSolarTurnOff: 'Matikan',
  freeSolarOn: 'Hidup',
  freeSolarOff: 'Mati',
  freeSolarStarting: 'Memulakan…',
  freeSolarQuota:
    'Baki perbualan percuma hari ini: {remaining}/{limit} (ditetapkan semula tengah malam waktu Korea)',
  freeSolarPrivacy:
    'Semasa dihidupkan, perbualan anda dan token penggunaan percuma pemasangan ini dihantar ke perkhidmatan Solar Free. Perkhidmatan menentukan negara dan rangkaian daripada alamat sambungan. Tanpa persetujuan pilihan, perbualan anda tidak disimpan.',
  errSolarDaily:
    'Perbualan percuma hari ini sudah habis. Ditetapkan semula tengah malam waktu Korea.',
  errSolarDailyReset:
    'Perbualan percuma hari ini sudah habis. Anda boleh menggunakannya semula mulai {time}.',
  errSolarNetworkDaily:
    'Penggunaan percuma rangkaian ini untuk hari ini sudah habis. Gunakan rangkaian lain atau cuba lagi selepas tengah malam waktu Korea.',
  errSolarMonth:
    'Kuota Solar Free bulan ini sudah habis. Anda boleh menggunakannya semula bulan depan.',
  errSolarShared:
    'Penggunaan percuma dihadkan pada rangkaian ini kerana hari ini ia digunakan dari beberapa rangkaian. Ia masih boleh digunakan pada rangkaian yang telah anda gunakan hari ini.',
  errSolarTooNew: 'Penggunaan percuma dihadkan buat seketika. Cuba lagi dalam beberapa jam.',
  errSolarRevoked:
    'Kebenaran penggunaan percuma telah ditarik balik. Hidupkan semula Solar Free di Tetapan → AI.',
  errSolarRegion:
    'Solar Free tidak boleh dimulakan dari luar Korea buat masa ini. Cuba lagi nanti.',
  errSolarNetwork: 'Solar Free tidak boleh digunakan pada rangkaian ini (awan atau pengehosan).',
  errSolarInstallLimit:
    'Terlalu banyak pemasangan pada rangkaian ini memulakan penggunaan percuma. Cuba lagi esok.',
  errSolarPaused: 'Solar Free dijeda. Ia akan disemak semula apabila aplikasi dibuka seterusnya.',
  errSolarInstallsPaused: 'Solar Free tidak boleh dimulakan buat masa ini. Cuba lagi nanti.',
  errSolarTooLarge: 'Kandungan terlalu panjang. Pendekkan perbualan dan cuba lagi.',
  errSolarRejected:
    'Permintaan tidak dapat diproses. Pendekkan kandungan atau buang imej dan cuba lagi.',
  errSolarFailed: 'Permintaan tidak dapat diproses.',
  errSolarUnavailable: 'Ralat sementara berlaku. Cuba lagi sebentar lagi.',
  errSolarUnreachable: 'Solar Free tidak dapat dihubungi. Semak sambungan internet anda.',
  errSolarOffTopic:
    'Solar Free hanya untuk kerja dokumen dalam aplikasi ini. Jika permintaan anda tentang dokumen, tambah “dalam dokumen ini” dan hantar semula.',
  connectFreeSolarTitle: 'Solar Free dimatikan',
  connectFreeSolarBody:
    'Hidupkan Solar Free di Tetapan → AI untuk terus menggunakannya tanpa log masuk. Anda juga boleh memilih AI lain.',
  freeSolarQuotaLine: 'Baki {remaining} daripada {limit} perbualan percuma hari ini',
  freeSolarQuotaTip: 'Baki {remaining} perbualan percuma hari ini',
  freeSolarStatusOn: 'Disambungkan',
  freeSolarStatusInUse: 'Disambungkan · digunakan',
  freeSolarStatusOff: 'Tidak disambungkan',
  freeSolarBadgeFree: 'Percuma',
  freeSolarBadgeKey: 'Kunci sendiri',
  freeSolarKeyOpen: 'Guna kunci Upstage saya sendiri',
  freeSolarKeyTitle: 'Kunci API Upstage',
  freeSolarKeyMake: 'Buat kunci',
  freeSolarKeyConnect: 'Sambung',
  freeSolarKeyCost: 'Dengan kunci Upstage anda sendiri, akaun Upstage anda dicaj.',
  freeSolarKeyInUse: 'Kunci Upstage anda · tiada had harian, dicaj ke akaun Upstage anda',
  freeSolarKeyDisconnect: 'Putuskan kunci',
  freeSolarKeyInvalid:
    'Kunci ini tidak boleh digunakan. Semak sama ada anda menyalin keseluruhan kunci.',
  freeSolarKeyNetwork: 'Kunci tidak dapat disemak. Semak sambungan internet dan tekan sekali lagi.',
  freeSolarOtherAi: 'Tetapan AI lain',
  freeSolarExhausted:
    '{limit} perbualan Solar Free hari ini sudah habis. Anda boleh menggunakannya secara percuma semula mulai {time}.',
  freeSolarStartTitle: 'Mula dengan Solar Free',
  freeSolarStartBody:
    'Tanpa kunci dan tanpa daftar, percuma sehingga 100 perbualan sehari. Tugasan panjang boleh dikira sebagai beberapa perbualan. Apa yang anda hantar kepada AI dihantar ke Upstage; tanpa persetujuan pilihan, perbualan anda tidak disimpan.',
  guideOtherFreeTitle: 'Sambung AI percuma lain',
  guideOtherFreeBody: 'Sambung OpenRouter atau Google Gemini.',
  freeSolarSectionTitle: 'Guna secara percuma',
  freeSolarSectionBody:
    'Tanpa langganan pun anda boleh menyambung AI percuma dan terus menggunakannya. Ada had harian.',
  freeSolarProvidedBy: 'AI percuma yang disediakan oleh Upstage',
  freeSolarOfferTitle: 'Hantar sekarang dengan Solar Free?',
  freeSolarOfferBody:
    'Percuma sehingga 100 perbualan sehari tanpa log masuk. Tugasan panjang boleh dikira sebagai beberapa perbualan. Apa yang anda hantar pergi ke Upstage; tanpa persetujuan pilihan, perbualan anda tidak disimpan.',
  freeSolarOfferSend: 'Hantar dengan Solar Free',
  freeSolarOfferOther: 'Sambungkan AI lain',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: 'Dikumpul oleh: Upstage',
  freeSolarNoticeLead:
    'Untuk menyediakan Solar Free, maklumat berikut dikumpul secara automatik, sama ada anda bersetuju atau tidak.',
  freeSolarNoticeItems:
    'Item: maklumat sambungan (IP), token pemasangan aplikasi, rekod penggunaan perkhidmatan\nTujuan: pengesahan Solar Free, pengurusan had penggunaan, pencegahan penyalahgunaan\nTempoh simpanan: 1 tahun',
  freeSolarPrivacyPolicy: 'Dasar Privasi',
  freeSolarDataLead:
    'Perbualan anda hanya disimpan jika anda bersetuju dengan kedua-dua item di bawah. Jika tidak, perbualan anda hanya digunakan untuk menghasilkan jawapan dan tidak disimpan.',
  freeSolarDataAll: 'Setuju dengan semua item pilihan',
  freeSolarDataUse: '[Pilihan] 1. Persetujuan penggunaan kandungan perbualan',
  freeSolarDataUseDetail:
    'Perbualan anda (permintaan dan jawapan) disimpan dan digunakan untuk diagnosis perkhidmatan, penilaian model dan latihan model.\nTempoh simpanan: 1 tahun\nModel yang telah dilatih dengannya tidak dipadam.\nAnda boleh menolak untuk memberi persetujuan; menolak tidak mengehadkan penggunaan Solar Free.',
  freeSolarDataUseTerms: 'Terma Perkhidmatan, Perkara 22',
  freeSolarDataPersonal: '[Pilihan] 2. Persetujuan pengumpulan dan penggunaan maklumat peribadi',
  freeSolarDataPersonalDetail:
    'Item: maklumat peribadi dalam perbualan anda\nTujuan: diagnosis perkhidmatan, penilaian model, latihan model\nMaklumat peribadi seperti nombor telefon dan alamat e-mel disembunyikan sebelum disimpan.\nTempoh simpanan: 1 tahun\nAnda boleh menolak untuk memberi persetujuan; menolak tidak mengehadkan penggunaan Solar Free.',
  freeSolarDataDetails: 'Butiran',
  freeSolarDataWithdraw:
    'Anda boleh mematikannya dalam Tetapan pada bila-bila masa. Selepas dimatikan, tiada lagi yang disimpan, dan data asal yang tersimpan dipadam selepas 5 hari.',
  freeSolarDataNoDrive:
    'Selagi persetujuan dihidupkan, fail Google Drive tidak dihantar ke Solar Free.',
  freeSolarDataAgreedOn: 'Dipersetujui pada {date}',
  freeSolarDataWithdrawn:
    'Mulai sekarang tiada apa-apa disimpan. Data asal yang tersimpan akan dipadam dalam 5 hari.',
  freeSolarMinAge:
    'Solar Free hanya untuk mereka yang berumur 14 tahun ke atas. Di bawah 14 tahun memerlukan persetujuan penjaga yang sah.',
  freeSolarTermsName: 'Terma Perkhidmatan Upstage',
  freeSolarTermsPress: 'Dengan menekan [{button}], anda bersetuju dengan {terms}.',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
