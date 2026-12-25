import type { zh } from './zh'

export const he = {
  pdfDrawFirstHint: 'אצבע אחת מציירת, שתי אצבעות מזיזות את התצוגה',
  pdfDrawColorRed: 'אדום',
  pdfDrawColorYellow: 'צהוב',
  pdfDrawColorGreen: 'ירוק',
  pdfDrawColorBlue: 'כחול',
  pdfDrawColorBlack: 'שחור',
  pdfDrawRefused: 'אי אפשר לצייר כרגע. נסו שוב בעוד רגע.',
} as const satisfies Record<keyof typeof zh, string>
