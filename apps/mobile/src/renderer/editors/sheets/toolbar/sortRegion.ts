/**
 * What [Sort A to Z] and [Sort Z to A] sort on the phone.
 *
 * The desktop sorts exactly the selected cells, which on a phone breaks rows
 * apart: a tap on a column header selects one column, and sorting only that
 * column leaves the rest of each row behind. So a selection one column wide
 * (one cell, part of a column, a whole column) stands for the table around
 * it, as in Excel's "expand the selection". A wider selection is the person's
 * own choice of columns and stays as it is. Either way the sort key is the
 * first selected column, and title rows, the header row and total rows at the
 * bottom keep their place.
 *
 * Pure: the sheet comes in as a `SortSheet`.
 */
import type { ICellData, IRange } from '@univerjs/core'
import { excelCellHasValue } from '../../../../../../sheets/src/renderer/excel-jump-nav'
import { currentRegion } from '../../../../../../sheets/src/renderer/excel-shortcuts'

export interface SortSheet {
  readonly rowCount: number
  readonly columnCount: number
  cell(row: number, column: number): ICellData | null
  /** Whether the cell is bold or filled: how a header row usually looks. */
  emphasized(row: number, column: number): boolean
  readonly merges: readonly IRange[]
}

export interface SortPlan {
  readonly range: IRange
  /** The first row of `range` is a header and stays on top. */
  readonly hasTitle: boolean
  readonly keyColumn: number
}

const TOTAL_FORMULA = /\b(?:SUM|AVERAGE|COUNT|COUNTA|MAX|MIN|SUBTOTAL|AGGREGATE)\s*\(/i

/** The table rows a sort of `selection` moves, or null when there are not two rows to sort. */
export function sortPlan(selection: IRange, sheet: SortSheet): SortPlan | null {
  const hasValue = (row: number, column: number) => excelCellHasValue(sheet.cell(row, column))
  const keyColumn = selection.startColumn
  let range: IRange = {
    startRow: Math.max(0, selection.startRow),
    endRow: Math.min(selection.endRow, sheet.rowCount - 1),
    startColumn: selection.startColumn,
    endColumn: Math.min(selection.endColumn, sheet.columnCount - 1),
  }

  if (range.startColumn === range.endColumn) {
    // a whole column starts above its table: begin at its first filled cell
    let first = range.startRow
    while (first < range.endRow && !hasValue(first, keyColumn)) first += 1
    if (!hasValue(first, keyColumn)) return null
    const seed = { ...range, startRow: first, endRow: first }
    range = currentRegion(seed, hasValue, sheet.rowCount, sheet.columnCount)
  }

  const merged = (row: number) =>
    sheet.merges.some(
      (merge) =>
        merge.startRow <= row &&
        merge.endRow >= row &&
        merge.startColumn <= range.endColumn &&
        merge.endColumn >= range.startColumn,
    )
  const filled = (row: number) => {
    let count = 0
    for (let c = range.startColumn; c <= range.endColumn && count < 2; c += 1) {
      if (hasValue(row, c)) count += 1
    }
    return count
  }
  // a title over the table: a merged row, or one lone cell over several columns
  const wide = range.endColumn > range.startColumn
  while (
    range.startRow < range.endRow &&
    (merged(range.startRow) || (wide && filled(range.startRow) < 2))
  ) {
    range = { ...range, startRow: range.startRow + 1 }
  }
  while (range.endRow > range.startRow && (merged(range.endRow) || isTotalRow(range.endRow))) {
    range = { ...range, endRow: range.endRow - 1 }
  }
  // rows tied together by a merge cannot change places one by one
  for (let row = range.startRow; row <= range.endRow && sheet.merges.length > 0; row += 1) {
    if (merged(row)) return null
  }

  const hasTitle = range.endRow > range.startRow && looksLikeHeader()
  const rows = range.endRow - range.startRow + (hasTitle ? 0 : 1)
  return rows >= 2 ? { range, hasTitle, keyColumn } : null

  function isTotalRow(row: number): boolean {
    for (let c = range.startColumn; c <= range.endColumn; c += 1) {
      const formula = sheet.cell(row, c)?.f
      // a row of formulas in every data row is not a total: the row above has none
      if (
        typeof formula === 'string' &&
        TOTAL_FORMULA.test(formula) &&
        !hasFormula(sheet.cell(row - 1, c))
      ) {
        return true
      }
    }
    return false
  }

  /** Only text, over a column of numbers or set apart by its look. */
  function looksLikeHeader(): boolean {
    const { startRow } = range
    let overNumbers = false
    for (let c = range.startColumn; c <= range.endColumn; c += 1) {
      const top = sheet.cell(startRow, c)
      if (!excelCellHasValue(top)) continue
      if (hasFormula(top) || !isText(top?.v)) return false
      const below = sheet.cell(startRow + 1, c)
      if (hasFormula(below) || (excelCellHasValue(below) && !isText(below?.v))) overNumbers = true
    }
    return (
      overNumbers ||
      (sheet.emphasized(startRow, keyColumn) && !sheet.emphasized(startRow + 1, keyColumn))
    )
  }
}

function hasFormula(cell: ICellData | null): boolean {
  return (typeof cell?.f === 'string' && cell.f.length > 0) || !!cell?.si
}

function isText(value: ICellData['v']): boolean {
  return typeof value === 'string' && (value.trim() === '' || Number.isNaN(Number(value)))
}
