import type { zh } from './zh'

export const th = {
  pdfInkEraserMode: 'วิธีลบ',
  pdfInkEraserModeStroke: 'ทั้งเส้น',
  pdfInkEraserModePart: 'บางส่วน',
  pdfInkEraserFilter: 'สิ่งที่จะลบ',
  pdfInkEraserFilterAll: 'ทั้งหมด',
  pdfInkEraserFilterPen: 'เฉพาะปากกา',
  pdfInkEraserFilterHighlighter: 'เฉพาะปากกาเน้นข้อความ',
  pdfInkEraserMemoSkipped: 'แตะไฮไลต์ที่มีโน้ตเพื่อลบ',
  pdfInkEraserRepliedWhole: 'ลายมือที่มีการตอบกลับจะถูกลบทั้งหมดเสมอ',
} as const satisfies Record<keyof typeof zh, string>
