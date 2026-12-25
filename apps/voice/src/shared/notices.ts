/** What the recorder has to say, in the words of a person. */
import type { Notice } from '@genoffice/voice-recorder'
import type { notices } from './i18n/notices'

export interface Message {
  title: string
  body: string
}
export type NoticeText = keyof typeof notices.zh
type Say = (key: NoticeText, params?: Record<string, string>) => string

export const inMinutes = (ms: number): string => String(Math.max(1, Math.round(ms / 60_000)))

export function noticeMessage(notice: Notice, t: Say): Message {
  switch (notice.type) {
    case 'ask-after-break':
      return {
        title: t('noticeAskBreak', { minutes: inMinutes(notice.lengthMs) }),
        body: t('noticeAskBreakBody'),
      }
    case 'ask-after-sleep':
      return { title: t('noticeAskSleep'), body: t('noticeAskSleepBody') }
    case 'switched':
      return { title: t('noticeSwitched'), body: notice.device.name }
    case 'no-microphone':
      return { title: t('noticeNoMicrophone'), body: t('noticeNoMicrophoneBody') }
    case 'microphone-not-allowed':
      return { title: t('noticeNotAllowed'), body: t('noticeNotAllowedBody') }
    case 'not-recording':
      return { title: t('noticeNotRecording'), body: t('noticeNotRecordingBody') }
    case 'no-sound':
      return { title: t('noticeNoSound'), body: t('noticeNoSoundBody') }
    case 'no-speech':
      return { title: t('noticeNoSpeech'), body: t('noticeNoSpeechBody') }
    case 'paused-long':
      return { title: t('noticePausedLong'), body: t('noticePausedLongBody') }
    case 'disk-low':
      return { title: t('noticeDiskLow'), body: t('noticeDiskLowBody') }
    case 'cannot-write':
      return { title: t('noticeCannotWrite'), body: t('noticeCannotWriteBody') }
  }
}
