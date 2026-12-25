import type { zh } from './zh'

export const zhTW = {
  pdfDropPagesAdded: '已插入 {n} 頁並儲存',
  pdfDropSkipped: '{n} 個檔案未能插入',
  pdfDropNone: '拖入的檔案中沒有可插入的 PDF 或圖片。',
  pdfDropPwBody: '「{name}」設有密碼。請輸入密碼以插入其頁面。',
  pdfDropPwSubmit: '插入',
} satisfies Record<keyof typeof zh, string>
