/** Places that refuse to replace a file in one step, as some network drives do. */
import { draftOf } from '@genoffice/voice-note'
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readNoteFile } from '../src/main/note-file'
import { Place, until } from './desk-helpers'

const drive = vi.hoisted(() => ({ refuses: false, code: 'EEXIST' }))
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  const rename: typeof real.rename = (from, to) =>
    drive.refuses && String(to).endsWith('.voicenote')
      ? Promise.reject(Object.assign(new Error('refused'), { code: drive.code }))
      : real.rename(from, to)
  return { ...real, rename, default: { ...real, rename } }
})

let place: Place
beforeEach(() => {
  place = new Place()
})
afterEach(async () => {
  Object.assign(drive, { refuses: false, code: 'EEXIST' })
  await place.remove()
})

it('never writes into the only file that holds sound', async () => {
  const doc = await place.open({ session: await place.recorded() })
  const path = place.file('회의.voicenote')
  await doc.save(draftOf(doc.saved), path)
  const before = readFileSync(path)

  drive.refuses = true
  const changed = { ...draftOf(doc.saved), language: 'en' }
  await expect(doc.save(changed, path)).rejects.toMatchObject({ code: 'not-replaced' })
  drive.code = 'EBUSY'
  await expect(doc.save(changed, path)).rejects.toMatchObject({ code: 'in-use' })
  expect(readFileSync(path).equals(before)).toBe(true)
  expect(readdirSync(place.dir).sort()).toEqual(['voice', '회의.voicenote'])
  expect(await doc.conflict()).toBeNull()
})

it('writes into a file whose sound was deleted, because a person asked for it', async () => {
  const doc = await place.open({ session: await place.recorded() })
  const path = place.file('회의.voicenote')
  await doc.save(draftOf(doc.saved), path)
  place.speech.allow(1_000)
  await doc.goOnHearing()
  await until('the text', () => doc.saved.transcript.state === 'done')
  await until('the end', async () => (await place.folders.list()).length === 0)
  await doc.deleteSound()

  drive.refuses = true
  await doc.save({ ...draftOf(doc.saved), language: 'en' }, path)
  expect((await readNoteFile(path)).opened.note.manifest.language).toBe('en')
})
