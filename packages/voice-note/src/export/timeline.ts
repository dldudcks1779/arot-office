/**
 * What a note says, in the order it was said. Everything that becomes text is
 * made from this, so ids, file names and model names of a note have no way out.
 */

import type { GapReason, Transcript, VoiceNote } from '../model/types'
import { speakerNumbers } from '../ops/speakers'
import type { TableLabels } from './table'

/** The words only the app can know, in the language of its screen. */
export interface ExportLabels {
  title: string
  /** The shown name of a speaker nobody named, such as "Speaker 1". */
  speaker: (number: number) => string
  /** Such as "3 minutes missing (call)". The reason is null when this version does not know it. */
  gap: (lengthMs: number, reason: GapReason | null) => string
  /** Stands over the marks and memos. */
  itemsHeading: string
  mark: string
  memo: string
  table: TableLabels
}

/** What a person can leave out of a document. */
export interface ExportChoice {
  speakers: boolean
  times: boolean
  /** Marks and memos. */
  items: boolean
}

export type TimelineEntry =
  | { kind: 'turn'; id: string; atMs: number; endMs: number; speaker: string; text: string }
  /** `text` is all of it in one line; a person may have written several. */
  | { kind: 'mark' | 'memo'; atMs: number; text: string; lines: readonly string[] }
  | { kind: 'gap'; atMs: number; text: string }

const GAP_REASONS: Record<GapReason, true> = {
  pause: true,
  call: true,
  microphone: true,
  sleep: true,
  recorder: true,
  system: true,
  append: true,
}

const knownReason = (reason: string): GapReason | null =>
  Object.prototype.hasOwnProperty.call(GAP_REASONS, reason) ? (reason as GapReason) : null

/** One line, without the characters that a Word document cannot hold. */
export const oneLine = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}\p{Cs}\ufffe\uffff]/gu, '')
    .trim()

/** The name shown for everybody who speaks or is listed, by speaker id, in the order of their numbers. */
export function speakerNames(
  transcript: Transcript,
  labels: Pick<ExportLabels, 'speaker'>,
): Map<string, string> {
  const given = new Map(transcript.speakers.map(({ id, name }) => [id, oneLine(name ?? '')]))
  return new Map(
    [...speakerNumbers(transcript)].map(([id, number]) => [
      id,
      given.get(id) || oneLine(labels.speaker(number)),
    ]),
  )
}

/** Turns and memos without text are left out. At one moment a mark comes first, then the break. */
export function timelineOf(
  { transcript, notes }: VoiceNote,
  labels: Pick<ExportLabels, 'speaker' | 'gap'>,
): TimelineEntry[] {
  const names = speakerNames(transcript, labels)
  const entries: TimelineEntry[] = []
  for (const { kind, atMs, text } of notes.items) {
    const lines = text
      .split(/[\r\n\u2028\u2029]+/)
      .map(oneLine)
      .filter(Boolean)
    entries.push({ kind, atMs, text: lines.join(' '), lines })
  }
  for (const { atMs, lengthMs, reason } of notes.gaps) {
    entries.push({ kind: 'gap', atMs, text: oneLine(labels.gap(lengthMs, knownReason(reason))) })
  }
  for (const { id, startMs, endMs, speaker, text } of transcript.turns) {
    const name = names.get(speaker)!
    entries.push({ kind: 'turn', id, atMs: startMs, endMs, speaker: name, text: oneLine(text) })
  }
  return entries
    .filter((entry) => entry.text !== '' || entry.kind === 'mark')
    .sort((a, b) => a.atMs - b.atMs)
}

/** `mm:ss`, and `h:mm:ss` from one hour on. */
export function formatNoteTime(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  const two = (value: number) => String(value).padStart(2, '0')
  const minutes = Math.floor(seconds / 60)
  const clock = `${two(minutes % 60)}:${two(seconds % 60)}`
  return minutes < 60 ? clock : `${Math.floor(minutes / 60)}:${clock}`
}
