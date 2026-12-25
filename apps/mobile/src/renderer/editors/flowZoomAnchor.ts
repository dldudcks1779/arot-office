import type { PinchFocus } from './pinchZoom'

/**
 * Keeps the text under the fingers in place while the HWP reading view changes its zoom.
 *
 * The reading view zooms by re-flowing the text larger or smaller, so the page does not
 * simply scale around a point. Instead the character (or, failing that, the element) under
 * the finger midpoint is remembered when the pinch starts, and after every zoom change the
 * frame is scrolled so that it sits at the same height on screen again.
 */
export interface FlowZoomAnchor {
  /** Scrolls the frame so the remembered spot is back under the fingers at `zoomRatio`. */
  restore(zoomRatio: number): void
}

interface Mark {
  /** Where the spot is now, in client coordinates. */
  readonly rect: () => DOMRect | null
  /** The finger's distance below the spot's top, at the starting zoom. */
  readonly below: number
}

function usableRect(rect: DOMRect | null | undefined): DOMRect | null {
  return rect && rect.height > 0 ? rect : null
}

function caretMark(doc: Document, focus: PinchFocus): Mark | null {
  const range =
    typeof doc.caretRangeFromPoint === 'function' ? doc.caretRangeFromPoint(focus.x, focus.y) : null
  if (!range) return null
  const read = () => usableRect(range.getClientRects()[0] ?? range.getBoundingClientRect())
  const start = read()
  if (!start) return null
  return { rect: read, below: focus.y - start.top }
}

function elementMark(doc: Document, focus: PinchFocus): Mark | null {
  const hit = doc.elementFromPoint(focus.x, focus.y)
  if (!hit || hit === doc.body || hit === doc.documentElement) return null
  const read = () => usableRect(hit.isConnected ? hit.getBoundingClientRect() : null)
  const start = read()
  if (!start) return null
  return { rect: read, below: focus.y - start.top }
}

/** Remembers the spot under `focus`; null when there is nothing there to hold on to. */
export function captureFlowZoomAnchor(doc: Document, focus: PinchFocus): FlowZoomAnchor | null {
  const scroller = doc.scrollingElement
  if (!scroller) return null
  const mark = caretMark(doc, focus) ?? elementMark(doc, focus)
  if (!mark) return null
  return {
    restore(zoomRatio) {
      const now = mark.rect()
      if (!now) return
      const ratio = Number.isFinite(zoomRatio) && zoomRatio > 0 ? zoomRatio : 1
      const shift = now.top + mark.below * ratio - focus.y
      if (Math.abs(shift) >= 0.5) scroller.scrollTop += shift
    },
  }
}
