// A page whose box changes at the next save (spec S11): how the viewer and the edit layers see
// it before that. An unsaved "add margin" makes the box bigger: the new part is plain paper. An
// unsaved "remove margin" shows the page at the size it goes back to, so nothing can be written
// where the page is about to end. A margin belongs to the page-box edge it was added at: when
// the page is turned later it turns with the page, so it can be on any side of the screen, and
// the file's own picture of the page then does not start at the top left corner (`filePageCss`).
import type { PageGeom } from '../../../../../../pdf/src/shared/page-geom'
import { geomUserBox, normRot, pdfToView } from '../../../../../../pdf/src/shared/page-geom'
import type { PageBoxEdge, PageMarginInput } from '../../../../../../pdf/src/shared/ipc'

/** One unsaved margin change of a page (as `setPageMargin`). */
export interface PageGrowth {
  readonly side: 'right' | 'bottom'
  /** Width of the added margin in PDF points; 0 when the page only loses its saved margin. */
  readonly amount: number
  /** The page-box edge that grows; absent = the one shown on `side` now. */
  readonly edge?: PageBoxEdge
  /** The box the page goes back to first (its saved margin is being removed). */
  readonly box?: readonly [number, number, number, number]
}

/** The page-box edge shown on `side` (same table as apps/pdf/src/main/page-margin.ts). */
export function shownEdge(rot: number, side: 'right' | 'bottom'): PageBoxEdge {
  const quarter = normRot(rot) as 0 | 90 | 180 | 270
  return side === 'right'
    ? ({ 0: 'x2', 90: 'y2', 180: 'x1', 270: 'y1' } as const)[quarter]
    : ({ 0: 'y1', 90: 'x2', 180: 'y2', 270: 'x1' } as const)[quarter]
}

/**
 * `geom` with the margin change made, like the save's `applyPageMargin`: back to `box` when
 * there is one, then the edge moves out by `amount` points. No growth returns `geom`.
 */
export function grownPageGeom(geom: PageGeom, growth: PageGrowth | undefined): PageGeom {
  if (!growth) return geom
  const unit = geom.userUnit ?? 1
  const base = growth.box ? withBox(geom, growth.box) : geom
  const a = growth.amount
  if (!(a > 0)) return base
  switch (growth.edge ?? shownEdge(geom.rot, growth.side)) {
    case 'x2':
      return { ...base, pw: base.pw + a * unit }
    case 'y2':
      return { ...base, ph: base.ph + a * unit }
    case 'x1':
      return { ...base, pw: base.pw + a * unit, x0: (base.x0 ?? 0) - a }
    case 'y1':
      return { ...base, ph: base.ph + a * unit, y0: (base.y0 ?? 0) - a }
    default:
      return base
  }
}

/** What a pending margin entry does to the page box; undefined when it changes nothing shown. */
export function growthOf(margin: PageMarginInput | undefined): PageGrowth | undefined {
  if (!margin) return undefined
  if ('remove' in margin) {
    return margin.originalBox ? { side: 'right', amount: 0, box: margin.originalBox } : undefined
  }
  return {
    side: margin.side,
    amount: margin.amount,
    ...(margin.edge ? { edge: margin.edge } : {}),
    ...(margin.removeSaved && margin.originalBox ? { box: margin.originalBox } : {}),
  }
}

/** The pending changes of `setPageMargin` by page; undefined when there are none. */
export function pendingGrowth(
  margins: ReadonlyMap<number, PageMarginInput> | undefined,
): ReadonlyMap<number, PageGrowth> | undefined {
  if (!margins || margins.size === 0) return undefined
  const out = new Map<number, PageGrowth>()
  for (const [page, m] of margins) {
    const growth = growthOf(m)
    if (growth) out.set(page, growth)
  }
  return out.size > 0 ? out : undefined
}

/** `geom` with `box` (PDF user space) as its page box. */
function withBox(geom: PageGeom, box: readonly number[]): PageGeom {
  const unit = geom.userUnit ?? 1
  const [x1, y1, x2, y2] = box as [number, number, number, number]
  return { ...geom, x0: x1, y0: y1, pw: (x2 - x1) * unit, ph: (y2 - y1) * unit }
}

/**
 * The display place (scale 1) where the file's page starts inside the page shown as `shown`;
 * `view` is the visible box PDF.js reads from the file. Not (0, 0) when an unsaved margin is on
 * its left or top, or a saved one there is being removed.
 */
export function filePageOrigin(shown: PageGeom, view: readonly number[]): [number, number] {
  const { left, top } = filePageCss(shown, withBox(shown, view), 1)
  return [left, top]
}

/**
 * Where the file's own picture of the page goes inside the page shown as `shown` (display
 * units × `scale`, from its top left corner). It reaches past the page where a saved margin is
 * being removed. `file` is the page as the file has it, with the same rotation.
 */
export function filePageCss(
  shown: PageGeom,
  file: PageGeom,
  scale: number,
): { left: number; top: number; width: number; height: number } {
  const [x1, y1, x2, y2] = geomUserBox(file)
  const [ax, ay] = pdfToView(shown, x1, y1)
  const [bx, by] = pdfToView(shown, x2, y2)
  return {
    left: Math.min(ax, bx) * scale,
    top: Math.min(ay, by) * scale,
    width: Math.abs(bx - ax) * scale,
    height: Math.abs(by - ay) * scale,
  }
}
