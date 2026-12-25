import type { zh } from './zh'

export const zhTW = {
  untitled: '未命名圖片',
  dlgSaveTitle: '儲存圖片',
  btnSave: '儲存',
  btnDontSave: '不儲存',
  btnCancel: '取消',
  closeUnsavedMsg: '要儲存對此圖片的變更嗎？',
  closeUnsavedDetail: '如果不儲存，變更將會遺失。',
  flattenMsg: '透明部分會變成白色。要儲存為 JPEG 嗎？',
  flattenDetail: '若要保留透明，請儲存為 PNG 或 WebP。',
  failUnreadable: '無法讀取此檔案。',
  failNotPicture: '這不是 PNG、JPEG、WebP、GIF 或 BMP 圖片。',
  photoFiles: '圖片',
  dlgPickPhotos: '選擇照片',
  dlgPickFolder: '選擇資料夾',
  dlgPickSaveFolder: '選擇儲存位置',
  btnSaveHere: '儲存在這裡',
  coveredFolder: '已遮住臉部的照片',
  convertedFolder: '轉換後的照片',
} satisfies Record<keyof typeof zh, string>
