// Pure helpers of the "documents on this device" list (decision 0218): answer checks, the kind
// chips, and the search filter.
import type { DeviceDoc } from '@genoffice/mobile-bridge/home'
import type { MobileDocFormat } from '@genoffice/mobile-bridge/transport'
import type { MobileStringKey } from '../../i18n'

export type DeviceDocKind = 'all' | 'hwp' | 'word' | 'excel' | 'pdf' | 'ppt' | 'other'

/** Chip order on screen; `all` is always first. */
export const DEVICE_DOC_KINDS: readonly DeviceDocKind[] = [
  'all',
  'hwp',
  'word',
  'excel',
  'pdf',
  'ppt',
  'other',
]

export const DEVICE_DOC_KIND_LABEL: Readonly<Record<DeviceDocKind, MobileStringKey>> = {
  all: 'homeDeviceDocsKindAll',
  hwp: 'homeDeviceDocsKindHwp',
  word: 'homeDeviceDocsKindWord',
  excel: 'homeDeviceDocsKindExcel',
  pdf: 'homeDeviceDocsKindPdf',
  ppt: 'homeDeviceDocsKindPpt',
  other: 'homeDeviceDocsKindOther',
}

/** The chip a document format belongs to. */
export function deviceDocKind(format: MobileDocFormat): Exclude<DeviceDocKind, 'all'> {
  switch (format) {
    case 'hwp':
    case 'hwpx':
      return 'hwp'
    case 'docx':
      return 'word'
    case 'xlsx':
    case 'xlsm':
    case 'xls':
    case 'csv':
      return 'excel'
    case 'pdf':
      return 'pdf'
    case 'pptx':
      return 'ppt'
    default:
      return 'other'
  }
}

/** A device document as the screen can draw it; anything else in the answer is skipped. */
export function isDeviceDoc(value: unknown): value is DeviceDoc {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    typeof record.format === 'string'
  )
}

/** The chips worth showing: `all`, then each kind that has at least one document. */
export function presentKinds(docs: readonly DeviceDoc[]): DeviceDocKind[] {
  const present = new Set(docs.map((doc) => deviceDocKind(doc.format)))
  return DEVICE_DOC_KINDS.filter((kind) => kind === 'all' || present.has(kind))
}

/** Documents of `kind` whose name or folder contains every word of `query` (any case). */
export function filterDeviceDocs(
  docs: readonly DeviceDoc[],
  kind: DeviceDocKind,
  query: string,
): DeviceDoc[] {
  const words = query.normalize('NFC').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return docs.filter((doc) => {
    if (kind !== 'all' && deviceDocKind(doc.format) !== kind) return false
    if (words.length === 0) return true
    const hay = `${doc.name} ${doc.location ?? ''}`.normalize('NFC').toLocaleLowerCase()
    return words.every((word) => hay.includes(word))
  })
}

/** Newest first; unknown times last, then by name. The backend sorts too; this keeps it so. */
export function newestFirst(docs: readonly DeviceDoc[]): DeviceDoc[] {
  return [...docs].sort(
    (a, b) => (b.modifiedAt ?? -1) - (a.modifiedAt ?? -1) || a.name.localeCompare(b.name),
  )
}

/** How many rows are drawn at once; more come as the list scrolls (nothing is left out). */
export const DEVICE_DOCS_PAGE = 200
