/**
 * Main-process host of voice notes (`@genoffice/voice`): the tabs, what their
 * pages ask for, and what the shell has to know about a recording that runs.
 *
 * The recording belongs to the app and not to a tab (`RecordingDesk`); a note
 * that is open belongs to its tab (`NoteDoc`). No sound, no text of a note and
 * no path of a person's file is written to a log here or anywhere below.
 */
import { basename, dirname, extname, join, resolve } from 'node:path'
import { mkdir, statfs } from 'node:fs/promises'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  Notification,
  shell,
  systemPreferences,
  utilityProcess,
  WebContentsView,
  type NativeImage,
  type WebContents,
} from 'electron'
import {
  configuredDefaultSaveDir,
  promptRecoveryForFile,
  showOpenDialogWithMemory,
  showSaveDialogWithMemory,
} from '@genoffice/electron-utils'
import { rendererUrl } from '@genoffice/electron-utils/renderer-scheme'
import { getUiLang } from '@genoffice/i18n'
import {
  appSpeech,
  canHearBeside,
  SPEECH_LANGUAGES,
  SPEECH_MODELS,
  SpeechError,
  type Speech,
} from '@genoffice/speech'
import {
  createNote,
  DocError,
  draftOf,
  noteTextForAi,
  VoiceNoteError,
  type Deleted,
  type FolderNote,
  type NoteKey,
  type SendChoice,
  type UnsavedRecording,
} from '@genoffice/voice-note'
import {
  findRecorderProgram,
  findVoiceTool,
  mayUseMicrophone,
  MicrophoneMeter,
  readyRecorderProgram,
  RecorderError,
  relaunchCommand,
  type RecorderHost,
} from '@genoffice/voice-recorder'
import {
  VOICE_CHANNELS,
  type EditedNote,
  type DocumentToMake,
  type LiveRecording,
  type MakeResult,
  type MeterEvent,
  type ModelsResult,
  type OpenSoundResult,
  type RecordingCommand,
  type SaveMode,
  type SaveRequest,
  type SaveResult,
  type StartResult,
  type VoiceMenuCommand,
  type VoiceScreen,
} from '../shared/ipc'
import { registerAttachmentIpc } from '../../../image/src/main/ai-attachments'
import { ATTACHMENT_CHANNELS } from '../shared/ai-api'
import { noteLabels } from '../shared/labels'
import type { Message } from '../shared/notices'
import { decodeAac } from './aac-decoder'
import { Ahead } from './ahead'
import { makeDocument, pickDocumentPlace, type DocumentPlace, type HwpConverter } from './documents'
import { tm, type MainText } from './i18n-main'
import { NoteDoc, type DocHost } from './note-doc'
import { areFiles } from './on-disk'
import { samePath, writeCopyFile } from './note-file'
import { diskFullMessage, lostMessage, maySleepMessage, messageOf } from './notices'
import {
  askAboutChanges,
  askAboutHeldFile,
  askAboutRecording,
  askForAnotherName,
  askToDeleteChanges,
  askToDeleteUnsaved,
  askToDiscard,
  askToSettle,
  mayTakeName,
  tell,
} from './questions'
import { NoAnswer, RecordingDesk, withProgram, type Ended } from './recording-desk'
import { canHideWindow, RecordingTray, trayEntryOf, type TrayEntry } from './recording-tray'
import { OpenSoundError, SoundFiles } from './sound-files'
import { SoundServer } from './sound-server'
import { UnsavedRecordings } from './unsaved'
import { voiceSession } from './voice-session'
import { toolBeside, VoiceTool } from './voice-tool'
import { WorkFolders } from './work-folders'

export type { UnsavedRecording } from '@genoffice/voice-note'
export { canHideWindow, type TrayEntry } from './recording-tray'

export const VOICE_NOTE_EXT = '.voicenote'
/** The application id in the package of the Microsoft Store. */
const STORE_APPLICATION = 'IeumOffice'
/** AMR is among them to be told why it is not opened. */
const SOUND_EXTS = ['m4a', 'mp3', 'wav', 'aac', 'flac', 'ogg', 'oga', 'opus', 'webm', 'mp4']
const REFUSED_EXTS = ['3gp', 'amr']

// ---- what the shell gives ------------------------------------------------------

export interface VoiceRuntime {
  preloadPath: string
  rendererDir: string
}

export interface VoiceShell {
  /** Brings the window and the tab of the recording to the front; `contents` is null when it has none. */
  showRecording(session: string, contents: WebContents | null): void
  /** Brings a tab that is already there to the front. */
  showTab(contents: WebContents): void
  fileSaved(contents: WebContents, filePath: string): void
  /** The tab has a name but no file. */
  titleChanged(contents: WebContents, title: string): void
  /** The folder a new note of this tab is meant for, or null. */
  folderFor(contents: WebContents): string | null
  trayIcon(): NativeImage | null
  hwp: HwpConverter
  /** Whether any tab or window has this file. */
  isOpen(path: string): boolean
  openDocument(path: string): void
  /** Writes it under a free name where new documents of this tab go, and returns its path. */
  writeNewDocument(contents: WebContents, fileName: string, bytes: Uint8Array): Promise<string>
}

let runtime: VoiceRuntime | null = null
const noShell = (): never => {
  throw new Error('there is no shell')
}
let shellSide: VoiceShell = {
  showRecording: () => {},
  showTab: () => {},
  fileSaved: () => {},
  titleChanged: () => {},
  folderFor: () => null,
  trayIcon: () => null,
  hwp: { convert: noShell, confirm: noShell },
  isOpen: () => false,
  openDocument: () => {},
  writeNewDocument: noShell,
}

export function configureVoiceRuntime(config: VoiceRuntime): void {
  runtime = config
}

export function setVoiceShell(hooks: VoiceShell): void {
  shellSide = hooks
}

// ---- the parts of the app -------------------------------------------------------

interface Parts extends DocHost {
  desk: RecordingDesk
  ahead: Ahead
  sound: SoundServer
  files: SoundFiles
  unsaved: UnsavedRecordings
  speech: Speech
  recorder(): Promise<RecorderHost>
}

let parts: Parts | null = null

/** Everything below works on these; nothing is read or started by making them. */
function voice(): Parts {
  if (parts) return parts
  const home = join(app.getPath('userData'), 'voice')
  const places = app.isPackaged ? { resourcesPath: process.resourcesPath } : {}
  const program = findRecorderProgram(places)
  const recorder = async (): Promise<RecorderHost> => {
    await mkdir(home, { recursive: true })
    return {
      home,
      program: program ? await readyRecorderProgram(program, home) : '',
      relaunch: relaunchCommand({
        platform: process.platform,
        packaged: app.isPackaged,
        execPath: process.execPath,
        args: process.argv.slice(1),
        env: process.env,
        ...(process.windowsStore && { store: { applicationId: STORE_APPLICATION } }),
      }),
      mayUseMicrophone: () => mayUseMicrophone(systemPreferences),
    }
  }
  const folders = new WorkFolders(home)
  const tool = new VoiceTool(program ? toolBeside(program) : '')
  const speech = appSpeech({ app, net, utilityProcess })
  const desk = new RecordingDesk({ folders, tool, recorder })
  // It opens no microphone, so a development run may find it by itself.
  const files = new SoundFiles(folders, findVoiceTool(places) ?? '', decodeAac)
  const isLive = (session: string): boolean => desk.isLive(session)
  parts = {
    folders,
    tool,
    speech,
    desk,
    ahead: new Ahead({ live: () => desk.live, folders, tool, speech, hasRoom: canHearBeside }),
    isLive,
    files,
    soundForEngine: (one, folder, signal) => files.forEngine(one, folder, signal),
    recorder,
    sound: new SoundServer(tool, app.getPath('temp')),
    unsaved: new UnsavedRecordings(folders, tool, isLive, () => desk.searching),
  }
  listenToDesk(parts)
  return parts
}

// ---- tabs -----------------------------------------------------------------------

interface View {
  contents: WebContents
  /** what to open at the first load */
  wanted: NoteKey | null
  opening: Promise<View | null> | null
  doc: NoteDoc | null
  /** The tab that has the note this one was made for. */
  elsewhere: View | null
  /** it shows this recording while it runs */
  session: string | null
  /** The recording that just ended here, until the person said what becomes of it. */
  justRecorded: string | null
  nothingRecorded: boolean
  /** The person said that the changes may go, and the tab is about to close. */
  mayDrop: boolean
  meter: MicrophoneMeter | null
  models: AbortController | null
  /** A sound file is being opened here. */
  openingSound: AbortController | null
  saveWaiter: ((ok: boolean) => void) | null
  draftWaiter: (() => void) | null
}

const views = new Map<number, View>()
/** Notes whose tab is gone and that are still being written. */
const closing = new Set<Promise<void>>()
/** Recordings whose end is being asked about by the main process, not by a page. */
const settling = new Set<string>()

/** The window a question belongs to. None for a hidden one: its question would be hidden too. */
function windowOf(view: View | undefined): BrowserWindow | undefined {
  const window =
    (view && BrowserWindow.fromWebContents(view.contents)) ?? BrowserWindow.getFocusedWindow()
  return window?.isVisible() ? window : undefined
}

function send(view: View, channel: string, ...args: unknown[]): void {
  if (!view.contents.isDestroyed()) view.contents.send(channel, ...args)
}

const recordingView = (session: string): View | undefined =>
  [...views.values()].find((view) => view.session === session)

const viewOfFile = (path: string): View | undefined =>
  [...views.values()].find(({ doc }) => doc?.path && samePath(doc.path, path))

/** `Recording 2026-12-20 14.30`, in the time of this computer. */
export function recordingName(createdAt: string): string {
  const at = new Date(createdAt)
  const two = (n: number): string => String(n).padStart(2, '0')
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
  return tm('recordingName', { when: `${day} ${two(at.getHours())}.${two(at.getMinutes())}` })
}

const nameOfFile = (path: string): string => basename(path, extname(path))
function nameOf(doc: NoteDoc): string {
  if (doc.path) return nameOfFile(doc.path)
  const { audio, createdAt } = doc.saved.manifest
  const name = audio[0]?.originalName
  return name === undefined ? recordingName(createdAt) : nameOfFile(name)
}

/**
 * What is done to one note is done one after the other: it may never be open
 * twice, or it is written by two. Other notes do not wait for it, as its file may
 * lie on a drive that does not answer.
 */
const turns = new Map<string, Promise<unknown>>()
function inTurn<T>(keys: readonly string[], work: () => Promise<T>): Promise<T> {
  const done = Promise.all(keys.map((key) => turns.get(key))).then(work)
  const over = done.catch(() => {})
  for (const key of keys) turns.set(key, over)
  void over.then(() => {
    for (const key of keys) if (turns.get(key) === over) turns.delete(key)
  })
  return done
}

const fileKey = (path: string): string =>
  `file ${process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path)}`
const sessionKey = (session: string): string => `session ${session}`

/** Everything by which a note can be opened: its file, and the recordings in it. */
async function keysOf(key: NoteKey): Promise<string[]> {
  if ('path' in key) return [fileKey(key.path)]
  const note = await voice()
    .folders.readNote(key.session)
    .catch(() => null)
  const { base, savedPath = null } = note ?? {}
  const path = base && 'path' in base ? base.path : savedPath
  return [
    sessionKey(key.session),
    ...(base && 'sessionId' in base ? [sessionKey(base.sessionId)] : []),
    ...(path === null ? [] : [fileKey(path)]),
  ]
}

const isGone = (view: View): boolean => !views.has(view.contents.id)

const viewOf = (key: NoteKey): View | undefined =>
  'path' in key
    ? viewOfFile(key.path)
    : [...views.values()].find(({ doc }) => doc?.sessions.includes(key.session))

/** Another tab with the same file, or with sound from the same folder. */
const viewSharing = (note: NoteDoc): View | undefined =>
  (note.path === null ? undefined : viewOfFile(note.path)) ??
  [...views.values()].find(({ doc }) =>
    doc?.sessions.some((session) => note.sessions.includes(session)),
  )

/** Only `inTurn`. A note that another tab has is not opened again: that tab comes back. */
async function openNow(key: NoteKey): Promise<{ doc: NoteDoc } | { elsewhere: View }> {
  const there = viewOf(key)
  if (there) return { elsewhere: there }
  const doc = await NoteDoc.open(voice(), key)
  const other = viewSharing(doc)
  if (!other) return { doc }
  await doc.close({ keepDrafts: true })
  if ('session' in key && !other.doc!.sessions.includes(key.session)) {
    // It was recorded onto that note, and the tab does not know yet.
    await fetchDraft(other)
    await other.doc!.reload()
  }
  return { elsewhere: other }
}

/** The tab that has the note now: this one, or another that had it before. Null: this one is gone. */
async function openDoc(view: View, key: NoteKey, askFirst = true): Promise<View | null> {
  const opened = await inTurn(await keysOf(key), async () => {
    const now = await openNow(key)
    if ('elsewhere' in now) return now
    if (isGone(view)) {
      await now.doc.close({ keepDrafts: true })
      return null
    }
    view.doc = now.doc
    return now
  })
  if (!opened) return null
  if ('elsewhere' in opened) {
    view.elsewhere = opened.elsewhere
    return opened.elsewhere
  }
  const { doc } = opened
  if (doc.edited && askFirst) {
    const parent = windowOf(view)
    const answer = await promptRecoveryForFile({
      dialog,
      ...(parent && { parent }),
      documentName: nameOf(doc),
      fileChangedAfterCopy: doc.draftIsOlder,
      lang: getUiLang(),
    })
    // One that cannot be removed now is asked about the next time.
    if (answer !== 'restore') await doc.dropDraft().catch(() => {})
    if (isGone(view)) return null
  }
  doc.on('hearing', (state) => send(view, VOICE_CHANNELS.hearing, state))
  doc.on('record', (file, record, run) =>
    send(view, VOICE_CHANNELS.heard, { again: file === 'redo.json', record, run }),
  )
  doc.on('reloaded', () => send(view, VOICE_CHANNELS.reload))
  return view
}

function whyNotOpen(error: unknown): string {
  if (error instanceof VoiceNoteError) {
    if (error.code === 'not-a-note') return tm('failNotANote')
    if (error.code === 'too-large') return tm('failTooLarge')
  }
  if (error instanceof DocError && error.code === 'file-gone') return tm('failGone')
  return voice().tool.program === '' ? tm('failNoRecorder') : tm('failUnreadable')
}

/** It is the recording that runs, or the note that one is added to. */
async function isRecorded(key: NoteKey): Promise<boolean> {
  const { desk, folders } = voice()
  const session = desk.live?.session
  if (session === undefined) return false
  if ('session' in key && key.session === session) return true
  const base = (await folders.readNote(session))?.base
  if (!base || desk.live?.session !== session) return false
  if ('path' in key) return 'path' in base && samePath(base.path, key.path)
  return 'sessionId' in base && base.sessionId === key.session
}

async function load(view: View): Promise<VoiceScreen> {
  await started
  // What was just recorded is being read; the note comes after that.
  await taking.get(view)
  const { desk, folders, sound } = voice()
  const { wanted } = view
  if (wanted && !view.opening && (await isRecorded(wanted))) {
    const { session } = desk.live!
    const there = recordingView(session)
    if (there && there !== view) {
      view.elsewhere = there
      return { screen: 'open-elsewhere' }
    }
    view.session = session
    view.wanted = null
  }
  if (view.session && desk.live?.session === view.session) {
    const { session, createdAt, items } = desk.live
    const base = (await folders.readNote(session).catch(() => null))?.base
    if (!view.doc?.path) {
      const name = base && 'path' in base ? nameOfFile(base.path) : recordingName(createdAt)
      shellSide.titleChanged(view.contents, name)
    }
    tellListeners()
    return { screen: 'recording', items, ...liveOf(desk) }
  }
  if (view.wanted) {
    try {
      view.opening ??= openDoc(view, view.wanted)
      const there = await view.opening
      if (there && there !== view) return { screen: 'open-elsewhere' }
      view.wanted = null
    } catch (error) {
      return { screen: 'failed', error: whyNotOpen(error) }
    } finally {
      view.opening = null
    }
  }
  const { doc } = view
  if (!doc || isGone(view)) return { screen: 'start', nothingRecorded: view.nothingRecorded }

  const title = nameOf(doc)
  if (!doc.path) shellSide.titleChanged(view.contents, title)
  doc.goOn()
  return {
    screen: 'note',
    filePath: doc.path,
    title,
    note: doc.now,
    restored: doc.edited !== null,
    heard: doc.heardNow,
    redo: doc.redo,
    hearing: doc.hearing.state,
    sounds: sound.addresses(doc),
    readOnly: doc.readOnly,
    issues: doc.issues,
    leftOut: doc.leftOut,
    mendedSound: doc.mendedSound,
    unsavedSound: doc.unsavedSound,
    justRecorded: view.justRecorded !== null,
  }
}

/**
 * `open` is absent for a new note. A recording is opened by its session, also
 * the one that runs and one that was added to another note.
 */
export function createVoiceView(open?: NoteKey): WebContentsView {
  registerVoiceIpc()
  const { sound } = voice()
  const view = new WebContentsView({
    webPreferences: {
      preload: runtime!.preloadPath,
      session: voiceSession(runtime!.rendererDir, (request) => sound.respond(request)),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  const { webContents: contents } = view
  const { id } = contents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const state: View = {
    contents,
    wanted: open ?? null,
    opening: null,
    doc: null,
    elsewhere: null,
    session: null,
    justRecorded: null,
    nothingRecorded: false,
    mayDrop: false,
    meter: null,
    models: null,
    openingSound: null,
    saveWaiter: null,
    draftWaiter: null,
  }
  views.set(id, state)
  const pageGone = (): void => {
    state.saveWaiter?.(false)
    state.draftWaiter?.()
    state.saveWaiter = state.draftWaiter = null
    stopMeter(state)
    state.models?.abort()
    state.openingSound?.abort()
  }
  contents.on('render-process-gone', () => {
    pageGone()
    state.mayDrop = false
  })
  contents.once('destroyed', () => {
    pageGone()
    views.delete(id)
    const { doc } = state
    if (doc) leaveDoc(doc, doc.dirty && !state.mayDrop)
    tellListeners()
  })
  void contents.loadURL(rendererUrl(process.env.VOICE_RENDERER_URL, 'voice'))
  return view
}

/** The tab goes at once; what is left to write is written behind it. */
function leaveDoc(doc: NoteDoc, keepDrafts: boolean): void {
  voice().sound.forget(doc)
  doc.removeAllListeners()
  const keys = [...doc.sessions.map(sessionKey), ...(doc.path === null ? [] : [fileKey(doc.path)])]
  // Whoever opens the same note next waits for it.
  const left = inTurn(keys, () => doc.close({ keepDrafts })).catch(() => {})
  closing.add(left)
  void left.finally(() => {
    closing.delete(left)
    tellListeners()
  })
}

// ---- the recording ----------------------------------------------------------------

const tray = new RecordingTray()
const listeners = new Set<() => void>()
const tellListeners = (): void => {
  for (const listener of listeners) listener()
}

function listenToDesk({ desk, ahead, speech }: Parts): void {
  const shown = (): View | undefined => {
    const session = desk.live?.session
    return session === undefined ? undefined : recordingView(session)
  }
  // First, so that nothing more is written into a recording that is opened as a note below.
  for (const news of ['status', 'changed', 'ended'] as const) desk.on(news, () => void ahead.look())
  desk.on('changed', () => {
    speech.setRecording(desk.busy)
    tray.show(recordingTrayEntry(), shellSide.trayIcon)
    tellListeners()
    const view = shown()
    if (view) sendStatus(view, desk)
    if (desk.live?.trouble === 'lost') notify(lostMessage())
  })
  desk.on('status', () => {
    const view = shown()
    if (view) sendStatus(view, desk)
  })
  desk.on('items', () => {
    const view = shown()
    if (view) send(view, VOICE_CHANNELS.items, desk.live!.items)
  })
  desk.on('found', () => void recordingFound())
  desk.on('notice', (notice) => notify(messageOf(notice)))
  desk.on('may-sleep', () => notify(maySleepMessage()))
  desk.on('ended', (ended) => void recordingEnded(ended))
}

/** It answers only now. The note it is added to may have been opened meanwhile. */
async function recordingFound(): Promise<void> {
  const open = [...views.values()].filter(({ doc }) => doc !== null)
  for (const view of open) {
    const { path, sessions } = view.doc!
    const key = path === null ? { session: sessions[0]! } : { path }
    if (!(await isRecorded(key).catch(() => false))) continue
    await fetchDraft(view)
    const session = voice().desk.live?.session
    if (session === undefined || isGone(view) || recordingView(session)) break
    view.session = session
    send(view, VOICE_CHANNELS.reload)
  }
  showRecording()
}

function liveOf(desk: RecordingDesk): Omit<LiveRecording, 'items'> {
  const { session, createdAt, status, trouble, maySleep, appendFromMs } = desk.live!
  return { session, createdAt, status, trouble, maySleep, appendFromMs }
}

const sendStatus = (view: View, desk: RecordingDesk): void =>
  send(view, VOICE_CHANNELS.status, liveOf(desk))

function showRecording(): void {
  const session = voice().desk.live?.session
  if (session === undefined) return
  shellSide.showRecording(session, recordingView(session)?.contents ?? null)
}

/** Not while the person looks at the recording: its screen says the same. */
function notify({ title, body }: Message): void {
  const session = voice().desk.live?.session
  const view = session === undefined ? undefined : recordingView(session)
  if (view && !view.contents.isDestroyed() && view.contents.isFocused()) return
  if (!Notification.isSupported()) return
  const notification = new Notification({ title, body })
  notification.on('click', showRecording)
  notification.show()
}

/** Tabs whose recording ended, until they have the note. */
const taking = new Map<View, Promise<void>>()

async function recordingEnded({ session, reason }: Ended): Promise<void> {
  if (reason === 'disk') notify(diskFullMessage())
  const view = recordingView(session)
  if (!view || settling.has(session)) return
  const taken = showEnded(view, session)
  taking.set(view, taken)
  await taken
  taking.delete(view)
  send(view, VOICE_CHANNELS.reload)
  tellListeners()
}

async function showEnded(view: View, session: string): Promise<void> {
  try {
    const there = await takeRecording(view, session)
    if (there && there !== view) shellSide.showTab(there.contents)
  } catch {
    // It stays in its folder, and the tab says that it cannot be read.
    if (view.doc) leaveDoc(view.doc, true)
    view.doc = null
    view.wanted = { session }
  }
}

/**
 * The tab shows the note now, with the recording at its end. The tab that does is
 * the answer: another one, if that had the note open all the time.
 */
async function takeRecording(view: View, session: string): Promise<View | null> {
  view.session = null
  if (view.doc) await view.doc.reload()
  const there = view.doc ? view : await openDoc(view, { session }, false)
  if (there !== view) view.wanted = { session }
  const doc = there?.doc
  if (!doc) return null
  there.justRecorded = session
  doc.waitForDecision(true)
  if (await dropEmpty(doc, session)) {
    there.justRecorded = null
    doc.waitForDecision(false)
    if (doc.unsavedSound !== null || doc.path) return there
    there.doc = null
    there.nothingRecorded = true
  }
  return there
}

/** A recording that was finished before any sound came in is none. */
async function dropEmpty(doc: NoteDoc, session: string): Promise<boolean> {
  const { folders, tool } = voice()
  const { durationMs } = await tool.recover(folders.dir(session))
  // Sound that cannot be measured is kept all the same.
  if (durationMs > 0 || !(await folders.holdsNoSound(session))) return false
  await doc.discardRecording(session)
  return true
}

async function start(
  view: View,
  order: { microphone: string | null; note: FolderNote },
): Promise<StartResult> {
  // The recorder gets the microphone to itself.
  await view.meter?.close()
  view.meter = null
  const { desk } = voice()
  try {
    const { session, already } = await desk.start(order.note, order.microphone)
    if (already && recordingView(session) !== view) {
      showRecording()
    } else {
      view.session = session
      view.nothingRecorded = false
      // The recorder was heard of before this tab had it.
      tellListeners()
      send(view, VOICE_CHANNELS.reload)
    }
    return { ok: true, already }
  } catch (error) {
    return { ok: false, why: whyNotStarted(error) }
  }
}

function whyNotStarted(error: unknown): Extract<StartResult, { ok: false }>['why'] {
  if (error instanceof RecorderError) {
    if (error.code === 'not-allowed') return 'not-allowed'
    return error.code === 'io' ? 'disk' : 'failed'
  }
  if (error instanceof DocError) return 'no-recorder'
  return (error as NodeJS.ErrnoException).syscall ? 'disk' : 'failed'
}

async function record(
  view: View,
  order: { microphone: string | null; language: string },
): Promise<StartResult> {
  // A tab that shows a note goes on with that one, or stays what it is.
  if (view.doc) return { ok: false, why: 'not-possible' }
  const { id, createdAt } = newFolder()
  const note: FolderNote = {
    id,
    kind: 'recording',
    language: order.language,
    createdAt,
    savedPath: null,
  }
  return start(view, { microphone: order.microphone, note })
}

/** [Open an audio file]: a new note of it, in this tab. */
async function openSound(view: View, { language }: { language: string }): Promise<OpenSoundResult> {
  if (view.doc || view.session || view.wanted || view.openingSound) {
    return { ok: false, why: 'not-possible' }
  }
  const opening = new AbortController()
  view.openingSound = opening
  try {
    const picked = await showOpenDialogWithMemory(dialog, windowOf(view), {
      title: tm('dlgOpenSound'),
      filters: [
        { name: tm('soundFiles'), extensions: [...SOUND_EXTS, ...REFUSED_EXTS] },
        { name: tm('allFiles'), extensions: ['*'] },
      ],
      properties: ['openFile'],
    })
    const [path] = picked.filePaths
    if (picked.canceled || path === undefined) return { ok: false, why: 'canceled' }
    const { session, damaged } = await voice().files.open(path, {
      language,
      signal: opening.signal,
      onProgress: (part) => send(view, VOICE_CHANNELS.openingSound, part),
    })
    view.wanted = { session }
    view.nothingRecorded = false
    tellListeners()
    send(view, VOICE_CHANNELS.reload)
    return { ok: true, damaged }
  } catch (error) {
    if (opening.signal.aborted) return { ok: false, why: 'canceled' }
    return { ok: false, why: error instanceof OpenSoundError ? error.why : 'failed' }
  } finally {
    view.openingSound = null
  }
}

async function recordMore(
  view: View,
  order: { microphone: string | null; unsaved: EditedNote | null },
): Promise<StartResult> {
  const { doc } = view
  if (!doc) return { ok: false, why: 'not-possible' }
  if (order.unsaved) await keepDraft(doc, order.unsaved)
  try {
    return await doc.recordMore((onto) => {
      const { createdAt } = newFolder()
      const note: FolderNote = { ...onto, kind: 'append', createdAt, savedPath: null }
      return start(view, { microphone: order.microphone, note })
    })
  } catch {
    return { ok: false, why: 'not-possible' }
  }
}

async function command(order: RecordingCommand): Promise<boolean> {
  const { desk } = voice()
  try {
    switch (order.type) {
      case 'pause':
        await desk.pause()
        break
      case 'resume':
        await desk.resume()
        break
      case 'pick':
        await desk.pick(order.device)
        break
      case 'finish':
        await desk.finish()
        break
      case 'keep-recording':
        await desk.keepRecording(order.confirmFromMs)
        break
      case 'discard-and-finish':
        await desk.discardAndFinish(order.confirmFromMs)
        break
      case 'retry':
        await desk.retry()
        break
    }
    return true
  } catch {
    return false
  }
}

async function startMeter(view: View, microphone: string | null): Promise<void> {
  stopMeter(view)
  const tellPage = (event: MeterEvent): void => send(view, VOICE_CHANNELS.meter, event)
  // The recorder may need its microphone back, and some systems give it to one program only.
  if (voice().desk.busy) return tellPage({ type: 'failed', why: 'recording' })
  let meter: MicrophoneMeter
  try {
    meter = await MicrophoneMeter.start(withProgram(await voice().recorder()), microphone)
  } catch (error) {
    const denied = error instanceof RecorderError && error.code === 'not-allowed'
    return tellPage({ type: 'failed', why: denied ? 'not-allowed' : 'failed' })
  }
  // The microphone is only open while somebody looks at how loud it is.
  if (view.contents.isDestroyed() || view.session || view.doc) return void meter.close()
  stopMeter(view)
  view.meter = meter
  meter.on('microphones', (microphones) => tellPage({ type: 'microphones', microphones }))
  meter.on('opened', (opened) => tellPage({ type: 'opened', microphone: opened }))
  meter.on('failed', (why) => tellPage({ type: 'failed', why }))
  meter.on('level', (level) => tellPage({ type: 'level', level }))
  meter.on('computer', (computer) => tellPage({ type: 'computer', ...computer }))
  meter.on('ended', () => tellPage({ type: 'ended' }))
}

function stopMeter(view: View): void {
  void view.meter?.close()
  view.meter = null
}

function openMicrophoneSettings(): void {
  if (process.platform === 'win32') void shell.openExternal('ms-settings:privacy-microphone')
  if (process.platform === 'darwin') {
    const pane = 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
    void shell.openExternal(pane)
  }
}

// ---- saving -----------------------------------------------------------------------

const keepDraft = (doc: NoteDoc, { tookRedo = false, ...draft }: EditedNote): Promise<void> =>
  doc.keepDraft(draft, tookRedo)

/**
 * Null: the person backed out. Never the file of a note in another tab, and with
 * `notOwn`, which says why, not the note's own.
 */
async function pickPlace(
  window: BrowserWindow | undefined,
  doc: NoteDoc,
  notOwn: MainText | null,
): Promise<string | null> {
  const name = notOwn ? `${nameOf(doc)} 2` : nameOf(doc)
  const contents = [...views.values()].find((view) => view.doc === doc)?.contents
  const wished = contents ? shellSide.folderFor(contents) : null
  const folder = doc.path ? dirname(doc.path) : (wished ?? configuredDefaultSaveDir(app))
  for (;;) {
    const picked = await showSaveDialogWithMemory(dialog, window, {
      title: tm('dlgSaveTitle'),
      defaultPath: join(folder, `${name}${VOICE_NOTE_EXT}`),
      filters: [{ name: tm('noteFiles'), extensions: [VOICE_NOTE_EXT.slice(1)] }],
    })
    if (picked.canceled || !picked.filePath) return null
    const path = picked.filePath.toLowerCase().endsWith(VOICE_NOTE_EXT)
      ? picked.filePath
      : `${picked.filePath}${VOICE_NOTE_EXT}`
    const open = viewOfFile(path)
    if (open && open.doc !== doc) await tell(window, tm('openElsewhere'))
    else if (notOwn && doc.path && samePath(path, doc.path)) await tell(window, tm(notOwn))
    else if (doc.path && samePath(path, doc.path)) return path
    else if (await mayTakeName(window, picked.filePath, path)) return path
  }
}

/** Where a save goes: into the note's own file, unless that would write over somebody else's version. */
async function placeToSave(
  window: BrowserWindow | undefined,
  doc: NoteDoc,
  mode: SaveRequest['mode'],
): Promise<string | null> {
  const conflict = await doc.conflict()
  if (!conflict) return mode === 'save' && doc.path ? doc.path : pickPlace(window, doc, null)
  if (!(await askForAnotherName(window, conflict))) return null
  return pickPlace(window, doc, conflict === 'changed-elsewhere' ? 'changedMsg' : null)
}

/** Asks for a place as often as it takes. Null: the person backed out. */
async function saveAsked(
  window: BrowserWindow | undefined,
  doc: NoteDoc,
  { mode, note: { tookRedo = false, ...draft } }: Pick<SaveRequest, 'mode' | 'note'>,
): Promise<{ path: string; soundMissing: boolean } | null> {
  let notOwn: MainText | null = null
  let again: string | null = null
  for (;;) {
    const path: string | null =
      again ??
      (notOwn ? await pickPlace(window, doc, notOwn) : await placeToSave(window, doc, mode))
    again = null
    if (path === null) return null
    try {
      return { path, ...(await doc.save(draft, path, tookRedo)) }
    } catch (error) {
      const code = error instanceof DocError ? error.code : null
      if (code === 'not-replaced') await tell(window, tm((notOwn = 'notReplacedMsg')))
      else if (code === 'in-use') {
        const answer = await askAboutHeldFile(window)
        if (answer === 'cancel') return null
        if (answer === 'again') again = path
        else notOwn = 'inUseMsg'
      }
      // Changed while it was being written: it is looked at anew, and asked about.
      else if (code !== 'changed-elsewhere') throw error
    }
  }
}

function whyNotSaved(error: unknown): string {
  return (error as NodeJS.ErrnoException).code === 'ENOSPC' ? tm('failNoSpace') : tm('failSave')
}

async function save(view: View, request: SaveRequest): Promise<SaveResult> {
  const { doc } = view
  if (!doc || doc.readOnly) return { ok: false, why: 'failed', error: tm('failSave') }
  try {
    const done = request.auto
      ? await saveByItself(doc, request.note)
      : await saveAsked(windowOf(view), doc, request)
    if (!done) return { ok: false, why: request.auto ? 'ask-person' : 'canceled' }
    saved(view, doc)
    return { ok: true, filePath: done.path, soundMissing: done.soundMissing }
  } catch (error) {
    return { ok: false, why: 'failed', error: whyNotSaved(error) }
  }
}

/** Null: a person has to be asked. */
async function saveByItself(
  doc: NoteDoc,
  { tookRedo = false, ...draft }: EditedNote,
): Promise<{ path: string; soundMissing: boolean } | null> {
  const { path } = doc
  if (!path || doc.unsavedSound || (await doc.conflict())) return null
  try {
    return { path, ...(await doc.save(draft, path, tookRedo)) }
  } catch (error) {
    if (error instanceof DocError && error.code !== 'not-written') {
      return null
    }
    throw error
  }
}

function saved(view: View, doc: NoteDoc): void {
  doc.dirty = false
  if (view.justRecorded !== null) {
    view.justRecorded = null
    void doc.decided()
  }
  shellSide.fileSaved(view.contents, doc.path!)
  tellListeners()
}

/** Resolves when the page has saved, or false when it did not or the person backed out. */
export function voiceTriggerSave(contents: WebContents, mode: SaveMode = 'save'): Promise<boolean> {
  const view = views.get(contents.id)
  if (!view || contents.isDestroyed()) return Promise.resolve(false)
  view.saveWaiter?.(false)
  // There is no time limit: the person may be looking for a place.
  return new Promise((done) => {
    view.saveWaiter = done
    send(view, VOICE_CHANNELS.saveRequest, mode)
  })
}

export function voiceSendMenuCommand(contents: WebContents, command: VoiceMenuCommand): void {
  if (!contents.isDestroyed()) contents.send(VOICE_CHANNELS.menuCommand, command)
}

// ---- documents --------------------------------------------------------------------

function placeFor(view: View): DocumentPlace {
  const { contents, doc } = view
  return {
    window: windowOf(view),
    folder: doc?.path ? dirname(doc.path) : shellSide.folderFor(contents),
    hwp: shellSide.hwp,
    isOpen: (path) => viewOfFile(path) !== undefined || shellSide.isOpen(path),
    open: (path) => shellSide.openDocument(path),
    writeNew: (fileName, bytes) => shellSide.writeNewDocument(contents, fileName, bytes),
    isWanted: () => !isGone(view),
  }
}

function whyNotMade(error: unknown): MakeResult {
  const { code } = error as NodeJS.ErrnoException
  const why = code === 'ENOSPC' ? 'failNoSpace' : code === 'in-use' ? 'openNow' : 'failMake'
  return { ok: false, why: 'failed', error: tm(why) }
}

async function makeCopy(
  view: View,
  { note: { tookRedo: _, ...draft }, choice }: { note: EditedNote; choice: SendChoice },
): Promise<MakeResult> {
  const { doc } = view
  if (!doc) throw new DocError('not-possible')
  const place = placeFor(view)
  const path = await pickDocumentPlace(place, nameOf(doc), 'voicenote')
  if (path === null) return { ok: false, why: 'canceled' }
  // No note is opened from it or written to it meanwhile.
  return inTurn([fileKey(path)], async () => {
    if (place.isOpen(path) || (await isRecorded({ path }))) throw new DocError('in-use')
    const soundMissing = await doc.copyToSend(draft, async (from) => {
      await writeCopyFile(path, { ...from, sounds: areFiles(from.sounds), choice })
      return choice.sound && from.soundMissing
    })
    shellSide.openDocument(path)
    return { ok: true, fileName: basename(path), soundMissing }
  })
}

// ---- models -----------------------------------------------------------------------

async function withModels(
  view: View,
  work: (options: { signal: AbortSignal; onProgress(done: number): void }) => Promise<unknown>,
): Promise<ModelsResult> {
  view.models?.abort()
  const stop = new AbortController()
  view.models = stop
  try {
    await work({
      signal: stop.signal,
      onProgress: (done) => send(view, VOICE_CHANNELS.modelsProgress, done),
    })
  } catch (error) {
    if (stop.signal.aborted) return { ok: false, code: 'canceled' }
    return { ok: false, code: error instanceof SpeechError ? error.code : 'storage' }
  } finally {
    if (view.models === stop) view.models = null
  }
  // Every note that waited for them, whichever tab asked.
  if ((await voice().speech.models.missing(SPEECH_MODELS)).length === 0) {
    for (const { doc } of views.values()) {
      if (doc?.hearing.state.kind === 'no-models') void doc.goOnHearing()
    }
  }
  return { ok: true }
}

async function pickModel(view: View): Promise<ModelsResult> {
  const picked = await showOpenDialogWithMemory(dialog, windowOf(view), {
    title: tm('dlgPickModel'),
    filters: [{ name: tm('modelFiles'), extensions: ['gguf'] }],
    properties: ['openFile', 'multiSelections'],
  })
  if (picked.canceled) return { ok: false, code: 'canceled' }
  return withModels(view, async (options) => {
    for (const path of picked.filePaths) await voice().speech.models.takeFile(path, options)
  })
}

// ---- closing ----------------------------------------------------------------------

/**
 * Ends the recording and settles what becomes of it with the system's dialogs.
 * False: the person backed out, and nothing is closed.
 */
async function finishAndSettle(
  window: BrowserWindow | undefined,
  view: View | undefined,
): Promise<boolean> {
  const { desk } = voice()
  const session = desk.live?.session
  if (session === undefined) return true
  let failed: 'recording' | 'settling' | null = null
  settling.add(session)
  try {
    await desk.finish()
    if (view) await settleInTab(window, view, session)
    // Nobody else opens a note meanwhile: it may be this one.
    else await inTurn(await keysOf({ session }), () => settleWithoutTab(window, session))
  } catch (error) {
    // A recording that goes on keeps its window: closed, it would record on unseen.
    // One that ended has its sound in its folder and in the list of unsaved recordings.
    failed = error instanceof NoAnswer || desk.live?.session === session ? 'recording' : 'settling'
  } finally {
    settling.delete(session)
    if (view) send(view, VOICE_CHANNELS.reload)
    tellListeners()
  }
  if (failed === 'recording') await tell(window, tm('noAnswerMsg'))
  if (failed === 'settling') await tell(window, tm('endedUnsettledMsg'))
  return failed !== 'recording'
}

async function settleInTab(
  window: BrowserWindow | undefined,
  view: View,
  session: string,
): Promise<void> {
  const there = await takeRecording(view, session)
  const doc = there?.doc
  try {
    // Nothing was recorded, and the tab shows that.
    if (doc && there.justRecorded === session) await settle(window, there, doc, session)
  } finally {
    if (there) there.justRecorded = null
    doc?.waitForDecision(false)
    if (there && there !== view) send(there, VOICE_CHANNELS.reload)
  }
}

async function settleWithoutTab(window: BrowserWindow | undefined, session: string): Promise<void> {
  const now = await openNow({ session })
  if ('elsewhere' in now) return settle(window, now.elsewhere, now.elsewhere.doc!, session)
  try {
    if (!(await dropEmpty(now.doc, session))) await settle(window, undefined, now.doc, session)
  } finally {
    await now.doc.close({ keepDrafts: true }).catch(() => {})
  }
}

async function settle(
  window: BrowserWindow | undefined,
  view: View | undefined,
  doc: NoteDoc,
  session: string,
): Promise<void> {
  for (;;) {
    const answer = await askToSettle(window)
    if (answer === 'later') return
    if (answer === 'discard') {
      if (!(await askToDiscard(window, doc.unsavedSound === 'append'))) continue
      const left = await doc.discardRecording(session)
      if (view && !left) view.doc = null
      return
    }
    try {
      if (!(await saveAsked(window, doc, { mode: 'save', note: draftOf(doc.now) }))) continue
      if (view) saved(view, doc)
      return
    } catch (error) {
      await tell(window, whyNotSaved(error))
    }
  }
}

/** Asks what has to be asked before a tab closes. True when it may. */
export async function requestVoiceClose(contents: WebContents): Promise<boolean> {
  const view = views.get(contents.id)
  if (!view || contents.isDestroyed()) return true
  const window = windowOf(view)
  if (view.session && voice().desk.isLive(view.session)) {
    const answer = await askAboutRecording(window, 'tab')
    if (answer === 'finish') return finishAndSettle(window, view)
    return answer === 'keep'
  }
  const { doc } = view
  if (!doc?.dirty) return true
  const answer = await askAboutChanges(window, nameOf(doc))
  if (answer === 'cancel') return false
  if (answer === 'save') return voiceTriggerSave(contents)
  view.mayDrop = true
  return true
}

/** "Don't Save" for a tab that MCP or the AI closes without saving: its changes go with it. */
export function voiceDiscardOnClose(contents: WebContents): void {
  const view = views.get(contents.id)
  if (view && !(view.session && voice().desk.isLive(view.session))) view.mayDrop = true
}

/**
 * Nothing is closed after all, because another tab was asked and the person backed
 * out. What they did not want to save is still there, and kept again.
 */
export function voiceCloseCancelled(): void {
  for (const view of views.values()) view.mayDrop = false
}

/**
 * What becomes of a window that is closed, or of an app that is ended, while a
 * recording runs. `close`: there is none any more, go on as always.
 */
export async function requestVoiceWindowClose(
  window: BrowserWindow,
): Promise<'close' | 'hide' | 'minimize' | 'stay'> {
  const desk = parts?.desk
  if (!desk?.live) return 'close'
  const parent = window.isVisible() ? window : undefined
  const leaving = (await canHideWindow()) ? 'hide' : 'minimize'
  const answer = await askAboutRecording(parent, leaving)
  if (answer === 'keep') return leaving
  if (answer === 'stay') return 'stay'
  const { session } = desk.live ?? {}
  const view = session === undefined ? undefined : recordingView(session)
  return (await finishAndSettle(parent, view)) ? 'close' : 'stay'
}

export function voiceIsDirty(webContentsId: number): boolean {
  const view = views.get(webContentsId)
  return view !== undefined && (view.doc?.dirty === true || voiceIsRecordingIn(webContentsId))
}

/** Such a tab closes only when a person says so. */
export function voiceIsRecordingIn(webContentsId: number): boolean {
  const session = views.get(webContentsId)?.session ?? null
  return session !== null && (parts?.desk.isLive(session) ?? false)
}

/**
 * What an AI program outside of the app may read of an open note: text, shown
 * names, times, marks and memos, as they are right now. Of a recording that runs
 * there are only the marks and memos.
 */
export async function voiceReadText(contents: WebContents): Promise<string> {
  const view = views.get(contents.id)
  // The tab may have come up only for this question.
  if (view?.wanted) await load(view)
  const labels = noteLabels(getUiLang())
  if (view && voiceIsRecordingIn(contents.id)) {
    const { createdAt, items, appendFromMs } = parts!.desk.live!
    const own = items.map((item) => ({ ...item, atMs: item.atMs + appendFromMs }))
    const before = view.doc?.now ?? createNote({ segments: [], createdAt })
    const notes = { ...before.notes, items: [...before.notes.items, ...own] }
    return noteTextForAi({ ...before, notes }, labels).text
  }
  if (!view?.doc) return ''
  return noteTextForAi(view.doc.now, labels).text
}

// ---- what the shell has to know ------------------------------------------------------

/**
 * Call once the app is ready: finds a recording that outlived the last app, and
 * has its tab opened. Also tidies what the last run left half deleted.
 */
export function startVoice(): Promise<void> {
  registerVoiceIpc()
  const { desk, folders, tool } = voice()
  // Without the recorder there can be no recording to find.
  if (tool.program === '') return started
  started = folders
    .finishDeletions()
    .catch(() => {})
    .then(() => desk.find())
  return started
}

/** Until then a folder may belong to a recorder nobody knows of yet. */
let started: Promise<void> = Promise.resolve()

/** The recording that runs, for the red button in the tab strip. */
export function voiceRecording(): { paused: boolean; contents: WebContents | null } | null {
  const live = parts?.desk.live
  if (!live) return null
  const { session, status } = live
  return {
    paused: status.state === 'paused',
    contents: recordingView(session)?.contents ?? null,
  }
}

/** Brings the recording that runs to the front. */
export const showVoiceRecording = showRecording

/** While this is true, no update is installed and the app is not ended without asking. */
export const voiceIsBusy = (): boolean => parts?.desk.busy ?? false

/** Nothing is recorded, and no page asks what becomes of a recording that just ended. */
export const voiceIsSettled = (): boolean =>
  !voiceIsBusy() &&
  settling.size === 0 &&
  taking.size === 0 &&
  [...views.values()].every(({ justRecorded }) => justRecorded === null)

/**
 * Told when a recording begins, ends, pauses, or gets into trouble, when its tab
 * comes or goes, and when the list of unsaved recordings may have changed.
 */
export function onVoiceChanged(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** What the icon beside the clock shows while a recording runs. */
export function recordingTrayEntry(): TrayEntry | null {
  const live = parts?.desk.live
  return live ? trayEntryOf(live, showRecording) : null
}

/** [Restart and install] during a recording: says why it waits, and returns true. */
export async function holdUpdateForRecording(window: BrowserWindow | undefined): Promise<boolean> {
  if (!voiceIsBusy()) return false
  await tell(window, tm('updateHeldMsg'))
  return true
}

/**
 * The app ends on purpose: a recording goes on for ten minutes without starting
 * it again, and text that was heard is put into its files.
 */
export async function leaveVoice(): Promise<void> {
  if (!parts) return
  const { desk, ahead, speech } = parts
  for (const { openingSound } of views.values()) openingSound?.abort()
  ahead.end()
  await desk.leave()
  await speech.stopAll()
  await Promise.all(closing)
}

/**
 * The computer is shutting down or the person is signing out. The recorder hears
 * of it by itself and saves; here only what the pages have not sent is fetched.
 *
 * This is no `leave`: another program may call the shutdown off when this app is
 * gone already, and then the recording, which goes on, needs the app back.
 */
export async function voiceWriteDraftsNow(withinMs = 5_000): Promise<void> {
  void parts?.desk.systemIsEnding()
  await Promise.all([...views.values()].map((view) => fetchDraft(view, withinMs)))
}

/** Has the page send what it has not sent yet. Not longer than that: it may be stuck. */
function fetchDraft(view: View, withinMs = 5_000): Promise<void> {
  if (!view.doc?.dirty) return Promise.resolve()
  return new Promise((done) => {
    const before = view.draftWaiter
    const timer = setTimeout(done, withinMs)
    view.draftWaiter = () => {
      clearTimeout(timer)
      before?.()
      done()
    }
    send(view, VOICE_CHANNELS.draftNow)
  })
}

/** Recordings that are in no file. They are listed until a person saves or deletes them. */
export const listUnsavedRecordings = (): Promise<UnsavedRecording[]> =>
  started.then(() => voice().unsaved.list())

/** After the person was asked. `held` also stands for one that is open in a tab. */
export async function deleteUnsavedRecording(
  session: string,
  alsoChanges = false,
): Promise<Deleted> {
  const { desk, folders, unsaved } = voice()
  const deleted = await inTurn(await keysOf({ session }), async () => {
    const base = (await folders.readNote(session))?.base
    const path = base && 'path' in base ? base.path : null
    const isOpen = viewOf({ session }) ?? (path === null ? undefined : viewOfFile(path))
    if (isOpen || desk.isLive(session)) return 'held'
    return unsaved.delete(session, alsoChanges)
  })
  if (deleted === 'deleted') tellListeners()
  return deleted
}

/** [Delete] in the list of unsaved recordings: says what goes, and asks. */
export async function deleteUnsavedAfterAsking(
  window: BrowserWindow | undefined,
  session: string,
): Promise<void> {
  const entry = (await listUnsavedRecordings()).find((one) => one.session === session)
  if (!entry || !(await askToDeleteUnsaved(window, entry.parts > 1))) return
  let done = await deleteUnsavedRecording(session)
  if (done === 'has-changes') {
    if (!(await askToDeleteChanges(window))) return
    done = await deleteUnsavedRecording(session, true)
  }
  if (done === 'held') await tell(window, tm('deleteRefusedMsg'))
}

/** The bytes both models take, for the settings. */
export async function speechModelsSize(): Promise<number> {
  const { models } = voice().speech
  const sizes = await Promise.all(SPEECH_MODELS.map((model) => models.sizeOnDisk(model)))
  return sizes.reduce((sum, size) => sum + size, 0)
}

export const removeSpeechModels = (): Promise<void> => voice().speech.removeModels(SPEECH_MODELS)

export function voiceNotifyFileRenamed(contents: WebContents, filePath: string): void {
  const view = views.get(contents.id)
  if (!view?.doc) return
  void view.doc.renamed(filePath).catch(() => {})
  send(view, VOICE_CHANNELS.fileRenamed, filePath)
}

// ---- requests of the pages --------------------------------------------------------------

function newFolder(): { id: string; createdAt: string } {
  return { id: crypto.randomUUID(), createdAt: new Date().toISOString() }
}

/** What goes to a page and into the log of the app: an error of the disk has the path in its text. */
const namingNoFile = (error: unknown): Error =>
  new Error(`voice note: ${(error as NodeJS.ErrnoException)?.code ?? 'failed'}`)

let registered = false

export function registerVoiceIpc(): void {
  if (registered) return
  registered = true

  const handle = <Args extends unknown[]>(
    channel: string,
    run: (view: View, ...args: Args) => unknown,
  ): void => {
    ipcMain.handle(channel, async (event, ...args) => {
      const view = views.get(event.sender.id)
      if (!view) throw new Error('not a voice note tab')
      try {
        return await run(view, ...(args as Args))
      } catch (error) {
        throw namingNoFile(error)
      }
    })
  }
  const on = <Args extends unknown[]>(
    channel: string,
    run: (view: View, ...args: Args) => void,
  ): void => {
    ipcMain.on(channel, (event, ...args) => {
      const view = views.get(event.sender.id)
      if (view) run(view, ...(args as Args))
    })
  }
  // Any other tab of a voice note has nothing to say about it.
  const isRecording = ({ contents }: View): boolean => voiceIsRecordingIn(contents.id)
  const deskOf = (view: View): RecordingDesk => {
    if (!isRecording(view)) throw new DocError('not-possible')
    return voice().desk
  }
  const docOf = (view: View): NoteDoc => {
    if (!view.doc) throw new Error('no note is open here')
    return view.doc
  }

  registerAttachmentIpc((id) => views.get(id)?.doc?.path ?? undefined, ATTACHMENT_CHANNELS)

  handle(VOICE_CHANNELS.load, load)
  on(VOICE_CHANNELS.goToOpenTab, (view) => {
    const { elsewhere } = view
    if (elsewhere && !isGone(elsewhere)) shellSide.showTab(elsewhere.contents)
    // That tab was closed meanwhile: the note can be opened here.
    else send(view, VOICE_CHANNELS.reload)
  })

  handle(VOICE_CHANNELS.meterStart, startMeter)
  on(VOICE_CHANNELS.meterChoose, ({ meter }, microphone: string | null) =>
    meter?.choose(microphone),
  )
  on(VOICE_CHANNELS.meterStop, stopMeter)
  on(VOICE_CHANNELS.microphoneSettings, openMicrophoneSettings)
  handle(VOICE_CHANNELS.freeSpace, () =>
    statfs(app.getPath('userData')).then(
      ({ bavail, bsize }) => bavail * bsize,
      () => null,
    ),
  )

  handle(VOICE_CHANNELS.record, record)
  handle(VOICE_CHANNELS.recordMore, recordMore)
  handle(VOICE_CHANNELS.openSound, openSound)
  on(VOICE_CHANNELS.openSoundCancel, ({ openingSound }) => openingSound?.abort())
  handle(VOICE_CHANNELS.command, (view, order: RecordingCommand) =>
    isRecording(view) ? command(order) : false,
  )
  handle(VOICE_CHANNELS.addItem, (view, item: Parameters<RecordingDesk['addItem']>[0]) =>
    deskOf(view).addItem(item),
  )
  handle(VOICE_CHANNELS.editItem, (view, id: string, text: string) =>
    deskOf(view).editItem(id, text),
  )
  handle(VOICE_CHANNELS.removeItem, (view, id: string) => deskOf(view).removeItem(id))

  handle(VOICE_CHANNELS.keepForLater, async (view) => {
    view.justRecorded = null
    tellListeners()
    await docOf(view).decided()
  })
  handle(VOICE_CHANNELS.discardRecording, async (view) => {
    const session = view.justRecorded
    if (session === null) throw new DocError('not-possible')
    // First: asked for twice, it must not take an older recording.
    view.justRecorded = null
    const left = await docOf(view)
      .discardRecording(session)
      .catch((error) => {
        view.justRecorded = session
        throw error
      })
    tellListeners()
    if (left) return
    leaveDoc(docOf(view), false)
    view.doc = null
    send(view, VOICE_CHANNELS.reload)
  })
  handle(VOICE_CHANNELS.save, save)
  on(VOICE_CHANNELS.saveRequestAck, (view, ok: boolean) => {
    view.saveWaiter?.(ok === true)
    view.saveWaiter = null
  })
  handle(VOICE_CHANNELS.draft, (view, note: EditedNote) => {
    view.mayDrop = false
    return keepDraft(docOf(view), note)
  })
  on(VOICE_CHANNELS.draftNowDone, (view) => {
    view.draftWaiter?.()
    view.draftWaiter = null
  })
  on(VOICE_CHANNELS.dirtyChanged, (view, dirty: boolean) => {
    const { doc } = view
    if (!doc) return
    if (dirty) {
      view.mayDrop = false
      doc.dirty = true
    }
    // Undone back to what is in the file: nothing is left to bring back.
    else if (doc.dirty) void doc.dropDraft().catch(() => {})
  })
  handle(VOICE_CHANNELS.makeDocument, (view, document: DocumentToMake) =>
    makeDocument(placeFor(view), document).catch(whyNotMade),
  )
  handle(VOICE_CHANNELS.makeCopy, (view, copy: Parameters<typeof makeCopy>[1]) =>
    makeCopy(view, copy).catch(whyNotMade),
  )
  handle(VOICE_CHANNELS.deleteSound, async (view) => {
    try {
      await docOf(view).deleteSound()
      return { ok: true }
    } catch {
      return { ok: false, error: tm('failDeleteSound') }
    }
  })

  handle(VOICE_CHANNELS.hearGoOn, (view) => docOf(view).goOnHearing())
  handle(VOICE_CHANNELS.hearStop, (view) => docOf(view).stopHearing())
  handle(VOICE_CHANNELS.hearAgain, (view, language: string) => docOf(view).hearAgain(language))

  handle(VOICE_CHANNELS.models, async () => {
    const { speech } = voice()
    const missing = await speech.models.missing(SPEECH_MODELS)
    return {
      available: speech.available(),
      languages: SPEECH_LANGUAGES,
      missing: missing.map(({ file, bytes }) => ({ file, bytes })),
    }
  })
  handle(VOICE_CHANNELS.modelsGet, (view) =>
    withModels(view, (options) => voice().speech.models.get(SPEECH_MODELS, options)),
  )
  handle(VOICE_CHANNELS.modelsPick, pickModel)
  on(VOICE_CHANNELS.modelsCancel, ({ models }) => models?.abort())
}
