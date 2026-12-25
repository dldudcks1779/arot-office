// @vitest-environment node
// The video editor as a person adds it (decision 0254): fetched or from a file,
// checked, unpacked whole or not at all, replaced by a newer one, deleted.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  VideoAddon,
  unpackVideoPack,
  type VideoAddonParts,
  type VideoPack,
} from '../src/main/addon'
import { createLinger } from '../src/main/linger'
import type { VideoAddonState } from '../src/shared/addon'
import release from '../release.json'
// @ts-expect-error plain JavaScript of the build, without types
import { tarOf } from '../../../vendor/video-kit/pack.mjs'

const LONG = `kit/${'folder-of-the-kit/'.repeat(6)}a-file-with-a-long-name.mjs`
const FILES = [
  { path: LONG, bytes: Buffer.from('long') },
  { path: 'kit/empty.txt', bytes: Buffer.alloc(0) },
  { path: 'kit/block.bin', bytes: Buffer.alloc(512, 7) },
  { path: 'ffmpeg/bin/ffmpeg.exe', bytes: Buffer.alloc(300_001, 'media '), runs: true },
]

function packed(files = FILES): { bytes: Buffer; pack: VideoPack } {
  const tar = tarOf(files) as Buffer
  const bytes = zstdCompressSync(tar)
  return {
    bytes,
    pack: {
      url: 'https://example.org/video.tar.zst',
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      unpacked: tar.length,
    },
  }
}

let dir = ''
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'video-addon-'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(dir, { recursive: true, force: true })
})

/** a server that has `bytes`, and honors a range when `ranges` */
const serves = (bytes: Buffer, ranges = true) =>
  vi.fn(async (_url: string, init: RequestInit) => {
    const from = /bytes=(\d+)-/.exec((init.headers as Record<string, string>).Range ?? '')?.[1]
    return from && ranges
      ? new Response(new Uint8Array(bytes.subarray(Number(from))), { status: 206 })
      : new Response(new Uint8Array(bytes))
  })

function make(parts: Partial<VideoAddonParts> & { pack: VideoPack | null }) {
  const told: VideoAddonState[] = []
  const addon = new VideoAddon({
    root: join(dir, 'addon'),
    fetch: serves(Buffer.alloc(0)),
    inUse: () => false,
    release: async () => {},
    onChange: (state) => told.push(state),
    ...parts,
  })
  return { addon, told }
}

describe('adding the video editor', () => {
  it('fetches the pack, puts every file in place and keeps nothing else', async () => {
    const { bytes, pack } = packed()
    const { addon, told } = make({ pack, fetch: serves(bytes) })
    expect(addon.state()).toEqual({ kind: 'none', megabytes: 1 })
    expect(addon.dir()).toBeNull()

    expect((await addon.add()).kind).toBe('ready')
    const at = addon.dir()!
    for (const file of FILES) expect(await readFile(join(at, file.path))).toEqual(file.bytes)
    expect(readdirSync(join(dir, 'addon'))).toEqual([pack.sha256.slice(0, 16)])
    const kinds = told.map(({ kind }) => kind)
    expect([...new Set(kinds)]).toEqual(['getting', 'unpacking', 'ready'])
  })

  it('goes on where an earlier try stopped', async () => {
    const { bytes, pack } = packed()
    const broken = vi.fn(async () => new Response(new Uint8Array(bytes.subarray(0, 100))))
    const first = make({ pack, fetch: broken })
    expect(await first.addon.add()).toMatchObject({ kind: 'none', failed: 'download' })

    const fetch = serves(bytes)
    expect((await make({ pack, fetch }).addon.add()).kind).toBe('ready')
    expect(fetch.mock.calls[0]![1].headers).toEqual({ Range: 'bytes=100-' })
  })

  it('starts over when the server sends the whole file again', async () => {
    const { bytes, pack } = packed()
    await mkdir(join(dir, 'addon'))
    const part = join(dir, 'addon', `${pack.sha256.slice(0, 16)}.pack.part`)
    await writeFile(part, bytes.subarray(0, 50))
    expect((await make({ pack, fetch: serves(bytes, false) }).addon.add()).kind).toBe('ready')
  })

  it('does not use a file that is another one, and does not go on with it', async () => {
    const { bytes, pack } = packed()
    const other = Buffer.from(bytes)
    other[40]! ^= 1
    const { addon } = make({ pack, fetch: serves(other) })
    expect(await addon.add()).toMatchObject({ kind: 'none', failed: 'download' })
    expect(addon.dir()).toBeNull()
    expect(readdirSync(join(dir, 'addon'))).toEqual([])
  })

  it('stops when the person cancels, without calling it a failure', async () => {
    const { bytes, pack } = packed()
    const { addon } = make({
      pack,
      fetch: async (url, init) => {
        addon.cancel()
        return serves(bytes)(url, init)
      },
    })
    expect(await addon.add()).toEqual({ kind: 'none', megabytes: 1 })
    expect(addon.dir()).toBeNull()
  })

  it('takes a file the person got another way, and only the right one', async () => {
    const { bytes, pack } = packed()
    const file = join(dir, 'from-a-stick.tar.zst')
    await writeFile(file, bytes.subarray(1))
    const fetch = serves(bytes)
    const { addon } = make({ pack, fetch })
    expect(await addon.addFromFile(file)).toMatchObject({ kind: 'none', failed: 'file' })
    await writeFile(file, bytes)
    expect((await addon.addFromFile(file)).kind).toBe('ready')
    expect(fetch).not.toHaveBeenCalled()
    expect(existsSync(file)).toBe(true)
  })

  it('tells that a newer app wants another pack, and replaces the old one', async () => {
    const old = packed([{ path: 'kit/old.txt', bytes: Buffer.from('old') }])
    await make({ pack: old.pack, fetch: serves(old.bytes) }).addon.add()
    const { bytes, pack } = packed()
    const { addon } = make({ pack, fetch: serves(bytes) })
    expect(addon.state().kind).toBe('outdated')
    expect(addon.dir()).toBeNull()
    expect((await addon.add()).kind).toBe('ready')
    expect(readdirSync(join(dir, 'addon'))).toEqual([pack.sha256.slice(0, 16)])
  })

  it('offers nothing where there is no pack for the computer', async () => {
    const { addon } = make({ pack: null })
    expect(await addon.add()).toEqual({ kind: 'unavailable' })
    expect(existsSync(join(dir, 'addon'))).toBe(false)
  })
})

describe('deleting it', () => {
  it('waits for the open videos, then ends what runs and takes the files', async () => {
    const { bytes, pack } = packed()
    let open = true
    const release = vi.fn(async () => {})
    const { addon } = make({ pack, fetch: serves(bytes), inUse: () => open, release })
    await addon.add()
    expect(await addon.remove()).toMatchObject({ kind: 'ready', failed: 'open' })
    expect(release).not.toHaveBeenCalled()
    open = false
    expect(await addon.remove()).toEqual({ kind: 'none', megabytes: 1 })
    expect(release).toHaveBeenCalledOnce()
    expect(existsSync(join(dir, 'addon'))).toBe(false)
  })
})

describe('a pack', () => {
  const unpack = async (tar: Buffer) => {
    const file = join(dir, 'p')
    await writeFile(file, zstdCompressSync(tar))
    await unpackVideoPack(file, join(dir, 'out'))
  }

  it.each(['../out.txt', 'kit/../../out.txt', '/out.txt', 'C:/out.txt', 'kit\\out.txt'])(
    'writes nothing outside its folder: %s',
    async (path) => {
      await expect(unpack(tarOf([{ path, bytes: Buffer.from('x') }]))).rejects.toThrow(
        'not a file of a pack',
      )
      expect(existsSync(join(dir, 'out', '.ready'))).toBe(false)
    },
  )

  it('that ends early does not count as there', async () => {
    const tar = tarOf(FILES) as Buffer
    await expect(unpack(tar.subarray(0, 2000))).rejects.toThrow('ends in the middle')
    expect(existsSync(join(dir, 'out', '.ready'))).toBe(false)
  })

  it('is named in release.json by address, size and hash once the editor is released', () => {
    const packs = Object.entries(release.packs as Record<string, VideoPack>)
    if (release.released) expect(packs.length).toBeGreaterThan(0)
    for (const [platform, pack] of packs) {
      expect(platform).toMatch(/^(win32|darwin|linux)-(x64|arm64)$/)
      expect(pack.url).toMatch(/^https:\/\/github\.com\//)
      expect(pack.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(pack.bytes).toBeGreaterThan(1e6)
      expect(pack.unpacked).toBeGreaterThan(pack.bytes)
    }
  })
})

describe('the server after its last tab', () => {
  it('ends once nobody needed it for a while, and not while somebody does', () => {
    vi.useFakeTimers()
    let idle = true
    const end = vi.fn()
    const linger = createLinger({ ms: 1000, idle: () => idle, end })
    linger.look()
    vi.advanceTimersByTime(900)
    idle = false // a tab was opened again
    vi.advanceTimersByTime(5000)
    expect(end).not.toHaveBeenCalled()
    linger.look()
    vi.advanceTimersByTime(5000)
    expect(end).not.toHaveBeenCalled()
    idle = true
    linger.look()
    vi.advanceTimersByTime(1000)
    expect(end).toHaveBeenCalledOnce()
    linger.look()
    linger.forget()
    vi.advanceTimersByTime(5000)
    expect(end).toHaveBeenCalledOnce()
    vi.useRealTimers()
  })
})
