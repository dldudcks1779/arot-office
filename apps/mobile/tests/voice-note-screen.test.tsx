import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addItem,
  bytesSource,
  createNote,
  addRecord,
  heardStart,
  openNote,
  replaceTurnText,
  withHeard,
  writeNote,
  type ByteSink,
  type Heard,
  type HeardRecord,
  type VoiceNote,
} from '@genoffice/voice-note'
import type { MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { EditorAiContext, EditorAiUndo, EditorHost } from '../src/renderer/editors/editorKind'
import { createVoiceAiRun } from '../src/renderer/editors/voice/ai/voiceAi'
import { VoiceDocument } from '../src/renderer/editors/voice/document'
import { voiceService } from '../src/renderer/editors/voice/host/service'
import { pieceEnds, SoundPieces } from '../src/renderer/editors/voice/player/pieces'
import { fileNameOf } from '../src/renderer/editors/voice/export/make'
import { SYSTEM_BACK } from '../src/renderer/shell/backStack'
import { FakeAudio, marked, sounds } from './helpers/soundAndMarks'
import {
  beginAnew,
  byId,
  command,
  fileOf,
  named,
  newNote,
  noteDown,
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
import { SAID } from './helpers/voicePhone'

// A note on the phone: read, corrected, heard and given away, in the whole app.
vi.mock('../src/renderer/editors/voice/released', () => ({ hasVoiceNotes: true }))

beforeEach(beginAnew)
afterEach(putAway)

const MODEL = { file: 'm.gguf', sha256: 'aa' }
const piece = (from: number, to: number, said: string): HeardRecord => {
  const times = { startMs: from * 1e3, endMs: to * 1e3 }
  return { kind: 'piece', ...times, text: said, words: said ? [{ text: said, ...times }] : [] }
}

/** A note as a computer saved it: three voices, of which two sound alike. */
function fromComputer(): VoiceNote {
  const note = createNote({
    segments: [{ file: 'audio/0001.opus', durationMs: 40_000, source: 'recorded' }],
    createdAt: '2026-12-20T05:30:00.000Z',
    language: 'ko',
  })
  const records: HeardRecord[] = [
    heardStart(0, { transcribe: MODEL, diarize: MODEL }),
    {
      kind: 'voices',
      stretches: [
        { voice: 1, startMs: 0, endMs: 10_000 },
        { voice: 2, startMs: 10_000, endMs: 16_000 },
        { voice: 3, startMs: 30_000, endMs: 34_000 },
      ],
    },
    piece(0, 10, '예산부터 보겠습니다.'),
    piece(10, 16, '삼백 부면 충분합니다.'),
    piece(16, 30, ''),
    piece(30, 40, '그렇게 하지요.'),
    { kind: 'alike', groups: [[1, 3]] },
  ]
  const heard = records.reduce<Heard | null>(addRecord, null)
  const done = withHeard(note, heard!)
  return addItem(done, { kind: 'memo', atMs: 12_000, text: '부수 확인' }, 'm1')
}

async function bytesOf(note: VoiceNote): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array[] = []
  const sink: ByteSink = { write: async (chunk) => void parts.push(chunk.slice()) }
  const sound = new Uint8Array(5_000).map((_, i) => (i * 7) % 251)
  await writeNote({ note, sounds: new Map([['audio/0001.opus', bytesSource(sound)]]), sink })
  return new Uint8Array(Buffer.concat(parts))
}

async function openFromComputer(note = fromComputer()): Promise<void> {
  phone.documents.set('pc', { name: '회의.voicenote', bytes: await bytesOf(note) })
  await openApp()
  await press(document.querySelector('[data-testid="home-recent-list"] button'))
  await until(() => byId('editor-header') && turns().length > 0)
  await settle()
}

const turns = () => [...document.querySelectorAll<HTMLElement>('[data-text]')]
const said = () => turns().map((one) => one.textContent)
const names = () => [...document.querySelectorAll('.voice-turn bdi')].map((one) => one.textContent)
const times = () => [...document.querySelectorAll<HTMLElement>('.voice-turn .voice-seek')]
const isOpen = (id: string) => byId(id) !== null

async function write(element: HTMLElement, value: string): Promise<void> {
  await act(async () => {
    element.focus()
    element.textContent = value
    element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
  })
  await settle(20)
}
async function fill(input: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!
    set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function caretAt(element: HTMLElement, offset: number): void {
  element.focus()
  getSelection()!.collapse(element.firstChild, offset)
}

describe('a note made on a computer', () => {
  it('opens to be read, and is corrected and saved here', async () => {
    await openFromComputer()
    expect(said()).toEqual(['예산부터 보겠습니다.', '삼백 부면 충분합니다.', '그렇게 하지요.'])
    expect(turns()[0]!.hasAttribute('contenteditable')).toBe(false)

    await press('editor-mode-toggle')
    expect(turns()[0]!.getAttribute('contenteditable')).toBe('plaintext-only')
    await write(turns()[1]!, '삼백 부로 충분합니다.')
    caretAt(turns()[0]!, 5)
    await press('voice-split')
    expect(said()).toEqual(['예산부터', '보겠습니다.', '삼백 부로 충분합니다.', '그렇게 하지요.'])

    await press('editor-mode-toggle')
    await until(() => command('mobile_voice_note_write').length === 1)
    const { note, sounds } = await fileOf('pc')
    expect(note.transcript.turns.map(({ text }) => text)).toEqual(said())
    expect(sounds.size).toBe(1)
    expect(note.notes.items).toHaveLength(1)
  })

  it('takes one action back with one undo', async () => {
    await openFromComputer()
    await press('editor-mode-toggle')
    await write(turns()[0]!, '예산부터 볼까요.')
    expect(turns()[0]!.textContent).toBe('예산부터 볼까요.')
    await press(document.querySelector('[aria-label="실행취소"]'))
    expect(said()[0]).toBe('예산부터 보겠습니다.')
  })

  it('says where to tap when nothing can be split', async () => {
    await openFromComputer()
    await press('editor-mode-toggle')
    ;(document.activeElement as HTMLElement | null)?.blur()
    await press('voice-split')
    await until(() => text().includes('글에서 나눌 자리를 누른 뒤'))
  })

  it('is written down from its own file when that was not finished', async () => {
    const note = fromComputer()
    const { transcript } = note
    await openFromComputer({
      ...note,
      transcript: { ...transcript, state: 'partial', nextMs: 16_000 },
    })
    // The engine gets a file that it can read, not the document of another app.
    await until(() => phone.hearing)
    expect(phone.hearing!.sounds[0]!.file).toMatch(/^voice\/open\//)
  })
})

describe('speakers', () => {
  it('gives a turn to somebody else, which turns editing on', async () => {
    await openFromComputer()
    expect(names()).toEqual(['화자 1', '화자 2', '화자 3'])
    await press(document.querySelectorAll('.voice-turn button.voice-name')[1])
    await until(() => isOpen('voice-who'))
    expect(byId('voice-who')!.textContent).toContain('삼백 부면 충분합니다.')
    await press('voice-who-0')
    // Nobody is left to be number two, so the numbers close up.
    expect(names()).toEqual(['화자 1', '화자 1', '화자 2'])
    expect(turns()[0]!.hasAttribute('contenteditable')).toBe(true)
  })

  it('names them in the whole text', async () => {
    await openFromComputer()
    await press('voice-view-speakers')
    const field = byId('voice-person-0')!.querySelector('input')!
    await fill(field, '김민서')
    expect(names()[0]).toBe('김민서')
    // Letter by letter it is still one step.
    await fill(field, '김민서 ')
    expect(field.value).toBe('김민서 ')
  })

  it('merges the chosen ones, and the name a person gave stays', async () => {
    await openFromComputer()
    await press('voice-view-speakers')
    await fill(byId('voice-person-1')!.querySelector('input')!, '이도윤')
    await press('voice-merge')
    expect(byId('voice-merge-now')!.hasAttribute('disabled')).toBe(true)
    await press(byId('voice-person-0')!.querySelector('input'))
    await press(byId('voice-person-1')!.querySelector('input'))
    expect(byId('voice-merge-now')!.textContent).toBe('이도윤으로 합치기')
    await press('voice-merge-now')
    expect(names()).toEqual(['이도윤', '이도윤', '화자 2'])
    await press(document.querySelector('[aria-label="실행취소"]'))
    expect(names()).toEqual(['화자 1', '이도윤', '화자 3'])
  })

  it('asks about two who sound alike, lets them be heard, and takes no for an answer', async () => {
    await openFromComputer()
    await until(() => isOpen('voice-alike-hint'))
    await press('voice-alike-open')
    expect(byId('voice-alike')!.textContent).toContain('화자 1과 화자 3은 같은 사람으로 보입니다')
    await press('voice-alike-hear')
    await until(() => !FakeAudio.last.paused)
    expect(FakeAudio.last.currentTime).toBeLessThan(6)
    expect(names()).toEqual(['화자 1', '화자 2', '화자 3'])
    await press('voice-alike-no')
    expect(isOpen('voice-alike')).toBe(false)
    expect(FakeAudio.last.paused).toBe(true)
    await press('editor-mode-toggle')
    await until(() => command('mobile_voice_note_write').length === 1)
    const { transcript } = (await fileOf('pc')).note
    expect(transcript.notAlike).toHaveLength(1)
  })

  it('makes one of them when the person says so', async () => {
    await openFromComputer()
    await press('voice-view-speakers')
    await press('voice-alike-join')
    expect(names()).toEqual(['화자 1', '화자 2', '화자 1'])
    expect(isOpen('voice-alike')).toBe(false)
  })
})

describe('listening', () => {
  it('plays from the time that is tapped, and marks the word', async () => {
    await openFromComputer()
    expect(command('mobile_voice_sound')).toEqual([])
    await press(times()[1])
    await until(() => FakeAudio.last.src && !FakeAudio.last.paused)
    const { args } = command('mobile_voice_sound')[0]!
    expect(args).toMatchObject({ fromMs: 0, toMs: 40_000, length: 5_000 })
    expect(args.file).toMatch(/^voice\/open\//)
    expect(FakeAudio.last.currentTime).toBe(10)
    await until(() => marked('vn-heard').length === 1)
    expect(marked('vn-heard')).toEqual(['삼백 부면 충분합니다.'])
    expect(byId('voice-time')!.textContent).toContain('0:10 / 00:40')
    await press('voice-play')
    expect(FakeAudio.last.paused).toBe(true)
  })

  it('goes where the finger is lifted', async () => {
    await openFromComputer()
    const strip = byId('voice-strip')!
    strip.getBoundingClientRect = () => ({ left: 10, right: 410, width: 400 }) as DOMRect
    const touch = (kind: string, clientX: number) =>
      act(async () => {
        const event = new MouseEvent(kind, { bubbles: true, clientX, button: 0 })
        strip.dispatchEvent(event)
      })
    await touch('pointerdown', 110)
    await touch('pointermove', 310)
    expect(strip.dataset.time).toBe('00:30')
    // The sound waits for the finger.
    expect(command('mobile_voice_sound')).toEqual([])
    await touch('pointerup', 310)
    expect(strip.dataset.time).toBeUndefined()
    expect(strip.getAttribute('aria-valuenow')).toBe('30')
    await press('voice-play')
    await until(() => !FakeAudio.last.paused)
    expect(FakeAudio.last.currentTime).toBe(30)
  })

  it('has the speeds and the quiet places in a sheet, and remembers them', async () => {
    await openFromComputer()
    await press('voice-time')
    await until(() => isOpen('voice-listen'))
    await press(named('1.5배') ?? [...document.querySelectorAll('[role="radio"]')].at(2))
    expect(FakeAudio.last.playbackRate).toBe(1.5)
    await press('voice-forward5')
    expect(byId('voice-time')!.textContent).toContain('0:05')
    await press('voice-skip-quiet')
    expect(localStorage.getItem('voice.speed')).toBe('1.5')
    expect(localStorage.getItem('voice.skipQuiet')).toBe('0')
  })

  it('says so when the sound cannot be read, and the text stays', async () => {
    await openFromComputer()
    phone.refuse.set('mobile_voice_sound', 'not-a-sound')
    await press('voice-play')
    await until(() => text().includes('여기의 소리를 읽을 수 없습니다.'))
    expect(said()).toHaveLength(3)
    phone.refuse.clear()
    await press('voice-play')
    await until(() => !FakeAudio.last.paused)
  })

  it('lets go of the sounds when the note is closed', async () => {
    await openFromComputer()
    await press('voice-play')
    await until(() => sounds.size === 1)
    await press('editor-back-btn')
    await until(() => byId('mobile-home-screen'))
    await until(() => sounds.size === 0)
  })
})

describe('where a long sound is cut', () => {
  const lane = (from: number, to: number) => ({ startMs: from * 1e3, endMs: to * 1e3 })

  it('is a quiet place near every two minutes', () => {
    expect(pieceEnds(0, 130_000, [])).toEqual([130_000])
    expect(pieceEnds(0, 300_000, [lane(0, 110), lane(114, 300)])).toEqual([
      112_000, 232_000, 300_000,
    ])
    // Somebody speaks all the time.
    expect(pieceEnds(5_000, 300_000, [lane(0, 300)])).toEqual([125_000, 245_000, 300_000])
  })

  it('is sooner in a sound that takes the phone long', () => {
    const lengths = (file: string) =>
      new SoundPieces(
        [{ file, startMs: 0, durationMs: 95_000 }],
        [lane(0, 28), lane(32, 95)],
        new Set([file]),
        async () => new Blob(),
      ).sounds.map(({ durationMs }) => durationMs)
    expect(lengths('audio/1.m4a')).toEqual([30_000, 30_000, 35_000])
    expect(lengths('audio/1.ogg')).toEqual([95_000])
  })
})

describe('giving it away', () => {
  it('makes a text of the note', async () => {
    await openFromComputer()
    await press('editor-share-btn')
    await until(() => isOpen('voice-export'))
    await press('voice-export-md')
    await press('voice-export-make')
    await until(() => phone.shared.length === 1)
    const [{ name, bytes }] = phone.shared as [{ name: string; bytes: Uint8Array }]
    expect(name).toBe('회의.md')
    const made = new TextDecoder().decode(bytes)
    expect(made).toContain('화자 1')
    expect(made).toContain('삼백 부면 충분합니다.')
    // Memos only go along when they are asked for.
    expect(made).not.toContain('부수 확인')
    await until(() => !isOpen('voice-export'))
  })

  it('chooses the note file on [Share], and sends only its text until more is chosen', async () => {
    await openFromComputer()
    await press('editor-share-btn')
    await until(() => isOpen('voice-export'))
    await press('voice-export-make')
    await until(() => phone.shared.length === 1)
    expect(phone.shared[0]!.name).toBe('회의.voicenote')
    const sent = await openNote(bytesSource(phone.shared[0]!.bytes))
    expect([sent.sounds.size, sent.note.notes.items.length]).toEqual([0, 0])
  })

  it('gives a copy without the sound unless the person wants it', async () => {
    await openFromComputer()
    await press('editor-share-btn')
    await press('voice-export-voicenote')
    await press('voice-export-make')
    await until(() => phone.shared.length === 1)
    const without = await openNote(bytesSource(phone.shared[0]!.bytes))
    expect([without.sounds.size, without.note.notes.items.length]).toEqual([0, 0])

    await press('editor-share-btn')
    await press('voice-export-voicenote')
    await press('voice-export-sound')
    await press('voice-export-make')
    await until(() => phone.shared.length === 2)
    expect((await openNote(bytesSource(phone.shared[1]!.bytes))).sounds.size).toBe(1)
    // The note itself stays as it was.
    expect(command('mobile_voice_note_write')).toEqual([])
  })

  it('is a text file with the title above what was said', async () => {
    await openFromComputer()
    await press('editor-share-btn')
    await press('voice-export-txt')
    await press('voice-export-make')
    await until(() => phone.shared.length === 1)
    const [{ name, bytes }] = phone.shared as [(typeof phone.shared)[number]]
    expect(name.endsWith('.txt')).toBe(true)
    const said = new TextDecoder().decode(bytes)
    expect(said.split('\n\n').length).toBeGreaterThan(1)
    expect(said).not.toContain('**')
  })

  it('stays open and says so when it was not made', async () => {
    await openFromComputer()
    phone.refuse.set('mobile_voice_build_add', 'diskFull')
    await press('editor-share-btn')
    await press('voice-export-srt')
    await press('voice-export-make')
    await until(() => text().includes('저장 공간에 자리가 모자라 만들지 못했습니다.'))
    expect(isOpen('voice-export')).toBe(true)
  })

  it('gives files names that every phone can keep', () => {
    expect(fileNameOf('회의/12월: "예산"', 'hwp')).toBe('회의 12월 예산.hwpx')
    expect(fileNameOf('../..', 'md')).toBe('Voice note.md')
  })
})

describe('the rest of what can be done', () => {
  const more = async () => {
    await press('editor-more-btn')
    await until(() => isOpen('editor-more-sheet'))
  }
  const isOff = (id: string) => byId(`editor-more-${id}`)!.hasAttribute('disabled')

  it('goes on with the recording, and what comes is added to the end', async () => {
    await openFromComputer()
    await more()
    await press('editor-more-voice-more')
    await until(() => byId('voice-finish'))
    const { base } = phone.json<{ base: unknown }>(`${phone.session}/note.json`)!
    expect(base).toMatchObject({ path: 'pc', appendFromMs: 40_000 })
  })

  it('writes it down again in another language, as one step', async () => {
    await openFromComputer()
    await more()
    await press('editor-more-voice-again')
    await press('voice-again-ok')
    await until(() => phone.hearing)
    // The words first: which voices are one person is asked of the new text afterwards.
    expect(phone.hearing).toMatchObject({ redo: true })
    expect(phone.hearing).not.toHaveProperty('alike')
    expect(phone.hearing).not.toHaveProperty('stretches')
    await act(async () => phone.hear([SAID[0]!, { ...SAID[1]!, endMs: 40_000 } as HeardRecord]))
    await until(() => said().join(' ').includes('시작합시다.'))
    // The text heard again is the note's now, in the place of the old one.
    await until(() => command('mobile_voice_heard_adopt').length === 1)
    const folder = `voice/sessions/${command('mobile_voice_heard_adopt')[0]!.args.session}`
    expect([
      phone.files.has(`${folder}/heard.json`),
      phone.files.has(`${folder}/redo.json`),
    ]).toEqual([true, false])
    await press('editor-mode-toggle')
    await press(document.querySelector('[aria-label="실행취소"]'))
    expect(said()).toContain('예산부터 보겠습니다.')
  })

  /** The note of the computer without the screens, and a way to open it once more. */
  async function openedAlone() {
    phone.documents.set('pc', { name: '회의.voicenote', bytes: await bytesOf(fromComputer()) })
    const service = voiceService(phone.transport)
    const host = { translate: (key: string) => key, markDirty: () => {}, showToast: () => {} }
    const session = phone.sessionOf('pc') as MobileDocSession
    const doc = new VoiceDocument(service, host as unknown as EditorHost, session)
    let path = ''
    // Only once begin asks for it: the clean-up at the start would take an earlier copy away.
    await doc.begin(async () => ({ path: (path = await service.files.open('of-pc')) }))
    return { doc, openedNext: () => service.open({ path }) }
  }
  const redos = () => [...phone.files.keys()].filter((name) => name.endsWith('redo.json'))

  it.each([
    ['undone', false],
    ['not saved', true],
  ])('forgets the new text at once when it is %s, before anything was kept', async (_, leaves) => {
    const { doc, openedNext } = await openedAlone()
    await doc.hearAgain('en')
    await until(() => phone.hearing)
    phone.hear([SAID[0]!, { ...SAID[1]!, endMs: 40_000 } as HeardRecord])
    await until(() => doc.note.transcript.turns.some(({ text }) => text.includes('시작합시다.')))
    if (leaves) doc.dropChanges()
    else doc.undo()
    doc.dispose()

    const next = await openedNext()
    expect([next.doc.redo, next.doc.edited]).toEqual([null, null])
    expect(next.doc.now.transcript.turns[0]!.text).toBe('예산부터 보겠습니다.')
    expect(redos()).toEqual([])
  })

  it('takes the new text also when the note was saved while it was made', async () => {
    const { doc, openedNext } = await openedAlone()
    const texts = () => doc.note.transcript.turns.map((turn) => turn.text)
    const correct = (value: string) =>
      doc.edit(replaceTurnText(doc.note, doc.note.transcript.turns[0]!.id, value))
    await doc.hearAgain('en')
    await until(() => phone.hearing)
    phone.hear([SAID[0]!, piece(0, 10, 'first half')], null)
    await until(() => doc.screen.screen === 'note' && doc.screen.view.hearing.kind === 'hearing')
    correct('예산을 보겠습니다.')
    // The engine rests for the save, and goes on where it was.
    expect(await doc.save(false)).toBe(true)
    await until(() => phone.hearing)
    expect(phone.hearing).toMatchObject({ redo: true, fromMs: 10_000 })
    phone.hear([piece(10, 40, 'second half')])
    await until(() => texts().join(' ') === 'first half second half')

    // What becomes of another change is nothing to it.
    correct('x')
    doc.undo()
    await settle()
    expect(texts().join(' ')).toBe('first half second half')
    doc.dispose()
    const next = await openedNext()
    expect(next.doc.now.transcript.turns.map((turn) => turn.text)).toEqual(texts())
  })

  it('deletes the sound only after a question, and never of a note that is not saved', async () => {
    await openFromComputer()
    await press('editor-mode-toggle')
    await write(turns()[0]!, '고친 글')
    await more()
    expect(isOff('voice-delete-sound')).toBe(true)
    expect(byId('editor-more-voice-delete-sound')!.textContent).toContain('먼저 노트를 저장하세요')
    await press(byId('editor-more-sheet')!.querySelector('[aria-label="취소"]'))
    await press('editor-mode-toggle')
    await until(() => command('mobile_voice_note_write').length === 1)

    await more()
    await press('editor-more-voice-delete-sound')
    expect(byId('voice-delete-sound')!.textContent).toContain('되돌릴 수 없습니다.')
    expect((await fileOf('pc')).sounds.size).toBe(1)
    await press('voice-delete-sound-ok')
    await until(() => text().includes('소리를 지웠습니다.'))
    const { note, sounds } = await fileOf('pc')
    expect([sounds.size, note.manifest.soundRemoved]).toEqual([0, true])
    expect(note.transcript.turns[0]!.text).toBe('고친 글')
    // Nothing is left to hear, and nothing offers it.
    expect(isOpen('voice-play')).toBe(false)
    expect(isOpen('voice-strip')).toBe(false)
    await more()
    expect(isOff('voice-more')).toBe(true)
    expect(isOff('voice-again')).toBe(true)
  })

  it('shows marks and memos, and keeps a mark at the place that is heard', async () => {
    await openFromComputer()
    await press('editor-mode-toggle')
    await press('voice-edit-mark')
    await more()
    await press('editor-more-voice-items')
    const rows = byId('voice-items')!.querySelectorAll('li')
    expect(rows).toHaveLength(2)
    expect(rows[1]!.querySelector('textarea')!.value).toBe('부수 확인')
    await press(rows[0]!.querySelector('button:last-child'))
    expect(byId('voice-items')!.querySelectorAll('li')).toHaveLength(1)
  })
})

describe('a memo that is corrected', () => {
  const box = () => byId('voice-items')!.querySelector<HTMLTextAreaElement>('textarea')!
  const shown = async () => {
    if (!isOpen('voice-items')) {
      await press('editor-more-btn')
      await press('editor-more-voice-items')
    }
    return box().value
  }
  const back = () =>
    act(async () => void (window as unknown as Record<string, () => boolean>)[SYSTEM_BACK]!())
  const drag = async () => {
    const grip = byId('voice-items')!.querySelector('.mobile-sheet-grip')!
    for (const [kind, clientY] of [
      ['down', 100],
      ['move', 300],
      ['up', 300],
    ] as const) {
      const event = new MouseEvent(`pointer${kind}`, { bubbles: true, clientY })
      await act(async () => void grip.dispatchEvent(event))
    }
  }

  for (const [way, leave] of [
    ['Back', back],
    ['dragging the sheet down', drag],
  ] as const) {
    it(`is kept when the list goes away with ${way}`, async () => {
      await openFromComputer()
      expect(await shown()).toBe('부수 확인')
      await act(async () => box().focus())
      // The space is still there for the next word.
      await fill(box(), '부수 다시 ')
      expect(box().value).toBe('부수 다시 ')
      await fill(box(), '부수 다시 확인 ')
      await leave()
      await until(() => !isOpen('voice-items'))
      expect(await shown()).toBe('부수 다시 확인')
      await leave()
      await until(() => !isOpen('voice-items'))
      await press('editor-mode-toggle')
      await press(document.querySelector('[aria-label="실행취소"]'))
      expect(await shown()).toBe('부수 확인')
    })
  }

  it('stands at its time in the text, and is corrected there while the note is edited', async () => {
    await openFromComputer()
    const inText = () => byId('voice-item')!
    expect(inText().textContent).toContain('메모')
    expect(inText().previousElementSibling!.className).toContain('voice-turn')
    const field = () => inText().querySelector('textarea')!
    expect([field().value, field().readOnly]).toEqual(['부수 확인', true])
    expect(inText().querySelector('[aria-label*="지우기"]')).toBeNull()
    await press('editor-mode-toggle')
    expect(field().readOnly).toBe(false)
    await act(async () => field().focus())
    await fill(field(), '부수 확인\n화요일까지')
    expect(await shown()).toBe('부수 확인\n화요일까지')
    await back()
    await until(() => !isOpen('voice-items'))
    await press(inText().querySelector('[aria-label*="지우기"]'))
    expect(byId('voice-item')).toBeNull()
  })

  it('has its words again when it was emptied', async () => {
    await openFromComputer()
    await shown()
    await act(async () => box().focus())
    for (const typed of ['부수', '부', '']) await fill(box(), typed)
    expect(box().value).toBe('')
    await back()
    await until(() => !isOpen('voice-items'))
    expect(await shown()).toBe('부수 확인')
  })

  it('is kept letter by letter while it is recorded, and the last of them stays', async () => {
    await openApp()
    await record(5_000)
    await noteDown('처음 메모')
    await settle()
    const session = phone.session!
    const kept = () => JSON.stringify(phone.json(`${session}/notes.json`))
    expect(kept()).toContain('처음 메모')
    // The first of the writes is the slowest.
    const { invoke } = phone.transport
    let wait = 120
    vi.spyOn(phone.transport, 'invoke').mockImplementation(async (name, args) => {
      if (name === 'mobile_voice_folder_write') {
        await new Promise((done) => setTimeout(done, (wait = Math.max(0, wait - 40))))
      }
      return invoke(name, args)
    })
    const memo = document.querySelector<HTMLTextAreaElement>('.vn-pad textarea')!
    await act(async () => memo.focus())
    for (const typed of ['처음 메모 ㄱ', '처음 메모 고', '처음 메모 고침']) await fill(memo, typed)
    expect(memo.value).toBe('처음 메모 고침')
    await back()
    await until(() => byId('mobile-home-screen'))
    await until(() => kept().includes('처음 메모 고침'))
    await settle(200)
    expect(kept()).toContain('처음 메모 고침')
    vi.restoreAllMocks()
  })
})

describe('AI', () => {
  it('has no place where it is off', async () => {
    await openFromComputer()
    const places = ['tablet-ai-toggle', 'phone-view-ai-btn', 'phone-ai-open-btn']
    expect(places.some(isOpen)).toBe(false)
    await press('editor-mode-toggle')
    expect(places.some(isOpen)).toBe(false)
  })

  it('says what is sent before anything is, and offers what suits a recording', async () => {
    phone.prefs = { ...phone.prefs, aiEnabled: true }
    await openFromComputer()
    await press('tablet-ai-toggle')
    await until(() => isOpen('ai-start-lines'))
    expect(byId('ai-start-lines')!.textContent).toBe(
      '글만 보냅니다. 소리는 보내지 않습니다. 표시와 메모도 함께 갑니다.',
    )
    expect(command('mobile_ai_stream_start')).toEqual([])
  })
})

describe('what the AI does with a note', () => {
  async function aiOn() {
    phone.documents.set('pc', { name: '회의.voicenote', bytes: await bytesOf(fromComputer()) })
    const service = voiceService(phone.transport)
    const host = {
      translate: (key: string) => key,
      markDirty: () => {},
      showToast: vi.fn(),
    }
    const session = phone.sessionOf('pc') as MobileDocSession
    const doc = new VoiceDocument(service, host as unknown as EditorHost, session)
    await doc.begin(async () => ({ path: await service.files.open('of-pc') }))
    const undo: { last: EditorAiUndo | null } = { last: null }
    let mode = 'view'
    const ctx = {
      getMode: () => mode,
      switchToEdit: () => void (mode = 'edit'),
      setUndo: (entry: EditorAiUndo | null) => void (undo.last = entry),
      getLang: () => 'ko',
    } as unknown as EditorAiContext
    const { skill } = createVoiceAiRun(doc, ctx)
    const call = (name: string, input: Record<string, unknown>) =>
      skill.executeTool({ id: '1', name, input })
    const { text } = { text: (await call('read_note', {})).output }
    const ref = /\[(\w+)\] 00:10/.exec(text)![1]!
    return { doc, host, undo, call, text, ref, mode: () => mode }
  }

  it('gives it the text, and nothing about files or sound', async () => {
    const { doc, text } = await aiOn()
    expect(text).toContain('삼백 부면 충분합니다.')
    expect(text).not.toMatch(/voice\/|\.opus|voicenote/)
    doc.dispose()
  })

  it('corrects words and names people as one step, which is shown and taken back', async () => {
    const { doc, undo, call, ref, mode } = await aiOn()
    const before = doc.note
    await call('correct_text', { edits: [{ ref, before: '부면', after: '부로' }] })
    await call('name_speakers', { names: [{ speaker: '화자 2', name: '이도윤' }] })
    expect(mode()).toBe('edit')
    expect(doc.note.transcript.turns[1]!.text).toBe('삼백 부로 충분합니다.')
    expect(undo.last!.changes!.lines).toEqual([
      { kind: 'named', from: '화자 2', to: '이도윤' },
      { kind: 'replace', from: '부면', to: '부로', showable: true },
    ])
    expect(undo.last!.undo()).toBe(true)
    expect(doc.note).toEqual(before)
    expect(undo.last).toBeNull()
    doc.dispose()
  })

  it('does not take back what the person wrote since', async () => {
    const { doc, host, undo, call, ref } = await aiOn()
    await call('correct_text', { edits: [{ ref, before: '부면', after: '부로' }] })
    const { id } = doc.note.transcript.turns[0]!
    doc.edit(replaceTurnText(doc.note, id, '내가 고친 글'))
    const now = doc.note
    expect(undo.last!.undo()).toBe(false)
    expect(doc.note).toBe(now)
    expect(host.showToast).toHaveBeenCalled()
    doc.dispose()
  })

  it('makes a document, and the phone asks where it goes', async () => {
    const { doc, call } = await aiOn()
    const made = await call('create_document', {
      type: 'md',
      title: '회의록',
      content: '# 회의록\n\n- 삼백 부',
    })
    expect(made.output).toContain('회의록.md')
    expect(phone.shared.map(({ name }) => name)).toEqual(['회의록.md'])
    expect(new TextDecoder().decode(phone.shared[0]!.bytes)).toContain('- 삼백 부')
    doc.dispose()
  })
})

describe('an audio file', () => {
  async function openSound(): Promise<void> {
    await openApp()
    await newNote()
    await press('voice-open-sound')
    await until(() => phone.reading)
  }

  it('becomes a note with the name of the file, and is written down', async () => {
    await openSound()
    phone.importing = { step: 'reading', done: 30, whole: 100 }
    await until(() => byId('voice-opening')?.textContent?.includes('30%'))
    // The microphone is closed meanwhile, and nobody finds the half of it.
    expect(command('mobile_voice_meter').at(-1)!.args.on).toBe(false)
    const { session } = phone.reading!
    expect(phone.json(`${session}/note.json`)).toMatchObject({ kind: 'import', gone: true })
    await act(async () => phone.reading!.done())
    await until(() => byId('editor-header')?.textContent?.includes('면담.voicenote'))
    await until(() => phone.hearing)
    const { file } = phone.hearing!.sounds[0]!
    expect(file).toBe(`voice/sessions/${session}/audio/0001.m4a`)
    expect(phone.json(`${session}/note.json`)).not.toHaveProperty('gone')
    // It is the person's file, and not a recording that has to be decided about.
    expect(byId('voice-settle')).toBeNull()
    await press('voice-play')
    await until(() => !FakeAudio.last.paused)
  })

  it('asks for the models as a recording does', async () => {
    phone.models = { ready: false, bytes: 495_000_000, have: 0 }
    await openSound()
    await act(async () => phone.reading!.done(true))
    await until(() => isOpen('voice-models'))
    expect(text()).toContain('연 오디오 파일의 일부를 읽지 못했습니다.')
  })

  it('leaves nothing when it is stopped, left or refused', async () => {
    await openSound()
    phone.importing = { step: 'copying', done: 3 << 20, whole: 0 }
    await until(() => isOpen('voice-opening-stop'))
    // How much is there, as nobody knows how much there will be.
    await until(() => byId('voice-opening')!.textContent!.includes('3MB'))
    await press('voice-opening-stop')
    await until(() => isOpen('voice-start') && phone.folders.length === 0)

    await press('voice-open-sound')
    await until(() => phone.reading)
    await act(async () => phone.reading!.fail('amr'))
    await until(() => text().includes('AMR 파일은 열 수 없습니다.'))
    expect(phone.folders).toEqual([])

    await press('voice-open-sound')
    await until(() => phone.reading && isOpen('voice-opening'))
    await press('voice-back')
    await until(() => byId('mobile-home-screen') && phone.folders.length === 0)
  })

  it('says why it cannot be opened while a recording is made, and leaves nothing', async () => {
    // An iPhone refuses it: the recorder has the sound of the phone to itself.
    phone.refuse.set('mobile_voice_import', 'recording')
    await openApp()
    await newNote()
    await press('voice-open-sound')
    await until(() => text().includes('녹음하는 동안에는 파일을 열 수 없습니다.'))
    expect(phone.folders).toEqual([])
    expect(byId('voice-start')!.hasAttribute('disabled')).toBe(false)
  })

  it('is listed by its name while it is not saved', async () => {
    await openSound()
    await act(async () => phone.reading!.done())
    await until(() => byId('editor-header')?.textContent?.includes('면담.voicenote'))
    await press('editor-back-btn')
    await until(() => byId('voice-home-unsaved'))
    expect(byId('voice-home-unsaved')!.textContent).toContain('면담')
  })

  it('rests while the person chooses, and while the picker hides the app', async () => {
    let close = () => {}
    phone.choosing = new Promise((done) => (close = done))
    await openApp()
    await newNote()
    await press('voice-open-sound')
    await settle(3_100)
    expect(command('mobile_voice_import_state').length).toBeLessThanOrEqual(2)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    const before = command('mobile_voice_import_state').length
    await settle(2_500)
    expect(command('mobile_voice_import_state').length).toBe(before)
    Reflect.deleteProperty(document, 'visibilityState')
    phone.choosing = null
    await act(async () => close())
    await until(() => phone.reading)
    await act(async () => phone.reading!.done())
    await until(() => byId('editor-header')?.textContent?.includes('면담.voicenote'))
  })

  it('stays with the start screen when no file was chosen', async () => {
    phone.picks = null
    await openApp()
    await newNote()
    await press('voice-open-sound')
    await until(() => phone.folders.length === 0)
    expect(byId('voice-start')!.hasAttribute('disabled')).toBe(false)
    expect(document.querySelector('.voice-danger')).toBeNull()
  })
})

it('finishes a recording that was written down with everything in its place', async () => {
  await openApp()
  await recorded()
  await press('voice-settle-save')
  await until(() => phone.hearing)
  await act(async () => phone.hear(SAID))
  await until(() => said().includes('좋습니다.'))
  expect(times()).toHaveLength(2)
})
