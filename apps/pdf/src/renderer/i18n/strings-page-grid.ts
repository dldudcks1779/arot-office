import { createI18n, defineStrings } from '@genoffice/i18n'
import { zh } from './page-grid/zh'
import { en } from './page-grid/en'
import { ja } from './page-grid/ja'
import { ko } from './page-grid/ko'
import { fr } from './page-grid/fr'
import { de } from './page-grid/de'
import { es } from './page-grid/es'
import { th } from './page-grid/th'
import { id } from './page-grid/id'
import { ru } from './page-grid/ru'
import { ar } from './page-grid/ar'
import { pt } from './page-grid/pt'
import { it } from './page-grid/it'
import { pl } from './page-grid/pl'
import { cs } from './page-grid/cs'
import { nl } from './page-grid/nl'
import { ms } from './page-grid/ms'
import { he } from './page-grid/he'
import { hi } from './page-grid/hi'
import { zhTW } from './page-grid/zh-TW'
import { vi } from './page-grid/vi'
import { tr } from './page-grid/tr'

/** Copy for the PDF editor's Page Grid overview mode */
export const pageGridStrings = defineStrings({
  zh,
  en,
  ja,
  ko,
  fr,
  de,
  es,
  th,
  id,
  ru,
  ar,
  pt,
  it,
  pl,
  cs,
  nl,
  ms,
  he,
  hi,
  'zh-TW': zhTW,
  vi,
  tr,
})

export type PageGridStringKey = keyof typeof zh

export const pageGridText = createI18n(pageGridStrings)
