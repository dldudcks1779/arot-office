import type { zh } from './zh'

export const th = {
  pdfDrawFirstHint: 'นิ้วเดียววาด สองนิ้วเลื่อนหน้าจอ',
  pdfDrawColorRed: 'แดง',
  pdfDrawColorYellow: 'เหลือง',
  pdfDrawColorGreen: 'เขียว',
  pdfDrawColorBlue: 'น้ำเงิน',
  pdfDrawColorBlack: 'ดำ',
  pdfDrawRefused: 'ตอนนี้วาดไม่ได้ ลองอีกครั้งในอีกสักครู่',
} as const satisfies Record<keyof typeof zh, string>
