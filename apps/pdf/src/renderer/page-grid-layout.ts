/**
 * Pure layout, sizing, persistence and keyboard navigation helpers for the PDF
 * Page Grid view (all pages laid out in a scrollable multi-column grid).
 */

export const PAGE_GRID_SIZE_KEY = 'genoffice-pdf-page-grid-size'
export const PAGE_GRID_SIZE_DEFAULT = 180
export const PAGE_GRID_SIZE_MIN = 110
export const PAGE_GRID_SIZE_MAX = 420
export const PAGE_GRID_SIZE_STEP = 20

/** Horizontal/vertical padding inside each grid cell (px, matches DESIGN.md spacing) */
export const PAGE_GRID_ITEM_PAD = 6
/** Border width of the page frame inside each cell (px per side) */
export const PAGE_GRID_BOX_BORDER = 2
/** Gap between grid columns and rows (px, matches DESIGN.md spacing) */
export const PAGE_GRID_GAP = 16
/** Horizontal padding of the grid canvas (px, matches DESIGN.md spacing) */
export const PAGE_GRID_PAD_X = 24
/** Cap extremely tall narrow pages so a single banner page cannot stretch an entire row */
export const PAGE_GRID_MAX_ASPECT_HEIGHT_RATIO = 1.8

type GridStorage = Pick<Storage, 'getItem' | 'setItem'>

export function clampPageGridSize(px: number): number {
  if (!Number.isFinite(px)) return PAGE_GRID_SIZE_DEFAULT
  return Math.round(Math.min(Math.max(px, PAGE_GRID_SIZE_MIN), PAGE_GRID_SIZE_MAX))
}

export function stepPageGridSize(px: number, dir: 1 | -1): number {
  return clampPageGridSize(clampPageGridSize(px) + dir * PAGE_GRID_SIZE_STEP)
}

export function loadPageGridSize(storage: Pick<Storage, 'getItem'> = localStorage): number {
  try {
    const raw = storage.getItem(PAGE_GRID_SIZE_KEY)
    if (raw === null) return PAGE_GRID_SIZE_DEFAULT
    const saved = Number(raw)
    return Number.isFinite(saved) && saved > 0 ? clampPageGridSize(saved) : PAGE_GRID_SIZE_DEFAULT
  } catch {
    return PAGE_GRID_SIZE_DEFAULT
  }
}

export function savePageGridSize(px: number, storage: GridStorage = localStorage): void {
  try {
    storage.setItem(PAGE_GRID_SIZE_KEY, String(clampPageGridSize(px)))
  } catch {
    // storage unavailable: the chosen tile size still holds for this session
  }
}

/** Outer width (px) of one CSS Grid column track for the given thumbnail box width */
export function pageGridTrackWidth(tileSize: number): number {
  return clampPageGridSize(tileSize) + PAGE_GRID_ITEM_PAD * 2
}

/**
 * Exact number of columns rendered by `repeat(auto-fill, <track>px)` inside a
 * container of `containerWidth` px (with symmetric horizontal padding `padX` and `gap`).
 */
export function pageGridColumns(
  containerWidth: number,
  tileSize: number,
  gap = PAGE_GRID_GAP,
  padX = PAGE_GRID_PAD_X,
): number {
  const track = pageGridTrackWidth(tileSize)
  const available = containerWidth - padX * 2
  if (!Number.isFinite(available) || available <= track) return 1
  return Math.max(1, Math.floor((available + gap) / (track + gap)))
}

/**
 * Outer CSS width (px) of the page frame box inside a cell. Portrait/landscape
 * pages use the full `tileSize`; unusually tall narrow pages shrink their width
 * so their height stays within `tileSize * PAGE_GRID_MAX_ASPECT_HEIGHT_RATIO`.
 */
export function pageGridBoxWidth(tileSize: number, pageWidth: number, pageHeight: number): number {
  const target = clampPageGridSize(tileSize)
  if (!(pageWidth > 0) || !(pageHeight > 0)) return target
  const maxH = target * PAGE_GRID_MAX_ASPECT_HEIGHT_RATIO
  const widthForMaxH = Math.floor(maxH * (pageWidth / pageHeight))
  return Math.max(40, Math.min(target, widthForMaxH))
}

/** Inner drawable content width (px) of a page frame box (subtracting borders) */
export function pageGridContentWidth(boxWidth: number): number {
  return Math.max(24, Math.floor(boxWidth) - PAGE_GRID_BOX_BORDER * 2)
}

/** Next focused visible index for grid arrow / Home / End navigation, or null for unhandled keys */
export function pageGridNextIndex(
  currentIndex: number,
  count: number,
  cols: number,
  key: string,
): number | null {
  if (count <= 0) return null
  const idx = Math.min(Math.max(0, Math.floor(currentIndex)), count - 1)
  const step = Math.max(1, Math.floor(cols))
  switch (key) {
    case 'ArrowRight':
      return Math.min(count - 1, idx + 1)
    case 'ArrowLeft':
      return Math.max(0, idx - 1)
    case 'ArrowDown':
      return Math.min(count - 1, idx + step)
    case 'ArrowUp':
      return Math.max(0, idx - step)
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}

/**
 * Which side of a target tile gets the insertion indicator during a grid drag.
 * Mirrors movePage / moveBlockOrder semantics: moving toward the end lands after
 * the target, moving toward the start lands before it.
 */
export function pageGridDropSide(
  from: number | null,
  to: number,
  draggedOrigIndices: readonly number[],
  targetOrigIdx: number,
): 'before' | 'after' | null {
  if (from === null || from === to) return null
  if (draggedOrigIndices.includes(targetOrigIdx)) return null
  return to > from ? 'after' : 'before'
}
