import type { zh } from './zh'

export const th = {
  pdfInkTextHint:
    'แตะที่ว่างเพื่อเพิ่มกล่องข้อความ ลากกล่องเพื่อย้ายและแตะเพื่อแก้ไข แตะข้อความในเอกสารเพื่อแก้ไขตรงที่เดิม',
  pdfInkTextResize: 'ลากเพื่อเปลี่ยนความกว้างของกล่อง',
  pdfInkTextRedrawOthers: 'กล่องข้อความที่สร้างในแอปอื่นจะถูกวาดใหม่และดูต่างไปเล็กน้อย',
  pdfInkTextReplied: 'กล่องข้อความที่มีการตอบกลับแก้ไขข้อความและรูปแบบไม่ได้ ทำได้เพียงย้ายหรือลบ',
} as const satisfies Record<keyof typeof zh, string>
