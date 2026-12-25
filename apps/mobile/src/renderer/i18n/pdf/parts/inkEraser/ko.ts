import type { zh } from './zh'

export const ko = {
  pdfInkEraserMode: '지우는 방식',
  pdfInkEraserModeStroke: '획 단위',
  pdfInkEraserModePart: '부분',
  pdfInkEraserFilter: '지울 것',
  pdfInkEraserFilterAll: '모두',
  pdfInkEraserFilterPen: '펜만',
  pdfInkEraserFilterHighlighter: '형광펜만',
  pdfInkEraserMemoSkipped: '메모가 달린 형광펜은 눌러서 지우세요',
  pdfInkEraserRepliedWhole: '답글이 달린 필기는 통째로 지워집니다',
} as const satisfies Record<keyof typeof zh, string>
