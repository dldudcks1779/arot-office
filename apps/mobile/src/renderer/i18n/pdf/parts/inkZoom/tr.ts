import type { zh } from './zh'

export const tr = {
  pdfInkZoomBar: 'Büyüterek yazma araçları',
  pdfInkZoomTitle: 'Büyüterek yaz · {zoom}×',
  pdfInkZoomStrip: 'Yazma şeridi. Buraya yazdıklarınız sayfadaki çerçeveye küçülerek girer',
  pdfInkZoomBox: 'Büyütülen çerçeve, taşımak için sürükleyin',
  pdfInkZoomResize: 'Çerçeveyi yeniden boyutlandır',
  pdfInkZoomNext: 'Sonraki yer',
  pdfInkZoomClose: 'Büyüterek yazmayı kapat',
} as const satisfies Record<keyof typeof zh, string>
