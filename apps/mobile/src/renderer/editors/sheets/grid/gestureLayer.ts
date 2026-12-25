/**
 * The phone's gesture layer over Univer's mobile grid (spec 2.8-1). It
 * listens in the capture phase, before Univer's canvas sees the press, and:
 *
 * - keeps the press history the double-tap judge reads (gestureJudge.ts);
 *   mobileGrid.ts refuses Univer's double-click edit when the judge says the
 *   two presses were not a double tap;
 * - opens our row/column menu on a long press over a header (Univer's mobile
 *   long-press menu only covers the cell area);
 * - decides, per press, whether the selection handles or the freeze divider
 *   may be grabbed (handleGuard.ts) by turning the losing objects' `evented`
 *   off until the finger lifts.
 *
 * Univer's own handling is untouched otherwise: a tap still selects, a header
 * press still selects the line, one finger still scrolls.
 */
import { IUniverInstanceService, UniverInstanceType } from '@univerjs/core'
import {
  IRenderManagerService,
  Vector2,
  type BaseObject,
  type IRender,
  type Scene,
} from '@univerjs/engine-render'
import { SheetSkeletonManagerService, getCoordByOffset } from '@univerjs/sheets-ui'
import type { UniverRuntime } from '../../../../../../sheets/src/renderer/univer-state'
import { LONG_PRESS_MS, PressTracker, TAP_SLOP_PX, isLongPress } from './gestureJudge'
import { decideHandleGuard, reachPoints, type HandleGuard } from './handleGuard'
import { isHeaderLineSelected, type HeaderAxis } from './headerMenu'
import { isCellInSelection } from './cellMenu'
import { capturePressSelection, restorePressSelection, type PressSelection } from './pressSelection'

/** Univer's freeze divider shapes (HeaderFreezeRenderController). */
const FREEZE_OBJECT_KEYS = [
  '__SpreadsheetFreezeRowMainName__',
  '__SpreadsheetFreezeRowHeaderName__',
  '__SpreadsheetFreezeColumnMainName__',
  '__SpreadsheetFreezeColumnHeaderName__',
] as const
/** Univer's mobile selection corner handles (MobileSelectionControl). */
const FILL_HANDLE_PREFIX = '__SpreadsheetSelectionFillControl'

/** Univer's own long press may land just after ours; the range is put back again then. */
const KEEP_AFTER_LONG_PRESS_MS = 120

const ROW_HEADER_VIEWPORTS = new Set(['viewRowTop', 'viewRowBottom'])
const COLUMN_HEADER_VIEWPORTS = new Set(['viewColumnLeft', 'viewColumnRight'])
const CELL_VIEWPORTS = new Set(['viewMain', 'viewMainLeft', 'viewMainTop', 'viewLeftTop'])

export interface GestureLayerOptions {
  /** View mode: no header menu; cell long-press opens the read-only Copy menu. */
  readonly isViewMode: () => boolean
  /** Cell text editor is open: suppress grid long-press and right-click menus. */
  readonly isCellEditing?: () => boolean
  /**
   * A still press on a header outlived LONG_PRESS_MS (or right-click on a header).
   * `wasSelected`: the line was inside a whole-line selection before the press.
   */
  readonly onHeaderLongPress: (axis: HeaderAxis, index: number, wasSelected: boolean) => void
  /**
   * A still press on a cell outlived LONG_PRESS_MS (or right-click on a cell).
   * `wasSelected`: the cell was inside the current selection before the press.
   */
  readonly onCellLongPress?: (row: number, column: number, wasSelected: boolean) => void
  readonly now?: () => number
}

export interface GestureLayer {
  /** Whether the press now down began as a real double tap (see gestureJudge.ts). */
  acceptsDoubleTap(): boolean
  dispose(): void
}

interface SheetRenderParts {
  readonly scene: Scene
  readonly canvas: HTMLCanvasElement
  readonly render: IRender
}

function sheetRender(runtime: UniverRuntime): SheetRenderParts | null {
  const injector = runtime.univer.__getInjector()
  const workbook = injector
    .get(IUniverInstanceService)
    .getCurrentUnitOfType(UniverInstanceType.UNIVER_SHEET)
  if (!workbook) return null
  const render = injector.get(IRenderManagerService).getRenderById(workbook.getUnitId())
  if (!render) return null
  return { scene: render.scene, canvas: render.engine.getCanvasElement(), render }
}

function canvasOffset(parts: SheetRenderParts, clientX: number, clientY: number) {
  const rect = parts.canvas.getBoundingClientRect()
  return { x: clientX - rect.left, y: clientY - rect.top }
}

/** The header line under a canvas point, or null outside the headers. */
export function headerLineAt(
  runtime: UniverRuntime,
  clientX: number,
  clientY: number,
): { axis: HeaderAxis; index: number } | null {
  const parts = sheetRender(runtime)
  if (!parts) return null
  const { x, y } = canvasOffset(parts, clientX, clientY)
  const viewport = parts.scene.getActiveViewportByCoord(Vector2.FromArray([x, y]))
  if (!viewport) return null
  const axis: HeaderAxis | null = ROW_HEADER_VIEWPORTS.has(viewport.viewportKey)
    ? 'row'
    : COLUMN_HEADER_VIEWPORTS.has(viewport.viewportKey)
      ? 'column'
      : null
  if (!axis) return null
  const skeleton = parts.render.with(SheetSkeletonManagerService).getCurrentParam()?.skeleton
  if (!skeleton) return null
  const coord = getCoordByOffset(x, y, parts.scene, skeleton, viewport)
  const index = axis === 'row' ? coord.row : coord.column
  return index >= 0 ? { axis, index } : null
}

/** The cell under a canvas point, or null outside the cell viewports. */
export function cellAt(
  runtime: UniverRuntime,
  clientX: number,
  clientY: number,
): { row: number; column: number } | null {
  const parts = sheetRender(runtime)
  if (!parts) return null
  const { x, y } = canvasOffset(parts, clientX, clientY)
  const viewport = parts.scene.getActiveViewportByCoord(Vector2.FromArray([x, y]))
  if (!viewport || !CELL_VIEWPORTS.has(viewport.viewportKey)) return null
  const skeleton = parts.render.with(SheetSkeletonManagerService).getCurrentParam()?.skeleton
  if (!skeleton) return null
  const coord = getCoordByOffset(x, y, parts.scene, skeleton, viewport)
  return coord.row >= 0 && coord.column >= 0 ? { row: coord.row, column: coord.column } : null
}

function objectKey(picked: unknown): string {
  return picked && typeof picked === 'object' && 'oKey' in picked
    ? String((picked as { oKey: unknown }).oKey)
    : ''
}

function setEvented(objects: readonly BaseObject[], evented: boolean): void {
  for (const object of objects) object.evented = evented
}

interface PressGuardResult {
  readonly switchedOff: BaseObject[]
  readonly handleGrabbed: boolean
}

/**
 * Decides the press's handle guard and switches the losing objects off.
 * Returns the objects to switch back on when the finger lifts, and whether
 * the press landed on a selection handle (so cell long-press stays quiet).
 */
function guardPress(runtime: UniverRuntime, clientX: number, clientY: number): PressGuardResult {
  const parts = sheetRender(runtime)
  if (!parts) return { switchedOff: [], handleGrabbed: false }
  const { scene } = parts
  const freeze = FREEZE_OBJECT_KEYS.flatMap((key) => {
    const object = scene.getObject(key)
    return object && object.evented ? [object] : []
  })
  // The corner handles live inside the selection's group: list all objects.
  const handles = scene
    .getAllObjects()
    .filter((object) => object.oKey.startsWith(FILL_HANDLE_PREFIX) && object.evented)
  if (handles.length === 0) return { switchedOff: [], handleGrabbed: false }
  const { x, y } = canvasOffset(parts, clientX, clientY)
  // Look past the freeze bars for a handle within reach.
  setEvented(freeze, false)
  let handleNear: boolean
  try {
    handleNear = reachPoints(x, y).some(([px, py]) =>
      objectKey(scene.pick(Vector2.FromArray([px, py]))).startsWith(FILL_HANDLE_PREFIX),
    )
  } finally {
    setEvented(freeze, true)
  }
  const guard: HandleGuard = decideHandleGuard({
    clientX,
    viewportWidth: window.innerWidth,
    handleNear,
  })
  if (guard === 'freeze-off') {
    setEvented(freeze, false)
    return { switchedOff: freeze, handleGrabbed: true }
  }
  if (guard === 'handles-off') {
    setEvented(handles, false)
    return { switchedOff: handles, handleGrabbed: false }
  }
  return { switchedOff: [], handleGrabbed: false }
}

export function installGestureLayer(
  element: HTMLElement,
  runtime: UniverRuntime,
  options: GestureLayerOptions,
): GestureLayer {
  const now = options.now ?? (() => performance.now())
  const tracker = new PressTracker()
  let pointerId: number | null = null
  let longPressTimer: ReturnType<typeof setTimeout> | null = null
  let switchedOff: BaseObject[] = []
  // The menu opened under the finger: its lift must not reach the page as a
  // click (it would land on the new sheet's backdrop and close it at once).
  let longPressFired = false
  // Per-press guards shared between the long-press timer and Android WebView's
  // native `contextmenu` event so one press never opens the menu twice and a
  // fill/selection handle grab never triggers the menu.
  let menuOpenedInPress = false
  let handleGrabbedInPress = false
  let longPressBlockedInPress = false
  // Android WebView can emit `pointercancel` right before `contextmenu` for a
  // long press; keep suppressing that trailing `contextmenu` if the press was
  // already handled or blocked.
  let cancelledSuppressContextMenu = false
  // After a long-press opens a sheet while the finger is still down, lifting
  // the finger can synthesize a stray click on the new sheet's backdrop.
  // Swallow that single stray click until the next real pointerdown or timeout.
  let suppressNextClickUntil = 0
  // The range selection a press started inside: Univer selects the pressed cell while the
  // finger is down, so the cell menu puts the range back (pressSelection.ts).
  let keptSelection: PressSelection | null = null
  let keepTimer: ReturnType<typeof setTimeout> | null = null
  const putBack = () => {
    if (!keptSelection) return
    try {
      restorePressSelection(runtime, keptSelection)
    } catch {
      // the sheet went away under the finger
    }
  }
  /** After Univer has handled the same press (its long press and its lift come after ours). */
  const putBackSoon = (delayMs = 0) => {
    if (keepTimer) clearTimeout(keepTimer)
    keepTimer = setTimeout(() => {
      keepTimer = null
      putBack()
    }, delayMs)
  }

  const clearLongPress = () => {
    if (longPressTimer) clearTimeout(longPressTimer)
    longPressTimer = null
  }
  const restore = () => {
    setEvented(switchedOff, true)
    switchedOff = []
  }

  const scheduleLongPress = (onTrigger: () => void) => {
    const arm = (delayMs: number) => {
      longPressTimer = setTimeout(() => {
        longPressTimer = null
        const press = tracker.press
        if (!press || press.upAt !== null || press.travel > TAP_SLOP_PX) return
        const elapsed = now() - press.downAt
        if (elapsed < LONG_PRESS_MS) {
          // WebKit coarsens performance.now() and can wake setTimeout ~1ms early;
          // wait the remaining time instead of dropping the long press.
          arm(Math.max(1, Math.ceil(LONG_PRESS_MS - elapsed)))
          return
        }
        if (!isLongPress(press, now())) return
        onTrigger()
      }, delayMs)
    }
    arm(LONG_PRESS_MS)
  }

  const onDown = (event: PointerEvent) => {
    if (!event.isPrimary) {
      // A second finger (pinch): the first press is no tap.
      tracker.cancel()
      clearLongPress()
      longPressBlockedInPress = true
      return
    }
    // Secondary mouse clicks open the menu via contextmenu, not pointerdown long-press.
    if (event.pointerType === 'mouse' && event.button !== 0) {
      cancelledSuppressContextMenu = false
      return
    }
    pointerId = event.pointerId
    keptSelection = null
    longPressFired = false
    menuOpenedInPress = false
    handleGrabbedInPress = false
    longPressBlockedInPress = false
    cancelledSuppressContextMenu = false
    tracker.down(event.clientX, event.clientY, now())
    clearLongPress()
    restore()
    try {
      const guarded = guardPress(runtime, event.clientX, event.clientY)
      switchedOff = guarded.switchedOff
      handleGrabbedInPress = guarded.handleGrabbed
    } catch {
      switchedOff = []
      handleGrabbedInPress = false
    }
    if (handleGrabbedInPress || options.isCellEditing?.()) return

    if (!options.isViewMode()) {
      let foundHeader: ReturnType<typeof headerLineAt>
      try {
        foundHeader = headerLineAt(runtime, event.clientX, event.clientY)
      } catch {
        foundHeader = null
      }
      if (foundHeader) {
        const line = foundHeader
        let wasSelected: boolean
        try {
          wasSelected = isHeaderLineSelected(runtime, line.axis, line.index)
        } catch {
          wasSelected = false
        }
        scheduleLongPress(() => {
          if (options.isViewMode() || options.isCellEditing?.()) return
          longPressFired = true
          menuOpenedInPress = true
          options.onHeaderLongPress(line.axis, line.index, wasSelected)
        })
        return
      }
    }

    if (!options.onCellLongPress) return
    let foundCell: ReturnType<typeof cellAt>
    try {
      foundCell = cellAt(runtime, event.clientX, event.clientY)
    } catch {
      foundCell = null
    }
    if (!foundCell) return
    const cell = foundCell
    let wasSelected: boolean
    try {
      wasSelected = isCellInSelection(runtime, cell.row, cell.column)
    } catch {
      wasSelected = false
    }
    try {
      keptSelection = wasSelected ? capturePressSelection(runtime) : null
    } catch {
      keptSelection = null
    }
    scheduleLongPress(() => {
      if (options.isCellEditing?.()) return
      longPressFired = true
      menuOpenedInPress = true
      if (wasSelected) putBack()
      options.onCellLongPress?.(cell.row, cell.column, wasSelected)
      if (wasSelected) putBackSoon(KEEP_AFTER_LONG_PRESS_MS)
    })
  }

  const onContextMenu = (event: MouseEvent) => {
    if (options.isCellEditing?.()) return
    const pointerType = (event as MouseEvent & { pointerType?: string }).pointerType
    if (
      (pointerId !== null &&
        (menuOpenedInPress || handleGrabbedInPress || longPressBlockedInPress)) ||
      cancelledSuppressContextMenu ||
      (longPressFired && pointerType === 'touch')
    ) {
      cancelledSuppressContextMenu = false
      event.preventDefault()
      event.stopPropagation()
      return
    }
    let foundHeader: ReturnType<typeof headerLineAt>
    try {
      foundHeader = headerLineAt(runtime, event.clientX, event.clientY)
    } catch {
      foundHeader = null
    }
    if (foundHeader) {
      event.preventDefault()
      event.stopPropagation()
      clearLongPress()
      if (options.isViewMode()) return
      if (pointerId !== null) {
        longPressFired = true
        menuOpenedInPress = true
      }
      let wasSelected: boolean
      try {
        wasSelected = isHeaderLineSelected(runtime, foundHeader.axis, foundHeader.index)
      } catch {
        wasSelected = false
      }
      options.onHeaderLongPress(foundHeader.axis, foundHeader.index, wasSelected)
      return
    }
    if (!options.onCellLongPress) return
    let foundCell: ReturnType<typeof cellAt>
    try {
      foundCell = cellAt(runtime, event.clientX, event.clientY)
    } catch {
      foundCell = null
    }
    if (!foundCell) return
    event.preventDefault()
    event.stopPropagation()
    clearLongPress()
    if (pointerId !== null) {
      longPressFired = true
      menuOpenedInPress = true
    }
    let wasSelected: boolean
    try {
      // A touch press may already have collapsed the range under the finger: judge by what
      // was selected when it started.
      wasSelected =
        (keptSelection !== null && pointerId !== null) ||
        isCellInSelection(runtime, foundCell.row, foundCell.column)
    } catch {
      wasSelected = false
    }
    if (wasSelected && pointerId !== null) putBack()
    options.onCellLongPress(foundCell.row, foundCell.column, wasSelected)
  }

  const onMove = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    tracker.move(event.clientX, event.clientY)
    const press = tracker.press
    if (press && press.travel > TAP_SLOP_PX) {
      clearLongPress()
      longPressBlockedInPress = true
    }
  }
  const onUp = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    if (longPressFired) {
      suppressNextClickUntil = now() + 450
      if (menuOpenedInPress) putBackSoon()
    }
    tracker.up(now())
    clearLongPress()
    restore()
    pointerId = null
    menuOpenedInPress = false
    handleGrabbedInPress = false
    longPressBlockedInPress = false
  }
  const onCancel = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    cancelledSuppressContextMenu =
      menuOpenedInPress || handleGrabbedInPress || longPressBlockedInPress
    if (longPressFired) {
      suppressNextClickUntil = now() + 450
      if (menuOpenedInPress) putBackSoon()
    }
    tracker.cancel()
    clearLongPress()
    restore()
    pointerId = null
    menuOpenedInPress = false
    handleGrabbedInPress = false
    longPressBlockedInPress = false
  }

  const onTouchEnd = (event: TouchEvent) => {
    cancelledSuppressContextMenu = false
    if (!longPressFired) return
    longPressFired = false
    suppressNextClickUntil = now() + 450
    if (event.cancelable) event.preventDefault()
  }

  const onWindowPointerDown = () => {
    suppressNextClickUntil = 0
  }

  const onWindowClick = (event: MouseEvent) => {
    if (!suppressNextClickUntil) return
    const active = now() <= suppressNextClickUntil
    suppressNextClickUntil = 0
    if (!active) return
    event.preventDefault()
    event.stopPropagation()
  }

  element.addEventListener('pointerdown', onDown, true)
  element.addEventListener('contextmenu', onContextMenu, true)
  element.addEventListener('touchend', onTouchEnd, { capture: true, passive: false })
  element.addEventListener('pointermove', onMove, true)
  element.addEventListener('pointerup', onUp, true)
  element.addEventListener('pointercancel', onCancel, true)
  window.addEventListener('pointerdown', onWindowPointerDown, true)
  window.addEventListener('click', onWindowClick, true)
  return {
    acceptsDoubleTap: () => tracker.lastDoubleTap,
    dispose() {
      clearLongPress()
      if (keepTimer) clearTimeout(keepTimer)
      keepTimer = null
      keptSelection = null
      restore()
      suppressNextClickUntil = 0
      element.removeEventListener('pointerdown', onDown, true)
      element.removeEventListener('contextmenu', onContextMenu, true)
      element.removeEventListener('pointermove', onMove, true)
      element.removeEventListener('pointerup', onUp, true)
      element.removeEventListener('pointercancel', onCancel, true)
      element.removeEventListener('touchend', onTouchEnd, { capture: true })
      window.removeEventListener('pointerdown', onWindowPointerDown, true)
      window.removeEventListener('click', onWindowClick, true)
    },
  }
}
