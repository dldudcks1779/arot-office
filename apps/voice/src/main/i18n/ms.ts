import type { zh } from './zh'

export const ms = {
  recordingName: 'Rakaman {when}',
  noteFiles: 'Nota suara',
  dlgSaveTitle: 'Simpan nota suara',
  dlgPickModel: 'Pilih fail model pertuturan',
  modelFiles: 'Model pertuturan',
  dlgOpenSound: 'Buka fail audio',
  soundFiles: 'Fail audio',
  allFiles: 'Semua fail',

  dlgMakeTitle: 'Buat dokumen',
  filesHwp: 'Dokumen HWP',
  filesWord: 'Dokumen Word',
  filesExcel: 'Buku kerja Excel',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'Teks',
  filesSubtitles: 'Sari kata',
  replaceMsg: '“{name}” sudah wujud. Gantikannya?',
  replaceDetail: 'Kandungan fail itu sekarang akan hilang.',
  openNow: 'Fail itu sedang terbuka. Pilih nama lain.',
  failMake: 'Tidak dapat dibuat. Nota kekal seperti sebelumnya. Cuba nama lain atau tempat lain.',

  btnSave: 'Simpan',
  btnDontSave: 'Jangan simpan',
  btnCancel: 'Batal',
  btnLater: 'Kemudian',
  btnDiscard: 'Buang',
  btnDelete: 'Padam',
  btnReplace: 'Ganti',
  btnKeepRecording: 'Teruskan rakaman',
  btnFinishAndClose: 'Tamatkan rakaman dan tutup',
  btnSaveAs: 'Simpan dengan nama lain',
  btnTryAgain: 'Cuba lagi',
  btnOk: 'OK',

  closeUnsavedMsg: 'Simpan perubahan pada “{name}”?',
  closeUnsavedDetail: 'Jika anda tidak menyimpan, pembetulan anda hilang. Teks transkripsi kekal.',

  recordingMsg: 'Anda sedang merakam.',
  recordingTabDetail:
    'Jika anda meneruskan rakaman, hanya tab ditutup. Butang “Sedang merakam” membawanya kembali.',
  recordingHideDetail:
    'Jika anda meneruskan rakaman, hanya tetingkap disembunyikan. Ikon di sebelah jam membawanya kembali.',
  recordingMinimizeDetail: 'Jika anda meneruskan rakaman, tetingkap diminimumkan.',

  noAnswerMsg:
    'Program perakam tidak menjawab, jadi rakaman belum ditamatkan. Bunyi setakat ini ada pada komputer ini. Cuba lagi sebentar nanti.',
  endedUnsettledMsg:
    'Rakaman sudah ditamatkan. Bunyinya ada dalam senarai rakaman yang belum disimpan pada komputer ini.',

  settleMsg: 'Simpan rakaman?',
  settleDetail:
    'Jika anda memilih Kemudian, ia kekal dalam senarai rakaman yang belum disimpan pada komputer ini.',
  discardMsg: 'Buang rakaman ini?',
  discardDetail: 'Bunyi akan dipadamkan. Ini tidak boleh dibuat asal.',
  discardAddedDetail:
    'Hanya apa yang baru anda rakam dipadamkan. Nota asal kekal. Ini tidak boleh dibuat asal.',

  deleteMsg: 'Padam rakaman ini?',
  deleteWithAddedDetail:
    'Semua yang dirakam sebagai sambungannya juga dipadamkan. Ini tidak boleh dibuat asal.',
  deleteChangesMsg: 'Pembetulan juga akan hilang.',
  deleteChangesDetail:
    'Nota yang ditambahkan dengan rakaman ini tidak dapat dibaca, jadi pembetulan yang belum disimpan tidak dapat dikembalikan kepadanya. Padam juga?',
  deleteRefusedMsg: 'Ia terbuka dalam tab atau masih disemak, jadi tidak dipadamkan.',

  changedMsg: 'Nota ini telah diubah di tempat lain.',
  changedDetail:
    'Untuk mengekalkan kedua-dua versi, apa yang anda lihat di sini disimpan dengan nama lain. Fail kekal seperti sedia ada.',
  goneMsg: 'Fail nota ini sudah tiada.',
  goneDetail:
    'Fail mungkin telah dialihkan atau dipadamkan. Simpan apa yang anda lihat di sini dengan nama lain.',
  notReplacedMsg:
    'Fail tidak dapat diganti dengan selamat di sini. Fail asal dikekalkan seperti sedia ada. Simpan dengan nama lain atau di tempat lain.',
  inUseMsg: 'Program lain sedang menggunakan fail ini, jadi ia tidak disimpan.',
  inUseDetail:
    'Tutup fail dalam program itu atau tunggu sebentar, kemudian cuba lagi. Fail asal dikekalkan seperti sedia ada.',
  openElsewhere: 'Fail itu terbuka dalam tab lain. Pilih nama lain.',

  updateHeldMsg: 'GenOffice memasang kemas kini apabila anda menamatkan rakaman.',

  failNotANote: 'Fail ini bukan nota suara.',
  failTooLarge: 'Nota suara ini terlalu besar untuk dibuka.',
  failUnreadable: 'Fail tidak dapat dibaca.',
  failGone: 'Rakaman ini sudah tiada.',
  failNoRecorder:
    'Bahagian GenOffice yang diperlukan oleh nota suara tiada. Pasang semula GenOffice.',
  failSave: 'Nota tidak dapat disimpan. Rakaman anda masih ada pada komputer ini.',
  failNoSpace: 'Cakera penuh. Rakaman anda masih ada pada komputer ini.',
  failDeleteSound: 'Bunyi tidak dapat dipadamkan.',

  trayRecording: 'Sedang merakam',
  trayPaused: 'Rakaman dijeda',
  trayOpen: 'Tunjukkan rakaman',
} satisfies Record<keyof typeof zh, string>
