import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  WHEEL_IDLE_RESET_MS,
  WHEEL_TURN_COOLDOWN_MS,
  WHEEL_TURN_THRESHOLD_PX,
  createWheelTurnAccumulator,
  dominantTurnDelta,
  normalizeWheelDelta,
} from '../../wheelScroll'

/** Sideways travel (px) that turns the slide. */
const SWIPE_PX = 48
/** Movement (px) below which a touch is a tap. */
const TAP_SLOP_PX = 10
const MAX_ZOOM = 4
/** Zoom at or under this counts as back at 1×. */
const ZOOM_SNAP = 1.02

export interface SlideView {
  readonly zoom: number
  readonly x: number
  readonly y: number
}

const UNZOOMED: SlideView = { zoom: 1, x: 0, y: 0 }

/**
 * How a single pointer (and wheel slide-turning) behaves on the stage:
 * - `'navigate'`: swipe/tap/wheel turns slides at 1×; dragging or wheel pans while zoomed (default).
 * - `'swipe-pan'`: swipe turns slides at 1× and dragging/wheel pans while zoomed, but edge taps
 *   and wheel slide-turning are off (stylus ink mode: prevents accidental turns while inking).
 * - `'none'`: single-pointer gestures are left to the ink layer and wheel slide-turning is off;
 *   two fingers still pinch/pan and wheel still pans while zoomed.
 */
export type SlideSinglePointerMode = 'navigate' | 'swipe-pan' | 'none'

export interface SlideGestureOptions {
  /** Two-finger zoom/pan and, while zoomed, dragging to pan (the reading view; not the show) */
  readonly zoomable: boolean
  /**
   * Where a tap turns: 'edges' (left quarter back, right quarter on) or 'anywhere' (left
   * third back, the rest on — the show)
   */
  readonly tapZones: 'edges' | 'anywhere'
  /** Single-pointer handling on the stage (defaults to `'navigate'`). */
  readonly singlePointer?: SlideSinglePointerMode
  /** The screen language runs from the right: left and right swap. */
  readonly rtl: boolean
  /** A pen is writing right now: other touches (a resting palm) neither turn nor zoom. */
  readonly penDown?: () => boolean
  readonly onNext: () => void
  readonly onPrev: () => void
  /** Two fingers are zooming / no longer are. */
  readonly onZooming?: (on: boolean) => void
  /** Size of the slide on screen, to keep a pan inside it */
  readonly slideWidth: number
  readonly slideHeight: number
  /** A change (the slide index) goes back to 1× */
  readonly resetKey: unknown
}

export interface SlideGestures {
  readonly view: SlideView
  readonly stageRef: (node: HTMLElement | null) => void
  readonly handlers: {
    onPointerDown(e: PointerEvent<HTMLElement>): void
    onPointerMove(e: PointerEvent<HTMLElement>): void
    onPointerUp(e: PointerEvent<HTMLElement>): void
    onPointerCancel(e: PointerEvent<HTMLElement>): void
  }
}

interface Point {
  readonly x: number
  readonly y: number
}

interface PinchState {
  readonly dist: number
  readonly zoom: number
  readonly midX: number
  readonly midY: number
  readonly x: number
  readonly y: number
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y)

/** What a left or right arrow key does to the slides; 0 for another key. */
export function arrowKeyStep(key: string, rtl: boolean): 1 | -1 | 0 {
  if (key === 'ArrowRight') return rtl ? -1 : 1
  if (key === 'ArrowLeft') return rtl ? 1 : -1
  return 0
}

/**
 * Swipe and tap to turn slides; two-finger pinch to zoom and pan simultaneously, and while
 * zoomed a one-finger drag pans instead of turning (unless singlePointer is `'none'`).
 */
export function useSlideGestures(options: SlideGestureOptions): SlideGestures {
  const [view, setView] = useState<SlideView>(UNZOOMED)
  const viewRef = useRef(view)
  viewRef.current = view
  const optionsRef = useRef(options)
  optionsRef.current = options

  const pointers = useRef(new Map<number, Point>())
  // the gesture since the first finger went down
  const gesture = useRef<{ start: Point; moved: boolean; multi: boolean } | null>(null)
  const pinch = useRef<PinchState | null>(null)
  const pan = useRef<{ from: Point; x: number; y: number } | null>(null)
  const wheelTurn = useRef(
    createWheelTurnAccumulator({
      threshold: WHEEL_TURN_THRESHOLD_PX,
      idleResetMs: WHEEL_IDLE_RESET_MS,
      cooldownMs: WHEEL_TURN_COOLDOWN_MS,
    }),
  )
  const [stageEl, setStageEl] = useState<HTMLElement | null>(null)
  const stageRef = useCallback((node: HTMLElement | null) => {
    setStageEl(node)
  }, [])

  const setPinch = (next: PinchState | null) => {
    if (!!next !== !!pinch.current) optionsRef.current.onZooming?.(next !== null)
    pinch.current = next
  }

  useEffect(
    () => () => {
      if (pinch.current) optionsRef.current.onZooming?.(false)
      pinch.current = null
    },
    [],
  )

  // Ensure pointers released outside the stage (e.g. during singlePointer='none') never stick
  useEffect(() => {
    const release = (e: globalThis.PointerEvent) => {
      if (!pointers.current.has(e.pointerId)) return
      pointers.current.delete(e.pointerId)
      if (pointers.current.size < 2 && pinch.current) setPinch(null)
      if (pointers.current.size === 0) {
        gesture.current = null
        pan.current = null
      }
    }
    window.addEventListener('pointerup', release, false)
    window.addEventListener('pointercancel', release, false)
    return () => {
      window.removeEventListener('pointerup', release, false)
      window.removeEventListener('pointercancel', release, false)
    }
  }, [])

  useEffect(() => {
    setView(UNZOOMED)
    wheelTurn.current.reset({ keepCooldown: true })
  }, [options.resetKey])

  const clampPan = (zoom: number, x: number, y: number): SlideView => {
    const { slideWidth, slideHeight } = optionsRef.current
    const maxX = ((zoom - 1) * slideWidth) / 2
    const maxY = ((zoom - 1) * slideHeight) / 2
    return {
      zoom,
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    }
  }

  const singleMode = (): SlideSinglePointerMode => optionsRef.current.singlePointer ?? 'navigate'

  useEffect(() => {
    if (!stageEl) return
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return
      const { dx, dy } = normalizeWheelDelta(e, {
        width: stageEl.clientWidth,
        height: stageEl.clientHeight,
      })
      if (dx === 0 && dy === 0) return
      e.preventDefault()
      const current = viewRef.current
      if (current.zoom > ZOOM_SNAP) {
        setView(clampPan(current.zoom, current.x - dx, current.y - dy))
        return
      }
      // In ink modes (pen/highlighter/eraser), wheel must not turn slides.
      if (singleMode() !== 'navigate') {
        wheelTurn.current.reset()
        return
      }
      const { onNext, onPrev, rtl } = optionsRef.current
      const step = wheelTurn.current.feed(dominantTurnDelta(dx, dy, rtl), performance.now())
      if (step > 0) onNext()
      else if (step < 0) onPrev()
    }
    stageEl.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      stageEl.removeEventListener('wheel', onWheel)
    }
  }, [stageEl])

  const point = (e: PointerEvent<HTMLElement>): Point => ({ x: e.clientX, y: e.clientY })

  const startPan = (from: Point) => {
    pan.current = { from, x: viewRef.current.x, y: viewRef.current.y }
  }

  /** A palm on the stage while a pen writes: what it began is dropped, for good. */
  const isPalm = (e: PointerEvent<HTMLElement>): boolean => {
    if (e.pointerType !== 'touch' || !optionsRef.current.penDown?.()) return false
    pointers.current.clear()
    gesture.current = null
    pan.current = null
    setPinch(null)
    return true
  }

  const end = (e: PointerEvent<HTMLElement>, cancelled: boolean) => {
    if (isPalm(e)) return
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.delete(e.pointerId)
    const left = [...pointers.current.values()]
    const mode = singleMode()
    if (left.length === 1) {
      // a pinch ended with one finger still down: pan only when single-pointer gestures are active
      setPinch(null)
      if (mode !== 'none') startPan(left[0]!)
      else pan.current = null
      return
    }
    if (left.length > 0) return
    const g = gesture.current
    gesture.current = null
    setPinch(null)
    pan.current = null
    if (mode === 'none' || !g || cancelled || g.multi || viewRef.current.zoom > ZOOM_SNAP) return
    const { onNext, onPrev, tapZones, rtl } = optionsRef.current
    const dx = e.clientX - g.start.x
    const dy = e.clientY - g.start.y
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0 !== rtl) onNext()
      else onPrev()
      return
    }
    if (g.moved || mode === 'swipe-pan') return
    const rect = e.currentTarget.getBoundingClientRect()
    const fromLeft = rect.width > 0 ? (g.start.x - rect.left) / rect.width : 0.5
    // from the side the slides start on
    const rel = rtl ? 1 - fromLeft : fromLeft
    if (tapZones === 'anywhere') {
      if (rel < 1 / 3) onPrev()
      else onNext()
    } else if (rel < 0.25) onPrev()
    else if (rel > 0.75) onNext()
  }

  return {
    view,
    stageRef,
    handlers: {
      onPointerDown(e) {
        if (isPalm(e)) return
        const p = point(e)
        const mode = singleMode()
        pointers.current.set(e.pointerId, p)
        // Only capture single pointers when the stage handles them; in finger-drawing mode
        // the ink layer captures finger 1 while still letting two fingers engage pinch/pan.
        if (mode !== 'none' || pointers.current.size >= 2) {
          e.currentTarget.setPointerCapture?.(e.pointerId)
        }
        if (pointers.current.size === 1) {
          gesture.current = { start: p, moved: false, multi: false }
          if (mode !== 'none') startPan(p)
          else pan.current = null
          return
        }
        if (gesture.current) gesture.current.multi = true
        if (pointers.current.size === 2 && optionsRef.current.zoomable) {
          const [a, b] = [...pointers.current.values()]
          setPinch({
            dist: Math.max(1, distance(a!, b!)),
            zoom: viewRef.current.zoom,
            midX: (a!.x + b!.x) / 2,
            midY: (a!.y + b!.y) / 2,
            x: viewRef.current.x,
            y: viewRef.current.y,
          })
          pan.current = null
        }
      },
      onPointerMove(e) {
        if (!pointers.current.has(e.pointerId) || isPalm(e)) return
        const p = point(e)
        pointers.current.set(e.pointerId, p)
        const g = gesture.current
        if (g && distance(p, g.start) > TAP_SLOP_PX) g.moved = true
        if (pinch.current && pointers.current.size >= 2) {
          const [a, b] = [...pointers.current.values()]
          const zoom = Math.min(
            MAX_ZOOM,
            Math.max(1, (pinch.current.zoom * distance(a!, b!)) / pinch.current.dist),
          )
          const midX = (a!.x + b!.x) / 2
          const midY = (a!.y + b!.y) / 2
          const nextX = pinch.current.x + (midX - pinch.current.midX)
          const nextY = pinch.current.y + (midY - pinch.current.midY)
          setView(zoom <= ZOOM_SNAP ? UNZOOMED : clampPan(zoom, nextX, nextY))
          return
        }
        if (singleMode() === 'none') return
        const from = pan.current
        if (pointers.current.size === 1 && from && viewRef.current.zoom > ZOOM_SNAP) {
          setView(
            clampPan(viewRef.current.zoom, from.x + p.x - from.from.x, from.y + p.y - from.from.y),
          )
        }
      },
      onPointerUp: (e) => end(e, false),
      onPointerCancel: (e) => end(e, true),
    },
  }
}
