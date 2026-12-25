import type { zh } from './zh'

export const th = {
  scanHomeActionDocument: 'เอกสาร',
  scanHomeActionBook: 'หนังสือ',
  scanHomeActionPhotos: 'นำเข้าจากรูปภาพ',
  scanHomeDraftsHeading: 'งานสแกนที่ค้างไว้',
  scanHomeDraftPages: '{n} หน้า',
  scanHomeDraftExported: 'ส่งออกแล้ว',
  scanHomeDraftMenu: 'เมนูของ {name}',
  scanHomeDraftDelete: 'ลบ',
  scanHomeDraftDeleteConfirm: 'ลบ "{name}" อย่างถาวรหรือไม่? ไม่สามารถย้อนกลับได้',
  scanHomeDraftDeletedToast: 'ลบชุดสแกนแล้ว',
  scanHomeEmptyTitle: 'ไม่มีงานสแกนที่ค้างไว้',
  scanHomeEmptyBody: 'เริ่มสแกนเอกสารหรือนำเข้ารูปภาพด้านบน แล้วงานของคุณจะถูกเก็บไว้ที่นี่',
  scanHomeMlKitDeclinedHint:
    'ปฏิเสธคำแนะนำตัวสแกนของ Google แล้ว: เอกสารจะนำเข้ารูปภาพและปิดการรู้จำข้อความ',
  scanStorageTitle: 'งานสแกนที่ค้างไว้',
  scanStorageSummary: '{count} ชุด · {size}',
  scanStorageDeleteAll: 'ลบทั้งหมด',
  scanStorageDeleteAllAria: 'ลบงานสแกนที่ค้างไว้ทั้งหมด',
  scanStorageDeleteAllTitle: 'ลบงานสแกนที่ค้างไว้ทั้งหมดหรือไม่?',
  scanStorageDeleteAllBody:
    'จะลบชุดสแกนที่บันทึกไว้ {count} ชุด ({size}) อย่างถาวร ไม่สามารถย้อนกลับได้',
  scanShortcutDisabledToast: 'เปิดใช้เครื่องมือ PDF ในการตั้งค่าเพื่อใช้งานการสแกนเอกสาร',
  scanHomeDraftDeleteBusy: 'ไม่สามารถลบชุดสแกนที่กำลังเปิดอยู่หรือกำลังถ่ายภาพได้',
  scanStorageDeleteAllPartial: 'เพิ่มพื้นที่แล้ว {size} คงชุดสแกนที่กำลังใช้งานไว้ {remaining} ชุด',
  scanStorageDeleteAllBusy: 'ไม่สามารถลบชุดสแกนที่กำลังใช้งานอยู่ {remaining} ชุดได้',
} as const satisfies Record<keyof typeof zh, string>
