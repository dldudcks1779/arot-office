/**
 * The results of the formulas the session's edits reach, for the save to write
 * into each formula cell's cached `<v>` (issue #1009). A file must not pair new
 * inputs with old results: readers without a formula engine take the cache as
 * it is.
 *
 * Where the values come from depends on which engine calculates the workbook:
 * the grid, when it holds the formulas live (fully loaded and closure
 * workbooks), or the sidecar, when the grid shows cached values only. Either
 * way the save waits until the last edit is calculated, but not beyond
 * SAVE_RECALC_TIMEOUT_MS. What could not be calculated in time, or at all, is
 * left out and reported through `complete`: the file keeps its own cache
 * there, and Excel recalculates it on open (`fullCalcOnLoad`).
 *
 * Only cells the edits reach are written, and cells the file holds no result
 * for. A result where the engine differs from the program that wrote the file
 * must not replace a cache no edit made wrong.
 */
import { ERROR_TYPE_SET, type ErrorType } from '@univerjs/engine-formula'

import type { WorkbookRecalcRequest } from '../shared/desktop-api'
import { isManualCalculation } from './calc-options'
import { plainCellValue, toRecalcUserInput, type JournalEntry } from './edit-journal'
import { cachedFallbackValue, COORDINATE_SHIFTING_OPS } from './formula-cached-fallback'
import { cellKey, closureFetchRanges, keyColumn, keyRow } from './formula-closure'
import {
  dependentFormulas,
  type ChangedArea,
  type FormulaCellText,
  type FormulaSources,
} from './formula-dependents'
import { formulaEngineIdle } from './formula-stream-hold'
import { isErrorResult, type CachedFormulaValue } from './formula-values'
import { sharedFormulaResolverFor } from './shared-formula-journal'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import {
  formulaIndexTruncated,
  recalcCellValue,
  recalcFormulaCellKeys,
  recalcResultKeepsCache,
  RECALC_MAX_FAILURES,
} from './univer-sync'

/** The longest a save waits for formula results; past it, it saves without them. */
export const SAVE_RECALC_TIMEOUT_MS = 30_000

const POLL_MS = 25
const BUSY_RETRY_MS = 250
/** How long a full load may take to start, just after the workbook opened. */
const LOAD_START_MS = 1_000
/** Per-request bounds of the recalculation (desktop-api.ts, recalc.rs). */
const MAX_EDITS = 10_000
const MAX_READ_CELLS = 20_000
const MAX_READS = 200
/** The save request's cap on one cached text (desktop-api.ts `formulaValues`). */
const MAX_TEXT_LENGTH = 10_000

const LAST_ROW = 1_048_575
const LAST_COLUMN = 16_383

export interface SaveFormulaValues {
  readonly values: CachedFormulaValue[]
  /** false: some formula an edit reaches keeps the result the file had before */
  readonly complete: boolean
}

const NOT_CALCULATED: SaveFormulaValues = { values: [], complete: false }

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const isContent = (entry: JournalEntry): boolean => entry.hasValue || entry.formula !== undefined

const shiftsCells = (state: LazyWorkbookState, sheetId: string): boolean =>
  state.editJournal.structuralOps
    .get(sheetId)
    ?.some((op) => COORDINATE_SHIFTING_OPS.has(op.kind)) === true

/** Whether anything this session changed can have changed a formula's result. */
export function editsReachFormulas(state: LazyWorkbookState): boolean {
  const journal = state.editJournal
  if (journal.sheets.removed.size > 0 || journal.definedNames.dirty) return true
  for (const fills of journal.bulkConstantFills.values()) if (fills.length > 0) return true
  for (const sheetId of journal.structuralOps.keys()) if (shiftsCells(state, sheetId)) return true
  for (const entries of journal.cells.values()) {
    for (const entry of entries.values()) if (isContent(entry)) return true
  }
  // Every edit was taken back, but the results on hand are still theirs.
  return (
    (state.recalc?.overlay.size ?? 0) > 0 && (state.recalc.running || state.recalc.timer !== null)
  )
}

function changedAreas(state: LazyWorkbookState): ChangedArea[] {
  const journal = state.editJournal
  const areas: ChangedArea[] = []
  for (const [sheetId, entries] of journal.cells) {
    for (const entry of entries.values()) {
      if (!isContent(entry)) continue
      areas.push({
        sheetId,
        startRow: entry.row,
        endRow: entry.row,
        startColumn: entry.column,
        endColumn: entry.column,
      })
    }
  }
  for (const [sheetId, fills] of journal.bulkConstantFills) {
    for (const { startRow, endRow, startColumn, endColumn } of fills) {
      areas.push({ sheetId, startRow, endRow, startColumn, endColumn })
    }
  }
  for (const [sheetId, ops] of journal.structuralOps) {
    for (const op of ops) {
      if (!COORDINATE_SHIFTING_OPS.has(op.kind) || !('index' in op)) continue
      // From the line before the change on: a range that lost its last lines
      // now ends there.
      const first = Math.max(0, ('before' in op ? Math.min(op.index, op.before) : op.index) - 1)
      const columns = op.kind === 'insert-cols' || op.kind === 'remove-cols'
      areas.push({
        sheetId,
        startRow: columns ? 0 : first,
        endRow: LAST_ROW,
        startColumn: columns ? first : 0,
        endColumn: LAST_COLUMN,
      })
    }
  }
  return areas
}

function definedNameBodies(state: LazyWorkbookState): Map<string, string[]> {
  const names = new Map<string, string[]>()
  // Redefined names: the open-time bodies say nothing any more, and formulas
  // with a name not listed here are always counted in.
  if (state.editJournal.definedNames.dirty) return names
  for (const { name, formula } of state.file.definedNames ?? []) {
    const key = name.toLowerCase()
    names.set(key, [...(names.get(key) ?? []), formula])
  }
  return names
}

const sameValue = (
  left: string | number | boolean | undefined,
  right: string | number | boolean,
): boolean => {
  if (left === undefined) return right === ''
  if (typeof left === 'number' && typeof right === 'number') {
    // 15 significant digits, what Excel shows and compares
    return left === right || Math.abs(left - right) <= Math.abs(left) * 1e-15
  }
  return left === right
}

const toCachedValue = (
  value: string | number | boolean,
  isError: boolean,
): CachedFormulaValue['value'] => (isError ? { error: String(value) } : value)

/** Resolves to undefined when `work` is not done by the deadline. */
async function byDeadline<T>(work: Promise<T>, deadline: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), Math.max(0, deadline - Date.now()))
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The values to save, once the last edit is calculated. On return the journal
 * is the one they were calculated for, as long as the caller reads it before
 * giving way to other work.
 */
export async function refreshedFormulaValues(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  stillOpen: () => boolean,
  timeoutMs = SAVE_RECALC_TIMEOUT_MS,
): Promise<SaveFormulaValues> {
  const deadline = Date.now() + timeoutMs
  try {
    return await (state.formulaMode || state.closure.status === 'active'
      ? gridValues(runtime, state, stillOpen, deadline)
      : sidecarValues(state, stillOpen, deadline))
  } catch {
    // An engine that rejects the workbook or an edit, or anything else that
    // goes wrong here, must not cost the user the save: it goes without results.
    return NOT_CALCULATED
  }
}

async function gridValues(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  stillOpen: () => boolean,
  deadline: number,
): Promise<SaveFormulaValues> {
  // Manual calculation: the results on screen are the ones asked for.
  if (!isManualCalculation(runtime)) {
    const settled = (): boolean =>
      (!state.formulaMode || state.flags.preloadComplete) && formulaEngineIdle(runtime)
    const loadStartsBy = Date.now() + LOAD_START_MS
    while (!settled()) {
      if (!stillOpen() || Date.now() >= deadline) return NOT_CALCULATED
      // A load that failed is not coming back: do not wait for its end.
      const { preloadComplete, preloadRunning } = state.flags
      const loads = !state.formulaMode || preloadComplete || preloadRunning
      if (!loads && Date.now() >= loadStartsBy) return NOT_CALCULATED
      await sleep(POLL_MS)
    }
  }
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!stillOpen() || !workbook) return NOT_CALCULATED

  const removedSheets = state.editJournal.sheets.removed
  const sheetIds = new Map<string, string>()
  const formulas: FormulaCellText[] = []
  const live = new Map<FormulaCellText, { v?: unknown; t?: unknown; f: string }>()
  for (const worksheet of workbook.getSheets()) {
    const sheetId = worksheet.getSheetId()
    sheetIds.set(worksheet.getSheetName().toLowerCase(), sheetId)
    const resolveShared = sharedFormulaResolverFor(runtime, sheetId)
    const present = new Set<string>()
    worksheet
      .getSheet()
      .getCellMatrix()
      .forValue((row, column, cell) => {
        if (!cell) return
        const formula = cell.f || (cell.si ? resolveShared(row, column, cell.si) : null)
        if (!formula) return
        const text = { sheetId, row, column, formula }
        formulas.push(text)
        live.set(text, { v: cell.v, t: cell.t, f: formula })
        present.add(`${row}:${column}`)
      })
    // Formulas the grid shows from the file's cache (see formulaKeepsCache):
    // no value to write, but an edit that reaches one leaves the cache behind.
    if (shiftsCells(state, sheetId)) continue
    const entries = state.editJournal.cells.get(sheetId)
    for (const [key, formula] of state.formulaText.get(sheetId) ?? []) {
      const entry = entries?.get(key)
      if (present.has(key) || (entry && isContent(entry))) continue
      const [row, column] = key.split(':').map(Number)
      formulas.push({ sheetId, row: row!, column: column!, formula })
    }
  }

  const { reached, unknown } = dependentFormulas(formulas, changedAreas(state), {
    sheetIds,
    names: definedNameBodies(state),
  })
  const values: CachedFormulaValue[] = []
  let complete = true
  for (const cell of formulas) {
    const { sheetId, row, column } = cell
    const written = state.editJournal.cells.get(sheetId)?.get(`${row}:${column}`)
    const isWritten = written?.formula !== undefined
    // A formula that lost what it read to a removed sheet or line
    const isBroken = removedSheets.size > 0 && cell.formula?.includes('#REF!') === true
    const isReached = reached.has(cell) || isWritten || isBroken
    // The recorded results sit at the file's rows and columns.
    const inPlace = !isWritten && !shiftsCells(state, sheetId)
    const cached = inPlace
      ? state.cachedFormulaValues.get(sheetId)?.get(`${row}:${column}`)
      : undefined
    if (!isReached && !unknown.has(cell) && !(inPlace && cached === undefined)) continue
    const result = live.get(cell)
    const value = result ? plainCellValue(result.v, result.t) : undefined
    if (
      !result ||
      (typeof value !== 'string' && typeof value !== 'boolean' && !Number.isFinite(value)) ||
      !isCacheable(value as string | number | boolean) ||
      (typeof value === 'string' &&
        ERROR_TYPE_SET.has(value as ErrorType) &&
        cachedFallbackValue(state, sheetId, row, column, value, result.f) !== undefined)
    ) {
      if (isReached) complete = false
      continue
    }
    const scalar = value as string | number | boolean
    if (inPlace && sameValue(cached, scalar)) continue
    values.push({ sheetId, row, column, value: toCachedValue(scalar, isErrorResult(scalar)) })
  }
  return { values, complete }
}

/** False for an engine's own failure and for a text the save request cannot carry. */
function isCacheable(value: string | number | boolean): boolean {
  if (typeof value !== 'string') return true
  if (value === '#NAME?' || value === '#ERROR!') return false
  if (ERROR_TYPE_SET.has(value as ErrorType)) return isErrorResult(value)
  return value.length <= MAX_TEXT_LENGTH
}

type RecalcEdit = WorkbookRecalcRequest['edits'][number]

/**
 * The session's content as the sidecar's engine takes it, with the journal
 * records it was read from (records are replaced, never changed, so comparing
 * them tells whether the journal moved on). Null when the engine cannot
 * represent the session: it reads the file from disk, where rows, sheets and
 * names are still the old ones.
 */
function sidecarEdits(
  state: LazyWorkbookState,
): { edits: RecalcEdit[]; records: unknown[] } | null {
  const journal = state.editJournal
  if (journal.sheets.removed.size > 0 || journal.sheets.renamed.size > 0) return null
  if (journal.definedNames.dirty || state.file.date1904 === true) return null
  for (const sheetId of journal.structuralOps.keys()) if (shiftsCells(state, sheetId)) return null
  for (const added of journal.sheets.added.values()) if (added.sourceSheetId) return null
  const edits: RecalcEdit[] = []
  const records: unknown[] = []
  for (const [sheetId, entries] of journal.cells) {
    for (const entry of entries.values()) {
      if (!isContent(entry)) continue
      if (journal.sheets.added.has(sheetId) || edits.length >= MAX_EDITS) return null
      edits.push({
        sheetId,
        row: entry.row,
        column: entry.column,
        input: toRecalcUserInput(entry),
      })
      records.push(entry)
    }
  }
  for (const [sheetId, fills] of journal.bulkConstantFills) {
    if (fills.length === 0) continue
    if (journal.sheets.added.has(sheetId)) return null
    const entries = journal.cells.get(sheetId)
    const filled = new Map<number, RecalcEdit>()
    for (const fill of fills) {
      for (let row = fill.startRow; row <= fill.endRow; row += 1) {
        for (let column = fill.startColumn; column <= fill.endColumn; column += 1) {
          const entry = entries?.get(`${row}:${column}`)
          if (entry && isContent(entry)) continue
          if (edits.length + filled.size >= MAX_EDITS) return null
          filled.set(cellKey(row, column), {
            sheetId,
            row,
            column,
            input: toRecalcUserInput({ row, column, hasValue: true, value: fill.value }),
          })
        }
      }
      records.push(fill)
    }
    edits.push(...filled.values())
  }
  return { edits, records }
}

const sameRecords = (left: readonly unknown[], right: readonly unknown[]): boolean =>
  left.length === right.length && left.every((record, index) => record === right[index])

/** Every formula cell of the streamed file with the session's own on top; null when it cannot be listed. */
async function streamedFormulas(
  state: LazyWorkbookState,
  stillOpen: () => boolean,
  deadline: number,
): Promise<FormulaCellText[] | null> {
  const formulas: FormulaCellText[] = []
  for (const { id: sheetId } of state.file.sheets) {
    let keys: ReadonlySet<number> | null | undefined
    for (;;) {
      if (!stillOpen() || Date.now() >= deadline) return null
      keys = await byDeadline(recalcFormulaCellKeys(state, sheetId), deadline)
      if (formulaIndexTruncated(state, sheetId)) return null
      if (keys) break
      await sleep(BUSY_RETRY_MS)
    }
    const entries = state.editJournal.cells.get(sheetId)
    const texts = state.formulaText.get(sheetId)
    const shared = state.sharedFormulaGroups.get(sheetId)
    for (const key of keys) {
      const row = keyRow(key)
      const column = keyColumn(key)
      const entry = entries?.get(`${row}:${column}`)
      if (entry && isContent(entry)) continue
      const formula = texts?.get(`${row}:${column}`) ?? shared?.textAt(row, column) ?? undefined
      formulas.push({ sheetId, row, column, formula })
    }
    for (const entry of entries?.values() ?? []) {
      if (entry.formula === undefined) continue
      formulas.push({ sheetId, row: entry.row, column: entry.column, formula: entry.formula })
    }
  }
  return formulas
}

/** The reads that cover the cells, split to fit the request bounds. */
function readRequests(
  cells: ReadonlyMap<string, ReadonlySet<number>>,
): WorkbookRecalcRequest['reads'][] {
  const requests: WorkbookRecalcRequest['reads'][] = []
  let current: WorkbookRecalcRequest['reads'] = []
  let size = 0
  for (const [sheetId, keys] of cells) {
    for (const range of closureFetchRanges(keys)) {
      const area = (range.endRow - range.startRow + 1) * (range.endColumn - range.startColumn + 1)
      if (current.length > 0 && (size + area > MAX_READ_CELLS || current.length >= MAX_READS)) {
        requests.push(current)
        current = []
        size = 0
      }
      current.push({ sheetId, range })
      size += area
    }
  }
  if (current.length > 0) requests.push(current)
  return requests
}

async function sidecarValues(
  state: LazyWorkbookState,
  stillOpen: () => boolean,
  deadline: number,
): Promise<SaveFormulaValues> {
  // A cell typed meanwhile (typing goes on during a save) starts it over.
  while (stillOpen() && Date.now() < deadline) {
    const session = sidecarEdits(state)
    const result = await sidecarPass(state, session?.edits ?? null, stillOpen, deadline)
    if (result === null) return NOT_CALCULATED
    const now = sidecarEdits(state)
    if (session === null ? now === null : now && sameRecords(session.records, now.records)) {
      return result
    }
  }
  return NOT_CALCULATED
}

async function sidecarPass(
  state: LazyWorkbookState,
  edits: RecalcEdit[] | null,
  stillOpen: () => boolean,
  deadline: number,
): Promise<SaveFormulaValues | null> {
  const formulas = await streamedFormulas(state, stillOpen, deadline)
  if (!formulas) return null
  const sheetIds: FormulaSources['sheetIds'] = new Map(
    state.file.sheets.map((sheet) => [sheet.name.toLowerCase(), sheet.id]),
  )
  const { reached, unknown } = dependentFormulas(formulas, changedAreas(state), {
    sheetIds,
    names: definedNameBodies(state),
  })
  const wanted = new Map<string, Set<number>>()
  const reachedCells = new Map<string, FormulaCellText>()
  const want = (sheetId: string, row: number, column: number): void => {
    let keys = wanted.get(sheetId)
    if (!keys) wanted.set(sheetId, (keys = new Set()))
    keys.add(cellKey(row, column))
  }
  const texts = new Map<string, string | undefined>()
  for (const cell of formulas) {
    const isWritten =
      state.editJournal.cells.get(cell.sheetId)?.get(`${cell.row}:${cell.column}`)?.formula !==
      undefined
    const isReached = reached.has(cell) || isWritten
    if (!isReached && !unknown.has(cell)) continue
    want(cell.sheetId, cell.row, cell.column)
    const at = `${cell.sheetId}!${cell.row}:${cell.column}`
    texts.set(at, cell.formula)
    if (isReached) reachedCells.set(at, cell)
  }
  // Results on screen where the file has none (as far as known): asked for
  // again, since those at hand may be of an earlier edit.
  for (const [sheetId, cells] of state.recalc.overlay) {
    const cached = state.cachedFormulaValues.get(sheetId)
    for (const key of cells.keys()) {
      if (cached?.has(key)) continue
      const [row, column] = key.split(':').map(Number)
      want(sheetId, row!, column!)
    }
  }
  if (wanted.size === 0) return { values: [], complete: true }
  if (
    edits === null ||
    state.recalc.engineOverBudget ||
    state.recalc.failures >= RECALC_MAX_FAILURES
  ) {
    return null
  }

  const values: CachedFormulaValue[] = []
  for (const reads of readRequests(wanted)) {
    const cells = await recalculate(state, edits, reads, stillOpen, deadline)
    if (!cells) return null
    for (const cell of cells) {
      const { sheetId, row, column } = cell
      if (!cell.isFormula || !wanted.get(sheetId)?.has(cellKey(row, column))) continue
      const key = `${row}:${column}`
      const at = `${sheetId}!${key}`
      const written = state.editJournal.cells.get(sheetId)?.get(key)?.formula !== undefined
      const cached = state.cachedFormulaValues.get(sheetId)?.get(key)
      const formula = texts.get(at) ?? state.formulaText.get(sheetId)?.get(key)
      const value = recalcCellValue(cell)
      if (
        recalcResultKeepsCache(cell.formatted, formula, cached, edits.length > 0) ||
        !isCacheable(value)
      ) {
        continue
      }
      reachedCells.delete(at)
      if (!written && sameValue(cached, value)) continue
      values.push({ sheetId, row, column, value: toCachedValue(value, cell.isError === true) })
    }
  }
  return { values, complete: reachedCells.size === 0 }
}

/** One recalculation, waiting out the one under way (the engine takes one at a time). */
async function recalculate(
  state: LazyWorkbookState,
  edits: RecalcEdit[],
  reads: WorkbookRecalcRequest['reads'],
  stillOpen: () => boolean,
  deadline: number,
) {
  while (stillOpen() && Date.now() < deadline) {
    try {
      const result = await byDeadline(
        window.desktopApi.recalcWorkbook({ sessionId: state.file.sessionId, edits, reads }),
        deadline,
      )
      return result?.cells ?? null
    } catch (error: unknown) {
      const busy =
        error instanceof Error && error.message.includes('busy with another recalculation')
      if (!busy) throw error
      await sleep(BUSY_RETRY_MS)
    }
  }
  return null
}
