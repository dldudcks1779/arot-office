import { defineStrings } from '@genoffice/i18n'
import { notices } from '../../shared/i18n/notices'
import { zh } from './app/zh'
import { en } from './app/en'
import { ja } from './app/ja'
import { ko } from './app/ko'
import { fr } from './app/fr'
import { de } from './app/de'
import { es } from './app/es'
import { th } from './app/th'
import { id } from './app/id'
import { ru } from './app/ru'
import { ar } from './app/ar'
import { pt } from './app/pt'
import { it } from './app/it'
import { pl } from './app/pl'
import { cs } from './app/cs'
import { nl } from './app/nl'
import { ms } from './app/ms'
import { he } from './app/he'
import { hi } from './app/hi'
import { zhTW } from './app/zh-TW'
import { vi } from './app/vi'
import { tr } from './app/tr'

/** Everything the page of voice notes says. */
export const strings = defineStrings({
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
