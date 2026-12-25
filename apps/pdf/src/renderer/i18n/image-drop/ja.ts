import type { zh } from './zh'

export const ja = {
  imagePagesAdded: '画像 {n} 枚をページとして追加し、ファイルに保存しました',
  imagePagesSkipped: '読み込めなかった画像 {n} 枚は追加していません',
  imagePagesNone:
    'ドロップしたファイルに、ページにできる画像（JPG、PNG、WebP、GIF、BMP）がありません。',
} satisfies Record<keyof typeof zh, string>
