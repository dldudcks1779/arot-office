// The mobile-only document tools (Markdown, the read-only kinds) name their steps in English for
// the transcript; the panel shows them in the app's language. The desktop's tools already do.
import { aiPanelText } from '@genoffice/ui'
import type { Lang } from '@genoffice/i18n'
import { translateMobile, type MobileStringKey } from '../i18n'

const NAMES: Readonly<Record<string, MobileStringKey>> = {
  // packages/mobile-bridge/src/markdown
  'Read Markdown document': 'aiStepRead',
  'Replace text': 'aiStepEdit',
  'Append content': 'aiStepAppend',
  'Update document': 'aiStepEdit',
  // ai/readOnlyDocSkill.ts
  'Listed parts': 'aiStepOutline',
  'Read a part': 'aiStepRead',
  'Searched the web': 'aiStepWeb',
}

/** `Read <host>` of the read-only kinds' read_url. */
const READ_PAGE = /^Read ([\w.-]+\.[a-z]{2,})$/i

export function stepName(lang: Lang, tool: string, summary: string): string {
  const key = NAMES[summary]
  if (key) return translateMobile(lang, key)
  const page = READ_PAGE.exec(summary)
  if (page) return `${translateMobile(lang, 'aiStepPage')} (${page[1]})`
  // a step that failed before it had a name carries the tool's own
  return summary === tool ? aiPanelText(lang, 'workFailed') : summary
}
