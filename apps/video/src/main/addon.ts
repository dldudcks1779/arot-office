/**
 * The video editor's own files, apart from the installer (decision 0254): the
 * editing kit and the media tools, in one pack the person adds in Settings.
 *
 *   <root>/<id>/        one pack, unpacked; `.ready` is written last
 *   <root>/<id>.pack    the pack while it is fetched (`.part`) and unpacked
 *
 * The app takes exactly the pack it was built for, named by size and hash in
 * apps/video/release.json. A newer app may want another one: the one here is
 * then of no use, and the person is told to get the new one.
 *
 * No Electron here: what it needs of the app is handed in.
 */
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { chmod, mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Transform, type TransformCallback } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createZstdDecompress } from 'node:zlib'
import type { VideoAddonFailure, VideoAddonState } from '../shared/addon'

/** A pack as release.json pins it. */
export interface VideoPack {
  url: string
  bytes: number
  sha256: string
  /** bytes it takes once unpacked */
  unpacked: number
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>

const READY = '.ready'
const BLOCK = 512
/** Windows lets go of a file a program just ran, or a scanner reads, a moment later */
const PATIENT = { recursive: true, force: true, maxRetries: 10, retryDelay: 200 } as const

const idOf = (pack: VideoPack): string => pack.sha256.slice(0, 16)
const sizeOf = (path: string): Promise<number> =>
  stat(path).then(
    (found) => found.size,
    () => 0,
  )

class Failure extends Error {
  constructor(
    readonly why: VideoAddonFailure,
    options?: ErrorOptions,
  ) {
    super(why, options)
  }
}

async function isPack(path: string, pack: VideoPack, signal: AbortSignal): Promise<boolean> {
  if ((await sizeOf(path)) !== pack.bytes) return false
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path, { signal })) hash.update(chunk as Buffer)
  return hash.digest('hex') === pack.sha256
}

/** Fetches the pack to `path`, going on with what an earlier try left. */
async function fetchPack(
  path: string,
  pack: VideoPack,
  {
    fetch,
    signal,
    onProgress,
  }: { fetch: Fetch; signal: AbortSignal; onProgress(done: number): void },
): Promise<void> {
  const part = `${path}.part`
  let have = await sizeOf(part)
  if (have > pack.bytes) have = 0
  if (have < pack.bytes) {
    const headers: Record<string, string> = have ? { Range: `bytes=${have}-` } : {}
    const response = await fetch(pack.url, { headers, signal, redirect: 'follow' })
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
    // a server that gives the whole file again is taken from its start
    if (response.status !== 206) have = 0
    const out = await open(part, have ? 'a' : 'w').catch((cause: unknown) => {
      throw new Failure('disk', { cause })
    })
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        signal.throwIfAborted()
        await out.write(chunk).catch((cause: unknown) => {
          throw new Failure('disk', { cause })
        })
        have += chunk.byteLength
        if (have > pack.bytes) break
        onProgress(have / pack.bytes)
      }
    } finally {
      await out.close()
    }
  }
  signal.throwIfAborted()
  if (have < pack.bytes) throw new Error('the connection ended early')
  if (!(await isPack(part, pack, signal))) {
    await rm(part, { force: true })
    throw new Error('the file is not the one expected')
  }
  await rename(part, path)
}

/** Writes the files of a tar (plain files, ustar names) under `dir` as it comes by. */
class Untar extends Transform {
  private rest = Buffer.alloc(0)
  private file: { out: Awaited<ReturnType<typeof open>>; left: number; pad: number } | null = null
  private ended = false

  constructor(
    private readonly dir: string,
    private readonly onBytes: (count: number) => void,
  ) {
    super()
  }

  override _transform(chunk: Buffer, _encoding: string, done: TransformCallback): void {
    this.unpack(chunk).then(
      () => done(),
      (error: Error) => done(error),
    )
  }

  override _flush(done: TransformCallback): void {
    done(this.ended && !this.file ? null : new Error('the pack ends in the middle'))
  }

  override _destroy(error: Error | null, done: (error?: Error | null) => void): void {
    const closing = this.file?.out.close() ?? Promise.resolve()
    void closing.catch(() => {}).then(() => done(error))
  }

  private async unpack(chunk: Buffer): Promise<void> {
    this.onBytes(chunk.length)
    let data = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk
    for (;;) {
      if (this.file) {
        const { out, left, pad } = this.file
        if (left) {
          const some = data.subarray(0, left)
          if (some.length) await out.writeFile(some)
          this.file.left -= some.length
          data = data.subarray(some.length)
          if (this.file.left) break
        }
        if (data.length < pad) break
        data = data.subarray(pad)
        this.file = null
        await out.close()
        continue
      }
      if (this.ended || data.length < BLOCK) break
      const header = data.subarray(0, BLOCK)
      data = data.subarray(BLOCK)
      if (header[0] === 0) this.ended = true
      else await this.begin(header)
    }
    this.rest = this.ended ? Buffer.alloc(0) : Buffer.from(data)
  }

  private async begin(header: Buffer): Promise<void> {
    const text = (from: number, length: number): string =>
      header.toString('utf8', from, from + length).replace(/\0.*$/s, '')
    const prefix = text(345, 155)
    const name = prefix ? `${prefix}/${text(0, 100)}` : text(0, 100)
    const size = parseInt(text(124, 12), 8)
    const plain = header[156] === 0x30 && Number.isSafeInteger(size)
    if (!plain || name.split('/').some((part) => /^\.{0,2}$|[\\:]/.test(part))) {
      throw new Error(`not a file of a pack: ${name}`)
    }
    const path = join(this.dir, ...name.split('/'))
    await mkdir(dirname(path), { recursive: true })
    const out = await open(path, 'w')
    this.file = { out, left: size, pad: (BLOCK - (size % BLOCK)) % BLOCK }
    if (process.platform !== 'win32' && parseInt(text(100, 8), 8) & 0o100) await chmod(path, 0o755)
  }
}

/** Unpacks a checked pack into `dir`. Only a folder that has everything gets its `.ready`. */
export async function unpackVideoPack(
  file: string,
  dir: string,
  { signal, onBytes = () => {} }: { signal?: AbortSignal; onBytes?: (count: number) => void } = {},
): Promise<void> {
  await rm(dir, PATIENT)
  await mkdir(dir, { recursive: true })
  await pipeline(createReadStream(file), createZstdDecompress(), new Untar(dir, onBytes), {
    signal,
  })
  await writeFile(join(dir, READY), '')
}

export interface VideoAddonParts {
  root: string
  /** the pack this app was built for; null: there is none for this computer */
  pack: VideoPack | null
  fetch: Fetch
  /** Whether a video is open now: its files cannot go. */
  inUse(): boolean
  /** Ends the programs that run from the pack. */
  release(): Promise<void>
  onChange(state: VideoAddonState): void
}

const megabytes = (bytes: number): number => Math.ceil(bytes / 1e6)

export class VideoAddon {
  private busy: { state: VideoAddonState; stop: AbortController | null } | null = null
  private failed: VideoAddonFailure | undefined

  constructor(private readonly parts: VideoAddonParts) {}

  /** Where the pack's files are, once all of them are. */
  dir(): string | null {
    const { pack, root } = this.parts
    if (!pack) return null
    const dir = join(root, idOf(pack))
    return existsSync(join(dir, READY)) ? dir : null
  }

  state(): VideoAddonState {
    if (this.busy) return this.busy.state
    const { pack } = this.parts
    if (!pack) return { kind: 'unavailable' }
    const failed = this.failed ? { failed: this.failed } : {}
    if (this.dir()) return { kind: 'ready', megabytes: megabytes(pack.unpacked), ...failed }
    const kind = this.others().length ? 'outdated' : 'none'
    return { kind, megabytes: megabytes(pack.bytes), ...failed }
  }

  /** Gets the pack and puts it in place. */
  add(): Promise<VideoAddonState> {
    return this.put(async (pack, path, signal) => {
      // a pack that was fetched but not unpacked is used, if it is still the right one
      if (!(await isPack(path, pack, signal))) {
        await fetchPack(path, pack, {
          fetch: this.parts.fetch,
          signal,
          onProgress: (done) => this.tell({ kind: 'getting', done }),
        })
      }
      return path
    })
  }

  /** Puts a pack in place that the person got another way (a computer without internet). */
  addFromFile(file: string): Promise<VideoAddonState> {
    return this.put(async (pack, _path, signal) => {
      this.tell({ kind: 'unpacking', done: 0 })
      if (!(await isPack(file, pack, signal))) throw new Failure('file')
      return file
    })
  }

  cancel(): void {
    this.busy?.stop?.abort()
  }

  /** Takes the pack away. Projects and settings are elsewhere and stay. */
  async remove(): Promise<VideoAddonState> {
    if (this.busy) return this.state()
    this.failed = this.parts.inUse() ? 'open' : undefined
    if (this.failed) return this.settle()
    this.busy = { state: { kind: 'removing' }, stop: null }
    this.parts.onChange(this.state())
    try {
      // without its mark it is gone, whatever else of it could not be deleted now
      const dir = this.dir()
      if (dir) await rm(join(dir, READY), { force: true })
      await this.parts.release()
      await rm(this.parts.root, PATIENT)
    } catch (error) {
      console.warn('[video] the add-on was not deleted whole:', error)
      this.failed = 'remove'
    }
    this.busy = null
    return this.settle()
  }

  private async put(
    get: (pack: VideoPack, path: string, signal: AbortSignal) => Promise<string>,
  ): Promise<VideoAddonState> {
    const { pack, root } = this.parts
    if (!pack || this.busy || this.dir()) return this.state()
    const stop = new AbortController()
    const { signal } = stop
    this.failed = undefined
    this.busy = { state: { kind: 'getting', done: 0 }, stop }
    this.parts.onChange(this.state())
    const dir = join(root, idOf(pack))
    const path = `${dir}.pack`
    let step: VideoAddonFailure = 'download'
    try {
      await mkdir(root, { recursive: true }).catch((cause: unknown) => {
        throw new Failure('disk', { cause })
      })
      const file = await get(pack, path, signal)
      step = 'disk'
      let written = 0
      this.tell({ kind: 'unpacking', done: 0 })
      await unpackVideoPack(file, dir, {
        signal,
        onBytes: (count) => {
          written += count
          this.tell({ kind: 'unpacking', done: Math.min(1, written / pack.unpacked) })
        },
      })
      // the packs of earlier versions, and the file this one came in
      for (const name of await readdir(root)) {
        if (name !== idOf(pack)) await rm(join(root, name), PATIENT).catch(() => {})
      }
    } catch (error) {
      if (!signal.aborted) {
        this.failed = error instanceof Failure ? error.why : step
        console.warn('[video] the add-on:', error)
      }
      // what was fetched stays and is gone on with; a half-unpacked folder does not
      await rm(dir, PATIENT).catch(() => {})
    }
    this.busy = null
    return this.settle()
  }

  /** whole packs here that this app cannot use */
  private others(): string[] {
    const { root, pack } = this.parts
    if (!existsSync(root)) return []
    return readdirSync(root).filter(
      (name) => pack && name !== idOf(pack) && existsSync(join(root, name, READY)),
    )
  }

  private tell(state: { kind: 'getting' | 'unpacking'; done: number }): void {
    if (!this.busy) return
    const before = this.busy.state
    this.busy.state = state
    const shown = (one: VideoAddonState): string =>
      `${one.kind} ${'done' in one ? Math.floor(one.done * 100) : ''}`
    if (shown(before) !== shown(state)) this.parts.onChange(state)
  }

  private settle(): VideoAddonState {
    const state = this.state()
    this.parts.onChange(state)
    return state
  }
}
