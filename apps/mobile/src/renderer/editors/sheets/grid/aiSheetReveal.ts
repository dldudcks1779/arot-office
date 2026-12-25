/**
 * Keeps the current cell above the phone AI sheet (spec B2). The shell draws
 * the AI sheet as a bottom sheet over the editor; when it opens over the cell
 * the selection starts from, the grid moves just enough to bring that cell's
 * bottom above the sheet's top edge. It moves again when the selection changes
 * or the sheet changes stop while open, and never goes back when it closes.
 *
 * Only the AI sheet counts (`data-testid="editor-ai-sheet"`): the cell menu,
 * the header menu, the view menu and the filter panel are bottom sheets too
 * and must not move the grid. On wide windows the AI opens beside the
 * document and the shell draws no AI sheet, so nothing happens there.
 */
import { IUniverInstanceService, UniverInstanceType, type Workbook } from '@univerjs/core'
import { IRenderManagerService, SHEET_VIEWPORT_KEY } from '@univerjs/engine-render'
import { SheetsSelectionsService } from '@univerjs/sheets'
import { SheetSkeletonManagerService } from '@univerjs/sheets-ui'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'
import { PROGRAM_SCROLL_PARAM } from './floatingReports'
import { REVEAL_MARGIN_PX } from './revealCell'

/** The AI sheet's surface: the backdrop carrying the test id covers the whole screen. */
export const AI_SHEET_SURFACE = '[data-testid="editor-ai-sheet"] [role="dialog"]'

/** Univer's relative scroll (adds to the current scroll offset, in unscaled sheet px). */
const SCROLL_RELATIVE_COMMAND = 'sheet.command.set-scroll-relative'

/**
 * How far (CSS px, positive = scroll down) the grid must move so the cell
 * `[cellTop, cellBottom]` ends above `panelTop` with `margin` to spare. Zero
 * when the cell is already clear of the sheet, when it is above the top of
 * the view, or when the room between the view top and the sheet is smaller
 * than the cell (moving would only push its top out of sight).
 */
export function aiSheetRevealDelta(input: {
  readonly cellTop: number
  readonly cellBottom: number
  readonly viewTop: number
  readonly panelTop: number
  readonly margin?: number
}): number {
  const margin = input.margin ?? REVEAL_MARGIN_PX
  const bottom = input.panelTop - margin
  if (input.cellBottom <= bottom) return 0
  if (input.cellTop < input.viewTop) return 0
  if (input.cellBottom - input.cellTop > bottom - input.viewTop) return 0
  return input.cellBottom - bottom
}

/** Where the current cell and the top of the scrolling cells are, in client px. */
export interface ActiveCellBox {
  readonly top: number
  readonly bottom: number
  readonly viewTop: number
  /** Sheet zoom: client px per unscaled sheet px. */
  readonly scaleY: number
}

/** The current cell on screen, or null when there is none (or it sits in frozen rows). */
export function activeCellBox(runtime: UniverRuntime): ActiveCellBox | null {
  const injector = runtime.univer.__getInjector()
  const workbook = injector
    .get(IUniverInstanceService)
    .getCurrentUnitOfType<Workbook>(UniverInstanceType.UNIVER_SHEET)
  if (!workbook) return null
  const render = injector.get(IRenderManagerService).getRenderById(workbook.getUnitId())
  if (!render) return null
  const selection = injector.get(SheetsSelectionsService).getCurrentLastSelection()
  if (!selection) return null
  const row = selection.primary?.actualRow ?? selection.range.startRow
  const column = selection.primary?.actualColumn ?? selection.range.startColumn
  // frozen rows never scroll, so moving the grid cannot help them
  const freeze = workbook.getActiveSheet().getFreeze()
  if (freeze.ySplit > 0 && row < freeze.startRow) return null
  const skeleton = render.with(SheetSkeletonManagerService).getCurrentParam()?.skeleton
  const viewport = render.scene.getViewport(SHEET_VIEWPORT_KEY.VIEW_MAIN)
  if (!skeleton || !viewport) return null
  const cell = skeleton.getCellWithCoordByIndex(row, column)
  const merged = cell.isMerged || cell.isMergedMainCell
  const startY = merged ? cell.mergeInfo.startY : cell.startY
  const endY = merged ? cell.mergeInfo.endY : cell.endY
  const scaleY = render.scene.scaleY || 1
  const scrollY = render.scene.getViewportScrollXY(viewport).y
  const canvasTop = render.engine.getCanvasElement().getBoundingClientRect().top
  return {
    top: canvasTop + (startY - scrollY) * scaleY,
    bottom: canvasTop + (endY - scrollY) * scaleY,
    viewTop: canvasTop + viewport.top,
    scaleY,
  }
}

export function installAiSheetReveal(
  grid: { readonly runtime: UniverRuntime },
  readCell: () => ActiveCellBox | null = () => activeCellBox(grid.runtime),
): () => void {
  const api = grid.runtime.univerAPI
  let surface: HTMLElement | null = null
  let frame = 0
  let disposed = false

  const reveal = () => {
    if (!surface?.isConnected || surface.getAttribute('data-dragging') === 'true') return
    let cell: ActiveCellBox | null
    try {
      cell = readCell()
    } catch {
      // The sheet's render unit comes and goes with the workbook.
      return
    }
    if (!cell) return
    const delta = aiSheetRevealDelta({
      cellTop: cell.top,
      cellBottom: cell.bottom,
      viewTop: cell.viewTop,
      panelTop: surface.getBoundingClientRect().top,
    })
    if (delta === 0) return
    void api.executeCommand(SCROLL_RELATIVE_COMMAND, {
      offsetY: delta / (cell.scaleY || 1),
      [PROGRAM_SCROLL_PARAM]: true,
    })
  }
  // One pass per frame: the sheet's height eases between stops and reports every step.
  const schedule = () => {
    if (disposed || !surface || frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (!disposed) reveal()
    })
  }

  const stops = typeof MutationObserver === 'undefined' ? null : new MutationObserver(schedule)
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
  const watch = (next: HTMLElement | null) => {
    if (next === surface) return
    stops?.disconnect()
    sizes?.disconnect()
    surface = next
    if (!next) return
    stops?.observe(next, { attributes: true, attributeFilter: ['data-detent', 'data-dragging'] })
    sizes?.observe(next)
    schedule()
  }
  const find = () => watch(document.querySelector<HTMLElement>(AI_SHEET_SURFACE))

  const layers = typeof MutationObserver === 'undefined' ? null : new MutationObserver(find)
  layers?.observe(document.body, { childList: true, subtree: true })
  const selection = api.addEvent(api.Event.SelectionChanged, schedule)
  find()

  return () => {
    disposed = true
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    layers?.disconnect()
    stops?.disconnect()
    sizes?.disconnect()
    selection.dispose()
    surface = null
  }
}
