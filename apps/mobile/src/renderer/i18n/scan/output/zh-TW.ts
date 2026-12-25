import type { zh } from './zh'

export const zhTW = {
  scanPaperLabel: '紙張大小',
  scanPaperImageSize: '原始頁面大小',
  scanQualityLabel: '畫質',
  scanQualityOriginal: '原始畫質',
  scanQualityBalanced: '標準',
  scanQualityCompact: '較小',
  scanQualityEstimate: '預估大小：約 {size}',
  scanRecentNamesLabel: '最近名稱',
  scanCopyAllText: '複製全部文字',
  scanCopiedTextToast: '已複製所有頁面的文字。',
  scanAskAi: '向 AI 提問',
  scanDeleteAfterExportConfirm: '匯出已完成。要刪除此掃描組嗎？',
  scanDeleteAfterExportDelete: '刪除',
  scanDeleteAfterExportKeep: '保留',
  scanErrStorageFull: '儲存空間不足。掃描組仍保留在裝置中。',
  scanErrCopyFailed: '無法複製文字。',
} as const satisfies Record<keyof typeof zh, string>
