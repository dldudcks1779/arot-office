import { formatNoteTime } from '@genoffice/voice-note'
import type { RecorderNews } from '@genoffice/mobile-bridge/voice'
import { lengthText, type Say } from '../format'
import { NOTICES } from './RecordScreen'

/** What the recorder told in words, for places that do not ask its question. `fromMs`: where the recording begins in its note. */
export function noticeText(notice: RecorderNews, fromMs: number, t: Say): string {
  if (notice.type === 'ask-after-break') {
    const time = formatNoteTime(fromMs + notice.confirmFromMs)
    return t('voiceAskBreak', { time, length: lengthText(notice.lengthMs, t) })
  }
  if (notice.type === 'finished') {
    return t(notice.reason === 'disk' ? 'voiceEndedDisk' : 'voiceBrokeOffTitle')
  }
  return t(NOTICES[notice.type], notice.type === 'switched' ? { name: notice.device.name } : {})
}
