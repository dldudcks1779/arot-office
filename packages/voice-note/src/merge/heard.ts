/**
 * What the speech engine heard, apart from anything a person did to it.
 *
 * The desktop and the phone hand it over as records: one `start`, one `voices`
 * for the whole sound, then a `piece` for every stretch of sound that has been
 * written down. The desktop may have begun while the sound was still being
 * recorded; those pieces come before the voices, which need all of it. Anywhere
 * after the voices there may be one `alike`. The app
 * appends `heardLine(record)` to `heard.json` (or `redo.json`) and passes the
 * same record to `addRecord`, so what is on the screen is what a later
 * `parseHeard` of the file gives.
 *
 * The file is one JSON value per line and only ever grows. A line that was cut
 * off when the app died is left out, and the sound it stood for is heard again.
 */

import { readGroups } from '../model/alike'
import { newId } from '../model/ids'
import { isRecord } from '../model/parse'
import type { Manifest, Word } from '../model/types'
import { carryWords, isUnspaced } from '../ops/words'

/** One voice speaking. Every time is note time in milliseconds. */
export interface Stretch {
  /** The number the diarizer gave the voice. It means nothing outside this one result. */
  voice: number
  startMs: number
  endMs: number
}

export interface HeardStart {
  kind: 'start'
  version: 1
  /** Random. Speakers and turns made from this result carry it in their ids. */
  run: string
  /** Where the words begin: `transcript.nextMs` of the note the engine goes on with. */
  fromMs: number
  models: Manifest['models']
}

export interface HeardVoices {
  kind: 'voices'
  /** The whole sound of the note, also the part before `fromMs`. Empty when nobody speaks. */
  stretches: readonly Stretch[]
}

/**
 * The words of one finished piece of sound.
 *
 * A piece begins at `heard.nextMs` and also covers what was skipped as silence.
 * The last one ends exactly at the length of the note, whatever the decoder
 * measured: that is how the note knows that it is done.
 */
export interface HeardText {
  kind: 'piece'
  startMs: number
  endMs: number
  /** The engine's own text. It tells where spaces go and holds words the engine could not time. */
  text: string
  words: readonly Word[]
}

/**
 * Voices that turned out to be one person when they were heard side by side. A
 * result without it was not looked at, or not to the end.
 */
export interface HeardAlike {
  kind: 'alike'
  /** Numbers of voices, whoever spoke most first. Empty: no two are the same person. */
  groups: readonly (readonly number[])[]
}

export type HeardRecord = HeardStart | HeardVoices | HeardText | HeardAlike

export interface HeardWord extends Word {
  /** Written without a space after the word before it. */
  glued: boolean
}

export interface HeardPiece {
  startMs: number
  endMs: number
  words: readonly HeardWord[]
}

export interface Heard {
  run: string
  fromMs: number
  models: Manifest['models']
  /** Null until the voices are known; no text goes into a note before that. */
  stretches: readonly Stretch[] | null
  /** Voices that are one person. Null: not known. */
  alike: readonly (readonly number[])[] | null
  pieces: readonly HeardPiece[]
  /** Everything before this has been heard. The engine goes on here. */
  nextMs: number
  /** It took the place of a text (`withRedo`): it goes with no note but one that has its text. */
  isRedo?: true
}

export const heardStart = (fromMs: number, models: Manifest['models']): HeardStart => ({
  kind: 'start',
  version: 1,
  run: newId(),
  fromMs,
  models,
})

/** The line break in front keeps a torn line from swallowing the one that follows it. */
export const heardLine = (record: HeardRecord): string => `\n${JSON.stringify(record)}\n`

export function parseHeard(text: string): { heard: Heard | null; damaged: boolean } {
  let heard: Heard | null = null
  let damaged = false
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue
    let record: unknown = null
    try {
      record = JSON.parse(line)
    } catch {
      // Cut off when the app died.
    }
    const next = addRecord(heard, record)
    if (next === heard) damaged = true
    heard = next
  }
  return { heard, damaged }
}

/** Two pieces may be this far apart when the decoder and the note round differently. */
const ROUNDING_MS = 50

/**
 * Adds one record. One that does not fit changes nothing and the same object
 * comes back: a second `start`, `voices` or `alike`, a piece that was already
 * there, or one that would leave a hole before it.
 */
export function addRecord(heard: Heard | null, record: unknown): Heard | null {
  if (!isRecord(record)) return heard
  if (heard === null) {
    const { kind, version, run, fromMs, models } = record
    if (kind !== 'start' || version !== 1 || typeof run !== 'string' || run === '') return null
    if (!isTime(fromMs) || !isRecord(models)) return null
    const known = { transcribe: null, diarize: null, ...models } as Manifest['models']
    const at = Math.round(fromMs)
    const nothing = { stretches: null, alike: null, pieces: [] }
    return { run, fromMs: at, models: known, ...nothing, nextMs: at }
  }
  if (record.kind === 'voices' && heard.stretches === null && Array.isArray(record.stretches)) {
    return { ...heard, stretches: readStretches(record.stretches) }
  }
  if (record.kind === 'alike' && heard.alike === null && Array.isArray(record.groups)) {
    if (heard.stretches === null) return heard
    const voices = new Set<unknown>(heard.stretches.map(({ voice }) => voice))
    const known = (voice: unknown) => (voices.has(voice) ? (voice as number) : null)
    return { ...heard, alike: readGroups(record.groups, known) }
  }
  const { kind, startMs, endMs, text, words } = record
  if (kind !== 'piece' || !isTime(startMs) || !isTime(endMs) || !Array.isArray(words)) return heard
  if (Math.abs(startMs - heard.nextMs) > ROUNDING_MS || endMs <= heard.nextMs) return heard
  const piece = { startMs: heard.nextMs, endMs: Math.round(endMs) }
  const timed = readWords(words, piece)
  const pieces = [...heard.pieces, { ...piece, words: asWritten(timed, text, piece) }]
  return { ...heard, pieces, nextMs: piece.endMs }
}

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

function readStretches(values: readonly unknown[]): Stretch[] {
  const out: Stretch[] = []
  for (const value of values) {
    if (!isRecord(value)) continue
    const { voice, startMs, endMs } = value
    if (!isTime(voice) || !isTime(startMs) || !isTime(endMs) || endMs <= startMs) continue
    out.push({ voice, startMs: Math.round(startMs), endMs: Math.round(endMs) })
  }
  return out.sort((a, b) => a.startMs - b.startMs)
}

/** Whole milliseconds inside the piece that never go back, in the order they were said. */
function readWords(values: readonly unknown[], piece: { startMs: number; endMs: number }): Word[] {
  const out: Word[] = []
  let after = piece.startMs
  for (const value of values) {
    if (!isRecord(value) || typeof value.text !== 'string') continue
    const text = value.text.trim()
    if (text === '') continue
    const inside = (ms: unknown) =>
      Math.min(piece.endMs, Math.max(after, isTime(ms) ? Math.round(ms) : after))
    const startMs = inside(value.startMs)
    out.push({ text, startMs, endMs: Math.max(startMs, inside(value.endMs)) })
    after = startMs
  }
  return out
}

const solid = (text: string): string => text.replace(/\s+/g, '')

/**
 * The words as the text writes them.
 *
 * When the engine cannot place the words of a passage it leaves them out, and
 * only the text has them; they get the time between their neighbours. For
 * languages without spaces every token comes as a word, so a full stop or half
 * of a Latin word is put back onto the word it belongs to.
 */
function asWritten(
  timed: readonly Word[],
  whole: unknown,
  piece: { startMs: number; endMs: number },
): HeardWord[] {
  const joined = timed.map((word) => word.text).join(' ')
  const text = typeof whole === 'string' && whole.trim() !== '' ? whole : joined
  const words =
    solid(joined) === solid(text)
      ? timed
      : carryWords({ ...WHOLE, ...piece, text: joined, words: timed }, text)
  const out: HeardWord[] = []
  let at = 0
  for (const word of words) {
    const start = skipSpaces(text, at)
    const glued = at > 0 && start === at
    at = start
    for (const character of solid(word.text)) at = skipSpaces(text, at) + character.length
    const before = out[out.length - 1]
    if (before !== undefined && glued && !startsWord(before.text, word.text)) {
      out[out.length - 1] = { ...before, text: before.text + word.text, endMs: word.endMs }
    } else {
      out.push({ text: word.text, startMs: word.startMs, endMs: word.endMs, glued })
    }
  }
  return out
}

/** `carryWords` takes a whole turn; only its text, words and times matter there. */
const WHOLE = { id: '', speaker: '', edited: false, overlap: false }

function skipSpaces(text: string, from: number): number {
  let at = from
  while (at < text.length && /\s/.test(text.charAt(at))) at++
  return at
}

const LETTER = /[\p{L}\p{N}]/u

/** Whether text that follows without a space is a word of its own. */
const startsWord = (before: string, text: string): boolean =>
  LETTER.test(text) && (isUnspaced(before.slice(-1)) || isUnspaced(text.slice(0, 1)))
