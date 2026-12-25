/** Read-only looks at the page editor's frame: the page on screen and how the zoom fits. */

export interface StudioPlace {
  /** The number the document gives the page; not always its place in the document. */
  readonly page: number
  readonly count: number
}

/**
 * The two numbers of the page editor's status line ("3 / 12" in whatever words the language
 * puts around them); null while it does not say two numbers.
 */
export function readStudioPlace(doc: Document): StudioPlace | null {
  const numbers = doc.getElementById('sb-page')?.textContent?.match(/\d+/g)
  if (numbers?.length !== 2) return null
  const [page, count] = numbers.map(Number)
  return count > 0 ? { page, count } : null
}

/** Whether the page editor last said that a link is under the pointer: its address and the hand. */
export function overStudioLink(doc: Document): boolean {
  const surface = doc.getElementById('scroll-container')
  return surface !== null && surface.title !== '' && surface.style.cursor === 'pointer'
}

/**
 * Asks the page editor anew, by a pointer that moves to the place, whether a link is there. What
 * it said before may be from before a scroll; a state in which it does not look finds none.
 */
export function studioLinkAt(doc: Document, target: EventTarget, x: number, y: number): boolean {
  const surface = doc.getElementById('scroll-container')
  if (!surface?.contains(target as Node)) return false
  surface.removeAttribute('title')
  surface.style.cursor = ''
  target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }))
  return overStudioLink(doc)
}

/** The frame padding the page editor keeps beside a page fitted to the width. */
const FIT_FRAME_PX = 40

export interface StudioFit {
  readonly zoom: number
  readonly width: number
}

/** The fitted zoom at `width`, from a fit at another width; 0 when it cannot be told. */
export function studioFitZoom(fit: StudioFit | null, width: number): number {
  if (!fit || fit.width <= FIT_FRAME_PX || width <= FIT_FRAME_PX) return 0
  return (fit.zoom * (width - FIT_FRAME_PX)) / (fit.width - FIT_FRAME_PX)
}

const PAGE_GAP = 10
const MIN_PAGE_GAP_PX = 6
/** The page editor says its zoom in whole percents. */
const ZOOM_ROUNDING = 0.01

/**
 * Where each page starts in the scrolled content, the gap above it left out. Null when the
 * pages' heights do not add up to the editor's own height (several columns, another layout).
 * `zoom` is what the page editor says.
 */
export function studioPageTops(
  heights: readonly number[],
  contentHeight: number,
  zoom: number,
): number[] | null {
  const sum = heights.reduce((all, height) => all + height, 0)
  if (heights.length === 0 || !(sum > 0) || !(contentHeight > 0)) return null
  const gaps = heights.length + 1
  let exact = (contentHeight - gaps * MIN_PAGE_GAP_PX) / sum
  if (exact * PAGE_GAP > MIN_PAGE_GAP_PX) exact = contentHeight / (sum + gaps * PAGE_GAP)
  if (Math.abs(exact - zoom) > ZOOM_ROUNDING) return null
  const gap = Math.max(MIN_PAGE_GAP_PX, PAGE_GAP * exact)
  let next = gap
  return heights.map((height) => {
    const top = next
    next += height * exact + gap
    return top
  })
}

/** The page (0-based, as it lies in the document) at `offset` of the scrolled content. */
export function studioPageAt(tops: readonly number[], offset: number): number {
  let page = 0
  while (page + 1 < tops.length && tops[page + 1] <= offset) page += 1
  return page
}
