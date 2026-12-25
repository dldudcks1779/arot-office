import type { zh } from './zh'

export const id = {
  pdfInkEraserMode: 'Cara menghapus',
  pdfInkEraserModeStroke: 'Goresan utuh',
  pdfInkEraserModePart: 'Sebagian',
  pdfInkEraserFilter: 'Yang dihapus',
  pdfInkEraserFilterAll: 'Semua',
  pdfInkEraserFilterPen: 'Pena saja',
  pdfInkEraserFilterHighlighter: 'Stabilo saja',
  pdfInkEraserMemoSkipped: 'Ketuk sorotan bercatatan untuk menghapusnya',
  pdfInkEraserRepliedWhole: 'Tulisan tangan yang memiliki balasan selalu dihapus utuh',
} as const satisfies Record<keyof typeof zh, string>
