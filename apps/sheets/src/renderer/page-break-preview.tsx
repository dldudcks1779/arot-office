/**
 * Page Break Preview overlay (View tab): page boundaries and print-area
 * borders drawn as float DOM layers anchored to cell ranges, so they scroll
 * and zoom with the grid. Manual breaks are solid blue, automatic ones dashed;
 * each page carries a centered watermark label. Users can drag automatic or
 * manual page breaks to create/move/remove manual breaks (auto-scaling when
 * expanding a page, matching Excel) and drag the print-area outer border or
 * corners to resize `_xlnm.Print_Area`.
 */
import { BooleanNumber } from '@univerjs/core'
import { columnIndex, columnLabel, parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'

import type { PageSetupJournalState } from './edit-journal'
import { t } from './i18n/locale'
import { paperGeometry } from './print-html'
import {
  bandIndices,
  bodyColumns,
  bodyRows,
  type IndexSpan,
  type PrintArea,
} from './print-paginate'
import {
  fitToPageScale,
  MAX_PRINT_SCALE,
  MIN_PRINT_SCALE,
  type PrintAreaHeights,
} from './print-scale'
import { resolveEffectivePageSetup, type EffectivePageSetup } from './print-settings'
import type { LazyWorkbookState, UniverRuntime, UniverWorksheet } from './univer-state'
import { fileToScreen } from './view-transform'

interface Disposable {
  dispose(): void
}

/// A page boundary: the break sits before this row/column index.
export interface PageBoundary {
  readonly index: number
  readonly manual: boolean
}

export type BreakAxis = 'row' | 'col'
export type AreaHandleKind = 'top' | 'bottom' | 'left' | 'right' | 'nw' | 'ne' | 'sw' | 'se'

export interface PreviewPageBox {
  readonly pageNumber: number
  readonly startRow: number
  readonly endRow: number
  readonly startColumn: number
  readonly endColumn: number
}

export interface PreviewAreaLayout {
  readonly area: PrintArea
  readonly rowBoundaries: readonly PageBoundary[]
  readonly colBoundaries: readonly PageBoundary[]
  readonly pages: readonly PreviewPageBox[]
}

export interface PreviewLayout {
  readonly scale: number
  readonly printableWidthPt: number
  readonly printableHeightPt: number
  readonly headingWidthPt: number
  readonly headingHeightPt: number
  readonly titleRows: IndexSpan | null
  readonly titleColumns: IndexSpan | null
  readonly areas: readonly PreviewAreaLayout[]
}

export interface PreviewAxisMetrics {
  readonly rowHeightPx: (row: number) => number
  readonly columnWidthPx: (column: number) => number
}

export interface PageBreakDragEdit {
  readonly patch: PageSetupJournalState
  readonly effectiveBefore: PageSetupJournalState
  readonly message: string
}

export interface PageBreakInteraction {
  /// Returns false to refuse starting a drag (e.g. while a save is running).
  readonly canStartDrag?: () => boolean
  readonly onCommitEdit: (edit: PageBreakDragEdit) => void
}

/// Printable page size in points for a journal-only page setup (retained for
/// backwards compatibility with existing callers/tests).
const PAPER_INCHES: Record<number, { width: number; height: number }> = {
  1: { width: 8.5, height: 11 },
  3: { width: 11, height: 17 },
  5: { width: 8.5, height: 14 },
  7: { width: 7.25, height: 10.5 },
  8: { width: 11.69, height: 16.54 },
  9: { width: 8.27, height: 11.69 },
  11: { width: 5.83, height: 8.27 },
}

const MARGIN_PRESETS = {
  normal: { left: 0.7, right: 0.7, top: 0.75, bottom: 0.75 },
  wide: { left: 1, right: 1, top: 1, bottom: 1 },
  narrow: { left: 0.25, right: 0.25, top: 0.75, bottom: 0.75 },
} as const

/// Matches print-html.ts heading strip dimensions.
const HEADING_ROW_HEIGHT_PT = 14
const HEADING_COLUMN_WIDTH_PT = 24
const XLSX_MAX_ROW = 1_048_575
const XLSX_MAX_COLUMN = 16_383
const MAX_BREAK_COUNT = 1_023
const CLICK_THRESHOLD_PX = 3
const STRIP_SCENE_PX = 10
const CORNER_SCENE_PX = 12

export function printablePagePt(pageSetup: PageSetupJournalState): {
  width: number
  height: number
} {
  const paper = PAPER_INCHES[pageSetup.paperSize ?? 9] ?? PAPER_INCHES[9]!
  const margins = MARGIN_PRESETS[pageSetup.margins ?? 'normal']
  const landscape = pageSetup.orientation === 'landscape'
  const width = (landscape ? paper.height : paper.width) - margins.left - margins.right
  const height = (landscape ? paper.width : paper.height) - margins.top - margins.bottom
  return { width: Math.max(width, 1) * 72, height: Math.max(height, 1) * 72 }
}

/// Walks one axis accumulating scaled pt sizes; a boundary lands where the
/// next row/column would overflow the printable size, or at a manual break.
export function computePageBoundaries(
  sizeOf: (index: number) => number,
  count: number,
  printableSizePt: number,
  scale: number,
  manual: readonly number[],
): PageBoundary[] {
  const manualSet = new Set(manual.filter((index) => index > 0 && index < count))
  const boundaries: PageBoundary[] = []
  let used = 0
  for (let index = 0; index < count; index += 1) {
    if (manualSet.has(index)) {
      boundaries.push({ index, manual: true })
      used = 0
    }
    const size = sizeOf(index) * 0.75 * scale
    if (used > 0 && used + size > printableSizePt) {
      if (!manualSet.has(index)) boundaries.push({ index, manual: false })
      used = 0
    }
    used += size
  }
  return boundaries
}

/// The sheet's manual break set in screen coordinates: the journal's
/// replacement set when present, else the file's breaks shifted through this
/// session's structural ops. null until the sheet finishes indexing (the
/// file set is unknown before that).
export function effectivePageBreaks(
  state: LazyWorkbookState,
  sheetId: string,
): { rowBreaks: number[]; colBreaks: number[] } | null {
  const journal = state.editJournal.pageSetup.get(sheetId)
  const file = state.sheetPageBreaks.get(sheetId)
  const isAdded = state.editJournal.sheets.added.has(sheetId)
  if (journal?.rowBreaks === undefined && journal?.colBreaks === undefined && !file && !isAdded) {
    return null
  }
  const ops = state.editJournal.structuralOps.get(sheetId) ?? []
  const mapped = (axis: 'row' | 'column', ids: readonly number[]): number[] =>
    ids.map((id) => fileToScreen(ops, axis, id)).filter((id): id is number => id !== null && id > 0)
  return {
    rowBreaks: journal?.rowBreaks ?? mapped('row', file?.rowBreaks ?? []),
    colBreaks: journal?.colBreaks ?? mapped('column', file?.colBreaks ?? []),
  }
}

const MAX_PAGE_LABELS = 60
/// Float-DOM layers are not free: cap the walked extent and the number of
/// boundary lines so a million-row sheet cannot freeze the grid — the
/// preview truncates instead (Excel grays that region out too).
const MAX_EXTENT_ROWS = 20_000
const MAX_EXTENT_COLUMNS = 2_000
const MAX_BOUNDARY_LINES = 200

function finitePx(value: number, fallback: number): number {
  if (!Number.isFinite(value) || value < 0) return fallback
  return Math.min(value, 100_000)
}

function parseTitleRowSpan(titles: string | null): IndexSpan | null {
  if (titles === null) return null
  const match = /^([0-9]{1,7}):([0-9]{1,7})$/.exec(titles)
  if (!match) return null
  const start = Number(match[1]) - 1
  const end = Number(match[2]) - 1
  if (start < 0 || end < start || end - start > 20) return null
  return { start, end }
}

function parseTitleColumnSpan(titles: string | null): IndexSpan | null {
  if (titles === null) return null
  const match = /^([A-Za-z]{1,3}):([A-Za-z]{1,3})$/.exec(titles)
  if (!match) return null
  try {
    const start = columnIndex((match[1] ?? 'A').toUpperCase())
    const end = columnIndex((match[2] ?? 'A').toUpperCase())
    if (start < 0 || end < start || end - start > 20) return null
    return { start, end }
  } catch {
    return null
  }
}

function spanSizePt(span: IndexSpan | null, sizePt: (index: number) => number): number {
  if (span === null) return 0
  let total = 0
  for (let index = span.start; index <= span.end; index += 1) total += sizePt(index)
  return total
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export function formatA1Area(area: PrintArea): string {
  return (
    `${columnLabel(area.startColumn)}${area.startRow + 1}` +
    `:${columnLabel(area.endColumn)}${area.endRow + 1}`
  )
}

function isEffectivePageSetup(
  value: EffectivePageSetup | PageSetupJournalState,
): value is EffectivePageSetup {
  return (
    'printAreas' in value &&
    Array.isArray(value.printAreas) &&
    typeof value.margins === 'object' &&
    value.margins !== null
  )
}

function normalizeSetup(value: EffectivePageSetup | PageSetupJournalState): EffectivePageSetup {
  return isEffectivePageSetup(value) ? value : resolveEffectivePageSetup(value, null, null)
}

/**
 * Resolves the print areas to outline in Page Break Preview: explicit
 * `_xlnm.Print_Area` ranges when present, otherwise the sheet's used range.
 */
export function resolvePreviewAreas(
  setup: EffectivePageSetup,
  usedExtent: { readonly rows: number; readonly columns: number },
  gridLimit: { readonly maxRows: number; readonly maxColumns: number },
): PrintArea[] {
  const maxRow = Math.max(0, Math.min(gridLimit.maxRows - 1, MAX_EXTENT_ROWS - 1))
  const maxColumn = Math.max(0, Math.min(gridLimit.maxColumns - 1, MAX_EXTENT_COLUMNS - 1))
  const parsed: PrintArea[] = []
  for (const areaRef of setup.printAreas) {
    try {
      const bounds = parseRange(areaRef)
      const startRow = clamp(bounds.startRow, 0, maxRow)
      const endRow = clamp(bounds.endRow, startRow, maxRow)
      const startColumn = clamp(bounds.startColumn, 0, maxColumn)
      const endColumn = clamp(bounds.endColumn, startColumn, maxColumn)
      parsed.push({ startRow, endRow, startColumn, endColumn })
    } catch {
      // Ignore malformed print area and fall through to used range if none survive.
    }
  }
  if (parsed.length > 0) return parsed
  const rows = clamp(Math.max(usedExtent.rows, 1), 1, maxRow + 1)
  const columns = clamp(Math.max(usedExtent.columns, 1), 1, maxColumn + 1)
  return [{ startRow: 0, endRow: rows - 1, startColumn: 0, endColumn: columns - 1 }]
}

/**
 * Computes Page Break Preview boundaries and page watermarks using the exact
 * same paper, margin, heading, repeated-title, hidden-line, scale, and
 * bandIndices math as `layoutSheetPrint` in print-html.ts.
 */
export function computePreviewLayout(
  setup: EffectivePageSetup,
  breaks: { readonly rowBreaks: readonly number[]; readonly colBreaks: readonly number[] },
  areas: readonly PrintArea[],
  metrics: PreviewAxisMetrics,
): PreviewLayout {
  const rowHeightPt = (row: number): number => finitePx(metrics.rowHeightPx(row), 20) * 0.75
  const columnWidthPt = (column: number): number =>
    finitePx(metrics.columnWidthPx(column), 64) * 0.75
  const titleRows = parseTitleRowSpan(setup.printTitles)
  const titleColumns = parseTitleColumnSpan(setup.printTitleColumns)
  const headingWidthPt = setup.printHeadings ? HEADING_COLUMN_WIDTH_PT : 0
  const headingHeightPt = setup.printHeadings ? HEADING_ROW_HEIGHT_PT : 0
  const titleRowsHeightPt = spanSizePt(titleRows, rowHeightPt)
  const titleColumnsWidthPt = spanSizePt(titleColumns, columnWidthPt)

  const paper = paperGeometry(setup.paperSize, setup.orientation)
  const printableWidthPt = Math.max(
    (paper.widthIn - setup.margins.left - setup.margins.right) * 72,
    1,
  )
  const printableHeightPt = Math.max(
    (paper.heightIn - setup.margins.top - setup.margins.bottom) * 72,
    1,
  )

  const baseInput = { rowHeightPt, columnWidthPt, titleRows, titleColumns }
  const areaHeights: PrintAreaHeights[] = []
  let contentWidthPt = 0
  for (const area of areas) {
    const rows = bodyRows(area, baseInput)
    const columns = bodyColumns(area, baseInput)
    areaHeights.push({
      repeatedHeightPt: headingHeightPt + titleRowsHeightPt,
      rowHeightsPt: rows.map(rowHeightPt),
    })
    contentWidthPt = Math.max(
      contentWidthPt,
      headingWidthPt + titleColumnsWidthPt + columns.reduce((sum, c) => sum + columnWidthPt(c), 0),
    )
  }

  const scale = setup.fitToPage
    ? fitToPageScale({
        printableWidthPt,
        printableHeightPt,
        fitToWidth: setup.fitToWidth,
        fitToHeight: setup.fitToHeight,
        contentWidthPt,
        areas: areaHeights,
      })
    : clamp(setup.scale / 100, MIN_PRINT_SCALE, MAX_PRINT_SCALE)

  // Match layoutSheetPrint: Excel ignores manual breaks while fit-to-page
  // decides the scale.
  const manualRowSet = new Set(setup.fitToPage ? [] : breaks.rowBreaks)
  const manualColSet = new Set(setup.fitToPage ? [] : breaks.colBreaks)
  const rowCapacity = printableHeightPt / scale - headingHeightPt - titleRowsHeightPt
  const colCapacity = printableWidthPt / scale - headingWidthPt - titleColumnsWidthPt

  let pageNumber = 0
  const areaLayouts: PreviewAreaLayout[] = areas.map((area) => {
    const rows = bodyRows(area, baseInput)
    const columns = bodyColumns(area, baseInput)
    if (rows.length === 0 || columns.length === 0) {
      return { area, rowBoundaries: [], colBoundaries: [], pages: [] }
    }
    const rowBands = bandIndices(rows, rowHeightPt, rowCapacity, manualRowSet)
    const colBands = bandIndices(columns, columnWidthPt, colCapacity, manualColSet)
    const rowBoundaries: PageBoundary[] = rowBands
      .slice(1, MAX_BOUNDARY_LINES + 1)
      .map((band) => ({ index: band.start, manual: manualRowSet.has(band.start) }))
    const colBoundaries: PageBoundary[] = colBands
      .slice(1, MAX_BOUNDARY_LINES + 1)
      .map((band) => ({ index: band.start, manual: manualColSet.has(band.start) }))
    const pages: PreviewPageBox[] = []
    for (const colBand of colBands) {
      for (const rowBand of rowBands) {
        pageNumber += 1
        if (pageNumber <= MAX_PAGE_LABELS) {
          pages.push({
            pageNumber,
            startRow: rowBand.start,
            endRow: rowBand.end,
            startColumn: colBand.start,
            endColumn: colBand.end,
          })
        }
      }
    }
    return { area, rowBoundaries, colBoundaries, pages }
  })

  return {
    scale,
    printableWidthPt,
    printableHeightPt,
    headingWidthPt,
    headingHeightPt,
    titleRows,
    titleColumns,
    areas: areaLayouts,
  }
}

/**
 * Walks real row heights / column widths from `startIndex` by `deltaScenePx`
 * and snaps to the nearest grid line boundary, skipping 0px hidden lines.
 */
export function snapAxisBoundary(
  startIndex: number,
  deltaScenePx: number,
  sizeOf: (index: number) => number,
  minIndex: number,
  maxIndex: number,
  preferVisibleIndex = true,
): { readonly index: number; readonly offsetScenePx: number } {
  const clampedStart = clamp(startIndex, minIndex, maxIndex)
  if (!Number.isFinite(deltaScenePx) || deltaScenePx === 0) {
    return { index: clampedStart, offsetScenePx: 0 }
  }
  if (deltaScenePx > 0) {
    let index = clampedStart
    let offset = 0
    while (index < maxIndex) {
      const size = Math.max(0, sizeOf(index))
      if (size === 0) {
        index += 1
        continue
      }
      if (deltaScenePx < offset + size / 2) break
      offset += size
      index += 1
    }
    if (preferVisibleIndex) {
      while (index < maxIndex && sizeOf(index) <= 0) index += 1
    }
    return { index: clamp(index, minIndex, maxIndex), offsetScenePx: offset }
  }
  let index = clampedStart
  let offset = 0
  const target = -deltaScenePx
  while (index > minIndex) {
    const prev = index - 1
    const size = Math.max(0, sizeOf(prev))
    if (size === 0) {
      index = prev
      continue
    }
    if (target < offset + size / 2) break
    offset += size
    index = prev
  }
  if (preferVisibleIndex) {
    while (index < maxIndex && sizeOf(index) <= 0) index += 1
  }
  return { index: clamp(index, minIndex, maxIndex), offsetScenePx: -offset }
}

export interface BreakDragInput {
  readonly axis: BreakAxis
  readonly sourceIndex: number
  readonly isManual: boolean
  readonly targetIndex: number
  readonly area: PrintArea
  readonly boundaries: readonly PageBoundary[]
  readonly setup: EffectivePageSetup
  readonly layout: PreviewLayout
  readonly currentBreaks: {
    readonly rowBreaks: readonly number[]
    readonly colBreaks: readonly number[]
  }
  readonly metrics: PreviewAxisMetrics
}

export interface BreakDragPlan {
  readonly kind: 'moved' | 'removed' | 'scaled'
  readonly targetIndex: number
  readonly newScale?: number | undefined
  readonly patch: PageSetupJournalState
  readonly effectiveBefore: PageSetupJournalState
}

function effectiveScaleBefore(setup: EffectivePageSetup): PageSetupJournalState {
  return {
    scale: setup.scale,
    fitToPage: setup.fitToPage,
    fitToWidth: setup.fitToWidth,
    fitToHeight: setup.fitToHeight,
  }
}

function fitSegmentScalePercent(
  segmentIndices: readonly number[],
  axisSizePt: (index: number) => number,
  printableAxisPt: number,
  repeatedAxisPt: number,
  currentScaleFraction: number,
): number | null {
  if (segmentIndices.length === 0) return null
  const bodyTotalPt = segmentIndices.reduce((sum, idx) => sum + axisSizePt(idx), 0)
  const currentCapacity = printableAxisPt / currentScaleFraction - repeatedAxisPt
  if (bodyTotalPt <= currentCapacity) return null
  const totalNeededPt = bodyTotalPt + repeatedAxisPt
  if (totalNeededPt <= 0) return null
  const currentPct = clamp(Math.floor(currentScaleFraction * 100), 10, 400)
  let candidate = clamp(Math.floor((printableAxisPt / totalNeededPt) * 100), 10, currentPct)
  const empty = new Set<number>()
  // Step down if floating-point division leaves bandIndices spilling by a hair.
  while (
    candidate > 10 &&
    bandIndices(
      segmentIndices,
      axisSizePt,
      printableAxisPt / (candidate / 100) - repeatedAxisPt,
      empty,
    ).length > 1
  ) {
    candidate -= 1
  }
  return candidate
}

/**
 * Plans the page-setup patch (manual breaks and optional scale adjustment) for
 * dragging a row or column page break line to `targetIndex`.
 */
export function planBreakDrag(input: BreakDragInput): BreakDragPlan | null {
  const { axis, sourceIndex, isManual, targetIndex, area, boundaries, setup, layout, metrics } =
    input
  if (targetIndex === sourceIndex) return null

  const areaStart = axis === 'row' ? area.startRow : area.startColumn
  const areaEnd = axis === 'row' ? area.endRow : area.endColumn
  const maxAxisIndex = axis === 'row' ? XLSX_MAX_ROW : XLSX_MAX_COLUMN
  const breaksKey = axis === 'row' ? 'rowBreaks' : 'colBreaks'
  const existingAxisBreaks =
    axis === 'row' ? [...input.currentBreaks.rowBreaks] : [...input.currentBreaks.colBreaks]

  // Dragging a manual break onto or past the print-area border removes it.
  if (isManual && (targetIndex <= areaStart || targetIndex > areaEnd)) {
    const nextBreaks = existingAxisBreaks.filter((id) => id !== sourceIndex)
    if (nextBreaks.length === existingAxisBreaks.length) return null
    return {
      kind: 'removed',
      targetIndex,
      patch: { [breaksKey]: nextBreaks },
      effectiveBefore: { [breaksKey]: existingAxisBreaks },
    }
  }

  // Cannot place a break at or before the start of the print area.
  if (targetIndex <= areaStart) return null

  const axisSizePt =
    axis === 'row'
      ? (row: number) => finitePx(metrics.rowHeightPx(row), 20) * 0.75
      : (col: number) => finitePx(metrics.columnWidthPx(col), 64) * 0.75
  const titleSpan = axis === 'row' ? layout.titleRows : layout.titleColumns
  const headingAxisPt = axis === 'row' ? layout.headingHeightPt : layout.headingWidthPt
  const printableAxisPt = axis === 'row' ? layout.printableHeightPt : layout.printableWidthPt
  const repeatedAxisPt = headingAxisPt + spanSizePt(titleSpan, axisSizePt)

  const segmentBetween = (startInclusive: number, endInclusive: number): number[] => {
    const indices: number[] = []
    for (let idx = startInclusive; idx <= endInclusive; idx += 1) {
      if (titleSpan !== null && idx >= titleSpan.start && idx <= titleSpan.end) continue
      if (axisSizePt(idx) <= 0) continue
      indices.push(idx)
    }
    return indices
  }

  // Preceding page start for the dragged boundary: ignore the dragged boundary
  // itself and any automatic boundaries at or after it (which move/vanish when
  // scaling down to expand this page).
  const precedingEdge = (limitIndex: number): number => {
    let start = areaStart
    for (const boundary of boundaries) {
      if (boundary.index === sourceIndex) continue
      if (!boundary.manual && boundary.index >= sourceIndex) continue
      if (boundary.index < limitIndex && boundary.index > start) {
        start = boundary.index
      }
    }
    return start
  }

  // Dragging an automatic break past the far edge of the print area shrinks
  // scale so the remaining content fits without that automatic break.
  if (!isManual && targetIndex > areaEnd) {
    const pageStart = precedingEdge(areaEnd + 1)
    const segment = segmentBetween(pageStart, areaEnd)
    const requiredScale = fitSegmentScalePercent(
      segment,
      axisSizePt,
      printableAxisPt,
      repeatedAxisPt,
      layout.scale,
    )
    if (requiredScale === null) return null
    const patch: PageSetupJournalState = {
      scale: requiredScale,
      fitToPage: false,
      ...(setup.fitToPage && input.currentBreaks.rowBreaks.length > 0 ? { rowBreaks: [] } : {}),
      ...(setup.fitToPage && input.currentBreaks.colBreaks.length > 0 ? { colBreaks: [] } : {}),
    }
    const effectiveBefore: PageSetupJournalState = {
      ...effectiveScaleBefore(setup),
      ...(patch.rowBreaks !== undefined ? { rowBreaks: [...input.currentBreaks.rowBreaks] } : {}),
      ...(patch.colBreaks !== undefined ? { colBreaks: [...input.currentBreaks.colBreaks] } : {}),
    }
    return {
      kind: 'scaled',
      targetIndex: areaEnd + 1,
      newScale: requiredScale,
      patch,
      effectiveBefore,
    }
  }

  // Normal move/insert inside (areaStart, areaEnd].
  const baseAxisBreaks = setup.fitToPage
    ? []
    : isManual
      ? existingAxisBreaks.filter((id) => id !== sourceIndex)
      : existingAxisBreaks
  const nextBreaks = [...new Set([...baseAxisBreaks, targetIndex])]
    .filter((id) => Number.isInteger(id) && id >= 1 && id <= maxAxisIndex)
    .sort((a, b) => a - b)
    .slice(0, MAX_BREAK_COUNT)

  const pageStart = precedingEdge(targetIndex)
  const segment = segmentBetween(pageStart, targetIndex - 1)
  const requiredScale = fitSegmentScalePercent(
    segment,
    axisSizePt,
    printableAxisPt,
    repeatedAxisPt,
    layout.scale,
  )

  const patch: PageSetupJournalState = {
    [breaksKey]: nextBreaks,
  }
  const effectiveBefore: PageSetupJournalState = {
    [breaksKey]: existingAxisBreaks,
  }
  let newScale: number | undefined

  if (requiredScale !== null) {
    patch.scale = requiredScale
    patch.fitToPage = false
    newScale = requiredScale
    Object.assign(effectiveBefore, effectiveScaleBefore(setup))
  } else if (setup.fitToPage) {
    // Materialize the effective fit-to-page scale so the manual break takes
    // effect in both preview and print (Excel disables fitToPage on break drag).
    const materialized = clamp(Math.round(layout.scale * 100), 10, 400)
    patch.scale = materialized
    patch.fitToPage = false
    newScale = materialized
    Object.assign(effectiveBefore, effectiveScaleBefore(setup))
    const otherKey = axis === 'row' ? 'colBreaks' : 'rowBreaks'
    const otherBreaks =
      axis === 'row' ? input.currentBreaks.colBreaks : input.currentBreaks.rowBreaks
    if (otherBreaks.length > 0) {
      patch[otherKey] = []
      effectiveBefore[otherKey] = [...otherBreaks]
    }
  }

  return { kind: 'moved', targetIndex, newScale, patch, effectiveBefore }
}

export interface PrintAreaDragInput {
  readonly area: PrintArea
  readonly handle: AreaHandleKind
  readonly targetRowBoundary?: number | undefined
  readonly targetColumnBoundary?: number | undefined
  readonly maxRow: number
  readonly maxColumn: number
  readonly setup: EffectivePageSetup
}

export interface PrintAreaDragPlan {
  readonly nextArea: PrintArea
  readonly areaA1: string
  readonly patch: PageSetupJournalState
  readonly effectiveBefore: PageSetupJournalState
}

/**
 * Plans the `printArea` update for dragging an outer edge or corner of the
 * print area border. `targetRowBoundary` / `targetColumnBoundary` are 0-based
 * grid line indices (top/left moves start, bottom/right moves end + 1).
 */
export function planPrintAreaDrag(input: PrintAreaDragInput): PrintAreaDragPlan | null {
  const { area, handle, maxRow, maxColumn, setup } = input
  let { startRow, endRow, startColumn, endColumn } = area
  const movesTop = handle === 'top' || handle === 'nw' || handle === 'ne'
  const movesBottom = handle === 'bottom' || handle === 'sw' || handle === 'se'
  const movesLeft = handle === 'left' || handle === 'nw' || handle === 'sw'
  const movesRight = handle === 'right' || handle === 'ne' || handle === 'se'

  if (movesTop && input.targetRowBoundary !== undefined) {
    startRow = clamp(input.targetRowBoundary, 0, endRow)
  }
  if (movesBottom && input.targetRowBoundary !== undefined) {
    endRow = clamp(input.targetRowBoundary - 1, startRow, maxRow)
  }
  if (movesLeft && input.targetColumnBoundary !== undefined) {
    startColumn = clamp(input.targetColumnBoundary, 0, endColumn)
  }
  if (movesRight && input.targetColumnBoundary !== undefined) {
    endColumn = clamp(input.targetColumnBoundary - 1, startColumn, maxColumn)
  }

  if (
    startRow === area.startRow &&
    endRow === area.endRow &&
    startColumn === area.startColumn &&
    endColumn === area.endColumn
  ) {
    return null
  }
  const nextArea: PrintArea = { startRow, endRow, startColumn, endColumn }
  const areaA1 = formatA1Area(nextArea)
  const priorArea = setup.printAreas.length === 1 ? (setup.printAreas[0] ?? null) : null
  return {
    nextArea,
    areaA1,
    patch: { printArea: areaA1 },
    effectiveBefore: { printArea: priorArea },
  }
}

function createDragOverlay(
  pillText: string,
  mode: 'line' | 'box',
): {
  guide: HTMLDivElement
  pill: HTMLDivElement
  destroy: () => void
} {
  const guide = document.createElement('div')
  guide.className = mode === 'box' ? 'page-break-drag-box' : 'page-break-drag-guide'
  const pill = document.createElement('div')
  pill.className = 'page-break-drag-pill'
  pill.textContent = pillText
  document.body.appendChild(guide)
  document.body.appendChild(pill)
  return {
    guide,
    pill,
    destroy: () => {
      guide.remove()
      pill.remove()
    },
  }
}

function positionDragPill(pill: HTMLDivElement, clientX: number, clientY: number): void {
  const offset = 14
  const maxX = Math.max(8, window.innerWidth - pill.offsetWidth - 8)
  const maxY = Math.max(8, window.innerHeight - pill.offsetHeight - 8)
  pill.style.left = `${clamp(clientX + offset, 8, maxX)}px`
  pill.style.top = `${clamp(clientY + offset, 8, maxY)}px`
}

function formatBreakLabel(axis: BreakAxis, index: number): string {
  return axis === 'row'
    ? t('appPageBreakDragRow', { row: index })
    : t('appPageBreakDragCol', { col: columnLabel(Math.max(0, index - 1)) })
}

function breakCommitMessage(axis: BreakAxis, plan: BreakDragPlan): string {
  if (plan.kind === 'removed') {
    return t('appPageSetupRecorded', { note: t('appBreakRemoved') })
  }
  if (plan.kind === 'scaled' && plan.newScale !== undefined) {
    return t('appPageSetupRecorded', {
      note: t('appPageBreakFitScale', { scale: plan.newScale }),
    })
  }
  const target = formatBreakLabel(axis, plan.targetIndex)
  const note =
    plan.newScale !== undefined
      ? `${t('appPageBreakMoved', { target })} (${plan.newScale}%)`
      : t('appPageBreakMoved', { target })
  return t('appPageSetupRecorded', { note })
}

interface ScreenBox {
  readonly left: number
  readonly right: number
  readonly top: number
  readonly bottom: number
}

export function installPageBreakPreview(
  runtime: UniverRuntime,
  worksheet: UniverWorksheet,
  pageSetup: EffectivePageSetup | PageSetupJournalState,
  breaks: { rowBreaks: readonly number[]; colBreaks: readonly number[] },
  /// File-declared sheet extent in screen space: under lazy streaming
  /// getLastRow/getLastColumn only see the rows already loaded into Univer.
  extent: { rows: number; columns: number },
  idPrefix: string,
  interaction?: PageBreakInteraction,
): Disposable[] {
  const setup = normalizeSetup(pageSetup)
  const sheet = worksheet.getSheet()
  const config = sheet.getConfig()
  const rtl = config.rightToLeft === BooleanNumber.TRUE
  const gridRows = Math.max(worksheet.getMaxRows(), 1)
  const gridColumns = Math.max(worksheet.getMaxColumns(), 1)

  const metrics: PreviewAxisMetrics = {
    rowHeightPx: (row) => {
      if (row < 0 || row >= gridRows) return Math.max(config.defaultRowHeight, 1)
      if (!sheet.getRowVisible(row)) return 0
      return finitePx(worksheet.getRowHeight(row), config.defaultRowHeight || 20)
    },
    columnWidthPx: (col) => {
      if (col < 0 || col >= gridColumns) return Math.max(config.defaultColumnWidth, 1)
      if (!sheet.getColVisible(col)) return 0
      return finitePx(worksheet.getColumnWidth(col), config.defaultColumnWidth || 64)
    },
  }

  const usedRows = Math.max(worksheet.getLastRow() + 1, extent.rows, 1)
  const usedColumns = Math.max(worksheet.getLastColumn() + 1, extent.columns, 1)
  const areas = resolvePreviewAreas(
    setup,
    { rows: usedRows, columns: usedColumns },
    { maxRows: gridRows, maxColumns: gridColumns },
  )
  const layout = computePreviewLayout(setup, breaks, areas, metrics)

  const disposables: Disposable[] = []
  let activeDragCancel: (() => void) | null = null
  disposables.push({
    dispose: () => {
      activeDragCancel?.()
      activeDragCancel = null
    },
  })

  const addLayer = (
    key: string,
    startRow: number,
    startColumn: number,
    rowCount: number,
    columnCount: number,
    render: () => React.JSX.Element,
    options?: {
      readonly eventPassThrough?: boolean
      readonly domAnchor?: Record<string, unknown>
    },
  ): void => {
    disposables.push(runtime.univerAPI.registerComponent(key, render))
    const floating = worksheet.addFloatDomToRange(
      worksheet.getRange(startRow, startColumn, rowCount, columnCount),
      {
        componentKey: key,
        allowTransform: false,
        eventPassThrough: options?.eventPassThrough ?? true,
      },
      options?.domAnchor ?? {},
      key,
    )
    if (floating) disposables.push(floating)
  }

  // 1. Page watermarks FIRST so they stay beneath all break lines and border handles.
  for (const areaLayout of layout.areas) {
    for (const page of areaLayout.pages) {
      const label = t('appPageWatermark', { page: page.pageNumber })
      addLayer(
        `${idPrefix}-page-${page.pageNumber}`,
        page.startRow,
        page.startColumn,
        page.endRow - page.startRow + 1,
        page.endColumn - page.startColumn + 1,
        () => <div className="page-break-watermark">{label}</div>,
        { eventPassThrough: true },
      )
    }
  }

  const canDragBreaks = interaction !== undefined
  const canDragArea = interaction !== undefined && layout.areas.length === 1
  const maxAreaRow = Math.min(gridRows - 1, MAX_EXTENT_ROWS - 1, XLSX_MAX_ROW)
  const maxAreaColumn = Math.min(gridColumns - 1, MAX_EXTENT_COLUMNS - 1, XLSX_MAX_COLUMN)

  layout.areas.forEach((areaLayout, areaIndex) => {
    const { area, rowBoundaries, colBoundaries } = areaLayout
    const areaRowCount = area.endRow - area.startRow + 1
    const areaColCount = area.endColumn - area.startColumn + 1
    const edgeNodes = new Map<'top' | 'bottom' | 'left' | 'right', HTMLElement>()

    const measureAreaBox = (fallbackRect: DOMRect): ScreenBox => {
      const visibleRect = (edge: 'top' | 'bottom' | 'left' | 'right'): DOMRect | undefined => {
        const rect = edgeNodes.get(edge)?.getBoundingClientRect()
        return rect && (rect.width > 0 || rect.height > 0) ? rect : undefined
      }
      const topRect = visibleRect('top')
      const bottomRect = visibleRect('bottom')
      const leftRect = visibleRect('left')
      const rightRect = visibleRect('right')
      const left = rtl
        ? (rightRect?.left ?? topRect?.left ?? bottomRect?.left ?? fallbackRect.left)
        : (leftRect?.left ?? topRect?.left ?? bottomRect?.left ?? fallbackRect.left)
      const right = rtl
        ? (leftRect?.right ?? topRect?.right ?? bottomRect?.right ?? fallbackRect.right)
        : (rightRect?.right ?? topRect?.right ?? bottomRect?.right ?? fallbackRect.right)
      const top = topRect?.top ?? leftRect?.top ?? rightRect?.top ?? fallbackRect.top
      const bottom =
        bottomRect?.bottom ?? leftRect?.bottom ?? rightRect?.bottom ?? fallbackRect.bottom
      return { left, right, top, bottom }
    }

    const startBreakDrag = (
      event: React.PointerEvent<HTMLElement>,
      axis: BreakAxis,
      boundary: PageBoundary,
    ): void => {
      if (!interaction || event.button !== 0) return
      if (interaction.canStartDrag && !interaction.canStartDrag()) return
      event.preventDefault()
      event.stopPropagation()
      activeDragCancel?.()

      const zoom = worksheet.getZoom() || 1
      const rect = event.currentTarget.getBoundingClientRect()
      const box = measureAreaBox(rect)
      const originPos = axis === 'row' ? rect.top : rtl ? rect.right : rect.left
      const startClient = axis === 'row' ? event.clientY : event.clientX
      const boundaries = axis === 'row' ? rowBoundaries : colBoundaries
      const areaStart = axis === 'row' ? area.startRow : area.startColumn
      const areaEnd = axis === 'row' ? area.endRow : area.endColumn
      const sizeOf = axis === 'row' ? metrics.rowHeightPx : metrics.columnWidthPx
      const maxDragIndex = areaEnd + 1

      let dragged = false
      let currentTarget = boundary.index
      let currentPlan: BreakDragPlan | null = null
      let overlay: ReturnType<typeof createDragOverlay> | null = null

      const updateGuide = (clientX: number, clientY: number): void => {
        const rawDelta = (axis === 'row' ? clientY : clientX) - startClient
        if (!dragged && Math.abs(rawDelta) < CLICK_THRESHOLD_PX) return
        if (!dragged) {
          dragged = true
          overlay = createDragOverlay(formatBreakLabel(axis, boundary.index), 'line')
        }
        const signedSceneDelta = (axis === 'col' && rtl ? -rawDelta : rawDelta) / zoom
        const snapped = snapAxisBoundary(
          boundary.index,
          signedSceneDelta,
          sizeOf,
          Math.max(0, areaStart),
          maxDragIndex,
          true,
        )
        currentTarget = snapped.index
        currentPlan = planBreakDrag({
          axis,
          sourceIndex: boundary.index,
          isManual: boundary.manual,
          targetIndex: currentTarget,
          area,
          boundaries,
          setup,
          layout,
          currentBreaks: breaks,
          metrics,
        })

        if (!overlay) return
        const snappedPx =
          originPos +
          (axis === 'col' && rtl ? -snapped.offsetScenePx : snapped.offsetScenePx) * zoom
        const isRemoving = currentPlan?.kind === 'removed'
        overlay.guide.classList.toggle('removing', isRemoving)
        overlay.guide.classList.toggle('horizontal', axis === 'row')
        overlay.guide.classList.toggle('vertical', axis === 'col')
        if (axis === 'row') {
          overlay.guide.style.left = `${box.left}px`
          overlay.guide.style.top = `${snappedPx}px`
          overlay.guide.style.width = `${Math.max(box.right - box.left, 2)}px`
          overlay.guide.style.height = '2px'
        } else {
          overlay.guide.style.left = `${snappedPx}px`
          overlay.guide.style.top = `${box.top}px`
          overlay.guide.style.width = '2px'
          overlay.guide.style.height = `${Math.max(box.bottom - box.top, 2)}px`
        }

        if (isRemoving) {
          overlay.pill.textContent = t('appRemovePageBreak')
        } else if (currentPlan?.kind === 'scaled' && currentPlan.newScale !== undefined) {
          overlay.pill.textContent = t('appPageBreakFitScale', { scale: currentPlan.newScale })
        } else {
          const base = formatBreakLabel(axis, currentTarget)
          overlay.pill.textContent =
            currentPlan?.newScale !== undefined ? `${base} (${currentPlan.newScale}%)` : base
        }
        positionDragPill(overlay.pill, clientX, clientY)
      }

      const cleanup = (): void => {
        window.removeEventListener('pointermove', onMove, true)
        window.removeEventListener('pointerup', onUp, true)
        window.removeEventListener('pointercancel', onCancel, true)
        window.removeEventListener('keydown', onKeyDown, true)
        window.removeEventListener('blur', onCancel)
        overlay?.destroy()
        overlay = null
        if (activeDragCancel === cleanup) activeDragCancel = null
      }

      const onMove = (moveEvent: PointerEvent): void => {
        moveEvent.preventDefault()
        updateGuide(moveEvent.clientX, moveEvent.clientY)
      }
      const onUp = (upEvent: PointerEvent): void => {
        upEvent.preventDefault()
        updateGuide(upEvent.clientX, upEvent.clientY)
        const plan = currentPlan
        const didDrag = dragged
        cleanup()
        if (!didDrag || !plan) return
        if (interaction.canStartDrag && !interaction.canStartDrag()) return
        interaction.onCommitEdit({
          patch: plan.patch,
          effectiveBefore: plan.effectiveBefore,
          message: breakCommitMessage(axis, plan),
        })
      }
      const onCancel = (): void => cleanup()
      const onKeyDown = (keyEvent: KeyboardEvent): void => {
        if (keyEvent.key === 'Escape') {
          keyEvent.preventDefault()
          keyEvent.stopPropagation()
          cleanup()
        }
      }

      activeDragCancel = cleanup
      window.addEventListener('pointermove', onMove, true)
      window.addEventListener('pointerup', onUp, true)
      window.addEventListener('pointercancel', onCancel, true)
      window.addEventListener('keydown', onKeyDown, true)
      window.addEventListener('blur', onCancel)
    }

    const startAreaDrag = (
      event: React.PointerEvent<HTMLElement>,
      handle: AreaHandleKind,
    ): void => {
      if (!interaction || !canDragArea || event.button !== 0) return
      if (interaction.canStartDrag && !interaction.canStartDrag()) return
      event.preventDefault()
      event.stopPropagation()
      activeDragCancel?.()

      const zoom = worksheet.getZoom() || 1
      const rect = event.currentTarget.getBoundingClientRect()
      const initialBox = measureAreaBox(rect)
      const startX = event.clientX
      const startY = event.clientY
      const movesTop = handle === 'top' || handle === 'nw' || handle === 'ne'
      const movesBottom = handle === 'bottom' || handle === 'sw' || handle === 'se'
      const movesLeft = handle === 'left' || handle === 'nw' || handle === 'sw'
      const movesRight = handle === 'right' || handle === 'ne' || handle === 'se'

      let dragged = false
      let currentPlan: PrintAreaDragPlan | null = null
      let overlay: ReturnType<typeof createDragOverlay> | null = null

      const updateBox = (clientX: number, clientY: number): void => {
        const dx = clientX - startX
        const dy = clientY - startY
        if (!dragged && Math.hypot(dx, dy) < CLICK_THRESHOLD_PX) return
        if (!dragged) {
          dragged = true
          overlay = createDragOverlay(t('appPrintAreaNote', { area: formatA1Area(area) }), 'box')
        }
        let targetRowBoundary: number | undefined
        let targetColumnBoundary: number | undefined
        let boxTop = initialBox.top
        let boxBottom = initialBox.bottom
        let boxLeft = initialBox.left
        let boxRight = initialBox.right

        if (movesTop) {
          const snapped = snapAxisBoundary(
            area.startRow,
            dy / zoom,
            metrics.rowHeightPx,
            0,
            area.endRow,
            true,
          )
          targetRowBoundary = snapped.index
          boxTop = initialBox.top + snapped.offsetScenePx * zoom
        } else if (movesBottom) {
          const snapped = snapAxisBoundary(
            area.endRow + 1,
            dy / zoom,
            metrics.rowHeightPx,
            area.startRow + 1,
            maxAreaRow + 1,
            false,
          )
          targetRowBoundary = snapped.index
          boxBottom = initialBox.bottom + snapped.offsetScenePx * zoom
        }

        if (movesLeft) {
          const snapped = snapAxisBoundary(
            area.startColumn,
            (rtl ? -dx : dx) / zoom,
            metrics.columnWidthPx,
            0,
            area.endColumn,
            true,
          )
          targetColumnBoundary = snapped.index
          if (rtl) {
            boxRight = initialBox.right - snapped.offsetScenePx * zoom
          } else {
            boxLeft = initialBox.left + snapped.offsetScenePx * zoom
          }
        } else if (movesRight) {
          const snapped = snapAxisBoundary(
            area.endColumn + 1,
            (rtl ? -dx : dx) / zoom,
            metrics.columnWidthPx,
            area.startColumn + 1,
            maxAreaColumn + 1,
            false,
          )
          targetColumnBoundary = snapped.index
          if (rtl) {
            boxLeft = initialBox.left - snapped.offsetScenePx * zoom
          } else {
            boxRight = initialBox.right + snapped.offsetScenePx * zoom
          }
        }

        currentPlan = planPrintAreaDrag({
          area,
          handle,
          targetRowBoundary,
          targetColumnBoundary,
          maxRow: maxAreaRow,
          maxColumn: maxAreaColumn,
          setup,
        })

        if (!overlay) return
        const left = Math.min(boxLeft, boxRight)
        const top = Math.min(boxTop, boxBottom)
        overlay.guide.style.left = `${left}px`
        overlay.guide.style.top = `${top}px`
        overlay.guide.style.width = `${Math.max(Math.abs(boxRight - boxLeft), 2)}px`
        overlay.guide.style.height = `${Math.max(Math.abs(boxBottom - boxTop), 2)}px`
        const labelArea = currentPlan ? currentPlan.areaA1 : formatA1Area(area)
        overlay.pill.textContent = t('appPrintAreaNote', { area: labelArea })
        positionDragPill(overlay.pill, clientX, clientY)
      }

      const cleanup = (): void => {
        window.removeEventListener('pointermove', onMove, true)
        window.removeEventListener('pointerup', onUp, true)
        window.removeEventListener('pointercancel', onCancel, true)
        window.removeEventListener('keydown', onKeyDown, true)
        window.removeEventListener('blur', onCancel)
        overlay?.destroy()
        overlay = null
        if (activeDragCancel === cleanup) activeDragCancel = null
      }

      const onMove = (moveEvent: PointerEvent): void => {
        moveEvent.preventDefault()
        updateBox(moveEvent.clientX, moveEvent.clientY)
      }
      const onUp = (upEvent: PointerEvent): void => {
        upEvent.preventDefault()
        updateBox(upEvent.clientX, upEvent.clientY)
        const plan = currentPlan
        const didDrag = dragged
        cleanup()
        if (!didDrag || !plan) return
        if (interaction.canStartDrag && !interaction.canStartDrag()) return
        interaction.onCommitEdit({
          patch: plan.patch,
          effectiveBefore: plan.effectiveBefore,
          message: t('appPageSetupRecorded', {
            note: t('appPrintAreaNote', { area: plan.areaA1 }),
          }),
        })
      }
      const onCancel = (): void => cleanup()
      const onKeyDown = (keyEvent: KeyboardEvent): void => {
        if (keyEvent.key === 'Escape') {
          keyEvent.preventDefault()
          keyEvent.stopPropagation()
          cleanup()
        }
      }

      activeDragCancel = cleanup
      window.addEventListener('pointermove', onMove, true)
      window.addEventListener('pointerup', onUp, true)
      window.addEventListener('pointercancel', onCancel, true)
      window.addEventListener('keydown', onKeyDown, true)
      window.addEventListener('blur', onCancel)
    }

    // 2. Print-area outer border strips (4 thin edges, so interior cells remain
    // completely unobstructed while every border edge is easy to grab).
    const areaPrefix = `${idPrefix}-a${areaIndex}`
    const edgePassThrough = !canDragArea

    addLayer(
      `${areaPrefix}-edge-top`,
      area.startRow,
      area.startColumn,
      1,
      areaColCount,
      () => (
        <div
          ref={(node) => {
            if (node) edgeNodes.set('top', node)
            else edgeNodes.delete('top')
          }}
          className={`page-break-edge page-break-edge-top${canDragArea ? ' draggable' : ''}`}
          onPointerDown={canDragArea ? (event) => startAreaDrag(event, 'top') : undefined}
        />
      ),
      { eventPassThrough: edgePassThrough, domAnchor: { height: STRIP_SCENE_PX, marginY: 0 } },
    )
    addLayer(
      `${areaPrefix}-edge-bottom`,
      area.endRow,
      area.startColumn,
      1,
      areaColCount,
      () => (
        <div
          ref={(node) => {
            if (node) edgeNodes.set('bottom', node)
            else edgeNodes.delete('bottom')
          }}
          className={`page-break-edge page-break-edge-bottom${canDragArea ? ' draggable' : ''}`}
          onPointerDown={canDragArea ? (event) => startAreaDrag(event, 'bottom') : undefined}
        />
      ),
      {
        eventPassThrough: edgePassThrough,
        domAnchor: { height: STRIP_SCENE_PX, marginY: 0, verticalOffsetAlign: 'bottom' },
      },
    )
    addLayer(
      `${areaPrefix}-edge-left`,
      area.startRow,
      area.startColumn,
      areaRowCount,
      1,
      () => (
        <div
          ref={(node) => {
            if (node) edgeNodes.set('left', node)
            else edgeNodes.delete('left')
          }}
          className={`page-break-edge ${rtl ? 'page-break-edge-right' : 'page-break-edge-left'}${canDragArea ? ' draggable' : ''}`}
          onPointerDown={canDragArea ? (event) => startAreaDrag(event, 'left') : undefined}
        />
      ),
      {
        eventPassThrough: edgePassThrough,
        domAnchor: rtl
          ? { width: STRIP_SCENE_PX, marginX: 0, horizonOffsetAlign: 'right' }
          : { width: STRIP_SCENE_PX, marginX: 0 },
      },
    )
    addLayer(
      `${areaPrefix}-edge-right`,
      area.startRow,
      area.endColumn,
      areaRowCount,
      1,
      () => (
        <div
          ref={(node) => {
            if (node) edgeNodes.set('right', node)
            else edgeNodes.delete('right')
          }}
          className={`page-break-edge ${rtl ? 'page-break-edge-left' : 'page-break-edge-right'}${canDragArea ? ' draggable' : ''}`}
          onPointerDown={canDragArea ? (event) => startAreaDrag(event, 'right') : undefined}
        />
      ),
      {
        eventPassThrough: edgePassThrough,
        domAnchor: rtl
          ? { width: STRIP_SCENE_PX, marginX: 0 }
          : { width: STRIP_SCENE_PX, marginX: 0, horizonOffsetAlign: 'right' },
      },
    )

    // 3. Row and column page-break lines (solid blue = manual, dashed blue = automatic).
    const breakPassThrough = !canDragBreaks
    rowBoundaries.forEach((boundary, index) => {
      addLayer(
        `${areaPrefix}-row-${index}`,
        boundary.index,
        area.startColumn,
        1,
        areaColCount,
        () => (
          <div
            className={`page-break-line page-break-row${boundary.manual ? ' manual' : ''}${canDragBreaks ? ' draggable' : ''}`}
            onPointerDown={
              canDragBreaks ? (event) => startBreakDrag(event, 'row', boundary) : undefined
            }
          />
        ),
        { eventPassThrough: breakPassThrough, domAnchor: { height: STRIP_SCENE_PX, marginY: 0 } },
      )
    })
    colBoundaries.forEach((boundary, index) => {
      addLayer(
        `${areaPrefix}-col-${index}`,
        area.startRow,
        boundary.index,
        areaRowCount,
        1,
        () => (
          <div
            className={`page-break-line ${rtl ? 'page-break-col-rtl' : 'page-break-col'}${boundary.manual ? ' manual' : ''}${canDragBreaks ? ' draggable' : ''}`}
            onPointerDown={
              canDragBreaks ? (event) => startBreakDrag(event, 'col', boundary) : undefined
            }
          />
        ),
        {
          eventPassThrough: breakPassThrough,
          domAnchor: rtl
            ? { width: STRIP_SCENE_PX, marginX: 0, horizonOffsetAlign: 'right' }
            : { width: STRIP_SCENE_PX, marginX: 0 },
        },
      )
    })

    // 4. Print-area corner handles on top so diagonal resizing works cleanly.
    if (canDragArea) {
      const corners: readonly {
        readonly id: 'nw' | 'ne' | 'sw' | 'se'
        readonly row: number
        readonly col: number
        readonly cursor: 'nwse' | 'nesw'
        readonly domAnchor: Record<string, unknown>
      }[] = [
        {
          id: 'nw',
          row: area.startRow,
          col: area.startColumn,
          cursor: rtl ? 'nesw' : 'nwse',
          domAnchor: rtl
            ? { width: CORNER_SCENE_PX, height: CORNER_SCENE_PX, horizonOffsetAlign: 'right' }
            : { width: CORNER_SCENE_PX, height: CORNER_SCENE_PX },
        },
        {
          id: 'ne',
          row: area.startRow,
          col: area.endColumn,
          cursor: rtl ? 'nwse' : 'nesw',
          domAnchor: rtl
            ? { width: CORNER_SCENE_PX, height: CORNER_SCENE_PX }
            : { width: CORNER_SCENE_PX, height: CORNER_SCENE_PX, horizonOffsetAlign: 'right' },
        },
        {
          id: 'sw',
          row: area.endRow,
          col: area.startColumn,
          cursor: rtl ? 'nwse' : 'nesw',
          domAnchor: rtl
            ? {
                width: CORNER_SCENE_PX,
                height: CORNER_SCENE_PX,
                horizonOffsetAlign: 'right',
                verticalOffsetAlign: 'bottom',
              }
            : { width: CORNER_SCENE_PX, height: CORNER_SCENE_PX, verticalOffsetAlign: 'bottom' },
        },
        {
          id: 'se',
          row: area.endRow,
          col: area.endColumn,
          cursor: rtl ? 'nesw' : 'nwse',
          domAnchor: rtl
            ? { width: CORNER_SCENE_PX, height: CORNER_SCENE_PX, verticalOffsetAlign: 'bottom' }
            : {
                width: CORNER_SCENE_PX,
                height: CORNER_SCENE_PX,
                horizonOffsetAlign: 'right',
                verticalOffsetAlign: 'bottom',
              },
        },
      ]
      for (const corner of corners) {
        addLayer(
          `${areaPrefix}-corner-${corner.id}`,
          corner.row,
          corner.col,
          1,
          1,
          () => (
            <div
              className={`page-break-corner cursor-${corner.cursor}`}
              onPointerDown={(event) => startAreaDrag(event, corner.id)}
            />
          ),
          { eventPassThrough: false, domAnchor: corner.domAnchor },
        )
      }
    }
  })

  return disposables
}
