import type { zh } from './zh'

export const id = {
  homeFolderListLabel: 'Folder tertaut',
  homeFolderEmptyTitle: 'Belum ada folder yang ditautkan',
  homeFolderEmptyBody:
    'Tautkan folder yang sering dipakai, lalu dokumen dan gambarnya langsung muncul di sini.',
  homeFolderLink: 'Tambah folder',
  homeFolderRelink: 'Tautkan lagi',
  homeFolderRelinkNamed: 'Tautkan {name} lagi',
  homeFolderOk: 'Tertaut',
  homeFolderLostRevoked: 'Izin untuk folder ini hilang. Tautkan lagi.',
  homeFolderLostMissing:
    'Folder ini tidak ditemukan. Jika sudah dipindahkan atau dihapus, tautkan lagi.',
  homeFolderLost: 'Folder tidak dapat diakses. Tautkan lagi.',
  homeFolderMenu: 'Menu untuk {name}',
  homeFolderRemove: 'Lepaskan',
  homeFolderRemoveTitle: 'Lepaskan folder "{name}"?',
  homeFolderRemoveBody:
    '{count} entri terbaru dan favorit untuk file di folder ini juga akan dilepas. File-nya sendiri tidak dihapus.',
  homeFolderRemoved: 'Folder dilepaskan.',
  homeFolderBack: 'Folder di atasnya',
  homeFolderPath: 'Folder saat ini',
  homeFolderSubfolder: 'Folder',
  homeFolderInsideEmpty: 'Tidak ada dokumen atau gambar yang bisa dibuka di folder ini.',
  homeDeviceDocsTitle: 'Dokumen di perangkat ini',
  homeDeviceDocsRowMeta: 'Semua dokumen di ponsel dalam satu daftar',
  homeDeviceDocsAskBody:
    'Menemukan dokumen HWP, Word, Excel, PDF, dan lainnya di ponsel ini secara otomatis lalu mengumpulkannya di sini.',
  homeDeviceDocsAskPrivacy:
    'Dokumen hanya dibaca saat Anda membukanya dan tidak dikirim ke mana pun. Tanpa izin ini pun aplikasi tetap berfungsi seperti biasa.',
  homeDeviceDocsAllow: 'Izinkan',
  homeDeviceDocsAllowHint:
    'Di halaman pengaturan yang terbuka, aktifkan akses semua file untuk aplikasi ini, lalu kembali.',
  homeDeviceDocsNotGranted: 'Belum diizinkan. Ketuk lagi kapan pun Anda perlu.',
  homeDeviceDocsBack: 'Kembali ke folder',
  homeDeviceDocsLoading: 'Mencari dokumen',
  homeDeviceDocsFailed: 'Daftar dokumen tidak dapat diambil.',
  homeDeviceDocsRetry: 'Cari lagi',
  homeDeviceDocsEmpty: 'Tidak ditemukan dokumen yang dapat dibuka di perangkat ini.',
  homeDeviceDocsSearch: 'Cari menurut nama dokumen',
  homeDeviceDocsKinds: 'Jenis dokumen',
  homeDeviceDocsKindAll: 'Semua',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Lainnya',
  homeDeviceDocsCount: '{count} dokumen',
  homeDeviceDocsNoMatch: 'Tidak ada dokumen yang cocok.',
  homeDeviceDocsMore: 'Tampilkan {count} lagi',
  homeDeviceDocsOpenFailed:
    'Dokumen tidak dapat dibuka. Mungkin sudah dihapus, atau akses semua file dimatikan.',
} as const satisfies Record<keyof typeof zh, string>
