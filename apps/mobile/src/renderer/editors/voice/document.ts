/**
 * One voice note in the editor's place: the start screen, the recording, or the note
 * with one history for everything a person does to it.
 */
import {
  absorbHeard,
  DocError,
  draftOf,
  NoteHistory,
  resultOf,
  withRedo,
  writeNoteToSend,
  type Heard,
  type NoteKey,
  type SendChoice,
  type Turn,
  type VoiceNote,
} from '@genoffice/voice-note'
import {
  voiceFileTrouble,
  VoiceRefusal,
  type HearingState,
  type ImportState,
} from '@genoffice/mobile-bridge/voice'
import type { MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { AiRun } from '../../../../../voice/src/renderer/ai/run'
import type { NoteBookForAi } from '../../../../../voice/src/renderer/note/note-book'
import type { EditorHost } from '../editorKind'
import { isFull, VOICE_NOTE_EXT, withoutExtension } from './host/files'
import type { HearingFailure } from './host/hearer'
import { SoundOpening } from './host/opening'
import type { RecorderEnd } from './host/recorder'
import { inTime, type OpenDoc, type VoiceService } from './host/service'
import type { NoteHearing } from '@genoffice/voice-note'
import { finishLetters } from './note/letters'
import type { MobileStringKey } from '../../i18n/strings'

export interface NoteView {
  readonly note: VoiceNote
  readonly title: string
  /** there is a file of the person's */
  readonly saved: boolean
  readonly dirty: boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly hearing: NoteHearing<HearingFailure>
  readonly heard: Heard | null
  readonly unsavedSound: 'recording' | 'append' | null
  readonly justRecorded: boolean
  /** Why that recording is over, when nobody finished it. */
  readonly endedBy: RecorderEnd | null
  /** The note was just made of an audio file. */
  readonly justOpened: boolean
  readonly readOnly: boolean
  readonly damaged: boolean
  readonly leftOut: boolean
  /** The head of a sound file was written anew; a moment of it may be missing. */
  readonly mended: boolean
  /** Its file could not be written to its end. All of it is in the app, and needs another place. */
  readonly behind: boolean
  /** the answer of the AI whose changes are marked */
  readonly marked: AiRun | null
}

export type VoiceScreen =
  | { readonly screen: 'opening' }
  | { readonly screen: 'start'; readonly nothingRecorded: boolean }
  | { readonly screen: 'recording' }
  | { readonly screen: 'note'; readonly view: NoteView }
  | { readonly screen: 'failed'; readonly why: MobileStringKey }

const DRAFT_EVERY_MS = 2_000

const two = (n: number): string => String(n).padStart(2, '0')

/** `Recording 2026-12-20 14.30`, in the time of this phone. */
export function recordingWhen(createdAt: string): string {
  const at = new Date(createdAt)
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
  return `${day} ${two(at.getHours())}.${two(at.getMinutes())}`
}

/** Why a recording did not begin, as the person is told. */
export function whyNotRecording(error: unknown): MobileStringKey {
  switch (error instanceof VoiceRefusal ? error.word : '') {
    case 'not-allowed':
      return 'voiceFailNotAllowed'
    case 'disk':
      return 'voiceFailDisk'
    case 'not-available':
      return 'voiceFailNoRecorder'
    default:
      return isFull(error) ? 'voiceFailDisk' : 'voiceFailStart'
  }
}

export class VoiceDocument implements NoteBookForAi {
  screen: VoiceScreen = { screen: 'opening' }
  private readonly listeners = new Set<() => void>()
  private readonly shareAsked = new Set<() => void>()
  private readonly stops: (() => void)[] = []
  private open: OpenDoc | null = null
  private history: NoteHistory | null = null
  /** Every result whose text was shown, by its `run`, oldest first. */
  private results = new Map<string, Heard>()
  /** The newest redo was taken. It may have been undone since. */
  private tookRedo = false
  private steps = 0
  /** The file holds another state than the history was told: the person went on during a save. */
  private apart = false
  private justRecorded: string | null = null
  private endedBy: RecorderEnd | null = null
  /** From the recording screen until the question after it is answered (`RecordingDesk.showScreen`). */
  private leaveDesk: (() => void) | null = null
  private opening: SoundOpening | null = null
  private justOpened = false
  /** it shows this recording while it runs */
  private session: string | null = null
  private draftTimer: ReturnType<typeof setTimeout> | null = null
  private marked: AiRun | null = null
  private mayDrop = false
  /** It was opened from the unsaved recordings: the app knows it by no file, but there is one. */
  private ownFile = false
  private gone = false
  private saving: Promise<boolean> | null = null

  constructor(
    readonly service: VoiceService,
    readonly host: EditorHost,
    private docSession: MobileDocSession,
    /** It was not opened as a document of the app: a new one, or one from the list on the home. */
    private readonly isUntitled = false,
  ) {
    const onHide = (): void => {
      // The phone may end the app at any time from here on.
      if (document.visibilityState !== 'hidden') return
      void this.writeDraft()
      // A word the keyboard still holds open comes right after it.
      finishLetters(() => void this.writeDraft())
    }
    document.addEventListener('visibilitychange', onHide)
    this.stops.push(
      () => document.removeEventListener('visibilitychange', onHide),
      service.subscribe(() => {
        if (this.view && this.view.behind !== this.isBehind) this.showNote()
      }),
      service.desk.onEnded((session, why) => {
        if (session === this.session) void this.recordingEnded(session, why)
      }),
    )
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  readonly getScreen = (): VoiceScreen => this.screen

  /**
   * The app's [Share] asks for the export sheet: a note holds other people's voices and
   * the person's memos, so nothing goes before the person has chosen what (spec 7).
   */
  readonly onShareAsked = (listener: () => void): (() => void) => {
    this.shareAsked.add(listener)
    return () => this.shareAsked.delete(listener)
  }
  askToShare(): void {
    for (const listener of [...this.shareAsked]) listener()
  }

  get language(): string {
    return this.open?.doc.saved.manifest.language ?? 'auto'
  }

  private show(screen: VoiceScreen): void {
    if (this.gone) return
    this.screen = screen
    for (const listener of [...this.listeners]) listener()
  }

  // ---- opening -------------------------------------------------------------------

  /**
   * `find` gives the key of the note, or null for a new one. One recording at a time: while one
   * runs, a new note shows that.
   */
  async begin(find: () => Promise<NoteKey | null>): Promise<void> {
    const { desk, readers } = this.service
    let key: NoteKey | null = null
    try {
      // What `find` copies would be cleaned up with what the last app left.
      await this.service.ready
      if (this.gone) return
      key = await find()
      if (key !== null) readers.add(key)
      await inTime(desk.look())
      if (!desk.view.known && key !== null && (await this.service.hasOpenEnd(key))) {
        await desk.answered
      }
      if (this.gone) return
      const live = desk.view.live?.session ?? null
      if (live !== null && (key === null || (await this.service.isRecorded(key)))) {
        return this.showRecording(live)
      }
      if (key === null) return this.show({ screen: 'start', nothingRecorded: false })
      // The home asks whether it goes on.
      if (await this.service.brokeOff(key)) {
        return this.show({ screen: 'failed', why: 'voiceBrokeOffTitle' })
      }
      await this.take(key)
      this.showNote()
      this.open?.doc.goOn()
    } catch (error) {
      this.show({ screen: 'failed', why: whyNotOpen(error) })
    } finally {
      // A note that is shown reads on by itself, and a recording that runs opens it when it ends.
      if (key !== null && this.gone) void this.service.leaveCopy(key)
      else if (key !== null) readers.delete(key)
    }
  }

  private showRecording(session: string): void {
    this.session = session
    // What was changed is kept beside the recording, so leaving this screen asks nothing.
    this.host.markDirty(false)
    if (!this.gone) this.leaveDesk ??= this.service.desk.showScreen()
    this.show({ screen: 'recording' })
  }

  private async take(key: NoteKey): Promise<void> {
    const open = await this.service.open(key)
    if (this.gone) return this.service.leave(open, true)
    this.open = open
    const { doc } = open
    this.ownFile = 'session' in key || this.isUntitled
    this.read()
    doc.on('hearing', () => this.showNote())
    doc.on('record', (file, record) => {
      if (file === 'redo.json') {
        // It was begun anew, perhaps after it had failed: nothing of the old one counts.
        if (record.kind === 'start') this.tookRedo = false
        return this.takeRedo()
      }
      // One that the note goes on with, or the redo that was taken, whichever text is shown.
      const { heard } = doc
      if (!heard) return
      this.results.set(heard.run, heard)
      if (this.history) absorbHeard(this.history, heard)
      this.showNote()
    })
    doc.on('reloaded', () => {
      this.read()
      this.showNote()
    })
  }

  /** The note as `doc` has it now. The history begins anew: old steps would bring back other sound. */
  private read(): void {
    const { doc } = this.open!
    this.history = new NoteHistory(doc.now, doc.edited === null)
    const { heardNow } = doc
    this.results = new Map(heardNow && [[heardNow.run, heardNow]])
    this.tookRedo = this.apart = false
    this.marked = null
    this.takeRedo()
    this.tellDirty()
  }

  /** What was heard for the text that is shown: an undo goes back to the one before. */
  private get heard(): Heard | null {
    return this.history && resultOf(this.history.note, this.results.values())
  }

  private get view(): NoteView | null {
    return this.screen.screen === 'note' ? this.screen.view : null
  }

  private get isBehind(): boolean {
    const path = this.open?.doc.path
    return path != null && this.service.files.behind.has(path)
  }

  private get dirty(): boolean {
    return this.apart || (this.history?.dirty ?? false)
  }

  /** The app asks before it closes a document that is dirty. Without a file nothing is lost by it. */
  private tellDirty(): void {
    this.host.markDirty(this.dirty && this.open?.doc.path != null)
  }

  private showNote(): void {
    const { open, history } = this
    if (!open || !history) return
    const { doc } = open
    const { note, canUndo, canRedo } = history
    const name = note.manifest.audio[0]?.originalName?.replace(/\.[^.]*$/, '')
    const title = doc.path
      ? withoutExtension(this.service.files.nameOf(doc.path))
      : name ||
        this.host.translate('voiceRecordingName', { when: recordingWhen(note.manifest.createdAt) })
    this.show({
      screen: 'note',
      view: {
        note,
        title,
        saved: doc.path !== null,
        dirty: this.dirty,
        canUndo,
        canRedo,
        hearing: doc.hearing.state,
        heard: this.heard,
        unsavedSound: doc.unsavedSound,
        justRecorded: this.justRecorded !== null,
        endedBy: this.endedBy,
        justOpened: this.justOpened,
        readOnly: doc.readOnly,
        damaged: Object.values(doc.issues ?? {}).some((issue) => issue !== null),
        leftOut: doc.leftOut,
        mended: doc.mendedSound,
        behind: this.isBehind,
        marked: this.marked,
      },
    })
  }

  // ---- recording -------------------------------------------------------------------

  /** Null when it began, or why it did not. */
  async record(microphone: string | null, language: string): Promise<MobileStringKey | null> {
    const note = this.service.newRecording(language)
    return this.beginRecording(() => this.service.desk.begin(note, microphone))
  }

  /** [Continue recording]: what was recorded is added to the end of this note. */
  async recordMore(microphone: string | null): Promise<MobileStringKey | null> {
    const doc = this.open?.doc
    if (!doc) return 'voiceFailStart'
    await this.writeDraft()
    return this.beginRecording(() =>
      doc.recordMore((onto) => {
        const { createdAt } = this.service.newRecording(onto.language)
        const note = { ...onto, kind: 'append' as const, createdAt, savedPath: null }
        return this.service.desk.begin(note, microphone)
      }),
    )
  }

  private async beginRecording(begin: () => Promise<string>): Promise<MobileStringKey | null> {
    try {
      this.showRecording(await begin())
      return null
    } catch (error) {
      return whyNotRecording(error)
    }
  }

  /**
   * [Open an audio file]. Null when the note is there, or when the person chose no file;
   * otherwise why it was not opened.
   */
  async openSound(
    language: string,
    told: (state: ImportState) => void,
  ): Promise<MobileStringKey | null> {
    const { bridge, folders } = this.service
    const opening = new SoundOpening(bridge, folders)
    this.opening = opening
    try {
      const opened = await opening.run(this.service.newRecording(language), told)
      // Who left meanwhile finds it among the recordings that are not saved.
      this.service.changed()
      if (!opened || this.gone) return null
      await this.take({ session: opened.session })
      this.justOpened = true
      this.showNote()
      if (opened.damaged) this.host.showToast(this.host.translate('voiceSoundDamaged'))
      this.open?.doc.goOn()
      return null
    } catch (error) {
      return whyNotOpened(error)
    } finally {
      this.opening = null
    }
  }
  stopOpening(): void {
    this.opening?.stop()
  }

  private async recordingEnded(session: string, why: RecorderEnd | null): Promise<void> {
    this.session = null
    this.endedBy = why
    this.show({ screen: 'opening' })
    try {
      if (this.open) await this.open.doc.reload()
      else await this.take({ session })
      const doc = this.open?.doc
      if (!doc) return
      if (await this.service.isEmpty(session)) {
        if (await doc.discardRecording(session)) return this.showNote()
        this.open = this.history = null
        return this.show({ screen: 'start', nothingRecorded: true })
      }
      this.justRecorded = session
      doc.waitForDecision(true)
      this.read()
      this.showNote()
    } catch (error) {
      // It stays in its folder and in the list of unsaved recordings.
      this.show({ screen: 'failed', why: whyNotOpen(error) })
    } finally {
      // No question comes, so a toast says why it ended.
      if (this.justRecorded === null) this.offDesk()
    }
  }

  private offDesk(): void {
    const leave = this.leaveDesk
    this.leaveDesk = null
    leave?.()
  }

  /** The question after a recording is answered. It said why the recording ended. */
  private answered(): void {
    this.justRecorded = null
    if (this.endedBy) this.service.desk.endShown()
    this.endedBy = null
    this.offDesk()
  }

  /** [Later], or the question was closed. */
  async keepForLater(): Promise<void> {
    this.answered()
    this.showNote()
    this.service.changed()
    await this.open?.doc.decided()
  }

  /** [Discard], after the person was asked twice. Only the recording that just ended goes. */
  async discard(): Promise<boolean> {
    const { justRecorded, open } = this
    if (justRecorded === null || !open) return false
    try {
      const isLeft = await open.doc.discardRecording(justRecorded)
      this.answered()
      if (isLeft) this.showNote()
      else {
        this.open = this.history = null
        this.show({ screen: 'start', nothingRecorded: false })
      }
      this.service.changed()
      return true
    } catch {
      return false
    }
  }

  // ---- what the person changes -----------------------------------------------------

  /** Edits that follow one another with the same `group` are undone together. */
  edit(next: VoiceNote, group?: string): void {
    if (!this.open?.doc.readOnly && this.history?.edit(next, group)) this.stepped()
  }
  /** One of the changes of an AI's answer, which are one step whatever comes between them. */
  editForAi(next: VoiceNote, answer: string): void {
    if (!this.open?.doc.readOnly && this.history?.edit(next, answer, true)) this.stepped()
  }
  /** False, with nothing changed, when somebody edited the note since. */
  undoAi(answer: string): boolean {
    if (!this.history?.undoesAllOf(answer)) return false
    this.undo()
    return true
  }
  mark(run: AiRun | null): void {
    this.marked = run
    this.showNote()
  }
  /** Only while a note is shown. */
  get note(): VoiceNote {
    return this.history!.note
  }
  turn(id: string): Turn | undefined {
    return this.history?.note.transcript.turns.find((turn) => turn.id === id)
  }
  undo(): void {
    if (this.history?.undo()) this.wentBack()
  }
  redoStep(): void {
    if (this.history?.redo()) this.wentBack()
  }

  /** Another text may be shown than before, for which more was heard meanwhile. */
  private wentBack(): void {
    if (this.history && this.heard) absorbHeard(this.history, this.heard)
    this.stepped()
  }

  private stepped(): void {
    this.steps++
    this.tellDirty()
    if (this.dirty) {
      // At once, not with the draft: [Don't save] may come before that.
      if (this.open) this.open.doc.dirty = true
      this.draftLater()
      if (document.visibilityState === 'hidden') void this.writeDraft()
    } else {
      this.dropTimer()
      void this.open?.doc.dropDraft().catch(() => {})
    }
    this.showNote()
  }

  private draftLater(): void {
    this.draftTimer ??= setTimeout(() => void this.writeDraft(), DRAFT_EVERY_MS)
  }
  private dropTimer(): void {
    if (this.draftTimer) clearTimeout(this.draftTimer)
    this.draftTimer = null
  }

  /** Keeps what has not been kept yet, for after a crash. */
  async writeDraft(): Promise<void> {
    const { open, history } = this
    if (!this.draftTimer || !open || !history) return
    this.dropTimer()
    try {
      await open.doc.keepDraft(draftOf(history.note), this.tookRedo)
    } catch {
      // The disk does not take it now; it is tried again as long as it is needed.
      if (this.dirty && !this.gone) {
        this.draftLater()
      }
    }
  }

  /**
   * The whole sound was heard again: that replaces the text, as one edit. `doc` has all of it,
   * whatever the engine rested for in between.
   */
  private takeRedo(): void {
    const { history } = this
    const { redo, readOnly } = this.open!.doc
    if (!redo || !history || readOnly) return
    const next = withRedo(history.note, redo)
    if (next === history.note) return
    this.tookRedo = true
    this.results.set(redo.run, { ...redo, isRedo: true })
    history.edit(next)
    this.stepped()
    // At once: only from this draft `doc` knows that the person has seen it.
    void this.writeDraft()
  }

  // ---- writing down ------------------------------------------------------------------

  /** `fetch`: the person's leave to fetch what is missing first. */
  async goOnHearing(fetch: { wifiOnly: boolean } | null = null): Promise<void> {
    const { open } = this
    if (!open) return
    open.hearer.fetch = fetch
    await open.doc.goOnHearing()
  }
  async stopHearing(): Promise<void> {
    await this.open?.doc.stopHearing()
  }
  /** All of it anew, in this language. What comes of it is one step. */
  async hearAgain(language: string): Promise<void> {
    await this.open?.doc.hearAgain(language)
  }
  get engine(): HearingState {
    return this.service.board.state
  }

  // ---- the sound -----------------------------------------------------------------------

  /** The names of the sounds that can be read. */
  get readableSounds(): Set<string> {
    const found = this.open?.doc.sounds().filter(({ place }) => place !== null) ?? []
    return new Set(found.map(({ segment }) => segment.file))
  }
  /** A piece of one of them as a WAV file, in the time of that sound. */
  async soundPiece(file: string, fromMs: number, toMs: number): Promise<Blob> {
    // Asked for now: after a save it lies somewhere else.
    const place = this.open?.doc.sounds().find(({ segment }) => segment.file === file)?.place
    if (!place) throw new DocError('file-gone')
    const { files, bridge } = this.service
    const { path, at, length } = place
    const wav = await bridge.sound({ file: files.fileOf(path), at, length, fromMs, toMs })
    return new Blob([wav], { type: 'audio/wav' })
  }
  /** False: the sound is still there. */
  async deleteSound(): Promise<boolean> {
    try {
      await this.open!.doc.deleteSound()
      return true
    } catch {
      return false
    }
  }

  // ---- the file ------------------------------------------------------------------------

  /** Asks for a place when there is none, and never writes over somebody else's version. */
  save(asNew: boolean): Promise<boolean> {
    this.saving ??= this.saveNow(asNew).finally(() => (this.saving = null))
    return this.saving
  }

  private async saveNow(asNew: boolean): Promise<boolean> {
    const { open, history, steps, host } = this
    if (!open || !history || open.doc.readOnly) return false
    const { doc } = open
    const { files, bridge } = this.service
    this.dropTimer()
    try {
      // A document that cannot be looked at now is never written over: the note goes elsewhere.
      const conflict = await doc.conflict().catch(() => 'unknown' as const)
      const mayWrite = this.ownFile || this.docSession.writable
      const before = doc.path
      const own = !asNew && !conflict && mayWrite && !this.isBehind ? before : null
      if (conflict === 'changed-elsewhere' && !this.isBehind)
        host.showToast(host.translate('voiceChangedElsewhere'))
      if (conflict === 'unknown' && !asNew && !this.isBehind)
        host.showToast(host.translate('voiceCannotLook'))
      const name = this.view?.title ?? ''
      let soundMissing = false
      const write = async (path: string): Promise<void> => {
        ;({ soundMissing } = await doc.save(draftOf(history.note), path, this.tookRedo))
      }
      if (own !== null) await write(own)
      const picked = own === null ? await files.savePicked(`${name}${VOICE_NOTE_EXT}`, write) : null
      if (own === null && picked === null) {
        if (this.dirty) this.draftLater()
        return false
      }
      if (picked !== null) {
        this.docSession = await bridge.savedAs(this.docSession.sessionId, picked)
        this.ownFile = false
        if (before !== null && before !== picked) await files.letGo(before).catch(() => {})
        host.updateSession({ session: this.docSession, dirty: false, isUntitled: false })
        await files.refreshNames().catch(() => {})
      }
      if (soundMissing) host.showToast(host.translate('voiceSoundMissing'))
    } catch (error) {
      // Otherwise the band says what to do.
      if (!this.isBehind) {
        const full = isFull(error)
        host.showToast({
          message: host.translate(full ? 'voiceSaveNoSpace' : 'voiceSaveFailed'),
          tone: 'error',
        })
      }
      if (this.dirty) this.draftLater()
      return false
    }
    doc.dirty = false
    this.tookRedo = false
    this.apart = this.steps !== steps
    if (!this.apart) history.markSaved()
    else this.draftLater()
    if (this.justRecorded !== null) {
      this.answered()
      void doc.decided()
    }
    this.tellDirty()
    this.showNote()
    this.service.changed()
    return true
  }

  /** Hands a copy to another app. False: it was not made, and the person was told. */
  async share(choice: SendChoice): Promise<boolean> {
    const { open, history, host } = this
    if (!open || !history) return false
    const name = `${this.view?.title ?? ''}${VOICE_NOTE_EXT}`
    try {
      await open.doc.copyToSend(draftOf(history.note), ({ note, base, sounds }) =>
        this.service.files.share(name, (sink) =>
          writeNoteToSend({ note, choice, base, sounds, sink }),
        ),
      )
      return true
    } catch (error) {
      host.showToast({
        message: host.translate(isFull(error) ? 'voiceSaveNoSpace' : 'voiceShareFailed'),
        tone: 'error',
      })
      return false
    }
  }

  /** The person said that the changes may go. */
  dropChanges(): void {
    this.mayDrop = true
  }

  dispose(): void {
    const { open, history } = this
    const unkept = this.draftTimer !== null && !this.mayDrop
    this.dropTimer()
    this.gone = true
    this.offDesk()
    this.stopOpening()
    this.stops.forEach((stop) => stop())
    if (!open) return
    // It is kept first: closing takes its turn after that.
    if (unkept && history) void open.doc.keepDraft(draftOf(history.note), this.tookRedo)
    this.service.leave(open, !this.mayDrop && this.dirty)
  }
}

const NOT_OPENED: Record<string, MobileStringKey> = {
  amr: 'voiceOpenAmr',
  drm: 'voiceOpenDrm',
  'not-a-sound': 'voiceOpenUnsupported',
  damaged: 'voiceOpenDamaged',
  empty: 'voiceOpenEmpty',
  'too-long': 'voiceOpenTooLong',
  disk: 'voiceOpenDisk',
  gone: 'voiceOpenGone',
  'no-decoder': 'voiceOpenNoDecoder',
  recording: 'voiceOpenWhileRecording',
  'not-available': 'voiceOpenNotHere',
}

const whyNotOpened = (error: unknown): MobileStringKey =>
  (error instanceof VoiceRefusal && NOT_OPENED[error.word]) ||
  (isFull(error) ? 'voiceOpenDisk' : 'voiceOpenFailed')

function whyNotOpen(error: unknown): MobileStringKey {
  const code = (error as { code?: unknown } | null)?.code
  if (code === 'not-a-note') return 'voiceFailNotANote'
  if (code === 'too-large') return 'voiceFailTooLarge'
  const isGone = error instanceof DocError && error.code === 'file-gone'
  if (isGone || voiceFileTrouble(error) === 'gone') return 'voiceFailGone'
  return 'voiceFailUnreadable'
}
