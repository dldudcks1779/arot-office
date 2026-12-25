import type { zh } from './zh'

export const th = {
  imagePagesAdded: 'เพิ่มรูปภาพเป็นหน้าแล้ว {n} หน้าและบันทึกไฟล์แล้ว',
  imagePagesSkipped: 'ข้ามรูปภาพที่อ่านไม่ได้ {n} รูป',
  imagePagesNone: 'ไม่มีไฟล์ที่ลากมาวางเป็นรูปภาพที่ใช้เป็นหน้าได้ (JPG, PNG, WebP, GIF, BMP)',
} satisfies Record<keyof typeof zh, string>
