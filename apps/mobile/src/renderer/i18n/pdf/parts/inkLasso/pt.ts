import type { zh } from './zh'

export const pt = {
  pdfInkLassoHint:
    'Contorne a escrita com a caneta para mover, redimensionar, girar, mudar a cor ou copiar',
  pdfInkLassoMenu: 'Escrita selecionada',
  pdfInkLassoFrame: 'Seleção, arraste para mover',
  pdfInkLassoResize: 'Redimensionar',
  pdfInkLassoRotate: 'Girar',
  pdfInkLassoCopy: 'Copiar',
  pdfInkLassoCut: 'Recortar',
  pdfInkLassoPaste: 'Colar',
  pdfInkLassoDelete: 'Excluir',
  pdfInkLassoCopied: 'Copiado',
  pdfInkLassoHasReplies: 'A escrita com respostas só pode ser movida ou excluída inteira',
} as const satisfies Record<keyof typeof zh, string>
