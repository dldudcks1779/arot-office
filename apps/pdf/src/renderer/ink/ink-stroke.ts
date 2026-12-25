/**
 * One pen or hand-highlighter stroke of the PC ink tools, turned into the save
 * request's new-format ink (spec S5, S6, S13 "pen writing", "hand highlighter").
 *
 * Samples arrive in page view units at 100% (CSS pixels divided by the zoom), the
 * same space the draw layer uses. The handwriting engine (@genoffice/ink-engine)
 * smooths the stroke, drops points the eye cannot see, and for the fountain pen
 * builds the filled outline and the width at every point; everything is then
 * mapped to PDF user space through the page geometry, rotation included. The save
 * code runs without the engine and writes these values as they come.
 */
import { simplifyStroke, smoothStroke, straightLine, strokeOutline } from '@genoffice/ink-engine'
import { viewToPdf } from '../annotations'
import type { PageGeom } from '../annotations'
import type { DrawingInput, InkTool } from '../../shared/ipc'

export type InkDrawing = Extract<DrawingInput, { kind: 'ink' }>

/** A pointer sample: page view units at 100%, time in ms, pressure 0–1 */
export interface PenSample {
  x: number
  y: number
  t: number
  p: number
}

/** How long the pen must rest at the end of a highlighter stroke to straighten it (spec S19) */
export const HOLD_TO_STRAIGHTEN_MS = 500

/**
 * Whether the input reports real pressure. Mice and touch never do; a pen without
 * pressure reports a constant 0.5 while down (or 0), so only other values count.
 */
export function reportsPressure(pointerType: string, pressures: readonly number[]): boolean {
  if (pointerType !== 'pen') return false
  return pressures.some((p) => p > 0 && p !== 0.5)
}

/**
 * Whether the pointer rested at the stroke's end for `minMs` before lifting at `upMs`:
 * the time since it last moved farther than `tolerance` view units from the end point.
 */
export function heldAtEnd(
  samples: readonly PenSample[],
  upMs: number,
  minMs = HOLD_TO_STRAIGHTEN_MS,
  tolerance = 3,
): boolean {
  const end = samples.at(-1)
  if (!end || samples.length < 2) return false
  let restStart = end.t
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i]!
    if (Math.hypot(s.x - end.x, s.y - end.y) > tolerance) break
    restStart = s.t
  }
  return upMs - restStart >= minMs
}

/** A view-space point list [x, y, …] mapped to PDF user space */
function toPdfPath(geom: PageGeom, xy: ArrayLike<number>): number[] {
  const out: number[] = []
  for (let i = 0; i + 1 < xy.length; i += 2) out.push(...viewToPdf(geom, xy[i]!, xy[i + 1]!))
  return out
}

export interface StrokeRequest {
  tool: InkTool
  samples: readonly PenSample[]
  /** Base width in points */
  width: number
  color: [number, number, number]
  geom: PageGeom
  /** Current zoom (CSS pixels per view unit), for the smoother's pixel tuning */
  scale: number
  /** The input reported pressure (fountain pen only uses it) */
  usePressure: boolean
  /** Make the stroke one straight line (a held highlighter stroke) */
  straight?: boolean
}

/** The save request's ink for one finished stroke; null when there is nothing to draw */
export function buildInkStroke(r: StrokeRequest): InkDrawing | null {
  const finite = r.samples.filter(
    (s) => Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.t),
  )
  if (finite.length === 0 || !(r.width > 0)) return null
  const flat: number[] = []
  for (const s of finite) flat.push(s.x, s.y, s.t, Number.isFinite(s.p) ? s.p : 0.5)
  let smoothed: ArrayLike<number> = flat
  if (finite.length > 2) {
    const out = smoothStroke(flat, 'medium', 1 / Math.max(r.scale, 0.01))
    if (out.length >= 4) smoothed = out
  }

  // [x, y, pressure] per point, view space
  let xyp: number[] = []
  for (let i = 0; i + 3 < smoothed.length; i += 4)
    xyp.push(smoothed[i]!, smoothed[i + 1]!, smoothed[i + 3]!)
  if (xyp.length === 0) xyp = [finite[0]!.x, finite[0]!.y, finite[0]!.p]

  const unit = r.geom.userUnit ?? 1
  const pen = { width: r.width * unit, tool: r.tool, usePressure: r.usePressure }
  if (r.straight && xyp.length >= 6) {
    const xy: number[] = []
    for (let i = 0; i < xyp.length; i += 3) xy.push(xyp[i]!, xyp[i + 1]!)
    const line = straightLine(xy)
    if (line) xyp = [line[0], line[1], 0.5, line[2], line[3], 0.5]
  } else if (xyp.length > 6) {
    xyp = simplifyStroke(xyp, pen)
  }

  const xy: number[] = []
  for (let i = 0; i < xyp.length; i += 3) xy.push(xyp[i]!, xyp[i + 1]!)
  const path = toPdfPath(r.geom, xy)
  const drawing: InkDrawing = {
    kind: 'ink',
    pageIndex: 0,
    color: r.color,
    width: r.width,
    paths: [path],
    tool: r.tool,
  }
  if (r.tool === 'fountain') {
    // the outline is computed where the stroke was drawn (view space, the page's
    // user unit applied) and mapped point by point, so a rotated page keeps it
    const { polygon, widths } = strokeOutline(xyp, pen)
    drawing.widths = [Array.from(widths, (w) => w / unit)]
    drawing.outlines = [toPdfPath(r.geom, polygon)]
  }
  return drawing
}

/**
 * The fountain outline of a saved path, rebuilt from its per-point widths (a rewrite
 * of this app's fountain group keeps the pressure look). Widths come back as the
 * pressure that gives them on the engine's pressure curve; all in PDF space. The outline
 * runs the way a stroke just written does: a group of both can be filled as one path.
 */
export function inkOutlineFromWidths(
  path: readonly number[],
  widths: readonly number[],
  width: number,
): number[] {
  const xyp: number[] = []
  for (let i = 0, j = 0; i + 1 < path.length; i += 2, j++) {
    const w = widths[j] ?? width
    const pressure = Math.min(1, Math.max(0.05, (w / width - 0.4) / 0.6))
    xyp.push(path[i]!, path[i + 1]!, pressure)
  }
  if (xyp.length === 0) return []
  const { polygon } = strokeOutline(xyp, { width, tool: 'fountain', usePressure: true })
  // `buildInkStroke` mirrors the engine's outline (view y down, PDF y up); this one is not
  const outline: number[] = []
  for (let i = polygon.length - 2; i >= 0; i -= 2) outline.push(polygon[i]!, polygon[i + 1]!)
  return outline
}
