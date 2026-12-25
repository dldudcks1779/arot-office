import { defineStrings } from '@genoffice/i18n'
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
import { aiStrings } from './strings-ai'

/** User-visible strings of the image editor's page. */
export const strings = defineStrings({
  zh: { ...zh, ...aiStrings.zh },
  en: { ...en, ...aiStrings.en },
  ja: { ...ja, ...aiStrings.ja },
  ko: { ...ko, ...aiStrings.ko },
  fr: { ...fr, ...aiStrings.fr },
  de: { ...de, ...aiStrings.de },
  es: { ...es, ...aiStrings.es },
  th: { ...th, ...aiStrings.th },
  id: { ...id, ...aiStrings.id },
  ru: { ...ru, ...aiStrings.ru },
  ar: { ...ar, ...aiStrings.ar },
  pt: { ...pt, ...aiStrings.pt },
  it: { ...it, ...aiStrings.it },
  pl: { ...pl, ...aiStrings.pl },
  cs: { ...cs, ...aiStrings.cs },
  nl: { ...nl, ...aiStrings.nl },
  ms: { ...ms, ...aiStrings.ms },
  he: { ...he, ...aiStrings.he },
  hi: { ...hi, ...aiStrings.hi },
  'zh-TW': { ...zhTW, ...aiStrings['zh-TW'] },
  vi: { ...vi, ...aiStrings.vi },
  tr: { ...tr, ...aiStrings.tr },
})
