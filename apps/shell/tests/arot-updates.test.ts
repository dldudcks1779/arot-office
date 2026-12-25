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
  encrypt: vi.fn(),
  open: vi.fn(),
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
  shell: { openExternal: mocks.open },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: mocks.encrypt,
    decryptString: () => token,
  },
}))

const token = 'github_pat_' + 'test'.repeat(10)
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
function setup(os = 'win32', configured = true) {
  vi.stubGlobal(
    'process',
    Object.create(process, {
      platform: { value: os },
      execPath: { value: join(profile, 'arot-office.exe') },
    }),
  )
  if (configured) writeFileSync(credential, 'sealed')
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
  mocks.encrypt.mockReturnValue(Buffer.from('sealed'))
  mocks.download.mockImplementation(async (_token, _release, directory, progress) => {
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
    const handle = handlers.get(AROT_UPDATE.openTokenPage)!
    expect(() => handle({ ...event, sender: { ...sender } })).toThrow()
    expect(() => handle({ ...event, senderFrame: {} })).toThrow()
    sender.getURL.mockReturnValueOnce('https://example.org/')
    expect(() => handle(event)).toThrow()
    expect(mocks.open).not.toHaveBeenCalled()
    invoke(AROT_UPDATE.openTokenPage)
    const url = new URL(mocks.open.mock.calls[0][0])
    expect(url.origin).toBe('https://github.com')
    expect(url.searchParams.get('contents')).toBe('read')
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

  it('stays offline until configured and only stores a validated, sealed token', async () => {
    setup('win32', false)
    await vi.advanceTimersByTimeAsync(sixHours)
    invoke(AROT_UPDATE.configure, 'invalid')
    expect(mocks.find).not.toHaveBeenCalled()
    mocks.find.mockRejectedValueOnce(new ArotReleaseError('auth')).mockResolvedValueOnce(null)
    invoke(AROT_UPDATE.configure, token)
    await vi.advanceTimersByTimeAsync(0)
    expect(existsSync(credential)).toBe(false)
    invoke(AROT_UPDATE.configure, token)
    await vi.advanceTimersByTimeAsync(0)
    expect(readFileSync(credential, 'utf8')).toBe('sealed')
    expect(state()).toMatchObject({ configured: true, phase: 'current' })
    expect(JSON.stringify(sender.send.mock.calls)).not.toContain(token)
  })

  it('aborts a pending discovery on disconnect and ignores the late result', async () => {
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
    invoke(AROT_UPDATE.disconnect)
    expect(mocks.find.mock.calls[0][2].aborted).toBe(true)
    resolve(release)
    await vi.advanceTimersByTimeAsync(sixHours)
    expect(state().phase).toBe('disconnected')
    expect(existsSync(credential)).toBe(false)
    expect(mocks.download).not.toHaveBeenCalled()
  })

  it('never stages or installs a Mac download that failed integrity verification', async () => {
    setup('darwin')
    mocks.verify.mockRejectedValueOnce(new ArotReleaseError('integrity'))
    await vi.advanceTimersByTimeAsync(12_000)
    expect(state().phase).toBe('error')
    expect(readdirSync(root)).toEqual(['access.bin'])
    quit()
    expect(mocks.stage).not.toHaveBeenCalled()
    expect(mocks.launch).not.toHaveBeenCalled()
  })

  it('discards a prepared Mac update on disconnect', async () => {
    setup('darwin')
    await vi.advanceTimersByTimeAsync(12_000)
    expect(state().phase).toBe('ready')
    invoke(AROT_UPDATE.disconnect)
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
