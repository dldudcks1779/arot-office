/**
 * Picking a hand-highlighter stroke, saved or not, with no tool armed (spec S14). It lies over
 * the words it marks, so it takes no pointer target of its own: a drag from those words must
 * still select them. The page's plain click asks here instead, as for text highlights.
 */
import type { LocalDrawing } from '../DrawLayer'
import { rewriteInkTool, type SavedEditableAnnot } from '../../shared/saved-annots'

/** A saved stroke shown as a highlighter: this app's, or another app's see-through ink */
export const isHighlighterInk = (a: SavedEditableAnnot): boolean =>
  rewriteInkTool(a) === 'highlighter'

/** A pending stroke of the hand highlighter */
export const isHighlighterDrawing = (d: LocalDrawing['input']): boolean =>
  d.kind === 'ink' && d.tool === 'highlighter'

/** Narrowest target and the slack beside a stroke, in screen pixels (as InkLayer's targets) */
const MIN_TARGET_PX = 12
const SLACK_PX = 8

function distanceToPath(path: readonly number[], x: number, y: number): number {
  let best = Infinity
  for (let i = 0; i + 1 < path.length; i += 2) {
    const [ax, ay] = [path[i]!, path[i + 1]!]
    const [bx, by] = [path[i + 2] ?? ax, path[i + 3] ?? ay]
    const [dx, dy] = [bx - ax, by - ay]
    const len2 = dx * dx + dy * dy
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy))
  }
  return best
}

/** How wide the target of a stroke `width` units wide is, in screen pixels */
export const highlighterTargetPx = (width: number, pxPerUnit: number): number =>
  Math.max(MIN_TARGET_PX, width * pxPerUnit + SLACK_PX)

const isAt = (
  d: { paths: readonly number[][]; width: number },
  x: number,
  y: number,
  pxPerUnit: number,
): boolean => {
  const reach = highlighterTargetPx(d.width, pxPerUnit) / 2 / pxPerUnit
  return d.paths.some((p) => distanceToPath(p, x, y) <= reach)
}

/** The topmost pending highlighter stroke at (x, y); as highlighterInkAt */
export function pendingHighlighterAt(
  drawings: readonly LocalDrawing[],
  x: number,
  y: number,
  pxPerUnit: number,
): LocalDrawing | null {
  const at = drawings.filter(
    ({ input: d }) => d.kind === 'ink' && isHighlighterDrawing(d) && isAt(d, x, y, pxPerUnit),
  )
  return at.at(-1) ?? null
}

/**
 * The topmost saved highlighter stroke at (x, y) in PDF space, never a signature.
 * `pxPerUnit` is the size of one PDF unit on screen (zoom times the page's user unit).
 */
export function highlighterInkAt(
  annots: readonly SavedEditableAnnot[],
  x: number,
  y: number,
  pxPerUnit: number,
): SavedEditableAnnot | null {
  for (let i = annots.length - 1; i >= 0; i--) {
    const a = annots[i]!
    if (a.type !== 'ink' || a.signature || !isHighlighterInk(a)) continue
    if (isAt(a, x, y, pxPerUnit)) return a
  }
  return null
}
