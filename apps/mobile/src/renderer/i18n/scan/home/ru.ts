import type { zh } from './zh'

export const ru = {
  scanHomeActionDocument: 'Документ',
  scanHomeActionBook: 'Книга',
  scanHomeActionPhotos: 'Импорт из фото',
  scanHomeDraftsHeading: 'Незавершённые сканы',
  scanHomeDraftPages: '{n} стр.',
  scanHomeDraftExported: 'Экспортировано',
  scanHomeDraftMenu: 'Меню для {name}',
  scanHomeDraftDelete: 'Удалить',
  scanHomeDraftDeleteConfirm: 'Удалить «{name}» навсегда? Это действие нельзя отменить.',
  scanHomeDraftDeletedToast: 'Набор сканов удалён.',
  scanHomeEmptyTitle: 'Нет незавершённых сканов.',
  scanHomeEmptyBody:
    'Начните сканирование документа или импортируйте фото выше — черновики сохранятся здесь.',
  scanHomeMlKitDeclinedHint:
    'Уведомление сканера Google отклонено: «Документ» импортирует фото, а распознавание текста отключено.',
  scanStorageTitle: 'Незавершённые сканы',
  scanStorageSummary: '{count} наб. · {size}',
  scanStorageDeleteAll: 'Удалить все',
  scanStorageDeleteAllAria: 'Удалить все незавершённые сканы',
  scanStorageDeleteAllTitle: 'Удалить все незавершённые сканы?',
  scanStorageDeleteAllBody:
    'Навсегда удалит {count} сохранённых наборов сканов ({size}). Это действие нельзя отменить.',
  scanShortcutDisabledToast:
    'Включите «Инструменты PDF» в настройках, чтобы сканировать документы.',
  scanHomeDraftDeleteBusy: 'Нельзя удалить открытый или снимаемый набор сканов.',
  scanStorageDeleteAllPartial: 'Освобождено {size}. Оставлено {remaining} используемых наборов.',
  scanStorageDeleteAllBusy:
    'Нельзя удалить {remaining} наборов сканов, которые сейчас используются.',
} as const satisfies Record<keyof typeof zh, string>
