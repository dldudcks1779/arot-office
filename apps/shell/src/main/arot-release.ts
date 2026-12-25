import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, open, rename, unlink } from 'node:fs/promises'
import { resolve } from 'node:path'

const REPOSITORY = 'dldudcks1779/arot-office'
const API = 'https://api.github.com/repos/' + REPOSITORY
const REPOSITORY_ID = 1511446106
const MAX_INSTALLER_BYTES = 1024 * 1024 * 1024
const MAX_METADATA_BYTES = 2 * 1024 * 1024
const ASSET_HOSTS = new Set([
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
])

export interface ArotRelease {
  version: string
  assetId: number
  filename: string
  sha256: string
  size: number
}

export type ArotReleaseErrorCode =
  'rateLimit' | 'network' | 'unsupported' | 'release' | 'integrity' | 'storage' | 'cancelled'

// Never propagate a fetch error, response text or signed download URL to IPC or logs.
export class ArotReleaseError extends Error {
  constructor(
    readonly code: ArotReleaseErrorCode,
    readonly retryAt?: number,
  ) {
    super(code)
  }
}

function failure(error: unknown, signal?: AbortSignal): ArotReleaseError {
  if (signal?.aborted) return new ArotReleaseError('cancelled')
  return error instanceof ArotReleaseError ? error : new ArotReleaseError('network')
}

function parseVersion(value: string): number[] {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/.test(value))
    throw new ArotReleaseError('release')
  return value.split('.').map(Number)
}

function installerName(version: string): string {
  if (process.platform === 'win32' && process.arch === 'x64')
    return `arot-office-Setup-${version}-x64.exe`
  if (process.platform === 'darwin' && (process.arch === 'x64' || process.arch === 'arm64'))
    return `arot-office-${version}-${process.arch}.dmg`
  throw new ArotReleaseError('unsupported')
}

function validate(release: ArotRelease): void {
  parseVersion(release.version)
  if (
    release.filename !== installerName(release.version) ||
    !Number.isSafeInteger(release.assetId) ||
    release.assetId <= 0 ||
    !Number.isSafeInteger(release.size) ||
    release.size <= 0 ||
    release.size > MAX_INSTALLER_BYTES ||
    typeof release.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(release.sha256)
  )
    throw new ArotReleaseError('release')
}

function selectRelease(data: Record<string, unknown>, current: string): ArotRelease | null {
  if (
    data.draft !== false ||
    data.prerelease !== false ||
    typeof data.tag_name !== 'string' ||
    !data.tag_name.startsWith('v')
  )
    throw new ArotReleaseError('release')
  const version = data.tag_name.slice(1)
  const next = parseVersion(version)
  const installed = parseVersion(current)
  const filename = installerName(version)
  const index = next.findIndex((value, i) => value !== installed[i])
  if (index === -1 || next[index] < installed[index]) return null

  if (!Array.isArray(data.assets)) throw new ArotReleaseError('release')
  const matches = data.assets.filter((asset) => asset?.name === filename)
  const asset = matches[0]
  if (
    matches.length !== 1 ||
    asset.state !== 'uploaded' ||
    typeof asset.digest !== 'string' ||
    !asset.digest.startsWith('sha256:')
  )
    throw new ArotReleaseError('release')
  const release = {
    version,
    filename,
    assetId: asset.id,
    size: asset.size,
    sha256: asset.digest.slice(7),
  }
  validate(release)
  return Object.freeze(release)
}

function github(path: string, signal: AbortSignal, binary = false): Promise<Response> {
  return fetch(API + path, {
    signal,
    redirect: 'manual',
    credentials: 'omit',
    headers: {
      'User-Agent': 'arot-office-updater',
      'X-GitHub-Api-Version': '2022-11-28',
      Accept: binary ? 'application/octet-stream' : 'application/vnd.github+json',
    },
  })
}

function requireSuccess(response: Response, api: boolean): void {
  if (response.status === 200 && response.body) return
  void response.body?.cancel().catch(() => {})
  if (api && (response.status === 429 || response.status === 403)) {
    // A public IP can be shared by several devices. Honor GitHub's cooldown
    // without asking the user for an account or retrying in a tight loop.
    const now = Date.now()
    const retry = Number(response.headers.get('retry-after')) * 1000
    const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000
    const until = retry > 0 ? now + retry : reset > now ? reset : now + 60_000
    throw new ArotReleaseError('rateLimit', Math.min(until, now + 6 * 60 * 60_000))
  }
  if (api && [401, 404].includes(response.status)) throw new ArotReleaseError('release')
  throw new ArotReleaseError('network')
}

async function* chunks(response: Response, limit: number): AsyncGenerator<Uint8Array> {
  const reader = response.body!.getReader()
  let count = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      count += value.length
      if (count > limit) throw new ArotReleaseError('integrity')
      yield value
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

async function metadata(path: string, signal: AbortSignal): Promise<Record<string, unknown>> {
  const response = await github(path, signal)
  requireSuccess(response, true)
  const bytes: Uint8Array[] = []
  for await (const chunk of chunks(response, MAX_METADATA_BYTES)) bytes.push(chunk)
  try {
    const result = JSON.parse(Buffer.concat(bytes).toString('utf8'))
    if (result && typeof result === 'object') return result
  } catch {
    /* A malformed API response is never a release. */
  }
  throw new ArotReleaseError('release')
}

/** Only GitHub's designated Latest release, strictly newer stable vX.Y.Z tags. */
export async function findArotRelease(
  currentVersion: string,
  signal?: AbortSignal,
): Promise<ArotRelease | null> {
  const deadline = AbortSignal.timeout(30_000)
  const request = signal ? AbortSignal.any([signal, deadline]) : deadline
  try {
    request.throwIfAborted()
    const repo = await metadata('', request)
    if (repo.id !== REPOSITORY_ID || repo.private !== false || repo.full_name !== REPOSITORY)
      throw new ArotReleaseError('release')
    const latest = await metadata('/releases/latest', request)
    request.throwIfAborted()
    return selectRelease(latest, currentVersion)
  } catch (error) {
    throw failure(error, signal)
  }
}

async function installer(assetId: number, signal: AbortSignal): Promise<Response> {
  const response = await github('/releases/assets/' + assetId, signal, true)
  if (response.status !== 302) {
    requireSuccess(response, true)
    return response
  }
  await response.body?.cancel()
  const location = response.headers.get('location')
  if (!location || !URL.canParse(location)) throw new ArotReleaseError('release')
  const url = new URL(location)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !ASSET_HOSTS.has(url.hostname)
  )
    throw new ArotReleaseError('release')

  // GitHub returns a short-lived signed link. Send absolutely no API headers to the CDN.
  const download = await fetch(url, { signal, redirect: 'error', credentials: 'omit' })
  requireSuccess(download, false)
  return download
}

function storageFailure(): never {
  throw new ArotReleaseError('storage')
}

/** Publish the complete file without ever overwriting a pre-existing installer. */
export async function downloadArotRelease(
  release: ArotRelease,
  directory: string,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  validate(release)
  const target = resolve(directory, release.filename)
  const partial = target + '.part'
  if (signal?.aborted) throw new ArotReleaseError('cancelled')
  const file = await open(partial, 'wx', 0o600).catch(storageFailure)
  const stall = new AbortController()
  const timer = setTimeout(() => stall.abort(), 60_000)
  const request = AbortSignal.any([
    stall.signal,
    AbortSignal.timeout(60 * 60_000),
    ...(signal ? [signal] : []),
  ])
  try {
    try {
      const response = await installer(release.assetId, request)
      const hash = createHash('sha256')
      let received = 0
      let last = -1
      for await (const chunk of chunks(response, release.size)) {
        request.throwIfAborted()
        timer.refresh()
        await file.writeFile(chunk).catch(storageFailure)
        hash.update(chunk)
        received += chunk.length
        const progress = Math.min(99, Math.floor((received * 100) / release.size))
        if (progress !== last) onProgress?.(progress)
        last = progress
      }
      if (received !== release.size || hash.digest('hex') !== release.sha256)
        throw new ArotReleaseError('integrity')
      await file.sync().catch(storageFailure)
    } finally {
      await file.close().catch(storageFailure)
    }
    request.throwIfAborted()
    // Reserve the name exclusively before the atomic rename. The staging directory
    // is private to this download and need not be on a hard-link capable volume.
    const reserved = await open(target, 'wx', 0o600).catch(storageFailure)
    try {
      await reserved.close()
      request.throwIfAborted()
      await rename(partial, target)
    } catch {
      await unlink(target).catch(() => {})
      if (request.aborted) throw new ArotReleaseError('network')
      storageFailure()
    }
    onProgress?.(100)
    return target
  } catch (error) {
    throw failure(error, signal)
  } finally {
    clearTimeout(timer)
    await unlink(partial).catch(() => {})
  }
}

/** Recheck the exact on-disk bytes before handing a staged update to the OS. */
export async function verifyArotFile(path: string, release: ArotRelease): Promise<void> {
  validate(release)
  const stat = await lstat(path).catch(storageFailure)
  if (!stat.isFile() || stat.size !== release.size) throw new ArotReleaseError('integrity')
  const hash = createHash('sha256')
  try {
    for await (const chunk of createReadStream(path, { end: release.size })) hash.update(chunk)
  } catch {
    storageFailure()
  }
  if (hash.digest('hex') !== release.sha256) throw new ArotReleaseError('integrity')
}
