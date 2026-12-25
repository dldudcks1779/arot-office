import type { zh } from './zh'

export const id = {
  scanInsertEntry: 'Pindai & sisipkan',
  scanInsertTitle: 'Pindai dan sisipkan',
  scanInsertStartHint:
    'Halaman hasil pindaian langsung disisipkan ke PDF ini dan dihapus saat ditutup.',
  scanInsertAction: 'Sisipkan',
  scanInsertPageSizeHint:
    'Ukuran halaman yang disisipkan mengikuti halaman sebelumnya (atau halaman berikutnya jika di awal).',
  scanInsertSheetCount: 'Sisipkan {n} halaman pindaian.',
  scanInsertPreparing: 'Menyiapkan halaman pindaian…',
  scanInsertFailed: 'Tidak dapat menyisipkan halaman pindaian.',
} as const satisfies Record<keyof typeof zh, string>
