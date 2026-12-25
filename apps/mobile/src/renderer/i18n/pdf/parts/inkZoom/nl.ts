import type { zh } from './zh'

export const nl = {
  pdfInkZoomBar: 'Hulpmiddelen voor vergroot schrijven',
  pdfInkZoomTitle: 'Vergroot schrijven · {zoom}×',
  pdfInkZoomStrip: 'Schrijfstrook. Wat u hier schrijft, komt verkleind in het kader op de pagina',
  pdfInkZoomBox: 'Vergroot kader, sleep om te verplaatsen',
  pdfInkZoomResize: 'Formaat van kader wijzigen',
  pdfInkZoomNext: 'Volgende plek',
  pdfInkZoomClose: 'Vergroot schrijven sluiten',
} as const satisfies Record<keyof typeof zh, string>
