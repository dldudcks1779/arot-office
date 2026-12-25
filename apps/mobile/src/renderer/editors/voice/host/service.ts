/** Everything of voice notes that the app has once: the recorder, the engine, the files. */
import {
  NoteDoc,
  newNoteId,
  UnsavedRecordings,
  type Deleted,
  type FolderNote,
  type NoteKey,
  type SoundTool,
  type UnsavedRecording,
} from '@genoffice/voice-note'
import { voiceBridge, type VoiceBridge } from '@genoffice/mobile-bridge/voice'
import type { MobileTransport } from '@genoffice/mobile-bridge/transport'
import { PhoneFiles } from './files'
import { PhoneFolders, phoneSoundTool } from './folders'
import { HearingBoard, PhoneHearer, type HearingFailure } from './hearer'
import { RecordingDesk } from './recorder'

export interface OpenDoc {
  readonly doc: NoteDoc<HearingFailure>
  readonly hearer: PhoneHearer
}

/** An Opus file that was begun and got no sound. */
const EMPTY_SOUND_BYTES = 4_096

/** Longer than the phone takes to answer, also when it has to start the engine's process for it. */
const ANSWER_MS = 5_000

/** Ends with `work`, or without it when it takes longer than that. Then it is false. */
export const inTime = (work: Promise<unknown>): Promise<boolean> =>
  new Promise((done) => {
    const timer = setTimeout(() => done(false), ANSWER_MS)
    const end = () => {
      clearTimeout(timer)
      done(true)
    }
    work.then(end, end)
  })

export class VoiceService {
  readonly bridge: VoiceBridge
  readonly folders: PhoneFolders
  readonly files: PhoneFiles
  readonly board: HearingBoard
  readonly desk: RecordingDesk
  /** What the next voice note that is opened shows, in place of the start screen. */
  next: NoteKey | null = null
  private readonly unsaved: UnsavedRecordings
  private readonly tool: SoundTool
  /** Notes that were left and are still being written. Whoever opens one waits for them. */
  private readonly closing = new Set<Promise<unknown>>()
  private readonly hearers = new Set<PhoneHearer>()
  /** Who reads from the copy of a note file: the notes that are open, and the keys being opened. */
  readonly readers = new Set<NoteKey | OpenDoc['doc']>()
  /** A recording may open the note file it was added to. Which one shows only when it is open. */
  private readonly loading = new Set<Promise<void>>()
  private readonly listeners = new Set<() => void>()
  /**
   * The clean-up at the start is over: a copy that is made from here on stays. It always comes, also
   * when the phone does not answer.
   */
  readonly ready: Promise<void>

  constructor(
    transport: MobileTransport,
    private readonly language: () => string,
  ) {
    this.bridge = voiceBridge(transport)
    this.folders = new PhoneFolders(this.bridge)
    this.files = new PhoneFiles(this.bridge, () => this.changed())
    this.board = new HearingBoard(this.bridge)
    this.desk = new RecordingDesk(this.bridge, this.folders, this.language)
    this.tool = phoneSoundTool(this.bridge)
    this.unsaved = new UnsavedRecordings({
      folders: this.folders,
      files: this.files,
      tool: this.tool,
      isLive: this.isLive,
      isSearching: () => !this.desk.view.known,
    })
    this.desk.onEnded(() => this.changed())
    this.board.subscribe(() => {
      for (const { session, why } of this.board.state.ended) {
        if (session === null) continue
        if (why === 'done' && this.folders.behind.has(session)) {
          this.whileClosing(this.takeIn(session), null)
        }
        if ((why === 'stopped' || why === 'died') && !this.isFollowed(session)) {
          this.whileClosing(this.keepStopped(session, why, [...this.closing]), null)
        }
      }
    })
    this.ready = this.start()
  }

  private async start(): Promise<void> {
    // These may never be answered. Without the answers the next start cleans up.
    const looks = Promise.all([this.desk.look(), this.board.look()])
    const isAnswered = await inTime(looks.then(() => this.files.refreshNames()))
    const { current, waiting } = this.board.state
    // On Android the engine may outlive the app, and read from a copy that nobody else knows.
    const isIdle = this.board.known && !current && waiting.length === 0
    // Once begun it is waited for to its end: it would delete what is copied meanwhile.
    if (isAnswered && isIdle) await this.bridge.tidy(this.files.files).catch(() => {})
    // The list has shown recordings that nobody could say anything about.
    if (!this.desk.view.known) void this.desk.answered.then(() => this.changed())
    // Nobody waits for it: a cloud may take its time. Whoever opens such a note does.
    void this.files.finish().catch(() => {})
  }

  /** An open note sees by itself how the engine ends with it. */
  private isFollowed(session: string): boolean {
    return [...this.hearers].some(({ folder, leaving }) => folder === session && !leaving)
  }

  private async keepStopped(
    session: string,
    why: 'stopped' | 'died',
    closing: readonly Promise<unknown>[],
  ): Promise<void> {
    await Promise.allSettled(closing)
    await this.folders.keepStopped(session, why)
  }

  stop(): void {
    this.desk.stop()
    this.board.stop()
  }

  /** The list of unsaved recordings may be another one. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  changed(): void {
    for (const listener of [...this.listeners]) listener()
  }

  /** One that broke off counts as well: measuring it would end it, and it may go on. */
  private readonly isLive = (session: string): boolean =>
    this.desk.isLive(session) || this.desk.view.recorder?.interrupted === session

  // ---- notes -----------------------------------------------------------------------

  async open(key: NoteKey): Promise<OpenDoc> {
    await this.ready
    await Promise.allSettled([...this.closing])
    const open = await this.load(key)
    // From here on its text is taken in here.
    const { behind } = this.folders
    const { path, sessions } = open.doc
    for (const [folder, file] of behind) {
      if (sessions.includes(folder) || (file !== null && file === path)) behind.delete(folder)
    }
    return open
  }

  /** One with nothing in it yet. */
  private closedNote(): OpenDoc {
    const hearer = new PhoneHearer(this.board, this.language, this.files.fileOf)
    const doc = new NoteDoc<HearingFailure>({
      folders: this.folders,
      files: this.files,
      tool: this.tool,
      hearer,
      isLive: this.isLive,
      soundForEngine: ({ place }) => Promise.resolve(place),
    })
    return { doc, hearer }
  }

  private async load(key: NoteKey): Promise<OpenDoc> {
    const note = this.closedNote()
    this.hearers.add(note.hearer)
    const loading = note.doc.load(key).then(() => void this.readers.add(note.doc))
    this.loading.add(loading)
    try {
      await loading
    } finally {
      this.loading.delete(loading)
    }
    return note
  }

  /** The copy goes with the last who reads from it: the next one gets the file as it is then. */
  async leaveCopy(reader: NoteKey | OpenDoc['doc']): Promise<void> {
    while (this.loading.size > 0) await Promise.allSettled([...this.loading])
    this.readers.delete(reader)
    const pathOf = (one: typeof reader) => ('path' in one ? one.path : null)
    const path = pathOf(reader)
    if (path !== null && ![...this.readers].some((one) => pathOf(one) === path)) {
      this.files.forget(path)
    }
  }

  /** The engine goes on with the note behind the app. */
  leave({ doc, hearer }: OpenDoc, keepDrafts: boolean): void {
    doc.removeAllListeners()
    hearer.leaving = true
    this.hearers.delete(hearer)
    if (hearer.folder !== null) this.folders.behind.set(hearer.folder, doc.path)
    this.whileClosing(doc.close({ keepDrafts }), doc)
  }

  private whileClosing(work: Promise<unknown>, doc: OpenDoc['doc'] | null): void {
    const left = work
      .catch(() => {})
      .then(() => {
        if (doc) void this.leaveCopy(doc)
        this.closing.delete(left)
        this.changed()
      })
    this.closing.add(left)
  }

  /** A note was written down to its end and is not open: its file gets the text all the same. */
  private async takeIn(session: string): Promise<void> {
    if (!this.folders.behind.delete(session)) return
    const { doc } = await this.load({ session })
    try {
      // What a person changed and did not save is theirs to decide about.
      if (doc.path !== null && doc.edited === null) await doc.close()
    } finally {
      void this.leaveCopy(doc)
    }
  }

  /** The recording that runs is this note, or is added to it. */
  async isRecorded(key: NoteKey): Promise<boolean> {
    await this.ready
    const session = this.desk.view.live?.session
    if (!session) return false
    if ('session' in key && key.session === session) return true
    const base = (await this.folders.readNote(session).catch(() => null))?.base
    if (!base) return false
    return 'path' in key
      ? 'path' in base && base.path === key.path
      : 'sessionId' in base && base.sessionId === key.session
  }

  /**
   * Part of the note is a recording without an end. Reading the note would end it, so the recorder
   * has to say first that it neither runs nor may go on.
   */
  async hasOpenEnd(key: NoteKey): Promise<boolean> {
    const own = 'session' in key ? await this.folders.readNote(key.session) : null
    const parts = await this.closedNote().doc.partsOf(key)
    // That has read the note file. Whoever loads the note later gets the file as it is then.
    const path = own?.base ? ('path' in own.base ? own.base.path : null) : own?.savedPath
    if (path) void this.leaveCopy({ path })
    // The note file may not have been readable just now, and be so when the note is loaded.
    const alike = own ? (await this.folders.list()).filter(({ note }) => note.id === own.id) : []
    for (const { name, note } of [...parts, ...alike]) {
      if (await this.isUnended(name, note)) return true
    }
    return false
  }

  /** It is this recording that broke off, and the person has not said yet what becomes of it. */
  async brokeOff(key: NoteKey): Promise<boolean> {
    const broken = this.desk.view.recorder?.interrupted
    if (!('session' in key) || key.session !== broken) return false
    const note = await this.folders.readNote(broken)
    return note !== null && this.isUnended(broken, note)
  }

  private async isUnended(name: string, { kind }: FolderNote): Promise<boolean> {
    if (kind !== 'recording' && kind !== 'append') return false
    return (await this.folders.finishedLength(name)) === null
  }

  newRecording(language: string): FolderNote {
    const createdAt = new Date().toISOString()
    return { id: newNoteId(), kind: 'recording', language, createdAt, savedPath: null }
  }

  /** A recording that was finished before any sound came in is none. */
  async isEmpty(session: string): Promise<boolean> {
    const { durationMs } = await this.tool.recover(session)
    // Sound that cannot be measured is kept all the same.
    return durationMs === 0 && (await this.folders.soundBytes(session)) <= EMPTY_SOUND_BYTES
  }

  // ---- unsaved recordings ------------------------------------------------------------

  async unsavedRecordings(): Promise<UnsavedRecording[]> {
    await this.ready
    await Promise.allSettled([...this.closing])
    return this.unsaved.list()
  }

  async deleteUnsaved(session: string, alsoChanges = false): Promise<Deleted> {
    // The engine lets go first, or the folder is refused.
    await this.folders.stopHearing(session).catch(() => {})
    const deleted = await this.unsaved.delete(session, alsoChanges)
    this.changed()
    return deleted
  }
}

let service: VoiceService | null = null
let uiLanguage = 'en'

export const setVoiceLanguage = (lang: string): void => void (uiLanguage = lang)

/** The one of the app; made when the first part of the app needs it. */
export function voiceService(transport: MobileTransport): VoiceService {
  service ??= new VoiceService(transport, () => uiLanguage)
  return service
}

/** For tests: the next one begins anew. */
export function resetVoiceService(): void {
  service?.stop()
  service = null
}
