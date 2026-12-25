import type { zh } from './zh'

export const zhTW = {
  imagePagesAdded: '已將 {n} 張圖片加入為頁面並儲存',
  imagePagesSkipped: '{n} 張圖片無法讀取，未加入',
  imagePagesNone: '拖入的檔案中沒有可加入為頁面的圖片（JPG、PNG、WebP、GIF、BMP）',
} satisfies Record<keyof typeof zh, string>
