export interface SelectionEdge {
  x: number
  top: number
  bottom: number
}

export interface PageSelectionLayout {
  version: number
  adjustable: boolean
  canEditRange: boolean
  start: SelectionEdge
  end: SelectionEdge
}

export type PageSelectionAction = 'copy' | 'cut' | 'paste' | 'all'

/** Character formats the block menu toggles over the block, as the floating row's B, I and U. */
export type PageSelectionFormat = 'bold' | 'italic' | 'underline'

/** The block menu's second row: the three formats and the format sheet ([Aa]). */
export type PageSelectionFormatItem = PageSelectionFormat | 'format'

export type PageSelectionRequest =
  | { action: 'begin'; x: number; y: number }
  | { action: 'move'; edge: 'start' | 'end'; x: number; y: number }
  | { action: 'layout' | 'clear' | 'all' }
  | { action: 'text' | 'cut'; version: number }
  /** A format was applied over the range of this version: keep it, painted anew. */
  | { action: 'formatted'; version: number }
  | { action: 'paste'; version: number; text: string }

export function pageSelectionActions(editable: boolean): readonly PageSelectionAction[] {
  return editable ? ['copy', 'cut', 'paste', 'all'] : ['copy', 'all']
}

/** Actions for a collapsed caret (no range selected): paste only in edit mode, none in view mode. */
export function caretSelectionActions(editable: boolean): readonly PageSelectionAction[] {
  return editable ? ['paste'] : []
}

/** The second row, only over a range that can be edited in edit mode. */
export function pageSelectionFormats(editable: boolean): readonly PageSelectionFormatItem[] {
  return editable ? ['bold', 'italic', 'underline', 'format'] : []
}

export function visibleSelectionEdge(edge: SelectionEdge, width: number, height: number): boolean {
  return edge.x >= 0 && edge.x <= width && edge.bottom > 0 && edge.bottom <= height
}

export function selectionAutoScrollSpeed(y: number, height: number): number {
  const zone = Math.min(64, height / 4)
  if (zone <= 0) return 0
  const up = Math.max(0, Math.min(1, (zone - y) / zone))
  const down = Math.max(0, Math.min(1, (y - (height - zone)) / zone))
  return (down - up) * 480
}

export function selectionMenuAnchor(
  layout: PageSelectionLayout,
  width: number,
  height: number,
  menuHeight: number,
  allAnchor: SelectionEdge | null,
) {
  const visible = [layout.start, layout.end].filter((edge) =>
    visibleSelectionEdge(edge, width, height),
  )
  const first = visible[0] ?? allAnchor
  if (!first) return null
  const last = visible.at(-1) ?? first
  const top = Math.min(first.top, last.top)
  const bottom = Math.max(first.bottom, last.bottom)
  const above = top >= menuHeight + 16
  const target = above ? top - menuHeight - 8 : bottom + 28
  return {
    x: (first.x + last.x) / 2,
    top: Math.max(8, Math.min(height - menuHeight - 8, target)),
  }
}

export function caretMenuAnchor(
  caret: SelectionEdge,
  width: number,
  height: number,
  menuHeight: number,
) {
  if (!visibleSelectionEdge(caret, width, height)) return null
  const above = caret.top >= menuHeight + 16
  const target = above ? caret.top - menuHeight - 8 : caret.bottom + 12
  return {
    x: caret.x,
    top: Math.max(8, Math.min(height - menuHeight - 8, target)),
  }
}

const CARET_TAP_RADIUS_X = 24
const CARET_TAP_PAD_Y = 16
const DOUBLE_TAP_MS = 350

export function pointNearCaret(x: number, y: number, caret: SelectionEdge): boolean {
  return (
    Math.abs(x - caret.x) <= CARET_TAP_RADIUS_X &&
    y >= caret.top - CARET_TAP_PAD_Y &&
    y <= caret.bottom + CARET_TAP_PAD_Y
  )
}

/** Reads the visible page-editor caret in iframe viewport pixels; null when hidden or composing. */
export function readStudioCaretEdge(doc: Document): SelectionEdge | null {
  if (doc.documentElement.getAttribute('data-ieum-readonly') === 'true') return null
  const comp = doc.querySelector<HTMLElement>('.caret-composition')
  if (comp && comp.style.display !== 'none' && comp.style.display !== '') return null
  const caret = doc.querySelector<HTMLElement>('.caret')
  if (!caret || caret.style.display === 'none') return null
  const computed = doc.defaultView?.getComputedStyle?.(caret)
  if (computed && (computed.display === 'none' || computed.visibility === 'hidden')) return null
  const rect = caret.getBoundingClientRect()
  if (!Number.isFinite(rect.top) || !Number.isFinite(rect.bottom) || rect.height <= 0) return null
  return { x: rect.left + rect.width / 2, top: rect.top, bottom: rect.bottom }
}

/** True when `(x, y)` lies on a rendered page canvas (or when no page canvases exist in tests). */
export function pointOnStudioPage(surface: HTMLElement, x: number, y: number): boolean {
  const canvases = [...surface.querySelectorAll('.document-page-canvas')]
  if (canvases.length === 0) return true
  return canvases.some((canvas) => {
    const { left, right, top, bottom } = canvas.getBoundingClientRect()
    return x >= left && x <= right && y >= top && y <= bottom
  })
}

/**
 * Fired on the page surface for a menu request that the app already kept from the page editor
 * at the frame's window (HwpMobileEditor), so the text selection still learns of it.
 */
export const PAGE_MENU_EVENT = 'ieum-page-menu'

/**
 * Fired at the frame's window by the studio plugin for every edit of the document, whoever made
 * it (onDocumentEdit in apps/hwp/studio-plugin/agent-plugin.mjs, mobile host only).
 */
export const PAGE_DOCUMENT_EDITED_EVENT = 'ieum:mobile-document-edited'

const LONG_PRESS_MS = 460
const MOVE_LIMIT_PX = 10
const COMPATIBILITY_CLICK_MS = 550
/**
 * How long after the system cancelled a still press its menu request still means that press.
 * Android WebView cancels the pointer right before it asks for a menu on its own long press,
 * which may come before LONG_PRESS_MS (the system's hold delay is a user setting, 0.3 s or more).
 */
const MENU_AFTER_CANCEL_MS = 300

/** Presses that select text when held: a finger and a pen, not a mouse. */
const holdsToSelect = (event: PointerEvent) =>
  event.pointerType === 'touch' || event.pointerType === 'pen'

export interface PageSelectionGestureHandlers {
  begin(x: number, y: number): void
  clear(): boolean
  motion(): void
  /** Visible caret in edit mode (when no range is selected), to detect a tap on the caret. */
  caretEdge?(): SelectionEdge | null
  /** Fired when a short touch/pen tap lands on the already-visible caret. */
  tapCaret?(caret: SelectionEdge): void
  /** True while the app itself dispatches a click to place the caret on an empty spot. */
  isPlacingCaret?(): boolean
}

export function attachPageSelectionGestures(
  surface: HTMLElement,
  handlers: PageSelectionGestureHandlers,
): () => void {
  let press: {
    id: number
    x: number
    y: number
    moved: boolean
    fired: boolean
    onCaret: boolean
    caret: SelectionEdge | null
  } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let recentlyHeldUntil = 0
  let lastTapAt = 0
  /** A still press the system cancelled, for the menu request that follows the cancel. */
  let cancelled: { x: number; y: number; until: number } | null = null
  const cancelTimer = () => clearTimeout(timer)
  const suppressCompatibilityClick = (event: PointerEvent) => {
    recentlyHeldUntil = Date.now() + COMPATIBILITY_CLICK_MS
    event.preventDefault()
  }

  const down = (event: PointerEvent) => {
    recentlyHeldUntil = 0
    cancelled = null
    if (!holdsToSelect(event)) return
    cancelTimer()
    // A new first pointer: the lift of the press held so far went where it was not seen.
    if (press && event.isPrimary === true) press = null
    if (press) {
      press.moved = true
      handlers.motion()
      return
    }
    const caret = handlers.caretEdge?.() ?? null
    const onCaret =
      caret !== null &&
      Date.now() - lastTapAt >= DOUBLE_TAP_MS &&
      pointNearCaret(event.clientX, event.clientY, caret)
    const start = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false,
      fired: false,
      onCaret,
      caret,
    }
    press = start
    timer = setTimeout(() => {
      start.fired = true
      handlers.begin(start.x, start.y)
    }, LONG_PRESS_MS)
  }
  const move = (event: PointerEvent) => {
    if (!press || press.id !== event.pointerId || press.moved) return
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) <= MOVE_LIMIT_PX) return
    press.moved = true
    cancelTimer()
    handlers.motion()
  }
  const finish = (event: PointerEvent) => {
    if (!press || press.id !== event.pointerId) return
    const press0 = press
    const { moved, fired } = press
    press = null
    cancelTimer()
    if (fired) {
      suppressCompatibilityClick(event)
    } else if (event.type === 'pointercancel') {
      if (!moved) cancelled = { x: press0.x, y: press0.y, until: Date.now() + MENU_AFTER_CANCEL_MS }
      handlers.motion()
    } else if (!moved) {
      lastTapAt = Date.now()
      if (handlers.clear()) {
        const { clientX, clientY } = event
        const onPage = [...surface.querySelectorAll('.document-page-canvas')].some((canvas) => {
          const { left, right, top, bottom } = canvas.getBoundingClientRect()
          return clientX >= left && clientX <= right && clientY >= top && clientY <= bottom
        })
        // Dismissing a selection in the space around the paper should not place a typing caret.
        if (!onPage) suppressCompatibilityClick(event)
      } else if (press0.onCaret && press0.caret) {
        handlers.tapCaret?.(press0.caret)
      }
    }
  }
  const blockHeldClick = (event: MouseEvent) => {
    if (handlers.isPlacingCaret?.()) return
    if (!press?.fired && Date.now() >= recentlyHeldUntil) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  // The system's own long press: its menu never opens, and a still press selects from it.
  const blockContextMenu = (event: Event) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    if (press && !press.moved && !press.fired) {
      cancelTimer()
      press.fired = true
      handlers.begin(press.x, press.y)
      return
    }
    const held = cancelled
    cancelled = null
    if (!held || Date.now() > held.until) return
    recentlyHeldUntil = Date.now() + COMPATIBILITY_CLICK_MS
    handlers.begin(held.x, held.y)
  }
  const startPinch = (event: TouchEvent) => {
    if (event.touches.length < 2) return
    cancelTimer()
    if (press) press.moved = true
    handlers.motion()
  }
  surface.addEventListener('pointerdown', down, true)
  surface.addEventListener('pointermove', move, true)
  surface.addEventListener('pointerup', finish, true)
  surface.addEventListener('pointercancel', finish, true)
  surface.addEventListener('mousedown', blockHeldClick, true)
  surface.addEventListener('click', blockHeldClick, true)
  surface.addEventListener('contextmenu', blockContextMenu, true)
  surface.addEventListener(PAGE_MENU_EVENT, blockContextMenu)
  surface.addEventListener('touchstart', startPinch, { capture: true, passive: true })
  return () => {
    cancelTimer()
    surface.removeEventListener('pointerdown', down, true)
    surface.removeEventListener('pointermove', move, true)
    surface.removeEventListener('pointerup', finish, true)
    surface.removeEventListener('pointercancel', finish, true)
    surface.removeEventListener('mousedown', blockHeldClick, true)
    surface.removeEventListener('click', blockHeldClick, true)
    surface.removeEventListener('contextmenu', blockContextMenu, true)
    surface.removeEventListener(PAGE_MENU_EVENT, blockContextMenu)
    surface.removeEventListener('touchstart', startPinch, true)
  }
}
