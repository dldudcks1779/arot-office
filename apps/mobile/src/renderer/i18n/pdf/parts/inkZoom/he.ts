import type { zh } from './zh'

export const he = {
  pdfInkZoomBar: 'כלי כתיבה מוגדלת',
  pdfInkZoomTitle: 'כתיבה מוגדלת · {zoom}×',
  pdfInkZoomStrip: 'רצועת כתיבה. מה שכותבים כאן נכנס מוקטן למסגרת שבדף',
  pdfInkZoomBox: 'מסגרת מוגדלת, גררו כדי להזיז',
  pdfInkZoomResize: 'שינוי גודל המסגרת',
  pdfInkZoomNext: 'המקום הבא',
  pdfInkZoomClose: 'סגירת כתיבה מוגדלת',
} as const satisfies Record<keyof typeof zh, string>
