import type { zh } from './zh'

export const ms = {
  sectionDesc:
    'Editor yang dimatikan hilang daripada senarai dokumen baharu, dan apabila membuka failnya anda akan ditanya sama ada mahu menghidupkannya. Dokumen yang sudah dibuka kekal terbuka.',
  aiOffKeeps:
    'Mematikan AI tidak memadam log masuk, kunci, kemahiran dan tetapan; apabila dihidupkan semula semuanya kembali. Arahan terminal dan MCP terus berfungsi.',
  aiOffAsk: 'Tugas AI yang sedang berjalan: {count}. Hentikan dan matikan AI?',
  aiOffStop: 'Hentikan dan matikan',
  aiOffCancel: 'Batal',
  saveFailed: 'Gagal menukar. Cuba lagi.',
  videoName: 'Editor video',
  videoNone:
    'Potong video, tambah sari kata dan simpan sebagai MP4. Tambah hanya jika perlu (muat turun kira-kira {size} MB).',
  videoOutdated:
    'Versi ini memerlukan muat turun baharu (kira-kira {size} MB). Video anda dikekalkan.',
  videoAdd: 'Tambah',
  videoAddFile: 'Tambah daripada Fail…',
  videoUpdate: 'Kemas kini',
  videoGetting: 'Memuat turun {percent}%',
  videoUnpacking: 'Memasang {percent}%',
  videoReady: 'Telah ditambah. Cipta video baharu daripada + pada bar tab (menggunakan {size} MB).',
  videoRemove: 'Padam',
  videoRemoving: 'Memadam…',
  videoRemoveAsk: 'Padam editor video? Video anda dikekalkan.',
  videoFailedDownload: 'Muat turun gagal. Semak sambungan internet dan cuba lagi.',
  videoFailedFile: 'Fail ini bukan untuk versi ini.',
  videoFailedDisk: 'Tidak dapat disimpan. Semak ruang kosong pada cakera.',
  videoFailedOpen: 'Tutup semua tab video yang terbuka dahulu, kemudian padam.',
  videoFailedRemove: 'Sesetengah fail tidak dapat dipadam. Mulakan semula aplikasi dan cuba lagi.',
} satisfies Record<keyof typeof zh, string>
