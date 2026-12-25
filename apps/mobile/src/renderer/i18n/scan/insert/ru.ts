import type { zh } from './zh'

export const ru = {
  scanInsertEntry: 'Сканировать и вставить',
  scanInsertTitle: 'Сканировать и вставить',
  scanInsertStartHint:
    'Отсканированные страницы вставляются в этот PDF, а временный скан удаляется при закрытии.',
  scanInsertAction: 'Вставить',
  scanInsertPageSizeHint:
    'Размер вставляемых страниц совпадает с предыдущей страницей (или следующей при вставке в начало).',
  scanInsertSheetCount: 'Вставить {n} отсканированных страниц.',
  scanInsertPreparing: 'Подготовка отсканированных страниц…',
  scanInsertFailed: 'Не удалось вставить отсканированные страницы.',
} as const satisfies Record<keyof typeof zh, string>
