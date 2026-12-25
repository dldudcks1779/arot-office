/**
 * The video editor's local server, run by the shell in a utility process
 * (src/main/video/studio-process.ts). It starts the editor kit named by
 * IEUM_VIDEO_KIT on a loopback port and answers the shell's requests over the
 * process port. It ends when the last video tab is gone for a while, and with the
 * app: it has no life of its own.
 */
import './guard.cjs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createFastExporter } from './fast-export.mjs'
import { captionsName, editorPage } from './editor-page.mjs'
import { createFilmEditor, shownClip } from './film-edit.mjs'
import { createMusicFitting } from './music-fit.mjs'
import { soundLibrary } from './sound-library.mjs'
import { SOUNDS_DIR } from './sounds.mjs'
import { createSpeechCaptions, createSpeechHearing, hearWith } from './speech.mjs'

const kit = process.env.IEUM_VIDEO_KIT
const port = process.parentPort
const kitFile = (path) => join(kit, path)
const fromKit = (path) => import(pathToFileURL(kitFile(path)).href)

/** requests this process makes of the shell (the hidden drawing page), by number */
const waiting = new Map()
let asked = 0
const askShell = (op, args = {}) =>
  new Promise((resolve, reject) => {
    const id = ++asked
    waiting.set(id, { resolve, reject })
    port.postMessage({ type: 'ask', id, op, args })
  })
// the app's sound effects and music, which the kit's library asks for (set before it loads);
// a piece of music not here yet is fetched by the app, as this process has no outside connection
globalThis.ieumSounds = soundLibrary({
  soundsDir: process.env.IEUM_VIDEO_SOUNDS || SOUNDS_DIR,
  musicDir: process.env.IEUM_VIDEO_MUSIC || null,
  fetchMusic: (slug) => askShell('fetchMusic', { slug }),
})
/** development only: each step of an export on stderr, with the time since the process started */
const trace = process.env.IEUM_VIDEO_TRACE
  ? (what) => process.stderr.write(`[video-trace] ${process.uptime().toFixed(1)}s ${what}\n`)
  : () => {}

const canHear = Boolean(process.env.IEUM_VIDEO_SPEECH)
const page = (look) => editorPage({ kit, home: process.env.OPENFILM_HOME, look, canHear })
const editorDir = page({
  language: process.env.IEUM_VIDEO_LANGUAGE,
  theme: process.env.IEUM_VIDEO_THEME,
})
const { startStudio } = await fromKit('studio/server/server.mjs')
// a new key each launch; only the shell and the editor's own tab hold it
const key = randomBytes(24).toString('hex')
const studio = await startStudio({
  port: 0,
  key,
  editorDir,
  // no outside browser is ever opened, and the app decides when the server stops
  openBrowser: () => {},
  openPath: (file) => void askShell('reveal', { file }),
  stays: true,
})
const { openProject, listProjects } = await fromKit('studio/server/projects.mjs')
const exporter = createFastExporter({ fromKit, askShell, trace })
// the app's music follows every edit of the film, the AI's (here) and the person's (the kit's write, below)
let music = null
const editor = createFilmEditor({
  fromKit,
  kitFile,
  fit: (root, before, value) => music.fit(root, before, value),
  lay: (root, value, args) => music.lay(root, value, args),
  laid: (root, waits) => music.laid(root, waits),
})
const ffmpeg = (await fromKit('src/media-tools.mjs')).ffmpeg
hearWith((await fromKit('studio/server/providers/local.mjs')).default, {
  askShell,
  ffmpeg,
  available: canHear,
})
const { probe } = await fromKit('studio/server/derived.mjs')
music = createMusicFitting({
  heardSpeech: createSpeechHearing({ askShell, ffmpeg, available: canHear, probe }),
  latest: (root) => editor.latest(root),
  step: (args) => editor.step(args),
  // the tab showing the project hears of it: a step for its undo, a hearing that failed
  tell: (op, args) => void askShell(op, args).catch(() => {}),
  hasModel: () => (canHear ? askShell('hasSpeechModel').catch(() => false) : false),
  showsProject: (root) => askShell('showsProject', { root }).catch(() => false),
  log: (what) => process.stderr.write(`[video] ${what}\n`),
})
globalThis.ieumFilmEdit = (root, before, value, { undo } = {}) =>
  music.fit(root, before, value, { undo })
const speech = createSpeechCaptions({
  editor,
  label: captionsName(kit, process.env.IEUM_VIDEO_LANGUAGE),
  request: async (path, body, signal) => {
    const response = await fetch(`${studio.origin}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-studio-key': key },
      body: JSON.stringify(body),
      signal,
    })
    const answer = await response.json().catch(() => ({}))
    // a failed hearing says why itself
    if (!response.ok && !answer.failed) throw new Error(answer.error ?? `HTTP ${response.status}`)
    return answer
  },
})

const handlers = {
  // the app's language and theme, for the next page opened
  look: (look) => void page(look),
  // asked as the editor's page asks: the server also tells its parts of the new project
  createProject: async ({ name }) => {
    const response = await fetch(`${studio.origin}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-studio-key': key },
      body: JSON.stringify({ name }),
    })
    const { project, error } = await response.json()
    if (!project) throw new Error(error ?? 'the project could not be made')
    return { id: project.id, name: project.name, path: project.path }
  },
  openProject: async ({ path }) => {
    const project = await openProject(path, { create: false })
    return { id: project.id, name: project.name, path: project.path }
  },
  projectById: async ({ id }) => {
    const project = (await listProjects()).find((p) => p.id === id)
    return project ? { id, name: project.name, path: project.path } : null
  },
  readFilm: (args) => editor.read(args),
  applyFilm: (args) => editor.apply(args),
  undoFilm: (args) => editor.undo(args),
  redoFilm: (args) => editor.redo(args),
  // a project opened again: what its songs were waiting for is taken up
  resumeMusic: ({ path }) => void music.settle(path),
  // the menu's "dip the music while people speak": the songs picked, else all that still dip;
  // the AI names the clips by their ids (`clips`), the menu by what is picked on the page (`seen`)
  dipMusic: async ({ path, seen, clips: named }) => {
    const value = (await editor.latest(path)) ?? { tracks: [] }
    const clips = Array.isArray(named)
      ? named.map(String)
      : (seen?.clips ?? []).map((block) => shownClip({ value, cues: null }, block)).filter(Boolean)
    return music.dipNow(path, { clips })
  },
  backgroundOf: (args) => editor.backgroundOf(args),
  captionSpeech: (args) => speech.make(args),
  stopCaptionSpeech: (args) => speech.stop(args),
  cancelExport: (args) => exporter.cancel(args),
  // the last tab is gone: what is being written is finished, then this process ends
  close: async () => {
    await studio.close()
    process.exit(0)
  },
  export: ({ path, out, job }) =>
    exporter.run({
      path,
      out,
      job,
      onProgress: (done) => port.postMessage({ type: 'progress', job, done }),
    }),
}

port.on('message', ({ data }) => {
  if (data.type === 'answer') {
    const call = waiting.get(data.id)
    waiting.delete(data.id)
    if (data.error) call?.reject(new Error(data.error))
    else call?.resolve(data.value)
    return
  }
  Promise.resolve()
    .then(() => handlers[data.op](data.args))
    .then(
      (value) => port.postMessage({ type: 'reply', id: data.id, value }),
      (error) =>
        port.postMessage({
          type: 'reply',
          id: data.id,
          error: String(error?.message ?? error),
          code: error?.code,
        }),
    )
})
port.postMessage({
  type: 'ready',
  key,
  origin: studio.origin,
  origins: [studio.origin, studio.pagesOrigin, studio.pluginOrigin],
})
