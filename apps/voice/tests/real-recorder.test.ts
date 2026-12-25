/**
 * The real recorder and the real sound tool behind the app's own code: an app
 * that is killed in the middle of a recording, and the one that comes after it.
 *
 * Runs with the recorder named in IEUM_VOICE_RECORDER, and is left out when none
 * is. It has to be the one that the tests of packages/voice-recorder build,
 * which hears a sound file in place of the microphone; any other is refused.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildSync } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { newNoteId, draftOf, type FolderNote } from '@genoffice/voice-note'
import { NoteDoc, type DocHost } from '../src/main/note-doc'
import { RecordingDesk, type Ended } from '../src/main/recording-desk'
import { UnsavedRecordings } from '../src/main/unsaved'
import { toolBeside, VoiceTool } from '../src/main/voice-tool'
import { WorkFolders } from '../src/main/work-folders'
import { FakeSpeech, until } from './desk-helpers'

const program = process.env.IEUM_VOICE_RECORDER ?? ''
if (program && !readFileSync(program).includes('IEUM_VOICE_TEST_INPUT')) {
  throw new Error('IEUM_VOICE_RECORDER names a recorder that opens the real microphone')
}

const newNote = (): FolderNote => ({
  id: newNoteId(),
  kind: 'recording',
  language: 'ko',
  createdAt: new Date().toISOString(),
  savedPath: null,
})

describe.skipIf(!program)('with the real recorder', () => {
  let dir = ''
  let home = ''
  let env: NodeJS.ProcessEnv
  let desk: RecordingDesk
  let host: DocHost
  const folders = () => host.folders
  const apps: ChildProcess[] = []

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), '녹음 실제-'))
    home = join(dir, 'voice')
    mkdirSync(home)
    const sound = join(dir, 'sound.raw')
    // ten seconds of a tone, 48 kHz s16
    const samples = Int16Array.from({ length: 480_000 }, (_, i) => 9_000 * Math.sin(i / 19))
    writeFileSync(sound, Buffer.from(samples.buffer))
    const input = JSON.stringify({ sound, origin: Date.now(), speed: 1 })
    process.env.IEUM_VOICE_TEST_INPUT = input
    env = { ...process.env }
    const tool = new VoiceTool(toolBeside(program))
    host = {
      folders: new WorkFolders(home),
      tool,
      speech: new FakeSpeech(),
      soundForEngine: ({ place }) => Promise.resolve(place),
      isLive: (session) => desk.isLive(session),
    }
    desk = new RecordingDesk({
      folders: folders(),
      tool,
      recorder: () =>
        Promise.resolve({
          home,
          program,
          relaunch: [],
          mayUseMicrophone: () => Promise.resolve(true),
        }),
    })
  })
  afterEach(async () => {
    for (const app of apps.splice(0)) app.kill()
    if (desk.live) await desk.finish()
    delete process.env.IEUM_VOICE_TEST_INPUT
    // The recorder says that it has finished a moment before it is gone.
    const removed = () => {
      try {
        rmSync(dir, { recursive: true, force: true })
        return true
      } catch {
        return false
      }
    }
    await until('the end of the recorder', removed, 15_000)
  })

  const recordedFor = (ms: number): Promise<void> =>
    until(`${ms} ms`, () => (desk.live?.status.durationMs ?? 0) >= ms, 15_000)

  it('a killed app loses nothing, and the next one finds the recording and saves it', async () => {
    const bundle = join(dir, 'app.mjs')
    buildSync({
      entryPoints: [join(__dirname, 'room-app.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: bundle,
      // CommonJS parts of the packages ask for Node's own modules this way
      banner: {
        js: "import{createRequire}from'node:module';const require=createRequire(import.meta.url);",
      },
    })
    const said = join(dir, 'said')
    const room = { home, program, tool: toolBeside(program), said, note: newNote() }
    const app = spawn(process.execPath, [bundle], {
      env: { ...env, ROOM: JSON.stringify(room) },
      stdio: ['ignore', 'inherit', 'inherit'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    })
    apps.push(app)
    await until('a memo', () => existsSync(said), 20_000)
    const session = readFileSync(said, 'utf8')
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/F', '/T', '/PID', String(app.pid)], { stdio: 'ignore' })
    } else {
      process.kill(-app.pid!, 'SIGKILL')
    }

    expect(desk.busy).toBe(false)
    await desk.find()
    expect(desk.live).toMatchObject({ session, trouble: null })
    expect(desk.live!.items).toMatchObject([{ text: 'said before the crash' }])
    await recordedFor(3_000)
    const ended = await desk.finish()
    expect(ended).toEqual({ session, reason: 'person', complete: true })

    const unsaved = new UnsavedRecordings(folders(), host.tool, host.isLive, () => desk.searching)
    expect(await unsaved.list()).toMatchObject([{ session, parts: 1 }])
    const doc = await NoteDoc.open(host, { session })
    const { durationMs, audio } = doc.saved.manifest
    expect(durationMs).toBeGreaterThanOrEqual(3_000)
    // One file without a break: the recorder never stopped.
    expect(audio).toHaveLength(1)
    expect(doc.saved.notes.gaps).toEqual([])
    const path = join(dir, '회의.voicenote')
    await doc.save(draftOf(doc.saved), path)
    expect(existsSync(folders().dir(session))).toBe(false)
    const { place } = doc.sounds()[0]!
    expect(place!.path).toBe(path)
    expect(await host.tool.measure([place!])).toEqual([durationMs])
  }, 60_000)

  it('a second recording is the first one', async () => {
    const { session } = await desk.start(newNote(), 'test-1')
    expect(await desk.start(newNote(), 'test-1')).toEqual({ session, already: true })
    // Another app with the same data, which does not know of it yet.
    const other = new RecordingDesk((desk as unknown as { host: never }).host)
    expect(await other.start(newNote(), 'test-1')).toEqual({ session, already: true })
    expect(await folders().list()).toHaveLength(1)
    await other.leave()
  }, 30_000)

  it('what follows a long break can be thrown away with its marks', async () => {
    await desk.start(newNote(), 'test-1')
    await recordedFor(500)
    const ended = new Promise<Ended>((done) => desk.once('ended', done))
    // No question is open: the answer is refused, and nothing is cut.
    await expect(desk.discardAndFinish(200)).rejects.toThrow()
    desk.addItem({ kind: 'mark', text: '' })
    await desk.finish()
    const { session } = await ended
    expect(await folders().readItems(session)).toHaveLength(1)
  }, 30_000)
})
