import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bytesSource, NoteDoc, openNote, writeNote, type FolderNote } from '@genoffice/voice-note'
import {
  beginAnew,
  byId,
  command,
  fileOf,
  named,
  newNote,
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

// What becomes of a note when the app, or the engine, dies in the middle of something.
vi.mock('../src/renderer/editors/voice/released', () => ({ hasVoiceNotes: true }))

beforeEach(beginAnew)
afterEach(putAway)

const goHome = async () => {
  await press('editor-back-btn')
  await until(() => byId('mobile-home-screen'))
}
const openRecent = () => press(document.querySelector('[data-testid="home-recent-list"] button')!)
const asked = () => phone.asked.filter(({ note }) => note?.alike !== 'only').length

/** Saved, with its sound only in its file; the text comes, and that is written as `writing` says. */
async function savedAndCut(writing: 'dies' | 'cut-short'): Promise<void> {
  await openApp()
  await recorded()
  await press('voice-settle-save')
  await until(() => phone.hearing)
  phone.writing = writing
  await act(async () => phone.hear(SAID))
  await until(() => phone.unwritten.size === 1)
  await settle()
  expect(phone.documents.get('saved')!.bytes!.length).toBe(5_000)
}

describe('a saved note that was cut short when the app died', () => {
  it('is finished by itself when the app begins anew', async () => {
    await savedAndCut('dies')
    phone.writing = 'well'
    await openApp()
    await until(() => phone.unwritten.size === 0)
    const { note, sounds } = await fileOf()
    expect([note.transcript.state, sounds.size]).toEqual(['done', 1])
    expect(byId('voice-home-unsaved')).toBeNull()
    await openRecent()
    await until(() => text().includes('시작합시다.'))
    expect(byId('voice-behind')).toBeNull()
    expect(byId('voice-strip')).toBeTruthy()
  })

  for (const way of ['the recent files', 'the home'] as const) {
    it(`opens whole from ${way} when its place takes nothing, and is saved elsewhere`, async () => {
      await savedAndCut('dies')
      phone.writing = 'cut-short'
      await openApp()
      await until(() => byId('voice-home-behind'))
      expect(byId('voice-home-behind')!.textContent).toContain('원래 파일에 끝까지 쓰지 못했습니다')
      if (way === 'the home') await press('열기')
      else await openRecent()
      await until(() => byId('voice-behind'))
      expect(text()).toContain('시작합시다.')
      expect(byId('voice-strip')).toBeTruthy()

      // Backing out changes nothing.
      phone.place = null
      await press('voice-behind-save')
      await settle()
      expect([byId('voice-behind') !== null, phone.unwritten.size]).toEqual([true, 1])
      phone.place = 'elsewhere'
      await press('voice-behind-save')
      await until(() => !byId('voice-behind'))
      const { note, sounds } = await fileOf('elsewhere')
      expect([note.transcript.state, sounds.size]).toEqual(['done', 1])
      expect(phone.unwritten.size).toBe(0)
      await goHome()
      await settle()
      expect(byId('voice-home-behind')).toBeNull()
    })
  }
})

describe('a place that stops taking the note while it is open', () => {
  it('is said in a band, and the note goes somewhere else with everything in it', async () => {
    await savedAndCut('cut-short')
    await until(() => byId('voice-behind'))
    expect(text()).toContain('시작합시다.')
    phone.writing = 'well'
    phone.place = 'elsewhere'
    await press('voice-behind-save')
    await until(() => phone.documents.get('elsewhere')?.bytes && !byId('voice-behind'))
    const { note, sounds } = await fileOf('elsewhere')
    expect([note.transcript.state, sounds.size]).toEqual(['done', 1])
    expect(phone.unwritten.size).toBe(0)
  })
})

describe('writing down that ended the app, or was stopped in the notification', () => {
  for (const why of ['died', 'stopped'] as const) {
    for (const when of ['while it is open', 'while it is closed', 'with the app'] as const) {
      it(`is asked about after "${why}" ${when}`, async () => {
        await openApp()
        await recorded()
        await press('voice-settle-later')
        await until(() => phone.hearing)
        const [session] = phone.folders
        if (when === 'while it is closed') await goHome()
        if (when === 'with the app') {
          // Nobody is there to hear of it; the phone keeps it for the next start.
          phone.hearing = null
          putAway()
          phone.ended.push({ session: session!, redo: false, why })
        } else {
          await act(async () => phone.endHearing(why))
          await settle(300)
          if (when === 'while it is open') {
            expect(named('이어서 옮기기')).toBeTruthy()
            await goHome()
          }
        }

        // Once in this app or the next one, and once more after that.
        for (let i = 0; i < 2; i++) {
          if (when === 'with the app' || i > 0) await openApp()
          await until(() => phone.json<FolderNote>(`${session}/note.json`)?.stopped)
          await until(() => byId('voice-home-unsaved'))
          await press('열기')
          await until(() => byId('voice-hearing-go-on'))
          await settle(300)
          expect(text()).toContain('글로 옮기기를 멈췄습니다.')
          expect([asked(), phone.hearing]).toEqual([1, null])
          await goHome()
        }
        await press('열기')
        await until(() => byId('voice-hearing-go-on'))
        await press('voice-hearing-go-on')
        await until(() => phone.hearing)
        await act(async () => phone.hear(SAID))
        await until(() => text().includes('시작합시다.'))
      })
    }
  }

  it('is not mistaken for a stop that the app itself asked for', async () => {
    await openApp()
    await recorded()
    await press('voice-settle-later')
    await until(() => phone.hearing)
    await goHome()
    await until(() => byId('voice-home-unsaved'))
    await press('지우기')
    await press('voice-home-delete-ok')
    await until(() => phone.folders.length === 0)
    await settle(300)
    expect(phone.folders).toEqual([])
  })
})

describe('leaving the app', () => {
  const hide = async (state: 'hidden' | 'visible') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
  }
  afterEach(() => Reflect.deleteProperty(document, 'visibilityState'))

  it('keeps what was written at once', async () => {
    await openApp()
    await recorded()
    await press('voice-settle-save')
    await until(() => phone.hearing)
    await act(async () => phone.hear(SAID))
    await until(() => command('mobile_voice_note_write').length === 2)
    await settle()
    await press('editor-mode-toggle')
    const drafts = () => [...phone.files.keys()].filter((path) => path.endsWith('draft.json'))
    const write = async (value: string) => {
      const turn = document.querySelector<HTMLElement>('[data-text]')!
      await act(async () => {
        turn.focus()
        turn.textContent = value
        turn.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
      })
    }
    const kept = () => new TextDecoder().decode(phone.files.get(drafts()[0]!))
    await write('시작하겠습니다.')
    expect(drafts()).toEqual([])
    await hide('hidden')
    await settle(100)
    expect(kept()).toContain('시작하겠습니다.')
    // A word the keyboard had held open comes after that.
    await write('시작하겠습니다, 여러분.')
    await settle(100)
    expect(kept()).toContain('여러분')
    await hide('visible')
  })
})

describe('a document that cannot be read now', () => {
  /** Saved and corrected; then its cloud is out of reach, or another app has moved it. */
  async function correctedOutOfReach(): Promise<void> {
    await openApp()
    await recorded()
    await press('voice-settle-save')
    await until(() => phone.hearing)
    await act(async () => phone.hear(SAID))
    await until(() => command('mobile_voice_note_write').length === 2)
    await settle(200)
    await press('editor-mode-toggle')
    const turn = document.querySelector<HTMLElement>('[data-text]')!
    await act(async () => {
      turn.focus()
      turn.textContent = '고친 글입니다.'
      turn.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    })
    for (const name of ['compare', 'copy']) phone.refuse.set(`mobile_voice_note_${name}`, 'away')
  }
  const written = () => command('mobile_voice_note_write').map(({ args }) => args.key)

  for (const way of ['save', 'save as'] as const) {
    it(`is left alone by [${way}], and the note goes to another place whole`, async () => {
      await correctedOutOfReach()
      const before = phone.documents.get('saved')!.bytes
      const save = async () => {
        if (way === 'save') return press('editor-mode-toggle')
        await press('editor-more-btn')
        await press('editor-save-as-btn')
      }
      // Backing out loses nothing.
      phone.place = null
      await save()
      await until(() => command('mobile_voice_note_pick').length === 2)
      await settle(200)
      expect(text().includes('원래 파일을 지금 읽을 수 없습니다.')).toBe(way === 'save')
      expect(text()).toContain('고친 글입니다.')

      phone.place = 'elsewhere'
      if (way === 'save') await press('editor-save-btn')
      else await save()
      await until(() => phone.documents.get('elsewhere')?.bytes)
      const { note, sounds } = await fileOf('elsewhere')
      expect([note.transcript.turns[0]!.text, sounds.size]).toEqual(['고친 글입니다.', 1])
      expect(written()).toEqual(['saved', 'saved', 'elsewhere'])
      expect(phone.documents.get('saved')!.bytes).toBe(before)
      expect(text()).not.toContain('일부는 저장하지 못했습니다')
    })
  }

  it('does not keep the note from being shared', async () => {
    await correctedOutOfReach()
    await press('editor-more-btn')
    await press('editor-sheet-share-btn')
    await press('voice-export-sound')
    await press('voice-export-make')
    await until(() => phone.shared.length === 1)
    const { note, sounds } = await openNote(bytesSource(phone.shared[0]!.bytes))
    expect([note.transcript.turns[0]!.text, sounds.size]).toEqual(['고친 글입니다.', 1])
  })
})

describe('a place the app knows from before', () => {
  it('takes a new note when the old one was deleted there', async () => {
    await openApp()
    for (const name of ['first', 'second']) {
      await recorded()
      await press('voice-settle-save')
      await until(() => phone.documents.get('saved')?.bytes, 5_000)
      await until(() => !byId('voice-settle'))
      await until(() => phone.hearing)
      await act(async () => phone.hear(SAID))
      await until(() => command('mobile_voice_note_write').length >= (name === 'first' ? 2 : 4))
      await settle(200)
      await goHome()
      await settle(200)
      if (name === 'first') {
        phone.documents.delete('saved')
        await openApp()
      }
    }
  })
})

describe('sound that cannot be read', () => {
  it('stays in its folder when the rest of the recording is saved', async () => {
    await openApp()
    await record()
    const session = phone.session!
    // After a power cut a file may be nothing but zeros. The recorder leaves it out without a word.
    const lost = `voice/sessions/${session}/audio/0002.opus`
    phone.files.set(lost, new Uint8Array(20_000))
    await press('voice-finish')
    await until(() => byId('voice-settle'))
    await press('voice-settle-save')
    await until(() => phone.documents.get('saved')?.bytes && !byId('voice-settle'))
    await settle(300)
    expect((await fileOf()).sounds.size).toBe(1)
    expect(phone.files.has(lost)).toBe(true)
    // The person is told as soon as nothing more important is.
    await until(() => phone.hearing)
    await act(async () => phone.hear(SAID))
    await until(() => text().includes('저장하지 않은 녹음에 그대로 두었습니다'))
    // Deleting the sound of the note would not say why it cannot be done.
    await press('editor-more-btn')
    expect(byId('editor-more-voice-delete-sound')!.textContent).toContain(
      '읽지 못한 소리가 남아 있습니다',
    )
    await goHome()
    await openApp()
    await until(() => byId('voice-home-unsaved'))
    expect(byId('voice-home-unsaved')!.textContent).toContain('읽지 못한 소리 있음')
    expect(phone.files.has(lost)).toBe(true)
  })
})

describe('a recording file whose head was mended', () => {
  for (const [file, stays] of [
    ['0001.damaged', false],
    ['0002.damaged', true],
  ] as const) {
    it(`${stays ? 'stays when its pair is not in the note' : 'goes with its pair'}: ${file}`, async () => {
      await openApp()
      await record()
      const kept = `voice/sessions/${phone.session!}/audio/${file}`
      phone.files.set(kept, new Uint8Array(20_000))
      await press('voice-finish')
      await until(() => byId('voice-settle'))
      await press('voice-settle-save')
      await until(() => phone.documents.get('saved')?.bytes && !byId('voice-settle'))
      await until(() => phone.hearing)
      await act(async () => phone.hear(SAID))
      await until(() => text().includes('시작합시다.'))
      await settle(300)
      expect(phone.files.has(kept)).toBe(stays)
      if (stays) expect(text()).toContain('저장하지 않은 녹음에 그대로 두었습니다')
    })
  }

  it('is said before the note is saved', async () => {
    await openApp()
    await record()
    phone.files.set(`voice/sessions/${phone.session!}/audio/0001.damaged`, new Uint8Array(20_000))
    await press('voice-finish')
    await until(() => byId('voice-settle'))
    await press('voice-settle-later')
    await until(() => phone.hearing)
    await act(async () => phone.hear(SAID))
    await until(() => text().includes('되살려 열었습니다'))
  })
})

describe('an opening the person calls off', () => {
  it('does not leave the recording for the next new note', async () => {
    await openApp()
    await recorded()
    await press('voice-settle-later')
    await until(() => phone.hearing)
    await act(async () => phone.hear(SAID))
    await goHome()
    await until(() => byId('voice-home-unsaved'))
    const { invoke } = phone.transport
    const calledOff = vi.spyOn(phone.transport, 'invoke')
    calledOff.mockImplementation((name, args) =>
      name === 'mobile_create_untitled_session'
        ? Promise.reject(new Error('no'))
        : invoke(name, args),
    )
    await press('열기')
    await settle(200)
    calledOff.mockRestore()
    await newNote()
    expect(byId('voice-start')).toBeTruthy()
  })
})

describe('a note that is opened as the app begins', () => {
  afterEach(() => vi.restoreAllMocks())
  /** A saved note, and an app that is not running. */
  async function saved(): Promise<void> {
    await openApp()
    await recorded()
    await press('voice-settle-save')
    await until(() => phone.hearing)
    await act(async () => phone.hear(SAID))
    await until(() => command('mobile_voice_note_write').length === 2)
    await settle(200)
    putAway()
    phone.hearing = null
    phone.calls.length = 0
  }
  type Invoke = typeof phone.transport.invoke
  const between = (how: (name: string, go: () => Promise<unknown>) => Promise<unknown>) => {
    const { invoke } = phone.transport
    const answer = (name: string, args?: Record<string, unknown>) =>
      how(name, () => invoke(name, args))
    vi.spyOn(phone.transport, 'invoke').mockImplementation(answer as Invoke)
  }
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

  it('is not cleaned up with the copies of the last app', async () => {
    await saved()
    let given = false
    between(async (name, go) => {
      await wait(5)
      if (name === 'mobile_consume_pending_open_intent' && !given) {
        given = true
        return phone.sessionOf('saved')
      }
      const answer = await go()
      // A large note, or a slow place.
      if (name === 'mobile_voice_note_open') await wait(400)
      return answer
    })
    await openApp()
    await until(() => text().includes('시작합시다.') || byId('voice-failed'))
    expect(byId('voice-failed')).toBeNull()
    const order = phone.calls.map(({ command }) => command)
    expect(order.indexOf('mobile_voice_tidy')).toBeGreaterThan(-1)
    expect(order.indexOf('mobile_voice_tidy')).toBeLessThan(order.indexOf('mobile_voice_note_open'))
  })

  it('waits for a clean-up that has begun, however long that takes', async () => {
    await saved()
    between(async (name, go) => {
      // Longer than a question is waited for.
      if (name === 'mobile_voice_tidy') await wait(5_200)
      const answer = await go()
      if (name === 'mobile_voice_note_open') await wait(400)
      return answer
    })
    await openApp()
    await openRecent()
    await until(() => text().includes('시작합시다.') || byId('voice-failed'))
    expect(byId('voice-failed')).toBeNull()
    expect([...phone.files.keys()].filter((path) => path.startsWith('voice/open/'))).toHaveLength(1)
  })

  it('opens when the recorder and the engine do not answer, and is not cleaned up later', async () => {
    await saved()
    let answer = () => {}
    const silence = new Promise<void>((done) => (answer = done))
    between(async (name, go) => {
      if (/^mobile_voice_(hear_)?state$/.test(name)) await silence
      return go()
    })
    await openApp()
    await openRecent()
    await until(() => text().includes('시작합시다.'))
    await act(async () => answer())
    await settle(300)
    expect(command('mobile_voice_tidy')).toEqual([])
  })

  /** The recorder says nothing until the returned function is called. `failing` fails once. */
  function silentRecorder(failing = ''): () => Promise<void> {
    let answer = () => {}
    let failed = false
    const silence = new Promise<void>((done) => (answer = done))
    between(async (name, go) => {
      if (name === 'mobile_voice_state') await silence
      if (name === failing && !failed) {
        failed = true
        throw { code: 'IO', messageKey: 'mobile.voice.io' }
      }
      return go()
    })
    return () => act(async () => answer())
  }
  const unsavedRow = () => byId('voice-home-unsaved')?.textContent ?? ''

  it('does not end a recording that broke off, before the recorder has told of it', async () => {
    await openApp()
    await record(4_000)
    const session = phone.session!
    await act(async () => phone.breakOff())
    const answer = silentRecorder()
    await openApp()
    await until(() => unsavedRow().includes('확인하는 중'))
    await press('열기')
    // Longer than an answer is waited for.
    await settle(5_500)
    expect(command('mobile_voice_recover')).toEqual([])
    await answer()
    await until(() => byId('voice-failed'))
    expect(text()).toContain('녹음이 끊겼습니다')
    expect(phone.interrupted).toBe(session)
    await press('voice-back')
    await press('이어서 녹음')
    await until(() => byId('voice-finish'))
    expect([phone.session, command('mobile_voice_recover')]).toEqual([session, []])
  })

  it('opens a recording without an end once the recorder says that it is over', async () => {
    await openApp()
    await record(4_000)
    await act(async () => phone.breakOff())
    phone.interrupted = null
    const answer = silentRecorder()
    await openApp()
    await until(() => unsavedRow().includes('확인하는 중'))
    await press('열기')
    await settle(5_500)
    await answer()
    await until(() => phone.hearing)
    expect(byId('voice-failed')).toBeNull()
  })

  it('keeps a recording apart that was added to a saved note and broke off', async () => {
    await openApp()
    await recorded()
    await press('voice-settle-save')
    await until(() => phone.hearing)
    await act(async () => phone.hear(SAID))
    await until(() => command('mobile_voice_note_write').length === 2)
    await settle(200)
    await press('editor-more-btn')
    await press('editor-more-voice-more')
    await until(() => phone.session)
    await act(async () => phone.record(4_000))
    const session = phone.session!
    await act(async () => phone.breakOff())
    putAway()
    phone.calls.length = 0
    const answer = silentRecorder()
    await openApp()
    await openRecent()
    // Once for the clean-up at the start, and once for the note.
    await settle(10_500)
    expect(command('mobile_voice_recover')).toEqual([])
    await answer()
    await until(() => text().includes('시작합시다.'))
    expect([phone.interrupted, command('mobile_voice_recover')]).toEqual([session, []])
  })

  /** The note that is open is recorded onto, and that breaks off. */
  async function addedAndBroken(): Promise<string> {
    await press('editor-more-btn')
    await press('editor-more-voice-more')
    await until(() => phone.session)
    await act(async () => phone.record(4_000))
    const session = phone.session!
    await act(async () => phone.breakOff())
    return session
  }
  const unsavedRows = () => [...(byId('voice-home-unsaved')?.querySelectorAll('li') ?? [])]

  it('keeps one apart that was added to a recording whose note is gone', async () => {
    await saved()
    await openApp()
    await openRecent()
    await until(() => text().includes('시작합시다.'))
    await press('editor-more-btn')
    await press('editor-more-voice-more')
    await until(() => phone.session)
    await act(async () => phone.record(4_000))
    await press('voice-finish')
    await until(() => byId('voice-settle'))
    await press('voice-settle-later')
    await act(async () => phone.endHearing('done'))
    phone.documents.delete('saved')
    phone.places.delete('saved')
    // What was added stands alone now, with an id of its own.
    await openApp()
    await until(() => byId('voice-home-unsaved'))
    await press('열기')
    await until(() => byId('editor-more-btn'))
    const session = await addedAndBroken()
    putAway()
    phone.hearing = null
    phone.calls.length = 0
    const answer = silentRecorder()
    await openApp()
    await until(() => unsavedRow().includes('확인하는 중'))
    const first = unsavedRows().find((row) => !row.textContent!.includes('확인하는 중'))!
    await press([...first.querySelectorAll('button')].find((one) => one.textContent === '열기'))
    await settle(5_500)
    expect([phone.interrupted, command('mobile_voice_recover')]).toEqual([session, []])
    await answer()
    await until(() => byId('editor-more-btn'))
    expect(phone.interrupted).toBe(session)
  })

  /**
   * Two recordings were added to a saved note: one is finished, and the other one broke off.
   * Gives the second. The app is not running.
   */
  async function finishedAndBroken(): Promise<string> {
    await saved()
    await openApp()
    await openRecent()
    await until(() => text().includes('시작합시다.'))
    await press('editor-more-btn')
    await press('editor-more-voice-more')
    await until(() => phone.session)
    await act(async () => phone.record(4_000))
    await press('voice-finish')
    await until(() => byId('voice-settle'))
    await press('voice-settle-later')
    await act(async () => phone.endHearing('done'))
    await settle(200)
    const session = await addedAndBroken()
    await settle(200)
    putAway()
    phone.hearing = null
    phone.calls.length = 0
    return session
  }
  /** The one that is finished can be opened while nothing is known about the other one. */
  async function openFinished(): Promise<void> {
    const openIn = (row: Element) =>
      [...row.querySelectorAll('button')].find((one) => one.textContent === '열기')
    await until(() => unsavedRows().some(openIn))
    await press(openIn(unsavedRows().find(openIn)!))
  }

  it('keeps one apart when the note file cannot be read for a moment', async () => {
    const session = await finishedAndBroken()
    const answer = silentRecorder('mobile_voice_note_copy')
    await openApp()
    await until(() => unsavedRow().includes('확인하는 중'))
    await openFinished()
    // Longer than an answer is waited for.
    await settle(5_500)
    expect([phone.interrupted, command('mobile_voice_recover')]).toEqual([session, []])
    await answer()
    await until(() => text().includes('시작합시다.'))
    expect(phone.interrupted).toBe(session)
  })

  it('shows the note as it is now when an earlier opening was called off', async () => {
    await finishedAndBroken()
    const answer = silentRecorder()
    await openApp()
    await until(() => unsavedRow().includes('확인하는 중'))
    await openFinished()
    // Longer than an answer is waited for.
    await settle(5_500)
    await press('voice-back')
    await until(() => byId('mobile-home-screen'))
    // Another app changes the text.
    const base = await fileOf()
    const { transcript } = base.note
    const turns = transcript.turns.map((turn) => ({ ...turn, text: '밖에서 고친 글.', words: [] }))
    const chunks: Uint8Array[] = []
    const sink = { write: async (chunk: Uint8Array) => void chunks.push(chunk.slice()) }
    const note = { ...base.note, transcript: { ...transcript, turns } }
    await writeNote({ note, base, sounds: new Map(), sink })
    phone.documents.get('saved')!.bytes = new Uint8Array(Buffer.concat(chunks))
    await answer()
    // The home asks about the one that broke off, and opens the note with it.
    await until(() => named('녹음 마치기'))
    await press('녹음 마치기')
    await until(() => byId('editor-more-btn'))
    expect(text()).toContain('밖에서 고친 글.')
    expect(text()).not.toContain('시작합시다.')
  })

  const soundsAskedFor = () => command('mobile_voice_sound').map(({ args }) => args.file)
  const play = () => press(document.querySelector('button[aria-label="재생"]'))

  it('plays when it was left while it waited for the recorder, and opened again', async () => {
    await saved()
    await openApp()
    await openRecent()
    await until(() => text().includes('시작합시다.'))
    await addedAndBroken()
    putAway()
    phone.calls.length = 0
    const answer = silentRecorder()
    await openApp()
    for (const time of ['first', 'second']) {
      await openRecent()
      await until(() => command('mobile_voice_note_open').length === (time === 'first' ? 1 : 2))
      // Longer than an answer is waited for.
      await settle(5_500)
      if (time === 'first') await press('voice-back')
      if (time === 'first') await until(() => byId('mobile-home-screen'))
    }
    const loads = vi.spyOn(NoteDoc.prototype, 'load')
    await answer()
    await until(() => text().includes('시작합시다.'))
    await settle(300)
    // The one that was left is not loaded, and leaves the copy to the other.
    expect([loads.mock.calls.length, command('mobile_voice_note_copy')]).toEqual([1, []])
    await play()
    await until(() => soundsAskedFor().length > 0)
    expect(soundsAskedFor()[0]).toMatch(/^voice\/open\//)
    expect(text()).not.toContain('소리를 읽을 수 없습니다')
  })

  it('plays when it was left while it was loaded, and opened by what was added to it', async () => {
    await saved()
    await openApp()
    await openRecent()
    await until(() => text().includes('시작합시다.'))
    await press('editor-more-btn')
    await press('editor-more-voice-more')
    await until(() => phone.session)
    await act(async () => phone.record(4_000))
    await press('voice-finish')
    await until(() => byId('voice-settle'))
    await press('voice-settle-later')
    await act(async () => phone.endHearing('done'))
    await settle(200)
    putAway()
    phone.hearing = null
    phone.calls.length = 0
    // Both load at the same time, and the first one ends first.
    const held: (() => void)[] = []
    between(async (name, go) => {
      if (name === 'mobile_voice_recover') await new Promise<void>((done) => held.push(done))
      return go()
    })
    await openApp()
    await until(() => byId('voice-home-unsaved'))
    await openRecent()
    await until(() => held.length === 1)
    await press('voice-back')
    await until(() => byId('voice-home-unsaved'))
    await press('열기')
    await until(() => held.length === 2)
    vi.restoreAllMocks()
    held[0]!()
    await settle(300)
    held[1]!()
    await until(() => text().includes('시작합시다.'))
    await play()
    await until(() => soundsAskedFor().length > 0)
    expect(soundsAskedFor()[0]).toMatch(/^voice\/open\//)
  })

  for (const how of ['late', 'only when it is asked again'] as const) {
    it(`lists what is not saved as it is when the recorder answers ${how}`, async () => {
      await openApp()
      await record(4_000)
      await act(async () => phone.breakOff())
      phone.interrupted = null
      if (how !== 'late') phone.refuse.set('mobile_voice_state', 'failed')
      const answer = how === 'late' ? silentRecorder() : null
      await openApp()
      await until(() => unsavedRow().includes('확인하는 중'))
      expect((named('지우기') as HTMLButtonElement).disabled).toBe(true)
      phone.refuse.clear()
      await answer?.()
      await until(() => !unsavedRow().includes('확인하는 중'), 5_000)
      expect((named('지우기') as HTMLButtonElement).disabled).toBe(false)
    })
  }
})

describe('a recording that ended without the app', () => {
  it('opens as the note it is when it was taken for broken off', async () => {
    await openApp()
    await record(4_000)
    const session = phone.session!
    await act(async () => phone.finish('person'))
    phone.news = []
    phone.interrupted = session

    await openApp()
    await until(() => text().includes('녹음이 끊겼습니다'))
    await press('이어서 녹음')
    await until(() => byId('editor-header'))
    expect(text()).not.toContain('녹음을 시작하지 못했습니다')
    expect(phone.interrupted).toBeNull()
    expect(phone.folders).toEqual([session])
  })
})
