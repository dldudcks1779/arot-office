import type { zh } from './zh'

export const tr = {
  pdfInkLassoHint:
    'El yazısının etrafını kalemle çizerek taşıyın, boyutlandırın, döndürün, rengini değiştirin veya kopyalayın',
  pdfInkLassoMenu: 'Seçili el yazısı',
  pdfInkLassoFrame: 'Seçim, taşımak için sürükleyin',
  pdfInkLassoResize: 'Yeniden boyutlandır',
  pdfInkLassoRotate: 'Döndür',
  pdfInkLassoCopy: 'Kopyala',
  pdfInkLassoCut: 'Kes',
  pdfInkLassoPaste: 'Yapıştır',
  pdfInkLassoDelete: 'Sil',
  pdfInkLassoCopied: 'Kopyalandı',
  pdfInkLassoHasReplies: 'Yanıtı olan el yazısı yalnızca taşınabilir veya tamamen silinebilir',
} as const satisfies Record<keyof typeof zh, string>
