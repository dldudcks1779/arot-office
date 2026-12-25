import type { zh } from './zh'

export const tr = {
  pdfDrawFirstHint: 'Tek parmak çizer, iki parmak görünümü kaydırır',
  pdfDrawColorRed: 'Kırmızı',
  pdfDrawColorYellow: 'Sarı',
  pdfDrawColorGreen: 'Yeşil',
  pdfDrawColorBlue: 'Mavi',
  pdfDrawColorBlack: 'Siyah',
  pdfDrawRefused: 'Şu anda çizilemiyor. Birazdan yeniden deneyin.',
} as const satisfies Record<keyof typeof zh, string>
