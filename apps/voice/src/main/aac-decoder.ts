/**
 * Decodes AAC with Chromium, in a page nobody sees. AAC is the one kind of sound
 * `ieum-voice-tool` cannot read.
 *
 * The page lies in a window that is never shown. Without any window Chromium
 * puts it to sleep after half a second. It is there only while it decodes, has a
 * session of its own in which it reaches nothing but its one sound, and is told
 * neither the name of the file nor where it lies.
 */
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import { BaseWindow, session, WebContentsView, type Session } from 'electron'
import { RENDERER_SCHEME } from '@genoffice/electron-utils/renderer-scheme'
import type { SoundPlace } from '@genoffice/voice-note'
import adts from '../decoder/adts.js?raw'
import decode from '../decoder/decode.js?raw'
import mp4 from '../decoder/mp4.js?raw'
import page from '../decoder/page.js?raw'

const HOST = 'decoder'
const FILES: Record<string, string> = {
  'page.js': page,
  'decode.js': decode,
  'mp4.js': mp4,
  'adts.js': adts,
}
const HTML = '<!doctype html><meta charset="utf-8"><script type="module" src="page.js"></script>'
/** A page that asks for nothing for so long is stuck. */
const SILENT_MS = 60_000

export type DecodeFailure = 'damaged' | 'no-decoder' | 'too-long' | 'failed'

export class DecodeError extends Error {
  constructor(readonly code: DecodeFailure) {
    super(`AAC: ${code}`)
    this.name = 'DecodeError'
  }
}

/** Where the samples go: one channel, 16 bits. */
export interface SampleSink {
  open(rate: number): void
  /** Comes back when there is room for more. */
  write(samples: Uint8Array): Promise<void>
}

export interface DecodeOrder {
  place: Required<SoundPlace>
  /** `aac`: bare frames */
  kind: 'mp4-aac' | 'aac'
  sink: SampleSink
  signal: AbortSignal
  /** How much of the file has been read, from 0 to 1. */
  onProgress?: (part: number) => void
}

export type DecodeAac = (order: DecodeOrder) => Promise<{ damaged: boolean }>

interface Job extends DecodeOrder {
  alive(): void
  done(result: { damaged: boolean }): void
  fail(error: Error): void
}

const jobs = new Map<string, Job>()
let made: Session | null = null

function decoderSession(): Session {
  if (made) return made
  const ses = session.fromPartition('ieum-voice-decoder')
  ses.protocol.handle(RENDERER_SCHEME, respond)
  ses.webRequest.onBeforeRequest(({ url }, callback) =>
    callback({ cancel: !url.startsWith(`${RENDERER_SCHEME}://${HOST}/`) }),
  )
  ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  return (made = ses)
}

const text = (body: string, type: string): Response =>
  new Response(body, { headers: { 'Content-Type': `${type}; charset=utf-8` } })
const empty = (status: number): Response => new Response(null, { status })

/** `/<job>/<what>` */
async function respond(request: Request): Promise<Response> {
  const [, id = '', what = ''] = new URL(request.url).pathname.split('/')
  const job = jobs.get(id)
  if (!job) return empty(404)
  job.alive()
  if (request.method === 'GET') {
    if (what === '') return text(HTML, 'text/html')
    if (what === 'sound') return soundOf(job, request)
    const file = FILES[what]
    return file === undefined ? empty(404) : text(file, 'text/javascript')
  }
  if (request.method !== 'POST') return empty(405)
  try {
    if (what === 'open') job.sink.open(Number(await request.text()))
    else if (what === 'samples') await job.sink.write(new Uint8Array(await request.arrayBuffer()))
    else if (what === 'done') finish(job, await request.text())
    else return empty(404)
  } catch (error) {
    job.fail(error as Error)
    return empty(500)
  }
  job.alive()
  return empty(204)
}

function finish(job: Job, said: string): void {
  const { damaged, error } = JSON.parse(said) as { damaged?: boolean; error?: string }
  if (error === undefined) return job.done({ damaged: damaged === true })
  const known = ['damaged', 'no-decoder', 'too-long'].includes(error)
  job.fail(new DecodeError(known ? (error as DecodeFailure) : 'failed'))
}

function soundOf({ place, onProgress }: Job, request: Request): Response {
  const match = /^bytes=(\d+)-(\d+)$/.exec(request.headers.get('range') ?? '')
  const [from, to] = [Number(match?.[1]), Number(match?.[2])]
  if (!match || from > to || to >= place.length) return empty(416)
  onProgress?.(from / place.length)
  const stream = createReadStream(place.path, { start: place.at + from, end: place.at + to })
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
    status: 206,
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(to - from + 1),
      'Content-Range': `bytes ${from}-${to}/${place.length}`,
    },
  })
}

export const decodeAac: DecodeAac = (order) => {
  const { signal, place, kind } = order
  if (signal.aborted) return Promise.reject(signal.reason as Error)
  const id = randomUUID()
  const view = new WebContentsView({
    webPreferences: {
      session: decoderSession(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // nobody sees it, and it is to go on all the same
      backgroundThrottling: false,
    },
  })
  // Not a `BrowserWindow`: whoever goes through those of the app does not meet it.
  const window = new BaseWindow({ show: false, focusable: false, skipTaskbar: true })
  window.contentView.addChildView(view)
  const { webContents: contents } = view
  let timer: NodeJS.Timeout | undefined
  const stop = new Promise<{ damaged: boolean }>((done, fail) => {
    const alive = (): void => {
      clearTimeout(timer)
      timer = setTimeout(() => fail(new DecodeError('failed')), SILENT_MS)
    }
    jobs.set(id, { ...order, alive, done, fail })
    alive()
    signal.addEventListener('abort', () => fail(signal.reason as Error), { once: true })
    contents.once('render-process-gone', () => fail(new DecodeError('failed')))
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    const query = new URLSearchParams({ kind, size: String(place.length) })
    contents
      .loadURL(`${RENDERER_SCHEME}://${HOST}/${id}/?${query}`)
      .catch(() => fail(new DecodeError('failed')))
  })
  return stop.finally(() => {
    clearTimeout(timer)
    jobs.delete(id)
    if (!contents.isDestroyed()) contents.close()
    if (!window.isDestroyed()) window.destroy()
  })
}
