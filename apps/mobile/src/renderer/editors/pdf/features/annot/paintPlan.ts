// Drag painting over text with overlap rules (spec 3.2, invariant I7): an existing
// markup of the same type that the painted range touches is recolored whole (left as
// it is when the color already matches; another author's markup too, and a recolored
// saved markup loses its author and date), and a new markup covers only the painted
// parts no same-type markup covers yet. Painting never removes anything: the PC rule
// "the same color again removes it" is not used here. Different types coexist.
// A markup locked in the file is never recolored: it counts as covering in its own color,
// and any other color is painted over it as a new markup.
import type { MarkupInput, MarkupType } from '../../../../../../../pdf/src/shared/ipc'
import { quadToRect } from '../../../../../../../pdf/src/renderer/annotations'
import type { SavedMarkupAnnot } from '../../../../../../../pdf/src/renderer/edit-state'
import { sameColor, type Rgb } from '../../../../../../../pdf/src/renderer/selection-colors'
import type { Op } from '../../edit/types'
import {
  isLockedMarkup,
  liveSavedMarkups,
  markupColorOf,
  paintOps,
  savedOf,
  type MarkupMatch,
  type MarkupWorld,
  type SubjectMap,
} from './markupOps'

/**
 * Uncovered pieces narrower than this (PDF units) are dropped: float32 round trips and
 * selection jitter leave slivers at the edge of an existing markup. Tunable.
 */
export const PAINT_SLIVER_PT = 2

/**
 * Two quads overlap horizontally only by more than this (PDF units); markups that
 * merely touch end to end do not count as overlapping. Tunable.
 */
export const PAINT_TOUCH_PT = 0.5

export interface OverlapPaintInput {
  readonly pageIndex: number
  /** The painted quads of the page (from the text selection), PC quad order. */
  readonly quads: readonly number[][]
  readonly type: MarkupType
  readonly color: Rgb
  /** Sliver tolerance in PDF units (default PAINT_SLIVER_PT). */
  readonly sliver?: number
}

export interface OverlapPaint {
  /** Same-type markups the paint touches whose color differs: recolored whole. */
  readonly recolor: MarkupMatch[]
  /** At most one new markup: the painted parts no same-type markup covers. */
  readonly add: MarkupInput[]
  /** Saved markups among `recolor`: read their /Subj (catalog `readSubjects`) first. */
  readonly savedNeedingSubjects: SavedMarkupAnnot[]
}

interface Rect {
  x1: number
  y1: number
  x2: number
  y2: number
}

const rectOf = (q: readonly number[]): Rect => {
  const [x1, y1, x2, y2] = quadToRect([...q])
  return { x1, y1, x2, y2 }
}

const EPS = 1e-3

/** A quad in the PC axis-aligned order [x1,yMax,x2,yMax,x1,yMin,x2,yMin]. */
export function isAxisAlignedQuad(q: readonly number[]): boolean {
  return (
    q.length === 8 &&
    Math.abs(q[1]! - q[3]!) < EPS &&
    Math.abs(q[5]! - q[7]!) < EPS &&
    Math.abs(q[0]! - q[4]!) < EPS &&
    Math.abs(q[2]! - q[6]!) < EPS
  )
}

/** The two boxes sit on one text line: they share at least half the smaller height. */
function sameLine(a: Rect, b: Rect): boolean {
  const overlap = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1)
  const smaller = Math.min(a.y2 - a.y1, b.y2 - b.y1)
  return overlap > 0 && overlap * 2 >= smaller
}

/** Two quads cover some of the same text: same line and a real horizontal overlap. */
export function quadsOverlap(a: readonly number[], b: readonly number[]): boolean {
  const ra = rectOf(a)
  const rb = rectOf(b)
  return sameLine(ra, rb) && Math.min(ra.x2, rb.x2) - Math.max(ra.x1, rb.x1) > PAINT_TOUCH_PT
}

const quadOf = (x1: number, x2: number, yMin: number, yMax: number): number[] => [
  x1,
  yMax,
  x2,
  yMax,
  x1,
  yMin,
  x2,
  yMin,
]

/**
 * The parts of `painted` that none of `covering` covers, per line: the covered
 * horizontal intervals of same-line quads are cut out and pieces narrower than
 * `sliver` dropped. A rotated painted quad is kept whole when nothing overlaps it
 * and dropped when anything does (its text is already marked in that type).
 */
export function uncoveredQuads(
  painted: readonly number[][],
  covering: readonly number[][],
  sliver = PAINT_SLIVER_PT,
): number[][] {
  const out: number[][] = []
  for (const quad of painted) {
    const hits = covering.filter((c) => quadsOverlap(quad, c))
    if (hits.length === 0) {
      out.push([...quad])
      continue
    }
    if (!isAxisAlignedQuad(quad)) continue
    const r = rectOf(quad)
    let pieces: [number, number][] = [[r.x1, r.x2]]
    for (const hit of hits) {
      const h = rectOf(hit)
      pieces = pieces.flatMap(([lo, hi]): [number, number][] => {
        if (h.x2 <= lo || h.x1 >= hi) return [[lo, hi]]
        const keep: [number, number][] = []
        if (h.x1 > lo) keep.push([lo, h.x1])
        if (h.x2 < hi) keep.push([h.x2, hi])
        return keep
      })
    }
    for (const [lo, hi] of pieces) {
      if (hi - lo >= sliver) out.push(quadOf(lo, hi, r.y1, r.y2))
    }
  }
  return out
}

/** Every live markup of `type` on the page (pending first, then saved) touching the quads. */
export function overlappingMarkups(
  world: MarkupWorld,
  pageIndex: number,
  type: MarkupType,
  quads: readonly number[][],
): MarkupMatch[] {
  const touches = (own: readonly number[][]): boolean =>
    own.some((a) => quads.some((b) => quadsOverlap(a, b)))
  const pending = world.edits.markups
    .filter((m) => m.pageIndex === pageIndex && m.type === type && touches(m.quads))
    .map((m): MarkupMatch => ({ pending: m }))
  const saved = liveSavedMarkups(world, pageIndex)
    .filter((a) => a.type === type && touches(a.quads))
    .map((a): MarkupMatch => ({ saved: a }))
  return [...pending, ...saved]
}

const quadsOfMatch = (m: MarkupMatch): number[][] =>
  'pending' in m ? m.pending.quads : m.saved.quads

/** What painting `input` over the page does (no ops yet; see `overlapPaintOps`). */
export function planOverlapPaint(world: MarkupWorld, input: OverlapPaintInput): OverlapPaint {
  const inColor = (m: MarkupMatch) => sameColor(markupColorOf(m), input.color)
  const touched = overlappingMarkups(world, input.pageIndex, input.type, input.quads).filter(
    (m) => !isLockedMarkup(m) || inColor(m),
  )
  const recolor = touched.filter((m) => !inColor(m))
  const rest = uncoveredQuads(input.quads, touched.flatMap(quadsOfMatch), input.sliver)
  const add: MarkupInput[] =
    rest.length > 0
      ? [{ pageIndex: input.pageIndex, type: input.type, color: [...input.color], quads: rest }]
      : []
  return { recolor, add, savedNeedingSubjects: savedOf(recolor) }
}

/**
 * The ops of a plan, for one `services.dispatch` (one undo step). A saved markup is
 * replaced by delete + re-add on its own quads with its /Subj (`subjects`), so a
 * delete never goes out without the re-add. Empty when nothing changes.
 */
export function overlapPaintOps(plan: OverlapPaint, color: Rgb, subjects?: SubjectMap): Op[] {
  if (plan.recolor.length === 0 && plan.add.length === 0) return []
  return paintOps(color, plan.recolor, plan.add, subjects)
}
