import type { zh } from './zh'

export const id = {
  aiAssistant: 'Asisten AI',
  cardChecking: 'Memeriksa…',
  cardNotInstalled: 'Belum terpasang',
  cardSignedOut: 'Belum masuk',
  cardSigningIn: 'Sedang masuk…',
  cardReady: 'Terhubung',
  cardReadyPlan: 'Terhubung · {plan}',
  cardMetered: 'Sudah masuk, tetapi bukan dengan langganan',
  cardMeteredAccepted: 'Sedang dipakai · ditagih sesuai pemakaian',
  cardError: 'Koneksi tidak dapat diperiksa',
  cardErrNeedsUpdate: 'Program {provider} di PC ini terlalu lama. Perbarui, lalu periksa lagi.',
  cardErrNeedsUpdateVersion:
    'Program {provider} di PC ini ({version}) terlalu lama; diperlukan versi {minimum} atau yang lebih baru. Jalankan {command} di terminal, lalu periksa lagi.',
  cardErrNeedsUpdatePath: 'File yang dijalankan aplikasi ini:',
  cardErrNeedsUpdateWindows:
    'Memperbarui {provider} di dalam WSL (Ubuntu) atau di folder lain tidak mengubah file ini. Jalankan {command} di Windows PowerShell.',
  claudeDesktopNote:
    'Aplikasi desktop Claude bukan Claude Code yang dijalankan aplikasi ini. Claude Code adalah program terpisah yang dipakai di terminal, jadi memasang atau memperbarui aplikasi desktop tidak mengubahnya.',
  cardErrTimeout: 'Program {provider} tidak menjawab tepat waktu. Periksa lagi sebentar lagi.',
  cardErrFailed: 'Terjadi masalah saat memeriksa {provider}. Periksa lagi.',
  actionInstall: 'Pasang',
  actionLogin: 'Masuk',
  actionLoginWindow: 'Browser tidak terbuka?',
  actionLoginWithCode: 'Browser menampilkan kode?',
  actionLoginBrowser: 'Masuk lewat browser',
  actionRecheck: 'Periksa lagi',
  actionAcceptMetered: 'Tetap gunakan',
  actionInstallHelp: 'Panduan pemasangan resmi',
  actionOpenSettings: 'Buka pengaturan',
  actionDismiss: 'Tutup',
  actionSwitchAccount: 'Masuk dengan akun lain',
  actionLogout: 'Keluar',
  installNote: 'Perintah pemasangan resmi dari {vendor} dijalankan di jendela terminal baru.',
  loginNote: 'Halaman masuk yang terbuka adalah milik {vendor}.',
  signingInBrowserNote:
    'Masuk ke akun {vendor} Anda di browser yang terbuka, lalu izinkan akses. Koneksi akan tersambung sendiri setelah selesai.',
  signingInWindowNote:
    'Ikuti panduan di bagian atas jendela masuk yang baru terbuka. Masuk di halaman {vendor} yang terbuka di browser Anda: jendela itu lalu tertutup sendiri dan koneksi tersambung. Halaman masuk yang sudah terbuka sebelumnya tidak berlaku lagi; tutup saja.',
  meteredWarning: 'Ini bukan langganan: Anda ditagih sesuai pemakaian.',
  meteredMeaning:
    'Login ini memakai kunci API atau akun bayar sesuai pemakaian, atau jenisnya tidak dapat dipastikan. Dengan "Tetap gunakan", AI berjalan melalui koneksi ini dan setiap permintaan ditagihkan ke akun tersebut.',
  connectTitle: 'Hubungkan AI untuk memulai',
  connectBody:
    'AI berjalan dengan langganan Claude, ChatGPT, atau Google Antigravity yang sudah Anda miliki. Tidak perlu kunci API.',
  connectProviderTitle: 'Koneksi {provider} belum bisa dipakai saat ini',
  connectRequestHeld:
    'Permintaan Anda akan dikirim setelah koneksi berfungsi. Jika Anda mengubah teksnya, permintaan tidak akan dikirim otomatis.',
  connectKeyBody:
    'Penyiapan {provider} belum selesai. Selesaikan di Pengaturan, atau pilih AI lain.',
  errNotConnected:
    'Belum ada AI yang terhubung. Hubungkan langganan Claude, ChatGPT, Codex, atau Antigravity, atau AI gratis terlebih dahulu.',
  errNotInstalled: 'Program {provider} tidak ditemukan di PC ini.',
  errSignedOut: 'Sesi masuk {provider} sudah berakhir. Masuk lagi untuk melanjutkan.',
  errRateLimit: 'Batas langganan {provider} sudah habis.',
  errRateLimitReset: 'Batas langganan {provider} sudah habis. Batas diatur ulang pada {time}.',
  errChatGptAppLimit:
    'Aplikasi ini sudah menghabiskan penggunaan ChatGPT yang bisa dipakainya. Batas itu bisa batas seluruh paket Anda atau batas yang ditetapkan untuk aplikasi ini. Periksa di ChatGPT pada Pengaturan → Penggunaan.',
  errUnsafeTools:
    'Program {provider} dimulai dengan alat bawaannya masih aktif, sehingga proses dihentikan demi keamanan.',
  errMeteredNotAccepted:
    'Koneksi {provider} ditagih sesuai pemakaian dan belum Anda izinkan. Pilih "Tetap gunakan" di pengaturan koneksi untuk memakainya.',
  errNeedsUpdate: 'Program {provider} terlalu lama untuk fitur ini. Perbarui lalu coba lagi.',
  errHeadlessLimit: 'Batas per jam untuk permintaan otomatis sudah tercapai.',
  errHeadlessLimitReset:
    'Batas per jam untuk permintaan otomatis sudah tercapai. Permintaan bisa dilakukan lagi pada {time}.',
  connectFreeHint:
    'Tidak punya langganan? Anda bisa menghubungkan AI gratis di Pengaturan dalam sekitar satu menit.',
  actionConnectFree: 'Hubungkan dengan kunci API',
  errFreeLimit:
    'Jatah gratis hari ini sudah habis. Coba lagi besok, atau pilih AI lain di Pengaturan.',
  errFreeLimitReset: 'Jatah gratis hari ini sudah habis. Anda bisa memakainya lagi pada {time}.',
  errFreeTierModel:
    'Model ini tidak punya tingkat gratis, jadi kunci gratis tidak bisa memakainya. Pilih model yang termasuk tingkat gratis (misalnya model Flash), atau aktifkan penagihan di konsol penyedia.',
  continueWith: 'Lanjutkan dengan {provider}',
  continueMeteredNote:
    'Koneksi {provider} bukan langganan: melanjutkan akan ditagih sesuai pemakaian.',
  usageLine: '{percent}% terpakai · diatur ulang pada {time}',
  usageWindowFiveHour: 'Batas 5 jam',
  usageWindowSevenDay: 'Batas 7 hari',
  noticeTitle: 'Sebelum memakai AI dengan langganan Anda',
  noticeSend:
    'Isi dokumen dan percakapan Anda dikirim ke Anthropic, OpenAI, atau Google dengan akun Anda sendiri. Setiap permintaan juga membawa nama, judul, dan deskripsi setiap skill yang disetel ke "AI yang menentukan"; skill yang dipakai dan file skill yang dibaca AI juga ikut dikirim.',
  noticeTraining:
    'Apakah isi itu dipakai untuk melatih AI ditentukan oleh pengaturan akun Anda sendiri di perusahaan tersebut.',
  noticeCodexHistory:
    'Aplikasi ini mematikan penyimpanan riwayat percakapan Codex, tetapi Codex masih dapat menyimpan log diagnostiknya sendiri di PC ini.',
  noticePdfWholeDocument:
    'Di editor PDF, pembacaan halaman dengan AI dan terjemahan dokumen dapat mengirim gambar halaman dan seluruh teks dokumen.',
  noticeAck: 'Mengerti',
  codexNotice:
    'Memakai langganan Codex di dalam aplikasi bukan cara yang direkomendasikan secara resmi oleh OpenAI.',
  truncatedNotice: 'Masukan terlalu panjang, sehingga sebagian dipotong sebelum dikirim.',
  pickerAuto: 'Otomatis',
  pickerAutoUsing: 'Otomatis · {provider}',
  pickerAutoUsingModel: 'Otomatis · {provider} · {model}',
  pickerDefaultModel: 'Model bawaan',
  pickerDefaultModelNamed: 'Model bawaan · {model}',
  pickerSubscription: 'Langganan',
  pickerPaid: 'Berbayar',
  pickerPaidTitle: 'Ditagih sesuai pemakaian, tidak termasuk dalam langganan',
  pickerNotConnected: 'Hubungkan AI',
  guideQuestion: 'AI apa yang sudah Anda gunakan?',
  guidePathClaudeTitle: 'Saya punya langganan Claude berbayar',
  guidePathClaudeBody: 'Perlu paket Pro atau Max. Akun Claude gratis tidak bisa terhubung.',
  guidePathCodexTitle: 'Saya memakai ChatGPT',
  guidePathCodexBody:
    'Masuk ke program Codex dari OpenAI dengan akun ChatGPT Anda. Paket gratis hanya memberi sedikit pemakaian.',
  guidePathFreeTitle: 'Belum pakai yang mana pun',
  guidePathFreeBody:
    'Hubungkan AI gratis dalam sekitar satu menit. Selama Anda memakainya secara gratis, konten yang Anda kirim dapat digunakan untuk meningkatkan AI perusahaan tersebut.',
  guideBack: 'Pilih cara lain',
  guideBadgeReady: 'Terhubung',
  guideBadgeInstalled: 'Terpasang',
  guideBadgeCheck: 'Perlu dicek',
  guideStepsLabel: 'Langkah koneksi',
  stepInstall: 'Pasang program',
  stepLogin: 'Masuk',
  stepReady: 'Terhubung',
  installReturnNote:
    'Selama mengunduh, jendela itu mungkin tidak menampilkan apa pun selama beberapa menit. Biarkan tetap terbuka. Setelah pemasangan selesai, kembali ke sini. Aplikasi akan memeriksa lagi dengan sendirinya.',
  loginHowNote:
    'Browser akan terbuka saat Anda menekannya. Masuk dengan akun {vendor} Anda dan tekan Izinkan; koneksi akan selesai dengan sendirinya.',
  signingInStalledNote:
    'Jika halaman masuk tidak terbuka di browser Anda, buka jendela masuk dengan tombol di bawah. Jika Anda masih sedang masuk di browser, selesaikan saja di sana: tombol ini menghentikan proses masuk itu dan memulai lagi dari awal.',
  actionLoginWindowOpen: 'Buka jendela masuk',
  loginUnfinishedNote:
    'Proses masuk belum selesai. Jika browser menampilkan kode, kode itu harus ditempel di jendela masuk: buka jendelanya dan masuk lagi di sana. Kode yang muncul sebelumnya sudah tidak berlaku.',
  loginWindowTitle: 'Masuk ke {provider}',
  loginWindowIntro:
    'Ini jendela masuk program {provider}. Teks berbahasa Inggris di bawah berasal dari program {provider}.',
  loginWindowStepBrowser:
    'Saat halaman masuk {vendor} terbuka di browser Anda, masuk lalu izinkan akses. Setelah itu jendela ini tertutup sendiri.',
  loginWindowStepAddress:
    'Jika browser tidak terbuka, seret mouse pada alamat di bawah yang diawali https:// untuk memilihnya, lalu klik kanan untuk menyalinnya. Tempelkan alamat itu ke bilah alamat browser untuk membuka halaman masuk.',
  loginWindowStepCode:
    'Jika browser menampilkan kode setelah Anda masuk, salin seluruh kodenya (gunakan tombol salin jika ada). Klik kanan sekali di dalam jendela ini untuk menempelkannya, lalu tekan Enter. Kode yang ditempel memang tidak terlihat; itu normal.',
  loginWindowStepInvalid:
    'Jika muncul "Invalid code", berarti kode tidak tersalin seluruhnya. Biarkan jendela ini tetap terbuka, salin kodenya lagi, lalu tempelkan.',
  loginWindowClosing:
    'Proses masuk belum selesai. Setelah membaca pesan di atas, tekan Enter untuk menutup jendela ini. Untuk mencoba lagi, tekan lagi tombol masuk.',
  actionCancelLogin: 'Batalkan masuk',
  actionUpdate: 'Perbarui',
  updateNote:
    'Saat Anda menekannya, pembaruan resmi dari {vendor} berjalan di jendela baru. Setelah selesai di sana, kembali ke sini.',
  guideInfoHint:
    'Masih belum berhasil? Salin info koneksi dan kirim ke orang yang membantu Anda. Info ini tidak berisi akun maupun jalur file.',
  actionCopyInfo: 'Salin info untuk bantuan',
  copyInfoDone: 'Disalin',
  actionConnectHelp: 'Lihat setiap langkah di layar (halaman berbahasa Korea)',
  guidePathChatGptBody:
    'Masuk dengan akun ChatGPT Anda dan gunakan paket Anda. Tidak perlu memasang apa pun. Paket gratis hanya memberi sedikit pemakaian.',
  guideUseCodex: 'Sudah memakai program Codex di PC ini? Hubungkan dengan Codex',
  guideUseDirect: 'Hubungkan langsung di aplikasi, tanpa Codex',
  chatgptLoginNote:
    'Halaman masuk ChatGPT akan terbuka di browser Anda. Masuk lalu izinkan aplikasi ini memakai paket ChatGPT Anda; koneksi akan tersambung sendiri.',
  chatgptLoginUnfinishedNote:
    'Proses masuk belum selesai. Tekan lagi untuk memulai dari awal. Koneksi memerlukan izin Anda untuk memakai paket ChatGPT.',
  chatgptLoginNoPlanNote:
    'Anda sudah masuk ke ChatGPT, tetapi aplikasi ini tidak mendapat izin memakai paket Anda. Tekan lagi dan izinkan pemakaian paket di halaman persetujuan. Jika sudah Anda izinkan, mungkin OpenAI tidak menyediakan pemakaian ini untuk akun Anda (misalnya akun yang dikelola perusahaan atau sekolah) atau paket Anda. Dalam hal itu, Anda bisa terhubung dengan program Codex.',
  chatgptLoginDeniedNote:
    'Anda sudah masuk di browser, tetapi OpenAI tidak menerima koneksi ini, atau jawabannya tidak dapat diperiksa. Pastikan tanggal dan jam PC ini benar, lalu tekan lagi untuk memulai dari awal.',
  chatgptLoginNetworkNote:
    'Proses masuk tidak dapat diselesaikan: OpenAI tidak dapat dihubungi, atau browser tidak terbuka. Periksa koneksi internet (termasuk jaringan kantor, VPN, atau proxy), lalu tekan lagi.',
  chatgptLoginWorkspacePolicyNote:
    'Akun ChatGPT ini termasuk ruang kerja yang dikelola perusahaan atau sekolah, dan OpenAI tidak mengizinkan aplikasi memakai paket ChatGPT ruang kerja. Admin ruang kerja tidak punya pengaturan untuk mengizinkan aplikasi ini, jadi masuk lagi tidak akan membantu. Masuk dengan akun ChatGPT pribadi (Go, Plus, atau Pro), atau sambungkan lewat kartu Codex.',
  chatgptLoginNotAllowedNote:
    'Anda tidak mengizinkan aplikasi ini memakai paket ChatGPT Anda, atau browser kembali dari proses masuk dengan kegagalan. Tekan lagi, masuk, lalu izinkan di halaman persetujuan.',
  chatgptSigningInNote:
    'Masuk dengan akun ChatGPT Anda di browser yang terbuka, lalu izinkan aplikasi ini memakai paket Anda. Koneksi akan tersambung sendiri.',
  chatgptPlanNote:
    'AI di aplikasi ini berjalan dengan paket ChatGPT Anda. Memutus koneksi hanya berlaku untuk aplikasi ini; program lain di PC ini tetap dalam keadaan masuk.',
  actionContinueWithChatGpt: 'Lanjutkan dengan ChatGPT',
  actionManageUsage: 'Kelola pemakaian',
  browserPageDoneTitle: 'Diselesaikan di aplikasi',
  browserPageDoneBody:
    'Tutup tab ini dan kembali ke aplikasi. Aplikasi menyelesaikan koneksi dan menunjukkan hasilnya.',
  browserPageFailedTitle: 'Koneksi tidak berhasil',
  browserPageFailedBody: 'Kembali ke aplikasi dan coba lagi.',
  cardOff: 'Dimatikan di aplikasi ini',
  offNote:
    'Aplikasi ini tidak menjalankan program {provider} dan tidak memeriksa statusnya. Login {provider} di PC ini dan pemakaiannya di terminal tetap seperti semula.',
  offElsewhereNote: 'Anda bisa memakainya lagi di Pengaturan → AI.',
  offSwitchNote:
    '"Jangan pakai di aplikasi ini" membiarkan login {provider} di PC ini dan hanya menghentikan aplikasi ini. Keluar berlaku untuk seluruh PC.',
  actionTurnOff: 'Jangan pakai di aplikasi ini',
  actionTurnOn: 'Pakai lagi',
  connectOffTitle: '{provider} dimatikan di aplikasi ini',
  connectOffBody:
    'Tekan "Pakai lagi" pada kartu {provider} di Pengaturan → AI, atau pilih AI lain.',
  errOffInApp:
    '{provider} dimatikan di aplikasi ini, jadi tidak ada yang dijalankan. Anda bisa memakainya lagi di Pengaturan → AI.',
  guideBadgeOff: 'Dimatikan',
  guidePathAntigravityTitle: 'Saya memakai Google Antigravity',
  guidePathAntigravityBody:
    'Masuk ke program Antigravity dari Google dengan akun Google Anda untuk memakai paket Google AI Anda.',
  antigravityCardNote:
    'Berjalan di panel AI dan mode Agen melalui protokol ACP resmi Antigravity CLI. Menurut ketentuan Google, karyawan dan kontraktor Google dapat melihat isi yang dipertukarkan, dan isinya dapat dipakai untuk meningkatkan produk Google, jadi jangan kirim materi rahasia. Pemakaian untuk peningkatan diatur di pengaturan Antigravity. Hanya untuk usia 18 tahun ke atas. Saat dijalankan dari aplikasi ini, kredit AI tidak dipakai setelah batas paket tercapai.',
  copilotCardNote:
    'Koneksi ini masih uji coba. “Otomatis” tidak memilihnya, jadi pilih sendiri untuk menggunakannya. Hanya berfungsi di panel AI. Setiap permintaan memakai kredit AI paket Copilot Anda, dan paket gratis bisa cepat mencapai batasnya. Pada paket perorangan, isi yang Anda kirim dan terima dapat dipakai untuk melatih model kecuali Anda menonaktifkannya di pengaturan GitHub, jadi jangan kirim materi rahasia. Jika Anda sudah masuk ke GitHub CLI, login itu yang dipakai. Dokumen Google Drive tidak dikirim melalui koneksi ini.',
  errChatOnly:
    'Koneksi {provider} hanya berfungsi di obrolan AI. Untuk tugas ini, pilih AI lain di Pengaturan → AI.',
  freeSolarDesc:
    'Hingga 100 percakapan gratis per hari, tanpa masuk dan tanpa kunci API. Tugas panjang bisa dihitung sebagai beberapa percakapan. Hanya dipakai saat dinyalakan, dan tidak ada AI lain yang beralih ke sini dengan sendirinya.',
  freeSolarTurnOn: 'Nyalakan',
  freeSolarTurnOff: 'Matikan',
  freeSolarOn: 'Menyala',
  freeSolarOff: 'Mati',
  freeSolarStarting: 'Memulai…',
  freeSolarQuota:
    'Sisa percakapan gratis hari ini: {remaining}/{limit} (diatur ulang tengah malam waktu Korea)',
  freeSolarPrivacy:
    'Saat menyala, percakapan Anda dan token penggunaan gratis instalasi ini dikirim ke layanan Solar Free. Layanan menentukan negara dan jaringan dari alamat koneksi. Tanpa persetujuan opsional, percakapan Anda tidak disimpan.',
  errSolarDaily: 'Percakapan gratis hari ini sudah habis. Diatur ulang tengah malam waktu Korea.',
  errSolarDailyReset:
    'Percakapan gratis hari ini sudah habis. Anda bisa memakainya lagi mulai {time}.',
  errSolarNetworkDaily:
    'Penggunaan gratis jaringan ini untuk hari ini sudah habis. Gunakan jaringan lain atau coba lagi setelah tengah malam waktu Korea.',
  errSolarMonth: 'Jatah Solar Free bulan ini sudah habis. Anda bisa memakainya lagi bulan depan.',
  errSolarShared:
    'Penggunaan gratis dibatasi di jaringan ini karena hari ini dipakai dari beberapa jaringan. Di jaringan yang sudah Anda pakai hari ini, layanan tetap bisa dipakai.',
  errSolarTooNew: 'Penggunaan gratis dibatasi untuk sementara. Coba lagi beberapa jam lagi.',
  errSolarRevoked: 'Izin penggunaan gratis dicabut. Nyalakan lagi Solar Free di Pengaturan → AI.',
  errSolarRegion: 'Solar Free tidak bisa mulai dipakai dari luar Korea saat ini. Coba lagi nanti.',
  errSolarNetwork: 'Solar Free tidak bisa dipakai di jaringan ini (cloud atau hosting).',
  errSolarInstallLimit:
    'Terlalu banyak instalasi di jaringan ini memulai penggunaan gratis. Coba lagi besok.',
  errSolarPaused: 'Solar Free sedang dijeda. Akan diperiksa lagi saat aplikasi dibuka berikutnya.',
  errSolarInstallsPaused: 'Solar Free tidak bisa dimulai saat ini. Coba lagi nanti.',
  errSolarTooLarge: 'Isinya terlalu panjang. Persingkat percakapan lalu coba lagi.',
  errSolarRejected:
    'Permintaan tidak dapat diproses. Persingkat isi atau hapus gambar lalu coba lagi.',
  errSolarFailed: 'Permintaan tidak dapat diproses.',
  errSolarUnavailable: 'Terjadi kesalahan sementara. Coba lagi sebentar lagi.',
  errSolarUnreachable: 'Solar Free tidak dapat dihubungi. Periksa koneksi internet Anda.',
  errSolarOffTopic:
    'Solar Free hanya untuk pekerjaan dokumen di aplikasi ini. Jika permintaan Anda tentang dokumen, tambahkan “di dokumen ini” lalu kirim lagi.',
  connectFreeSolarTitle: 'Solar Free sedang mati',
  connectFreeSolarBody:
    'Nyalakan Solar Free di Pengaturan → AI untuk langsung memakainya tanpa masuk. Anda juga bisa memilih AI lain.',
  freeSolarQuotaLine: 'Sisa {remaining} dari {limit} percakapan gratis hari ini',
  freeSolarQuotaTip: 'Sisa {remaining} percakapan gratis hari ini',
  freeSolarStatusOn: 'Terhubung',
  freeSolarStatusInUse: 'Terhubung · dipakai',
  freeSolarStatusOff: 'Tidak terhubung',
  freeSolarBadgeFree: 'Gratis',
  freeSolarBadgeKey: 'Kunci sendiri',
  freeSolarKeyOpen: 'Pakai kunci Upstage saya sendiri',
  freeSolarKeyTitle: 'Kunci API Upstage',
  freeSolarKeyMake: 'Buat kunci',
  freeSolarKeyConnect: 'Hubungkan',
  freeSolarKeyCost: 'Dengan kunci Upstage Anda sendiri, akun Upstage Anda yang ditagih.',
  freeSolarKeyInUse: 'Kunci Upstage Anda · tanpa batas harian, ditagihkan ke akun Upstage Anda',
  freeSolarKeyDisconnect: 'Putuskan kunci',
  freeSolarKeyInvalid: 'Kunci ini tidak bisa dipakai. Periksa apakah kunci sudah tersalin utuh.',
  freeSolarKeyNetwork: 'Kunci tidak bisa diperiksa. Periksa koneksi internet lalu tekan lagi.',
  freeSolarOtherAi: 'Pengaturan AI lain',
  freeSolarExhausted:
    '{limit} percakapan Solar Free hari ini sudah habis. Anda bisa memakainya gratis lagi mulai {time}.',
  freeSolarStartTitle: 'Mulai dengan Solar Free',
  freeSolarStartBody:
    'Tanpa kunci dan tanpa daftar, gratis hingga 100 percakapan sehari. Tugas panjang bisa dihitung sebagai beberapa percakapan. Yang Anda kirim ke AI dikirim ke Upstage; tanpa persetujuan opsional, percakapan Anda tidak disimpan.',
  guideOtherFreeTitle: 'Hubungkan AI gratis lain',
  guideOtherFreeBody: 'Hubungkan OpenRouter atau Google Gemini.',
  freeSolarSectionTitle: 'Pakai gratis',
  freeSolarSectionBody:
    'Tanpa langganan pun Anda bisa menghubungkan AI gratis dan langsung memakainya. Ada batas harian.',
  freeSolarProvidedBy: 'AI gratis yang disediakan Upstage',
  freeSolarOfferTitle: 'Kirim sekarang dengan Solar Free?',
  freeSolarOfferBody:
    'Gratis hingga 100 percakapan sehari tanpa masuk akun. Tugas panjang bisa dihitung sebagai beberapa percakapan. Yang Anda kirim diteruskan ke Upstage; tanpa persetujuan opsional, percakapan Anda tidak disimpan.',
  freeSolarOfferSend: 'Kirim dengan Solar Free',
  freeSolarOfferOther: 'Hubungkan AI lain',
  // Solar Free's start screens: the collection notice, the two optional consents and the terms line (wording version FREE_PARTNER_CONSENT_VERSION)
  freeSolarCollector: 'Dikumpulkan oleh: Upstage',
  freeSolarNoticeLead:
    'Untuk menyediakan Solar Free, informasi berikut dikumpulkan secara otomatis, terlepas dari persetujuan Anda.',
  freeSolarNoticeItems:
    'Item: informasi koneksi (IP), token instalasi aplikasi, catatan penggunaan layanan\nTujuan: autentikasi Solar Free, pengelolaan batas penggunaan, pencegahan penyalahgunaan\nMasa simpan: 1 tahun',
  freeSolarPrivacyPolicy: 'Kebijakan Privasi',
  freeSolarDataLead:
    'Percakapan Anda hanya disimpan jika Anda menyetujui kedua item di bawah. Jika tidak, percakapan Anda hanya dipakai untuk membuat jawaban dan tidak disimpan.',
  freeSolarDataAll: 'Setujui semua item opsional',
  freeSolarDataUse: '[Opsional] 1. Persetujuan penggunaan isi percakapan',
  freeSolarDataUseDetail:
    'Percakapan Anda (permintaan dan jawaban) disimpan dan dipakai untuk diagnosis layanan, evaluasi model, dan pelatihan model.\nMasa simpan: 1 tahun\nModel yang telah dilatih dengannya tidak dihapus.\nAnda boleh menolak memberikan persetujuan; menolak tidak membatasi penggunaan Solar Free.',
  freeSolarDataUseTerms: 'Ketentuan Layanan, Pasal 22',
  freeSolarDataPersonal: '[Opsional] 2. Persetujuan pengumpulan dan penggunaan data pribadi',
  freeSolarDataPersonalDetail:
    'Item: data pribadi yang ada dalam percakapan Anda\nTujuan: diagnosis layanan, evaluasi model, pelatihan model\nData pribadi seperti nomor telepon dan alamat email disamarkan sebelum disimpan.\nMasa simpan: 1 tahun\nAnda boleh menolak memberikan persetujuan; menolak tidak membatasi penggunaan Solar Free.',
  freeSolarDataDetails: 'Detail',
  freeSolarDataWithdraw:
    'Anda bisa mematikannya kapan saja di Pengaturan. Setelah dimatikan, tidak ada lagi yang disimpan, dan data asli yang tersimpan dihapus setelah 5 hari.',
  freeSolarDataNoDrive: 'Selama Anda menyetujui, file Google Drive tidak dikirim ke Solar Free.',
  freeSolarDataAgreedOn: 'Disetujui pada {date}',
  freeSolarDataWithdrawn:
    'Mulai sekarang tidak ada yang disimpan. Data asli yang tersimpan akan dihapus dalam 5 hari.',
  freeSolarMinAge:
    'Solar Free hanya untuk usia 14 tahun ke atas. Usia di bawah 14 tahun memerlukan persetujuan wali yang sah.',
  freeSolarTermsName: 'Ketentuan Layanan Upstage',
  freeSolarTermsPress: 'Dengan menekan [{button}], Anda menyetujui {terms}.',
  // every language but Korean carries the English text until then
} satisfies Record<keyof typeof zh, string>
