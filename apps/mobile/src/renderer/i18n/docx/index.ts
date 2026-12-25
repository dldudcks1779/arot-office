import { docxEditorStrings } from './editor'
import { docxReadStrings } from './read'
import { docxSaveStrings } from './save'
import { docxUiStrings } from './ui'

// Word (docx) track: the four parts' bundles merged per language. Each part owns only its own file.
type Lang = keyof typeof docxReadStrings
const merged = (lang: Lang) => ({
  ...docxReadStrings[lang],
  ...docxEditorStrings[lang],
  ...docxSaveStrings[lang],
  ...docxUiStrings[lang],
})

export const docxStrings = {
  zh: merged('zh'),
  en: merged('en'),
  ja: merged('ja'),
  ko: merged('ko'),
  fr: merged('fr'),
  de: merged('de'),
  es: merged('es'),
  th: merged('th'),
  id: merged('id'),
  ru: merged('ru'),
  ar: merged('ar'),
  pt: merged('pt'),
  it: merged('it'),
  pl: merged('pl'),
  cs: merged('cs'),
  nl: merged('nl'),
  ms: merged('ms'),
  he: merged('he'),
  hi: merged('hi'),
  'zh-TW': merged('zh-TW'),
  vi: merged('vi'),
  tr: merged('tr'),
}
