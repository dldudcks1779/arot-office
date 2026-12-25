import type { zh } from './zh'

export const pl = {
  pdfInkEraserMode: 'Sposób gumowania',
  pdfInkEraserModeStroke: 'Całe linie',
  pdfInkEraserModePart: 'Fragmenty',
  pdfInkEraserFilter: 'Co gumować',
  pdfInkEraserFilterAll: 'Wszystko',
  pdfInkEraserFilterPen: 'Tylko rysik',
  pdfInkEraserFilterHighlighter: 'Tylko zakreślacze',
  pdfInkEraserMemoSkipped: 'Aby usunąć zakreślenie z notatką, dotknij go',
  pdfInkEraserRepliedWhole: 'Pismo z odpowiedziami jest zawsze usuwane w całości',
} as const satisfies Record<keyof typeof zh, string>
