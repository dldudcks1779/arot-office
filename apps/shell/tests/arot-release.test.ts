import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadArotRelease, findArotRelease, verifyArotFile } from '../src/main/arot-release'

const repo = { full_name: 'dldudcks1779/arot-office', id: 1511446106, private: false }
const api = 'https://api.github.com/repos/' + repo.full_name
const data = 'example installer'
const release = {
  version: '1.10.0',
  filename: 'arot-office-Setup-1.10.0-x64.exe',
  assetId: 11,
  sha256: createHash('sha256').update(data).digest('hex'),
  size: data.length,
}
const asset = {
  name: release.filename,
  id: release.assetId,
  digest: 'sha256:' + release.sha256,
  size: release.size,
  state: 'uploaded',
}
const latest = {
  tag_name: 'v1.10.0',
  draft: false,
  prerelease: false,
  assets: [
    asset,
    { ...asset, name: 'arot-office-1.10.0-arm64.dmg', id: 12 },
    { ...asset, name: 'arot-office-1.10.0-x64.dmg', id: 13 },
  ],
}
const request = vi.fn<typeof fetch>()
const platform = (os: string, arch: string) =>
  vi.stubGlobal(
    'process',
    Object.create(process, { platform: { value: os }, arch: { value: arch } }),
  )
function mockApi(result: object = latest, repository: object = repo): void {
  request
    .mockResolvedValueOnce(Response.json(repository))
    .mockResolvedValueOnce(Response.json(result))
}

beforeEach(() => {
  request.mockReset()
  vi.stubGlobal('fetch', request)
  platform('win32', 'x64')
})
afterEach(() => vi.unstubAllGlobals())

describe('public latest release', () => {
  it.each([
    ['win32', 'x64', 11],
    ['darwin', 'arm64', 12],
    ['darwin', 'x64', 13],
  ] as const)('selects the %s %s installer by exact name', async (os, arch, assetId) => {
    platform(os, arch)
    mockApi()
    const result = await findArotRelease('1.9.23')
    expect(result).toEqual({ ...release, assetId, filename: latest.assets[assetId - 11].name })
    expect(request.mock.calls.map(([url]) => url)).toEqual([api, api + '/releases/latest'])
    for (const [, init] of request.mock.calls) {
      expect(init?.redirect).toBe('manual')
      expect(init?.credentials).toBe('omit')
      expect(new Headers(init?.headers).has('authorization')).toBe(false)
    }
  })

  it.each(['1.10.0', '1.10.1', '2.0.0'])('never downgrades or reinstalls %s', async (current) => {
    mockApi()
    expect(await findArotRelease(current)).toBeNull()
  })

  it.each([{ id: 100 }, { private: true }, { full_name: 'another/repository' }])(
    'fails closed on repository change %o',
    async (change) => {
      request.mockResolvedValueOnce(Response.json({ ...repo, ...change }))
      await expect(findArotRelease('1.0.0')).rejects.toMatchObject({ code: 'release' })
      expect(request).toHaveBeenCalledTimes(1)
    },
  )
  it.each([
    { draft: true },
    { prerelease: true },
    { tag_name: 'v1.10.0-beta.1' },
    { tag_name: 'v1.10.00' },
    { tag_name: 'v1.10.0/../../file' },
    { assets: [asset, asset] },
    { assets: [{ ...asset, name: '../' + release.filename }] },
    { assets: [{ ...asset, state: 'new' }] },
    { assets: [{ ...asset, digest: null }] },
    { assets: [{ ...asset, digest: 'sha256:abc' }] },
    { assets: [{ ...asset, id: '12' }] },
    { assets: [{ ...asset, size: 0 }] },
    { assets: [{ ...asset, size: 2 ** 31 }] },
  ])('rejects malformed releases and unsafe assets %o', async (change) => {
    mockApi({ ...latest, ...change })
    await expect(findArotRelease('1.0.0')).rejects.toMatchObject({ code: 'release' })
  })

  it('does not choose a default installer for an unsupported platform', async () => {
    platform('linux', 'x64')
    mockApi()
    await expect(findArotRelease('1.0.0')).rejects.toMatchObject({ code: 'unsupported' })
  })

  it.each([
    [401, 'release'],
    [403, 'rateLimit'],
    [404, 'release'],
    [429, 'rateLimit'],
    [500, 'network'],
    [301, 'network'],
  ] as const)('returns only a safe error code for HTTP %s', async (status, code) => {
    request.mockResolvedValueOnce(new Response('secret', { status }))
    await expect(findArotRelease('1.0.0')).rejects.toMatchObject({ code, message: code })
  })
  it('honors the server rate reset time on shared connections', async () => {
    const reset = Math.ceil(Date.now() / 1000) + 900
    request.mockResolvedValueOnce(
      new Response('limit', { status: 403, headers: { 'x-ratelimit-reset': String(reset) } }),
    )
    await expect(findArotRelease('1.0.0')).rejects.toMatchObject({
      code: 'rateLimit',
      retryAt: reset * 1000,
    })
  })
  it('does not propagate fetch exceptions or signed URLs', async () => {
    request.mockRejectedValueOnce(new Error('secret'))
    await expect(findArotRelease('1.0.0')).rejects.toThrow(/^network$/)
  })
})

describe('public release download', () => {
  let directory: string
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'arot-release-'))
  })
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })
  it('streams a redirected download anonymously, then detects disk tampering', async () => {
    const cdn = 'https://release-assets.githubusercontent.com/signed?sig=example'
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(Buffer.from(data.slice(0, 8)))
        controller.enqueue(Buffer.from(data.slice(8)))
        controller.close()
      },
    })
    request.mockResolvedValueOnce(Response.redirect(cdn)).mockResolvedValueOnce(new Response(body))
    const progress: number[] = []
    const file = await downloadArotRelease(release, directory, (p) => progress.push(p))
    expect(request.mock.calls[0][0]).toBe(api + '/releases/assets/11')
    expect(request.mock.calls[0][1]).toMatchObject({
      redirect: 'manual',
      credentials: 'omit',
      headers: { Accept: 'application/octet-stream' },
    })
    expect(new Headers(request.mock.calls[0][1]?.headers).has('authorization')).toBe(false)
    const [url, options] = request.mock.calls[1]
    expect(String(url)).toBe(cdn)
    expect(options?.headers).toBeUndefined()
    expect(options).toMatchObject({ redirect: 'error', credentials: 'omit' })
    expect(progress).toEqual([47, 99, 100])
    expect(await readdir(directory)).toEqual([release.filename])
    expect(await readFile(file, 'utf8')).toBe(data)
    await verifyArotFile(file, release)
    await writeFile(file, data.toUpperCase())
    await expect(verifyArotFile(file, release)).rejects.toMatchObject({ code: 'integrity' })
  })

  it.each([
    'https://release-assets.githubusercontent.com.invalid/download',
    'http://release-assets.githubusercontent.com/download',
    'https://user@objects.githubusercontent.com/download',
    'https://objects.githubusercontent.com:8443/download',
    'https://api.github.com/download',
    'https://localhost/download',
  ])('never follows an untrusted redirect %s', async (url) => {
    request.mockResolvedValueOnce(Response.redirect(url))
    await expect(downloadArotRelease(release, directory)).rejects.toMatchObject({
      code: 'release',
    })
    expect(request).toHaveBeenCalledTimes(1)
    expect(await readdir(directory)).toEqual([])
  })

  it.each([data.slice(1), data + 'x', data.toUpperCase()])(
    'discards wrong length or hash %s',
    async (bad) => {
      request.mockResolvedValueOnce(new Response(bad))
      await expect(downloadArotRelease(release, directory)).rejects.toMatchObject({
        code: 'integrity',
      })
      expect(await readdir(directory)).toEqual([])
    },
  )

  it('discards cancelled downloads before promoting a partial file', async () => {
    const controller = new AbortController()
    request.mockResolvedValueOnce(new Response(data))
    await expect(
      downloadArotRelease(release, directory, () => controller.abort(), controller.signal),
    ).rejects.toMatchObject({ code: 'cancelled' })
    expect(await readdir(directory)).toEqual([])
  })

  it('accepts a direct binary response and preserves an existing file on a second attempt', async () => {
    request.mockResolvedValueOnce(new Response(data)).mockResolvedValueOnce(new Response(data))
    const path = await downloadArotRelease(release, directory)
    await writeFile(path, 'keep')
    await expect(downloadArotRelease(release, directory)).rejects.toMatchObject({
      code: 'storage',
    })
    expect(await readFile(path, 'utf8')).toBe('keep')
    expect(await readdir(directory)).toEqual([release.filename])
  })
})
