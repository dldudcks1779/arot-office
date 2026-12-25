/** Texts the main process shows for voice notes. */
import { createI18n, defineStrings, getUiLang, type Params } from '@genoffice/i18n'
import { notices } from '../shared/i18n/notices'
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

const strings = defineStrings({
  zh: { ...zh, ...notices.zh },
  en: { ...en, ...notices.en },
  ja: { ...ja, ...notices.ja },
  ko: { ...ko, ...notices.ko },
  fr: { ...fr, ...notices.fr },
  de: { ...de, ...notices.de },
  es: { ...es, ...notices.es },
  th: { ...th, ...notices.th },
  id: { ...id, ...notices.id },
  ru: { ...ru, ...notices.ru },
  ar: { ...ar, ...notices.ar },
  pt: { ...pt, ...notices.pt },
  it: { ...it, ...notices.it },
  pl: { ...pl, ...notices.pl },
  cs: { ...cs, ...notices.cs },
  nl: { ...nl, ...notices.nl },
  ms: { ...ms, ...notices.ms },
  he: { ...he, ...notices.he },
  hi: { ...hi, ...notices.hi },
  'zh-TW': { ...zhTW, ...notices['zh-TW'] },
  vi: { ...vi, ...notices.vi },
  tr: { ...tr, ...notices.tr },
})
const translate = createI18n(strings)

export type MainText = keyof typeof strings.zh

export function tm(key: MainText, params?: Params): string {
  return translate(getUiLang(), key, params)
}
