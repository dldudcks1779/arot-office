import type { zh } from './zh'

export const es = {
  pdfInkEraserMode: 'Modo de borrado',
  pdfInkEraserModeStroke: 'Trazos enteros',
  pdfInkEraserModePart: 'Partes',
  pdfInkEraserFilter: 'Qué borrar',
  pdfInkEraserFilterAll: 'Todo',
  pdfInkEraserFilterPen: 'Solo lápices',
  pdfInkEraserFilterHighlighter: 'Solo resaltadores',
  pdfInkEraserMemoSkipped: 'Toca un resaltado con nota para eliminarlo',
  pdfInkEraserRepliedWhole: 'La escritura con respuestas siempre se elimina entera',
} as const satisfies Record<keyof typeof zh, string>
