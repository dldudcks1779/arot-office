import type { BrowserWindow } from 'electron'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AROT_UPDATE, type ArotUpdateState } from '../src/shared/arot-update'
import { ArotReleaseError } from '../src/main/arot-release'
import { installArotUpdates } from '../src/main/arot-updates'
import { cancelUpdateRestart } from '../src/main/update-restart'
import { readInstallAttempt, recordInstallAttempt } from '../src/main/update-attempt'

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  download: vi.fn(),
  verify: vi.fn(),
  stage: vi.fn(),
  discard: vi.fn(),
  launch: vi.fn(),
  spawn: vi.fn(),
  quit: vi.fn(),
}))
vi.mock('node:child_process', () => ({ spawn: mocks.spawn }))
vi.mock('../src/main/arot-release', async (original) => ({
  ...(await original<typeof import('../src/main/arot-release')>()),
  findArotRelease: mocks.find,
  downloadArotRelease: mocks.download,
  verifyArotFile: mocks.verify,
}))
vi.mock('../src/main/arot-mac-install', () => ({
  stageArotMacUpdate: mocks.stage,
  discardArotMacUpdate: mocks.discard,
  launchArotMacUpdate: mocks.launch,
}))
vi.mock('electron', () => ({
  get app() {
    return app
  },
  ipcMain: { handle: (channel: string, fn: Handler) => handlers.set(channel, fn) },
}))

const bytes = Buffer.alloc(1024 * 1024 + 9, 17)
const release = {
  version: '1.2.0',
  filename: 'arot-office-Setup-1.2.0-x64.exe',
  assetId: 22,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  size: bytes.length,
}
const sixHours = 6 * 60 * 60_000
let profile: string
let root: string
let credential: string
let file: string
const app = Object.assign(new EventEmitter(), {
  getVersion: () => '1.1.0',
  getPath: () => profile,
  isPackaged: true,
  quit: mocks.quit,
})
type Handler = (event: unknown, value?: unknown) => unknown
const handlers = new Map<string, Handler>()
const shellPage = pathToFileURL(join(__dirname, '../src/renderer/index.html')).href
const sender = {
  mainFrame: {},
  isDestroyed: () => false,
  getURL: vi.fn(() => shellPage),
  send: vi.fn(),
}
const event = { sender, senderFrame: sender.mainFrame }
function invoke(channel: string, value?: unknown) {
  return handlers.get(channel)!(event, value)
}
function state() {
  return invoke(AROT_UPDATE.get) as ArotUpdateState
}
function quit(prevented = false) {
  const event = new Event('will-quit', { cancelable: true })
  if (prevented) event.preventDefault()
  app.emit('will-quit', event)
  return event
}
function setup(os = 'win32') {
  vi.stubGlobal(
    'process',
    Object.create(process, {
      platform: { value: os },
      execPath: { value: join(profile, 'arot-office.exe') },
    }),
  )
  const window = { isDestroyed: () => false, webContents: sender } as unknown as BrowserWindow
  installArotUpdates(() => window)
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  profile = mkdtempSync(join(tmpdir(), 'arot-controller-'))
  root = join(profile, 'arot-updates')
  credential = join(root, 'access.bin')
  mkdirSync(root)
  writeFileSync(join(profile, 'Uninstall arot-office.exe'), 'stub')
  mocks.find.mockResolvedValue(release)
  mocks.download.mockImplementation(async (_release, directory, progress) => {
    file = join(directory, release.filename)
    writeFileSync(file, bytes)
    progress(50)
    return file
  })
  mocks.verify.mockResolvedValue(undefined)
  mocks.spawn.mockReturnValue({ pid: 1, on: vi.fn(), unref: vi.fn() })
  mocks.stage.mockResolvedValue({ bundle: 'test.app' })
  mocks.launch.mockReturnValue(true)
})
afterEach(() => {
  app.removeAllListeners()
  handlers.clear()
  cancelUpdateRestart()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  rmSync(profile, { recursive: true, force: true })
})

describe('automatic updates', () => {
  it('only accepts the local home main frame, never a document, iframe or remote page', () => {
    setup()
    const handle = handlers.get(AROT_UPDATE.setEnabled)!
    expect(() => handle({ ...event, sender: { ...sender } }, false)).toThrow()
    expect(() => handle({ ...event, senderFrame: {} }, false)).toThrow()
    sender.getURL.mockReturnValueOnce('https://example.org/')
    expect(() => handle(event, false)).toThrow()
    expect(() => handle(event, 'false')).toThrow()
    expect(state().enabled).toBe(true)
  })

  it('checks at 12 seconds and six-hour intervals and never fetches the same asset twice', async () => {
    setup()
    await vi.advanceTimersByTimeAsync(11_999)
    expect(mocks.find).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(mocks.find).toHaveBeenCalledTimes(1)
    expect(state().phase).toBe('ready')
    await vi.advanceTimersByTimeAsync(sixHours - 12_000)
    expect(mocks.find).toHaveBeenCalledTimes(2)
    expect(mocks.download).toHaveBeenCalledTimes(1)
    expect(mocks.spawn).not.toHaveBeenCalled()
  })

  it('removes only the obsolete access file and checks without previous setup', async () => {
    writeFileSync(credential, 'sealed')
    const neighbor = join(root, 'unrelated.bin')
    writeFileSync(neighbor, 'keep')
    mocks.find.mockResolvedValueOnce(null)
    setup()
    expect(existsSync(credential)).toBe(false)
    expect(readFileSync(neighbor, 'utf8')).toBe('keep')
    await vi.advanceTimersByTimeAsync(12_000)
    expect(mocks.find).toHaveBeenCalledWith('1.1.0', expect.any(AbortSignal))
    expect(state()).toMatchObject({ enabled: true, phase: 'current' })
  })

  it('remembers opt-out after relaunch and immediately checks when enabled again', async () => {
    setup()
    invoke(AROT_UPDATE.setEnabled, false)
    quit()
    app.removeAllListeners()
    setup()
    expect(state()).toMatchObject({ enabled: false, phase: 'disabled' })
    await vi.advanceTimersByTimeAsync(sixHours)
    expect(mocks.find).not.toHaveBeenCalled()
    invoke(AROT_UPDATE.setEnabled, true)
    await vi.advanceTimersByTimeAsync(0)
    expect(state()).toMatchObject({ enabled: true, phase: 'ready' })
    expect(mocks.find).toHaveBeenCalledOnce()
  })

  it.each([true, false])(
    'a one-off manual check while disabled respects restart choice %s',
    async (restart) => {
      setup()
      invoke(AROT_UPDATE.setEnabled, false)
      invoke(AROT_UPDATE.check)
      await vi.advanceTimersByTimeAsync(0)
      expect(state()).toMatchObject({ enabled: false, phase: 'ready' })
      if (restart) invoke(AROT_UPDATE.restart)
      quit()
      expect(mocks.spawn).toHaveBeenCalledTimes(restart ? 1 : 0)
      if (!restart) expect(existsSync(file)).toBe(false)
    },
  )

  it('suppresses requests for the rate limit cooldown', async () => {
    setup()
    mocks.find.mockRejectedValueOnce(new ArotReleaseError('rateLimit', Date.now() + 60_000))
    await vi.advanceTimersByTimeAsync(12_000)
    expect(state().phase).toBe('error')
    invoke(AROT_UPDATE.check)
    expect(mocks.find).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(48_000)
    invoke(AROT_UPDATE.check)
    await vi.advanceTimersByTimeAsync(0)
    expect(state().phase).toBe('ready')
  })

  it('aborts a pending discovery when disabled and ignores the late result', async () => {
    setup()
    let resolve!: (value: typeof release) => void
    mocks.find.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done
      }),
    )
    invoke(AROT_UPDATE.check)
    invoke(AROT_UPDATE.check)
    expect(mocks.find).toHaveBeenCalledTimes(1)
    invoke(AROT_UPDATE.setEnabled, false)
    expect(mocks.find.mock.calls[0][1].aborted).toBe(true)
    resolve(release)
    await vi.advanceTimersByTimeAsync(sixHours)
    expect(state().phase).toBe('disabled')
    expect(existsSync(credential)).toBe(false)
    expect(mocks.download).not.toHaveBeenCalled()
  })

  it('never stages or installs a Mac download that failed integrity verification', async () => {
    setup('darwin')
    mocks.verify.mockRejectedValueOnce(new ArotReleaseError('integrity'))
    await vi.advanceTimersByTimeAsync(12_000)
    expect(state().phase).toBe('error')
    expect(readdirSync(root)).toEqual([])
    quit()
    expect(mocks.stage).not.toHaveBeenCalled()
    expect(mocks.launch).not.toHaveBeenCalled()
  })

  it('discards a prepared Mac update when disabled', async () => {
    setup('darwin')
    await vi.advanceTimersByTimeAsync(12_000)
    expect(state().phase).toBe('ready')
    invoke(AROT_UPDATE.setEnabled, false)
    quit()
    expect(mocks.discard).toHaveBeenCalledOnce()
    expect(mocks.launch).not.toHaveBeenCalled()
  })

  it('waits for staging and unmount before allowing the Mac to quit', async () => {
    setup('darwin')
    let resolve!: (value: object) => void
    mocks.stage.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done
      }),
    )
    await vi.advanceTimersByTimeAsync(12_000)
    expect(quit().defaultPrevented).toBe(true)
    expect(mocks.launch).not.toHaveBeenCalled()
    const staged = { bundle: 'test.app' }
    resolve(staged)
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.quit).toHaveBeenCalledOnce()
    quit()
    expect(mocks.launch).toHaveBeenCalledWith(staged, false)
  })
})

describe('Windows quit and restart', () => {
  it.each(['ordinary', 'restart', 'cancelled'])(
    'installs once after a confirmed quit (%s)',
    async (mode) => {
      setup()
      await vi.advanceTimersByTimeAsync(12_000)
      if (mode !== 'ordinary') {
        invoke(AROT_UPDATE.restart)
        expect(mocks.quit).toHaveBeenCalledOnce()
        if (mode === 'cancelled') cancelUpdateRestart()
      }
      quit(true)
      expect(mocks.spawn).not.toHaveBeenCalled()
      quit()
      quit()
      expect(mocks.spawn).toHaveBeenCalledOnce()
      const args = mocks.spawn.mock.calls[0][1]
      expect(args.includes('--force-run')).toBe(mode === 'restart')
      expect(args).toContain('--updated')
      expect(readInstallAttempt(root)?.version).toBe(release.version)
    },
  )

  it('refuses to launch a staged executable changed after download, even at the same size', async () => {
    setup()
    await vi.advanceTimersByTimeAsync(12_000)
    expect(state().phase).toBe('ready')
    const changed = Buffer.from(bytes)
    changed[changed.length - 1] ^= 1
    writeFileSync(file, changed)
    quit()
    expect(mocks.spawn).not.toHaveBeenCalled()
    expect(existsSync(file)).toBe(false)
  })

  it('avoids retry loops after an unsuccessful install but allows an explicit retry', async () => {
    recordInstallAttempt(root, { fromVersion: '1.1.0', version: release.version, visible: true })
    setup()
    await vi.advanceTimersByTimeAsync(sixHours)
    expect(state().phase).toBe('error')
    expect(mocks.download).not.toHaveBeenCalled()
    invoke(AROT_UPDATE.check)
    await vi.advanceTimersByTimeAsync(0)
    expect(state().phase).toBe('ready')
    expect(mocks.download).toHaveBeenCalledOnce()
  })
})
