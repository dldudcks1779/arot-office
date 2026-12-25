/**
 * Gives the page the sound of its note, in ranges and straight from where it
 * lies. An address holds a number nobody can guess and never a path, and works
 * only in the session of voice notes.
 */
import type { SoundPlace } from '@genoffice/voice-note'
import { randomUUID } from 'node:crypto'
import { extname } from 'node:path'
import { RENDERER_SCHEME } from '@genoffice/electron-utils/renderer-scheme'
import type { PlayableSound } from '../shared/ipc'
import { FileBytes } from './note-file'
import type { NoteDoc } from './note-doc'
import type { VoiceTool } from './voice-tool'

const FOLDER = '/sound/'
const PIECE_BYTES = 1 << 18

const TYPES: Record<string, string> = {
  '.opus': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.webm': 'audio/webm',
}

interface Served {
  doc: NoteDoc
  file: string
  head: Promise<Uint8Array> | null
}

export class SoundServer {
  private readonly served = new Map<string, Served>()

  /** @param scratch a folder for files that are gone a moment later */
  constructor(
    private readonly tool: VoiceTool,
    private readonly scratch: string,
  ) {}

  /** A sound keeps its address when the note is saved, so what is playing plays on. */
  addresses(doc: NoteDoc): PlayableSound[] {
    return doc.sounds().map(({ segment: { file, startMs, durationMs }, place }) => {
      let id = [...this.served].find(([, one]) => one.doc === doc && one.file === file)?.[0]
      if (!id) {
        id = randomUUID()
        this.served.set(id, { doc, file, head: null })
      }
      const url = place ? `${RENDERER_SCHEME}://voice${FOLDER}${id}` : null
      return { file, startMs, durationMs, url }
    })
  }

  forget(doc: NoteDoc): void {
    for (const [id, one] of this.served) if (one.doc === doc) this.served.delete(id)
  }

  /** null: the request is not for a sound. */
  async respond(request: Request): Promise<Response | null> {
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith(FOLDER)) return null
    const one = this.served.get(pathname.slice(FOLDER.length))
    const place = one && placeOf(one)
    if (!one || !place) return new Response(null, { status: 404 })

    const extension = extname(one.file).toLowerCase()
    let type = TYPES[extension] ?? 'application/octet-stream'
    let head: Uint8Array = new Uint8Array(0)
    if (extension === '.mp3') {
      // Chromium finds a time in an mp3 only roughly. Behind the header of an MP4
      // it finds it exactly; the bytes of the mp3 stay what they are.
      one.head ??= this.tool.mp3Head(place, this.scratch)
      const made = await one.head.catch(() => null)
      if (made) [head, type] = [made, 'audio/mp4']
    }

    const size = head.length + place.length
    const range = readRange(request.headers.get('range'), size)
    if (range === 'bad') {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    }
    const { start, end } = range ?? { start: 0, end: size }
    // The whole of what was asked for. Cut short, Chromium takes it for the end of the file.
    const headers: Record<string, string> = {
      'Content-Type': type,
      'Content-Length': String(end - start),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      ...(range && { 'Content-Range': `bytes ${start}-${end - 1}/${size}` }),
    }
    const body = request.method === 'HEAD' ? null : streamOf(one, head, start, end)
    return new Response(body, { status: range ? 206 : 200, headers })
  }
}

const placeOf = ({ doc, file }: Served): Required<SoundPlace> | null =>
  doc.sounds().find(({ segment }) => segment.file === file)?.place ?? null

/** Asks for the place again with every piece: a save may have moved the sound meanwhile. */
function streamOf(
  one: Served,
  head: Uint8Array,
  start: number,
  end: number,
): ReadableStream<Uint8Array> {
  let at = start
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (at >= end) return controller.close()
        let piece: Uint8Array
        if (at < head.length) {
          piece = head.slice(at, Math.min(head.length, end))
        } else {
          const place = placeOf(one)
          if (!place) throw new Error('the sound is gone')
          const from = place.at + at - head.length
          const until = place.at + Math.min(at + PIECE_BYTES, end) - head.length
          piece = await new FileBytes(place.path, until).read(from, until)
          if (piece.length === 0) throw new Error('the sound ended early')
        }
        at += piece.length
        controller.enqueue(piece)
      },
    },
    { highWaterMark: 1 },
  )
}

function readRange(
  header: string | null,
  size: number,
): { start: number; end: number } | 'bad' | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  if (!match || (match[1] === '' && match[2] === '')) return null
  const [first, last] = [match[1]!, match[2]!]
  const start = first === '' ? Math.max(0, size - Number(last)) : Number(first)
  const end = first === '' || last === '' ? size : Math.min(size, Number(last) + 1)
  return start < end ? { start, end } : 'bad'
}
