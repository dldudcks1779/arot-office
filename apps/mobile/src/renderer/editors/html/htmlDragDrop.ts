// Drag-to-move geometry and drop-target resolution for the script-less HTML preview frame.
// Mirrors the drop target rules of `apps/html/src/renderer/preview/inspector.js` using the
// desktop `TABLE_LIST_PARTS` set, while respecting the 48px touch target and 24px edge guard.
import { TABLE_LIST_PARTS } from '../../../../../html/src/renderer/document/insert-presets'
import { ATOMIC_TAGS } from './htmlElementEdit'
import { SID_ATTR } from './htmlPreview'

/** Minimum pointer travel (px) from the grip before a drag starts. */
export const DRAG_START_PX = 6

/** Screen edge exclusion zone (px) kept free of drag handles (design system 5.3). */
export const EDGE_GUARD_PX = 24

/** Touch target size (px) of the drag grip (`--m-hit`). */
export const GRIP_HIT_PX = 48

/** Width (px) reserved for the labeled drag grip pill when clamping inside the stage. */
const GRIP_WIDTH_PX = 84

/** Distance (px) from the top/bottom of the preview stage that triggers auto-scrolling. */
export const AUTO_SCROLL_ZONE_PX = 48

/** Scroll step (px) per animation frame while holding near the stage edge. */
export const AUTO_SCROLL_STEP_PX = 14

const FORMULA_SELECTOR = 'span[data-latex],div[data-latex]'

export interface RectBox {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export type GripBox = RectBox

export interface DropTarget {
  readonly refSid: number
  readonly position: 'before' | 'after'
  readonly horizontal: boolean
  readonly rect: RectBox
}

/**
 * Places the 48px-tall drag grip above the top-right corner of `box`, falling back below or inside,
 * while never letting the grip enter the 24px left/right edge-swipe exclusion zones.
 */
export function computeDragGripPosition(
  box: RectBox,
  stage: { readonly width: number; readonly height: number },
): GripBox {
  const width = Math.max(
    GRIP_HIT_PX,
    Math.min(GRIP_WIDTH_PX, Math.max(GRIP_HIT_PX, stage.width - EDGE_GUARD_PX * 2)),
  )
  const height = GRIP_HIT_PX
  const maxLeft = Math.max(EDGE_GUARD_PX, stage.width - EDGE_GUARD_PX - width)
  const preferredLeft = box.left + box.width - width
  const left = Math.min(maxLeft, Math.max(EDGE_GUARD_PX, preferredLeft))

  const above = box.top - height
  const below = box.top + box.height
  let top: number
  if (above >= 4) {
    top = above
  } else if (below + height <= stage.height - 4) {
    top = below
  } else {
    top = Math.min(Math.max(4, box.top + 4), Math.max(4, stage.height - height - 4))
  }
  return { left, top, width, height }
}

/** Auto-scroll step (px) when the pointer enters the top or bottom 48px of the stage. */
export function computeAutoScrollDelta(
  clientY: number,
  stageTop: number,
  stageBottom: number,
): number {
  if (stageBottom - stageTop <= AUTO_SCROLL_ZONE_PX * 2) return 0
  if (clientY < stageTop + AUTO_SCROLL_ZONE_PX) return -AUTO_SCROLL_STEP_PX
  if (clientY > stageBottom - AUTO_SCROLL_ZONE_PX) return AUTO_SCROLL_STEP_PX
  return 0
}

function sidOf(el: Element | null): number | null {
  const raw = el?.getAttribute(SID_ATTR)
  if (!raw) return null
  const n = Number(raw)
  return Number.isInteger(n) ? n : null
}

/**
 * Nearest selectable element matching desktop `inspector.js` `targetOf`:
 * LaTeX formula wrappers (`span[data-latex],div[data-latex]`) with a sid and
 * atomic subtrees (`svg`, `math`, `canvas`, etc.) select as a whole.
 */
export function resolveSelectableTarget(node: Element | null, doc: Document): Element | null {
  if (!node) return null
  const formula = node.closest(FORMULA_SELECTOR)
  if (formula && sidOf(formula) !== null) return formula
  let el: Element = node
  for (let cur: Element | null = el; cur && cur !== doc.documentElement; cur = cur.parentElement) {
    if (ATOMIC_TAGS.has(cur.localName.toLowerCase())) el = cur
  }
  if (el === doc.documentElement || el === doc.body) return null
  return el
}

/**
 * Resolves the drop target under `(clientX, clientY)` inside `frameDoc` while dragging `dragEl`.
 * Matches `dropTargetAt` in `apps/html/src/renderer/preview/inspector.js`:
 * - list/table parts (`TABLE_LIST_PARTS`) only pair with their own tag
 * - non-part blocks land next to the enclosing list/table instead of inside it
 * - flex-row, grid, inline and table-cell layouts split left/right instead of top/bottom
 */
export function resolveDropTarget(
  frameDoc: Document,
  dragEl: Element,
  clientX: number,
  clientY: number,
): DropTarget | null {
  if (typeof frameDoc.elementsFromPoint !== 'function') return null
  const view = frameDoc.defaultView
  const dragTag = dragEl.tagName.toLowerCase()
  const candidates = frameDoc.elementsFromPoint(clientX, clientY)

  for (const cand of candidates) {
    if (cand === frameDoc.body || cand === frameDoc.documentElement) continue
    if (dragEl === cand || dragEl.contains(cand)) continue
    let el = resolveSelectableTarget(cand, frameDoc)
    if (!el) continue
    if (TABLE_LIST_PARTS.has(dragTag)) {
      if (el.tagName.toLowerCase() !== dragTag) continue
    } else {
      while (
        TABLE_LIST_PARTS.has(el.tagName.toLowerCase()) &&
        el.parentElement &&
        el.parentElement !== frameDoc.body
      ) {
        el = el.parentElement
      }
      if (TABLE_LIST_PARTS.has(el.tagName.toLowerCase())) continue
    }
    const refSid = sidOf(el)
    if (refSid === null || !el.parentElement || el.parentElement === frameDoc.documentElement) {
      continue
    }
    if (dragEl === el || dragEl.contains(el)) continue

    const r = el.getBoundingClientRect()
    const ps = view?.getComputedStyle(el.parentElement)
    const es = view?.getComputedStyle(el)
    const pDisplay = ps?.display ?? ''
    const pDir = ps?.flexDirection ?? ''
    const eDisplay = es?.display ?? ''
    const horizontal =
      (pDisplay.includes('flex') && !pDir.startsWith('column')) ||
      pDisplay.includes('grid') ||
      eDisplay.startsWith('inline') ||
      eDisplay === 'table-cell'
    const position: 'before' | 'after' = horizontal
      ? clientX < r.left + r.width / 2
        ? 'before'
        : 'after'
      : clientY < r.top + r.height / 2
        ? 'before'
        : 'after'

    return {
      refSid,
      position,
      horizontal,
      rect: { left: r.left, top: r.top, width: r.width, height: r.height },
    }
  }
  return null
}
