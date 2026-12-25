import type { zh } from './zh'

export const ms = {
  pdfDrawFirstHint: 'Satu jari melukis, dua jari mengalihkan paparan',
  pdfDrawColorRed: 'Merah',
  pdfDrawColorYellow: 'Kuning',
  pdfDrawColorGreen: 'Hijau',
  pdfDrawColorBlue: 'Biru',
  pdfDrawColorBlack: 'Hitam',
  pdfDrawRefused: 'Tidak dapat melukis sekarang. Cuba lagi sebentar lagi.',
} as const satisfies Record<keyof typeof zh, string>
