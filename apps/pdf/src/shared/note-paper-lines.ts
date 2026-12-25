/**
 * Where the lines of a note page's paper go (spec S11, S13 "note pages"), as plain
 * numbers: the save writes them into the page content (main/note-paper.ts) and the
 * phone's viewer draws the same lines on a note page that is not saved yet.
 */
import type { NotePaper } from './ipc'

/** Ruled line spacing (spec S19 default) */
export const NOTE_LINE_SPACING_MM = 8
/** Grid spacing (spec S19 default) */
export const NOTE_GRID_SPACING_MM = 5
/** Light grey, as RGB 0..1 */
export const NOTE_PAPER_COLOR: readonly [number, number, number] = [0.8, 0.8, 0.8]
/** Stroke width in points */
export const NOTE_PAPER_LINE_WIDTH = 0.5

/** Smallest spacing drawn, in points: anything denser is a caller mistake */
const MIN_SPACING = 1

export interface NotePaperOptions {
  /** Distance between lines in points; defaults to 8mm (lined) or 5mm (grid) */
  spacing?: number
  /** Stroke color, RGB 0..1 */
  color?: readonly [number, number, number]
  /** Stroke width in points */
  lineWidth?: number
}

export const mmToPt = (mm: number): number => (mm * 72) / 25.4

/** One straight line in page space (points) */
export interface NotePaperLine {
  readonly x1: number
  readonly y1: number
  readonly x2: number
  readonly y2: number
}

type Box = readonly [number, number, number, number]

/**
 * The lines of `paper` over `box` (the visible page box), horizontal as shown under
 * `rotation` (/Rotate, clockwise), in drawing order. Null for blank paper or none.
 * Lines start one spacing in from the shown top edge (lined) or the shown top-left
 * corner (grid) and stop before the far edge.
 */
export function notePaperLines(
  paper: NotePaper | undefined,
  box: Box,
  rotation: number,
  options: Pick<NotePaperOptions, 'spacing'> = {},
): NotePaperLine[] | null {
  if (paper !== 'lined' && paper !== 'grid') return null
  const spacing =
    options.spacing ?? mmToPt(paper === 'lined' ? NOTE_LINE_SPACING_MM : NOTE_GRID_SPACING_MM)
  if (!(Number.isFinite(spacing) && spacing >= MIN_SPACING))
    throw new Error(`Note paper spacing must be at least ${MIN_SPACING}pt`)

  const x1 = Math.min(box[0], box[2])
  const y1 = Math.min(box[1], box[3])
  const x2 = Math.max(box[0], box[2])
  const y2 = Math.max(box[1], box[3])
  const quarter = (((Math.round(rotation / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3
  // The box corner shown at the top left, and which way "down" and "right" run in page space
  const corner = (
    [
      { x: x1, y: y2, dx: 1, dy: -1 }, // 0
      { x: x1, y: y1, dx: 1, dy: 1 }, // 90: left edge on top, bottom edge on the left
      { x: x2, y: y1, dx: -1, dy: 1 }, // 180
      { x: x2, y: y2, dx: -1, dy: -1 }, // 270: right edge on top, top edge on the left
    ] as const
  )[quarter]
  const turned = quarter % 2 === 1

  const out: NotePaperLine[] = []
  // Lines of constant y (page space) at y = corner.y + dy·k·spacing
  const constantY = (): void => {
    for (let k = 1; k * spacing < y2 - y1; k++) {
      const y = corner.y + corner.dy * k * spacing
      out.push({ x1, y1: y, x2, y2: y })
    }
  }
  const constantX = (): void => {
    for (let k = 1; k * spacing < x2 - x1; k++) {
      const x = corner.x + corner.dx * k * spacing
      out.push({ x1: x, y1, x2: x, y2 })
    }
  }
  if (paper === 'lined') {
    // Shown-horizontal lines are page-vertical on a quarter-turned page
    if (turned) constantX()
    else constantY()
  } else {
    constantY()
    constantX()
  }
  return out
}
