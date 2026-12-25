/**
 * Keeps the order of one AI batch for the operations that read cells.
 *
 * sort_range and find_replace are worked out into single-cell writes while the batch is planned,
 * from the cells as they are before any of it runs. A cell the same batch wrote earlier was then
 * sorted, or searched, with its old content, and that content was written over the new one: "fix
 * this score and sort" kept the old score. Here such an operation is worked out from what the
 * batch has written so far.
 *
 * The other operations that read cells run while the batch is applied, but all of them before its
 * single-cell writes, and before any formula is worked out again: "fix this score and freeze the
 * average" froze the old average. A batch that would read, or write over, what it wrote earlier
 * this way is refused, and the model sends it in two.
 */
import {
  formatAddress,
  parseAddress,
  parseRange,
  rangeCellCount,
  type RangeBounds,
} from '@genoffice/xlsx-gateway/domain/cell-address'
import {
  copyTargetBounds,
  expandToPrimitiveOps,
  MAX_EXPANDED_CELL_OPS,
  type WorkbookOperation,
} from '@genoffice/xlsx-gateway/domain/workbook-dsl'
import type { CellState } from '@genoffice/xlsx-gateway/domain/workbook.types'

type CellReader = (address: string, sheetId: string) => CellState

const overlaps = (a: RangeBounds, b: RangeBounds): boolean =>
  a.startRow <= b.endRow &&
  a.endRow >= b.startRow &&
  a.startColumn <= b.endColumn &&
  a.endColumn >= b.startColumn

const READERS: ReadonlySet<string> = new Set<WorkbookOperation['op']>([
  'sort_range',
  'find_replace',
  'convert_to_values',
  'copy_range',
  'move_range',
  'fill_range',
  'clear_range',
  'add_pivot',
  'refresh_pivot',
  'set_filter_criteria',
])

const apart = (op: string, range: string, why: string): Error =>
  new Error(
    `${op} on ${range} cannot share a batch with an earlier operation that ${why} — nothing was applied. ` +
      `Propose the earlier operations first, then the ${op} in a separate batch.`,
  )

/** The same batch, with every sort and replace that follows writes to its range worked out. */
export function settleBatchReads(
  operations: readonly WorkbookOperation[],
  readCell: CellReader,
): readonly WorkbookOperation[] {
  if (!operations.some((op, index) => index > 0 && READERS.has(op.op))) return operations
  // cells written so far, and ranges whose new content only the apply step knows
  const written = new Map<string, Map<string, CellState>>()
  const bulk: Array<{ sheetId: string; bounds: RangeBounds }> = []
  const note = (sheetId: string, address: string, cell: CellState): void => {
    const { row, column } = parseAddress(address)
    let cells = written.get(sheetId)
    if (!cells) written.set(sheetId, (cells = new Map()))
    cells.set(formatAddress(row, column), cell)
  }
  const read: CellReader = (address, sheetId) =>
    written.get(sheetId)?.get(address) ?? readCell(address, sheetId)
  const noteAll = (expanded: ReturnType<typeof expandToPrimitiveOps>): void => {
    for (const op of expanded) {
      if (op.op === 'set_cell') note(op.sheetId, op.address, { value: op.value })
      else if (op.op === 'set_formula')
        note(op.sheetId, op.address, { value: null, formula: op.formula })
      else if (op.op === 'clear_cell') note(op.sheetId, op.address, { value: null })
      else if (op.op === 'clear_range')
        bulk.push({ sheetId: op.sheetId, bounds: parseRange(op.range) })
    }
  }

  /** Was a cell of the range written one by one so far, `except` aside? */
  const wroteIn = (sheetId: string, bounds: RangeBounds, except?: RangeBounds): boolean =>
    [...(written.get(sheetId)?.keys() ?? [])].some((address) => {
      const { row, column } = parseAddress(address)
      const cell = { startRow: row, endRow: row, startColumn: column, endColumn: column }
      return overlaps(bounds, cell) && !(except && overlaps(except, cell))
    })
  const wroteAnything = (): boolean => written.size > 0 || bulk.length > 0
  /** A formula there may show what was written anywhere; a large range is not looked through. */
  const mayHoldFormulas = (sheetId: string, bounds: RangeBounds): boolean => {
    if (rangeCellCount(bounds) > MAX_EXPANDED_CELL_OPS) return true
    for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
      for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
        if (read(formatAddress(row, column), sheetId).formula) return true
      }
    }
    return false
  }
  const refuseStale = (op: WorkbookOperation): void => {
    if (!wroteAnything()) return
    const computed = 'writes cells its result is worked out from'
    if (op.op === 'convert_to_values') throw apart(op.op, op.range, computed)
    if (op.op === 'refresh_pivot') throw apart(op.op, op.sheetId, computed)
    if (op.op === 'set_filter_criteria' && op.values !== null) {
      throw apart(op.op, `column ${op.column}`, computed)
    }
    if (op.op === 'add_pivot') {
      const source = parseRange(op.sourceRange)
      if (wroteIn(op.sheetId, source) || mayHoldFormulas(op.sheetId, source)) {
        throw apart(op.op, op.sourceRange, computed)
      }
    }
    if (op.op === 'copy_range' || op.op === 'move_range') {
      const source = parseRange(op.source)
      const from = op.sourceSheetId ?? op.sheetId
      if (wroteIn(from, source)) throw apart(op.op, op.source, 'writes cells in that range')
      if (wroteIn(op.sheetId, copyTargetBounds(op))) {
        throw apart(op.op, op.target, 'writes cells in the target')
      }
      // rows picked by a filter come over as the results of their formulas
      const picked = op.op === 'copy_range' && op.filterColumn !== undefined
      if (picked && mayHoldFormulas(from, source)) throw apart(op.op, op.source, computed)
    }
    // the source itself is read as the batch wrote it (op-executor's plannedCellContents)
    if (op.op === 'fill_range') {
      const source =
        (op.sourceSheetId ?? op.sheetId) === op.sheetId ? parseRange(op.source) : undefined
      if (wroteIn(op.sheetId, parseRange(op.target), source)) {
        throw apart(op.op, op.target, 'writes cells in the target')
      }
    }
    if (op.op === 'clear_range' && rangeCellCount(parseRange(op.range)) > MAX_EXPANDED_CELL_OPS) {
      if (wroteIn(op.sheetId, parseRange(op.range))) {
        throw apart(op.op, op.range, 'writes cells in that range')
      }
    }
  }

  const settled: WorkbookOperation[] = []
  for (const op of operations) {
    refuseStale(op)
    if (op.op === 'sort_range' || op.op === 'find_replace') {
      const bounds = parseRange(op.range)
      const touchesWritten = wroteIn(op.sheetId, bounds)
      if (rangeCellCount(bounds) > MAX_EXPANDED_CELL_OPS) {
        // left whole for the apply step, which runs it before any single-cell write
        if (touchesWritten) throw apart(op.op, op.range, 'writes cells in that range')
        bulk.push({ sheetId: op.sheetId, bounds })
        settled.push(op)
        continue
      }
      if (bulk.some((area) => area.sheetId === op.sheetId && overlaps(area.bounds, bounds))) {
        throw apart(op.op, op.range, 'fills, copies, clears or rearranges that range')
      }
      const expanded = expandToPrimitiveOps([op], read)
      noteAll(expanded)
      if (!touchesWritten) {
        settled.push(op)
        continue
      }
      for (const change of expanded) {
        // the guard of a sort's write is the content before the batch, which was written over since
        if (change.op === 'set_cell')
          settled.push({
            op: 'set_cell',
            sheetId: change.sheetId,
            address: change.address,
            value: change.value,
          })
      }
      continue
    }
    settled.push(op)
    if (
      op.op === 'set_cell' ||
      op.op === 'set_formula' ||
      op.op === 'clear_cell' ||
      op.op === 'set_range' ||
      op.op === 'clear_range'
    ) {
      noteAll(expandToPrimitiveOps([op]))
    } else if (op.op === 'fill_range') {
      bulk.push({ sheetId: op.sheetId, bounds: parseRange(op.target) })
    } else if (op.op === 'copy_range' || op.op === 'move_range') {
      bulk.push({ sheetId: op.sheetId, bounds: copyTargetBounds(op) })
      if (op.op === 'move_range') {
        bulk.push({ sheetId: op.sourceSheetId ?? op.sheetId, bounds: parseRange(op.source) })
      }
    }
  }
  return settled
}
