import type { zh } from './zh'

export const cs = {
  pdfInkEraserMode: 'Způsob mazání',
  pdfInkEraserModeStroke: 'Celé tahy',
  pdfInkEraserModePart: 'Části',
  pdfInkEraserFilter: 'Co mazat',
  pdfInkEraserFilterAll: 'Vše',
  pdfInkEraserFilterPen: 'Jen pera',
  pdfInkEraserFilterHighlighter: 'Jen zvýrazňovače',
  pdfInkEraserMemoSkipped: 'Zvýraznění s poznámkou smažete klepnutím na něj',
  pdfInkEraserRepliedWhole: 'Rukopis s odpověďmi se maže vždy celý',
} as const satisfies Record<keyof typeof zh, string>
