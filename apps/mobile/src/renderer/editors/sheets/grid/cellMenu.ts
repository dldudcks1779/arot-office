/**
 * Cell long-press and right-click menu logic (V5): selection targeting
 * (keeping multi-cell selections when pressing inside, expanding to a merged
 * cell when pressing outside), A1 header formatting, PC Univer command
 * dispatch (clipboard, paste special, clear, row/column insert & delete,
 * 4-direction cell shifts, and filter by selected cell), and integration with
 * PR #734's busy/edit-hold guard and streamed-workbook full-load gate, plus
 * continuous fill down / right (spec B5) through Univer's drag auto-fill.
 */
import {
  ColorKit,
  ICommandService,
  IUniverInstanceService,
  RANGE_TYPE,
  extractPureTextFromCell,
  type ICellData,
  type IRange,
  type Nullable,
} from '@univerjs/core'
import {
  ClearSelectionAllCommand,
  ClearSelectionContentCommand,
  ClearSelectionFormatCommand,
  SheetsSelectionsService,
  getSheetCommandTarget,
} from '@univerjs/sheets'
import {
  ClearSheetsFilterCriteriaCommand,
  SetSheetsFilterCriteriaCommand,
  SheetsFilterService,
  SmartToggleSheetsFilterCommand,
  type IFilterColumn,
} from '@univerjs/sheets-filter'
import { CopyCommand, CutCommand, PasteCommand } from '@univerjs/ui'
import type { Lang } from '@genoffice/i18n'
import { columnLabel } from '@genoffice/xlsx-gateway/domain/cell-address'
import { getLang, t } from '../../../../../../sheets/src/renderer/i18n/locale'
import { translateMobile } from '../../../i18n'
import {
  DELETE_RANGE_LEFT_COMMAND,
  DELETE_RANGE_UP_COMMAND,
  INSERT_COLS_COMMAND,
  INSERT_RANGE_DOWN_COMMAND,
  INSERT_RANGE_RIGHT_COMMAND,
  INSERT_ROWS_COMMAND,
  REMOVE_COLS_COMMAND,
  REMOVE_ROWS_COMMAND,
  cellsCommandParams,
} from '../../../../../../sheets/src/renderer/insert-delete-cells'
import { filterCriteriaForText } from '../../../../../../sheets/src/renderer/pick-from-list'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'
import { netAxisDelta } from '../../../../../../sheets/src/renderer/view-transform'
import { pcLoadBudget } from './pcGridModules'
import { pcReorderGate } from '../journal/pcJournalModules'
import type { MobileGrid } from './mobileGrid'
import type { FullLoadPrompt } from '../toolbar/runRibbon'

export type CellMenuCommandAction =
  | 'cut'
  | 'copy'
  | 'paste'
  | 'pasteValue'
  | 'pasteFormula'
  | 'pasteFormat'
  | 'pasteColWidth'
  | 'pasteBesidesBorder'
  | 'clearContent'
  | 'clearFormat'
  | 'clearAll'
  | 'insertRow'
  | 'insertCol'
  | 'insertShiftRight'
  | 'insertShiftDown'
  | 'deleteRow'
  | 'deleteCol'
  | 'deleteShiftLeft'
  | 'deleteShiftUp'

export type CellMenuFilterAction = 'filterByValue' | 'filterByFill' | 'filterByFont' | 'clearFilter'

export type CellMenuFillAction = 'fillDown' | 'fillRight'

export type CellMenuAction = CellMenuCommandAction | CellMenuFilterAction | CellMenuFillAction

/** Exact PC Univer command id for each direct cell-menu action. */
export const CELL_MENU_COMMANDS: Readonly<Record<CellMenuCommandAction, string>> = {
  cut: CutCommand.id,
  copy: CopyCommand.id,
  paste: PasteCommand.id,
  pasteValue: 'sheet.command.paste-value',
  pasteFormula: 'sheet.command.paste-formula',
  pasteFormat: 'sheet.command.paste-format',
  pasteColWidth: 'sheet.command.paste-col-width',
  pasteBesidesBorder: 'sheet.command.paste-besides-border',
  clearContent: ClearSelectionContentCommand.id,
  clearFormat: ClearSelectionFormatCommand.id,
  clearAll: ClearSelectionAllCommand.id,
  insertRow: INSERT_ROWS_COMMAND,
  insertCol: INSERT_COLS_COMMAND,
  insertShiftRight: INSERT_RANGE_RIGHT_COMMAND,
  insertShiftDown: INSERT_RANGE_DOWN_COMMAND,
  deleteRow: REMOVE_ROWS_COMMAND,
  deleteCol: REMOVE_COLS_COMMAND,
  deleteShiftLeft: DELETE_RANGE_LEFT_COMMAND,
  deleteShiftUp: DELETE_RANGE_UP_COMMAND,
}

export interface RunCellMenuOptions {
  /** UI language for mobile-specific notices (defaults to active module language). */
  readonly lang?: Lang
  /** Called when a filter action needs the streamed workbook loaded first. */
  readonly onFullLoadPrompt?: (prompt: FullLoadPrompt) => void
  /** Called for user-facing notices (such as "loading..." or filter unavailable). */
  readonly onMessage?: (message: string) => void
}

function selections(runtime: UniverRuntime) {
  return runtime.univer.__getInjector().get(SheetsSelectionsService)
}

/** Whether `(row, column)` lies inside any currently active selection range. */
export function isCellInSelection(runtime: UniverRuntime, row: number, column: number): boolean {
  return (selections(runtime).getCurrentSelections() ?? []).some(
    ({ range }) =>
      row >= range.startRow &&
      row <= range.endRow &&
      column >= range.startColumn &&
      column <= range.endColumn,
  )
}

/**
 * Selects the cell under the long press / right-click, unless `keepSelection`
 * is true and the cell is already inside the selection (preserving multi-cell
 * selections like Excel). Expands to the full merged range when hitting a
 * merged cell. Does not focus Univer's hidden editor input.
 */
export function selectCellForMenu(
  runtime: UniverRuntime,
  row: number,
  column: number,
  keepSelection = false,
): void {
  if (keepSelection && isCellInSelection(runtime, row, column)) return
  const injector = runtime.univer.__getInjector()
  const target = getSheetCommandTarget(injector.get(IUniverInstanceService))
  if (!target) return
  const { worksheet, unitId, subUnitId } = target
  const maxRow = worksheet.getRowCount() - 1
  const maxCol = worksheet.getColumnCount() - 1
  if (row < 0 || column < 0 || row > maxRow || column > maxCol) return

  const merge = worksheet
    .getMergeData()
    .find(
      (area) =>
        row >= area.startRow &&
        row <= area.endRow &&
        column >= area.startColumn &&
        column <= area.endColumn,
    )
  const range: IRange = merge
    ? {
        startRow: merge.startRow,
        endRow: merge.endRow,
        startColumn: merge.startColumn,
        endColumn: merge.endColumn,
        rangeType: RANGE_TYPE.NORMAL,
      }
    : {
        startRow: row,
        endRow: row,
        startColumn: column,
        endColumn: column,
        rangeType: RANGE_TYPE.NORMAL,
      }
  injector.get(SheetsSelectionsService).setSelections(unitId, subUnitId, [
    {
      range,
      primary: {
        actualRow: range.startRow,
        actualColumn: range.startColumn,
        startRow: range.startRow,
        endRow: range.endRow,
        startColumn: range.startColumn,
        endColumn: range.endColumn,
        isMerged: merge !== undefined,
        isMergedMainCell: merge !== undefined,
      },
      style: null,
    },
  ])
}

/** Formats one IRange in Excel A1 notation (`B4` or `B4:D10`). */
export function formatRangeA1(range: IRange): string {
  const start = `${columnLabel(range.startColumn)}${range.startRow + 1}`
  if (range.startRow === range.endRow && range.startColumn === range.endColumn) return start
  return `${start}:${columnLabel(range.endColumn)}${range.endRow + 1}`
}

/** A1 label of the current selection (for the CellMenuSheet header). */
export function selectionA1Label(runtime: UniverRuntime): string {
  const range = selections(runtime).getCurrentLastSelection()?.range
  if (!range) return ''
  return formatRangeA1(range)
}

function fullLoadFilterVerdict(grid: MobileGrid): FullLoadPrompt | 'loading' | null {
  const state = grid.lazyWorkbookRef.current
  const sheetId = grid.runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
  if (!state || state.flags.preloadComplete) return null
  if (sheetId !== undefined && state.editJournal.sheets.added.has(sheetId)) return null
  const verdict = pcReorderGate.fullLoadGate({
    formulaMode: state.formulaMode,
    preloadRunning: state.flags.preloadRunning,
    cellCounts: pcLoadBudget.workbookCellCounts(state.file.sheets),
  })
  if (verdict === 'loading') return 'loading'
  if (verdict === 'offerFullLoad') return 'ask'
  return 'tooLarge'
}

async function runFilterByCell(
  grid: MobileGrid,
  by: 'value' | 'fill' | 'font',
  onNoMatch: () => void,
): Promise<boolean> {
  const { runtime } = grid
  const injector = runtime.univer.__getInjector()
  const target = getSheetCommandTarget(injector.get(IUniverInstanceService))
  const selection = injector.get(SheetsSelectionsService).getCurrentLastSelection()
  if (!target || !selection) {
    onNoMatch()
    return false
  }
  const row = selection.primary?.actualRow ?? selection.range.startRow
  const col = selection.primary?.actualColumn ?? selection.range.startColumn
  const { unitId, subUnitId, worksheet } = target
  const filterService = injector.get(SheetsFilterService)
  const commandService = injector.get(ICommandService)
  let model = filterService.getFilterModel(unitId, subUnitId)
  if (!model) {
    // Clear any stale notice before toggling so a protection/view guard refusal
    // is not doubled by the "cannot filter by the selected cell" message.
    grid.takeNotice?.()
    await commandService.executeCommand(SmartToggleSheetsFilterCommand.id)
    model = filterService.getFilterModel(unitId, subUnitId)
    if (!model) {
      if (!grid.takeNotice?.()) onNoMatch()
      return false
    }
  }
  const range = model.getRange()
  if (col < range.startColumn || col > range.endColumn) {
    onNoMatch()
    return false
  }
  let criteria: IFilterColumn
  if (by === 'value') {
    criteria = {
      colId: col,
      filters: filterCriteriaForText(extractPureTextFromCell(worksheet.getCell(row, col))),
    }
  } else {
    const style = worksheet.getComposedCellStyle(row, col)
    const rgb = by === 'fill' ? style.bg?.rgb : style.cl?.rgb
    const color = rgb ? new ColorKit(rgb).toRgbString() : null
    // Matches PC cell-context-menu.ts: default font is black, default fill is "no fill".
    criteria =
      by === 'fill'
        ? { colId: col, colorFilters: { cellFillColors: [color] } }
        : { colId: col, colorFilters: { cellTextColors: [color ?? 'rgb(0,0,0)'] } }
  }
  return (
    (await commandService.executeCommand(SetSheetsFilterCriteriaCommand.id, {
      unitId,
      subUnitId,
      col,
      criteria,
    })) === true
  )
}

/** Univer's drag auto-fill command; continuous fill runs through it. */
export const CONTINUOUS_FILL_COMMAND = 'sheet.command.auto-fill'

export type ContinuousFillDirection = 'down' | 'right'

export type ContinuousFillRefusal = 'multipleRanges' | 'noValues' | 'noEmptyCells'

export type ContinuousFillPlan =
  | { readonly kind: 'fill'; readonly source: IRange; readonly target: IRange }
  | { readonly kind: 'refused'; readonly reason: ContinuousFillRefusal }

/** Mobile string shown when continuous fill is refused for each reason. */
export const CONTINUOUS_FILL_REFUSAL_KEYS = {
  multipleRanges: 'sheetsFillMultipleRanges',
  noValues: 'sheetsFillNoValues',
  noEmptyCells: 'sheetsFillNoEmptyCells',
} as const satisfies Record<ContinuousFillRefusal, string>

/**
 * A cell counts as empty for continuous fill when it has neither a value nor a
 * formula; a cell carrying only formatting is empty.
 */
export function isEmptyFillCell(cell: Nullable<ICellData>): boolean {
  if (!cell) return true
  if (cell.f || cell.si) return false
  if (cell.v !== undefined && cell.v !== null && cell.v !== '') return false
  const text = cell.p?.body?.dataStream
  return !text || text.replace(/[\r\n]/g, '').length === 0
}

/**
 * Source and target of a continuous fill (pure). Downwards the source runs from
 * the selection's first row to the last row with any non-empty cell in the
 * selected columns (blank rows inside it stay in it); the rows after it, all
 * empty by construction, are the fill area. `target` is source plus fill area,
 * the shape Univer's auto-fill expects. Rightwards swaps rows and columns.
 */
export function planContinuousFill(
  ranges: readonly IRange[],
  direction: ContinuousFillDirection,
  cellAt: (row: number, column: number) => Nullable<ICellData>,
): ContinuousFillPlan {
  if (ranges.length > 1) return { kind: 'refused', reason: 'multipleRanges' }
  const selected = ranges[0]
  if (!selected) return { kind: 'refused', reason: 'noValues' }
  const { startRow, endRow, startColumn, endColumn } = selected
  const down = direction === 'down'
  const lineStart = down ? startRow : startColumn
  const lineEnd = down ? endRow : endColumn
  const crossStart = down ? startColumn : startRow
  const crossEnd = down ? endColumn : endRow
  let last = -1
  for (let line = lineEnd; line >= lineStart && last < 0; line -= 1) {
    for (let cross = crossStart; cross <= crossEnd; cross += 1) {
      if (!isEmptyFillCell(down ? cellAt(line, cross) : cellAt(cross, line))) {
        last = line
        break
      }
    }
  }
  if (last < 0) return { kind: 'refused', reason: 'noValues' }
  if (last === lineEnd) return { kind: 'refused', reason: 'noEmptyCells' }
  const target = { startRow, endRow, startColumn, endColumn }
  const source = down ? { ...target, endRow: last } : { ...target, endColumn: last }
  return { kind: 'fill', source, target }
}

/**
 * Whether the selection may hold cells not streamed in yet (they would look
 * empty). Mirrors the edit journal's auto-fill gate: rows and columns past the
 * file's extent never held data, so only the part inside it must be loaded.
 */
function selectionNeedsLoad(grid: MobileGrid, selected: IRange): boolean {
  const state = grid.lazyWorkbookRef.current
  if (!state || state.flags.preloadComplete) return false
  const sheetId = grid.runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
  if (sheetId === undefined) return false
  if (state.editJournal.sheets.added.has(sheetId)) return false
  const sheet = state.file.sheets.find((candidate) => candidate.id === sheetId)
  if (!sheet) return false
  const ops = state.editJournal.structuralOps.get(sheetId) ?? []
  const endRow = Math.min(selected.endRow, sheet.rowCount + netAxisDelta(ops, 'row') - 1)
  const endColumn = Math.min(
    selected.endColumn,
    sheet.columnCount + netAxisDelta(ops, 'column') - 1,
  )
  if (endRow < selected.startRow || endColumn < selected.startColumn) return false
  const loaded = state.loadedRanges.get(sheetId)
  return !(
    loaded &&
    selected.startRow >= loaded.startRow &&
    endRow <= loaded.endRow &&
    selected.startColumn >= loaded.startColumn &&
    endColumn <= loaded.endColumn
  )
}

/**
 * The plan for continuous fill on the current selection, or `'needsLoad'` when
 * the selection reaches cells not loaded yet (checked before reading any cell).
 */
export function continuousFillVerdict(
  grid: MobileGrid,
  direction: ContinuousFillDirection,
): ContinuousFillPlan | 'needsLoad' {
  const injector = grid.runtime.univer.__getInjector()
  const ranges = (injector.get(SheetsSelectionsService).getCurrentSelections() ?? []).map(
    ({ range }) => range,
  )
  if (ranges.length > 1) return { kind: 'refused', reason: 'multipleRanges' }
  const selected = ranges[0]
  if (selected && selectionNeedsLoad(grid, selected)) return 'needsLoad'
  const target = getSheetCommandTarget(injector.get(IUniverInstanceService))
  if (!target) return { kind: 'refused', reason: 'noValues' }
  const { worksheet } = target
  return planContinuousFill(ranges, direction, (row, column) => worksheet.getCellRaw(row, column))
}

async function runContinuousFill(
  grid: MobileGrid,
  direction: ContinuousFillDirection,
  options: RunCellMenuOptions,
): Promise<boolean> {
  const verdict = continuousFillVerdict(grid, direction)
  if (verdict === 'needsLoad') {
    const prompt = fullLoadFilterVerdict(grid) ?? 'ask'
    if (prompt === 'loading') options.onMessage?.(t('appFullLoadRunning'))
    else options.onFullLoadPrompt?.(prompt)
    return false
  }
  if (verdict.kind === 'refused') {
    const lang = options.lang ?? getLang()
    options.onMessage?.(translateMobile(lang, CONTINUOUS_FILL_REFUSAL_KEYS[verdict.reason]))
    return false
  }
  const target = getSheetCommandTarget(
    grid.runtime.univer.__getInjector().get(IUniverInstanceService),
  )
  if (!target) return false
  // No applyType: the drag default (series for numbers), unlike the PC ribbon's COPY fill-up.
  return (
    (await grid.runtime.univerAPI.executeCommand(CONTINUOUS_FILL_COMMAND, {
      unitId: target.unitId,
      subUnitId: target.subUnitId,
      sourceRange: verdict.source,
      targetRange: verdict.target,
    })) === true
  )
}

function isFilterAction(action: CellMenuAction): action is CellMenuFilterAction {
  return (
    action === 'filterByValue' ||
    action === 'filterByFill' ||
    action === 'filterByFont' ||
    action === 'clearFilter'
  )
}

/**
 * Runs one cell-menu action on the current selection.
 * Copy is allowed in view mode and while busy; every edit action honours
 * `grid.isBusy()` (PR #734 edit hold + validation waiting) and passes through
 * Univer's command pipeline so protectionGuard, viewModeGuard and editJournal
 * apply identically to the desktop.
 */
export async function runCellMenuAction(
  grid: MobileGrid,
  action: CellMenuAction,
  options: RunCellMenuOptions = {},
): Promise<boolean> {
  if (action !== 'copy' && grid.isBusy()) {
    grid.refuseBusy()
    return false
  }
  const { runtime } = grid
  if (isFilterAction(action)) {
    const verdict = fullLoadFilterVerdict(grid)
    if (verdict === 'loading') {
      options.onMessage?.(t('appFullLoadRunning'))
      return false
    }
    if (verdict) {
      options.onFullLoadPrompt?.(verdict)
      return false
    }
    try {
      if (action === 'clearFilter') {
        return (
          (await runtime.univerAPI.executeCommand(ClearSheetsFilterCriteriaCommand.id)) === true
        )
      }
      const by = action === 'filterByValue' ? 'value' : action === 'filterByFill' ? 'fill' : 'font'
      const lang = options.lang ?? getLang()
      return await runFilterByCell(grid, by, () =>
        options.onMessage?.(translateMobile(lang, 'sheetsCellMenuFilterNoMatch')),
      )
    } catch {
      return false
    }
  }

  if (action === 'fillDown' || action === 'fillRight') {
    try {
      return await runContinuousFill(grid, action === 'fillDown' ? 'down' : 'right', options)
    } catch {
      // A cancelled command (protection / view / journal gate) already reported its notice.
      return false
    }
  }

  const id = CELL_MENU_COMMANDS[action]
  let params: object | undefined
  const range = selections(runtime).getCurrentLastSelection()?.range
  if (range && action === 'insertRow') {
    params = cellsCommandParams('insert', 'entire-row', range)
  } else if (range && action === 'insertCol') {
    params = cellsCommandParams('insert', 'entire-column', range)
  }
  try {
    return (await runtime.univerAPI.executeCommand(id, params)) === true
  } catch {
    // A cancelled command (protection / view / journal gate) already reported its notice.
    return false
  }
}
