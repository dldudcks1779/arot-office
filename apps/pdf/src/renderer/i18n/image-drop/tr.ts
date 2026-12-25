import type { zh } from './zh'

export const tr = {
  imagePagesAdded: 'Resimlerden eklenen ve kaydedilen sayfa: {n}',
  imagePagesSkipped: 'Okunamayan ve eklenmeyen resim: {n}',
  imagePagesNone:
    'Bırakılan dosyaların hiçbiri sayfaya dönüştürülebilecek bir resim değil (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
