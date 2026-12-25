/**
 * What an open note needs from the app it runs in. The desktop app answers with
 * Node, the phone through its bridge; the rules in this folder are the same.
 */
import type { ByteSource } from '../file/bytes'
import type { OpenedNote } from '../file/read-note'
import type { Heard, HeardRecord, Stretch } from '../merge/heard'
import type { AudioSegment, Manifest, NoteItem, Notes, Transcript, VoiceNote } from '../model/types'

// ---- work folders ---------------------------------------------------------------

/** The size and time of a note file, to tell that somebody else changed it. */
export interface FileStamp {
  size: number
  mtimeMs: number
}

/** The note a recording was added to: a file, or the folder of one that has no file yet. */
export type Base =
  | {
      path: string
      fileStamp: FileStamp
      /** What was in the file (`contentsOf`): a file that only got another time is the same one. */
      contents?: string
      appendFromMs: number
    }
  | { sessionId: string; appendFromMs: number }

/** `note.json` of a work folder. */
export interface FolderNote {
  /** of the note, not of the folder */
  id: string
  /**
   * `append` is sound recorded onto the end of another note. `transcribe` holds
   * text of a note that is saved; its sound is in the note file.
   */
  kind: 'recording' | 'import' | 'append' | 'transcribe'
  language: string
  createdAt: string
  savedPath: string | null
  /** only for `append` */
  base?: Base
  /** The sound of an opened file. What was recorded is listed in `session.json`. */
  audio?: readonly { file: string; durationMs: number; originalName?: string }[]
  /** The writing down does not go on by itself: the person stopped it, or it ended the app. */
  stopped?: boolean
  /**
   * What is needed to find out which voices are one person, once the note file
   * has the text. `heard.json` is gone then: no text lies beside a saved note.
   */
  voices?: { run: string; fromMs: number; stretches: readonly Stretch[] }
  /**
   * Some sound of it could not be read, and is in no note. It stays until a person deletes it
   * (`NoteDoc.lookForUnread`).
   */
  unread?: true
  /**
   * Only for `append`: `heard.json` was heard while this recording stood alone, so its
   * times count from the beginning of this recording and not of the note.
   */
  heardAlone?: true
  /** In how many openings of the note that was begun. */
  comparedIn?: number
  /** The folder is being deleted. What a crash left of it is deleted at the next start. */
  gone?: boolean
}

export interface WorkFolder {
  name: string
  note: FolderNote
}

/** Everything of a note a person can change. Its sound and its breaks are not among it. */
export interface NoteText {
  language: string
  models: Manifest['models']
  transcript: Transcript
  notes: Notes
}

/** What a person changed and has not saved. */
export type Draft = NoteText

export interface KeptDraft extends Draft {
  /** What was in the note file when the changes began (`contentsOf`). Null: there was no file. */
  madeOn: string | null
  /**
   * Only what was changed in the recording of this folder, with times that count
   * from its beginning. Otherwise it is the whole note up to this recording.
   */
  own?: boolean
}

export type HeardFile = 'heard.json' | 'redo.json'

/** Every way to delete sound is a function of its own, and there are no others. */
export interface Folders {
  create(note: FolderNote): Promise<string>
  list(): Promise<WorkFolder[]>
  names(): Promise<string[]>
  /** Null for a folder that is none of ours or is being deleted. */
  readNote(name: string): Promise<FolderNote | null>
  writeNote(name: string, note: FolderNote): void | Promise<void>
  readItems(name: string): Promise<NoteItem[]>
  readHeard(name: string, file: HeardFile): Promise<Heard | null>
  addHeard(name: string, file: HeardFile, record: HeardRecord): Promise<void>
  removeHeard(name: string, file: HeardFile): Promise<void>
  /**
   * `redo.json` becomes `heard.json`, in its place: the text heard again is the
   * note's text now. Only asked for once the note file has a whole text, because
   * what `heard.json` said is gone after it. Without it, which voices are one person is asked before the
   * words of a redo, as there is no later chance.
   */
  adoptRedo?(name: string): Promise<void>
  readDraft(name: string): Promise<KeptDraft | null>
  writeDraft(name: string, draft: KeptDraft): Promise<void>
  removeDraft(name: string): Promise<void>
  /** How much room the sound takes. */
  soundBytes(name: string): Promise<number>
  /** The files of `audio`, as `audio/<name>`, with their sizes. */
  soundFiles(name: string): Promise<readonly { file: string; size: number }[]>
  /** The length of a recording that ended as it should; any other has to be measured first. */
  finishedLength(name: string): Promise<number | null>
  /** `session.json` as the recorder left it, for `endOf`. Null when there is none. */
  readSession(name: string): Promise<string | null>
  /** Deletes a folder with its sound because the person said so. */
  discard(name: string): Promise<void>
  /** The sound is in the note file, which was read back and compared. */
  soundIsSaved(name: string, path: string, keepText: boolean, id?: string): Promise<void>
  /** Deletes a folder that holds no sound, only text its note file has by now. */
  removeText(name: string): Promise<void>
}

// ---- note files -----------------------------------------------------------------

/** A sound in a file, or in a part of one. */
export interface SoundPlace {
  path: string
  at?: number
  length?: number
}

/** A sound that is in no note file: its bytes, and where they lie. */
export interface OutsideSound extends ByteSource {
  readonly path: string
}

export interface NoteOnDisk {
  opened: OpenedNote
  stamp: FileStamp
}

export interface WriteOrder<Outside extends OutsideSound = OutsideSound> {
  path: string
  note: VoiceNote
  base: OpenedNote | null
  /** sound that is not in `base`, by its name in the note */
  sounds: ReadonlyMap<string, Outside>
  /** The file that is to be replaced, or null for none. Any other stays as it is. */
  expected: FileStamp | null
  /**
   * A person wants it written also where a file cannot be replaced in one step.
   * Never done to a file with sound: this may be the only place that holds it.
   */
  mayWriteInto?: boolean
}

/** The note files. What a `path` looks like is the app's own business. */
export interface NoteFiles {
  exists(path: string): boolean | Promise<boolean>
  isSame(a: string, b: string): boolean
  /** The name of the file without where it lies. */
  nameOf(path: string): string
  /** `null` when there is no file. Not being able to look is an error. */
  stampOf(path: string): Promise<FileStamp | null>
  read(path: string): Promise<NoteOnDisk>
  /** Writes the whole file or leaves the old one; a `DocError` says why. */
  write(order: WriteOrder): Promise<void>
  /** The same for two files with the same things in them, whatever their time. Tells nothing about them. */
  contentsOf(opened: OpenedNote): string
  /** A sound of a work folder. */
  sound(folder: string, file: string): Promise<OutsideSound>
  /**
   * Whether the note file holds every one of these sounds, byte for byte. Only
   * after this may the ones outside of it go.
   */
  holdsSound(opened: OpenedNote, sounds: ReadonlyMap<string, OutsideSound>): Promise<boolean>
  /** The names under which the note already holds these sounds, or null unless it holds them all. */
  findSounds(opened: OpenedNote, sounds: readonly OutsideSound[]): Promise<string[] | null>
}

/** What `session.json` says once nobody records in the folder any more. */
export interface FinishedSession {
  startedAt: string
  durationMs: number
  audio: { file: string; startMs: number; durationMs: number }[]
  gaps: { atMs: number; lengthMs: number; reason: string }[]
  finishReason?: string
}

/** Reads and measures sound. */
export interface SoundTool {
  /** Ends whatever state a folder was left in, with lengths measured from its sound. */
  recover(folder: string, heldForMs?: number): Promise<FinishedSession>
  measure(sounds: readonly SoundPlace[]): Promise<number[]>
  /** The folder is being recorded in, or somebody looks at it. */
  isHeld(error: unknown): boolean
}

// ---- hearing --------------------------------------------------------------------

/** A sound of a note as the engine reads it. */
export interface SoundToHear extends SoundPlace {
  /** Where it begins in the whole. */
  startMs: number
  durationMs: number
  /** Bare 16 kHz mono little-endian numbers; anything else is a sound file. */
  raw?: 's16' | 'f32'
}

export interface HearingOrder {
  /** The work folder and the file in it where what is heard is put. */
  folder: string
  file: HeardFile
  sounds: readonly SoundToHear[]
  durationMs: number
  /** The times at which the recording was interrupted. Nothing is heard across them. */
  gaps: readonly number[]
  language: string
  /** Where the words begin, or go on. */
  fromMs: number
  /** What an earlier run already gave: nothing, the `start` record, or the voices as well. */
  known: 'nothing' | 'start' | 'voices'
  /**
   * Whether to find out which voices are one person. `only` is a run of its own
   * after a text that is complete. `first` is before the words, for a text that
   * is not shown before all of it is there and then taken over in one step.
   */
  alike?: 'first' | 'only'
  /** For `alike`: the voices an earlier run found. */
  stretches?: readonly Stretch[]
}

/** `Code`: the names the app's engine gives its failures. */
export type NoteHearing<Code extends string = string> =
  /**
   * Nothing is left to write down, or it waits for what the person says.
   * `comparing`: it is being looked whether two voices are one person, which
   * nobody has to wait for or know about.
   */
  | { kind: 'idle'; comparing?: true }
  /** this device cannot write down speech */
  | { kind: 'no-engine' }
  /** the models have to be fetched first: ask the person */
  | { kind: 'no-models' }
  /** `ahead` others come first, notes and videos of the whole app */
  | { kind: 'waiting'; ahead: number; again: boolean }
  | { kind: 'hearing'; step: 'voices' | 'words'; atMs: number; again: boolean }
  /** the person stopped it: offer to go on */
  | { kind: 'stopped' }
  | { kind: 'failed'; code: Code }

export interface HearingTold {
  signal: AbortSignal
  /** How many are ahead in the line. 0: it has begun. */
  onPlace(ahead: number): void
  onProgress(progress: { step: 'voices' | 'words' | 'alike'; atMs: number }): void
  /** Takes each record as it comes, in order; the next one waits until it has been put away. */
  onRecord(record: HeardRecord): Promise<void>
}

/** The speech engine, with one line for the whole app. */
export interface Hearer<Code extends string = string> {
  /** Why nothing can be heard now, or null. */
  cannot(): Promise<'no-engine' | 'no-models' | null>
  /** It does not know the orders with `alike`: they are not given then. */
  cannotCompare?: true
  hear(order: HearingOrder, told: HearingTold): Promise<void>
  whatFailed(error: unknown): NoteHearing<Code>
  /**
   * After this end it does not go on by itself when the note is opened again, as after [Stop]: sound
   * that ends the whole app would do so at every opening, and the note could never be read.
   */
  isFinal?(state: NoteHearing<Code>): boolean
}

// ---- all of it ------------------------------------------------------------------

export interface NoteHost<Code extends string = string> {
  folders: Folders
  files: NoteFiles
  tool: SoundTool
  hearer: Hearer<Code>
  /** A recording is being written there; the folder is not ours to read yet. */
  isLive(folder: string): boolean
  /**
   * An opened sound file as the engine can read it. What was recorded needs no
   * such step. A decoded copy lies in `folder` and goes with it. Whoever closes
   * or saves the note waits for it, so it ends when `signal` says so.
   */
  soundForEngine(
    sound: { segment: AudioSegment; place: Required<SoundPlace> },
    folder: string,
    signal: AbortSignal,
  ): Promise<SoundPlace & Pick<SoundToHear, 'raw'>>
  /** Nothing of the note is left to hear: what was decoded for it into `folder` may go. */
  soundIsHeard?(folder: string): Promise<void>
}
