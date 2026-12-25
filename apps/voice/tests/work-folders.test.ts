import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VoiceToolError } from '../src/main/voice-tool'
import { isEmptyOpus } from '../src/main/work-folders'
import { Place } from './desk-helpers'

let place: Place
beforeEach(() => {
  place = new Place()
})
afterEach(() => place.remove())

describe('work folders', () => {
  it('have names that lead nowhere else', () => {
    for (const name of ['', '.', '..', '../x', 'a/b', 'a\\b', 'C:', 'x'.repeat(65)]) {
      expect(() => place.folders.dir(name)).toThrow()
    }
  })

  it('that are links are not ours', async () => {
    await place.recorded()
    const elsewhere = place.file('elsewhere')
    mkdirSync(join(elsewhere, 'audio'), { recursive: true })
    writeFileSync(join(elsewhere, 'audio', '0001.opus'), 'theirs')
    symlinkSync(elsewhere, place.folders.dir('linked'), 'junction')
    expect(await place.folders.list()).toHaveLength(1)
    await place.folders.discard('linked')
    expect(existsSync(join(elsewhere, 'audio', '0001.opus'))).toBe(true)
  })

  it('with sound are found again without their note.json', async () => {
    for (const broken of ['', '{"id":', '[]', '{"kind":"dream"}']) {
      const session = await place.recorded()
      writeFileSync(place.folders.file(session, 'note.json'), broken)
      const doc = await place.open({ session })
      expect(doc.saved.manifest.durationMs).toBe(3_000)
      expect(await place.unsaved.list()).toMatchObject([{ session }])
      await place.unsaved.delete(session)
    }
  })

  it('without sound and without a note are not', async () => {
    mkdirSync(place.folders.dir('empty'), { recursive: true })
    expect(await place.folders.list()).toEqual([])
  })

  it('never come back after a deletion that was cut short', async () => {
    const session = await place.recorded()
    const path = place.folders.file(session, 'note.json')
    const note = JSON.parse(readFileSync(path, 'utf8'))
    writeFileSync(path, JSON.stringify({ ...note, gone: true }))
    expect(await place.unsaved.list()).toEqual([])
    await expect(place.open({ session })).rejects.toThrow()
    await place.folders.finishDeletions()
    expect(existsSync(place.folders.dir(session))).toBe(false)
  })

  it('that hold sound are never taken for text', async () => {
    const session = await place.recorded()
    await place.folders.removeText(session)
    expect(existsSync(place.folders.file(session, 'audio', '0001.opus'))).toBe(true)
  })

  it('that a recorder still holds cannot be deleted from the list', async () => {
    const session = await place.recorded()
    const file = place.folders.file(session, 'session.json')
    const ended = JSON.parse(readFileSync(file, 'utf8'))
    writeFileSync(file, JSON.stringify({ ...ended, state: 'recording' }))
    const held = vi.spyOn(place.tool, 'recover').mockRejectedValue(new VoiceToolError('in-use'))
    expect(await place.unsaved.list()).toMatchObject([{ session, durationMs: null }])
    expect(await place.unsaved.delete(session)).toBe('held')

    held.mockRestore()
    place.searching = true
    expect(await place.unsaved.list()).toMatchObject([{ session, durationMs: null }])
    expect(await place.unsaved.delete(session)).toBe('held')
    expect(existsSync(place.folders.file(session, 'audio', '0001.opus'))).toBe(true)

    place.searching = false
    expect(await place.unsaved.list()).toMatchObject([{ session, durationMs: 3_000 }])
    expect(await place.unsaved.delete(session)).toBe('deleted')
  })

  it('keep what was decoded while something is left to hear, until the next start', async () => {
    const { folders } = place
    const name = await place.recorded()
    const decoded = folders.decodedSound(name)
    writeFileSync(decoded, 'numbers')
    await folders.soundIsSaved(name, 'a.voicenote', true)
    expect(existsSync(folders.file(name, 'audio'))).toBe(false)
    expect(existsSync(decoded)).toBe(true)
    await folders.finishDeletions()
    expect(existsSync(decoded)).toBe(false)
    expect(await folders.readNote(name)).toMatchObject({ kind: 'transcribe' })
  })

  it('are the only place from which the app deletes sound', () => {
    const main = join(__dirname, '../src/main')
    const deleting = readdirSync(main)
      .filter((name) => name.endsWith('.ts'))
      .filter((name) =>
        /\b(rm|rmSync|unlink|unlinkSync|rmdir|trashItem)\(/.test(
          readFileSync(join(main, name), 'utf8'),
        ),
      )
    // voice-tool deletes the header it just had made, and nothing else.
    expect(deleting).toEqual(['voice-tool.ts', 'work-folders.ts'])
  })
})

describe('a recording that got no sound', () => {
  const page = (sequence: number, end: bigint, ...packets: Buffer[]): Buffer => {
    const head = Buffer.alloc(27)
    head.write('OggS')
    head.writeBigInt64LE(end, 6)
    head.writeUInt32LE(sequence, 18)
    head[26] = packets.length
    return Buffer.concat([head, Buffer.from(packets.map((packet) => packet.length)), ...packets])
  }
  // Mono, 312 samples to skip at the start: the recorder's encoder.
  const opusHead = Buffer.from([
    ...Buffer.from('OpusHead'),
    1,
    1,
    0x38,
    1,
    0x80,
    0xbb,
    0,
    0,
    0,
    0,
    0,
  ])
  const opusTags = Buffer.from('OpusTags\0\0\0\0\0\0\0\0')
  /** As the recorder ends a file: the last page ends where the sound does. */
  const opus = (endsAt: bigint): Uint8Array =>
    new Uint8Array(
      Buffer.concat([
        page(0, 0n, opusHead),
        page(1, 0n, opusTags),
        page(2, endsAt, Buffer.from([0xf8, 0xff, 0xfe])),
      ]),
    )

  it('is an Opus file whose pages end at the samples it skips', () => {
    expect(isEmptyOpus(opus(312n))).toBe(true)
  })

  it('is not one with a tenth of a second, though it is small', () => {
    expect(isEmptyOpus(opus(312n + 4_800n))).toBe(false)
  })

  it('is not one whose head is damaged or that is cut short', () => {
    const damaged = opus(312n)
    damaged.fill(0, 28, 36)
    expect(isEmptyOpus(damaged)).toBe(false)
    expect(isEmptyOpus(opus(312n).subarray(0, -1))).toBe(false)
    expect(isEmptyOpus(new Uint8Array(100))).toBe(false)
  })

  it('is not three seconds of the recorder', () => {
    const fixtures = join(__dirname, '../../../packages/voice-recorder/native/core/tests/fixtures')
    expect(isEmptyOpus(new Uint8Array(readFileSync(join(fixtures, 'other.opus'))))).toBe(false)
  })

  it('is told by every file of its folder, and a missing folder holds none', async () => {
    const name = 'nothing'
    expect(await place.folders.holdsNoSound(name)).toBe(true)
    mkdirSync(place.folders.file(name, 'audio'), { recursive: true })
    writeFileSync(place.folders.file(name, 'audio', '0001.opus'), opus(312n))
    expect(await place.folders.holdsNoSound(name)).toBe(true)
    writeFileSync(place.folders.file(name, 'audio', '0002.opus'), opus(312n + 4_800n))
    expect(await place.folders.holdsNoSound(name)).toBe(false)
  })
})
