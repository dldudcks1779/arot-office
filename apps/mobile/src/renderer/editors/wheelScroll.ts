/**
 * Shared wheel normalization and accumulation helpers for mobile editors and
 * readers (iPad Magic Keyboard trackpad, Bluetooth mice, and desktop preview).
 */

/** Standard CSS pixels per line when a browser emits `DOM_DELTA_LINE` (deltaMode = 1). */
export const WHEEL_LINE_PX = 40
/** Fallback viewport extent (px) when a browser emits `DOM_DELTA_PAGE` (deltaMode = 2). */
export const WHEEL_PAGE_FALLBACK_PX = 600

/** Default accumulated travel (px) required to turn a page or slide. */
export const WHEEL_TURN_THRESHOLD_PX = 48
/** Gap (ms) after which an unfinished small-delta trackpad gesture resets. */
export const WHEEL_IDLE_RESET_MS = 280
/** Minimum time (ms) after a turn before another turn can fire. */
export const WHEEL_TURN_COOLDOWN_MS = 280

export interface WheelDeltaLike {
  readonly deltaX: number
  readonly deltaY: number
  readonly deltaMode?: number
}

export interface WheelViewportSize {
  readonly width?: number
  readonly height?: number
}

/**
 * Converts a `WheelEvent`'s `(deltaX, deltaY)` into CSS pixels regardless of
 * `deltaMode` (`DOM_DELTA_PIXEL`, `DOM_DELTA_LINE`, or `DOM_DELTA_PAGE`).
 */
export function normalizeWheelDelta(
  event: WheelDeltaLike,
  viewport?: WheelViewportSize,
): { readonly dx: number; readonly dy: number } {
  const mode = event.deltaMode ?? 0
  if (mode === 1) {
    return { dx: event.deltaX * WHEEL_LINE_PX, dy: event.deltaY * WHEEL_LINE_PX }
  }
  if (mode === 2) {
    const w = viewport?.width && viewport.width > 0 ? viewport.width : WHEEL_PAGE_FALLBACK_PX
    const h = viewport?.height && viewport.height > 0 ? viewport.height : WHEEL_PAGE_FALLBACK_PX
    return { dx: event.deltaX * w, dy: event.deltaY * h }
  }
  return { dx: event.deltaX, dy: event.deltaY }
}

/**
 * Picks the dominant scroll delta for a page/slide-turning surface.
 * Vertical deltas always advance forward when positive; horizontal deltas invert in RTL.
 */
export function dominantTurnDelta(dx: number, dy: number, rtl = false): number {
  if (Math.abs(dy) >= Math.abs(dx)) return dy
  return rtl ? -dx : dx
}

export interface WheelTurnAccumulatorOptions {
  readonly threshold?: number
  readonly idleResetMs?: number
  readonly cooldownMs?: number
}

export interface WheelTurnAccumulator {
  /** Feeds one normalized pixel delta at timestamp `nowMs`. Returns +1 / -1 on turn, else 0. */
  feed(deltaPx: number, nowMs: number): -1 | 0 | 1
  /** Clears accumulated travel while optionally keeping the post-turn cooldown active. */
  reset(options?: { readonly keepCooldown?: boolean }): void
}

/**
 * Accumulates small high-frequency trackpad wheel deltas (e.g. 2-4 px every 16 ms)
 * into clean discrete page/slide turns while keeping single-notch mouse wheels
 * (`~100 px`) responsive in one event.
 *
 * - Resets accumulated travel after an idle gap or immediate direction reversal.
 * - Uses a sliding post-turn cooldown (`cooldownMs`): any wheel event arriving
 *   during cooldown restarts the quiet timer so long iPadOS trackpad inertia
 *   tails (0.5-1.5 s) turn at most one page until the stream stays quiet.
 */
export function createWheelTurnAccumulator(
  options: WheelTurnAccumulatorOptions = {},
): WheelTurnAccumulator {
  const threshold = options.threshold ?? WHEEL_TURN_THRESHOLD_PX
  const idleResetMs = options.idleResetMs ?? WHEEL_IDLE_RESET_MS
  const cooldownMs = options.cooldownMs ?? WHEEL_TURN_COOLDOWN_MS

  let sum = 0
  let lastEventAt = -Infinity
  let cooling = false

  return {
    feed(deltaPx: number, nowMs: number): -1 | 0 | 1 {
      if (!Number.isFinite(deltaPx) || deltaPx === 0) return 0
      const gap = nowMs - lastEventAt
      lastEventAt = nowMs

      if (cooling) {
        if (gap < cooldownMs) return 0
        cooling = false
        sum = 0
      } else if (gap > idleResetMs) {
        sum = 0
      }

      // Direction reversal drops residual travel in the opposite direction immediately.
      if (sum !== 0 && Math.sign(deltaPx) !== Math.sign(sum)) {
        sum = 0
      }

      sum += deltaPx
      if (Math.abs(sum) < threshold) return 0

      const step: -1 | 1 = sum > 0 ? 1 : -1
      sum = 0
      cooling = true
      return step
    },
    reset(resetOptions) {
      sum = 0
      if (!resetOptions?.keepCooldown) {
        cooling = false
        lastEventAt = -Infinity
      }
    },
  }
}

export interface FractionalScroller {
  /**
   * Applies a (possibly sub-pixel) scroll delta to `target`, preserving fractional
   * remainders so integer-quantized `scrollTop`/`scrollLeft` (as in WebKit) never
   * drops small trackpad deltas to 0.
   */
  scrollBy(target: { scrollLeft: number; scrollTop: number }, dx: number, dy: number): boolean
  reset(): void
}

export function createFractionalScroller(): FractionalScroller {
  let remX = 0
  let remY = 0
  let lastX: number | null = null
  let lastY: number | null = null

  return {
    scrollBy(target, dx, dy) {
      if (!Number.isFinite(dx) && !Number.isFinite(dy)) return false
      const curX = target.scrollLeft
      const curY = target.scrollTop
      // Clear stale remainders if the container was scrolled externally.
      if (lastX !== null && Math.abs(curX - lastX) > 1) remX = 0
      if (lastY !== null && Math.abs(curY - lastY) > 1) remY = 0

      const totalX = (Number.isFinite(dx) ? dx : 0) + remX
      const totalY = (Number.isFinite(dy) ? dy : 0) + remY
      const applyX = Math.trunc(totalX)
      const applyY = Math.trunc(totalY)
      remX = totalX - applyX
      remY = totalY - applyY

      if (applyX !== 0) target.scrollLeft = curX + applyX
      if (applyY !== 0) target.scrollTop = curY + applyY

      const nextX = target.scrollLeft
      const nextY = target.scrollTop
      // Drop remainder against a scroll boundary so reversing direction does not lag.
      if (applyX !== 0 && nextX === curX) remX = 0
      if (applyY !== 0 && nextY === curY) remY = 0
      lastX = nextX
      lastY = nextY
      return nextX !== curX || nextY !== curY
    },
    reset() {
      remX = 0
      remY = 0
      lastX = null
      lastY = null
    },
  }
}

/** Overflow values that make a box a scroll container we may move ourselves. */
const SCROLLING_OVERFLOW: ReadonlySet<string> = new Set(['auto', 'scroll', 'overlay'])

function elementAt(target: EventTarget | null): Element | null {
  const node = target as Node | null
  if (!node) return null
  if (node.nodeType === 1) return node as Element
  if (node.nodeType === 9) return (node as Document).documentElement
  return node.parentElement ?? null
}

/** Whether the document's viewport (rather than a box) may be scrolled by the reader. */
function viewportScrolls(doc: Document, horizontal: boolean): boolean {
  const win = doc.defaultView
  const html = doc.documentElement
  if (!win || !html) return false
  const pick = (style: CSSStyleDeclaration) => (horizontal ? style.overflowX : style.overflowY)
  const htmlOverflow = pick(win.getComputedStyle(html))
  // The app's own root is `overflow: hidden; overflow: clip`: the viewport never moves,
  // so only the screens' own boxes scroll.
  if (htmlOverflow === 'hidden' || htmlOverflow === 'clip') return false
  if (htmlOverflow === 'visible' && doc.body) {
    const bodyOverflow = pick(win.getComputedStyle(doc.body))
    if (bodyOverflow === 'hidden' || bodyOverflow === 'clip') return false
  }
  return true
}

/**
 * Whether `el` is a scroll container that can still move `delta` px along the axis.
 * A box needs real overflow to count, so a horizontally scrolling table inside a
 * vertically scrolling page does not swallow the page's vertical wheel.
 */
function movesAlong(el: Element, horizontal: boolean, delta: number): boolean {
  const doc = el.ownerDocument
  const win = doc?.defaultView
  if (!win || delta === 0) return false
  const max = horizontal ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight
  if (max <= 1) return false
  const at = horizontal ? el.scrollLeft : el.scrollTop
  if (delta > 0 ? at >= max - 1 : at <= 1) return false
  if (el === doc.scrollingElement) return viewportScrolls(doc, horizontal)
  const overflow = horizontal
    ? win.getComputedStyle(el).overflowX
    : win.getComputedStyle(el).overflowY
  return SCROLLING_OVERFLOW.has(overflow)
}

/** Where one wheel gesture should move, and by how much. */
interface WheelPan {
  readonly box: { scrollLeft: number; scrollTop: number }
  readonly dx: number
  readonly dy: number
}

/** Whether this device has a finger or a trackpad (an iPad reports touch points either way). */
function touchCapable(): boolean {
  return typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0
}

/**
 * How one box answers a wheel gesture: the raw deltas when it can move the way the gesture
 * pushes, the other axis when only that one can move (a horizontal strip under a vertical
 * wheel, or the rest of a diagonal pan), exactly as WebKit and Chromium decide it for us,
 * and `null` when this box cannot move at all.
 *
 * On a device with fingers, a two-finger pan can also arrive on the axis the fingers did *not*
 * move along (reported on iPadOS with the Magic Keyboard: swiping left and right scrolled the
 * document up and down, while swiping up and down moved nothing). Such a sideways-dominant
 * gesture is then spent on the vertical box, which is what those devices already do on their
 * own; on a desktop a sideways wheel keeps moving nothing.
 */
function panOn(box: Element, dx: number, dy: number): WheelPan | null {
  const horizontal = Math.abs(dx) > Math.abs(dy)
  const dominant = horizontal ? dx : dy
  if (movesAlong(box, horizontal, dominant)) return { box, dx, dy }
  if (movesAlong(box, !horizontal, horizontal ? dy : dx)) return { box, dx, dy }
  if ((!horizontal || touchCapable()) && movesAlong(box, !horizontal, dominant)) {
    return horizontal ? { box, dx: 0, dy: dominant } : { box, dx: dominant, dy: 0 }
  }
  return null
}

/** The nearest box (or the viewport) that answers this gesture; see `panOn`. */
function panFor(target: EventTarget | null, dx: number, dy: number): WheelPan | null {
  let el = elementAt(target)
  while (el) {
    const pan = panOn(el, dx, dy)
    if (pan) return pan
    el = el.parentElement
  }
  return null
}

/**
 * Scrolls a surface we own (such as rhwp-studio's `#scroll-container`) ourselves instead of
 * leaving the wheel to WebKit, then keeps the delta away from the library's own bubble listener
 * (rhwp-studio truncates to whole pixels and calls `preventDefault()`).
 *
 * This is what makes the iPad Magic Keyboard trackpad work: WKWebView decides on its own which
 * scroll container a two-finger gesture belongs to and, inside the studio's frame, sometimes
 * hands the movement to nothing at all (or to a container that cannot move), so vertical
 * gestures died while only sideways ones moved the page. Scrolling here is decided by us, with
 * fractional deltas kept, so sub-pixel trackpad movement and its inertia stream are preserved.
 * A pan that arrives on an axis this surface cannot move is spent on the other axis on a
 * device with a trackpad, as those devices already do. Ctrl/Meta/Shift+wheel still passes
 * through for zoom and horizontal shortcuts.
 */
export function attachOwnWheelPan(surface: HTMLElement): () => void {
  const scroller = createFractionalScroller()
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return
    const { dx, dy } = normalizeWheelDelta(event, {
      width: surface.clientWidth,
      height: surface.clientHeight,
    })
    if (dx === 0 && dy === 0) return
    // A surface we own is the only thing this pan may move; the studio's frame never scrolls
    // past it, and the gesture is still consumed so its own listener cannot quantize it.
    const pan = panOn(surface, dx, dy) ?? { box: surface, dx, dy }
    event.preventDefault()
    event.stopImmediatePropagation()
    scroller.scrollBy(pan.box, pan.dx, pan.dy)
  }
  surface.addEventListener('wheel', onWheel, { capture: true, passive: false })
  return () => {
    surface.removeEventListener('wheel', onWheel, { capture: true })
  }
}

/**
 * Makes plain trackpad and mouse wheel gestures scroll the nearest box that can move along the
 * gesture, for the whole app (the window, or one frame's document).
 *
 * On iPadOS the same problem shows up one level up: WKWebView's own routing between the page
 * and the app's scroll boxes drops vertical gestures while a sideways one still moves the
 * page, which is why a Magic Keyboard user had to swipe left and right to read down a
 * document. Deciding here, with fractional deltas kept, puts vertical gestures back on every
 * screen and leaves the axis the device picked for sideways pans working the same way.
 *
 * Events a surface already handled (rhwp-studio, Univer's grid, the HTML preview's forwarded
 * pan, page turning in paged readers) arrive as `defaultPrevented` and are left alone, and
 * Ctrl/Meta/Shift+wheel is left to zoom and horizontal shortcuts. The run is not stopped, so
 * other listeners still see the gesture.
 */
export function attachWheelPan(target: Document | HTMLElement): () => void {
  const scroller = createFractionalScroller()
  const doc = target.nodeType === 9 ? (target as Document) : target.ownerDocument
  const onWheel = (event: WheelEvent) => {
    if (event.defaultPrevented) return
    if (event.ctrlKey || event.metaKey || event.shiftKey) return
    const view = doc?.defaultView
    const { dx, dy } = normalizeWheelDelta(event, {
      width: view?.innerWidth,
      height: view?.innerHeight,
    })
    if (dx === 0 && dy === 0) return
    const pan = panFor(event.target, dx, dy)
    if (!pan) return
    event.preventDefault()
    scroller.scrollBy(pan.box, pan.dx, pan.dy)
  }
  // `Document` and `HTMLElement` each type `'wheel'` as a `WheelEvent`; the union of the two
  // falls back to the untyped listener, so each kind is attached on its own.
  if (target.nodeType === 9) {
    const asDocument = target as Document
    asDocument.addEventListener('wheel', onWheel, { passive: false })
    return () => asDocument.removeEventListener('wheel', onWheel)
  }
  const asElement = target as HTMLElement
  asElement.addEventListener('wheel', onWheel, { passive: false })
  return () => asElement.removeEventListener('wheel', onWheel)
}
/**
 * Forwards trackpad and mouse wheel events from an overlay layer (such as the HTML edit
 * parent hit layer on iOS WKWebView) into the underlying scroller with `deltaMode`
 * normalization and fractional sub-pixel accumulation.
 */
export function attachForwardedWheelScroll(
  hitLayer: HTMLElement,
  getScroller: () => { scrollLeft: number; scrollTop: number } | null,
  onScrolled?: () => void,
): () => void {
  const scrollerAcc = createFractionalScroller()
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey) return
    const scroller = getScroller()
    if (!scroller) return
    const { dx, dy } = normalizeWheelDelta(event, {
      width: hitLayer.clientWidth,
      height: hitLayer.clientHeight,
    })
    if (dx === 0 && dy === 0) return
    event.preventDefault()
    scrollerAcc.scrollBy(scroller, dx, dy)
    onScrolled?.()
  }
  hitLayer.addEventListener('wheel', onWheel, { passive: false })
  return () => {
    hitLayer.removeEventListener('wheel', onWheel)
  }
}

/**
 * Normalizes non-pixel (`DOM_DELTA_LINE` / `DOM_DELTA_PAGE`) plain wheel pan events on a
 * canvas container whose library only consumes raw `deltaX`/`deltaY` (such as mind-elixir).
 * Pixel-mode trackpad/mouse pan and Ctrl/Meta zoom pass through untouched.
 */
export function attachLineModeWheelPan(
  container: HTMLElement,
  move: (dx: number, dy: number) => void,
): () => void {
  const onWheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey || event.deltaMode === 0) return
    const { dx, dy } = normalizeWheelDelta(event, {
      width: container.clientWidth,
      height: container.clientHeight,
    })
    if (dx === 0 && dy === 0) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.shiftKey && dx === 0) {
      move(-dy, 0)
    } else {
      move(-dx, -dy)
    }
  }
  container.addEventListener('wheel', onWheel, { capture: true, passive: false })
  return () => {
    container.removeEventListener('wheel', onWheel, { capture: true })
  }
}
