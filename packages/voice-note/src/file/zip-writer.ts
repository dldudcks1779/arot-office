import { streamBytes } from '@genoffice/zip-gate'

import { VoiceNoteError } from '../model/errors'
import { joinChunks, readPieces, type ByteSink, type ByteSource, type TakeChunk } from './bytes'
import { crc32 } from './crc32'
import {
  centralHeader,
  DEFLATED,
  dosTime,
  endRecord,
  FLAG_SIZES_AFTER,
  FLAG_UTF8,
  localHeader,
  STORED,
  viewOf,
  type EntryHeader,
} from './zip-format'
import { assertWithinLimits, unpack, type ZipArchive, type ZipEntry } from './zip-reader'

export interface Part {
  header: EntryHeader
  /**
   * For bytes whose checksum is not known yet. They are read twice, because some
   * readers refuse a stored entry whose checksum only follows the data.
   */
  checksum?(): Promise<number>
  /** The directory record to keep, for an entry carried over as it is. */
  central?: Uint8Array
  /** What `send` gives, when it is a part of a source as it is. */
  range?: { source: ByteSource; start: number; end: number }
  send(take: TakeChunk): Promise<void>
}

const newHeader = (name: string, size: number, crc: number): EntryHeader => ({
  name: new TextEncoder().encode(name),
  flags: FLAG_UTF8,
  method: STORED,
  modified: dosTime(new Date()),
  crc,
  packedSize: size,
  size,
})

export const jsonPart = (name: string, value: unknown): Promise<Part> =>
  packedPart(name, new TextEncoder().encode(JSON.stringify(value)))

export async function packedPart(name: string, bytes: Uint8Array): Promise<Part> {
  const header = newHeader(name, bytes.length, crc32(0, bytes))
  const packed = await deflate(bytes)
  if (packed === null) return { header, send: async (take) => take(bytes) }
  return {
    header: { ...header, method: DEFLATED, packedSize: packed.length },
    send: async (take) => take(packed),
  }
}

/** Null where the platform cannot compress; the bytes are stored as they are there. */
async function deflate(bytes: Uint8Array): Promise<Uint8Array | null> {
  let deflater: TransformStream<Uint8Array, Uint8Array>
  try {
    deflater = new CompressionStream('deflate-raw') as unknown as typeof deflater
  } catch {
    return null
  }
  const chunks: Uint8Array[] = []
  const reader = streamBytes(bytes).pipeThrough(deflater).getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return joinChunks(chunks)
    chunks.push(value)
  }
}

/** Sound that is not in a note yet. */
export function soundPart(name: string, source: ByteSource): Part {
  return {
    header: newHeader(name, source.size, 0),
    checksum: async () => {
      if (source.checksum) return source.checksum()
      let crc = 0
      await readPieces(source, 0, source.size, (piece) => void (crc = crc32(crc, piece)))
      return crc
    },
    range: { source, start: 0, end: source.size },
    send: (take) => readPieces(source, 0, source.size, take),
  }
}

/** An entry of the old file with its bytes untouched, compressed or not. */
export function carriedPart(archive: ZipArchive, entry: ZipEntry): Part | null {
  const { dataStart: start, header } = entry
  if (start === null) return null
  const { source } = archive
  const end = start + header.packedSize
  return {
    header: { ...header, flags: header.flags & ~FLAG_SIZES_AFTER },
    central: entry.central,
    range: { source, start, end },
    send: (take) => readPieces(source, start, end, take),
  }
}

/** Sound that another program compressed inside the note, stored as it should be. */
export function unpackedPart(archive: ZipArchive, entry: ZipEntry): Part {
  const { header } = entry
  return {
    header: {
      ...header,
      flags: header.flags & ~FLAG_SIZES_AFTER,
      method: STORED,
      packedSize: header.size,
    },
    send: (take) => unpack(archive, entry, take),
  }
}

/** Writes the ZIP. A result that would be too large to open again is refused before the first byte. */
export async function writeZip(parts: readonly Part[], sink: ByteSink): Promise<void> {
  assertWithinLimits(parts.map(({ header }) => ({ name: '', usize: header.size })))
  let offset = 0
  const write = async (chunk: Uint8Array) => {
    await sink.write(chunk)
    offset += chunk.byteLength
  }
  const directory: Uint8Array[] = []
  for (const part of parts) {
    const expected = await part.checksum?.()
    const header = expected === undefined ? part.header : { ...part.header, crc: expected }
    directory.push(
      part.central ? movedRecord(part.central, header, offset) : centralHeader(header, offset),
    )
    await write(localHeader(header))
    const { range } = part
    const copied = (range && (await sink.copy?.(range.source, range.start, range.end))) ?? null
    if (range && copied !== null) {
      offset += range.end - range.start
      if (expected !== undefined && copied !== expected) throw changed()
      continue
    }
    if (expected === undefined) {
      await part.send(write)
      continue
    }
    let sent = 0
    await part.send(async (chunk) => {
      sent = crc32(sent, chunk)
      await write(chunk)
    })
    if (sent !== expected) throw changed()
  }
  const start = offset
  const central = joinChunks(directory)
  await write(central)
  await write(endRecord(parts.length, central.length, start))
}

const changed = () =>
  new VoiceNoteError('read-failed', 'the sound changed while it was being saved')

function movedRecord(central: Uint8Array, header: EntryHeader, offset: number): Uint8Array {
  const out = central.slice()
  viewOf(out).setUint16(8, header.flags, true)
  viewOf(out).setUint32(42, offset, true)
  return out
}
