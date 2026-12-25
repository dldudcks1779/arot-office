/** Runs in Electron; started by `check-sounds.mjs`. */
import { copyFileSync, createReadStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { app, protocol } from 'electron'
import { RENDERER_SCHEME_PRIVILEGE } from '@genoffice/electron-utils/renderer-scheme'
import { decodeAac } from '../src/main/aac-decoder'
import { SoundFiles } from '../src/main/sound-files'
import { WorkFolders } from '../src/main/work-folders'

const { root, work, files, keep } = JSON.parse(process.argv.at(-1)!) as {
  root: string
  work: string
  files: string[]
  keep?: string
}
const recorder = join(root, 'packages/voice-recorder/native')
const exe = process.platform === 'win32' ? '.exe' : ''
const tool = join(recorder, 'target/release', `ieum-voice-tool${exe}`)

/** Three seconds of a tone each; the film has one. What ends up in the note. */
const KNOWN: Record<string, { ms: number; ending: string }> = {
  'aac.m4a': { ms: 3_000, ending: 'm4a' },
  'bare.aac': { ms: 3_000, ending: 'aac' },
  'lossless.m4a': { ms: 3_000, ending: 'opus' },
  'vbr.mp3': { ms: 3_000, ending: 'mp3' },
  'film.mp4': { ms: 1_000, ending: 'opus' },
}

protocol.registerSchemesAsPrivileged([RENDERER_SCHEME_PRIVILEGE])
app.setPath('userData', join(work, 'electron'))
// nothing here ever has a window, and that is no reason to leave
app.on('window-all-closed', () => {})

/** The most memory every process of the app took, in MB. */
const most = new Map<string, number>()
function weigh(): void {
  for (const { type, memory } of app.getAppMetrics()) {
    most.set(type, Math.max(most.get(type) ?? 0, Math.round(memory.workingSetSize / 1024)))
  }
}

/** Loudness of the first ten minutes: silence would have the right length as well. */
async function loudness(path: string): Promise<number> {
  let [sum, count] = [0, 0]
  for await (const piece of createReadStream(path, { end: 600 * 32_000 - 1 })) {
    const bytes = piece as Buffer
    for (let at = 0; at + 1 < bytes.length; at += 2) sum += bytes.readInt16LE(at) ** 2
    count += bytes.length >> 1
  }
  return Math.sqrt(sum / count)
}

async function check(): Promise<boolean> {
  if (!existsSync(tool)) throw new Error('ieum-voice-tool is not built')
  mkdirSync(work, { recursive: true })
  const folders = new WorkFolders(join(work, 'voice'))
  const sounds = new SoundFiles(folders, tool, decodeAac)
  const known = files.length === 0
  const fixtures = join(recorder, 'core/tests/fixtures')
  const all = known ? Object.keys(KNOWN).map((name) => join(fixtures, name)) : files
  let good = true
  for (const [i, path] of all.entries()) {
    const name = known ? basename(path) : `file ${i + 1}`
    most.clear()
    const timer = setInterval(weigh, 100)
    const began = performance.now()
    let told = 0
    try {
      const { session, damaged } = await sounds.open(path, {
        language: 'auto',
        signal: new AbortController().signal,
        onProgress: () => told++,
      })
      clearInterval(timer)
      const seconds = ((performance.now() - began) / 1000).toFixed(1)
      const sound = (await folders.readNote(session))!.audio![0]!
      const speech = folders.decodedSound(session)
      const loud = Math.round(await loudness(speech))
      const speechMs = statSync(speech).size / 32
      const want = known ? KNOWN[name]! : null
      const right =
        loud > 100 &&
        Math.abs(speechMs - sound.durationMs) < 2 &&
        (!want ||
          (!damaged &&
            Math.abs(sound.durationMs - want.ms) < 60 &&
            sound.file.endsWith(`.${want.ending}`)))
      good &&= right
      console.log(
        JSON.stringify({
          ...{ name, right, seconds, durationMs: sound.durationMs, speechMs, loud, damaged, told },
          file: sound.file,
          bytes: statSync(folders.file(session, ...sound.file.split('/'))).size,
          megabytes: Object.fromEntries(most),
        }),
      )
      if (keep) copyFileSync(speech, join(keep, `${i + 1}.s16`))
      await folders.discard(session)
    } catch (error) {
      good = false
      console.log(JSON.stringify({ name, right: false, error: String(error) }))
    } finally {
      clearInterval(timer)
    }
  }
  return good
}

void app
  .whenReady()
  .then(check)
  .then(
    (good) => app.exit(good ? 0 : 1),
    (error) => {
      console.error(String(error))
      app.exit(2)
    },
  )
