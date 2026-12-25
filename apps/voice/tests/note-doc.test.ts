import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { copySound, withRedo, type VoiceNote, draftOf, type Draft } from '@genoffice/voice-note'
import type { NoteDoc } from '../src/main/note-doc'
import { FileBytes, readNoteFile } from '../src/main/note-file'
import { Place, textOf, until } from './desk-helpers'

let place: Place
beforeEach(() => {
  place = new Place()
})
afterEach(async () => {
  vi.restoreAllMocks()
  await place.remove()
})

/** The sounds of a note file, as text. */
async function soundsIn(path: string): Promise<string[]> {
  const { opened } = await readNoteFile(path)
  const sounds: string[] = []
  for (const { file } of opened.note.manifest.audio) {
    const chunks: Uint8Array[] = []
    const write = (chunk: Uint8Array) => Promise.resolve(void chunks.push(chunk.slice()))
    await copySound(opened, file, { write })
    sounds.push(Buffer.concat(chunks).toString())
  }
  return sounds
}
const noteIn = async (path: string): Promise<VoiceNote> => (await readNoteFile(path)).opened.note

const corrected = (note: VoiceNote, text: string): Draft => {
  const [first, ...rest] = note.transcript.turns
  return draftOf({
    ...note,
    transcript: { ...note.transcript, turns: [{ ...first!, text, edited: true }, ...rest] },
  })
}

/** Another computer has the same file open. */
async function elsewhere<T>(work: (other: Place) => Promise<T>): Promise<T> {
  const other = new Place()
  try {
    return await work(other)
  } finally {
    await other.remove()
  }
}
const changeElsewhere = (path: string, text: string): Promise<unknown> =>
  elsewhere(async (other) => {
    const doc = await other.open({ path })
    await doc.save(corrected(doc.saved, text), path)
  })

const ontoOf = (doc: NoteDoc) => doc.recordMore((onto) => Promise.resolve(onto))

const isDone = (doc: NoteDoc) => () => doc.saved.transcript.state === 'done'
const isIdle = (doc: NoteDoc) => () => doc.hearing.state.kind === 'idle' && !place.speech.running

async function heardOut(doc: NoteDoc): Promise<void> {
  place.speech.allow(1_000)
  doc.goOn()
  await until('all of the text', isDone(doc))
  await until('the end of hearing', isIdle(doc))
}

/**
 * The app put its text into the file and is done with it. Looks at the folders,
 * not at the file: one that is open all the time cannot be replaced on Windows.
 */
async function inFile(path: string, text: string): Promise<void> {
  const finished = async () =>
    !(await place.folders.list()).some(({ note }) => note.kind === 'transcribe')
  await until('the text in the file', finished)
  expect(textOf(await noteIn(path))).toBe(text)
}

/** A saved note of three seconds, written down completely. */
async function savedNote(path = place.file('회의.voicenote')): Promise<NoteDoc> {
  const session = await place.recorded()
  const doc = await place.open({ session })
  await doc.save(draftOf(doc.saved), path)
  await heardOut(doc)
  await until('the end of the work', async () => (await place.folders.list()).length === 0)
  return doc
}

describe('a new recording', () => {
  it('stays on this computer until it is saved, and then is only in the file', async () => {
    const items = [{ id: 'm', kind: 'memo' as const, atMs: 2_000, text: 'ask again' }]
    const gaps = [{ atMs: 1_000, lengthMs: 60_000, reason: 'pause' }]
    const session = await place.recorded({ items, gaps })
    const doc = await place.open({ session })
    expect(doc.unsavedSound).toBe('recording')
    expect(await place.unsaved.list()).toMatchObject([{ session, durationMs: 3_000, parts: 1 }])

    const path = place.file('회의.voicenote')
    expect(await doc.save(draftOf(doc.saved), path)).toEqual({ soundMissing: false })
    const note = await noteIn(path)
    expect(await soundsIn(path)).toEqual(['first sound'])
    expect(note.notes).toMatchObject({ items, gaps })
    expect(note.manifest).toMatchObject({ language: 'ko', durationMs: 3_000 })
    expect(await place.unsaved.list()).toEqual([])
    expect(existsSync(place.folders.dir(session))).toBe(false)
    expect(doc.unsavedSound).toBeNull()
  })

  it('keeps a break at its very end, also when more is recorded behind it', async () => {
    // It was finished while it was interrupted.
    const broken = [{ atMs: 3_000, lengthMs: 60_000, reason: 'crash' }]
    const path = place.file('회의.voicenote')
    const first = await place.open({ session: await place.recorded({ gaps: broken }) })
    await first.save(draftOf(first.saved), path)
    await heardOut(first)
    await inFile(path, 'w0 w1 w2')
    expect((await noteIn(path)).notes.gaps).toEqual(broken)

    const doc = await place.open({ path })
    const add = async () => {
      const onto = await ontoOf(doc)
      const gaps = [{ ...broken[0]!, atMs: 2_000 }]
      const session = await place.recorded({ seconds: 2, sound: 'second sound', onto, gaps })
      await doc.reload()
      return session
    }
    await doc.discardRecording(await add())
    expect(doc.saved.notes.gaps).toEqual(broken)

    await add()
    expect(doc.saved.notes.gaps).toMatchObject([
      broken[0]!,
      { atMs: 3_000, reason: 'append' },
      { ...broken[0]!, atMs: 5_000 },
    ])
    await doc.save(draftOf(doc.saved), path)
    await heardOut(doc)
    await inFile(path, 'w0 w1 w2 w3 w4')
    expect(await noteIn(path)).toMatchObject({
      manifest: { durationMs: 5_000 },
      notes: { gaps: doc.saved.notes.gaps },
    })
  })

  it('keeps its sound when the file cannot be written', async () => {
    const session = await place.recorded()
    const doc = await place.open({ session })
    const nowhere = place.file('no such folder/회의.voicenote')
    await expect(doc.save(draftOf(doc.saved), nowhere)).rejects.toThrow()
    expect(readFileSync(place.folders.file(session, 'audio', '0001.opus'), 'utf8')).toBe(
      'first sound',
    )
    expect(await place.unsaved.list()).toHaveLength(1)
    await doc.save(draftOf(doc.saved), place.file('회의.voicenote'))
    expect(await soundsIn(place.file('회의.voicenote'))).toEqual(['first sound'])
  })

  it('is listed with why it ended when nobody ended it', async () => {
    const reasons = ['person', 'disk', 'app-absent', 'system', 'recovered', 'something new']
    const ended = new Map<string, string | null>()
    for (const finishReason of [undefined, ...reasons]) {
      const session = await place.recorded({ ...(finishReason && { finishReason }) })
      const [entry] = await place.unsaved.list()
      ended.set(finishReason ?? 'not said', entry!.ended)
      await place.unsaved.delete(session)
    }
    expect(Object.fromEntries(ended)).toEqual({
      'not said': null,
      person: null,
      disk: 'disk',
      'app-absent': 'app-absent',
      system: 'system',
      recovered: 'broken',
      'something new': null,
    })
  })

  it('is listed until a person deletes it, however old it is', async () => {
    const old = new Date(Date.now() - 400 * 86_400_000)
    const session = await place.recorded({ note: { createdAt: old.toISOString() } })
    utimesSync(place.folders.dir(session), old, old)
    await place.folders.finishDeletions()
    expect(await place.unsaved.list()).toMatchObject([{ session, createdAt: old.toISOString() }])
    await place.unsaved.delete(session)
    expect(await place.unsaved.list()).toEqual([])
    expect(existsSync(place.folders.dir(session))).toBe(false)
  })

  it('is written down while nothing is saved, and goes on where it was after a crash', async () => {
    const session = await place.recorded({ seconds: 4 })
    const doc = await place.open({ session })
    place.speech.allow(2)
    doc.goOn()
    await until('two words', () => textOf(doc.saved) === 'w0 w1')
    await place.crash(doc)

    const again = await place.open({ session })
    expect(textOf(again.saved)).toBe('w0 w1')
    expect(again.edited).toBeNull()
    await heardOut(again)
    expect(textOf(again.saved)).toBe('w0 w1 w2 w3')
    expect(place.speech.asked.map(({ known, fromMs }) => ({ known, fromMs }))).toEqual([
      { known: 'nothing', fromMs: 0 },
      { known: 'voices', fromMs: 2_000 },
    ])
  })

  it('is not written down before the person said what becomes of it', async () => {
    const session = await place.recorded()
    const doc = await place.open({ session })
    place.speech.allow(100)
    doc.waitForDecision(true)
    doc.goOn()
    expect(place.speech.asked).toEqual([])
    await doc.decided()
    await until('the text', isDone(doc))
  })

  it('goes when it is discarded', async () => {
    const session = await place.recorded()
    const doc = await place.open({ session })
    expect(await doc.discardRecording(session)).toBe(false)
    expect(existsSync(place.folders.dir(session))).toBe(false)
    await expect(doc.discardRecording(session)).rejects.toThrow()
  })
})

describe('text that is heard', () => {
  it('goes into the file by itself, and the folder goes when it is complete', async () => {
    const doc = await savedNote()
    expect(await place.folders.list()).toEqual([])
    expect((await noteIn(doc.path!)).transcript.state).toBe('done')
    expect(await soundsIn(doc.path!)).toEqual(['first sound'])
  })

  it('reads the sound from its new place when the note is saved meanwhile', async () => {
    const session = await place.recorded({ seconds: 4 })
    const doc = await place.open({ session })
    place.speech.allow(2)
    doc.goOn()
    await until('two words', () => textOf(doc.saved) === 'w0 w1')
    const path = place.file('회의.voicenote')
    await doc.save(draftOf(doc.saved), path)
    expect(existsSync(place.folders.file(session, 'audio'))).toBe(false)
    expect(await place.unsaved.list()).toEqual([])
    await until('the second run', () => place.speech.asked.length === 2)
    const { sounds, known, fromMs } = place.speech.asked[1]!
    expect({ known, fromMs }).toEqual({ known: 'voices', fromMs: 2_000 })
    const { path: from, at = 0, length = 0 } = sounds[0]!
    expect(
      readFileSync(from)
        .subarray(at, at + length)
        .toString(),
    ).toBe('first sound')
    expect(from).toBe(path)
    await heardOut(doc)
    await inFile(path, 'w0 w1 w2 w3')
  })

  it('stays where it is when it is stopped, and goes on only when asked', async () => {
    const path = place.file('회의.voicenote')
    const doc = await place.open({ session: await place.recorded({ seconds: 4 }) })
    await doc.save(draftOf(doc.saved), path)
    place.speech.allow(1)
    doc.goOn()
    await until('a word', () => textOf(doc.saved) === 'w0')
    await doc.stopHearing()
    expect(doc.hearing.state).toEqual({ kind: 'stopped' })
    expect((await noteIn(path)).transcript).toMatchObject({ state: 'stopped', nextMs: 1_000 })
    await doc.close()

    const again = await place.open({ path })
    place.speech.allow(100)
    again.goOn()
    expect(again.hearing.state).toEqual({ kind: 'stopped' })
    expect(place.speech.asked).toHaveLength(1)
    await again.goOnHearing()
    await until('the rest', isDone(again))
    expect(textOf(again.saved)).toBe('w0 w1 w2 w3')
  })

  it('goes on by itself after the tab was closed', async () => {
    const path = place.file('회의.voicenote')
    const doc = await place.open({ session: await place.recorded({ seconds: 3 }) })
    await doc.save(draftOf(doc.saved), path)
    place.speech.allow(1)
    doc.goOn()
    await until('a word', () => textOf(doc.saved) === 'w0')
    await doc.close()
    expect((await noteIn(path)).transcript).toMatchObject({ state: 'partial', nextMs: 1_000 })
    const again = await place.open({ path })
    await heardOut(again)
    expect(textOf(again.saved)).toBe('w0 w1 w2')
  })

  it('waits for the models and says so', async () => {
    place.speech.absent = ['t.gguf']
    const doc = await place.open({ session: await place.recorded() })
    doc.goOn()
    await until('an answer', () => doc.hearing.state.kind === 'no-models')
    place.speech.absent = []
    place.speech.allow(100)
    await doc.goOnHearing()
    await until('the text', isDone(doc))
  })
})

describe('a correction during the writing down', () => {
  const path = () => place.file('회의.voicenote')
  /** Saved with one word, then corrected, and then the engine hears the rest. */
  async function correctedWhileHearing(): Promise<{ doc: NoteDoc; draft: Draft }> {
    const doc = await place.open({ session: await place.recorded({ seconds: 3 }) })
    place.speech.allow(1)
    doc.goOn()
    await until('a word', () => textOf(doc.saved) === 'w0')
    await doc.save(draftOf(doc.saved), path())
    const draft = corrected(doc.saved, 'corrected')
    await doc.keepDraft(draft, false)
    await heardOut(doc)
    expect(textOf(await noteIn(path()))).toBe('w0')
    return { doc, draft }
  }

  it('is in the file with the rest after [Save]', async () => {
    const { doc, draft } = await correctedWhileHearing()
    await doc.save(draft, path())
    expect(textOf(await noteIn(path()))).toBe('corrected w1 w2')
    expect(await place.folders.list()).toEqual([])
  })

  it('is gone after [Do not save], and what was heard is in the file', async () => {
    const { doc } = await correctedWhileHearing()
    await doc.close()
    expect(textOf(await noteIn(path()))).toBe('w0 w1 w2')
    expect(await place.folders.list()).toEqual([])
  })

  it('can be brought back after a crash, or not, and what was heard stays', async () => {
    const { doc } = await correctedWhileHearing()
    await place.crash(doc)
    const again = await place.open({ path: path() })
    expect(textOf(again.edited!)).toBe('corrected w1 w2')
    expect(textOf(again.saved)).toBe('w0 w1 w2')
    await again.dropDraft()
    expect(textOf(await noteIn(path()))).toBe('w0 w1 w2')
    expect((await place.open({ path: path() })).edited).toBeNull()
  })

  it('of a recording that is not saved can be dropped without losing the recording', async () => {
    const session = await place.recorded()
    const doc = await place.open({ session })
    await heardOut(doc)
    await doc.keepDraft(corrected(doc.saved, 'corrected'), false)
    await doc.close()
    const again = await place.open({ session })
    expect(again.edited).toBeNull()
    expect(textOf(again.saved)).toBe('w0 w1 w2')
    expect(await place.unsaved.list()).toHaveLength(1)
  })
})

describe('"transcribe again"', () => {
  const start = async (): Promise<NoteDoc> => {
    const doc = await savedNote()
    place.speech.word = 'new'
    place.speech['allowed' as never] = 0 as never
    await doc.hearAgain('en')
    return doc
  }

  it('leaves the old text alone until a person saves the new one', async () => {
    const doc = await start()
    place.speech.allow(1)
    await until('a new word', () => doc.redo?.nextMs === 1_000)
    expect(place.speech.asked.at(-1)).toMatchObject({ known: 'nothing', fromMs: 0, language: 'en' })
    expect(textOf(doc.saved)).toBe('w0 w1 w2')
    place.speech.allow(2)
    await until('all of it', () => doc.redo?.nextMs === 3_000)
    await until('the end', isIdle(doc))
    expect(textOf(await noteIn(doc.path!))).toBe('w0 w1 w2')

    const draft = draftOf(withRedo(doc.saved, doc.redo!))
    await doc.keepDraft(draft, true)
    expect(doc.redo).toBeNull()
    await doc.save(draft, doc.path!, true)
    expect(textOf(await noteIn(doc.path!))).toBe('new0 new1 new2')
    expect(await place.folders.list()).toEqual([])
  })

  it('goes on after a crash, and brings the old text back when it is not saved', async () => {
    const doc = await start()
    place.speech.allow(1)
    await until('a new word', () => doc.redo?.nextMs === 1_000)
    await place.crash(doc)
    const again = await place.open({ path: doc.path! })
    expect(textOf(again.saved)).toBe('w0 w1 w2')
    place.speech.allow(100)
    again.goOn()
    await until('all of it', () => again.redo?.nextMs === 3_000)
    expect(place.speech.asked.at(-1)).toMatchObject({ known: 'voices', language: 'en' })
    await until('the end', isIdle(again))
    await again.keepDraft(draftOf(withRedo(again.saved, again.redo!)), true)
    await again.close()
    expect(textOf(await noteIn(doc.path!))).toBe('w0 w1 w2')
    expect(await place.folders.list()).toEqual([])
  })

  it('is thrown away when a person stops it', async () => {
    const doc = await start()
    place.speech.allow(1)
    await until('a new word', () => doc.redo?.nextMs === 1_000)
    await doc.stopHearing()
    expect(doc.redo).toBeNull()
    expect(doc.hearing.state).toEqual({ kind: 'idle' })
    await doc.close()
    const again = await place.open({ path: doc.path! })
    expect(again.redo).toBeNull()
    expect(textOf(again.saved)).toBe('w0 w1 w2')
  })
})

describe('"transcribe again" that a person took in', () => {
  it('is still there when the file cannot be written', async () => {
    const doc = await savedNote()
    await doc.hearAgain('en')
    await until('all of it', () => doc.redo?.nextMs === 3_000)
    await until('the end', isIdle(doc))
    const draft = draftOf(withRedo(doc.saved, doc.redo!))
    await expect(doc.save(draft, place.file('no/such/x.voicenote'), true)).rejects.toThrow()
    expect(doc.redo).not.toBeNull()
    await doc.save(draft, doc.path!, true)
    expect(doc.redo).toBeNull()
    expect(await place.folders.list()).toEqual([])
  })
})

describe('a recording that is added to a note', () => {
  const add = async (doc: NoteDoc, seconds = 2, sound = 'second sound'): Promise<string> =>
    place.recorded({
      seconds,
      sound,
      onto: await ontoOf(doc),
      items: [{ id: `i-${sound}`, kind: 'mark', atMs: 500, text: '' }],
    })

  it('leaves the file as it is until it is saved', async () => {
    const doc = await savedNote()
    const before = readFileSync(doc.path!)
    const session = await add(doc)
    await doc.reload()
    expect(doc.unsavedSound).toBe('append')
    expect(doc.saved.manifest).toMatchObject({ durationMs: 5_000 })
    expect(doc.saved.notes.items).toMatchObject([{ atMs: 3_500 }])
    expect(doc.saved.notes.gaps).toMatchObject([{ atMs: 3_000, reason: 'append' }])
    expect(await place.unsaved.list()).toMatchObject([
      { session, durationMs: 2_000, addedTo: '회의.voicenote' },
    ])

    place.speech.allow(100)
    await doc.decided()
    await until('the new words', () => textOf(doc.saved) === 'w0 w1 w2 w3 w4')
    await until('the end', isIdle(doc))
    expect(place.speech.asked.at(-1)).toMatchObject({ fromMs: 3_000, durationMs: 5_000 })
    expect(readFileSync(doc.path!).equals(before)).toBe(true)

    expect(await doc.conflict()).toBeNull()
    await doc.save(draftOf(doc.saved), doc.path!)
    expect(await soundsIn(doc.path!)).toEqual(['first sound', 'second sound'])
    expect(textOf(await noteIn(doc.path!))).toBe('w0 w1 w2 w3 w4')
    expect(await place.folders.list()).toEqual([])
  })

  it('goes alone when it is discarded', async () => {
    const doc = await savedNote()
    const before = readFileSync(doc.path!)
    const session = await add(doc)
    await doc.reload()
    expect(await doc.discardRecording(session)).toBe(true)
    expect(existsSync(place.folders.dir(session))).toBe(false)
    expect(readFileSync(doc.path!).equals(before)).toBe(true)
    expect(doc.saved.manifest.durationMs).toBe(3_000)
    expect(textOf(doc.saved)).toBe('w0 w1 w2')
  })

  it('takes changes along that were not saved before it began', async () => {
    const doc = await savedNote()
    await doc.keepDraft(corrected(doc.saved, 'corrected w1 w2'), false)
    await add(doc)
    await doc.reload()
    expect(doc.dirty).toBe(true)
    expect(textOf(doc.edited!)).toBe('corrected w1 w2')
    expect(doc.edited!.manifest.durationMs).toBe(5_000)
    await doc.save(draftOf(doc.edited!), doc.path!)
    expect(textOf(await noteIn(doc.path!))).toContain('corrected')
  })

  it('never goes over a file that was changed meanwhile', async () => {
    const doc = await savedNote()
    const session = await add(doc)
    await place.crash(doc)
    await changeElsewhere(doc.path!, 'theirs')
    const theirs = readFileSync(doc.path!)

    const again = await place.open({ session })
    expect(again.path).toBe(doc.path)
    expect(await again.conflict()).toBe('changed-elsewhere')
    await expect(again.save(draftOf(again.saved), doc.path!)).rejects.toMatchObject({
      code: 'changed-elsewhere',
    })
    expect(readFileSync(doc.path!).equals(theirs)).toBe(true)
    const beside = place.file('회의 2.voicenote')
    await again.save(draftOf(again.saved), beside)
    expect(await soundsIn(beside)).toEqual(['first sound', 'second sound'])
    expect(readFileSync(doc.path!).equals(theirs)).toBe(true)
    expect(await place.unsaved.list()).toEqual([])
  })

  it('is kept when the file it was added to is gone', async () => {
    const doc = await savedNote()
    const session = await add(doc)
    await doc.reload()
    renameSync(doc.path!, place.file('away.bin'))
    expect(await doc.conflict()).toBe('file-gone')
    const beside = place.file('다시.voicenote')
    expect(await doc.save(draftOf(doc.saved), beside)).toEqual({ soundMissing: true })
    const note = await noteIn(beside)
    expect(note.manifest.durationMs).toBe(5_000)
    expect(textOf(note)).toContain('w0 w1 w2')
    const { opened } = await readNoteFile(beside)
    expect(opened.sounds.size).toBe(1)
    expect(existsSync(place.folders.dir(session))).toBe(false)
  })

  it('stands alone when it is opened and the file is gone', async () => {
    const doc = await savedNote()
    const session = await add(doc)
    renameSync(doc.path!, place.file('away.bin'))
    const alone = await place.open({ session })
    expect(alone.path).toBeNull()
    expect(alone.saved.manifest.durationMs).toBe(2_000)
    await alone.save(draftOf(alone.saved), place.file('새.voicenote'))
    expect(await soundsIn(place.file('새.voicenote'))).toEqual(['second sound'])
  })

  it('is one with a recording that has no file yet', async () => {
    const first = await place.recorded()
    const doc = await place.open({ session: first })
    await heardOut(doc)
    await add(doc)
    await doc.reload()
    await add(doc, 1, 'third sound')
    await doc.reload()
    const [entry, ...more] = await place.unsaved.list()
    expect(more).toEqual([])
    expect(entry).toMatchObject({ session: first, durationMs: 6_000, parts: 3, addedTo: null })
    const path = place.file('모두.voicenote')
    await doc.save(draftOf(doc.saved), path)
    expect(await soundsIn(path)).toEqual(['first sound', 'second sound', 'third sound'])
    expect(await place.unsaved.list()).toEqual([])
  })

  it('follows the note when that is saved while it still runs', async () => {
    const first = await place.recorded()
    const doc = await place.open({ session: first })
    const session = await add(doc)
    place.live.add(session)
    const path = place.file('회의.voicenote')
    await doc.save(draftOf(doc.saved), path)
    const now = async () => (await place.folders.readNote(session))!.base
    expect(await now()).toMatchObject({ path, appendFromMs: 3_000 })
    // Also when the app itself puts text into the file.
    await heardOut(doc)
    await inFile(path, 'w0 w1 w2')
    place.live.clear()
    await doc.reload()
    expect(doc.saved.manifest.durationMs).toBe(5_000)
    expect(await doc.conflict()).toBeNull()
    await doc.save(draftOf(doc.saved), path)
    expect(await soundsIn(path)).toEqual(['first sound', 'second sound'])
  })

  it('is not doubled when the app dies right after it was saved', async () => {
    const doc = await savedNote()
    const session = await add(doc)
    await doc.reload()
    const note = JSON.parse(readFileSync(place.folders.file(session, 'note.json'), 'utf8'))
    await doc.save(draftOf(doc.saved), doc.path!)
    // The folder as it was before the app noted down that it is saved.
    const copy = await place.recorded({ seconds: 2, sound: 'second sound', note })
    const again = await place.open({ path: doc.path! })
    expect(again.saved.manifest.durationMs).toBe(5_000)
    expect(again.unsavedSound).toBeNull()
    expect(existsSync(place.folders.dir(copy))).toBe(false)
  })

  it('belongs to the file when the app dies while the note is being saved', async () => {
    const doc = await place.open({ session: await place.recorded() })
    await add(doc)
    await doc.reload()
    const path = place.file('회의.voicenote')
    const real = place.folders.soundIsSaved.bind(place.folders)
    vi.spyOn(place.folders, 'soundIsSaved')
      .mockImplementationOnce(real)
      .mockRejectedValue(new Error('the app is gone'))
    await doc.save(draftOf(doc.saved), path).catch(() => {})
    await place.crash(doc)
    vi.restoreAllMocks()
    expect(await place.unsaved.list()).toMatchObject([{ addedTo: '회의.voicenote' }])
    const again = await place.open({ path })
    expect(again.unsavedSound).toBeNull()
    expect(again.saved.manifest.durationMs).toBe(5_000)
    expect(await place.unsaved.list()).toEqual([])
  })

  it('goes alone also when it is discarded twice', async () => {
    const first = await place.recorded()
    const doc = await place.open({ session: first })
    const second = await add(doc)
    await doc.reload()
    const twice = [doc.discardRecording(second), doc.discardRecording(second)]
    expect((await Promise.allSettled(twice)).map(({ status }) => status)).toEqual([
      'fulfilled',
      'rejected',
    ])
    expect(existsSync(place.folders.dir(first))).toBe(true)
    expect(doc.unsavedSound).toBe('recording')
  })

  it('can be discarded while the file is away, and the note stays whole', async () => {
    const doc = await savedNote()
    const session = await add(doc)
    await doc.reload()
    const path = doc.path!
    renameSync(path, place.file('away.bin'))
    expect(await doc.discardRecording(session)).toBe(true)
    expect(doc.saved.manifest.durationMs).toBe(3_000)
    expect(await doc.conflict()).toBe('file-gone')
    renameSync(place.file('away.bin'), path)
    await doc.save(corrected(doc.saved, 'typed'), place.file('새.voicenote'))
    expect(await soundsIn(place.file('새.voicenote'))).toEqual(['first sound'])
  })

  it('leaves the note as it was when it cannot be taken in', async () => {
    const doc = await savedNote()
    await add(doc)
    const path = doc.path!
    renameSync(path, place.file('away.bin'))
    await expect(doc.reload()).rejects.toThrow()
    expect(doc.path).toBe(path)
    const beside = place.file('새.voicenote')
    renameSync(place.file('away.bin'), path)
    await doc.save(corrected(doc.saved, 'typed'), beside)
    expect(await soundsIn(beside)).toEqual(['first sound'])
  })

  it('stands alone when the sound of the note was deleted on another computer', async () => {
    const doc = await savedNote()
    const session = await add(doc)
    await doc.close()
    await elsewhere(async (other) => (await other.open({ path: doc.path! })).deleteSound())
    const note = await place.open({ path: doc.path! })
    expect(note.unsavedSound).toBeNull()
    expect(textOf(note.saved)).toBe('w0 w1 w2')
    const alone = await place.open({ session })
    expect(alone.path).toBeNull()
    expect(alone.saved.manifest.durationMs).toBe(2_000)
    await alone.save(draftOf(alone.saved), place.file('새.voicenote'))
    expect(await soundsIn(place.file('새.voicenote'))).toEqual(['second sound'])
    expect(await place.unsaved.list()).toEqual([])
  })

  it('cannot be added to a note without sound', async () => {
    const doc = await savedNote()
    await doc.deleteSound()
    await expect(ontoOf(doc)).rejects.toThrow()
  })
})

describe('"delete the sound and keep the text"', () => {
  it('leaves no sound anywhere', async () => {
    const doc = await savedNote()
    expect(readFileSync(doc.path!).includes('first sound')).toBe(true)
    await doc.deleteSound()
    expect(readFileSync(doc.path!).includes('first sound')).toBe(false)
    const note = await noteIn(doc.path!)
    expect(note.manifest).toMatchObject({ soundRemoved: true, audio: [] })
    expect(textOf(note)).toBe('w0 w1 w2')
    expect(await place.folders.list()).toEqual([])
    await expect(doc.hearAgain('ko')).rejects.toThrow()
  })

  it('is refused while a recording is being added, or waits to be', async () => {
    const doc = await savedNote()
    const session = await place.recorded({ sound: 'second sound', onto: await ontoOf(doc) })
    place.live.add(session)
    const other = await place.open({ path: doc.path! })
    await expect(other.deleteSound()).rejects.toMatchObject({ code: 'not-possible' })
    place.live.clear()
    await expect(other.deleteSound()).rejects.toMatchObject({ code: 'not-possible' })
    expect(await soundsIn(doc.path!)).toEqual(['first sound'])
    expect((await place.open({ session })).unsavedSound).toBe('append')
  })

  it('is refused while the text is not complete, or not saved', async () => {
    const doc = await place.open({ session: await place.recorded() })
    await expect(doc.deleteSound()).rejects.toThrow()
    await doc.save(draftOf(doc.saved), place.file('회의.voicenote'))
    await expect(doc.deleteSound()).rejects.toThrow()
    await heardOut(doc)
    await doc.keepDraft(corrected(doc.saved, 'corrected'), false)
    await expect(doc.deleteSound()).rejects.toThrow()
    expect(await soundsIn(doc.path!)).toEqual(['first sound'])
  })
})

describe('changes of a person that are not saved', () => {
  const add = async (doc: NoteDoc) =>
    place.recorded({ seconds: 2, sound: 'second sound', onto: await ontoOf(doc) })
  const path = () => place.file('회의.voicenote')

  it.each(['save', 'do not save'])(
    'do not come back after [%s] with an added recording',
    async (how) => {
      const doc = await savedNote()
      await doc.keepDraft(corrected(doc.saved, 'old'), false)
      await add(doc)
      await doc.reload()
      if (how === 'save') await doc.save(corrected(doc.saved, 'newer'), path())
      await doc.close()
      const again = await place.open({ path: path() })
      expect(again.edited).toBeNull()
      if (how === 'save') expect(textOf(again.saved)).toContain('newer')
    },
  )

  it('are a conflict when the file was changed on another computer since', async () => {
    const doc = await savedNote()
    await doc.keepDraft(corrected(doc.saved, 'mine'), false)
    await place.crash(doc)
    await changeElsewhere(path(), 'theirs')
    const again = await place.open({ path: path() })
    expect(again.draftIsOlder).toBe(true)
    expect(await again.conflict()).toBe('changed-elsewhere')
    const draft = draftOf(again.edited!)
    await again.keepDraft(draft, false)
    await expect(again.save(draft, path())).rejects.toMatchObject({ code: 'changed-elsewhere' })
    await again.save(draft, place.file('회의 2.voicenote'))
    expect(textOf(await noteIn(path()))).toBe('theirs')
    expect(textOf(await noteIn(place.file('회의 2.voicenote')))).toBe('mine')
    expect(await again.conflict()).toBeNull()
  })

  it('are no conflict any more when they are dropped', async () => {
    const doc = await savedNote()
    await doc.keepDraft(corrected(doc.saved, 'mine'), false)
    await place.crash(doc)
    await changeElsewhere(path(), 'theirs')
    const again = await place.open({ path: path() })
    await again.dropDraft()
    expect(await again.conflict()).toBeNull()
    expect(textOf(again.now)).toBe('theirs')
  })

  it('are no conflict when the file only got another time', async () => {
    const doc = await savedNote()
    await doc.keepDraft(corrected(doc.saved, 'mine'), false)
    await place.crash(doc)
    const later = new Date(Date.now() + 60_000)
    utimesSync(path(), later, later)
    const again = await place.open({ path: path() })
    expect(again.draftIsOlder).toBe(false)
    expect(await again.conflict()).toBeNull()
  })

  it('are still asked about when a person undoes them and types on', async () => {
    const doc = await savedNote()
    doc.dirty = true
    const dropped = doc.dropDraft()
    doc.dirty = true
    await dropped
    expect(doc.dirty).toBe(true)
  })
})

describe('a note file', () => {
  it('that was changed elsewhere is not taken for ours when it is renamed', async () => {
    const doc = await savedNote()
    await changeElsewhere(doc.path!, 'theirs')
    const to = place.file('새 이름.voicenote')
    renameSync(doc.path!, to)
    await doc.renamed(to)
    expect(await doc.conflict()).toBe('changed-elsewhere')
    await doc.close()
    expect(textOf(await noteIn(to))).toBe('theirs')
  })

  it('that is replaced while ours is being written stays', async () => {
    const doc = await savedNote()
    const theirs = await elsewhere(async (other) => {
      const copy = other.file('copy.voicenote')
      writeFileSync(copy, readFileSync(doc.path!))
      const there = await other.open({ path: copy })
      await there.save(corrected(there.saved, 'theirs'), copy)
      return readFileSync(copy)
    })
    const real = FileBytes.prototype.during
    const during: typeof real = async function (this: FileBytes, work, already) {
      const done = await real.call(this, work, already)
      // Ours is complete beside it, and has to be put in its place.
      if (readdirSync(place.dir).some((name) => name.endsWith('.tmp'))) {
        writeFileSync(doc.path!, theirs)
      }
      return done as never
    }
    vi.spyOn(FileBytes.prototype, 'during').mockImplementation(during)
    await expect(doc.save(corrected(doc.saved, 'mine'), doc.path!)).rejects.toMatchObject({
      code: 'changed-elsewhere',
    })
    expect(textOf(await noteIn(doc.path!))).toBe('theirs')
    expect(readdirSync(place.dir).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })

  it('whose sound cannot be measured is not written by itself', async () => {
    const doc = await savedNote()
    await doc.close()
    const path = doc.path!
    const bytes = readFileSync(path)
    const at = bytes.indexOf('manifest.json') + 'manifest.json'.length
    bytes.fill(0xff, at, at + 20)
    writeFileSync(path, bytes)
    const measure = vi.spyOn(place.tool, 'measure').mockRejectedValue(new Error('missing'))
    const broken = await place.open({ path })
    expect(broken.issues?.manifest).toBe('damaged')
    await broken.close()
    expect(readFileSync(path).equals(bytes)).toBe(true)

    measure.mockResolvedValue([3_000])
    const again = await place.open({ path })
    expect(again.saved.manifest.durationMs).toBe(3_000)
    await again.close()
    expect((await noteIn(path)).manifest.durationMs).toBe(3_000)
  })

  it('is not called changed while the app itself is writing it', async () => {
    const doc = await savedNote()
    const names = place.folders.names.bind(place.folders)
    let goOn!: () => void
    const held = new Promise<void>((resolve) => (goOn = resolve))
    const written = vi.spyOn(place.folders, 'names').mockImplementation(async () => {
      await held
      return names()
    })
    const saving = doc.save({ ...draftOf(doc.saved), language: 'en' }, doc.path!)
    const beforehand = doc.conflict()
    await until('the new file', () => written.mock.calls.length > 0)
    expect(await doc.conflict()).toBeNull()
    goOn()
    await saving
    expect(await beforehand).toBeNull()
  })

  it('that was moved takes the text along that is not in it yet', async () => {
    const doc = await place.open({ session: await place.recorded() })
    await doc.save(draftOf(doc.saved), place.file('회의.voicenote'))
    place.speech.allow(2)
    doc.goOn()
    await until('two words', () => textOf(doc.saved) === 'w0 w1')
    await place.crash(doc)
    const moved = place.file('옮김.voicenote')
    renameSync(doc.path!, moved)
    expect(textOf((await place.open({ path: moved })).saved)).toBe('w0 w1')
  })

  it('that is a copy does not take what belongs to the original', async () => {
    const doc = await place.open({ session: await place.recorded() })
    await doc.save(draftOf(doc.saved), place.file('회의.voicenote'))
    await place.recorded({ sound: 'second sound', onto: await ontoOf(doc) })
    const copy = place.file('사본.voicenote')
    writeFileSync(copy, readFileSync(doc.path!))
    const other = await place.open({ path: copy })
    expect(other.unsavedSound).toBeNull()
    expect(other.saved.manifest.durationMs).toBe(3_000)
  })

  it('is saved under a new name with everything in it, and the old one stays', async () => {
    const doc = await savedNote()
    const old = doc.path!
    const before = readFileSync(old)
    const path = place.file('새 이름.voicenote')
    await doc.save(corrected(doc.saved, 'corrected'), path)
    expect(doc.path).toBe(path)
    expect(await soundsIn(path)).toEqual(['first sound'])
    expect(readFileSync(old).equals(before)).toBe(true)
  })

  it('is not changed by somebody who only touched it', async () => {
    const doc = await savedNote()
    await place.recorded({ sound: 'second sound', onto: await ontoOf(doc) })
    await doc.reload()
    const later = new Date(Date.now() + 60_000)
    utimesSync(doc.path!, later, later)
    expect(await doc.conflict()).toBeNull()
    await doc.save(draftOf(doc.saved), doc.path!)
    expect(await soundsIn(doc.path!)).toEqual(['first sound', 'second sound'])
  })

  it('that is renamed inside the app goes on being written down', async () => {
    const doc = await place.open({ session: await place.recorded() })
    await doc.save(draftOf(doc.saved), place.file('회의.voicenote'))
    place.speech.allow(1)
    doc.goOn()
    await until('a word', () => textOf(doc.saved) === 'w0')
    const path = place.file('새 이름.voicenote')
    renameSync(doc.path!, path)
    await doc.renamed(path)
    await heardOut(doc)
    await inFile(path, 'w0 w1 w2')
  })
})
