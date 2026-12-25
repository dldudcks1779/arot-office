import type { zh } from './zh'

export const ja = {
  pdfDrawFirstHint: '1本指で描画、2本指で画面を移動',
  pdfDrawColorRed: '赤',
  pdfDrawColorYellow: '黄',
  pdfDrawColorGreen: '緑',
  pdfDrawColorBlue: '青',
  pdfDrawColorBlack: '黒',
  pdfDrawRefused: '今は描けません。しばらくしてからもう一度お試しください。',
} as const satisfies Record<keyof typeof zh, string>
