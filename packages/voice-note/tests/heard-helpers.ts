import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import {
  addRecord,
  createNote,
  heardStart,
  withHeard,
  type Gap,
  type Heard,
  type HeardRecord,
  type HeardText,
  type HeardVoices,
  type Turn,
  type VoiceNote,
} from '../src/index'

/** `what@startMs-endMs`, separated by spaces. */
export function spans(line: string): { what: string; startMs: number; endMs: number }[] {
  return [...line.matchAll(/(\S+)@(\d+)-(\d+)/g)].map(([, what, from, to]) => ({
    what: what!,
    startMs: Number(from),
    endMs: Number(to),
  }))
}

export const MODELS = { transcribe: { file: 't.gguf', sha256: 'aa' }, diarize: null }

export const start = (run: string, fromMs = 0): HeardRecord => ({
  ...heardStart(fromMs, MODELS),
  run,
})

export const voices = (line: string): HeardVoices => ({
  kind: 'voices',
  stretches: spans(line).map(({ what, ...time }) => ({ voice: Number(what), ...time })),
})

export function piece(startMs: number, endMs: number, line: string): HeardText {
  const words = spans(line).map(({ what, ...time }) => ({ text: what, ...time }))
  return { kind: 'piece', startMs, endMs, text: words.map(({ text }) => text).join(' '), words }
}

export function heardFrom(records: readonly HeardRecord[]): Heard {
  return records.reduce<Heard | null>((heard, record) => addRecord(heard, record), null)!
}

export const recording = (durationMs: number, gaps: readonly Gap[] = []): VoiceNote =>
  createNote({
    segments: [{ file: 'audio/0001.opus', durationMs, source: 'recorded' }],
    createdAt: '2026-12-20T05:00:00.000Z',
    gaps,
  })

/** The note after each record, brought in one at a time. */
export function growing(note: VoiceNote, records: readonly HeardRecord[]): VoiceNote[] {
  let heard: Heard | null = null
  return records.map((record) => {
    heard = addRecord(heard, record)
    note = withHeard(note, heard!)
    return note
  })
}

/** `s1: text` for every turn, with the speakers called by the order they are listed in. */
export function lines({ transcript }: VoiceNote): string[] {
  const order = transcript.speakers.map(({ id }) => id)
  return transcript.turns.map(
    ({ speaker, text }) => `${String.fromCharCode(65 + order.indexOf(speaker))}: ${text}`,
  )
}

export const turnWith = (note: VoiceNote, text: string): Turn =>
  note.transcript.turns.find((turn) => turn.text.includes(text))!

export const allWords = (note: VoiceNote): string[] =>
  note.transcript.turns.flatMap((turn) => turn.words.map((word) => word.text))

export interface Conversation {
  durationMs: number
  spoken: string
  voices: string
  voicesOfFirst39100?: string
  pieces: { startMs: number; endMs: number; words: string }[]
}

export const conversations = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'fixtures/conversations.json'), 'utf8'),
) as Record<string, Conversation>

export const recordsOf = (name: string, run = 'run'): HeardRecord[] => {
  const { voices: line, pieces } = conversations[name]!
  return [
    start(run),
    voices(line),
    ...pieces.map(({ startMs, endMs, words }) => piece(startMs, endMs, words)),
  ]
}
