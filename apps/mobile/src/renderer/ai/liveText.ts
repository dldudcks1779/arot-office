// What the panel shows of a reply while it is being written. A model thinking aloud before its
// next tool often does so in English, whatever the person writes; the steps already say what it
// is doing, so in a language with letters of its own such text waits until some of those come.
import type { Lang } from '@genoffice/i18n'

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const SCRIPTS: Partial<Record<Lang, RegExp>> = {
  ko: /\p{Script=Hangul}/u,
  ja: CJK,
  zh: CJK,
  'zh-TW': CJK,
  ru: /\p{Script=Cyrillic}/u,
  ar: /\p{Script=Arabic}/u,
  he: /\p{Script=Hebrew}/u,
  hi: /\p{Script=Devanagari}/u,
  th: /\p{Script=Thai}/u,
}

/** Whether a reply under way may be shown: a finished one always is. */
export function inAppScript(text: string, lang: Lang): boolean {
  return SCRIPTS[lang]?.test(text) ?? true
}
