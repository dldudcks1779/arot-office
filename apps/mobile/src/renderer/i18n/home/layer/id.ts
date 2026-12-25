import type { zh } from './zh'

export const id = {
  homeRunSaveAsReceived: 'Ini adalah berkas yang diterima. Menyimpannya akan membuat berkas baru.',
  homeRunEditorOffTitle: 'Editor {name} sedang nonaktif',
  homeRunEditorOffBody:
    'Aktifkan untuk membuka file ini. Anda bisa menonaktifkannya lagi di Pengaturan.',
  homeRunEditorOffConfirm: 'Aktifkan dan buka',
  homeRunReceiveTitle: 'File yang diterima',
  homeRunReceiveCount: '{count} file',
  homeRunReceiveClose: 'Tutup file yang diterima',
  homeRunReceiveOpen: 'Buka',
  homeRunReceivePdfOff: 'Alat PDF sedang nonaktif',
  homeRunReceivePdfOn: 'Aktifkan dan lanjutkan',
  homeRunNext: 'Lanjut',
  homeRunSkip: 'Lewati',
  homeHelpAccessTitle: 'Izin dan akses',
  homeAccessFiles: 'File',
  homeAccessFilesBody:
    'Aplikasi hanya membuka file yang Anda pilih, bagikan ke aplikasi, atau akses dari folder tertaut.',
  homeAccessFolders: 'Folder',
  homeAccessFoldersBody: 'Tab Folder hanya menampilkan folder yang Anda tautkan.',
  homeAccessCamera: 'Kamera',
  homeAccessCameraAndroid:
    'Saat memindai dengan [Dokumen], pemindai Google memakai kamera di layarnya sendiri. Saat pertama kali menggunakan [Buku], GenOffice meminta izin kamera. Foto yang diambil tidak pernah keluar dari perangkat Anda.',
  homeAccessCameraIos:
    'Kamera digunakan saat Anda memindai dokumen. iOS mungkin meminta izin kamera saat Anda memindai untuk pertama kalinya. Foto yang diambil tidak pernah keluar dari perangkat Anda.',
  homeAccessCameraBody: 'Kamera digunakan saat Anda memindai dokumen.',
  homeAccessInternetBody:
    'Aplikasi terhubung ke internet saat Anda menggunakan AI atau membuka HTML dengan konten daring. Aplikasi juga menanyakan versi baru ke toko aplikasi; Anda dapat mematikannya di Pengaturan.',
  homeAccessInternetAndroid:
    'Di Android, Google dapat mengunduh komponen pemindaian dan pengenalan teks serta menerima data penggunaan dan diagnostik. Isi pindai tetap ada di perangkat Anda.',
  homeAccessInternet: 'Internet',
  homeRunGuideLabel: 'Panduan awal',
  homeRunStart: 'Mulai',
  homeRunTipEditButton: 'Untuk mengubah, ketuk [Edit]',
  homeRunTipFlowView: 'Untuk membaca sesuai lebar layar, ketuk [{view}]',
  homeRunTipFirstEdit:
    'Salinan pemulihan dibuat otomatis. File asli disimpan saat Anda mengetuk [Selesai]',
  homeRunTipFirstKeyboard: 'Ubah format teks dengan [Aa]',
  homeRunIntroTitle: 'GenOffice',
  homeRunIntroBody:
    'Buka dan edit dokumen HWP, Word, Excel, PowerPoint, PDF, Markdown, dan lainnya dalam satu aplikasi.',
  homeRunDocsTitle: 'Dokumen yang bisa dibuka',
  homeRunDocsOfficeTitle: 'HWP, Word, Excel, PowerPoint',
  homeRunDocsOfficeBody: 'Baca dan edit langsung di ponsel.',
  homeRunDocsPdfTitle: 'PDF: lihat, edit, pindai',
  homeRunDocsPdfBody: 'Tambahkan catatan dan tanda tangan, atau pindai kertas menjadi PDF.',
  homeRunDocsMoreTitle: 'Markdown, peta pikiran, dan lainnya',
  homeRunDocsMoreBody: 'Teks, HTML, dan e-book (EPUB) juga bisa dibuka.',
  homeRunEditTitle: 'Edit dan simpan',
  homeRunEditTextTitle: 'Teks dan format',
  homeRunEditTextBody: 'Ketuk [Edit] untuk mengubah, dan [Aa] untuk mengubah format teks.',
  homeRunEditTableTitle: 'Tabel',
  homeRunEditTableBody: 'Sisipkan atau hapus baris dan kolom, gabungkan atau pisahkan sel.',
  homeRunEditSaveTitle: 'Menyimpan',
  homeRunEditSaveBody:
    'Ketuk [Selesai] untuk menyimpan ke file asli. Selama Anda mengedit, salinan pemulihan disimpan terpisah.',
  homeRunFreeTitle: 'Gratis',
  homeRunFreeAccount: 'Tanpa akun',
  homeRunFreeAds: 'Tanpa iklan',
  homeRunFreePayment: 'Tanpa pembayaran',
  homeRunFreeBody:
    'Tidak ada yang perlu dibeli di aplikasi. AI mati sejak awal; jika Anda menyalakannya, AI berjalan dengan langganan atau kunci Anda sendiri.',
  homeRunProgress: '{current} / {total}',
  homeAccessDevice: 'Semua dokumen di perangkat',
  homeAccessDeviceBody:
    'Jika Anda mengizinkan, aplikasi menemukan dokumen di ponsel dan menampilkannya di tab Folder pada "{section}". File hanya dibaca saat Anda membukanya, dan daftarnya tetap di ponsel.',
  homeAccessDeviceNote:
    '[Izinkan] membuka halaman pengaturan Android. Aplikasi tetap bisa dipakai tanpa izin ini.',
  homeAccessDeviceAllow: 'Izinkan',
  homeAccessDeviceGranted: 'Diizinkan',
  homeAccessFilesBodyDevice:
    'Aplikasi membuka file yang Anda pilih, bagikan, atau simpan di folder tertaut. Dengan akses ke semua dokumen, aplikasi juga menemukan dokumen di ponsel.',
  homeAccessFoldersBodyDevice:
    'Tab Folder menampilkan folder yang Anda tautkan dan, jika diizinkan, "{section}".',
  homeRunPermTitle: 'Izinkan aplikasi menemukan dokumen Anda',
  homeRunPermSub: 'Aplikasi tetap bisa dipakai tanpa izin ini.',
  homeRunPermOptional: 'Opsional',
  homeRunPermDeviceBody:
    'Mengumpulkan HWP, Word, Excel, dan PDF di ponsel ke "{section}" di tab Folder. Tidak ada yang keluar dari ponsel.',
  homeRunPermFolderBody: 'Simpan folder yang sering dipakai di tab Folder.',
  homeRunPermMore:
    'Untuk melihat kapan kamera dan internet dipakai, buka {settings} > {help} > [{access}].',
} as const satisfies Record<keyof typeof zh, string>
