import { assertZipInflatesWithinLimits } from '@genoffice/zip-gate'
import { crc32 as zlibCrc } from 'node:zlib'
import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  bytesSource,
  copySound,
  createNote,
  cutAfter,
  openNote,
  removeSound,
  renameSpeaker,
  withSoundLengths,
  writeNote,
  type OpenedNote,
  type VoiceNote,
} from '../src/index'
import {
  manifest,
  notes,
  noteZip,
  NOW,
  sink,
  soundBytes,
  sounds,
  source,
  transcript,
  zip,
} from './helpers'

const open = (bytes: Uint8Array) => openNote(bytesSource(bytes), { now: NOW })

async function save(
  base: OpenedNote | null,
  note: VoiceNote,
  added: Record<string, Uint8Array> = {},
): Promise<Uint8Array> {
  const out = sink()
  const map = new Map(Object.entries(added).map(([name, bytes]) => [name, bytesSource(bytes)]))
  await writeNote({ note, base, sounds: map, sink: out })
  const bytes = out.bytes()
  if (typeof DecompressionStream !== 'undefined') await assertZipInflatesWithinLimits(bytes)
  return bytes
}

/** Read back by JSZip, so that a mistake shared by our reader and writer shows. */
async function part(bytes: Uint8Array, name: string): Promise<Uint8Array | null> {
  const entry = (await JSZip.loadAsync(bytes, { checkCRC32: true })).file(name)
  return entry === null ? null : entry.async('uint8array')
}

/** `toEqual` takes seconds on sound-sized arrays. */
const same = (a: Uint8Array | null | undefined, b: Uint8Array): boolean =>
  a != null && Buffer.from(a).equals(b)

async function names(bytes: Uint8Array): Promise<string[]> {
  return Object.keys((await JSZip.loadAsync(bytes, { checkCRC32: true })).files)
}

/** 0 is STORE, 8 is deflate, read from the directory at the end. */
function methodOf(bytes: Uint8Array, name: string): number {
  return bytes[Buffer.from(bytes).lastIndexOf(name) - 46 + 10]!
}

afterEach(() => vi.unstubAllGlobals())

describe.each(['with', 'without'])('%s the platform compression streams', (streams) => {
  beforeEach(() => {
    if (streams === 'without') {
      vi.stubGlobal('CompressionStream', undefined)
      vi.stubGlobal('DecompressionStream', undefined)
    }
  })

  it('opens a note made by another ZIP writer', async () => {
    const opened = await open(await noteZip())
    expect(opened.issues).toEqual({ manifest: null, transcript: null, notes: null })
    expect(opened.readOnly).toBe(false)
    expect(opened.unmeasured).toEqual([])
    expect(opened.note.manifest).toEqual(manifest())
    expect(opened.note.transcript).toEqual(transcript())
    expect(opened.note.notes).toEqual(notes())
  })

  it('gives the byte range of each sound inside the file', async () => {
    const bytes = await noteZip()
    const opened = await open(bytes)
    for (const [name, sound] of Object.entries(sounds)) {
      const range = opened.sounds.get(name)!
      expect(same(bytes.slice(range.start, range.end), sound)).toBe(true)
    }
  })

  it('writes a file other readers accept, sound stored', async () => {
    const opened = await open(await noteZip())
    const note = renameSpeaker(opened.note, 'b', '이두리')
    const bytes = await save(opened, note)
    expect((await names(bytes)).sort()).toEqual([
      'audio/',
      'audio/0001.opus',
      'audio/0002.m4a',
      'manifest.json',
      'notes.json',
      'transcript.json',
    ])
    for (const [name, sound] of Object.entries(sounds)) {
      expect(methodOf(bytes, name)).toBe(0)
      expect(same(await part(bytes, name), sound)).toBe(true)
    }
    expect(methodOf(bytes, 'transcript.json')).toBe(streams === 'with' ? 8 : 0)
    const again = await open(bytes)
    expect(again.note).toEqual(note)
  })

  it('opens sound that another program compressed, and stores it on the next save', async () => {
    const packed = await zip(
      { 'manifest.json': manifest(), 'transcript.json': transcript(), 'notes.json': notes() },
      'DEFLATE',
    )
    const whole = await JSZip.loadAsync(packed)
    for (const [name, sound] of Object.entries(sounds)) {
      whole.file(name, sound, { compression: 'DEFLATE' })
    }
    const opened = await open(await whole.generateAsync({ type: 'uint8array' }))
    expect(opened.issues.manifest).toBe(null)
    expect(opened.sounds.size).toBe(0)
    const copied = sink()
    await copySound(opened, 'audio/0002.m4a', copied)
    expect(same(copied.bytes(), sounds['audio/0002.m4a'])).toBe(true)

    const bytes = await save(opened, opened.note)
    expect(methodOf(bytes, 'audio/0001.opus')).toBe(0)
    expect(same(await part(bytes, 'audio/0001.opus'), sounds['audio/0001.opus'])).toBe(true)
    expect((await open(bytes)).sounds.size).toBe(2)
  })

  it.each(['transcript.json', 'notes.json', 'manifest.json'])(
    'still opens the sound when the bytes of %s are broken inside the ZIP',
    async (name) => {
      const bytes = await noteZip()
      const at = Buffer.from(bytes).indexOf(name) + name.length
      bytes.fill(0xff, at + 4, at + 40)
      const opened = await open(bytes)
      expect(opened.issues).toMatchObject({ [name.replace('.json', '')]: 'damaged' })
      const range = opened.sounds.get('audio/0001.opus')!
      expect(same(bytes.slice(range.start, range.end), sounds['audio/0001.opus'])).toBe(true)
      expect(opened.note.manifest.audio.map((s) => s.file)).toEqual(Object.keys(sounds))
    },
  )

  it('does not unpack a sound past the size it claims', async () => {
    const name = 'audio/0001.wav'
    const whole = new JSZip()
    whole.file(name, new Uint8Array(5_000_000), { compression: 'DEFLATE' })
    const buffer = Buffer.from(await whole.generateAsync({ type: 'uint8array' }))
    buffer.writeUInt32LE(50_000, buffer.lastIndexOf(name) - 46 + 24)
    const out = sink()
    const copying = copySound(await open(new Uint8Array(buffer)), name, out)
    await expect(copying).rejects.toMatchObject({ code: 'damaged' })
    expect(out.bytes().length).toBeLessThanOrEqual(50_000)
  })
})

describe('unknown content', () => {
  const unknown = {
    'manifest.json': manifest({
      colour: 'blue',
      audio: [
        { file: 'audio/0001.opus', startMs: 0, durationMs: 10_000, source: 'recorded', loud: 3 },
      ],
      models: { transcribe: { file: 't', sha256: 'c', rev: 2 }, diarize: null, summary: 'x' },
    }),
    'transcript.json': transcript({
      engine: { build: 7 },
      speakers: [{ id: 'a', name: null, voice: 'low' }],
      turns: [
        {
          id: 't1',
          speaker: 'a',
          startMs: 0,
          endMs: 900,
          text: '안녕',
          words: [{ text: '안녕', startMs: 0, endMs: 900, p: 0.5 }],
          edited: false,
          overlap: false,
          mood: 'calm',
        },
      ],
      lanes: [{ speaker: 'a', startMs: 0, endMs: 900, level: 4 }],
    }),
    'notes.json': notes({
      items: [{ id: 'm1', kind: 'memo', atMs: 5, text: 'x', pen: 'red' }],
      gaps: [{ atMs: 5, lengthMs: 10, reason: 'earthquake', by: 'nature' }],
      extra: [1, 2],
    }),
  }

  it('keeps JSON keys at every level through an edit of every part', async () => {
    const opened = await open(
      await zip({ ...unknown, 'audio/0001.opus': sounds['audio/0001.opus'] }),
    )
    expect(opened.issues).toEqual({ manifest: null, transcript: null, notes: null })
    // New objects for all three parts, so that all three are written again.
    const note = {
      manifest: { ...opened.note.manifest },
      transcript: { ...opened.note.transcript },
      notes: { ...opened.note.notes },
    }
    const bytes = await save(opened, note)
    for (const [name, value] of Object.entries(unknown)) {
      const json = new TextDecoder().decode((await part(bytes, name))!)
      expect(JSON.parse(json)).toEqual(value)
    }
  })

  it('keeps ZIP entries byte for byte, compressed and stored, with their names', async () => {
    const thumb = soundBytes(5000, 9)
    const opened = await open(
      await noteZip({
        'preview/그림.png': thumb,
        'future.json': '{"a":1}',
        'audio/extra.bin': thumb,
      }),
    )
    const bytes = await save(opened, renameSpeaker(opened.note, 'a', 'x'))
    const read = await JSZip.loadAsync(bytes, { checkCRC32: true })
    expect(same(await read.file('preview/그림.png')!.async('uint8array'), thumb)).toBe(true)
    expect(same(await read.file('audio/extra.bin')!.async('uint8array'), thumb)).toBe(true)
    expect(await read.file('future.json')!.async('string')).toBe('{"a":1}')
    expect(read.file('preview/')).toBe(null)
    expect(read.files['preview/']!.dir).toBe(true)
  })
})

describe('damaged notes', () => {
  it.each([
    ['cut short', '{"version":1,"turns":[{"id"'],
    ['not an object', '[]'],
    ['not UTF-8', new Uint8Array([0x7b, 0xff, 0xfe, 0x7d])],
  ])('opens the sound when transcript.json and notes.json are %s', async (_, content) => {
    const opened = await open(await noteZip({ 'transcript.json': content, 'notes.json': content }))
    expect(opened.issues).toEqual({ manifest: null, transcript: 'damaged', notes: 'damaged' })
    expect(opened.note.transcript).toMatchObject({ state: 'none', nextMs: 0, turns: [] })
    expect(opened.note.notes).toMatchObject({ items: [], gaps: [] })
    expect(opened.sounds.size).toBe(2)
  })

  it('notices text that is still JSON but not what was stored', async () => {
    const json = await zip(
      { 'manifest.json': manifest(), 'transcript.json': transcript(), ...sounds },
      'STORE',
    )
    const buffer = Buffer.from(json)
    buffer.write('9', buffer.indexOf('"endMs":800') + '"endMs":'.length)
    expect((await open(new Uint8Array(buffer))).issues.transcript).toBe('damaged')
  })

  it('opens a note with no transcript.json and no notes.json', async () => {
    const opened = await open(await zip({ 'manifest.json': manifest(), ...sounds }))
    expect(opened.issues).toEqual({ manifest: null, transcript: 'missing', notes: 'missing' })
    expect((await names(await save(opened, opened.note))).sort()).toContain('transcript.json')
  })

  it('leaves damaged text as it was until it is replaced', async () => {
    const broken = '{"version":1,"turns":[{"id"'
    const opened = await open(await noteZip({ 'transcript.json': broken }))
    const bytes = await save(opened, { ...opened.note, notes: { ...opened.note.notes, items: [] } })
    expect(new TextDecoder().decode((await part(bytes, 'transcript.json'))!)).toBe(broken)
  })

  it('joins the files of audio/ by name when the manifest is gone', async () => {
    const entries = {
      'transcript.json': transcript(),
      'audio/0010.mp3': soundBytes(10, 1),
      'audio/0002.opus': soundBytes(20, 2),
      'audio/0001.opus': soundBytes(30, 3),
    }
    for (const broken of [{}, { 'manifest.json': '{"format":' }, { 'manifest.json': '{"a":1}' }]) {
      const opened = await open(await zip({ ...entries, ...broken }))
      const { audio, createdAt, id, soundRemoved } = opened.note.manifest
      expect(audio.map(({ file, source: from }) => [file, from])).toEqual([
        ['audio/0001.opus', 'recorded'],
        ['audio/0002.opus', 'recorded'],
        ['audio/0010.mp3', 'imported'],
      ])
      expect(opened.unmeasured).toEqual(audio.map((segment) => segment.file))
      expect(createdAt).toBe(NOW.toISOString())
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      expect(soundRemoved).toBe(false)
      const measured = withSoundLengths(
        opened.note,
        new Map(audio.map((segment, i) => [segment.file, (i + 1) * 1000])),
      ).manifest
      expect(measured.audio.map((s) => s.startMs)).toEqual([0, 1000, 3000])
      expect(measured.durationMs).toBe(6000)
    }
  })

  it('keeps what a half-broken manifest still says', async () => {
    const audio = [
      { file: 'audio/0001.opus', startMs: 0, durationMs: 6000, source: 'recorded' },
      { file: '../../evil.m4a', startMs: 6000, durationMs: 4000, source: 'imported' },
    ]
    const opened = await open(await noteZip({ 'manifest.json': manifest({ audio }) }))
    expect(opened.issues.manifest).toBe('damaged')
    expect(opened.note.manifest.id).toBe(manifest().id)
    expect(opened.unmeasured).toEqual(['audio/0002.m4a'])
    expect(opened.note.manifest.audio.map((s) => [s.file, s.durationMs])).toEqual([
      ['audio/0001.opus', 6000],
      ['audio/0002.m4a', 0],
    ])
  })

  it('keeps the good turns of a transcript with a bad one', async () => {
    const good = transcript().turns as unknown[]
    const turns = [good[2], 'what', { text: '시각 없음', words: [] }, good[0]]
    const opened = await open(await noteZip({ 'transcript.json': transcript({ turns }) }))
    expect(opened.issues.transcript).toBe('damaged')
    const { turns: kept, speakers } = opened.note.transcript
    expect(kept.map((t) => t.text)).toEqual([
      '오늘 회의를 시작합니다.',
      '다음 안건입니다.',
      '시각 없음',
    ])
    expect(new Set(kept.map((t) => t.id)).size).toBe(3)
    expect(kept.every((t) => speakers.some((s) => s.id === t.speaker))).toBe(true)
  })

  it('opens text whose sound entry is missing, and can save it', async () => {
    const opened = await open(
      await zip({ 'manifest.json': manifest(), 'transcript.json': transcript() }),
    )
    expect(opened.sounds.size).toBe(0)
    const again = await open(await save(opened, renameSpeaker(opened.note, 'a', 'x')))
    expect(again.note.manifest.audio).toHaveLength(2)
  })

  it('does not take a failed read for a damaged transcript', async () => {
    const bytes = await noteZip()
    const from = Buffer.from(bytes).indexOf('transcript.json')
    const until = Buffer.from(bytes).indexOf('notes.json')
    const failing = {
      size: bytes.length,
      read: async (start: number, end: number) => {
        if (start > from && end <= until) throw new Error('EIO')
        return bytes.slice(start, end)
      },
    }
    await expect(openNote(failing)).rejects.toMatchObject({ code: 'read-failed' })
  })

  it('refuses a file that is not a note', async () => {
    await expect(open(new Uint8Array(10))).rejects.toMatchObject({ code: 'not-a-note' })
    await expect(open(soundBytes(90_000))).rejects.toMatchObject({ code: 'not-a-note' })
    await expect(open(await zip({ 'word/document.xml': '<a/>' }))).rejects.toMatchObject({
      code: 'not-a-note',
    })
  })
})

describe('a newer version', () => {
  it.each([
    ['manifest.json', manifest({ version: 2 })],
    ['transcript.json', transcript({ version: 2 })],
    ['notes.json', notes({ version: 3 })],
  ])('opens read-only when %s says so, and is never written', async (name, value) => {
    const opened = await open(await noteZip({ [name]: value }))
    expect(opened.readOnly).toBe(true)
    expect(opened.note.transcript.turns).toHaveLength(3)
    const out = sink()
    await expect(writeNote({ note: opened.note, base: opened, sink: out })).rejects.toMatchObject({
      code: 'read-only',
    })
    expect(out.bytes()).toHaveLength(0)
  })
})

describe('limits', () => {
  it('refuses a file that claims more than zip-gate allows', async () => {
    const buffer = Buffer.from(await noteZip())
    buffer.writeUInt32LE(600 * 1024 * 1024, buffer.lastIndexOf('audio/0001.opus') - 46 + 24)
    await expect(open(new Uint8Array(buffer))).rejects.toMatchObject({ code: 'too-large' })
  })

  it('writes nothing when the result could not be opened again', async () => {
    const huge = { size: 513 * 1024 * 1024, read: async () => new Uint8Array(0) }
    const note = createNote({
      createdAt: NOW.toISOString(),
      segments: [{ file: 'audio/0001.wav', durationMs: 1, source: 'imported' }],
    })
    const out = sink()
    const writing = writeNote({ note, sounds: new Map([['audio/0001.wav', huge]]), sink: out })
    await expect(writing).rejects.toMatchObject({ code: 'too-large' })
    expect(out.bytes()).toHaveLength(0)
  })
})

describe('sound', () => {
  const long = {
    segments: [{ file: 'audio/0001.opus', durationMs: 1000, source: 'recorded' as const }],
  }

  it('never holds a whole sound in memory, opening or saving', async () => {
    const big = soundBytes(9_000_000, 7)
    const note = createNote({ createdAt: NOW.toISOString(), ...long })
    const from = source(big)
    const out = sink()
    await writeNote({ note, sounds: new Map([['audio/0001.opus', from]]), sink: out })
    expect(from.largest).toBeLessThanOrEqual(1 << 20)
    expect(out.largest).toBeLessThanOrEqual(1 << 20)

    const file = source(out.bytes())
    const opened = await openNote(file)
    expect(file.total).toBeLessThan(200_000)
    const second = sink()
    await writeNote({ note: renameSpeaker(opened.note, 'none', 'x'), base: opened, sink: second })
    expect(file.largest).toBeLessThanOrEqual(1 << 20)
    expect(same(await part(second.bytes(), 'audio/0001.opus'), big)).toBe(true)
  })

  it('is put in without passing through here where its place can do that', async () => {
    const bytes = soundBytes(3_000_000, 5)
    const placed = (all: Uint8Array) => ({
      size: all.length,
      checksum: async () => zlibCrc(all),
      read: async (start: number, end: number) => {
        expect(end - start).toBeLessThan(100_000)
        return all.slice(start, end)
      },
      all,
    })
    const placing = () => {
      const out = sink()
      const copy = async (from: object, start: number, end: number) => {
        if (!('all' in from)) return null
        const part = (from as { all: Uint8Array }).all.slice(start, end)
        await out.write(part)
        return zlibCrc(part)
      }
      return { ...out, copy }
    }
    const note = createNote({ createdAt: NOW.toISOString(), ...long })
    const first = placing()
    await writeNote({ note, sounds: new Map([['audio/0001.opus', placed(bytes)]]), sink: first })
    const opened = await openNote(placed(first.bytes()))
    const second = placing()
    await writeNote({ note: opened.note, base: opened, sink: second })
    for (const file of [first.bytes(), second.bytes()]) {
      expect(same(await part(file, 'audio/0001.opus'), bytes)).toBe(true)
    }

    const other = { ...placed(bytes), checksum: async () => 1 }
    const writing = writeNote({
      note,
      sounds: new Map([['audio/0001.opus', other]]),
      sink: placing(),
    })
    await expect(writing).rejects.toMatchObject({ code: 'read-failed' })
  })

  it('refuses to write a note whose sound was not given', async () => {
    const note = createNote({ createdAt: NOW.toISOString(), ...long })
    const out = sink()
    await expect(writeNote({ note, sink: out })).rejects.toMatchObject({ code: 'missing-sound' })
    expect(out.bytes()).toHaveLength(0)
  })

  it('fails when the sound changes while it is being written', async () => {
    const note = createNote({ createdAt: NOW.toISOString(), ...long })
    let reads = 0
    const moving = { size: 100, read: async () => soundBytes(100, ++reads) }
    const writing = writeNote({
      note,
      sounds: new Map([['audio/0001.opus', moving]]),
      sink: sink(),
    })
    await expect(writing).rejects.toMatchObject({ code: 'read-failed' })
  })

  it('takes new bytes over old ones with the same name, and drops a segment that was cut away', async () => {
    const opened = await open(await noteZip())
    const cut = cutAfter(opened.note, 4000)
    const shorter = soundBytes(999, 4)
    const bytes = await save(opened, cut, { 'audio/0001.opus': shorter })
    expect(same(await part(bytes, 'audio/0001.opus'), shorter)).toBe(true)
    expect(await part(bytes, 'audio/0002.m4a')).toBe(null)
  })

  it('leaves no sound in the file once it is removed, listed or not', async () => {
    const stray = soundBytes(4000, 11)
    const opened = await open(await noteZip({ 'audio/0009.opus': stray, 'keep.txt': 'yes' }))
    const bytes = await save(opened, removeSound(opened.note))
    expect((await names(bytes)).sort()).toEqual([
      'keep.txt',
      'manifest.json',
      'notes.json',
      'transcript.json',
    ])
    for (const sound of [stray, ...Object.values(sounds)]) {
      expect(Buffer.from(bytes).includes(Buffer.from(sound.subarray(100, 140)))).toBe(false)
    }
    const again = await open(bytes)
    expect(again.issues).toEqual({ manifest: null, transcript: null, notes: null })
    expect(again.note.manifest).toMatchObject({ soundRemoved: true, audio: [], durationMs: 10_000 })
    expect(again.note.transcript).toEqual(opened.note.transcript)
  })
})
