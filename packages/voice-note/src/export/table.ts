/** The note as a table, one row for each thing that was said: CSV, and what an Excel file is made from. */

import type { VoiceNote } from '../model/types'
import { oneLine, timelineOf, type ExportChoice, type ExportLabels } from './timeline'

/** What stands over the columns, and the name of the sheet with the text. */
export interface TableLabels {
  transcript: string
  start: string
  end: string
  speaker: string
  text: string
  /** the columns of the marks and memos */
  time: string
  kind: string
  content: string
}

/** A time is a number of seconds in the note. */
export type Cell = string | { seconds: number } | null

export interface Table {
  name: string
  columns: { name: string; holds: 'time' | 'name' | 'text' }[]
  rows: Cell[][]
}

type Labels = Omit<ExportLabels, 'title'>

const second = (ms: number): Cell => ({ seconds: Math.floor(ms / 1_000) })

/**
 * The text, with the breaks of the recording. What nobody said stands in brackets and
 * has no speaker, so that a filter by speaker leaves it out.
 */
export function spokenTable(
  note: VoiceNote,
  labels: Labels,
  choice: ExportChoice,
  /** between the turns, for a file that has only one table */
  items = false,
): Table {
  const { table } = labels
  const rows: Cell[][] = []
  const add = (fromMs: number, toMs: number | null, speaker: string | null, text: string) =>
    rows.push([
      ...(choice.times ? [second(fromMs), toMs === null ? null : second(toMs)] : []),
      ...(choice.speakers ? [speaker] : []),
      text,
    ])
  for (const entry of timelineOf(note, labels)) {
    if (entry.kind === 'turn') add(entry.atMs, entry.endMs, entry.speaker, entry.text)
    else if (entry.kind === 'gap') add(entry.atMs, null, null, `[${entry.text}]`)
    else if (items) {
      const name = `[${oneLine(labels[entry.kind])}]`
      add(entry.atMs, null, null, [name, entry.lines.join('\n')].filter(Boolean).join(' '))
    }
  }
  return {
    name: table.transcript,
    columns: [
      ...(choice.times
        ? ([
            { name: table.start, holds: 'time' },
            { name: table.end, holds: 'time' },
          ] as const)
        : []),
      ...(choice.speakers ? [{ name: table.speaker, holds: 'name' } as const] : []),
      { name: table.text, holds: 'text' },
    ],
    rows,
  }
}

export function itemsTable(note: VoiceNote, labels: Labels): Table {
  const { table, itemsHeading } = labels
  return {
    name: itemsHeading,
    columns: [
      { name: table.time, holds: 'time' },
      { name: table.kind, holds: 'name' },
      { name: table.content, holds: 'text' },
    ],
    rows: timelineOf(note, labels).flatMap((entry) =>
      entry.kind === 'mark' || entry.kind === 'memo'
        ? [[second(entry.atMs), oneLine(labels[entry.kind]), entry.lines.join('\n')]]
        : [],
    ),
  }
}

/**
 * For Excel, which reads UTF-8 only with the mark at the beginning, and `02:15` as
 * hours: the times have all three parts.
 */
export function noteToCsv(note: VoiceNote, labels: Labels, choice: ExportChoice): string {
  const { columns, rows } = spokenTable(note, labels, choice, choice.items)
  const lines = [columns.map(({ name }) => name), ...rows]
  return `\ufeff${lines.map((line) => line.map(csvField).join(',')).join('\r\n')}\r\n`
}

function csvField(cell: Cell): string {
  if (cell === null) return ''
  if (typeof cell !== 'string') return clock(cell.seconds)
  // A sentence that begins with one of these would be read as a formula.
  const text = /^[=+\-@]/.test(cell) ? `'${cell}` : cell
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** `0:02:15` */
function clock(seconds: number): string {
  const two = (value: number) => String(value % 60).padStart(2, '0')
  const minutes = Math.floor(seconds / 60)
  return `${Math.floor(minutes / 60)}:${two(minutes)}:${two(seconds)}`
}
