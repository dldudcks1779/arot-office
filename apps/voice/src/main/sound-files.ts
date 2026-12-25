/**
 * Opens a sound file: makes a work folder of it that holds the sound, and the
 * same decoded for the speech engine. The file of the person is only read.
 *
 * A compressed sound goes into the note byte for byte. One that is not compressed,
 * that has pictures beside it, that is very large, or that has a hole in the
 * middle (nothing plays that in time) is compressed to be heard.
 * Nothing here holds a whole sound in memory.
 *
 * Until everything is there the folder says that it is being deleted: what a crash
 * leaves half made is tidied at the next start, and never shows up as a recording.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, stat, statfs } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import {
  newNoteId,
  type FolderNote,
  type NoteHost,
  type SoundPlace,
  type SoundToHear,
} from '@genoffice/voice-note'
import type { OpenSoundFailure } from '../shared/ipc'
import { DecodeError, type DecodeAac } from './aac-decoder'
import { VoiceToolError } from './voice-tool'
import type { WorkFolders } from './work-folders'

/** A larger one is compressed, so that the note stays one that can be opened. */
const LARGEST_AS_IT_IS = 400 << 20
/** Of the disk, beyond what the sound takes. */
const ROOM_TO_SPARE = 500 << 20
const SPEECH_BYTES_PER_MS = 32
/** Half a second: a length in a file is often rounded. */
const ABOUT = 500 * SPEECH_BYTES_PER_MS
const LOOK_EVERY_MS = 250
const MAX_MS = 24 * 3600 * 1000
/** The part of the progress that copying takes. */
const COPYING = 0.1

/** What `ieum-voice-tool probe` says (see native/core/src/formats). */
interface Info {
  format: Format
  durationMs: number | null
  needsPlatformDecoder: boolean
  video: boolean
  holes: boolean
}
type Format =
  'wav' | 'mp3' | 'flac' | 'ogg-vorbis' | 'ogg-opus' | 'webm-opus' | 'mp4-alac' | 'mp4-aac' | 'aac'

/** The ending a sound gets in a note: by what it is, whatever its name said. Null: it is compressed. */
const ENDINGS: Record<Format, string | null> = {
  wav: null,
  flac: null,
  // Chromium does not play it.
  'mp4-alac': null,
  mp3: 'mp3',
  'ogg-vorbis': 'ogg',
  'ogg-opus': 'opus',
  'webm-opus': 'webm',
  'mp4-aac': 'm4a',
  aac: 'aac',
}

/** Why a file was not opened. Names no file. */
export class OpenSoundError extends Error {
  constructor(readonly why: OpenSoundFailure) {
    super(`sound file: ${why}`)
    this.name = 'OpenSoundError'
  }
}

export interface Opened {
  session: string
  /** Part of the file could not be read. What could be is there. */
  damaged: boolean
}

interface Told {
  signal: AbortSignal
  /** From 0 to 1, or null when nobody can say. */
  onProgress?: (part: number | null) => void
}

interface Converted {
  durationMs: number
  damaged: boolean
}

/** Where the decoded sound goes. At least one of them. */
interface Outputs {
  speech: string
  opus?: string
}

const roomOn = (dir: string): Promise<number> =>
  statfs(dir).then(({ bavail, bsize }) => bavail * bsize)

export class SoundFiles {
  constructor(
    private readonly folders: WorkFolders,
    /** `ieum-voice-tool` */
    private readonly program: string,
    private readonly decodeAac: DecodeAac,
    /** Free bytes where this folder lies. */
    private readonly room = roomOn,
  ) {}

  /** Rejects with an `OpenSoundError`, or with the reason of `signal`. Then nothing is left. */
  async open(
    path: string,
    { language, signal, onProgress }: Told & { language: string },
  ): Promise<Opened> {
    if (this.program === '') throw new OpenSoundError('no-tool')
    try {
      const { size } = await stat(path).catch(() => {
        throw new OpenSoundError('gone')
      })
      if (size === 0) throw new OpenSoundError('empty')
      const place = { path, at: 0, length: size }
      const info = await this.probe(place, signal)
      if (info.durationMs === 0) throw new OpenSoundError('empty')
      if ((info.durationMs ?? 0) > MAX_MS) throw new OpenSoundError('too-long')
      const compress = size > LARGEST_AS_IT_IS || info.video || info.holes
      const ending = compress ? null : ENDINGS[info.format]
      await this.needRoom(ending === null ? 0 : size, info.durationMs ?? 0)
      return await this.take(place, info, ending, { language, signal, onProgress })
    } catch (error) {
      if (signal.aborted) throw signal.reason
      throw whyNot(error)
    }
  }

  private async take(
    place: Required<SoundPlace>,
    info: Info,
    ending: string | null,
    { language, signal, onProgress }: Told & { language: string },
  ): Promise<Opened> {
    const { folders } = this
    const note: FolderNote = {
      id: newNoteId(),
      kind: 'import',
      language,
      createdAt: new Date().toISOString(),
      savedPath: null,
    }
    const session = await folders.create({ ...note, gone: true })
    try {
      await mkdir(folders.file(session, 'audio'))
      const file = `audio/0001.${ending ?? 'opus'}`
      const sound = folders.file(session, ...file.split('/'))
      const speech = folders.decodedSound(session)
      const copied = ending === null ? 0 : COPYING
      if (ending !== null) {
        await copy(place, sound, signal, (part) => onProgress?.(part * COPYING))
      }
      // From the copy: the file may lie on a slow drive, and may change meanwhile.
      const { durationMs, damaged } = await this.convert(
        ending === null ? place : { ...place, path: sound },
        info,
        { speech, ...(ending === null && { opus: sound }) },
        {
          signal,
          onProgress: (part) => onProgress?.(part && copied + part * (1 - copied)),
        },
      )
      signal.throwIfAborted()
      const audio = [{ file, durationMs, originalName: basename(place.path) }]
      folders.writeNote(session, { ...note, audio })
      return { session, damaged }
    } catch (error) {
      await folders.discard(session).catch(() => {})
      throw error
    }
  }

  /**
   * A sound that was opened, for the engine: the numbers it was decoded to, made
   * again when they are gone. They lie in `folder`.
   */
  async forEngine(
    { segment, place }: Parameters<NoteHost['soundForEngine']>[0],
    folder: string,
    signal: AbortSignal,
  ): Promise<SoundPlace & Pick<SoundToHear, 'raw'>> {
    // Only the first sound of a note was opened so far; another needs a file of its own.
    const which = segment.startMs === 0 ? '' : basename(segment.file, extname(segment.file))
    const path = this.folders.decodedSound(folder, which)
    const there = await stat(path).catch(() => null)
    if (there && Math.abs(there.size - segment.durationMs * SPEECH_BYTES_PER_MS) <= ABOUT) {
      return { path, raw: 's16' }
    }
    const info = await this.probe(place, signal)
    // The tool finds its way in these at once.
    if (info.format === 'ogg-opus') return place
    await this.needRoom(0, segment.durationMs)
    // Under another name first: what is there under this one is whole.
    const half = this.folders.decodedSound(folder, randomUUID())
    try {
      await this.convert(place, info, { speech: half }, { signal })
      await rename(half, path)
    } catch (error) {
      await this.folders.forgetDecoded(folder, half).catch(() => {})
      throw error
    }
    return { path, raw: 's16' }
  }

  private async probe(place: SoundPlace, signal: AbortSignal): Promise<Info> {
    return (await this.run(['probe', ...inputOf(place)], signal).answer) as Info
  }

  private async convert(
    place: Required<SoundPlace>,
    info: Info,
    { speech, opus }: Outputs,
    { signal, onProgress }: Told,
  ): Promise<Converted> {
    const to = ['--speech', speech, ...(opus === undefined ? [] : ['--opus', opus])]
    if (info.needsPlatformDecoder) {
      const kind = info.format === 'aac' ? 'aac' : 'mp4-aac'
      return this.convertAac({ place, kind, signal, onProgress }, to)
    }
    // The tool says nothing on the way, but what it writes grows.
    const whole = (info.durationMs ?? 0) * SPEECH_BYTES_PER_MS
    const look = setInterval(() => {
      if (whole === 0) return onProgress?.(null)
      stat(speech).then(
        ({ size }) => onProgress?.(Math.min(1, size / whole)),
        () => {},
      )
    }, LOOK_EVERY_MS)
    try {
      return (await this.run(['convert', ...inputOf(place), ...to], signal).answer) as Converted
    } finally {
      clearInterval(look)
    }
  }

  private async convertAac(
    order: Omit<Parameters<DecodeAac>[0], 'sink'>,
    to: string[],
  ): Promise<Converted> {
    let tool: Running | null = null
    // When one of the two gives up, the other one stops.
    const stop = new AbortController()
    const signal = AbortSignal.any([order.signal, stop.signal])
    try {
      const { damaged } = await this.decodeAac({
        ...order,
        signal,
        sink: {
          open: (rate) => {
            if (tool || !Number.isInteger(rate)) throw new OpenSoundError('failed')
            const pcm = ['--pcm', 's16', '--rate', String(rate), '--channels', '1']
            tool = this.run(['convert', ...pcm, ...to], signal)
            tool.answer.catch((error) => stop.abort(error))
          },
          write: (samples) => {
            if (!tool) throw new OpenSoundError('failed')
            return tool.write(samples)
          },
        },
      })
      if (!tool) throw new OpenSoundError('damaged')
      const answer = (await (tool as Running).end()) as Converted
      return { ...answer, damaged }
    } catch (error) {
      stop.abort(error)
      await (tool as Running | null)?.answer.catch(() => {})
      throw error
    }
  }

  private run(args: readonly string[], signal: AbortSignal): Running {
    return new Running(this.program, args, signal)
  }

  /** A recording may be going on, and one that finds the disk full ends. */
  private async needRoom(bytes: number, durationMs: number): Promise<void> {
    await mkdir(this.folders.home, { recursive: true })
    const need = bytes + durationMs * SPEECH_BYTES_PER_MS + ROOM_TO_SPARE
    if ((await this.room(this.folders.home)) < need) throw new OpenSoundError('disk')
  }
}

const inputOf = ({ path, at, length }: SoundPlace): string[] => [
  ...['--in', path],
  ...(at === undefined || length === undefined ? [] : ['--at', `${at}`, '--len', `${length}`]),
]

/** One run of the tool that can be ended, and fed. It takes away what it did not finish. */
class Running {
  readonly answer: Promise<unknown>
  private readonly child

  constructor(program: string, args: readonly string[], signal: AbortSignal) {
    const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    this.child = child
    // Closed without a word it is told by its end.
    child.stdin.on('error', () => {})
    let said = ''
    let failed = ''
    child.stdout.setEncoding('utf8').on('data', (text: string) => (said += text))
    child.stderr.setEncoding('utf8').on('data', (text: string) => (failed += text))
    // Killed, it could not take its files away; a closed input it takes for the end.
    const end = (): void => void child.kill()
    if (signal.aborted) end()
    signal.addEventListener('abort', end, { once: true })
    this.answer = new Promise((resolve, reject) => {
      child.once('error', () => reject(new VoiceToolError('missing')))
      child.once('close', (code) => {
        signal.removeEventListener('abort', end)
        if (signal.aborted) return reject(signal.reason as Error)
        try {
          if (code === 0) return resolve(JSON.parse(said))
          reject(new VoiceToolError((JSON.parse(failed) as { error: string }).error))
        } catch {
          reject(new VoiceToolError('internal'))
        }
      })
    })
    this.answer.catch(() => {})
  }

  async write(samples: Uint8Array): Promise<void> {
    const { stdin } = this.child
    if (stdin.write(samples)) return
    await Promise.race([
      new Promise<void>((resolve) => stdin.once('drain', resolve)),
      this.answer.then(() => {}),
    ])
  }

  end(): Promise<unknown> {
    this.child.stdin.end()
    return this.answer
  }
}

async function copy(
  { path, length }: Required<SoundPlace>,
  to: string,
  signal: AbortSignal,
  onProgress: (part: number) => void,
): Promise<void> {
  const from = createReadStream(path, { highWaterMark: 1 << 20 })
  let done = 0
  from.on('data', (piece) => onProgress((done += piece.length) / length))
  await pipeline(from, createWriteStream(to, { flags: 'wx', flush: true }), { signal })
}

const FAILURES: Record<string, OpenSoundFailure> = {
  amr: 'amr',
  unsupported: 'unsupported',
  damaged: 'damaged',
  'too-long': 'too-long',
  missing: 'no-tool',
  'no-decoder': 'no-decoder',
}

function whyNot(error: unknown): OpenSoundError {
  if (error instanceof OpenSoundError) return error
  if (error instanceof VoiceToolError || error instanceof DecodeError) {
    return new OpenSoundError(FAILURES[error.code] ?? 'failed')
  }
  const { code } = error as NodeJS.ErrnoException
  return new OpenSoundError(code === 'ENOSPC' ? 'disk' : 'failed')
}
