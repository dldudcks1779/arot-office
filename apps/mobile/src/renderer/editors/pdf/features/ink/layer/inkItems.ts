// The stroke list of one page (spec S12): every pen stroke and shape the ink tools can reach,
// pending (this session's drawings) and saved (read from the file, T9), one item per stroke. The
// drawing layer paints from it, and the eraser and the lasso (T13, T14) pick from it.
//
// Who paints an item (spec S12 "who draws"):
// - `canvas`: this app's ink layer — pending pen strokes, and saved annotations moved in place
//   (PDF.js leaves those out of the page bitmap, hidden-annots.ts).
// - `svg`: the shape layer (features/draw/DrawPageLayer.tsx) — pending shapes.
// - `page`: the PDF.js page bitmap — saved annotations nobody touched.
// Saved annotations a pending delete or rewrite holds are not listed: they are gone, and what
// replaces a rewritten one is a pending drawing.
//
// Items are cached per drawing or annotation object, so the same stroke is the same object from
// render to render: the page canvas paints only what is new (spec S5 "performance").
import type { InkTarget, XY } from '@genoffice/ink-engine'
import type { LocalDrawing } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import {
  isSavedDrawnAnnot,
  savedAnnotKey,
  type LocalAnnotDelete,
  type LocalAnnotMove,
} from '../../../../../../../../pdf/src/renderer/edit-state'
import type { DrawingInput, InkTool } from '../../../../../../../../pdf/src/shared/ipc'
import {
  rewriteInkTool,
  type SavedEditableAnnot,
  type SavedShapeRead,
} from '../../../../../../../../pdf/src/shared/saved-annots'
import type { Rgb } from '../../draw/drawGeometry'

/** Who paints a stroke (see the file head). */
export type InkStrokePainter = 'canvas' | 'svg' | 'page'

/** One stroke of a page. Coordinates are PDF user space of the page as stored (y up). */
export interface InkStrokeItem {
  /** Stable within the session: `d:<drawing id>/<path>` or `s:<objNum>:<type>/<path>`. */
  readonly key: string
  readonly pageIndex: number
  readonly source: 'pending' | 'saved'
  /** The pending drawing's id (`removeDrawing`, `moveDrawing`). */
  readonly drawingId?: string
  /** The saved annotation as read (`deleteSavedAnnot`, `rewriteSavedAnnot`, `moveSavedAnnot`). */
  readonly saved?: SavedEditableAnnot
  /** Which path of the drawing or annotation (an Ink holds several). */
  readonly pathIndex: number
  /** A pen or highlighter stroke, or a shape outline (rectangle, ellipse, line, polygon). */
  readonly kind: 'ink' | 'shape'
  /** The centre line [x, y, …], a pending move or an in-place move applied; closed shapes repeat the first point. */
  readonly points: readonly number[]
  /** Base width, PDF points. */
  readonly width: number
  /** Fountain pen: the width at each point. */
  readonly widths?: readonly number[]
  /** Fountain pen: the filled outline of the stroke as written. */
  readonly outline?: readonly number[]
  /** Arrow heads, each a line [x, y, …] through the tip. */
  readonly heads?: readonly (readonly number[])[]
  /** A measuring line's text, shown at its middle. */
  readonly label?: string
  /** The inside of a saved closed shape, when it is filled. */
  readonly fill?: Rgb
  /** A saved shape without a line of its own (`color` then only stands in for picking). */
  readonly unstroked?: boolean
  /** The pen; shapes and other apps' strokes are 'ballpoint'. */
  readonly tool: InkTool
  readonly color: Rgb
  /** See-through stroke (a highlighter) or shape, 0–1. */
  readonly opacity?: number
  /** This app's handwriting (spec S12 verdict); every pending drawing is. */
  readonly ours: boolean
  /** A signature the eraser and the lasso leave alone (spec S12 "signature"). */
  readonly protected: boolean
  readonly painter: InkStrokePainter
}

/** Opacity of a hand highlighter stroke on screen: the saved appearance's /CA (spec S19). */
export const INK_HIGHLIGHTER_OPACITY = 0.4

const ELLIPSE_STEPS = 48

function boxPoints(r: readonly number[]): number[] {
  const [x0, y0, x1, y1] = [
    Math.min(r[0]!, r[2]!),
    Math.min(r[1]!, r[3]!),
    Math.max(r[0]!, r[2]!),
    Math.max(r[1]!, r[3]!),
  ]
  return [x0, y0, x1, y0, x1, y1, x0, y1, x0, y0]
}

function ellipsePoints(r: readonly number[]): number[] {
  const cx = (r[0]! + r[2]!) / 2
  const cy = (r[1]! + r[3]!) / 2
  const rx = Math.abs(r[2]! - r[0]!) / 2
  const ry = Math.abs(r[3]! - r[1]!) / 2
  const out: number[] = []
  for (let i = 0; i <= ELLIPSE_STEPS; i++) {
    const a = (i / ELLIPSE_STEPS) * Math.PI * 2
    out.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a))
  }
  return out
}

const closedPoints = (flat: readonly number[]): number[] =>
  flat.length > 4 ? [...flat, flat[0]!, flat[1]!] : [...flat]

const shifted = (flat: readonly number[], dx: number, dy: number): number[] =>
  dx === 0 && dy === 0 ? [...flat] : flat.map((v, i) => v + (i % 2 === 0 ? dx : dy))

/** An arrow's head at `tip`, as the shape layer and the save draw it (DrawPageLayer.tsx). */
function arrowHead(from: XY, tip: XY, width: number): number[] {
  const ang = Math.atan2(tip[1] - from[1], tip[0] - from[0])
  const len = Math.max(9, width * 4.5)
  const side = (off: number) => [
    tip[0] - len * Math.cos(ang + off),
    tip[1] - len * Math.sin(ang + off),
  ]
  return [...side(-0.45), ...tip, ...side(0.45)]
}

/** Whether a line-ending name (/LE) is an arrow head. */
export const isArrowEnding = (name: string | undefined): boolean => name?.includes('Arrow') ?? false

/** The arrow heads of a saved line or polyline whose points are `flat`. */
function savedHeads(a: SavedShapeRead, flat: readonly number[]): number[][] {
  if (flat.length < 4) return []
  const at = (i: number): XY => [flat[i]!, flat[i + 1]!]
  const last = flat.length - 2
  const heads: number[][] = []
  if (isArrowEnding(a.lineEndings?.[0])) heads.push(arrowHead(at(2), at(0), a.width))
  if (isArrowEnding(a.lineEndings?.[1])) heads.push(arrowHead(at(last - 2), at(last), a.width))
  return heads
}

// ── pending drawings ────────────────────────────────────────────────────────

const pendingCache = new WeakMap<LocalDrawing, readonly InkStrokeItem[]>()

function pendingItemsOf(d: LocalDrawing): readonly InkStrokeItem[] {
  const input: DrawingInput = d.input
  const base = {
    pageIndex: input.pageIndex,
    source: 'pending' as const,
    drawingId: d.id,
    ours: true,
  }
  if (input.kind === 'ink') {
    const isProtected = input.signature === true || input.formFieldName !== undefined
    const tool = input.tool ?? 'ballpoint'
    return input.paths.map((path, i): InkStrokeItem => ({
      ...base,
      key: `d:${d.id}/${i}`,
      pathIndex: i,
      kind: 'ink',
      points: path,
      width: input.width,
      ...(input.widths?.[i] ? { widths: input.widths[i] } : {}),
      ...(input.outlines?.[i] && input.outlines.length === input.paths.length
        ? { outline: input.outlines[i] }
        : {}),
      tool,
      color: input.color,
      ...(tool === 'highlighter' ? { opacity: INK_HIGHLIGHTER_OPACITY } : {}),
      protected: isProtected,
      painter: 'canvas',
    }))
  }
  let points: number[]
  switch (input.kind) {
    case 'rect':
      points = boxPoints(input.rect)
      break
    case 'ellipse':
      points = ellipsePoints(input.rect)
      break
    case 'line':
    case 'arrow':
    case 'measure':
      points = [...input.from, ...input.to]
      break
    case 'polygon':
      points = closedPoints(input.vertices.flat())
      break
    default:
      // notes, links, images, text boxes and carets are not strokes
      return []
  }
  return [
    {
      ...base,
      key: `d:${d.id}/0`,
      pathIndex: 0,
      kind: 'shape',
      points,
      width: input.width,
      ...(input.kind === 'arrow' ? { heads: [arrowHead(input.from, input.to, input.width)] } : {}),
      tool: 'ballpoint',
      color: input.color,
      protected: false,
      painter: 'svg',
    },
  ]
}

/** The strokes of one pending drawing (cached per drawing object). */
export function pendingInkItems(d: LocalDrawing): readonly InkStrokeItem[] {
  let items = pendingCache.get(d)
  if (!items) pendingCache.set(d, (items = pendingItemsOf(d)))
  return items
}

// ── saved annotations ───────────────────────────────────────────────────────

const savedCache = new WeakMap<SavedEditableAnnot, Map<string, readonly InkStrokeItem[]>>()

function savedItemsOf(a: SavedEditableAnnot, dx: number, dy: number): readonly InkStrokeItem[] {
  const moved = dx !== 0 || dy !== 0
  const id = savedAnnotKey(a)
  const base = {
    pageIndex: a.pageIndex,
    source: 'saved' as const,
    saved: a,
    protected: a.signature,
    painter: (moved ? 'canvas' : 'page') as InkStrokePainter,
  }
  if (a.type === 'freetext') return []
  if (a.type === 'ink') {
    const tool = rewriteInkTool(a)
    const opacity = a.opacity ?? (tool === 'highlighter' ? INK_HIGHLIGHTER_OPACITY : undefined)
    return a.paths.map((path, i): InkStrokeItem => ({
      ...base,
      key: `s:${id}/${i}`,
      pathIndex: i,
      kind: 'ink',
      points: shifted(path, dx, dy),
      width: a.width,
      ...(a.widths?.[i] ? { widths: a.widths[i] } : {}),
      tool,
      color: a.color,
      ...(opacity !== undefined ? { opacity } : {}),
      ours: a.ours,
    }))
  }
  const points =
    a.type === 'square'
      ? boxPoints(a.points)
      : a.type === 'circle'
        ? ellipsePoints(a.points)
        : a.type === 'polygon'
          ? closedPoints(a.points)
          : [...a.points]
  const shown = shifted(points, dx, dy)
  const heads = savedHeads(a, shown)
  // /IC of a line or polyline fills its line endings, not a shape
  const fill = a.type === 'line' || a.type === 'polyline' ? null : a.interiorColor
  return [
    {
      ...base,
      key: `s:${id}/0`,
      pathIndex: 0,
      kind: 'shape',
      points: shown,
      width: a.width,
      ...(heads.length > 0 ? { heads } : {}),
      ...(a.measure && a.contents ? { label: a.contents } : {}),
      ...(fill ? { fill } : {}),
      ...(a.color === null || a.width <= 0 ? { unstroked: true } : {}),
      tool: 'ballpoint',
      // a shape without a stroke colour draws nothing of its own outline; black stands in for picking
      color: a.color ?? [0, 0, 0],
      ...(a.opacity !== undefined ? { opacity: a.opacity } : {}),
      ours: false,
    },
  ]
}

/** The strokes of one saved annotation, moved by (dx, dy) (cached per annotation and move). */
export function savedInkItems(a: SavedEditableAnnot, dx = 0, dy = 0): readonly InkStrokeItem[] {
  let byMove = savedCache.get(a)
  if (!byMove) savedCache.set(a, (byMove = new Map()))
  const key = `${dx},${dy}`
  let items = byMove.get(key)
  if (!items) byMove.set(key, (items = savedItemsOf(a, dx, dy)))
  return items
}

// ── one page ────────────────────────────────────────────────────────────────

export interface PageInkInput {
  readonly pageIndex: number
  /** Pending drawings (any page; this page's are used), in edit order. */
  readonly drawings: readonly LocalDrawing[]
  /** The page's saved annotations as read; undefined while not read (none listed then). */
  readonly saved: readonly SavedEditableAnnot[] | undefined
  readonly annotDeletes: readonly LocalAnnotDelete[]
  readonly annotMoves?: readonly LocalAnnotMove[]
}

/**
 * Every stroke of the page: the saved ones first (file order; deleted and rewritten ones left
 * out, moved ones moved), then the pending ones in edit order.
 */
export function pageInkStrokes(input: PageInkInput): InkStrokeItem[] {
  const out: InkStrokeItem[] = []
  if (input.saved && input.saved.length > 0) {
    const gone = new Set<string>()
    for (const d of input.annotDeletes) {
      if (isSavedDrawnAnnot(d.annot) && d.annot.pageIndex === input.pageIndex)
        gone.add(savedAnnotKey(d.annot))
    }
    const moves = new Map<string, LocalAnnotMove>()
    for (const m of input.annotMoves ?? []) {
      if (m.annot.pageIndex === input.pageIndex) moves.set(savedAnnotKey(m.annot), m)
    }
    for (const a of input.saved) {
      const key = savedAnnotKey(a)
      if (gone.has(key)) continue
      const move = moves.get(key)
      for (const item of savedInkItems(a, move?.dx ?? 0, move?.dy ?? 0)) out.push(item)
    }
  }
  for (const d of input.drawings) {
    if (d.input.pageIndex !== input.pageIndex) continue
    for (const item of pendingInkItems(d)) out.push(item)
  }
  return out
}

/** What the page's ink canvas paints, in painting order. */
export const canvasInkItems = (items: readonly InkStrokeItem[]): InkStrokeItem[] =>
  items.filter((item) => item.painter === 'canvas')

const pairs = (flat: readonly number[]): XY[] => {
  const out: XY[] = []
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!])
  return out
}

/** The ink engine's pick targets of the items (`hitTargets`, `lassoSelect`), index for index. */
export function inkStrokeTargets(items: readonly InkStrokeItem[]): InkTarget[] {
  return items.map((item) => ({
    kind: 'path',
    points: pairs(item.points),
    width: item.width,
    ...(item.widths && item.widths.length * 2 === item.points.length
      ? { widths: [...item.widths] }
      : {}),
  }))
}
