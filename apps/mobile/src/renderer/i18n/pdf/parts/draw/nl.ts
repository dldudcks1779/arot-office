import type { zh } from './zh'

export const nl = {
  pdfDrawFirstHint: 'Eén vinger tekent, twee vingers verschuiven de weergave',
  pdfDrawColorRed: 'Rood',
  pdfDrawColorYellow: 'Geel',
  pdfDrawColorGreen: 'Groen',
  pdfDrawColorBlue: 'Blauw',
  pdfDrawColorBlack: 'Zwart',
  pdfDrawRefused: 'Tekenen kan nu niet. Probeer het zo opnieuw.',
} as const satisfies Record<keyof typeof zh, string>
