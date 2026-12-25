import type { zh } from './zh'

export const id = {
  pdfDrawFirstHint: 'Satu jari menggambar, dua jari menggeser tampilan',
  pdfDrawColorRed: 'Merah',
  pdfDrawColorYellow: 'Kuning',
  pdfDrawColorGreen: 'Hijau',
  pdfDrawColorBlue: 'Biru',
  pdfDrawColorBlack: 'Hitam',
  pdfDrawRefused: 'Tidak dapat menggambar sekarang. Coba lagi sebentar lagi.',
} as const satisfies Record<keyof typeof zh, string>
