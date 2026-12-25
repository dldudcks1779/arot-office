// Turns a document's own scroll, touch, pointer and selection events into reports for the
// floating row (design system 5.8). Only listens: it never prevents or stops an event.
import { FLOATING_TUNING, type FloatingHideEvent } from './floatingVisibility'

export interface FloatingProgress {
  /** Pixels scrolled towards the end of the document, and how far that can go. */
  readonly offset: number
  readonly max: number
}

export interface FloatingSurfaceOptions {
  /** Inner boxes that scroll up and down count as well (HTML that scrolls in its own box). */
  readonly nested?: boolean
  /** How far along a scroller is; default is top to bottom (vertical writing differs). */
  readonly progress?: (scroller: Element) => FloatingProgress
  /** 'reported': the editor calls `selecting` itself. Default: the document's selection. */
  readonly selection?: 'native' | 'reported'
  /** false: the place has its own action. Links, controls and `data-own-tap` already do. */
  readonly isBlank?: (target: Element) => boolean
  /** Two blank taps; a single tap never waits for it. */
  readonly onDoubleTap?: () => void
}

export interface FloatingSurfaceBinding {
  /** Reads the sizes again, as a programmatic change. */
  readonly refresh: () => void
  readonly programScroll: () => void
  readonly dispose: () => void
}

const OWN_ACTION = [
  'a[href]',
  'area[href]',
  'button',
  'input',
  'select',
  'textarea',
  'label',
  'summary',
  'audio',
  'video',
  'iframe',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="slider"]',
  '[role="menuitem"]',
  '[data-own-tap]',
].join(',')

function topToBottom(scroller: Element): FloatingProgress {
  return {
    offset: scroller.scrollTop,
    max: Math.max(0, scroller.scrollHeight - scroller.clientHeight),
  }
}

/** The frame that shows the document of `el`; null in the top window or another origin's frame. */
function frameOf(el: Element): Element | null {
  try {
    return el.ownerDocument.defaultView?.frameElement ?? null
  } catch {
    return null
  }
}

/**
 * What the floating row keeps free at the end of the document area around `el`, in pixels,
 * looked up through the frames it is in.
 */
function reservedAround(el: Element): number {
  for (let at: Element | null = el; at; at = frameOf(at)) {
    const row = at.closest('.ds-floating-row')
    const track = row?.querySelector('.ds-floating-row-track')
    if (track) return track.getBoundingClientRect().height
  }
  return 0
}

const touchesOf = (event: Event): ArrayLike<Touch> => (event as TouchEvent).touches ?? []

/**
 * `target` is the scrolling element, or the document of an own-origin frame. Returns what the
 * owner needs to mark its own scrolling and to let go.
 */
export function attachFloatingSurface(
  target: HTMLElement | Document,
  dispatch: (event: FloatingHideEvent) => void,
  options: FloatingSurfaceOptions = {},
): FloatingSurfaceBinding {
  const T = FLOATING_TUNING
  const isDocument = target.nodeType === Node.DOCUMENT_NODE
  const doc = isDocument ? (target as Document) : (target as HTMLElement).ownerDocument
  const root = (): Element =>
    isDocument ? (doc.scrollingElement ?? doc.documentElement) : (target as HTMLElement)
  const read = options.progress ?? topToBottom
  const offsets = new WeakMap<Element, number>()

  const place = (scroller: Element) => {
    const { offset, max } = read(scroller)
    // rubber-band scrolling leaves the range and comes back; that is no movement
    const at = Math.min(Math.max(offset, 0), max)
    return { at, fromStart: at, fromEnd: max - at }
  }
  // The room at the end is not text to scroll to: a document that reaches its end inside it
  // is short. An editor with its own measure leaves the room out itself.
  const endRoom = (scroller: Element): number =>
    options.progress || scroller !== root() ? 0 : reservedAround(scroller)
  // the scroller that moved last: an inner box speaks for a document that does not scroll
  let active: Element | null = null
  const report = () => {
    if (active && (!active.isConnected || place(active).fromStart + place(active).fromEnd <= 1))
      active = null
    const scroller = active ?? root()
    const { fromStart, fromEnd } = place(scroller)
    dispatch({ type: 'metrics', fromStart, fromEnd, endRoom: endRoom(scroller) })
  }
  /** Where the inner boxes under a finger or wheel are before they move. */
  const noteBoxes = (event: Event) => {
    if (!options.nested) return
    let el = event.target as Element | null
    if (el?.nodeType !== Node.ELEMENT_NODE) el = null
    for (; el && el !== root(); el = el.parentElement)
      if (!offsets.has(el) && el.scrollHeight > el.clientHeight + 1) offsets.set(el, place(el).at)
  }
  const measure = () => {
    offsets.set(root(), place(root()).at)
    report()
  }

  // ── whose scrolling it is ──
  let lift: Event | null = null
  let finger: { x: number; y: number; moved: boolean; multi: boolean } | null = null
  let readerUntil = 0
  let programUntil = 0

  const programScroll = () => {
    readerUntil = 0
    programUntil = Date.now() + T.programMs
  }
  const onTouchStart = (event: Event) => {
    noteBoxes(event)
    const touches = touchesOf(event)
    const first = touches[0]
    readerUntil = 0
    if (!first) return
    finger = { x: first.clientX, y: first.clientY, moved: false, multi: touches.length > 1 }
  }
  const onTouchMove = (event: Event) => {
    const point = touchesOf(event)[0]
    if (!finger || !point) return
    if (Math.hypot(point.clientX - finger.x, point.clientY - finger.y) >= T.tapSlopPx / 2)
      finger.moved = true
  }
  const onTouchEnd = (event: Event) => {
    lift = event
    if (touchesOf(event).length > 0) return
    if (finger?.moved && !finger.multi) readerUntil = Date.now() + T.momentumGapMs
    finger = null
  }
  const onWheel = (event: Event) => {
    noteBoxes(event)
    readerUntil = Date.now() + T.momentumGapMs
  }
  const byReader = () => {
    const now = Date.now()
    if (now < programUntil) return false
    if (finger) return finger.moved && !finger.multi
    if (now > readerUntil) return false
    readerUntil = now + T.momentumGapMs
    return true
  }
  const onScroll = (event: Event) => {
    const main = root()
    const from = event.target as Node | null
    const scroller = from?.nodeType === Node.ELEMENT_NODE ? (from as Element) : main
    if (scroller !== main && !options.nested) return
    const { at, fromStart, fromEnd } = place(scroller)
    if (scroller !== main && fromStart + fromEnd <= 1) return
    // a box seen for the first time is only a place to start from
    const delta = at - (offsets.get(scroller) ?? at)
    offsets.set(scroller, at)
    active = scroller
    const by = byReader() ? 'user' : 'program'
    dispatch({ type: 'scroll', delta, by, fromStart, fromEnd, endRoom: endRoom(scroller) })
  }

  // ── blank taps ── timed by the events themselves: a busy page handles them late
  let press: { x: number; y: number; time: number } | null = null
  /** The tap under way was judged without its click, which may still come. */
  let judged = false
  let waiting: ReturnType<typeof setTimeout> | undefined
  let lastTap: { x: number; y: number; time: number } | null = null

  const onPointerDown = (event: Event) => {
    const { isPrimary, clientX, clientY } = event as PointerEvent
    clearTimeout(waiting)
    judged = false
    lift = null
    press = isPrimary === false ? null : { x: clientX, y: clientY, time: event.timeStamp }
  }
  const onPointerMove = (event: Event) => {
    const { clientX, clientY } = event as PointerEvent
    if (press && Math.hypot(clientX - press.x, clientY - press.y) > T.tapSlopPx) press = null
  }
  const onPointerCancel = () => {
    press = null
  }
  // WebKit may send no click for plain text when only the document listens for it, so a frame
  // is judged soon after the finger left unless its click comes first.
  const onPointerUp = (event: Event) => {
    if (!isDocument || !press || event.timeStamp - press.time >= T.tapMs) return
    clearTimeout(waiting)
    waiting = setTimeout(() => {
      judged = true
      judge(event, lift?.defaultPrevented === true)
    }, T.clickWaitMs)
  }
  // seen even when the page stops the click on its way
  const onClickStart = () => clearTimeout(waiting)
  const onClick = (event: Event) => {
    if (!judged) judge(event)
  }
  const judge = (event: Event, taken = false) => {
    const tap = press
    press = null
    const now = event.timeStamp
    const at = event.target as Element | null
    const blank =
      tap !== null &&
      now - tap.time < T.tapMs &&
      !taken &&
      !event.defaultPrevented &&
      at?.nodeType === Node.ELEMENT_NODE &&
      !at.closest(OWN_ACTION) &&
      options.isBlank?.(at) !== false
    if (!blank) {
      lastTap = null
      return
    }
    dispatch({ type: 'blankTap' })
    const again =
      lastTap !== null &&
      now - lastTap.time <= T.doubleTapMs &&
      Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) <= T.doubleTapPx
    lastTap = again ? null : { x: tap.x, y: tap.y, time: now }
    if (again) options.onDoubleTap?.()
  }

  // ── selection ──
  const onSelection = () => {
    const selection = doc.getSelection()
    const anchor = selection && !selection.isCollapsed ? selection.anchorNode : null
    dispatch({ type: 'selecting', on: anchor !== null && target.contains(anchor) })
  }

  // ── sizes: a resize, a rotation or the keyboard moves the place without the reader ──
  const onResize = () => {
    programScroll()
    measure()
  }
  // Content that grows (a picture, a page drawn late) and an observer that starts again leave
  // the reader's scrolling alone. The root of a frame is as tall as its content: there the
  // window says when the view itself changed.
  const viewSize = () => `${root().clientWidth} ${root().clientHeight}`
  let lastSize = viewSize()
  const onSizes = () => {
    const now = viewSize()
    if (isDocument || now === lastSize) return report()
    lastSize = now
    onResize()
  }
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onSizes)
  const watch = () => {
    sizes?.disconnect()
    sizes?.observe(root())
    for (const child of root().children) sizes?.observe(child)
  }
  const children =
    sizes && typeof MutationObserver !== 'undefined' ? new MutationObserver(watch) : null

  const listeners: Array<[string, (event: Event) => void, boolean]> = [
    // scroll events do not bubble: capture also sees the inner boxes
    ['scroll', onScroll, true],
    ['touchstart', onTouchStart, true],
    ['touchmove', onTouchMove, true],
    ['touchend', onTouchEnd, true],
    ['touchcancel', onTouchEnd, true],
    ['wheel', onWheel, true],
    ['pointerdown', onPointerDown, true],
    ['pointermove', onPointerMove, true],
    ['pointerup', onPointerUp, true],
    ['pointercancel', onPointerCancel, true],
    ['click', onClickStart, true],
    ['click', onClick, false],
  ]
  for (const [name, listener, capture] of listeners)
    target.addEventListener(name, listener, { passive: true, capture })
  const native = options.selection !== 'reported'
  if (native) doc.addEventListener('selectionchange', onSelection)
  const view = isDocument ? doc.defaultView : null
  view?.addEventListener('resize', onResize)
  watch()
  children?.observe(root(), { childList: true })
  measure()

  return {
    refresh: onResize,
    programScroll,
    dispose() {
      clearTimeout(waiting)
      view?.removeEventListener('resize', onResize)
      for (const [name, listener, capture] of listeners)
        target.removeEventListener(name, listener, { capture })
      if (native) doc.removeEventListener('selectionchange', onSelection)
      sizes?.disconnect()
      children?.disconnect()
    },
  }
}
