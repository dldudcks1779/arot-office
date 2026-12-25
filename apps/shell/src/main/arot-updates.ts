import { app, ipcMain, type BrowserWindow } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readSync,
  readdirSync,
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
  rateLimit: 'GitHub의 요청 한도에 도달했습니다. 잠시 후 다시 확인해 주세요.',
  network: 'GitHub에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.',
  release: '이 기기에 맞는 정식 릴리스와 설치 파일을 확인할 수 없습니다.',
  integrity: '설치 파일이 GitHub에 등록된 파일과 일치하지 않아 설치를 중단했습니다.',
  storage: '업데이트 파일을 저장하지 못했습니다. 디스크 공간과 쓰기 권한을 확인해 주세요.',
  unsupported: '설치된 Windows 또는 Mac용 arot-office에서 업데이트할 수 있습니다.',
  cancelled: '업데이트 확인을 취소했습니다.',
}

function remove(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true })
  } catch {
    /* retry at next launch */
  }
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
  const disabled = join(root, 'disabled')
  // Retire the previous private updater's own file without opening it.
  try {
    rmSync(join(root, 'access.bin'), { force: true })
  } catch {
    /* Retry when the profile is writable on a later launch. */
  }
  const mounted =
    process.platform === 'darwin' &&
    (process.execPath.startsWith('/Volumes/') || process.execPath.includes('/AppTranslocation/'))
  let enabled = !existsSync(disabled)
  let retryAt = 0
  let state: ArotUpdateState = {
    currentVersion,
    enabled,
    mounted,
    phase: enabled ? 'idle' : 'disabled',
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
    state = { currentVersion, mounted, enabled, phase, ...extra }
    trustedWindow()?.send(AROT_UPDATE.changed, state)
  }
  const error = (message: string) => publish('error', { error: message })
  function clearPrepared() {
    if (!prepared) return
    if (prepared.mac) discardArotMacUpdate(prepared.mac)
    remove(prepared.directory)
    prepared = undefined
  }
  function setEnabled(value: unknown) {
    if (typeof value !== 'boolean') throw Error('Expected a boolean')
    if (quitting || enabled === value) return
    try {
      mkdirSync(root, { recursive: true, mode: 0o700 })
      if (value) rmSync(disabled, { force: true })
      else writeFileSync(disabled, '', { flag: 'wx', mode: 0o600 })
    } catch {
      return error('자동 업데이트 설정을 저장할 수 없습니다. 폴더의 쓰기 권한을 확인해 주세요.')
    }
    enabled = value
    if (!enabled) {
      running?.abort()
      running = undefined
      clearPrepared()
      return publish('disabled')
    }
    if (running || prepared) return publish(state.phase, { ...state, enabled })
    void check(true)
  }

  async function check(automatic = false) {
    if (quitting || running || (automatic && !enabled)) return
    if (Date.now() < retryAt) return prepared ? undefined : error(messages.rateLimit)
    if (!app.isPackaged || !['darwin', 'win32'].includes(process.platform))
      return error(messages.unsupported)
    if (mounted) return error('앱을 응용 프로그램 폴더에 복사한 뒤 다시 실행해 주세요.')
    const task = new AbortController()
    const { signal } = task
    running = task
    let directory: string | undefined
    let mac: StagedMacUpdate | undefined
    let fallback = messages.network
    try {
      if (!prepared) publish('checking')
      const release = await findArotRelease(currentVersion, signal)
      if (signal.aborted) return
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
      mkdirSync(root, { recursive: true, mode: 0o700 })
      directory = mkdtempSync(join(root, 'fetch-'))
      publish('downloading', { availableVersion, percent: 0 })
      const file = await downloadArotRelease(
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
      if (cause instanceof ArotReleaseError) {
        if (cause.code === 'rateLimit') retryAt = cause.retryAt ?? Date.now() + 60_000
        if (prepared && (cause.code === 'network' || cause.code === 'rateLimit')) return
      }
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
    [AROT_UPDATE.setEnabled]: setEnabled,
    [AROT_UPDATE.check]: () => {
      void check()
    },
    [AROT_UPDATE.restart]: restart,
  }
  for (const [channel, invoke] of Object.entries(commands)) {
    ipcMain.handle(channel, (event, value: unknown) => {
      if (event.sender !== trustedWindow() || event.senderFrame !== event.sender.mainFrame)
        throw Error('Only the local home page can manage updates.')
      return invoke(value)
    })
  }

  const autoCheck = () => {
    void check(true)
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
    const restart = updateRestartRequested()
    if (!prepared) return
    if (!enabled && !restart) return clearPrepared()
    const { release, file, mac } = prepared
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
