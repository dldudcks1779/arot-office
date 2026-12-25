// The pointer surface of one page while [Pen] or [Hand highlighter] is on (spec S4, S5, S6). It
// takes the pen (and the finger, by the pen/finger rule of penInput.ts), smooths the stroke with
// the ink engine and draws only the stroke being written: one SVG element updated in place once a
// frame, never a React render per pointer move. The settled strokes are InkPageCanvas's.
//
// - A pen held still at the end of a stroke for INK_HOLD_MS snaps it: a pen stroke to the shape
//   it resembles (when "shape snap" is on), a hand highlighter stroke to a straight line. Moving
//   on undoes the snap. "Always straight" makes every highlighter stroke straight.
// - The prediction of the smoother is drawn ahead of the pen and never saved.
// - A pen whose side button or eraser end is held erases instead (penInput `eraser`) with the
//   [Eraser] tool's eraser and its remembered choices (features/ink/eraser); let go, it writes.
import {
  initInkEngine,
  isInkEngineReady,
  InkSmoother,
  strokeOutline,
  type SmoothingStrength,
} from '@genoffice/ink-engine'
import { useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { pdfToView } from '../../../../../../../../pdf/src/renderer/annotations'
import { cssRgb } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import type { DrawingInput } from '../../../../../../../../pdf/src/shared/ipc'
import type { PdfFeaturePage } from '../../../edit/types'
import { claimFinger, isPenEraserSignal, type PenInputRouter } from '../../../../shared/penInput'
import { loadEraserOptions } from '../eraser/eraserPrefs'
import { erasePoint, eraseRadius, eraserRadiusPx } from '../eraser/InkEraseLayer'
import type { InkEraseGesture, InkEraser } from '../eraser/useInkEraser'
import { pendingInkItems, INK_HIGHLIGHTER_OPACITY } from './inkItems'
import {
  INK_HOLD_MS,
  INK_HOLD_TOLERANCE_PX,
  InkStrokeSession,
  snapStroke,
  writtenInk,
  type InkDrawing,
  type InkPenStyle,
  type InkSample,
} from './inkStroke'

/** One finished stroke, handed to the tool module to write. */
export interface WrittenStroke {
  /** The stroke as written (page index 0; the module sets the page). */
  readonly ink: InkDrawing
  /** The shape it snapped to, written as a second undo step (one undo brings the stroke back). */
  readonly shape: DrawingInput | null
  readonly startMs: number
  readonly endMs: number
}

export interface InkWriteLayerProps {
  readonly page: PdfFeaturePage
  readonly pen: InkPenStyle
  readonly smoothing: SmoothingStrength
  /** Pens: a stroke held still at its end becomes a shape. */
  readonly shapeSnap: boolean
  /** Hand highlighter: 'hold' straightens a stroke held still at its end, 'always' every stroke. */
  readonly straight: 'off' | 'hold' | 'always'
  readonly fingerDraws: boolean
  readonly router: PenInputRouter
  readonly onStroke: (pageIndex: number, stroke: WrittenStroke) => void
  /** The handwriting engine could not be loaded: the stroke just written is lost. */
  readonly onEngineFailed: () => void
  /** What the pen's side button erases with (one press is one undo step). */
  readonly eraser: InkEraser
}

type Gesture =
  | {
      readonly kind: 'stroke'
      readonly pointerId: number
      readonly session: InkStrokeSession
      readonly startMs: number
      /** Where the pen rests now (view units) and the timer that snaps when it stays. */
      anchor: [number, number]
      timer: ReturnType<typeof setTimeout> | null
      /** The pen rested long enough: snapped (shape) or straight (highlighter). */
      held: boolean
      shape: DrawingInput | null
    }
  | {
      readonly kind: 'erase'
      readonly pointerId: number
      readonly press: InkEraseGesture
    }

type FrameHandle = { cancel(): void }
function nextFrame(run: () => void): FrameHandle {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(run)
    return { cancel: () => cancelAnimationFrame(id) }
  }
  const id = setTimeout(run, 16)
  return { cancel: () => clearTimeout(id) }
}

/** SVG path data of a drawing (a snapped shape) in page CSS px. */
function shapePathD(d: DrawingInput, page: PdfFeaturePage): string {
  const v = (x: number, y: number) => {
    const [vx, vy] = pdfToView(page.geom, x, y)
    return `${vx * page.scale} ${vy * page.scale}`
  }
  const poly = (flat: readonly number[], close: boolean) => {
    const parts: string[] = []
    for (let i = 0; i + 1 < flat.length; i += 2) parts.push(v(flat[i]!, flat[i + 1]!))
    return parts.length > 0 ? `M${parts.join(' L')}${close ? ' Z' : ''}` : ''
  }
  switch (d.kind) {
    case 'line':
    case 'arrow': {
      const line = poly([...d.from, ...d.to], false)
      if (d.kind === 'line') return line
      const [fx, fy] = pdfToView(page.geom, d.from[0], d.from[1])
      const [tx, ty] = pdfToView(page.geom, d.to[0], d.to[1])
      const ang = Math.atan2(ty - fy, tx - fx)
      const len = Math.max(9, d.width * 4.5) * page.scale
      const [hx, hy] = [tx * page.scale, ty * page.scale]
      const head = [-0.45, 0.45]
        .map(
          (off) =>
            ` M${hx} ${hy} L${hx - len * Math.cos(ang + off)} ${hy - len * Math.sin(ang + off)}`,
        )
        .join('')
      return line + head
    }
    case 'rect':
    case 'ellipse':
    case 'polygon':
    case 'ink':
      return pendingInkItems({ id: 'live', input: { ...d, pageIndex: page.pageIndex } })
        .map((item) => poly(item.points, false))
        .join(' ')
    default:
      return ''
  }
}

export function InkWriteLayer(props: InkWriteLayerProps) {
  const { page, fingerDraws, router } = props
  const { pageIndex, width, height } = page
  const svgRef = useRef<SVGSVGElement | null>(null)
  const liveRef = useRef<SVGPathElement | null>(null)
  const gestureRef = useRef<Gesture | null>(null)
  const frameRef = useRef<FrameHandle | null>(null)
  // the latest props for pointer handlers and timers that outlive a render
  const propsRef = useRef(props)
  useLayoutEffect(() => {
    propsRef.current = props
  })
  const smootherRef = useRef<{ key: string; smoother: InkSmoother } | null>(null)

  const smoother = (): InkSmoother | null => {
    if (!isInkEngineReady()) return null
    const { smoothing } = propsRef.current
    const scale = propsRef.current.page.scale
    const key = `${smoothing}:${scale}`
    if (smootherRef.current?.key !== key) {
      smootherRef.current?.smoother.dispose()
      smootherRef.current = {
        key,
        smoother: new InkSmoother(smoothing, { unitsPerPx: 1 / Math.max(scale, 0.01) }),
      }
    }
    return smootherRef.current.smoother
  }

  const hideLive = () => {
    frameRef.current?.cancel()
    frameRef.current = null
    const live = liveRef.current
    if (live) {
      live.setAttribute('d', '')
      live.setAttribute('visibility', 'hidden')
    }
  }

  const stopTimer = (g: Gesture | null) => {
    if (g?.kind === 'stroke' && g.timer !== null) {
      clearTimeout(g.timer)
      g.timer = null
    }
  }

  /** Ends the claim of the finger that writes, if one does. */
  const releaseRef = useRef<(() => void) | null>(null)
  const releaseFinger = () => {
    releaseRef.current?.()
    releaseRef.current = null
  }

  const cancelGesture = () => {
    stopTimer(gestureRef.current)
    gestureRef.current = null
    releaseFinger()
    hideLive()
  }

  // leaving the page or the tool drops a half-made stroke and frees the smoother
  useEffect(
    () => () => {
      stopTimer(gestureRef.current)
      gestureRef.current = null
      releaseRef.current?.()
      frameRef.current?.cancel()
      smootherRef.current?.smoother.dispose()
      smootherRef.current = null
    },
    [],
  )

  // While a pen is down, no touch on this layer may scroll or start a two-finger zoom
  // (a resting palm, or the pen's own touch sequence where the browser sends one).
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onTouchStart = (e: TouchEvent) => {
      const stylus = [...(e.changedTouches ?? [])].some(
        (touch) => (touch as Touch & { touchType?: string }).touchType === 'stylus',
      )
      if (!stylus && !router.penDown()) return
      e.preventDefault()
      e.stopPropagation()
    }
    el.addEventListener('touchstart', onTouchStart, { passive: false })
    return () => el.removeEventListener('touchstart', onTouchStart)
  }, [router])

  // ── the stroke being written ──────────────────────────────────────────────

  const paintLive = () => {
    frameRef.current = null
    const g = gestureRef.current
    const live = liveRef.current
    if (!live || g?.kind !== 'stroke') return
    const { page: p, pen, straight } = propsRef.current
    const s = p.scale
    const color = cssRgb(pen.color)
    const unit = p.geom.userUnit ?? 1
    live.setAttribute('visibility', 'visible')
    live.removeAttribute('opacity')
    live.style.mixBlendMode = ''
    if (g.shape) {
      live.setAttribute('d', shapePathD(g.shape, p))
      live.setAttribute('fill', 'none')
      live.setAttribute('stroke', color)
      live.setAttribute('stroke-width', String(pen.width * unit * s))
      return
    }
    const xyp = g.session.xyp(true)
    if (pen.tool === 'highlighter') {
      live.setAttribute('opacity', String(INK_HIGHLIGHTER_OPACITY))
      live.style.mixBlendMode = 'multiply'
    }
    if (pen.tool === 'highlighter' && (straight === 'always' || g.held) && xyp.length >= 6) {
      const n = xyp.length
      live.setAttribute(
        'd',
        `M${xyp[0]! * s} ${xyp[1]! * s} L${xyp[n - 3]! * s} ${xyp[n - 2]! * s}`,
      )
    } else if (pen.tool === 'fountain' && isInkEngineReady() && xyp.length >= 3) {
      const { polygon } = strokeOutline(xyp, {
        width: pen.width * unit,
        tool: 'fountain',
        usePressure: g.session.usesPressure(),
      })
      const parts: string[] = []
      for (let i = 0; i + 1 < polygon.length; i += 2)
        parts.push(`${polygon[i]! * s} ${polygon[i + 1]! * s}`)
      live.setAttribute('d', parts.length > 0 ? `M${parts.join(' L')} Z` : '')
      live.setAttribute('fill', color)
      live.setAttribute('fill-rule', 'nonzero')
      live.setAttribute('stroke', 'none')
      return
    } else {
      const parts: string[] = []
      for (let i = 0; i + 1 < xyp.length; i += 3) parts.push(`${xyp[i]! * s} ${xyp[i + 1]! * s}`)
      // one point still shows: a zero-length line with round caps is a dot
      if (parts.length === 1) parts.push(parts[0]!)
      live.setAttribute('d', parts.length > 0 ? `M${parts.join(' L')}` : '')
    }
    live.setAttribute('fill', 'none')
    live.setAttribute('stroke', color)
    live.setAttribute('stroke-width', String(pen.width * unit * s))
  }

  const scheduleLive = () => {
    if (!frameRef.current) frameRef.current = nextFrame(paintLive)
  }

  const box = () => svgRef.current!.getBoundingClientRect()
  const sampleOf = (
    ev: { clientX: number; clientY: number; timeStamp: number; pressure: number },
    b: DOMRect,
  ): InkSample => {
    const s = propsRef.current.page.scale
    return {
      x: (ev.clientX - b.left) / s,
      y: (ev.clientY - b.top) / s,
      t: ev.timeStamp,
      p: ev.pressure,
    }
  }

  /** The pen rested: snap the stroke (pens) or straighten it (highlighter). */
  const onRest = (g: Extract<Gesture, { kind: 'stroke' }>) => {
    g.timer = null
    if (gestureRef.current !== g) return
    const { pen, shapeSnap, straight, page: p } = propsRef.current
    if (pen.tool === 'highlighter') {
      if (straight === 'off') return
      g.held = true
    } else {
      if (!shapeSnap) return
      const shape = snapStroke(g.session.rawXy(), p.geom, pen)
      if (!shape) return
      g.held = true
      g.shape = shape
    }
    scheduleLive()
  }

  const armRest = (g: Extract<Gesture, { kind: 'stroke' }>) => {
    if (g.timer !== null) clearTimeout(g.timer)
    g.timer = setTimeout(() => onRest(g), INK_HOLD_MS)
  }

  const startStroke = (pointerId: number, pointerType: string, first: InkSample) => {
    const { pen } = propsRef.current
    const g: Gesture = {
      kind: 'stroke',
      pointerId,
      session: new InkStrokeSession(pointerType, pen, smoother(), first),
      startMs: Date.now(),
      anchor: [first.x, first.y],
      timer: null,
      held: false,
      shape: null,
    }
    gestureRef.current = g
    armRest(g)
    scheduleLive()
  }

  const extendStroke = (g: Extract<Gesture, { kind: 'stroke' }>, sample: InkSample) => {
    g.session.extend(sample)
    const tolerance = INK_HOLD_TOLERANCE_PX / Math.max(propsRef.current.page.scale, 0.01)
    if (Math.hypot(sample.x - g.anchor[0], sample.y - g.anchor[1]) > tolerance) {
      // the pen moved on: a snap shown so far is undone and the rest is timed again
      g.anchor = [sample.x, sample.y]
      g.held = false
      g.shape = null
      armRest(g)
    }
  }

  const finishStroke = (g: Extract<Gesture, { kind: 'stroke' }>, last: InkSample | null) => {
    stopTimer(g)
    g.session.finish(last)
    const endMs = Date.now()
    const { pen, straight, smoothing, page: p } = propsRef.current
    const build = (): WrittenStroke | null => {
      const ink = writtenInk({
        style: pen,
        xyp: g.session.finalXyp(smoothing, p.scale),
        geom: p.geom,
        usePressure: g.session.usesPressure(),
        straight: pen.tool === 'highlighter' && (straight === 'always' || g.held),
      })
      return ink ? { ink, shape: g.shape, startMs: g.startMs, endMs } : null
    }
    if (isInkEngineReady()) {
      const written = build()
      if (written) propsRef.current.onStroke(pageIndex, written)
      return
    }
    // the engine is still loading (the first stroke right after opening): write it once it is in
    void initInkEngine()
      .then(() => {
        const written = build()
        if (written) propsRef.current.onStroke(pageIndex, written)
      })
      .catch((err: unknown) => {
        console.error('[pdf] ink engine:', err)
        propsRef.current.onEngineFailed()
      })
  }

  // ── the pen-button eraser ─────────────────────────────────────────────────

  const startErase = (pointerId: number) => {
    gestureRef.current = {
      kind: 'erase',
      pointerId,
      press: propsRef.current.eraser.begin(pageIndex, loadEraserOptions()),
    }
  }

  /** Erases through these client points (one pointer event and its coalesced ones). */
  const eraseAt = (
    g: Extract<Gesture, { kind: 'erase' }>,
    points: readonly { clientX: number; clientY: number }[],
  ) => {
    const { page: p, eraser } = propsRef.current
    const b = box()
    const xy: number[] = []
    for (const pt of points) xy.push(...erasePoint(p, b, pt.clientX, pt.clientY))
    eraser.eraseTo(g.press, xy, eraseRadius(p, eraserRadiusPx('pen')))
  }

  // ── pointers ──────────────────────────────────────────────────────────────

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    // the main button only, except a pen's side button / eraser end (it erases, spec S4)
    if (e.pointerType !== 'touch' && e.button !== 0 && !isPenEraserSignal(e)) return
    const decision = router.down(e.pointerId, e.pointerType, {
      button: e.button,
      buttons: e.buttons,
    })
    if (decision.abortLive) cancelGesture()
    if (decision.route === 'pass') return
    e.preventDefault()
    if (decision.route === 'block') return
    if (e.pointerType === 'touch') {
      // a second finger may land on another page, or between two: the stroke goes all the same
      const release = claimFinger(e.pointerId, cancelGesture)
      if (!release) return
      releaseRef.current = release
    }
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId)
    } catch {
      // a pointer the browser no longer tracks: the press still works without capture
    }
    if (decision.eraser === true) {
      startErase(e.pointerId)
      const g = gestureRef.current
      if (g?.kind === 'erase') eraseAt(g, [e])
      return
    }
    startStroke(e.pointerId, e.pointerType, sampleOf(e.nativeEvent, box()))
  }

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    let g = gestureRef.current
    if (!g || g.pointerId !== e.pointerId) return
    // the side button pressed or let go in the middle: end what was going and start the other
    const flip = router.move(e.pointerId, { button: e.button, buttons: e.buttons })
    if (flip.changed) {
      if (g.kind === 'stroke') {
        finishStroke(g, null)
        hideLive()
        startErase(e.pointerId)
      } else {
        startStroke(e.pointerId, e.pointerType, sampleOf(e.nativeEvent, box()))
      }
      g = gestureRef.current!
    }
    // a pen reports many more positions than frames; keep them all for a smooth line
    const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? []
    const events = coalesced.length > 0 ? coalesced : [e.nativeEvent]
    if (g.kind === 'erase') {
      eraseAt(g, events)
      return
    }
    const b = box()
    for (const ev of events) extendStroke(g, sampleOf(ev, b))
    scheduleLive()
  }

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    router.up(e.pointerId)
    const g = gestureRef.current
    if (!g || g.pointerId !== e.pointerId) return
    gestureRef.current = null
    releaseFinger()
    if (g.kind === 'stroke') finishStroke(g, sampleOf(e.nativeEvent, box()))
    hideLive()
  }

  const onPointerCancel = (e: ReactPointerEvent<SVGSVGElement>) => {
    router.up(e.pointerId)
    // the browser took the pointer over (a scroll or a zoom): the stroke is not kept
    if (gestureRef.current?.pointerId === e.pointerId) cancelGesture()
  }

  return (
    <svg
      ref={svgRef}
      className="m-pdf-ink-write"
      data-testid={`pdf-ink-write-layer-${pageIndex}`}
      width={width}
      height={height}
      style={{ touchAction: fingerDraws ? 'none' : 'pan-x pan-y' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <path
        ref={liveRef}
        data-testid={`pdf-ink-live-${pageIndex}`}
        visibility="hidden"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
