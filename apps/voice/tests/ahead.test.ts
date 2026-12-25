/** What is written down of a recording while it still goes on. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SpeechError } from '@genoffice/speech'
import { newNoteId, parseHeard, type FolderNote } from '@genoffice/voice-note'
import { Ahead } from '../src/main/ahead'
import type { LiveRecording } from '../src/shared/ipc'
import { Place, textOf, until } from './desk-helpers'

const MINUTE = 60_000
const PLENTY = 100_000

let place: Place
let session: string
let live: LiveRecording | null
let ahead: Ahead
let hasRoom: boolean
let looks: Promise<void>[]

/** The recorder has this much, and says so. */
function at(
  minutes: number,
  { status = {}, gaps = [], ...rest }: { status?: object; gaps?: object[] } & object = {},
): void {
  const durationMs = minutes * MINUTE
  const audio = [{ file: 'audio/0001.opus', startMs: 0, durationMs }]
  writeFileSync(
    place.folders.file(session, 'session.json'),
    JSON.stringify({ version: 1, state: 'recording', durationMs, audio, gaps }),
  )
  // The last half second is still on its way to the file.
  place.tool.measure = () => Promise.resolve([Math.max(0, durationMs - 500)])
  const before = live!.status
  live = { ...live!, status: { ...before, ...status, durationMs }, ...rest }
  looks.push(ahead.look())
}

async function begin(note: Partial<FolderNote> = {}): Promise<void> {
  session = await place.folders.create({
    ...{ id: newNoteId(), kind: 'recording', language: 'ko', savedPath: null },
    createdAt: new Date(2026, 11, 25, 9).toISOString(),
    ...note,
  })
  mkdirSync(place.folders.file(session, 'audio'))
  writeFileSync(place.folders.file(session, 'audio', '0001.opus'), 'sound')
  live = {
    ...{ session, createdAt: '', trouble: null, maySleep: false, items: [] },
    // The desk finds this out after the first news of a recording that outlived the app.
    appendFromMs: 0,
    status: {
      ...{ state: 'recording', saving: false, durationMs: 0, level: 0, noSound: false },
      ...{ microphone: null, openGap: null, confirmFromMs: null, notices: [] },
      power: { awake: true, battery: false, screenKeptOn: false },
    },
  }
}

/** Whatever was begun has come to its end. */
const calm = () => Promise.all(looks.splice(0))

function over(): void {
  live = null
  looks.push(ahead.look())
}

/** The recording ends with this much, and its note is opened and written down to its end. */
async function finished(seconds: number, gaps: { atMs: number }[] = []) {
  over()
  const durationMs = seconds * 1_000
  const audio = [{ file: 'audio/0001.opus', startMs: 0, durationMs }]
  const startedAt = new Date(2026, 11, 25, 9).toISOString()
  const said = { version: 1, state: 'finished', startedAt, durationMs, audio, gaps }
  writeFileSync(place.folders.file(session, 'session.json'), JSON.stringify(said))
  const doc = await place.open({ session })
  doc.goOn()
  await until('the whole text', () => doc.now.transcript.state === 'done')
  return doc
}

const words = (from: number, to: number): string =>
  Array.from({ length: to - from }, (_, i) => `w${from + i}`).join(' ')

beforeEach(async () => {
  place = new Place()
  hasRoom = true
  looks = []
  ahead = new Ahead({
    live: () => live,
    folders: place.folders,
    tool: place.tool,
    speech: place.speech,
    hasRoom: () => hasRoom,
  })
  await begin()
  place.speech.allow(PLENTY)
})
afterEach(async () => {
  ahead.end()
  await calm()
  await place.remove()
})

describe('a recording that goes on', () => {
  it('is written down every few minutes, and only the rest of it when it is over', async () => {
    const { asked } = place.speech
    for (const minutes of [1, 2, 2.9, 3]) at(minutes)
    await calm()
    expect(asked).toEqual([])

    at(4)
    await calm()
    const sound = { path: place.folders.file(session, 'audio', '0001.opus'), startMs: 0 }
    expect(asked).toEqual([
      {
        ...{ recording: session, sounds: [{ ...sound, durationMs: 4 * MINUTE }] },
        ...{ tool: 'ieum-voice-tool', language: 'ko', gaps: [], grows: true },
        // not up to the end of what is in the file
        ...{ known: 'nothing', fromMs: 0, durationMs: 4 * MINUTE - 1_500 },
      },
    ])
    for (const minutes of [4.1, 5, 6, 6.9]) at(minutes)
    await calm()
    expect(asked).toHaveLength(1)
    at(8, { gaps: [{ atMs: 7 * MINUTE }] })
    await calm()
    expect(asked[1]).toMatchObject({ known: 'start', fromMs: 238_500, gaps: [7 * MINUTE] })

    const doc = await finished(485, [{ atMs: 7 * MINUTE }])
    expect(asked).toHaveLength(3)
    // By its name the engine finds what it remembers of the voices.
    expect(asked[2]).toMatchObject({ recording: session, known: 'start', fromMs: 478_500 })
    expect(asked[2]).toMatchObject({ durationMs: 485_000 })
    expect(asked[2]!.grows).toBeUndefined()
    const { transcript } = doc.saved
    expect(transcript).toMatchObject({ state: 'done', nextMs: 485_000 })
    expect(textOf(doc.saved).split(' ')).toHaveLength(486)
    expect(textOf(doc.saved).startsWith(words(0, 200))).toBe(true)
  })

  it('that has gone on for long is caught up with bit by bit', async () => {
    const { asked } = place.speech
    at(180)
    await calm()
    expect(asked.map(({ durationMs }) => durationMs)).toEqual([10 * MINUTE])
    at(180.5)
    await calm()
    expect(asked).toHaveLength(1)
    at(181)
    await calm()
    expect(asked.map(({ durationMs }) => durationMs)).toEqual([10 * MINUTE, 20 * MINUTE])
  })

  it('is left alone where somebody could feel it', async () => {
    const power = { awake: true, battery: true, screenKeptOn: false }
    const { status } = live!
    for (const [i, trouble] of [
      { status: { power } },
      { trouble: 'restarting' },
      { status: { state: 'finished' } },
      // Whatever came after this may be discarded, and must not be written down.
      { status: { confirmFromMs: 3 * MINUTE } },
    ].entries()) {
      at(10 + 2 * i, trouble)
      await calm()
      expect(place.speech.asked, JSON.stringify(trouble)).toEqual([])
      live = { ...live!, trouble: null, status }
    }
    hasRoom = false
    at(20)
    place.speech.absent = ['t.gguf']
    hasRoom = true
    at(22)
    await calm()
    expect(place.speech.asked).toEqual([])
    place.speech.absent = []
    at(24)
    await calm()
    expect(place.speech.asked).toHaveLength(1)
  })

  it('stops being heard at once, and is gone on with later from what there is', async () => {
    place.speech.begin()
    place.speech.allow(3)
    at(10)
    await until('three pieces', () => heardOf()?.pieces.length === 3)
    expect(place.speech.running).toBe(1)
    at(10.1, { status: { power: { awake: true, battery: true, screenKeptOn: false } } })
    await calm()
    place.speech.allow(PLENTY)
    at(12, { status: { power: { awake: true, battery: false, screenKeptOn: false } } })
    await calm()
    expect(place.speech.asked.map(({ known, fromMs }) => [known, fromMs])).toEqual([
      ['nothing', 0],
      ['start', 3_000],
    ])
    expect(place.speech.asked).toHaveLength(2)
  })

  it('has nothing more written into it once it is over', async () => {
    place.speech.begin()
    place.speech.allow(3)
    at(10)
    await until('three pieces', () => heardOf()?.pieces.length === 3)
    over()
    place.speech.allow(PLENTY)
    await calm()
    expect(heardOf()!.pieces).toHaveLength(3)
  })

  it('is not heard again and again by an engine that fails, but the next one is', async () => {
    const { speech } = place
    const real = speech.hearNote.bind(speech)
    speech.hearNote = (note) => {
      speech.asked.push(note)
      return Promise.reject(new SpeechError('engine', 'the process that hears ended'))
    }
    for (const minutes of [10, 12, 20, 30]) {
      at(minutes)
      await calm()
    }
    expect(speech.asked).toHaveLength(1)
    // Making way for something else is no failure, nor is a file that is held for a moment.
    await begin()
    speech.hearNote = (note) => {
      speech.asked.push(note)
      return Promise.reject(new DOMException('something else comes first', 'AbortError'))
    }
    at(10)
    await calm()
    speech.hearNote = real
    at(12)
    await calm()
    expect(speech.asked).toHaveLength(3)
    expect(heardOf()!.nextMs).toBe(10 * MINUTE)
  })
})

describe('what was heard while it went on', () => {
  it('is heard anew when the sound is shorter after its end, or some of it cannot be read', async () => {
    const { asked } = place.speech
    at(4)
    await calm()
    const short = await finished(100)
    expect(asked.at(-1)).toMatchObject({ known: 'nothing', fromMs: 0 })
    expect(textOf(short.saved)).toBe(words(0, 100))

    await begin()
    at(4)
    await calm()
    // Sound the recorder does not list, as it could not make anything of it.
    writeFileSync(place.folders.file(session, 'audio', '0002.opus'), 'x'.repeat(5_000))
    const torn = await finished(300)
    expect(torn.leftOut).toBe(true)
    expect(asked.at(-1)).toMatchObject({ known: 'nothing', fromMs: 0 })
    expect(textOf(torn.saved)).toBe(words(0, 300))
  })
})

describe('a recording that is added to a note', () => {
  it('is heard in the time of the note, and goes into it when it is over', async () => {
    const first = await place.recorded({ seconds: 3 })
    const note = await place.open({ session: first })
    note.goOn()
    await until('the text of the note', () => note.now.transcript.state === 'done')
    await note.close({ keepDrafts: true })

    const { id } = (await place.folders.readNote(first))!
    await begin({ id, kind: 'append', base: { sessionId: first, appendFromMs: 3_000 } })
    at(6, { gaps: [{ atMs: MINUTE }] })
    await calm()
    expect(place.speech.asked.at(-1)).toMatchObject({
      sounds: [{ startMs: 3_000, durationMs: 6 * MINUTE }],
      ...{ fromMs: 3_000, durationMs: 6 * MINUTE + 1_500, gaps: [63_000], known: 'nothing' },
    })
    const doc = await finished(365)
    expect(place.speech.asked.at(-1)).toMatchObject({ known: 'start', fromMs: 361_500 })
    expect(doc.saved.manifest.durationMs).toBe(368_000)
    expect(textOf(doc.saved).startsWith(words(0, 200))).toBe(true)
    expect(doc.saved.transcript.nextMs).toBe(368_000)
  })
})

function heardOf() {
  const path = place.folders.file(session, 'heard.json')
  return existsSync(path) ? parseHeard(readFileSync(path, 'utf8')).heard : null
}
