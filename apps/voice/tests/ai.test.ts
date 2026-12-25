// @vitest-environment jsdom
/** The AI beside a note: what it is sent, what it changes, and that it is gone when AI is off. No provider is reached. */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiStreamChunk } from '@genoffice/ai-provider'
import { turnRefsOf } from './turn-refs-of'
import {
  heardStart,
  renameSpeaker,
  replaceTurnText,
  type HeardRecord,
  type VoiceNote,
} from '@genoffice/voice-note'
import { changedWords } from '../src/renderer/ai/changed-words'
import { timeOf } from '../src/renderer/ai/note-skill'
import { AiRun } from '../src/renderer/ai/run'
import App from '../src/renderer/App'
import { OpenNote } from '../src/renderer/note/open-note'
import { LocaleProvider } from '../src/renderer/i18n/locale'
import type { VoiceApi } from '../src/shared/ipc'
import {
  fakeBrowser,
  FakePage,
  markedText,
  noteOf,
  noteScreenOf,
  pieceOf,
  voicesOf,
} from './fake-page'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../src/renderer/export/word', () => ({
  markdownToWord: (markdown: string) => Promise.resolve(new TextEncoder().encode(markdown)),
}))

const SAID = ['표지 사진은 새로 찍죠', '인쇄는 사백 부로 하죠']
const MODELS = {
  transcribe: { file: 'secret-transcribe.gguf', sha256: 'secret-sha' },
  diarize: { file: 'secret-diarize.gguf', sha256: 'secret-sha' },
}
/** Everything in it that nobody may be sent begins with "secret". */
function talk(): VoiceNote {
  const note = noteOf(60)
  const turns = SAID.map((text, i) => {
    const times = { startMs: i * 10_000, endMs: i * 10_000 + 9_000 }
    const own = { id: `secret-turn-${i}`, speaker: `secret-voice-${i}`, text }
    return { ...own, ...times, edited: false, overlap: false, words: [{ text, ...times }] }
  })
  return {
    ...note,
    manifest: { ...note.manifest, id: 'secret-note', models: MODELS },
    transcript: {
      ...note.transcript,
      state: 'done',
      nextMs: 60_000,
      speakers: turns.map(({ speaker }, i) => ({ id: speaker, name: i === 0 ? '김하나' : null })),
      turns,
      lanes: turns.map(({ speaker, startMs, endMs }) => ({ speaker, startMs, endMs })),
    },
    notes: {
      version: 1,
      items: [{ id: 'secret-item', kind: 'memo', atMs: 5_000, text: '배경은 하늘색' }],
      gaps: [],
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
  delete window.aiOfficeEditorChoice
})

const rest = async () => {
  for (let i = 0; i < 12; i++) await act(() => new Promise((done) => setTimeout(done, 0)))
}
async function show(readOnly = false, note = talk()): Promise<void> {
  page.screen = noteScreenOf({
    note,
    filePath: 'C:\\secret-folder\\secret-name.voicenote',
    title: 'secret-name',
    sounds: [{ file: 'secret-sound', startMs: 0, durationMs: 60_000, url: 'secret-url' }],
    unsavedSound: null,
    justRecorded: false,
    readOnly,
  })
  const children = createElement(App)
  await act(async () => root.render(createElement(LocaleProvider, { initial: 'ko', children })))
  await rest()
}
async function ask(text: string, ...answers: Partial<AiStreamChunk>[][]): Promise<void> {
  page.answers = answers
  const box = host.querySelector<HTMLTextAreaElement>('.ai-dock textarea')!
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  await act(async () => {
    set.call(box, text)
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => host.querySelector<HTMLButtonElement>('.ai-send-btn')!.click())
  await rest()
}
let calls = 0
const call = (name: string, input: Record<string, unknown>): Partial<AiStreamChunk>[] => [
  { type: 'tool-call', toolCall: { id: `call-${++calls}`, name, input } },
]
/** What the model got back from the call before this request. */
const resultOf = (request: number): string =>
  page.asked[request]!.messages.flatMap((one) => (one.role === 'tool' ? one.results : [])).at(-1)!
    .output
const texts = () => [...host.querySelectorAll('[data-text]')].map((one) => one.textContent)
const names = () => [...host.querySelectorAll('.vn-turn bdi')].map((one) => one.textContent)
const [first, second] = turnRefsOf(talk())

describe('what is sent', () => {
  it('is nothing until the person sends something', async () => {
    await show()
    expect(host.textContent).toContain('글만 보냅니다. 소리는 보내지 않습니다.')
    expect(host.textContent).toContain('표시와 메모도 함께 갑니다.')
    const starters = [...host.querySelectorAll<HTMLButtonElement>('.ai-starter')]
    expect(starters.map((one) => one.textContent)).toEqual([
      '회의록으로 정리하기',
      '결정한 것과 할 일 뽑기',
      '잘못 받아쓴 낱말 찾기',
    ])
    await act(async () => starters[0]!.click())
    await rest()
    expect(page.asked).toEqual([])
  })

  it('is the text with names, times and memos, and nothing else of the note', async () => {
    await show()
    await ask('정리해 줘', call('read_note', {}), [{ type: 'delta', text: '정리했습니다' }])
    expect(page.asked).toHaveLength(2)
    expect(resultOf(1)).toBe(
      [
        `[${first}] 00:00 김하나: ${SAID[0]}`,
        '* 00:05 메모: 배경은 하늘색',
        `[${second}] 00:10 화자 2: ${SAID[1]}`,
        '',
        '(This was the end.)',
      ].join('\n'),
    )
    expect(JSON.stringify(page.asked)).not.toMatch(/secret|\.opus|voicenote|base64|gguf/i)
    // Nothing of what was said goes along before the model asks for it.
    expect(JSON.stringify(page.asked[0])).not.toContain('사진은')
  })

  it('has tools for the text only, which fit into what every provider takes', async () => {
    await show()
    await ask('안녕')
    const tools = page.asked[0]!.tools!
    const own = [
      ...['read_note', 'correct_text', 'name_speakers', 'create_document'],
      'export_transcript',
    ]
    expect(tools.map(({ name }) => name)).toEqual(expect.arrayContaining(own))
    expect(tools.map(({ name }) => name).join(' ')).not.toMatch(/record|sound|discard|delete|save/)
    expect(JSON.stringify(tools).length).toBeLessThan(54_000)
  })
})

describe('what it changes', () => {
  const card = () => host.querySelector<HTMLElement>('.ai-run-changes')!
  const revert = () =>
    act(async () =>
      card().querySelector<HTMLButtonElement>('[data-action="ai-changes-revert"]')!.click(),
    )
  const work: Partial<AiStreamChunk>[][] = [
    call('correct_text', {
      edits: [
        { ref: second, before: '사백', after: '삼백' },
        { ref: first, before: '없는 말', after: 'x' },
      ],
    }),
    call('name_speakers', { names: [{ speaker: '화자 2', name: '박' }] }),
    [{ type: 'delta', text: '고쳤습니다' }],
  ]

  it('is marked, and goes back as one step', async () => {
    await show()
    await ask('고쳐 줘', ...work)
    expect(texts()).toEqual([SAID[0], '인쇄는 삼백 부로 하죠'])
    expect(names()).toEqual(['김하나', '박'])
    expect(resultOf(1)).toContain('Corrected 1 of 2.')
    expect(resultOf(1)).toContain('these words are not in that turn')
    expect(markedText('vn-ai')).toEqual(['삼백'])
    expect(host.querySelectorAll('[data-changed]')).toHaveLength(1)
    expect(page.api.setDirty).toHaveBeenLastCalledWith(true)
    await revert()
    expect([texts(), names()]).toEqual([SAID, ['김하나', '화자 2']])
    expect([markedText('vn-ai'), card().dataset.state]).toEqual([[], 'reverted'])
    expect(page.api.setDirty).toHaveBeenLastCalledWith(false)
  })

  const undo = () => {
    const keys = { code: 'KeyZ', key: 'z', ctrlKey: true, bubbles: true, cancelable: true }
    return act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', keys)))
  }
  /** Something happens after the first change of the answer, before the next. */
  const between = (happens: () => Promise<void>) => {
    const { aiStream } = page.api.ai
    let asked = 0
    page.api.ai.aiStream = async (request) => {
      if (++asked === 2) await happens()
      return aiStream(request)
    }
  }
  const saved = async () => {
    await act(async () => page.askToSave())
    expect(page.api.save).toHaveBeenCalledTimes(1)
  }

  it.each([
    ['the card', revert],
    ['undo', undo],
  ])('goes back whole with %s although the note was saved in the middle', async (_, back) => {
    await show()
    between(saved)
    await ask('고쳐 줘', ...work)
    expect([texts()[1], names()[1]]).toEqual(['인쇄는 삼백 부로 하죠', '박'])
    await back()
    expect([texts(), names()]).toEqual([SAID, ['김하나', '화자 2']])
    expect(markedText('vn-ai')).toEqual([])
    // The file has the first half of the answer.
    expect(page.api.setDirty).toHaveBeenLastCalledWith(true)
  })

  it('goes back after a save, and what the person took back meanwhile stays so', async () => {
    await show()
    between(undo)
    await ask('고쳐 줘', ...work)
    expect([texts(), names()]).toEqual([SAID, ['김하나', '박']])
    await saved()
    await revert()
    expect(card().dataset.state).toBe('reverted')
    expect([texts(), names()]).toEqual([SAID, ['김하나', '화자 2']])
  })

  it('goes back without the text that was written down meanwhile', () => {
    const screen = noteScreenOf({ note: noteOf(60), justRecorded: false })
    const open = new OpenNote(page.api as unknown as VoiceApi, screen)
    const host = { open, title: '', readOnly: false, marked: null, onMark: () => {} }
    const said = () => open.note.transcript.turns.map(({ text }) => text)
    const called = () => open.note.transcript.speakers.map(({ name }) => name)
    const begins = heardStart(0, open.note.manifest.models)
    const heard = (record: HeardRecord) => open.heardRecord(record, false, begins.run)
    heard(begins)
    heard(voicesOf([0, 0, 10], [1, 10, 20], [0, 20, 60]))
    heard(pieceOf(0, 10, '사백 부로'))
    const run = new AiRun()
    const { id } = open.note.transcript.turns[0]!
    run.edit(host, replaceTurnText(open.note, id, '삼백 부로'), 1)
    heard(pieceOf(10, 20, '네 좋아요'))
    run.edit(host, renameSpeaker(open.note, open.note.transcript.speakers[0]!.id, '김'), 1)
    heard(pieceOf(20, 30, '그럼'))
    expect([said(), called()[0]]).toEqual([['삼백 부로', '네 좋아요', '그럼'], '김'])
    expect(run.takeBack(host)).toBe(true)
    expect([said(), called()[0]]).toEqual([['사백 부로', '네 좋아요', '그럼'], null])
    open.redoStep()
    expect([said(), called()[0]]).toEqual([['삼백 부로', '네 좋아요', '그럼'], '김'])
    // What the person did since is never taken along.
    open.edit(renameSpeaker(open.note, open.note.transcript.speakers[1]!.id, '이'))
    expect(run.takeBack(host)).toBe(false)
    expect(called()).toEqual(['김', '이'])
  })

  it('also goes back with one press of undo', async () => {
    await show()
    await ask('고쳐 줘', ...work)
    await undo()
    expect([texts(), names()]).toEqual([SAID, ['김하나', '화자 2']])
    expect(host.querySelectorAll('[data-changed]')).toHaveLength(0)
  })

  it('does not take along what the person wrote after it', async () => {
    await show()
    await ask('고쳐 줘', ...work)
    const turn = host.querySelector<HTMLElement>('[data-text]')!
    await act(async () => {
      turn.textContent = '내가 고친 글'
      turn.dispatchEvent(new InputEvent('input', { bubbles: true }))
    })
    await revert()
    expect(card().dataset.state).toBe('refused')
    expect(texts()).toEqual(['내가 고친 글', '인쇄는 삼백 부로 하죠'])
  })

  it('names nobody apart who may be the same person: only the person answers that', async () => {
    const note = talk()
    await show(false, {
      ...note,
      transcript: { ...note.transcript, alike: [['secret-voice-0', 'secret-voice-1']] },
    })
    expect(host.querySelector('.vn-alike')).not.toBeNull()
    await ask(
      '이름 붙여 줘',
      call('name_speakers', { names: [{ speaker: '화자 2', name: '박' }] }),
      [{ type: 'delta', text: '못 했습니다' }],
    )
    expect(names()).toEqual(['김하나', '화자 2'])
    expect(resultOf(1)).toContain('may be the same person as another speaker')
    expect(host.querySelector('.vn-alike')).not.toBeNull()
    // The same name tells nobody apart.
    await ask(
      '이름 붙여 줘',
      call('name_speakers', { names: [{ speaker: '화자 2', name: '김하나' }] }),
      [{ type: 'delta', text: '했습니다' }],
    )
    expect(names()).toEqual(['김하나', '김하나'])
    expect(host.querySelector('.vn-alike')).not.toBeNull()
  })

  it('is nothing in a note that can only be read', async () => {
    await show(true)
    await ask('고쳐 줘', ...work)
    expect(texts()).toEqual(SAID)
    expect(resultOf(1)).toContain('newer version')
    expect(card()).toBeNull()
  })

  it('can be a document of its own, and the note stays as it is', async () => {
    await show()
    const input = { type: 'docx', title: '회의록', content: '# 회의록' }
    await ask('문서로', call('create_document', input), [{ type: 'delta', text: '만들었습니다' }])
    const made = page.api.makeDocument.mock.lastCall![0]
    expect(made).toMatchObject({ kind: 'docx', title: '회의록', byAi: true })
    expect(new TextDecoder().decode(made.bytes)).toBe('# 회의록')
    expect(resultOf(1)).toBe('Made "회의.hwp" and opened it in a tab of its own.')
    expect(page.api.setDirty).not.toHaveBeenCalled()
  })

  it('can be a table of all that was said, which the app writes and not the AI', async () => {
    await show()
    const asked = call('export_transcript', { type: 'csv' })
    await ask('엑셀로 정리해 줘', asked, [{ type: 'delta', text: '만들었습니다' }])
    const made = page.api.makeDocument.mock.lastCall![0]
    expect(made).toMatchObject({ kind: 'csv', byAi: true })
    const lines = new TextDecoder().decode(made.bytes).split('\r\n')
    expect(lines[0]).toBe('시작,끝,화자,말')
    expect(lines).toHaveLength(SAID.length + 2)
    for (const said of SAID) expect(lines.join('\n')).toContain(said)
    expect(resultOf(1)).toContain('opened it in a tab of its own')

    await ask('그림으로', call('export_transcript', { type: 'png' }), [{ type: 'delta', text: '' }])
    expect(page.api.makeDocument).toHaveBeenCalledTimes(1)
  })
})

it('is nowhere to be seen when AI is off, and all else works', async () => {
  const off = { ai: false, off: [] }
  window.aiOfficeEditorChoice = {
    get: () => Promise.resolve(off),
    onChange: () => () => {},
  } as never
  await show()
  expect(host.querySelector('.ai-dock, .ai-rail, .copilot, [class*="ai-"]')).toBeNull()
  const buttons = [...host.querySelectorAll('button')]
  expect(buttons.some((one) => (one.ariaLabel ?? one.textContent)!.includes('AI'))).toBe(false)
  expect(buttons.some((one) => one.textContent === '문서로 만들기')).toBe(true)
  expect(texts()).toEqual(SAID)
})

it('finds the words that are new in a text', () => {
  const changed = (before: string, now: string) =>
    changedWords(before, now).map(({ start, end }) => now.slice(start, end))
  expect(changed('인쇄는 사백 부로 하죠', '인쇄는 삼백 부로 하죠')).toEqual(['삼백'])
  expect(changed('a b c d e', 'a X Y c d Z e')).toEqual(['X Y', 'Z'])
  expect(changed('a b c', 'a c')).toEqual([])
  expect(changed('', 'new words')).toEqual(['new words'])
})

it('reads times as they are shown', () => {
  expect([timeOf('02:05'), timeOf('1:02:05'), timeOf('soon'), timeOf(5)]).toEqual([
    125_000,
    3_725_000,
    undefined,
    undefined,
  ])
})
