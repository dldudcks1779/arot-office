import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { recorderEnv } from './app'
import { errorOfExit, RecorderError, type RecorderErrorCode } from './errors'
import { Line, readReach, RefusedError, type Reach, type Running } from './line'
import type { Command, Finished, Notice, RecorderMessage, RecordingStatus } from './protocol'

/** What has to be known to start a recorder. */
export interface RecorderHost {
  /**
   * The app's folder for voice notes. A recording lies in `sessions/<name>`, and
   * beside that the recorder keeps `recorder.json` and `recorder.lock`.
   */
  home: string
  /** from `findRecorderProgram` and `readyRecorderProgram` */
  program: string
  /** from `relaunchCommand` */
  relaunch: string[]
  /** from `mayUseMicrophone` */
  mayUseMicrophone(): Promise<boolean>
}

export interface RecordingOrder {
  /** the name of the folder: letters, digits and hyphens, a UUID for example */
  session: string
  /**
   * The id of the microphone the screen shows as the one to be used. A recording
   * that lost it goes back to it when it returns. Null is whatever the system
   * offers, and then there is none to go back to.
   */
  microphone: string | null
}

interface RecordingEvents {
  /** ten times a second */
  status: [RecordingStatus]
  notice: [Notice]
  /** the last one; the recorder has gone, or is about to */
  finished: [Finished]
  /** the recorder died, and is being started again */
  interrupted: []
  resumed: []
  /**
   * It could not be started again. What was recorded is in the folder. If one of
   * the recorders that were given up appears all the same, `resumed` follows.
   */
  lost: [RecorderErrorCode]
  /** the recorder has been silent for longer than it should, or speaks again */
  stalled: [boolean]
}

const START_WITHIN_MS = 30_000
/** How long after its death, and after each failure, a recorder is started again. */
const REVIVE_AFTER_MS = [0, 300, 1_000, 2_000, 3_000, 5_000, 5_000, 5_000, 5_000]
/** How long a recording that has ended may take to be gone. */
const GONE_WITHIN_MS = 3_000
/** How long a start waits to hear what came of it. */
const BEGUN_WITHIN_MS = 5_000
/** The longest an app that leaves is held up. */
const LEAVE_WITHIN_MS = 5_000
/** How often it is looked whether a recorder that was given up is there. */
const LOOK_FOR_LOST_MS = 2_000
const LOOK_EVERY_MS = 5_000
/** More than one look without a word: that one may be the computer waking up. */
const TOO_QUIET = 3

interface Resume {
  /** the clock of the recorder that died in the last thing it said */
  seenMs: number
  /** what the person asked of it last, if that is not done */
  then: Command | null
}

/** Starts the program and waits until it can be reached. */
async function launch(
  host: RecorderHost,
  order: RecordingOrder,
  resume: Resume | null,
): Promise<Reach> {
  const args = ['record', '--home', host.home, '--session', order.session]
  args.push('--app', String(process.pid), '--relaunch', JSON.stringify(host.relaunch))
  if (order.microphone !== null) args.push('--microphone', order.microphone)
  if (resume) {
    args.push('--resume', '--seen', String(resume.seenMs))
    if (resume.then) args.push('--then', JSON.stringify(resume.then))
  }
  const child = spawn(host.program, args, {
    // Together with the second start the program makes by itself, this is what
    // lets it outlive the app.
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    cwd: host.home,
    env: recorderEnv(process.env),
  })
  child.unref()
  const error = await new Promise<RecorderErrorCode | null>((resolve) => {
    const timer = setTimeout(() => resolve('unreachable'), START_WITHIN_MS)
    const end = (error: RecorderErrorCode | null): void => {
      clearTimeout(timer)
      resolve(error)
    }
    child.once('error', () => end('unreachable'))
    child.once('exit', (code) => end(code === 0 ? null : errorOfExit(code)))
  })
  if (error) throw new RecorderError(error)
  const reach = await readReach(host.home)
  if (reach?.session !== order.session) throw new RecorderError('unreachable')
  return reach
}

interface Joined {
  line: Line
  attached: Running
}

/** Attaches to a recording that has begun. One that has not is not touched. */
async function joinRunning(reach: Reach): Promise<Joined> {
  const { line, attached } = await Line.attach(reach)
  if (attached.begun) return { line, attached }
  line.close()
  throw new RecorderError('unreachable', true)
}

/**
 * The recorder that is alive in this folder, whoever started it, or else a new
 * one. One that is alive but does not answer is neither.
 */
async function reachOrLaunch(
  host: RecorderHost,
  order: RecordingOrder,
  resume: Resume,
): Promise<Joined> {
  const reach = await readReach(host.home)
  if (reach?.session === order.session) {
    try {
      return await joinRunning(reach)
    } catch (e) {
      if (!isGone(e, reach)) throw e
    }
  }
  return joinRunning(await launch(host, order, resume))
}

function isGone(error: unknown, reach: Reach): boolean {
  return (error instanceof RecorderError && error.nobody) || !isRunning(reach.pid)
}

/**
 * An app that ends says so here as well: a recorder that is still being started,
 * or does not listen, reads it. See `native/recorder/src/home.rs`.
 */
const leftFile = (host: RecorderHost): string => join(host.home, 'app-left.json')
const sayLeft = (host: RecorderHost): Promise<void> =>
  writeFile(leftFile(host), JSON.stringify({ pid: process.pid })).catch(() => {})
const sayHere = (host: RecorderHost): Promise<void> =>
  rm(leftFile(host), { force: true }).catch(() => {})

/** What is shown until a recorder that was told to begin says more. */
const NOT_YET: RecordingStatus = {
  state: 'waiting-microphone',
  saving: false,
  durationMs: 0,
  level: 0,
  noSound: false,
  microphone: null,
  openGap: null,
  confirmFromMs: null,
  notices: [],
  power: { awake: false, battery: false, screenKeptOn: false },
}

/**
 * Begins a recording in a folder that holds none yet. Rejects with a
 * `RecorderError`: `busy` when another one runs, `not-allowed` when the app may
 * not use the microphone, `io` when the folder cannot be written. After a
 * rejection nothing is recorded, then or later.
 */
export async function startRecording(
  host: RecorderHost,
  order: RecordingOrder,
): Promise<Recording> {
  if (!(await host.mayUseMicrophone())) throw new RecorderError('not-allowed')
  await sayHere(host)
  const { line, attached } = await Line.attach(await launchNew(host, order))
  if (attached.begun) {
    line.close()
    throw new RecorderError('internal')
  }
  // Up to here the recorder waits, and goes when the line is closed. From here on
  // nobody may say that nothing is recorded, unless the recorder does, or dies.
  const begun = line.begin()
  const first = await Promise.race([begun, pause(BEGUN_WITHIN_MS, null, { ref: false })])
  const running: Running = {
    ...attached,
    begun: true,
    at: first?.at ?? attached.at,
    status: first?.status ?? NOT_YET,
  }
  const recording = Recording.follow(host, { line, attached: running })
  // An answer that comes later still counts. When the recorder dies before it,
  // the recording goes on like any other whose recorder died.
  if (!first) begun.catch((e: RecorderError) => e.code !== 'unreachable' && recording.fail(e.code))
  return recording
}

async function launchNew(host: RecorderHost, order: RecordingOrder): Promise<Reach> {
  for (const until = Date.now() + GONE_WITHIN_MS; ;) {
    try {
      return await launch(host, order, null)
    } catch (e) {
      // One that has just finished still says goodbye. One that runs is named.
      const busy = e instanceof RecorderError && e.code === 'busy'
      const reach = busy ? await readReach(host.home) : null
      if (!busy || Date.now() > until || (reach && isRunning(reach.pid))) throw e
      await pause(150)
    }
  }
}

/**
 * The recording that is running, or null. Call it when the app starts: the
 * recorder may have outlived the last one, and may have started this one.
 * Rejects with `unreachable` when there is one that does not answer.
 */
export async function findRecording(host: RecorderHost): Promise<Recording | null> {
  await sayHere(host)
  const reach = await readReach(host.home)
  if (!reach) return null
  for (let tries = 1; ; tries++) {
    try {
      return Recording.follow(host, await joinRunning(reach))
    } catch (e) {
      if (isGone(e, reach)) return null
      if (tries === 3) throw e
    }
  }
}

/**
 * Goes on in the folder of a recorder that died. A running `Recording` does this
 * by itself; this is for a person who asks for it after `lost`. The one that was
 * lost says nothing more then.
 */
export async function resumeRecording(
  host: RecorderHost,
  order: RecordingOrder,
): Promise<Recording> {
  if (!(await host.mayUseMicrophone())) throw new RecorderError('not-allowed')
  await sayHere(host)
  // The person is here and asks for it: no question about a long time away.
  const resume = { seenMs: Date.now(), then: null }
  const recording = Recording.follow(host, await reachOrLaunch(host, order, resume))
  for (const old of lost) if (old.session === order.session) old.detach()
  return recording
}

/** Those that gave up starting a recorder, and look whether one is there yet. */
const lost = new Set<Recording>()

/** What of the person's wishes outlives a recorder that dies over them. */
function isWish(command: Command): boolean {
  return ['pause', 'resume', 'finish', 'discard-and-finish'].includes(command.type)
}

function ends(command: Command | null): boolean {
  return command?.type === 'finish' || command?.type === 'discard-and-finish'
}

/**
 * A recording that is running, seen from the app. It goes on without this
 * object, and when its recorder dies this object starts another one.
 *
 * Commands resolve when the recorder has taken them. If it dies over a pause or a
 * resume, they resolve too: the next recorder is told before it opens the
 * microphone. The two that end a recording resolve when it has ended.
 */
export class Recording extends EventEmitter<RecordingEvents> {
  readonly session: string
  /** the newest one */
  status: RecordingStatus
  /** set once it has ended */
  ended: Finished | null = null
  private readonly order: RecordingOrder
  private over = false
  /** what the person asked last, until a status shows that it has passed */
  private wish: Command | null = null
  /** the recorder's clock when it took that */
  private wishAt = Infinity
  /** the recorder's clock in the last thing it said */
  private seenMs: number
  /** those who wait for the end */
  private readonly waiting = new Set<(error: RecorderError | null) => void>()
  private reviving: Promise<void> | null = null
  private leaving = false
  /** looks since the last word of the recorder */
  private quiet = 0
  private readonly watch: NodeJS.Timeout

  private constructor(
    private readonly host: RecorderHost,
    private line: Line,
    attached: Running,
  ) {
    super()
    this.session = attached.session
    this.status = attached.status
    this.seenMs = attached.at
    this.order = { session: attached.session, microphone: attached.microphone }
    this.watch = setInterval(() => this.look(), LOOK_EVERY_MS)
    this.watch.unref()
  }

  static follow(host: RecorderHost, to: Joined): Recording {
    const recording = new Recording(host, to.line, to.attached)
    // After whoever waits for it had the time to listen.
    setImmediate(() => recording.hear(to.line))
    return recording
  }

  pause(): Promise<void> {
    return this.ask({ type: 'pause' })
  }

  /**
   * Goes on after a pause or the question after a long sleep, or tries the
   * microphone again at once.
   */
  resume(): Promise<void> {
    return this.ask({ type: 'resume' })
  }

  /**
   * Records with this one of the status' `others` in the place of one that gives
   * no sound. That one goes on until this one is heard: the status tells.
   */
  pick(device: string): Promise<void> {
    return this.ask({ type: 'pick', device })
  }

  /**
   * Ends it and keeps everything. Resolves when the last of it is on the disk,
   * also when the recorder dies over it, and when it had ended already. Rejects
   * when it is `lost` before that, and when somebody stops listening.
   */
  async finish(): Promise<void> {
    if (!this.ended) await this.askToEnd({ type: 'finish' })
  }

  /** The answers to `ask-after-break`, with the `confirmFromMs` that was shown. */
  keepRecording(confirmFromMs: number): Promise<void> {
    return this.ask({ type: 'keep-recording', confirmFromMs })
  }

  discardAndFinish(confirmFromMs: number): Promise<void> {
    return this.askToEnd({ type: 'discard-and-finish', confirmFromMs })
  }

  /**
   * The app is about to end on purpose. The recording goes on for ten minutes
   * and is then finished, and the app is not started again.
   */
  async leave(): Promise<void> {
    this.leaving = true
    await Promise.race([this.sayGoodbye(), pause(LEAVE_WITHIN_MS)])
    this.detach()
  }

  /**
   * The computer is about to shut down, or the person to log out. Should this app
   * be gone then, and the recorder still be there after a minute, somebody has
   * called it off, and the recorder starts the app again. When the app stays,
   * nothing has to be taken back. Never rejects, and need not be waited for.
   */
  async systemIsEnding(): Promise<void> {
    const said = this.line.ask({ type: 'system-is-ending' }).catch(() => {})
    await Promise.race([said, pause(LEAVE_WITHIN_MS, null, { ref: false })])
  }

  private async sayGoodbye(): Promise<void> {
    await sayLeft(this.host)
    // One that is being started would bring the app back.
    await this.reviving
    // A recorder that is gone starts nothing either.
    await this.line.ask({ type: 'leave' }).catch(() => {})
  }

  /** Stops listening. The recording goes on. */
  detach(): void {
    this.over = true
    lost.delete(this)
    clearInterval(this.watch)
    this.line.close()
    this.settle(new RecorderError('unreachable'))
  }

  /** The recorder could not begin, and says so after it was no longer waited for. */
  fail(code: RecorderErrorCode): void {
    if (this.over) return
    this.detach()
    this.emit('lost', code)
  }

  private settle(error: RecorderError | null): void {
    for (const done of this.waiting) done(error)
    this.waiting.clear()
  }

  private async ask(command: Command): Promise<void> {
    const { wish, wishAt } = this
    if (isWish(command)) [this.wish, this.wishAt] = [command, Infinity]
    try {
      const at = await this.line.ask(command)
      if (this.wish === command) this.wishAt = at
    } catch (e) {
      const refused = e instanceof RefusedError
      // An end stays asked for, should the recorder appear after all.
      const dropped = refused || (lost.has(this) && !ends(command))
      if (dropped && this.wish === command) [this.wish, this.wishAt] = [wish, wishAt]
      if (refused || this.over || lost.has(this) || !isWish(command)) throw e
    }
  }

  private async askToEnd(command: Command): Promise<void> {
    try {
      await this.ask(command)
    } catch (e) {
      // It is ending already, and then only the last of it has to be waited for.
      const ending = e instanceof RefusedError && e.why === 'finished'
      if (!ending || command.type !== 'finish') throw e
    }
    if (this.ended) return
    if (this.over || lost.has(this)) throw new RecorderError('unreachable')
    await new Promise<void>((resolve, reject) => {
      this.waiting.add((error) => (error ? reject(error) : resolve()))
    })
  }

  private hear(line: Line): void {
    if (this.over) return
    line.listen({
      message: (message) => this.take(message),
      closed: () => {
        this.reviving = this.revive().finally(() => (this.reviving = null))
      },
    })
  }

  private take(message: RecorderMessage): void {
    if (this.quiet >= TOO_QUIET) this.emit('stalled', false)
    this.quiet = 0
    if (message.type === 'status') {
      this.seenMs = message.at
      const picked = this.status.pick?.device.id
      this.status = message.status
      // It works, and is the one to go on with should this recorder die.
      if (picked && !message.status.pick && message.status.microphone?.id === picked) {
        this.order.microphone = picked
      }
      // What was said after it was taken, and no longer shows it.
      const kept = this.wish?.type === 'pause' && message.status.state === 'paused'
      if (message.at > this.wishAt && !kept && !ends(this.wish)) this.wish = null
      this.emit('status', message.status)
    } else if (message.type === 'notice') {
      this.emit('notice', message.notice)
    } else if (message.type === 'finished') {
      this.end({ reason: message.reason, complete: message.complete })
    }
  }

  private end(finished: Finished): void {
    if (this.over) return
    this.ended = finished
    this.settle(null)
    this.detach()
    this.status = { ...this.status, state: 'finished', saving: false }
    this.emit('finished', finished)
  }

  private look(): void {
    // Known to be gone is not the same as silent.
    if (this.reviving || lost.has(this)) return
    this.quiet++
    if (this.quiet === TOO_QUIET) this.emit('stalled', true)
  }

  /** The line closed, and nobody said why. */
  private async revive(): Promise<void> {
    let error: RecorderErrorCode = 'unreachable'
    for (const [tries, wait] of REVIVE_AFTER_MS.entries()) {
      await pause(wait)
      const finished = await this.readEnd()
      if (this.over) return
      if (finished) return this.end(finished)
      if (tries === 0 && !ends(this.wish)) this.emit('interrupted')
      // Nothing is started for an app that goes.
      if (this.leaving) return
      try {
        const resume = { seenMs: this.seenMs, then: this.wish }
        return await this.goOn(await reachOrLaunch(this.host, this.order, resume))
      } catch (e) {
        error = e instanceof RecorderError ? e.code : 'internal'
      }
    }
    if (this.over) return
    lost.add(this)
    this.settle(new RecorderError(error))
    this.emit('lost', error)
    void this.lookForLost()
  }

  /** With another recorder, or the same one on another line. */
  private async goOn({ line, attached }: Joined): Promise<void> {
    if (this.over) {
      if (this.leaving) await line.ask({ type: 'leave' }).catch(() => {})
      return line.close()
    }
    this.line = line
    this.status = attached.status
    this.seenMs = attached.at
    await this.askAgain(line)
    if (!ends(this.wish)) this.emit('resumed')
    this.hear(line)
  }

  /**
   * Starts nothing more. But one of those that were started may have taken very
   * long, and nobody may record without the app knowing.
   */
  private async lookForLost(): Promise<void> {
    while (lost.has(this)) {
      await pause(LOOK_FOR_LOST_MS, null, { ref: false })
      if (!lost.has(this)) return
      const finished = await this.readEnd()
      if (finished) return this.end(finished)
      const reach = await readReach(this.host.home)
      if (reach?.session !== this.session) continue
      const joined = await joinRunning(reach).catch(() => null)
      if (!joined) continue
      if (lost.delete(this)) return this.goOn(joined)
      joined.line.close()
    }
  }

  /**
   * One that another part of the app started has not heard of it, and neither
   * has one that was started before the person asked.
   */
  private async askAgain(line: Line): Promise<void> {
    const { wish } = this
    const { state } = this.status
    if (!wish || state === 'finished') return
    if (wish.type === 'pause' && state === 'paused') return
    if (wish.type === 'resume' && state !== 'paused' && state !== 'asking') return
    try {
      await line.ask(wish)
    } catch (e) {
      // The question it answered is gone, the end it asked for is not.
      if (e instanceof RefusedError && ends(wish)) {
        await line.ask({ type: 'finish' }).catch(() => {})
      }
    }
  }

  /** It may have finished just as the line closed. */
  private async readEnd(): Promise<Finished | null> {
    try {
      const path = join(this.host.home, 'sessions', this.session, 'session.json')
      const session = JSON.parse(await readFile(path, 'utf8')) as {
        state?: string
        finishReason?: Finished['reason']
        cutAtSample?: number
      }
      // A part that was to be discarded is still there.
      if (session.state !== 'finished' || session.cutAtSample !== undefined) return null
      return { reason: session.finishReason ?? 'recovered', complete: true }
    } catch {
      return null
    }
  }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
