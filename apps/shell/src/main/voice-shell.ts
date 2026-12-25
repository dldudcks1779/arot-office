/**
 * The shell's side of voice notes: what a recording keeps open, and what the
 * page of the shell shows of it. The recording itself belongs to
 * `apps/voice/src/main/voice-main.ts`.
 *
 * As long as sound is recorded the app may not end and no update may be
 * installed without a word, and a window that is closed is only hidden.
 */
import { app, ipcMain, type BrowserWindow, type NativeImage, type WebContents } from 'electron'
import {
  holdUpdateForRecording,
  canHideWindow,
  deleteUnsavedAfterAsking,
  leaveVoice,
  listUnsavedRecordings,
  onVoiceChanged,
  removeSpeechModels,
  requestVoiceWindowClose,
  setVoiceShell,
  showVoiceRecording,
  speechModelsSize,
  startVoice,
  voiceIsBusy,
  voiceIsSettled,
  voiceRecording,
  type VoiceShell,
} from '../../../voice/src/main/voice-main'
import { resetSheetsShuttingDown } from '../../../sheets/src/main/sheets-main'
import { VOICE_SHELL_CHANNELS, type RecordingNow } from '../shared/voice-api'
import { activateDetached, detachedWindowForWebContents } from './detached-windows'
import { syncQuickLookTray } from './quick-look/quick-look-window'
import type { TabManager } from './tab-manager'
import { cancelUpdateRestart, setUpdateRestartGate } from './update-restart'

export interface VoiceShellDeps {
  window(): BrowserWindow | null
  /** Shows the shell window, and makes one when there is none. */
  reveal(): void
  /** The tabs, or null while there is no shell window. */
  manager(): TabManager | null
  fileSaved(contents: WebContents, filePath: string): void
  titleChanged(contents: WebContents, title: string): void
  folderFor(contents: WebContents): string | null
  trayIcon(): NativeImage | null
  hwp: VoiceShell['hwp']
  isOpen(path: string): boolean
  openDocument(path: string): void
  writeNewDocument: VoiceShell['writeNewDocument']
}

let deps: VoiceShellDeps | null = null
/** Windows that are only away because a recording goes on without them. */
let away: BrowserWindow[] = []
/** An update the person asked for during a recording. */
let heldInstall: (() => void) | null = null
let askingToQuit = false
let systemEnding = false

/** The Dock icon on a Mac, also when a recording sent the windows away. */
export function windowsComeBack(): void {
  comeBack()
}

function comeBack(): void {
  const windows = away
  away = []
  for (const window of windows) {
    if (window.isDestroyed()) continue
    if (window.isMinimized()) window.restore()
    window.show()
  }
}

function goAway(how: 'hide' | 'minimize', windows: readonly BrowserWindow[]): void {
  for (const window of windows) {
    if (window.isDestroyed()) continue
    if (how === 'hide') window.hide()
    else window.minimize()
    away.push(window)
  }
}

function show(contents: WebContents): void {
  comeBack()
  const detached = detachedWindowForWebContents(contents.id)
  if (detached) return void activateDetached(`detached:${contents.id}`)
  deps?.reveal()
  const manager = deps?.manager()
  const id = manager?.tabIdForWebContents(contents.id)
  if (manager && id) manager.activateTab(id)
}

function openSession(session: string): void {
  comeBack()
  deps?.reveal()
  deps?.manager()?.openVoiceTab({ session })
}

const recordingNow = (): RecordingNow | null => {
  const now = voiceRecording()
  return now && { paused: now.paused }
}

function changed(): void {
  syncQuickLookTray()
  deps?.manager()?.refresh()
  const page = deps?.window()?.webContents
  if (page && !page.isDestroyed()) {
    page.send(VOICE_SHELL_CHANNELS.recordingChanged, recordingNow())
    page.send(VOICE_SHELL_CHANNELS.unsavedChanged)
  }
  if (!voiceRecording()) comeBack()
  if (heldInstall && voiceIsSettled()) {
    const install = heldInstall
    heldInstall = null
    install()
  }
}

/** Once, when the app is ready and offers voice notes. */
export function installVoiceShell(given: VoiceShellDeps): void {
  deps = given
  setVoiceShell({
    showRecording: (session, contents) => (contents ? show(contents) : openSession(session)),
    showTab: show,
    fileSaved: given.fileSaved,
    titleChanged: given.titleChanged,
    folderFor: given.folderFor,
    trayIcon: given.trayIcon,
    hwp: given.hwp,
    isOpen: given.isOpen,
    openDocument: given.openDocument,
    writeNewDocument: given.writeNewDocument,
  })
  setUpdateRestartGate((goOn) => {
    if (!voiceIsBusy()) return false
    heldInstall = goOn
    void holdUpdateForRecording(given.window() ?? undefined)
    return true
  })
  registerIpc()
  onVoiceChanged(changed)
  void startVoice()
}

function registerIpc(): void {
  const isShell = (sender: WebContents): boolean => deps?.window()?.webContents === sender
  const handle = <T>(channel: string, otherwise: T, run: (arg: unknown) => T | Promise<T>): void =>
    ipcMain.handle(channel, (event, arg: unknown) => (isShell(event.sender) ? run(arg) : otherwise))
  handle(VOICE_SHELL_CHANNELS.recording, null, recordingNow)
  handle(VOICE_SHELL_CHANNELS.showRecording, undefined, () => showVoiceRecording())
  handle(VOICE_SHELL_CHANNELS.unsaved, [], async () =>
    (await listUnsavedRecordings()).map(
      ({ session, createdAt, durationMs, bytes, addedTo, unread, name }) => ({
        ...{ session, createdAt, durationMs, bytes, addedTo, unread, name },
      }),
    ),
  )
  handle(VOICE_SHELL_CHANNELS.openUnsaved, undefined, (session) => {
    if (typeof session === 'string') openSession(session)
  })
  handle(VOICE_SHELL_CHANNELS.deleteUnsaved, undefined, async (session) => {
    if (typeof session === 'string') {
      await deleteUnsavedAfterAsking(deps?.window() ?? undefined, session)
    }
  })
  handle(VOICE_SHELL_CHANNELS.modelsSize, 0, speechModelsSize)
  handle(VOICE_SHELL_CHANNELS.removeModels, undefined, removeSpeechModels)
}

/**
 * The computer shuts down, or the person signs out. Nothing is asked and nothing
 * waits from here on: the recorder ends its recording by itself.
 */
export function systemIsEnding(): void {
  systemEnding = true
}

/** A recording would lose its window. One in a window of its own keeps that one. */
export function recordingHoldsWindow(): boolean {
  if (systemEnding) return false
  const contents = voiceRecording()?.contents
  return voiceRecording() !== null && !(contents && detachedWindowForWebContents(contents.id))
}

/** Asks what becomes of the recording. True: the window may close now, like any other. */
export async function mayCloseDespiteRecording(window: BrowserWindow): Promise<boolean> {
  const answer = await requestVoiceWindowClose(window)
  if (answer === 'hide' || answer === 'minimize') goAway(answer, [window])
  return answer === 'close'
}

/**
 * The last window is closed. True: the app goes on, because it records. Where no
 * icon can bring a window back, one is left in the taskbar.
 */
export function recordingHoldsApp(): boolean {
  if (systemEnding || !voiceRecording()) return false
  void canHideWindow().then((can) => {
    if (can) return
    deps?.reveal()
    deps?.window()?.minimize()
  })
  return true
}

/**
 * The app is asked to end. True: not yet. The shell window asks about a recording
 * when it closes; here it is asked when there is none, or when the recording has a
 * window of its own, whose end would be taken for the end of a tab.
 *
 * The spreadsheets were told of the quit before the shell was, and would go on
 * closing without a question; so they are told at once that it is held.
 */
export function recordingHoldsQuit(): boolean {
  const held = asksBeforeQuit()
  if (held) resetSheetsShuttingDown()
  return held
}

function asksBeforeQuit(): boolean {
  if (systemEnding) return false
  if (askingToQuit) return true
  const recording = voiceRecording()
  if (!recording) return false
  if (deps?.window() && recordingHoldsWindow()) return false
  cancelUpdateRestart()
  void askToQuit(recording.contents)
  return true
}

async function askToQuit(contents: WebContents | null): Promise<void> {
  askingToQuit = true
  try {
    const own = contents ? detachedWindowForWebContents(contents.id) : undefined
    if (!own) deps?.reveal()
    const window = own ?? deps?.window()
    if (!window) return
    const answer = await requestVoiceWindowClose(window)
    if (answer === 'close') {
      askingToQuit = false
      return app.quit()
    }
    const shell = deps?.window()
    if (answer !== 'stay') goAway(answer, shell && shell !== window ? [window, shell] : [window])
  } finally {
    askingToQuit = false
  }
}

const LEAVE_WITHIN_MS = 10_000
let left = false

/**
 * Every window is closed and the app ends. True: what voice notes still write has
 * to be on the disk first, and then the app is ended again.
 */
export function voiceHoldsEnd(): boolean {
  if (!deps || left || systemEnding) return false
  const late = new Promise((resolve) => setTimeout(resolve, LEAVE_WITHIN_MS))
  void Promise.race([leaveVoice().catch(() => {}), late]).then(() => {
    left = true
    // Not at once: a quit inside the very event that was held goes unheard.
    setImmediate(() => app.quit())
  })
  return true
}
