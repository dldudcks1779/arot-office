// @vitest-environment jsdom
/** The screens before, during and right after a recording, as a person meets them. */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../src/renderer/i18n/locale'
import App from '../src/renderer/App'
import { barsOf } from '../src/renderer/start/StartScreen'
import { WHY_NOT_OPENED } from '../src/renderer/start/why-not'
import type {
  LiveRecording,
  OpenSoundFailure,
  OpenSoundResult,
  SaveResult,
  VoiceApi,
  VoiceScreen,
} from '../src/shared/ipc'
import {
  fakeBrowser,
  FakePage,
  heardBegins,
  noteOf,
  noteScreenOf,
  pieceOf,
  recordingOf,
  statusOf,
  voicesOf,
} from './fake-page'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let page: FakePage
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  localStorage.clear()
  fakeBrowser()
  page = new FakePage()
  window.voiceApi = page.api as unknown as VoiceApi
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.useRealTimers()
})

async function show(screen: VoiceScreen): Promise<void> {
  page.screen = screen
  const app = createElement(App)
  await act(async () =>
    root.render(createElement(LocaleProvider, { initial: 'ko', children: app })),
  )
}
const say = (work: () => void): Promise<void> => act(async () => work())
const buttons = () => [...host.querySelectorAll('button')]
const button = (name: string): HTMLButtonElement => {
  const found = buttons().find((one) => (one.ariaLabel ?? one.textContent) === name)
  if (!found) throw new Error(`no button ${name}: ${buttons().map((one) => one.textContent)}`)
  return found
}
const has = (name: string) => buttons().some((one) => one.textContent === name)
const click = (name: string) => act(async () => button(name).click())
const dialog = () => host.querySelector('[role="dialog"]')
const key = (target: EventTarget, init: KeyboardEventInit): Promise<Event> =>
  act(async () => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    return event
  })

/** The lines of the notes; the last one is empty. */
const lines = () => [...host.querySelectorAll<HTMLTextAreaElement>('.vn-pad textarea')]
const noted = () => lines().map(({ value }) => value)
const write = (line: HTMLTextAreaElement, text: string): Promise<void> =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
    line.focus()
    set.call(line, text)
    line.dispatchEvent(new Event('input', { bubbles: true }))
  })
/** What a browser does with Enter, before the line would break. */
const enter = (line: HTMLTextAreaElement, shiftKey = false): Promise<Event> =>
  act(async () => {
    const init = { bubbles: true, cancelable: true }
    line.dispatchEvent(new KeyboardEvent('keydown', { ...init, key: 'Enter', shiftKey }))
    const event = new InputEvent('beforeinput', { ...init, inputType: 'insertLineBreak' })
    line.dispatchEvent(event)
    return event
  })

describe('the start screen', () => {
  it('opens the microphone only while it is looked at', async () => {
    await show({ screen: 'start', nothingRecorded: false })
    expect(page.api.startMeter).toHaveBeenCalledWith(null)
    const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await say(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(page.api.stopMeter).toHaveBeenCalledTimes(1)
    visible.mockRestore()
    await say(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(page.api.startMeter).toHaveBeenCalledTimes(2)
    await show({ screen: 'start', nothingRecorded: false })
    await act(async () => root.render(null))
    expect(page.api.stopMeter).toHaveBeenCalledTimes(2)
  })

  it('shows whether sound comes in, and records with what was chosen', async () => {
    await show({ screen: 'start', nothingRecorded: false })
    const usb = { id: 'b', name: 'USB 회의용 마이크' }
    await say(() => {
      page.meter({ type: 'microphones', microphones: [{ id: 'a', name: '내장' }, usb] })
      page.meter({ type: 'opened', microphone: { id: 'a', name: '내장' } })
      page.meter({ type: 'level', level: 0 })
    })
    expect(host.textContent).toContain('시스템 기본 마이크(내장)')
    expect(host.textContent).toContain('조용합니다')
    await say(() => page.meter({ type: 'level', level: 0.5 }))
    expect(host.textContent).toContain('소리가 들어오고 있습니다')
    expect(host.querySelectorAll('.vn-meter .on')).toHaveLength(barsOf(0.5))

    await act(async () => host.querySelector<HTMLButtonElement>('.gs-dd-btn')!.click())
    const option = [...host.querySelectorAll('[role="option"]')].find(
      (one) => one.textContent === usb.name,
    ) as HTMLElement
    await act(async () => option.click())
    expect(page.api.chooseMicrophone).toHaveBeenCalledWith('b')
    await click('녹음 시작')
    expect(page.api.record).toHaveBeenCalledWith({ microphone: 'b', language: 'auto' })
  })

  it('says why a recording did not start, and listens again', async () => {
    await show({ screen: 'start', nothingRecorded: false })
    page.api.record.mockResolvedValue({ ok: false, why: 'no-recorder' })
    await click('녹음 시작')
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('이음오피스를 다시 설치')
    expect(page.api.startMeter).toHaveBeenCalledTimes(2)
    expect(button('녹음 시작').disabled).toBe(false)
  })

  it('leads to the settings when the microphone may not be used', async () => {
    await show({ screen: 'start', nothingRecorded: false })
    await say(() => page.meter({ type: 'failed', why: 'not-allowed' }))
    await click('설정 열기')
    expect(page.api.openMicrophoneSettings).toHaveBeenCalled()
  })

  it('counts loudness in steps of two decibels', () => {
    expect([0, 0.001, 0.01, 0.1, 1].map(barsOf)).toEqual([0, 0, 4, 14, 24])
  })
})

describe('opening an audio file', () => {
  const START: VoiceScreen = { screen: 'start', nothingRecorded: false }
  /** Presses the button; what comes back ends it. */
  async function openSound(): Promise<(result: OpenSoundResult) => Promise<void>> {
    let end: (result: OpenSoundResult) => void
    page.api.openSound.mockReturnValue(new Promise((resolve) => (end = resolve)))
    await click('오디오 파일 열기')
    return (result) => act(async () => end(result))
  }

  it('shows how far it is, with the microphone closed, and then the note', async () => {
    localStorage.setItem('voice.language', 'ja')
    await show(START)
    const end = await openSound()
    expect(page.api.openSound).toHaveBeenCalledWith({ language: 'ja' })
    expect(button('녹음 시작').disabled).toBe(true)
    expect(button('오디오 파일 열기').disabled).toBe(true)
    expect(page.api.stopMeter).not.toHaveBeenCalled()

    await say(() => page.opening(null))
    expect(page.api.stopMeter).toHaveBeenCalledTimes(1)
    expect(host.querySelector('progress')!.hasAttribute('value')).toBe(false)
    await say(() => page.opening(0.43))
    expect(host.textContent).toContain('오디오 파일을 여는 중 43%')
    expect(host.querySelector('progress')!.value).toBe(0.43)
    expect(has('녹음 시작')).toBe(false)

    page.screen = noteScreenOf({ justRecorded: false })
    await say(page.reload)
    await end({ ok: true, damaged: false })
    expect(host.querySelector('.vn-text')).not.toBeNull()
    expect(host.textContent).not.toContain('일부를 읽지 못했습니다')
  })

  it('goes back to the choices when the person cancels', async () => {
    await show(START)
    const end = await openSound()
    await say(() => page.opening(0.1))
    await click('취소')
    expect(page.api.cancelOpenSound).toHaveBeenCalled()
    await end({ ok: false, why: 'canceled' })
    // What was still on its way is not shown any more.
    await say(() => page.opening(0.2))
    expect(button('녹음 시작').disabled).toBe(false)
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(page.api.startMeter).toHaveBeenCalledTimes(2)
  })

  it('has a sentence of its own for each reason a file does not open', async () => {
    await show(START)
    const said = new Set<string>()
    for (const why of Object.keys(WHY_NOT_OPENED) as OpenSoundFailure[]) {
      const end = await openSound()
      expect(host.querySelector('[role="alert"]')).toBeNull()
      await end({ ok: false, why })
      said.add(host.querySelector('[role="alert"]')!.textContent!)
    }
    expect(said.size).toBe(11)
    page.api.openSound.mockRejectedValue(new Error('EPIPE C:\\secret.m4a'))
    await click('오디오 파일 열기')
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(
      '파일을 열지 못했습니다. 다시 시도하세요.',
    )
  })

  it('says on the note that a part of the file is missing, and asks for the speech model', async () => {
    await show(START)
    const end = await openSound()
    page.api.models.mockResolvedValue({
      available: true,
      languages: ['ko'],
      missing: [{ id: 'words', name: 'm', bytes: 1e9 }] as never,
    })
    page.screen = noteScreenOf({ justRecorded: false, hearing: { kind: 'no-models' } })
    await say(page.reload)
    await end({ ok: true, damaged: true })
    expect(host.textContent).toContain('연 오디오 파일의 일부를 읽지 못했습니다')
    expect(dialog()!.getAttribute('aria-label')).toBe('받아쓰기 모델을 받을까요?')
  })
})

describe('the recording', () => {
  const clock = () => host.querySelector('[role="timer"]')!.textContent

  it('goes on at the same time when its page is drawn anew', async () => {
    await show(recordingOf({ appendFromMs: 60_000 }))
    expect(clock()).toBe('02:05')
    const { screen: _screen, items: _items, ...live } = recordingOf({ appendFromMs: 60_000 })
    await say(() => page.status({ ...live, status: statusOf({ durationMs: 125_000 }) }))
    expect(clock()).toBe('03:05')
  })

  const at = (durationMs: number, change: Partial<LiveRecording> = {}) => {
    const { screen: _screen, items: _items, ...live } = recordingOf(change)
    return say(() => page.status({ ...live, status: statusOf({ durationMs }) }))
  }

  it('keeps what is noted from its first letter on, with the time at which it was begun', async () => {
    await show(recordingOf())
    await key(window, { code: 'KeyM', key: 'm', ctrlKey: true })
    expect(page.api.addItem).toHaveBeenLastCalledWith({ kind: 'mark', text: '' })

    await at(130_000)
    const [first] = lines()
    await write(first!, '사')
    const { id } = page.api.addItem.mock.lastCall![0]
    const memo = { id, kind: 'memo', text: '사', atMs: 130_000, after: undefined }
    expect(page.api.addItem).toHaveBeenLastCalledWith(memo)
    await at(190_000)
    await write(first!, '사진은 새로')
    expect(page.api.editItem).toHaveBeenLastCalledWith(id, '사진은 새로')

    // The next paragraph is about the moment in which it is begun.
    expect((await enter(first!)).defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(lines()[1])
    await at(250_000)
    await write(lines()[1]!, '인쇄 부수')
    const next = { kind: 'memo', text: '인쇄 부수', atMs: 250_000 }
    expect(page.api.addItem).toHaveBeenLastCalledWith(expect.objectContaining(next))
    expect(noted()).toEqual(['사진은 새로', '인쇄 부수', ''])
    expect(host.querySelector('.vn-pad')!.textContent).toContain('02:10')

    // There is nothing left to be kept when it ends.
    const asked = page.api.addItem.mock.calls.length
    await click('녹음 마치기')
    expect(page.api.addItem).toHaveBeenCalledTimes(asked)
    expect(page.api.command).toHaveBeenCalledWith({ type: 'finish' })
  })

  it('breaks a line with Shift+Enter, and leaves a letter that is put together alone', async () => {
    await show(recordingOf())
    const [first] = lines()
    await write(first!, '사진')
    expect((await enter(first!, true)).defaultPrevented).toBe(false)
    await write(first!, '사진\n화요일')
    expect(noted()).toEqual(['사진\n화요일', ''])

    first!.setSelectionRange(6, 6)
    await act(
      async () => void first!.dispatchEvent(new Event('compositionstart', { bubbles: true })),
    )
    await enter(first!)
    expect(document.activeElement).toBe(first)
    await act(async () => {
      first!.dispatchEvent(new Event('compositionend', { bubbles: true }))
      await new Promise((done) => setTimeout(done, 5))
    })
    expect(document.activeElement).toBe(lines()[1])
    expect(noted()).toEqual(['사진\n화요일', ''])
  })

  it('moves between the lines with the keys, and joins them', async () => {
    // Nothing is laid out here: a line ends where the text says so.
    Range.prototype.getBoundingClientRect = function () {
      const above = this.startContainer.textContent!.slice(0, this.startOffset).split('\n').length
      return { top: above * 20, height: 20 } as DOMRect
    }
    const items = [
      { id: 'a', kind: 'memo' as const, atMs: 1_000, text: '사진은 ' },
      { id: 'b', kind: 'memo' as const, atMs: 2_000, text: '새로\n찍기' },
    ]
    await show(recordingOf({ items }))
    const [a, b, end] = lines()
    await act(async () => a!.focus())
    a!.setSelectionRange(4, 4)
    await key(a!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(b)
    // Inside a paragraph the keys do what they always do.
    expect((await key(b!, { key: 'ArrowDown' })).defaultPrevented).toBe(false)
    b!.setSelectionRange(4, 4)
    expect((await key(b!, { key: 'ArrowUp' })).defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(b)
    await key(b!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(end)
    await key(end!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(b)
    b!.setSelectionRange(1, 1)
    await key(b!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(a)
    await act(async () => b!.focus())
    b!.setSelectionRange(0, 0)
    await key(b!, { key: 'Backspace' })
    expect(noted()).toEqual(['사진은 새로\n찍기', ''])
    expect([document.activeElement, a!.selectionStart]).toEqual([a, 4])
    expect(page.api.removeItem).toHaveBeenCalledWith('b')
  })

  it('takes back what was done to the notes, with the keys and from the menu', async () => {
    const items = [{ id: 'a', kind: 'memo' as const, atMs: 1_000, text: '사진은 새로' }]
    await show(recordingOf({ items }))
    const [a] = lines()
    await act(async () => a!.focus())
    a!.setSelectionRange(3, 3)
    await enter(a!)
    expect(noted()).toEqual(['사진은', ' 새로', ''])
    const undo = await key(document.activeElement!, { code: 'KeyZ', key: 'z', ctrlKey: true })
    expect(undo.defaultPrevented).toBe(true)
    expect(noted()).toEqual(['사진은 새로', ''])
    expect(document.activeElement).toBe(a)
    await key(a!, { code: 'KeyZ', key: 'Z', ctrlKey: true, shiftKey: true })
    expect(noted()).toEqual(['사진은', ' 새로', ''])
    await say(() => page.menu('undo'))
    expect(noted()).toEqual(['사진은 새로', ''])
    await say(() => page.menu('redo'))
    expect(noted()).toEqual(['사진은', ' 새로', ''])
    // A phone or a pad has other ways to ask for it.
    const shaken = new InputEvent('beforeinput', { inputType: 'historyUndo', cancelable: true })
    await act(async () => void lines()[0]!.dispatchEvent(shaken))
    expect([noted(), shaken.defaultPrevented]).toEqual([['사진은 새로', ''], true])
  })

  it('deletes a line with its button, and writes on where the keyboard was', async () => {
    const items = [
      { id: 'a', kind: 'memo' as const, atMs: 1_000, text: '사진' },
      { id: 'm', kind: 'mark' as const, atMs: 2_000, text: '' },
    ]
    await show(recordingOf({ items }))
    await act(async () => lines()[0]!.focus())
    const mouse = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    button('00:02 메모 지우기').dispatchEvent(mouse)
    expect(mouse.defaultPrevented).toBe(true)
    await click('00:02 메모 지우기')
    expect(page.api.removeItem).toHaveBeenCalledWith('m')
    expect(document.activeElement).toBe(lines()[0])
    expect(noted()).toEqual(['사진', ''])
  })

  it('shows the marks that a button makes without taking the keyboard away', async () => {
    await show(recordingOf())
    await write(lines()[0]!, '사진')
    const { id } = page.api.addItem.mock.lastCall![0]
    const memo = { id: id!, kind: 'memo' as const, atMs: 65_000, text: '사진' }
    const field = document.activeElement
    await say(() => page.items([memo, { id: 'm', kind: 'mark', atMs: 70_000, text: '' }]))
    expect(noted()).toEqual(['사진', '', ''])
    expect(lines()[1]!.placeholder).toBe('표시')
    expect(document.activeElement).toBe(field)
  })

  it('keeps the words of a memo that could not be kept', async () => {
    await show(recordingOf())
    page.api.addItem.mockRejectedValue(new Error('disk'))
    await write(lines()[0]!, '메모')
    expect(noted()).toEqual(['메모', ''])
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('메모를 남기지 못했습니다')
  })

  it('lets a person try again when it was not finished', async () => {
    await show(recordingOf())
    page.api.command.mockResolvedValue(false)
    await click('녹음 마치기')
    expect(host.textContent).toContain('녹음을 마치지 못했습니다')
    expect(button('녹음 마치기').disabled).toBe(false)
  })

  it('keeps every letter of a memo that is written over, whenever the app answers', async () => {
    const items = [{ id: 'm', kind: 'memo' as const, atMs: 1_000, text: '인쇄' }]
    await show(recordingOf({ items }))
    await write(lines()[0]!, '인쇄 3')
    await write(lines()[0]!, '인쇄 300')
    await say(() => page.items([{ ...items[0]!, text: '인쇄 3' }]))
    expect(noted()).toEqual(['인쇄 300', ''])
    expect(page.api.editItem).toHaveBeenLastCalledWith('m', '인쇄 300')
  })

  it('asks after a long break, and asks again before anything is thrown away', async () => {
    const lengthMs = 12 * 60_000
    const notice = {
      type: 'ask-after-break',
      confirmFromMs: 5_000,
      reason: 'call',
      lengthMs,
    } as const
    const status = statusOf({ confirmFromMs: 5_000, notices: [notice], durationMs: 4_325_000 })
    await show(recordingOf({ status }))
    expect(host.textContent).toContain('12분 끊겼다가')
    expect(host.textContent).toContain('1시간 12분')
    await click('이어진 부분 버리고 마치기')
    expect(page.api.command).not.toHaveBeenCalled()
    expect(dialog()!.textContent).toContain('되돌릴 수 없습니다')
    expect(document.activeElement).toBe(button('돌아가기'))
    await key(document.activeElement!, { key: 'Escape' })
    expect([dialog(), page.api.command.mock.calls.length]).toEqual([null, 0])
    await click('이어진 부분 버리고 마치기')
    await click('버리고 마치기')
    const order = { type: 'discard-and-finish', confirmFromMs: 5_000 }
    expect(page.api.command).toHaveBeenCalledWith(order)
  })

  it('lets a person try another microphone when nothing is heard', async () => {
    const notices = [{ type: 'no-sound' } as const]
    const [usb, headset] = [
      { id: 'u', name: 'USB 마이크' },
      { id: 'h', name: '헤드셋' },
    ]
    const now = (change: Parameters<typeof statusOf>[0]) => {
      const { screen: _screen, items: _items, ...live } = recordingOf()
      return say(() => page.status({ ...live, status: statusOf({ noSound: true, ...change }) }))
    }
    await show(recordingOf({ status: statusOf({ noSound: true, notices }) }))
    // Nothing else is plugged in, or the recorder is an old one.
    expect(host.textContent).not.toContain('다른 마이크 써 보기')

    await now({ notices, others: [usb!, headset!], pick: null })
    await click('USB 마이크')
    expect(page.api.command).toHaveBeenCalledWith({ type: 'pick', device: 'u' })
    await now({ notices, others: [usb!, headset!], pick: { device: usb!, silent: false } })
    expect(host.textContent).toContain('USB 마이크 확인 중입니다. 말해 보세요.')
    expect([button('USB 마이크').disabled, button('헤드셋').disabled]).toEqual([true, false])
    await now({ notices, others: [usb!, headset!], pick: { device: usb!, silent: true } })
    expect(host.textContent).toContain('USB 마이크에서도 소리가 들어오지 않습니다.')
    expect(button('USB 마이크').disabled).toBe(false)

    await now({ noSound: false, others: [], pick: null, microphone: headset! })
    expect(host.textContent).not.toContain('다른 마이크 써 보기')
    expect(host.textContent).toContain('마이크가 바뀌었습니다. 지금은 헤드셋입니다.')
  })

  it('does not go on by itself after a long sleep', async () => {
    const notices = [{ type: 'ask-after-sleep', lengthMs: 3_600_000 } as const]
    await show(recordingOf({ status: statusOf({ state: 'asking', notices }) }))
    expect(host.textContent).toContain('PC가 잠든 동안')
    expect(host.querySelector('.vn-record')!.getAttribute('data-state')).not.toBe('recording')
    await click('이어서 녹음')
    expect(page.api.command).toHaveBeenCalledWith({ type: 'resume' })
    await write(lines()[0]!, '인쇄 부수')
    await click('여기서 마치기')
    expect(page.api.addItem).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'memo', text: '인쇄 부수' }),
    )
    expect(page.api.command).toHaveBeenLastCalledWith({ type: 'finish' })
  })

  it('never looks as if it recorded when it does not', async () => {
    await show(recordingOf({ trouble: 'lost' }))
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('다시 시작하지 못했습니다')
    expect(host.querySelector('.vn-record')!.getAttribute('data-state')).toBe('lost')
    expect(has('잠시 멈춤')).toBe(false)
    expect(host.querySelector('.vn-status')!.textContent).toContain('소리를 저장하지 않는 중')
    let resumed: (taken: boolean) => void = () => {}
    page.api.command.mockReturnValue(new Promise((done) => (resumed = done)))
    await click('다시 시도')
    expect(page.api.command).toHaveBeenCalledWith({ type: 'retry' })
    expect(button('녹음을 다시 잇는 중').disabled).toBe(true)
    await say(() => resumed(false))
    expect(button('다시 시도').disabled).toBe(false)
  })

  it('does not say that sound is saved when it is not, or when nobody knows', async () => {
    const foot = () => host.querySelector('.vn-status span')!.textContent
    await show(recordingOf({ status: statusOf({ notices: [{ type: 'cannot-write' }] }) }))
    expect(foot()).toBe('소리를 저장하지 않는 중')
    const { screen: _screen, items: _items, ...live } = recordingOf()
    await say(() => page.status({ ...live, trouble: 'silent' }))
    expect(foot()).toBe('녹음 상태를 확인하는 중')
    await say(() => page.status(live))
    expect(foot()).toBe('이 PC에 저장하는 중')
  })

  it('says which microphone it took instead of the one that went', async () => {
    const { screen: _screen, items: _items, ...live } = recordingOf()
    await show(recordingOf())
    const usb = { id: 'b', name: 'USB 마이크' }
    await say(() => page.status({ ...live, status: statusOf({ microphone: usb }) }))
    expect(host.textContent).toContain('지금은 USB 마이크입니다')
  })
})

describe('a recording that just ended', () => {
  it('is kept when the question is closed, and the models are asked for after that', async () => {
    await show(noteScreenOf())
    expect(dialog()!.textContent).toContain('10초 녹음했습니다')
    expect(document.activeElement).toBe(dialog()!.querySelector('.primary'))
    const missing = [
      { file: 'cohere-transcribe.gguf', bytes: 385_788_960 },
      { file: 'Nemotron-3-Diarization-Q8_0.gguf', bytes: 108_664_384 },
    ]
    page.api.models.mockResolvedValue({ available: true, languages: [], missing })
    await key(document.activeElement!, { key: 'Escape' })
    expect(page.api.keepForLater).toHaveBeenCalledTimes(1)
    expect(page.api.discardRecording).not.toHaveBeenCalled()
    expect(dialog()).toBeNull()
    await say(() => page.hearing({ kind: 'no-models' }))
    expect(dialog()!.textContent).toContain('495MB')
    let arrived: (result: { ok: true }) => void = () => {}
    page.api.getModels.mockReturnValue(new Promise((done) => (arrived = done)))
    await click('받기')
    expect(dialog()).toBeNull()
    await say(() => page.models(0.4))
    expect(host.querySelector('progress')!.value).toBeCloseTo(0.4)
    page.api.models.mockResolvedValue({ available: true, languages: [], missing: [] })
    await say(() => arrived({ ok: true }))
    expect(host.querySelector('progress')).toBeNull()
  })

  it('is asked about until it is saved, also after a person backs out of the place', async () => {
    await show(noteScreenOf())
    page.api.save.mockResolvedValueOnce({ ok: false, why: 'canceled' })
    const save = () =>
      act(async () => dialog()!.querySelector<HTMLButtonElement>('.primary')!.click())
    await save()
    expect(dialog()).not.toBeNull()
    page.api.save.mockResolvedValueOnce({
      ok: false,
      why: 'failed',
      error: '디스크가 가득 찼습니다.',
    })
    await save()
    expect(dialog()!.textContent).toContain('디스크가 가득 찼습니다.')
    await save()
    expect(dialog()).toBeNull()
    expect(host.querySelector('.vn-status')!.textContent).toContain('저장됨')
  })

  it('is thrown away once, and nothing says that it was not meanwhile', async () => {
    await show(noteScreenOf())
    let gone: (error?: Error) => void = () => {}
    page.api.discardRecording.mockReturnValue(
      new Promise((done, fail) => (gone = (error) => (error ? fail(error) : done()))),
    )
    await click('버리기')
    await click('버리기')
    expect(button('버리는 중').disabled).toBe(true)
    await say(() => gone(new Error('in use')))
    expect(dialog()!.textContent).toContain('버리지 못했습니다')
    expect(button('버리기').disabled).toBe(false)
  })

  it('is thrown away only after a second question', async () => {
    await show(noteScreenOf({ unsavedSound: 'append', filePath: 'C:\\회의.voicenote' }))
    await click('버리기')
    expect(page.api.discardRecording).not.toHaveBeenCalled()
    expect(dialog()!.textContent).toContain('원래 노트는 그대로 둡니다')
    await key(document.activeElement!, { key: 'Escape' })
    expect(dialog()!.textContent).toContain('녹음을 저장할까요?')
    await click('버리기')
    await click('버리기')
    expect(page.api.discardRecording).toHaveBeenCalledTimes(1)
  })
})

describe('the writing down', () => {
  const texts = () =>
    [...host.querySelectorAll('.vn-turn')].map((turn) => [
      turn.querySelector('bdi')!.textContent,
      turn.querySelector('p')?.textContent ?? null,
    ])

  it('shows who speaks first, then the text, under the same names', async () => {
    const hearing = { kind: 'hearing', step: 'words', atMs: 0, again: false } as const
    await show(noteScreenOf({ justRecorded: false, hearing }))
    await say(() => {
      page.heard(heardBegins())
      page.heard(voicesOf([1, 0, 4], [0, 4, 10]))
    })
    expect(texts()).toEqual([
      ['화자 1', null],
      ['화자 2', null],
    ])
    await say(() => page.heard(pieceOf(0, 4, '안녕하세요.')))
    expect(texts()).toEqual([
      ['화자 1', '안녕하세요.'],
      ['화자 2', null],
    ])
    await say(() => {
      page.heard(pieceOf(4, 10, '반갑습니다.'))
      page.hearing({ kind: 'idle' })
    })
    expect(texts()).toEqual([
      ['화자 1', '안녕하세요.'],
      ['화자 2', '반갑습니다.'],
    ])
    // The engine's text is nothing the person has to save.
    expect(page.api.setDirty).not.toHaveBeenCalled()
  })

  it('can be stopped and gone on with', async () => {
    const hearing = { kind: 'hearing', step: 'words', atMs: 5_000, again: false } as const
    await show(noteScreenOf({ justRecorded: false, hearing }))
    expect(host.textContent).toContain('글로 옮기는 중 50%')
    await click('멈추기')
    expect(page.api.stopHearing).toHaveBeenCalled()
    await say(() => page.hearing({ kind: 'stopped' }))
    await click('이어서 옮기기')
    expect(page.api.goOnHearing).toHaveBeenCalled()
  })

  it('says so when nobody spoke, and when this computer cannot do it', async () => {
    const note = noteOf()
    const done = { ...note.transcript, state: 'done' as const, nextMs: 10_000 }
    await show(noteScreenOf({ justRecorded: false, note: { ...note, transcript: done } }))
    expect(host.textContent).toContain('말소리를 찾지 못했습니다')
    await say(() => page.hearing({ kind: 'no-engine' }))
    expect(host.textContent).toContain('이 PC에서는 글로 옮길 수 없습니다')
  })

  it('done once more replaces the text as one step, which can be taken back', async () => {
    vi.useFakeTimers()
    await show(
      noteScreenOf({ justRecorded: false, filePath: 'C:\\a.voicenote', unsavedSound: null }),
    )
    await say(() => {
      page.heard(heardBegins())
      page.heard(voicesOf([0, 0, 10]))
      page.heard(pieceOf(0, 10, 'old words'))
    })
    await say(() => {
      page.heard(heardBegins(), true)
      page.heard(voicesOf([0, 0, 10]), true)
    })
    expect(texts()).toEqual([['화자 1', 'old words']])
    await say(() => page.heard(pieceOf(0, 10, 'new words'), true))
    expect(texts()).toEqual([['화자 1', 'new words']])
    expect(page.api.setDirty).toHaveBeenLastCalledWith(true)
    await act(async () => vi.advanceTimersByTime(2_000))
    expect(page.api.writeDraft.mock.lastCall![0]).toMatchObject({ tookRedo: true })
    await key(window, { code: 'KeyZ', key: 'z', ctrlKey: true })
    expect(texts()).toEqual([['화자 1', 'old words']])
    expect(page.api.setDirty).toHaveBeenLastCalledWith(false)
  })
})

it('writing down again that failed and is begun anew has nothing of the first try', async () => {
  await show(noteScreenOf({ justRecorded: false, filePath: 'C:\\a.voicenote', unsavedSound: null }))
  await say(() => {
    for (const record of [heardBegins(), voicesOf([0, 0, 10]), pieceOf(0, 5, 'first try')]) {
      page.heard(record, true)
    }
    page.hearing({ kind: 'failed', code: 'crashed' } as never)
    page.heard(heardBegins(), true)
    page.heard(voicesOf([0, 0, 10]), true)
    page.heard(pieceOf(0, 5, 'second'), true)
    page.heard(pieceOf(5, 10, 'try'), true)
  })
  expect(host.querySelector('[data-text]')!.textContent).toBe('second try')
})

describe('saving', () => {
  const changed = async () => {
    await show(
      noteScreenOf({ justRecorded: false, filePath: 'C:\\a.voicenote', unsavedSound: null }),
    )
    await say(() => {
      page.heard(heardBegins(), true)
      page.heard(voicesOf([0, 0, 10]), true)
      page.heard(pieceOf(0, 10, 'words'), true)
    })
    // The app was told at once that the new text was taken. What comes now is not sent yet.
    expect(page.api.writeDraft.mock.calls.map(([{ tookRedo }]) => tookRedo)).toEqual([true])
    page.api.writeDraft.mockClear()
    await key(window, { code: 'KeyZ', key: 'z', ctrlKey: true })
    await key(window, { code: 'KeyY', key: 'y', ctrlKey: true })
  }

  it('tells the app when it was asked to save, and writes no copy after that', async () => {
    vi.useFakeTimers()
    await changed()
    await say(() => page.askToSave())
    expect(page.api.sendSaveRequestAck).toHaveBeenCalledWith(true)
    await act(async () => vi.advanceTimersByTime(10_000))
    expect(page.api.writeDraft).not.toHaveBeenCalled()
  })

  it('does not call saved what was changed while it was being saved', async () => {
    await changed()
    let saved: (result: SaveResult) => void = () => {}
    page.api.save.mockReturnValue(new Promise((done) => (saved = done)))
    await say(() => page.askToSave())
    await key(window, { code: 'KeyZ', key: 'z', ctrlKey: true })
    await say(() => saved({ ok: true, filePath: 'C:\\a.voicenote', soundMissing: false }))
    expect(page.api.setDirty).toHaveBeenLastCalledWith(true)
    expect(host.querySelector('.vn-status')!.textContent).toContain('바뀐 내용 있음')
  })

  it('brings what was just typed along when the app has news about the note', async () => {
    await changed()
    await say(() => page.reload())
    expect(page.api.writeDraft).toHaveBeenCalledTimes(1)
    const [draft, load] = [page.api.writeDraft, page.api.load].map(({ mock }) =>
      mock.invocationCallOrder.at(-1)!,
    )
    expect(draft).toBeLessThan(load!)
  })

  it('brings along what is typed while the note is being loaded anew', async () => {
    await changed()
    let load: () => void = () => {}
    const { screen } = page
    page.api.load.mockReturnValueOnce(new Promise((done) => (load = () => done(screen))))
    await say(() => page.reload())
    await key(window, { code: 'KeyZ', key: 'z', ctrlKey: true })
    await key(window, { code: 'KeyY', key: 'y', ctrlKey: true })
    const [loads, drafts] = [page.api.load, page.api.writeDraft].map(
      ({ mock }) => mock.calls.length,
    )
    await say(() => load())
    expect(page.api.writeDraft).toHaveBeenCalledTimes(drafts! + 1)
    expect(page.api.load).toHaveBeenCalledTimes(loads! + 1)
  })

  it('answers when the computer shuts down', async () => {
    await changed()
    await say(() => page.draftNow())
    expect(page.api.writeDraft).toHaveBeenCalledTimes(1)
    expect(page.api.sendDraftNowDone).toHaveBeenCalled()
  })
})
