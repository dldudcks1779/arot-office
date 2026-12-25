import type { zh } from './zh'

export const fr = {
  pdfDrawFirstHint: 'Un doigt dessine, deux doigts déplacent la vue',
  pdfDrawColorRed: 'Rouge',
  pdfDrawColorYellow: 'Jaune',
  pdfDrawColorGreen: 'Vert',
  pdfDrawColorBlue: 'Bleu',
  pdfDrawColorBlack: 'Noir',
  pdfDrawRefused: 'Impossible de dessiner pour le moment. Réessayez dans un instant.',
} as const satisfies Record<keyof typeof zh, string>
