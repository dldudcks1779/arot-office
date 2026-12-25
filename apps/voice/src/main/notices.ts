/** System notifications about a recording: the person may be in another program. */
import type { Notice } from '@genoffice/voice-recorder'
import { noticeMessage, type Message } from '../shared/notices'
import { tm } from './i18n-main'

export const messageOf = (notice: Notice): Message => noticeMessage(notice, tm)

export const lostMessage = (): Message => ({ title: tm('noticeLost'), body: tm('noticeLostBody') })

export const maySleepMessage = (): Message => ({
  title: tm('noticeMaySleep'),
  body: tm('noticeMaySleepBody'),
})

export const diskFullMessage = (): Message => ({
  title: tm('noticeEndedDisk'),
  body: tm('noticeEndedBody'),
})
