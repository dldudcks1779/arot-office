import { pdfRectToCss } from './annotations'
import type { PageGeom } from './annotations'

/** Match bounding box in CSS pixels relative to its page's top-left corner */
export interface MatchBox {
  left: number
  top: number
  width: number
  height: number
}

/** Page top-left position in scroll-container content coordinates (CSS px) */
export interface PageOffset {
  left: number
  top: number
}

/** Current scroll-container viewport metrics (CSS px) */
export interface ScrollViewport {
  scrollLeft: number
  scrollTop: number
  clientWidth: number
  clientHeight: number
  scrollWidth?: number
  scrollHeight?: number
}

/** Inputs to compute a page's horizontal content offset inside `.pdf-scroll` */
export interface RowPageLeftInput {
  /** Displayed px widths of each page in the row, in visual left-to-right order */
  rowWidths: readonly number[]
  /** 0-based column index of the target page within the row */
  colIdx: number
  /** Cover-mode [startSpace, endSpace] inline margins around the row's pages */
  coverSpacing?: readonly [number, number]
  /** Flex gap between items in the row (PAGE_GAP) */
  gap: number
  /** Trailing width in the row beyond the pages (bilingual column + note margin, gaps included) */
  extraWidth?: number
  /** Horizontal padding on each side of `.pdf-scroll` (SCROLL_PAD) */
  scrollPad: number
  /** Scroll container clientWidth */
  clientWidth: number
}

/** Horizontal breathing margin when scrolling an off-screen match into view */
export const MATCH_SCROLL_MARGIN_X = 24

/** Union of a match's PDF-space rects in displayed page CSS pixels (rotation-aware) */
export function matchCssBounds(
  geom: PageGeom,
  rects: readonly [number, number, number, number][],
  scale: number,
): MatchBox {
  if (rects.length === 0) return { left: 0, top: 0, width: 0, height: 0 }
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const r of rects) {
    const b = pdfRectToCss(geom, r, scale)
    left = Math.min(left, b.left)
    top = Math.min(top, b.top)
    right = Math.max(right, b.left + b.width)
    bottom = Math.max(bottom, b.top + b.height)
  }
  return { left, top, width: right - left, height: bottom - top }
}

/** Horizontal offset of a page's left edge in `.pdf-scroll` content coordinates */
export function rowPageLeft(input: RowPageLeftInput): number {
  const [startSpace, endSpace] = input.coverSpacing ?? [0, 0]
  const pagesWidth =
    startSpace +
    input.rowWidths.reduce((sum, w) => sum + w, 0) +
    input.gap * Math.max(0, input.rowWidths.length - 1) +
    endSpace
  const totalRowWidth = pagesWidth + (input.extraWidth ?? 0)
  const innerWidth = Math.max(0, input.clientWidth - input.scrollPad * 2)
  // `.pdf-row` uses `justify-content: safe center` inside LTR `.pdf-scroll` (padding: 0 scrollPad)
  const rowStart = input.scrollPad + Math.max(0, (innerWidth - totalRowWidth) / 2)
  let offset = startSpace
  for (let i = 0; i < input.colIdx; i++) {
    offset += (input.rowWidths[i] ?? 0) + input.gap
  }
  return rowStart + offset
}

const clampScroll = (value: number, max?: number): number => {
  const nonNegative = Math.max(0, value)
  return max !== undefined ? Math.min(nonNegative, Math.max(0, max)) : nonNegative
}

/** Target scroll position for revealing a search match inside the viewport */
export function matchScrollTarget(
  box: MatchBox,
  page: PageOffset,
  viewport: ScrollViewport,
  marginX = MATCH_SCROLL_MARGIN_X,
): { scrollLeft: number; scrollTop: number } {
  const matchLeft = page.left + box.left
  const matchRight = matchLeft + box.width
  const matchTop = page.top + box.top
  const matchBottom = matchTop + box.height

  const maxScrollLeft =
    viewport.scrollWidth !== undefined
      ? Math.max(0, viewport.scrollWidth - viewport.clientWidth)
      : undefined
  const maxScrollTop =
    viewport.scrollHeight !== undefined
      ? Math.max(0, viewport.scrollHeight - viewport.clientHeight)
      : undefined

  let scrollTop = viewport.scrollTop
  if (viewport.clientHeight > 0) {
    const visibleY =
      matchTop >= viewport.scrollTop && matchBottom <= viewport.scrollTop + viewport.clientHeight
    if (!visibleY) {
      const targetTop =
        box.height <= viewport.clientHeight && box.height > viewport.clientHeight * 0.65
          ? matchTop + (box.height - viewport.clientHeight) / 2
          : matchTop - viewport.clientHeight * 0.35
      scrollTop = clampScroll(targetTop, maxScrollTop)
    }
  }

  let scrollLeft = viewport.scrollLeft
  if (viewport.clientWidth > 0) {
    const visibleX =
      matchLeft >= viewport.scrollLeft && matchRight <= viewport.scrollLeft + viewport.clientWidth
    if (!visibleX) {
      if (box.width >= viewport.clientWidth) {
        scrollLeft = clampScroll(matchLeft + (box.width - viewport.clientWidth) / 2, maxScrollLeft)
      } else {
        const pad = Math.min(Math.max(0, marginX), (viewport.clientWidth - box.width) / 2)
        const targetLeft =
          matchLeft < viewport.scrollLeft
            ? matchLeft - pad
            : matchRight + pad - viewport.clientWidth
        scrollLeft = clampScroll(targetLeft, maxScrollLeft)
      }
    }
  }

  return { scrollLeft, scrollTop }
}
