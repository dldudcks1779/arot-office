import type { zh } from './zh'

export const en = {
  pageGrid: 'Page grid',
  pageGridTip:
    'View all pages in a grid. Double-click or press Enter to open a page, or press Esc to close.',
  pageGridCount: '{total} pages',
  pageGridSelected: '{count} selected',
  pageGridSizeLabel: 'Thumbnail size',
  pageGridSmaller: 'Smaller',
  pageGridLarger: 'Larger',
  pageGridClose: 'Return to reading view',
  pageGridPageLabel: 'Page {page}',
} satisfies Record<keyof typeof zh, string>
