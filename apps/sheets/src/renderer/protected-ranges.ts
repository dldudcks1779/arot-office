/// Allow-edit ranges are kept in current screen coordinates on
/// LazyWorkbookState: mapped from file space once on load,
/// then incrementally through each recorded structural op — so the
/// dialog and the save read them without further translation (the save's
/// protectedRanges rewrite runs after structural replay).

import { columnLabel, parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import type { StructuralJournalOp } from './edit-journal'
import { fileRangeToScreenRange, fileRangeToScreenRanges } from './view-transform'

export interface ProtectedRangeEntry {
  readonly name: string
  readonly sqref: string
  readonly hasPassword: boolean
}

function formatArea(area: {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}): string {
  const start = `${columnLabel(area.startColumn)}${area.startRow + 1}`
  if (area.startRow === area.endRow && area.startColumn === area.endColumn) return start
  return `${start}:${columnLabel(area.endColumn)}${area.endRow + 1}`
}

interface Area {
  startRow: number
  endRow: number
  startColumn: number
  endColumn: number
}

/// Moves may leave gaps in the allowed set. Map exact row segments even for
/// full-column ranges, while preserving the existing column-envelope semantics.
function mapArea(area: Area, ops: readonly StructuralJournalOp[]): Area[] {
  const envelope = fileRangeToScreenRange(ops, area)
  if (envelope === null) return []
  if (!ops.some((op) => op.kind === 'move-rows')) return [envelope]
  // Column edits must not affect the row probe's occupancy.
  const rowOps = ops.filter((op) => op.kind !== 'insert-cols' && op.kind !== 'remove-cols')
  const segments = fileRangeToScreenRanges(rowOps, {
    ...area,
    startColumn: 0,
    endColumn: 0,
  }).sort((a, b) => a.startRow - b.startRow)
  const result: Area[] = []
  for (const segment of segments) {
    const last = result[result.length - 1]
    if (last && segment.startRow <= last.endRow + 1) {
      last.endRow = Math.max(last.endRow, segment.endRow)
    } else {
      result.push({ ...envelope, startRow: segment.startRow, endRow: segment.endRow })
    }
  }
  return result
}

/// Maps a sqref (one or more space-separated A1 areas) through structural
/// ops; fully deleted areas drop out, an unparseable area stays verbatim.
/// null when nothing survives.
function mapSqref(sqref: string, ops: readonly StructuralJournalOp[]): string | null {
  const parts = sqref
    .split(/\s+/)
    .filter((part) => part !== '')
    .flatMap((part) => {
      let area
      try {
        area = parseRange(part.replaceAll('$', ''))
      } catch {
        return [part]
      }
      return mapArea(area, ops).map(formatArea)
    })
  return parts.length === 0 ? null : parts.join(' ')
}

/// Ranges with every area deleted drop out entirely.
export function mapProtectedRanges(
  ranges: readonly ProtectedRangeEntry[],
  ops: readonly StructuralJournalOp[],
): ProtectedRangeEntry[] {
  if (ops.length === 0) return [...ranges]
  const mapped: ProtectedRangeEntry[] = []
  for (const range of ranges) {
    const sqref = mapSqref(range.sqref, ops)
    if (sqref !== null) mapped.push({ ...range, sqref })
  }
  return mapped
}
