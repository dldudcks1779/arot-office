import type { zh } from './zh'

export const ru = {
  imagePagesAdded: 'Добавлено и сохранено страниц из изображений: {n}',
  imagePagesSkipped: 'Пропущено нечитаемых изображений: {n}',
  imagePagesNone:
    'Среди перетащенных файлов нет изображений, которые можно сделать страницей (JPG, PNG, WebP, GIF, BMP).',
} satisfies Record<keyof typeof zh, string>
