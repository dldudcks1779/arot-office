// The box highlighter on pages with almost no text (spec 3.2): on a sparse page (a
// scan, or a scan with only a page number or a header) a drag that starts away from
// any text draws a box, and lifting the finger turns the box into one highlight with a
// single quad. Normal text pages never make boxes. A box is always a highlight, in the
// chosen slot's color, even when the slot is an underline, squiggly or strikeout.
import type { MarkupInput, MarkupType } from '../../../../../../../pdf/src/shared/ipc'
import type { Rgb } from '../../../../../../../pdf/src/renderer/selection-colors'
import { caretAt, type TextRun } from './textRuns'

/** A page is sparse when its text boxes cover less than this share of the page. Tunable. */
export const SPARSE_TEXT_RATIO = 0.03

/** Boxes narrower or lower than this (PDF units) are dropped. Tunable. */
export const AREA_MIN_SIDE_PT = 8

export interface PageSize {
  readonly width: number
  readonly height: number
}

/** The share of the page the text runs' boxes cover (overlaps counted twice). */
export function textAreaRatio(runs: readonly TextRun[], page: PageSize): number {
  const area = page.width * page.height
  if (!(area > 0)) return 0
  const text = runs.reduce((sum, r) => sum + Math.abs(r.width * r.height), 0)
  return text / area
}

/** A page with almost no text: no runs at all, or text below SPARSE_TEXT_RATIO. */
export function isSparseTextPage(
  runs: readonly TextRun[],
  page: PageSize,
  ratio = SPARSE_TEXT_RATIO,
): boolean {
  return runs.length === 0 || textAreaRatio(runs, page) < ratio
}

/**
 * Whether a drag starting at `start` (PDF user space) draws a box: no text within
 * `reach` PDF units (the caller converts its START_REACH_PX by the zoom) on a sparse page.
 */
export function startsAreaHighlight(
  runs: readonly TextRun[],
  page: PageSize,
  start: readonly [number, number],
  reach: number,
): boolean {
  if (!isSparseTextPage(runs, page)) return false
  return caretAt(runs, start[0], start[1], reach) === null
}

const isRgb = (c: readonly number[]): boolean =>
  c.length === 3 && c.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)

/**
 * The highlight a box becomes: one quad in the PC order [x1,yMax,x2,yMax,x1,yMin,x2,yMin]
 * from two corners in any order. Null when the box is too small or the input is not
 * one the PC addMarkup op accepts.
 */
export function areaHighlightInput(
  pageIndex: number,
  rect: readonly [number, number, number, number],
  color: Rgb,
  minSide = AREA_MIN_SIDE_PT,
): MarkupInput | null {
  if (!rect.every(Number.isFinite) || !isRgb(color) || !Number.isInteger(pageIndex)) return null
  const x1 = Math.min(rect[0], rect[2])
  const x2 = Math.max(rect[0], rect[2])
  const yMin = Math.min(rect[1], rect[3])
  const yMax = Math.max(rect[1], rect[3])
  if (x2 - x1 < minSide || yMax - yMin < minSide) return null
  return {
    pageIndex,
    type: 'highlight',
    color: [...color],
    quads: [[x1, yMax, x2, yMax, x1, yMin, x2, yMin]],
  }
}

/** The type a box is painted with: always a highlight, whatever the slot. */
export function areaKindFor(_slotKind: MarkupType): 'highlight' {
  return 'highlight'
}

/** True when the slot was not a highlight (the caller may show a one-time notice). */
export function areaKindNotice(slotKind: MarkupType): boolean {
  return slotKind !== 'highlight'
}
