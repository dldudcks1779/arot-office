/**
 * The video editor. Its editing kit is not in the installer: it runs once the
 * person adds it in Settings (`addon.ts`, decision 0254), and a packaged app
 * offers that only after the trial (`apps/video/release.json`, decision 0247).
 *
 * The kit's local server runs in a utility process (`host/`). The tab is this
 * module's page: the kit's page in a frame, and the shared AI panel beside it.
 * Its session reaches only the app's own files and that server. An export of
 * cuts and captions goes straight through ffmpeg.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, delimiter, join, relative } from 'node:path'
import { showSaveDialogWithMemory } from '@genoffice/electron-utils'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  session,
  shell,
  utilityProcess,
  WebContentsView,
} from 'electron'
import type {
  MediaAccessPermissionRequest,
  Session,
  UtilityProcess,
  WebContents,
  WebFrameMain,
} from 'electron'
import { RENDERER_SCHEME, resolveRendererFile } from '@genoffice/electron-utils/renderer-scheme'
import { uiFontResponse } from '@genoffice/electron-utils/ui-font-response'
import { uiFontsDir } from '@genoffice/electron-utils/ui-fonts-dir'
import { getUiLang } from '@genoffice/i18n'
import release from '../../release.json'
import type { VideoAddonState } from '../shared/addon'
import { VIDEO_CHANNELS } from '../shared/ipc'
import type {
  VideoApplyResult,
  VideoDipResult,
  VideoExportOutcome,
  VideoProject,
  VideoSpeechResult,
  VideoStart,
  VideoRedoResult,
  VideoUndoResult,
} from '../shared/ipc'
import { VideoAddon, type VideoPack } from './addon'
import { registerVideoAiIpc } from './ai-attachments'
import { tv } from './i18n-main'
import { rendererResponse } from './renderer-files'
import { createLinger } from './linger'
import { createMusicFetcher, musicFilesIn, musicSource, type MusicFetchResult } from './music-fetch'
import { closeFilmPages, filmPageRequest } from './film-page'
import {
  answerSpeech,
  canHearSpeech,
  hearSpeech,
  readySpeech,
  speechModelHere,
  stopSpeech,
  stopSpeechOf,
  type SpeechTab,
} from './speech'
import { isAllowedVideoPermission, isAllowedVideoRequest, projectIdOf } from './video-guard'

export type { VideoProject }

/** Where the page's built files are and what the shell knows; set once at start. */
export interface VideoRuntime {
  preloadPath: string
  rendererDir: string
  /** the local server's own files */
  hostDir: string
  /** the app's theme now: `light`, `dark` or `system` */
  theme(): string
}
let runtime: VideoRuntime | null = null
export function configureVideoRuntime(config: VideoRuntime): void {
  runtime = config
}
export interface VideoExportResult {
  out: string
  frames: number
  /** how many of them the film's page drew; the others ffmpeg read from their files */
  drawn: number
  encoder: string
  captions: number
  ms: number
  steps: Record<string, number>
}
interface Server {
  process: UtilityProcess
  origin: string
  key: string
}

const START_MS = 60_000
/** the server stays this long after its last tab, for the edits still being written and a tab opened again */
const LINGER_MS = 20_000
/** how long it has to end by itself before it is ended */
const CLOSE_MS = 5_000
const HOST = 'video'

/**
 * The pack this app was built for. None in an installed app until the trial is
 * over (decision 0247); a development run takes the one it made itself
 * (vendor/video-kit/pack.mjs).
 */
function packOfThisApp(): VideoPack | null {
  let packs = release.packs as Record<string, VideoPack>
  if (!app.isPackaged) {
    const made = join(app.getAppPath(), '..', 'video', 'out', 'pack', 'pack.json')
    if (existsSync(made)) packs = JSON.parse(readFileSync(made, 'utf8'))
  } else if (!release.released) return null
  return packs[`${process.platform}-${process.arch}`] ?? null
}

let addon: VideoAddon | null = null
let addonChanged: (state: VideoAddonState) => void = () => {}
/** What the person added in Settings, or can add. */
export function videoAddon(): VideoAddon {
  return (addon ??= new VideoAddon({
    root: join(app.getPath('userData'), 'video', 'addon'),
    pack: packOfThisApp(),
    fetch: (url, init) => net.fetch(url, init),
    inUse: () => tabs.size > 0,
    release: endServer,
    onChange: (state) => addonChanged(state),
  }))
}
export function onVideoAddonChanged(handler: typeof addonChanged): void {
  addonChanged = handler
}

/**
 * The kit's folder when the video editor can run, else null: the one the
 * person added. A development run with IEUM_VIDEO=1 (the trial,
 * `tools/video-trial.mjs`) takes the one that was built, and IEUM_VIDEO_KIT
 * names another folder to try.
 */
export function videoKitDir(): string | null {
  const built = join(app.getAppPath(), '..', 'video', 'out', 'kit')
  const inside = (dir: string): string => join(dir, 'node_modules', 'openfilm')
  const added = videoAddon().dir()
  let dir = added && inside(join(added, 'kit'))
  if (!app.isPackaged && process.env.IEUM_VIDEO === '1') dir = inside(built)
  if (!app.isPackaged && process.env.IEUM_VIDEO_KIT) dir = process.env.IEUM_VIDEO_KIT
  return dir && existsSync(join(dir, 'studio/server/server.mjs')) ? dir : null
}

let server: Promise<Server> | null = null
let running: UtilityProcess | null = null
const ports = new Set<string>()
/** where the editing page itself is served; films and their pages have other origins */
let editorOrigin: string | null = null
/** addresses the tab's session refused, host only */
const refused: string[] = []
let nextId = 1
interface Call {
  child: UtilityProcess
  resolve(value: unknown): void
  reject(error: Error): void
}
const calls = new Map<number, Call>()
const progress = new Map<number, (done: number) => void>()

let videoSession: Session | null = null
function sessionOfVideo(): Session {
  if (videoSession) return videoSession
  const ses = session.fromPartition('ieum-video')
  const fontsDir = uiFontsDir({
    isPackaged: app.isPackaged,
    getAppPath: () => app.getAppPath(),
    resourcesPath: process.resourcesPath ?? '',
  })
  ses.protocol.handle(RENDERER_SCHEME, async (request) => {
    const font = await uiFontResponse(request.url, fontsDir)
    if (font) return font
    const roots = new Map([[HOST, runtime!.rendererDir]])
    return rendererResponse(resolveRendererFile(roots, request.url), request.method)
  })
  ses.webRequest.onBeforeRequest((details, callback) => {
    const allowed =
      details.url.startsWith(`${RENDERER_SCHEME}:`) || isAllowedVideoRequest(details.url, ports)
    if (!allowed) refused.push(details.url.split('?')[0]!.slice(0, 120))
    callback({ cancel: !allowed })
  })
  ses.setSpellCheckerEnabled(false)
  ses.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const { mediaTypes = [], securityOrigin = '' } = details as MediaAccessPermissionRequest
    const asked = { origin: securityOrigin, media: mediaTypes }
    callback(isAllowedVideoPermission(permission, asked, editorOrigin))
  })
  ses.setPermissionCheckHandler((_contents, permission, origin, { mediaType }) =>
    isAllowedVideoPermission(
      permission,
      { origin, media: mediaType ? [mediaType] : [] },
      editorOrigin,
    ),
  )
  return (videoSession = ses)
}

/** What the tab's session refused since the app started. */
export function videoRefusedRequests(): readonly string[] {
  return refused
}

/** The folder new projects are made in. */
export function videoLibraryDir(): string {
  const dir = process.env.IEUM_VIDEO_LIBRARY ?? join(app.getPath('userData'), 'video', 'projects')
  mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * Where music of the app's sound library is kept once fetched: outside the
 * added pack's folder (`video/addon`), so a new pack leaves it as it is.
 */
export function videoMusicDir(): string {
  return join(app.getPath('userData'), 'video', 'sounds')
}

let musicFetcher: ((slug: unknown) => Promise<MusicFetchResult>) | null = null
/**
 * Fetches a piece of the app's music into the music folder, asked by the
 * server when the person first hears or adds it (music-fetch.ts).
 */
function fetchMusic(slug: unknown): Promise<MusicFetchResult> {
  musicFetcher ??= createMusicFetcher({
    dir: videoMusicDir(),
    files: musicFilesIn(join(runtime!.hostDir, '..', 'sounds', 'sounds.json')),
    fetch: (url, init) => net.fetch(url, init),
    from: musicSource({ isPackaged: app.isPackaged, env: process.env }),
  })
  return musicFetcher(slug)
}

function serverEnv(kit: string): NodeJS.ProcessEnv {
  const home = join(app.getPath('userData'), 'video')
  const guard = join(runtime!.hostDir, 'guard.cjs').replace(/\\/g, '/')
  // the media tools to use in place of the PC's own (a folder holding ffmpeg and ffprobe)
  const added = videoAddon().dir()
  const tools = process.env.IEUM_VIDEO_FFMPEG ?? (added && join(added, 'ffmpeg', 'bin'))
  // Windows spells it `Path`; a second spelling beside it would be a second variable
  const pathName = Object.keys(process.env).find((name) => /^path$/i.test(name)) ?? 'PATH'
  return {
    ...process.env,
    ...(tools ? { [pathName]: `${tools}${delimiter}${process.env[pathName] ?? ''}` } : {}),
    IEUM_VIDEO_KIT: kit,
    // every Node process the server starts is guarded like the server
    NODE_OPTIONS: `--require "${guard}"`,
    OPENFILM_HOME: join(home, 'home'),
    OPENFILM_SHARED_HOME: join(home, 'shared'),
    OPENFILM_LIBRARY: videoLibraryDir(),
    OPENFILM_NO_STATS: '1',
    OPENFILM_NO_BROWSER: '1',
    OPENFILM_NO_UPDATE_CHECK: '1',
    IEUM_VIDEO_LANGUAGE: getUiLang(),
    IEUM_VIDEO_THEME: runtime?.theme() ?? 'system',
    IEUM_VIDEO_SPEECH: canHearSpeech() ? '1' : '',
    // the app's sounds come with it, beside the server's files (dev: apps/video/sounds,
    // installed: modules/video/sounds), and are no part of the pack
    IEUM_VIDEO_SOUNDS: join(runtime!.hostDir, '..', 'sounds'),
    IEUM_VIDEO_MUSIC: videoMusicDir(),
  }
}

function startServer(kit: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(join(runtime!.hostDir, 'studio-host.mjs'), [], {
      env: serverEnv(kit),
      serviceName: 'ieum-video',
      stdio: 'pipe',
    })
    running = child
    child.stdout?.on('data', (chunk) => console.log(`[video] ${String(chunk).trimEnd()}`))
    child.stderr?.on('data', (chunk) => console.warn(`[video] ${String(chunk).trimEnd()}`))
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('the video editor did not start in time'))
    }, START_MS)
    child.on('message', (message) => {
      if (message.type === 'ready') {
        clearTimeout(timer)
        ports.clear()
        for (const origin of message.origins) if (origin) ports.add(new URL(origin).port)
        editorOrigin = new URL(message.origin).origin
        resolve({ process: child, origin: message.origin, key: message.key })
      } else if (message.type === 'reply') {
        const call = calls.get(message.id)
        calls.delete(message.id)
        if (message.error === undefined) call?.resolve(message.value)
        else call?.reject(Object.assign(new Error(message.error), { code: message.code }))
        linger.look()
      } else if (message.type === 'progress') {
        progress.get(message.job)?.(message.done)
      } else if (message.type === 'ask') {
        void answer(child, message)
      }
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      // one that was let go may end after its successor started
      if (running === child) {
        running = null
        server = null
      }
      const gone = new Error(`the video editor stopped (${code})`)
      for (const [id, call] of calls) {
        if (call.child !== child) continue
        calls.delete(id)
        call.reject(gone)
      }
      reject(gone)
    })
  })
}

async function answer(
  child: UtilityProcess,
  ask: { id: number; op: string; args: Record<string, unknown> },
): Promise<void> {
  try {
    let value: unknown = null
    if (ask.op === 'reveal') shell.showItemInFolder(String(ask.args.file))
    else if (ask.op === 'readySpeech') {
      await readySpeech(Number(ask.args.run), speechTabOf(String(ask.args.root)))
    } else if (ask.op === 'hearSpeech') {
      value = await hearSpeech(Number(ask.args.run), String(ask.args.samples))
    } else if (ask.op === 'stopSpeech') stopSpeech(Number(ask.args.run))
    else if (ask.op === 'fetchMusic') value = await fetchMusic(ask.args.slug)
    else if (ask.op === 'hasSpeechModel') value = await speechModelHere()
    else if (ask.op === 'showsProject') value = tabsOf(String(ask.args.root)).length > 0
    else if (ask.op === 'musicStep') {
      // a dip of the app's own: the page keeps it in its history, so its undo takes it back
      for (const tab of tabsOf(String(ask.args.root))) {
        tab.contents.send(VIDEO_CHANNELS.musicStep, {
          token: String(ask.args.token),
          film: String(ask.args.film),
          project: tab.project!.id,
        })
      }
    } else if (ask.op === 'musicNote') {
      const text = tv('musicDipFailed', { reason: String(ask.args.reason ?? '') }).trim()
      for (const tab of tabsOf(String(ask.args.root))) tab.speech.show({ kind: 'note', text })
    } else {
      // the film is served for this one export on a port of its own
      if (ask.op === 'page.open') {
        const url = new URL(String(ask.args.url))
        if (url.hostname !== '127.0.0.1') throw new Error('not a local film')
        ports.add(url.port)
      }
      value = await filmPageRequest(ask.op, ask.args, sessionOfVideo())
    }
    child.postMessage({ type: 'answer', id: ask.id, value })
  } catch (error) {
    child.postMessage({ type: 'answer', id: ask.id, error: String((error as Error).message) })
  }
}

function videoServer(): Promise<Server> {
  const kit = videoKitDir()
  if (!kit) return Promise.reject(new Error('the video editor is not turned on'))
  server ??= startServer(kit).catch((error) => {
    server = null
    throw error
  })
  return server
}

/** Lets the server finish what it writes and end; a tab opened from here on starts another. */
async function endServer(): Promise<void> {
  linger.forget()
  const child = running
  if (!child) return
  running = null
  server = null
  closeFilmPages()
  const ended = new Promise<void>((done) => child.once('exit', () => done()))
  child.postMessage({ type: 'call', id: nextId++, op: 'close', args: {} })
  const timer = setTimeout(() => child.kill(), CLOSE_MS)
  await ended
  clearTimeout(timer)
}

/** Without a tab and without work left (an export goes on after its tab), the server only takes memory. */
const linger = createLinger({
  ms: LINGER_MS,
  idle: () => running !== null && tabs.size === 0 && calls.size === 0,
  end: () => void endServer(),
})

async function ask<T>(op: string, args: unknown): Promise<T> {
  const { process: child } = await videoServer()
  return new Promise<T>((resolve, reject) => {
    const id = nextId++
    calls.set(id, { child, resolve: (value) => resolve(value as T), reject })
    child.postMessage({ type: 'call', id, op, args })
  })
}

/** What each tab shows: the project asked for, then the one its frame shows. */
interface VideoTab {
  contents: WebContents
  name: string
  path?: string
  project: VideoProject | null
  /** the export running, and the last one's file */
  job?: number
  exported?: string
  /** where captions from speech show how far they are */
  speech: SpeechTab
}
const tabs = new Map<number, VideoTab>()
let projectHook: ((contents: WebContents, project: VideoProject) => void) | null = null
/** Told when a tab shows a project, also another one opened inside the editor. */
export function setVideoProjectHook(hook: typeof projectHook): void {
  projectHook = hook
}

/** The tabs that show the project in `root`. */
function tabsOf(root: string): VideoTab[] {
  return [...tabs.values()].filter(
    ({ project, contents }) =>
      project && !contents.isDestroyed() && relative(project.path, root) === '',
  )
}

/** The tab that shows the project in `root`: its person is asked, and told how far it is. */
function speechTabOf(root: string): SpeechTab {
  const tab = tabsOf(root)[0]
  if (!tab) throw new Error('no tab shows this project')
  return tab.speech
}

function setProject(tab: VideoTab, project: VideoProject): void {
  tab.project = project
  projectHook?.(tab.contents, project)
}

async function startTab(tab: VideoTab): Promise<VideoStart> {
  const { origin, key } = await videoServer()
  await ask('look', { language: getUiLang(), theme: runtime?.theme() ?? 'system' })
  const again = tab.project?.path ?? tab.path
  const project = again
    ? await ask<VideoProject>('openProject', { path: again })
    : await ask<VideoProject>('createProject', { name: tab.name })
  setProject(tab, project)
  // what the project's music was waiting for when the editor last stopped (music-fit.mjs)
  void ask('resumeMusic', { path: project.path }).catch(() => {})
  const to = `/projects/${encodeURIComponent(project.id)}`
  return { url: `${origin}/open?key=${key}&to=${encodeURIComponent(to)}`, project }
}

/** The editing frame of a tab, once it shows a project. */
function editingFrame(tab: VideoTab): WebFrameMain | undefined {
  return tab.contents.mainFrame.frames.find((frame) => projectIdOf(frame.url) !== null)
}

/** Follows the project the person opens inside the frame. */
async function frameMoved(tab: VideoTab, url: string): Promise<void> {
  const id = projectIdOf(url)
  if (!id || id === tab.project?.id) return
  const project = await ask<VideoProject | null>('projectById', { id })
  if (!project || tab.contents.isDestroyed()) return
  setProject(tab, project)
  tab.contents.send(VIDEO_CHANNELS.projectChanged, project)
  void ask('resumeMusic', { path: project.path }).catch(() => {})
}

/** Runs in the frame: the clips the person has picked, and the playhead in seconds. */
const READ_SEEN = `(() => {
  const clips = [...document.querySelectorAll('[data-block-id]')]
    .filter((block) => block.querySelector('[data-block-frame]'))
    .map((block) => block.dataset.blockId)
  return { clips: [...new Set(clips)], clock: document.body.innerText.match(/\\b(\\d+):(\\d\\d):(\\d\\d):(\\d\\d)\\b/)?.slice(1, 5) ?? null }
})()`

interface Seen {
  clips: string[]
  clock: string[] | null
}

async function readVideo(tab: VideoTab): Promise<string> {
  const project = tab.project
  if (!project) throw new Error('no project is open')
  const seen = (await editingFrame(tab)
    ?.executeJavaScript(READ_SEEN)
    .catch(() => null)) as Seen | null | undefined
  const { text } = await ask<{ text: string }>('readFilm', {
    path: project.path,
    name: project.name,
    seen: seen ?? null,
  })
  return text
}

let ipcRegistered = false
function registerVideoIpc(): void {
  if (ipcRegistered) return
  ipcRegistered = true
  const tabOf = (contents: WebContents): VideoTab => {
    const tab = tabs.get(contents.id)
    if (!tab) throw new Error('not a video tab')
    return tab
  }
  const projectPath = (contents: WebContents): string => {
    const path = tabOf(contents).project?.path
    if (!path) throw new Error('no project is open')
    return path
  }
  ipcMain.handle(VIDEO_CHANNELS.start, (e) => startTab(tabOf(e.sender)))
  ipcMain.handle(VIDEO_CHANNELS.read, (e) => readVideo(tabOf(e.sender)))
  ipcMain.handle(VIDEO_CHANNELS.apply, async (e, ops: unknown) => {
    const path = projectPath(e.sender)
    // the playhead, where a song the AI lays starts when it names no time
    const seen = (await editingFrame(tabOf(e.sender))
      ?.executeJavaScript(READ_SEEN)
      .catch(() => null)) as Seen | null | undefined
    return ask<VideoApplyResult>('applyFilm', {
      path,
      ops: Array.isArray(ops) ? ops : [],
      seen: seen ?? null,
    })
  })
  ipcMain.handle(VIDEO_CHANNELS.undo, (e, token: unknown) => {
    projectPath(e.sender)
    return ask<VideoUndoResult>('undoFilm', { token: String(token) })
  })
  ipcMain.handle(VIDEO_CHANNELS.redo, (e, token: unknown) => {
    projectPath(e.sender)
    return ask<VideoRedoResult>('redoFilm', { token: String(token) })
  })
  ipcMain.handle(VIDEO_CHANNELS.background, (e, clip: unknown) =>
    ask<string | null>('backgroundOf', { path: projectPath(e.sender), clip: String(clip) }),
  )
  ipcMain.handle(VIDEO_CHANNELS.captionSpeech, (e, replace: unknown) =>
    ask<VideoSpeechResult>('captionSpeech', {
      ...tabOf(e.sender).project,
      path: projectPath(e.sender),
      replace: replace === true,
    }),
  )
  // the AI's "dip the music while people speak": as the menu's, with the clips it names
  ipcMain.handle(VIDEO_CHANNELS.dipMusic, (e, clips: unknown) =>
    ask<VideoDipResult>('dipMusic', {
      path: projectPath(e.sender),
      clips: Array.isArray(clips) ? clips.map(String) : [],
    }),
  )
  ipcMain.on(VIDEO_CHANNELS.captionSpeechStop, (e) => {
    const tab = tabs.get(e.sender.id)
    if (!tab?.project) return
    stopSpeechOf(tab.speech)
    void ask('stopCaptionSpeech', { path: tab.project.path }).catch(() => {})
  })
  ipcMain.on(VIDEO_CHANNELS.speechAnswer, (e, yes: unknown) => {
    const tab = tabs.get(e.sender.id)
    if (tab) answerSpeech(tab.speech, yes === true)
  })
  ipcMain.on(VIDEO_CHANNELS.speechStop, (e) => {
    const tab = tabs.get(e.sender.id)
    if (tab) stopSpeechOf(tab.speech)
  })
  ipcMain.handle(VIDEO_CHANNELS.exportRun, (e) => exportFromTab(tabOf(e.sender)))
  ipcMain.on(VIDEO_CHANNELS.exportStop, (e) => {
    const job = tabs.get(e.sender.id)?.job
    if (job !== undefined) cancelVideoExport(job)
  })
  ipcMain.on(VIDEO_CHANNELS.exportShow, (e) => {
    const file = tabs.get(e.sender.id)?.exported
    if (file) shell.showItemInFolder(file)
  })
  // a neighbor file of the film may be read by its name
  registerVideoAiIpc({
    filePathOf: (id) => {
      const path = tabs.get(id)?.project?.path
      return path && join(path, 'film.html')
    },
  })
}

export function createVideoView(name: string, path?: string): WebContentsView {
  registerVideoIpc()
  const view = new WebContentsView({
    webPreferences: {
      preload: runtime!.preloadPath,
      session: sessionOfVideo(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  const contents = view.webContents
  const speech: SpeechTab = {
    show: (state) => {
      if (!contents.isDestroyed()) contents.send(VIDEO_CHANNELS.speechState, state)
    },
  }
  const tab: VideoTab = { contents, name, path, project: null, speech }
  const { id } = contents
  tabs.set(id, tab)
  contents.once('destroyed', () => {
    tabs.delete(id)
    stopSpeechOf(speech)
    linger.look()
  })
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  // the page stays where it is; its frame may move within the local server
  contents.on('will-navigate', (details) => details.preventDefault())
  contents.on('will-frame-navigate', (details) => {
    if (!details.isMainFrame && !isAllowedVideoRequest(details.url, ports)) details.preventDefault()
  })
  const moved = (url: string): void =>
    void frameMoved(tab, url).catch((error) => console.warn('[video]', error))
  contents.on('did-frame-navigate', (_e, url, _code, _status, isMainFrame) => {
    if (!isMainFrame) moved(url)
  })
  contents.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (!isMainFrame) moved(url)
  })
  void contents.loadURL(`${RENDERER_SCHEME}://${HOST}/index.html`)
  return view
}

/** The project the tab shows now. */
export function videoProjectOf(contents: WebContents): VideoProject | null {
  return tabs.get(contents.id)?.project ?? null
}

/** The tab's Export: asks for a place, then exports with the tab told how far it is. */
async function exportFromTab(tab: VideoTab): Promise<VideoExportOutcome> {
  const { contents, project } = tab
  if (!project || tab.job !== undefined) return { cancelled: true }
  const win = BrowserWindow.fromWebContents(contents) ?? BrowserWindow.getFocusedWindow()
  const picked = await showSaveDialogWithMemory(dialog, win ?? undefined, {
    defaultPath: `${project.name}.mp4`,
    filters: [{ name: 'MP4', extensions: ['mp4'] }],
  })
  if (picked.canceled || !picked.filePath) return { cancelled: true }
  const tell = (done: number): void => {
    if (!contents.isDestroyed()) contents.send(VIDEO_CHANNELS.exportProgress, done)
  }
  tell(0)
  try {
    const made = await exportVideo(project.path, picked.filePath, tell, (job) => {
      tab.job = job
    })
    tab.exported = made.out
    return { saved: basename(made.out) }
  } catch (error) {
    if ((error as { code?: string }).code === 'cancelled') return { cancelled: true }
    throw error
  } finally {
    tab.job = undefined
  }
}

/**
 * "Dip the music while people speak", picked in the app's menu: the songs the person picked, else every song of the
 * app's that still dips. What came of it is said only when nothing could be done.
 */
export async function dipVideoMusic(contents: WebContents): Promise<void> {
  const tab = tabs.get(contents.id)
  const project = tab?.project
  if (!tab || !project) return
  const seen = (await editingFrame(tab)
    ?.executeJavaScript(READ_SEEN)
    .catch(() => null)) as Seen | null | undefined
  const done = await ask<{ kind: string; reason?: string }>('dipMusic', {
    path: project.path,
    seen: seen ?? null,
  }).catch((error: Error) => ({ kind: 'failed', reason: error.message }))
  const text =
    done.kind === 'noMusic'
      ? tv('musicNone')
      : done.kind === 'none'
        ? tv('musicNoSpeech')
        : done.kind === 'failed'
          ? tv('musicDipFailed', { reason: done.reason ?? '' }).trim()
          : null
  if (!text) return
  const win = BrowserWindow.fromWebContents(contents) ?? BrowserWindow.getFocusedWindow()
  const options = { type: 'info' as const, message: text }
  if (win) await dialog.showMessageBox(win, options)
  else await dialog.showMessageBox(options)
}

/** Export picked in the app's menu: the same as the editor's own button. */
export function requestVideoExport(contents: WebContents): void {
  contents.send(VIDEO_CHANNELS.exportRequest)
}

/** Exports a project to an MP4; `onJob` hears the number that stops it. */
export async function exportVideo(
  path: string,
  out: string,
  onProgress: (done: number) => void = () => {},
  onJob: (job: number) => void = () => {},
): Promise<VideoExportResult> {
  const job = nextId++
  progress.set(job, onProgress)
  onJob(job)
  try {
    return await ask<VideoExportResult>('export', { path, out, job })
  } finally {
    progress.delete(job)
  }
}

/** Stops an export; `exportVideo` ends once what it wrote is taken away. */
export function cancelVideoExport(job: number): void {
  void ask('cancelExport', { job }).catch(() => {})
}

/** Ends the server and the hidden pages; called on every way out of the app. */
export function stopVideoEditor(): void {
  linger.forget()
  closeFilmPages()
  running?.kill()
  running = null
  server = null
}
