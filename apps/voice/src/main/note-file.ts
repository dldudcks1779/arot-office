/** Reading and writing `.voicenote` files: whole files, never half of one. */
import { createHash } from 'node:crypto'
import { open, stat, type FileHandle } from 'node:fs/promises'
import { resolve } from 'node:path'
import { crc32 } from 'node:zlib'
import { atomicWriteVia } from '@genoffice/electron-utils/atomic-write'
import {
  copySound,
  DocError,
  openNote,
  sameStamp,
  writeNote,
  writeNoteToSend,
  type ByteSink,
  type FileStamp,
  type NoteOnDisk,
  type OpenedNote,
  type OutsideSound,
  type SendChoice,
  type VoiceNote,
  type WriteOrder,
} from '@genoffice/voice-note'

export const samePath = (a: string, b: string): boolean => {
  const [x, y] = [resolve(a), resolve(b)]
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y
}

/** `null` when there is no file. Not being able to look is an error. */
export async function stampOf(path: string): Promise<FileStamp | null> {
  try {
    const { size, mtimeMs } = await stat(path)
    return { size, mtimeMs }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/**
 * The bytes of a file. Nothing holds the file open between two reads, so that it
 * can be replaced, moved or deleted meanwhile.
 */
export class FileBytes implements OutsideSound {
  private held: FileHandle | null = null

  constructor(
    readonly path: string,
    readonly size: number,
  ) {}

  static async of(path: string): Promise<FileBytes> {
    return new FileBytes(path, (await stat(path)).size)
  }

  /** Keeps it open for as long as `work` takes. `already`: it was opened to look at its size. */
  async during<T>(work: () => Promise<T>, already?: FileHandle): Promise<T> {
    if (this.held) return work()
    const held = already ?? (await open(this.path, 'r'))
    this.held = held
    try {
      return await work()
    } finally {
      this.held = null
      await held.close()
    }
  }

  async read(start: number, end: number): Promise<Uint8Array> {
    const file = this.held ?? (await open(this.path, 'r'))
    try {
      const bytes = new Uint8Array(end - start)
      let have = 0
      while (have < bytes.length) {
        const { bytesRead } = await file.read(bytes, have, bytes.length - have, start + have)
        if (bytesRead === 0) break
        have += bytesRead
      }
      return bytes.subarray(0, have)
    } finally {
      if (file !== this.held) await file.close()
    }
  }
}

export async function readNoteFile(path: string): Promise<NoteOnDisk> {
  // Its size and its bytes come from one file, also when it is replaced right now.
  const file = await open(path, 'r')
  const { size, mtimeMs } = await file.stat().catch(async (error) => {
    await file.close()
    throw error
  })
  const source = new FileBytes(path, size)
  const opened = await source.during(() => openNote(source), file)
  return { opened, stamp: { size, mtimeMs } }
}

/** The same for two files with the same things in them, whatever their time. Tells nothing about them. */
export function contentsOf({ archive }: OpenedNote): string {
  const parts = archive.entries.map(({ name, header }) => [name, header.size, header.crc])
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

async function writeAll(out: FileHandle, chunk: Uint8Array): Promise<void> {
  for (let at = 0; at < chunk.length;) at += (await out.write(chunk, at)).bytesWritten
}

/** What Windows says of a file that another program has open. */
const HELD = ['EPERM', 'EACCES', 'EBUSY']

/** What the sound of a new file is read from. */
interface Sources {
  base: OpenedNote | null
  sounds: ReadonlyMap<string, FileBytes>
}

/** Makes the file at `temporary`. What it is read from stays open meanwhile. */
async function writeNew(
  temporary: string,
  { base, sounds }: Sources,
  write: (sink: ByteSink) => Promise<void>,
): Promise<void> {
  const out = await open(temporary, 'wx')
  const sink: ByteSink = { write: (chunk) => writeAll(out, chunk) }
  const run = [base?.archive.source, ...sounds.values()].reduce<() => Promise<void>>(
    (inner, source) => (source instanceof FileBytes ? () => source.during(inner) : inner),
    () => write(sink),
  )
  try {
    await run()
  } finally {
    await out.close()
  }
}

/** A copy to give to somebody else. Whatever stands at `path` is replaced whole, or not at all. */
export const writeCopyFile = (
  path: string,
  { note, choice, ...from }: Sources & { note: VoiceNote; choice: SendChoice },
): Promise<void> =>
  atomicWriteVia(
    path,
    (temporary) =>
      writeNew(temporary, from, (sink) => writeNoteToSend({ note, choice, ...from, sink })),
    { requireRename: true },
  )

/** Writes beside the file and puts the result in its place. */
export async function writeNoteFile(order: WriteOrder<FileBytes>): Promise<void> {
  const { path, note, base, sounds, expected, mayWriteInto = false } = order
  const requireRename = !mayWriteInto || note.manifest.audio.length > 0
  const writeBeside = (temporary: string): Promise<void> =>
    writeNew(temporary, order, (sink) => writeNote({ note, base, sounds, sink }))
  let replacing = false
  const beforeReplace = async (): Promise<void> => {
    const there = await stampOf(path)
    const same = expected === null ? there === null : sameStamp(there, expected)
    if (!same) throw new DocError('changed-elsewhere')
    replacing = true
  }
  try {
    await atomicWriteVia(path, writeBeside, { requireRename, beforeReplace })
  } catch (error) {
    if (!replacing || !requireRename) throw error
    const { code = '' } = error as NodeJS.ErrnoException
    throw new DocError(HELD.includes(code) ? 'in-use' : 'not-replaced')
  }
  // The way around a refused replacement does not flush, and the sound outside goes next.
  const written = await open(path, 'r+').catch(() => null)
  await written?.sync().catch(() => {})
  await written?.close()
}

async function crcOf(sound: FileBytes): Promise<number> {
  let crc = 0
  const piece = 1 << 20
  await sound.during(async () => {
    for (let at = 0; at < sound.size; at += piece) {
      crc = crc32(await sound.read(at, Math.min(at + piece, sound.size)), crc)
    }
  })
  return crc
}

const listed = (opened: OpenedNote): string[] => opened.note.manifest.audio.map(({ file }) => file)

/**
 * Whether the note file on disk holds every one of these sounds, byte for byte.
 * Only after this may the ones outside of it go.
 */
export async function holdsSound(
  opened: OpenedNote,
  sounds: ReadonlyMap<string, FileBytes>,
): Promise<boolean> {
  const inNote = listed(opened)
  for (const [file, sound] of sounds) {
    if (!inNote.includes(file)) return false
    let crc = 0
    let size = 0
    const compare: ByteSink = {
      write: (chunk) => {
        crc = crc32(chunk, crc)
        size += chunk.byteLength
        return Promise.resolve()
      },
    }
    try {
      await copySound(opened, file, compare)
    } catch {
      return false
    }
    if (size !== sound.size || crc !== (await crcOf(sound))) return false
  }
  return true
}

/** The names under which the note already holds these sounds, or null unless it holds them all. */
export async function findSounds(
  opened: OpenedNote,
  sounds: readonly FileBytes[],
): Promise<string[] | null> {
  const names: string[] = []
  for (const sound of sounds) {
    const alike = opened.archive.entries.filter(({ header }) => header.size === sound.size)
    const crc = alike.length > 0 ? await crcOf(sound) : 0
    const entry = alike.find(({ header, name }) => header.crc === crc && !names.includes(name))
    if (!entry || !listed(opened).includes(entry.name)) return null
    names.push(entry.name)
  }
  return names
}
