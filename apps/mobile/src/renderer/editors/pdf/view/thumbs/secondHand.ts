// The panel under one hand while the other rests on the screen (a thumb on the page holds the
// tablet). With a second touch down the browser neither scrolls for one finger nor makes a click
// of its tap, so the panel does both itself then. Alone, a finger is the browser's as ever.
import { DEFAULT_FINGER_TAP_OPTIONS } from '../../../shared/penInput'

const SLOP_PX = DEFAULT_FINGER_TAP_OPTIONS.maxMovePx
/** A press held longer than this is a hand that rests, not a tap. */
const TAP_MS = 500

interface Press {
  readonly id: number
  readonly on: EventTarget
  readonly x: number
  readonly y: number
  readonly at: number
  /** Another touch was on the screen already. */
  readonly second: boolean
  moved: boolean
  /** The list moves by hand, from this finger place and scroll position. */
  drag: { readonly y: number; readonly top: number } | null
}

/** Listens on `panel` (it scrolls). `blocked`: something is being written. Returns the undo. */
export function attachSecondHand(panel: HTMLElement, blocked: () => boolean): () => void {
  let press: Press | null = null
  const own = (list: TouchList) =>
    Array.from(list ?? []).find((touch) => touch.identifier === press?.id)

  // on the cell itself: the list can take it away under the finger that scrolls
  const leave = () => {
    press?.on.removeEventListener('touchmove', onMove as EventListener)
    press?.on.removeEventListener('touchend', onEnd as EventListener)
    press?.on.removeEventListener('touchcancel', leave)
    press = null
  }
  const onStart = (e: TouchEvent) => {
    const second = press !== null
    leave()
    const touch = e.changedTouches?.[0]
    // two fingers on the panel are neither a tap nor a scroll of ours
    if (second || !touch) return
    const { identifier: id, target: on, clientX: x, clientY: y } = touch
    const at = performance.now()
    press = { id, on, x, y, at, second: e.touches.length > 1, moved: false, drag: null }
    on.addEventListener('touchmove', onMove as EventListener, { passive: false })
    on.addEventListener('touchend', onEnd as EventListener)
    on.addEventListener('touchcancel', leave)
  }
  const onMove = (e: TouchEvent) => {
    const touch = own(e.touches)
    if (!press || !touch) return
    if (Math.hypot(touch.clientX - press.x, touch.clientY - press.y) > SLOP_PX) press.moved = true
    // not cancelable: the browser is scrolling already and goes on by itself
    if (!press.moved || !e.cancelable || blocked()) return
    if (!press.drag) {
      if (e.touches.length < 2) return
      press.drag = { y: touch.clientY, top: panel.scrollTop }
    }
    e.preventDefault()
    panel.scrollTop = press.drag.top + press.drag.y - touch.clientY
  }
  const onEnd = (e: TouchEvent) => {
    if (!press || !own(e.changedTouches)) return
    const { on, at, second, moved } = press
    leave()
    if (!second || moved || blocked() || performance.now() - at > TAP_MS) return
    // where the browser would make a click after all, it makes none now
    if (e.cancelable) e.preventDefault()
    const button = on instanceof Element ? on.closest('button') : null
    // detail 1: a finger's click, not the keyboard's
    button?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
  }
  panel.addEventListener('touchstart', onStart, { passive: true })
  return () => {
    leave()
    panel.removeEventListener('touchstart', onStart)
  }
}
