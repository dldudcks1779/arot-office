// Keeps a window opened by a press from being closed by that same press (I2).
//
// The annotation layer opens things on `pointerup` (a markup's window, the new-note
// window, later the in-place markup strip). The browser then sends the press's
// trailing `click` to whatever is under the finger *now* — on the Android WebView that
// is the backdrop of the sheet that just mounted, whose click handler closes it.
//
// `swallowPressClick()` is called right before opening something from a pointerup.
// It eats the next real click (`detail > 0`) at the window in the capture phase, so no
// element sees it. It disarms itself on that click, on the next `pointerdown` (a new
// press whose click must go through), or after `PRESS_CLICK_WINDOW_MS` (a press that
// never produced a click). Scripted clicks (`el.click()`, keyboard activation) have
// `detail === 0` and are never eaten.

/** How long (ms) after pointerup the press's click may still arrive. */
export const PRESS_CLICK_WINDOW_MS = 800

let disarmActive: (() => void) | null = null

/** Swallow the trailing click of the press that is ending now. Returns a disarm function. */
export function swallowPressClick(): () => void {
  disarmActive?.()
  if (typeof window === 'undefined') return () => {}

  const onClick = (e: MouseEvent) => {
    if (e.detail === 0) return
    e.preventDefault()
    e.stopImmediatePropagation()
    disarm()
  }
  const onPointerDown = () => disarm()
  const timer = window.setTimeout(() => disarm(), PRESS_CLICK_WINDOW_MS)

  function disarm() {
    window.clearTimeout(timer)
    window.removeEventListener('click', onClick, true)
    window.removeEventListener('pointerdown', onPointerDown, true)
    if (disarmActive === disarm) disarmActive = null
  }

  window.addEventListener('click', onClick, true)
  window.addEventListener('pointerdown', onPointerDown, true)
  disarmActive = disarm
  return disarm
}
