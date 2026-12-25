import type { zh } from './zh'

export const ru = {
  pdfDropPagesAdded: 'Вставлено и сохранено страниц: {n}',
  pdfDropSkipped: 'Не удалось вставить файлов: {n}',
  pdfDropNone: 'Среди перетащенных файлов нет PDF или изображений, которые можно вставить.',
  pdfDropPwBody: '«{name}» защищён паролем. Введите пароль, чтобы вставить его страницы.',
  pdfDropPwSubmit: 'Вставить',
} satisfies Record<keyof typeof zh, string>
