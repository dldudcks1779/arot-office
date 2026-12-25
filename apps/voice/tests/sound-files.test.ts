/** Opening sound files with the real sound tool. AAC, which Chromium decodes, has a stand-in. */
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findVoiceTool } from '@genoffice/voice-recorder'
import { DecodeError, type DecodeAac } from '../src/main/aac-decoder'
import { hearer } from '../src/main/on-disk'
import { SoundFiles } from '../src/main/sound-files'
import { WorkFolders } from '../src/main/work-folders'

const FIXTURES = join(__dirname, '../../../packages/voice-recorder/native/core/tests/fixtures')
const tool = findVoiceTool() ?? ''
// The tests of the recorder build it; without it only they can say what is wrong.
if (!tool && process.env.CI)
  console.warn('ieum-voice-tool is not built: sound files are not opened')

let dir = ''
let folders: WorkFolders
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), '소리 파일-'))
  folders = new WorkFolders(join(dir, 'voice'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))

const fixture = (name: string): string => join(FIXTURES, name)
const put = (name: string, data: Uint8Array | string): string => {
  writeFileSync(join(dir, name), data)
  return join(dir, name)
}
function wav(seconds: number, rate = 16_000): Buffer {
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + seconds * rate * 2, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(seconds * rate * 2, 40)
  const body = Buffer.alloc(seconds * rate * 2)
  for (let i = 0; i < body.length / 2; i++) body.writeInt16LE(9_000 * Math.sin(i / 7), i * 2)
  return Buffer.concat([head, body])
}

/** Two seconds at 44.1 kHz, whatever the file holds. */
const twoSeconds: DecodeAac = async ({ sink, signal }) => {
  sink.open(44_100)
  for (let i = 0; i < 4; i++) {
    signal.throwIfAborted()
    await sink.write(new Uint8Array(44_100).fill(7))
  }
  return { damaged: false }
}

const opener = (decode: DecodeAac = twoSeconds): SoundFiles => new SoundFiles(folders, tool, decode)
const open = (path: string, files = opener(), signal = new AbortController().signal) =>
  files.open(path, { language: 'ko', signal })
const noteOf = async (session: string) => (await folders.readNote(session))!
const left = (): string[] => {
  const sessions = join(dir, 'voice', 'sessions')
  return existsSync(sessions) ? readdirSync(sessions) : []
}

describe.runIf(tool)('a sound file', () => {
  it('with a hole in the middle is made anew, with silence where it was lost', async () => {
    const mp3 = readFileSync(fixture('steady.mp3')).fill(0, 4_000, 10_000)
    const { session, damaged } = await open(put('망가짐.mp3', mp3))
    expect(damaged).toBe(true)
    const { file, durationMs } = (await noteOf(session)).audio![0]!
    expect(file).toBe('audio/0001.opus')
    expect(Math.abs(durationMs - 3_030)).toBeLessThan(5)
  })

  it('that is compressed goes into the note byte for byte, under what it is', async () => {
    // Its name says something else.
    const path = put('회의 녹음.wav', readFileSync(fixture('vbr.mp3')))
    const { session, damaged } = await open(path)
    const note = await noteOf(session)
    expect(damaged).toBe(false)
    expect(note).toMatchObject({ kind: 'import', language: 'ko', savedPath: null })
    expect(note.audio).toEqual([
      { file: 'audio/0001.mp3', durationMs: 3_000, originalName: '회의 녹음.wav' },
    ])
    const inNote = readFileSync(folders.file(session, 'audio', '0001.mp3'))
    expect(inNote.equals(readFileSync(path))).toBe(true)
    expect(statSync(folders.decodedSound(session)).size).toBe(3_000 * 32)
  })

  it('that is not compressed is compressed, and stays as it was itself', async () => {
    const data = wav(4)
    const path = put('a.wav', data)
    const { session } = await open(path)
    const { audio } = await noteOf(session)
    expect(audio).toEqual([{ file: 'audio/0001.opus', durationMs: 4_000, originalName: 'a.wav' }])
    expect(statSync(folders.file(session, 'audio', '0001.opus')).size).toBeLessThan(30_000)
    expect(readFileSync(path).equals(data)).toBe(true)
  })

  it('with AAC takes the way through Chromium', async () => {
    const { session } = await open(fixture('aac.m4a'))
    const { audio } = await noteOf(session)
    expect(audio![0]).toMatchObject({ file: 'audio/0001.m4a', durationMs: 2_000 })
    expect(statSync(folders.decodedSound(session)).size).toBe(2_000 * 32)
    // Of a film only the sound is kept.
    const film = await open(fixture('film.mp4'))
    expect((await noteOf(film.session)).audio![0]!.file).toBe('audio/0001.opus')
  })

  it('that cannot be opened says why, names no file, and leaves nothing', async () => {
    const broken = put('broken.m4a', readFileSync(fixture('lossless.m4a')).subarray(0, 20_000))
    const silent = wav(0)
    for (const [path, why] of [
      [fixture('amr.3gp'), 'amr'],
      [put('old.amr', '#!AMR\n<'), 'amr'],
      [put('text.mp3', 'no sound at all '.repeat(500)), 'unsupported'],
      [broken, 'damaged'],
      [put('nothing.mp3', ''), 'empty'],
      [put('silent.wav', silent), 'empty'],
      [join(dir, 'missing.mp3'), 'gone'],
    ] as const) {
      const error = await open(path).catch((e: unknown) => e as Error & { why: string })
      expect(error, path).toMatchObject({ why })
      expect(String(error)).not.toContain(dir)
    }
    for (const [code, why] of [
      ['no-decoder', 'no-decoder'],
      ['damaged', 'damaged'],
      ['failed', 'failed'],
    ] as const) {
      const failing: DecodeAac = async ({ sink }) => {
        sink.open(44_100)
        await sink.write(new Uint8Array(1_000))
        throw new DecodeError(code)
      }
      await expect(open(fixture('aac.m4a'), opener(failing))).rejects.toMatchObject({ why })
    }
    expect(left()).toEqual([])
  })

  it('that breaks off is opened as far as it goes', async () => {
    const whole = readFileSync(fixture('mono.flac'))
    const path = put('cut.flac', whole.subarray(0, whole.length >> 1))
    const { session, damaged } = await open(path)
    expect(damaged).toBe(true)
    const { durationMs } = (await noteOf(session)).audio![0]!
    expect(durationMs).toBeGreaterThan(500)
    expect(durationMs).toBeLessThan(2_500)
  })

  it('leaves nothing when the person does not want it any more', async () => {
    const stop = new AbortController()
    const slow: DecodeAac = ({ sink, signal }) =>
      new Promise((_, reject) => {
        sink.open(44_100)
        signal.addEventListener('abort', () => reject(signal.reason as Error))
        setTimeout(() => stop.abort(), 200)
      })
    await expect(open(fixture('aac.m4a'), opener(slow), stop.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(left()).toEqual([])
  })

  it('is no recording while it is being opened, also after a crash', async () => {
    let seen: unknown
    const looking: DecodeAac = async (order) => {
      seen = [await folders.list(), left().length]
      return twoSeconds(order)
    }
    await open(fixture('aac.m4a'), opener(looking))
    expect(seen).toEqual([[], 1])
    const half = await folders.create({ ...(await noteOf(left()[0]!)), gone: true })
    await folders.finishDeletions()
    expect(left()).not.toContain(half)
    expect(left()).toHaveLength(1)
  })

  it('is decoded again for the engine when that was tidied away', async () => {
    const files = opener()
    const { session } = await open(fixture('aac.m4a'), files)
    const [{ file, durationMs }] = (await noteOf(session)).audio as [
      { file: string; durationMs: number },
    ]
    const path = folders.file(session, ...file.split('/'))
    const place = { path, at: 0, length: statSync(path).size }
    const segment = { file, startMs: 0, durationMs, source: 'imported' as const }
    const { signal } = new AbortController()
    const raw = { path: folders.decodedSound(session), raw: 's16' }
    const before = statSync(raw.path).mtimeMs
    expect(await files.forEngine({ segment, place }, session, signal)).toEqual(raw)
    expect(statSync(raw.path).mtimeMs).toBe(before)

    await folders.forgetDecoded(session)
    expect(existsSync(raw.path)).toBe(false)
    expect(await files.forEngine({ segment, place }, session, signal)).toEqual(raw)
    expect(statSync(raw.path).size).toBe(2_000 * 32)
    // Cut off by a crash, it is not taken for the whole.
    truncateSync(raw.path, 10_000)
    await files.forEngine({ segment, place }, session, signal)
    expect(statSync(raw.path).size).toBe(2_000 * 32)

    // A recording that goes on needs the last of the disk more than this does.
    await folders.forgetDecoded(session)
    const full = new SoundFiles(folders, tool, twoSeconds, () => Promise.resolve(400 << 20))
    const refused = await full
      .forEngine({ segment, place }, session, signal)
      .catch((error: unknown) => error)
    expect(refused).toMatchObject({ why: 'disk' })
    const speech = hearer({} as never, {} as never)
    expect(speech.whatFailed(refused)).toEqual({ kind: 'failed', code: 'no-space' })

    const never: DecodeAac = () => Promise.reject(new DecodeError('failed'))
    await expect(
      opener(never).forEngine({ segment, place }, session, signal),
    ).rejects.toBeInstanceOf(DecodeError)
    expect(readdirSync(folders.dir(session)).sort()).toEqual(['audio', 'note.json'])
  })

  it('in Opus is read by the engine where it lies, also inside a note', async () => {
    const opus = readFileSync(fixture('other.opus'))
    const path = put('a.voicenote', Buffer.concat([Buffer.alloc(99, 1), opus, Buffer.alloc(9)]))
    const place = { path, at: 99, length: opus.length }
    const segment = {
      ...{ file: 'audio/0001.opus', startMs: 0, durationMs: 3_000 },
      source: 'imported' as const,
    }
    const { signal } = new AbortController()
    expect(await opener().forEngine({ segment, place }, 'a', signal)).toEqual(place)
  })
})

it('is not opened without the tool', async () => {
  const none = new SoundFiles(folders, '', twoSeconds)
  await expect(open(fixture('vbr.mp3'), none)).rejects.toMatchObject({ why: 'no-tool' })
})
