// A note on selected text (spec 3.6): a light highlight and a sticky note made in one
// batch (one undo step) and handled as one item. The file keeps two annotations, a
// markup and a Text note; the pair is found again by geometry: a note whose middle
// lies within the height of a markup's last line (any markup type), to the right of
// that line. The note sits right of the text on that line, in the page margin, so it
// never covers the body text. Finding the pairs again (`findNoteLinks`) lives in the PC
// renderer (note-links.ts), shared with the PC eraser.
import type { MarkupInput } from '../../../../../../../pdf/src/shared/ipc'
import { quadToRect } from '../../../../../../../pdf/src/renderer/annotations'
import {
  lastLineQuad,
  markupKey,
  NOTE_HEIGHT,
  NOTE_WIDTH,
  quadsOfMatch,
  type NoteLink,
} from '../../../../../../../pdf/src/renderer/note-links'
import type { Rgb } from '../../../../../../../pdf/src/renderer/selection-colors'
import type { Op } from '../../edit/types'
import { deleteMarkupOps, MARKUP_TYPES, type MarkupMatch, type MarkupWorld } from './markupOps'
import { newNoteOp, noteDeleteOps } from './noteOps'
import { overlappingMarkups, uncoveredQuads } from './paintPlan'
import { runPdfPoint, type TextRun } from './textRuns'

export {
  findNoteLinks,
  lastLineQuad,
  markupKey,
  NOTE_HEIGHT,
  NOTE_LINK_SLACK_PT,
  NOTE_WIDTH,
  type NoteLink,
} from '../../../../../../../pdf/src/renderer/note-links'

/** The light highlight under a linked note (tunable). */
export const NOTE_LINK_HIGHLIGHT: Rgb = [1, 0.95, 0.6]

/** Space between the line end and the note, and from the page edge (PDF units). Tunable. */
export const NOTE_GAP_PT = 4
export const NOTE_EDGE_INSET_PT = 2

/** The part of the page geometry the anchor needs (PC PageGeom: width and crop origin). */
export interface NotePageGeom {
  readonly pw: number
  readonly x0?: number
}

/**
 * The right end of the text on a line: the largest x of the page's text runs whose box
 * holds the line's middle height (both columns of a two-column page count, so a note
 * never lands between them). `null` without runs on that height.
 */
export function lineTextRight(
  lastQuad: readonly number[],
  runs: readonly TextRun[],
): number | null {
  const [, y1, , y2] = quadToRect([...lastQuad])
  const mid = (y1 + y2) / 2
  let right: number | null = null
  for (const run of runs) {
    const bottom = run.ascent - run.height
    const corners = [
      runPdfPoint(run, 0, bottom),
      runPdfPoint(run, run.width, bottom),
      runPdfPoint(run, 0, run.ascent),
      runPdfPoint(run, run.width, run.ascent),
    ]
    const ys = corners.map((c) => c[1])
    if (mid < Math.min(...ys) || mid > Math.max(...ys)) continue
    const runRight = Math.max(...corners.map((c) => c[0]))
    if (right === null || runRight > right) right = runRight
  }
  return right
}

/**
 * Where a linked note goes (its top-left, PDF user space): right of the text on the
 * last line (`runs`: the page's text runs; without them, right of the line itself),
 * vertically centered on it, so it does not cover the text; inside the page's right
 * edge when there is no room in the margin. The right edge is the unrotated PDF-space
 * edge (crop origin + width).
 */
export function noteAnchorFor(
  lastQuad: readonly number[],
  page: NotePageGeom,
  runs: readonly TextRun[] = [],
): [number, number] {
  const [, y1, x2, y2] = quadToRect([...lastQuad])
  const right = (page.x0 ?? 0) + page.pw
  let x = Math.max(x2, lineTextRight(lastQuad, runs) ?? x2) + NOTE_GAP_PT
  if (x + NOTE_WIDTH > right - NOTE_EDGE_INSET_PT) x = right - NOTE_EDGE_INSET_PT - NOTE_WIDTH
  return [x, (y1 + y2) / 2 + NOTE_HEIGHT / 2]
}

export interface LinkedNoteInput {
  readonly world: MarkupWorld
  readonly pageIndex: number
  /** The selected text's quads on the page. */
  readonly quads: readonly number[][]
  /** The pending note's id (the caller's `newEditId`). */
  readonly noteId: string
  readonly contents: string
  readonly author: string
  readonly now: number
  readonly page: NotePageGeom
  /** The page's text runs, so the note goes right of the line's text (noteAnchorFor). */
  readonly runs?: readonly TextRun[]
  readonly highlightColor?: Rgb
  readonly noteColor?: Rgb
}

/**
 * The covering markup a note joins when the selection adds no highlight of its own:
 * one that touches the selection's last line if any, then the one whose last line is
 * nearest that line, so `findNoteLinks` pairs the note with it on reopen.
 */
function pairedCover(
  covering: readonly MarkupMatch[],
  selectionLast: readonly number[],
): { last: number[]; markup: MarkupMatch } | null {
  const [, sy1, , sy2] = quadToRect([...selectionLast])
  const selMid = (sy1 + sy2) / 2
  let best: { last: number[]; markup: MarkupMatch } | null = null
  let bestScore = Infinity
  for (const m of covering) {
    const quads = quadsOfMatch(m)
    const last = lastLineQuad(quads)
    if (!last) continue
    const onLastLine = quads.some((q) => quadsOverlapY(q, selectionLast))
    const [, y1, , y2] = quadToRect([...last])
    const score = (onLastLine ? 0 : 1e6) + Math.abs((y1 + y2) / 2 - selMid)
    if (score < bestScore) {
      best = { last, markup: m }
      bestScore = score
    }
  }
  return best
}

/** Whether two quads share some height (the same text line). */
function quadsOverlapY(a: readonly number[], b: readonly number[]): boolean {
  const [, ay1, , ay2] = quadToRect([...a])
  const [, by1, , by2] = quadToRect([...b])
  return Math.min(ay2, by2) > Math.max(ay1, by1)
}

/**
 * The ops for one `services.dispatch` (one undo step): a light highlight on the
 * selected text no markup of any type covers yet (none when it is already marked, so
 * no second layer), then the note right of the last line of the markup it pairs with:
 * the new highlight, or else the covering markup (see `pairedCover`), so the pair is
 * found again on reopen and deleted as one.
 */
export function linkedNoteOps(input: LinkedNoteInput): Op[] {
  const last = lastLineQuad(input.quads)
  if (!last) return []
  const covering = MARKUP_TYPES.flatMap((type) =>
    overlappingMarkups(input.world, input.pageIndex, type, input.quads),
  )
  const rest = uncoveredQuads(input.quads, covering.flatMap(quadsOfMatch))
  const cover = rest.length > 0 ? null : pairedCover(covering, last)
  const anchorLine = (rest.length > 0 ? lastLineQuad(rest) : cover?.last) ?? last
  const markupId = `${input.noteId}m`
  const memoOf = rest.length > 0 ? `p:${markupId}` : cover && markupKey(cover.markup)
  const ops: Op[] = []
  if (rest.length > 0) {
    const markup: MarkupInput = {
      pageIndex: input.pageIndex,
      type: 'highlight',
      color: [...(input.highlightColor ?? NOTE_LINK_HIGHLIGHT)],
      quads: rest,
    }
    ops.push({ op: 'addMarkup', id: markupId, markup })
  }
  ops.push(
    newNoteOp({
      id: input.noteId,
      pageIndex: input.pageIndex,
      at: noteAnchorFor(anchorLine, input.page, input.runs),
      contents: input.contents,
      author: input.author,
      now: input.now,
      ...(input.noteColor ? { color: input.noteColor } : {}),
      ...(memoOf ? { memoOf } : {}),
    }),
  )
  return ops
}

/**
 * Delete a pair as one: the markup, and the note thread whole (noteOps
 * `noteDeleteOps` walks `threadSubtree`, so replies, saved or pending, go too).
 */
export function linkedDeleteOps(link: NoteLink): Op[] {
  return [...deleteMarkupOps(link.markup), ...noteDeleteOps(link.note)]
}
