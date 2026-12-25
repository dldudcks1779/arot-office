import type { zh } from './zh'

export const ar = {
  pdfDrawFirstHint: 'إصبع واحد للرسم، وإصبعان لتحريك العرض',
  pdfDrawColorRed: 'أحمر',
  pdfDrawColorYellow: 'أصفر',
  pdfDrawColorGreen: 'أخضر',
  pdfDrawColorBlue: 'أزرق',
  pdfDrawColorBlack: 'أسود',
  pdfDrawRefused: 'لا يمكن الرسم الآن. حاول مرة أخرى بعد قليل.',
} as const satisfies Record<keyof typeof zh, string>
