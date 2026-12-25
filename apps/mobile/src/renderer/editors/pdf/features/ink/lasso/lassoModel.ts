// What the lasso does to the edits (spec S8, S12, S13), without React: picking by a loop, and
// the op batch of each action (move, resize, rotate, recolor, rewidth, delete, copy, cut, paste).
// Every action is one batch, so one undo brings everything back.
//
// - Pickable: pen strokes, hand highlighter strokes, shapes and annotation text boxes, pending or
//   saved. Text highlights, notes, signatures, links and form fields are never picked (signatures
//   are the stroke list's `protected`; the rest are not in the lists), nor is anything locked in
//   the file (`holdsOnlyLocked` tells a loop that held nothing else).
// - A pending drawing changes in place when it is only moved (moveDrawing); otherwise it is
//   replaced by new drawings (removeDrawing + addDrawing), keeping the rewrite key, author and date
//   it carries. The strokes of a drawing that were not picked stay as they are.
// - A saved annotation that is only moved, and moved whole, moves in place (moveSavedAnnot; one
//   already moved has that move cleared and gets the new total). Deleted whole, it is deleted.
//   Anything else rewrites it (rewriteSavedAnnot): the strokes not picked stay in the rewrite as
//   they are. Rewriting another app's handwriting says the "redrawn" notice once (the caller).
// - An annotation with replies is picked whole and may only be moved or deleted (spec S13); other
//   actions leave it and count it in `refused`.
// - Text boxes are never rotated; the caller hides the rotate handle when one is picked.
// - A saved arrow stays an arrow and a measuring line stays one; a resize works its number out
//   again from the new length. A comment written on a saved drawing stays with it through a
//   rewrite (the save copies it) and never goes into a copy.
//
// Geometry: the transform of a gesture is an affine map of page view units at 100% (y down, the
// page as shown, rotation applied). It is turned into PDF user space through the page geometry, so
// a rotated page moves things where the finger goes. A rotation turns a box into a polygon and an
// ellipse into a ballpoint stroke (they cannot be saved turned otherwise).
import { lassoSelect, type InkTarget } from '@genoffice/ink-engine'
import {
  geomDispSize,
  pdfToView,
  viewToPdf,
  type PageGeom,
} from '../../../../../../../../pdf/src/renderer/annotations'
import type { LocalDrawing } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import type { Op, PlanResult } from '../../../../../../../../pdf/src/renderer/edit-ops'
import {
  savedAnnotKey,
  type LocalAnnotMove,
} from '../../../../../../../../pdf/src/renderer/edit-state'
import { savedDrawnOf } from '../../../../../../../../pdf/src/renderer/ink/ink-erase'
import { inkOutlineFromWidths } from '../../../../../../../../pdf/src/renderer/ink/ink-stroke'
import {
  editTextBoxOps,
  isLockedTextBox,
  moveTextBoxOps,
  uprightRect,
  type TextBoxItem,
} from '../../../../../../../../pdf/src/renderer/ink/ink-textbox'
import { formatLength, scaleOfLabel } from '../../../../../../../../pdf/src/renderer/measure'
import type { DrawingInput } from '../../../../../../../../pdf/src/shared/ipc'
import type {
  SavedEditableAnnot,
  SavedShapeRead,
} from '../../../../../../../../pdf/src/shared/saved-annots'
import type { Rgb } from '../../draw/drawGeometry'
import { inkStrokeTargets, isArrowEnding, type InkStrokeItem } from '../layer/inkItems'

type Rect = [number, number, number, number]
type InkDrawing = Extract<DrawingInput, { kind: 'ink' }>
type FreeTextDrawing = Extract<DrawingInput, { kind: 'freetext' }>
type MeasureDrawing = Extract<DrawingInput, { kind: 'measure' }>

/** Share of a thing that must lie inside the loop to be picked ("mostly inside", spec S8). */
export const LASSO_PICK_RATIO = 0.6

/** Steps of a turned ellipse written as a stroke. */
const TURNED_ELLIPSE_STEPS = 64

const EPS = 1e-6

// ── affine maps of page view units ──────────────────────────────────────────

/** [a, b, c, d, e, f]: (x, y) → (a·x + c·y + e, b·x + d·y + f), page view units at 100%. */
export type Affine = readonly [number, number, number, number, number, number]

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0]

export const applyAffine = (m: Affine, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

export const translation = (dx: number, dy: number): Affine => [1, 0, 0, 1, dx, dy]

/** Scales by (sx, sy) about the point (ax, ay). */
export const scalingAbout = (ax: number, ay: number, sx: number, sy: number): Affine => [
  sx,
  0,
  0,
  sy,
  ax - sx * ax,
  ay - sy * ay,
]

/** Turns by `rad` (clockwise on screen, y down) about (cx, cy). */
export function rotationAbout(cx: number, cy: number, rad: number): Affine {
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy]
}

const near = (a: number, b: number) => Math.abs(a - b) < EPS

export const isIdentity = (m: Affine): boolean =>
  near(m[0], 1) && near(m[1], 0) && near(m[2], 0) && near(m[3], 1) && near(m[4], 0) && near(m[5], 0)

/** Only moves things. */
export const isTranslation = (m: Affine): boolean =>
  near(m[0], 1) && near(m[1], 0) && near(m[2], 0) && near(m[3], 1)

/** Keeps the page's axes (moves and scales, no turn). */
export const keepsAxes = (m: Affine): boolean => near(m[1], 0) && near(m[2], 0)

/** Leaves a box a box: keeps the page's axes or swaps them (a quarter turn). */
export const keepsBoxes = (m: Affine): boolean => keepsAxes(m) || (near(m[0], 0) && near(m[3], 0))

// ── what is on the page ─────────────────────────────────────────────────────

/** What the lasso sees of one page. */
export interface LassoPage {
  readonly pageIndex: number
  readonly geom: PageGeom
  /** The ink layer's stroke list (`strokesOn`): pending and saved strokes and shapes. */
  readonly strokes: readonly InkStrokeItem[]
  /** The page's annotation text boxes as shown (pending, and saved ones left in place). */
  readonly boxes: readonly TextBoxItem[]
  /** Every pending drawing (the page's are used). */
  readonly drawings: readonly LocalDrawing[]
  /** Pending in-place moves of saved annotations (any page). */
  readonly annotMoves: readonly LocalAnnotMove[]
}

/** The picked things of one page, as they are now. */
export interface LassoSelection {
  readonly pageIndex: number
  readonly strokes: readonly InkStrokeItem[]
  readonly boxes: readonly TextBoxItem[]
}

const strokeIsPickable = (s: InkStrokeItem): boolean => !s.protected && !s.saved?.locked
const boxIsPickable = (b: TextBoxItem): boolean =>
  !(b.source.kind === 'saved' && b.source.annot.signature) && !isLockedTextBox(b)

const normRect = (r: readonly number[]): Rect => [
  Math.min(r[0]!, r[2]!),
  Math.min(r[1]!, r[3]!),
  Math.max(r[0]!, r[2]!),
  Math.max(r[1]!, r[3]!),
]

/** The owner of a stroke: its pending drawing or its saved annotation. */
const ownerKey = (item: InkStrokeItem): string =>
  item.drawingId !== undefined ? `d:${item.drawingId}` : `s:${savedAnnotKey(item.saved!)}`

/**
 * Keys of what the loop (page view units, [x, y, …]) holds mostly inside. An annotation with
 * replies is picked whole when any of its strokes is.
 */
export function pickLasso(page: LassoPage, loop: readonly number[]): string[] {
  const strokes = page.strokes.filter(strokeIsPickable)
  const boxes = page.boxes.filter(boxIsPickable)
  const hits = loopHits(page.geom, loop, strokes, boxes)
  const keys = new Set<string>()
  const whole = new Set<string>()
  for (const i of hits) {
    if (i < strokes.length) {
      const s = strokes[i]!
      keys.add(s.key)
      if (s.saved?.hasReplies) whole.add(ownerKey(s))
    } else {
      const b = boxes[i - strokes.length]
      if (b) keys.add(b.key)
    }
  }
  for (const s of strokes) if (whole.has(ownerKey(s))) keys.add(s.key)
  return [...keys]
}

/** Whether the loop, which picked nothing, holds something locked in the file. */
export function holdsOnlyLocked(page: LassoPage, loop: readonly number[]): boolean {
  const strokes = page.strokes.filter((s) => !s.protected && s.saved?.locked)
  return loopHits(page.geom, loop, strokes, page.boxes.filter(isLockedTextBox)).length > 0
}

/** What lies mostly inside the loop: indices into the strokes, then the boxes. */
function loopHits(
  geom: PageGeom,
  loop: readonly number[],
  strokes: readonly InkStrokeItem[],
  boxes: readonly TextBoxItem[],
): number[] {
  if (loop.length < 6) return []
  const targets: InkTarget[] = [
    ...inkStrokeTargets(strokes),
    ...boxes.map((b): InkTarget => ({ kind: 'rect', rect: normRect(b.rect) })),
  ]
  if (targets.length === 0) return []
  const pdfLoop: number[] = []
  for (let i = 0; i + 1 < loop.length; i += 2)
    pdfLoop.push(...viewToPdf(geom, loop[i]!, loop[i + 1]!))
  return [...lassoSelect(pdfLoop, targets, LASSO_PICK_RATIO)]
}

/** The things of `keys` still on the page (an undo or a save may have taken some away). */
export function lassoSelection(page: LassoPage, keys: ReadonlySet<string>): LassoSelection {
  return {
    pageIndex: page.pageIndex,
    strokes: page.strokes.filter((s) => keys.has(s.key) && strokeIsPickable(s)),
    boxes: page.boxes.filter((b) => keys.has(b.key) && boxIsPickable(b)),
  }
}

export const isEmptySelection = (sel: LassoSelection): boolean =>
  sel.strokes.length === 0 && sel.boxes.length === 0

/** Text boxes do not turn (spec S8): no rotate handle when one is picked. */
export const canRotateSelection = (sel: LassoSelection): boolean => sel.boxes.length === 0

/** A box in page view units. */
export interface ViewBox {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
}

/** The picked things' bounds in page view units, stroke widths included; null when empty. */
export function selectionBounds(sel: LassoSelection, geom: PageGeom): ViewBox | null {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const unit = geom.userUnit ?? 1
  const add = (x: number, y: number, pad: number) => {
    const [vx, vy] = pdfToView(geom, x, y)
    x0 = Math.min(x0, vx - pad)
    y0 = Math.min(y0, vy - pad)
    x1 = Math.max(x1, vx + pad)
    y1 = Math.max(y1, vy + pad)
  }
  for (const s of sel.strokes) {
    const pad = (s.width * unit) / 2
    for (const line of [s.points, ...(s.heads ?? [])])
      for (let i = 0; i + 1 < line.length; i += 2) add(line[i]!, line[i + 1]!, pad)
  }
  for (const b of sel.boxes) {
    add(b.rect[0], b.rect[1], 0)
    add(b.rect[2], b.rect[3], 0)
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null
}

/**
 * The shift nearest to `shift` that keeps lo..hi inside 0..size (or covering it, when longer).
 * What sticks out already may stay where it is or come in, but not go further out.
 */
function shiftInside(lo: number, hi: number, size: number, shift: number): number {
  const room = size - (hi - lo)
  const least = Math.min(0, room, lo)
  const most = Math.max(0, room, lo)
  return Math.min(Math.max(lo + shift, least), most) - lo
}

/**
 * A move that would carry the picked things (`bounds`) past the page's edge stops at the edge:
 * out there nothing shows them, on screen or in the file. Other transforms stay as they are.
 */
export function keepOnPage(m: Affine, bounds: ViewBox | null, geom: PageGeom): Affine {
  if (!bounds || !isTranslation(m) || isIdentity(m)) return m
  const { width, height } = geomDispSize(geom)
  return translation(
    shiftInside(bounds.x0, bounds.x1, width, m[4]),
    shiftInside(bounds.y0, bounds.y1, height, m[5]),
  )
}

// ── drawings as they are now ────────────────────────────────────────────────

/** The fields a drawing keeps through any change: page, look, rewrite key, author and date. */
function baseOf(
  d: DrawingInput,
): Pick<
  InkDrawing,
  'pageIndex' | 'color' | 'width' | 'replaces' | 'authorRaw' | 'creationDateRaw'
> {
  const src = d as Partial<InkDrawing>
  return {
    pageIndex: d.pageIndex,
    color: [...(src.color ?? [0, 0, 0])] as Rgb,
    width: src.width ?? 1,
    ...(src.replaces !== undefined ? { replaces: src.replaces } : {}),
    ...(src.authorRaw !== undefined ? { authorRaw: src.authorRaw } : {}),
    ...(src.creationDateRaw !== undefined ? { creationDateRaw: src.creationDateRaw } : {}),
  }
}

/** The outlines of a fountain ink rebuilt from its widths (after its paths changed shape). */
function withOutlines(d: InkDrawing): InkDrawing {
  if (d.tool !== 'fountain' || !d.widths || d.widths.length !== d.paths.length) {
    const { outlines: _drop, ...rest } = d
    return rest
  }
  return {
    ...d,
    outlines: d.paths.map((p, i) => inkOutlineFromWidths(p, d.widths![i]!, d.width)),
  }
}

/** Some paths of a pending ink, everything else as it was. */
function inkSubset(d: InkDrawing, keep: readonly number[]): InkDrawing {
  const out: InkDrawing = { ...d, paths: keep.map((i) => d.paths[i]!) }
  if (d.widths?.length === d.paths.length) out.widths = keep.map((i) => d.widths![i]!)
  else delete out.widths
  if (d.outlines?.length === d.paths.length) out.outlines = keep.map((i) => d.outlines![i]!)
  else delete out.outlines
  return out
}

/** Saved strokes (as listed: a pending in-place move applied) written back as one ink. */
function savedInk(a: SavedEditableAnnot, items: readonly InkStrokeItem[]): InkDrawing {
  const first = items[0]!
  const d: InkDrawing = {
    kind: 'ink',
    pageIndex: a.pageIndex,
    color: [...first.color] as Rgb,
    width: first.width,
    paths: items.map((s) => [...s.points]),
    tool: first.tool,
    ...(a.authorRaw !== undefined ? { authorRaw: a.authorRaw } : {}),
    ...(a.creationDateRaw !== undefined ? { creationDateRaw: a.creationDateRaw } : {}),
  }
  if (first.tool === 'fountain' && items.every((s) => s.widths?.length === s.points.length / 2))
    d.widths = items.map((s) => [...s.widths!])
  return withOutlines(d)
}

const shiftedFlat = (flat: readonly number[], dx: number, dy: number): number[] =>
  flat.map((v, i) => v + (i % 2 === 0 ? dx : dy))

const pairsOf = (flat: readonly number[]): [number, number][] => {
  const out: [number, number][] = []
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!])
  return out
}

/** A saved shape (moved by its pending in-place move) as the drawing that redraws it. */
function savedShape(a: SavedShapeRead, dx: number, dy: number): DrawingInput {
  const base = {
    pageIndex: a.pageIndex,
    // a shape without a stroke color is redrawn black (it draws nothing of its own outline)
    color: [...(a.color ?? [0, 0, 0])] as Rgb,
    width: a.width,
    ...(a.authorRaw !== undefined ? { authorRaw: a.authorRaw } : {}),
    ...(a.creationDateRaw !== undefined ? { creationDateRaw: a.creationDateRaw } : {}),
  }
  const p = shiftedFlat(a.points, dx, dy)
  switch (a.type) {
    case 'square':
      return { ...base, kind: 'rect', rect: normRect(p) }
    case 'circle':
      return { ...base, kind: 'ellipse', rect: normRect(p) }
    case 'line': {
      const from: [number, number] = [p[0]!, p[1]!]
      const to: [number, number] = [p[2]!, p[3]!]
      if (a.measure && a.contents) return { ...base, kind: 'measure', from, to, label: a.contents }
      const [start, end] = a.lineEndings ?? []
      // an arrow drawing has its head at `to`: one with a head at its start only is turned round
      const back = isArrowEnding(start) && !isArrowEnding(end)
      // the PC layer builds lines and arrows with the measure tool's empty label
      return {
        ...base,
        kind: back || isArrowEnding(end) ? 'arrow' : 'line',
        from: back ? to : from,
        to: back ? from : to,
        label: '',
      } as DrawingInput
    }
    case 'polygon':
      return { ...base, kind: 'polygon', vertices: pairsOf(p) }
    case 'polyline':
      return { ...base, kind: 'ink', paths: [p], tool: 'ballpoint' }
  }
}

/** A text box as a `freetext` drawing (where it shows now, upright, in its style). */
function boxDrawing(b: TextBoxItem, page: LassoPage): FreeTextDrawing {
  return {
    kind: 'freetext',
    pageIndex: b.pageIndex,
    rect: [...uprightRect(b, page.geom)],
    text: b.text,
    fontSize: b.style.fontSize,
    color: [...b.style.color] as Rgb,
    bold: b.style.bold,
    font: b.style.font,
  }
}

// ── changing drawings ───────────────────────────────────────────────────────

type PdfMap = (x: number, y: number) => [number, number]

/** The PDF-space map of a view-space transform on a page. */
export function pdfMapOf(geom: PageGeom, m: Affine): PdfMap {
  return (x, y) => {
    const [vx, vy] = pdfToView(geom, x, y)
    const [tx, ty] = applyAffine(m, vx, vy)
    return viewToPdf(geom, tx, ty)
  }
}

const mapFlat = (flat: readonly number[], f: PdfMap): number[] => {
  const out: number[] = []
  for (let i = 0; i + 1 < flat.length; i += 2) out.push(...f(flat[i]!, flat[i + 1]!))
  return out
}

const rectCorners = (r: readonly number[]): number[] => {
  const [x0, y0, x1, y1] = normRect(r)
  return [x0, y0, x1, y0, x1, y1, x0, y1]
}

function ellipseFlat(r: readonly number[]): number[] {
  const [x0, y0, x1, y1] = normRect(r)
  const [cx, cy, rx, ry] = [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2]
  const out: number[] = []
  for (let i = 0; i <= TURNED_ELLIPSE_STEPS; i++) {
    const a = (i / TURNED_ELLIPSE_STEPS) * Math.PI * 2
    out.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a))
  }
  return out
}

export interface MapOptions {
  /** The map turns things off the page axes: boxes become polygons, ellipses strokes. */
  readonly turned: boolean
  /** The map keeps sizes (moves and turns): a fountain outline is moved, not rebuilt. */
  readonly rigid: boolean
  /** Text boxes: multiply the font size (a resize). */
  readonly fontScale?: number
}

const scaledFontSize = (size: number, o: MapOptions): number =>
  o.fontScale ? Math.max(1, Math.round(size * o.fontScale * 2) / 2) : size

const lengthOf = (d: Pick<MeasureDrawing, 'from' | 'to'>): number =>
  Math.hypot(d.to[0] - d.from[0], d.to[1] - d.from[1])

/** A resized measuring line with the number of its new length; it was `pts` long before. */
function measuredAgain(d: MeasureDrawing, pts: number): MeasureDrawing {
  const scale = d.scale ?? scaleOfLabel(d.label, pts)
  return scale ? { ...d, label: formatLength(lengthOf(d), scale), scale } : d
}

/** A drawing moved, scaled or turned by `f`. */
export function mapDrawing(d: DrawingInput, f: PdfMap, o: MapOptions): DrawingInput {
  switch (d.kind) {
    case 'ink': {
      const out: InkDrawing = { ...d, paths: d.paths.map((p) => mapFlat(p, f)) }
      if (o.rigid && d.outlines) out.outlines = d.outlines.map((p) => mapFlat(p, f))
      return o.rigid ? out : withOutlines(out)
    }
    case 'rect':
    case 'ellipse': {
      if (!o.turned) return { ...d, rect: normRect(mapFlat([...d.rect], f)) }
      if (d.kind === 'rect')
        return { ...baseOf(d), kind: 'polygon', vertices: pairsOf(mapFlat(rectCorners(d.rect), f)) }
      return {
        ...baseOf(d),
        kind: 'ink',
        paths: [mapFlat(ellipseFlat(d.rect), f)],
        tool: 'ballpoint',
      }
    }
    case 'line':
    case 'arrow':
    case 'measure': {
      const next = { ...d, from: f(d.from[0], d.from[1]), to: f(d.to[0], d.to[1]) }
      if (next.kind !== 'measure') return next
      if (!o.rigid) return measuredAgain(next, lengthOf(d))
      // pasted on a page with another unit size: as long as it was, in other points
      const same = lengthOf(next) / lengthOf(d)
      if (next.scale && same > 0 && Number.isFinite(same))
        next.scale = { ...next.scale, unitsPerPt: next.scale.unitsPerPt * same }
      return next
    }
    case 'polygon':
      return { ...d, vertices: d.vertices.map(([x, y]) => f(x, y)) }
    case 'freetext':
      return {
        ...d,
        rect: normRect(mapFlat([...d.rect], f)),
        fontSize: scaledFontSize(d.fontSize, o),
      }
    default:
      return d
  }
}

/** A new color, a new width, or both. The width is asked per pen: highlighters have their own. */
export interface LassoStyle {
  readonly color?: Rgb
  readonly width?: (highlighter: boolean) => number
}

/** A drawing in a new color and width (a text box takes the color as its text color). */
export function restyleDrawing(d: DrawingInput, style: LassoStyle): DrawingInput {
  if (d.kind === 'freetext') return style.color ? { ...d, color: [...style.color] as Rgb } : d
  if (!('width' in d) || !('color' in d)) return d
  const color = style.color ? ([...style.color] as Rgb) : d.color
  if (!style.width) return { ...d, color } as DrawingInput
  const width = style.width(d.kind === 'ink' && d.tool === 'highlighter')
  if (d.kind !== 'ink') return { ...d, color, width } as DrawingInput
  const ratio = d.width > 0 ? width / d.width : 1
  const next: InkDrawing = {
    ...d,
    color,
    width,
    ...(d.widths ? { widths: d.widths.map((w) => w.map((v) => v * ratio)) } : {}),
  }
  return withOutlines(next)
}

// ── plans ───────────────────────────────────────────────────────────────────

/** How to find the picked things after the batch ran (their ids are minted by the plan). */
export type LassoSelect =
  | { readonly keys: readonly string[] }
  | {
      /** The op that made the drawing (addDrawing, or rewriteSavedAnnot with `drawing`). */
      readonly opIndex: number
      readonly drawing?: number
      /** Stroke count of an ink, 1 for a shape; ignored for a text box. */
      readonly paths: number
      readonly box?: boolean
    }

export interface LassoPlan {
  readonly ops: Op[]
  readonly select: LassoSelect[]
  /** Another app's handwriting is rewritten (the once-per-document notice). */
  readonly redrawsOthers: boolean
  /** Things left alone: an annotation with replies may only be moved or deleted whole. */
  readonly refused: number
}

/** The keys of the picked things after `plan` ran as `result`. */
export function selectedAfter(plan: LassoPlan, result: PlanResult): string[] {
  const out: string[] = []
  for (const s of plan.select) {
    if ('keys' in s) {
      out.push(...s.keys)
      continue
    }
    const id = result.records[s.opIndex]?.created?.[0]
    if (!id) continue
    const base = s.drawing === undefined ? id : `${id}-${s.drawing}`
    if (s.box) out.push(`P${base}`)
    else for (let i = 0; i < s.paths; i++) out.push(`d:${base}/${i}`)
  }
  return out
}

/** What an action does to the picked part of a drawing: a new drawing, or nothing (deleted). */
type Change =
  | { readonly kind: 'transform'; readonly m: Affine }
  | { readonly kind: 'restyle'; readonly style: LassoStyle }
  | { readonly kind: 'delete' }

interface Owner {
  readonly key: string
  readonly items: InkStrokeItem[]
  readonly picked: Set<number>
}

function ownersOf(page: LassoPage, sel: LassoSelection): Owner[] {
  const picked = new Map<string, Set<number>>()
  for (const s of sel.strokes) {
    const k = ownerKey(s)
    let set = picked.get(k)
    if (!set) picked.set(k, (set = new Set()))
    set.add(s.pathIndex)
  }
  const owners = new Map<string, Owner>()
  for (const s of page.strokes) {
    const k = ownerKey(s)
    const set = picked.get(k)
    if (!set) continue
    let o = owners.get(k)
    if (!o) owners.set(k, (o = { key: k, items: [], picked: set }))
    o.items.push(s)
  }
  return [...owners.values()]
}

const pathCount = (d: DrawingInput): number => (d.kind === 'ink' ? d.paths.length : 1)

/** Plans one action over the selection. */
function planChange(page: LassoPage, sel: LassoSelection, change: Change): LassoPlan {
  const ops: Op[] = []
  const select: LassoSelect[] = []
  let redrawsOthers = false
  let refused = 0
  const m = change.kind === 'transform' ? change.m : IDENTITY
  const moveOnly = change.kind === 'transform' && isTranslation(m)
  const f = pdfMapOf(page.geom, m)
  const [ox, oy] = viewToPdf(page.geom, 0, 0)
  const [tx, ty] = viewToPdf(page.geom, m[4], m[5])
  const [dx, dy] = [tx - ox, ty - oy]
  const mapOpts: MapOptions = {
    turned: !keepsBoxes(m),
    rigid: near(Math.abs(m[0] * m[3] - m[1] * m[2]), 1) && near(m[0] * m[0] + m[1] * m[1], 1),
    fontScale: Math.abs(m[3]),
  }
  const apply = (d: DrawingInput): DrawingInput | null =>
    change.kind === 'delete'
      ? null
      : change.kind === 'restyle'
        ? restyleDrawing(d, change.style)
        : mapDrawing(d, f, mapOpts)

  for (const o of ownersOf(page, sel)) {
    const whole = o.picked.size === o.items.length
    const first = o.items[0]!
    const pickedIdx = o.items.map((s) => s.pathIndex).filter((i) => o.picked.has(i))
    const keptIdx = o.items.map((s) => s.pathIndex).filter((i) => !o.picked.has(i))
    const sameKeys = o.items.filter((s) => o.picked.has(s.pathIndex)).map((s) => s.key)

    if (first.drawingId !== undefined) {
      const drawing = page.drawings.find((d) => d.id === first.drawingId)
      if (!drawing) continue
      const id = drawing.id
      if (whole && moveOnly) {
        ops.push({ op: 'moveDrawing', id, dx, dy })
        select.push({ keys: sameKeys })
        continue
      }
      ops.push({ op: 'removeDrawing', id })
      const input = drawing.input
      if (input.kind === 'ink' && keptIdx.length > 0) {
        ops.push({ op: 'addDrawing', drawing: inkSubset(input, keptIdx) })
      }
      const part = input.kind === 'ink' && !whole ? inkSubset(input, pickedIdx) : input
      const next = apply(part)
      if (next) {
        select.push({ opIndex: ops.length, paths: pathCount(next) })
        ops.push({ op: 'addDrawing', drawing: next })
      }
      continue
    }

    const annot = first.saved!
    const target = savedDrawnOf(annot)
    const move = movedBy(page, annot)
    const clear: Op[] = move ? [{ op: 'clearSavedAnnotMove', annot: target }] : []
    if (whole && moveOnly) {
      ops.push(...clear, {
        op: 'moveSavedAnnot',
        annot: target,
        dx: (move?.[0] ?? 0) + dx,
        dy: (move?.[1] ?? 0) + dy,
      })
      select.push({ keys: sameKeys })
      continue
    }
    if (whole && change.kind === 'delete') {
      ops.push(...clear, { op: 'deleteSavedAnnot', annot: target })
      continue
    }
    if (annot.hasReplies) {
      refused += 1
      continue
    }
    const drawings: DrawingInput[] = []
    let pickedPart: DrawingInput
    if (annot.type === 'ink') {
      const byPath = new Map(o.items.map((s) => [s.pathIndex, s]))
      if (keptIdx.length > 0)
        drawings.push(
          savedInk(
            annot,
            keptIdx.map((i) => byPath.get(i)!),
          ),
        )
      pickedPart = savedInk(
        annot,
        pickedIdx.map((i) => byPath.get(i)!),
      )
    } else if (annot.type === 'freetext') {
      continue
    } else {
      pickedPart = savedShape(annot, move?.[0] ?? 0, move?.[1] ?? 0)
    }
    const next = apply(pickedPart)
    const opIndex = ops.length + clear.length
    if (next) {
      select.push({ opIndex, drawing: drawings.length, paths: pathCount(next) })
      drawings.push(next)
    }
    ops.push(...clear, { op: 'rewriteSavedAnnot', annot: target, drawings })
    if (!first.ours && drawings.length > 0) redrawsOthers = true
  }

  for (const b of sel.boxes) {
    if (change.kind === 'transform') {
      if (moveOnly) {
        ops.push(...moveTextBoxOps(b, dx, dy))
        select.push({ keys: [b.key] })
        continue
      }
      // text boxes never turn: a batch with a turn leaves them where they are
      if (!keepsAxes(m)) {
        select.push({ keys: [b.key] })
        continue
      }
      const edit = editTextBoxOps(b, {
        text: b.text,
        rect: uprightRect(b, page.geom, (r) => normRect(mapFlat(r, f))),
        style: { ...b.style, fontSize: scaledFontSize(b.style.fontSize, mapOpts) },
      })
      pushBoxEdit(edit, b)
      continue
    }
    if (change.kind === 'restyle') {
      if (!change.style.color) {
        select.push({ keys: [b.key] })
        continue
      }
      const edit = editTextBoxOps(b, {
        text: b.text,
        rect: uprightRect(b, page.geom),
        style: { ...b.style, color: [...change.style.color] as Rgb },
      })
      pushBoxEdit(edit, b)
      continue
    }
    ops.push(...editTextBoxOps(b, { text: '', rect: b.rect, style: b.style }).ops)
  }

  function pushBoxEdit(edit: ReturnType<typeof editTextBoxOps>, b: TextBoxItem) {
    if (edit.refused) {
      refused += 1
      return
    }
    if (edit.redrawsOthers) redrawsOthers = true
    const rewriteAt = edit.ops.findIndex((op) => op.op === 'rewriteSavedAnnot')
    if (rewriteAt >= 0)
      select.push({ opIndex: ops.length + rewriteAt, drawing: 0, paths: 1, box: true })
    else select.push({ keys: [b.key] })
    ops.push(...edit.ops)
  }

  return { ops, select, redrawsOthers, refused }
}

/** A saved annotation's pending in-place move, if any. */
function movedBy(page: LassoPage, a: SavedEditableAnnot): [number, number] | null {
  const key = savedAnnotKey(a)
  const m = page.annotMoves.find((x) => savedAnnotKey(x.annot) === key)
  return m ? [m.dx, m.dy] : null
}

/** Move, resize or rotate the selection by a view-space transform (a move stays on the page). */
export function planTransform(page: LassoPage, sel: LassoSelection, drag: Affine): LassoPlan {
  const m = keepOnPage(drag, selectionBounds(sel, page.geom), page.geom)
  return isIdentity(m)
    ? { ops: [], select: [], redrawsOthers: false, refused: 0 }
    : planChange(page, sel, { kind: 'transform', m })
}

/** New color and/or width for the selection. */
export const planRestyle = (page: LassoPage, sel: LassoSelection, style: LassoStyle): LassoPlan =>
  planChange(page, sel, { kind: 'restyle', style })

/** Delete the selection. */
export const planDelete = (page: LassoPage, sel: LassoSelection): LassoPlan =>
  planChange(page, sel, { kind: 'delete' })

// ── the clipboard ───────────────────────────────────────────────────────────

/** Copied things: drawings in PDF space of the page they came from, and that page's geometry. */
export interface LassoClip {
  readonly drawings: readonly DrawingInput[]
  readonly geom: PageGeom
}

/** A copy loses what tied it to its source: the rewrite key, author, date, field and signature. */
function detached(d: DrawingInput): DrawingInput {
  const {
    replaces: _r,
    authorRaw: _a,
    creationDateRaw: _c,
    formFieldName: _f,
    ...rest
  } = d as InkDrawing
  if (rest.kind === 'ink') delete rest.signature
  return rest as DrawingInput
}

/** The selection as clipboard drawings (each picked stroke, shape and text box as shown). */
export function copySelection(page: LassoPage, sel: LassoSelection): LassoClip {
  const drawings: DrawingInput[] = []
  for (const o of ownersOf(page, sel)) {
    const first = o.items[0]!
    const pickedItems = o.items.filter((s) => o.picked.has(s.pathIndex))
    if (first.drawingId !== undefined) {
      const drawing = page.drawings.find((d) => d.id === first.drawingId)
      if (!drawing) continue
      const input = drawing.input
      drawings.push(
        input.kind === 'ink'
          ? inkSubset(
              input,
              pickedItems.map((s) => s.pathIndex),
            )
          : input,
      )
      continue
    }
    const annot = first.saved!
    if (annot.type === 'ink') drawings.push(savedInk(annot, pickedItems))
    else if (annot.type !== 'freetext') {
      const move = movedBy(page, annot)
      drawings.push(savedShape(annot, move?.[0] ?? 0, move?.[1] ?? 0))
    }
  }
  for (const b of sel.boxes) drawings.push(boxDrawing(b, page))
  return { drawings: drawings.map(detached), geom: page.geom }
}

const drawingPoints = (d: DrawingInput): number[] => {
  switch (d.kind) {
    case 'ink':
      return d.paths.flat()
    case 'rect':
    case 'ellipse':
    case 'freetext':
      return [...d.rect]
    case 'line':
    case 'arrow':
    case 'measure':
      return [...d.from, ...d.to]
    case 'polygon':
      return d.vertices.flat()
    default:
      return []
  }
}

/**
 * Pastes the clipboard on a page at the same place it was copied from (page view units, so a
 * turned page gets it where it showed), pulled inside the page when it would stick out.
 */
export function planPaste(clip: LassoClip, pageIndex: number, geom: PageGeom): LassoPlan {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const d of clip.drawings) {
    const flat = drawingPoints(d)
    const pad =
      d.kind === 'freetext' ? 0 : (('width' in d ? d.width : 0) * (geom.userUnit ?? 1)) / 2
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const [vx, vy] = pdfToView(clip.geom, flat[i]!, flat[i + 1]!)
      x0 = Math.min(x0, vx - pad)
      y0 = Math.min(y0, vy - pad)
      x1 = Math.max(x1, vx + pad)
      y1 = Math.max(y1, vy + pad)
    }
  }
  if (!Number.isFinite(x0)) return { ops: [], select: [], redrawsOthers: false, refused: 0 }
  const { width: w, height: h } = geomDispSize(geom)
  const inward = (lo: number, hi: number, size: number) =>
    hi - lo >= size || lo < 0 ? -lo : hi > size ? size - hi : 0
  const sx = inward(x0, x1, w)
  const sy = inward(y0, y1, h)
  const f: PdfMap = (x, y) => {
    const [vx, vy] = pdfToView(clip.geom, x, y)
    return viewToPdf(geom, vx + sx, vy + sy)
  }
  const ops: Op[] = []
  const select: LassoSelect[] = []
  for (const d of clip.drawings) {
    const next = mapDrawing({ ...d, pageIndex } as DrawingInput, f, { turned: false, rigid: true })
    select.push({ opIndex: ops.length, paths: pathCount(next), box: next.kind === 'freetext' })
    ops.push({ op: 'addDrawing', drawing: next })
  }
  return { ops, select, redrawsOthers: false, refused: 0 }
}

/** Cut: the copy and the delete (one batch, one undo). */
export function planCut(
  page: LassoPage,
  sel: LassoSelection,
): { readonly clip: LassoClip; readonly plan: LassoPlan } {
  return { clip: copySelection(page, sel), plan: planDelete(page, sel) }
}

// The clipboard lives in app memory: it stays while the app runs, across documents (spec S8), and
// never goes to the system clipboard, a document or the network.
let clipboard: LassoClip | null = null
const clipListeners = new Set<() => void>()

export const lassoClipboard = {
  get: (): LassoClip | null => clipboard,
  set(next: LassoClip | null): void {
    clipboard = next && next.drawings.length > 0 ? next : null
    for (const l of [...clipListeners]) l()
  },
  subscribe(listener: () => void): () => void {
    clipListeners.add(listener)
    return () => clipListeners.delete(listener)
  },
}
