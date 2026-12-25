import { describe, expect, it } from 'vitest'
import { createTextChunkSource, detectTextChunkHeader, detectTextEncodingHeader } from '../src/html'

function readAllChunks(
  fullBytes: Uint8Array,
  chunkBytes: number,
  probeBytes = Math.min(fullBytes.byteLength, 64 * 1024),
) {
  const probe = fullBytes.subarray(0, probeBytes)
  const header = detectTextChunkHeader(probe, fullBytes.byteLength)
  const source = createTextChunkSource({
    header,
    totalBytes: fullBytes.byteLength,
    chunkBytes,
    readRange: async (offset, length) =>
      fullBytes.subarray(offset, Math.min(fullBytes.byteLength, offset + length)),
  })
  return { header, source }
}

async function joinChunks(
  fullBytes: Uint8Array,
  chunkBytes: number,
  probeBytes?: number,
): Promise<{ encoding: string; chunkCount: number; chunks: string[]; joined: string }> {
  const { source } = readAllChunks(fullBytes, chunkBytes, probeBytes)
  const chunks: string[] = []
  for (let i = 0; i < source.chunkCount; i += 1) {
    chunks.push(await source.readChunk(i))
  }
  return {
    encoding: source.encoding,
    chunkCount: source.chunkCount,
    chunks,
    joined: chunks.join(''),
  }
}

describe('byte-range chunked text reader', () => {
  it('reassembles UTF-8 Korean, 4-byte emoji, and split CRLF across narrow chunk boundaries without loss', async () => {
    const text =
      '# 제목 테스트 🎉\r\n첫째 줄입니다 🚀\r\n둘째 줄 한글과 ASCII mixed 12345 😀\r\n셋째 줄 끝!\r\n'
    const bytes = new TextEncoder().encode(text)
    const expected = text.replace(/\r\n/g, '\n')

    for (const chunkBytes of [16, 17, 19, 23, 32]) {
      const result = await joinChunks(bytes, chunkBytes)
      expect(result.encoding).toBe('utf-8')
      expect(result.chunkCount).toBeGreaterThan(2)
      expect(result.joined).toBe(expected)
      expect(result.joined.includes('\uFFFD')).toBe(false)
    }
  })

  it('does not misclassify valid UTF-8 when the probe prefix truncates mid-character', () => {
    const text = '한글 문서입니다. '.repeat(20)
    const bytes = new TextEncoder().encode(text)
    // Cut right inside a 3-byte Korean UTF-8 character (not on a code-point boundary).
    const cut = 17
    const header = detectTextEncodingHeader(bytes.subarray(0, cut), { truncated: true })
    expect(header.encoding).toBe('utf-8')
    expect(header.utf8).toBe(true)
  })

  it('reassembles EUC-KR Korean prose across arbitrary odd and even chunk boundaries', async () => {
    // EUC-KR bytes for a Korean sentence repeated so chunks split mid-character
    const sentence = [
      0xbe, 0xc8, 0xb3, 0xe7, 0xc7, 0xcf, 0xbc, 0xbc, 0xbf, 0xe4, 0x2e, 0x20, 0xc7, 0xd1, 0xb1,
      0xb9, 0xbe, 0xee, 0x20, 0xb9, 0xae, 0xbc, 0xad, 0xc0, 0xd4, 0xb4, 0xcf, 0xb4, 0xd9, 0x2e,
      0x0d, 0x0a,
    ]
    const bytes = new Uint8Array([...sentence, ...sentence, ...sentence, ...sentence])
    const expected = '안녕하세요. 한국어 문서입니다.\n'.repeat(4)

    for (const chunkBytes of [15, 16, 19, 25]) {
      const result = await joinChunks(bytes, chunkBytes)
      expect(result.encoding).toBe('euc-kr')
      expect(result.joined).toBe(expected)
      expect(result.joined.includes('\uFFFD')).toBe(false)
    }
  })

  it('reassembles UTF-16LE and UTF-16BE with BOM and surrogate-pair emoji across chunk boundaries', async () => {
    const text = 'UTF-16 한글 테스트 🎉🚀\r\nSecond line 😀\r\nThird line 끝!\r\n'
    const expected = text.replace(/\r\n/g, '\n')
    const leBody = Buffer.from(text, 'utf16le')
    const leWithBom = new Uint8Array([0xff, 0xfe, ...leBody])

    const beBody = Buffer.alloc(leBody.length)
    for (let i = 0; i < leBody.length; i += 2) {
      beBody[i] = leBody[i + 1]!
      beBody[i + 1] = leBody[i]!
    }
    const beWithBom = new Uint8Array([0xfe, 0xff, ...beBody])

    for (const chunkBytes of [15, 16, 18, 21]) {
      const le = await joinChunks(leWithBom, chunkBytes)
      expect(le.encoding).toBe('utf-16le')
      expect(le.joined).toBe(expected)

      const be = await joinChunks(beWithBom, chunkBytes)
      expect(be.encoding).toBe('utf-16be')
      expect(be.joined).toBe(expected)
    }
  })

  it('reassembles UTF-32LE and UTF-32BE with BOM across non-multiple-of-4 chunk boundaries', async () => {
    const cps = Array.from('한글A🎉\r\n끝!\n', (ch) => ch.codePointAt(0)!)
    const le = new Uint8Array(4 + cps.length * 4)
    le.set([0xff, 0xfe, 0x00, 0x00], 0)
    const leView = new DataView(le.buffer)
    cps.forEach((cp, i) => leView.setUint32(4 + i * 4, cp, true))

    const be = new Uint8Array(4 + cps.length * 4)
    be.set([0x00, 0x00, 0xfe, 0xff], 0)
    const beView = new DataView(be.buffer)
    cps.forEach((cp, i) => beView.setUint32(4 + i * 4, cp, false))

    const expected = '한글A🎉\n끝!\n'
    for (const chunkBytes of [10, 13, 16]) {
      const resLe = await joinChunks(le, chunkBytes)
      expect(resLe.encoding).toBe('utf-32le')
      expect(resLe.joined).toBe(expected)

      const resBe = await joinChunks(be, chunkBytes)
      expect(resBe.encoding).toBe('utf-32be')
      expect(resBe.joined).toBe(expected)
    }
  })

  it('splits a long single-line file into bounded chunks without merging into one node', async () => {
    const longLine = 'A'.repeat(100_000)
    const bytes = new TextEncoder().encode(longLine)
    const result = await joinChunks(bytes, 16 * 1024)
    expect(result.chunkCount).toBe(Math.ceil(100_000 / (16 * 1024)))
    expect(result.chunks.every((c) => c.length <= 16 * 1024)).toBe(true)
    expect(result.joined).toBe(longLine)
  })

  it('keeps exact DBCS alignment across unbroken >256-byte non-ASCII runs at odd offsets (EUC-KR and GB18030)', async () => {
    // 1 ASCII byte followed by >2 KiB of continuous 2-byte EUC-KR Hangul with NO spaces/newlines.
    const koPair = [
      0xb0, 0xa1, 0xb3, 0xaa, 0xb4, 0xd9, 0xb6, 0xf3, 0xb8, 0xb6, 0xb9, 0xd9, 0xbb, 0xe7,
    ]
    const koBytes = new Uint8Array(1 + koPair.length * 400)
    koBytes[0] = 0x61 // 'a' shifts every Hangul character onto an odd byte offset
    for (let i = 0; i < 400; i += 1) koBytes.set(koPair, 1 + i * koPair.length)
    const koExpected = new TextDecoder('euc-kr').decode(koBytes)

    // Test both sequential reads and jumping straight to a later chunk without reading chunk 0 first.
    for (const chunkBytes of [512, 1024, 16 * 1024]) {
      const seq = await joinChunks(koBytes, chunkBytes)
      expect(seq.encoding).toBe('euc-kr')
      expect(seq.joined).toBe(koExpected)
      expect(seq.joined.includes('\uFFFD')).toBe(false)

      const { source } = readAllChunks(koBytes, chunkBytes)
      const reversed: string[] = new Array(source.chunkCount)
      for (let i = source.chunkCount - 1; i >= 0; i -= 1) {
        reversed[i] = await source.readChunk(i)
      }
      expect(reversed.join('')).toBe(koExpected)
    }

    // 1 ASCII byte followed by >18 KiB of continuous 2-byte GB18030 Chinese with NO spaces/newlines.
    const zhUnit = [
      0xd5, 0xe2, 0xca, 0xc7, 0xd2, 0xbb, 0xb8, 0xf6, 0xd6, 0xd0, 0xce, 0xc4, 0xce, 0xc4, 0xb5,
      0xb5, 0xb5, 0xc4, 0xb2, 0xe2, 0xca, 0xd4,
    ]
    const zhBytes = new Uint8Array(1 + zhUnit.length * 900)
    zhBytes[0] = 0x61
    for (let i = 0; i < 900; i += 1) zhBytes.set(zhUnit, 1 + i * zhUnit.length)
    const zhExpected = new TextDecoder('gb18030').decode(zhBytes)

    const zhSeq = await joinChunks(zhBytes, 16 * 1024)
    expect(zhSeq.encoding).toBe('gb18030')
    expect(zhSeq.joined).toBe(zhExpected)
    expect(zhSeq.joined.includes('\uFFFD')).toBe(false)

    // Jump straight to chunk 1 first, then chunk 0.
    const { source: zhJump } = readAllChunks(zhBytes, 16 * 1024)
    const c1 = await zhJump.readChunk(1)
    const c0 = await zhJump.readChunk(0)
    expect(c0 + c1).toBe(zhExpected)
  })

  it('snaps normal line boundaries to line endings so chunks do not break lines mid-sentence', async () => {
    const lines = Array.from(
      { length: 600 },
      (_, i) => `Line ${String(i).padStart(4, '0')}: hello world!\n`,
    )
    const full = lines.join('')
    const bytes = new TextEncoder().encode(full)
    const result = await joinChunks(bytes, 2048)
    expect(result.chunkCount).toBeGreaterThan(4)
    expect(result.joined).toBe(full)
    // Every non-empty chunk ends cleanly on a line break instead of cutting a line in half.
    for (const chunk of result.chunks) {
      if (chunk.length > 0) expect(chunk.endsWith('\n')).toBe(true)
    }
  })

  it('defers encoding detection past a >64 KiB pure-ASCII prefix and decodes trailing EUC-KR cleanly', async () => {
    const asciiPrefix = new Uint8Array(70 * 1024)
    for (let i = 0; i < asciiPrefix.length; i += 1) {
      asciiPrefix[i] = i % 64 === 63 ? 0x0a : 0x61
    }
    const euckrSentence = new Uint8Array([
      0xbe, 0xc8, 0xb3, 0xe7, 0xc7, 0xcf, 0xbc, 0xbc, 0xbf, 0xe4, 0x2e, 0x20, 0xc7, 0xd1, 0xb1,
      0xb9, 0xbe, 0xee, 0x20, 0xb9, 0xae, 0xbc, 0xad, 0xc0, 0xd4, 0xb4, 0xcf, 0xb4, 0xd9, 0x2e,
      0x0a,
    ])
    const combined = new Uint8Array(asciiPrefix.length + euckrSentence.length * 4)
    combined.set(asciiPrefix, 0)
    for (let i = 0; i < 4; i += 1) {
      combined.set(euckrSentence, asciiPrefix.length + i * euckrSentence.length)
    }
    const expected =
      new TextDecoder('ascii').decode(asciiPrefix) + '안녕하세요. 한국어 문서입니다.\n'.repeat(4)

    // Probe only sees the first 64 KiB (pure ASCII), so header is tentative until high bytes appear.
    const header = detectTextChunkHeader(combined.subarray(0, 64 * 1024), combined.byteLength)
    expect(header.asciiOnly).toBe(true)

    const source = createTextChunkSource({
      header,
      totalBytes: combined.byteLength,
      chunkBytes: 16 * 1024,
      readRange: async (o, l) => combined.subarray(o, Math.min(combined.byteLength, o + l)),
    })

    const out: string[] = []
    for (let i = 0; i < source.chunkCount; i += 1) {
      out.push(await source.readChunk(i))
    }
    expect(source.encoding).toBe('euc-kr')
    expect(source.utf8).toBe(false)
    expect(out.join('')).toBe(expected)
    expect(out.join('').includes('\uFFFD')).toBe(false)

    // Jumping directly from chunk 0 to the last chunk also resolves EUC-KR cleanly.
    const jumpSource = createTextChunkSource({
      header,
      totalBytes: combined.byteLength,
      chunkBytes: 16 * 1024,
      readRange: async (o, l) => combined.subarray(o, Math.min(combined.byteLength, o + l)),
    })
    const tail = await jumpSource.readChunk(jumpSource.chunkCount - 1)
    expect(jumpSource.encoding).toBe('euc-kr')
    expect(tail).toContain('안녕하세요. 한국어 문서입니다.')
    expect(tail.includes('\uFFFD')).toBe(false)
  })
})
