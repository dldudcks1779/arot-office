import type { zh } from './zh'

export const en = {
  pdfInkEraserMode: 'How it erases',
  pdfInkEraserModeStroke: 'Whole strokes',
  pdfInkEraserModePart: 'Parts',
  pdfInkEraserFilter: 'What to erase',
  pdfInkEraserFilterAll: 'Everything',
  pdfInkEraserFilterPen: 'Pens only',
  pdfInkEraserFilterHighlighter: 'Highlighters only',
  pdfInkEraserMemoSkipped: 'To erase a highlight with a memo, tap it',
  pdfInkEraserRepliedWhole: 'Handwriting with replies is always deleted whole',
} as const satisfies Record<keyof typeof zh, string>
