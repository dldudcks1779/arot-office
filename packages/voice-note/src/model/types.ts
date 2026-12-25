/**
 * The three JSON files of a `.voicenote`, as they are on disk.
 *
 * Every time is a whole number of milliseconds of note time: only recorded
 * sound counts, pauses and breaks do not. Objects read from a file may carry
 * keys this version does not know. They stay on the object and are written
 * back, so change these objects by spreading them, never by listing the keys.
 */

export interface ModelRef {
  file: string
  sha256: string
}

export interface AudioSegment {
  /** The ZIP entry that holds the bytes, such as `audio/0001.opus`. */
  file: string
  startMs: number
  durationMs: number
  source: 'recorded' | 'imported'
  originalName?: string
}

export interface Manifest {
  format: 'voicenote'
  version: number
  id: string
  /** ISO 8601. */
  createdAt: string
  durationMs: number
  /** `auto` or a language code. */
  language: string
  audio: readonly AudioSegment[]
  soundRemoved: boolean
  models: { transcribe: ModelRef | null; diarize: ModelRef | null }
}

/** `partial` goes on by itself when the note opens; `stopped` waits for the person. */
export type TranscriptState = 'none' | 'partial' | 'stopped' | 'done'

export interface Speaker {
  id: string
  /** Null until a person names them. The shown "Speaker 1" is never stored. */
  name: string | null
}

export interface Word {
  text: string
  startMs: number
  endMs: number
}

export interface Turn {
  id: string
  speaker: string
  startMs: number
  endMs: number
  text: string
  words: readonly Word[]
  /** A person changed this turn, so later engine results must leave it alone. */
  edited: boolean
  overlap: boolean
}

export interface Lane {
  speaker: string
  startMs: number
  endMs: number
}

export interface Transcript {
  version: number
  state: TranscriptState
  nextMs: number
  speakers: readonly Speaker[]
  turns: readonly Turn[]
  lanes: readonly Lane[]
  /**
   * Speakers who sound like one person, as groups of ids, whoever spoke most
   * first. Only a suggestion: a group goes when the person answers. Missing when
   * there is none. Read it through `alikeGroups`.
   */
  alike?: readonly (readonly string[])[]
  /** Pairs of speakers a person said are two people. They are not asked about again. */
  notAlike?: readonly (readonly [string, string])[]
  /** The results (`run`) whose suggestion was taken in, so that none is made twice. */
  alikeRuns?: readonly string[]
}

export interface NoteItem {
  id: string
  kind: 'mark' | 'memo'
  atMs: number
  text: string
}

export type GapReason = 'pause' | 'call' | 'microphone' | 'sleep' | 'recorder' | 'system' | 'append'

export interface Gap {
  atMs: number
  lengthMs: number
  /** A reason this version does not know is kept as it was written. */
  reason: GapReason | (string & Record<never, never>)
}

export interface Notes {
  version: number
  items: readonly NoteItem[]
  gaps: readonly Gap[]
}

/** A whole note without its sound bytes. Never changed in place. */
export interface VoiceNote {
  readonly manifest: Manifest
  readonly transcript: Transcript
  readonly notes: Notes
}
