import type { zh } from './zh'

export const de = {
  pdfInkZoomBar: 'Werkzeuge für vergrößertes Schreiben',
  pdfInkZoomTitle: 'Vergrößert schreiben · {zoom}×',
  pdfInkZoomStrip:
    'Schreibfeld. Was Sie hier schreiben, kommt verkleinert in den Rahmen auf der Seite',
  pdfInkZoomBox: 'Vergrößerter Rahmen, zum Verschieben ziehen',
  pdfInkZoomResize: 'Rahmengröße ändern',
  pdfInkZoomNext: 'Nächste Stelle',
  pdfInkZoomClose: 'Vergrößertes Schreiben schließen',
} as const satisfies Record<keyof typeof zh, string>
