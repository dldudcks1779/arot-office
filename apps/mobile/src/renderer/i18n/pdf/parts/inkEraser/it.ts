import type { zh } from './zh'

export const it = {
  pdfInkEraserMode: 'Modalità gomma',
  pdfInkEraserModeStroke: 'Tratti interi',
  pdfInkEraserModePart: 'Parti',
  pdfInkEraserFilter: 'Cosa cancellare',
  pdfInkEraserFilterAll: 'Tutto',
  pdfInkEraserFilterPen: 'Solo penne',
  pdfInkEraserFilterHighlighter: 'Solo evidenziatori',
  pdfInkEraserMemoSkipped: 'Tocca un’evidenziazione con nota per eliminarla',
  pdfInkEraserRepliedWhole: 'La scrittura con risposte viene sempre eliminata per intero',
} as const satisfies Record<keyof typeof zh, string>
