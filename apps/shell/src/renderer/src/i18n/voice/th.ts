import type { zh } from './zh'

export const th = {
  recording: 'กำลังอัดเสียง',
  paused: 'หยุดชั่วคราวอยู่',
  showRecording: 'ไปที่การอัดเสียง',
  unsavedTitle: 'เสียงที่ยังไม่ได้บันทึก',
  recordedOn: 'อัดเมื่อ {when}',
  addedTo: 'อัดต่อท้าย {name}',
  unread: 'มีเสียงที่อ่านไม่ได้',
  endedDisk: 'การอัดเสียงจบแล้ว: พื้นที่หมด',
  endedAppAbsent: 'การอัดเสียงจบแล้ว: แอปปิดอยู่',
  endedSystem: 'การอัดเสียงจบแล้ว: คอมพิวเตอร์ปิดหรือออกจากระบบ',
  endedBroken: 'การอัดเสียงขาดช่วง',
  checking: 'กำลังตรวจสอบ',
  open: 'เปิด',
  delete: 'ลบ',
  openOne: 'เปิด {name}',
  deleteOne: 'ลบ {name}',
  models: 'โมเดลถอดเสียง',
  modelsDesc:
    'โมเดลที่แปลงเสียงอัดเป็นข้อความใช้พื้นที่ {size} ในคอมพิวเตอร์เครื่องนี้ หากลบ จะดาวน์โหลดใหม่เมื่อต้องใช้ครั้งถัดไป',
  modelsDelete: 'ลบโมเดล',
  modelsConfirm:
    'ลบโมเดลถอดเสียงหรือไม่ การถอดเสียงที่กำลังทำอยู่จะหยุด เสียงที่อัดและข้อความยังอยู่',
  modelsFailed: 'ลบโมเดลไม่ได้',
} satisfies Record<keyof typeof zh, string>
