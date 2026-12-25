/**
 * The note as an AI reads it, and the check of what it wants to change.
 *
 * `noteTextForAi` is the only way text of a note goes to an AI, in the app or
 * through MCP. It holds the text, the shown names, times, marks, memos and
 * breaks, and nothing else of the note.
 */

import type { VoiceNote } from '../model/types'
import {
  formatNoteTime,
  oneLine,
  timelineOf,
  type ExportLabels,
  type TimelineEntry,
} from './timeline'
import { findTurn, turnRefs } from './turn-refs'

export type AiLabels = Omit<ExportLabels, 'title' | 'itemsHeading' | 'table'>

export interface AiTextRange {
  /** Only what is said from here on, with the turn that is being spoken at this moment. */
  fromMs?: number
  toMs?: number
  /** Ends the page before it gets longer, unless a single moment already is. */
  maxChars?: number
  /** Goes on after a page: the `nextMs` that came with it, with the same range. */
  nextMs?: number
}

export interface AiText {
  /**
   * One line each, in time order:
   * `[k3f9] 00:04 Name: text` a turn, with the reference an edit names it by,
   * `* 02:15 Memo: line / next line` or `* 02:15 Mark`, and `-- 3 minutes missing (call)`.
   */
  text: string
  /** Where the next page starts, or null after the last one. */
  nextMs: number | null
}

export function noteTextForAi(
  note: VoiceNote,
  labels: AiLabels,
  { fromMs = 0, toMs = Infinity, maxChars = Infinity, nextMs }: AiTextRange = {},
): AiText {
  const refs = turnRefs(note.transcript.turns)
  const isWanted = (entry: TimelineEntry) => {
    if (entry.atMs >= toMs) return false
    if (nextMs !== undefined) return entry.atMs >= nextMs
    return entry.atMs >= fromMs || (entry.kind === 'turn' && entry.endMs > fromMs)
  }
  const entries = timelineOf(note, labels).filter(isWanted)

  const lines: string[] = []
  let length = 0
  // A page ends between two moments, so that the time alone says where to go on.
  for (let i = 0; i < entries.length;) {
    const { atMs } = entries[i]!
    const moment: string[] = []
    for (; entries[i]?.atMs === atMs; i++) moment.push(lineOf(entries[i]!, refs, labels))
    length += moment.reduce((sum, line) => sum + line.length + 1, 0)
    if (lines.length > 0 && length - 1 > maxChars) return { text: lines.join('\n'), nextMs: atMs }
    lines.push(...moment)
  }
  return { text: lines.join('\n'), nextMs: null }
}

function lineOf(
  entry: TimelineEntry,
  refs: ReadonlyMap<string, string>,
  labels: Pick<ExportLabels, 'mark' | 'memo'>,
): string {
  if (entry.kind === 'gap') return `-- ${entry.text}`
  const time = formatNoteTime(entry.atMs)
  const [sign, who, text] =
    entry.kind === 'turn'
      ? [`[${refs.get(entry.id)}]`, entry.speaker, entry.text]
      : ['*', oneLine(labels[entry.kind]), entry.lines.join(' / ')]
  return `${sign} ${time} ${[who, text].filter(Boolean).join(': ')}`
}

/** A change an AI proposes: in the turn `ref`, the exact text `before` becomes `after`. */
export interface TurnEdit {
  ref: string
  before: string
  after: string
}

export type TurnEditRefusal =
  | 'no-such-turn'
  /** Also when a person changed the text after the AI read it. */
  | 'text-not-found'
  /** The text stands there more than once. More of it has to be quoted. */
  | 'not-unique'
  | 'overlaps'

/**
 * Checks proposed edits against the text as it is now. `texts` goes to
 * `replaceTurnTexts` as one step of undo. All edits are looked for in the text
 * the AI read, not in the result of the ones before them.
 */
export function checkTurnEdits(
  note: VoiceNote,
  edits: readonly TurnEdit[],
): { texts: Map<string, string>; refused: { edit: TurnEdit; reason: TurnEditRefusal }[] } {
  const { turns } = note.transcript
  const refs = turnRefs(turns)
  const changes = new Map<string, { start: number; end: number; after: string }[]>()
  const refused: { edit: TurnEdit; reason: TurnEditRefusal }[] = []
  for (const edit of edits) {
    const turn = findTurn(turns, refs, edit.ref)
    const places = turn ? placesOf(edit.before, turn.text) : []
    const [place] = places
    const taken = turn ? (changes.get(turn.id) ?? []) : []
    const reason =
      turn === undefined
        ? 'no-such-turn'
        : place === undefined
          ? 'text-not-found'
          : places.length > 1
            ? 'not-unique'
            : taken.some(({ start, end }) => place.start < end && start < place.end)
              ? 'overlaps'
              : null
    if (reason !== null) refused.push({ edit, reason })
    else changes.set(turn!.id, [...taken, { ...place!, after: edit.after.replace(/\s+/g, ' ') }])
  }

  const texts = new Map<string, string>()
  for (const { id, text } of turns) {
    const inTurn = changes.get(id)
    if (inTurn) texts.set(id, apply(text, inTurn))
  }
  return { texts, refused }
}

function apply(
  text: string,
  changes: readonly { start: number; end: number; after: string }[],
): string {
  let out = ''
  let at = 0
  for (const { start, end, after } of [...changes].sort((a, b) => a.start - b.start)) {
    out += text.slice(at, start) + after
    at = end
    // A word that goes away takes one of the two spaces around it along.
    if (after === '' && /(^|\s)$/.test(out)) at += /^\s*/.exec(text.slice(at))![0].length
  }
  return (out + text.slice(at)).trim()
}

/** Where the quoted text stands. The AI read every space and line break as one space. */
function placesOf(quoted: string, text: string): { start: number; end: number }[] {
  if (quoted.trim() === '') return []
  const source = quoted.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&').replace(/\s+/g, '\\s+')
  const pattern = new RegExp(source, 'g')
  const places: { start: number; end: number }[] = []
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    places.push({ start: match.index, end: match.index + match[0].length })
    // So that places which run into each other are both counted.
    pattern.lastIndex = match.index + 1
  }
  return places
}
