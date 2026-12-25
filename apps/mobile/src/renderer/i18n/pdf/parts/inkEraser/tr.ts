import type { zh } from './zh'

export const tr = {
  pdfInkEraserMode: 'Silme biçimi',
  pdfInkEraserModeStroke: 'Tüm çizgiler',
  pdfInkEraserModePart: 'Parçalar',
  pdfInkEraserFilter: 'Silinecekler',
  pdfInkEraserFilterAll: 'Hepsi',
  pdfInkEraserFilterPen: 'Yalnızca kalemler',
  pdfInkEraserFilterHighlighter: 'Yalnızca vurgulayıcılar',
  pdfInkEraserMemoSkipped: 'Notlu vurguyu silmek için ona dokunun',
  pdfInkEraserRepliedWhole: 'Yanıtı olan el yazısı her zaman tamamen silinir',
} as const satisfies Record<keyof typeof zh, string>
