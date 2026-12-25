/**
 * A piece of the app's music, fetched the first time the person hears it or
 * puts it in a film (`apps/video/sounds/sounds.json`, `music[].file`). The
 * click is the asking: there is no question per piece.
 *
 * Only this process fetches; the editor's server and its page stay without
 * outside connections (host/guard.cjs) and ask for it (`fetchMusic`). A piece
 * comes only from the app's own release, by the address pinned beside it, and
 * is kept only when it has the size and SHA-256 pinned there: written to a
 * `.part` file first, and named once it is checked. What is kept is in the
 * music folder (`videoMusicDir()`), for every project, and not fetched again.
 */
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import { mkdir, open, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** Where every piece is fetched from: the app's releases on GitHub. */
export const MUSIC_RELEASE = 'https://github.com/pblsketch/ieumoffice/releases/download/'
const RELEASE = new URL(MUSIC_RELEASE)

/**
 * Whether `url` is a file of the app's releases: https, github.com itself (no other port, no user), and a path
 * under the releases' that, read as an address reads it, stays there (no `..`, written or escaped).
 */
export function isReleaseFile(url: string): boolean {
  let address: URL
  try {
    address = new URL(url)
  } catch {
    return false
  }
  if (address.protocol !== 'https:' || address.origin !== RELEASE.origin) return false
  if (address.username || address.password) return false
  const path = address.pathname
  if (!path.startsWith(RELEASE.pathname) || path.length === RELEASE.pathname.length) return false
  let read: string
  try {
    read = decodeURIComponent(path)
  } catch {
    return false
  }
  return !url.includes('..') && !read.split(/[/\\]/).includes('..')
}

/** A piece's file as sounds.json pins it. */
export interface MusicFile {
  url: string
  bytes: number
  sha256: string
}

/**
 * Why a piece is not here: not one of the list (`unknown`), an address that is
 * not the app's or that answered no (`refused`), no connection (`offline`), or
 * not the file pinned (`mismatch`). The page says the same for each.
 */
export type MusicFetchFailure = 'unknown' | 'refused' | 'offline' | 'mismatch'
export type MusicFetchResult = { ok: true } | { ok: false; reason: MusicFetchFailure }

const OK: MusicFetchResult = { ok: true }
const failed = (reason: MusicFetchFailure): MusicFetchResult => ({ ok: false, reason })

/** A piece's name in the list and in its folder: small letters, digits and dashes. */
const SLUG = /^[a-z0-9][a-z0-9-]*$/
const EXTENSION = '.ogg'
/** a slow line gets this long for a piece of a few megabytes */
const FETCH_MS = 3 * 60_000

/** The pieces of music sounds.json at `path` pins, by name; read once, when first asked. */
export function musicFilesIn(path: string): () => Map<string, MusicFile> {
  let files: Map<string, MusicFile> | null = null
  return () => {
    if (files) return files
    const list = JSON.parse(readFileSync(path, 'utf8')) as {
      music?: { slug?: unknown; file?: Partial<MusicFile> }[]
    }
    files = new Map()
    for (const { slug, file } of list.music ?? []) {
      if (typeof slug !== 'string' || !file) continue
      const { url, bytes, sha256 } = file
      if (typeof url !== 'string' || typeof bytes !== 'number' || typeof sha256 !== 'string')
        continue
      files.set(slug, { url, bytes, sha256 })
    }
    return files
  }
}

/**
 * A folder to take the pieces from instead of the release, by name
 * (`<slug>.ogg`): for a development run before the release is out, never for
 * an installed app. They are checked the same.
 */
export function musicSource({
  isPackaged,
  env,
}: {
  isPackaged: boolean
  env: Record<string, string | undefined>
}): string | null {
  return (!isPackaged && env.IEUM_VIDEO_MUSIC_FROM) || null
}

export interface MusicFetcherParts {
  /** the folder the pieces are kept in */
  dir: string
  files: () => Map<string, MusicFile>
  fetch: (url: string, init: RequestInit) => Promise<Response>
  /** a folder to take them from instead (`musicSource`) */
  from?: string | null
}

async function hashOf(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

/** Whether the piece pinned as `file` is at `path`; one there that is another file is taken away. */
async function isThere(path: string, file: MusicFile): Promise<boolean> {
  const found = await stat(path).catch(() => null)
  if (!found) return false
  if (found.isFile() && found.size === file.bytes && (await hashOf(path)) === file.sha256)
    return true
  await rm(path, { force: true, recursive: true })
  return false
}

/**
 * Writes what comes to `part`, no more than the file pinned can hold: whether
 * it is that file. A connection that breaks off throws.
 */
async function written(
  part: string,
  chunks: () => AsyncIterable<Uint8Array>,
  file: MusicFile,
): Promise<boolean> {
  const hash = createHash('sha256')
  let size = 0
  const out = await open(part, 'w')
  try {
    for await (const chunk of chunks()) {
      size += chunk.byteLength
      if (size > file.bytes) return false
      hash.update(chunk)
      await out.write(chunk)
    }
  } finally {
    await out.close()
  }
  return size === file.bytes && hash.digest('hex') === file.sha256
}

async function fetchOne(
  slug: string,
  file: MusicFile,
  { dir, fetch, from }: MusicFetcherParts,
): Promise<MusicFetchResult> {
  const path = join(dir, `${slug}${EXTENSION}`)
  if (await isThere(path, file)) return OK
  if (!from && !isReleaseFile(file.url)) return failed('refused')
  // opened only when it is read, so a file that is not there is a failure like any other
  let chunks: () => AsyncIterable<Uint8Array>
  /** the connection let go of, once what came is not wanted */
  let letGo = async (): Promise<void> => {}
  if (from) chunks = () => createReadStream(join(from, `${slug}${EXTENSION}`))
  else {
    let response: Response
    try {
      response = await fetch(file.url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(FETCH_MS),
      })
    } catch {
      return failed('offline')
    }
    if (!response.ok || !response.body) return failed('refused')
    const stream = response.body
    const body = stream as unknown as AsyncIterable<Uint8Array>
    chunks = () => body
    letGo = () => stream.cancel().catch(() => {})
  }
  await mkdir(dir, { recursive: true })
  const part = `${path}.part`
  let right: boolean
  try {
    right = await written(part, chunks, file)
  } catch {
    await letGo()
    await rm(part, { force: true })
    return failed('offline')
  }
  if (!right) {
    // more than the file pinned, or another file: nothing more of it is read
    await letGo()
    await rm(part, { force: true })
    return failed('mismatch')
  }
  await rename(part, path)
  return OK
}

/**
 * What fetches a piece by its name. Two asking for the same piece at once get
 * the one fetching; one asking for a piece that is here gets it at once.
 */
export function createMusicFetcher(
  parts: MusicFetcherParts,
): (slug: unknown) => Promise<MusicFetchResult> {
  const fetching = new Map<string, Promise<MusicFetchResult>>()
  return (slug) => {
    const file = typeof slug === 'string' && SLUG.test(slug) ? parts.files().get(slug) : undefined
    if (!file) return Promise.resolve(failed('unknown'))
    const name = slug as string
    const was = fetching.get(name)
    if (was) return was
    const job = fetchOne(name, file, parts)
      .catch(() => failed('offline'))
      .finally(() => fetching.delete(name))
    fetching.set(name, job)
    return job
  }
}
