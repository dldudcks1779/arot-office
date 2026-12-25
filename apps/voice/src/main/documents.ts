/**
 * Puts what was made of a note where it belongs: a document, subtitles, or a copy
 * of the note for somebody else. Asks for the place and shows the result; what is
 * in the file was made by the page, or is written by `write`.
 */
import { join } from 'node:path'
import { app, dialog, shell, type BrowserWindow } from 'electron'
import {
  configuredDefaultSaveDir,
  readHwpDefaultFormat,
  showSaveDialogWithMemory,
} from '@genoffice/electron-utils'
import { aiCreateRefusal } from '@genoffice/electron-utils/ai-create-guard'
import { atomicWriteFile } from '@genoffice/electron-utils/atomic-write'
import { askBeforeMakeAndOpen } from '@genoffice/electron-utils/editor-entrance'
import type { DocumentKind, DocumentToMake, MakeResult } from '../shared/ipc'
import { tm, type MainText } from './i18n-main'
import { mayTakeName, tell } from './questions'

/** What the copy in another format does not carry; only its lender looks into it. */
type Losses = readonly object[]

/** The Word editor's converter, with its question about what is lost. */
export interface HwpConverter {
  convert(docx: Uint8Array, format: 'hwp' | 'hwpx'): Promise<{ bytes: Uint8Array; losses: Losses }>
  confirm(window: BrowserWindow | undefined, losses: Losses): Promise<boolean>
}

export interface DocumentPlace {
  window: BrowserWindow | undefined
  /** the folder the dialog begins in, or null for the usual one */
  folder: string | null
  hwp: HwpConverter
  /** Whether some tab has this file, which must not be replaced under it. */
  isOpen(path: string): boolean
  /** Opens it in a tab of its own. */
  open(path: string): void
  /** Writes it under a free name where new documents of this tab go, and returns its path. */
  writeNew(fileName: string, bytes: Uint8Array): Promise<string>
  /** The tab that asked is still there. */
  isWanted(): boolean
}

const EDITOR = {
  hwp: 'hwp',
  docx: 'docs',
  xlsx: 'sheets',
  csv: 'sheets',
  md: 'markdown',
  txt: 'markdown',
  srt: 'markdown',
} as const
const FILTER: Record<DocumentKind | 'voicenote', MainText> = {
  hwp: 'filesHwp',
  docx: 'filesWord',
  xlsx: 'filesExcel',
  csv: 'filesCsv',
  md: 'filesMarkdown',
  txt: 'filesText',
  srt: 'filesSubtitles',
  voicenote: 'noteFiles',
}
const CANCELED: MakeResult = { ok: false, why: 'canceled' }

const extensionOf = (path: string): string =>
  /[^\\/]\.([^.\\/]+)$/.exec(path)?.[1]?.toLowerCase() ?? ''
const fileNameOf = (path: string): string => path.split(/[\\/]/).at(-1)!

/** A name that every system takes. */
export function safeFileName(title: string): string {
  const name = title
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 80)
    .replace(/^[. ]+|[. ]+$/g, '')
  return name || tm('noteFiles')
}

/** Asks as often as it takes for a file that no tab has open. Null: the person backed out. */
export async function pickDocumentPlace(
  { window, folder, isOpen }: Pick<DocumentPlace, 'window' | 'folder' | 'isOpen'>,
  title: string,
  kind: DocumentKind | 'voicenote',
): Promise<string | null> {
  const extensions = kind === 'hwp' ? [readHwpDefaultFormat(app), 'hwp', 'hwpx'] : [kind]
  const offered = [...new Set(extensions)]
  for (;;) {
    const picked = await showSaveDialogWithMemory(dialog, window, {
      title: tm('dlgMakeTitle'),
      defaultPath: join(
        folder ?? configuredDefaultSaveDir(app),
        `${safeFileName(title)}.${offered[0]}`,
      ),
      filters: offered.map((extension) => ({
        name: offered.length > 1 ? `${tm(FILTER[kind])} (${extension})` : tm(FILTER[kind]),
        extensions: [extension],
      })),
    })
    if (picked.canceled || !picked.filePath) return null
    const path = offered.includes(extensionOf(picked.filePath))
      ? picked.filePath
      : `${picked.filePath}.${offered[0]}`
    if (isOpen(path)) await tell(window, tm('openNow'))
    else if (await mayTakeName(window, picked.filePath, path)) return path
  }
}

export async function makeDocument(
  place: DocumentPlace,
  { kind, title, bytes, byAi = false }: DocumentToMake,
): Promise<MakeResult> {
  if (byAi) {
    const refusal = aiCreateRefusal(kind)
    if (refusal) return { ok: false, why: 'failed', error: refusal }
  }
  const then = byAi
    ? 'open'
    : await askBeforeMakeAndOpen(EDITOR[kind], { fileName: safeFileName(title) })
  if (then === 'cancel') return CANCELED
  const target = byAi ? null : await pickDocumentPlace(place, title, kind)
  if (!byAi && target === null) return CANCELED

  let extension: string = kind
  let made = bytes
  if (kind === 'hwp') {
    const format = target ? extensionOf(target) : readHwpDefaultFormat(app)
    extension = format === 'hwpx' ? 'hwpx' : 'hwp'
    const copy = await place.hwp.convert(bytes, format === 'hwpx' ? 'hwpx' : 'hwp')
    if (!place.isWanted()) return CANCELED
    if (copy.losses.length > 0 && !(await place.hwp.confirm(place.window, copy.losses))) {
      return CANCELED
    }
    made = copy.bytes
  }
  // It may have been opened while the person chose and the document was converted.
  if (target && place.isOpen(target)) return { ok: false, why: 'failed', error: tm('openNow') }
  const path = target ?? (await place.writeNew(`${safeFileName(title)}.${extension}`, made))
  if (target) await atomicWriteFile(target, Buffer.from(made))
  if (then === 'open') place.open(path)
  else shell.showItemInFolder(path)
  return { ok: true, fileName: fileNameOf(path), soundMissing: false }
}
