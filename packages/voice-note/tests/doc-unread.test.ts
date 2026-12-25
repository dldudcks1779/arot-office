import { describe, expect, it } from 'vitest'
import { draftOf, isBareOpus, NoteDoc, openNote } from '../src/index'
import { Computer, PATH } from './computer'
import { source } from './helpers'

/** One Ogg page with this body. */
function page(body: string | Uint8Array, flags = 0): Uint8Array {
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body
  const head = new Uint8Array(28)
  head.set(new TextEncoder().encode('OggS'))
  head[5] = flags
  head[26] = 1
  head[27] = bytes.length
  return new Uint8Array([...head, ...bytes])
}
/** What the recorder writes before the first sound. */
const bareHead = () =>
  new Uint8Array([
    ...page('OpusHead\x01\x01\x38\x01\x80\xbb\0\0\0\0\0'),
    ...page('OpusTagsGenOffice'),
  ])

/** A recording whose `audio` has this file beside the one that is read. */
async function savedWith(file: string, bytes: Uint8Array) {
  const computer = new Computer()
  computer.more = [{ file, bytes }]
  const doc = await computer.open()
  await doc.save(draftOf(doc.saved), PATH)
  await doc.close()
  return { computer, doc, kept: computer.folders.get('first')?.note }
}

describe('sound that is not in the note', () => {
  it('is never deleted when it cannot be read, and the folder says so', async () => {
    const { doc, kept } = await savedWith('audio/0002.opus', new Uint8Array(20_000))
    expect(doc.leftOut).toBe(true)
    expect(kept).toMatchObject({ kind: 'recording', savedPath: null, unread: true })
  })

  it('is not deleted when it is very short either', async () => {
    const { kept } = await savedWith('audio/0002.opus', new Uint8Array(300).fill(7))
    expect(kept?.unread).toBe(true)
  })

  it('is no sound when it is the head of a file and nothing else', async () => {
    const { doc, computer } = await savedWith('audio/0002.opus', bareHead())
    expect(doc.leftOut).toBe(false)
    expect(computer.folders.has('first')).toBe(false)
  })

  it('is no sound when cutting a recording short left it', async () => {
    const { doc, computer } = await savedWith('audio/0001.tmp', new Uint8Array(20_000))
    expect(doc.leftOut).toBe(false)
    expect(computer.folders.has('first')).toBe(false)
  })
})

describe('what was mended', () => {
  it('goes with the file it was mended to, once that is in the note', async () => {
    const { doc, computer } = await savedWith('audio/0001.damaged', new Uint8Array(20_000))
    expect([doc.leftOut, computer.folders.has('first')]).toEqual([false, false])
  })

  it('stays when the file it was mended to is not in the note', async () => {
    const { doc, kept } = await savedWith('audio/0002.damaged', new Uint8Array(20_000))
    expect(doc.leftOut).toBe(true)
    expect(kept?.unread).toBe(true)
  })

  it('is said before the note is saved', async () => {
    const computer = new Computer()
    computer.more = [{ file: 'audio/0001.damaged', bytes: new Uint8Array(20_000) }]
    const doc = await computer.open()
    expect([doc.mendedSound, doc.leftOut]).toEqual([true, false])
  })
})

describe('a file that is no sound and not known', () => {
  it('keeps its folder', async () => {
    const { kept } = await savedWith('audio/0001.wav', new Uint8Array(20))
    expect(kept?.unread).toBe(true)
  })
})

describe('the head of an Opus file', () => {
  it('is told from the beginning of sound', () => {
    expect(isBareOpus(new Uint8Array(0))).toBe(true)
    expect(isBareOpus(bareHead())).toBe(true)
    // Tags that go on in a page of their own.
    expect(isBareOpus(new Uint8Array([...bareHead(), ...page('more tags', 1)]))).toBe(true)
    expect(isBareOpus(new Uint8Array([...bareHead(), ...page('sound')]))).toBe(false)
    expect(isBareOpus(bareHead().subarray(0, 40))).toBe(false)
    expect(isBareOpus(new Uint8Array([...bareHead(), 0]))).toBe(false)
    expect(isBareOpus(new Uint8Array(300))).toBe(false)
  })
})

describe('a file that cannot be looked at now', () => {
  /** A saved note whose file gives no stamp any more; `readable`: what is in it can still be read. */
  async function outOfReach(readable: boolean) {
    const computer = new Computer()
    const host = computer.host()
    const { stampOf, read } = host.files
    let away = false
    const refused = () => Promise.reject(new Error('out of reach'))
    host.files.stampOf = (path) => (away && path === PATH ? refused() : stampOf(path))
    host.files.read = (path) => (away && !readable && path === PATH ? refused() : read(path))
    const doc = await new NoteDoc(host).load({ session: 'first' })
    await doc.save(draftOf(doc.saved), PATH)
    away = true
    return { computer, doc }
  }

  it('gives its sound to a new file as long as it can be read', async () => {
    const { computer, doc } = await outOfReach(true)
    expect(await doc.save(draftOf(doc.saved), '새.voicenote')).toEqual({ soundMissing: false })
    const { bytes } = computer.files.get('새.voicenote')!
    expect((await openNote(source(bytes))).sounds.size).toBe(1)
  })

  it('is not taken for one without sound', async () => {
    const { computer, doc } = await outOfReach(false)
    await expect(doc.save(draftOf(doc.saved), '새.voicenote')).rejects.toThrow('out of reach')
    expect(computer.files.has('새.voicenote')).toBe(false)
    expect(doc.path).toBe(PATH)
  })
})
