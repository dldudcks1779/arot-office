import type { zh } from './zh'

export const ms = {
  homeFolderListLabel: 'Folder dipautkan',
  homeFolderEmptyTitle: 'Belum ada folder dipautkan',
  homeFolderEmptyBody:
    'Pautkan folder yang kerap digunakan, dan dokumen serta gambarnya terus muncul di sini.',
  homeFolderLink: 'Tambah folder',
  homeFolderRelink: 'Pautkan semula',
  homeFolderRelinkNamed: 'Pautkan semula {name}',
  homeFolderOk: 'Dipautkan',
  homeFolderLostRevoked: 'Kebenaran untuk folder ini telah hilang. Pautkan semula.',
  homeFolderLostMissing:
    'Folder ini tidak ditemui. Jika anda telah memindahkan atau memadamnya, pautkan semula.',
  homeFolderLost: 'Folder tidak dapat dicapai. Pautkan semula.',
  homeFolderMenu: 'Menu untuk {name}',
  homeFolderRemove: 'Alih keluar',
  homeFolderRemoveTitle: 'Alih keluar folder "{name}"?',
  homeFolderRemoveBody:
    '{count} entri terkini dan kegemaran bagi fail dalam folder ini juga akan dialih keluar. Fail itu sendiri kekal.',
  homeFolderRemoved: 'Folder dialih keluar.',
  homeFolderBack: 'Folder di atas',
  homeFolderPath: 'Folder semasa',
  homeFolderSubfolder: 'Folder',
  homeFolderInsideEmpty: 'Tiada dokumen atau gambar yang boleh dibuka dalam folder ini.',
  homeDeviceDocsTitle: 'Dokumen pada peranti ini',
  homeDeviceDocsRowMeta: 'Semua dokumen dalam telefon dalam satu senarai',
  homeDeviceDocsAskBody:
    'Mencari dokumen HWP, Word, Excel, PDF dan lain-lain dalam telefon ini secara automatik dan mengumpulkannya di sini.',
  homeDeviceDocsAskPrivacy:
    'Dokumen hanya dibaca apabila anda membukanya dan tidak dihantar ke mana-mana. Semuanya tetap berfungsi walaupun anda tidak membenarkannya.',
  homeDeviceDocsAllow: 'Benarkan',
  homeDeviceDocsAllowHint:
    'Dalam halaman tetapan yang dibuka, hidupkan akses semua fail untuk aplikasi ini, kemudian kembali.',
  homeDeviceDocsNotGranted: 'Belum dibenarkan. Ketik sekali lagi apabila perlu.',
  homeDeviceDocsBack: 'Kembali ke folder',
  homeDeviceDocsLoading: 'Mencari dokumen',
  homeDeviceDocsFailed: 'Senarai dokumen tidak dapat diperoleh.',
  homeDeviceDocsRetry: 'Cari semula',
  homeDeviceDocsEmpty: 'Tiada dokumen yang boleh dibuka ditemui pada peranti ini.',
  homeDeviceDocsSearch: 'Cari mengikut nama dokumen',
  homeDeviceDocsKinds: 'Jenis dokumen',
  homeDeviceDocsKindAll: 'Semua',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'Lain-lain',
  homeDeviceDocsCount: '{count} dokumen',
  homeDeviceDocsNoMatch: 'Tiada dokumen yang sepadan.',
  homeDeviceDocsMore: 'Tunjukkan {count} lagi',
  homeDeviceDocsOpenFailed:
    'Dokumen tidak dapat dibuka. Mungkin ia telah dipadam, atau akses semua fail dimatikan.',
} as const satisfies Record<keyof typeof zh, string>
