import { createI18n, defineStrings, type Lang, type Params } from '@genoffice/i18n'
import { zh } from './voice/zh'
import { en } from './voice/en'
import { ja } from './voice/ja'
import { ko } from './voice/ko'
import { fr } from './voice/fr'
import { de } from './voice/de'
import { es } from './voice/es'
import { th } from './voice/th'
import { id } from './voice/id'
import { ru } from './voice/ru'
import { ar } from './voice/ar'
import { pt } from './voice/pt'
import { it } from './voice/it'
import { pl } from './voice/pl'
import { cs } from './voice/cs'
import { nl } from './voice/nl'
import { ms } from './voice/ms'
import { he } from './voice/he'
import { hi } from './voice/hi'
import { zhTW } from './voice/zh-TW'
import { vi } from './voice/vi'
import { tr } from './voice/tr'

/** What the shell says about recordings. */
const strings = defineStrings({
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
const translate = createI18n(strings)

export type VoiceStringKey = keyof typeof strings.zh

export const voiceText = (lang: Lang, key: VoiceStringKey, params?: Params): string =>
  translate(lang, key, params)
