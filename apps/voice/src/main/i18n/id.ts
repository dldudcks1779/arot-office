import type { zh } from './zh'

export const id = {
  recordingName: 'Rekaman {when}',
  noteFiles: 'Catatan suara',
  dlgSaveTitle: 'Simpan catatan suara',
  dlgPickModel: 'Pilih file model ucapan',
  modelFiles: 'Model ucapan',
  dlgOpenSound: 'Buka file audio',
  soundFiles: 'File audio',
  allFiles: 'Semua file',

  dlgMakeTitle: 'Buat dokumen',
  filesHwp: 'Dokumen HWP',
  filesWord: 'Dokumen Word',
  filesExcel: 'Buku kerja Excel',
  filesCsv: 'CSV',
  filesMarkdown: 'Markdown',
  filesText: 'Teks',
  filesSubtitles: 'Takarir',
  replaceMsg: '“{name}” sudah ada. Ganti?',
  replaceDetail: 'Isi file itu saat ini akan hilang.',
  openNow: 'File itu sedang terbuka. Pilih nama lain.',
  failMake: 'Tidak dapat dibuat. Catatan tetap seperti semula. Coba nama lain atau tempat lain.',

  btnSave: 'Simpan',
  btnDontSave: 'Jangan simpan',
  btnCancel: 'Batal',
  btnLater: 'Nanti',
  btnDiscard: 'Buang',
  btnDelete: 'Hapus',
  btnReplace: 'Ganti',
  btnKeepRecording: 'Terus merekam',
  btnFinishAndClose: 'Akhiri perekaman dan tutup',
  btnSaveAs: 'Simpan dengan nama lain',
  btnTryAgain: 'Coba lagi',
  btnOk: 'OK',

  closeUnsavedMsg: 'Simpan perubahan pada “{name}”?',
  closeUnsavedDetail: 'Jika tidak disimpan, perbaikan Anda hilang. Teks transkripsi tetap ada.',

  recordingMsg: 'Anda sedang merekam.',
  recordingTabDetail:
    'Jika Anda terus merekam, hanya tabnya yang ditutup. Tombol “Sedang merekam” mengembalikannya.',
  recordingHideDetail:
    'Jika Anda terus merekam, hanya jendelanya yang disembunyikan. Ikon di samping jam mengembalikannya.',
  recordingMinimizeDetail: 'Jika Anda terus merekam, jendelanya diminimalkan.',

  noAnswerMsg:
    'Program perekam tidak menjawab, jadi perekaman belum diakhiri. Suara sejauh ini ada di komputer ini. Coba lagi sebentar lagi.',
  endedUnsettledMsg:
    'Perekaman sudah diakhiri. Suaranya ada di daftar rekaman yang belum disimpan di komputer ini.',

  settleMsg: 'Simpan rekaman?',
  settleDetail:
    'Jika Anda memilih Nanti, rekaman tetap ada dalam daftar rekaman yang belum disimpan di komputer ini.',
  discardMsg: 'Buang rekaman ini?',
  discardDetail: 'Suaranya akan dihapus. Ini tidak dapat diurungkan.',
  discardAddedDetail:
    'Hanya yang baru Anda rekam yang dihapus. Catatan aslinya tetap ada. Ini tidak dapat diurungkan.',

  deleteMsg: 'Hapus rekaman ini?',
  deleteWithAddedDetail:
    'Semua yang direkam sebagai sambungannya juga dihapus. Ini tidak dapat diurungkan.',
  deleteChangesMsg: 'Perbaikan juga akan hilang.',
  deleteChangesDetail:
    'Catatan tempat rekaman ini ditambahkan tidak dapat dibaca, jadi perbaikan yang belum disimpan tidak bisa dikembalikan ke sana. Tetap hapus?',
  deleteRefusedMsg: 'Rekaman ini terbuka di sebuah tab atau masih diperiksa, jadi tidak dihapus.',

  changedMsg: 'Catatan ini diubah di tempat lain.',
  changedDetail:
    'Agar kedua versi tetap ada, yang Anda lihat di sini disimpan dengan nama lain. Filenya tetap seperti semula.',
  goneMsg: 'File catatan ini sudah tidak ada.',
  goneDetail:
    'Mungkin sudah dipindahkan atau dihapus. Simpan yang Anda lihat di sini dengan nama lain.',
  notReplacedMsg:
    'File tidak dapat diganti dengan aman di sini. File asli dibiarkan seperti semula. Simpan dengan nama lain atau di tempat lain.',
  inUseMsg: 'Program lain sedang memakai file ini, jadi tidak disimpan.',
  inUseDetail:
    'Tutup file di program itu atau tunggu sebentar, lalu coba lagi. File asli dibiarkan seperti semula.',
  openElsewhere: 'File itu terbuka di tab lain. Pilih nama lain.',

  updateHeldMsg: 'GenOffice memasang pembaruan setelah Anda mengakhiri perekaman.',

  failNotANote: 'File ini bukan catatan suara.',
  failTooLarge: 'Catatan suara ini terlalu besar untuk dibuka.',
  failUnreadable: 'File tidak dapat dibaca.',
  failGone: 'Rekaman ini sudah tidak ada.',
  failNoRecorder:
    'Bagian GenOffice yang diperlukan catatan suara tidak ada. Pasang ulang GenOffice.',
  failSave: 'Catatan tidak dapat disimpan. Rekaman Anda masih ada di komputer ini.',
  failNoSpace: 'Disk penuh. Rekaman Anda masih ada di komputer ini.',
  failDeleteSound: 'Suara tidak dapat dihapus.',

  trayRecording: 'Sedang merekam',
  trayPaused: 'Perekaman dijeda',
  trayOpen: 'Tampilkan rekaman',
} satisfies Record<keyof typeof zh, string>
