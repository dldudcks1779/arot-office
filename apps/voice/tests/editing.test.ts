// @vitest-environment jsdom
/** Correcting a note and listening to it, as a person does it. */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { Turn, VoiceNote } from '@genoffice/voice-note'
import App from '../src/renderer/App'
import { LocaleProvider } from '../src/renderer/i18n/locale'
import type { EditedNote, NoteScreen, VoiceApi } from '../src/shared/ipc'
import {
  FakeAudio,
  fakeBrowser,
  FakePage,
  heardBegins,
  markedText,
  noteOf,
  noteScreenOf,
  pieceOf,
  voicesOf,
} from './fake-page'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SAID: [speaker: string, from: number, to: number, text: string][] = [
  ['a', 0, 4, '표지 사진은 새로 찍죠'],
  ['b', 4, 10, '좋아요 화요일에 찍어요'],
  ['a', 10, 12, '그럼 정해졌네요'],
  ['a', 12, 20, '부수는 다음에 정해요'],
  ['c', 20, 23, '네 사진은 제가'],
]

function talk(change: Partial<VoiceNote['transcript']> = {}): VoiceNote {
  const note = noteOf(60)
  const turns = SAID.map(([speaker, from, to, text], i): Turn => {
    const [startMs, endMs] = [from * 1_000, to * 1_000]
    const words = text.split(' ')
    const each = (endMs - startMs) / words.length
    return {
      ...{ id: `t${i}`, speaker, startMs, endMs, text, edited: false, overlap: false },
      words: words.map((word, at) => ({
        text: word,
        startMs: startMs + at * each,
        endMs: startMs + (at + 1) * each,
      })),
    }
  })
  return {
    ...note,
    transcript: {
      ...note.transcript,
      state: 'done',
      nextMs: 60_000,
      speakers: ['a', 'b', 'c'].map((id) => ({ id, name: null })),
      turns,
      lanes: turns.map(({ speaker, startMs, endMs }) => ({ speaker, startMs, endMs })),
      ...change,
    },
  }
}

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

const SOUND = { file: 'audio/0001.opus', startMs: 0, durationMs: 60_000, url: 'sound:1' }
async function show(change: Partial<NoteScreen> = {}): Promise<void> {
  page.screen = noteScreenOf({
    note: talk(),
    filePath: 'C:\\회의.voicenote',
    unsavedSound: null,
    justRecorded: false,
    sounds: [SOUND],
    ...change,
  })
  const children = createElement(App)
  await act(async () => root.render(createElement(LocaleProvider, { initial: 'ko', children })))
}

const settle = (ms = 0) => act(async () => new Promise((done) => setTimeout(done, ms)))
const buttons = (within: ParentNode = document) => [...within.querySelectorAll('button')]
function button(name: string, within: ParentNode = document): HTMLButtonElement {
  const found = buttons(within).find((one) => (one.ariaLabel ?? one.textContent) === name)
  if (!found) throw new Error(`no button ${name}`)
  return found
}
const click = (name: string, within?: ParentNode) => act(async () => button(name, within).click())
const key = (target: EventTarget, init: KeyboardEventInit) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  })
const undo = (target: EventTarget = window) =>
  key(target, { code: 'KeyZ', key: 'z', ctrlKey: true })
const texts = () => [...host.querySelectorAll('[data-text]')].map((one) => one.textContent)
const names = () => [...host.querySelectorAll('.vn-turn bdi')].map((one) => one.textContent)
const textOf = (id: string) => host.querySelector<HTMLElement>(`[data-text="${id}"]`)!

/** A browser puts the letter in, and says so afterwards. */
const typeIn = (element: HTMLElement, text: string) =>
  act(async () => {
    element.focus()
    element.textContent = text
    element.dispatchEvent(new InputEvent('input', { bubbles: true }))
  })
function caretAt(element: HTMLElement, offset: number): void {
  element.focus()
  const range = document.createRange()
  range.setStart(element.firstChild ?? element, offset)
  range.collapse(true)
  getSelection()!.removeAllRanges()
  getSelection()!.addRange(range)
}
const beforeInput = async (element: HTMLElement, inputType: string) => {
  const event = new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true })
  await act(async () => void element.dispatchEvent(event))
  return event
}
const composition = (element: HTMLElement, type: 'compositionstart' | 'compositionend') =>
  act(async () => void element.dispatchEvent(new CompositionEvent(type, { bubbles: true })))
async function field(input: HTMLInputElement | HTMLTextAreaElement, text: string): Promise<void> {
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!
  await act(async () => {
    input.focus()
    set.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('the text', () => {
  it('is corrected in its place, and typing is taken back as one step', async () => {
    await show()
    await typeIn(textOf('t0'), '표지 사진은 새로 찍죠.')
    await typeIn(textOf('t0'), '표지 사진은 새로 찍죠. 네')
    expect(page.api.setDirty).toHaveBeenLastCalledWith(true)
    await undo(textOf('t0'))
    expect(texts()[0]).toBe('표지 사진은 새로 찍죠')
    expect(page.api.setDirty).toHaveBeenLastCalledWith(false)
    await key(window, { code: 'KeyY', key: 'y', ctrlKey: true })
    expect(texts()[0]).toBe('표지 사진은 새로 찍죠. 네')
  })

  it('is left alone while a letter is put together, and nothing is lost after it', async () => {
    await show()
    const text = textOf('t0')
    text.focus()
    await composition(text, 'compositionstart')
    text.textContent = '표지 사진은 새로 찍죠ㄴ'
    const typing = new InputEvent('input', { bubbles: true, isComposing: true })
    await act(async () => void text.dispatchEvent(typing))
    // An undo in the middle of a letter waits for its end.
    await undo(text)
    expect(text.textContent).toBe('표지 사진은 새로 찍죠ㄴ')
    text.textContent = '표지 사진은 새로 찍죠네'
    await composition(text, 'compositionend')
    await settle(5)
    expect(texts()[0]).toBe('표지 사진은 새로 찍죠')
    await key(window, { code: 'KeyY', key: 'y', ctrlKey: true })
    expect(texts()[0]).toBe('표지 사진은 새로 찍죠네')
  })

  it('is split where the caret is, also by the Enter that ends a letter', async () => {
    await show()
    const text = textOf('t1')
    caretAt(text, 4)
    await composition(text, 'compositionstart')
    expect((await beforeInput(text, 'insertParagraph')).defaultPrevented).toBe(true)
    expect(texts()).toHaveLength(5)
    await composition(text, 'compositionend')
    await settle(30)
    expect(texts().slice(1, 3)).toEqual(['좋아요', '화요일에 찍어요'])
    expect(names().slice(1, 3)).toEqual(['화자 2', '화자 2'])
    expect(document.activeElement?.textContent).toBe('화요일에 찍어요')
    await undo()
    expect(texts()).toEqual(SAID.map(([, , , text]) => text))
  })

  it('is joined to the one before it only when the same person said both', async () => {
    await show()
    caretAt(textOf('t3'), 0)
    await key(textOf('t3'), { key: 'Backspace' })
    await settle(30)
    expect(texts()[2]).toBe('그럼 정해졌네요 부수는 다음에 정해요')
    expect(getSelection()!.anchorOffset).toBe('그럼 정해졌네요 '.length)
    caretAt(textOf('t1'), 0)
    await key(textOf('t1'), { key: 'Backspace' })
    expect(texts()).toHaveLength(4)
  })

  it('does not know the history of the browser', async () => {
    await show()
    expect((await beforeInput(textOf('t0'), 'historyUndo')).defaultPrevented).toBe(true)
    expect((await beforeInput(textOf('t0'), 'insertText')).defaultPrevented).toBe(false)
  })

  it('of a note from a newer version is only read', async () => {
    await show({ readOnly: true })
    expect(textOf('t0').hasAttribute('contenteditable')).toBe(false)
    expect(buttons(host).map((one) => one.textContent)).not.toContain('합치기')
    expect(button('이어서 녹음').disabled).toBe(true)
  })
})

describe('the arrow keys', () => {
  const place = () => {
    const range = getSelection()!.getRangeAt(0)
    const turn = range.startContainer.parentElement!.closest('[data-text]')!
    return [turn.getAttribute('data-text'), range.startOffset]
  }

  it('go on into the turn before and after', async () => {
    await show()
    const end = textOf('t0').textContent!.length
    caretAt(textOf('t0'), end - 1)
    await key(textOf('t0'), { key: 'ArrowRight' })
    expect(place()).toEqual(['t0', end - 1])
    caretAt(textOf('t0'), end)
    await key(textOf('t0'), { key: 'ArrowRight' })
    expect(place()).toEqual(['t1', 0])
    expect(document.activeElement).toBe(textOf('t1'))
    await key(textOf('t1'), { key: 'ArrowLeft' })
    expect(place()).toEqual(['t0', end])
    caretAt(textOf('t0'), 0)
    await key(textOf('t0'), { key: 'ArrowLeft' })
    expect(place()).toEqual(['t0', 0])
  })

  it('leave a letter alone that is being put together, and a choice of words', async () => {
    await show()
    const end = textOf('t0').textContent!.length
    caretAt(textOf('t0'), end)
    await key(textOf('t0'), { key: 'ArrowRight', isComposing: true })
    await key(textOf('t0'), { key: 'ArrowRight', shiftKey: true })
    await key(textOf('t0'), { key: 'ArrowRight', ctrlKey: true })
    expect(place()).toEqual(['t0', end])
  })
})

describe('the people', () => {
  const panel = () => host.querySelector<HTMLElement>('.vn-side')!
  const panelNames = () =>
    [...panel().querySelectorAll<HTMLInputElement>('.vn-name-field')].map(
      (input) => input.value || input.placeholder,
    )

  it('get a name that changes everywhere', async () => {
    await show()
    const name = panel().querySelector<HTMLInputElement>('.vn-name-field')!
    await field(name, '김 ')
    await field(name, '김 하나')
    expect(name.value).toBe('김 하나')
    expect(names()).toEqual(['김 하나', '화자 2', '김 하나', '김 하나', '화자 3'])
    await undo(name)
    expect(names()[0]).toBe('화자 1')
  })

  it('stand in the order of their numbers, each with a colour of their own', async () => {
    const speakers = ['h', 'c', 'b', 'g', 'a', 'f', 'e', 'd'].map((id) => ({ id, name: null }))
    await show({ note: talk({ speakers }) })
    const inOrder = speakers.map((_, i) => `화자 ${i + 1}`)
    expect(panelNames()).toEqual(inOrder)
    expect([...host.querySelectorAll('.vn-lane-names bdi')].map((one) => one.textContent)).toEqual(
      inOrder,
    )
    const colours = (of: string) =>
      [...host.querySelectorAll(of)].map((one) => one.getAttribute('data-color'))
    expect(colours('.vn-side .vn-spot')).toEqual(['0', '1', '2', '3', '4', '5', '6', '7'])
    expect(colours('.vn-lane')).toEqual(colours('.vn-side .vn-spot'))
    expect(colours('.vn-turn .vn-spot')).toEqual(['0', '1', '0', '0', '2'])
  })

  it('have the name in its field that an undo brings back', async () => {
    await show()
    const name = panel().querySelector<HTMLInputElement>('.vn-name-field')!
    await field(name, '김지민')
    await undo(name)
    expect([name.value, name.placeholder, names()[0]]).toEqual(['', '화자 1', '화자 1'])
  })

  it('of one turn can be somebody else, or somebody new', async () => {
    await show()
    await click('화자 2, 이 문단의 화자 바꾸기')
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!
    expect(document.activeElement!.getAttribute('aria-checked')).toBe('true')
    await click('화자 3', menu)
    expect(names()).toEqual(['화자 1', '화자 2', '화자 1', '화자 1', '화자 2'])
    await undo()
    expect(names()[1]).toBe('화자 2')
    await click('화자 2, 이 문단의 화자 바꾸기')
    await click('새 화자', document.querySelector<HTMLElement>('[role="menu"]')!)
    expect(new Set(names()).size).toBe(3)
    expect(host.textContent).toContain('화자 4명')
  })

  it('who are one person are made one at once, with one step back', async () => {
    await show()
    await field(panel().querySelectorAll<HTMLInputElement>('.vn-name-field')[2]!, '박')
    await click('합치기', panel())
    expect(button('한 사람으로 합치기').disabled).toBe(true)
    for (const box of panel().querySelectorAll<HTMLInputElement>('.vn-pick input')) {
      await act(async () => box.click())
    }
    expect(panel().textContent).toContain('말한 시간 14초 · 61%')
    await click('한 사람으로 합치기')
    // The only one with a name keeps it, though others spoke more.
    expect(new Set(names())).toEqual(new Set(['박']))
    expect(host.querySelector('.vn-toast')!.textContent).toContain('박 한 사람으로')
    expect(buttons(panel()).map((one) => one.textContent)).not.toContain('합치기')
    await undo()
    expect(panelNames()).toEqual(['화자 1', '화자 2', '박'])
  })

  it('can be merged one by one, into the one that was chosen', async () => {
    await show()
    await click('화자 3, 다른 화자와 합치기')
    await click('화자 2', document.querySelector<HTMLElement>('[role="menu"]')!)
    expect(names()).toEqual(['화자 1', '화자 2', '화자 1', '화자 1', '화자 2'])
  })

  it('are heard for a few seconds where they speak alone', async () => {
    await show()
    await click('화자 2의 목소리 듣기')
    await settle(5)
    expect(FakeAudio.last).toMatchObject({ currentTime: 4.1, paused: false })
    FakeAudio.last.currentTime = 9.1
    await settle(40)
    expect(FakeAudio.last.paused).toBe(true)
  })
})

describe('people who sound like one', () => {
  const line = () => host.querySelector<HTMLElement>('.vn-alike')
  const alike = [['a', 'c']]
  const said = () => line()?.querySelector('p')!.textContent

  it('are asked about, and only become one when a person says so, in one step', async () => {
    await show({ note: talk({ alike }) })
    expect(said()).toBe('화자 1과 화자 3은 같은 사람으로 보입니다')
    expect(new Set(names()).size).toBe(3)
    expect(page.api.setDirty).not.toHaveBeenCalled()
    await click('합치기', line()!)
    expect(names()).toEqual(['화자 1', '화자 2', '화자 1', '화자 1', '화자 1'])
    expect(line()).toBeNull()
    expect(host.querySelector('.vn-toast')!.textContent).toContain('화자 1 한 사람으로')
    await undo()
    expect([names()[4], said()]).toEqual(['화자 3', '화자 1과 화자 3은 같은 사람으로 보입니다'])
  })

  it('stay apart when they are not, and the question does not come back', async () => {
    await show({ note: talk({ alike }) })
    await click('아니요', line()!)
    expect(line()).toBeNull()
    expect(new Set(names()).size).toBe(3)
    await act(async () => page.askToSave())
    expect(page.api.save.mock.lastCall![0].note.transcript.alike ?? []).toEqual([])
  })

  it('are all named when there are more than two', async () => {
    const speakers = [
      { id: 'a', name: '김하나' },
      { id: 'b', name: null },
      { id: 'c', name: null },
    ]
    await show({ note: talk({ alike: [['a', 'b', 'c']], speakers }) })
    expect(said()).toBe('김하나, 화자 2, 화자 3은 같은 사람으로 보입니다')
  })

  it('are heard one after the other, and it shows who it is', async () => {
    await show({ note: talk({ alike }) })
    const heard = () => line()!.querySelector('[data-heard]')?.textContent
    await click('들어 보기', line()!)
    await settle(20)
    expect([heard(), FakeAudio.last.currentTime]).toEqual(['화자 1', 12.1])
    FakeAudio.last.currentTime = 17.2
    await settle(40)
    expect([heard(), FakeAudio.last.currentTime]).toEqual(['화자 3', 20.1])
    FakeAudio.last.currentTime = 23
    await settle(40)
    expect([heard(), FakeAudio.last.paused]).toEqual([undefined, true])

    await click('들어 보기', line()!)
    await click('잠시 멈춤', line()!)
    await settle(40)
    expect([heard(), FakeAudio.last.paused]).toEqual([undefined, true])
  })

  it('are asked about late without taking the keyboard or moving the field it is in', async () => {
    await show({ note: noteOf(60) })
    await act(async () => {
      page.heard(heardBegins())
      page.heard(voicesOf([0, 0, 20], [1, 20, 40], [2, 40, 60]))
      page.heard(pieceOf(0, 20, 'one'))
      page.heard(pieceOf(20, 40, 'two'))
      page.heard(pieceOf(40, 60, 'three'))
    })
    const name = host.querySelector<HTMLInputElement>('.vn-name-field')!
    await field(name, '김')
    await act(async () => page.heard({ kind: 'alike', groups: [[0, 2]] }))
    expect([line(), document.activeElement]).toEqual([null, name])
    await act(async () => name.blur())
    await settle(5)
    expect(said()).toBe('김과 화자 3은 같은 사람으로 보입니다')
  })
})

describe('a memo', () => {
  const memo = () => host.querySelector<HTMLTextAreaElement>('.vn-item textarea')!
  const withMemo = (text = '인쇄 100부'): Partial<NoteScreen> => {
    const note = talk()
    const items = [{ id: 'm', kind: 'memo' as const, atMs: 1_000, text }]
    return { note: { ...note, notes: { ...note.notes, items } } }
  }
  const savedMemo = () => page.api.save.mock.lastCall![0].note.notes.items[0]!.text

  it('is in the note letter by letter, also in a save that leaves the keyboard in it', async () => {
    await show(withMemo())
    await field(memo(), '인쇄 30')
    await field(memo(), '인쇄 300부')
    expect(page.api.setDirty).toHaveBeenLastCalledWith(true)
    await act(async () => page.draftNow())
    expect(page.api.writeDraft.mock.lastCall![0].notes.items[0]!.text).toBe('인쇄 300부')
    await act(async () => page.askToSave())
    expect([savedMemo(), memo().value]).toEqual(['인쇄 300부', '인쇄 300부'])
    await undo(memo())
    expect(memo().value).toBe('인쇄 100부')
  })

  it('can be emptied to write another, and is what it was when nothing is written', async () => {
    await show(withMemo())
    await field(memo(), '인')
    await field(memo(), '')
    expect(memo().value).toBe('')
    await act(async () => memo().blur())
    expect(memo().value).toBe('인쇄 100부')
    await field(memo(), '인쇄 2')
    await key(memo(), { key: 'Escape' })
    await act(async () => page.askToSave())
    expect([savedMemo(), memo().value]).toEqual(['인쇄 100부', '인쇄 100부'])
  })

  it('stands at its time in the text, unless the person hides it there', async () => {
    const { note } = withMemo('첫 줄\n둘째 줄')
    const items = [...note!.notes.items, { id: 'k', kind: 'mark' as const, atMs: 11_000, text: '' }]
    await show({ note: { ...note!, notes: { ...note!.notes, items } } })
    const rows = () =>
      [...host.querySelectorAll('.vn-text > div > *')].map((row) =>
        row.className === 'vn-item'
          ? `${row.querySelector('.vn-name')!.textContent} ${row.querySelector('textarea')!.value}`
          : row.querySelector('[data-text]')!.textContent,
      )
    expect(rows()).toEqual([
      SAID[0]![3],
      '메모 첫 줄\n둘째 줄',
      SAID[1]![3],
      SAID[2]![3],
      '표시 ',
      SAID[3]![3],
      SAID[4]![3],
    ])
    expect(button('글 사이에 메모').getAttribute('aria-pressed')).toBe('true')
    await click('글 사이에 메모')
    expect(rows()).toEqual(SAID.map(([, , , text]) => text))
    // The list beside the text still has them, and the choice stays.
    expect(host.querySelectorAll('.vn-items li')).toHaveLength(2)
    await act(async () => root.render(null))
    await show({ note: { ...note!, notes: { ...note!.notes, items } } })
    expect(host.querySelector('.vn-item')).toBeNull()
  })

  it('can be deleted where it stands, as one step', async () => {
    await show(withMemo())
    await click('00:01 메모 지우기', host.querySelector('.vn-item')!)
    expect(host.querySelectorAll('.vn-item, .vn-items li')).toHaveLength(0)
    await undo()
    expect(memo().value).toBe('인쇄 100부')
  })
})

describe('listening', () => {
  it('begins at a time that is pressed, and marks the word that is heard', async () => {
    await show()
    await click('00:04부터 듣기')
    await settle(5)
    expect(FakeAudio.last).toMatchObject({ src: 'sound:1', currentTime: 4, paused: false })
    FakeAudio.last.currentTime = 6.5
    await settle(40)
    expect(markedText('vn-heard')).toEqual(['화요일에'])
    expect(host.querySelector('[data-now] [data-text]')!.getAttribute('data-text')).toBe('t1')
    await key(window, { code: 'F8', key: 'F8' })
    expect(FakeAudio.last.paused).toBe(true)
    await key(window, { code: 'F7', key: 'F7' })
    expect(FakeAudio.last.currentTime).toBeCloseTo(1.5, 1)
  })

  it('goes on while a person types, and does not move the page then', async () => {
    // The tests before this one typed a moment ago.
    const now = performance.now.bind(performance)
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now() + 60_000)
    onTestFinished(() => clock.mockRestore())
    await show()
    const view = host.querySelector<HTMLElement>('.vn-text')!
    const moved = vi.spyOn(view, 'scrollTop', 'set')
    view.getBoundingClientRect = () => ({ top: 0, bottom: 10, height: 10 }) as DOMRect
    for (const row of host.querySelectorAll<HTMLElement>('.vn-turn')) {
      row.getBoundingClientRect = () => ({ top: 100, bottom: 120 }) as DOMRect
    }
    await click('00:00부터 듣기')
    await settle(30)
    expect(moved).toHaveBeenCalledTimes(1)
    await typeIn(textOf('t0'), '표지')
    FakeAudio.last.currentTime = 5
    await settle(40)
    expect(FakeAudio.last.paused).toBe(false)
    expect(host.querySelector('[data-now] [data-text]')!.getAttribute('data-text')).toBe('t1')
    expect(moved).toHaveBeenCalledTimes(1)
  })

  it('skips where nobody speaks', async () => {
    const note = talk()
    const lanes = [note.transcript.lanes[0]!, { speaker: 'c', startMs: 20_000, endMs: 23_000 }]
    await show({ note: talk({ lanes }) })
    await click('00:00부터 듣기')
    await settle(5)
    FakeAudio.last.currentTime = 4.2
    await settle(40)
    expect(FakeAudio.last.currentTime).toBeCloseTo(19.75)
  })

  it('goes from one sound to the next', async () => {
    const sounds = [
      { ...SOUND, durationMs: 10_000 },
      { file: 'audio/0002.opus', startMs: 10_000, durationMs: 50_000, url: 'sound:2' },
    ]
    await show({ sounds })
    await click('00:12부터 듣기')
    await settle(5)
    expect(FakeAudio.last).toMatchObject({ src: 'sound:2', currentTime: 2 })
    await click('00:04부터 듣기')
    await settle(5)
    FakeAudio.last.currentTime = 10
    await act(async () => void FakeAudio.last.dispatchEvent(new Event('ended')))
    await settle(5)
    expect(FakeAudio.last).toMatchObject({ src: 'sound:2', currentTime: 0, paused: false })
  })

  it('keeps a mark where it is, with Ctrl+M', async () => {
    await show()
    await click('00:12부터 듣기')
    await settle(5)
    await key(window, { code: 'KeyM', key: 'm', ctrlKey: true })
    const items = host.querySelectorAll('.vn-items li')
    expect([...items].map((item) => item.querySelector('.vn-time')!.textContent)).toEqual(['00:12'])
    await undo()
    expect(host.querySelectorAll('.vn-items li')).toHaveLength(0)
  })

  it('says so when the sound cannot be read', async () => {
    await show({ sounds: [{ ...SOUND, url: null }] })
    expect(button('재생').disabled).toBe(true)
    await click('00:04부터 듣기')
    expect(host.querySelector('.vn-player [role="alert"]')!.textContent).toContain(
      '읽을 수 없습니다',
    )
  })
})

describe('finding and replacing', () => {
  it('finds a word everywhere and replaces all of it as one step', async () => {
    await show()
    await key(window, { code: 'KeyH', key: 'h', ctrlKey: true })
    const [find, by] = host.querySelectorAll<HTMLInputElement>('.find-input')
    await field(find!, '사진')
    await settle(200)
    expect(host.querySelector('.find-count')!.textContent).toBe('1/2')
    expect(markedText('vn-found')).toEqual(['사진', '사진'])
    await field(by!, '그림')
    await click('모두 바꾸기')
    expect([texts()[0], texts()[4]]).toEqual(['표지 그림은 새로 찍죠', '네 그림은 제가'])
    // The field has a history of its own, and the note is taken back outside of it.
    await undo(find!)
    expect(texts()[0]).toContain('그림')
    await undo()
    expect([texts()[0], texts()[4]]).toEqual(['표지 사진은 새로 찍죠', '네 사진은 제가'])
  })
})

describe('undo and redo in the menu, where the keys go first on a Mac', () => {
  const asked: string[] = []
  const fromMenu = (command: 'undo' | 'redo') => act(async () => page.menu(command))
  beforeEach(() => {
    asked.length = 0
    document.execCommand = (command) => asked.push(command) > 0
  })

  it('take back what is typed in a field of its own, and leave the note alone', async () => {
    await show()
    await typeIn(textOf('t0'), '고친 글')
    await key(window, { code: 'KeyF', key: 'f', ctrlKey: true })
    await field(host.querySelector<HTMLInputElement>('.find-input')!, '사진')
    await fromMenu('undo')
    await fromMenu('redo')
    expect(asked).toEqual(['undo', 'redo'])
    expect(texts()[0]).toBe('고친 글')

    await act(async () => textOf('t0').focus())
    await fromMenu('undo')
    expect(texts()[0]).toBe('표지 사진은 새로 찍죠')
    await fromMenu('redo')
    expect(texts()[0]).toBe('고친 글')
    expect(asked).toHaveLength(2)
  })

  it('take back what a button beside such a field did to the note', async () => {
    await show()
    await key(window, { code: 'KeyH', key: 'h', ctrlKey: true })
    const [find, by] = host.querySelectorAll<HTMLInputElement>('.find-input')
    await field(find!, '사진')
    await settle(200)
    await field(by!, '그림')
    const replaces = async () => {
      // A click leaves the keyboard on the button.
      await act(async () => button('바꾸기').focus())
      await click('바꾸기')
      expect(texts().join(' ')).toContain('그림')
      expect(document.activeElement).toBe(button('바꾸기'))
    }
    await replaces()
    await fromMenu('undo')
    expect([texts().join(' ').includes('그림'), asked]).toEqual([false, []])
    await fromMenu('redo')
    expect([texts().join(' ').includes('그림'), asked]).toEqual([true, []])
    await undo(document.activeElement!)
    expect(texts().join(' ')).not.toContain('그림')
  })

  it('change nothing behind a question that is open', async () => {
    await show()
    await typeIn(textOf('t0'), '고친 글')
    await click('노트 메뉴')
    await act(async () =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
        .find((one) => one.textContent!.startsWith('다시 글로'))!
        .click(),
    )
    expect(host.querySelector('[role="dialog"]')).not.toBeNull()
    await fromMenu('undo')
    await act(async () => (document.activeElement as HTMLElement).blur())
    await fromMenu('undo')
    expect(texts()[0]).toBe('고친 글')
  })
})

describe('the rest of what a note can do', () => {
  const menu = async (name: string) => {
    await click('노트 메뉴')
    const found = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((one) =>
      one.textContent!.startsWith(name),
    )!
    await act(async () => found.click())
    return found
  }
  const dialog = () => host.querySelector('[role="dialog"]')

  it('says how to print', async () => {
    await show()
    await key(window, { code: 'KeyP', key: 'p', ctrlKey: true })
    expect(host.querySelector('.vn-toast')!.textContent).toContain('문서로 만든 뒤')
  })

  it('continues the recording with changes that are not saved', async () => {
    await show()
    await typeIn(textOf('t0'), '고친 글')
    page.api.recordMore.mockResolvedValue({ ok: false, why: 'no-recorder' })
    await click('이어서 녹음')
    const { unsaved } = page.api.recordMore.mock.lastCall![0] as { unsaved: EditedNote }
    expect(unsaved.transcript.turns[0]!.text).toBe('고친 글')
    expect(host.querySelector('.vn-toast')!.textContent).toContain('다시 설치')
    expect(button('이어서 녹음').disabled).toBe(false)
  })

  it('copies the whole text with names and times', async () => {
    const copied: string[] = []
    vi.stubGlobal('navigator', {
      clipboard: { writeText: (text: string) => Promise.resolve(void copied.push(text)) },
    })
    await show()
    await click('노트 메뉴')
    await click('글 모두 복사')
    vi.unstubAllGlobals()
    expect(copied[0]).toContain('화자 1 00:00\n표지 사진은 새로 찍죠\n\n화자 2 00:04\n좋아요')
    expect(host.querySelector('.vn-toast')!.textContent).toContain('복사했습니다')
  })

  it('does not say that it is too late while the sound is being deleted', async () => {
    let done: () => void = () => {}
    page.api.deleteSound.mockReturnValue(new Promise((go) => (done = () => go({ ok: true }))))
    await show()
    await click('노트 메뉴')
    await click('소리 지우고 글만 남기기')
    await click('소리 지우기')
    expect(button('지우는 중').disabled).toBe(true)
    await act(async () => done())
    expect(page.api.deleteSound).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('deletes the sound only of a note that is saved, and after a question', async () => {
    await show()
    await typeIn(textOf('t0'), '고친 글')
    expect((await menu('소리 지우고')).textContent).toContain('먼저 노트를 저장하세요')
    expect(dialog()).toBeNull()
    await key(document.activeElement!, { key: 'Escape' })
    await undo()
    page.api.deleteSound.mockResolvedValue({ ok: true })
    await menu('소리 지우고')
    expect(dialog()!.textContent).toContain('되돌릴 수 없습니다')
    expect(page.api.deleteSound).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(button('돌아가기'))
    await click('소리 지우기')
    expect(page.api.deleteSound).toHaveBeenCalledTimes(1)
    expect(dialog()).toBeNull()
  })

  it('writes down again in the language that is chosen', async () => {
    await show()
    await settle()
    await menu('다시 글로')
    expect(dialog()!.textContent).toContain('고친 글이 새 글로 바뀝니다')
    await click('다시 옮기기')
    expect(page.api.hearAgain).toHaveBeenCalledWith('ko')
  })

  it('without its sound cannot be continued or heard', async () => {
    const note = talk()
    const manifest = { ...note.manifest, soundRemoved: true, audio: [] }
    await show({ note: { ...note, manifest }, sounds: [] })
    expect(host.textContent).toContain('이 노트에는 소리가 없습니다')
    await click('이어서 녹음')
    expect(page.api.recordMore).not.toHaveBeenCalled()
    expect(host.querySelector('.vn-toast')!.textContent).toContain('새 노트로 녹음하세요')
  })
})
