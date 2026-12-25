import { createI18n, defineStrings, type Lang, type Params } from '@genoffice/i18n'
import { zh } from './mobile-store/zh'
import { en } from './mobile-store/en'
import { ja } from './mobile-store/ja'
import { ko } from './mobile-store/ko'
import { fr } from './mobile-store/fr'
import { de } from './mobile-store/de'
import { es } from './mobile-store/es'
import { th } from './mobile-store/th'
import { id } from './mobile-store/id'
import { ru } from './mobile-store/ru'
import { ar } from './mobile-store/ar'
import { pt } from './mobile-store/pt'
import { it } from './mobile-store/it'
import { pl } from './mobile-store/pl'
import { cs } from './mobile-store/cs'
import { nl } from './mobile-store/nl'
import { ms } from './mobile-store/ms'
import { he } from './mobile-store/he'
import { hi } from './mobile-store/hi'
import { zhTW } from './mobile-store/zh-TW'
import { vi } from './mobile-store/vi'
import { tr } from './mobile-store/tr'

/**
 * Home card and Settings → About row for the phone app (decision 0231).
 * Sharded per language; `zh` defines the key set.
 */
export const mobileStoreStrings = defineStrings({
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

export type MobileStoreStringKey = keyof typeof zh

const translate = createI18n(mobileStoreStrings)

export function mobileStoreText(lang: Lang, key: MobileStoreStringKey, params?: Params): string {
  return translate(lang, key, params)
}
