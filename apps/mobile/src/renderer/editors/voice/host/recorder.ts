/**
 * The one recording of the whole app, whichever screen shows it and whether one does
 * at all. The recorder goes on without it; this asks it how it is, and keeps the marks
 * and memos.
 */
import { newId, placeItem, type FolderNote, type NoteItem } from '@genoffice/voice-note'
import {
  VoiceRefusal,
  type RecorderNews,
  type RecorderNotice,
  type RecorderRequest,
  type RecorderState,
  type VoiceBridge,
} from '@genoffice/mobile-bridge/voice'
import type { PhoneFolders } from './folders'

export interface LiveRecording {
  readonly session: string
  readonly status: NonNullable<RecorderState['status']> | null
  /** The length of the note this is added to. Other times here come after it. */
  readonly appendFromMs: number
  readonly items: readonly NoteItem[]
}

export interface DeskView {
  /** False until the recorder has answered once. */
  readonly known: boolean
  readonly recorder: RecorderState | null
  readonly live: LiveRecording | null
}

/** Why a recording is over. */
export type RecorderEnd = Extract<RecorderNews, { type: 'finished' }>

/** Often enough for the time and the wave while somebody looks. */
const SHOWN_MS = 200
const HIDDEN_MS = 2_000
/** Each letter of a memo is a change. The disk is not asked more often than this. */
const WRITE_EVERY_MS = 500
const WRITE_AGAIN_MS = 2_000

export class RecordingDesk {
  view: DeskView = { known: false, recorder: null, live: null }
  /** Ends when the recorder has answered once, however long that takes. */
  readonly answered: Promise<void>
  private hasAnswered = () => {}
  private readonly listeners = new Set<() => void>()
  private readonly endings = new Set<(session: string, why: RecorderEnd | null) => void>()
  private readonly unlisten: () => void
  private timer: ReturnType<typeof setTimeout> | null = null
  private asking: Promise<void> | null = null
  private again = false
  private watchers = 0
  /** The folder a recorder is being started in. */
  private beginning: string | null = null
  private items: readonly NoteItem[] = []
  private appendFromMs = 0
  /** Marks and memos that are shown and not on the disk. */
  private unwritten: { session: string; items: readonly NoteItem[] } | null = null
  private writing: Promise<void> = Promise.resolve()
  /** The disk was asked a moment ago. */
  private resting: ReturnType<typeof setTimeout> | null = null
  /** [Discard what followed]: marks and memos after this time go as well. */
  private cutAtMs: number | null = null
  /** What the recorder has told and nobody has shown yet, the latest of each kind. */
  private readonly untold = new Map<RecorderNews['type'], RecorderNews>()
  /** The recording ended by itself. The recorder may tell so a moment before it is gone. */
  private why: RecorderEnd | null = null
  private screens = 0

  constructor(
    private readonly bridge: VoiceBridge,
    private readonly folders: PhoneFolders,
    /** The app's language, which the recorder's notifications speak; not the note's. */
    private readonly appLanguage: () => string,
  ) {
    this.answered = new Promise((done) => (this.hasAnswered = done))
    this.unlisten = bridge.onRecorder(() => void this.look())
    document.addEventListener('visibilitychange', this.onVisibility)
  }

  stop(): void {
    this.unlisten()
    document.removeEventListener('visibilitychange', this.onVisibility)
    if (this.timer) clearTimeout(this.timer)
    void this.write()
  }

  /** An app that nobody looks at may be closed at any moment. */
  private readonly onVisibility = (): void => {
    if (document.hidden) void this.write()
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  readonly getView = (): DeskView => this.view

  /**
   * Told with the session when a recording has ended, also one that ended without this app, and why
   * when nobody finished it.
   */
  onEnded(listener: (session: string, why: RecorderEnd | null) => void): () => void {
    this.endings.add(listener)
    return () => this.endings.delete(listener)
  }

  /** A screen shows the time and the sound from now on, until the returned function is called. */
  watch(): () => void {
    this.watchers++
    void this.look()
    return () => void this.watchers--
  }

  isLive(session: string): boolean {
    return this.beginning === session || this.view.live?.session === session
  }

  // ---- what the recorder says ----------------------------------------------------

  /** One question at a time; what is asked meanwhile is asked once more. */
  look(): Promise<void> {
    this.again = true
    this.asking ??= (async () => {
      try {
        while (this.again) {
          this.again = false
          const state = await this.bridge.recorder().catch(() => null)
          if (state) await this.take(state)
        }
      } finally {
        this.asking = null
        this.lookLater()
      }
    })()
    return this.asking
  }

  private lookLater(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.view.known && !this.view.live && this.watchers === 0) return
    const ms = this.watchers > 0 ? SHOWN_MS : HIDDEN_MS
    this.timer = setTimeout(() => void this.look(), ms)
  }

  private async take(recorder: RecorderState): Promise<void> {
    const before = this.view.live?.session ?? null
    const session = recorder.available ? recorder.session : null
    if (session !== null && session !== before) {
      const note = await this.folders.readNote(session).catch(() => null)
      this.items = await this.folders.readItems(session).catch(() => [])
      this.appendFromMs = note?.base?.appendFromMs ?? 0
      this.why = null
    }
    const { items, appendFromMs } = this
    const live = session === null ? null : { session, status: recorder.status, appendFromMs, items }
    this.view = { known: true, recorder, live }
    this.hasAnswered()
    // Taken by asking, so this is the one place that sees them (`nextNotice`).
    for (const news of recorder.available ? recorder.news : []) {
      if (news.type === 'finished') {
        // What came before it was about the recording that is over.
        this.untold.clear()
        this.why = news.reason === 'person' ? null : news
        if (this.why === null) continue
      }
      this.untold.delete(news.type)
      this.untold.set(news.type, news)
    }
    // One that broke off tells no end.
    if (live === null) {
      for (const type of this.untold.keys()) if (type !== 'finished') this.untold.delete(type)
    }
    const left = before !== null && before !== session
    if (left) await this.keepAfterEnd(before)
    this.tell()
    // One that broke off may go on: the person is asked, and `finishBroken` ends it.
    if (left && recorder.interrupted !== before) this.tellEnded(before, this.why)
  }

  // ---- what the recorder has to tell --------------------------------------------------

  /**
   * The recording screen is there until the returned function is called, or the question that
   * follows it. The one shows what stands, and the other why the recording ended.
   */
  showScreen(): () => void {
    this.screens++
    this.tell()
    return () => {
      this.screens--
      this.tell()
    }
  }
  get hasScreen(): boolean {
    return this.screens > 0
  }

  /**
   * The oldest notice that nobody has shown and that still holds, or that a recording ended without
   * anybody asking for it. Whoever asks shows it. `onScreen`: the person looks at `showScreen`, so
   * an end waits for the question, which says it (`endShown`) or does not come.
   */
  nextNotice(onScreen: boolean): RecorderNews | null {
    for (const [type, notice] of this.untold) {
      if (type === 'finished' && onScreen) continue
      this.untold.delete(type)
      // A change of microphone and an end are told, and do not stand.
      if (type === 'switched' || type === 'finished') return notice
      if (this.standing.includes(type)) return notice
    }
    return null
  }

  /**
   * The recording screen is lit, and with it all that stands now: no toast says it again. Whether
   * somebody looks at it nobody knows, so the recorder still posts it when the app is left.
   */
  shownStanding(): void {
    for (const type of this.standing) this.untold.delete(type)
  }

  /** It is the first that `nextNotice` gives: what was told before it is dropped with it. */
  get hasEnd(): boolean {
    return this.untold.has('finished')
  }

  /** The question said why the recording ended. */
  endShown(): void {
    this.untold.delete('finished')
  }

  private get standing(): readonly RecorderNotice['type'][] {
    return this.view.live?.status?.notices.map(({ type }) => type) ?? []
  }

  private tellEnded(session: string, why: RecorderEnd | null): void {
    for (const listener of [...this.endings]) listener(session, why)
  }

  /** Ends a recording that broke off where it did. All of its sound stays. */
  async finishBroken(session: string): Promise<void> {
    await this.bridge.recover(session)
    await this.look()
    this.tellEnded(session, null)
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener()
  }

  private async keepAfterEnd(session: string): Promise<void> {
    const { cutAtMs } = this
    this.cutAtMs = null
    if (cutAtMs !== null) {
      this.keep(
        session,
        this.items.filter(({ atMs }) => atMs <= cutAtMs),
      )
    }
    await this.write()
    this.items = []
  }

  // ---- what a person does ----------------------------------------------------------

  /** Begins a recording in a folder of its own, or rejects with the recorder's word. */
  async begin(note: FolderNote, microphone: string | null): Promise<string> {
    await this.look()
    const { live } = this.view
    if (live) return live.session
    const session = newId()
    this.beginning = session
    try {
      await this.folders.create(note, session)
      await this.bridge.begin({ session, microphone, language: this.appLanguage() })
      await this.look()
    } catch (error) {
      // Nothing is recorded then, and nothing will be.
      await this.folders.removeText(session).catch(() => {})
      throw error
    } finally {
      this.beginning = null
    }
    return session
  }

  /**
   * Goes on with a recording that stopped without an end. False: it had one after all, which this
   * app did not hear of. Then it is finished here as well.
   */
  async resume(session: string): Promise<boolean> {
    try {
      await this.bridge.begin({ session, language: this.appLanguage(), resume: true })
    } catch (error) {
      if (!(error instanceof VoiceRefusal) || error.word !== 'closed') throw error
      await this.finishBroken(session)
      return false
    }
    await this.look()
    return true
  }

  async send(request: RecorderRequest): Promise<void> {
    if (request.type === 'discard-and-finish') this.cutAtMs = request.confirmFromMs
    try {
      await this.bridge.send(request)
    } catch (error) {
      this.cutAtMs = null
      // It ended a moment before it was asked.
      const isOver = error instanceof VoiceRefusal && error.word === 'not-recording'
      if (!isOver || request.type !== 'finish') throw error
    }
    await this.look()
  }

  // ---- marks and memos -------------------------------------------------------------

  /** Now, unless `atMs` says when. `after` as in `placeItem`. */
  addItem(
    kind: NoteItem['kind'],
    text: string,
    { atMs, id = newId(), after }: { atMs?: number; id?: string; after?: string | null } = {},
  ): void {
    const { live } = this.view
    if (!live) return
    const lengthMs = live.status?.durationMs ?? 0
    const at = Math.max(0, Math.min(lengthMs, Math.round(atMs ?? lengthMs)))
    this.keep(live.session, placeItem(this.items, { id, kind, atMs: at, text }, after))
  }
  editItem(id: string, text: string): void {
    const { live } = this.view
    const edited = this.items.map((item) => (item.id === id ? { ...item, text } : item))
    if (live) this.keep(live.session, edited)
  }
  removeItem(id: string): void {
    const { live } = this.view
    if (live)
      this.keep(
        live.session,
        this.items.filter((item) => item.id !== id),
      )
  }

  private keep(session: string, items: readonly NoteItem[]): void {
    this.items = items
    if (this.view.live) this.view = { ...this.view, live: { ...this.view.live, items } }
    this.tell()
    this.unwritten = { session, items }
    if (!this.resting) void this.write()
  }

  /**
   * What is newest, now: they are few and small, and must outlive a crash. When the disk does not
   * take them they are shown all the same, and tried again unless there is something newer by then.
   */
  private write(): Promise<void> {
    const due = this.unwritten
    this.unwritten = null
    if (due) {
      this.rest(WRITE_EVERY_MS)
      this.writing = this.writing
        .then(() => this.folders.writeItems(due.session, due.items))
        .catch(() => {
          this.unwritten ??= due
          this.rest(WRITE_AGAIN_MS)
        })
    }
    return this.writing
  }
  private rest(ms: number): void {
    if (this.resting) clearTimeout(this.resting)
    this.resting = setTimeout(() => {
      this.resting = null
      void this.write()
    }, ms)
  }
}
