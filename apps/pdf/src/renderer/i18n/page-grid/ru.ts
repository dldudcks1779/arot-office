import type { zh } from './zh'

export const ru = {
  pageGrid: 'Сетка страниц',
  pageGridTip:
    'Просмотр всех страниц в виде сетки. Дважды нажмите или нажмите Enter, чтобы открыть страницу, либо Esc для закрытия.',
  pageGridCount: 'Страниц: {total}',
  pageGridSelected: 'Выбрано: {count}',
  pageGridSizeLabel: 'Размер миниатюр',
  pageGridSmaller: 'Уменьшить',
  pageGridLarger: 'Увеличить',
  pageGridClose: 'Вернуться к чтению',
  pageGridPageLabel: 'Страница {page}',
} satisfies Record<keyof typeof zh, string>
