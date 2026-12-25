// @vitest-environment node
// A piece of the app's music, fetched by the app the first time it is heard or
// put in (src/main/music-fetch.ts): kept only when it is the file pinned in
// sounds.json, once for every project, and fetched once however often it is asked.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMusicFetcher,
  MUSIC_RELEASE,
  musicFilesIn,
  musicSource,
  type MusicFile,
} from '../src/main/music-fetch'

const TUNE = Buffer.alloc(40_000, 'la ')
const file = (bytes = TUNE, url = `${MUSIC_RELEASE}video-music-1/tune.ogg`): MusicFile => ({
  url,
  bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
})

let dir = ''
let music = ''
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'video-music-'))
  music = join(dir, 'sounds')
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(dir, { recursive: true, force: true })
})

/** a server that sends `bytes`, in two pieces */
const serves = (bytes: Buffer) =>
  vi.fn(async () => {
    const half = Math.floor(bytes.length / 2)
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(bytes.subarray(0, half)))
        controller.enqueue(new Uint8Array(bytes.subarray(half)))
        controller.close()
      },
    })
    return new Response(body)
  })

const fetcherOf = (
  fetch: (url: string, init: RequestInit) => Promise<Response>,
  files: Record<string, MusicFile> = { tune: file() },
  from: string | null = null,
) => createMusicFetcher({ dir: music, files: () => new Map(Object.entries(files)), fetch, from })

const kept = () => (existsSync(music) ? readdirSync(music) : [])

describe('fetching a piece of music', () => {
  it('keeps the file pinned for it under its name, from the address pinned for it', async () => {
    const fetch = serves(TUNE)
    expect(await fetcherOf(fetch)('tune')).toEqual({ ok: true })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0]![0]).toBe(`${MUSIC_RELEASE}video-music-1/tune.ogg`)
    expect(readFileSync(join(music, 'tune.ogg')).equals(TUNE)).toBe(true)
    expect(kept()).toEqual(['tune.ogg'])
  })

  it('does not fetch again what is here', async () => {
    const fetch = serves(TUNE)
    const fetchMusic = fetcherOf(fetch)
    await fetchMusic('tune')
    expect(await fetchMusic('tune')).toEqual({ ok: true })
    expect(await fetcherOf(fetch)('tune')).toEqual({ ok: true })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('fetches once for two asking at once', async () => {
    let send: (response: Response) => void = () => {}
    const fetch = vi.fn(() => new Promise<Response>((resolve) => (send = resolve)))
    const fetchMusic = fetcherOf(fetch)
    const both = Promise.all([fetchMusic('tune'), fetchMusic('tune')])
    await new Promise((later) => setTimeout(later, 10))
    send(new Response(new Uint8Array(TUNE)))
    expect(await both).toEqual([{ ok: true }, { ok: true }])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps no file of another size', async () => {
    const result = await fetcherOf(serves(TUNE.subarray(0, 1000)))('tune')
    expect(result).toEqual({ ok: false, reason: 'mismatch' })
    expect(kept()).toEqual([])
    const longer = await fetcherOf(serves(Buffer.concat([TUNE, TUNE])))('tune')
    expect(longer).toEqual({ ok: false, reason: 'mismatch' })
    expect(kept()).toEqual([])
  })

  it('keeps no file of the same size that is another one', async () => {
    const other = Buffer.alloc(TUNE.length, 'lo ')
    expect(await fetcherOf(serves(other))('tune')).toEqual({ ok: false, reason: 'mismatch' })
    expect(kept()).toEqual([])
  })

  it('takes away a file in its place that is not the one pinned, and fetches it', async () => {
    await mkdir(music, { recursive: true })
    await writeFile(join(music, 'tune.ogg'), Buffer.alloc(TUNE.length, 'x'))
    const fetch = serves(TUNE)
    expect(await fetcherOf(fetch)('tune')).toEqual({ ok: true })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(readFileSync(join(music, 'tune.ogg')).equals(TUNE)).toBe(true)
  })

  it('says it could not reach the address, and keeps nothing', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    expect(await fetcherOf(fetch)('tune')).toEqual({ ok: false, reason: 'offline' })
    expect(kept()).toEqual([])
  })

  it('says a connection that broke off could not reach it, and keeps nothing', async () => {
    const fetch = vi.fn(async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(TUNE.subarray(0, 100)))
          controller.error(new Error('reset'))
        },
      })
      return new Response(body)
    })
    expect(await fetcherOf(fetch)('tune')).toEqual({ ok: false, reason: 'offline' })
    expect(kept()).toEqual([])
  })

  it('says the address refused it, and keeps nothing', async () => {
    const fetch = vi.fn(async () => new Response('no', { status: 404 }))
    expect(await fetcherOf(fetch)('tune')).toEqual({ ok: false, reason: 'refused' })
    expect(kept()).toEqual([])
  })

  it('reaches no address but the release of the app', async () => {
    const fetch = serves(TUNE)
    const elsewhere = { tune: file(TUNE, 'https://example.org/tune.ogg') }
    expect(await fetcherOf(fetch, elsewhere)('tune')).toEqual({ ok: false, reason: 'refused' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('reaches nothing that only looks like the release of the app', async () => {
    const fetch = serves(TUNE)
    for (const url of [
      `${MUSIC_RELEASE}../../other/releases/download/x/tune.ogg`,
      `${MUSIC_RELEASE}video-music-1/%2e%2e/%2e%2e/tune.ogg`,
      `${MUSIC_RELEASE}video-music-1/..%2f..%2ftune.ogg`,
      'https://github.com.example.org/pblsketch/ieumoffice/releases/download/v/tune.ogg',
      'https://someone@github.com/pblsketch/ieumoffice/releases/download/v/tune.ogg',
      'http://github.com/pblsketch/ieumoffice/releases/download/v/tune.ogg',
      'https://github.com:8443/pblsketch/ieumoffice/releases/download/v/tune.ogg',
      'https://github.com/pblsketch/ieumoffice/releases/download',
      'not an address',
    ]) {
      const result = await fetcherOf(fetch, { tune: file(TUNE, url) })('tune')
      expect(result, url).toEqual({ ok: false, reason: 'refused' })
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('lets go of a body longer than the file pinned at once', async () => {
    const cancel = vi.fn(async () => {})
    let sent = 0
    // a body that would go on for ever: the fetch stops reading it and tells it to stop sending
    const body = {
      cancel,
      async *[Symbol.asyncIterator]() {
        for (;;) {
          sent++
          yield new Uint8Array(TUNE.subarray(0, 30_000))
        }
      },
    }
    const fetch = vi.fn(async () => ({ ok: true, body }) as unknown as Response)
    expect(await fetcherOf(fetch)('tune')).toEqual({ ok: false, reason: 'mismatch' })
    expect(cancel).toHaveBeenCalled()
    expect(sent).toBeLessThan(5)
    expect(kept()).toEqual([])
  })

  it('fetches nothing that is not listed, nor by a name that is no name', async () => {
    const fetch = serves(TUNE)
    const fetchMusic = fetcherOf(fetch)
    for (const slug of ['other', '../tune', 'tune.ogg', 'Tune', '', 7, null]) {
      expect(await fetchMusic(slug), String(slug)).toEqual({ ok: false, reason: 'unknown' })
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('takes it from a folder instead, where one is given, checked the same', async () => {
    const folder = join(dir, 'release')
    await mkdir(folder)
    await writeFile(join(folder, 'tune.ogg'), TUNE)
    await writeFile(join(folder, 'wrong.ogg'), Buffer.alloc(TUNE.length, 'x'))
    const fetch = serves(TUNE)
    const files = { tune: file(), wrong: file(), gone: file() }
    const fetchMusic = fetcherOf(fetch, files, folder)
    expect(await fetchMusic('tune')).toEqual({ ok: true })
    expect(await fetchMusic('wrong')).toEqual({ ok: false, reason: 'mismatch' })
    expect(await fetchMusic('gone')).toEqual({ ok: false, reason: 'offline' })
    expect(fetch).not.toHaveBeenCalled()
    expect(kept()).toEqual(['tune.ogg'])
  })
})

describe('where music is taken from', () => {
  it('is a folder named for a development run only', () => {
    const env = { IEUM_VIDEO_MUSIC_FROM: 'F:/release' }
    expect(musicSource({ isPackaged: false, env })).toBe('F:/release')
    expect(musicSource({ isPackaged: true, env })).toBeNull()
    expect(musicSource({ isPackaged: false, env: {} })).toBeNull()
  })

  it("is the address sounds.json pins for each piece, on the app's own release", () => {
    const files = musicFilesIn(join(__dirname, '..', 'sounds', 'sounds.json'))()
    expect(files.size).toBe(10)
    for (const [slug, pinned] of files) {
      expect(pinned.url, slug).toBe(`${MUSIC_RELEASE}video-music-1/${slug}.ogg`)
      expect(pinned.sha256, slug).toMatch(/^[0-9a-f]{64}$/)
      expect(pinned.bytes, slug).toBeGreaterThan(0)
    }
  })
})
