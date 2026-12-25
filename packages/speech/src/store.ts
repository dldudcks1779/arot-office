/**
 * Keeps the models with the app's data: fetches them, takes a file the person
 * brought, says how large they are, deletes them.
 *
 * A file gets its name only once its size and hash are right, so a file that
 * has its name is the model.
 */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, rename, rm, stat, statfs, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import { SpeechError } from './error'
import { SPEECH_MODELS, type SpeechModel } from './models'

export type Fetch = (url: string, init: RequestInit) => Promise<Response>

export interface GetOptions {
  signal: AbortSignal
  /** from 0 to 1, over all the files asked for */
  onProgress?: (done: number) => void
}

interface Download {
  done: Promise<void>
  stop: AbortController
  bytes: number
  /** everybody who waits for it */
  watchers: Set<(bytes: number) => void>
}

const sizeOf = (path: string): Promise<number> =>
  stat(path).then(
    (found) => found.size,
    () => -1,
  )

/**
 * Left free beside a model. A recording may be going on, and one that finds the
 * disk full ends.
 */
const ROOM_TO_SPARE = 500 * 1024 * 1024

const roomOn = (dir: string): Promise<number> =>
  statfs(dir).then(
    ({ bavail, bsize }) => bavail * bsize,
    // Not every disk tells. Writing finds out.
    () => Infinity,
  )

const REMOVE = { force: true, maxRetries: 10, retryDelay: 100 }

export class ModelStore {
  private readonly downloads = new Map<string, Download>()
  private picking: Promise<unknown> = Promise.resolve()

  /**
   * @param dir where models are put
   * @param older where earlier versions of the app put them; they are used there
   */
  constructor(
    private readonly dir: string,
    private readonly older: readonly string[],
    private readonly fetch: Fetch,
    private readonly known: readonly SpeechModel[] = SPEECH_MODELS,
    private readonly room: (dir: string) => Promise<number> = roomOn,
  ) {}

  /** The file of a model, or null when it is not there. */
  async find(model: SpeechModel): Promise<string | null> {
    for (const path of this.placesOf(model)) {
      if ((await sizeOf(path)) === model.bytes) return path
    }
    return null
  }

  /** The ones that are not there. */
  async missing(models: readonly SpeechModel[]): Promise<SpeechModel[]> {
    const found = await Promise.all(models.map((model) => this.find(model)))
    return models.filter((_, i) => found[i] === null)
  }

  /** The bytes a model takes on the disk, with what a broken download left. */
  async sizeOnDisk(model: SpeechModel): Promise<number> {
    const sizes = await Promise.all(this.filesOf(model).map(sizeOf))
    return sizes.reduce((sum, size) => sum + Math.max(0, size), 0)
  }

  /**
   * Fetches what is missing. What an earlier try left is gone on with. Whoever
   * asks while a file is on its way waits for the same one, and it is given up
   * only when nobody waits any more.
   */
  async get(models: readonly SpeechModel[], { signal, onProgress }: GetOptions): Promise<void> {
    const missing = await this.missing(models)
    const all = missing.reduce((sum, model) => sum + model.bytes, 0)
    let before = 0
    for (const model of missing) {
      await this.getOne(model, signal, (bytes) => onProgress?.((before + bytes) / all))
      before += model.bytes
    }
  }

  /**
   * Takes a file the person has, for computers without the internet, and tells
   * which model it is. The file is copied; theirs stays.
   */
  takeFile(path: string, { signal, onProgress }: GetOptions): Promise<SpeechModel> {
    const taken = this.picking.then(async () => {
      signal.throwIfAborted()
      const size = await sizeOf(path)
      const alike = this.known.filter((model) => model.bytes === size)
      if (alike.length === 0) throw new SpeechError('wrong-file', 'this is not one of the models')
      const copy = join(this.dir, PICKED)
      try {
        await this.needRoom(size)
        const hash = createHash('sha256')
        const out = await open(copy, 'w')
        let have = 0
        try {
          for await (const chunk of createReadStream(path)) {
            signal.throwIfAborted()
            hash.update(chunk as Buffer)
            await writeAll(out, chunk as Buffer)
            have += (chunk as Buffer).length
            onProgress?.(have / size)
          }
        } finally {
          await out.close()
        }
        const sha256 = hash.digest('hex')
        const model = alike.find((one) => one.sha256 === sha256)
        if (!model) throw new SpeechError('wrong-file', 'this is not one of the models')
        if ((await this.find(model)) === null) await rename(copy, join(this.dir, model.file))
        return model
      } catch (error) {
        throw asSpeechError(error)
      } finally {
        await rm(copy, REMOVE)
      }
    })
    this.picking = taken.catch(() => {})
    return taken
  }

  /** Deletes models. Nothing may be using them (`Speech.removeModels` sees to it). */
  async remove(models: readonly SpeechModel[]): Promise<void> {
    for (const model of models) {
      const download = this.downloads.get(model.file)
      download?.stop.abort(new DOMException('The models are deleted', 'AbortError'))
      await download?.done.catch(() => {})
      for (const file of this.filesOf(model)) await rm(file, REMOVE)
    }
  }

  /** Makes the folder, and refuses what would leave the disk nearly full. */
  private async needRoom(bytes: number): Promise<void> {
    await mkdir(this.dir, { recursive: true })
    if (bytes > 0 && (await this.room(this.dir)) < bytes + ROOM_TO_SPARE) {
      throw new SpeechError('no-space', 'there is too little room for a model')
    }
  }

  private placesOf(model: SpeechModel): string[] {
    return [this.dir, ...this.older].map((dir) => join(dir, model.file))
  }

  private filesOf(model: SpeechModel): string[] {
    return this.placesOf(model).flatMap((path) => [path, `${path}.part`])
  }

  private async getOne(
    model: SpeechModel,
    signal: AbortSignal,
    watch: (bytes: number) => void,
  ): Promise<void> {
    signal.throwIfAborted()
    let download = this.downloads.get(model.file)
    while (download?.stop.signal.aborted) {
      await download.done.catch(() => {})
      signal.throwIfAborted()
      download = this.downloads.get(model.file)
    }
    const going = download ?? this.start(model)
    going.watchers.add(watch)
    watch(going.bytes)
    let leave = () => {}
    const left = new Promise<never>((_, reject) => {
      leave = () => reject(signal.reason as Error)
      signal.addEventListener('abort', leave, { once: true })
    })
    try {
      await Promise.race([going.done, left])
    } catch (error) {
      if (!signal.aborted) throw error
      going.watchers.delete(watch)
      if (going.watchers.size === 0) {
        going.stop.abort(signal.reason)
        await going.done.catch(() => {})
      }
      throw signal.reason
    } finally {
      signal.removeEventListener('abort', leave)
      going.watchers.delete(watch)
    }
  }

  private start(model: SpeechModel): Download {
    const download: Download = {
      done: Promise.resolve(),
      stop: new AbortController(),
      bytes: 0,
      watchers: new Set(),
    }
    download.done = this.download(model, download).finally(() => {
      this.downloads.delete(model.file)
    })
    this.downloads.set(model.file, download)
    return download
  }

  private async download(model: SpeechModel, going: Download): Promise<void> {
    const path = join(this.dir, model.file)
    const part = `${path}.part`
    const tell = (bytes: number) => {
      going.bytes = bytes
      for (const watch of going.watchers) watch(bytes)
    }
    try {
      await mkdir(this.dir, { recursive: true })
      if ((await sizeOf(part)) < 0) {
        for (const dir of this.older) {
          await rename(join(dir, `${model.file}.part`), part).catch(() => {})
        }
      }
      await this.needRoom(model.bytes - Math.max(0, await sizeOf(part)))
      const places = [model.url, model.mirror].filter((url) => url !== '')
      for (const [i, url] of places.entries()) {
        try {
          await fetchChecked(part, url, model, this.fetch, going.stop.signal, tell)
          break
        } catch (error) {
          // A place that does not answer, or answers with another file, leaves the next to try.
          const last = i === places.length - 1
          if (last || going.stop.signal.aborted || !isTriedElsewhere(error)) throw error
        }
      }
      await rename(part, path)
    } catch (error) {
      throw asSpeechError(error)
    }
  }
}

const PICKED = 'picked.part'

/**
 * Fetches a model from one place and checks it. A file that went on from bytes already there and is
 * not the right one is fetched once more from nothing: those bytes may have come from another place,
 * or be wrong themselves, and going on from them would fail for ever.
 */
async function fetchChecked(
  part: string,
  url: string,
  model: SpeechModel,
  fetch: Fetch,
  signal: AbortSignal,
  tell: (bytes: number) => void,
): Promise<void> {
  for (let again = false; ; again = true) {
    const wentOn = await fetchTo(part, url, model, fetch, signal, tell)
    if ((await hashOf(part, signal)) === model.sha256) return
    await rm(part, REMOVE)
    if (!wentOn || again) throw new SpeechError('wrong-file', 'the file is not the one expected')
  }
}

const isTriedElsewhere = (error: unknown): boolean =>
  error instanceof SpeechError && (error.code === 'connection' || error.code === 'wrong-file')

/** What the disk said, without the names of files its own message has. */
function asSpeechError(error: unknown): unknown {
  const { syscall, code } = (error ?? {}) as NodeJS.ErrnoException
  if (syscall === undefined) return error
  if (code === 'ENOSPC') return new SpeechError('no-space', 'the disk is full')
  return new SpeechError('storage', `a model could not be written or read (${code})`)
}

async function writeAll(out: FileHandle, bytes: Uint8Array): Promise<void> {
  for (let at = 0; at < bytes.length;) at += (await out.write(bytes, at)).bytesWritten
}

async function hashOf(path: string, signal: AbortSignal): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path, { signal })) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

/**
 * Adds what is missing of a file, and leaves what came when the connection breaks. Says whether what
 * is there now went on from bytes that were there before: not when the server gave the whole file.
 * One that came too long is left for the check.
 */
async function fetchTo(
  part: string,
  url: string,
  model: SpeechModel,
  fetch: Fetch,
  signal: AbortSignal,
  tell: (bytes: number) => void,
): Promise<boolean> {
  let have = Math.max(0, await sizeOf(part))
  if (have > model.bytes) {
    await rm(part, REMOVE)
    have = 0
  }
  tell(have)
  if (have === model.bytes) return true
  const broken = (why: string, cause?: unknown) => {
    signal.throwIfAborted()
    return new SpeechError('connection', why, { cause })
  }
  const headers: Record<string, string> = have > 0 ? { Range: `bytes=${have}-` } : {}
  const response = await fetch(url, { headers, signal, redirect: 'follow' }).catch((error) => {
    throw broken('no connection', error)
  })
  if (!response.ok || !response.body) throw broken(`HTTP ${response.status}`)
  // A server that gives the whole file again is taken from its start.
  if (response.status !== 206) have = 0
  const wentOn = have > 0
  const out = await open(part, have > 0 ? 'a' : 'w')
  const body = response.body.getReader()
  try {
    for (;;) {
      const { done, value } = await body.read().catch((error) => {
        throw broken('the connection ended early', error)
      })
      signal.throwIfAborted()
      if (done) break
      await writeAll(out, value)
      have += value.byteLength
      if (have > model.bytes) break
      tell(have)
    }
  } finally {
    await out.close()
    void body.cancel().catch(() => {})
  }
  if (have < model.bytes) throw broken('the connection ended early')
  return wentOn
}
