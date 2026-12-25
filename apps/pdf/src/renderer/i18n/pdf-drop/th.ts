import type { zh } from './zh'

export const th = {
  pdfDropPagesAdded: 'แทรกแล้ว {n} หน้าและบันทึกไฟล์แล้ว',
  pdfDropSkipped: 'ไฟล์ที่แทรกไม่ได้ {n} ไฟล์',
  pdfDropNone: 'ไม่มีไฟล์ที่ลากมาวางเป็น PDF หรือรูปภาพที่แทรกได้',
  pdfDropPwBody: '"{name}" ได้รับการป้องกันด้วยรหัสผ่าน โปรดป้อนรหัสผ่านเพื่อแทรกหน้า',
  pdfDropPwSubmit: 'แทรก',
} satisfies Record<keyof typeof zh, string>
