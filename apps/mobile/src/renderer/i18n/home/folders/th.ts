import type { zh } from './zh'

export const th = {
  homeFolderListLabel: 'โฟลเดอร์ที่เชื่อมไว้',
  homeFolderEmptyTitle: 'ยังไม่ได้เชื่อมโฟลเดอร์',
  homeFolderEmptyBody:
    'เชื่อมโฟลเดอร์ที่ใช้บ่อย แล้วเอกสารและรูปภาพในโฟลเดอร์นั้นจะแสดงที่นี่ทันที',
  homeFolderLink: 'เพิ่มโฟลเดอร์',
  homeFolderRelink: 'เชื่อมอีกครั้ง',
  homeFolderRelinkNamed: 'เชื่อม {name} อีกครั้ง',
  homeFolderOk: 'เชื่อมแล้ว',
  homeFolderLostRevoked: 'สิทธิ์เข้าถึงโฟลเดอร์นี้หายไปแล้ว ให้เชื่อมอีกครั้ง',
  homeFolderLostMissing: 'หาโฟลเดอร์นี้ไม่พบ ถ้าย้ายหรือลบไปแล้ว ให้เชื่อมอีกครั้ง',
  homeFolderLost: 'เข้าถึงโฟลเดอร์ไม่ได้ โปรดเชื่อมโฟลเดอร์อีกครั้ง',
  homeFolderMenu: 'เมนูของ {name}',
  homeFolderRemove: 'นำออก',
  homeFolderRemoveTitle: 'นำโฟลเดอร์ "{name}" ออกไหม',
  homeFolderRemoveBody:
    'รายการล่าสุดและรายการโปรดของไฟล์ในโฟลเดอร์นี้ {count} รายการจะถูกนำออกด้วย ตัวไฟล์จะไม่ถูกลบ',
  homeFolderRemoved: 'นำโฟลเดอร์ออกแล้ว',
  homeFolderBack: 'ไปโฟลเดอร์ระดับบน',
  homeFolderPath: 'โฟลเดอร์ปัจจุบัน',
  homeFolderSubfolder: 'โฟลเดอร์',
  homeFolderInsideEmpty: 'โฟลเดอร์นี้ไม่มีเอกสารหรือรูปภาพที่เปิดได้',
  homeDeviceDocsTitle: 'เอกสารในเครื่องนี้',
  homeDeviceDocsRowMeta: 'รวมเอกสารทั้งหมดในโทรศัพท์ไว้ในรายการเดียว',
  homeDeviceDocsAskBody:
    'ค้นหาเอกสาร HWP, Word, Excel, PDF และอื่นๆ ในโทรศัพท์เครื่องนี้โดยอัตโนมัติ แล้วรวมไว้ที่นี่',
  homeDeviceDocsAskPrivacy:
    'เอกสารจะถูกอ่านเฉพาะตอนที่คุณเปิด และไม่มีการส่งไปที่ใด ถ้าไม่อนุญาตก็ยังใช้งานได้ตามปกติ',
  homeDeviceDocsAllow: 'อนุญาต',
  homeDeviceDocsAllowHint:
    'ในหน้าการตั้งค่าที่เปิดขึ้น ให้เปิดสิทธิ์เข้าถึงไฟล์ทั้งหมดของแอปนี้ แล้วกลับมา',
  homeDeviceDocsNotGranted: 'ยังไม่ได้อนุญาต แตะอีกครั้งเมื่อต้องการ',
  homeDeviceDocsBack: 'กลับไปที่รายการโฟลเดอร์',
  homeDeviceDocsLoading: 'กำลังค้นหาเอกสาร',
  homeDeviceDocsFailed: 'ดึงรายการเอกสารไม่ได้',
  homeDeviceDocsRetry: 'ค้นหาอีกครั้ง',
  homeDeviceDocsEmpty: 'ไม่พบเอกสารที่เปิดได้ในเครื่องนี้',
  homeDeviceDocsSearch: 'ค้นหาตามชื่อเอกสาร',
  homeDeviceDocsKinds: 'ประเภทเอกสาร',
  homeDeviceDocsKindAll: 'ทั้งหมด',
  homeDeviceDocsKindHwp: 'HWP',
  homeDeviceDocsKindWord: 'Word',
  homeDeviceDocsKindExcel: 'Excel',
  homeDeviceDocsKindPdf: 'PDF',
  homeDeviceDocsKindPpt: 'PowerPoint',
  homeDeviceDocsKindOther: 'อื่นๆ',
  homeDeviceDocsCount: 'เอกสาร {count} รายการ',
  homeDeviceDocsNoMatch: 'ไม่มีเอกสารที่ตรงกัน',
  homeDeviceDocsMore: 'แสดงเพิ่มอีก {count} รายการ',
  homeDeviceDocsOpenFailed:
    'เปิดเอกสารไม่ได้ เอกสารอาจถูกลบ หรือสิทธิ์เข้าถึงไฟล์ทั้งหมดถูกปิดอยู่',
} as const satisfies Record<keyof typeof zh, string>
