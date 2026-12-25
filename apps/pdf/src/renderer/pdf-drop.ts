// PDFs dragged from the OS onto the thumbnails become new pages, mixed with
// pictures in drop order. The view reads the files itself (no path crosses to
// the main process); these helpers only sort what was dropped.

import { isPictureFile } from './image-drop'

const PDF_EXT = /\.pdf$/i

/** A PDF file by its type, or by its name when the OS gave no type */
export function isPdfFile(file: { name: string; type: string }): boolean {
  return file.type ? file.type === 'application/pdf' : PDF_EXT.test(file.name)
}

/**
 * During dragover only the item kinds and types are readable, not the names.
 * An item with no type may still be a PDF: let it through, the drop sorts it.
 */
export function dragCarriesPdfs(transfer: DataTransfer | null): boolean {
  if (!transfer || !transfer.types.includes('Files')) return false
  const items = Array.from(transfer.items)
  if (items.length === 0) return true
  return items.some((it) => it.kind === 'file' && (it.type === '' || it.type === 'application/pdf'))
}

export type DroppedFileKind = 'pdf' | 'image' | 'other'

export function droppedFileKind(file: { name: string; type: string }): DroppedFileKind {
  if (isPdfFile(file)) return 'pdf'
  if (isPictureFile(file)) return 'image'
  return 'other'
}

/** The dropped files with their kind, in the order the OS handed them over */
export function sortDroppedFiles<F extends { name: string; type: string }>(
  files: readonly F[],
): Array<{ file: F; kind: DroppedFileKind }> {
  return files.map((file) => ({ file, kind: droppedFileKind(file) }))
}
