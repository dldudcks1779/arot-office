import type { zh } from './zh'

export const it = {
  pdfInkZoomBar: 'Strumenti di scrittura ingrandita',
  pdfInkZoomTitle: 'Scrivi ingrandito · {zoom}×',
  pdfInkZoomStrip:
    'Striscia di scrittura. Ciò che scrivi qui entra rimpicciolito nel riquadro della pagina',
  pdfInkZoomBox: 'Riquadro ingrandito, trascina per spostarlo',
  pdfInkZoomResize: 'Ridimensiona il riquadro',
  pdfInkZoomNext: 'Spazio successivo',
  pdfInkZoomClose: 'Chiudi scrittura ingrandita',
} as const satisfies Record<keyof typeof zh, string>
