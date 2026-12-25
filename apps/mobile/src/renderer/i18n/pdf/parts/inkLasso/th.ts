import type { zh } from './zh'

export const th = {
  pdfInkLassoHint: 'วาดล้อมรอบลายมือด้วยปากกาเพื่อย้าย ปรับขนาด หมุน เปลี่ยนสี หรือคัดลอก',
  pdfInkLassoMenu: 'ลายมือที่เลือก',
  pdfInkLassoFrame: 'ส่วนที่เลือก ลากเพื่อย้าย',
  pdfInkLassoResize: 'ปรับขนาด',
  pdfInkLassoRotate: 'หมุน',
  pdfInkLassoCopy: 'คัดลอก',
  pdfInkLassoCut: 'ตัด',
  pdfInkLassoPaste: 'วาง',
  pdfInkLassoDelete: 'ลบ',
  pdfInkLassoCopied: 'คัดลอกแล้ว',
  pdfInkLassoHasReplies: 'ลายมือที่มีการตอบกลับย้ายหรือลบทั้งหมดได้เท่านั้น',
} as const satisfies Record<keyof typeof zh, string>
