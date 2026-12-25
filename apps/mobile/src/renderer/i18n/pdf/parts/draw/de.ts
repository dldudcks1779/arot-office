import type { zh } from './zh'

export const de = {
  pdfDrawFirstHint: 'Ein Finger zeichnet, zwei Finger verschieben die Ansicht',
  pdfDrawColorRed: 'Rot',
  pdfDrawColorYellow: 'Gelb',
  pdfDrawColorGreen: 'Grün',
  pdfDrawColorBlue: 'Blau',
  pdfDrawColorBlack: 'Schwarz',
  pdfDrawRefused: 'Zeichnen ist gerade nicht möglich. Versuchen Sie es gleich noch einmal.',
} as const satisfies Record<keyof typeof zh, string>
