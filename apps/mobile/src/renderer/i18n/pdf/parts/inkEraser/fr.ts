import type { zh } from './zh'

export const fr = {
  pdfInkEraserMode: 'Mode de gomme',
  pdfInkEraserModeStroke: 'Traits entiers',
  pdfInkEraserModePart: 'Parties',
  pdfInkEraserFilter: 'À effacer',
  pdfInkEraserFilterAll: 'Tout',
  pdfInkEraserFilterPen: 'Stylos seulement',
  pdfInkEraserFilterHighlighter: 'Surligneurs seulement',
  pdfInkEraserMemoSkipped: 'Touchez un surlignage avec note pour le supprimer',
  pdfInkEraserRepliedWhole: 'L’écriture qui a reçu des réponses est toujours supprimée en entier',
} as const satisfies Record<keyof typeof zh, string>
