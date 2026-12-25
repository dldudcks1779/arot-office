/** What a recording keeps open: the window, the app, and the version that records. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  isAppShuttingDown,
  markAppShuttingDown,
  resetAppShuttingDown,
} from '@genoffice/electron-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { closeGuardDecision, ShutdownLatch } from '../../sheets/src/main/close-guard'
import { createSessionRecorder, sessionRecordPath } from '../src/main/session-record'

type Recording = { paused: boolean; contents: { id: number } | null } | null
const voice = vi.hoisted(() => ({
  recording: null as Recording,
  settled: true,
  answer: 'close' as 'close' | 'hide' | 'minimize' | 'stay',
  canHide: true,
  listeners: [] as (() => void)[],
  hooks: null as null | Record<string, (...args: unknown[]) => unknown>,
  left: 0,
  held: 0,
}))
const electron = vi.hoisted(() => ({
  quit: 0,
  handlers: new Map<string, (event: { sender: unknown }, arg?: unknown) => unknown>(),
}))

vi.mock('electron', () => ({
  app: { quit: () => void electron.quit++ },
  ipcMain: {
    handle: (channel: string, run: never) => electron.handlers.set(channel, run),
  },
}))
vi.mock('../../voice/src/main/voice-main', () => ({
  canHideWindow: () => Promise.resolve(voice.canHide),
  deleteUnsavedAfterAsking: vi.fn(),
  holdUpdateForRecording: () => Promise.resolve(void voice.held++),
  leaveVoice: () => Promise.resolve(void voice.left++),
  listUnsavedRecordings: () => Promise.resolve([]),
  onVoiceChanged: (listener: () => void) => voice.listeners.push(listener),
  removeSpeechModels: vi.fn(),
  requestVoiceWindowClose: () => Promise.resolve(voice.answer),
  setVoiceShell: (hooks: never) => (voice.hooks = hooks),
  showVoiceRecording: vi.fn(),
  speechModelsSize: () => Promise.resolve(7),
  startVoice: () => Promise.resolve(),
  voiceIsBusy: () => voice.recording !== null,
  voiceIsSettled: () => voice.recording === null && voice.settled,
  voiceRecording: () => voice.recording,
}))
const sheets = new ShutdownLatch()
vi.mock('../../sheets/src/main/sheets-main', () => ({
  resetSheetsShuttingDown: () => {
    sheets.reset()
    resetAppShuttingDown()
  },
}))
const detached = vi.hoisted(() => new Map<number, unknown>())
vi.mock('../src/main/detached-windows', () => ({
  activateDetached: vi.fn(),
  detachedWindowForWebContents: (id: number) => detached.get(id),
}))
vi.mock('../src/main/quick-look/quick-look-window', () => ({ syncQuickLookTray: vi.fn() }))

class FakeWindow {
  state: 'shown' | 'hidden' | 'minimized' = 'shown'
  webContents = { isDestroyed: () => false, send: vi.fn() }
  isDestroyed = () => false
  isMinimized = () => this.state === 'minimized'
  hide = () => void (this.state = 'hidden')
  minimize = () => void (this.state = 'minimized')
  show = () => void (this.state = 'shown')
  restore = this.show
}

let shell: typeof import('../src/main/voice-shell')
let updates: typeof import('../src/main/update-restart')
let window: FakeWindow | null
const manager = { openVoiceTab: vi.fn(), refresh: vi.fn(), tabIdForWebContents: () => undefined }
const changed = () => voice.listeners.forEach((listener) => listener())
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  Object.assign(voice, { recording: null, settled: true, answer: 'close', canHide: true })
  Object.assign(voice, { listeners: [], left: 0, held: 0 })
  electron.quit = 0
  detached.clear()
  window = new FakeWindow()
  shell = await import('../src/main/voice-shell')
  updates = await import('../src/main/update-restart')
  shell.installVoiceShell({
    window: () => window as never,
    reveal: () => (window ??= new FakeWindow()).show(),
    manager: () => manager as never,
    fileSaved: vi.fn(),
    titleChanged: vi.fn(),
    folderFor: () => null,
    trayIcon: () => null,
  })
})

describe('closing the window', () => {
  it('only hides it while the recording goes on, and brings it back at the end', async () => {
    voice.recording = { paused: false, contents: null }
    expect(shell.recordingHoldsWindow()).toBe(true)
    voice.answer = 'hide'
    expect(await shell.mayCloseDespiteRecording(window as never)).toBe(false)
    expect(window!.state).toBe('hidden')
    changed()
    expect(window!.state).toBe('hidden')
    voice.recording = null
    changed()
    expect(window!.state).toBe('shown')
  })

  it('brings it back from the Dock while the recording goes on', async () => {
    voice.recording = { paused: false, contents: null }
    voice.answer = 'hide'
    expect(await shell.mayCloseDespiteRecording(window as never)).toBe(false)
    expect(window!.state).toBe('hidden')
    shell.windowsComeBack()
    expect(window!.state).toBe('shown')
  })

  it('does not ask when the recording has a window of its own', () => {
    detached.set(5, new FakeWindow())
    voice.recording = { paused: false, contents: { id: 5 } }
    expect(shell.recordingHoldsWindow()).toBe(false)
  })
})

describe('ending the app', () => {
  it('goes on as always without a recording', () => {
    expect(shell.recordingHoldsApp()).toBe(false)
    expect(shell.recordingHoldsQuit()).toBe(false)
  })

  it('waits for an answer when no window is there, and ends after [Finish]', async () => {
    voice.recording = { paused: false, contents: null }
    expect(shell.recordingHoldsApp()).toBe(true)
    window = null
    expect(shell.recordingHoldsQuit()).toBe(true)
    expect(shell.recordingHoldsQuit()).toBe(true)
    await settle()
    expect(electron.quit).toBe(1)
    expect(window).not.toBeNull()
  })

  it('hides every window when the recording in a window of its own goes on', async () => {
    const own = new FakeWindow()
    detached.set(5, own)
    voice.recording = { paused: false, contents: { id: 5 } }
    voice.answer = 'hide'
    expect(shell.recordingHoldsQuit()).toBe(true)
    await settle()
    expect([own.state, window!.state]).toEqual(['hidden', 'hidden'])
    expect(electron.quit).toBe(0)
  })

  it.each(['stay', 'hide'] as const)(
    'that is called off (%s) leaves nothing ending: a changed spreadsheet is asked about',
    async (answer) => {
      detached.set(5, new FakeWindow())
      voice.recording = { paused: false, contents: { id: 5 } }
      voice.answer = answer
      const closing = () =>
        closeGuardDecision({
          pendingEdits: 3,
          destroyed: false,
          shuttingDown: sheets.active || isAppShuttingDown(),
        })
      for (let times = 0; times < 2; times++) {
        // The spreadsheets hear of a quit before the shell does (`before-quit` in sheets-main).
        sheets.mark()
        markAppShuttingDown()
        expect(closing()).toBe('proceed')
        expect(shell.recordingHoldsQuit()).toBe(true)
        expect(closing()).toBe('prompt')
        await settle()
        expect(closing()).toBe('prompt')
      }
    },
  )

  it('asks nothing and waits for nothing when the computer shuts down', () => {
    voice.recording = { paused: false, contents: null }
    shell.systemIsEnding()
    expect(shell.recordingHoldsWindow()).toBe(false)
    expect(shell.recordingHoldsApp()).toBe(false)
    window = null
    expect(shell.recordingHoldsQuit()).toBe(false)
    expect(shell.voiceHoldsEnd()).toBe(false)
    expect(voice.left).toBe(0)
  })

  it('leaves a window in the taskbar where no icon can bring one back', async () => {
    voice.recording = { paused: false, contents: null }
    voice.canHide = false
    window = null
    expect(shell.recordingHoldsApp()).toBe(true)
    await settle()
    expect(window!.state).toBe('minimized')
  })

  it('waits once for what is still being written', async () => {
    expect(shell.voiceHoldsEnd()).toBe(true)
    // Electron does not hear a quit while it still tells of the one that was held.
    await new Promise(process.nextTick)
    expect([voice.left, electron.quit]).toEqual([1, 0])
    await settle()
    expect([voice.left, electron.quit]).toEqual([1, 1])
    expect(shell.voiceHoldsEnd()).toBe(false)
  })
})

describe('an update', () => {
  it('is installed when the recording is over and settled', () => {
    const install = vi.fn()
    expect(updates.updateRestartHeld(install)).toBe(false)
    voice.recording = { paused: false, contents: null }
    expect(updates.updateRestartHeld(install)).toBe(true)
    expect(voice.held).toBe(1)
    Object.assign(voice, { recording: null, settled: false })
    changed()
    expect(install).not.toHaveBeenCalled()
    voice.settled = true
    changed()
    changed()
    expect(install).toHaveBeenCalledTimes(1)
  })
})

describe('a restart into an update', () => {
  it('brings the tabs back although the app is told to end twice', () => {
    const dir = mkdtempSync(join(tmpdir(), 'session-'))
    const record = createSessionRecorder({ userDataDir: dir })
    const tabs = [{ kind: 'docs' as const, title: 'one.docx', filePath: 'C:\\one.docx' }]
    const ending = () => updates.updateRestartBegins() && record.holdTabsForUpdateRestart()
    record.startRun({ restoreRun: false })
    record.update({ tabs })
    // One that was called off counts for nothing.
    updates.requestUpdateRestart()
    expect(updates.updateRestartBegins()).toBe(true)
    updates.cancelUpdateRestart()
    expect(updates.updateRestartBegins()).toBe(false)

    updates.requestUpdateRestart()
    ending()
    record.update({ tabs: [] })
    ending()
    record.markUpdateRestart()
    const kept = JSON.parse(readFileSync(sessionRecordPath(dir), 'utf8'))
    expect(kept).toMatchObject({ updateRestart: true, tabs })
    rmSync(dir, { recursive: true })
  })
})

describe('the page of the shell', () => {
  it('is told of the recording, and nobody else is', async () => {
    const ask = (channel: string, sender: unknown = window!.webContents) =>
      electron.handlers.get(`voice-shell:${channel}`)!({ sender })
    voice.recording = { paused: true, contents: null }
    changed()
    expect(window!.webContents.send).toHaveBeenCalledWith('voice-shell:recording-changed', {
      paused: true,
    })
    expect(ask('recording')).toEqual({ paused: true })
    expect(ask('recording', {})).toBeNull()
    expect(await ask('models-size')).toBe(7)
    expect(await ask('models-size', {})).toBe(0)
  })

  it('gets a tab for a recording that has none', () => {
    voice.hooks!.showRecording!('abc', null)
    expect(manager.openVoiceTab).toHaveBeenCalledWith({ session: 'abc' })
  })
})
