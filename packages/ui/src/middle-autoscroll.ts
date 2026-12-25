/**
 * Middle-button autoscroll, the same in every document editor (Windows style):
 *
 *  - a middle click (press and release without moving) leaves a marker where it
 *    was pressed; the view then scrolls toward the pointer, faster the farther
 *    the pointer is from the marker, until any button, key or wheel ends it;
 *  - holding the button and moving scrolls only while it is held (`drag:
 *    'autoscroll'`), or grabs the page and moves it with the pointer (`drag:
 *    'pan'`, the PDF editor's long-standing middle drag).
 *
 * The press is taken in the capture phase at the window, before any editor
 * handler: an editor that reads every button as a click (the HWP editor moved
 * its caret) never sees it, and Chromium's own autoscroll (Windows only, and
 * only on elements it can scroll) never starts. Same-origin frames (the HWP
 * editor, the HTML preview, EPUB chapters) get the same handling.
 *
 * Kept out: links (a middle click opens them elsewhere), form fields, and on
 * Linux editable text, where the middle button pastes the selection.
 */

/** pointer travel (px) after which a held press is a drag */
export const AUTOSCROLL_SLOP = 4
/** distance (px) from the marker inside which the view stays still */
export const AUTOSCROLL_DEAD_ZONE = 12

const MIDDLE_BUTTON = 1
const MARKER_SIZE = 28
const KEEP_PRESS = 'input, textarea, select, a[href], area[href], [data-no-autoscroll]'
/**
 * Documents already handled: one install per document, frames included. Not per
 * window: a frame's first blank page and the same-origin page that replaces it
 * share one Window, but the listeners went with the blank document.
 */
const installed = new WeakSet<Document>()

export interface AutoscrollScroller {
  /** axes the view can move along */
  x: boolean
  y: boolean
  /** moves the view by (dx, dy) px; fractions are kept until they add up */
  scrollBy(dx: number, dy: number): void
}

export interface MiddleAutoscrollOptions {
  /** what moving with the button held does (default 'autoscroll') */
  drag?: 'autoscroll' | 'pan'
  /** a view with no scrolling element (a canvas grid); null: look for one */
  scrollerAt?: (target: Element) => AutoscrollScroller | null
}

/** Scroll speed (px per second, signed) for a pointer `offset` px from the marker */
export function autoscrollSpeed(offset: number): number {
  const beyond = Math.abs(offset) - AUTOSCROLL_DEAD_ZONE
  if (beyond <= 0) return 0
  return Math.sign(offset) * (beyond * 3 + (beyond * beyond) / 50)
}

export function isLinuxPlatform(nav: { userAgent: string } | undefined): boolean {
  const ua = nav?.userAgent ?? ''
  return /Linux/.test(ua) && !/Android/.test(ua)
}

/** Whether a middle press on `target` stays the page's own (links, fields, Linux paste) */
export function keepsMiddlePress(target: Element, linux: boolean): boolean {
  if (target.closest(KEEP_PRESS)) return true
  return linux && (target as HTMLElement).isContentEditable === true
}

/** The cursor for a pointer at (dx, dy) from the marker, given the axes that move */
export function autoscrollCursor(dx: number, dy: number, axes: { x: boolean; y: boolean }): string {
  const ns = axes.y && Math.abs(dy) > AUTOSCROLL_DEAD_ZONE ? (dy < 0 ? 'n' : 's') : ''
  const ew = axes.x && Math.abs(dx) > AUTOSCROLL_DEAD_ZONE ? (dx < 0 ? 'w' : 'e') : ''
  if (ns || ew) return `${ns}${ew}-resize`
  if (axes.x && axes.y) return 'all-scroll'
  return axes.y ? 'ns-resize' : 'ew-resize'
}

const SCROLLS = /^(auto|scroll|overlay)$/

/** Which axes `el` scrolls along by itself (the page root scrolls unless hidden) */
export function scrollableAxes(el: Element, win: Window): { x: boolean; y: boolean } {
  const doc = el.ownerDocument
  const root = el === doc.scrollingElement
  const style = win.getComputedStyle(el)
  const lets = (overflow: string) =>
    root ? overflow !== 'hidden' && overflow !== 'clip' : SCROLLS.test(overflow)
  return {
    x: lets(style.overflowX) && el.scrollWidth > el.clientWidth + 1,
    y: lets(style.overflowY) && el.scrollHeight > el.clientHeight + 1,
  }
}

/** Scroller over an element's own scroll position */
export function elementScroller(el: Element, axes: { x: boolean; y: boolean }): AutoscrollScroller {
  let restX = 0
  let restY = 0
  return {
    ...axes,
    scrollBy(dx, dy) {
      // a scroll position takes whole pixels on some screens: keep the rest
      restX += axes.x ? dx : 0
      restY += axes.y ? dy : 0
      const wholeX = Math.trunc(restX)
      const wholeY = Math.trunc(restY)
      if (wholeX) el.scrollLeft += wholeX
      if (wholeY) el.scrollTop += wholeY
      restX -= wholeX
      restY -= wholeY
    },
  }
}

/** The nearest element at or above `target` that scrolls, as a scroller */
export function findScroller(target: Element, win: Window): AutoscrollScroller | null {
  const doc = target.ownerDocument
  const root = doc.scrollingElement
  for (let el: Element | null = target; el; el = el.parentElement) {
    // <body> and <html> scroll as the page root
    const node = el === doc.body || el === doc.documentElement ? root : el
    if (!node) continue
    const axes = scrollableAxes(node, win)
    if (axes.x || axes.y) return elementScroller(node, axes)
    if (node === root) break
  }
  return null
}

function markerSvg(axes: { x: boolean; y: boolean }): string {
  const arrows = [
    axes.y ? '<path d="M14 4l4 5h-8z"/><path d="M14 24l4-5h-8z"/>' : '',
    axes.x ? '<path d="M4 14l5-4v8z"/><path d="M24 14l-5-4v8z"/>' : '',
  ].join('')
  return `<svg width="${MARKER_SIZE}" height="${MARKER_SIZE}" viewBox="0 0 28 28" fill="currentColor" aria-hidden="true">${arrows}<circle cx="14" cy="14" r="2"/></svg>`
}

function createMarker(
  doc: Document,
  x: number,
  y: number,
  axes: { x: boolean; y: boolean },
): HTMLElement {
  const marker = doc.createElement('div')
  marker.setAttribute('data-autoscroll-marker', '')
  // the frames' documents have no tokens: the system colours stand in
  marker.style.cssText = [
    'position:fixed',
    `left:${x - MARKER_SIZE / 2}px`,
    `top:${y - MARKER_SIZE / 2}px`,
    `width:${MARKER_SIZE}px`,
    `height:${MARKER_SIZE}px`,
    'box-sizing:border-box',
    'border-radius:999px',
    'border:1px solid var(--border-strong, GrayText)',
    'background:var(--surface, Canvas)',
    'color:var(--text-dim, CanvasText)',
    'box-shadow:var(--shadow-md, none)',
    'pointer-events:none',
    'z-index:2147483647',
    'display:flex',
    'align-items:center',
    'justify-content:center',
  ].join(';')
  marker.innerHTML = markerSvg(axes)
  ;(doc.body ?? doc.documentElement).appendChild(marker)
  return marker
}

type Session = {
  phase: 'held' | 'sticky'
  id: number
  scroller: AutoscrollScroller
  originX: number
  originY: number
  x: number
  y: number
  moved: boolean
  marker: HTMLElement | null
  frame: number
  last: number
}

/**
 * Installs middle-button autoscroll on `win` and its same-origin frames.
 * Returns the function that removes it.
 */
export function installMiddleAutoscroll(
  win: Window = window,
  options: MiddleAutoscrollOptions = {},
): () => void {
  const doc = win.document
  if (installed.has(doc)) return () => {}
  installed.add(doc)
  const drag = options.drag ?? 'autoscroll'
  const linux = isLinuxPlatform(win.navigator)
  let session: Session | null = null
  /** the press (and its up and click) that ended a session or began one */
  let swallowing = false
  let cursorStyle: HTMLStyleElement | null = null

  const setCursor = (cursor: string | null) => {
    if (cursor === null) {
      cursorStyle?.remove()
      cursorStyle = null
      return
    }
    if (!cursorStyle) {
      cursorStyle = doc.createElement('style')
      cursorStyle.setAttribute('data-autoscroll-cursor', '')
      ;(doc.head ?? doc.documentElement).appendChild(cursorStyle)
    }
    const rule = `*,*::before,*::after{cursor:${cursor}!important}`
    if (cursorStyle.textContent !== rule) cursorStyle.textContent = rule
  }

  const panning = (s: Session) => s.phase === 'held' && s.moved && drag === 'pan'

  const showCursor = (s: Session) => {
    setCursor(
      panning(s) ? 'grabbing' : autoscrollCursor(s.x - s.originX, s.y - s.originY, s.scroller),
    )
  }

  const tick = (now: number) => {
    const s = session
    if (!s) return
    const seconds = Math.min(now - s.last, 50) / 1000
    s.last = now
    if (!panning(s)) {
      const vx = s.scroller.x ? autoscrollSpeed(s.x - s.originX) : 0
      const vy = s.scroller.y ? autoscrollSpeed(s.y - s.originY) : 0
      if (vx || vy) s.scroller.scrollBy(vx * seconds, vy * seconds)
    }
    s.frame = win.requestAnimationFrame(tick)
  }

  const stop = () => {
    const s = session
    if (!s) return
    session = null
    win.cancelAnimationFrame(s.frame)
    s.marker?.remove()
    setCursor(null)
    const rootEl = doc.documentElement
    if (rootEl.hasPointerCapture?.(s.id)) rootEl.releasePointerCapture(s.id)
  }

  const swallow = (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
  }

  const down = (e: PointerEvent) => {
    if (session?.phase === 'sticky') {
      // the press that ends a session goes no further, whatever its button
      stop()
      swallowing = true
      swallow(e)
      return
    }
    if (session || e.button !== MIDDLE_BUTTON || e.pointerType !== 'mouse') return
    const target = e.target as Element | null
    if (target?.nodeType !== 1 || keepsMiddlePress(target, linux)) return
    const scroller = options.scrollerAt?.(target) ?? findScroller(target, win)
    if (!scroller) return
    swallowing = true
    swallow(e)
    session = {
      phase: 'held',
      id: e.pointerId,
      scroller,
      originX: e.clientX,
      originY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      moved: false,
      marker: createMarker(doc, e.clientX, e.clientY, scroller),
      frame: 0,
      last: win.performance.now(),
    }
    session.frame = win.requestAnimationFrame(tick)
    showCursor(session)
    // the moves and the release come here even past the frame's edge
    try {
      doc.documentElement.setPointerCapture(e.pointerId)
    } catch {
      /* the pointer is already gone */
    }
  }

  const move = (e: PointerEvent) => {
    const s = session
    if (!s || e.pointerType !== 'mouse') return
    const dx = e.clientX - s.x
    const dy = e.clientY - s.y
    s.x = e.clientX
    s.y = e.clientY
    if (s.phase === 'held') {
      if (
        !s.moved &&
        (Math.abs(s.x - s.originX) > AUTOSCROLL_SLOP || Math.abs(s.y - s.originY) > AUTOSCROLL_SLOP)
      ) {
        s.moved = true
        if (drag === 'pan') {
          s.marker?.remove()
          s.marker = null
        }
      }
      if (panning(s)) s.scroller.scrollBy(-dx, -dy)
      swallow(e)
    }
    showCursor(s)
  }

  const up = (e: PointerEvent) => {
    const s = session
    if (s && s.phase === 'held' && e.pointerId === s.id) {
      if (s.moved) stop()
      else {
        // a click without travel: keep scrolling until the next press
        s.phase = 'sticky'
        const rootEl = doc.documentElement
        if (rootEl.hasPointerCapture?.(s.id)) rootEl.releasePointerCapture(s.id)
      }
    }
    if (swallowing) {
      swallow(e)
      // the click (or auxclick, contextmenu) is dispatched right after the release
      win.setTimeout(() => (swallowing = false), 0)
    }
  }

  const mouse = (e: MouseEvent) => {
    // mousedown's default can survive a cancelled pointerdown (autoscroll, Linux paste)
    if (swallowing || (session && e.type === 'mousedown')) swallow(e)
  }

  const key = (e: KeyboardEvent) => {
    if (!session) return
    stop()
    if (e.key === 'Escape') swallow(e)
  }

  const cancel = (e: PointerEvent) => {
    if (session && e.pointerId === session.id && session.phase === 'held') stop()
  }

  const listeners: Array<[EventTarget, string, EventListener]> = [
    [doc, 'pointerdown', down as EventListener],
    [doc, 'pointermove', move as EventListener],
    [doc, 'pointerup', up as EventListener],
    [doc, 'pointercancel', cancel as EventListener],
    [doc, 'mousedown', mouse as EventListener],
    [doc, 'mouseup', mouse as EventListener],
    [doc, 'click', mouse as EventListener],
    [doc, 'auxclick', mouse as EventListener],
    [doc, 'contextmenu', mouse as EventListener],
    [doc, 'keydown', key as EventListener],
    [doc, 'wheel', stop as EventListener],
  ]
  for (const [target, type, fn] of listeners) {
    target.addEventListener(type, fn, { capture: true, passive: type === 'wheel' })
  }
  win.addEventListener('blur', stop)

  // same-origin frames: install there too, again whenever a frame loads a new page
  const frames = new Map<HTMLIFrameElement, () => void>()
  const disposers: Array<() => void> = []
  const attach = (frame: HTMLIFrameElement) => {
    const enter = () => {
      try {
        const child = frame.contentWindow
        // reading the document throws on a cross-origin frame
        if (child && child.document) disposers.push(installMiddleAutoscroll(child, { drag }))
      } catch {
        /* another origin: its own page */
      }
    }
    frame.addEventListener('load', enter)
    frames.set(frame, () => frame.removeEventListener('load', enter))
    enter()
  }
  const scan = () => {
    for (const frame of doc.querySelectorAll('iframe')) if (!frames.has(frame)) attach(frame)
  }
  scan()
  // typing changes the page all the time: look again only when a frame arrived
  const Observer = (win as unknown as typeof globalThis).MutationObserver
  const observer =
    typeof Observer === 'function'
      ? new Observer((records) => {
          const framed = records.some((record) =>
            Array.from(record.addedNodes).some(
              (node) =>
                node.nodeName === 'IFRAME' ||
                (node.nodeType === 1 && (node as Element).querySelector('iframe') !== null),
            ),
          )
          if (framed) scan()
        })
      : null
  observer?.observe(doc.documentElement, { childList: true, subtree: true })

  return () => {
    stop()
    observer?.disconnect()
    for (const off of frames.values()) off()
    frames.clear()
    for (const off of disposers) off()
    for (const [target, type, fn] of listeners) target.removeEventListener(type, fn, true)
    win.removeEventListener('blur', stop)
    installed.delete(doc)
  }
}
