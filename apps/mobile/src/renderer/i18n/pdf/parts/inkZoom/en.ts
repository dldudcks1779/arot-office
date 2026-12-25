import type { zh } from './zh'

export const en = {
  pdfInkZoomBar: 'Zoom writing tools',
  pdfInkZoomTitle: 'Zoom writing · {zoom}×',
  pdfInkZoomStrip: 'Writing strip. What you write here goes into the box on the page, smaller',
  pdfInkZoomBox: 'Zoomed box, drag to move',
  pdfInkZoomResize: 'Resize the box',
  pdfInkZoomNext: 'Next spot',
  pdfInkZoomClose: 'Close zoom writing',
} as const satisfies Record<keyof typeof zh, string>
