/** Texts the main process shows for the video editor, from the editor's one dictionary (`renderer/i18n/app`). */
import { createI18n, getUiLang, type Params } from '@genoffice/i18n'
import { appStrings } from '../renderer/i18n/strings-app'

const translate = createI18n(appStrings)

export function tv(key: keyof typeof appStrings.zh, params?: Params): string {
  return translate(getUiLang(), key, params)
}
