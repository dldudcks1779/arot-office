/** The note as a document: Markdown, which the app turns into Word and HWP, and plain text. */

import type { VoiceNote } from '../model/types'
import {
  formatNoteTime,
  oneLine,
  timelineOf,
  type ExportChoice,
  type ExportLabels,
} from './timeline'

/** How one kind of text writes each part. Every part is one block. */
interface Writer {
  turn: (speaker: string, time: string, text: string) => string
  gap: (text: string) => string
  items: (heading: string, items: readonly Noted[]) => string
}

/** A mark or a memo, with the lines a person wrote. */
interface Noted {
  time: string
  lines: readonly string[]
}

export function noteToMarkdown(
  note: VoiceNote,
  labels: ExportLabels,
  choice: ExportChoice,
): string {
  const title = oneLine(labels.title)
  const blocks = write(note, labels, choice, {
    turn: (speaker, time, text) => {
      const head = [speaker && `**${escaped(speaker)}**`, time].filter(Boolean).join(' ')
      // Two spaces break the line without starting a new paragraph.
      return (head && `${head}  \n`) + escapedLine(text)
    },
    gap: (text) => `*${escaped(text)}*`,
    items: (heading, items) => {
      // A line that is indented and follows two spaces goes on in the same point of the list.
      const point = ({ time, lines }: Noted) =>
        `- ${[time, lines.map(escaped).join('  \n  ')].join(' ')}`
      return `## ${escapedHeading(heading)}\n\n${items.map(point).join('\n')}`
    },
  })
  if (title !== '') blocks.unshift(`# ${escapedHeading(title)}`)
  return blocks.length === 0 ? '' : `${blocks.join('\n\n')}\n`
}

/** A text file: the title, and below it what the clipboard gets. */
export function noteToTextFile(
  note: VoiceNote,
  labels: ExportLabels,
  choice: ExportChoice,
): string {
  const parts = [oneLine(labels.title), noteToPlainText(note, labels, choice)].filter(Boolean)
  return parts.length === 0 ? '' : `${parts.join('\n\n')}\n`
}

/** For the clipboard: the same without signs, and without the title. */
export function noteToPlainText(
  note: VoiceNote,
  labels: Omit<ExportLabels, 'title'>,
  choice: ExportChoice,
): string {
  return write(note, labels, choice, {
    turn: (speaker, time, text) =>
      [[speaker, time].filter(Boolean).join(' '), text].filter(Boolean).join('\n'),
    gap: (text) => `[${text}]`,
    items: (heading, items) =>
      [
        heading,
        ...items.map(
          ({ time, lines }) => `${time} ${lines.join(`\n${' '.repeat(time.length + 1)}`)}`,
        ),
      ].join('\n'),
  }).join('\n\n')
}

function write(
  note: VoiceNote,
  labels: Omit<ExportLabels, 'title'>,
  choice: ExportChoice,
  writer: Writer,
): string[] {
  const blocks: string[] = []
  const items: Noted[] = []
  for (const entry of timelineOf(note, labels)) {
    const time = formatNoteTime(entry.atMs)
    if (entry.kind === 'turn') {
      const speaker = choice.speakers ? entry.speaker : ''
      blocks.push(writer.turn(speaker, choice.times ? time : '', entry.text))
    } else if (entry.kind === 'gap') {
      blocks.push(writer.gap(entry.text))
    } else {
      // A mark says nothing without its time, so the time is there whatever the choice.
      const { lines } = entry
      items.push({ time, lines: lines.length > 0 ? lines : [oneLine(labels.mark)] })
    }
  }
  if (choice.items && items.length > 0) {
    blocks.push(writer.items(oneLine(labels.itemsHeading), items))
  }
  return blocks
}

/**
 * Text that Markdown reads as the same characters. Besides CommonMark this
 * covers what the app's own parser knows: formulas, highlights, wiki links,
 * footnotes and bare addresses. An address stays text because a link is one
 * more thing an HWP document cannot hold.
 */
const escaped = (text: string): string =>
  text
    .replace(/={2,}|[\\`*_~[\]<|$@]|&(?=[#a-z0-9])|:(?=\/\/)/gi, (signs) =>
      [...signs].map((sign) => `\\${sign}`).join(''),
    )
    .replace(/(www)\./gi, '$1\\.')

/**
 * Also covers what only means something at the start of a line. The app's parser
 * numbers a list with letters too: "Q." and "No." begin one, and so does "Mild.",
 * whose letters are all Roman numerals.
 */
const escapedLine = (text: string): string =>
  escaped(text)
    .replace(/^[-+=#>:]/, '\\$&')
    .replace(/^(\d+|[ivxlcdm]+|[a-z]{1,2})([.)])(?=\s|$)/i, '$1\\$2')

/** A `#` at the end of a heading would close it. */
const escapedHeading = (text: string): string => escaped(text).replace(/#$/, '\\#')
