/** What a person changed and did not save outlives the recording beside which it was kept. */
import { draftOf, changesAfter, changesBefore, type Draft } from '@genoffice/voice-note'
import { readFileSync, renameSync, utimesSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { NoteDoc } from '../src/main/note-doc'
import { readNoteFile } from '../src/main/note-file'
import { Place, textOf, until } from './desk-helpers'

let place: Place
let path: string
beforeEach(() => {
  place = new Place()
  path = place.file('회의.voicenote')
  place.speech.allow(1_000)
})
afterEach(async () => {
  vi.restoreAllMocks()
  await place.remove()
})

const isDone = (doc: NoteDoc) =>
  until('the text', () => doc.saved.transcript.state === 'done' && !place.speech.running)

async function savedNote(): Promise<NoteDoc> {
  const doc = await place.open({ session: await place.recorded() })
  await doc.save(draftOf(doc.saved), path)
  doc.goOn()
  await isDone(doc)
  await until('the end', async () => (await place.folders.list()).length === 0)
  return doc
}

async function add(doc: NoteDoc, sound = 'second sound'): Promise<string> {
  const onto = await doc.recordMore((to) => Promise.resolve(to))
  return place.recorded({ seconds: 2, sound, onto })
}

/** The note of three seconds with two more, all of it written down; changed in both parts. */
async function changedNote(): Promise<{ doc: NoteDoc; session: string }> {
  const doc = await savedNote()
  const session = await add(doc)
  await doc.reload()
  await doc.decided()
  await isDone(doc)
  expect(doc.saved.transcript.turns).toHaveLength(2)
  await doc.keepDraft(changed(doc, 'the old part', 'the new part'), false)
  await place.crash(doc)
  return { doc, session }
}

const changed = (doc: NoteDoc, ...texts: string[]): Draft =>
  draftOf({
    ...doc.now,
    transcript: {
      ...doc.now.transcript,
      turns: doc.now.transcript.turns.map((turn, i) => ({
        ...turn,
        text: texts[i] ?? turn.text,
        edited: true,
      })),
    },
  })

it('come apart at a time, and times count from the beginning of each part', async () => {
  const { doc } = await changedNote()
  const draft = draftOf(doc.edited!)
  const items = [1_000, 4_000].map((atMs) => ({
    id: `${atMs}`,
    kind: 'mark' as const,
    atMs,
    text: '',
  }))
  const whole = { ...draft, notes: { ...draft.notes, items } }
  const [before, after] = [changesBefore(whole, 3_000), changesAfter(whole, 3_000)]
  expect(textOf(before)).toBe('the old part')
  expect(before.transcript).toMatchObject({ nextMs: 3_000, state: 'done' })
  expect(before.notes.items).toMatchObject([{ atMs: 1_000 }])
  expect(textOf(after)).toBe('the new part')
  expect(after.transcript).toMatchObject({ nextMs: 2_000, turns: [{ startMs: 0, endMs: 2_000 }] })
  expect(after.transcript.turns[0]!.words[0]).toMatchObject({ startMs: 0 })
  expect(after.notes.items).toMatchObject([{ atMs: 1_000 }])
})

it('stay with the note when the recording is deleted from the list', async () => {
  const { session } = await changedNote()
  expect(await place.unsaved.delete(session)).toBe('deleted')
  const again = await place.open({ path })
  expect(again.saved.manifest.durationMs).toBe(3_000)
  expect(textOf(again.edited!)).toBe('the old part')
  expect(await again.conflict()).toBeNull()
  await again.save(draftOf(again.edited!), path)
  expect(textOf((await readNoteFile(path)).opened.note)).toBe('the old part')
  expect(await place.folders.list()).toEqual([])
})

it('are not made up where only the recording was changed', async () => {
  const doc = await savedNote()
  const session = await add(doc)
  await doc.reload()
  await doc.decided()
  await isDone(doc)
  const draft = draftOf(doc.saved)
  const [first, last] = draft.transcript.turns
  const turns = [first!, { ...last!, text: 'only here', edited: true }]
  await doc.keepDraft({ ...draft, transcript: { ...draft.transcript, turns } }, false)
  await place.crash(doc)
  expect(await place.unsaved.delete(session)).toBe('deleted')
  expect((await place.open({ path })).edited).toBeNull()
})

it('are asked about when the note cannot be read', async () => {
  const { session } = await changedNote()
  renameSync(path, place.file('away.bin'))
  expect(await place.unsaved.delete(session)).toBe('has-changes')
  expect(await place.unsaved.list()).toHaveLength(1)
  renameSync(place.file('away.bin'), path)
  expect(textOf((await place.open({ path })).edited!)).toBe('the old part the new part')
  renameSync(path, place.file('away.bin'))
  expect(await place.unsaved.delete(session, true)).toBe('deleted')
  expect(await place.unsaved.list()).toEqual([])
})

it('stay when a recording is discarded in its tab', async () => {
  const { doc, session } = await changedNote()
  expect(await doc.discardRecording(session)).toBe(true)
  expect(textOf(doc.edited!)).toBe('the old part')
  expect(doc.dirty).toBe(true)
})

it('go to the note and to the recording when the two can never be one again', async () => {
  const { session } = await changedNote()
  const other = new Place()
  await (await other.open({ path })).deleteSound()
  await other.remove()

  const note = await place.open({ path })
  expect(textOf(note.edited!)).toBe('the old part')
  expect(await note.conflict()).toBe('changed-elsewhere')
  const alone = await place.open({ session })
  expect(textOf(alone.edited!)).toBe('the new part')
  expect(alone.edited!.transcript.turns).toMatchObject([{ startMs: 0, endMs: 2_000 }])
  expect(alone.saved.manifest.id).not.toBe(note.saved.manifest.id)

  await alone.keepDraft(changed(alone, 'changed again'), false)
  await place.crash(alone)
  const again = await place.open({ session })
  expect(textOf(again.edited!)).toBe('changed again')
  await again.save(draftOf(again.edited!), place.file('새.voicenote'))
  expect(textOf((await place.open({ path })).edited!)).toBe('the old part')
  expect((await place.open({ path: place.file('새.voicenote') })).edited).toBeNull()
})

it('come together again when the file of the note comes back', async () => {
  const { session } = await changedNote()
  renameSync(path, place.file('away.bin'))
  const alone = await place.open({ session })
  expect(textOf(alone.edited!)).toBe('the new part')
  await place.crash(alone)
  renameSync(place.file('away.bin'), path)
  const note = await place.open({ path })
  expect(note.saved.manifest.durationMs).toBe(5_000)
  expect(textOf(note.edited!)).toBe('the old part the new part')
  expect(note.edited!.transcript.turns).toMatchObject([{ startMs: 0 }, { startMs: 3_000 }])
})

it('that came after a save survive, though the save could not be tidied up', async () => {
  const { doc } = await changedNote()
  const busy = Object.assign(new Error('held'), { code: 'EBUSY' })
  vi.spyOn(place.folders, 'soundIsSaved').mockRejectedValue(busy)
  vi.spyOn(place.folders, 'removeDraft').mockRejectedValue(busy)
  vi.spyOn(place.folders, 'names').mockRejectedValueOnce(busy)
  await doc.save(changed(doc, 'saved'), path)
  expect(doc.unsavedSound).toBeNull()
  await doc.keepDraft(changed(doc, 'typed later'), false)
  await place.crash(doc)
  vi.restoreAllMocks()
  const again = await place.open({ path })
  expect(again.saved.manifest.durationMs).toBe(5_000)
  expect(textOf(again.edited!)).toContain('typed later')
  expect(await again.conflict()).toBeNull()
})

it('that came after a save that could not be checked survive too', async () => {
  const { doc } = await changedNote()
  const draft = changed(doc, 'saved')
  // The new file is in its place, and the app does not get to know it.
  const inside = doc as unknown as { pointAdded(): Promise<void> }
  vi.spyOn(inside, 'pointAdded').mockRejectedValueOnce(new Error('gone'))
  await expect(doc.save(draft, path)).rejects.toThrow()
  await doc.keepDraft(changed(doc, 'typed later'), false)
  await place.crash(doc)
  vi.restoreAllMocks()
  const again = await place.open({ path })
  expect(textOf(again.edited!)).toContain('typed later')
  expect(again.unsavedSound).toBeNull()
})

it('a recording is no conflict for a file that only got another time meanwhile', async () => {
  const doc = await savedNote()
  await add(doc)
  const later = new Date(Date.now() + 60_000)
  utimesSync(path, later, later)
  await doc.reload()
  expect(await doc.conflict()).toBeNull()
})

it('a recording that cannot be read does not keep the note from being opened', async () => {
  const { session } = await changedNote()
  const recover = vi.spyOn(place.tool, 'recover').mockRejectedValue(new Error('broken'))
  const note = await place.open({ path })
  expect(note.leftOut).toBe(true)
  expect(note.saved.manifest.durationMs).toBe(3_000)
  expect(textOf(note.edited!)).toBe('the old part')
  await note.save(draftOf(note.edited!), path)
  expect(readFileSync(place.folders.file(session, 'audio', '0001.opus'), 'utf8')).toBe(
    'second sound',
  )
  recover.mockRestore()
  const whole = await place.open({ path })
  expect(whole.leftOut).toBe(false)
  expect(whole.saved.manifest.durationMs).toBe(5_000)
  expect(textOf(whole.edited!)).toBe('the old part the new part')
  expect(await whole.conflict()).toBeNull()
})
