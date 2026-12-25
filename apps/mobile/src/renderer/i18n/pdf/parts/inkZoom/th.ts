import type { zh } from './zh'

export const th = {
  pdfInkZoomBar: 'เครื่องมือเขียนแบบขยาย',
  pdfInkZoomTitle: 'เขียนแบบขยาย · {zoom}×',
  pdfInkZoomStrip: 'แถบเขียน สิ่งที่เขียนตรงนี้จะย่อลงไปอยู่ในกรอบบนหน้า',
  pdfInkZoomBox: 'กรอบที่ขยาย ลากเพื่อย้าย',
  pdfInkZoomResize: 'ปรับขนาดกรอบ',
  pdfInkZoomNext: 'ช่องถัดไป',
  pdfInkZoomClose: 'ปิดการเขียนแบบขยาย',
} as const satisfies Record<keyof typeof zh, string>
