import type { zh } from './zh'

export const ru = {
  scanBookTabSource: 'Исходник',
  scanBookKindLabel: 'Тип обработки',
  scanBookKindDocument: 'Документ',
  scanBookKindBook: 'Книга',
  scanBookLayoutLabel: 'Макет страницы',
  scanBookLayoutSingle: 'Одна страница',
  scanBookLayoutSpread: 'Разворот',
  scanBookOrderLabel: 'Порядок страниц',
  scanBookOrderLeftFirst: 'Сначала левая',
  scanBookOrderRightFirst: 'Сначала правая',
  scanBookFingerTitle: 'Удаление пальцев',
  scanBookFingerHint: 'Убирает пальцы, придерживающие края страницы.',
  scanBookSplitLabel: 'Линия разделения',
  scanBookSplitAdjust: 'Настроить линию разделения',
  scanBookSplitApply: 'Применить разделение',
  scanBookSplitReset: 'По центру',
  scanBookSplitHandleTop: 'Верхний маркер линии разделения',
  scanBookSplitHandleCenter: 'Центральный маркер линии разделения',
  scanBookSplitHandleBottom: 'Нижний маркер линии разделения',
  scanBookErrPermissionDenied:
    'Требуется доступ к камере. Разрешите доступ в настройках устройства.',
} as const satisfies Record<keyof typeof zh, string>
