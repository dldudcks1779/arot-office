import type { zh } from './zh'

export const ja = {
  pdfInkEraserMode: '消し方',
  pdfInkEraserModeStroke: '線ごと',
  pdfInkEraserModePart: '部分',
  pdfInkEraserFilter: '消すもの',
  pdfInkEraserFilterAll: 'すべて',
  pdfInkEraserFilterPen: 'ペンのみ',
  pdfInkEraserFilterHighlighter: '蛍光ペンのみ',
  pdfInkEraserMemoSkipped: 'メモ付きの蛍光ペンはタップして消してください',
  pdfInkEraserRepliedWhole: '返信のある手書きは丸ごと削除されます',
} as const satisfies Record<keyof typeof zh, string>
