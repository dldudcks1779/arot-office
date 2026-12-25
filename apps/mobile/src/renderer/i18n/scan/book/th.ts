import type { zh } from './zh'

export const th = {
  scanBookTabSource: 'ต้นฉบับ',
  scanBookKindLabel: 'ประเภทการประมวลผล',
  scanBookKindDocument: 'เอกสาร',
  scanBookKindBook: 'หนังสือ',
  scanBookLayoutLabel: 'การจัดวางหน้า',
  scanBookLayoutSingle: 'หน้าเดียว',
  scanBookLayoutSpread: 'สองหน้า',
  scanBookOrderLabel: 'ลำดับหน้า',
  scanBookOrderLeftFirst: 'ซ้ายก่อน',
  scanBookOrderRightFirst: 'ขวาก่อน',
  scanBookFingerTitle: 'ลบนิ้วมือ',
  scanBookFingerHint: 'ลบนิ้วมือที่กดขอบหน้ากระดาษออก',
  scanBookSplitLabel: 'เส้นแบ่งหน้า',
  scanBookSplitAdjust: 'ปรับเส้นแบ่งหน้า',
  scanBookSplitApply: 'ใช้เส้นแบ่งหน้า',
  scanBookSplitReset: 'กึ่งกลาง',
  scanBookSplitHandleTop: 'จุดจับด้านบนของเส้นแบ่งหน้า',
  scanBookSplitHandleCenter: 'จุดจับตรงกลางของเส้นแบ่งหน้า',
  scanBookSplitHandleBottom: 'จุดจับด้านล่างของเส้นแบ่งหน้า',
  scanBookErrPermissionDenied:
    'ต้องได้รับสิทธิ์ใช้กล้อง กรุณาอนุญาตการเข้าถึงกล้องในการตั้งค่าอุปกรณ์',
} as const satisfies Record<keyof typeof zh, string>
