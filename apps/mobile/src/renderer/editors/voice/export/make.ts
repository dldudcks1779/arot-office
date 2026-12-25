/** The files that a note can become, beside the note itself. */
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

export type DocumentKind = 'hwp' | 'docx' | 'xlsx' | 'csv' | 'md' | 'txt' | 'srt'

const EXTENSIONS: Record<DocumentKind, string> = {
  hwp: '.hwpx',
  docx: '.docx',
  xlsx: '.xlsx',
  csv: '.csv',
  md: '.md',
  txt: '.txt',
  srt: '.srt',
}

/** The title may come from an AI: no folders, and nothing that a file name cannot hold. */
export function fileNameOf(title: string, kind: DocumentKind): string {
  // eslint-disable-next-line no-control-regex -- they are what must not be in it
  const name = title.replace(/[\s\\/:*?"<>|\u0000-\u001f]+/g, ' ')
  const short = [...name.replace(/^[. ]+/, '')].slice(0, 80).join('')
  return `${short.replace(/[. ]+$/, '') || 'Voice note'}${EXTENSIONS[kind]}`
}

/** The bytes of a document that says what `markdown` says. */
export async function documentBytes(
  kind: 'hwp' | 'docx' | 'md',
  markdown: string,
): Promise<Uint8Array> {
  if (kind === 'md') return new TextEncoder().encode(markdown)
  const { markdownToDocx, markdownToHwpx } = await import('../../markdownToHwp')
  return kind === 'docx' ? markdownToDocx(markdown) : (await markdownToHwpx(markdown)).bytes
}

export async function noteBytes(
  kind: DocumentKind,
  note: VoiceNote,
  labels: ExportLabels,
  choice: ExportChoice,
): Promise<Uint8Array> {
  const utf8 = (text: string) => new TextEncoder().encode(text)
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
