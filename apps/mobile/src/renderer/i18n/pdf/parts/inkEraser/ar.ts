import type { zh } from './zh'

export const ar = {
  pdfInkEraserMode: 'طريقة المسح',
  pdfInkEraserModeStroke: 'الخطوط كاملة',
  pdfInkEraserModePart: 'أجزاء',
  pdfInkEraserFilter: 'ما يُمسح',
  pdfInkEraserFilterAll: 'الكل',
  pdfInkEraserFilterPen: 'الأقلام فقط',
  pdfInkEraserFilterHighlighter: 'أقلام التمييز فقط',
  pdfInkEraserMemoSkipped: 'لحذف تمييز عليه ملاحظة، المسه',
  pdfInkEraserRepliedWhole: 'الكتابة اليدوية التي عليها ردود تُحذف كاملةً',
} as const satisfies Record<keyof typeof zh, string>
