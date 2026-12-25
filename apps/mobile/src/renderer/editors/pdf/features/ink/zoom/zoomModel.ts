// Zoom writing without React (spec S10): where the box on the page sits, how the writing strip
// maps onto it, and where the box goes next.
//
// Units: the box lives in page view units at 100% (the page as shown, rotation applied, y down,
// the units the page overlays use before their `scale`). The strip shows the box `zoom` times
// larger, so the box is (strip width / zoom) x (strip height / zoom) and keeps the strip's shape.
//
// The strip reuses the page writing surface and painter: they take a page geometry and a scale.
// `zoomSubGeom` is the page geometry moved so that its view origin is the box's top-left corner;
// with `scale = zoom` a point of the strip lands in the box, and the stroke is written in the
// page's own PDF user space (rotation and /UserUnit included), so it is a stroke of the same page.
import {
  geomDispSize,
  pdfToView,
  viewToPdf,
  type PageGeom,
} from '../../../../../../../../pdf/src/renderer/annotations'

/** The strip shows the box this many times larger at first (spec S10 "magnification 2.5"). */
export const ZOOM_DEFAULT = 2.5
export const ZOOM_MIN = 1.5
export const ZOOM_MAX = 6
/** Writing past this share of the strip width moves the box on (spec S10: 80% of the strip). */
export const ZOOM_ADVANCE_RATIO = 0.8
/** The left margin a new line starts at when the box was never placed by hand (share of page width). */
export const ZOOM_LINE_MARGIN = 0.08
/** The top margin of a next page the box moves to (share of page height). */
export const ZOOM_TOP_MARGIN = 0.06

/** localStorage key: the zoom kept on this device. */
export const ZOOM_WRITING_PREFS_KEY = 'ieum.mobile.pdf.zoomWriting'

export interface ZoomSize {
  readonly width: number
  readonly height: number
}

/** Where the box is: its page, its top-left corner (view units), and where a new line starts. */
export interface ZoomPlace {
  readonly pageIndex: number
  readonly x: number
  readonly y: number
  /** The left edge a new line starts at: where the person last put the box. */
  readonly lineStartX: number
}

/** The box rectangle on its page, view units. */
export interface ZoomBox {
  readonly pageIndex: number
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))

/** The page size in view units at 100%. */
export const pageViewSize = (geom: PageGeom): ZoomSize => geomDispSize(geom)

/**
 * The zoom kept within its range and so that the box fits on the page (a box larger than the page
 * would show past its edges).
 */
export function clampZoom(zoom: number, strip: ZoomSize, page: ZoomSize): number {
  const fit = Math.max(
    strip.width / Math.max(page.width, 1e-6),
    strip.height / Math.max(page.height, 1e-6),
  )
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : ZOOM_DEFAULT
  return Math.max(Math.min(Math.max(z, ZOOM_MIN), ZOOM_MAX), fit)
}

/** The box of a place at a zoom, kept on its page. */
export function zoomBox(place: ZoomPlace, zoom: number, strip: ZoomSize, page: ZoomSize): ZoomBox {
  const w = strip.width / zoom
  const h = strip.height / zoom
  return {
    pageIndex: place.pageIndex,
    x: clamp(place.x, 0, page.width - w),
    y: clamp(place.y, 0, page.height - h),
    w,
    h,
  }
}

/**
 * The page geometry whose view origin is the box's top-left corner: `pdfToView(sub, x, y)` is
 * `pdfToView(geom, x, y)` minus the box corner, and `viewToPdf` the other way. The size stays the
 * page's; only the crop origin moves (by the box corner turned into PDF user space).
 */
export function zoomSubGeom(geom: PageGeom, box: Pick<ZoomBox, 'x' | 'y'>): PageGeom {
  const [ax, ay] = viewToPdf(geom, 0, 0)
  const [bx, by] = viewToPdf(geom, box.x, box.y)
  return { ...geom, x0: (geom.x0 ?? 0) + (bx - ax), y0: (geom.y0 ?? 0) + (by - ay) }
}

/** A point of the strip (CSS px from its top-left) → PDF user space of the box's page. */
export function stripToPdf(
  geom: PageGeom,
  box: Pick<ZoomBox, 'x' | 'y'>,
  zoom: number,
  sx: number,
  sy: number,
): [number, number] {
  return viewToPdf(geom, box.x + sx / zoom, box.y + sy / zoom)
}

/** PDF user space of the page → a point of the strip (CSS px). */
export function pdfToStrip(
  geom: PageGeom,
  box: Pick<ZoomBox, 'x' | 'y'>,
  zoom: number,
  x: number,
  y: number,
): [number, number] {
  const [vx, vy] = pdfToView(geom, x, y)
  return [(vx - box.x) * zoom, (vy - box.y) * zoom]
}

/** Whether a stroke (PDF paths of the box's page) reaches past the advance line of the strip. */
export function reachesAdvance(
  geom: PageGeom,
  box: ZoomBox,
  paths: readonly (readonly number[])[],
  ratio = ZOOM_ADVANCE_RATIO,
): boolean {
  const line = box.x + box.w * ratio
  for (const path of paths) {
    for (let i = 0; i + 1 < path.length; i += 2) {
      if (pdfToView(geom, path[i]!, path[i + 1]!)[0] >= line) return true
    }
  }
  return false
}

/** Where the box goes next and whether that is another page (the caller scrolls to it). */
export interface ZoomStep {
  readonly place: ZoomPlace
  /** 'right': moved on in the line; 'line': the next line; 'page': the next page; 'none': stays. */
  readonly kind: 'right' | 'line' | 'page' | 'none'
}

/**
 * The box moves on (spec S10): to the right by the advance share of its width, so what was
 * written past the line shows at the strip's left. At the end of the line it first reaches the
 * page's right edge, then goes down one box height to the line start. Below the last line it goes
 * to the next page's top, or stays at the bottom of the last page. The next page is the one after
 * the box's in the order shown (`zoomNextPage`): `next.pageIndex` names it with its size.
 */
export function advancePlace(
  box: ZoomBox,
  lineStartX: number,
  page: ZoomSize,
  next: { readonly page: ZoomSize | null; readonly pageIndex?: number; readonly ratio?: number },
): ZoomStep {
  const ratio = next.ratio ?? ZOOM_ADVANCE_RATIO
  const eps = 1e-6
  const right = page.width - box.w
  const startX = clamp(lineStartX, 0, right)
  const at = (place: Omit<ZoomPlace, 'lineStartX'>, kind: ZoomStep['kind']): ZoomStep => ({
    place: { ...place, lineStartX: startX },
    kind,
  })
  const stepX = box.x + box.w * ratio
  if (stepX <= right + eps) return at({ pageIndex: box.pageIndex, x: stepX, y: box.y }, 'right')
  if (box.x < right - eps) return at({ pageIndex: box.pageIndex, x: right, y: box.y }, 'right')
  const lineY = box.y + box.h
  if (lineY + box.h <= page.height + eps) {
    return at({ pageIndex: box.pageIndex, x: startX, y: lineY }, 'line')
  }
  if (box.y + box.h < page.height - eps) {
    return at({ pageIndex: box.pageIndex, x: startX, y: page.height - box.h }, 'line')
  }
  if (next.page) {
    const nextStart = clamp(lineStartX, 0, next.page.width - box.w)
    return {
      place: {
        pageIndex: next.pageIndex ?? box.pageIndex + 1,
        x: nextStart,
        y: clamp(next.page.height * ZOOM_TOP_MARGIN, 0, next.page.height - box.h),
        lineStartX: nextStart,
      },
      kind: 'page',
    }
  }
  return at({ pageIndex: box.pageIndex, x: box.x, y: box.y }, 'none')
}

/**
 * The page after `pageIndex` the box moves on to: the next one in the order the pages are shown
 * (unsaved note pages in their place, the pending page order), passing the pages marked for
 * deletion; null at the end or for a page not shown.
 */
export function zoomNextPage(
  shown: readonly number[],
  deleted: ReadonlySet<number>,
  pageIndex: number,
): number | null {
  const at = shown.indexOf(pageIndex)
  if (at < 0) return null
  for (let i = at + 1; i < shown.length; i++) if (!deleted.has(shown[i]!)) return shown[i]!
  return null
}

/**
 * The page the box opens on: the page in view, or the nearest one shown after it (then before it)
 * when that one is marked for deletion; null when no page takes writing.
 */
export function zoomStartPage(
  shown: readonly number[],
  deleted: ReadonlySet<number>,
  current: number,
): number | null {
  const at = Math.max(0, shown.indexOf(current))
  for (let i = at; i < shown.length; i++) if (!deleted.has(shown[i]!)) return shown[i]!
  for (let i = at - 1; i >= 0; i--) if (!deleted.has(shown[i]!)) return shown[i]!
  return null
}

/** The box dragged by (dx, dy) view units from where the drag began, kept on the page. */
export function dragPlace(start: ZoomBox, dx: number, dy: number, page: ZoomSize): ZoomPlace {
  const x = clamp(start.x + dx, 0, page.width - start.w)
  return {
    pageIndex: start.pageIndex,
    x,
    y: clamp(start.y + dy, 0, page.height - start.h),
    lineStartX: x,
  }
}

/**
 * The zoom after the box's bottom-right handle was dragged by (dx, dy) view units: the box keeps
 * its top-left corner and the strip's shape, and takes the size the handle asks for along the
 * axis it moved more.
 */
export function resizeZoom(
  start: ZoomBox,
  dx: number,
  dy: number,
  strip: ZoomSize,
  page: ZoomSize,
): number {
  const byW = (start.w + dx) / Math.max(start.w, 1e-6)
  const byH = (start.h + dy) / Math.max(start.h, 1e-6)
  const factor = Math.abs(dx) * start.h >= Math.abs(dy) * start.w ? byW : byH
  const w = Math.max(start.w * factor, 1e-6)
  // the box may not grow past the page from where it is
  const room = Math.min(page.width - start.x, ((page.height - start.y) * start.w) / start.h)
  return clampZoom(strip.width / Math.min(w, Math.max(room, 1e-6)), strip, page)
}

/** Where the box first sits: the line margin, at the top of what is shown of the page. */
export function firstPlace(
  pageIndex: number,
  page: ZoomSize,
  box: ZoomSize,
  visibleTop = 0,
): ZoomPlace {
  const x = clamp(page.width * ZOOM_LINE_MARGIN, 0, page.width - box.width)
  const top = Math.max(visibleTop, page.height * ZOOM_TOP_MARGIN)
  return { pageIndex, x, y: clamp(top, 0, page.height - box.height), lineStartX: x }
}

/** The zoom kept on this device, or the default. */
export function loadZoom(): number {
  try {
    const raw = window.localStorage.getItem(ZOOM_WRITING_PREFS_KEY)
    if (!raw) return ZOOM_DEFAULT
    const zoom = Number((JSON.parse(raw) as { zoom?: unknown }).zoom)
    return Number.isFinite(zoom) && zoom > 0
      ? Math.min(Math.max(zoom, ZOOM_MIN), ZOOM_MAX)
      : ZOOM_DEFAULT
  } catch {
    return ZOOM_DEFAULT
  }
}

export function saveZoom(zoom: number): void {
  try {
    window.localStorage.setItem(ZOOM_WRITING_PREFS_KEY, JSON.stringify({ zoom }))
  } catch {
    // a device without storage starts at the default next time
  }
}

/** The zoom as the strip's title says it ("2.5"): one decimal, none for a whole number. */
export function zoomLabel(zoom: number): string {
  const r = Math.round(zoom * 10) / 10
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}
