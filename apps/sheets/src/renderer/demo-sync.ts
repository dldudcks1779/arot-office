/**
 * Bidirectional synchronization safety net for the emergency in-memory (`demo`)
 * workbook mode (`lazyWorkbookRef.current === null`).
 *
 * Keeps Univer's live grid as the single source of truth for reads, searches,
 * empty-sheet pruning, and chart creation, while allowing user-driven grid
 * edits (sheet additions/renames/deletions, typed/pasted values, and evaluated
 * formula results) to reconcile back into `InMemoryWorkbookAdapter` before AI
 * plans are built.
 */
import { formatAddress, parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import type { ChartGridValue } from '@genoffice/xlsx-gateway/domain/chart-visual'
import type { InMemoryWorkbookAdapter } from '@genoffice/xlsx-gateway/domain/in-memory-workbook'
import type {
  CellScalar,
  CellState,
  WorkbookSnapshot,
  WorksheetState,
} from '@genoffice/xlsx-gateway/domain/workbook.types'
import { plainCellValue } from './edit-journal'
import type { UniverRuntime, UniverWorksheet } from './univer-state'

interface RawMatrixCell {
  readonly v?: unknown
  readonly f?: string | null
  readonly t?: unknown
  readonly p?: { readonly body?: { readonly dataStream?: string } } | null
}

interface RawCellMatrixLike {
  forValue?(callback: (row: number, column: number, cell: RawMatrixCell | null) => unknown): void
  getMatrix?(): Record<string, Record<string, RawMatrixCell | null | undefined> | undefined>
}

interface LiveWorksheetInternals {
  getSheet?(): {
    getCellMatrix?(): RawCellMatrixLike | null | undefined
  }
  getAllFloatDoms?(): readonly unknown[]
  getImages?(): readonly unknown[]
  getDrawings?(): readonly unknown[]
}

interface LiveRangeLike {
  getFormula?(): string | null | undefined
  getValue?(): unknown
  getCellDatas?(): readonly (readonly (RawMatrixCell | null | undefined)[])[]
  getRawValues?(): readonly (readonly unknown[])[]
  getValues?(): readonly (readonly unknown[])[]
}

function toCellScalar(value: unknown): CellScalar {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value
  }
  return null
}

function extractRichText(cell: RawMatrixCell | null | undefined): string | null {
  const stream = cell?.p?.body?.dataStream
  if (typeof stream !== 'string') return null
  const text = stream.replace(/\r\n$/, '').replace(/\r/g, '\n')
  return text.length > 0 ? text : null
}

function extractRawScalar(cell: RawMatrixCell | null | undefined): CellScalar {
  if (!cell) return null
  const plain = plainCellValue(cell.v, cell.t)
  const scalar = toCellScalar(plain)
  if (scalar !== null) return scalar
  return extractRichText(cell)
}

function readFormulaFromCell(cell: RawMatrixCell | null | undefined): string | undefined {
  return typeof cell?.f === 'string' && cell.f.length > 0 ? cell.f : undefined
}

export type LiveWorksheetCellsResult =
  | { readonly available: true; readonly cells: Record<string, CellState> }
  | { readonly available: false }

/**
 * Enumerates every populated cell on a live Univer worksheet directly from its
 * cell matrix (skipping style-only or cleared cells). Formula cells backfill
 * their evaluated result from the live grid when the raw matrix holds `null`.
 */
export function readLiveWorksheetCells(worksheet: UniverWorksheet): LiveWorksheetCellsResult {
  const internals = worksheet as unknown as LiveWorksheetInternals
  let matrix: RawCellMatrixLike | null | undefined
  try {
    matrix = internals.getSheet?.()?.getCellMatrix?.()
  } catch {
    return { available: false }
  }
  if (!matrix) return { available: false }

  const cells: Record<string, CellState> = {}
  const visit = (row: number, column: number, rawCell: RawMatrixCell | null | undefined): void => {
    if (!rawCell) return
    const formula = readFormulaFromCell(rawCell)
    let value = extractRawScalar(rawCell)
    if (formula === undefined && (value === null || value === '')) return
    const address = formatAddress(row, column)
    if (formula !== undefined && value === null) {
      try {
        const range = worksheet.getRange(address) as unknown as LiveRangeLike | null | undefined
        const computed = range?.getValue?.()
        value = toCellScalar(computed)
      } catch {
        // Keep null if the formula engine has not produced a value yet.
      }
    }
    cells[address] = formula !== undefined ? { value, formula } : { value }
  }

  if (typeof matrix.forValue === 'function') {
    matrix.forValue((row, column, cell) => {
      visit(row, column, cell)
    })
    return { available: true, cells }
  }
  if (typeof matrix.getMatrix === 'function') {
    const raw = matrix.getMatrix()
    for (const [rowKey, rowMap] of Object.entries(raw)) {
      if (!rowMap) continue
      const row = Number(rowKey)
      for (const [colKey, cell] of Object.entries(rowMap)) {
        visit(row, Number(colKey), cell)
      }
    }
    return { available: true, cells }
  }
  return { available: false }
}

export interface LiveCellRead {
  readonly value: CellScalar
  readonly formula?: string | undefined
  readonly rawValue?: CellScalar | undefined
  /** True when the range exposed formula inspection (real Univer FRange). */
  readonly hasFormulaApi: boolean
}

/**
 * Reads a single cell from a live Univer worksheet, safely handling both real
 * Univer ranges and minimal unit-test mocks.
 */
export function readLiveCell(worksheet: UniverWorksheet, address: string): LiveCellRead | null {
  let range: LiveRangeLike | null | undefined
  try {
    range = worksheet.getRange(address) as unknown as LiveRangeLike | null | undefined
  } catch {
    return null
  }
  if (!range) return null

  const hasFormulaApi =
    typeof range.getFormula === 'function' || typeof range.getCellDatas === 'function'
  let rawCell: RawMatrixCell | null | undefined
  try {
    rawCell = typeof range.getCellDatas === 'function' ? range.getCellDatas()?.[0]?.[0] : undefined
  } catch {
    rawCell = undefined
  }

  let formula: string | undefined
  try {
    const rawFormula = typeof range.getFormula === 'function' ? range.getFormula() : undefined
    formula =
      typeof rawFormula === 'string' && rawFormula.length > 0
        ? rawFormula
        : readFormulaFromCell(rawCell)
  } catch {
    formula = readFormulaFromCell(rawCell)
  }

  const rawValue = rawCell !== undefined ? extractRawScalar(rawCell) : undefined
  let displayValue: CellScalar
  try {
    displayValue =
      typeof range.getValue === 'function' ? toCellScalar(range.getValue()) : (rawValue ?? null)
  } catch {
    displayValue = rawValue ?? null
  }

  const value = displayValue !== null ? displayValue : (rawValue ?? null)
  return {
    value,
    ...(formula !== undefined ? { formula } : {}),
    ...(rawValue !== undefined ? { rawValue } : {}),
    hasFormulaApi,
  }
}

/**
 * Reads a rectangular range of raw/evaluated cell values directly from a live
 * Univer worksheet so demo-mode chart creation sees formula results and user
 * edits without losing numeric types to number-format display strings.
 */
export function readLiveRangeValues(
  worksheet: UniverWorksheet,
  rangeText: string,
): ChartGridValue[][] {
  const normalized = rangeText.toUpperCase().replace(/\$/g, '')
  const bounds = parseRange(normalized)
  const rowCount = bounds.endRow - bounds.startRow + 1
  const colCount = bounds.endColumn - bounds.startColumn + 1

  let fRange: LiveRangeLike | null | undefined
  try {
    fRange = worksheet.getRange(normalized) as unknown as LiveRangeLike | null | undefined
  } catch {
    fRange = undefined
  }

  if (fRange && typeof fRange.getRawValues === 'function') {
    const rawGrid = fRange.getRawValues()
    let cellDatas: readonly (readonly (RawMatrixCell | null | undefined)[])[] | undefined
    try {
      cellDatas = typeof fRange.getCellDatas === 'function' ? fRange.getCellDatas() : undefined
    } catch {
      cellDatas = undefined
    }
    let displayGrid: readonly (readonly unknown[])[] | undefined
    const getDisplay = (r: number, c: number): CellScalar => {
      if (displayGrid === undefined && typeof fRange?.getValues === 'function') {
        try {
          displayGrid = fRange.getValues()
        } catch {
          displayGrid = []
        }
      }
      return toCellScalar(displayGrid?.[r]?.[c])
    }

    const out: ChartGridValue[][] = []
    for (let r = 0; r < rowCount; r += 1) {
      const line: ChartGridValue[] = []
      for (let c = 0; c < colCount; c += 1) {
        const meta = cellDatas?.[r]?.[c]
        const raw = rawGrid[r]?.[c]
        let scalar = toCellScalar(plainCellValue(raw, meta?.t))
        if (scalar === null) {
          scalar = extractRichText(meta) ?? getDisplay(r, c)
        }
        line.push(scalar)
      }
      out.push(line)
    }
    return out
  }

  if (fRange && typeof fRange.getValues === 'function') {
    const displayGrid = fRange.getValues()
    const out: ChartGridValue[][] = []
    for (let r = 0; r < rowCount; r += 1) {
      const line: ChartGridValue[] = []
      for (let c = 0; c < colCount; c += 1) {
        line.push(toCellScalar(displayGrid[r]?.[c]))
      }
      out.push(line)
    }
    return out
  }

  const out: ChartGridValue[][] = []
  for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
    const line: ChartGridValue[] = []
    for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
      const cell = readLiveCell(worksheet, formatAddress(row, column))
      line.push(cell?.rawValue ?? cell?.value ?? null)
    }
    out.push(line)
  }
  return out
}

function cellsEqual(
  a: Readonly<Record<string, CellState>>,
  b: Readonly<Record<string, CellState>>,
): boolean {
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  for (const key of keysA) {
    const cellA = a[key]
    const cellB = b[key]
    if (!cellA || !cellB) return false
    if (cellA.value !== cellB.value || cellA.formula !== cellB.formula) return false
  }
  return true
}

function stringArraysEqual(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  const lenA = a?.length ?? 0
  const lenB = b?.length ?? 0
  if (lenA !== lenB) return false
  for (let i = 0; i < lenA; i += 1) {
    if (a?.[i] !== b?.[i]) return false
  }
  return true
}

function sheetsEquivalent(a: readonly WorksheetState[], b: readonly WorksheetState[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    const sheetA = a[i]
    const sheetB = b[i]
    if (!sheetA || !sheetB) return false
    if (sheetA.id !== sheetB.id || sheetA.name !== sheetB.name) return false
    if (!stringArraysEqual(sheetA.merges, sheetB.merges)) return false
    if (!cellsEqual(sheetA.cells, sheetB.cells)) return false
  }
  return true
}

function writeAdapterSnapshotInPlace(
  adapter: InMemoryWorkbookAdapter,
  snapshot: WorkbookSnapshot,
): boolean {
  const holder = adapter as unknown as { snapshot?: WorkbookSnapshot }
  if (!holder.snapshot || typeof holder.snapshot !== 'object') return false
  holder.snapshot = structuredClone(snapshot)
  return true
}

/**
 * Reconciles Univer's live workbook state (sheet order, user-added sheets with
 * their exact Univer `sheetId`, renames, deletions, merges, and live cell
 * values/formulas including evaluated formula results) into the in-memory
 * adapter snapshot without polluting adapter undo history or bumping revision.
 *
 * Intended to run right before demo-mode `propose_operations` or ribbon chart
 * insertion so plans always operate on the user's current grid.
 */
export function reconcileAdapterFromUniver(
  runtime: UniverRuntime | null,
  adapter: InMemoryWorkbookAdapter,
): boolean {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!workbook || typeof workbook.getSheets !== 'function') return false
  const liveSheets = workbook.getSheets()
  if (!Array.isArray(liveSheets) || liveSheets.length === 0) return false

  const current = adapter.getSnapshot()
  const existingById = new Map(current.sheets.map((sheet) => [sheet.id, sheet]))
  const nextSheets: WorksheetState[] = []

  for (const worksheet of liveSheets) {
    const id = worksheet.getSheetId()
    const name = worksheet.getSheetName()
    const prev = existingById.get(id)
    const live = readLiveWorksheetCells(worksheet)
    const cells: Record<string, CellState> = live.available
      ? live.cells
      : prev
        ? { ...prev.cells }
        : {}

    let merges = prev?.merges
    try {
      if (typeof worksheet.getMergedRanges === 'function') {
        const liveMerges = worksheet.getMergedRanges().map((range) => range.getA1Notation())
        if (live.available || liveMerges.length > 0) {
          merges = liveMerges.length > 0 ? liveMerges : undefined
        }
      }
    } catch {
      // Retain previous merges if the facade call fails.
    }

    nextSheets.push({
      id,
      name,
      cells,
      ...(prev?.gridRows !== undefined ? { gridRows: prev.gridRows } : {}),
      ...(prev?.gridColumns !== undefined ? { gridColumns: prev.gridColumns } : {}),
      ...(prev?.styles !== undefined ? { styles: prev.styles } : {}),
      ...(merges !== undefined && merges.length > 0 ? { merges } : {}),
      ...(prev?.rowHeights !== undefined ? { rowHeights: prev.rowHeights } : {}),
      ...(prev?.colWidths !== undefined ? { colWidths: prev.colWidths } : {}),
      ...(prev?.visuals !== undefined ? { visuals: prev.visuals } : {}),
    })
  }

  if (sheetsEquivalent(current.sheets, nextSheets)) return false
  return writeAdapterSnapshotInPlace(adapter, {
    revision: current.revision,
    sheets: nextSheets,
  })
}

/**
 * Backfills evaluated values from a live Univer range into the adapter snapshot
 * for `worksheet`'s sheet (preserving any formula text). Ensures demo-mode
 * `add_chart` always plots live computed formula results even when the raw
 * matrix did not cache `v` yet.
 */
export function syncLiveRangeValuesToAdapter(
  worksheet: UniverWorksheet,
  rangeText: string,
  adapter: InMemoryWorkbookAdapter,
): boolean {
  const sheetId = worksheet.getSheetId()
  const sheetName = worksheet.getSheetName()
  const bounds = parseRange(rangeText.toUpperCase().replace(/\$/g, ''))
  const values = readLiveRangeValues(worksheet, rangeText)

  const current = adapter.getSnapshot()
  const sheets = [...current.sheets]
  let sheetIndex = sheets.findIndex((candidate) => candidate.id === sheetId)
  if (sheetIndex < 0) {
    sheets.push({ id: sheetId, name: sheetName, cells: {} })
    sheetIndex = sheets.length - 1
  }
  const target = sheets[sheetIndex]
  if (!target) return false

  const nextCells: Record<string, CellState> = { ...target.cells }
  let changed = false
  for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
    for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
      const liveVal = values[row - bounds.startRow]?.[column - bounds.startColumn]
      if (liveVal === undefined) continue
      const address = formatAddress(row, column)
      const prev = nextCells[address]
      if (liveVal === null && prev === undefined) continue
      const nextCell: CellState =
        prev?.formula !== undefined ? { value: liveVal, formula: prev.formula } : { value: liveVal }
      if (prev?.value !== nextCell.value || prev?.formula !== nextCell.formula) {
        nextCells[address] = nextCell
        changed = true
      }
    }
  }

  if (!changed) return false
  sheets[sheetIndex] = { ...target, name: sheetName, cells: nextCells }
  return writeAdapterSnapshotInPlace(adapter, {
    revision: current.revision,
    sheets,
  })
}

/**
 * Live-grid emptiness check for `pruneEmptyDefaultSheet`: returns true ONLY
 * when Univer confirms zero populated cells and zero floating visual objects
 * on `sheetId`. Fails closed (`false`) whenever the live grid cannot be read.
 */
export function isLiveSheetEmpty(
  runtime: UniverRuntime | null,
  sheetId: string,
  adapter?: InMemoryWorkbookAdapter,
): boolean {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getSheetBySheetId(sheetId)
  if (!workbook || !worksheet) return false

  const live = readLiveWorksheetCells(worksheet)
  if (!live.available) return false
  if (Object.keys(live.cells).length > 0) return false

  const internals = worksheet as unknown as LiveWorksheetInternals
  try {
    if (typeof internals.getAllFloatDoms === 'function' && internals.getAllFloatDoms().length > 0) {
      return false
    }
  } catch {
    // Float DOM service unavailable; fall through to other visual checks.
  }
  try {
    if (typeof internals.getImages === 'function' && internals.getImages().length > 0) {
      return false
    }
  } catch {
    // Drawing service unavailable; fall through.
  }
  try {
    if (typeof internals.getDrawings === 'function' && internals.getDrawings().length > 0) {
      return false
    }
  } catch {
    // Drawing service unavailable; fall through.
  }

  if (adapter) {
    const snapshotSheet = adapter.getSnapshot().sheets.find((sheet) => sheet.id === sheetId)
    if ((snapshotSheet?.visuals?.length ?? 0) > 0) return false
  }

  return true
}
