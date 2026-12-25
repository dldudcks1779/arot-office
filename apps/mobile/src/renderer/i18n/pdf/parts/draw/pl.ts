import type { zh } from './zh'

export const pl = {
  pdfDrawFirstHint: 'Jeden palec rysuje, dwa palce przesuwają widok',
  pdfDrawColorRed: 'Czerwony',
  pdfDrawColorYellow: 'Żółty',
  pdfDrawColorGreen: 'Zielony',
  pdfDrawColorBlue: 'Niebieski',
  pdfDrawColorBlack: 'Czarny',
  pdfDrawRefused: 'Nie można teraz rysować. Spróbuj ponownie za chwilę.',
} as const satisfies Record<keyof typeof zh, string>
