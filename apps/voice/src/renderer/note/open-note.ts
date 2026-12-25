/**
 * The note of this tab as the person works on it: one history, what the engine
 * adds, and the two ways changes are kept, the file and the copy for after a crash.
 */
import {
  absorbHeard,
  addRecord,
  NoteHistory,
  resultOf,
  withRedo,
  type Heard,
  type HeardRecord,
  type Turn,
  type VoiceNote,
} from '@genoffice/voice-note'
import type {
  EditedNote,
  HearingState,
  NoteScreen,
  PlayableSound,
  SaveMode,
  SaveResult,
  VoiceApi,
} from '../../shared/ipc'

const DRAFT_EVERY_MS = 2_000

export interface NoteView {
  note: VoiceNote
  title: string
  filePath: string | null
  dirty: boolean
  canUndo: boolean
  canRedo: boolean
  saving: boolean
  hearing: HearingState
  heard: Heard | null
  sounds: readonly PlayableSound[]
  readOnly: boolean
  damaged: boolean
  leftOut: boolean
  mendedSound: boolean
  soundMissing: boolean
  unsavedSound: NoteScreen['unsavedSound']
  justRecorded: boolean
  /** why the last save did not work, as a sentence */
  saveError: string | null
}

const nameOf = (path: string): string =>
  path
    .split(/[\\/]/)
    .at(-1)!
    .replace(/\.voicenote$/i, '')

export class OpenNote {
  private readonly history: NoteHistory
  private redo: Heard | null
  /** The page has taken the newest redo. It may have been undone since. */
  private tookRedo = false
  /** Every result whose text this page has shown, by its `run`, oldest first. */
  private readonly results = new Map<string, Heard>()
  /** Counts what the person did, to know whether more came while it was being saved. */
  private steps = 0
  /**
   * The file holds another state than the history was told, because the person went
   * on during a save. Everything counts as changed until the next one.
   */
  private apart = false
  private view: NoteView
  private readonly listeners = new Set<() => void>()
  private draftTimer: ReturnType<typeof setTimeout> | null = null
  private saveRuns: Promise<SaveResult> | null = null

  constructor(
    private readonly api: VoiceApi,
    screen: NoteScreen,
  ) {
    this.history = new NoteHistory(screen.note, !screen.restored)
    this.redo = screen.redo
    if (screen.heard) this.results.set(screen.heard.run, screen.heard)
    this.view = {
      note: screen.note,
      title: screen.title,
      filePath: screen.filePath,
      dirty: screen.restored,
      canUndo: false,
      canRedo: false,
      saving: false,
      hearing: screen.hearing,
      heard: screen.heard,
      sounds: screen.sounds,
      readOnly: screen.readOnly,
      damaged: Object.values(screen.issues ?? {}).some((issue) => issue !== null),
      leftOut: screen.leftOut,
      mendedSound: screen.mendedSound,
      soundMissing: false,
      unsavedSound: screen.unsavedSound,
      justRecorded: screen.justRecorded,
      saveError: null,
    }
    this.takeRedo()
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  readonly getView = (): NoteView => this.view

  private get dirty(): boolean {
    return this.apart || this.history.dirty
  }

  private show(change: Partial<NoteView> = {}): void {
    const { note, canUndo, canRedo } = this.history
    const { dirty, heard } = this
    this.view = { ...this.view, ...change, note, dirty, canUndo, canRedo, heard }
    for (const listener of this.listeners) listener()
  }

  /** What was heard for the text that is shown: an undo goes back to the one before. */
  private get heard(): Heard | null {
    return resultOf(this.history.note, this.results.values())
  }

  get note(): VoiceNote {
    return this.history.note
  }
  turn(id: string): Turn | undefined {
    return this.history.note.transcript.turns.find((turn) => turn.id === id)
  }

  /** For [Continue recording]: what has to come along, or null when all of it is in the file. */
  async beforeRecording(): Promise<EditedNote | null> {
    await this.saveRuns?.catch(() => {})
    this.dropTimer()
    return this.dirty ? this.edited() : null
  }

  // ---- what the person does ------------------------------------------------------

  /** Edits that follow one another with the same `group` are undone together. */
  edit(next: VoiceNote, group?: string): void {
    if (!this.view.readOnly && this.history.edit(next, group)) this.stepped()
  }
  /** One of the changes of an AI's answer, which are one step whatever comes between them. */
  editForAi(next: VoiceNote, answer: string): void {
    if (!this.view.readOnly && this.history.edit(next, answer, true)) this.stepped()
  }
  /** False, with nothing changed, when somebody edited the note since. */
  undoAi(answer: string): boolean {
    if (!this.history.undoesAllOf(answer)) return false
    this.undoStep()
    return true
  }
  undoStep(): void {
    if (this.history.undo()) this.wentBack()
  }
  redoStep(): void {
    if (this.history.redo()) this.wentBack()
  }

  /** Another text may be shown than before, for which more was heard meanwhile. */
  private wentBack(): void {
    if (this.heard) absorbHeard(this.history, this.heard)
    this.stepped()
  }

  private stepped(): void {
    this.steps++
    const { dirty } = this
    if (dirty !== this.view.dirty) this.api.setDirty(dirty)
    if (dirty) this.draftLater()
    else this.dropTimer()
    this.show()
  }

  /** Everything the person sees, as the app takes it. */
  edited(): EditedNote {
    const { manifest, transcript, notes } = this.history.note
    const { language, models } = manifest
    return { language, models, transcript, notes, tookRedo: this.tookRedo }
  }

  // ---- kept for after a crash ----------------------------------------------------

  private draftLater(): void {
    this.draftTimer ??= setTimeout(() => void this.writeDraft(), DRAFT_EVERY_MS)
  }
  private dropTimer(): void {
    if (this.draftTimer) clearTimeout(this.draftTimer)
    this.draftTimer = null
  }

  /** Something was changed that the app does not have yet. */
  get unsent(): boolean {
    return this.draftTimer !== null
  }

  /** Sends what has not been sent yet. */
  async writeDraft(): Promise<void> {
    if (!this.draftTimer) return
    this.dropTimer()
    try {
      await this.api.writeDraft(this.edited())
    } catch {
      // The disk does not take it now; it is tried again as long as it is needed.
      if (this.dirty) this.draftLater()
    }
  }

  // ---- the file --------------------------------------------------------------------

  /** One save after the other. `auto`: nothing is asked, and it may come to nothing. */
  async save(mode: SaveMode, auto = false): Promise<SaveResult> {
    while (this.saveRuns) await this.saveRuns.catch(() => {})
    const run = this.saveNow(mode, auto)
    this.saveRuns = run
    try {
      return await run
    } finally {
      this.saveRuns = null
    }
  }

  private async saveNow(mode: SaveMode, auto: boolean): Promise<SaveResult> {
    const { steps, tookRedo } = this
    // A copy written after the save would come back as changes that are not saved.
    this.dropTimer()
    this.show({ saving: true, saveError: null })
    const result = await this.api
      .save({ mode, ...(auto && { auto }), note: this.edited() })
      .catch((): SaveResult => ({ ok: false, why: 'failed', error: '' }))
    if (!result.ok) {
      if (this.dirty) this.draftLater()
      this.show({ saving: false, saveError: result.why === 'failed' ? result.error : null })
      return result
    }
    this.apart = this.steps !== steps
    if (this.apart) {
      this.api.setDirty(true)
      this.draftLater()
    } else this.history.markSaved()
    if (tookRedo) this.tookRedo = false
    this.show({
      saving: false,
      filePath: result.filePath,
      title: nameOf(result.filePath),
      soundMissing: result.soundMissing,
      unsavedSound: null,
      justRecorded: false,
    })
    return result
  }

  /** [Later], or the question was closed. */
  async keepForLater(): Promise<void> {
    this.show({ justRecorded: false })
    await this.api.keepForLater()
  }

  renamed(filePath: string): void {
    this.show({ filePath, title: nameOf(filePath) })
  }

  // ---- the engine --------------------------------------------------------------------

  hears(hearing: HearingState): void {
    this.show({ hearing })
  }

  /**
   * Only a person's [Stop] throws away what "transcribe again" has so far. The
   * engine also rests by itself, as during a save, and goes on after that.
   */
  async stopHearing(): Promise<void> {
    await this.api.stopHearing()
    this.redo = null
  }

  heardRecord(record: HeardRecord, again: boolean, run: string): void {
    if (again) {
      // It was begun anew, perhaps after it had failed: nothing of the old one counts.
      const begins = record.kind === 'start'
      if (begins) this.tookRedo = false
      this.redo = addRecord(begins ? null : this.redo, record)
      return this.takeRedo()
    }
    const heard = addRecord(this.results.get(run) ?? null, record)
    if (!heard) return
    this.results.set(run, heard)
    // The app does the same with the text it keeps, whichever that is.
    absorbHeard(this.history, heard)
    this.show()
  }

  /** The whole sound was heard again: that replaces the text, as one edit. */
  private takeRedo(): void {
    if (!this.redo || this.view.readOnly) return
    const taken = this.redo
    const next = withRedo(this.history.note, taken)
    if (next === this.history.note) return
    this.redo = null
    this.tookRedo = true
    this.results.set(taken.run, { ...taken, isRedo: true })
    this.history.edit(next)
    this.stepped()
    // At once: only from this draft the app knows that the person has seen it.
    void this.writeDraft()
  }
}
