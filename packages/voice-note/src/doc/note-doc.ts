/**
 * One open note: where its sound lies, what is in its file, what the engine has
 * heard since, and what a person changed. It writes the file and decides when a
 * work folder may go.
 *
 * Two rules stand behind everything here. Text the engine hears is kept without
 * asking: piece by piece in the work folder, and in the file when it is done,
 * stopped or closed, as long as nothing a person changed waits to be saved. And
 * sound goes into a file only because a person saved it: a recording that was
 * added to a note stays outside of the note's file until then.
 */
import { bytesSource } from '../file/bytes'
import type { OpenedNote } from '../file/read-note'
import { hasTextOf, isResultOf, withHeard } from '../merge/absorb'
import { addRecord, type Heard, type HeardRecord } from '../merge/heard'
import { createNote, withSoundLengths, type NewSegment } from '../model/create'
import { newNoteId } from '../model/ids'
import type { AudioSegment, Gap, VoiceNote } from '../model/types'
import { cutAfter, nextSoundFile, removeSound } from '../ops/sound'
import { compose, withDraft, withStopped, type AddedSound, type Layer } from './compose'
import { DocError } from './doc-error'
import { Hearing } from './hearing'
import type {
  Base,
  Draft,
  FileStamp,
  FolderNote,
  HeardFile,
  HearingOrder,
  NoteHearing,
  NoteHost,
  NoteOnDisk,
  OutsideSound,
  SoundPlace,
  SoundToHear,
  WorkFolder,
} from './host'
import { changesAfter, changesBefore, giveBack, saysTheSame } from './kept-changes'
import { last, Listeners, sameParts, sameStamp, those } from './small'

export type NoteKey = { path: string } | { session: string }

interface DocEvents<Code extends string> {
  /** `run`: the result it is a part of. It says nothing about any other. */
  record: [HeardFile, HeardRecord, run: string]
  hearing: [NoteHearing<Code>]
  /** The note was put together anew, with other sound: load it again. */
  reloaded: []
}

/**
 * What a note is put together to. It is complete before any of it takes effect:
 * a file that cannot be read leaves the open note as it was.
 */
interface Built {
  path: string | null
  opened: OpenedNote | null
  stamp: FileStamp | null
  root: WorkFolder | null
  texts: WorkFolder[]
  added: WorkFolder[]
  leftOut: boolean
  work: WorkFolder | null
  outside: Map<string, OutsideSound>
  notMeasured: boolean
  saved: VoiceNote
  edited: VoiceNote | null
  madeOn: string | null
  stopped: boolean
  heard: Heard | null
  redo: Heard | null
  again: boolean
  unadopted: Heard | null
}

type Origin = { path: string; disk?: NoteOnDisk } | { root: WorkFolder }

/** Where a sound of the note lies: in the note file, or in a work folder. */
export interface DocSound {
  segment: AudioSegment
  /** null: it cannot be read */
  place: Required<SoundPlace> | null
}

/** A file to write, and what has to be there until it is replaced. */
interface Target {
  path: string
  base: OpenedNote | null
  expected: FileStamp | null
  mayWriteInto?: boolean
  /** `note` has the complete "transcribe again" in it. */
  tookRedo?: boolean
}

/** A recording can be added to it. One whose sound was deleted never gets any again. */
const takesSound = ({ readOnly, note }: OpenedNote): boolean =>
  !readOnly && !note.manifest.soundRemoved

const isWhole = ({ transcript }: VoiceNote): boolean => transcript.state === 'done'

const extensionOf = (file: string): string =>
  /[^/]\.([^./]+)$/.exec(file)?.[1]?.toLowerCase() ?? 'opus'

export class NoteDoc<Code extends string = string> extends Listeners<DocEvents<Code>> {
  path: string | null = null
  /** What belongs in the file: the text as it was last saved, and what was heard since. */
  saved!: VoiceNote
  /** The same with the changes of a person that were kept but not saved. Null: there are none. */
  edited: VoiceNote | null = null
  heard: Heard | null = null
  redo: Heard | null = null
  /**
   * A redo whose text the person sees, while `redo.json` has not become `heard.json`
   * yet: the file does not hold it, or it was not possible. Until then its folder is
   * kept, with what an undo or [Don't save] goes back to.
   */
  private unadopted: Heard | null = null
  /**
   * Results whose place another one took, or which were turned down, by `run`. Nothing of them
   * is on the disk, but the page can still bring their text back (`follow`).
   */
  private readonly others = new Map<string, Heard>()
  /** The person has changed something that is not saved. */
  dirty = false
  readonly hearing: Hearing<Code>

  private opened: OpenedNote | null = null
  private stamp: FileStamp | null = null
  /** The folder of a note that has no file yet. */
  private root: WorkFolder | null = null
  /** Where the text lies that was heard, or changed, before anything was added. */
  private texts: WorkFolder[] = []
  /** Recordings that were added and are not in the file yet, oldest first. */
  private added: WorkFolder[] = []
  /** Where text goes: the newest folder, or one made for a saved note. */
  private work: WorkFolder | null = null
  private making: Promise<WorkFolder> | null = null
  /** Sound outside of the file, by its name in the note. */
  private outside = new Map<string, OutsideSound>()
  /** Some of what was recorded cannot be read. It stays in its folder and in the list. */
  leftOut = false
  /** Folders with sound that is not in the note, as it cannot be read: a save does not end them. */
  private readonly unread = new Set<string>()
  /** Folders with a sound file whose head the recorder had to write anew. */
  private readonly mended = new Set<string>()
  /** Of a recording that was added to a note it cannot be added to: it is a note of its own. */
  private ownId: string | null = null
  /** The length of a sound in it is not known, so its times are not right. */
  private notMeasured = false
  /** What was in the file when the changes in `edited` began. */
  private madeOn: string | null = null
  /** The app is writing the file. */
  private writing = false
  /** The writing down waits for the person, who stopped it, or for whom it ended the app. */
  private stopped = false
  /** It is being written down again, from the beginning. */
  private again = false
  /** The page is there, and the note was not closed since. */
  private shown = false
  /** The result (`run`) whose voices are compared in this opening of the note. */
  private comparedHere: string | null = null
  /** The same, when that ended without an answer. */
  private comparedInVain: string | null = null
  /** A recording just ended and the person has not said yet what becomes of it. */
  private undecided = false
  private last: Promise<unknown> = Promise.resolve()

  constructor(private readonly host: NoteHost<Code>) {
    super()
    this.hearing = new Hearing(host.hearer, {
      next: (signal) => this.nextToHear(signal),
      take: (file, record) => this.take(file, record),
      complete: () => void this.turn(() => this.finished()).catch(() => {}),
      onlyCompares: () => this.toCompare,
      compared: () => {
        this.comparedInVain = this.heard?.run ?? null
        void this.turn(() => this.letSoundGo()).catch(() => {})
      },
      failed: (state) => {
        if (host.hearer.isFinal?.(state)) {
          void this.turn(() => this.setStopped(true)).catch(() => {})
        }
      },
      show: (state) => this.emit('hearing', state),
    })
  }

  private get files(): NoteHost['files'] {
    return this.host.files
  }

  /** Reads the note. Until then there is nothing in it. */
  async load(key: NoteKey): Promise<this> {
    const from = 'path' in key ? { path: key.path } : await this.whereIs(key.session)
    await this.become(await this.build(from))
    await this.adopt()
    return this
  }

  // ---- putting it together ---------------------------------------------------

  /** The folders `load` reads. It measures them, which ends a recording that may go on; this does not. */
  async partsOf(key: NoteKey): Promise<WorkFolder[]> {
    const { folders, files } = this.host
    const from = 'path' in key ? key : await this.whereIs(key.session)
    const id = 'path' in from ? (await files.read(from.path)).opened.note.manifest.id : ''
    const parts = await those(await folders.list(), this.isPartOf(from, id))
    return 'root' in from ? [from.root, ...parts] : parts
  }

  /** Which folders belong to the note, besides the one it begins in. `id` is that in its file. */
  private isPartOf(from: Origin, id: string): (folder: WorkFolder) => boolean | Promise<boolean> {
    if ('root' in from) {
      const { name } = from.root
      return ({ note: { base } }) =>
        base !== undefined && 'sessionId' in base && base.sessionId === name
    }
    const { files } = this
    return async ({ note }) => {
      const own = pathOf(note)
      if (note.id !== id || own === null) return false
      // A file that was moved or renamed outside of the app takes its folders along.
      return files.isSame(own, from.path) || !(await files.exists(own))
    }
  }

  /** A recording that was added to a note opens that note, if it is still the same one. */
  private async whereIs(session: string): Promise<Origin> {
    const note = await this.host.folders.readNote(session)
    if (!note) throw new DocError('file-gone')
    const { base } = note
    if (base && 'sessionId' in base) {
      const root = await this.host.folders.readNote(base.sessionId)
      if (root && root.kind !== 'transcribe') return { root: { name: base.sessionId, note: root } }
    }
    const path = pathOf(note)
    if (path !== null) {
      const there = await this.files.read(path).catch(() => null)
      const isSame = there?.opened.note.manifest.id === note.id
      if (isSame && (note.kind !== 'append' || takesSound(there.opened))) return { path }
    }
    // What it was added to is gone, or takes no more sound: what was recorded stands alone.
    return { root: { name: session, note } }
  }

  /** @param without the folder of a recording that is about to be deleted */
  private async build(from: Origin, without: string | null = null): Promise<Built> {
    const { folders } = this.host
    const outside = new Map<string, OutsideSound>()
    let opened: OpenedNote | null = null
    let stamp: FileStamp | null = null
    let root: WorkFolder | null = null
    let notMeasured = false
    let leftOut = false
    let base: VoiceNote
    const layers: Layer[] = []
    /** names of sounds that are in use */
    const taken: string[] = []

    if ('path' in from) {
      const { path } = from
      ;({ opened, stamp } = from.disk ?? (await this.files.read(path)))
      ;({ note: base, notMeasured } = await this.withLengths(path, opened))
      taken.push(...opened.archive.entries.map(({ name }) => name))
    } else {
      const first = from.root
      const { segments, items, gaps } = await this.partOf(first, { taken, outside, before: null })
      leftOut = this.unread.has(first.name)
      const { createdAt, language } = first.note
      const made = createNote({ segments, createdAt, language, items, gaps })
      if (first.note.base) {
        await this.splitChanges(first)
        this.ownId ??= newNoteId()
      }
      base = { ...made, manifest: { ...made.manifest, id: this.ownId ?? first.note.id } }
      root = first
    }

    const mine = this.isPartOf(from, base.manifest.id)
    const all = opened?.readOnly ? [] : await those(await folders.list(), mine)
    const byAge = (a: WorkFolder, b: WorkFolder): number =>
      a.note.createdAt.localeCompare(b.note.createdAt)
    const waiting = all
      .filter(({ name, note }) => note.kind === 'append' && name !== without)
      .filter(({ name }) => !this.host.isLive(name))
      .sort((a, b) => fromMs(a) - fromMs(b) || byAge(a, b))
    const added: WorkFolder[] = []
    const sounds: Layer[] = []
    const texts: WorkFolder[] = root ? [root] : []
    for (const folder of waiting) {
      if (opened && !takesSound(opened)) {
        await this.splitChanges(folder)
        continue
      }
      try {
        const inFile = 'path' in from && (await this.isInFile(folder, from.path, opened!))
        // What could be read is in the file; the rest stays where it is.
        leftOut ||= inFile === 'unread'
        if (inFile) continue
        const sound = await this.partOf(folder, { taken, outside, before: base })
        sounds.push({ added: sound, ...(await this.textOf(folder, false)) })
        added.push(folder)
        leftOut ||= this.unread.has(folder.name)
      } catch {
        // The note is whole without it. It stays in the list of unsaved recordings.
        leftOut = true
        await this.splitChanges(folder)
      }
    }
    // After the recordings: some of them may just have become text of this note.
    if (!root && !opened?.readOnly) {
      const found = await those(await folders.list(), mine)
      texts.push(...found.filter(({ note }) => note.kind === 'transcribe').sort(byAge))
    }
    for (const text of texts) {
      if (opened) await this.forgetWritten(text, opened)
      layers.push({ added: null, ...(await this.textOf(text, text === root)) })
    }
    layers.push(...sounds)

    const work = last(added) ?? last(texts) ?? null
    const { saved, edited } = compose(base, layers)
    const drafts = layers.flatMap(({ draft }) => (draft && !draft.own ? [draft] : []))
    const stopped = work?.note.stopped ?? saved.transcript.state === 'stopped'
    const heard = last(layers)?.heard ?? voicesOf(work, saved)
    // Without voices it was heard while it was recorded, and all of that sound has to be there still.
    const isWholeSound = !leftOut && (heard?.nextMs ?? 0) <= saved.manifest.durationMs
    // One that lags behind the text, or does not go with it, cannot be gone on with.
    const goesOn =
      heard &&
      (heard.stretches !== null || isWholeSound) &&
      [saved, edited].some(
        (text) => text && isResultOf(text, heard) && heard.nextMs >= text.transcript.nextMs,
      )
    const found =
      work && !countsOtherwise(work, work === root)
        ? await folders.readHeard(work.name, 'redo.json')
        : null
    // Taken into the text before, and not yet the note's result: never taken again.
    const inText = found && hasTextOf(edited ?? saved, found)
    const redo = inText ? null : found
    return {
      path: 'path' in from ? from.path : null,
      ...{ opened, stamp, root, texts, added, leftOut, work, outside, notMeasured, stopped, redo },
      saved: withStopped(saved, stopped),
      edited: edited && withStopped(edited, stopped),
      madeOn: last(drafts)?.madeOn ?? null,
      heard: goesOn ? heard : null,
      again: redo !== null,
      unadopted: inText ? { ...found, isRedo: true } : null,
    }
  }

  private async become(built: Built): Promise<void> {
    Object.assign(this, built)
    this.dirty = this.edited !== null
    // What it notes down is known here all the same: a disk that takes nothing now closes no note.
    if (this.edited) await this.follow(this.edited).catch(() => {})
  }

  private async textOf(
    folder: WorkFolder,
    isAlone: boolean,
  ): Promise<Pick<Layer, 'heard' | 'draft'>> {
    const { folders } = this.host
    const { name } = folder
    return {
      heard: countsOtherwise(folder, isAlone) ? null : await folders.readHeard(name, 'heard.json'),
      draft: await folders.readDraft(name),
    }
  }

  /** The app may die after the changes of a person are in the file and before they are forgotten here. */
  private async forgetWritten({ name }: WorkFolder, opened: OpenedNote): Promise<void> {
    const draft = await this.host.folders.readDraft(name)
    if (!draft || draft.own || draft.madeOn === null) return
    if (draft.madeOn === this.files.contentsOf(opened) || !saysTheSame(draft, opened.note)) return
    await this.host.folders.removeDraft(name)
  }

  /**
   * The note goes on without this recording, beside which the changes to all of it
   * lie: those to the note go back to it, and the recording keeps its own.
   */
  private async splitChanges({ name, note }: WorkFolder): Promise<void> {
    const { folders } = this.host
    const { base, id, language } = note
    const draft = await folders.readDraft(name)
    if (!base || !draft || draft.own) return
    if ('path' in base) {
      const { path } = base
      const alike = (await folders.list()).filter(
        ({ note: other }) => other.id === id && pathOf(other) === path && other.base,
      )
      const from = Math.min(...alike.map(fromMs))
      await giveBack(
        folders,
        { id, language, path },
        { ...changesBefore(draft, from), madeOn: draft.madeOn },
      )
    }
    const own = { ...changesAfter(draft, base.appendFromMs), madeOn: null, own: true }
    await folders.writeDraft(name, own)
  }

  /** The sound of a folder. After other sound it gets names that are not taken. */
  private async partOf(
    folder: WorkFolder,
    {
      taken,
      outside,
      before,
    }: { taken: string[]; outside: Map<string, OutsideSound>; before: VoiceNote | null },
  ): Promise<AddedSound> {
    const { folders, files, tool } = this.host
    const { name, note } = folder
    const session = note.kind === 'import' ? null : await tool.recover(name)
    const sounds: NonNullable<FolderNote['audio']> = session?.audio ?? note.audio ?? []
    const segments: NewSegment[] = []
    const given = await Promise.all(sounds.map(({ file }) => files.sound(name, file)))
    if (session) await this.lookForUnread(folder, sounds)
    for (const [i, { file: inFolder, durationMs, originalName }] of sounds.entries()) {
      const file = before ? nextSoundFile(before, extensionOf(inFolder), taken) : inFolder
      taken.push(file)
      outside.set(file, given[i]!)
      const source = session ? 'recorded' : 'imported'
      segments.push({ file, durationMs, source, ...(originalName && { originalName }) })
    }
    const lengthMs = segments.reduce((sum, { durationMs }) => sum + durationMs, 0)
    const items = (await folders.readItems(name)).map((item) => ({
      ...item,
      atMs: Math.min(item.atMs, lengthMs),
    }))
    const gaps = (session?.gaps ?? []) as Gap[]
    return { segments, startedAt: session?.startedAt ?? note.createdAt, items, gaps }
  }

  /**
   * What the recorder cannot read it leaves out without a word. Sound is `NNNN.opus`, and one that is
   * not listed is kept however small it is, unless it is only the beginning of a file that never got
   * any. `NNNN.damaged` is what a mended `NNNN.opus` was: it may go with that one once that is in the
   * note, and not before. What cutting a recording short leaves behind (`.tmp`) goes with the folder;
   * any other file keeps it.
   */
  private async lookForUnread(
    folder: WorkFolder,
    listed: readonly { file: string }[],
  ): Promise<boolean> {
    const { folders, files } = this.host
    const { name } = folder
    const isListed = (file: string) => listed.some((sound) => sound.file === file)
    let isUnread = false
    this.mended.delete(name)
    for (const { file, size } of await folders.soundFiles(name)) {
      if (file.endsWith('.tmp') || isListed(file)) continue
      const mended = /^(audio\/\d+)\.damaged$/.exec(file)
      if (mended && isListed(`${mended[1]}.opus`)) {
        this.mended.add(name)
        continue
      }
      if (!mended && file.endsWith('.opus') && size <= BARE_OPUS_BYTES) {
        const sound = await files.sound(name, file)
        if (isBareOpus(await sound.read(0, size))) continue
      }
      isUnread = true
    }
    if (!isUnread) {
      this.unread.delete(name)
      return false
    }
    this.unread.add(name)
    // The list of unsaved recordings says so, also before the note is opened again.
    if (!folder.note.unread) {
      folder.note = { ...folder.note, unread: true }
      await folders.writeNote(name, folder.note)
    }
    return true
  }

  /**
   * The app may die after it wrote an added recording into the file and before
   * it noted that down. Adding it again would double it. What a person changed
   * after that is not in the file, and stays.
   */
  private async isInFile(
    folder: WorkFolder,
    path: string,
    opened: OpenedNote,
  ): Promise<boolean | 'unread'> {
    if (opened.note.manifest.durationMs <= fromMs(folder)) return false
    const { folders, files, tool } = this.host
    const { audio } = await tool.recover(folder.name)
    const sounds = await Promise.all(audio.map(({ file }) => files.sound(folder.name, file)))
    const found = await files.findSounds(opened, sounds)
    if (!found || found.length === 0) return false
    if (await this.lookForUnread(folder, audio)) return 'unread'
    const draft = await folders.readDraft(folder.name)
    const isNewer = draft !== null && !draft.own && !saysTheSame(draft, opened.note)
    await folders.soundIsSaved(folder.name, path, isNewer)
    return true
  }

  /** A note that lost its manifest lost the lengths of its sound with it. */
  private async withLengths(
    path: string,
    opened: OpenedNote,
  ): Promise<{ note: VoiceNote; notMeasured: boolean }> {
    const { audio } = opened.note.manifest
    const lengths = new Map<string, number>()
    // Also one that could not be measured before the note was saved.
    for (const { file, durationMs } of audio) {
      const range = opened.sounds.get(file)
      if (durationMs > 0 || !range) continue
      const place = { path, at: range.start, length: range.end - range.start }
      // One that cannot be measured does not keep the others from being heard.
      const [length = 0] = await this.host.tool.measure([place]).catch(() => [])
      lengths.set(file, length)
    }
    const known = [...lengths.values()]
    return {
      note: known.some((length) => length > 0)
        ? withSoundLengths(opened.note, lengths)
        : opened.note,
      notMeasured: known.includes(0),
    }
  }

  // ---- what it is ------------------------------------------------------------

  /** The head of a sound file was lost and written anew: a moment of it may be missing. */
  get mendedSound(): boolean {
    return this.sessions.some((name) => this.mended.has(name))
  }

  /** Made by a newer version of the app. */
  get readOnly(): boolean {
    return this.opened?.readOnly ?? false
  }

  /** The note as the person sees it, up to a moment ago. */
  get now(): VoiceNote {
    return this.edited ?? this.saved
  }

  /** What was heard for the text in `now`. */
  get heardNow(): Heard | null {
    return this.unadopted ?? this.heard
  }

  get issues(): OpenedNote['issues'] | null {
    return this.opened?.issues ?? null
  }

  /** Sound that is in no file yet, and whether it was added to a note that was there before. */
  get unsavedSound(): 'recording' | 'append' | null {
    if (this.added.length > 0) return 'append'
    return this.root ? 'recording' : null
  }

  /** The folders whose sound this note shows. */
  get sessions(): string[] {
    return [this.root, ...this.added].flatMap((folder) => (folder ? [folder.name] : []))
  }

  sounds(): DocSound[] {
    return this.saved.manifest.audio.map((segment) => {
      const outside = this.outside.get(segment.file)
      if (outside) return { segment, place: { path: outside.path, at: 0, length: outside.size } }
      const range = this.opened?.sounds.get(segment.file)
      if (!range || !this.path) return { segment, place: null }
      return {
        segment,
        place: { path: this.path, at: range.start, length: range.end - range.start },
      }
    })
  }

  /**
   * [Continue recording]: `begin` gets what the recording is added to. Rejects for
   * a note that cannot be gone on with. The file is not written meanwhile: the
   * recording knows it by its time, and has to have its folder before that changes.
   */
  recordMore<T>(
    begin: (onto: Pick<FolderNote, 'id' | 'language'> & { base: Base }) => Promise<T>,
  ): Promise<T> {
    return this.turn(() => {
      const { id, language, soundRemoved, audio, durationMs } = this.saved.manifest
      if (this.readOnly || soundRemoved || audio.length === 0) throw new DocError('not-possible')
      const base: Base =
        this.path && this.stamp
          ? {
              path: this.path,
              fileStamp: this.stamp,
              contents: this.files.contentsOf(this.opened!),
              appendFromMs: durationMs,
            }
          : { sessionId: this.root!.name, appendFromMs: durationMs }
      return begin({ id, language, base })
    })
  }

  // ---- hearing ---------------------------------------------------------------

  /** Goes on with writing down whatever is left, unless it was stopped. */
  goOn(): void {
    this.shown = true
    if (this.undecided || this.readOnly) return
    const isLeft = this.again ? !this.redoIsComplete : this.now.transcript.state !== 'done'
    if (this.stopped && isLeft) this.hearing.show({ kind: 'stopped' })
    else if (this.again ? isLeft : this.needsText()) this.hearing.start()
    else this.compare()
  }

  /** A run came to its end: first the text goes into the file, then comes what nobody waits for. */
  private async finished(): Promise<void> {
    const folder = this.work?.name
    const { redo, now } = this
    // Again nobody said a word: there is nothing that a page could take, or a person undo.
    const isSame = redo && now.transcript.state === 'done' && now.transcript.turns.length === 0
    if (isSame && this.redoIsComplete && redo.pieces.every(({ words }) => words.length === 0)) {
      await this.forgetRedo()
    }
    await this.keepText()
    this.compare()
    await this.letSoundGo(folder)
  }

  private async letSoundGo(folder = this.work?.name): Promise<void> {
    if (folder === undefined || this.toCompare || this.needsText()) return
    if (this.again && !this.redoIsComplete) return
    await this.host.soundIsHeard?.(folder)
  }

  private compare(): void {
    if (this.toCompare) this.hearing.start()
  }

  private get toCompare(): boolean {
    if (!this.shown || this.undecided || this.readOnly || this.again) return false
    return this.notCompared && this.heard?.run !== this.comparedInVain
  }

  /**
   * Nobody knows yet whether two voices of this text are one person. While that
   * is so, `heard.json` stays beside a note that is saved: it has the voices.
   */
  private get notCompared(): boolean {
    const { heard } = this
    const { manifest, transcript } = this.now
    if (!heard?.stretches || heard.alike || this.host.hearer.cannotCompare) return false
    if (this.gaveUp(heard.run)) return false
    if (manifest.audio.length === 0 || transcript.state !== 'done') return false
    const { speakers, alikeRuns } = transcript
    const voices = new Set(heard.stretches.map(({ voice }) => voice))
    if (voices.size < 2 || speakers.length < 2 || alikeRuns?.includes(heard.run)) return false
    // "Transcribe again" may have put another text in the place of this one.
    return hasTextOf(this.now, heard)
  }

  /** It was tried often enough, unless this is the last time and not over yet. */
  private gaveUp(run: string): boolean {
    if ((this.work?.note.comparedIn ?? 0) < MOST_OPENINGS) return false
    return !this.shown || run !== this.comparedHere || run === this.comparedInVain
  }

  /** Counted when it begins: also what ends the whole app must not go on forever. */
  private async countOpening(work: WorkFolder, run: string): Promise<void> {
    if (run === this.comparedHere) return
    this.comparedHere = run
    work.note = { ...work.note, comparedIn: (work.note.comparedIn ?? 0) + 1 }
    await this.host.folders.writeNote(work.name, work.note)
  }

  /** Nothing is written down until the person has said what becomes of a new recording. */
  waitForDecision(wait: boolean): void {
    this.undecided = wait
  }

  /** The recording stays: what was said in it is written down. */
  decided(): Promise<void> {
    return this.goOnHearing()
  }

  private get redoIsComplete(): boolean {
    return this.redo !== null && this.redo.nextMs >= this.saved.manifest.durationMs
  }

  private needsText(): boolean {
    const { manifest, transcript } = this.now
    if (this.stopped || transcript.state === 'done') return false
    return manifest.audio.length > 0 && manifest.durationMs > 0
  }

  private async nextToHear(signal: AbortSignal): Promise<HearingOrder | null> {
    const { again } = this
    const compares = this.toCompare
    if (!compares && (again ? this.redoIsComplete : !this.needsText())) return null
    const { folders } = this.host
    const file: HeardFile = again ? 'redo.json' : 'heard.json'
    const heard = again ? this.redo : this.heard
    const work = await this.workFolder()
    if (compares && heard) await this.countOpening(work, heard.run)
    // What lies there belongs to an older state of the note, or was torn at its first line.
    if (heard === null) await folders.removeHeard(work.name, file)
    if (heard === null) await this.noteTimesOf(work)
    const sounds: SoundToHear[] = []
    for (const { segment, place } of this.sounds()) {
      if (!place) throw new DocError('not-possible')
      const { startMs, durationMs, source } = segment
      const readable =
        source === 'recorded'
          ? place
          : await this.host.soundForEngine({ segment, place }, work.name, signal)
      sounds.push({ ...readable, startMs, durationMs })
    }
    const { manifest, notes } = this.saved
    return {
      folder: work.name,
      file,
      sounds,
      durationMs: manifest.durationMs,
      gaps: notes.gaps.map(({ atMs }) => atMs),
      language: again ? work.note.language : manifest.language,
      fromMs: heard?.nextMs ?? (again ? 0 : this.now.transcript.nextMs),
      known: heard === null ? 'nothing' : heard.stretches === null ? 'start' : 'voices',
      ...this.comparing(heard, compares),
    }
  }

  /** Before anything is heard: whether its times count from the note or from this recording. */
  private async noteTimesOf(work: WorkFolder): Promise<void> {
    const isAlone = this.isAlone(work)
    if (!countsOtherwise(work, isAlone)) return
    const { folders } = this.host
    await folders.removeHeard(work.name, 'heard.json')
    await folders.removeHeard(work.name, 'redo.json')
    const { heardAlone: _, ...note } = work.note
    const next = isAlone ? { ...note, heardAlone: true as const } : note
    await folders.writeNote(work.name, next)
    work.note = next
  }

  /** A recording that was added to a note which is not there now. */
  private isAlone(folder: WorkFolder): boolean {
    return folder === this.root && folder.note.base !== undefined
  }

  private comparing(heard: Heard | null, only: boolean): Pick<HearingOrder, 'alike' | 'stretches'> {
    if (this.host.hearer.cannotCompare || heard?.alike) return {}
    // The words of a redo come first: once it is the note's text, it is compared as any other.
    const first = this.again && !this.host.folders.adoptRedo
    if (!only && !first) return {}
    const { stretches } = heard ?? {}
    return { alike: only ? 'only' : 'first', ...(stretches && { stretches }) }
  }

  /** On the disk first, then on the screen: what is seen is also there after a crash. */
  private async take(file: HeardFile, record: HeardRecord): Promise<void> {
    const { name } = await this.workFolder()
    await this.host.folders.addHeard(name, file, record)
    if (file === 'redo.json') {
      this.redo = addRecord(this.redo, record)
    } else {
      this.heard = addRecord(this.heard, record)
      this.saved = this.withNews(this.saved)
      this.edited = this.edited && this.withNews(this.edited)
    }
    const heard = file === 'redo.json' ? this.redo : this.heard
    if (heard) this.emit('record', file, record, heard.run)
  }

  /** With everything that was heard by now, which a page may not have seen yet. */
  private withNews(note: VoiceNote): VoiceNote {
    return withStopped(this.heard ? withHeard(note, this.heard) : note, this.stopped)
  }

  /** [Stop]: what there is stays, and it goes on only when the person says so. */
  stopHearing(): Promise<void> {
    return this.turn(async () => {
      await this.hearing.pause()
      const { again } = this
      // The old text is whole; half of a new one is nothing to go on with.
      if (again) await this.forgetRedo()
      if (this.now.transcript.state === 'done' || (again && !this.needsText())) {
        this.hearing.show({ kind: 'idle' })
        return this.finished()
      }
      if (again) await this.follow(this.now)
      await this.setStopped(true).finally(() => this.hearing.show({ kind: 'stopped' }))
      await this.keepText()
    })
  }

  /** [Go on writing down], and once the models are there. */
  goOnHearing(): Promise<void> {
    return this.turn(async () => {
      this.undecided = false
      if (this.stopped) await this.setStopped(false)
      this.goOn()
    })
  }

  /** "Transcribe again", the whole sound. The old text stays until the new one is complete. */
  hearAgain(language: string): Promise<void> {
    return this.turn(async () => {
      if (this.readOnly || this.undecided || this.saved.manifest.audio.length === 0) {
        throw new DocError('not-possible')
      }
      await this.hearing.pause()
      await this.forgetRedo()
      const work = await this.workFolder()
      if (this.stopped) await this.setStopped(false)
      work.note = { ...work.note, language }
      await this.host.folders.writeNote(work.name, work.note)
      this.again = true
      this.hearing.start()
    })
  }

  /**
   * The page has it: from here on it is what the person sees, and what they can turn down.
   * Nothing else says so. One that no page has told of is kept, whatever becomes of the changes.
   */
  private takeRedo(): void {
    this.again = false
    this.unadopted = this.redo && { ...this.redo, isRedo: true }
    this.redo = null
  }

  /**
   * What `heard.json` said is gone after this. So it waits until the note file has a whole
   * text: before that, no other copy may be left of what the person can still go back to.
   *
   * Never fails: what is not done now is tried at the next save or opening.
   */
  private async adopt(file = this.unsavedSound ? null : this.opened): Promise<void> {
    const { unadopted: redo, work } = this
    const { folders } = this.host
    if (!redo || !work) return
    if (!folders.adoptRedo) return this.forgetRedo()
    if (file?.note.transcript.state !== 'done') return
    // Whatever the engine still answers is about the result that goes.
    await this.hearing.pause()
    try {
      // The words of one that came back are in the note; it needs its voices.
      if (this.others.has(redo.run)) await this.keepOnlyVoices(work, redo)
      else await folders.adoptRedo(work.name)
    } catch {
      return
    }
    this.unadopted = null
    this.others.delete(redo.run)
    this.putAside(this.heard)
    this.heard = redo
    work.note = { ...work.note, comparedIn: 0 }
    await folders.writeNote(work.name, work.note)
  }

  /** Only for the question whose voices are one: once that is answered, nobody needs it again. */
  private putAside(heard: Heard | null): void {
    if (heard && !heard.alike) this.others.set(heard.run, heard)
  }

  private async forgetRedo(): Promise<void> {
    const redo = this.unadopted ?? this.redo
    this.putAside(redo && { ...redo, isRedo: true })
    this.again = false
    this.redo = this.unadopted = null
    if (this.work) await this.host.folders.removeHeard(this.work.name, 'redo.json')
  }

  /**
   * The person had the redo (`tookRedo`) and undid it, if `text` is without it. It goes
   * before that text is kept: left behind, it would be taken again at the next opening.
   */
  private async forgetUndone(text: VoiceNote, tookRedo: boolean): Promise<boolean> {
    const redo = this.unadopted ?? (tookRedo && this.redoIsComplete ? this.redo : null)
    if (!redo || hasTextOf(text, redo)) return false
    // What the person has is kept in any case.
    await this.forgetRedo().catch(() => {})
    return true
  }

  /**
   * The text the person has now says which result is the note's: an undo or a redo may have brought
   * back another one. A text that is not whole waits, as it did before "transcribe again".
   *
   * `isBack`: the person had a whole text until now, or turned down one that was just made.
   */
  private async follow(text: VoiceNote, isBack = false): Promise<void> {
    if (this.again || this.unadopted) return
    const { heard } = this
    const isOther = heard !== null && !isResultOf(text, heard)
    if (isWhole(text)) {
      const found = [...this.others.values()].find(
        (one) => hasTextOf(text, one) && one.nextMs >= text.transcript.nextMs,
      )
      if (found && (isOther || !heard)) {
        await this.workFolder()
        this.unadopted = found
      }
      if (!this.stopped) return
      // It was the other text that waits.
      await this.setStopped(false)
      return this.hearing.show({ kind: 'idle' })
    }
    if (!isBack && !isOther) return
    await this.hearing.pause()
    if (isOther) {
      this.putAside(heard)
      // What was heard of this one is not on the disk any more. It is gone on with from its end.
      this.heard = null
    }
    await this.setStopped(true).finally(() => {
      // Also when it cannot be noted down now: it does not go on by itself.
      if (this.shown) this.hearing.show({ kind: 'stopped' })
    })
  }

  private async setStopped(stopped: boolean): Promise<void> {
    this.stopped = stopped
    this.saved = withStopped(this.saved, stopped)
    this.edited = this.edited && withStopped(this.edited, stopped)
    if (!this.work) return
    this.work.note = { ...this.work.note, stopped }
    await this.host.folders.writeNote(this.work.name, this.work.note)
  }

  // ---- a person's changes ----------------------------------------------------

  /** Keeps what a person changed until it is saved, in case the app dies. */
  async keepDraft(draft: Draft, tookRedo: boolean): Promise<void> {
    if (this.readOnly) return
    this.dirty = true
    await this.turn(async () => {
      if (!this.edited) this.madeOn = this.opened && this.files.contentsOf(this.opened)
      const wasWhole = isWhole(this.now)
      this.edited = this.withNews(withDraft(this.saved, draft))
      // Also when the draft cannot be written: the person has it all the same.
      if (tookRedo && this.redoIsComplete) this.takeRedo()
      const undone = await this.forgetUndone(this.edited, tookRedo)
      try {
        const folder = await this.workFolder()
        const own = this.isAlone(folder)
        await this.host.folders.writeDraft(folder.name, {
          ...draft,
          madeOn: this.madeOn,
          ...(own && { own }),
        })
      } finally {
        // The page sends a draft that was not written again, but what it undid is known only now.
        await this.follow(this.now, undone || wasWhole)
      }
      await this.adopt()
      this.compare()
    })
  }

  /** Everything is as it was saved again, or the person does not want the changes. */
  dropDraft(): Promise<void> {
    // At once: what the person changes from here on is something new.
    this.dirty = false
    return this.turn(async () => {
      const compared = this.toCompare
      await this.removeDrafts()
      // Nobody has the text any more whose voices are being compared.
      if (compared && !this.toCompare) await this.hearing.pause()
      this.compare()
      await this.keepText()
    })
  }

  private async removeDrafts(): Promise<void> {
    const { folders } = this.host
    const { edited, now, unadopted, work } = this
    // The redo first. Without its draft it would look like one that nobody has seen.
    const undone = unadopted !== null && !hasTextOf(this.saved, unadopted)
    if (undone) await this.forgetRedo()
    for (const { name } of this.folders()) {
      // One that was taken before a recording was added lies in an older folder.
      const older = edited && name !== work?.name && (await folders.readHeard(name, 'redo.json'))
      if (older && hasTextOf(edited, older)) await folders.removeHeard(name, 'redo.json')
      await folders.removeDraft(name)
    }
    this.edited = this.madeOn = null
    const followed = this.follow(this.saved, undone || isWhole(now))
    // What is beside the note is tried again. The text itself goes on into the file.
    await followed.then(() => this.adopt()).catch(() => {})
  }

  /** The changes were kept through a crash, and the file was changed by somebody else since. */
  get draftIsOlder(): boolean {
    return (
      this.madeOn !== null &&
      this.opened !== null &&
      this.madeOn !== this.files.contentsOf(this.opened)
    )
  }

  // ---- the file --------------------------------------------------------------

  /**
   * Why the note's own file must not be written over, or null. A recording that
   * was added also knows the file as it was when that recording began.
   */
  conflict(): Promise<'changed-elsewhere' | 'file-gone' | null> {
    // What changes the file right now is the app itself; a save looks again when it begins.
    return this.writing ? Promise.resolve(null) : this.turn(() => this.lookAtFile())
  }

  private async lookAtFile(): Promise<'changed-elsewhere' | 'file-gone' | null> {
    if (!this.path) return null
    const now = await this.files.stampOf(this.path)
    if (now === null) return 'file-gone'
    if (!sameStamp(this.stamp, now) && !(await this.isOnlyTouched(now))) return 'changed-elsewhere'
    if (this.draftIsOlder) return 'changed-elsewhere'
    const contents = this.files.contentsOf(this.opened!)
    const known = this.added.every(
      ({ note: { base } }) =>
        base && 'path' in base && (base.contents === contents || sameStamp(base.fileStamp, now)),
    )
    return known ? null : 'changed-elsewhere'
  }

  /** Network drives and sync programs may give a file another time without changing it. */
  private async isOnlyTouched(now: FileStamp): Promise<boolean> {
    const there = await this.files.read(this.path!).catch(() => null)
    if (!there || !this.opened || !sameParts(there.opened, this.opened)) return false
    await this.pointAdded(this.path!, (known) =>
      sameStamp(known.fileStamp, this.stamp) ? { ...known, fileStamp: now } : known,
    )
    this.stamp = now
    return true
  }

  /**
   * [Save] and "save as": everything a person sees goes into the file, also
   * sound that was recorded. `soundMissing`: older sound is lost, because
   * somebody else changed or deleted the file it was in.
   */
  save(draft: Draft, path: string, tookRedo = false): Promise<{ soundMissing: boolean }> {
    return this.turn(async () => {
      if (this.readOnly) throw new DocError('not-possible')
      let expected = await this.files.stampOf(path)
      if (this.path !== null && this.files.isSame(path, this.path)) {
        const conflict = await this.lookAtFile()
        if (conflict === 'changed-elsewhere') throw new DocError(conflict)
        expected = conflict ? null : this.stamp
      }
      const goOn = await this.hearing.pause()
      try {
        const text = this.withNews(withDraft(this.saved, draft))
        const undone = await this.forgetUndone(text, tookRedo)
        // Only what lies beside the note can fail here, and that is no reason not to save it.
        await this.follow(text, undone || isWhole(this.now)).catch(() => {})
        const next = withStopped(text, this.stopped)
        const before = this.sounds().filter(({ place }) => place !== null)
        await this.write(next, {
          path,
          base: await this.baseNow(),
          expected,
          mayWriteInto: true,
          tookRedo: tookRedo && this.redoIsComplete,
        })
        const there = new Set(this.opened?.sounds.keys())
        return { soundMissing: before.some(({ segment }) => !there.has(segment.file)) }
      } finally {
        if (!this.stopped) goOn()
        // A redo that was taken with this save is compared now.
        this.compare()
      }
    })
  }

  /**
   * For a copy that goes to somebody else (`writeNoteToSend`): what the person sees,
   * and where its sound lies. Nothing is written to the note while `write` runs, and
   * the note stays as it is. `soundMissing`: some of its sound cannot be read.
   */
  copyToSend<T>(
    draft: Draft,
    write: (from: {
      note: VoiceNote
      base: OpenedNote | null
      sounds: ReadonlyMap<string, OutsideSound>
      soundMissing: boolean
    }) => Promise<T>,
  ): Promise<T> {
    return this.turn(async () => {
      if (this.readOnly) throw new DocError('not-possible')
      return write({
        note: this.withNews(withDraft(this.saved, draft)),
        base: await this.baseNow(),
        sounds: this.outside,
        soundMissing: this.sounds().some(({ place }) => place === null),
      })
    })
  }

  /**
   * "Delete the sound and keep the text". Cannot be undone. Not while there is a
   * recording that is added to this note: it would have nothing to be added to.
   */
  deleteSound(): Promise<void> {
    return this.turn(async () => {
      if (!this.path || this.dirty || this.unsavedSound || this.readOnly || this.again) {
        throw new DocError('not-possible')
      }
      const all = await this.host.folders.list()
      if (all.some(({ note }) => this.isAdded(note))) throw new DocError('not-possible')
      const goOn = await this.hearing.pause()
      try {
        const conflict = await this.lookAtFile()
        if (conflict) throw new DocError(conflict)
        await this.write(removeSound(this.saved), this.ownFile())
      } catch (error) {
        goOn()
        throw error
      }
      if (this.opened?.archive.entries.some(({ name }) => name.startsWith('audio/'))) {
        throw new DocError('not-written')
      }
      this.emit('reloaded')
    })
  }

  /**
   * [Discard] after a recording. Only the one that is meant goes, and only while
   * nothing was recorded since; a note it was added to stays. Returns whether
   * there still is a note.
   */
  discardRecording(session: string): Promise<boolean> {
    return this.turn(async () => {
      const newest = last(this.added) ?? this.root
      if (newest?.name !== session) throw new DocError('not-possible')
      const { folders } = this.host
      const goOn = await this.hearing.pause()
      try {
        if (newest === this.root) {
          await folders.discard(session)
          this.root = this.work = null
          this.texts = []
          this.undecided = false
          return false
        }
        await this.rescueChanges(newest)
        // What is in the file is known, also when it cannot be read right now.
        const { path, opened, stamp } = this
        const from = path && opened && stamp ? { path, disk: { opened, stamp } } : null
        const left = await this.build(from ?? { root: this.root! }, session)
        await folders.discard(session)
        await this.become(left)
      } catch (error) {
        goOn()
        throw error
      }
      this.undecided = false
      this.emit('reloaded')
      this.goOn()
      return true
    })
  }

  /** What a person changed before the newest recording does not go with it. */
  private async rescueChanges({ name, note }: WorkFolder): Promise<void> {
    const { folders } = this.host
    const draft = await folders.readDraft(name)
    if (!draft || draft.own) return
    const from = fromMs({ name, note })
    const before = { ...changesBefore(draft, from), madeOn: draft.madeOn }
    if (saysTheSame(before, cutAfter(this.saved, from))) return
    const older = this.added[this.added.length - 2] ?? last(this.texts)
    if (older) return folders.writeDraft(older.name, before)
    const { id, language } = note
    await giveBack(folders, { id, language, path: this.path! }, before)
  }

  /** A recording that was added to this note has ended: takes it in. */
  reload(): Promise<void> {
    return this.turn(async () => {
      const goOn = await this.hearing.pause()
      try {
        await this.become(await this.build(this.path ? { path: this.path } : { root: this.root! }))
      } catch (error) {
        goOn()
        throw error
      }
      this.emit('reloaded')
    })
  }

  /** The file was renamed inside the app. */
  renamed(path: string): Promise<void> {
    return this.turn(async () => {
      const goOn = await this.hearing.pause()
      try {
        const disk = await this.files.read(path)
        // Somebody else's version is still not ours under another name.
        const isOurs = this.opened !== null && sameParts(disk.opened, this.opened)
        await this.pointAdded(path, (known) =>
          isOurs && sameStamp(known.fileStamp, this.stamp)
            ? { ...known, fileStamp: disk.stamp }
            : known,
        )
        for (const folder of this.folders()) {
          if (folder.note.savedPath === null) continue
          folder.note = { ...folder.note, savedPath: path }
          await this.host.folders.writeNote(folder.name, folder.note)
        }
        this.path = path
        if (isOurs) [this.opened, this.stamp] = [disk.opened, disk.stamp]
      } finally {
        goOn()
      }
    })
  }

  /**
   * The tab is closed. Changes that were not saved go, unless `keepDrafts`; the
   * text that was heard goes into the file.
   */
  close({ keepDrafts = false } = {}): Promise<void> {
    this.shown = false
    return this.turn(async () => {
      await this.hearing.pause()
      if (keepDrafts) return
      this.dirty = false
      await this.removeDrafts()
      await this.keepText()
      const { work } = this
      if (work?.note.kind === 'transcribe' && !this.heard && !this.again && !this.unadopted) {
        await this.host.folders.removeText(work.name)
      }
    })
  }

  /** Puts what was heard into the file. With sound that is not saved yet it stays in its folder. */
  private async keepText(): Promise<void> {
    if (!this.path || this.dirty || this.edited || this.readOnly || this.unsavedSound) return
    // Its times are guesses. Written down they would pass for right.
    if (this.notMeasured) return
    const next = withStopped(this.saved, this.stopped)
    if (next === this.opened?.note) return this.forgetText()
    const goOn = await this.hearing.pause()
    try {
      // Somebody else's version is not written over; the folder still has the text.
      if (!(await this.lookAtFile())) await this.write(next, this.ownFile())
    } catch {
      // A file that cannot be written now is written the next time.
    } finally {
      goOn()
    }
  }

  /** The file has all that was heard, so it is not kept beside it, but for the voices while they are needed. */
  private async forgetText(): Promise<void> {
    const { work, heard } = this
    if (!work || !heard || work.note.kind !== 'transcribe' || this.again || this.unadopted) return
    if (this.saved.transcript.state !== 'done') return
    if (this.notCompared) return this.keepOnlyVoices(work, heard)
    this.dropHeard()
    this.texts = this.texts.filter((one) => one !== work)
    await this.host.folders.removeText(work.name).catch(() => {})
  }

  private dropHeard(): void {
    const { heard } = this
    // Its text was undone, before anybody knew which of its voices are one person.
    if (heard && !hasTextOf(this.saved, heard)) this.putAside(heard)
    this.work = this.heard = null
  }

  private async keepOnlyVoices(work: WorkFolder, heard: Heard): Promise<void> {
    const { run, fromMs, stretches } = heard
    if (work.note.voices?.run !== run) {
      work.note = { ...work.note, voices: { run, fromMs, stretches: stretches ?? [] } }
      await this.host.folders.writeNote(work.name, work.note)
    }
    await this.host.folders.removeHeard(work.name, 'heard.json')
  }

  private ownFile(): Target {
    return { path: this.path!, base: this.opened, expected: this.stamp }
  }

  private async write(note: VoiceNote, target: Target): Promise<void> {
    this.writing = true
    try {
      await this.writeInto(note, target)
    } finally {
      this.writing = false
    }
  }

  private async writeInto(
    note: VoiceNote,
    { path, base, expected, mayWriteInto = false, tookRedo = false }: Target,
  ): Promise<void> {
    const { folders } = this.host
    await this.files.write({ path, note, base, sounds: this.outside, expected, mayWriteInto })
    const disk = await this.files.read(path)
    if (!(await this.files.holdsSound(disk.opened, this.outside))) throw new DocError('not-written')

    // From here on the file is the note. First the recordings that are added to it:
    // when the app dies now, they are found in the file, and not added once more.
    const contents = this.files.contentsOf(disk.opened)
    await this.pointAdded(path, () => ({ fileStamp: disk.stamp, contents }))
    const all = this.folders()
    const unfinished = disk.opened.note.transcript.state !== 'done'
    if (tookRedo) this.takeRedo()
    await this.adopt(disk.opened).catch(() => {})
    this.path = path
    this.opened = disk.opened
    this.stamp = disk.stamp
    this.saved = disk.opened.note
    this.edited = this.madeOn = null
    const keepText =
      (unfinished && this.heard !== null) ||
      this.again ||
      this.unadopted !== null ||
      this.notCompared
    this.notMeasured = false
    this.outside = new Map()
    this.root = this.ownId = null
    this.added = []
    const { work } = this
    if (!keepText) this.dropHeard()
    this.texts = this.work ? [this.work] : []
    // The note is saved. A folder another program holds is tidied the next time the
    // note is opened; that is no reason to call the save a failure.
    const { id } = disk.opened.note.manifest
    for (const { name } of all) {
      await folders.removeDraft(name).catch(() => {})
      if (this.unread.has(name)) continue
      await folders.soundIsSaved(name, path, keepText && name === work?.name, id).catch(() => {})
    }
    if (keepText && work) {
      work.note = (await folders.readNote(work.name).catch(() => null)) ?? work.note
      if (this.notCompared) await this.forgetText().catch(() => {})
    }
  }

  /** What older sound is read from now: somebody may have replaced the file since it was read. */
  private async baseNow(): Promise<OpenedNote | null> {
    const { opened, path } = this
    if (!opened || !path) return opened
    const stamp = await this.files.stampOf(path).catch(() => 'unknown' as const)
    if (stamp !== 'unknown' && sameStamp(stamp, this.stamp)) return opened
    // A file that cannot be looked at is not a file without the sound: what can be read of it counts
    // (a phone reads its own copy), and without that the save fails and says so.
    const read = this.files.read(path)
    const now = (await (stamp === 'unknown' ? read : read.catch(() => null)))?.opened
    if (!now) return { ...opened, archive: { source: bytesSource(new Uint8Array(0)), entries: [] } }
    const before = opened.archive.entries
    const entries = now.archive.entries.filter(({ name, header }) =>
      before.some(
        (old) =>
          old.name === name && old.header.crc === header.crc && old.header.size === header.size,
      ),
    )
    return { ...opened, archive: { source: now.archive.source, entries } }
  }

  /** A recording is added to this note: it runs, or waits to be saved. */
  private isAdded({ id, base }: FolderNote): boolean {
    if (!base) return false
    if ('sessionId' in base) return base.sessionId === this.root?.name
    return (
      this.path !== null && id === this.saved.manifest.id && this.files.isSame(base.path, this.path)
    )
  }

  /** The recordings that are added to this note follow it to its place, and to the state of its file. */
  private async pointAdded(path: string, stateFor: (known: FileState) => FileState): Promise<void> {
    const { folders } = this.host
    const names = await folders.names().catch(() => this.added.map(({ name }) => name))
    for (const name of names) {
      const own = this.added.find((folder) => folder.name === name)
      // One that another program holds is none of ours, as nearly always.
      const note = own?.note ?? (await folders.readNote(name).catch(() => null))
      if (!note?.base || !this.isAdded(note)) continue
      const { appendFromMs } = note.base
      const known = 'path' in note.base ? note.base : { fileStamp: this.stamp ?? NEVER }
      const { fileStamp, contents } = stateFor(known)
      const base = { path, fileStamp, ...(contents && { contents }), appendFromMs }
      const pointed: FolderNote = { ...note, id: this.saved.manifest.id, base }
      try {
        await folders.writeNote(name, pointed)
      } catch {
        continue
      }
      if (own) own.note = pointed
    }
  }

  private folders(): WorkFolder[] {
    const all = [this.root, ...this.texts, ...this.added, this.work].filter((one) => one !== null)
    return [...new Map(all.map((folder) => [folder.name, folder])).values()]
  }

  private async workFolder(): Promise<WorkFolder> {
    if (this.work) return this.work
    this.making ??= this.makeFolder().finally(() => (this.making = null))
    return this.making
  }

  private async makeFolder(): Promise<WorkFolder> {
    const { id, language } = this.saved.manifest
    const note: FolderNote = {
      id,
      kind: 'transcribe',
      language,
      createdAt: new Date().toISOString(),
      savedPath: this.path,
    }
    const made = { name: await this.host.folders.create(note), note }
    this.texts.push(made)
    return (this.work = made)
  }

  /** One thing after the other: two of them must never write the file or a folder at once. */
  private turn<T>(work: () => T | Promise<T>): Promise<T> {
    const done = this.last.then(work)
    this.last = done.catch(() => {})
    return done
  }
}

/** The note file a folder belongs to, if it belongs to one. */
const pathOf = ({ base, savedPath }: FolderNote): string | null =>
  base ? ('path' in base ? base.path : null) : savedPath

/** What was heard into this folder counts its times from the note, and the folder is opened alone; or the
 * other way round. Its words would stand where other sound is. */
const countsOtherwise = ({ note }: WorkFolder, isAlone: boolean): boolean =>
  note.base !== undefined && (note.heardAlone ?? false) !== isAlone

const fromMs = ({ note }: WorkFolder): number => note.base?.appendFromMs ?? 0

/** An Opus file with nothing but its head is no bigger. */
const BARE_OPUS_BYTES = 4_096

/** Whole Ogg pages of the head of Opus (`OpusHead`, `OpusTags`), and nothing else. */
export function isBareOpus(bytes: Uint8Array): boolean {
  const text = (at: number, length: number) =>
    String.fromCharCode(...bytes.subarray(at, at + length))
  let at = 0
  let isHead = false
  while (at < bytes.length) {
    if (at + 27 > bytes.length || text(at, 4) !== 'OggS') return false
    const segments = bytes[at + 26]!
    const body = at + 27 + segments
    if (body > bytes.length) return false
    const length = bytes.subarray(at + 27, body).reduce((sum, lacing) => sum + lacing, 0)
    const continued = (bytes[at + 5]! & 1) === 1
    // Tags may go on in a page of their own.
    isHead = ['OpusHead', 'OpusTags'].includes(text(body, 8)) || (continued && isHead)
    if (!isHead || body + length > bytes.length) return false
    at = body + length
  }
  return true
}

/** A note is opened this many times with the question which voices are one person, if no answer comes. */
const MOST_OPENINGS = 3

/** What was heard of a note whose file has the text: the voices, when they are still to be compared. */
function voicesOf(work: WorkFolder | null, { manifest, transcript }: VoiceNote): Heard | null {
  const voices = work?.note.voices
  if (!voices || transcript.state !== 'done') return null
  return { ...voices, models: manifest.models, alike: null, pieces: [], nextMs: transcript.nextMs }
}

/** What is known of a note file that a recording is added to. */
type FileState = Pick<Extract<Base, { path: string }>, 'fileStamp' | 'contents'>
const NEVER: FileStamp = { size: -1, mtimeMs: 0 }
