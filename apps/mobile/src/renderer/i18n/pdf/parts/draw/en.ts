import type { zh } from './zh'

export const en = {
  pdfDrawFirstHint: 'One finger draws, two fingers move the page',
  pdfDrawColorRed: 'Red',
  pdfDrawColorYellow: 'Yellow',
  pdfDrawColorGreen: 'Green',
  pdfDrawColorBlue: 'Blue',
  pdfDrawColorBlack: 'Black',
  pdfDrawRefused: "Can't draw right now. Try again in a moment.",
} as const satisfies Record<keyof typeof zh, string>
