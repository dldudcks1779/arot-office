// Modified for arot-office from IeumOffice / GenOffice (Apache-2.0).
/**
 * Arot Office writes HWPX only. PDF is a separate export.
 */
import type { HwpFormat } from '../shared/ipc'

export type HwpSaveAsKind = HwpFormat | 'pdf'

export type SaveAsLabelKey = 'filterHwp' | 'filterHwpx' | 'filterPdf'

export interface SaveAsFilter {
  name: string
  extensions: string[]
}

/** Never list the legacy input format, even when restoring an old session. */
export function saveAsFilters(
  _fallback: HwpFormat,
  offerExports: boolean,
  label: (key: SaveAsLabelKey) => string,
): SaveAsFilter[] {
  const native = saveAsHwpxFilters(label)
  if (!offerExports) return native
  return [...native, { name: label('filterPdf'), extensions: ['pdf'] }]
}

/**
 * With PDF offered the suggestion carries no .hwp/.hwpx, so the file type
 * chosen in the dialog supplies the extension (a typed name keeps its own).
 */
export function saveAsDefaultPath(suggestion: string, offerExports: boolean): string {
  return offerExports ? suggestion.replace(/\.hwpx?$/i, '') : saveAsHwpxDefaultPath(suggestion)
}

/** Filters for the HWPX-only Save As path (e.g. saving as HWPX after HWP verification blocks). */
export function saveAsHwpxFilters(label: (key: SaveAsLabelKey) => string): SaveAsFilter[] {
  return [{ name: label('filterHwpx'), extensions: ['hwpx'] }]
}

/**
 * Suggestion for the HWPX-only Save As path: always carries `.hwpx` so dialogs that do not
 * append a filter extension (Linux GTK / xdg-desktop-portal) still return an `.hwpx` path.
 */
export function saveAsHwpxDefaultPath(suggestion: string): string {
  return `${suggestion.replace(/\.hwpx?$/i, '')}.hwpx`
}

/**
 * What the dialog's answer means. With PDF offered, a .pdf name writes the PDF
 * copy. Anything else — .hwp/.hwpx, or a bare name from a dialog that does not
 * add the chosen type's extension — saves the document as before.
 */
export function saveAsTarget(
  filePath: string,
  _fallback: HwpFormat,
  offerExports: boolean,
): { path: string; kind: HwpSaveAsKind } {
  if (offerExports && /\.pdf$/i.test(filePath)) return { path: filePath, kind: 'pdf' }
  filePath = filePath.replace(/\.hwp\.hwpx$/i, '.hwpx')
  return { path: /\.hwpx$/i.test(filePath) ? filePath : saveAsHwpxDefaultPath(filePath), kind: 'hwpx' }
}

/** Keep the original and every existing conversion. Recheck when writing. */
export function unusedHwpxPath(source: string, taken: (path: string) => boolean): string {
  const target = saveAsHwpxDefaultPath(source)
  if (!taken(target)) return target
  const stem = target.slice(0, -5)
  for (let n = 1; n <= 10000; n++) {
    const candidate = `${stem} (${n}).hwpx`
    if (!taken(candidate)) return candidate
  }
  throw new Error('HWPX 파일을 저장할 새 이름을 선택해 주세요.')
}
