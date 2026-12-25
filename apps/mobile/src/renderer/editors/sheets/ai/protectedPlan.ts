/**
 * What a protected sheet refuses of an AI plan, found before the plan is applied. The guard
 * (grid/protectionGuard.ts) stops the commands of an apply too, but the desktop's executor does not see
 * that (it would tell the model the change was made), and a large fill of one value sends none.
 */
import type { IRange } from '@univerjs/core'
import { parseAddress, parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import type { ChangePlan } from '@genoffice/xlsx-gateway/domain/workbook.types'
import { joinCells } from '../../../../../../sheets/src/renderer/ai-change-marks'
import type { LazyWorkbookState } from '../../../../../../sheets/src/renderer/univer-state'
import type { ProtectionGuard } from '../grid/protectionGuard'

/** Commands of the guard's list that stand for a kind of edit. */
const EDIT = 'sheet.command.auto-fill'
const FORMAT = 'sheet.command.set-style'

/** What each operation must be allowed to do; `EDIT` is judged on the cells it writes. */
export const OP_COMMANDS: Readonly<Record<string, readonly string[]>> = {
  clear_range: [EDIT],
  convert_to_values: [EDIT],
  fill_range: [EDIT],
  find_replace: [EDIT],
  copy_range: [EDIT],
  move_range: [EDIT],
  sort_range: ['sheet.command.sort-range', EDIT],
  merge_cells: [FORMAT],
  unmerge_cells: [FORMAT],
  set_row_height: ['sheet.command.set-row-height'],
  set_rows_hidden: ['sheet.command.set-rows-hidden'],
  set_col_width: ['sheet.command.set-worksheet-col-width'],
  set_cols_hidden: ['sheet.command.set-col-hidden'],
  insert_rows: ['sheet.command.insert-row'],
  insert_cols: ['sheet.command.insert-col'],
  delete_rows: ['sheet.command.remove-row'],
  delete_cols: ['sheet.command.remove-col'],
  // the table's range and names are kept apart from the cells, and would change without them
  add_table: [EDIT],
  add_table_row: ['sheet.command.table-insert-row'],
  add_table_column: ['sheet.command.table-insert-col', EDIT],
  delete_table_row: ['sheet.command.table-remove-row'],
  delete_table_column: ['sheet.command.table-remove-col'],
  set_hyperlink: ['sheet.command.add-hyper-link'],
  set_filter: ['sheet.command.set-filter-range'],
  clear_filter: ['sheet.command.remove-sheet-filter'],
  set_filter_criteria: ['sheet.command.set-filter-criteria'],
  add_conditional_format: ['sheet.command.add-conditional-rule'],
  clear_conditional_formats: ['sheet.command.clear-range-conditional-rule'],
}

/** Operations judged by the plan's own lists of cells and formats. */
export const LISTED_OPS: ReadonlySet<string> = new Set([
  'set_cell',
  'set_formula',
  'clear_cell',
  'set_range',
  'format_range',
])

/** Operations that the desktop's guard lets pass on a protected sheet, so the phone does. */
export const UNJUDGED_OPS: ReadonlySet<string> = new Set([
  // the workbook's own
  'add_sheet',
  'delete_sheet',
  'rename_sheet',
  'move_sheet',
  'set_sheet_hidden',
  'add_defined_name',
  'delete_defined_name',
  // not cells
  'protect_sheet',
  'set_page_setup',
  'set_freeze',
  'set_note',
  'set_data_validation',
  // turns a table of this session back into a range: no cell changes
  'delete_table',
])

interface RangeOp {
  readonly op: string
  readonly sheetId?: string
  readonly sourceSheetId?: string
  readonly range?: string
  readonly source?: string
  readonly target?: string
  readonly tableName?: string
  readonly column?: number
}

/** The tables of the session, as the journal keeps them. */
type SessionTables = LazyWorkbookState['editJournal']['tableAdds']

/**
 * The cells a copy or move lands on: its target may be just the top-left cell. A copy with a condition
 * is judged as if every row were taken: which ones are is known only once the executor has loaded and
 * read the source, so it may be refused for rows that would have stayed out.
 */
function landing(source: string, target: string): IRange {
  const from = parseRange(source)
  const to = parseRange(target)
  return {
    ...to,
    endRow: Math.max(to.endRow, to.startRow + from.endRow - from.startRow),
    endColumn: Math.max(to.endColumn, to.startColumn + from.endColumn - from.startColumn),
  }
}

/** The places an op writes, by sheet. */
function written(
  op: RangeOp,
  tables: SessionTables,
): Array<readonly [sheetId: string, range: IRange]> {
  const { sheetId, source, target, range } = op
  if (!sheetId) return []
  if (op.op === 'fill_range') return target ? [[sheetId, parseRange(target)]] : []
  if ((op.op === 'copy_range' || op.op === 'move_range') && source && target) {
    const to = [sheetId, landing(source, target)] as const
    return op.op === 'copy_range' ? [to] : [to, [op.sourceSheetId ?? sheetId, parseRange(source)]]
  }
  if (op.op === 'add_table_column') {
    // the name goes into the new column's header cell: as locked as the cell it pushes away
    const name = op.tableName?.toLowerCase()
    const table = tables.find((one) => one.sheetId === sheetId && one.name.toLowerCase() === name)
    if (!table) return []
    const { startRow, startColumn, endColumn } = table.area
    const column = op.column === undefined ? endColumn + 1 : startColumn + op.column - 1
    return [[sheetId, { startRow, endRow: startRow, startColumn: column, endColumn: column }]]
  }
  return range ? [[sheetId, parseRange(range)]] : []
}

export function protectedPlanRefusal(
  plan: Pick<ChangePlan, 'cellChanges' | 'formatChanges' | 'structuralChanges'>,
  protection: Pick<ProtectionGuard, 'refusal'>,
  tables: SessionTables,
): string | null {
  const refusal = (command: string, sheetId: string, ranges: readonly IRange[] = []) =>
    protection.refusal(command, { subUnitId: sheetId, ranges })
  const cells = new Map<string, { row: number; column: number }[]>()
  for (const { sheetId, address } of plan.cellChanges) {
    const list = cells.get(sheetId) ?? []
    list.push(parseAddress(address))
    cells.set(sheetId, list)
  }
  for (const [sheetId, list] of cells) {
    const refused = refusal(EDIT, sheetId, joinCells(list))
    if (refused !== null) return refused
  }
  for (const { sheetId } of plan.formatChanges) {
    const refused = refusal(FORMAT, sheetId)
    if (refused !== null) return refused
  }
  for (const { op } of plan.structuralChanges as readonly { op: RangeOp }[]) {
    if (!op.sheetId) continue
    for (const command of OP_COMMANDS[op.op] ?? []) {
      const places = command === EDIT ? written(op, tables) : ([[op.sheetId, undefined]] as const)
      for (const [sheetId, range] of places) {
        const refused = refusal(command, sheetId, range && [range])
        if (refused !== null) return refused
      }
    }
  }
  return null
}
