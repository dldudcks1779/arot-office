import type { zh } from './zh'

export const ms = {
  homeRunSaveAsReceived: 'Ini ialah fail yang diterima. Fail baharu akan dicipta apabila disimpan.',
  homeRunEditorOffTitle: 'Editor {name} dimatikan',
  homeRunEditorOffBody:
    'Hidupkannya untuk membuka fail ini. Anda boleh mematikannya semula dalam Tetapan.',
  homeRunEditorOffConfirm: 'Hidupkan dan buka',
  homeRunReceiveTitle: 'Fail diterima',
  homeRunReceiveCount: '{count} fail',
  homeRunReceiveClose: 'Tutup fail diterima',
  homeRunReceiveOpen: 'Buka',
  homeRunReceivePdfOff: 'Alat PDF dimatikan',
  homeRunReceivePdfOn: 'Hidupkan dan teruskan',
  homeRunNext: 'Seterusnya',
  homeRunSkip: 'Langkau',
  homeHelpAccessTitle: 'Kebenaran dan akses',
  homeAccessFiles: 'Fail',
  homeAccessFilesBody:
    'Apl hanya membuka fail yang anda pilih, kongsi dengan apl atau buka daripada folder terpaut.',
  homeAccessFolders: 'Folder',
  homeAccessFoldersBody: 'Tab Folder hanya memaparkan folder yang anda pautkan.',
  homeAccessCamera: 'Kamera',
  homeAccessCameraAndroid:
    'Apabila mengimbas dengan [Dokumen], pengimbas Google menggunakan kamera pada skrinnya sendiri. Apabila anda menggunakan [Buku] buat kali pertama, GenOffice meminta kebenaran kamera. Foto yang diambil tidak pernah keluar daripada peranti anda.',
  homeAccessCameraIos:
    'Kamera digunakan apabila anda mengimbas dokumen. iOS mungkin meminta kebenaran kamera pada imbasan pertama. Foto yang diambil tidak pernah keluar daripada peranti anda.',
  homeAccessCameraBody: 'Kamera digunakan apabila anda mengimbas dokumen.',
  homeAccessInternetBody:
    'Apl menyambung ke internet apabila anda menggunakan AI atau membuka HTML dengan kandungan dalam talian. Apl juga bertanya kepada gedung apl jika ada versi baharu; anda boleh mematikannya dalam Tetapan.',
  homeAccessInternetAndroid:
    'Pada Android, Google mungkin memuat turun komponen imbasan dan pengecaman teks serta menerima data penggunaan dan diagnostik. Kandungan imbasan kekal pada peranti anda.',
  homeAccessInternet: 'Internet',
  homeRunGuideLabel: 'Panduan permulaan',
  homeRunStart: 'Mula',
  homeRunTipEditButton: 'Untuk membuat perubahan, ketik [Sunting]',
  homeRunTipFlowView: 'Untuk membaca mengikut lebar skrin, ketik [{view}]',
  homeRunTipFirstEdit:
    'Salinan pemulihan dibuat secara automatik. Fail asal disimpan apabila anda mengetik [Selesai]',
  homeRunTipFirstKeyboard: 'Tukar format teks dengan [Aa]',
  homeRunIntroTitle: 'GenOffice',
  homeRunIntroBody:
    'Buka dan sunting dokumen HWP, Word, Excel, PowerPoint, PDF, Markdown dan lain-lain dalam satu aplikasi.',
  homeRunDocsTitle: 'Dokumen yang boleh dibuka',
  homeRunDocsOfficeTitle: 'HWP, Word, Excel, PowerPoint',
  homeRunDocsOfficeBody: 'Baca dan sunting terus pada telefon anda.',
  homeRunDocsPdfTitle: 'PDF: lihat, sunting, imbas',
  homeRunDocsPdfBody: 'Tambah nota dan tandatangan, atau imbas kertas menjadi PDF.',
  homeRunDocsMoreTitle: 'Markdown, peta minda dan lain-lain',
  homeRunDocsMoreBody: 'Teks, HTML dan e-buku (EPUB) juga boleh dibuka.',
  homeRunEditTitle: 'Sunting dan simpan',
  homeRunEditTextTitle: 'Teks dan format',
  homeRunEditTextBody:
    'Ketik [Sunting] untuk membuat perubahan, dan [Aa] untuk menukar format teks.',
  homeRunEditTableTitle: 'Jadual',
  homeRunEditTableBody: 'Sisip atau padam baris dan lajur, gabung atau pisahkan sel.',
  homeRunEditSaveTitle: 'Menyimpan',
  homeRunEditSaveBody:
    'Ketik [Selesai] untuk menyimpan ke fail asal. Semasa anda menyunting, salinan pemulihan disimpan berasingan.',
  homeRunFreeTitle: 'Percuma',
  homeRunFreeAccount: 'Tiada akaun',
  homeRunFreeAds: 'Tiada iklan',
  homeRunFreePayment: 'Tiada bayaran',
  homeRunFreeBody:
    'Tiada apa-apa untuk dibeli dalam aplikasi. AI dimatikan pada mulanya; jika anda menghidupkannya, ia berjalan dengan langganan atau kunci anda sendiri.',
  homeRunProgress: '{current} / {total}',
  homeAccessDevice: 'Semua dokumen pada peranti',
  homeAccessDeviceBody:
    'Jika anda membenarkannya, aplikasi mencari dokumen pada telefon anda dan memaparkannya pada tab Folder di bawah "{section}". Fail hanya dibaca apabila anda membukanya, dan senarainya kekal pada telefon anda.',
  homeAccessDeviceNote:
    '[Benarkan] membuka halaman tetapan Android. Anda boleh menggunakan aplikasi tanpanya.',
  homeAccessDeviceAllow: 'Benarkan',
  homeAccessDeviceGranted: 'Dibenarkan',
  homeAccessFilesBodyDevice:
    'Aplikasi membuka fail yang anda pilih, kongsi dengannya atau simpan dalam folder yang dipautkan. Dengan akses kepada semua dokumen, ia juga mencari dokumen pada telefon anda.',
  homeAccessFoldersBodyDevice:
    'Tab Folder memaparkan folder yang anda pautkan dan, jika anda membenarkannya, "{section}".',
  homeRunPermTitle: 'Benarkan aplikasi mencari dokumen anda',
  homeRunPermSub: 'Anda boleh menggunakan aplikasi tanpa membenarkannya.',
  homeRunPermOptional: 'Pilihan',
  homeRunPermDeviceBody:
    'Mengumpul HWP, Word, Excel dan PDF pada telefon dalam "{section}" di tab Folder. Tiada apa-apa keluar dari telefon.',
  homeRunPermFolderBody: 'Simpan folder yang kerap digunakan dalam tab Folder.',
  homeRunPermMore:
    'Untuk melihat bila kamera dan internet digunakan, pergi ke {settings} > {help} > [{access}].',
} as const satisfies Record<keyof typeof zh, string>
