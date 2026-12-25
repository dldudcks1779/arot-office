import type { zh } from './zh'

export const tr = {
  pdfDropPagesAdded: 'Eklenen ve kaydedilen sayfa: {n}',
  pdfDropSkipped: 'Eklenemeyen dosya: {n}',
  pdfDropNone: 'Bırakılan dosyaların hiçbiri eklenebilecek bir PDF veya resim değil.',
  pdfDropPwBody: '"{name}" parola korumalı. Sayfalarını eklemek için parolayı girin.',
  pdfDropPwSubmit: 'Ekle',
} satisfies Record<keyof typeof zh, string>
