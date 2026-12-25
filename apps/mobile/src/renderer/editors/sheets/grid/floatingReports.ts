/**
 * Tells the floating row (the AI button; design system 5.8) how the grid was
 * moved. The grid draws its own scrolling, so nothing scrolls in the DOM.
 * Only listens: no event is prevented or stopped.
 *
 * - A finger on the cells and the glide after it scroll by Univer's relative
 *   scroll command and nothing else does in view mode, so that command is the
 *   reader's scrolling. Find, sheet switches and resizes move the view by
 *   other ways and only report where it is.
 * - Another sheet starts shown. While find or another layer is open nothing on
 *   screen changes, so a sheet it goes to starts shown once it has closed.
 * - Cells and headers have their own action, so no tap counts as blank.
 */
import { IUniverInstanceService, UniverInstanceType } from '@univerjs/core'
import { IRenderManagerService, SHEET_VIEWPORT_KEY, type Viewport } from '@univerjs/engine-render'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'
import type { FloatingReporter } from '../../../ds'

/** Univer's `SetScrollRelativeCommand`. */
export const READER_SCROLL_COMMAND = 'sheet.command.set-scroll-relative'

/**
 * A param our own code adds to that command when the app moves the grid (the AI sheet keeping
 * the current cell in sight). Univer ignores it; here it marks the move as not the reader's.
 */
export const PROGRAM_SCROLL_PARAM = 'ieumProgramScroll'

const readerScroll = (id: string, params: unknown): boolean =>
  id === READER_SCROLL_COMMAND &&
  !(params as Record<string, unknown> | undefined)?.[PROGRAM_SCROLL_PARAM]

/** The layers that freeze the floating row. */
const OPEN_LAYER = '[role="dialog"], [role="alertdialog"], [role="menu"]'

/** Where the scrolling part of the sheet is, in screen pixels. */
export interface GridPlace {
  readonly fromStart: number
  readonly fromEnd: number
}

type ScrollingViewport = Pick<
  Viewport,
  'viewportScrollY' | 'getScrollBar' | 'transScroll2ViewportScrollValue'
>

/** Frozen rows are left out: the range starts after them. */
export function viewportPlace(viewport: ScrollingViewport, scaleY: number): GridPlace | null {
  const bar = viewport.getScrollBar()
  if (!bar) return null
  const start = viewport.transScroll2ViewportScrollValue(0, 0).y
  const end = viewport.transScroll2ViewportScrollValue(0, Math.max(0, bar.limitY)).y
  const max = Math.max(0, end - start)
  const at = Math.min(Math.max(viewport.viewportScrollY - start, 0), max)
  const place = { fromStart: at * scaleY, fromEnd: (max - at) * scaleY }
  return Number.isFinite(place.fromStart) && Number.isFinite(place.fromEnd) ? place : null
}

export function gridPlace(runtime: UniverRuntime): GridPlace | null {
  const injector = runtime.univer.__getInjector()
  const workbook = injector
    .get(IUniverInstanceService)
    .getCurrentUnitOfType(UniverInstanceType.UNIVER_SHEET)
  if (!workbook) return null
  const render = injector.get(IRenderManagerService).getRenderById(workbook.getUnitId())
  const viewport = render?.scene.getViewport(SHEET_VIEWPORT_KEY.VIEW_MAIN)
  return render && viewport ? viewportPlace(viewport, render.scene.scaleY) : null
}

export function installFloatingReports(
  grid: { readonly element: HTMLElement; readonly runtime: UniverRuntime },
  reporter: FloatingReporter,
  readPlace: () => GridPlace | null = () => gridPlace(grid.runtime),
): () => void {
  const { element } = grid
  const api = grid.runtime.univerAPI
  const place = (): GridPlace | null => {
    try {
      return readPlace()
    } catch {
      // The sheet's render unit comes and goes with the workbook.
      return null
    }
  }
  const reportPlace = () => {
    const now = place()
    if (now) reporter.scrolled({ delta: 0, ...now })
  }
  const restart = () => {
    reporter.reset()
    reportPlace()
  }

  let waiting: MutationObserver | null = null
  const stopWaiting = () => {
    waiting?.disconnect()
    waiting = null
  }
  const restartOnceClear = () => {
    if (document.querySelector(OPEN_LAYER)) {
      if (waiting) return
      waiting = new MutationObserver(restartOnceClear)
      waiting.observe(document.body, { childList: true, subtree: true })
      return
    }
    stopWaiting()
    restart()
  }

  let before: GridPlace | null = null
  const disposables = [
    api.addEvent(api.Event.BeforeCommandExecute, ({ id, params }) => {
      if (readerScroll(id, params)) before ??= place()
    }),
    api.addEvent(api.Event.CommandExecuted, ({ id, params }) => {
      if (!readerScroll(id, params)) return
      const from = before
      before = null
      const now = place()
      if (from && now) reporter.scrolled({ delta: now.fromStart - from.fromStart, ...now })
    }),
    api.addEvent(api.Event.Scroll, reportPlace),
    api.addEvent(api.Event.ActiveSheetChanged, restartOnceClear),
    api.addEvent(api.Event.WorkbookCreated, restartOnceClear),
  ]

  const onTouchStart = (event: TouchEvent) => {
    if (event.touches.length !== 2) return
    reportPlace()
    reporter.zooming(true)
  }
  const onTouchEnd = (event: TouchEvent) => {
    if (event.touches.length === 0) reporter.zooming(false)
  }
  const passive = { capture: true, passive: true }
  element.addEventListener('touchstart', onTouchStart, passive)
  element.addEventListener('touchend', onTouchEnd, passive)
  element.addEventListener('touchcancel', onTouchEnd, passive)

  restart()
  return () => {
    stopWaiting()
    for (const disposable of disposables) disposable.dispose()
    element.removeEventListener('touchstart', onTouchStart, passive)
    element.removeEventListener('touchend', onTouchEnd, passive)
    element.removeEventListener('touchcancel', onTouchEnd, passive)
    reporter.reset()
  }
}
