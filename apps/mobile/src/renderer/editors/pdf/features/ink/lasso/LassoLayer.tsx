// The lasso's surface on one page while [Lasso] is on (spec S8, approved layout picture 08).
//
// - A pen (and the finger, by the pen/finger rule of penInput.ts) draws the loop; on lift the loop
//   picks what lies mostly inside it. A tap without a loop drops the selection (and offers [Paste]
//   there when something was copied).
// - The picked things get a frame: dragging inside it moves them, the eight handles resize them
//   (corners keep the proportions, edges stretch one way), and the round handle under it turns
//   them. Fingers may drag the frame and its handles too (they never draw the loop unless "draw
//   with finger" is on). While dragging, a thin copy of the picked things follows the pointer;
//   on lift the change is written as one undo step and the frame settles on the result.
// - A finger may be the first of two (a scroll, a zoom, an undo tap): a finger's drag counts only
//   once it moved further than such a tap allows, and a second finger ends whatever it began.
// - The loop is drawn by updating one SVG path in place, never a React render per pointer move.
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { pdfToView } from '../../../../../../../../pdf/src/renderer/annotations'
import { cssRgb } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import type { PdfFeaturePage } from '../../../edit/types'
import { claimFinger, FINGER_SLOP_PX, type PenInputRouter } from '../../../../shared/penInput'
import type { LassoMenuAnchor } from './LassoMenu'
import {
  IDENTITY,
  applyAffine,
  keepOnPage,
  rotationAbout,
  scalingAbout,
  translation,
  type Affine,
  type LassoSelection,
  type ViewBox,
} from './lassoModel'

/** Space between the picked things and their frame (CSS px). Tunable. */
const FRAME_PAD_PX = 6
/** Shown size of a resize handle, and its touch target radius (CSS px; 48 px target). */
const HANDLE_PX = 10
const HANDLE_HIT_PX = 24
/** How far the rotate handle stands from the frame (CSS px). Tunable. */
const ROTATE_OFFSET_PX = 32
/** A loop shorter than this (CSS px across) is a tap. */
const TAP_PX = 8
/** A turn this close to a quarter turn snaps to it (degrees). Tunable. */
const ROTATE_SNAP_DEG = 4
/** Smallest scale a resize leaves. */
const MIN_SCALE = 0.1

type Handle = readonly [hx: -1 | 0 | 1, hy: -1 | 0 | 1]

const HANDLES: readonly Handle[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
]

type Gesture =
  | { readonly kind: 'loop'; readonly pointerId: number; readonly points: number[] }
  | {
      readonly kind: 'move'
      readonly pointerId: number
      readonly start: readonly [number, number]
      readonly box: ViewBox
    }
  | {
      readonly kind: 'rotate'
      readonly pointerId: number
      readonly start: readonly [number, number]
      readonly box: ViewBox
    }
  | {
      readonly kind: 'scale'
      readonly pointerId: number
      readonly start: readonly [number, number]
      readonly box: ViewBox
      readonly handle: Handle
    }

/** One picked thing drawn as a thin outline while dragging (page view units). */
interface GhostPath {
  readonly points: readonly number[]
  readonly closed: boolean
  readonly color: string
  readonly width: number
  readonly box: boolean
}

export interface LassoLayerProps {
  readonly page: PdfFeaturePage
  readonly fingerDraws: boolean
  readonly router: PenInputRouter
  /** What is picked on this page, null when nothing is. */
  readonly selection: LassoSelection | null
  /** The picked things' bounds (page view units). */
  readonly bounds: ViewBox | null
  /** No text box is picked: the rotate handle shows. */
  readonly canRotate: boolean
  /** Where [Paste] alone was offered on this page (page view units), if it was. */
  readonly pasteAt: readonly [number, number] | null
  /** The menu, given where it must stay clear of; null shows none. */
  readonly renderMenu: ((anchor: LassoMenuAnchor) => ReactNode) | null
  readonly labels: { readonly frame: string; readonly resize: string; readonly rotate: string }
  readonly onLoop: (pageIndex: number, loop: number[]) => void
  readonly onTap: (pageIndex: number, at: [number, number]) => void
  readonly onTransform: (pageIndex: number, m: Affine) => void
}

const snapAngle = (rad: number): number => {
  const quarter = Math.PI / 2
  const nearest = Math.round(rad / quarter) * quarter
  return Math.abs(rad - nearest) < (ROTATE_SNAP_DEG * Math.PI) / 180 ? nearest : rad
}

/** The transform a drag of the frame makes, from `start` to `p` (page view units). */
export function gestureTransform(g: Gesture, p: readonly [number, number]): Affine {
  if (g.kind === 'loop') return IDENTITY
  if (g.kind === 'move') return translation(p[0] - g.start[0], p[1] - g.start[1])
  const { box } = g
  const cx = (box.x0 + box.x1) / 2
  const cy = (box.y0 + box.y1) / 2
  if (g.kind === 'rotate') {
    const a0 = Math.atan2(g.start[1] - cy, g.start[0] - cx)
    const a1 = Math.atan2(p[1] - cy, p[0] - cx)
    return rotationAbout(cx, cy, snapAngle(a1 - a0))
  }
  const [hx, hy] = g.handle
  const ax = hx < 0 ? box.x1 : box.x0
  const ay = hy < 0 ? box.y1 : box.y0
  const px = hx < 0 ? box.x0 : box.x1
  const py = hy < 0 ? box.y0 : box.y1
  const ratio = (cur: number, anchor: number, handle: number) =>
    Math.abs(handle - anchor) < 1e-9 ? 1 : Math.max(MIN_SCALE, (cur - anchor) / (handle - anchor))
  if (hx !== 0 && hy !== 0) {
    // a corner keeps the proportions: the drag projected on the frame's diagonal
    const vx = px - ax
    const vy = py - ay
    const len = vx * vx + vy * vy
    const s = len < 1e-9 ? 1 : Math.max(MIN_SCALE, ((p[0] - ax) * vx + (p[1] - ay) * vy) / len)
    return scalingAbout(ax, ay, s, s)
  }
  return scalingAbout(
    ax,
    ay,
    hx === 0 ? 1 : ratio(p[0], ax, px),
    hy === 0 ? 1 : ratio(p[1], ay, py),
  )
}

function ghostPaths(sel: LassoSelection, page: PdfFeaturePage): GhostPath[] {
  const unit = page.geom.userUnit ?? 1
  const out: GhostPath[] = []
  for (const s of sel.strokes) {
    for (const line of [s.points, ...(s.heads ?? [])]) {
      const pts: number[] = []
      for (let i = 0; i + 1 < line.length; i += 2)
        pts.push(...pdfToView(page.geom, line[i]!, line[i + 1]!))
      out.push({
        points: pts,
        closed: false,
        color: cssRgb((s.unstroked && s.fill) || s.color),
        width: s.width * unit,
        box: false,
      })
    }
  }
  for (const b of sel.boxes) {
    const [x0, y0] = pdfToView(page.geom, b.rect[0], b.rect[1])
    const [x1, y1] = pdfToView(page.geom, b.rect[2], b.rect[3])
    out.push({
      points: [x0, y0, x1, y0, x1, y1, x0, y1],
      closed: true,
      color: cssRgb(b.style.color),
      width: 1,
      box: true,
    })
  }
  return out
}

/** A drag of the frame, or a loop, with what a finger's press needs besides. */
interface Press {
  readonly gesture: Gesture
  readonly clientX: number
  readonly clientY: number
  /** It counts as a drag: a pen's at once, a finger's once it moved past the slop. */
  dragged: boolean
  /** Ends a finger's claim (`claimFinger`). */
  readonly release: (() => void) | null
}

export function LassoLayer(props: LassoLayerProps) {
  const { page, router, fingerDraws, selection, bounds, canRotate } = props
  const { pageIndex, width, height, scale } = page
  const svgRef = useRef<SVGSVGElement | null>(null)
  const loopRef = useRef<SVGPathElement | null>(null)
  const pressRef = useRef<Press | null>(null)
  const [preview, setPreview] = useState<Affine | null>(null)
  // the latest props for pointer handlers that outlive a render
  const propsRef = useRef(props)
  useLayoutEffect(() => {
    propsRef.current = props
  })

  // While a pen is down, no touch on this layer may scroll or zoom (a resting palm).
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

  const pad = FRAME_PAD_PX / Math.max(scale, 0.01)
  const frame: ViewBox | null = bounds
    ? { x0: bounds.x0 - pad, y0: bounds.y0 - pad, x1: bounds.x1 + pad, y1: bounds.y1 + pad }
    : null
  const dragging = preview !== null
  // the ghost outlines are built once per drag, then only moved by the preview transform
  const ghosts = useMemo(
    () => (selection && dragging ? ghostPaths(selection, page) : []),
    [selection, dragging, page],
  )

  const viewPoint = (e: { clientX: number; clientY: number }): [number, number] => {
    const b = svgRef.current!.getBoundingClientRect()
    const s = Math.max(propsRef.current.page.scale, 0.01)
    return [(e.clientX - b.left) / s, (e.clientY - b.top) / s]
  }

  const paintLoop = (points: readonly number[] | null) => {
    const el = loopRef.current
    if (!el) return
    if (!points || points.length < 2) {
      el.setAttribute('d', '')
      el.setAttribute('visibility', 'hidden')
      return
    }
    const s = propsRef.current.page.scale
    const parts: string[] = []
    for (let i = 0; i + 1 < points.length; i += 2)
      parts.push(`${points[i]! * s} ${points[i + 1]! * s}`)
    el.setAttribute('d', `M${parts.join(' L')}`)
    el.setAttribute('visibility', 'visible')
  }

  const end = () => {
    pressRef.current?.release?.()
    pressRef.current = null
    paintLoop(null)
    setPreview(null)
  }
  useEffect(() => () => pressRef.current?.release?.(), [])

  /** Starts a press; false when the finger is not alone on the pages. */
  const begin = (e: ReactPointerEvent<SVGSVGElement>, gesture: Gesture): boolean => {
    const finger = e.pointerType === 'touch'
    const release = finger ? claimFinger(e.pointerId, end) : null
    if (finger && !release) return false
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId)
    } catch {
      // a pointer the browser no longer tracks: the drag still works without capture
    }
    const { clientX, clientY } = e
    pressRef.current = { gesture, clientX, clientY, dragged: !finger, release }
    return true
  }

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.pointerType !== 'touch' && e.button !== 0) return
    const role = (e.target as Element).closest?.('[data-lasso]')?.getAttribute('data-lasso')
    const decision = router.down(e.pointerId, e.pointerType, {
      button: e.button,
      buttons: e.buttons,
    })
    if (decision.abortLive && pressRef.current) end()
    const box = frame
    if (role && box) {
      // the frame and its handles answer pen and finger alike (not a palm under a pen)
      if (decision.route === 'block' || pressRef.current) return
      e.preventDefault()
      e.stopPropagation()
      const from = { pointerId: e.pointerId, start: viewPoint(e), box }
      let gesture: Gesture
      if (role === 'move' || role === 'rotate') {
        gesture = { kind: role, ...from }
      } else {
        const [, hx, hy] = role.split(':').map(Number) as [number, -1 | 0 | 1, -1 | 0 | 1]
        gesture = { kind: 'scale', ...from, handle: [hx, hy] }
      }
      if (begin(e, gesture)) setPreview(IDENTITY)
      return
    }
    if (decision.route === 'pass') return
    e.preventDefault()
    // a palm under the pen, or the pen's side button: the lasso does nothing with them
    if (decision.route === 'block' || decision.eraser === true) return
    const loop: Gesture = { kind: 'loop', pointerId: e.pointerId, points: viewPoint(e) }
    if (begin(e, loop)) paintLoop(loop.points)
  }

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const press = pressRef.current
    const g = press?.gesture
    if (!press || !g || g.pointerId !== e.pointerId) return
    if (g.kind === 'loop') {
      const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? []
      for (const ev of coalesced.length > 0 ? coalesced : [e.nativeEvent])
        g.points.push(...viewPoint(ev))
      paintLoop(g.points)
      return
    }
    if (Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) > FINGER_SLOP_PX)
      press.dragged = true
    if (!press.dragged) return
    const { bounds: picked, page: on } = propsRef.current
    setPreview(keepOnPage(gestureTransform(g, viewPoint(e)), picked, on.geom))
  }

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    router.up(e.pointerId)
    const press = pressRef.current
    const g = press?.gesture
    if (!press || !g || g.pointerId !== e.pointerId) return
    const p = propsRef.current
    if (g.kind === 'loop') {
      const pts = g.points
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
      for (let i = 0; i + 1 < pts.length; i += 2) {
        x0 = Math.min(x0, pts[i]!)
        x1 = Math.max(x1, pts[i]!)
        y0 = Math.min(y0, pts[i + 1]!)
        y1 = Math.max(y1, pts[i + 1]!)
      }
      end()
      const across = Math.hypot(x1 - x0, y1 - y0) * p.page.scale
      if (across < TAP_PX) p.onTap(pageIndex, [pts[0]!, pts[1]!])
      else p.onLoop(pageIndex, pts)
      return
    }
    const m = gestureTransform(g, viewPoint(e))
    end()
    if (press.dragged) p.onTransform(pageIndex, m)
  }

  const onPointerCancel = (e: ReactPointerEvent<SVGSVGElement>) => {
    router.up(e.pointerId)
    // the browser took the pointer over (a scroll or a zoom): nothing is kept
    if (pressRef.current?.gesture.pointerId === e.pointerId) end()
  }

  // ── drawing ───────────────────────────────────────────────────────────────

  const m = preview ?? IDENTITY
  const css = (x: number, y: number): [number, number] => {
    const [tx, ty] = applyAffine(m, x, y)
    return [tx * scale, ty * scale]
  }
  const poly = (pts: readonly number[], closed: boolean) => {
    const parts: string[] = []
    for (let i = 0; i + 1 < pts.length; i += 2) parts.push(css(pts[i]!, pts[i + 1]!).join(' '))
    if (parts.length === 1) parts.push(parts[0]!)
    return parts.length > 0 ? `M${parts.join(' L')}${closed ? ' Z' : ''}` : ''
  }

  let frameNode: ReactNode = null
  let anchor: LassoMenuAnchor | null = null
  if (frame && selection) {
    const corners = [frame.x0, frame.y0, frame.x1, frame.y0, frame.x1, frame.y1, frame.x0, frame.y1]
    const [l, t, r, b] = [frame.x0 * scale, frame.y0 * scale, frame.x1 * scale, frame.y1 * scale]
    const rotateBelow = b + ROTATE_OFFSET_PX + HANDLE_PX <= height
    const rotateY = rotateBelow ? b + ROTATE_OFFSET_PX : t - ROTATE_OFFSET_PX
    const cx = (l + r) / 2
    anchor = {
      left: l,
      top: canRotate && !rotateBelow ? rotateY - HANDLE_PX : t,
      right: r,
      bottom: canRotate && rotateBelow ? rotateY + HANDLE_PX : b,
    }
    frameNode = (
      <g data-testid={`pdf-ink-lasso-frame-${pageIndex}`}>
        {ghosts.map((gp, i) => (
          <path
            key={i}
            className="m-pdf-lasso-ghost"
            d={poly(gp.points, gp.closed)}
            stroke={gp.color}
            strokeWidth={Math.max(1, gp.width * scale)}
            strokeDasharray={gp.box ? '4 3' : undefined}
            fill="none"
          />
        ))}
        <path className="m-pdf-lasso-frame" d={poly(corners, true)} />
        <rect
          data-lasso="move"
          className="m-pdf-lasso-body"
          x={l}
          y={t}
          width={Math.max(1, r - l)}
          height={Math.max(1, b - t)}
          role="button"
          aria-label={props.labels.frame}
          data-testid={`pdf-ink-lasso-body-${pageIndex}`}
        />
        {!dragging &&
          HANDLES.map(([hx, hy]) => {
            const x = hx < 0 ? l : hx > 0 ? r : cx
            const y = hy < 0 ? t : hy > 0 ? b : (t + b) / 2
            return (
              <g
                key={`${hx}:${hy}`}
                data-lasso={`h:${hx}:${hy}`}
                className="m-pdf-lasso-handle-hit"
                role="button"
                aria-label={props.labels.resize}
                data-testid={`pdf-ink-lasso-handle-${hx}-${hy}`}
              >
                <circle cx={x} cy={y} r={HANDLE_HIT_PX} className="m-pdf-lasso-hit" />
                <rect
                  x={x - HANDLE_PX / 2}
                  y={y - HANDLE_PX / 2}
                  width={HANDLE_PX}
                  height={HANDLE_PX}
                  className="m-pdf-lasso-handle"
                />
              </g>
            )
          })}
        {!dragging && canRotate && (
          <g
            data-lasso="rotate"
            role="button"
            aria-label={props.labels.rotate}
            data-testid={`pdf-ink-lasso-rotate-${pageIndex}`}
          >
            <path
              className="m-pdf-lasso-frame"
              d={`M${cx} ${rotateBelow ? b : t} L${cx} ${rotateY}`}
            />
            <circle cx={cx} cy={rotateY} r={HANDLE_HIT_PX} className="m-pdf-lasso-hit" />
            <circle cx={cx} cy={rotateY} r={HANDLE_PX} className="m-pdf-lasso-handle" />
          </g>
        )}
      </g>
    )
  } else if (props.pasteAt) {
    const [x, y] = [props.pasteAt[0] * scale, props.pasteAt[1] * scale]
    anchor = { left: x, top: y, right: x, bottom: y }
  }

  return (
    <>
      <svg
        ref={svgRef}
        className="m-pdf-ink-write m-pdf-lasso-layer"
        data-testid={`pdf-ink-lasso-layer-${pageIndex}`}
        width={width}
        height={height}
        style={{ touchAction: fingerDraws ? 'none' : 'pan-x pan-y' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        {frameNode}
        <path
          ref={loopRef}
          className="m-pdf-lasso-loop"
          data-testid={`pdf-ink-lasso-loop-${pageIndex}`}
          visibility="hidden"
        />
      </svg>
      {anchor && preview === null && props.renderMenu?.(anchor)}
    </>
  )
}
