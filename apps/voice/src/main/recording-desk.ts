/**
 * The one recording of the whole app, whichever tab shows it and whether one
 * does at all. The recorder goes on without it; this finds it again when the app
 * starts, passes on what it says, and keeps the marks and memos.
 */
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { setTimeout as pause } from 'node:timers/promises'
import { DocError, newId, placeItem, type FolderNote, type NoteItem } from '@genoffice/voice-note'
import {
  findRecording,
  RecorderError,
  RefusedError,
  resumeRecording,
  startRecording,
  type Finished,
  type Notice,
  type RecorderHost,
  type Recording,
} from '@genoffice/voice-recorder'
import type { LiveRecording, NewItem } from '../shared/ipc'
import type { VoiceTool } from './voice-tool'
import type { WorkFolders } from './work-folders'

export interface DeskHost {
  folders: WorkFolders
  tool: VoiceTool
  /**
   * What starts a recorder; asked for anew each time, as the program may have to
   * be made ready. `program` is empty when there is none.
   */
  recorder(): Promise<RecorderHost>
}

/** For what starts a recorder. One that is running already is found without its program. */
export function withProgram(host: RecorderHost): RecorderHost {
  if (!host.program) throw new DocError('not-possible')
  return host
}

/** The system may take this long to agree that the computer stays awake. */
const AWAKE_WITHIN_MS = 5_000

export interface Ended extends Finished {
  session: string
}

interface DeskEvents {
  /** A recording began, ended, paused, or got into or out of trouble. */
  changed: []
  /** ten times a second */
  status: []
  items: []
  notice: [Notice]
  /** Sound is recorded, and the system does not agree to stay awake for it. */
  'may-sleep': []
  /** One that this app did not start, or lost sight of: it has to be shown. */
  found: []
  ended: [Ended]
}

interface Live extends LiveRecording {
  recording: Recording
}

/** A recorder that hangs does not answer at all. It still has the sound. */
export class NoAnswer extends Error {
  constructor() {
    super('the recorder does not answer')
    this.name = 'NoAnswer'
  }
}
const FINISH_WAIT_MS = 20_000

const LOOK_AGAIN_MS = 5_000
/** Each letter of a memo is a change. A disk is not asked more often than this. */
const WRITE_EVERY_MS = 500
const WRITE_AGAIN_MS = 2_000

export class RecordingDesk extends EventEmitter<DeskEvents> {
  private current: Live | null = null
  private starting: Promise<string> | null = null
  /** The folder a recorder is being started in. */
  private beginning: string | null = null
  /** A recorder was left by the app before this one, and does not answer. */
  searching = false
  /** The marks and memos that are shown are not all on the disk. */
  private unwritten = false
  /** The disk was asked a moment ago. */
  private resting: ReturnType<typeof setTimeout> | null = null
  /** [Discard what followed]: marks and memos after this time go as well. */
  private cutAtMs: number | null = null
  private stateSaid = 'false'

  constructor(private readonly host: DeskHost) {
    super()
  }

  get live(): LiveRecording | null {
    return this.current
  }

  /** Whether sound is, or may be, recorded. Updates and the end of the app wait for it. */
  get busy(): boolean {
    return this.current !== null || this.starting !== null || this.searching
  }

  /** Nobody else may look into that folder: it would end the recording in it. */
  isLive(session: string): boolean {
    return this.current?.session === session || this.beginning === session
  }

  /**
   * Begins a recording in a folder of its own. When one is running already that
   * one is the answer, and nothing new begins.
   */
  async start(
    note: FolderNote,
    microphone: string | null,
  ): Promise<{ session: string; already: boolean }> {
    if (this.current) return { session: this.current.session, already: true }
    if (this.starting) return { session: await this.starting, already: true }
    this.starting = this.begin(note, microphone)
    try {
      return { session: await this.starting, already: false }
    } catch (error) {
      if (error instanceof RecorderError && error.code === 'busy') {
        await this.find()
        if (this.current) return { session: (this.current as Live).session, already: true }
      }
      throw error
    } finally {
      this.starting = null
    }
  }

  private async begin(note: FolderNote, microphone: string | null): Promise<string> {
    const { folders } = this.host
    const recorder = withProgram(await this.host.recorder())
    const session = randomUUID()
    this.beginning = session
    try {
      await folders.create(note, session)
      this.take(await startRecording(recorder, { session, microphone }))
    } catch (error) {
      // Nothing is recorded then, and nothing will be.
      await folders.removeText(session).catch(() => {})
      throw error
    } finally {
      this.beginning = null
    }
    await this.readFolder()
    return session
  }

  /** Attaches to the recording that runs, if one does. Call it when the app starts. */
  async find(): Promise<void> {
    if (this.current) {
      // There is only one at a time: the one that was looked for is no more.
      this.searching = false
      return this.sayChanged()
    }
    this.searching = true
    try {
      const found = await findRecording(await this.host.recorder())
      if (found) this.take(found)
      this.searching = false
      this.sayChanged()
      if (!found) return
      await this.readFolder()
      this.emit('found')
    } catch {
      // There is one, and it does not answer. It is recording, so it is not given up.
      this.sayChanged()
      setTimeout(() => void this.find(), LOOK_AGAIN_MS).unref()
    }
  }

  /** The listeners come first: what the recorder says meanwhile must not be lost. */
  private take(recording: Recording): void {
    const live: Live = {
      recording,
      session: recording.session,
      createdAt: new Date().toISOString(),
      status: recording.status,
      trouble: null,
      maySleep: false,
      appendFromMs: 0,
      items: [],
    }
    this.current = live
    const trouble = (what: LiveRecording['trouble']) => () => {
      live.trouble = what
      this.sayChanged()
    }
    let refusedAt: number | null = null
    recording.on('status', (status) => {
      live.status = status
      const refused = status.state === 'recording' && !status.power.awake
      refusedAt = refused ? (refusedAt ?? Date.now()) : null
      const maySleep = refusedAt !== null && Date.now() - refusedAt >= AWAKE_WITHIN_MS
      if (maySleep && !live.maySleep) this.emit('may-sleep')
      live.maySleep = maySleep
      this.emit('status')
      this.sayChanged()
    })
    recording.on('notice', (notice) => this.emit('notice', notice))
    recording.on('interrupted', trouble('restarting'))
    recording.on('resumed', trouble(null))
    recording.on('stalled', (silent) => trouble(silent ? 'silent' : null)())
    recording.on('lost', trouble('lost'))
    recording.on('finished', (finished) => this.end(live, finished))
    this.sayChanged()
  }

  private async readFolder(): Promise<void> {
    const live = this.current
    if (!live) return
    const note = await this.host.folders.readNote(live.session).catch(() => null)
    const items = await this.host.folders.readItems(live.session).catch(() => [])
    live.createdAt = note?.createdAt ?? live.createdAt
    live.appendFromMs = note?.base?.appendFromMs ?? 0
    const known = new Set(live.items.map(({ id }) => id))
    live.items = [...items.filter(({ id }) => !known.has(id)), ...live.items]
    this.emit('items')
    this.emit('status')
  }

  private sayChanged(): void {
    const live = this.current
    const now = live
      ? `${live.session} ${live.status.state} ${live.trouble}`
      : String(this.searching)
    if (now === this.stateSaid) return
    this.stateSaid = now
    this.emit('changed')
  }

  private end(live: Live, finished: Finished): void {
    if (this.current !== live) return
    const { cutAtMs } = this
    this.cutAtMs = null
    // Only a recorder that ended as asked cut its sound. One that died over it left all of it.
    const cut = cutAtMs !== null && finished.reason === 'person'
    if (cut) this.keepItems(live.items.filter(({ atMs }) => atMs <= cutAtMs))
    this.writeItems()
    this.unwritten = false
    this.current = null
    this.emit('ended', { session: live.session, ...finished })
    this.sayChanged()
  }

  // ---- what a person does ------------------------------------------------------

  pause(): Promise<void> {
    return this.mine().recording.pause()
  }

  resume(): Promise<void> {
    return this.mine().recording.resume()
  }

  pick(device: string): Promise<void> {
    return this.mine().recording.pick(device)
  }

  keepRecording(confirmFromMs: number): Promise<void> {
    return this.mine().recording.keepRecording(confirmFromMs)
  }

  async discardAndFinish(confirmFromMs: number): Promise<void> {
    const { recording } = this.mine()
    // Before it is asked: the end may arrive together with the answer.
    this.cutAtMs = confirmFromMs
    try {
      await recording.discardAndFinish(confirmFromMs)
    } catch (error) {
      this.cutAtMs = null
      throw error
    }
  }

  /**
   * Ends it and keeps everything. Resolves when the last of it is on the disk, also
   * when the recorder dies over it. One that was given up may still come back; then
   * it is asked again. Rejects with `NoAnswer` after a while: nobody is left
   * waiting for a recorder that hangs, and it can be asked once more.
   */
  async finish(waitMs = FINISH_WAIT_MS): Promise<Ended> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const over = new AbortController()
    const tooLong = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        over.abort()
        reject(new NoAnswer())
      }, waitMs)
    })
    try {
      return await Promise.race([this.askToFinish(over.signal), tooLong])
    } finally {
      clearTimeout(timer)
    }
  }

  private async askToFinish(over: AbortSignal): Promise<Ended> {
    const live = this.mine()
    const ended = new Promise<Ended>((resolve) => this.once('ended', resolve))
    const isLost = (): boolean => live.trouble === 'lost'
    const untilLost = (): Promise<void> =>
      isLost()
        ? Promise.resolve()
        : new Promise((resolve) => live.recording.once('lost', () => resolve()))
    while (this.current === live && !over.aborted) {
      if (isLost()) {
        try {
          await this.host.tool.recover(this.host.folders.dir(live.session))
        } catch (error) {
          if (isLost()) throw error
          continue
        }
        if (isLost()) this.end(live, { reason: 'recovered', complete: true })
        continue
      }
      const asked = live.recording.finish().then(
        () => true,
        (error) => error instanceof RefusedError && error.why === 'finished',
      )
      const taken = await Promise.race([asked, untilLost().then(() => false)])
      if (taken) await Promise.race([ended, untilLost()])
      // The recorder died and is being started again; then it is asked again.
      else await pause(200)
    }
    return ended
  }

  /** After `lost`: records on in the same folder. */
  async retry(): Promise<void> {
    const live = this.mine()
    if (live.trouble !== 'lost') return
    const { session, status, items, appendFromMs, createdAt } = live
    const order = { session, microphone: status.microphone?.id ?? null }
    const recording = await resumeRecording(withProgram(await this.host.recorder()), order)
    this.take(recording)
    Object.assign(this.mine(), { items, appendFromMs, createdAt })
    this.emit('status')
  }

  /**
   * The app is about to end on purpose. The recording goes on for ten minutes,
   * and the recorder does not start the app again.
   */
  async leave(): Promise<void> {
    this.writeItems()
    await this.current?.recording.leave()
  }

  /** The recorder brings the app back if the computer is still there a minute after it. */
  systemIsEnding(): Promise<void> {
    this.writeItems()
    return this.current?.recording.systemIsEnding() ?? Promise.resolve()
  }

  private mine(): Live {
    if (!this.current) throw new RecorderError('closed')
    return this.current
  }

  // ---- marks and memos ---------------------------------------------------------

  addItem({ kind, text, atMs, id = newId(), after }: NewItem): NoteItem {
    const { status, items } = this.mine()
    const at = Math.max(0, Math.min(status.durationMs, Math.round(atMs ?? status.durationMs)))
    const item: NoteItem = { id, kind, atMs: at, text }
    this.keepItems(placeItem(items, item, after))
    return item
  }

  editItem(id: string, text: string): void {
    this.keepItems(this.mine().items.map((item) => (item.id === id ? { ...item, text } : item)))
  }

  removeItem(id: string): void {
    this.keepItems(this.mine().items.filter((item) => item.id !== id))
  }

  private keepItems(items: readonly NoteItem[]): void {
    this.mine().items = items
    this.emit('items')
    this.unwritten = true
    if (!this.resting) this.writeItems()
  }

  /**
   * Now: they are few and small, and must outlive a crash. When the disk does not
   * take them they are shown all the same, and written as soon as it does.
   */
  private writeItems(): void {
    if (!this.unwritten || !this.current) return
    const { session, items } = this.current
    try {
      this.host.folders.writeItems(session, items)
      this.unwritten = false
    } catch {
      // Below.
    }
    if (this.resting) clearTimeout(this.resting)
    const next = () => {
      this.resting = null
      this.writeItems()
    }
    this.resting = setTimeout(next, this.unwritten ? WRITE_AGAIN_MS : WRITE_EVERY_MS)
    this.resting.unref()
  }
}
