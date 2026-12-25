import type { zh } from './zh'

export const id = {
  sectionDesc:
    'Editor yang dimatikan hilang dari daftar dokumen baru, dan saat membuka berkasnya akan ditanya apakah editor itu dinyalakan. Dokumen yang sudah terbuka tetap terbuka.',
  aiOffKeeps:
    'Mematikan AI tidak menghapus login, kunci, skill, dan pengaturan; saat dinyalakan lagi semuanya kembali. Perintah terminal dan MCP tetap berjalan.',
  aiOffAsk: 'Tugas AI yang berjalan: {count}. Hentikan dan matikan AI?',
  aiOffStop: 'Hentikan dan matikan',
  aiOffCancel: 'Batal',
  saveFailed: 'Gagal mengubah. Coba lagi.',
  videoName: 'Editor video',
  videoNone:
    'Potong video, tambahkan teks, dan simpan sebagai MP4. Tambahkan hanya jika perlu (unduhan sekitar {size} MB).',
  videoOutdated:
    'Versi ini memerlukan unduhan baru (sekitar {size} MB). Video Anda tetap tersimpan.',
  videoAdd: 'Tambahkan',
  videoAddFile: 'Tambahkan dari File…',
  videoUpdate: 'Perbarui',
  videoGetting: 'Mengunduh {percent}%',
  videoUnpacking: 'Memasang {percent}%',
  videoReady: 'Sudah ditambahkan. Buat video baru dari + di bilah tab (memakai {size} MB).',
  videoRemove: 'Hapus',
  videoRemoving: 'Menghapus…',
  videoRemoveAsk: 'Hapus editor video? Video Anda tetap tersimpan.',
  videoFailedDownload: 'Unduhan gagal. Periksa koneksi internet lalu coba lagi.',
  videoFailedFile: 'File ini bukan untuk versi ini.',
  videoFailedDisk: 'Tidak dapat disimpan. Periksa ruang kosong di disk.',
  videoFailedOpen: 'Tutup dulu semua tab video yang terbuka, lalu hapus.',
  videoFailedRemove: 'Sebagian file tidak dapat dihapus. Mulai ulang aplikasi lalu coba lagi.',
} satisfies Record<keyof typeof zh, string>
