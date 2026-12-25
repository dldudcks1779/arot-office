import type { zh } from './zh'

export const pt = {
  pdfInkEraserMode: 'Modo de apagar',
  pdfInkEraserModeStroke: 'Traços inteiros',
  pdfInkEraserModePart: 'Partes',
  pdfInkEraserFilter: 'O que apagar',
  pdfInkEraserFilterAll: 'Tudo',
  pdfInkEraserFilterPen: 'Só canetas',
  pdfInkEraserFilterHighlighter: 'Só marcadores',
  pdfInkEraserMemoSkipped: 'Toque num destaque com nota para o eliminar',
  pdfInkEraserRepliedWhole: 'A escrita com respostas é sempre excluída inteira',
} as const satisfies Record<keyof typeof zh, string>
