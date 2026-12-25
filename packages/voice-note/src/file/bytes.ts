import { VoiceNoteError } from '../model/errors'

/**
 * Bytes that can be read from any place: a file on the desktop, the bridge on
 * the phone. Sound can be hundreds of megabytes, so this package never asks for
 * more than `PIECE_BYTES` of it at a time.
 */
export interface ByteSource {
  readonly size: number
  /** Exactly the bytes from `start` up to, not including, `end`. */
  read(start: number, end: number): Promise<Uint8Array>
  /** The CRC-32 of all of it, where that can be had without bringing the bytes here. */
  checksum?(): Promise<number>
}

/**
 * Where a new file goes, in order. The caller writes to a temporary file and
 * swaps it in after `writeNote` resolves, so a failed save leaves the old note.
 */
export interface ByteSink {
  /** The chunk is only valid until the promise settles. */
  write(chunk: Uint8Array): Promise<void>
  /**
   * Writes a part of a source without bringing it here, and gives its CRC-32.
   * Null: it cannot for this source, and has written nothing.
   */
  copy?(source: ByteSource, start: number, end: number): Promise<number | null>
}

export const PIECE_BYTES = 1 << 20

export const bytesSource = (bytes: Uint8Array): ByteSource => ({
  size: bytes.byteLength,
  read: async (start, end) => bytes.subarray(start, end),
})

export async function readExactly(
  source: ByteSource,
  start: number,
  end: number,
): Promise<Uint8Array> {
  const bytes = await source.read(start, end).catch((cause: unknown) => {
    throw new VoiceNoteError('read-failed', 'the source could not be read', { cause })
  })
  if (bytes.byteLength !== end - start) {
    throw new VoiceNoteError('read-failed', 'the source gave a different number of bytes')
  }
  return bytes
}

export type TakeChunk = (chunk: Uint8Array) => Promise<void> | void

/** Hands over a range one piece at a time, waiting for each to be taken. */
export async function readPieces(
  source: ByteSource,
  start: number,
  end: number,
  take: TakeChunk,
): Promise<void> {
  for (let at = start; at < end; at += PIECE_BYTES) {
    await take(await readExactly(source, at, Math.min(at + PIECE_BYTES, end)))
  }
}

export function joinChunks(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0))
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.byteLength
  }
  return out
}
