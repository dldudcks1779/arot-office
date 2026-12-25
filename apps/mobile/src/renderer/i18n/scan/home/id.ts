import type { zh } from './zh'

export const id = {
  scanHomeActionDocument: 'Dokumen',
  scanHomeActionBook: 'Buku',
  scanHomeActionPhotos: 'Impor dari foto',
  scanHomeDraftsHeading: 'Pindaian berlangsung',
  scanHomeDraftPages: '{n} halaman',
  scanHomeDraftExported: 'Diekspor',
  scanHomeDraftMenu: 'Menu untuk {name}',
  scanHomeDraftDelete: 'Hapus',
  scanHomeDraftDeleteConfirm: 'Hapus permanen "{name}"? Tindakan ini tidak dapat dibatalkan.',
  scanHomeDraftDeletedToast: 'Bundel pindaian dihapus.',
  scanHomeEmptyTitle: 'Tidak ada pindaian berlangsung.',
  scanHomeEmptyBody:
    'Mulai memindai dokumen atau impor foto di atas agar pekerjaan Anda tersimpan di sini.',
  scanHomeMlKitDeclinedHint:
    'Pemberitahuan pemindai Google ditolak: Dokumen mengimpor foto dan pengenalan teks dimatikan.',
  scanStorageTitle: 'Pindaian berlangsung',
  scanStorageSummary: '{count} bundel · {size}',
  scanStorageDeleteAll: 'Hapus semua',
  scanStorageDeleteAllAria: 'Hapus semua pindaian berlangsung',
  scanStorageDeleteAllTitle: 'Hapus semua pindaian berlangsung?',
  scanStorageDeleteAllBody:
    'Menghapus permanen {count} bundel pindaian tersimpan ({size}). Tindakan ini tidak dapat dibatalkan.',
  scanShortcutDisabledToast: 'Aktifkan Alat PDF di Pengaturan untuk menggunakan pindai dokumen.',
  scanHomeDraftDeleteBusy: 'Bundel pindaian yang sedang dibuka atau merekam tidak dapat dihapus.',
  scanStorageDeleteAllPartial:
    '{size} dibebaskan. {remaining} bundel yang sedang dipakai tetap disimpan.',
  scanStorageDeleteAllBusy:
    'Tidak dapat menghapus {remaining} bundel pindaian yang sedang digunakan.',
} as const satisfies Record<keyof typeof zh, string>
