import type { HwpTableStringKey } from '../i18n/hwpTable'

export interface MobileTableSelectionRange {
  readonly startRow: number
  readonly startCol: number
  readonly endRow: number
  readonly endCol: number
}

export interface MobileTableSelectionBounds {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

export interface MobileTableState {
  readonly inTable: true
  readonly row: number
  readonly col: number
  readonly rowSpan: number
  readonly colSpan: number
  readonly rowCount: number
  readonly colCount: number
  readonly isMergedCell: boolean
  readonly inCellSelectionMode: boolean
  readonly selectionRange: MobileTableSelectionRange | null
  readonly hasMultiCellSelection: boolean
  readonly isNested: boolean
  readonly selectionBounds: MobileTableSelectionBounds | null
}

export type MobileTableScope = 'cell' | 'row' | 'col' | 'table'

export type MobileTableActionRequest =
  | { readonly action: 'read' | 'layout' }
  | {
      readonly action:
        | 'insertRowAbove'
        | 'insertRowBelow'
        | 'insertColLeft'
        | 'insertColRight'
        | 'deleteRow'
        | 'deleteCol'
        | 'deleteTable'
        | 'mergeCells'
        | 'equalWidth'
        | 'equalHeight'
        | 'enterCellSelect'
        | 'exitCellSelect'
    }
  | { readonly action: 'selectScope'; readonly scope: MobileTableScope }
  | {
      readonly action: 'extendCellAt'
      readonly x: number
      readonly y: number
      readonly edge?: 'start' | 'end' | 'tap'
    }
  | {
      readonly action: 'splitCells'
      readonly rows: number
      readonly cols: number
      readonly equalHeight: boolean
      readonly mergeFirst: boolean
    }

export interface MobileTableActionResult {
  readonly ok: boolean
  readonly reason?: string
  readonly state: MobileTableState | null
}

export interface HwpTableCapabilities {
  readonly canMerge: boolean
  readonly canDeleteRow: boolean
  readonly canDeleteCol: boolean
  readonly canMergeBeforeSplit: boolean
}

export interface SplitCellsParams {
  readonly rows: number
  readonly cols: number
  readonly equalHeight: boolean
  readonly mergeFirst: boolean
}

export const SPLIT_MIN = 1
export const SPLIT_MAX = 256

export function selectionRangeSpan(
  range: MobileTableSelectionRange | null,
): { readonly rows: number; readonly cols: number } | null {
  if (!range) return null
  return {
    rows: Math.max(1, range.endRow - range.startRow + 1),
    cols: Math.max(1, range.endCol - range.startCol + 1),
  }
}

export function hwpTableCapabilities(state: MobileTableState): HwpTableCapabilities {
  const span = state.inCellSelectionMode ? selectionRangeSpan(state.selectionRange) : null
  const selectedRows = span?.rows ?? 1
  const selectedCols = span?.cols ?? 1
  return {
    canMerge: state.inCellSelectionMode && state.hasMultiCellSelection,
    canDeleteRow: state.rowCount > 1 && selectedRows < state.rowCount,
    canDeleteCol: state.colCount > 1 && selectedCols < state.colCount,
    canMergeBeforeSplit: !state.hasMultiCellSelection && state.isMergedCell,
  }
}

export function normalizeSplitParams(
  params: SplitCellsParams,
): SplitCellsParams & { readonly valid: boolean } {
  const rows = Math.max(SPLIT_MIN, Math.min(SPLIT_MAX, Math.round(params.rows)))
  const cols = Math.max(SPLIT_MIN, Math.min(SPLIT_MAX, Math.round(params.cols)))
  return {
    rows,
    cols,
    equalHeight: Boolean(params.equalHeight),
    mergeFirst: Boolean(params.mergeFirst),
    valid: rows > 1 || cols > 1,
  }
}

export function hwpTableReasonKey(reason?: string): HwpTableStringKey | null {
  if (!reason || reason === 'no_change') return null
  switch (reason) {
    case 'last_row':
      return 'errLastRow'
    case 'last_col':
      return 'errLastCol'
    case 'need_multi_cells':
      return 'errNeedMulti'
    case 'non_rectangular':
      return 'errNonRectangular'
    case 'merged_boundary':
      return 'errMergedBoundary'
    case 'block_height_overflow':
      return 'errBlockHeightOverflow'
    case 'no_room':
      return 'errNoRoom'
    case 'nested_refused':
      return 'errNestedRefused'
    default:
      return 'errGeneric'
  }
}

export interface CellHandlePoint {
  readonly edge: 'start' | 'end'
  readonly x: number
  readonly y: number
}

function visiblePoint(x: number, y: number, width: number, height: number): boolean {
  return x >= -16 && x <= width + 16 && y >= 0 && y <= height
}

export function cellSelectionHandles(
  bounds: MobileTableSelectionBounds | null,
  width: number,
  height: number,
  draggingEdge: 'start' | 'end' | null,
): readonly CellHandlePoint[] {
  if (!bounds) return []
  const points: readonly CellHandlePoint[] = [
    { edge: 'start', x: bounds.left, y: bounds.top },
    { edge: 'end', x: bounds.right, y: bounds.bottom },
  ]
  return points.filter(
    (point) => draggingEdge === point.edge || visiblePoint(point.x, point.y, width, height),
  )
}

export function cellSelectionMenuAnchor(
  bounds: MobileTableSelectionBounds | null,
  width: number,
  height: number,
  menuHeight: number,
): { readonly x: number; readonly top: number } | null {
  if (!bounds) return null
  if (bounds.bottom < 0 || bounds.top > height || bounds.right < 0 || bounds.left > width) {
    return null
  }
  const visibleLeft = Math.max(0, bounds.left)
  const visibleRight = Math.min(width, bounds.right)
  const above = bounds.top >= menuHeight + 16
  const target = above ? bounds.top - menuHeight - 8 : bounds.bottom + 24
  return {
    x: (visibleLeft + visibleRight) / 2,
    top: Math.max(8, Math.min(height - menuHeight - 8, target)),
  }
}
