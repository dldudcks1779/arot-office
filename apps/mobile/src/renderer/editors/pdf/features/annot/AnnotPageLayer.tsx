// One page's annotation layer: pending markups drawn like the PC MarkupOverlay
// (PdfPage.tsx), saved markups pending deletion outlined, the live paint preview,
// note pins (pending notes drawn, saved ones as touch targets over the icon PDF.js
// paints), and — only while the highlighter tool is on — the gesture surface.
//
// Gestures keep the viewer's scrolling: the surface allows vertical panning
// (`touch-action: pan-y`), so a vertical swipe still scrolls. A finger paints by a
// sideways drag that starts on text (on a page with almost no text, also away from
// text: that drag draws a box, areaHighlight.ts); long presses are handled by the
// viewer and a second finger leaves the page to zooming. Once a paint has started,
// its touch moves stop scrolling. A mouse or pen drag from text paints in any
// direction. While dragging, the paint is previewed in the slot's look; lifting the
// finger hands it to the feature. A tap opens the markup under it (or places a memo);
// that tap's trailing click is swallowed (pressClickGuard.ts) so it cannot close what
// opened.
//
// Every press goes through the editor's shared pen router (editors/shared/penInput.ts) with
// `fingerAlwaysDraws`: a finger still paints after a pen was used, a palm that lands while
// the pen paints is swallowed without ending the paint, and a pen that comes down over a
// resting palm takes over from it.
//
// With no tool on (editing or viewing) there is no surface: the layer only listens to
// the page's presses without taking them (`listenTaps`), so scrolling, long-press
// selection, links and the viewer's double tap work as before. A quick tap on a markup
// or a linked one is handed to the feature; only when it opened something is the
// tap's trailing click swallowed.
import { useEffect, useRef, type CSSProperties, type PointerEvent } from 'react'
import {
  pdfRectToCss,
  quadToRect,
  viewToPdf,
  type LocalMarkup,
} from '../../../../../../../pdf/src/renderer/annotations'
import type { PageSavedAnnots } from '../../../../../../../pdf/src/renderer/annotation-catalog'
import type { MarkupType } from '../../../../../../../pdf/src/shared/ipc'
import { NOTE_FALLBACK_COLOR } from '../../../../../../../pdf/src/renderer/DrawLayer'
import type { EditSnapshot, PdfFeaturePage } from '../../edit/types'
import { claimFinger, fingerMakes, type PenInputRouter } from '../../../shared/penInput'
import { isSparseTextPage, startsAreaHighlight } from './areaHighlight'
import { noteRect, pageThreads } from './noteOps'
import { swallowPressClick } from './pressClickGuard'
import { caretAt, selectionQuads, type TextCaret, type TextRun } from './textRuns'

/** Finger travel (CSS px) that turns a press into a drag. */
const SLOP_PX = 8
/** Longest press (ms) still taken as a tap when no tool is on; the viewer's long press selects at 460. */
const QUIET_TAP_MS = 400
/** How far from text (CSS px) a paint may start. */
const START_REACH_PX = 14

export type AnnotSurfaceMode = 'off' | 'paint' | 'note'

/** Where a PDF-space rect of the page sits in the stage (CSS px); null when unknown. */
export type PlaceInStage = (
  rect: [number, number, number, number],
) => { readonly top: number; readonly bottom: number } | null

/** What a drag paints: text between two carets, or a box (PDF user space corners). */
export type PaintStroke =
  | { readonly kind: 'text'; readonly quads: number[][] }
  | { readonly kind: 'area'; readonly rect: [number, number, number, number] }

/** The paint drawn while dragging, in the look of the chosen slot. */
export interface AnnotPreview {
  readonly type: MarkupType
  readonly color: [number, number, number]
  readonly quads: readonly number[][]
}

export interface AnnotPageLayerProps {
  readonly page: PdfFeaturePage
  readonly edits: EditSnapshot
  readonly saved: PageSavedAnnots | undefined
  readonly runs: readonly TextRun[] | undefined
  readonly surface: AnnotSurfaceMode
  /** The editor's shared pen/finger router (palm rejection). */
  readonly router: PenInputRouter
  readonly showPins: boolean
  /** The paint being dragged on this page, if any. */
  readonly preview: AnnotPreview | null
  readonly ensureSaved: (pageIndex: number) => void
  readonly ensureRuns: (pageIndex: number) => void
  /** The drag's stroke so far (null: the drag ended without painting). */
  readonly onPaintMove: (pageIndex: number, stroke: PaintStroke | null) => void
  /** The finger lifted: paint the stroke. */
  readonly onPaintEnd: (pageIndex: number, stroke: PaintStroke) => void
  /** `sparse`: the page has almost no text (areaHighlight.ts). */
  readonly onTap: (
    pageIndex: number,
    at: [number, number],
    slack: number,
    sparse: boolean,
    place: PlaceInStage,
  ) => void
  /** Hear quick taps on the page without taking presses (no tool is on). */
  readonly listenTaps: boolean
  /** A quick tap with no tool on; returns whether it opened something. */
  readonly onQuietTap: (
    pageIndex: number,
    at: [number, number],
    slack: number,
    place: PlaceInStage,
  ) => boolean
  readonly onNoteAt: (pageIndex: number, at: [number, number]) => void
  readonly onOpenThread: (pageIndex: number, rootKey: string) => void
  readonly openNoteLabel: string
}

const rgb = (c: readonly number[], alpha?: number): string => {
  const [r, g, b] = c.map((v) => Math.round(v * 255))
  return alpha === undefined ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`
}

const SQUIGGLE_POINTS = Array.from({ length: 21 }, (_, k) => {
  const y = k % 2 === 0 ? 3 : k % 4 === 1 ? 0.7 : 5.3
  return `${k * 5},${y}`
}).join(' ')

/** Unsaved text highlights and lines (also shown in the zoom writing strip). */
export function PendingMarkups({
  markups,
  page,
  testId = 'pdf-annot-pending-markup',
}: {
  markups: readonly LocalMarkup[]
  page: PdfFeaturePage
  testId?: string
}) {
  return (
    <>
      {markups.flatMap((m) =>
        m.quads.map((q, i) => {
          const style: CSSProperties = pdfRectToCss(page.geom, quadToRect(q), page.scale)
          const bar = rgb(m.color)
          if (m.type === 'highlight') style.background = rgb(m.color, 0.4)
          else if (m.type === 'underline') style.borderBottom = `2px solid ${bar}`
          else if (m.type === 'strikeout') style.backgroundImage = `linear-gradient(${bar}, ${bar})`
          return (
            <div
              key={`${m.id}-${i}`}
              className={`m-pdf-annot-markup m-pdf-annot-${m.type}`}
              style={style}
              data-testid={testId}
              data-type={m.type}
            >
              {m.type === 'squiggly' && (
                <svg
                  className="m-pdf-annot-squiggle"
                  width="100%"
                  height="6"
                  viewBox="0 0 100 6"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <polyline
                    points={SQUIGGLE_POINTS}
                    fill="none"
                    stroke={bar}
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              )}
            </div>
          )
        }),
      )}
    </>
  )
}

interface Gesture {
  pointerId: number
  touch: boolean
  startX: number
  startY: number
  moved: boolean
  painting: boolean
  /** Caret under the press (null: the press was not on text). */
  press: TextCaret | null
  /** The press may start a box: away from text on a page with almost no text. */
  area: boolean
  /** The press in PDF user space. */
  at: [number, number]
  stroke: PaintStroke | null
  /** Ends a finger's claim (`claimFinger`). */
  release: (() => void) | null
}

export function AnnotPageLayer(props: AnnotPageLayerProps) {
  const { page, edits, saved, surface, preview, ensureSaved, ensureRuns } = props
  const { pageIndex, geom, scale, rendered } = page
  const surfaceRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const gestureRef = useRef<Gesture | null>(null)
  const latest = useRef(props)
  latest.current = props

  useEffect(() => {
    if (rendered) ensureSaved(pageIndex)
  }, [rendered, pageIndex, ensureSaved])
  useEffect(() => {
    if (rendered && surface === 'paint') ensureRuns(pageIndex)
  }, [rendered, surface, pageIndex, ensureRuns])

  // a painting touch must not scroll: only a non-passive listener can stop it
  useEffect(() => {
    const el = surfaceRef.current
    if (!el) return
    // a pen that starts on text paints in any direction; from a blank place it scrolls the page
    const onTouchStart = (e: TouchEvent) => {
      const g = gestureRef.current
      if (g && !g.touch && (g.press || g.area) && e.cancelable) e.preventDefault()
    }
    const onTouchMove = (e: TouchEvent) => {
      if (gestureRef.current?.painting && e.cancelable) e.preventDefault()
    }
    el.addEventListener('touchstart', onTouchStart, { passive: false })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
    }
  }, [surface])

  const pageSize = { width: geom.pw, height: geom.ph }

  /** The page rect → stage px, read from the page box and the stage at the moment of the tap. */
  const place: PlaceInStage = (rect) => {
    const layer = layerRef.current
    const stage = layer?.closest<HTMLElement>('.m-pdf-stage')
    if (!layer || !stage) return null
    const box = layer.getBoundingClientRect()
    const origin = stage.getBoundingClientRect()
    const css = pdfRectToCss(geom, rect, scale)
    const top = box.top - origin.top + css.top
    return { top, bottom: top + css.height }
  }
  const placeRef = useRef(place)
  placeRef.current = place

  // no tool on: hear a quick tap on the page without taking the press
  const quiet = props.listenTaps && surface === 'off'
  useEffect(() => {
    const page = layerRef.current?.parentElement
    if (!quiet || !page) return
    let press: { id: number; x: number; y: number; at: number; moved: boolean } | null = null
    const onDown = (e: globalThis.PointerEvent) => {
      if (press) {
        press = null // a second finger: zooming, not a tap
        return
      }
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, moved: false }
    }
    const onMove = (e: globalThis.PointerEvent) => {
      if (
        press?.id === e.pointerId &&
        Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP_PX
      )
        press.moved = true
    }
    const onUp = (e: globalThis.PointerEvent) => {
      const p = press
      press = null
      if (!p || p.id !== e.pointerId || p.moved || e.defaultPrevented) return
      if (e.timeStamp - p.at > QUIET_TAP_MS) return
      // buttons and links on the page (note pins, link areas) answer their own presses
      if (e.target instanceof Element && e.target.closest('button, a, [role="button"]')) return
      const box = page.getBoundingClientRect()
      const at = viewToPdf(geom, (e.clientX - box.left) / scale, (e.clientY - box.top) / scale)
      if (latest.current.onQuietTap(pageIndex, at, START_REACH_PX / scale, placeRef.current)) {
        swallowPressClick()
        // answered: a pen in view mode leaves no dot here (penDirectWrite.ts)
        e.preventDefault()
      }
    }
    const onCancel = () => {
      press = null
    }
    page.addEventListener('pointerdown', onDown)
    page.addEventListener('pointermove', onMove)
    page.addEventListener('pointerup', onUp)
    page.addEventListener('pointercancel', onCancel)
    return () => {
      page.removeEventListener('pointerdown', onDown)
      page.removeEventListener('pointermove', onMove)
      page.removeEventListener('pointerup', onUp)
      page.removeEventListener('pointercancel', onCancel)
    }
  }, [quiet, geom, scale, pageIndex])

  const toPdf = (e: PointerEvent<HTMLElement>): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect()
    return viewToPdf(geom, (e.clientX - box.left) / scale, (e.clientY - box.top) / scale)
  }

  /** The stroke from the press to `e`; the last one stays when the point finds no text. */
  const strokeTo = (g: Gesture, e: PointerEvent<HTMLDivElement>): PaintStroke | null => {
    const [x, y] = toPdf(e)
    if (g.area) return { kind: 'area', rect: [g.at[0], g.at[1], x, y] }
    const list = latest.current.runs
    const focus = list && g.press ? caretAt(list, x, y) : null
    if (!list || !g.press || !focus) return g.stroke
    const quads = selectionQuads(list, g.press, focus)
    return quads.length > 0 ? { kind: 'text', quads } : g.stroke
  }

  const dropGesture = () => {
    const g = gestureRef.current
    gestureRef.current = null
    g?.release?.()
    if (g?.painting) latest.current.onPaintMove(pageIndex, null)
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const current = gestureRef.current
    if (current && current.pointerId === e.pointerId) return
    const decision = props.router.down(e.pointerId, e.pointerType, { fingerAlwaysDraws: true })
    // a pen over a resting palm, or a second finger (a zoom): the gesture so far is dropped
    if (decision.abortLive) dropGesture()
    // a second finger: the page is the viewer's to zoom and pan
    if (decision.route === 'pass') return
    if (decision.route === 'block') {
      // a palm while the pen is down: swallowed, the pen's paint goes on
      e.preventDefault()
      return
    }
    if (gestureRef.current) dropGesture()
    const touch = e.pointerType === 'touch'
    // a second finger may land on another page, or between two: the paint goes all the same
    // (a finger scrolls here too, until a sideways drag paints)
    const release = touch ? claimFinger(e.pointerId, dropGesture, false) : null
    if (touch && !release) return
    const at = toPdf(e)
    const list = latest.current.runs
    const reach = START_REACH_PX / scale
    const press = surface === 'paint' && list ? caretAt(list, at[0], at[1], reach) : null
    const area =
      surface === 'paint' && list !== undefined && press === null
        ? startsAreaHighlight(list, pageSize, at, reach)
        : false
    gestureRef.current = {
      pointerId: e.pointerId,
      touch,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      painting: false,
      press,
      area,
      at,
      stroke: null,
      release,
    }
    if ((press || area) && !touch) {
      // a mouse or pen keeps the drag even when it leaves the page
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId)
      } catch {
        // a pointer the browser no longer tracks: the drag still works without capture
      }
    }
  }

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current
    if (!g || g.pointerId !== e.pointerId || e.defaultPrevented) return
    const dx = e.clientX - g.startX
    const dy = e.clientY - g.startY
    if (!g.moved && Math.hypot(dx, dy) > SLOP_PX) {
      g.moved = true
      // a mouse or pen drag from text (or a box start) paints; for a finger only a
      // sideways one does, anything else is left to the scroller
      if ((g.press || g.area) && (!g.touch || Math.abs(dx) > Math.abs(dy))) {
        g.painting = true
        if (g.touch) fingerMakes(g.pointerId)
      }
    }
    if (!g.painting) return
    g.stroke = strokeTo(g, e)
    latest.current.onPaintMove(pageIndex, g.stroke)
  }

  const finish = (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    props.router.up(e.pointerId)
    const g = gestureRef.current
    if (!g || g.pointerId !== e.pointerId) return
    gestureRef.current = null
    g.release?.()
    const current = latest.current
    if (g.painting) {
      const stroke = cancelled || e.defaultPrevented ? null : strokeTo(g, e)
      if (stroke) current.onPaintEnd(pageIndex, stroke)
      else current.onPaintMove(pageIndex, null)
      return
    }
    if (cancelled || g.moved || e.defaultPrevented) return
    const at = toPdf(e)
    // what this tap opens mounts under the finger: its own trailing click must not close it
    swallowPressClick()
    if (surface === 'note') {
      current.onNoteAt(pageIndex, at)
      return
    }
    const list = current.runs
    current.onTap(
      pageIndex,
      at,
      START_REACH_PX / scale,
      list !== undefined && isSparseTextPage(list, pageSize),
      place,
    )
  }

  // a saved markup the next save removes is left out of the page bitmap
  // (hiddenAnnotIdsByPage, spec S12 "who draws"): nothing to draw for it here
  const roots = props.showPins ? pageThreads(edits, pageIndex, saved?.notes ?? []) : []

  return (
    <div ref={layerRef} className="m-pdf-annot-layer" data-testid={`pdf-annot-layer-${pageIndex}`}>
      <PendingMarkups
        markups={edits.markups.filter((m) => m.pageIndex === pageIndex)}
        page={page}
      />
      {preview && (
        <PendingMarkups
          markups={[{ id: 'preview', pageIndex, ...preview, quads: [...preview.quads] }]}
          page={page}
          testId="pdf-annot-preview"
        />
      )}
      {surface !== 'off' && (
        <div
          ref={surfaceRef}
          className="m-pdf-annot-surface"
          data-mode={surface}
          data-runs={props.runs ? 'ready' : undefined}
          data-testid={`pdf-annot-surface-${pageIndex}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => finish(e, false)}
          onPointerCancel={(e) => finish(e, true)}
        />
      )}
      {roots.map((root) => {
        const box = pdfRectToCss(geom, noteRect(root.at), scale)
        const pending = root.saved === null
        return (
          <button
            key={root.key}
            type="button"
            className="m-pdf-annot-pin"
            style={{ left: box.left + box.width / 2, top: box.top + box.height / 2 }}
            aria-label={props.openNoteLabel}
            data-testid={`pdf-annot-pin-${root.key}`}
            onClick={() => props.onOpenThread(pageIndex, root.key)}
          >
            {pending && (
              <span
                className="m-pdf-annot-pin-face"
                style={{
                  width: box.width,
                  height: box.height,
                  background: rgb(root.color ?? NOTE_FALLBACK_COLOR),
                }}
              />
            )}
          </button>
        )
      })}
    </div>
  )
}
