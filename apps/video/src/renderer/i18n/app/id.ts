import type { zh } from './zh'

export const id = {
  appName: 'Video',
  untitled: 'Video Baru',
  loading: 'Membuka editor video…',
  failEditor: 'Editor video tidak dapat dimulai.',
  btnRetry: 'Coba lagi',
  menuOpenProject: 'Buka Proyek Video…',
  menuUpdate: 'Perbarui Editor Video…',
  menuExport: 'Ekspor ke MP4…',
  exportFailed: 'Ekspor gagal: {error}',
  exporting: 'Mengekspor… {percent}%',
  exportDone: 'Disimpan sebagai {name}.',
  exportShow: 'Tampilkan di folder',
  btnCancel: 'Batal',
  btnClose: 'Tutup',
  speechAskTitle: 'Buat teks film dari ucapan?',
  speechAsk:
    'Model ucapan ({size} MB) perlu diunduh sekali saja. Suara hanya diolah di komputer ini dan tidak pernah dikirim ke mana pun.',
  speechGet: 'Unduh',
  speechGetting: 'Mengunduh model ucapan… {percent}%',
  speechHearing: 'Menuliskan ucapan… {percent}%',
  speechNoModel: 'Model ucapan harus diunduh untuk membuat teks film dari ucapan.',
  speechGetFailed: 'Model ucapan tidak dapat diunduh. Periksa koneksi internet lalu coba lagi.',
  speechFailed: 'Ucapan tidak dapat dituliskan. Coba lagi.',
  speechStopped: 'Penulisan ucapan dihentikan.',
  speechRemove: 'Hapus Model Ucapan…',
  speechRemoveAsk:
    'Hapus model ucapan ({size} MB)? Teks film yang sudah dibuat tetap ada. Model akan diunduh lagi saat Anda membuat teks film dari ucapan berikutnya.',
  speechRemoveYes: 'Hapus',
  speechNone: 'Belum ada model ucapan yang diunduh.',
  musicDip: 'Kecilkan musik saat bicara',
  musicNone: 'Video ini tidak punya musik yang disesuaikan aplikasi.',
  musicNoSpeech:
    'Tidak ada klip yang berisi ucapan, jadi tidak ada bagian untuk mengecilkan musik.',
  musicDipFailed: 'Musik tidak dapat dikecilkan saat bicara. {reason}',
  musicStepChanged:
    'Video sudah berubah sejak itu, jadi langkah ini tidak dapat diurungkan atau diulang.',
} satisfies Record<keyof typeof zh, string>
