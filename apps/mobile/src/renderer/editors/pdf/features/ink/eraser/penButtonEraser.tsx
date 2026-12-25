// The pen's side button (or eraser end) erases under every tool (spec S4 "S Pen button"): while
// it is held the pen is the eraser, whatever tool is chosen, and let go the tool works again. The
// pens and the hand highlighter switch inside their own writing surface (layer/InkWriteLayer.tsx,
// which also follows a button pressed in the middle of a stroke); [Eraser] erases anyway. For
// every other tool (lasso, text box, text highlighter, sign, the pen drawing a [Shapes] shape)
// this path takes the press before the tool's own layer sees it: a window listener in the capture phase
// catches a pen press with the eraser signal on a page, keeps the whole press (moves, release
// and the click after it) from the tool, and erases with the eraser tool's eraser and choices.
// Each page carries an empty anchor so the listener knows the page under the pen.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import type { PdfFeatureContext, PdfFeaturePage, PdfToolId } from '../../../edit/types'
import { isPenEraserSignal, nativePenEraserActive } from '../../../../shared/penInput'
import { swallowPressClick } from '../../annot/pressClickGuard'
import { loadEraserOptions } from './eraserPrefs'
import { erasePoint, eraseRadius, eraserRadiusPx } from './InkEraseLayer'
import type { InkEraseGesture, InkEraser } from './useInkEraser'

/** Whether this path erases for the pen's button under `tool` (the others do it themselves). */
export function penButtonPathFor(tool: PdfToolId | null, penShape: boolean): boolean {
  if (tool === null || tool === 'eraser' || tool === 'handHighlighter') return false
  return tool !== 'pen' || penShape
}

interface PageAnchor {
  readonly el: HTMLElement
  readonly page: PdfFeaturePage
}

type Anchors = Map<number, PageAnchor>

/** The empty marker inside a page box: where the page is, and which page it is. */
function PenEraseAnchor({ page, anchors }: { page: PdfFeaturePage; anchors: Anchors }) {
  const ref = useRef<HTMLSpanElement | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (el) anchors.set(page.pageIndex, { el, page })
  })
  useEffect(() => {
    const index = page.pageIndex
    const el = ref.current
    return () => {
      if (anchors.get(index)?.el === el) anchors.delete(index)
    }
  }, [anchors, page.pageIndex])
  return <span ref={ref} className="m-pdf-ink-erase-anchor" aria-hidden="true" />
}

interface Press {
  readonly pointerId: number
  readonly anchor: PageAnchor
  readonly gesture: InkEraseGesture
}

/**
 * While `on`, a pen press with the eraser signal on any page erases instead of reaching the
 * tool. Returns the per-page anchor to draw in each page box (null while off).
 */
export function usePenButtonEraser(
  ctx: PdfFeatureContext,
  eraser: InkEraser,
  on: boolean,
): ((page: PdfFeaturePage) => ReactNode) | null {
  const anchorsRef = useRef<Anchors>(new Map())
  const ctxRef = useRef(ctx)
  const eraserRef = useRef(eraser)
  useLayoutEffect(() => {
    ctxRef.current = ctx
    eraserRef.current = eraser
  })

  useEffect(() => {
    if (!on) return
    let press: Press | null = null

    const eraseAt = (p: Press, points: readonly { clientX: number; clientY: number }[]) => {
      const { el, page } = p.anchor
      const box = el.getBoundingClientRect()
      const xy: number[] = []
      for (const pt of points) xy.push(...erasePoint(page, box, pt.clientX, pt.clientY))
      eraserRef.current.eraseTo(p.gesture, xy, eraseRadius(page, eraserRadiusPx('pen')))
    }
    const hold = (e: Event) => {
      e.preventDefault()
      e.stopImmediatePropagation()
    }

    const onDown = (e: PointerEvent) => {
      if (press || e.pointerType !== 'pen') return
      if (!isPenEraserSignal(e) && !nativePenEraserActive()) return
      const target = e.target instanceof Node ? e.target : null
      if (!target) return
      let anchor: PageAnchor | null = null
      for (const a of anchorsRef.current.values()) {
        if (a.el.parentElement?.contains(target)) anchor = a
      }
      if (!anchor || !ctxRef.current.editing) return
      const decision = ctxRef.current.ink.router.down(e.pointerId, e.pointerType, {
        button: e.button,
        buttons: e.buttons,
      })
      hold(e)
      if (decision.route !== 'draw') return
      press = {
        pointerId: e.pointerId,
        anchor,
        gesture: eraserRef.current.begin(anchor.page.pageIndex, loadEraserOptions()),
      }
      eraseAt(press, [e])
    }
    const onMove = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.pointerId) return
      hold(e)
      const coalesced = e.getCoalescedEvents?.() ?? []
      eraseAt(press, coalesced.length > 0 ? coalesced : [e])
    }
    const onUp = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.pointerId) return
      hold(e)
      ctxRef.current.ink.router.up(e.pointerId)
      press = null
      // mostly no click follows (the touch was held, and an erase is a drag): the guard lets go
      // by itself, so the next tap on a button is never the one it eats
      if (e.type === 'pointerup') swallowPressClick()
    }
    // the pen's own touch sequence must not scroll the page while it erases
    const onTouch = (e: TouchEvent) => {
      if (press) e.preventDefault()
    }

    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onUp, true)
    window.addEventListener('touchstart', onTouch, { capture: true, passive: false })
    window.addEventListener('touchmove', onTouch, { capture: true, passive: false })
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onUp, true)
      window.removeEventListener('touchstart', onTouch, { capture: true })
      window.removeEventListener('touchmove', onTouch, { capture: true })
      if (press) ctxRef.current.ink.router.up(press.pointerId)
    }
  }, [on])

  if (!on) return null
  const anchors = anchorsRef.current
  return (page) => <PenEraseAnchor key="pen-erase-anchor" page={page} anchors={anchors} />
}
