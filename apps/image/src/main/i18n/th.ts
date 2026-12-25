import type { zh } from './zh'

export const th = {
  untitled: 'รูปภาพไม่มีชื่อ',
  dlgSaveTitle: 'บันทึกรูปภาพ',
  btnSave: 'บันทึก',
  btnDontSave: 'ไม่บันทึก',
  btnCancel: 'ยกเลิก',
  closeUnsavedMsg: 'ต้องการบันทึกการเปลี่ยนแปลงของรูปภาพนี้หรือไม่',
  closeUnsavedDetail: 'หากไม่บันทึก การเปลี่ยนแปลงจะหายไป',
  flattenMsg: 'ส่วนที่โปร่งใสจะกลายเป็นสีขาว บันทึกเป็น JPEG หรือไม่',
  flattenDetail: 'หากต้องการคงความโปร่งใส ให้บันทึกเป็น PNG หรือ WebP',
  failUnreadable: 'อ่านไฟล์ไม่ได้',
  failNotPicture: 'ไม่ใช่รูปภาพ PNG, JPEG, WebP, GIF หรือ BMP',
  photoFiles: 'รูปภาพ',
  dlgPickPhotos: 'เลือกรูป',
  dlgPickFolder: 'เลือกโฟลเดอร์',
  dlgPickSaveFolder: 'เลือกที่บันทึก',
  btnSaveHere: 'บันทึกที่นี่',
  coveredFolder: 'รูปที่ปิดใบหน้าแล้ว',
  convertedFolder: 'รูปที่แปลงแล้ว',
} satisfies Record<keyof typeof zh, string>
