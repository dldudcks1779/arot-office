import type { zh } from './zh'

export const de = {
  pageGrid: 'Seitenraster',
  pageGridTip:
    'Alle Seiten im Raster anzeigen. Doppelklicken oder Enter drücken, um eine Seite zu öffnen, oder Esc zum Schließen.',
  pageGridCount: '{total} Seiten',
  pageGridSelected: '{count} ausgewählt',
  pageGridSizeLabel: 'Miniaturgröße',
  pageGridSmaller: 'Kleiner',
  pageGridLarger: 'Größer',
  pageGridClose: 'Zur Leseansicht',
  pageGridPageLabel: 'Seite {page}',
} satisfies Record<keyof typeof zh, string>
