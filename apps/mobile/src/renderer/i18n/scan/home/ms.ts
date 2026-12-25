import type { zh } from './zh'

export const ms = {
  scanHomeActionDocument: 'Dokumen',
  scanHomeActionBook: 'Buku',
  scanHomeActionPhotos: 'Import daripada foto',
  scanHomeDraftsHeading: 'Imbasan dalam proses',
  scanHomeDraftPages: '{n} halaman',
  scanHomeDraftExported: 'Dieksport',
  scanHomeDraftMenu: 'Menu untuk {name}',
  scanHomeDraftDelete: 'Padam',
  scanHomeDraftDeleteConfirm: 'Padam "{name}" secara kekal? Tindakan ini tidak boleh dibuat asal.',
  scanHomeDraftDeletedToast: 'Himpunan imbasan dipadam.',
  scanHomeEmptyTitle: 'Tiada imbasan dalam proses.',
  scanHomeEmptyBody:
    'Mula mengimbas dokumen atau import foto di atas dan kerja anda akan kekal di sini.',
  scanHomeMlKitDeclinedHint:
    'Notis pengimbas Google ditolak: Dokumen mengimport foto dan pengecaman teks dimatikan.',
  scanStorageTitle: 'Imbasan dalam proses',
  scanStorageSummary: '{count} himpunan · {size}',
  scanStorageDeleteAll: 'Padam semua',
  scanStorageDeleteAllAria: 'Padam semua imbasan dalam proses',
  scanStorageDeleteAllTitle: 'Padam semua imbasan dalam proses?',
  scanStorageDeleteAllBody:
    'Memadam secara kekal {count} himpunan imbasan tersimpan ({size}). Tindakan ini tidak boleh dibuat asal.',
  scanShortcutDisabledToast: 'Hidupkan Alat PDF dalam Tetapan untuk menggunakan imbasan dokumen.',
  scanHomeDraftDeleteBusy:
    'Himpunan imbasan yang sedang dibuka atau merakam tidak boleh dipadamkan.',
  scanStorageDeleteAllPartial:
    '{size} dikosongkan. {remaining} himpunan yang sedang digunakan dikekalkan.',
  scanStorageDeleteAllBusy:
    'Tidak dapat memadamkan {remaining} himpunan imbasan yang sedang digunakan.',
} as const satisfies Record<keyof typeof zh, string>
