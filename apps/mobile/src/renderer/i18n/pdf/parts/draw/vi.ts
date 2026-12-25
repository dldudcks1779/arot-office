import type { zh } from './zh'

export const vi = {
  pdfDrawFirstHint: 'Một ngón tay để vẽ, hai ngón tay để di chuyển màn hình',
  pdfDrawColorRed: 'Đỏ',
  pdfDrawColorYellow: 'Vàng',
  pdfDrawColorGreen: 'Xanh lá',
  pdfDrawColorBlue: 'Xanh dương',
  pdfDrawColorBlack: 'Đen',
  pdfDrawRefused: 'Hiện không thể vẽ. Hãy thử lại sau giây lát.',
} as const satisfies Record<keyof typeof zh, string>
