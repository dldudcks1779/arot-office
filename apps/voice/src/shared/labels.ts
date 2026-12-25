/** The words a note does not hold itself, for a preview, for documents and for an AI. */
import { createI18n, type Lang, type Params } from '@genoffice/i18n'
import { noteToPlainText, type ExportLabels, type VoiceNote } from '@genoffice/voice-note'
import { labels } from './i18n/labels'

const translate = createI18n(labels)

/** A note that goes to others reads the same way as the screen it comes from. */
export function noteLabels(lang: Lang): Omit<ExportLabels, 'title'> {
  const t = (key: keyof typeof labels.zh, params?: Params) => translate(lang, key, params)
  return {
    speaker: (n) => t('speaker', { n }),
    gap: (lengthMs, reason) => {
      if (reason === 'append') return t('append')
      const minutes = Math.round(lengthMs / 60_000)
      const seconds = Math.max(1, Math.round(lengthMs / 1_000))
      const length = minutes > 0 ? t('minutes', { minutes }) : t('seconds', { seconds })
      return reason ? t('missingWhy', { length, why: t(reason) }) : t('missing', { length })
    },
    itemsHeading: t('items'),
    mark: t('mark'),
    memo: t('memo'),
    table: {
      transcript: t('transcript'),
      start: t('columnStart'),
      end: t('columnEnd'),
      speaker: t('columnSpeaker'),
      text: t('columnText'),
      time: t('columnTime'),
      kind: t('columnKind'),
      content: t('columnContent'),
    },
  }
}

/** Everything that was written down, for somebody who looks at the file without opening it. */
export const noteAsText = (note: VoiceNote, lang: Lang): string =>
  noteToPlainText(note, noteLabels(lang), { speakers: true, times: true, items: true })
