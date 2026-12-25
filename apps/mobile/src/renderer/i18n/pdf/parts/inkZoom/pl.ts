import type { zh } from './zh'

export const pl = {
  pdfInkZoomBar: 'Narzędzia pisania w powiększeniu',
  pdfInkZoomTitle: 'Pisanie w powiększeniu · {zoom}×',
  pdfInkZoomStrip: 'Pasek pisania. To, co tu napiszesz, trafi pomniejszone do ramki na stronie',
  pdfInkZoomBox: 'Powiększona ramka, przeciągnij, aby przenieść',
  pdfInkZoomResize: 'Zmień rozmiar ramki',
  pdfInkZoomNext: 'Następne miejsce',
  pdfInkZoomClose: 'Zamknij pisanie w powiększeniu',
} as const satisfies Record<keyof typeof zh, string>
