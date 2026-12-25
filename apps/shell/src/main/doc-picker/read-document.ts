import { stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { sharedPathGrants } from '@genoffice/electron-utils'
import { assertFileSaved } from '@genoffice/electron-utils/unsaved-files'
import {
  ATTACHABLE_EXTS,
  ATTACHABLE_IMAGE_EXTS,
  attachableMaxBytes,
  diagramPictureExtOfName,
  parseFileToText,
} from '@genoffice/file-parse'

export async function readDocument(sender: number, path: unknown, offset: unknown) {
  if (typeof path !== 'string' || !sharedPathGrants().has(sender, path)) return null
  if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) return null
  const ext = diagramPictureExtOfName(path) ?? extname(path).slice(1).toLowerCase()
  if (!ATTACHABLE_EXTS.has(ext) || ATTACHABLE_IMAGE_EXTS.has(ext)) return null
  try {
    const info = await stat(path)
    if (!info.isFile() || info.size > attachableMaxBytes(ext)) return null
    await assertFileSaved(path)
    const parsed = await parseFileToText(path)
    if (!parsed.ok || parsed.kind !== 'text' || parsed.text == null) return null
    return { text: parsed.text.slice(offset, offset + 24000), total: parsed.text.length }
  } catch {
    return null
  }
}
