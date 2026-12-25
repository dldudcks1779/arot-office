import { createI18n, defineStrings, getUiLang } from '@genoffice/i18n'
import { zh } from './i18n/zh'
import { en } from './i18n/en'
import { ja } from './i18n/ja'
import { ko } from './i18n/ko'
import { fr } from './i18n/fr'
import { de } from './i18n/de'
import { es } from './i18n/es'
import { th } from './i18n/th'
import { id } from './i18n/id'
import { ru } from './i18n/ru'
import { ar } from './i18n/ar'
import { pt } from './i18n/pt'
import { it } from './i18n/it'
import { pl } from './i18n/pl'
import { cs } from './i18n/cs'
import { nl } from './i18n/nl'
import { ms } from './i18n/ms'
import { he } from './i18n/he'
import { hi } from './i18n/hi'
import { zhTW } from './i18n/zh-TW'
import { vi } from './i18n/vi'
import { tr } from './i18n/tr'

/** Dialog texts of the main process. */
const translate = createI18n(
  defineStrings({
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
  }),
)

export function tm(key: keyof typeof zh): string {
  return translate(getUiLang(), key)
}
