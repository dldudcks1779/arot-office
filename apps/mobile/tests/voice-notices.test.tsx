import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RecorderNotice } from '@genoffice/mobile-bridge/voice'
import { SYSTEM_BACK } from '../src/renderer/shell/backStack'
import {
  beginAnew,
  byId,
  command,
  openApp,
  phone,
  press,
  putAway,
  record,
  recorded,
  settle,
  text,
  until,
} from './helpers/voiceApp'

// What the recorder has to tell reaches the person on every screen of the app, once.
vi.mock('../src/renderer/editors/voice/released', () => ({ hasVoiceNotes: true }))

beforeEach(beginAnew)
afterEach(() => {
  vi.restoreAllMocks()
  putAway()
})

const NO_SOUND = '마이크에서 소리가 들어오지 않습니다.'
const DISK_LOW = '저장 공간이 거의 찼습니다.'
const DISK_FULL = '저장 공간이 다 차서 녹음을 마쳤습니다'
const BROKE_OFF = '녹음이 끊겼습니다'
const toast = () => byId('mobile-toast')?.textContent ?? ''
const tell = (notice: RecorderNotice) => act(async () => phone.notify(notice))
const systemBack = () =>
  act(async () => void (window as unknown as Record<string, () => boolean>)[SYSTEM_BACK]!())
const turn = async (visibility: 'visible' | 'hidden') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visibility)
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
}

/** Every toast that is shown from now on. */
function watchToasts(): () => string[] {
  const seen = new Set<string>()
  const watch = new MutationObserver(() => {
    if (toast()) seen.add(toast())
  })
  watch.observe(document.body, { childList: true, subtree: true, characterData: true })
  return () => [...seen]
}

/** It records, and the person is on another screen. */
async function recordAndLeave(): Promise<void> {
  await openApp()
  await record(5_000)
  await systemBack()
  await until(() => byId('voice-home-recording'))
}

describe('a microphone that gives no sound', () => {
  it('can be left for another one from the notice that says so', async () => {
    await openApp()
    await record(12_000)
    const others = [
      { id: 'wired', name: '유선 이어폰' },
      { id: 'buds', name: '무선 이어폰' },
    ]
    const now = (change: Parameters<typeof phone.record>[1]) =>
      act(async () => phone.record(12_000, change))
    await now({ noSound: true, others, pick: null })
    await tell({ type: 'no-sound' })
    await until(() => text().includes('다른 마이크 써 보기'))
    await press('무선 이어폰')
    expect(command('mobile_voice_send').at(-1)!.args.request).toEqual({
      type: 'pick',
      device: 'buds',
    })
    await until(() => text().includes('무선 이어폰 확인 중입니다. 말해 보세요.'))
    const button = (name: string) =>
      [...document.querySelectorAll('button')].find((one) => one.textContent === name)!
    expect([button('무선 이어폰').disabled, button('유선 이어폰').disabled]).toEqual([true, false])

    await now({ pick: { device: others[1]!, silent: true } })
    await until(() => text().includes('무선 이어폰에서도 소리가 들어오지 않습니다.'))
    expect(button('무선 이어폰').disabled).toBe(false)
    await now({ noSound: false, others: [], pick: null, notices: [], microphone: others[0]! })
    await until(() => !text().includes('다른 마이크 써 보기'))
    expect(text()).toContain('유선 이어폰')
  })
})

describe('a notice of the recorder', () => {
  it('comes over an open document, one after the other, and is not said again', async () => {
    // A saved note is the document; its screen shows nothing of another recording.
    await openApp()
    await recorded()
    await press('voice-settle-save')
    await until(() => phone.documents.get('saved')?.bytes)
    await press('editor-back-btn')
    await until(() => byId('mobile-home-screen'))
    await record(5_000)
    await systemBack()
    await press(document.querySelector('[data-testid="home-recent-list"] button')!)
    await until(() => byId('editor-header'))
    expect(byId('voice-finish')).toBeNull()

    await tell({ type: 'no-sound' })
    await until(() => toast().includes(NO_SOUND))
    await tell({ type: 'disk-low' })
    // The first one keeps its time.
    await settle(300)
    expect(toast()).toContain(NO_SOUND)
    await until(() => toast().includes(DISK_LOW))
    await until(() => toast() === '')
    await act(async () => phone.record(9_000))
    await settle(300)
    expect(toast()).toBe('')
  })

  it('stands on the home as long as it is true', async () => {
    await recordAndLeave()
    await tell({ type: 'no-sound' })
    const line = () => byId('voice-home-recording')!.textContent!
    await until(() => line().includes(NO_SOUND))
    expect(line()).toContain('녹음 중')
    await act(async () => phone.record(6_000, { notices: [] }))
    await until(() => !line().includes(NO_SOUND))
  })

  it('is no toast on the recording screen, but the recorder is not told that anybody saw it', async () => {
    await openApp()
    await record(5_000)
    await tell({ type: 'no-sound' })
    await until(() => text().includes(NO_SOUND))
    await act(async () => phone.record(6_000))
    await settle(300)
    expect(toast()).toBe('')
    // The phone may lie on a table with this screen lit. The recorder posts it when the app is left.
    expect(command('mobile_voice_send')).toEqual([])
    await tell({ type: 'disk-low' })
    await until(() => text().includes(DISK_LOW))
    // Nor does it come after the person has gone on to another screen.
    await systemBack()
    await until(() => byId('voice-home-recording'))
    await settle(300)
    expect(toast()).toBe('')
  })

  it('says on every screen that another microphone records', async () => {
    await openApp()
    await record(5_000)
    await tell({ type: 'switched', device: { id: 'headset', name: '이어폰' } })
    await until(() => toast().includes('다른 마이크로 녹음합니다: 이어폰'))
  })

  it('is not told any more once its recording is over', async () => {
    const switched = { type: 'switched', device: { id: 'headset', name: '이어폰' } } as const
    await recordAndLeave()
    for (const end of ['finish', 'breakOff'] as const) {
      // The earphones run out while the app is behind, and [Finish] in the notification ends it.
      await turn('hidden')
      await tell(switched)
      await settle(100)
      await act(async () => phone[end]())
      await until(() => !byId('voice-home-recording'))
      await turn('visible')
      await settle(300)
      expect(toast(), end).toBe('')
      if (end === 'finish') {
        await record(5_000)
        await systemBack()
        await until(() => byId('voice-home-recording'))
        expect(toast()).toBe('')
      }
    }
  })

  it('is told of the recording that runs, not of one that ended before it', async () => {
    await recordAndLeave()
    await turn('hidden')
    await act(async () => {
      // Both come with one answer: the end of the last one, and what this one has to tell.
      phone.news.push({ type: 'switched', device: { id: 'headset', name: '이어폰' } })
      phone.news.push({ type: 'finished', reason: 'person', complete: true })
      phone.notify({ type: 'no-sound' })
    })
    await settle(100)
    await turn('visible')
    await until(() => toast() !== '')
    expect(toast()).toContain(NO_SOUND)
  })

  it.each(['android', 'ios'] as const)('says once why a recording ended (%s)', async (platform) => {
    phone.platform = platform
    await recordAndLeave()
    // The warning is about a recording that is over now.
    await turn('hidden')
    await tell({ type: 'disk-low' })
    await act(async () => phone.finish('disk'))
    await until(() => !byId('voice-home-recording'))
    await settle(300)
    expect(toast()).toBe('')
    await turn('visible')
    await until(() => toast() === DISK_FULL)
    await until(() => toast() === '')
    await turn('hidden')
    await turn('visible')
    await settle(1_300)
    expect(toast()).toBe('')
    // Whoever missed it finds it at the recording.
    await until(() => byId('voice-home-unsaved'))
    expect(byId('voice-home-unsaved')!.textContent).toContain(DISK_FULL)
  })

  it('says at once why a recording ended, and not while the next one runs', async () => {
    await recordAndLeave()
    await tell({ type: 'switched', device: { id: 'headset', name: '이어폰' } })
    await until(() => toast().includes('이어폰'))
    await act(async () => phone.finish('other'))
    await until(() => !byId('voice-home-recording'))
    // It does not wait for the toast before it: that one is about a recording that is over.
    await settle(100)
    expect(toast()).toBe(BROKE_OFF)
    await record(1_000)
    const seen = watchToasts()
    expect(toast()).toBe('')
    await settle(6_000)
    expect(seen()).toEqual([])
  })

  it('leaves no toast about the recording on the question to save it', async () => {
    await openApp()
    await record(5_000)
    await tell({ type: 'switched', device: { id: 'headset', name: '이어폰' } })
    await until(() => toast().includes('이어폰'))
    await act(async () => phone.finish('disk'))
    await until(() => byId('voice-settle-why'))
    expect(toast()).toBe('')
  })

  it('says it in the question to save it, and no toast lies on the buttons there', async () => {
    await openApp()
    const seen = watchToasts()
    for (const [reason, said] of [
      ['disk', DISK_FULL],
      ['other', BROKE_OFF],
      ['system', BROKE_OFF],
    ] as const) {
      await record(5_000)
      await act(async () => phone.finish(reason))
      await until(() => byId('voice-settle'))
      expect(byId('voice-settle-why')?.textContent).toBe(said)
      await settle(300)
      await press('voice-settle-later')
      await press('editor-back-btn')
      await until(() => byId('mobile-home-screen'))
      await settle(300)
    }
    // The person has read it there.
    expect(seen()).toEqual([])
  })

  it('says nothing in the question when the person finished it', async () => {
    await openApp()
    await record(5_000)
    await act(async () => phone.finish('disk'))
    await until(() => byId('voice-settle-why'))
    await press('voice-settle-later')
    await press('editor-back-btn')
    await until(() => byId('mobile-home-screen'))
    await recorded()
    expect(byId('voice-settle-why')).toBeNull()
    expect(text()).not.toContain(DISK_FULL)
  })

  it.each(['nothing was recorded', 'the note cannot be opened', 'the person has left'])(
    'says it in a toast when the question does not come: %s',
    async (why) => {
      await openApp()
      await record(why === 'nothing was recorded' ? 0 : 5_000)
      if (why === 'the note cannot be opened') phone.refuse.set('mobile_voice_recover', 'failed')
      await act(async () => {
        phone.finish('disk')
        if (why === 'the person has left') {
          ;(window as unknown as Record<string, () => boolean>)[SYSTEM_BACK]!()
        }
      })
      await until(() => toast() === DISK_FULL)
      expect(byId('voice-settle')).toBeNull()
    },
  )

  it('has it in the question when the recording ended while nobody looked', async () => {
    await openApp()
    await record(5_000)
    await turn('hidden')
    await act(async () => phone.finish('disk'))
    await until(() => byId('voice-settle-why'))
    await turn('visible')
    await settle(300)
    expect(byId('voice-settle-why')?.textContent).toBe(DISK_FULL)
    expect(toast()).toBe('')
  })

  it('waits while nobody sees the app, and then comes only if it still holds', async () => {
    await recordAndLeave()
    await turn('hidden')
    await tell({ type: 'no-sound' })
    await tell({ type: 'disk-low' })
    await settle(300)
    expect(toast()).toBe('')
    await act(async () => phone.record(6_000, { notices: [{ type: 'disk-low' }] }))
    await settle()
    await turn('visible')
    await until(() => toast().includes(DISK_LOW))
  })
})
