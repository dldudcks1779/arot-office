// What is down on the pages (or in the zoom writing strip) right now: something writing, or
// fingers zooming. Work that would make them stutter, or move the page under them, waits for the
// lift. A finger that only rests there (a thumb holding the tablet) holds nothing back.
import { fingerClaimed } from '../../shared/penInput'

const PAGES = '.m-pdf-viewport'
const AREA = `${PAGES}, .m-pdf-zoom-dock`

/** The press is on the pages or in the zoom writing strip, not on a panel or a bar beside them. */
export const isPagePress = (e: Event): boolean =>
  e.target instanceof Element && e.target.closest(AREA) !== null

/** What touches on the pages came down on: a page can take that element away under the finger. */
const touched = new WeakSet<EventTarget>()

/**
 * The touches of `e` that came down on the pages: `e.touches` has every one on the screen, a thumb
 * on the page panel included. Ask at each touchstart, not only later.
 */
export function pageTouches(e: TouchEvent): Touch[] {
  return Array.from(e.touches ?? []).filter(({ target }) => {
    if (target instanceof Element && target.closest(PAGES)) touched.add(target)
    return touched.has(target)
  })
}

const down = new Map<number, string>()
const listeners = new Set<() => void>()
let listening = false

function changed() {
  for (const listener of [...listeners]) listener()
}

/** Starts listening (once for the app); the page asks before the first press it wants to know of. */
export function listenPagePresses(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  const listen = { capture: true, passive: true } as const
  window.addEventListener(
    'pointerdown',
    (e) => {
      const onPages = isPagePress(e)
      // a primary pointer is the first of its kind: one still listed lost its release
      const lost = e.isPrimary ? [...down].filter(([, type]) => type === e.pointerType) : []
      for (const [id] of lost) down.delete(id)
      if (onPages) down.set(e.pointerId, e.pointerType)
      if (onPages || lost.length > 0) changed()
    },
    listen,
  )
  const lifted = (e: PointerEvent) => {
    if (down.delete(e.pointerId)) changed()
  }
  window.addEventListener('pointerup', lifted, listen)
  window.addEventListener('pointercancel', lifted, listen)
  window.addEventListener('blur', () => {
    if (down.size === 0) return
    down.clear()
    changed()
  })
}

/**
 * A stroke, an erase or a selection is being made: a pen or a mouse is down on the pages, or a
 * finger that draws. `penDown` is the editor's own word for a pen (the shared pen router).
 */
export const writingOnPages = (penDown?: () => boolean): boolean =>
  fingerClaimed() || (penDown?.() ?? false) || [...down.values()].some((type) => type !== 'touch')

/** Two fingers or more are on the pages (a zoom). */
export const fingersOnPages = (): boolean => down.size > 1

/** Calls `listener` when a press on the pages begins or ends. Returns the unsubscribe function. */
export function subscribePagePresses(listener: () => void): () => void {
  listenPagePresses()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
