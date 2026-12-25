import type { zh } from './zh'

export const pt = {
  pdfInkZoomBar: 'Ferramentas de escrita ampliada',
  pdfInkZoomTitle: 'Escrever ampliado · {zoom}×',
  pdfInkZoomStrip: 'Faixa de escrita. O que você escreve aqui entra menor na caixa da página',
  pdfInkZoomBox: 'Caixa ampliada, arraste para mover',
  pdfInkZoomResize: 'Redimensionar a caixa',
  pdfInkZoomNext: 'Próximo espaço',
  pdfInkZoomClose: 'Fechar escrita ampliada',
} as const satisfies Record<keyof typeof zh, string>
