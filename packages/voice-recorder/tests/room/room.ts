import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createConnection, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { buildSync } from 'esbuild'
import { readReach } from '../../src/line'
import type { RecorderHost } from '../../src'
import { playedSound, stretches, type Stretch } from './signal'

const here = dirname(fileURLToPath(import.meta.url))
const exe = process.platform === 'win32' ? '.exe' : ''
// the build with the sound file for a microphone; the one that ships is in release
const native = process.env.CARGO_TARGET_DIR ?? join(here, '../../native/target')
const RECORDER = join(native, 'debug', `ieum-voice-recorder${exe}`)
// `cargo build` without the feature puts the real one there, with the real microphone.
if (!readFileSync(RECORDER).includes('IEUM_VOICE_TEST_INPUT')) {
  throw new Error('this recorder is not built for tests: npm run native:test')
}
const TOOL = join(native, 'debug', `ieum-voice-tool${exe}`)

export const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export async function until<T>(
  what: string,
  look: () => T | Promise<T>,
  withinMs = 15_000,
): Promise<NonNullable<T>> {
  for (const end = Date.now() + withinMs; ;) {
    const seen = await look()
    if (seen) return seen
    if (Date.now() > end) throw new Error(`waited in vain for ${what}`)
    await wait(20)
  }
}

export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * A process that a test started, and nothing else: 0 and -1 would be a group of
 * processes or all of them, and the low numbers belong to the system.
 */
function own(pid: unknown): number {
  if (typeof pid === 'number' && Number.isInteger(pid) && pid > 4 && pid !== process.pid) return pid
  throw new Error(`not a process to end: ${String(pid)}`)
}

/** Ends one process, at once unless it is asked another way. */
export function kill(pid: unknown, signal: NodeJS.Signals = 'SIGKILL'): void {
  process.kill(own(pid), signal)
}

/** Ends a process and everything that belongs to it, the hard way. */
export function killTree(pid: unknown): void {
  if (process.platform === 'win32') {
    execFileSync('taskkill', ['/F', '/T', '/PID', String(own(pid))], { stdio: 'ignore' })
  } else {
    // what it started detached has a group of its own, like everything here
    process.kill(-own(pid), 'SIGKILL')
  }
}

export interface AppNews {
  pid: number
  at: number
  what: string
  data?: any
}

/** A folder for recordings, a sound that plays, and an app to record it with. */
export class Room {
  readonly home = mkdtempSync(join(tmpdir(), '녹음 방-'))
  readonly session = randomUUID()
  /** the program itself, whatever `host` says */
  readonly recorder = RECORDER
  readonly origin = Date.now()
  private readonly log = join(this.home, 'app.log')
  private readonly bundle = join(this.home, 'app.mjs')
  readonly env: NodeJS.ProcessEnv
  readonly host: RecorderHost

  private readonly node: string

  /**
   * `relaunch`: how the recorder brings the app back; by default it can. `node`: a
   * copy of Node somewhere else that runs the app; its name begins with "node".
   */
  constructor(
    options: { speed?: number; relaunch?: string[]; slowStartMs?: number; node?: string } = {},
  ) {
    this.node = options.node ?? process.execPath
    const sound = join(this.home, 'sound.raw')
    writeFileSync(sound, Buffer.from(playedSound(48_000).buffer))
    buildSync({
      entryPoints: [join(here, 'app.ts')],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile: this.bundle,
    })
    const input = {
      sound,
      origin: this.origin,
      speed: options.speed ?? 1,
      slowStartMs: options.slowStartMs ?? 0,
    }
    this.host = {
      home: this.home,
      program: RECORDER,
      relaunch: options.relaunch ?? [this.node, this.bundle],
      mayUseMicrophone: () => Promise.resolve(true),
    }
    this.env = {
      ...process.env,
      IEUM_VOICE_TEST_INPUT: JSON.stringify(input),
      ROOM: JSON.stringify({ ...this.host, session: this.session, log: this.log }),
    }
  }

  /**
   * The app as a program of its own. Every one writes what it sees into `news`.
   * `leaves`: so long after the recorder died it ends itself, on purpose.
   * `ending`: it says that the system is about to end.
   */
  startApp(leaves?: number, ending = false): ChildProcess {
    const given = { ...this.host, session: this.session, log: this.log, leaves, ending }
    return spawn(this.node, [this.bundle], {
      env: { ...this.env, ROOM: JSON.stringify(given) },
      stdio: ['ignore', 'inherit', 'inherit'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    })
  }

  news(): AppNews[] {
    if (!existsSync(this.log)) return []
    return readFileSync(this.log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as AppNews)
  }

  /** The first time an app said this, or a later one. Clocks can jump, counts cannot. */
  heard(what: string, time = 1): Promise<AppNews> {
    return until(what, () => this.news().filter((n) => n.what === what)[time - 1])
  }

  async recorderPid(): Promise<number> {
    return (await until('a recorder', () => readReach(this.home))).pid
  }

  sessionJson(): any {
    return JSON.parse(
      readFileSync(join(this.home, 'sessions', this.session, 'session.json'), 'utf8'),
    )
  }

  files(): string[] {
    const dir = join(this.home, 'sessions', this.session, 'audio')
    return readdirSync(dir)
      .sort()
      .map((name) => join(dir, name))
  }

  /** How much sound is in the files now, in milliseconds. */
  lengthMs(files = this.files()): number {
    return JSON.parse(this.tool('measure', files).toString()).durationMs
  }

  /** What they hold between two times, 16 numbers for each millisecond. */
  sound(fromMs: number, toMs: number, files = this.files()): Int16Array {
    const range = ['--from-ms', String(fromMs), '--to-ms', String(toMs)]
    const bytes = this.tool('range', files, ...range)
    return new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1)
  }

  private tool(command: string, files: string[], ...rest: string[]): Buffer {
    const ins = files.flatMap((file) => ['--in', file])
    return execFileSync(TOOL, [command, ...ins, ...rest], { maxBuffer: 1 << 28 })
  }

  /** What was recorded, found again in what was played. */
  stretches(files = this.files()): Stretch[] {
    return stretches(this.sound(0, this.lengthMs(files), files), playedSound(16_000))
  }

  /** The processes that know this room, by their command lines. */
  processes(): string[] {
    const mark = this.home.slice(-6)
    if (!/^\w{6}$/.test(mark)) throw new Error('a room without a name of its own')
    const list =
      process.platform === 'win32'
        ? execFileSync('powershell', [
            '-NoProfile',
            '-Command',
            `Get-CimInstance Win32_Process -Filter "CommandLine like '%${mark}%'" | Where-Object { $_.ProcessId -ne $PID } | ForEach-Object { "$($_.ProcessId) $($_.Name)" }`,
          ])
        : execFileSync('sh', [
            '-c',
            // `comm` is the whole path on a Mac; `ucomm` is the name on both
            `ps -eo pid=,ucomm=,args= | grep '${mark}' | grep -v grep || true`,
          ])
    return (
      list
        .toString()
        .split('\n')
        .map((line) => line.trim())
        // the recorder and the app: nothing else is started for a room
        .filter((line) => /^\d+ +(ieum-voice|node|MainThread)/.test(line))
    )
  }

  remove(): void {
    rmSync(this.home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}

/** A line to a recorder without the app's code, to say what the app never says. */
export class RawLine {
  readonly heard: any[] = []
  closed = false
  private constructor(private readonly socket: Socket) {
    socket.on('error', () => {})
    socket.on('close', () => (this.closed = true))
    createInterface({ input: socket })
      .on('error', () => {})
      .on('line', (line) => this.heard.push(JSON.parse(line)))
  }

  static async to(home: string): Promise<RawLine> {
    const reach = await until('a recorder', () => readReach(home))
    return new RawLine(createConnection(reach.channel))
  }

  static async attached(room: Room): Promise<RawLine> {
    const line = await RawLine.to(room.home)
    line.say({ type: 'attach', session: room.session })
    await line.next('attached')
    return line
  }

  say(message: object): void {
    this.socket.write(`${JSON.stringify(message)}\n`)
  }

  change(change: string, rest: object = {}): void {
    this.say({ type: 'test', change, ...rest })
  }

  /** The first message of a kind, or the first notice of one, that nobody took yet. */
  next(type: string, withinMs?: number): Promise<any> {
    const is = (m: any): boolean => m.type === type || m.notice?.type === type
    return until(
      type,
      () => {
        const at = this.heard.findIndex(is)
        return at < 0 ? null : this.heard.splice(at, 1)[0]
      },
      withinMs,
    )
  }

  /** The newest status for which this holds. */
  status(holds: (status: any) => boolean, withinMs?: number): Promise<any> {
    return until(
      `a status for which ${holds.toString()}`,
      () => {
        const last = this.heard.filter((m) => m.type === 'status').at(-1)?.status
        return last && holds(last) ? last : null
      },
      withinMs,
    )
  }

  hangUp(): void {
    this.socket.destroy()
  }
}

const rooms: Room[] = []

export function room(options?: ConstructorParameters<typeof Room>[0]): Room {
  const made = new Room(options)
  rooms.push(made)
  return made
}

/** Whatever a failed test left behind goes with its room. */
export async function clearRooms(): Promise<void> {
  for (const room of rooms.splice(0)) {
    for (const process of room.processes()) {
      const pid = Number(process.split(' ')[0])
      // an app the recorder brought back has gone with the recorder
      if (isRunning(pid)) killTree(pid)
    }
    await wait(100)
    room.remove()
  }
}

/** Ends the recording like a person, and waits until the recorder is gone. */
export async function finish(room: Room, pid: number): Promise<void> {
  const line = await RawLine.attached(room)
  line.say({ type: 'finish', id: 1 })
  await line.next('finished')
  await until('the end of the recorder', () => !isRunning(pid))
}
