import type { zh } from './zh'

export const ms = {
  scanInsertEntry: 'Imbas & sisip',
  scanInsertTitle: 'Imbas dan sisipkan',
  scanInsertStartHint:
    'Halaman yang diimbas disisipkan terus ke dalam PDF ini dan dipadam apabila ditutup.',
  scanInsertAction: 'Sisip',
  scanInsertPageSizeHint:
    'Saiz halaman yang disisipkan mengikut halaman sebelumnya (atau halaman seterusnya jika di permulaan).',
  scanInsertSheetCount: 'Sisipkan {n} halaman diimbas.',
  scanInsertPreparing: 'Menyediakan halaman yang diimbas…',
  scanInsertFailed: 'Tidak dapat menyisipkan halaman yang diimbas.',
} as const satisfies Record<keyof typeof zh, string>
