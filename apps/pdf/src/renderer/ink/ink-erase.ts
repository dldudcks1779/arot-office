/**
 * What one stretch of the PC eraser removes (spec S7, S12, S14): pending and saved
 * pen strokes, shapes, hand highlighter strokes and text highlights the trail
 * touches, whole stroke by whole stroke.
 *
 * - A saved Ink annotation holding several strokes loses only the touched ones: the
 *   rest are written again as a rewrite (one delete + one drawing under the same
 *   key), keeping this app's pen, pressure, author and date. Rewriting another app's
 *   strokes changes their look a little, so the plan says so (`redrawsOthers`) and
 *   the editor tells it once per document. An annotation with replies is deleted
 *   whole (it cannot be rewritten, spec S13), and the plan says so (`deletedWhole`)
 *   when that takes strokes the trail did not touch.
 * - A pending drawing holding several strokes (what a rewrite left) loses only the
 *   touched ones too: it is replaced by a drawing of the rest that still carries
 *   `replaces`, author and date, as in the mobile eraser (erasePlan.ts `pendingRest`).
 * - Never touched: signatures (marked or bound to a signature field), text boxes,
 *   notes, links, form fields, images and page content. A text highlight with a
 *   memo, pending or saved, is skipped and reported (`skippedMemo`), so the editor
 *   can say how to remove it. A memo is what the mobile eraser counts as one
 *   (note-links.ts `markupsWithMemo`): a markup + note pair, or a saved markup
 *   rooting a comment thread.
 * - A mark locked in the file (isLockedAnnot) stays, and is reported (`skippedLocked`).
 * - Saved annotations a pending delete, rewrite or move already holds are left out:
 *   they are hidden already, and what replaced them is a pending drawing.
 *
 * Everything is in PDF user space; the trail is [x, y, radius, …].
 */
import { hitTargets, type InkTarget, type XY } from '@genoffice/ink-engine'
import { quadToRect } from '../annotations'
import type { LocalMarkup } from '../annotations'
import type { LocalDrawing } from '../DrawLayer'
import type { Op } from '../edit-ops'
import { savedAnnotKey, type SavedDrawnAnnot, type SavedMarkupAnnot } from '../edit-state'
import type { DrawingInput } from '../../shared/ipc'
import {
  rewriteInkTool,
  type SavedEditableAnnot,
  type SavedInkRead,
} from '../../shared/saved-annots'
import { inkOutlineFromWidths, type InkDrawing } from './ink-stroke'

export interface EraseContext {
  pageIndex: number
  /** Pending drawings (any page; the page's are used) */
  drawings: readonly LocalDrawing[]
  /** Pending text markups (any page) */
  markups: readonly LocalMarkup[]
  /** The page's saved pen, shape and text-box annotations */
  savedAnnots: readonly SavedEditableAnnot[]
  /** The page's saved text markups */
  savedMarkups: readonly SavedMarkupAnnot[]
  /** savedAnnotKey of saved annotations a pending change already holds */
  inUse: { has(key: string): boolean }
  /** Object numbers of saved markups and notes pending deletion */
  deletedObjNums: { has(objNum: number): boolean }
  /**
   * The page's text markups that carry a memo, by note-links.ts `markupKey`
   * (`p:<id>` pending, `s:<objNum>` saved)
   */
  memo: { has(key: string): boolean }
}

export interface ErasePlan {
  ops: Op[]
  /** A touched text highlight was skipped because it has a memo */
  skippedMemo: boolean
  /** A touched mark was skipped because it is locked in the file */
  skippedLocked: boolean
  /** A rewrite redraws another app's strokes (the once-per-document notice) */
  redrawsOthers: boolean
  /** An annotation with replies went whole although some of its strokes were not touched */
  deletedWhole: boolean
  /** New drawings that stand for a pending one (the editor carries its writing time over) */
  replacedDrawings: { from: DrawingInput; to: DrawingInput }[]
}

/** Segments approximating an ellipse outline for hit testing */
const ELLIPSE_STEPS = 32

const pairs = (flat: readonly number[]): XY[] => {
  const out: XY[] = []
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!])
  return out
}

const boxPath = (r: readonly number[]): XY[] => {
  const [x0, y0, x1, y1] = [
    Math.min(r[0]!, r[2]!),
    Math.min(r[1]!, r[3]!),
    Math.max(r[0]!, r[2]!),
    Math.max(r[1]!, r[3]!),
  ]
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ]
}

const ellipsePath = (r: readonly number[]): XY[] => {
  const cx = (r[0]! + r[2]!) / 2
  const cy = (r[1]! + r[3]!) / 2
  const rx = Math.abs(r[2]! - r[0]!) / 2
  const ry = Math.abs(r[3]! - r[1]!) / 2
  const out: XY[] = []
  for (let i = 0; i <= ELLIPSE_STEPS; i++) {
    const a = (i / ELLIPSE_STEPS) * Math.PI * 2
    out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)])
  }
  return out
}

const closed = (pts: XY[]): XY[] => (pts.length > 2 ? [...pts, pts[0]!] : pts)

const isSignatureInk = (d: DrawingInput): boolean =>
  d.kind === 'ink' && (d.signature === true || d.formFieldName !== undefined)

interface StrokePath {
  points: XY[]
  width: number
}

/** The stroke paths of a pending drawing the eraser may take; null when it is protected */
function pendingPaths(d: DrawingInput): StrokePath[] | null {
  if (isSignatureInk(d)) return null
  switch (d.kind) {
    case 'ink':
      return d.paths.map((p) => ({ points: pairs(p), width: d.width }))
    case 'rect':
      return [{ points: boxPath(d.rect), width: d.width }]
    case 'ellipse':
      return [{ points: ellipsePath(d.rect), width: d.width }]
    case 'line':
    case 'arrow':
      return [{ points: [d.from, d.to], width: d.width }]
    case 'polygon':
      return [{ points: closed(d.vertices), width: d.width }]
    default:
      // measure, caret, note, link, image and text box are not the eraser's
      return null
  }
}

/** One path per stroke of a saved annotation, or null for one the eraser leaves alone */
function savedPaths(a: SavedEditableAnnot): StrokePath[] | null {
  if (a.signature) return null
  switch (a.type) {
    case 'ink':
      return a.paths.map((p) => ({ points: pairs(p), width: a.width }))
    case 'square':
      return [{ points: boxPath(a.points), width: a.width }]
    case 'circle':
      return [{ points: ellipsePath(a.points), width: a.width }]
    case 'line':
    case 'polyline':
      return [{ points: pairs(a.points), width: a.width }]
    case 'polygon':
      return [{ points: closed(pairs(a.points)), width: a.width }]
    default:
      return null
  }
}

/** The request identity of a saved drawn annotation (contents only for text boxes) */
export const savedDrawnOf = (a: SavedEditableAnnot): SavedDrawnAnnot => ({
  pageIndex: a.pageIndex,
  objNum: a.objNum,
  type: a.type,
  rect: a.rect,
  ...(a.type === 'freetext' ? { contents: a.text } : {}),
  ...(a.locked ? { locked: true } : {}),
})

type Box = readonly [number, number, number, number]

interface Stroke {
  target: InkTarget
  /** The stroke's bounds widened by half its width */
  box: Box
}

const strokeOf = ({ points, width }: StrokePath): Stroke => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of points) {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  const half = width / 2
  return {
    target: { kind: 'path', points, width },
    box: [x0 - half, y0 - half, x1 + half, y1 + half],
  }
}

/**
 * The strokes of a drawing or annotation, kept with the object: a page may hold thousands
 * and every pointer move of the eraser asks for all of them. Neither object is changed in
 * place, so an edit makes a new entry.
 */
const strokes = new WeakMap<object, Stroke[] | null>()

function strokesOf<T extends object>(of: T, paths: (of: T) => StrokePath[] | null) {
  let found = strokes.get(of)
  if (found === undefined) {
    found = paths(of)?.map(strokeOf) ?? null
    strokes.set(of, found)
  }
  return found
}

/** The trail's bounds widened by its radius */
function trailBox(trail: readonly number[]): Box {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 2 < trail.length; i += 3) {
    const r = trail[i + 2]!
    x0 = Math.min(x0, trail[i]! - r)
    y0 = Math.min(y0, trail[i + 1]! - r)
    x1 = Math.max(x1, trail[i]! + r)
    y1 = Math.max(y1, trail[i + 1]! + r)
  }
  return [x0, y0, x1, y1]
}

const overlaps = (a: Box, b: Box): boolean =>
  a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]

/** The drawing that replaces a saved Ink group with only `keep` of its strokes */
export function inkRewriteOf(a: SavedInkRead, keep: number[]): InkDrawing {
  const tool = rewriteInkTool(a)
  const d: InkDrawing = {
    kind: 'ink',
    pageIndex: a.pageIndex,
    color: a.color,
    width: a.width,
    paths: keep.map((i) => a.paths[i]!),
    tool,
    ...(a.authorRaw !== undefined ? { authorRaw: a.authorRaw } : {}),
    ...(a.creationDateRaw !== undefined ? { creationDateRaw: a.creationDateRaw } : {}),
  }
  if (tool === 'fountain' && a.widths && a.widths.length === a.paths.length) {
    d.widths = keep.map((i) => a.widths![i]!)
    d.outlines = keep.map((i) => inkOutlineFromWidths(a.paths[i]!, a.widths![i]!, a.width))
  }
  return d
}

/** Pending ink `d` with only `keep` of its strokes; everything else of it stays */
export function restOf(d: InkDrawing, keep: number[]): InkDrawing {
  const rest: InkDrawing = { ...d, paths: keep.map((i) => d.paths[i]!) }
  if (d.widths?.length === d.paths.length) rest.widths = keep.map((i) => d.widths![i]!)
  else delete rest.widths
  if (d.outlines?.length === d.paths.length) rest.outlines = keep.map((i) => d.outlines![i]!)
  else delete rest.outlines
  return rest
}

/** The indexes of `paths` that are not in `touched` */
const untouched = (paths: readonly unknown[], touched: ReadonlySet<number>): number[] =>
  paths.map((_, i) => i).filter((i) => !touched.has(i))

export function planErase(ctx: EraseContext, trail: readonly number[]): ErasePlan {
  const plan: ErasePlan = {
    ops: [],
    skippedMemo: false,
    skippedLocked: false,
    redrawsOthers: false,
    deletedWhole: false,
    replacedDrawings: [],
  }
  if (trail.length < 3) return plan
  const targets: InkTarget[] = []
  const owners: (() => void)[] = []
  // only what lies near the trail goes to the engine, which gets its targets as JSON
  const reach = trailBox(trail)
  const near = ({ target, box }: Stroke, hit: () => void) => {
    if (!overlaps(box, reach)) return
    targets.push(target)
    owners.push(hit)
  }
  const nearQuads = (quads: readonly number[][], hit: () => void) => {
    for (const q of quads) {
      const rect = quadToRect(q)
      near({ target: { kind: 'rect', rect }, box: rect }, hit)
    }
  }
  /** Strokes touched, by owner */
  const touch = <K>(hits: Map<K, Set<number>>, owner: K, stroke: number) => {
    let set = hits.get(owner)
    if (!set) hits.set(owner, (set = new Set()))
    set.add(stroke)
  }

  const hitDrawings = new Map<LocalDrawing, Set<number>>()
  for (const d of ctx.drawings) {
    if (d.input.pageIndex !== ctx.pageIndex) continue
    strokesOf(d.input, pendingPaths)?.forEach((s, i) => near(s, () => touch(hitDrawings, d, i)))
  }

  const hitMarkups = new Set<string>()
  for (const m of ctx.markups) {
    if (m.pageIndex === ctx.pageIndex) nearQuads(m.quads, () => hitMarkups.add(m.id))
  }

  const hitSaved = new Map<SavedEditableAnnot, Set<number>>()
  for (const a of ctx.savedAnnots) {
    if (ctx.inUse.has(savedAnnotKey(a))) continue
    strokesOf(a, savedPaths)?.forEach((s, i) => near(s, () => touch(hitSaved, a, i)))
  }

  const hitSavedMarkups = new Set<SavedMarkupAnnot>()
  for (const m of ctx.savedMarkups) {
    if (!ctx.deletedObjNums.has(m.objNum)) nearQuads(m.quads, () => hitSavedMarkups.add(m))
  }

  if (targets.length === 0) return plan
  for (const i of hitTargets(targets, trail)) owners[i]?.()

  for (const [d, touched] of hitDrawings) {
    plan.ops.push({ op: 'removeDrawing', id: d.id })
    if (d.input.kind !== 'ink') continue
    const keep = untouched(d.input.paths, touched)
    if (keep.length === 0) continue
    const rest = restOf(d.input, keep)
    plan.ops.push({ op: 'addDrawing', drawing: rest })
    plan.replacedDrawings.push({ from: d.input, to: rest })
  }
  for (const id of hitMarkups) {
    if (ctx.memo.has(`p:${id}`)) {
      plan.skippedMemo = true
      continue
    }
    plan.ops.push({ op: 'removeMarkup', id })
  }
  for (const [a, touched] of hitSaved) {
    if (a.locked) {
      plan.skippedLocked = true
      continue
    }
    const keep = a.type === 'ink' ? untouched(a.paths, touched) : []
    if (a.type !== 'ink' || keep.length === 0 || a.hasReplies) {
      plan.ops.push({ op: 'deleteSavedAnnot', annot: savedDrawnOf(a) })
      if (keep.length > 0) plan.deletedWhole = true
      continue
    }
    plan.ops.push({
      op: 'rewriteSavedAnnot',
      annot: savedDrawnOf(a),
      drawings: [inkRewriteOf(a, keep)],
    })
    if (!a.ours) plan.redrawsOthers = true
  }
  for (const m of hitSavedMarkups) {
    // before the memo: that notice says how to delete one, which a locked one refuses
    if (m.locked) {
      plan.skippedLocked = true
      continue
    }
    if (ctx.memo.has(`s:${m.objNum}`)) {
      plan.skippedMemo = true
      continue
    }
    plan.ops.push({ op: 'deleteSavedAnnot', annot: m })
  }
  return plan
}
