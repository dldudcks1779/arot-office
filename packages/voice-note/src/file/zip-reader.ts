import type { JSZipStreamHelper } from 'jszip'
import {
  assertDeclaredSizesWithinLimits,
  decompressionStream,
  DEFAULT_ZIP_LIMITS,
} from '@genoffice/zip-gate'

import { VoiceNoteError } from '../model/errors'
import {
  joinChunks,
  PIECE_BYTES,
  readExactly,
  readPieces,
  type ByteSource,
  type TakeChunk,
} from './bytes'
import { crc32 } from './crc32'
import {
  CENTRAL_BYTES,
  CENTRAL_SIG,
  centralHeader,
  DEFLATED,
  END_BYTES,
  END_SIG,
  endRecord,
  FLAG_ENCRYPTED,
  LOCAL_BYTES,
  LOCAL_SIG,
  localHeader,
  STORED,
  viewOf,
  type EntryHeader,
} from './zip-format'

export interface ZipEntry {
  name: string
  header: EntryHeader
  /** The entry's whole record in the ZIP's directory, for carrying it over unchanged. */
  central: Uint8Array
  /** First byte of the data, or null when it cannot be read: locked, or outside the file. */
  dataStart: number | null
}

export interface ZipArchive {
  source: ByteSource
  entries: readonly ZipEntry[]
}

const notZip = () => new VoiceNoteError('not-a-note', 'the file is not a readable ZIP')

/** zip-gate's caps. Its own message names the part, which can be a person's file name. */
export function assertWithinLimits(parts: readonly { name: string; usize: number }[]): void {
  try {
    assertDeclaredSizesWithinLimits(parts, DEFAULT_ZIP_LIMITS)
  } catch {
    throw new VoiceNoteError('too-large', 'the note is over the ZIP size limits')
  }
}

/**
 * Reads the directory of a ZIP without reading what is in it.
 *
 * Entries are judged one by one: a broken one only loses itself. Opening stops
 * only when there is no directory or its claims are over the limits.
 */
export async function openZip(source: ByteSource): Promise<ZipArchive> {
  const tailStart = Math.max(0, source.size - END_BYTES - 0xffff)
  const tail = await readExactly(source, tailStart, source.size)
  const end = findEnd(tail, tailStart)
  if (end === null) throw notZip()
  if (end.count > DEFAULT_ZIP_LIMITS.maxParts || end.size > PIECE_BYTES * 16) {
    throw new VoiceNoteError('too-large', 'the note has too many parts')
  }

  const directory = await readExactly(source, end.offset, end.offset + end.size)
  const view = viewOf(directory)
  const entries: ZipEntry[] = []
  const decoder = new TextDecoder()
  for (let at = 0, i = 0; i < end.count; i++) {
    if (at + CENTRAL_BYTES > directory.length || view.getUint32(at, true) !== CENTRAL_SIG) {
      throw notZip()
    }
    const nameEnd = at + CENTRAL_BYTES + view.getUint16(at + 28, true)
    const next = nameEnd + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    if (next > directory.length) throw notZip()
    const name = directory.slice(at + CENTRAL_BYTES, nameEnd)
    const header: EntryHeader = {
      name,
      flags: view.getUint16(at + 8, true),
      method: view.getUint16(at + 10, true),
      modified: view.getUint32(at + 12, true),
      crc: view.getUint32(at + 16, true),
      packedSize: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
    }
    const dataStart = await findData(source, header, view.getUint32(at + 42, true))
    const central = directory.slice(at, next)
    entries.push({ name: decoder.decode(name), header, central, dataStart })
    at = next
  }
  assertWithinLimits(entries.map(({ name, header }) => ({ name, usize: header.size })))
  return { source, entries }
}

/** The end record, told apart from a comment that happens to hold its signature. */
function findEnd(
  tail: Uint8Array,
  tailStart: number,
): { count: number; size: number; offset: number } | null {
  const view = viewOf(tail)
  for (let at = tail.length - END_BYTES; at >= 0; at--) {
    if (view.getUint32(at, true) !== END_SIG) continue
    if (at + END_BYTES + view.getUint16(at + 20, true) !== tail.length) continue
    const count = view.getUint16(at + 10, true)
    const size = view.getUint32(at + 12, true)
    const offset = view.getUint32(at + 16, true)
    if (offset + size <= tailStart + at && size >= count * CENTRAL_BYTES) {
      return { count, size, offset }
    }
  }
  return null
}

async function findData(
  source: ByteSource,
  header: EntryHeader,
  localOffset: number,
): Promise<number | null> {
  if (header.flags & FLAG_ENCRYPTED || localOffset + LOCAL_BYTES > source.size) return null
  const local = viewOf(await readExactly(source, localOffset, localOffset + LOCAL_BYTES))
  // The local lengths may differ from the directory's. A local header that is
  // broken says nothing, and this package's own files have no extra field.
  const extra =
    local.getUint32(0, true) === LOCAL_SIG
      ? local.getUint16(26, true) + local.getUint16(28, true)
      : header.name.length
  const start = localOffset + LOCAL_BYTES + extra
  return start + header.packedSize <= source.size ? start : null
}

const broken = () => new VoiceNoteError('damaged', 'a part of the note is damaged')

/**
 * Hands over an entry's real bytes one chunk at a time, unpacking if needed.
 * Stops as soon as the entry gives more than it claims, and fails at the end if
 * the bytes are not the ones that were stored.
 */
export async function unpack(
  { source }: ZipArchive,
  { header, dataStart }: ZipEntry,
  take: TakeChunk,
): Promise<void> {
  if (dataStart === null) throw broken()
  let size = 0
  let crc = 0
  const check: TakeChunk = async (chunk) => {
    size += chunk.byteLength
    if (size > header.size) throw broken()
    crc = crc32(crc, chunk)
    await take(chunk)
  }
  const dataEnd = dataStart + header.packedSize
  if (header.method === STORED) await readPieces(source, dataStart, dataEnd, check)
  else if (header.method === DEFLATED) await inflate(source, dataStart, dataEnd, header, check)
  else throw broken()
  if (size !== header.size || crc !== header.crc) throw broken()
}

/** Safari before 16.4 has no stream, and older Android web views lack the raw format. */
function platformInflater(): TransformStream<Uint8Array, Uint8Array> | null {
  try {
    return decompressionStream('deflate-raw')
  } catch {
    return null
  }
}

async function inflate(
  source: ByteSource,
  start: number,
  end: number,
  header: EntryHeader,
  take: TakeChunk,
): Promise<void> {
  const inflater = platformInflater()
  if (inflater === null) {
    return inflateWithJsZip(await readExactly(source, start, end), header, take)
  }
  let at = start
  const packed = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (at >= end) return controller.close()
      const next = Math.min(at + PIECE_BYTES, end)
      const piece = await readExactly(source, at, next)
      at = next
      controller.enqueue(piece)
    },
  })
  const reader = packed.pipeThrough(inflater).getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      await take(value)
    }
  } catch (error) {
    reader.cancel().catch(() => undefined)
    throw error instanceof VoiceNoteError ? error : broken()
  }
}

interface StreamedEntry {
  internalStream(type: 'uint8array'): JSZipStreamHelper<Uint8Array>
}

/** JSZip only unpacks whole archives, so the entry is handed to it as one. */
async function inflateWithJsZip(
  packed: Uint8Array,
  header: EntryHeader,
  take: TakeChunk,
): Promise<void> {
  const { default: JSZip } = await import('jszip')
  const entry = { ...header, flags: 0, name: new Uint8Array([0x61]) }
  const local = localHeader(entry)
  const central = centralHeader(entry, 0)
  const end = endRecord(1, central.length, local.length + packed.length)
  const archive = await JSZip.loadAsync(joinChunks([local, packed, central, end]))
  // Public in JSZip's documentation, missing from its types.
  const stream = (archive.file('a') as unknown as StreamedEntry).internalStream('uint8array')
  await new Promise<void>((resolve, reject) => {
    const fail = (error: unknown) => {
      stream.pause()
      reject(error instanceof VoiceNoteError ? error : broken())
    }
    stream.on('data', (chunk) => {
      stream.pause()
      Promise.resolve(take(chunk)).then(() => stream.resume(), fail)
    })
    stream.on('error', fail)
    stream.on('end', () => resolve())
    stream.resume()
  })
}
