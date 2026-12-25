/**
 * Row-height and column-width handles on frozen panes.
 *
 * Univer's header resize controller converts the pointer to scene space with
 * the MAIN pane's scroll offset even while the pointer is over the frozen
 * header strip, which has its own (fixed) offset. As soon as the sheet is
 * scrolled the two differ, the pointer never lands on a frozen row's edge,
 * and the resize handle stays hidden: a frozen heading row could only be
 * resized after scrolling back to the top (2026-12-11 report).
 *
 * This module leaves the stock controller in place and corrects it where the
 * two offsets differ:
 *  - over the frozen strip, the edge under the pointer is found with the
 *    strip's own offset;
 *  - just past the freeze line, the handle belongs to the last frozen line
 *    (Excel), not to the scrolled-away line hidden behind the pane. The handle
 *    on the freeze line is one shape that the two panes place `gap` apart, so
 *    it is hit-tested and drawn on both sides of the line;
 *  - while dragging a frozen line past the freeze line, the guide line and the
 *    handle are drawn where the scrolling pane shows them.
 *
 * The freeze line itself is in the way too, scrolled or not. Its header-strip
 * segment is a drag target of its own (it moves the freeze) lying exactly on
 * the frozen edge, so aiming at the visible line got the grab cursor and
 * dragged the freeze instead of resizing the row. While a freeze is set, that
 * segment no longer takes the pointer; the freeze line can still be dragged
 * from the grid.
 *
 * Right-to-left sheets keep the stock column behaviour: their horizontal
 * geometry is mirrored elsewhere (`rtl-grid-mirror.ts`).
 */
import type { BooleanNumber } from '@univerjs/core'
import { SHEET_VIEWPORT_KEY } from '@univerjs/engine-render'
import {
  HeaderFreezeRenderController,
  HeaderResizeRenderController,
  SHEET_VIEW_KEY,
} from '@univerjs/sheets-ui'

import { isRtlSkeleton } from './rtl-grid-mirror'

/// Stock sizes of the handle and of the guide line, in screen pixels.
const HANDLE_REACH = 12
const GUIDE_THICKNESS = 4
/// Stock stacking level of the handle (and of the column header menu button).
const HANDLE_Z_INDEX = 100
/// Below this the two panes count as aligned and the stock math is right.
const ALIGNED_TOLERANCE = 0.5

/** A row or column along its axis, in scene coordinates. */
export interface HeaderLineSpan {
  index: number
  start: number
  end: number
}

/** The frozen pane along one axis, in scene coordinates of that pane. */
export interface FrozenPaneAxis {
  /** First and last frozen line. */
  first: number
  last: number
  /** Where the frozen pane ends (the freeze line). */
  paneEnd: number
  /** Scroll offset of the frozen pane. */
  frozenScroll: number
  /** Scrolling pane's offset minus the frozen pane's. */
  gap: number
  /** Handle size along the axis. */
  reach: number
}

export type FrozenHeaderHover =
  /** The stock controller got it right; change nothing. */
  | { kind: 'stock' }
  | { kind: 'hide' }
  /**
   * Show the handle for `index`, its leading edge at `position` (frozen-pane
   * coordinates). `onFreezeLine`: it sits on the freeze line and reaches into
   * the scrolling pane.
   */
  | { kind: 'handle'; index: number; position: number; onFreezeLine: boolean }

/**
 * The line whose trailing edge the pointer is on, the way the stock controller
 * decides it: the leading half-handle of a line belongs to the line before.
 */
export function lineEdgeUnderPointer(
  pointer: number,
  line: HeaderLineSpan,
  reach: number,
): { index: number; edge: number } | null {
  const half = reach / 2
  if (pointer >= line.start && pointer <= line.start + half) {
    return { index: line.index - 1, edge: line.start }
  }
  if (pointer >= line.end - half && pointer <= line.end) {
    return { index: line.index, edge: line.end }
  }
  return null
}

/**
 * What the handle should do for a pointer on the header strip of a sheet with
 * a frozen pane. `pointer` is the canvas offset divided by the zoom; `lineAt`
 * returns the line at a scene coordinate.
 */
export function frozenHeaderHover(
  pane: FrozenPaneAxis,
  pointer: number,
  lineAt: (sceneCoordinate: number) => HeaderLineSpan,
): FrozenHeaderHover {
  if (Math.abs(pane.gap) < ALIGNED_TOLERANCE) return { kind: 'stock' }
  const half = pane.reach / 2
  const freezeLine = pane.paneEnd - pane.frozenScroll
  if (pointer > freezeLine) {
    if (pointer - freezeLine > half) return { kind: 'stock' }
    return { kind: 'handle', index: pane.last, position: pane.paneEnd - half, onFreezeLine: true }
  }
  const scenePointer = pointer + pane.frozenScroll
  const target = lineEdgeUnderPointer(scenePointer, lineAt(scenePointer), pane.reach)
  if (target === null || target.index < pane.first) return { kind: 'hide' }
  return {
    kind: 'handle',
    index: target.index,
    position: target.edge - half,
    onFreezeLine: target.index === pane.last,
  }
}

/**
 * Where to draw something centred on `centre` (frozen-pane coordinates) while
 * dragging: past the freeze line only the scrolling pane shows it, and that
 * pane is offset by `gap`.
 */
export function dragCentreInPane(
  centre: number,
  pane: Pick<FrozenPaneAxis, 'paneEnd' | 'gap'>,
): number {
  return centre > pane.paneEnd ? centre + pane.gap : centre
}

interface PointLike {
  x: number
  y: number
}

interface DrawContextLike {
  save(): void
  restore(): void
  beginPath(): void
  rect(x: number, y: number, width: number, height: number): void
  clip(): void
  translate(x: number, y: number): void
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void
}

interface ShapeLike {
  top: number
  left: number
  zIndex: number
  visible: boolean
  transform: { getMatrix(): number[] }
  isHit(coord: PointLike): boolean
  render(ctx: DrawContextLike, bounds?: unknown): unknown
  _draw(ctx: DrawContextLike, bounds?: unknown): void
  makeDirty?(state?: boolean): unknown
  transformByState(state: Record<string, unknown>): unknown
  setShapeProps?(props: { size: number }): unknown
  show(): void
  hide(): void
  onPointerDown$?: ObservableLike
  onPointerMove$?: ObservableLike
}

interface SubscriptionLike {
  unsubscribe(): void
}

interface ObservableLike {
  subscribeEvent(handler: (evt: PointerLike) => void): SubscriptionLike
}

interface PointerLike {
  offsetX: number
  offsetY: number
}

interface ViewportLike {
  isActive?: boolean
  viewportScrollX?: number
  viewportScrollY?: number
}

interface SkeletonLike {
  worksheet: {
    getConfig?(): {
      rightToLeft?: BooleanNumber
      rowHeader?: { width?: number }
      columnHeader?: { height?: number }
    }
    getFreeze?(): { startRow?: number; startColumn?: number; ySplit?: number; xSplit?: number }
  }
  columnTotalWidth: number
  columnWidthAccumulation: number[]
  rowHeaderWidth: number
  columnHeaderHeight: number
  rowHeaderWidthAndMarginLeft: number
  columnHeaderHeightAndMarginTop: number
  getNoMergeCellWithCoordByIndex(
    row: number,
    column: number,
  ): { startX: number; endX: number; startY: number; endY: number }
  getRowIndexByOffsetY(offset: number, scale: number, scroll: { x: number; y: number }): number
  getColumnIndexByOffsetX(offset: number, scale: number, scroll: { x: number; y: number }): number
  getOffsetByRow(row: number): number
  getOffsetByColumn(column: number): number
}

interface SceneLike {
  getAncestorScale(): { scaleX: number; scaleY: number }
  getViewport(key: string): ViewportLike | undefined
  onPointerUp$: ObservableLike
}

interface ControllerLike {
  _context?: { scene?: SceneLike; components?: Map<string, { onPointerMove$?: ObservableLike }> }
  _sheetSkeletonManagerService?: { getCurrentParam?(): { skeleton?: SkeletonLike } | null }
  _rowResizeRect?: ShapeLike | null
  _columnResizeRect?: ShapeLike | null
  _resizeHelperShape?: ShapeLike | null
  _currentRow: number
  _currentColumn: number
  _headerPointerSubs?: { add(sub: SubscriptionLike): void } | null
  disposeWithMe?(sub: SubscriptionLike): unknown
  interceptor?: {
    getInterceptPoints(): { HEADER_RESIZE_PERMISSION_CHECK: unknown }
    fetchThroughInterceptors(
      point: unknown,
    ): (value: null, context: { row?: number; col?: number }) => unknown
  }
}

interface FrozenPane extends FrozenPaneAxis {
  skeleton: SkeletonLike
  scene: SceneLike
  /// Zoom along this axis.
  scale: number
  /// Guide line thickness along the axis.
  guide: number
}

function frozenPaneOf(controller: ControllerLike, row: boolean): FrozenPane | null {
  const skeleton = controller._sheetSkeletonManagerService?.getCurrentParam?.()?.skeleton
  const scene = controller._context?.scene
  if (!skeleton || !scene) return null
  if (!row && isRtlSkeleton(skeleton)) return null
  const freeze = skeleton.worksheet.getFreeze?.()
  const split = (row ? freeze?.ySplit : freeze?.xSplit) ?? 0
  const anchor = (row ? freeze?.startRow : freeze?.startColumn) ?? -1
  if (split <= 0 || anchor <= 0) return null
  const frozen = scene.getViewport(
    row ? SHEET_VIEWPORT_KEY.VIEW_ROW_TOP : SHEET_VIEWPORT_KEY.VIEW_COLUMN_LEFT,
  )
  const scrolling = scene.getViewport(
    row ? SHEET_VIEWPORT_KEY.VIEW_ROW_BOTTOM : SHEET_VIEWPORT_KEY.VIEW_COLUMN_RIGHT,
  )
  if (!frozen?.isActive || !scrolling) return null
  const frozenScroll = (row ? frozen.viewportScrollY : frozen.viewportScrollX) ?? 0
  const scroll = (row ? scrolling.viewportScrollY : scrolling.viewportScrollX) ?? 0
  const { scaleX, scaleY } = scene.getAncestorScale()
  const zoom = Math.max(scaleX, scaleY) || 1
  const anchorCell = skeleton.getNoMergeCellWithCoordByIndex(row ? anchor : 0, row ? 0 : anchor)
  return {
    skeleton,
    scene,
    first: anchor - split,
    last: anchor - 1,
    paneEnd: row ? anchorCell.startY : anchorCell.startX,
    frozenScroll,
    gap: scroll - frozenScroll,
    reach: HANDLE_REACH / zoom,
    scale: (row ? scaleY : scaleX) || 1,
    guide: GUIDE_THICKNESS / zoom,
  }
}

function lineAt(skeleton: SkeletonLike, row: boolean, sceneCoordinate: number): HeaderLineSpan {
  const still = { x: 0, y: 0 }
  if (row) {
    const index = skeleton.getRowIndexByOffsetY(sceneCoordinate, 1, still)
    const cell = skeleton.getNoMergeCellWithCoordByIndex(index, 0)
    return { index, start: cell.startY, end: cell.endY }
  }
  const index = skeleton.getColumnIndexByOffsetX(sceneCoordinate, 1, still)
  const cell = skeleton.getNoMergeCellWithCoordByIndex(0, index)
  return { index, start: cell.startX, end: cell.endX }
}

function resizeAllowed(controller: ControllerLike, row: boolean, index: number): boolean {
  const interceptor = controller.interceptor
  if (!interceptor) return false
  const point = interceptor.getInterceptPoints().HEADER_RESIZE_PERMISSION_CHECK
  return Boolean(
    interceptor.fetchThroughInterceptors(point)(null, row ? { row: index } : { col: index }),
  )
}

/// Same size and cross-axis placement as the stock controller.
function showHandle(handle: ShapeLike, skeleton: SkeletonLike, row: boolean, position: number) {
  const config = skeleton.worksheet.getConfig?.()
  if (row) {
    const configured = config?.rowHeader?.width
    const base =
      typeof configured === 'number' && configured > 0
        ? Math.min(configured, skeleton.rowHeaderWidth)
        : skeleton.rowHeaderWidth
    const gutter = Math.max(0, skeleton.rowHeaderWidthAndMarginLeft - base)
    const size = Math.min(44, base / 3)
    handle.transformByState({ left: gutter + base / 2 - size / 2, top: position })
    handle.setShapeProps?.({ size })
  } else {
    const configured = config?.columnHeader?.height
    const base =
      typeof configured === 'number' && configured > 0
        ? Math.min(configured, skeleton.columnHeaderHeight)
        : skeleton.columnHeaderHeight
    const gutter = Math.max(0, skeleton.columnHeaderHeightAndMarginTop - base)
    const size = base * 0.7
    handle.transformByState({ left: position, top: gutter + base / 2 - size / 2 })
    handle.setShapeProps?.({ size })
  }
  handle.show()
}

/**
 * Runs after the stock hover handler and overrides it on and next to the
 * frozen strip. It also runs for moves over the handle itself: a handle the
 * stock controller put next to the freeze line (for a row scrolled partly
 * behind the pane) covers the header, which then stops reporting the pointer.
 */
function hoverFrozenHeader(controller: ControllerLike, row: boolean, evt: PointerLike): void {
  const handle = row ? controller._rowResizeRect : controller._columnResizeRect
  if (!handle) return
  const pane = frozenPaneOf(controller, row)
  if (!pane) return
  const pointer = (row ? evt.offsetY : evt.offsetX) / pane.scale
  const hover = frozenHeaderHover(pane, pointer, (coordinate) =>
    lineAt(pane.skeleton, row, coordinate),
  )
  leaveFreezeLine(handle)
  if (hover.kind === 'stock') return
  if (hover.kind === 'hide' || !resizeAllowed(controller, row, hover.index)) {
    handle.hide()
    return
  }
  if (row) controller._currentRow = hover.index
  else controller._currentColumn = hover.index
  if (hover.onFreezeLine) {
    freezeLineReach.set(handle, { axis: row ? 'y' : 'x', paneEnd: pane.paneEnd, gap: pane.gap })
    // A column scrolled mostly behind the pane can leave its header menu
    // button (same stacking level) on this spot; the edge wins there.
    handle.zIndex = HANDLE_Z_INDEX + 1
  }
  showHandle(handle, pane.skeleton, row, hover.position)
}

/// Handles currently on a freeze line whose two panes are `gap` apart.
const freezeLineReach = new WeakMap<ShapeLike, { axis: 'x' | 'y'; paneEnd: number; gap: number }>()

function leaveFreezeLine(handle: ShapeLike): void {
  if (!freezeLineReach.delete(handle)) return
  handle.zIndex = HANDLE_Z_INDEX
}

/// Far enough to cover any sheet; the panes clip the rest.
const CLIP_REACH = 1e7

/**
 * Makes a handle on the freeze line one target across both panes. The frozen
 * pane shows scene coordinate `paneEnd` at the line and the scrolling pane
 * shows `paneEnd + gap` there, so a single placement is hit and drawn on one
 * side only: crossing the line dropped the handle for a pointer event and
 * left half of it undrawn. The shape answers hits and draws at both
 * placements, each cut at the line so nothing shows twice.
 */
function reachAcrossFreezeLine(handle: ShapeLike): void {
  const stockIsHit = handle.isHit
  const stockRender = handle.render
  handle.isHit = function (this: ShapeLike, coord: PointLike) {
    if (stockIsHit.call(this, coord)) return true
    const reach = freezeLineReach.get(this)
    if (!reach) return false
    coord[reach.axis] -= reach.gap
    try {
      return stockIsHit.call(this, coord)
    } finally {
      coord[reach.axis] += reach.gap
    }
  }
  handle.render = function (this: ShapeLike, ctx: DrawContextLike, bounds?: unknown) {
    const reach = freezeLineReach.get(this)
    if (!reach || !this.visible) return stockRender.call(this, ctx, bounds)
    const row = reach.axis === 'y'
    const matrix = this.transform.getMatrix()
    const drawPart = (shift: number, from: number, length: number): void => {
      ctx.save()
      ctx.beginPath()
      if (row) ctx.rect(-CLIP_REACH, from, 2 * CLIP_REACH, length)
      else ctx.rect(from, -CLIP_REACH, length, 2 * CLIP_REACH)
      ctx.clip()
      ctx.translate(row ? 0 : shift, row ? shift : 0)
      ctx.transform(
        matrix[0] ?? 1,
        matrix[1] ?? 0,
        matrix[2] ?? 0,
        matrix[3] ?? 1,
        matrix[4] ?? 0,
        matrix[5] ?? 0,
      )
      this._draw(ctx, bounds)
      ctx.restore()
    }
    drawPart(0, reach.paneEnd - CLIP_REACH, CLIP_REACH)
    drawPart(reach.gap, reach.paneEnd + reach.gap, CLIP_REACH)
    this.makeDirty?.(false)
    return this
  }
}

function mapWrites(shape: ShapeLike, key: 'top' | 'left', map: (value: number) => number): void {
  const stock = shape.transformByState
  shape.transformByState = function (this: ShapeLike, state: Record<string, unknown>) {
    const value = state?.[key]
    return stock.call(this, typeof value === 'number' ? { ...state, [key]: map(value) } : state)
  }
}

function releaseWrites(shape: ShapeLike): void {
  // Drops the per-drag override; the prototype method shows through again.
  delete (shape as Partial<ShapeLike>).transformByState
}

/**
 * Runs after the stock pointer-down handler. The stock drag moves the guide
 * line and the handle in the frozen pane's coordinates; past the freeze line
 * those land `gap` away from the pointer, usually off-screen.
 */
function followFrozenDrag(controller: ControllerLike, row: boolean): void {
  const handle = row ? controller._rowResizeRect : controller._columnResizeRect
  if (!handle) return
  releaseWrites(handle)
  // The drag moves the handle with the pointer; one copy follows it.
  leaveFreezeLine(handle)
  const guide = controller._resizeHelperShape
  const pane = frozenPaneOf(controller, row)
  if (!guide || !pane || Math.abs(pane.gap) < ALIGNED_TOLERANCE) return
  const current = row ? controller._currentRow : controller._currentColumn
  if (current < pane.first || current > pane.last) return
  const key = row ? 'top' : 'left'
  const halfGuide = pane.guide / 2
  const halfHandle = pane.reach / 2
  mapWrites(guide, key, (value) => dragCentreInPane(value + halfGuide, pane) - halfGuide)
  mapWrites(handle, key, (value) => dragCentreInPane(value + halfHandle, pane) - halfHandle)
  const released = pane.scene.onPointerUp$.subscribeEvent(() => {
    released.unsubscribe()
    releaseWrites(handle)
  })
}

interface FreezeConfigLike {
  startRow?: number
  startColumn?: number
}

interface FreezeControllerLike {
  _sheetSkeletonManagerService?: { getCurrentParam?(): { skeleton?: SkeletonLike } | null }
  _rowFreezeHeaderRect?: { evented: boolean } | null
  _columnFreezeHeaderRect?: { evented: boolean } | null
  _getFreeze?(): FreezeConfigLike | null | undefined
}

/**
 * Lets the pointer through the header-strip segment of an active freeze line,
 * so the strip underneath reports it and the resize handle can show. With no
 * freeze set the segment is the corner bar a freeze is dragged out from, and
 * it stays as it is.
 */
function yieldFreezeBarToResize(
  controller: FreezeControllerLike,
  row: boolean,
  config: FreezeConfigLike | null | undefined,
): void {
  const anchor = (row ? config?.startRow : config?.startColumn) ?? -1
  if (anchor <= 0) return
  if (!row) {
    const skeleton = controller._sheetSkeletonManagerService?.getCurrentParam?.()?.skeleton
    if (isRtlSkeleton(skeleton)) return
  }
  const bar = row ? controller._rowFreezeHeaderRect : controller._columnFreezeHeaderRect
  if (bar) bar.evented = false
}

let installed = false

export function installFrozenHeaderResize(): void {
  if (installed) return
  installed = true
  const proto = HeaderResizeRenderController.prototype as any
  const stockHover = proto._initialHover
  const stockDrag = proto._initialHoverResize
  if (typeof stockHover !== 'function' || typeof stockDrag !== 'function') return

  proto._initialHover = function (this: ControllerLike, initialType = 0) {
    stockHover.call(this, initialType)
    const row = initialType === 0
    const header = this._context?.components?.get(row ? SHEET_VIEW_KEY.ROW : SHEET_VIEW_KEY.COLUMN)
    const sub = header?.onPointerMove$?.subscribeEvent((evt) => hoverFrozenHeader(this, row, evt))
    if (sub) this._headerPointerSubs?.add(sub)
  }

  proto._initialHoverResize = function (this: ControllerLike, initialType = 0) {
    stockDrag.call(this, initialType)
    const row = initialType === 0
    const handle = row ? this._rowResizeRect : this._columnResizeRect
    if (handle) reachAcrossFreezeLine(handle)
    const pressed = handle?.onPointerDown$?.subscribeEvent(() => followFrozenDrag(this, row))
    if (pressed) this.disposeWithMe?.(pressed)
    const moved = handle?.onPointerMove$?.subscribeEvent((evt) => hoverFrozenHeader(this, row, evt))
    if (moved) this.disposeWithMe?.(moved)
  }

  const freezeProto = HeaderFreezeRenderController.prototype as any
  const stockCreateFreeze = freezeProto._createFreeze
  if (typeof stockCreateFreeze !== 'function') return
  freezeProto._createFreeze = function (
    this: FreezeControllerLike,
    direction = 0,
    config?: FreezeConfigLike,
  ) {
    const result = stockCreateFreeze.call(this, direction, config)
    yieldFreezeBarToResize(this, direction === 0, config ?? this._getFreeze?.())
    return result
  }
}
