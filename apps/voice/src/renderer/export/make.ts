/** What goes into each kind of file that is made of a note. */
import {
  noteToCsv,
  noteToMarkdown,
  noteToSrt,
  noteToTextFile,
  noteToXlsx,
  type ExportChoice,
  type ExportLabels,
  type VoiceNote,
} from '@genoffice/voice-note'
import type { DocumentKind } from '../../shared/ipc'
import { markdownToWord } from './word'

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)

/** The bytes of a document that says what `markdown` says. An HWP document begins as a Word one. */
export const documentBytes = (
  kind: 'hwp' | 'docx' | 'md',
  markdown: string,
): Promise<Uint8Array> =>
  kind === 'md' ? Promise.resolve(utf8(markdown)) : markdownToWord(markdown)

export async function noteBytes(
  kind: DocumentKind,
  note: VoiceNote,
  labels: ExportLabels,
  choice: ExportChoice,
): Promise<Uint8Array> {
  switch (kind) {
    case 'srt':
      return utf8(noteToSrt(note, labels, choice))
    case 'txt':
      return utf8(noteToTextFile(note, labels, choice))
    case 'csv':
      return utf8(noteToCsv(note, labels, choice))
    case 'xlsx':
      return noteToXlsx(note, labels, choice)
    default:
      return documentBytes(kind, noteToMarkdown(note, labels, choice))
  }
}
