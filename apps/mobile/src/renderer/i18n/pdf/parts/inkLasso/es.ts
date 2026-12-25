import type { zh } from './zh'

export const es = {
  pdfInkLassoHint:
    'Rodea la escritura con el lápiz para moverla, cambiar su tamaño, girarla, cambiarle el color o copiarla',
  pdfInkLassoMenu: 'Escritura seleccionada',
  pdfInkLassoFrame: 'Selección, arrastra para mover',
  pdfInkLassoResize: 'Cambiar tamaño',
  pdfInkLassoRotate: 'Girar',
  pdfInkLassoCopy: 'Copiar',
  pdfInkLassoCut: 'Cortar',
  pdfInkLassoPaste: 'Pegar',
  pdfInkLassoDelete: 'Eliminar',
  pdfInkLassoCopied: 'Copiado',
  pdfInkLassoHasReplies: 'La escritura con respuestas solo se puede mover o eliminar entera',
} as const satisfies Record<keyof typeof zh, string>
