import type { zh } from './zh'

export const zhTW = {
  scanInsertEntry: '掃描插入',
  scanInsertTitle: '掃描並插入',
  scanInsertStartHint: '掃描的頁面會直接插入此 PDF，關閉後會自動刪除暫存掃描。',
  scanInsertAction: '插入',
  scanInsertPageSizeHint: '插入的頁面會符合所選位置前一頁的大小（若在最前面，則符合後一頁）。',
  scanInsertSheetCount: '插入 {n} 頁掃描內容。',
  scanInsertPreparing: '正在準備掃描頁面…',
  scanInsertFailed: '無法插入掃描的頁面。',
} as const satisfies Record<keyof typeof zh, string>
