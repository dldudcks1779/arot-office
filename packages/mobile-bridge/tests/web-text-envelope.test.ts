import { describe, expect, it } from 'vitest'
import { createMobileClient, type MobileDocSession, type MobileTransport } from '../src/transport'
import {
  IDENTITY_TEXT_ENVELOPE,
  parseTextEnvelope,
  serializeTextEnvelope,
  type TextEnvelope,
} from '../src/html'
import { createMobileMarkdownApi } from '../src/markdown'

const BOM_BYTES = [0xef, 0xbb, 0xbf]

function encode(text: string, opts: { bom?: boolean } = {}): Uint8Array {
  const body = Array.from(new TextEncoder().encode(text))
  return new Uint8Array(opts.bom ? [...BOM_BYTES, ...body] : body)
}

function b64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64')
}

function fromB64(value: unknown): Uint8Array {
  return new Uint8Array(Buffer.from(String(value), 'base64'))
}

/** Every combination of BOM / no BOM, LF / CRLF, trailing newline / none. */
const COMBOS = [false, true].flatMap((bom) =>
  (['\n', '\r\n'] as const).flatMap((eol) =>
    [false, true].map((trailing) => ({ bom, eol, trailing })),
  ),
)

function sample(combo: { eol: '\n' | '\r\n'; trailing: boolean }): string {
  const lines = ['# 제목', '', '- 하나', '- 둘', '끝 줄']
  return lines.join(combo.eol) + (combo.trailing ? combo.eol : '')
}

function comboName(combo: { bom: boolean; eol: string; trailing: boolean }): string {
  return `${combo.bom ? 'BOM' : 'no BOM'}, ${combo.eol === '\n' ? 'LF' : 'CRLF'}, ${
    combo.trailing ? 'trailing newline' : 'no trailing newline'
  }`
}

function makeSession(overrides: Partial<MobileDocSession> = {}): MobileDocSession {
  return {
    sessionId: 'md-sess-1',
    docKey: 'abcd1234abcd1234',
    name: 'note.md',
    ext: 'md',
    format: 'md',
    writable: true,
    ephemeral: false,
    uriHint: 'content://notes/note.md',
    ...overrides,
  }
}

interface Call {
  command: string
  args?: Record<string, unknown>
}

function fakeClient(fileBytes: Uint8Array, savedAs?: Partial<MobileDocSession>) {
  const calls: Call[] = []
  const transport: MobileTransport = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args })
      switch (command) {
        case 'mobile_read_file_bytes':
          return { bytesBase64: b64(fileBytes) } as T
        case 'mobile_save_as_file_bytes':
          return makeSession({
            sessionId: 'md-sess-saved',
            docKey: '9999888877776666',
            name: 'saved.md',
            ...savedAs,
          }) as T
        case 'mobile_save_file_bytes':
        case 'mobile_recovery_discard':
        case 'mobile_recovery_write':
        case 'mobile_share_file':
          return { ok: true } as T
        default:
          throw new Error(`unexpected ${command}`)
      }
    },
    async listen() {
      return () => {}
    },
  }
  return { client: createMobileClient(transport), calls }
}

function lastBytes(calls: Call[], command: string): Uint8Array {
  const call = calls.filter((c) => c.command === command).at(-1)
  expect(call, `${command} was called`).toBeDefined()
  return fromB64(call?.args?.bytesBase64)
}

describe('parseTextEnvelope / serializeTextEnvelope', () => {
  for (const combo of COMBOS) {
    it(`round-trips ${comboName(combo)} byte for byte`, () => {
      const bytes = encode(sample(combo), { bom: combo.bom })
      const parsed = parseTextEnvelope(bytes)
      expect(parsed.utf8).toBe(true)
      expect(parsed.envelope).toEqual({ bom: combo.bom, eol: combo.eol })
      // the body editors see: no BOM, LF only, the trailing newline kept in the body
      expect(parsed.body.startsWith('﻿')).toBe(false)
      expect(parsed.body.includes('\r')).toBe(false)
      expect(parsed.body.endsWith('\n')).toBe(combo.trailing)
      expect(Array.from(serializeTextEnvelope(parsed.body, parsed.envelope))).toEqual(
        Array.from(bytes),
      )
    })
  }

  it('picks CRLF only when CRLF line ends outnumber lone LF ones', () => {
    expect(parseTextEnvelope(encode('a\r\nb\r\nc\nd')).envelope.eol).toBe('\r\n')
    expect(parseTextEnvelope(encode('a\r\nb\nc\nd')).envelope.eol).toBe('\n')
    expect(parseTextEnvelope(encode('a\r\nb\nc')).envelope.eol).toBe('\n')
    expect(parseTextEnvelope(encode('one line')).envelope).toEqual(IDENTITY_TEXT_ENVELOPE)
  })

  it('keeps a BOM that only a BOM-aware decoder would see', () => {
    const parsed = parseTextEnvelope(encode('﻿text', { bom: true }))
    // only the first U+FEFF is the BOM; a second one is text
    expect(parsed.envelope.bom).toBe(true)
    expect(parsed.body).toBe('﻿text')
  })

  it('decodes short EUC-KR bytes cleanly while keeping utf8: false for read-only viewing', () => {
    // EUC-KR bytes for two-syllable Korean word followed by CRLF
    const parsed = parseTextEnvelope(new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb, 0x0d, 0x0a]))
    expect(parsed.utf8).toBe(false)
    expect(parsed.encoding).toBe('euc-kr')
    expect(parsed.body).toBe('한글\n')
  })

  it('decodes EUC-KR Korean prose cleanly without replacement characters', () => {
    // EUC-KR (KS X 1001) bytes for a Korean sentence followed by CRLF
    const euckr = new Uint8Array([
      0xbe, 0xc8, 0xb3, 0xe7, 0xc7, 0xcf, 0xbc, 0xbc, 0xbf, 0xe4, 0x2e, 0x20, 0xc7, 0xd1, 0xb1,
      0xb9, 0xbe, 0xee, 0x20, 0xb9, 0xae, 0xbc, 0xad, 0xc0, 0xd4, 0xb4, 0xcf, 0xb4, 0xd9, 0x2e,
      0x0d, 0x0a,
    ])
    const parsed = parseTextEnvelope(euckr)
    expect(parsed.utf8).toBe(false)
    expect(parsed.encoding).toBe('euc-kr')
    expect(parsed.body).toBe('안녕하세요. 한국어 문서입니다.\n')
    expect(parsed.body.includes('\uFFFD')).toBe(false)
  })

  it('detects EUC-KR even after a >64 KiB ASCII prefix', () => {
    const asciiPrefix = new Uint8Array(70 * 1024).fill(0x61)
    const euckrTail = new Uint8Array([0x0a, 0xc7, 0xd1, 0xb1, 0xdb, 0x0a])
    const combined = new Uint8Array(asciiPrefix.length + euckrTail.length)
    combined.set(asciiPrefix, 0)
    combined.set(euckrTail, asciiPrefix.length)
    const parsed = parseTextEnvelope(combined)
    expect(parsed.utf8).toBe(false)
    expect(parsed.encoding).toBe('euc-kr')
    expect(parsed.body.endsWith('\n한글\n')).toBe(true)
  })

  it('decodes UTF-16LE and UTF-16BE with BOM as read-only without NULs', () => {
    const leText = 'UTF-16LE 한글\r\n'
    const leBody = Buffer.from(leText, 'utf16le')
    const leWithBom = new Uint8Array([0xff, 0xfe, ...leBody])
    const parsedLe = parseTextEnvelope(leWithBom)
    expect(parsedLe.utf8).toBe(false)
    expect(parsedLe.encoding).toBe('utf-16le')
    expect(parsedLe.body).toBe('UTF-16LE 한글\n')
    expect(parsedLe.body.includes('\0')).toBe(false)

    const beBody = Buffer.alloc(leBody.length)
    for (let i = 0; i < leBody.length; i += 2) {
      beBody[i] = leBody[i + 1]!
      beBody[i + 1] = leBody[i]!
    }
    const beWithBom = new Uint8Array([0xfe, 0xff, ...beBody])
    const parsedBe = parseTextEnvelope(beWithBom)
    expect(parsedBe.utf8).toBe(false)
    expect(parsedBe.encoding).toBe('utf-16be')
    expect(parsedBe.body).toBe('UTF-16LE 한글\n')
  })

  it('detects BOM-less UTF-16LE and UTF-16BE ASCII before strict UTF-8 accepts NULs', () => {
    const leNoBom = new Uint8Array(Buffer.from('Line 1\r\nLine 2\r\n', 'utf16le'))
    const parsedLe = parseTextEnvelope(leNoBom)
    expect(parsedLe.utf8).toBe(false)
    expect(parsedLe.encoding).toBe('utf-16le')
    expect(parsedLe.body).toBe('Line 1\nLine 2\n')

    const beNoBom = new Uint8Array(leNoBom.length)
    for (let i = 0; i < leNoBom.length; i += 2) {
      beNoBom[i] = leNoBom[i + 1]!
      beNoBom[i + 1] = leNoBom[i]!
    }
    const parsedBe = parseTextEnvelope(beNoBom)
    expect(parsedBe.utf8).toBe(false)
    expect(parsedBe.encoding).toBe('utf-16be')
    expect(parsedBe.body).toBe('Line 1\nLine 2\n')
  })

  it('decodes UTF-32LE and UTF-32BE BOM without misreading as UTF-16LE', () => {
    // U+D55C, U+0041, U+000A in UTF-32LE
    const utf32le = new Uint8Array([
      0xff, 0xfe, 0x00, 0x00, 0x5c, 0xd5, 0x00, 0x00, 0x41, 0x00, 0x00, 0x00, 0x0a, 0x00, 0x00,
      0x00,
    ])
    const parsedLe = parseTextEnvelope(utf32le)
    expect(parsedLe.utf8).toBe(false)
    expect(parsedLe.encoding).toBe('utf-32le')
    expect(parsedLe.body).toBe('한A\n')

    const utf32be = new Uint8Array([
      0x00, 0x00, 0xfe, 0xff, 0x00, 0x00, 0xd5, 0x5c, 0x00, 0x00, 0x00, 0x41, 0x00, 0x00, 0x00,
      0x0a,
    ])
    const parsedBe = parseTextEnvelope(utf32be)
    expect(parsedBe.utf8).toBe(false)
    expect(parsedBe.encoding).toBe('utf-32be')
    expect(parsedBe.body).toBe('한A\n')
  })

  it('decodes Western European Latin-1 and Windows-1252 text without CJK mojibake', () => {
    // German: "Grüße aus München\n" in ISO-8859-1 / Windows-1252
    const german = new Uint8Array([
      0x47, 0x72, 0xfc, 0xdf, 0x65, 0x20, 0x61, 0x75, 0x73, 0x20, 0x4d, 0xfc, 0x6e, 0x63, 0x68,
      0x65, 0x6e, 0x0a,
    ])
    const parsedDe = parseTextEnvelope(german)
    expect(parsedDe.utf8).toBe(false)
    expect(parsedDe.encoding).toBe('windows-1252')
    expect(parsedDe.body).toBe('Grüße aus München\n')

    // French: "Ça va? Très bien.\n" in ISO-8859-1 / Windows-1252
    const french = new Uint8Array([
      0xc7, 0x61, 0x20, 0x76, 0x61, 0x3f, 0x20, 0x54, 0x72, 0xe8, 0x73, 0x20, 0x62, 0x69, 0x65,
      0x6e, 0x2e, 0x0a,
    ])
    const parsedFr = parseTextEnvelope(french)
    expect(parsedFr.utf8).toBe(false)
    expect(parsedFr.encoding).toBe('windows-1252')
    expect(parsedFr.body).toBe('Ça va? Très bien.\n')

    // English with Windows-1252 smart quotes and Euro sign: "He said “hello” €\n"
    const cp1252 = new Uint8Array([
      0x48, 0x65, 0x20, 0x73, 0x61, 0x69, 0x64, 0x20, 0x93, 0x68, 0x65, 0x6c, 0x6c, 0x6f, 0x94,
      0x20, 0x80, 0x0a,
    ])
    const parsedEn = parseTextEnvelope(cp1252)
    expect(parsedEn.utf8).toBe(false)
    expect(parsedEn.encoding).toBe('windows-1252')
    expect(parsedEn.body).toBe('He said “hello” €\n')
  })

  it('decodes genuine Japanese Shift_JIS and Simplified Chinese GB18030 text cleanly', () => {
    // Shift_JIS bytes for a Japanese greeting followed by LF
    const sjis = new Uint8Array([
      0x82, 0xb1, 0x82, 0xf1, 0x82, 0xc9, 0x82, 0xbf, 0x82, 0xcd, 0x90, 0xa2, 0x8a, 0x45, 0x0a,
    ])
    const parsedJa = parseTextEnvelope(sjis)
    expect(parsedJa.utf8).toBe(false)
    expect(parsedJa.encoding).toBe('shift_jis')
    expect(parsedJa.body).toBe('こんにちは世界\n')

    // GB18030/GBK bytes for a Simplified Chinese sentence followed by LF
    const gb = new Uint8Array([
      0xc4, 0xe3, 0xba, 0xc3, 0xca, 0xc0, 0xbd, 0xe7, 0xa3, 0xac, 0xd5, 0xe2, 0xca, 0xc7, 0xd2,
      0xbb, 0xb8, 0xf6, 0xd6, 0xd0, 0xce, 0xc4, 0xce, 0xc4, 0xb5, 0xb5, 0xa1, 0xa3, 0x0a,
    ])
    const parsedZh = parseTextEnvelope(gb)
    expect(parsedZh.utf8).toBe(false)
    expect(parsedZh.encoding).toBe('gb18030')
    expect(parsedZh.body).toBe('你好世界，这是一个中文文档。\n')
  })

  it('does not misidentify all-NUL bytes as UTF-16', () => {
    const parsed = parseTextEnvelope(new Uint8Array(16))
    expect(parsed.encoding).toBe('utf-8')
    expect(parsed.body.length).toBe(16)
  })

  it('re-applies the envelope to an edited body', () => {
    const envelope: TextEnvelope = { bom: true, eol: '\r\n' }
    expect(Array.from(serializeTextEnvelope('a\nb\n', envelope))).toEqual([
      ...BOM_BYTES,
      0x61,
      0x0d,
      0x0a,
      0x62,
      0x0d,
      0x0a,
    ])
    expect(new TextDecoder().decode(serializeTextEnvelope('a\nb', IDENTITY_TEXT_ENVELOPE))).toBe(
      'a\nb',
    )
  })
})

describe('createMobileMarkdownApi keeps the text envelope', () => {
  for (const combo of COMBOS) {
    it(`${comboName(combo)}: unchanged save is the original bytes, edited save keeps the envelope`, async () => {
      const original = encode(sample(combo), { bom: combo.bom })
      const { client, calls } = fakeClient(original)
      const api = createMobileMarkdownApi(client)
      const session = makeSession()

      const { text } = await api.readDocument(session)
      expect(text.includes('\r')).toBe(false)

      await api.saveDocument(session, text)
      expect(Array.from(lastBytes(calls, 'mobile_save_file_bytes'))).toEqual(Array.from(original))

      await api.shareDocument(session, text)
      expect(Array.from(lastBytes(calls, 'mobile_share_file'))).toEqual(Array.from(original))

      await api.writeRecovery(session, text)
      expect(Array.from(lastBytes(calls, 'mobile_recovery_write'))).toEqual(Array.from(original))

      const edited = text.replace('- 둘', '- 둘\n- 셋')
      const expected = encode(edited.split('\n').join(combo.eol), { bom: combo.bom })
      await api.saveDocument(session, edited)
      expect(Array.from(lastBytes(calls, 'mobile_save_file_bytes'))).toEqual(Array.from(expected))
      await api.shareDocument(session, edited)
      expect(Array.from(lastBytes(calls, 'mobile_share_file'))).toEqual(Array.from(expected))
      await api.writeRecovery(session, edited)
      expect(Array.from(lastBytes(calls, 'mobile_recovery_write'))).toEqual(Array.from(expected))
    })
  }

  it('writes a mixed line-end file back unchanged when nothing was edited', async () => {
    const original = encode('a\r\nb\nc\rd\r\n', { bom: true })
    const { client, calls } = fakeClient(original)
    const api = createMobileMarkdownApi(client)
    const session = makeSession()
    const { text } = await api.readDocument(session)
    await api.saveDocument(session, text)
    expect(Array.from(lastBytes(calls, 'mobile_save_file_bytes'))).toEqual(Array.from(original))
  })

  it('moves the envelope to the new session on save as', async () => {
    const original = encode('a\r\nb\r\n', { bom: true })
    const { client, calls } = fakeClient(original)
    const api = createMobileMarkdownApi(client)
    const session = makeSession({ writable: false })
    const { text } = await api.readDocument(session)

    const next = await api.saveAsDocument(session, 'note.md', `${text}c\n`)
    const expected = encode('a\r\nb\r\nc\r\n', { bom: true })
    expect(Array.from(lastBytes(calls, 'mobile_save_as_file_bytes'))).toEqual(Array.from(expected))

    // the new session saves what is on disk unchanged, and keeps the envelope when edited
    await api.saveDocument(next, `${text}c\n`)
    expect(Array.from(lastBytes(calls, 'mobile_save_file_bytes'))).toEqual(Array.from(expected))
    await api.saveDocument(next, `${text}c\nd`)
    expect(Array.from(lastBytes(calls, 'mobile_save_file_bytes'))).toEqual(
      Array.from(encode('a\r\nb\r\nc\r\nd', { bom: true })),
    )
  })

  it('uses the identity envelope for a session it never read (untitled)', async () => {
    const { client, calls } = fakeClient(new Uint8Array())
    const api = createMobileMarkdownApi(client)
    const untitled = makeSession({ sessionId: 'untitled-1', writable: false, uriHint: '' })
    await api.writeRecovery(untitled, 'ab')
    expect(new TextDecoder().decode(lastBytes(calls, 'mobile_recovery_write'))).toBe('ab')
    await api.saveAsDocument(untitled, 'new.md', 'a\nb')
    expect(Array.from(lastBytes(calls, 'mobile_save_as_file_bytes'))).toEqual(
      Array.from(encode('a\nb')),
    )
  })

  it('takes the envelope of a recovery copy from its bytes', async () => {
    const { client, calls } = fakeClient(new Uint8Array())
    const api = createMobileMarkdownApi(client)
    const untitled = makeSession({ sessionId: 'untitled-2', writable: false, uriHint: '' })
    const recovered = encode('x\r\ny\r\n', { bom: true })

    const opened = api.openFromBytes(untitled, recovered)
    expect(opened.text).toBe('x\ny\n')
    expect(opened.utf8).toBeUndefined()

    await api.saveAsDocument(untitled, 'restored.md', opened.text)
    expect(Array.from(lastBytes(calls, 'mobile_save_as_file_bytes'))).toEqual(Array.from(recovered))
  })

  it('reports utf8: false and writes the original bytes for a non-UTF-8 file', async () => {
    const original = new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb, 0x0a])
    const { client, calls } = fakeClient(original)
    const api = createMobileMarkdownApi(client)
    const session = makeSession()

    const opened = await api.readDocument(session)
    expect(opened.utf8).toBe(false)

    await api.shareDocument(session, opened.text)
    expect(Array.from(lastBytes(calls, 'mobile_share_file'))).toEqual(Array.from(original))
    await api.saveDocument(session, opened.text)
    expect(Array.from(lastBytes(calls, 'mobile_save_file_bytes'))).toEqual(Array.from(original))
    // changed text would be written in another encoding than the file's: refused
    await expect(api.saveDocument(session, `${opened.text}x`)).rejects.toThrow(/INVALID_ARGUMENT/)
  })

  it('reports nothing extra for a UTF-8 file', async () => {
    const { client } = fakeClient(encode('# ok\n'))
    const api = createMobileMarkdownApi(client)
    expect(await api.readDocument(makeSession())).toEqual({ text: '# ok\n' })
  })
})
