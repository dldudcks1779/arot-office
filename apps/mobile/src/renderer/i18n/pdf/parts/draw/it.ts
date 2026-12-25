import type { zh } from './zh'

export const it = {
  pdfDrawFirstHint: 'Un dito disegna, due dita spostano la vista',
  pdfDrawColorRed: 'Rosso',
  pdfDrawColorYellow: 'Giallo',
  pdfDrawColorGreen: 'Verde',
  pdfDrawColorBlue: 'Blu',
  pdfDrawColorBlack: 'Nero',
  pdfDrawRefused: 'Impossibile disegnare ora. Riprova tra poco.',
} as const satisfies Record<keyof typeof zh, string>
