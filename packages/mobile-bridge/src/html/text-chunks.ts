import { decodeUtf32, detectTextEncodingHeader } from './text-envelope'

/** Nominal byte size of one virtualized chunk (multiple of 4 so UTF-16/UTF-32 align cleanly). */
export const DEFAULT_TEXT_CHUNK_BYTES = 16 * 1024

/** Files up to this byte size open inline (editable + rich Markdown); larger ones open chunked. */
export const DEFAULT_INLINE_TEXT_MAX_BYTES = 256 * 1024

/** Max bytes past a nominal boundary to search for a line break so normal lines are not split. */
export const DEFAULT_LINE_SNAP_MAX_BYTES = 2048

const DBCS_ENCODINGS = new Set(['euc-kr', 'gb18030', 'shift_jis', 'big5'])
const DBCS_FAST_LOOKBACK_BYTES = 1024
const DBCS_WALK_BLOCK_BYTES = 16 * 1024
const DEFERRED_DETECT_SAMPLE_BYTES = 64 * 1024

export interface TextChunkHeader {
  readonly encoding: string
  readonly bomBytes: number
  readonly utf8: boolean
  /**
   * True when the initial probe prefix contained only 7-bit ASCII without a BOM and more bytes
   * follow; encoding stays tentative until the first chunk containing a byte >= 0x80 is read.
   */
  readonly asciiOnly?: boolean
}

export interface MobileTextChunkSource {
  readonly totalBytes: number
  readonly encoding: string
  readonly utf8: boolean
  readonly chunkBytes: number
  readonly chunkCount: number
  readChunk(chunkIndex: number): Promise<string>
}

export function detectTextChunkHeader(
  prefixBytes: Uint8Array,
  totalBytes: number,
  preferredCharset?: string,
): TextChunkHeader {
  return detectTextEncodingHeader(prefixBytes, {
    truncated: totalBytes > prefixBytes.byteLength,
    preferredCharset,
  })
}

export function chunkCountFor(
  totalBytes: number,
  bomBytes: number,
  chunkBytes: number = DEFAULT_TEXT_CHUNK_BYTES,
): number {
  const payload = Math.max(0, totalBytes - bomBytes)
  return Math.max(1, Math.ceil(payload / chunkBytes))
}

function readU16(bytes: Uint8Array, offset: number, littleEndian: boolean): number {
  const b0 = bytes[offset]!
  const b1 = bytes[offset + 1]!
  return littleEndian ? b0 | (b1 << 8) : (b0 << 8) | b1
}

function readU32(bytes: Uint8Array, offset: number, littleEndian: boolean): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 4)
  return view.getUint32(0, littleEndian)
}

function isHighSurrogate(unit: number): boolean {
  return unit >= 0xd800 && unit <= 0xdbff
}

function isLowSurrogate(unit: number): boolean {
  return unit >= 0xdc00 && unit <= 0xdfff
}

function codeUnitWidth(encoding: string): number {
  if (encoding === 'utf-16le' || encoding === 'utf-16be') return 2
  if (encoding === 'utf-32le' || encoding === 'utf-32be') return 4
  return 1
}

function firstHighByteIndex(bytes: Uint8Array): number {
  for (let i = 0; i < bytes.byteLength; i += 1) {
    if (bytes[i]! >= 0x80) return i
  }
  return -1
}

/**
 * Exact WHATWG Encoding Standard byte width for DBCS legacy encodings starting at `pos` inside
 * `bytes`. Bytes < 0x30 (including LF, CR, TAB, space, and ASCII punctuation 0x21..0x2F) can never
 * appear as a trailing byte in EUC-KR/CP949, GB18030, Shift_JIS, or Big5, making every byte < 0x30
 * a guaranteed self-synchronizing boundary.
 */
function dbcsCharWidth(bytes: Uint8Array, pos: number, encoding: string): number {
  const b0 = bytes[pos]!
  if (b0 < 0x80) return 1
  if (pos + 1 >= bytes.byteLength) return 1
  const b1 = bytes[pos + 1]!

  if (encoding === 'shift_jis') {
    if (b0 >= 0xa1 && b0 <= 0xdf) return 1
    if (
      ((b0 >= 0x81 && b0 <= 0x9f) || (b0 >= 0xe0 && b0 <= 0xfc)) &&
      ((b1 >= 0x40 && b1 <= 0x7e) || (b1 >= 0x80 && b1 <= 0xfc))
    ) {
      return 2
    }
    return 1
  }

  if (encoding === 'gb18030') {
    if (b0 >= 0x81 && b0 <= 0xfe) {
      if (b1 >= 0x30 && b1 <= 0x39 && pos + 3 < bytes.byteLength) {
        const b2 = bytes[pos + 2]!
        const b3 = bytes[pos + 3]!
        if (b2 >= 0x81 && b2 <= 0xfe && b3 >= 0x30 && b3 <= 0x39) return 4
      }
      if ((b1 >= 0x40 && b1 <= 0x7e) || (b1 >= 0x80 && b1 <= 0xfe)) return 2
    }
    return 1
  }

  if (encoding === 'euc-kr') {
    if (
      b0 >= 0x81 &&
      b0 <= 0xfe &&
      ((b1 >= 0x41 && b1 <= 0x5a) || (b1 >= 0x61 && b1 <= 0x7a) || (b1 >= 0x81 && b1 <= 0xfe))
    ) {
      return 2
    }
    return 1
  }

  if (encoding === 'big5') {
    if (b0 >= 0x81 && b0 <= 0xfe && ((b1 >= 0x40 && b1 <= 0x7e) || (b1 >= 0xa1 && b1 <= 0xfe))) {
      return 2
    }
    return 1
  }

  return 2
}

function decodeByteSpan(bytes: Uint8Array, encoding: string): string {
  if (bytes.byteLength === 0) return ''
  if (encoding === 'utf-32le') return decodeUtf32(bytes, true)
  if (encoding === 'utf-32be') return decodeUtf32(bytes, false)
  try {
    return new TextDecoder(encoding, { ignoreBOM: true }).decode(bytes)
  } catch {
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
  }
}

type RangeReader = (offset: number, length: number) => Promise<Uint8Array>

function readUnitValue(bytes: Uint8Array, offset: number, encoding: string): number {
  if (encoding === 'utf-16le') return readU16(bytes, offset, true)
  if (encoding === 'utf-16be') return readU16(bytes, offset, false)
  if (encoding === 'utf-32le') return readU32(bytes, offset, true)
  if (encoding === 'utf-32be') return readU32(bytes, offset, false)
  return bytes[offset]!
}

/**
 * Builds a random-access chunk reader backed by a byte-range fetcher.
 *
 * Guarantees:
 * - Every nominal boundary `bomBytes + k * chunkBytes` resolves via one deterministic memoized
 *   function shared by chunk `k - 1` (end) and chunk `k` (start), so adjacent chunks partition
 *   `[bomBytes, totalBytes)` with zero overlap, zero drops, and zero split characters.
 * - DBCS encodings (EUC-KR/CP949, GB18030, Shift_JIS, Big5) synchronize from a guaranteed
 *   `< 0x30` boundary or cached exact boundary — walking back as far as needed (even to `bomBytes`)
 *   so unbroken multi-kilobyte non-ASCII paragraphs at odd offsets never desynchronize.
 * - Normal lines snap to the next line break within `lineSnapMaxBytes` so chunks do not create
 *   fake mid-line breaks, while ultra-long single-line files still split cleanly every ~chunkBytes.
 * - When the initial probe prefix was pure 7-bit ASCII (`header.asciiOnly`), encoding detection
 *   is deferred until the first chunk containing bytes >= 0x80 is read.
 */
export function createTextChunkSource(options: {
  readonly header: TextChunkHeader
  readonly totalBytes: number
  readonly chunkBytes?: number
  readonly lineSnapMaxBytes?: number
  readonly preferredCharset?: string
  readonly readRange: RangeReader
  readonly onEncodingResolved?: (encoding: string) => void
}): MobileTextChunkSource {
  const chunkBytes = options.chunkBytes ?? DEFAULT_TEXT_CHUNK_BYTES
  const totalBytes = options.totalBytes
  // Snap to line breaks for real-sized chunks unless explicitly configured.
  const lineSnapMaxBytes =
    options.lineSnapMaxBytes ??
    (chunkBytes >= 1024 ? Math.min(DEFAULT_LINE_SNAP_MAX_BYTES, Math.floor(chunkBytes / 4)) : 0)

  let activeHeader: TextChunkHeader = options.header
  let encodingResolved = !options.header.asciiOnly
  const chunkCount = chunkCountFor(totalBytes, activeHeader.bomBytes, chunkBytes)

  /** Memoized final chunk boundary (character-aligned + optional line snap) per nominal offset. */
  const boundaryCache = new Map<number, number>()
  /** Memoized exact character-aligned byte offsets used as guaranteed DBCS sync anchors. */
  const syncAnchors = new Set<number>([activeHeader.bomBytes])

  const recordSyncAnchor = (pos: number) => {
    if (pos >= activeHeader.bomBytes && pos <= totalBytes) {
      syncAnchors.add(pos)
    }
  }

  const largestAnchorAtOrBefore = (target: number): number => {
    let best = activeHeader.bomBytes
    for (const pos of syncAnchors) {
      if (pos <= target && pos > best) best = pos
    }
    return best
  }

  const resolveDeferredEncoding = async (
    firstHighAbs: number,
    read: RangeReader,
  ): Promise<void> => {
    if (encodingResolved) return
    const bom = activeHeader.bomBytes
    const backStart = Math.max(bom, firstHighAbs - 1024)
    const backLen = firstHighAbs - backStart
    let sampleStart = backStart
    if (backLen > 0) {
      const lead = await read(backStart, backLen)
      // Prefer starting right after the nearest byte < 0x30 so any DBCS/UTF-8 sequence starts cleanly.
      let sync = -1
      for (let i = lead.byteLength - 1; i >= 0; i -= 1) {
        if (lead[i]! < 0x30) {
          sync = i + 1
          break
        }
      }
      if (sync >= 0) {
        sampleStart = backStart + sync
      } else if (firstHighAbs === backStart + backLen && lead[0]! < 0x80) {
        // Every byte in `lead` is < 0x80; starting at `firstHighAbs` is clean if `lead` was pure ASCII.
        sampleStart = firstHighByteIndex(lead) === -1 ? firstHighAbs : backStart
      }
    }
    const sampleLen = Math.min(DEFERRED_DETECT_SAMPLE_BYTES, totalBytes - sampleStart)
    const sample =
      sampleLen > 0 ? await options.readRange(sampleStart, sampleLen) : new Uint8Array(0)
    const detected = detectTextEncodingHeader(sample, {
      truncated: sampleStart + sample.byteLength < totalBytes,
      preferredCharset: options.preferredCharset,
    })
    activeHeader = {
      encoding: detected.encoding,
      bomBytes: activeHeader.bomBytes,
      utf8: detected.utf8,
      asciiOnly: false,
    }
    encodingResolved = true
    boundaryCache.clear()
    syncAnchors.clear()
    syncAnchors.add(activeHeader.bomBytes)
    options.onEncodingResolved?.(activeHeader.encoding)
  }

  /** Finds the exact character boundary at or immediately after `nomAbs` for DBCS encodings. */
  const alignDbcsAt = async (nomAbs: number, read: RangeReader): Promise<number> => {
    const bom = activeHeader.bomBytes
    const floorAnchor = largestAnchorAtOrBefore(nomAbs)
    let syncPos = floorAnchor

    // Walk backwards from `nomAbs` to `floorAnchor` looking for any byte < 0x30, which is
    // guaranteed never to be a trailing byte in EUC-KR/CP949, GB18030, Shift_JIS, or Big5.
    let scanEnd = nomAbs
    let step = DBCS_FAST_LOOKBACK_BYTES
    while (scanEnd > floorAnchor) {
      const scanStart = Math.max(floorAnchor, scanEnd - step)
      const block = await read(scanStart, scanEnd - scanStart)
      let found = -1
      for (let i = block.byteLength - 1; i >= 0; i -= 1) {
        if (block[i]! < 0x30) {
          found = i
          break
        }
      }
      if (found >= 0) {
        syncPos = scanStart + found + 1
        recordSyncAnchor(syncPos)
        break
      }
      scanEnd = scanStart
      step = DBCS_WALK_BLOCK_BYTES
    }

    // Walk forward from `syncPos` to `nomAbs` in blocks, caching every intermediate nominal
    // chunk boundary we pass so subsequent chunks in unbroken non-ASCII paragraphs are O(1).
    let cursor = syncPos
    let nextNomIdx = Math.floor((cursor - bom) / chunkBytes) + 1
    while (cursor < nomAbs && cursor < totalBytes) {
      const blockLen = Math.min(totalBytes - cursor, DBCS_WALK_BLOCK_BYTES + 4)
      const block = await read(cursor, blockLen)
      if (block.byteLength === 0) break
      // Stop processing inside this block 4 bytes before its end (unless it reaches EOF) so a
      // 4-byte GB18030 character is never truncated at the end of a walk block.
      const reachesEof = cursor + block.byteLength >= totalBytes
      const safeLimit = reachesEof ? block.byteLength : Math.max(1, block.byteLength - 4)
      let rel = 0
      while (rel < safeLimit && cursor + rel < nomAbs) {
        const w = dbcsCharWidth(block, rel, activeHeader.encoding)
        rel += w
        const absAfter = cursor + rel
        while (
          bom + nextNomIdx * chunkBytes <= absAfter &&
          bom + nextNomIdx * chunkBytes < nomAbs
        ) {
          recordSyncAnchor(absAfter)
          nextNomIdx += 1
        }
      }
      cursor += rel
    }
    const aligned = Math.min(totalBytes, cursor)
    recordSyncAnchor(aligned)
    return aligned
  }

  /** Aligns `nomAbs` to a character boundary, keeps CRLF intact, and snaps to nearby line breaks. */
  const resolveBoundary = async (nomAbs: number, read: RangeReader): Promise<number> => {
    const bom = activeHeader.bomBytes
    if (nomAbs <= bom) return bom
    if (nomAbs >= totalBytes) return totalBytes
    const cached = boundaryCache.get(nomAbs)
    if (cached !== undefined) return cached

    const enc = activeHeader.encoding
    let pos = nomAbs

    if (enc === 'utf-8') {
      const probe = await read(nomAbs, Math.min(4, totalBytes - nomAbs))
      let skipped = 0
      while (skipped < probe.byteLength && skipped < 3 && (probe[skipped]! & 0xc0) === 0x80) {
        skipped += 1
      }
      pos = nomAbs + skipped
    } else if (enc === 'utf-16le' || enc === 'utf-16be') {
      const le = enc === 'utf-16le'
      pos = Math.min(totalBytes, nomAbs + ((nomAbs - bom) % 2))
      if (pos >= bom + 2 && pos + 2 <= totalBytes) {
        const pair = await read(pos - 2, 4)
        if (
          pair.byteLength >= 4 &&
          isHighSurrogate(readU16(pair, 0, le)) &&
          isLowSurrogate(readU16(pair, 2, le))
        ) {
          pos += 2
        }
      }
    } else if (enc === 'utf-32le' || enc === 'utf-32be') {
      const rem = (nomAbs - bom) % 4
      pos = Math.min(totalBytes, rem === 0 ? nomAbs : nomAbs + (4 - rem))
    } else if (DBCS_ENCODINGS.has(enc)) {
      pos = await alignDbcsAt(nomAbs, read)
    }

    const uWidth = codeUnitWidth(enc)
    let alreadyAfterNewline = false

    // Keep a split CRLF pair together in the preceding chunk, and note if we are already right
    // after a line break (in which case we should not snap forward past another full line).
    if (pos >= bom + uWidth && pos <= totalBytes) {
      const checkStart = pos - uWidth
      const checkLen = Math.min(uWidth * 2, totalBytes - checkStart)
      const around = await read(checkStart, checkLen)
      if (around.byteLength >= uWidth) {
        const prevUnit = readUnitValue(around, 0, enc)
        if (prevUnit === 0x0a) {
          alreadyAfterNewline = true
        } else if (prevUnit === 0x0d) {
          if (around.byteLength >= uWidth * 2 && readUnitValue(around, uWidth, enc) === 0x0a) {
            pos += uWidth
          }
          alreadyAfterNewline = true
        }
      }
    }

    // Snap to the next line ending within `lineSnapMaxBytes` so normal lines never break mid-line
    // across adjacent chunks, while ultra-long single lines still split cleanly every ~chunkBytes.
    if (lineSnapMaxBytes > 0 && !alreadyAfterNewline && pos < totalBytes) {
      const scanLen = Math.min(lineSnapMaxBytes + uWidth, totalBytes - pos)
      const ahead = await read(pos, scanLen)
      const limit = Math.min(lineSnapMaxBytes, ahead.byteLength - (ahead.byteLength % uWidth))
      for (let rel = 0; rel + uWidth <= limit; rel += uWidth) {
        const unit = readUnitValue(ahead, rel, enc)
        if (unit === 0x0a) {
          pos += rel + uWidth
          break
        }
        if (unit === 0x0d) {
          const nextIsLf =
            rel + uWidth * 2 <= ahead.byteLength && readUnitValue(ahead, rel + uWidth, enc) === 0x0a
          pos += rel + (nextIsLf ? uWidth * 2 : uWidth)
          break
        }
      }
    }

    const finalPos = Math.min(totalBytes, pos)
    boundaryCache.set(nomAbs, finalPos)
    recordSyncAnchor(finalPos)
    return finalPos
  }

  return {
    totalBytes,
    get encoding() {
      return activeHeader.encoding
    },
    get utf8() {
      return activeHeader.utf8
    },
    chunkBytes,
    chunkCount,
    async readChunk(chunkIndex: number): Promise<string> {
      if (chunkIndex < 0 || chunkIndex >= chunkCount) return ''
      const bom = activeHeader.bomBytes
      const nomStart = Math.min(totalBytes, bom + chunkIndex * chunkBytes)
      const nomEnd = Math.min(totalBytes, nomStart + chunkBytes)
      if (nomStart >= totalBytes) return ''

      // Prefetch one window around `[nomStart, nomEnd)` so the 99.9% case completes in a single
      // IPC call, while still falling back to `options.readRange` whenever DBCS walkback or
      // deferred encoding detection needs bytes outside the window.
      const prePad =
        nomStart <= bom
          ? 0
          : DBCS_ENCODINGS.has(activeHeader.encoding)
            ? DBCS_FAST_LOOKBACK_BYTES
            : 8
      const postPad = lineSnapMaxBytes + 16
      const winStart = Math.max(bom, nomStart - prePad)
      const winEnd = Math.min(totalBytes, nomEnd + postPad)
      const winBuf =
        winEnd > winStart ? await options.readRange(winStart, winEnd - winStart) : new Uint8Array(0)

      const readBuffered: RangeReader = async (offset, length) => {
        if (length <= 0) return new Uint8Array(0)
        if (offset >= winStart && offset + length <= winStart + winBuf.byteLength) {
          const rel = offset - winStart
          return winBuf.subarray(rel, rel + length)
        }
        return options.readRange(offset, length)
      }

      if (!encodingResolved) {
        const highIdx = firstHighByteIndex(winBuf)
        if (highIdx >= 0) {
          await resolveDeferredEncoding(winStart + highIdx, readBuffered)
        }
      }

      let start = await resolveBoundary(nomStart, readBuffered)
      let end = await resolveBoundary(nomEnd, readBuffered)
      if (end <= start) return ''

      let span = await readBuffered(start, end - start)
      if (!encodingResolved) {
        const highIdx = firstHighByteIndex(span)
        if (highIdx >= 0) {
          await resolveDeferredEncoding(start + highIdx, readBuffered)
          start = await resolveBoundary(nomStart, readBuffered)
          end = await resolveBoundary(nomEnd, readBuffered)
          if (end <= start) return ''
          span = await readBuffered(start, end - start)
        }
      }

      const text = decodeByteSpan(span, activeHeader.encoding)
      return text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text
    },
  }
}
