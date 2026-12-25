import type { Lang } from '@genoffice/i18n'
import { languageName } from '../format'

/** The engine finds out by itself. */
export const AUTO = 'auto'

/** What the transcription model knows (`SPEECH_LANGUAGES` in `packages/speech/src/models.ts`). */
export const VOICE_LANGUAGES: readonly string[] = [
  'en',
  'fr',
  'de',
  'it',
  'es',
  'pt',
  'el',
  'nl',
  'pl',
  'zh',
  'ja',
  'ko',
  'vi',
  'ar',
]

/** With their names in the language of the app, which comes first when it is among them. */
export function languageChoices(lang: Lang): { value: string; label: string }[] {
  const own = lang.split('-')[0]!
  return VOICE_LANGUAGES.map((code) => ({ value: code, label: languageName(code, lang) })).sort(
    (a, b) =>
      Number(b.value === own) - Number(a.value === own) || a.label.localeCompare(b.label, lang),
  )
}
