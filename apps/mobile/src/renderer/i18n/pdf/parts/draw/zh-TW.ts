import type { zh } from './zh'

export const zhTW = {
  pdfDrawFirstHint: '單指繪圖，雙指移動畫面',
  pdfDrawColorRed: '紅色',
  pdfDrawColorYellow: '黃色',
  pdfDrawColorGreen: '綠色',
  pdfDrawColorBlue: '藍色',
  pdfDrawColorBlack: '黑色',
  pdfDrawRefused: '目前無法繪圖。請稍後再試。',
} as const satisfies Record<keyof typeof zh, string>
