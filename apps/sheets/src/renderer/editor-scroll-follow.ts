/**
 * Keep the open cell editor on its cell while the grid scrolls.
 *
 * Univer 0.25 places the DOM editor once, when it opens. `EditorContainer`
 * subscribes to `cellEditorManagerService.state$`, but the only writer of that
 * subject is `SheetCellEditorResizeService.fitTextSize()`; the controller's
 * `refreshEditCellPosition()` merely updates the internal layout subject and
 * returns early while the editor is visible. Scrolling therefore moves the
 * grid but leaves the input at its old screen position.
 *
 * Two steps on every scroll frame, in this order:
 *   1. `refreshEditCellPosition()` recomputes the cell rect against the current
 *      viewport scroll and stores it in the internal layout;
 *   2. `fitTextSize()` reads that layout and calls
 *      `cellEditorManagerService.setState()`, which is what moves the DOM.
 *
 * Scroll sources are covered twice over: the viewport's own `onScrollAfter$`
 * catches scrollbar drags (Univer paints its bars on the canvas and drags them
 * with pointer events, so no DOM event fires), keyboard scrolling and any
 * programmatic scroll; document-level `wheel`/`scroll` in the capture phase
 * stay as the fallback for a scroll that happens before the viewport exists.
 *
 * The editor is a DOM box above the canvas, and the headers and frozen panes
 * are painted on that canvas. A cell scrolled partly under them would lift its
 * editor over the column names, so every placement also clips the box to the
 * pane its cell belongs to. A clip (rather than hiding the box) keeps the
 * focus and the IME composition alive, and lets clicks reach the headers.
 */
import {
  BooleanNumber,
  DOCS_NORMAL_EDITOR_UNIT_ID_KEY,
  IUniverInstanceService,
} from '@univerjs/core'
import type { Workbook } from '@univerjs/core'
import { IRenderManagerService, SHEET_VIEWPORT_KEY } from '@univerjs/engine-render'
import {
  ICellEditorManagerService,
  IEditorBridgeService,
  SheetCellEditorResizeService,
} from '@univerjs/sheets-ui'
import type { UniverRuntime } from './univer-state'

export interface EditorScrollFollow {
  /** Re-place the open editor on the next frame (a zoom step just landed). */
  refresh: () => void
  dispose: () => void
}

interface ScrollStream {
  subscribe: (fn: () => void) => { unsubscribe: () => void }
}

interface Box {
  startX: number
  startY: number
  endX: number
  endY: number
}

/// Room left on the unclipped sides for the editor's border and shadow.
const CLIP_BLEED = 20
/// Sub-pixel scroll offsets do not count as "under the header".
const CLIP_TOLERANCE = 0.5

/**
 * `clip-path` for an editor whose cell reaches under the edge of its pane, ''
 * when the cell is clear of it. All boxes share one coordinate space. Only the
 * cell decides: an editor that merely grew past its cell while typing (right
 * aligned or centred text) stays whole. The far edges are left alone for the
 * same reason, except the right one, where a right-to-left sheet has its row
 * header.
 */
export function editorClipPath(cell: Box, editor: Box, pane: Box, rtl: boolean): string {
  const cut = (hidden: boolean, amount: number) => (hidden ? Math.max(0, amount) : -CLIP_BLEED)
  const top = cut(cell.startY < pane.startY - CLIP_TOLERANCE, pane.startY - editor.startY)
  const left = cut(cell.startX < pane.startX - CLIP_TOLERANCE, pane.startX - editor.startX)
  const right = cut(rtl && cell.endX > pane.endX + CLIP_TOLERANCE, editor.endX - pane.endX)
  if (top < 0 && left < 0 && right < 0) return ''
  return `inset(${top}px ${right}px ${-CLIP_BLEED}px ${left}px)`
}

/** The viewport that shows a cell, given the sheet's freeze. */
export function paneKeyOfCell(
  row: number,
  column: number,
  freeze: { startRow: number; startColumn: number; xSplit: number; ySplit: number } | undefined,
): SHEET_VIEWPORT_KEY {
  const top = !!freeze && freeze.ySplit > 0 && row < freeze.startRow
  const left = !!freeze && freeze.xSplit > 0 && column < freeze.startColumn
  if (top && left) return SHEET_VIEWPORT_KEY.VIEW_MAIN_LEFT_TOP
  if (top) return SHEET_VIEWPORT_KEY.VIEW_MAIN_TOP
  if (left) return SHEET_VIEWPORT_KEY.VIEW_MAIN_LEFT
  return SHEET_VIEWPORT_KEY.VIEW_MAIN
}

export function installEditorScrollFollow(runtime: UniverRuntime): EditorScrollFollow {
  const injector = runtime.univer.__getInjector()
  const bridge = injector.get(IEditorBridgeService)
  const resize = injector.get(SheetCellEditorResizeService)
  if (!bridge || !resize) return { refresh: () => {}, dispose: () => {} }

  const renderManager = injector.get(IRenderManagerService)
  const editorManager = injector.get(ICellEditorManagerService)
  const instances = injector.get(IUniverInstanceService)
  let frame = 0
  let zoomTimer = 0
  let scrollSub: { unsubscribe: () => void } | null = null
  let subscribedUnit: string | null = null

  function bindViewport(): void {
    if (!renderManager) return
    const unitId = runtime.univerAPI?.getActiveWorkbook?.()?.getId()
    if (!unitId || unitId === subscribedUnit) return
    scrollSub?.unsubscribe()
    scrollSub = null
    const render = renderManager.getRenderUnitById(unitId)
    // SHEET_VIEWPORT_KEY.VIEW_MAIN, as the string: the enum is not re-exported
    // from the package root, and the viewport stream is optional at runtime.
    const scene = render?.scene as
      { getViewport?: (key: string) => { onScrollAfter$?: ScrollStream } | null } | null | undefined
    const stream = scene?.getViewport?.('viewMain')?.onScrollAfter$
    scrollSub = stream?.subscribe(() => schedule()) ?? null
    subscribedUnit = unitId
  }

  function currentClipPath(host: HTMLElement): string {
    const placed = editorManager?.getState()
    const cell = bridge.getEditCellState()
    if (!placed?.show || !cell) return ''
    const render = renderManager?.getRenderUnitById(cell.unitId)
    const sheet = instances?.getUnit<Workbook>(cell.unitId)?.getSheetBySheetId(cell.sheetId)
    const pane = render?.scene.getViewport(paneKeyOfCell(cell.row, cell.column, sheet?.getFreeze()))
    const canvas = render?.engine.getCanvasElement()
    const origin = host.offsetParent?.getBoundingClientRect()
    if (!sheet || !pane || !canvas || !origin) return ''
    // Cell and pane are in canvas pixels, the editor in its parent's.
    const rect = canvas.getBoundingClientRect()
    const scale = rect.width / (Number.parseFloat(canvas.style.width) || rect.width || 1)
    const toHost = (box: Box): Box => ({
      startX: box.startX * scale + rect.left - origin.left,
      startY: box.startY * scale + rect.top - origin.top,
      endX: box.endX * scale + rect.left - origin.left,
      endY: box.endY * scale + rect.top - origin.top,
    })
    const { startX = 0, startY = 0, endX = 0, endY = 0 } = placed
    return editorClipPath(
      toHost(cell.position),
      { startX, startY, endX, endY },
      toHost({
        startX: pane.left,
        startY: pane.top,
        endX: pane.left + (pane.width ?? 0),
        endY: pane.top + (pane.height ?? 0),
      }),
      sheet.getConfig().rightToLeft === BooleanNumber.TRUE,
    )
  }

  // Every placement goes through this state: opening, typing, scrolling, zoom.
  const placeSub = editorManager?.state$.subscribe(() => {
    // The element with the editor's id is its hidden input, which lives
    // elsewhere; the visible box is the one around the editor's canvas.
    const host = renderManager
      ?.getRenderUnitById(DOCS_NORMAL_EDITOR_UNIT_ID_KEY)
      ?.engine.getCanvasElement()
      .closest<HTMLElement>('.univer-absolute.univer-z-10')
    if (host) host.style.clipPath = currentClipPath(host)
  })

  function refresh(): void {
    frame = 0
    if (!bridge.isVisible().visible) return
    bridge.refreshEditCellPosition()
    resize.fitTextSize()
  }

  function schedule(): void {
    if (!frame) frame = requestAnimationFrame(refresh)
  }

  bindViewport()

  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey) {
      // Ctrl/Command + wheel is the zoom gesture: wheel-zoom.ts steps the
      // notches and the trackpad pinch, and re-places the editor per step.
      // Re-place it once more when the gesture settles.
      window.clearTimeout(zoomTimer)
      zoomTimer = window.setTimeout(schedule, 250)
      return
    }
    schedule()
  }
  const onScroll = () => schedule()

  document.addEventListener('wheel', onWheel, { passive: true, capture: true })
  document.addEventListener('scroll', onScroll, { passive: true, capture: true })
  return {
    refresh: schedule,
    dispose() {
      if (frame) cancelAnimationFrame(frame)
      window.clearTimeout(zoomTimer)
      scrollSub?.unsubscribe()
      scrollSub = null
      placeSub?.unsubscribe()
      document.removeEventListener('wheel', onWheel, true)
      document.removeEventListener('scroll', onScroll, true)
    },
  }
}
