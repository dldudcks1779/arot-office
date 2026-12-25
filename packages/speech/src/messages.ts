/** What a job says to the process that hears (host/run.mjs), and what it answers. */
import type { HeardText, Stretch } from '@genoffice/voice-note'

/** One file of a sound, or a part of a file. */
export interface Sound {
  path: string
  /** Where it begins in the whole. */
  startMs: number
  durationMs: number
  /** The first of its bytes in the file and how many there are: a sound inside a note. */
  at?: number
  length?: number
  /** Bare 16 kHz mono little-endian numbers. Anything else is read through `ieum-voice-tool`. */
  raw?: 's16' | 'f32'
}

/** A part of the sound, in its own time. */
export interface Span {
  startMs: number
  endMs: number
}

export interface Task {
  step: 'voices' | 'words' | 'alike'
  kit: string
  model: string
  threads: number
  /** How many pieces the step `words` hears at once. */
  atOnce: number
  tool: string
  sounds: Sound[]
  durationMs: number
  fromMs: number
  gaps: number[]
  /**
   * More sound is still to come. The step `words` then hears only pieces that none of it
   * can change, and `voices` keeps what it has for the next task it is sent.
   */
  grows?: boolean
  /** Null: the engine finds out. */
  language: string | null
  /** For the step `alike`: pairs of voices, and the clips of each voice, put together from parts. */
  alike?: { pairs: [number, number][]; clips: Record<number, Span[][]>; pauseMs: number }
}

/** What is to be done; `Hosts` adds how much of the computer it may take when it starts. */
export type Work = Omit<Task, 'threads' | 'atOnce'>

/**
 * Two voices that were heard side by side: how many milliseconds went to each
 * voice of that short sound, `[its number, ms]`.
 */
export interface Comparison {
  kind: 'compared'
  /** The place in `alike.pairs`. */
  pair: number
  a: [number, number][]
  b: [number, number][]
}

export type Message =
  | { kind: 'progress'; atMs: number }
  | { kind: 'voices'; stretches: Stretch[] }
  | HeardText
  | Comparison
  | { kind: 'end' }
  /** `why` is a short name, never a path or words of the sound. */
  | { kind: 'error'; code: 'model' | 'sound' | 'engine'; why: string }
