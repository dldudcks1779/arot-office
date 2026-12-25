import { app, ipcMain, safeStorage, shell, type BrowserWindow } from 'electron'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AROT_UPDATE, type ArotUpdateState } from '../shared/arot-update'
import {
  ArotReleaseError,
  downloadArotRelease,
  findArotRelease,
  verifyArotFile,
  type ArotRelease,
  type ArotReleaseErrorCode,
} from './arot-release'
import {
  stageArotMacUpdate,
  discardArotMacUpdate,
  launchArotMacUpdate,
  type StagedMacUpdate,
} from './arot-mac-install'
import {
  clearInstallAttempt,
  installDidNotApply,
  readInstallAttempt,
  recordInstallAttempt,
} from './update-attempt'
import { requestUpdateRestart, updateRestartHeld, updateRestartRequested } from './update-restart'

const messages: Record<ArotReleaseErrorCode, string> = {
  auth: '토큰의 만료일과 arot-office 저장소의 Contents 읽기 권한을 확인해 주세요.',
  network: 'GitHub에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.',
  release: '이 기기에 맞는 정식 릴리스와 설치 파일을 확인할 수 없습니다.',
  integrity: '설치 파일이 GitHub에 등록된 파일과 일치하지 않아 설치를 중단했습니다.',
  storage: '업데이트 파일을 저장하지 못했습니다. 디스크 공간과 쓰기 권한을 확인해 주세요.',
  unsupported: '설치된 Windows 또는 Mac용 arot-office에서 업데이트할 수 있습니다.',
  cancelled: '업데이트 확인을 취소했습니다.',
}
const tokenPattern = /^github_pat_[A-Za-z0-9_]{20,240}$/
const tokenUrl =
  'https://github.com/settings/personal-access-tokens/new?' +
  new URLSearchParams({
    name: 'arot-office ' + (process.platform === 'win32' ? 'Windows' : 'Mac') + ' updates',
    target_name: 'dldudcks1779',
    contents: 'read',
    expires_in: '90',
  }).toString()

function remove(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true })
  } catch {
    /* retry at next launch */
  }
}

function storeToken(path: string, token: string): void {
  if (!safeStorage.isEncryptionAvailable()) throw Error()
  const temp = path + '.' + randomUUID()
  try {
    writeFileSync(temp, safeStorage.encryptString(token), { flag: 'wx', mode: 0o600 })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}

function readToken(path: string): string {
  if (!safeStorage.isEncryptionAvailable()) throw Error()
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.size > 8192) throw Error()
  const token = safeStorage.decryptString(readFileSync(path))
  if (!tokenPattern.test(token)) throw Error()
  return token
}

// will-quit cannot wait for async work. Recheck the installer in bounded chunks in
// case it was changed since downloading. Never read an executable path from disk or IPC.
export function startWindowsUpdate(path: string, release: ArotRelease, restart: boolean): boolean {
  if (process.platform !== 'win32' || !app.isPackaged) return false
  try {
    if (!lstatSync(path).isFile() || !path.endsWith('.exe')) return false
    const file = openSync(path, 'r')
    try {
      if (fstatSync(file).size !== release.size) return false
      const hash = createHash('sha256')
      const chunk = Buffer.allocUnsafe(1024 * 1024)
      let left = release.size
      while (left > 0) {
        const bytes = readSync(file, chunk, 0, Math.min(left, chunk.length), null)
        if (!bytes) return false
        hash.update(chunk.subarray(0, bytes))
        left -= bytes
      }
      if (hash.digest('hex') !== release.sha256) return false
    } finally {
      closeSync(file)
    }
    const args = restart ? ['--updated', '--force-run'] : ['--updated']
    const child = spawn(path, args, { detached: true, stdio: 'ignore', cwd: dirname(path) })
    child.on('error', () => {})
    child.unref()
    return child.pid !== undefined
  } catch {
    return false
  }
}

type Prepared = { release: ArotRelease; directory: string; file: string; mac?: StagedMacUpdate }

/** One instance per desktop process, after the single-instance lock and before the home window. */
export function installArotUpdates(home: () => BrowserWindow | null) {
  const currentVersion = app.getVersion()
  const root = join(app.getPath('userData'), 'arot-updates')
  const credential = join(root, 'access.bin')
  const mounted =
    process.platform === 'darwin' &&
    (process.execPath.startsWith('/Volumes/') || process.execPath.includes('/AppTranslocation/'))
  let configured = existsSync(credential)
  let state: ArotUpdateState = {
    currentVersion,
    configured,
    mounted,
    phase: configured ? 'idle' : 'disconnected',
  }
  let running: AbortController | undefined
  const staging = new Set<Promise<StagedMacUpdate>>()
  let prepared: Prepared | undefined
  let quitting = false
  const previous = readInstallAttempt(root)
  const failed = installDidNotApply(previous, currentVersion) ? previous : null
  if (previous && !failed) clearInstallAttempt(root)
  // Only disposable, app-created cache directories. Never trust paths in previous metadata.
  try {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (entry.isDirectory() && /^fetch-[a-z0-9]{6}$/i.test(entry.name))
        remove(join(root, entry.name))
    }
  } catch {
    /* first launch */
  }

  const shellPage = join(__dirname, '../renderer/index.html')
  function trustedWindow() {
    const win = home()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return null
    try {
      return fileURLToPath(win.webContents.getURL()) === shellPage ? win.webContents : null
    } catch {
      return null
    }
  }
  function publish(phase: ArotUpdateState['phase'], extra: Partial<ArotUpdateState> = {}) {
    state = { currentVersion, mounted, configured, phase, ...extra }
    trustedWindow()?.send(AROT_UPDATE.changed, state)
  }
  const error = (message: string) => publish('error', { error: message })
  function clearPrepared() {
    if (!prepared) return
    if (prepared.mac) discardArotMacUpdate(prepared.mac)
    remove(prepared.directory)
    prepared = undefined
  }
  function disconnect() {
    running?.abort()
    running = undefined
    clearPrepared()
    try {
      rmSync(credential, { force: true })
      clearInstallAttempt(root)
      configured = false
      publish('disconnected')
    } catch {
      error('토큰을 삭제하지 못했습니다. GitHub에서 토큰을 취소해 주세요.')
    }
  }

  async function check(candidate?: string, automatic = false) {
    if (quitting || running || (candidate === undefined && !configured)) return
    if (!app.isPackaged || !['darwin', 'win32'].includes(process.platform))
      return error(messages.unsupported)
    if (mounted) return error('앱을 응용 프로그램 폴더에 복사한 뒤 다시 실행해 주세요.')
    if (candidate !== undefined && !tokenPattern.test(candidate))
      return error('GitHub에서 만든 Fine-grained 토큰을 입력해 주세요.')
    const task = new AbortController()
    const { signal } = task
    running = task
    let directory: string | undefined
    let mac: StagedMacUpdate | undefined
    let fallback =
      '기기에서 토큰을 보호할 수 없습니다. 운영체제의 키 저장소 접근 권한을 확인해 주세요.'
    try {
      if (!prepared) publish('checking')
      const token = candidate ?? readToken(credential)
      const release = await findArotRelease(token, currentVersion, signal)
      if (signal.aborted) return
      mkdirSync(root, { recursive: true, mode: 0o700 })
      if (candidate !== undefined) {
        storeToken(credential, token)
        configured = true
      }
      if (!release) {
        clearPrepared()
        return publish('current')
      }
      const availableVersion = release.version
      if (
        prepared?.release.sha256 === release.sha256 &&
        prepared.release.version === availableVersion
      )
        return publish('ready', { availableVersion })
      clearPrepared()
      if (automatic && failed?.version === availableVersion) {
        return error(
          '이전 설치가 완료되지 않았습니다. 지금 확인을 눌러 다시 시도하거나 최신 설치 파일로 설치해 주세요.',
        )
      }
      fallback = messages.storage
      directory = mkdtempSync(join(root, 'fetch-'))
      publish('downloading', { availableVersion, percent: 0 })
      const file = await downloadArotRelease(
        token,
        release,
        directory,
        (percent) => {
          if (!signal.aborted) publish('downloading', { availableVersion, percent })
        },
        signal,
      )
      if (signal.aborted) return
      publish('staging', { availableVersion })
      await verifyArotFile(file, release)
      if (signal.aborted) return
      if (process.platform === 'darwin') {
        fallback =
          'Mac 앱의 버전과 서명 또는 설치 폴더의 쓰기 권한을 확인할 수 없습니다. DMG로 직접 설치해 주세요.'
        const stage = stageArotMacUpdate({ dmg: file, version: availableVersion })
        staging.add(stage)
        try {
          mac = await stage
        } finally {
          staging.delete(stage)
        }
        if (signal.aborted) return
        remove(directory)
      } else if (!existsSync(join(dirname(process.execPath), 'Uninstall arot-office.exe'))) {
        return error('Windows 설치 파일로 먼저 설치한 다음 시작 메뉴에서 실행해 주세요.')
      }
      prepared = { release, directory, file, mac }
      mac = undefined
      directory = undefined
      publish('ready', { availableVersion })
    } catch (cause) {
      if (signal.aborted) return
      if (prepared && automatic && cause instanceof ArotReleaseError && cause.code === 'network')
        return
      clearPrepared()
      error(cause instanceof ArotReleaseError ? messages[cause.code] : fallback)
    } finally {
      if (mac) discardArotMacUpdate(mac)
      if (directory) remove(directory)
      if (running === task) running = undefined
    }
  }

  function restart() {
    if (!prepared || quitting || updateRestartRequested() || updateRestartHeld(restart)) return
    requestUpdateRestart()
    app.quit()
  }

  const commands: Record<string, (value: unknown) => unknown> = {
    [AROT_UPDATE.get]: () => state,
    [AROT_UPDATE.configure]: (value) => {
      if (typeof value !== 'string' || value.length > 300) return error(messages.auth)
      void check(value.trim())
    },
    [AROT_UPDATE.check]: () => {
      void check()
    },
    [AROT_UPDATE.disconnect]: disconnect,
    [AROT_UPDATE.restart]: restart,
    [AROT_UPDATE.openTokenPage]: () => shell.openExternal(tokenUrl),
  }
  for (const [channel, invoke] of Object.entries(commands)) {
    ipcMain.handle(channel, (event, value: unknown) => {
      if (event.sender !== trustedWindow() || event.senderFrame !== event.sender.mainFrame)
        throw Error('Only the local home page can manage updates.')
      return invoke(value)
    })
  }

  const autoCheck = () => {
    if (configured) void check(undefined, true)
  }
  const startup = setTimeout(autoCheck, 12_000)
  const interval = setInterval(autoCheck, 6 * 60 * 60_000)
  startup.unref()
  interval.unref()
  // If the user quit while a disk image was mounted, allow its finally block
  // to detach it. At this point every document has already agreed to close.
  let waiting = false
  app.prependListener('will-quit', (event) => {
    if (!staging.size || event.defaultPrevented) return
    event.preventDefault()
    if (waiting) return
    waiting = true
    void Promise.allSettled([...staging]).then(() => {
      waiting = false
      app.quit()
    })
  })
  app.on('will-quit', (event) => {
    // Runs after the existing document save/close guards and the voice shutdown gate.
    if (event.defaultPrevented || quitting) return
    quitting = true
    clearTimeout(startup)
    clearInterval(interval)
    running?.abort()
    if (!prepared || !configured) return
    const { release, file, mac } = prepared
    const restart = updateRestartRequested()
    recordInstallAttempt(root, {
      version: release.version,
      fromVersion: currentVersion,
      visible: !mac,
    })
    const launched = mac
      ? launchArotMacUpdate(mac, restart)
      : startWindowsUpdate(file, release, restart)
    if (!launched) clearPrepared()
  })
  return {
    check: () => {
      void check()
    },
  }
}
