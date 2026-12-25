import type { zh } from './zh'

export const en = {
  pdfInkLassoHint:
    'Draw around handwriting with the pen to move, resize, rotate, recolor or copy it',
  pdfInkLassoMenu: 'Selected handwriting',
  pdfInkLassoFrame: 'Selection, drag to move',
  pdfInkLassoResize: 'Resize',
  pdfInkLassoRotate: 'Rotate',
  pdfInkLassoCopy: 'Copy',
  pdfInkLassoCut: 'Cut',
  pdfInkLassoPaste: 'Paste',
  pdfInkLassoDelete: 'Delete',
  pdfInkLassoCopied: 'Copied',
  pdfInkLassoHasReplies: 'Handwriting with replies can only be moved or deleted whole',
} as const satisfies Record<keyof typeof zh, string>
