import type { zh } from './zh'

export const ru = {
  pdfInkZoomBar: 'Инструменты письма с увеличением',
  pdfInkZoomTitle: 'Письмо с увеличением · {zoom}×',
  pdfInkZoomStrip: 'Полоса письма. Написанное здесь попадает уменьшенным в рамку на странице',
  pdfInkZoomBox: 'Увеличенная рамка, перетащите, чтобы переместить',
  pdfInkZoomResize: 'Изменить размер рамки',
  pdfInkZoomNext: 'Следующее место',
  pdfInkZoomClose: 'Закрыть письмо с увеличением',
} as const satisfies Record<keyof typeof zh, string>
