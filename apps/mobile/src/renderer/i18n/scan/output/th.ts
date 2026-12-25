import type { zh } from './zh'

export const th = {
  scanPaperLabel: 'ขนาดกระดาษ',
  scanPaperImageSize: 'ตามขนาดรูปภาพ',
  scanQualityLabel: 'คุณภาพ',
  scanQualityOriginal: 'คุณภาพเดิม',
  scanQualityBalanced: 'ปกติ',
  scanQualityCompact: 'ขนาดเล็ก',
  scanQualityEstimate: 'ขนาดโดยประมาณ: ~{size}',
  scanRecentNamesLabel: 'ชื่อล่าสุด',
  scanCopyAllText: 'คัดลอกข้อความทั้งหมด',
  scanCopiedTextToast: 'คัดลอกข้อความจากทุกหน้าแล้ว',
  scanAskAi: 'ถาม AI',
  scanDeleteAfterExportConfirm: 'ส่งออกเสร็จสิ้น ต้องการลบชุดนี้หรือไม่?',
  scanDeleteAfterExportDelete: 'ลบ',
  scanDeleteAfterExportKeep: 'เก็บไว้',
  scanErrStorageFull: 'พื้นที่จัดเก็บไม่เพียงพอ ชุดสแกนยังคงถูกบันทึกไว้',
  scanErrCopyFailed: 'ไม่สามารถคัดลอกข้อความได้',
} as const satisfies Record<keyof typeof zh, string>
