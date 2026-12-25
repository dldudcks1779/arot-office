/**
 * Document-scoped two-finger pinch-zoom helper shared by mobile editors whose
 * viewports do not already run their own pinch recognizer (HWP reading/page
 * views, EPUB, Markdown, HTML). Only the document surface zooms; app chrome
 * (top bar, toolbars, sheets) stays at 1x.
 */

/** Where the two fingers first came down, in the target's client (viewport) coordinates. */
export interface PinchFocus {
  readonly x: number
  readonly y: number
}

export interface PinchZoomOptions {
  /** Reads the document's current zoom factor when two fingers touch down. */
  readonly getScale: () => number
  readonly min: number
  readonly max: number
  /** Rounding precision (decimal places, default 2). */
  readonly decimals?: number
  /**
   * Called while fingers move (at most once per animation frame). `focus` is the point
   * between the fingers at touch-down: the part of the document that should stay under it.
   */
  readonly onPreview?: (scale: number, ratio: number, focus: PinchFocus) => void
  /** Called once when the pinch ends if the scale changed. */
  readonly onCommit: (scale: number, focus: PinchFocus) => void
  /** Two fingers are down / no longer are (also when the listeners go away). */
  readonly onGestureStart?: (focus: PinchFocus) => void
  readonly onGestureEnd?: () => void
}

/** Clamped zoom factor for a two-finger spread from `startDistance` to `distance`. */
export function computePinchScale(
  startScale: number,
  startDistance: number,
  distance: number,
  min: number,
  max: number,
  decimals = 2,
): number {
  if (!Number.isFinite(startScale) || !Number.isFinite(startDistance) || startDistance <= 0) {
    return Math.min(max, Math.max(min, Number.isFinite(startScale) ? startScale : min))
  }
  const raw = startScale * (distance / startDistance)
  const clamped = Math.min(max, Math.max(min, raw))
  const factor = 10 ** decimals
  return Math.round(clamped * factor) / factor
}

/**
 * How far to scroll after a zoom by `ratio` that kept `center` still, so that the point
 * that was at `focus` is back under it. Both are on one axis, in the same coordinates.
 */
export function focusScrollShift(ratio: number, focus: number, center: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0) return 0
  return (ratio - 1) * (focus - center)
}

function touchMidpoint(touches: TouchList): PinchFocus {
  const a = touches[0]
  const b = touches[1]
  if (!a || !b) return { x: 0, y: 0 }
  return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }
}

function touchDistance(touches: TouchList): number {
  const a = touches[0]
  const b = touches[1]
  if (!a || !b) return 0
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
}

/**
 * Attaches two-finger pinch-zoom listeners to a document container or iframe
 * `Document`. Returns a cleanup function that detaches all listeners.
 */
export function attachPinchZoom(
  target: Document | HTMLElement,
  options: PinchZoomOptions,
): () => void {
  const decimals = options.decimals ?? 2
  let pinch: {
    startScale: number
    startDistance: number
    currentScale: number
    focus: PinchFocus
  } | null = null
  let rafId = 0

  const flushPreview = () => {
    rafId = 0
    if (!pinch) return
    const ratio = pinch.startScale > 0 ? pinch.currentScale / pinch.startScale : 1
    options.onPreview?.(pinch.currentScale, ratio, pinch.focus)
  }

  const onStart = (event: Event) => {
    const touchEvent = event as TouchEvent
    if (!touchEvent.touches || touchEvent.touches.length !== 2) return
    const dist = touchDistance(touchEvent.touches)
    if (dist <= 0) return
    const startScale = options.getScale()
    const focus = touchMidpoint(touchEvent.touches)
    if (!pinch) options.onGestureStart?.(focus)
    pinch = { startScale, startDistance: dist, currentScale: startScale, focus }
  }

  const onMove = (event: Event) => {
    if (!pinch) return
    const touchEvent = event as TouchEvent
    if (!touchEvent.touches || touchEvent.touches.length !== 2) return
    touchEvent.preventDefault()
    const next = computePinchScale(
      pinch.startScale,
      pinch.startDistance,
      touchDistance(touchEvent.touches),
      options.min,
      options.max,
      decimals,
    )
    if (next === pinch.currentScale) return
    pinch.currentScale = next
    if (typeof requestAnimationFrame === 'function') {
      if (!rafId) rafId = requestAnimationFrame(flushPreview)
    } else {
      flushPreview()
    }
  }

  const onEnd = (event: Event) => {
    if (!pinch) return
    const touchEvent = event as TouchEvent
    if (touchEvent.touches && touchEvent.touches.length >= 2) return
    const finished = pinch
    pinch = null
    if (rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
    if (finished.currentScale !== finished.startScale) {
      options.onCommit(finished.currentScale, finished.focus)
    } else {
      options.onPreview?.(finished.startScale, 1, finished.focus)
    }
    options.onGestureEnd?.()
  }

  const onGesture = (event: Event) => {
    event.preventDefault()
  }

  target.addEventListener('touchstart', onStart, { passive: true })
  target.addEventListener('touchmove', onMove, { passive: false })
  target.addEventListener('touchend', onEnd)
  target.addEventListener('touchcancel', onEnd)
  target.addEventListener('gesturestart', onGesture, { passive: false })
  target.addEventListener('gesturechange', onGesture, { passive: false })

  return () => {
    if (rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
    if (pinch) options.onGestureEnd?.()
    pinch = null
    target.removeEventListener('touchstart', onStart)
    target.removeEventListener('touchmove', onMove)
    target.removeEventListener('touchend', onEnd)
    target.removeEventListener('touchcancel', onEnd)
    target.removeEventListener('gesturestart', onGesture)
    target.removeEventListener('gesturechange', onGesture)
  }
}
