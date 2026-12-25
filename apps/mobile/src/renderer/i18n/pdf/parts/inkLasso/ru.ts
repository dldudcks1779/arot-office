import type { zh } from './zh'

export const ru = {
  pdfInkLassoHint:
    'Обведите рукописный текст пером, чтобы переместить, изменить размер, повернуть, перекрасить или скопировать его',
  pdfInkLassoMenu: 'Выделенный рукописный текст',
  pdfInkLassoFrame: 'Выделение, перетащите, чтобы переместить',
  pdfInkLassoResize: 'Изменить размер',
  pdfInkLassoRotate: 'Повернуть',
  pdfInkLassoCopy: 'Копировать',
  pdfInkLassoCut: 'Вырезать',
  pdfInkLassoPaste: 'Вставить',
  pdfInkLassoDelete: 'Удалить',
  pdfInkLassoCopied: 'Скопировано',
  pdfInkLassoHasReplies: 'Рукописный текст с ответами можно только переместить или удалить целиком',
} as const satisfies Record<keyof typeof zh, string>
