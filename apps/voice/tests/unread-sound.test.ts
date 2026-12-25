/**
 * Sound the recorder cannot read: after a power cut a file may be nothing but zeros. `recover` leaves it
 * out of its answer without a word, and so it is in no note.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { draftOf } from '@genoffice/voice-note'
import { readNoteFile } from '../src/main/note-file'
import { Place } from './desk-helpers'

let place: Place
beforeEach(() => void (place = new Place()))
afterEach(() => place.remove())

const damage = (session: string, file: string, bytes: number | Uint8Array = 20_000) =>
  writeFileSync(
    place.folders.file(session, 'audio', file),
    typeof bytes === 'number' ? new Uint8Array(bytes) : bytes,
  )
/** An Ogg page with this body. */
function page(body: string): Uint8Array {
  const text = new TextEncoder().encode(body)
  const head = new Uint8Array(28)
  head.set(new TextEncoder().encode('OggS'))
  head[26] = 1
  head[27] = text.length
  return new Uint8Array([...head, ...text])
}
/** What the recorder writes before the first sound. */
const bareHead = () => new Uint8Array([...page('OpusHead\x01\x01\x38\x01'), ...page('OpusTags')])
const isThere = (session: string, file: string) =>
  existsSync(place.folders.file(session, 'audio', file))

describe('sound that cannot be read', () => {
  it('stays when the rest of the recording is saved, and is still listed', async () => {
    const session = await place.recorded()
    damage(session, '0002.opus')
    const doc = await place.open({ session })
    expect(doc.leftOut).toBe(true)
    const path = place.file('회의.voicenote')
    await doc.save(draftOf(doc.saved), path)
    expect((await readNoteFile(path)).opened.sounds.size).toBe(1)
    expect(isThere(session, '0002.opus')).toBe(true)
    expect(await place.unsaved.list()).toMatchObject([{ session, unread: true }])
    // Also after everything that tidies up.
    await doc.close()
    await place.folders.finishDeletions()
    await (await place.open({ path })).close()
    expect(readFileSync(place.folders.file(session, 'audio', '0001.opus'), 'utf8')).toBe(
      'first sound',
    )
    expect(isThere(session, '0002.opus')).toBe(true)
    // Only a person ends it.
    expect(await place.unsaved.delete(session)).toBe('deleted')
    expect(isThere(session, '0002.opus')).toBe(false)
  })

  it('stays when there is no other', async () => {
    const session = await place.recorded()
    const file = place.folders.file(session, 'session.json')
    const { audio: _, ...rest } = JSON.parse(readFileSync(file, 'utf8')) as { audio: unknown }
    writeFileSync(file, JSON.stringify({ ...rest, durationMs: 0, audio: [] }))
    damage(session, '0001.opus')
    const doc = await place.open({ session })
    await doc.save(draftOf(doc.saved), place.file('회의.voicenote'))
    await doc.close()
    expect(isThere(session, '0001.opus')).toBe(true)
  })

  it('stays when it was added to a note, also when that is opened again', async () => {
    const path = place.file('회의.voicenote')
    const first = await place.open({ session: await place.recorded() })
    await first.save(draftOf(first.saved), path)
    const onto = await first.recordMore((known) => Promise.resolve(known))
    const session = await place.recorded({ seconds: 2, sound: 'second sound', onto })
    damage(session, '0002.opus')
    await first.reload()
    expect(first.leftOut).toBe(true)
    await first.save(draftOf(first.saved), path)
    await first.close()
    const again = await place.open({ path })
    // What could be read is in the file once, and not added a second time. Opened again it says so.
    expect(again.saved.manifest.durationMs).toBe(5_000)
    expect(again.leftOut).toBe(true)
    await expect(again.deleteSound()).rejects.toThrow()
    expect(isThere(session, '0002.opus')).toBe(true)
  })

  it('stays however little of it there is', async () => {
    const session = await place.recorded()
    damage(session, '0002.opus', new Uint8Array(300).fill(7))
    const doc = await place.open({ session })
    expect(doc.leftOut).toBe(true)
    await doc.save(draftOf(doc.saved), place.file('회의.voicenote'))
    expect(isThere(session, '0002.opus')).toBe(true)
  })

  it('goes as what was mended only with the mended file, once that is in the note', async () => {
    for (const [file, stays] of [
      ['0001.damaged', false],
      ['0002.damaged', true],
    ] as const) {
      const session = await place.recorded()
      damage(session, file)
      const doc = await place.open({ session })
      expect([doc.mendedSound, doc.leftOut], file).toEqual([!stays, stays])
      await doc.save(draftOf(doc.saved), place.file(`${file}.voicenote`))
      await doc.close()
      expect(isThere(session, file), file).toBe(stays)
    }
  })

  it('is not what a file is that was begun and got no sound, nor what cutting leaves', async () => {
    for (const [file, bytes] of [
      ['0002.opus', bareHead()],
      ['0001.tmp', new Uint8Array(20_000)],
    ] as const) {
      const session = await place.recorded()
      damage(session, file, bytes)
      const doc = await place.open({ session })
      expect(doc.leftOut, file).toBe(false)
      await doc.save(draftOf(doc.saved), place.file(`${file}.voicenote`))
      expect(existsSync(place.folders.dir(session)), file).toBe(false)
    }
  })
})
