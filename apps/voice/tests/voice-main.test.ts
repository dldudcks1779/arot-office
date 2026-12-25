/** What the tabs and the shell meet: one recording for the whole app, and what is asked when something closes. */
import { EventEmitter } from 'node:events'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { VoiceNote } from '@genoffice/voice-note'
import type {
  NoteScreen,
  OpenSoundResult,
  SaveResult,
  StartResult,
  VoiceScreen,
} from '../src/shared/ipc'
import { FakeSpeech, until } from './desk-helpers'
import { FakeRecording } from './fake-recorder'

type Handler = (event: { sender: { id: number } }, ...args: unknown[]) => unknown

const electron = vi.hoisted(() => ({
  userData: '',
  nextId: 1,
  handlers: new Map<string, unknown>(),
  /** The answers to come, by the text of the button, and the questions that were asked. */
  answers: [] as string[],
  questions: [] as string[],
  details: [] as (string | undefined)[],
  /** Every question after the first one waits for it. */
  held: undefined as Promise<void> | undefined,
  /** The places to come in the save dialog; null backs out. */
  places: [] as (string | null)[],
  notifications: [] as { title: string; click: () => void }[],
  permission: null as null | ((permission: string) => boolean),
  request: null as null | ((url: string) => boolean),
}))

class FakeContents extends EventEmitter {
  readonly id = electron.nextId++
  readonly sent: [string, ...unknown[]][] = []
  gone = false
  isDestroyed = () => this.gone
  isFocused = () => false
  setWindowOpenHandler = () => {}
  loadURL = () => Promise.resolve()
  send = (channel: string, ...args: unknown[]) => void this.sent.push([channel, ...args])
  destroy() {
    this.gone = true
    this.emit('destroyed')
  }
}

vi.mock('electron', () => {
  const on = (channel: string, handler: unknown) => electron.handlers.set(channel, handler)
  return {
    app: {
      isPackaged: false,
      getAppPath: () => process.cwd(),
      getPath: () => electron.userData,
    },
    BrowserWindow: { fromWebContents: () => null, getFocusedWindow: () => null },
    WebContentsView: class {
      webContents = new FakeContents()
    },
    Notification: class {
      static isSupported = () => true
      click = () => {}
      constructor(readonly options: { title: string }) {}
      on(_event: string, handler: () => void) {
        this.click = handler
      }
      show() {
        electron.notifications.push({ title: this.options.title, click: () => this.click() })
      }
    },
    Tray: class {},
    Menu: {},
    ipcMain: { handle: on, on },
    dialog: {
      showMessageBox: async (...args: unknown[]) => {
        const options = args.at(-1) as { message: string; detail?: string; buttons: string[] }
        electron.questions.push(options.message)
        electron.details.push(options.detail)
        if (electron.questions.length > 1) await electron.held
        if (options.buttons.length === 1) return Promise.resolve({ response: 0 })
        const answer = electron.answers.shift()
        const response = options.buttons.indexOf(answer ?? '')
        if (response < 0) throw new Error(`${options.message}: no button “${answer}”`)
        return Promise.resolve({ response })
      },
      showOpenDialog: () => {
        const path = electron.places.shift() ?? null
        return Promise.resolve({ canceled: path === null, filePaths: path === null ? [] : [path] })
      },
      showSaveDialog: () => {
        const filePath = electron.places.shift() ?? null
        return Promise.resolve({ canceled: filePath === null, filePath: filePath ?? '' })
      },
    },
    session: {
      fromPartition: () => ({
        protocol: { handle: () => {} },
        webRequest: {
          onBeforeRequest: (
            ask: (d: { url: string }, answer: (a: { cancel: boolean }) => void) => void,
          ) => {
            electron.request = (url) => {
              let allowed = false
              ask({ url }, ({ cancel }) => (allowed = !cancel))
              return allowed
            }
          },
        },
        setSpellCheckerEnabled: () => {},
        setPermissionCheckHandler: () => {},
        setPermissionRequestHandler: (
          ask: (c: unknown, permission: string, answer: (yes: boolean) => void) => void,
        ) => {
          electron.permission = (permission) => {
            let allowed = false
            ask(null, permission, (yes) => (allowed = yes))
            return allowed
          }
        },
      }),
    },
    net: {},
    shell: { openExternal: () => Promise.resolve() },
    systemPreferences: {},
    utilityProcess: {},
  }
})

/** A file on a drive that does not answer, until it is let go. */
const stuck = vi.hoisted(() => ({ name: '', waiting: [] as (() => void)[] }))
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  const open = (async (path: string, ...rest: never[]) => {
    if (stuck.name && String(path).endsWith(stuck.name)) {
      await new Promise<void>((goOn) => stuck.waiting.push(goOn))
    }
    return real.open(path, ...rest)
  }) as typeof real.open
  return { ...real, open, default: { ...real, open } }
})
const letGo = (): void => {
  stuck.name = ''
  for (const goOn of stuck.waiting.splice(0)) goOn()
}

/** A recorder is at work in its folder and answers nobody. */
const silent = vi.hoisted(() => ({ recorder: false }))
vi.mock('@genoffice/voice-recorder', async (original) => ({
  ...(await original<object>()),
  readyRecorderProgram: (program: string) => Promise.resolve(program),
  startRecording: (...order: Parameters<typeof FakeRecording.start>) => {
    started(order[0].program)
    return FakeRecording.start(...order)
  },
  findRecording: () =>
    silent.recorder ? Promise.reject(new Error('it does not answer')) : FakeRecording.find(),
}))

/** Whether this Linux desktop says that it has a place for icons. Only a Linux is asked. */
const desktop = vi.hoisted(() => ({ hasIcons: true }))
vi.mock('node:child_process', async (original) => {
  const real = await original<typeof import('node:child_process')>()
  const execFile = (program: string, ...rest: unknown[]) =>
    program === 'gdbus'
      ? (rest.at(-1) as (error: null, said: string) => void)(null, `(${desktop.hasIcons},)`)
      : (real.execFile as (...args: unknown[]) => unknown)(program, ...rest)
  return { ...real, execFile, default: { ...real, execFile } }
})

const started = vi.fn<(program: string) => void>()

const speech = new FakeSpeech()
/** Whether this computer has room to write down a recording while it goes on. */
const beside = vi.hoisted(() => ({ hasRoom: false }))
vi.mock('@genoffice/speech', async (original) => ({
  ...(await original<object>()),
  canHearBeside: () => beside.hasRoom,
  appSpeech: () =>
    Object.assign(speech, {
      setRecording: (on: boolean) => void (recordingSaid = on),
      stopAll: () => Promise.resolve(),
    }),
}))
let recordingSaid = false

vi.mock('../src/main/voice-tool', async (original) => {
  const real = await original<typeof import('../src/main/voice-tool')>()
  real.VoiceTool.prototype.recover = (dir) =>
    silent.recorder
      ? Promise.reject(new real.VoiceToolError('in-use'))
      : Promise.resolve(JSON.parse(readFileSync(join(dir, 'session.json'), 'utf8')))
  return real
})

/** Opens every file as three seconds of sound, or says why not. */
const opening = vi.hoisted(() => ({
  paths: [] as string[],
  fails: null as string | null,
  /** It is not done before this is called, or the tab is closed. */
  goOn: null as (() => void) | null,
  holds: false,
  aborted: false,
}))
vi.mock('../src/main/sound-files', async (original) => {
  const real = await original<typeof import('../src/main/sound-files')>()
  const { WorkFolders } = await import('../src/main/work-folders')
  real.SoundFiles.prototype.open = async (path, { language, signal, onProgress }) => {
    opening.paths.push(path)
    onProgress?.(0.5)
    if (opening.holds) {
      await new Promise<void>((resolve, reject) => {
        opening.goOn = resolve
        signal.addEventListener('abort', () => {
          opening.aborted = true
          reject(signal.reason as Error)
        })
      })
    }
    if (opening.fails) throw new real.OpenSoundError(opening.fails as never)
    const folders = new WorkFolders(join(electron.userData, 'voice'))
    const audio = [{ file: 'audio/0001.mp3', durationMs: 3_000, originalName: basename(path) }]
    const session = await folders.create({
      ...{ id: crypto.randomUUID(), kind: 'import', language, savedPath: null, audio },
      createdAt: new Date().toISOString(),
    })
    mkdirSync(folders.file(session, 'audio'))
    writeFileSync(folders.file(session, 'audio', '0001.mp3'), 'sound')
    return { session, damaged: path.includes('cut') }
  }
  real.SoundFiles.prototype.forEngine = (_sound, folder) =>
    Promise.resolve({ path: folder, raw: 's16' })
  return real
})

// Reading all of it the first time takes as long as the computer is busy. That is
// done here, where no time is set for it; each test then gets its own copy soon.
let main = await import('../src/main/voice-main')
const shell = {
  showRecording: vi.fn(),
  showTab: vi.fn(),
  fileSaved: vi.fn(),
  titleChanged: vi.fn(),
  folderFor: () => null,
  trayIcon: () => null,
  hwp: {
    convert: vi.fn((docx: Uint8Array, format: string) =>
      Promise.resolve({ bytes: Buffer.from(`${format} of ${Buffer.from(docx)}`), losses: [] }),
    ),
    confirm: vi.fn(() => Promise.resolve(true)),
  },
  isOpen: vi.fn((_path: string) => false),
  openDocument: vi.fn(),
  writeNewDocument: vi.fn((_contents: unknown, fileName: string, _bytes: Uint8Array) =>
    Promise.resolve(`C:\\문서\\${fileName}`),
  ),
}

beforeEach(async () => {
  electron.userData = mkdtempSync(join(tmpdir(), '녹음 앱-'))
  // Never one that could open the microphone: this one is no program at all.
  const recorder = join(electron.userData, 'ieum-voice-recorder')
  writeFileSync(recorder, '')
  vi.stubEnv('IEUM_VOICE_RECORDER', recorder)
  Object.assign(electron, {
    answers: [],
    questions: [],
    details: [],
    held: undefined,
    places: [],
    notifications: [],
  })
  desktop.hasIcons = true
  Object.assign(opening, { paths: [], fails: null, goOn: null, holds: false, aborted: false })
  speech.begin()
  FakeRecording.running = null
  silent.recorder = false
  beside.hasRoom = false
  letGo()
  recordingSaid = false
  vi.clearAllMocks()
  vi.resetModules()
  const { setUiLang } = await import('@genoffice/i18n')
  setUiLang('ko')
  main = await import('../src/main/voice-main')
  main.configureVoiceRuntime({ preloadPath: 'preload.js', rendererDir: 'renderer' })
  main.setVoiceShell(shell)
})
afterEach(async () => {
  for (const tab of tabs.splice(0)) if (!tab.contents.gone) tab.contents.destroy()
  await main.leaveVoice()
  vi.unstubAllEnvs()
  rmSync(electron.userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

const tabs: Tab[] = []
class Tab {
  readonly contents: FakeContents
  constructor(open?: { path: string } | { session: string }, app = main) {
    this.contents = app.createVoiceView(open).webContents as unknown as FakeContents
    tabs.push(this)
  }
  ask<T>(channel: string, ...args: unknown[]): Promise<T> {
    const handler = electron.handlers.get(`voice:${channel}`) as Handler
    return Promise.resolve(handler({ sender: { id: this.contents.id } }, ...args)) as Promise<T>
  }
  load<S extends VoiceScreen['screen']>(screen: S): Promise<Extract<VoiceScreen, { screen: S }>> {
    return this.ask<VoiceScreen>('load').then((shown) => {
      expect(shown.screen).toBe(screen)
      return shown as Extract<VoiceScreen, { screen: S }>
    })
  }
  record(): Promise<StartResult> {
    return this.ask('record', { microphone: null, language: 'ko' })
  }
  mayClose(): Promise<boolean> {
    return main.requestVoiceClose(this.contents as never)
  }
  close(): void {
    this.contents.destroy()
  }
}

/** A tab that has been recording for five seconds. */
async function recording(): Promise<{ tab: Tab; recorder: FakeRecording }> {
  const tab = new Tab()
  await tab.load('start')
  expect(await tab.record()).toEqual({ ok: true, already: false })
  const recorder = FakeRecording.running!
  recorder.at(5_000)
  await tab.load('recording')
  return { tab, recorder }
}

const edited = ({ manifest, transcript, notes }: VoiceNote) => ({
  language: manifest.language,
  models: manifest.models,
  transcript,
  notes,
})
const reloaded = (tab: Tab): Promise<void> =>
  until('a reload', () => tab.contents.sent.at(-1)?.[0] === 'voice:reload')
const soundOf = (session: string): string =>
  join(electron.userData, 'voice', 'sessions', session, 'audio', '0001.opus')
const place = (name: string): string => join(electron.userData, name)

describe('a recorder that nobody named', () => {
  it('is not started, though a build of this repository has one', async () => {
    vi.stubEnv('IEUM_VOICE_RECORDER', '')
    const tab = new Tab()
    await tab.load('start')
    expect(await tab.record()).toEqual({ ok: false, why: 'no-recorder' })
    await tab.ask('meter-start', null)
    expect(tab.contents.sent.at(-1)).toEqual(['voice:meter', { type: 'failed', why: 'failed' }])
    expect(started).not.toHaveBeenCalled()
    expect(existsSync(join(electron.userData, 'voice', 'sessions'))).toBe(false)
  })

  it('is not looked for for ever: nothing is being recorded', async () => {
    vi.stubEnv('IEUM_VOICE_RECORDER', '')
    await main.startVoice()
    expect(main.voiceIsBusy()).toBe(false)
  })
})

describe('an audio file', () => {
  const openSound = (tab: Tab) => tab.ask<OpenSoundResult>('open-sound', { language: 'ko' })

  it('becomes a note in its tab, under its own name, and is written down', async () => {
    const tab = new Tab()
    await tab.load('start')
    electron.places = [place('회의 cut.mp3')]
    expect(await openSound(tab)).toEqual({ ok: true, damaged: true })
    expect(tab.contents.sent).toContainEqual(['voice:opening-sound', 0.5])
    await reloaded(tab)
    const shown = await tab.load('note')
    expect(shown).toMatchObject({ title: '회의 cut', filePath: null, justRecorded: false })
    expect(shown.note.manifest).toMatchObject({ durationMs: 3_000, language: 'ko' })
    expect(shown.note.manifest.audio).toMatchObject([
      { file: 'audio/0001.mp3', source: 'imported', originalName: '회의 cut.mp3' },
    ])
    await until('the writing down', () => speech.asked.length > 0)
    expect(speech.asked.at(-1)!.sounds).toMatchObject([{ raw: 's16', durationMs: 3_000 }])
    expect(await main.listUnsavedRecordings()).toMatchObject([{ durationMs: 3_000 }])
    // One tab, one note.
    expect(await openSound(tab)).toEqual({ ok: false, why: 'not-possible' })
  })

  it('that cannot be opened leaves the start as it is, and says why', async () => {
    const tab = new Tab()
    await tab.load('start')
    electron.places = [null, place('call.amr')]
    expect(await openSound(tab)).toEqual({ ok: false, why: 'canceled' })
    expect(opening.paths).toEqual([])
    opening.fails = 'amr'
    expect(await openSound(tab)).toEqual({ ok: false, why: 'amr' })
    await tab.load('start')
    expect(await tab.record()).toEqual({ ok: true, already: false })
  })

  it('is let go when the person says so, and when the tab is closed', async () => {
    opening.holds = true
    const tab = new Tab()
    await tab.load('start')
    electron.places = [place('a.mp3'), place('b.mp3')]
    const first = openSound(tab)
    await until('the opening', () => opening.goOn)
    expect(await openSound(tab)).toEqual({ ok: false, why: 'not-possible' })
    await tab.ask('open-sound-cancel')
    expect(await first).toEqual({ ok: false, why: 'canceled' })

    opening.aborted = false
    const second = openSound(tab)
    await until('the opening', () => opening.paths.length === 2)
    tab.close()
    expect(await second).toEqual({ ok: false, why: 'canceled' })
    expect(opening.aborted).toBe(true)
  })
})

describe('a recording', () => {
  it('is one for the whole app', async () => {
    const { recorder } = await recording()
    const other = new Tab()
    expect(await other.record()).toEqual({ ok: true, already: true })
    expect(shell.showRecording).toHaveBeenCalledWith(recorder.session, tabs[0]!.contents)
    expect(FakeRecording.running).toBe(recorder)
    await other.load('start')
  })

  it('leaves the microphone to the recorder: another tab does not open it to show how loud it is', async () => {
    await recording()
    const other = new Tab()
    await other.load('start')
    await other.ask('meter-start', null)
    expect(other.contents.sent.at(-1)).toEqual([
      'voice:meter',
      { type: 'failed', why: 'recording' },
    ])
  })

  it('becomes a note in its tab, and the person is asked what becomes of it', async () => {
    const { tab, recorder } = await recording()
    const memo = await tab.ask<{ atMs: number }>('add-item', { kind: 'memo', text: 'ask again' })
    expect(memo).toMatchObject({ atMs: 5_000 })
    expect(await tab.ask('command', { type: 'finish' })).toBe(true)
    await until('a reload', () => tab.contents.sent.at(-1)?.[0] === 'voice:reload')
    const shown = await tab.load('note')
    expect(shown).toMatchObject({
      filePath: null,
      justRecorded: true,
      unsavedSound: 'recording',
      hearing: { kind: 'idle' },
    })
    expect(shown.title).toMatch(/^녹음 \d{4}-\d\d-\d\d \d\d\.\d\d$/)
    expect(shown.note.notes.items).toMatchObject([{ text: 'ask again', atMs: 5_000 }])
    expect(speech.asked).toHaveLength(0)

    electron.places = [null]
    const request = { mode: 'save', note: edited(shown.note) }
    expect(await tab.ask<SaveResult>('save', request)).toEqual({ ok: false, why: 'canceled' })
    expect(existsSync(soundOf(recorder.session))).toBe(true)
    await tab.ask('keep-for-later')
    await until('the writing down', () => speech.asked.length === 1)
    expect(await main.listUnsavedRecordings()).toMatchObject([{ session: recorder.session }])
    expect((await tab.load('note')).justRecorded).toBe(false)
  })

  it('that was written down while it went on has its text as soon as the voices are known', async () => {
    beside.hasRoom = true
    const { tab, recorder } = await recording()
    const durationMs = 6 * 60_000
    const audio = [{ file: 'audio/0001.opus', startMs: 0, durationMs }]
    writeFileSync(
      join(electron.userData, 'voice', 'sessions', recorder.session, 'session.json'),
      JSON.stringify({ version: 1, state: 'recording', durationMs, audio, gaps: [] }),
    )
    const { VoiceTool } = await import('../src/main/voice-tool')
    vi.spyOn(VoiceTool.prototype, 'measure').mockResolvedValue([durationMs])
    speech.allow(100)
    recorder.at(durationMs)
    await until('a hundred seconds of text', () => speech.waits)
    recorder.at(durationMs + 2_000)
    await tab.ask('command', { type: 'finish' })
    await reloaded(tab)
    expect(speech.running).toBe(0)
    const shown = await tab.load('note')
    // Nobody knows yet who said it, so it is not in the text.
    expect(shown.heard).toMatchObject({ stretches: null, nextMs: 100_000 })
    expect(shown.note.transcript).toMatchObject({ state: 'none', turns: [] })

    await tab.ask('keep-for-later')
    const news = () => tab.contents.sent.filter(([channel]) => channel === 'voice:heard')
    await until('the voices', () => news().length === 1)
    expect(news()).toMatchObject([['voice:heard', { record: { kind: 'voices' } }]])
    expect(speech.asked).toMatchObject([
      { grows: true, known: 'nothing', fromMs: 0 },
      { known: 'start', fromMs: 100_000, durationMs: durationMs + 2_000 },
    ])
    expect((await tab.load('note')).note.transcript).toMatchObject({ nextMs: 100_000 })
  })

  it('in which nothing came in leaves nothing behind', async () => {
    const { tab, recorder } = await recording()
    recorder.status = { ...recorder.status, durationMs: 0 }
    await tab.ask('command', { type: 'finish' })
    await until('a reload', () => tab.contents.sent.at(-1)?.[0] === 'voice:reload')
    expect((await tab.load('start')).nothingRecorded).toBe(true)
    expect(existsSync(join(electron.userData, 'voice', 'sessions', recorder.session))).toBe(false)
  })

  it('that is discarded after a question loses its late marks too', async () => {
    const { tab, recorder } = await recording()
    for (const atMs of [1_000, 4_000]) {
      await tab.ask('add-item', { kind: 'mark', text: '', atMs })
    }
    await tab.ask('command', { type: 'discard-and-finish', confirmFromMs: 2_000 })
    await until('a reload', () => tab.contents.sent.at(-1)?.[0] === 'voice:reload')
    const { note } = await tab.load('note')
    expect(note.manifest.durationMs).toBe(2_000)
    expect(note.notes.items).toMatchObject([{ atMs: 1_000 }])
    expect(recorder.left).toBe(false)
  })

  it('keeps its late marks when the recorder died instead of cutting the sound', async () => {
    const { tab, recorder } = await recording()
    for (const atMs of [1_000, 4_000]) {
      await tab.ask('add-item', { kind: 'mark', text: '', atMs })
    }
    // All of the sound is there, found again after the recorder's death.
    recorder.discardAndFinish = () => {
      recorder.end({ reason: 'recovered', complete: true })
      return Promise.resolve()
    }
    await tab.ask('command', { type: 'discard-and-finish', confirmFromMs: 2_000 })
    await until('a reload', () => tab.contents.sent.at(-1)?.[0] === 'voice:reload')
    const { note } = await tab.load('note')
    expect(note.manifest.durationMs).toBe(5_000)
    expect(note.notes.items).toMatchObject([{ atMs: 1_000 }, { atMs: 4_000 }])
  })

  it('can only be thrown away by its page right after it ended', async () => {
    const { tab, recorder } = await recording()
    await tab.ask('command', { type: 'finish' })
    await until('a reload', () => tab.contents.sent.at(-1)?.[0] === 'voice:reload')
    await tab.load('note')
    await tab.ask('keep-for-later')
    await expect(tab.ask('discard-recording')).rejects.toThrow()
    expect(existsSync(soundOf(recorder.session))).toBe(true)
  })

  it('that is lost while it ends is ended all the same', async () => {
    const { tab, recorder } = await recording()
    // It takes the order and dies before it is done.
    recorder.finish = () => Promise.resolve()
    const done = tab.ask('command', { type: 'finish' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(main.voiceRecording()).not.toBeNull()
    recorder.leaveSound()
    recorder.emit('lost', 'internal')
    expect(await done).toBe(true)
    await reloaded(tab)
    expect((await tab.load('note')).note.manifest.durationMs).toBe(5_000)
  })

  it('that nobody answers for is not waited for without an end, and can be finished later', async () => {
    const { tab, recorder } = await recording()
    recorder.finish = () => new Promise(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const done = tab.ask('command', { type: 'finish' })
      await vi.advanceTimersByTimeAsync(20_000)
      expect(await done).toBe(false)
      electron.answers = ['녹음 마치고 닫기']
      const closes = tab.mayClose()
      await vi.advanceTimersByTimeAsync(20_000)
      expect(await closes).toBe(false)
    } finally {
      vi.useRealTimers()
    }
    expect(electron.questions.at(-1)).toContain('지금까지의 소리는 이 PC에 남아 있습니다')
    expect(FakeRecording.running).toBe(recorder)
    recorder.finish = FakeRecording.prototype.finish
    expect(await tab.ask('command', { type: 'finish' })).toBe(true)
    await reloaded(tab)
    expect((await tab.load('note')).note.manifest.durationMs).toBe(5_000)
  })

  it('that was given up and comes back is a recording again', async () => {
    const { tab, recorder } = await recording()
    recorder.emit('lost', 'internal')
    expect(await tab.load('recording')).toMatchObject({ trouble: 'lost' })
    recorder.emit('resumed')
    expect(await tab.load('recording')).toMatchObject({ trouble: null })
    expect(main.recordingTrayEntry()).toMatchObject({ tooltip: '녹음 중' })
    expect(await tab.ask('command', { type: 'finish' })).toBe(true)
  })

  it('that the recorder is silent about is still shown as recording beside the clock', async () => {
    const { recorder } = await recording()
    recorder.emit('stalled', true)
    expect(main.recordingTrayEntry()).toMatchObject({ tooltip: '녹음 중' })
    recorder.emit('interrupted')
    expect(main.recordingTrayEntry()).toMatchObject({ tooltip: '녹음 잠시 멈춤' })
  })

  it('is only steered by its own tab', async () => {
    const { recorder } = await recording()
    const other = new Tab()
    expect(await other.ask('command', { type: 'finish' })).toBe(false)
    await expect(other.ask('add-item', { kind: 'memo', text: 'x' })).rejects.toThrow()
    expect(FakeRecording.running).toBe(recorder)
  })

  it('keeps a memo that the disk did not take at first', async () => {
    const { tab, recorder } = await recording()
    const file = join(electron.userData, 'voice', 'sessions', recorder.session, 'notes.json')
    mkdirSync(file)
    await tab.ask('add-item', { kind: 'memo', text: 'typed' })
    rmSync(file, { recursive: true })
    await tab.ask('command', { type: 'finish' })
    await reloaded(tab)
    expect((await tab.load('note')).note.notes.items).toMatchObject([{ text: 'typed' }])
  })

  it('does not write its memos with each letter, and has every letter when it ends', async () => {
    const { tab, recorder } = await recording()
    const file = join(electron.userData, 'voice', 'sessions', recorder.session, 'notes.json')
    const kept = () =>
      (JSON.parse(readFileSync(file, 'utf8')) as VoiceNote['notes']).items.map(({ text }) => text)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      await tab.ask('add-item', { kind: 'memo', text: '사', id: 'm' })
      for (const text of ['사진', '사진은']) await tab.ask('edit-item', 'm', text)
      expect(kept()).toEqual(['사'])
      await vi.advanceTimersByTimeAsync(500)
      expect(kept()).toEqual(['사진은'])
      await tab.ask('edit-item', 'm', '사진은 새로')
      expect(kept()).toEqual(['사진은'])
    } finally {
      vi.useRealTimers()
    }
    await tab.ask('command', { type: 'finish' })
    await reloaded(tab)
    expect((await tab.load('note')).note.notes.items).toMatchObject([{ text: '사진은 새로' }])
  })

  it('tells its tab that it ended while the end of another one is being asked about', async () => {
    const { tab } = await recording()
    electron.answers = ['녹음 마치고 닫기', '나중에']
    let goOn!: () => void
    electron.held = new Promise((resolve) => (goOn = resolve))
    const closes = tab.mayClose()
    await until('the second question', () => electron.questions.length === 2)
    const other = new Tab()
    expect(await other.record()).toEqual({ ok: true, already: false })
    FakeRecording.running!.at(4_000)
    await other.load('recording')
    await other.ask('command', { type: 'finish' })
    await reloaded(other)
    expect((await other.load('note')).justRecorded).toBe(true)
    goOn()
    expect(await closes).toBe(true)
  })

  it('that does not answer yet cannot be deleted, and is shown when it does', async () => {
    const { recorder } = await recording()
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      vi.resetModules()
      const again = await import('../src/main/voice-main')
      again.setVoiceShell(shell)
      silent.recorder = true
      const audio = join(electron.userData, 'voice', 'sessions', recorder.session, 'audio')
      mkdirSync(audio)
      writeFileSync(join(audio, '0001.opus'), 'x'.repeat(10_000))
      await again.startVoice()
      expect(again.voiceIsBusy()).toBe(true)
      expect(await again.listUnsavedRecordings()).toMatchObject([
        { session: recorder.session, durationMs: null },
      ])
      expect(await again.deleteUnsavedRecording(recorder.session)).toBe('held')
      expect(existsSync(soundOf(recorder.session))).toBe(true)
      silent.recorder = false
      shell.showRecording.mockClear()
      await vi.advanceTimersByTimeAsync(5_000)
      vi.useRealTimers()
      await until('the recording', () => shell.showRecording.mock.calls.length > 0)
      expect(shell.showRecording).toHaveBeenCalledWith(recorder.session, null)
    } finally {
      vi.useRealTimers()
    }
  })

  it('takes the place of one that did not answer and died', async () => {
    await recording()
    vi.resetModules()
    const again = await import('../src/main/voice-main')
    again.configureVoiceRuntime({ preloadPath: 'preload.js', rendererDir: 'renderer' })
    again.setVoiceShell(shell)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      silent.recorder = true
      await again.startVoice()
      expect(again.voiceIsBusy()).toBe(true)
      silent.recorder = false
      FakeRecording.running = null
      const tab = new Tab(undefined, again)
      await tab.load('start')
      await tab.record()
      FakeRecording.running!.at(3_000)
      await vi.advanceTimersByTimeAsync(5_000)
      vi.useRealTimers()
      await tab.ask('command', { type: 'finish' })
      expect(again.voiceIsBusy()).toBe(false)
      tab.close()
    } finally {
      vi.useRealTimers()
    }
  })

  it('that outlived the app is shown when the app starts again', async () => {
    const { recorder } = await recording()
    vi.resetModules()
    const again = await import('../src/main/voice-main')
    again.setVoiceShell(shell)
    shell.showRecording.mockClear()
    await again.startVoice()
    expect(shell.showRecording).toHaveBeenCalledWith(recorder.session, null)
    expect(again.voiceRecording()).toEqual({ paused: false, contents: null })
  })

  it('tells the person what they have to know', async () => {
    const { recorder } = await recording()
    recorder.emit('notice', {
      type: 'ask-after-break',
      confirmFromMs: 1,
      reason: 'call',
      lengthMs: 780_000,
    })
    recorder.emit('lost', 'internal')
    expect(electron.notifications.map(({ title }) => title)).toEqual([
      '13분 끊겼다가 녹음을 이어 갑니다',
      '녹음이 멈췄고 다시 시작하지 못했습니다',
    ])
    electron.notifications[0]!.click()
    expect(shell.showRecording).toHaveBeenCalledWith(recorder.session, tabs[0]!.contents)
  })
})

describe('closing the tab of a recording', () => {
  it('does nothing when the question is closed', async () => {
    const { tab, recorder } = await recording()
    electron.answers = ['취소']
    expect(await tab.mayClose()).toBe(false)
    expect(FakeRecording.running).toBe(recorder)
  })

  it('closes only the tab with [Keep recording], and it can be brought back', async () => {
    const { tab, recorder } = await recording()
    electron.answers = ['계속 녹음']
    expect(await tab.mayClose()).toBe(true)
    tab.close()
    expect(FakeRecording.running).toBe(recorder)
    expect(main.voiceRecording()).toEqual({ paused: false, contents: null })
    const back = new Tab({ session: recorder.session })
    expect(await back.load('recording')).toMatchObject({ status: { durationMs: 5_000 } })
    expect(main.voiceRecording()!.contents).toBe(back.contents)
  })

  it('keeps the sound with [Finish], also when the person backs out of the save dialog', async () => {
    const { tab, recorder } = await recording()
    electron.answers = ['녹음 마치고 닫기', '저장', '나중에']
    electron.places = [null]
    expect(await tab.mayClose()).toBe(true)
    tab.close()
    expect(FakeRecording.running).toBeNull()
    expect(existsSync(soundOf(recorder.session))).toBe(true)
    expect(await main.listUnsavedRecordings()).toMatchObject([
      { session: recorder.session, durationMs: 5_000 },
    ])
  })

  it('saves it with [Finish] and [Save]', async () => {
    const { tab, recorder } = await recording()
    electron.answers = ['녹음 마치고 닫기', '저장']
    electron.places = [place('회의')]
    expect(await tab.mayClose()).toBe(true)
    tab.close()
    expect(readFileSync(place('회의.voicenote')).includes(`sound of ${recorder.session}`)).toBe(
      true,
    )
    expect(shell.fileSaved).toHaveBeenCalledWith(expect.anything(), place('회의.voicenote'))
    expect(await main.listUnsavedRecordings()).toEqual([])
  })

  it('deletes it only after a second question', async () => {
    const { tab, recorder } = await recording()
    electron.answers = ['녹음 마치고 닫기', '버리기', '취소', '나중에']
    expect(await tab.mayClose()).toBe(true)
    expect(existsSync(soundOf(recorder.session))).toBe(true)

    const second = await recordingAgain(tab)
    electron.answers = ['녹음 마치고 닫기', '버리기', '버리기']
    expect(await second.tab.mayClose()).toBe(true)
    expect(existsSync(soundOf(second.recorder.session))).toBe(false)
    expect(await main.listUnsavedRecordings()).toHaveLength(1)
  })
  const recordingAgain = async (before: Tab) => {
    before.close()
    return recording()
  }
})

describe('closing the window or ending the app', () => {
  const window = { isDestroyed: () => false, isVisible: () => true } as never

  it('asks nothing without a recording', async () => {
    expect(await main.requestVoiceWindowClose(window)).toBe('close')
    expect(electron.questions).toEqual([])
  })

  it.each([
    { platform: 'win32', icons: true, leaves: 'hide', says: '창만 숨깁니다' },
    { platform: 'darwin', icons: true, leaves: 'hide', says: '창만 숨깁니다' },
    { platform: 'linux', icons: true, leaves: 'hide', says: '창만 숨깁니다' },
    // Some Linux desktops have no place for an icon that would bring the window back.
    { platform: 'linux', icons: false, leaves: 'minimize', says: '내려 둡니다' },
  ] as const)(
    'keeps recording with the window out of the way: $platform, a place for icons: $icons, $leaves',
    async ({ platform, icons, leaves, says }) => {
      const { recorder } = await recording()
      desktop.hasIcons = icons
      electron.answers = ['계속 녹음']
      const here = Object.getOwnPropertyDescriptor(process, 'platform')!
      Object.defineProperty(process, 'platform', { configurable: true, value: platform })
      const answer = await main
        .requestVoiceWindowClose(window)
        .finally(() => Object.defineProperty(process, 'platform', here))
      expect(answer).toBe(leaves)
      expect(electron.details.at(-1)).toContain(says)
      expect(FakeRecording.running).toBe(recorder)
    },
  )

  it('stays, or finishes first', async () => {
    const { tab, recorder } = await recording()
    electron.answers = ['취소']
    expect(await main.requestVoiceWindowClose(window)).toBe('stay')
    expect(FakeRecording.running).toBe(recorder)
    expect(main.recordingTrayEntry()).toMatchObject({ tooltip: '녹음 중' })

    // Also when its tab was closed before.
    electron.answers = ['계속 녹음']
    await tab.mayClose()
    tab.close()
    electron.answers = ['녹음 마치고 닫기', '나중에']
    expect(await main.requestVoiceWindowClose(window)).toBe('close')
    expect(FakeRecording.running).toBeNull()
    expect(main.recordingTrayEntry()).toBeNull()
    expect(await main.listUnsavedRecordings()).toHaveLength(1)
  })

  it('stays when the recording cannot be finished, so that it is not recorded on unseen', async () => {
    const { recorder } = await recording()
    // The recorder lives on and holds its folder, and the app cannot reach it.
    silent.recorder = true
    recorder.emit('lost', 'internal')
    electron.answers = ['녹음 마치고 닫기']
    expect(await main.requestVoiceWindowClose(window)).toBe('stay')
    expect(electron.questions.at(-1)).toContain('아직 마치지 못했습니다')
    expect(FakeRecording.running).toBe(recorder)
    expect(main.recordingTrayEntry()).not.toBeNull()
  })

  it('on purpose tells the recorder not to start the app again', async () => {
    const { recorder } = await recording()
    await main.leaveVoice()
    expect(recorder.left).toBe(true)
  })
})

describe('a computer that does not agree to stay awake', () => {
  it('is told about once, and only when it lasts during a recording', async () => {
    const { recorder } = await recording()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100_000)
    // A clock that stood still for the tests after this one would keep their waits from ending.
    onTestFinished(() => clock.mockRestore())
    const told = () => electron.notifications.filter(({ title }) => title.includes('잠들지'))
    const asleep = { awake: false, battery: false, screenKeptOn: false }
    recorder.at(6_000, { power: asleep })
    clock.mockReturnValue(104_000)
    recorder.at(10_000, { state: 'paused' })
    recorder.at(10_000, { state: 'recording' })
    clock.mockReturnValue(108_000)
    recorder.at(14_000)
    expect(told()).toHaveLength(0)
    clock.mockReturnValue(109_000)
    recorder.at(15_000)
    recorder.at(16_000)
    expect(told()).toHaveLength(1)
  })
})

describe('the end of the computer', () => {
  it('that may still be called off lets the recorder bring the app back', async () => {
    const { recorder } = await recording()
    await main.voiceWriteDraftsNow()
    expect([recorder.left, recorder.systemEnds]).toEqual([false, true])
  })
})

describe('an update', () => {
  it('waits for the end of the recording', async () => {
    expect(await main.holdUpdateForRecording(undefined)).toBe(false)
    const { tab } = await recording()
    expect(main.voiceIsBusy()).toBe(true)
    expect(recordingSaid).toBe(true)
    expect(await main.holdUpdateForRecording(undefined)).toBe(true)
    expect(electron.questions).toEqual(['녹음을 마치면 업데이트를 설치합니다.'])
    const changed = vi.fn()
    main.onVoiceChanged(changed)
    await tab.ask('command', { type: 'pause' })
    expect(main.voiceIsBusy()).toBe(true)
    await tab.ask('command', { type: 'finish' })
    expect(changed).toHaveBeenCalled()
    expect(main.voiceIsBusy()).toBe(false)
    expect(recordingSaid).toBe(false)
    expect(await main.holdUpdateForRecording(undefined)).toBe(false)
  })
})

describe('a note in a tab', () => {
  async function savedNote(): Promise<{ tab: Tab; shown: NoteScreen }> {
    const { tab } = await recording()
    await tab.ask('command', { type: 'finish' })
    await until('a reload', () => tab.contents.sent.at(-1)?.[0] === 'voice:reload')
    const { note } = await tab.load('note')
    electron.places = [place('회의.voicenote')]
    expect(await tab.ask('save', { mode: 'save', note: edited(note) })).toMatchObject({ ok: true })
    return { tab, shown: await tab.load('note') }
  }
  const renamed = (note: VoiceNote) => ({ ...edited(note), language: 'en' })
  const languageIn = async (): Promise<string> =>
    (await new Tab({ path: place('회의.voicenote') }).load('note')).note.manifest.language

  it.each([
    ['저장 안 함', 'ko'],
    ['저장', 'en'],
  ])('asks about changes when it is closed: %s', async (answer, language) => {
    const { tab, shown } = await savedNote()
    expect(shown).toMatchObject({ filePath: place('회의.voicenote'), justRecorded: false })
    expect(await tab.mayClose()).toBe(true)
    await tab.ask('draft', renamed(shown.note))
    expect(main.voiceIsDirty(tab.contents.id)).toBe(true)
    electron.answers = ['취소']
    expect(await tab.mayClose()).toBe(false)

    electron.answers = [answer]
    const closes = tab.mayClose()
    if (answer === '저장') {
      await until('the request', () => tab.contents.sent.some(([c]) => c === 'voice:save-request'))
      await tab.ask('save', { mode: 'save', note: renamed(shown.note) })
      await tab.ask('save-request-ack', true)
    }
    expect(await closes).toBe(true)
    tab.close()
    expect(await languageIn()).toBe(language)
  })

  it('brings changes back after a crash when the person wants them', async () => {
    const { tab, shown } = await savedNote()
    await tab.ask('draft', renamed(shown.note))
    // The page is gone without any question: a crash, or the end of the session.
    tab.close()
    electron.answers = ['되살리기']
    const again = await new Tab({ path: place('회의.voicenote') }).load('note')
    expect(again.restored).toBe(true)
    expect(again.note.manifest.language).toBe('en')
  })

  describe('on a drive that does not answer', () => {
    const slowPath = () => place('느림.voicenote')
    /** Another note is being opened, and does not get on. */
    async function opening(): Promise<{ screen: Promise<VoiceScreen> }> {
      copyFileSync(place('회의.voicenote'), slowPath())
      stuck.name = '느림.voicenote'
      const screen = new Tab({ path: slowPath() }).ask<VoiceScreen>('load')
      await until('the drive', () => stuck.waiting.length > 0)
      return { screen }
    }

    it('keeps no other note, recording or question waiting', async () => {
      const { tab } = await savedNote()
      tab.close()
      const kept = await recording()
      await kept.tab.ask('command', { type: 'finish' })
      await reloaded(kept.tab)
      kept.tab.close()
      const { tab: running } = await recording()
      const slow = await opening()

      await new Tab({ path: place('회의.voicenote') }).load('note')
      expect(await main.deleteUnsavedRecording(kept.recorder.session)).toBe('deleted')
      running.contents.sent.length = 0
      await running.ask('command', { type: 'finish' })
      await reloaded(running)
      expect((await running.load('note')).justRecorded).toBe(true)
      await running.ask('keep-for-later')
      running.close()

      const { tab: last } = await recording()
      electron.answers = ['계속 녹음']
      await last.mayClose()
      last.close()
      electron.answers = ['녹음 마치고 닫기', '나중에']
      const window = { isDestroyed: () => false, isVisible: () => true } as never
      expect(await main.requestVoiceWindowClose(window)).toBe('close')
      letGo()
      expect((await slow.screen).screen).toBe('note')
    })

    it('is not taken for settled while a recording onto it is being taken in', async () => {
      const { tab } = await savedNote()
      await tab.ask('record-more', { microphone: null, unsaved: null })
      FakeRecording.running!.at(3_000)
      tab.contents.sent.length = 0
      stuck.name = '회의.voicenote'
      await tab.ask('command', { type: 'finish' })
      const loading = tab.ask<VoiceScreen>('load')
      expect(main.voiceIsSettled()).toBe(false)
      letGo()
      expect((await loading).screen).toBe('note')
      await reloaded(tab)
    })
  })

  it('keeps its changes when the recording onto it is deleted from the list', async () => {
    const { tab } = await savedNote()
    speech.allow(1_000)
    const text = async () => (await tab.load('note')).note.transcript
    await until('the text', async () => (await text()).state === 'done')
    await tab.ask('record-more', { microphone: null, unsaved: null })
    const added = FakeRecording.running!
    added.at(3_000)
    tab.contents.sent.length = 0
    await tab.ask('command', { type: 'finish' })
    await reloaded(tab)
    await tab.load('note')
    await tab.ask('keep-for-later')
    await until('the rest', async () => (await text()).turns.length === 2)
    const { note } = await tab.load('note')
    const turns = note.transcript.turns.map((turn, i) => ({
      ...turn,
      text: i === 0 ? 'the old part' : turn.text,
    }))
    const draft = { ...edited(note), transcript: { ...note.transcript, turns } }
    expect(await tab.ask('save', { mode: 'save', auto: true, note: draft })).toMatchObject({
      why: 'ask-person',
    })
    await tab.ask('draft', draft)
    // The person signs out; nothing is asked.
    tab.close()
    electron.answers = ['지우기', '되살리기']
    electron.questions = []
    await main.deleteUnsavedAfterAsking(undefined, added.session)
    expect(electron.questions).toEqual(['이 녹음을 지울까요?'])
    const again = await new Tab({ path: place('회의.voicenote') }).load('note')
    expect(again.restored).toBe(true)
    expect(again.note.transcript.turns.map((turn) => turn.text)).toEqual(['the old part'])
  })

  it('with changes takes a recording that turns up late, and keeps them', async () => {
    const { tab, shown } = await savedNote()
    const { readNoteFile } = await import('../src/main/note-file')
    const path = place('회의.voicenote')
    const { opened, stamp } = await readNoteFile(path)
    const { id, durationMs } = opened.note.manifest
    const home = join(electron.userData, 'voice')
    mkdirSync(join(home, 'sessions', 'late'))
    const base = { path, fileStamp: stamp, appendFromMs: durationMs }
    const note = { id, kind: 'append', language: 'ko', createdAt: new Date().toISOString() }
    writeFileSync(
      join(home, 'sessions', 'late', 'note.json'),
      JSON.stringify({ ...note, savedPath: null, base }),
    )
    new FakeRecording(home, 'late').at(3_000)
    await tab.ask('dirty-changed', true)
    tab.contents.sent.length = 0
    const started = main.startVoice()
    await until('what the page has', () =>
      tab.contents.sent.some(([channel]) => channel === 'voice:draft-now'),
    )
    await tab.ask('draft', renamed(shown.note))
    await tab.ask('draft-now-done')
    await started
    await reloaded(tab)
    await tab.load('recording')
    await new Tab({ session: 'late' }).load('open-elsewhere')

    tab.contents.sent.length = 0
    await tab.ask('command', { type: 'finish' })
    await reloaded(tab)
    const after = await tab.load('note')
    expect(after).toMatchObject({ restored: true, justRecorded: true })
    expect(after.note.manifest).toMatchObject({ language: 'en', durationMs: 8_000 })
    expect(await tab.ask('save', { mode: 'save', note: edited(after.note) })).toMatchObject({
      ok: true,
    })
    expect(await main.listUnsavedRecordings()).toEqual([])
  })

  it('that another program holds is saved when that lets go, under the same name', async () => {
    const { tab, shown } = await savedNote()
    const { NoteDoc } = await import('../src/main/note-doc')
    const { DocError } = await import('@genoffice/voice-note')
    vi.spyOn(NoteDoc.prototype, 'save').mockRejectedValueOnce(new DocError('in-use'))
    electron.answers = ['다시 시도']
    electron.questions = []
    const request = { mode: 'save', note: renamed(shown.note) }
    expect(await tab.ask('save', request)).toMatchObject({
      ok: true,
      filePath: place('회의.voicenote'),
    })
    expect(electron.questions).toEqual(['다른 프로그램이 이 파일을 쓰고 있어 저장하지 못했습니다.'])
    vi.restoreAllMocks()
  })

  it('is not brought back from a tab that a person closed, but from one that died', async () => {
    const { tab, shown } = await savedNote()
    await tab.ask('draft', renamed(shown.note))
    electron.answers = ['저장 안 함']
    expect(await tab.mayClose()).toBe(true)
    // Then another tab was asked, and the person backed out.
    main.voiceCloseCancelled()
    tab.close()
    electron.answers = ['되살리기']
    expect((await new Tab({ path: place('회의.voicenote') }).load('note')).restored).toBe(true)
  })

  it('that MCP closes without saving leaves nothing to bring back', async () => {
    const { tab, shown } = await savedNote()
    await tab.ask('draft', renamed(shown.note))
    main.voiceDiscardOnClose(tab.contents as never)
    tab.close()
    const sessions = join(electron.userData, 'voice', 'sessions')
    const drafts = () =>
      readdirSync(sessions).filter((name) => existsSync(join(sessions, name, 'draft.json')))
    await until('the changes are let go', () => drafts().length === 0)
    const again = await new Tab({ path: place('회의.voicenote') }).load('note')
    expect(again.restored).toBeFalsy()
    expect(electron.questions).toEqual([])
  })

  it('that was changed elsewhere is saved under another name with what was brought back', async () => {
    const { tab, shown } = await savedNote()
    const path = place('회의.voicenote')
    await tab.ask('draft', renamed(shown.note))
    tab.close()
    await main.listUnsavedRecordings()
    const { readNoteFile, writeNoteFile } = await import('../src/main/note-file')
    const { opened, stamp } = await readNoteFile(path)
    const manifest = { ...opened.note.manifest, language: 'fr' }
    const note = { ...opened.note, manifest }
    await writeNoteFile({ path, note, base: opened, sounds: new Map(), expected: stamp })

    electron.answers = ['되살리기', '다른 이름으로 저장']
    electron.questions = []
    const again = new Tab({ path })
    const back = await again.load('note')
    electron.places = [path, place('회의 2.voicenote')]
    expect(await again.ask('save', { mode: 'save', note: edited(back.note) })).toMatchObject({
      ok: true,
      filePath: place('회의 2.voicenote'),
    })
    expect((await readNoteFile(path)).opened.note.manifest.language).toBe('fr')
  })

  it('is open in one tab only, also when two open it at once', async () => {
    const { tab } = await savedNote()
    tab.close()
    const path = place('회의.voicenote')
    const both = [new Tab({ path }), new Tab({ path })]
    const shown = await Promise.all(both.map((one) => one.ask<VoiceScreen>('load')))
    expect(shown.map(({ screen }) => screen)).toEqual(['note', 'open-elsewhere'])
    await both[1]!.ask('go-to-open-tab')
    expect(shell.showTab).toHaveBeenCalledWith(both[0]!.contents)
    both[0]!.close()
    both[1]!.contents.sent.length = 0
    await both[1]!.ask('go-to-open-tab')
    await reloaded(both[1]!)
    await both[1]!.load('note')
  })

  it('is not written down for a tab that was closed before it was open', async () => {
    const { tab } = await savedNote()
    tab.close()
    const before = speech.asked.length
    const gone = new Tab({ path: place('회의.voicenote') })
    const loading = gone.ask('load')
    gone.close()
    await loading
    await new Tab({ path: place('회의.voicenote') }).load('note')
    await until('the writing down', () => speech.asked.length > before)
    expect(speech.asked).toHaveLength(before + 1)
  })

  it('that is being recorded onto is that recording, whichever way it is opened', async () => {
    const { tab } = await savedNote()
    await tab.ask('record-more', { microphone: null, unsaved: null })
    FakeRecording.running!.at(3_000)
    const { session } = FakeRecording.running!
    electron.answers = ['계속 녹음']
    await tab.mayClose()
    tab.close()
    const byFile = new Tab({ path: place('회의.voicenote') })
    await byFile.load('recording')
    expect(shell.titleChanged).toHaveBeenLastCalledWith(byFile.contents, '회의')
    await new Tab({ session }).load('open-elsewhere')
    byFile.contents.sent.length = 0
    await byFile.ask('command', { type: 'finish' })
    await reloaded(byFile)
    expect(await byFile.load('note')).toMatchObject({
      filePath: place('회의.voicenote'),
      justRecorded: true,
      note: { manifest: { durationMs: 8_000 } },
    })
  })

  it('loses only what was meant when [Discard] comes twice, and names no file when it fails', async () => {
    const { tab, recorder } = await recording()
    await tab.ask('command', { type: 'finish' })
    await reloaded(tab)
    await tab.load('note')
    await tab.ask('keep-for-later')
    await tab.ask('record-more', { microphone: null, unsaved: null })
    FakeRecording.running!.at(3_000)
    tab.contents.sent.length = 0
    await tab.ask('command', { type: 'finish' })
    await reloaded(tab)
    const answers = await Promise.allSettled([
      tab.ask('discard-recording'),
      tab.ask('discard-recording'),
    ])
    expect(answers.map(({ status }) => status)).toEqual(['fulfilled', 'rejected'])
    expect(existsSync(soundOf(recorder.session))).toBe(true)

    rmSync(join(electron.userData, 'voice', 'sessions', recorder.session, 'audio'), {
      recursive: true,
    })
    const failed = await tab.ask('draft', null).catch(String)
    expect(failed).not.toContain(electron.userData)
  })

  it('is open in one tab only', async () => {
    const { tab } = await savedNote()
    const other = new Tab({ path: place('회의.voicenote') })
    await other.load('open-elsewhere')
    await other.ask('go-to-open-tab')
    expect(shell.showTab).toHaveBeenCalledWith(tab.contents)
  })

  it('cannot be deleted from the list of unsaved recordings while it is open', async () => {
    const { tab, recorder } = await recording()
    expect(await main.deleteUnsavedRecording(recorder.session)).toBe('held')
    await tab.ask('command', { type: 'finish' })
    await until('a reload', () => tab.contents.sent.at(-1)?.[0] === 'voice:reload')
    expect(await main.deleteUnsavedRecording(recorder.session)).toBe('held')
    tab.close()
    expect(await main.deleteUnsavedRecording(recorder.session)).toBe('deleted')
    expect(await main.listUnsavedRecordings()).toEqual([])
  })

  it('is gone on with at its end, and goes back to what it was when that is discarded', async () => {
    const { tab, shown } = await savedNote()
    const more = { microphone: null, unsaved: null }
    expect(await tab.ask('record-more', more)).toEqual({ ok: true, already: false })
    FakeRecording.running!.at(3_000)
    expect(await tab.load('recording')).toMatchObject({ appendFromMs: 5_000 })
    await tab.ask('command', { type: 'finish' })
    await until('a reload', () => tab.contents.sent.at(-1)?.[0] === 'voice:reload')
    expect(await tab.load('note')).toMatchObject({
      justRecorded: true,
      unsavedSound: 'append',
      note: { manifest: { durationMs: 8_000 } },
    })
    await tab.ask('discard-recording')
    const after = await tab.load('note')
    expect(after).toMatchObject({ justRecorded: false, unsavedSound: null })
    expect(after.note.manifest.audio).toEqual(shown.note.manifest.audio)
    expect(after.note.manifest.durationMs).toBe(5_000)
  })

  it('is read by other programs as text, as it is now, and never with its sound', async () => {
    const { tab, recorder } = await recording()
    await tab.ask('add-item', { kind: 'memo', text: 'ask again' })
    expect(await main.voiceReadText(tab.contents as never)).toBe('* 00:05 메모: ask again')
    expect(main.voiceIsRecordingIn(tab.contents.id)).toBe(true)
    await tab.ask('command', { type: 'finish' })
    await until('a reload', () => tab.contents.sent.at(-1)?.[0] === 'voice:reload')
    const { note } = await tab.load('note')
    const items = [{ id: 'x', kind: 'memo', atMs: 0, text: 'changed' }]
    await tab.ask('draft', { ...edited(note), notes: { ...note.notes, items } })
    const text = await main.voiceReadText(tab.contents as never)
    expect(text).toBe('* 00:00 메모: changed')
    expect(text).not.toContain(recorder.session)
    expect(main.voiceIsRecordingIn(tab.contents.id)).toBe(false)
  })

  it('says why a file cannot be opened', async () => {
    expect((await new Tab({ path: place('없음.voicenote') }).load('failed')).error).toBe(
      '파일을 읽을 수 없습니다.',
    )
  })
})

describe('the page', () => {
  it('gets neither microphone nor camera, and nothing from outside', async () => {
    new Tab()
    for (const permission of ['media', 'display-capture', 'geolocation', 'notifications']) {
      expect(electron.permission!(permission), permission).toBe(false)
    }
    expect(electron.request!('genoffice-app://voice/index.html')).toBe(true)
    for (const url of [
      'https://example.com/x',
      'http://127.0.0.1:80/',
      'file:///C:/x',
      'ws://a/',
    ]) {
      expect(electron.request!(url), url).toBe(false)
    }
  })
})

describe('what is made of a note', () => {
  const bytes = Buffer.from('docx')
  /** A saved note with sound, one memo and one sentence. */
  async function noteTab(): Promise<{ tab: Tab; note: VoiceNote; path: string }> {
    const { tab, recorder } = await recording()
    await tab.ask('add-item', { kind: 'memo', text: 'secret memo', atMs: 1_000 })
    await tab.ask('command', { type: 'finish' })
    await reloaded(tab)
    const { note: recorded } = await tab.load('note')
    const times = { startMs: 0, endMs: 1_000 }
    const said = { id: 't', speaker: 's', text: 'hello', edited: true, overlap: false }
    const note: VoiceNote = {
      ...recorded,
      transcript: {
        ...recorded.transcript,
        speakers: [{ id: 's', name: 'Kim' }],
        turns: [{ ...said, ...times, words: [{ text: 'hello', ...times }] }],
      },
    }
    electron.places = [place('회의')]
    await tab.ask('save', { mode: 'save', note: edited(note) })
    expect(recorder.session).not.toBe('')
    return { tab, note, path: place('회의.voicenote') }
  }
  const make = (tab: Tab, order: object) =>
    tab.ask('make-document', { title: '회의', bytes, ...order })
  const copy = (tab: Tab, note: VoiceNote, choice: object) =>
    tab.ask('make-copy', { note: edited(note), choice })

  it('is a document in the place that was chosen, and opens in a tab', async () => {
    const { tab } = await noteTab()
    electron.places = [place('보고.docx')]
    expect(await make(tab, { kind: 'docx' })).toMatchObject({ ok: true, fileName: '보고.docx' })
    expect(readFileSync(place('보고.docx'), 'utf8')).toBe('docx')
    expect(shell.openDocument).toHaveBeenLastCalledWith(place('보고.docx'))

    electron.places = [place('보고.hwpx'), place('이름만'), place('글')]
    await make(tab, { kind: 'hwp' })
    expect(readFileSync(place('보고.hwpx'), 'utf8')).toBe('hwpx of docx')
    expect(await make(tab, { kind: 'srt' })).toMatchObject({ fileName: '이름만.srt' })
    expect(await make(tab, { kind: 'txt' })).toMatchObject({ fileName: '글.txt' })
    expect(await make(tab, { kind: 'md' })).toEqual({ ok: false, why: 'canceled' })
  })

  it('is not written when the person does not want what it leaves out', async () => {
    const { tab } = await noteTab()
    shell.hwp.convert.mockResolvedValueOnce({ bytes: Buffer.from('x'), losses: [{}] as never })
    shell.hwp.confirm.mockResolvedValueOnce(false)
    electron.places = [place('보고.hwp')]
    expect(await make(tab, { kind: 'hwp' })).toEqual({ ok: false, why: 'canceled' })
    expect(existsSync(place('보고.hwp'))).toBe(false)
  })

  it('gets a free name without a question when an AI makes it', async () => {
    const { tab } = await noteTab()
    electron.questions = []
    const made = await make(tab, { kind: 'docx', byAi: true, title: '../회의: "정리"?' })
    expect(made).toMatchObject({ ok: true, fileName: '회의 정리.docx' })
    expect(shell.writeNewDocument).toHaveBeenCalledWith(tab.contents, '회의 정리.docx', bytes)
    expect(electron.questions).toEqual([])
  })

  it('never takes the place of a file that is open, the note itself least of all', async () => {
    const { tab, note, path } = await noteTab()
    const before = readFileSync(path)
    electron.questions = []
    electron.places = [path, place('남.voicenote'), null]
    shell.isOpen.mockImplementation((asked) => asked === place('남.voicenote'))
    const result = await copy(tab, note, { sound: false, items: false })
    shell.isOpen.mockImplementation(() => false)
    expect(result).toEqual({ ok: false, why: 'canceled' })
    expect(electron.questions).toHaveLength(2)
    expect(readFileSync(path).equals(before)).toBe(true)
    expect(existsSync(place('남.voicenote'))).toBe(false)
  })

  it('asks before it takes a name whose extension the dialog did not give', async () => {
    const { tab, note, path } = await noteTab()
    writeFileSync(place('남.docx'), 'theirs')
    writeFileSync(place('남.voicenote'), 'theirs')
    electron.questions = []
    electron.places = [place('남'), place('남2')]
    electron.answers = ['취소']
    expect(await make(tab, { kind: 'docx' })).toMatchObject({ fileName: '남2.docx' })
    expect(readFileSync(place('남.docx'), 'utf8')).toBe('theirs')
    electron.places = [place('남')]
    electron.answers = ['취소']
    const sent = await copy(tab, note, { sound: false, items: false })
    expect(sent).toEqual({ ok: false, why: 'canceled' })
    electron.places = [place('남')]
    electron.answers = ['취소']
    await tab.ask('save', { mode: 'saveAs', note: edited(note) })
    expect(readFileSync(place('남.voicenote'), 'utf8')).toBe('theirs')
    expect(electron.questions).toHaveLength(3)

    electron.places = [place('남')]
    electron.answers = ['바꾸기']
    await make(tab, { kind: 'docx' })
    expect(readFileSync(place('남.docx'), 'utf8')).toBe('docx')
    // Its own name is no question, and a name with its extension was asked about by the dialog.
    electron.places = [path.replace('.voicenote', ''), place('남.docx')]
    await tab.ask('save', { mode: 'saveAs', note: edited(note) })
    await make(tab, { kind: 'docx' })
    expect(electron.questions).toHaveLength(4)
  })

  it('is not written over a file that was opened while it was converted', async () => {
    const { tab } = await noteTab()
    writeFileSync(place('보고.hwp'), 'theirs')
    electron.places = [place('보고.hwp')]
    shell.hwp.convert.mockImplementationOnce(() => {
      shell.isOpen.mockImplementation((asked) => asked === place('보고.hwp'))
      return Promise.resolve({ bytes: Buffer.from('x'), losses: [] })
    })
    const made = await make(tab, { kind: 'hwp' })
    shell.isOpen.mockImplementation(() => false)
    expect(made).toMatchObject({ ok: false, why: 'failed' })
    expect((made as { error: string }).error).toContain('열려 있습니다')
    expect(readFileSync(place('보고.hwp'), 'utf8')).toBe('theirs')
  })

  it('is a copy without the sound and the memos, or with them', async () => {
    const { tab, note, path } = await noteTab()
    const before = readFileSync(path)
    const has = (file: string, what: string) => readFileSync(place(file)).includes(what)
    electron.places = [place('글만')]
    const sent = await copy(tab, note, { sound: false, items: false })
    expect(sent).toEqual({ ok: true, fileName: '글만.voicenote', soundMissing: false })
    expect(has('글만.voicenote', 'sound of')).toBe(false)
    electron.places = [place('모두')]
    await copy(tab, note, { sound: true, items: true })
    expect(has('모두.voicenote', 'sound of')).toBe(true)
    expect(shell.openDocument).toHaveBeenLastCalledWith(place('모두.voicenote'))
    expect(readFileSync(path).equals(before)).toBe(true)

    const { openNote, bytesSource } = await import('@genoffice/voice-note')
    const opened = await openNote(
      bytesSource(new Uint8Array(readFileSync(place('글만.voicenote')))),
    )
    expect(opened.note.notes.items).toEqual([])
    expect(opened.note.transcript.turns[0]!.text).toBe('hello')
    expect(opened.note.manifest.id).not.toBe(note.manifest.id)
  })
})
