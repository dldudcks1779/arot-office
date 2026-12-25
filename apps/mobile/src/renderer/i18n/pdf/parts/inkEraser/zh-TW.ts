import type { zh } from './zh'

export const zhTW = {
  pdfInkEraserMode: '擦除方式',
  pdfInkEraserModeStroke: '整筆',
  pdfInkEraserModePart: '局部',
  pdfInkEraserFilter: '擦除對象',
  pdfInkEraserFilterAll: '全部',
  pdfInkEraserFilterPen: '僅筆跡',
  pdfInkEraserFilterHighlighter: '僅螢光筆',
  pdfInkEraserMemoSkipped: '帶備註的螢光筆請點按後刪除',
  pdfInkEraserRepliedWhole: '附有回覆的筆跡會整體刪除',
} as const satisfies Record<keyof typeof zh, string>
