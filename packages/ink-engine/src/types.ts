/** How much the smoother evens out the hand. Stronger also lags more (prediction hides it). */
export type SmoothingStrength = 'low' | 'medium' | 'high'

/** Fountain pen (width follows pressure), ballpoint (even, round ends), highlighter (even, flat ends). */
export type InkTool = 'fountain' | 'ballpoint' | 'highlighter'

export type XY = [number, number]

/** A pen stroke's centre line. `widths`, when present, is the width at each point. */
export interface InkPath {
  points: XY[]
  width: number
  widths?: number[]
}

/** Something the eraser or the lasso can pick. `rect` is `[x0, y0, x1, y1]`. */
export type InkTarget =
  | ({ kind: 'path' } & InkPath)
  | { kind: 'rect'; rect: [number, number, number, number] }
  | { kind: 'polygon'; points: XY[] }

export interface StrokeOutline {
  /** Closed polygon `[x0, y0, x1, y1, …]`; fill with the nonzero rule. */
  polygon: Float64Array
  /** Width at each input point, in input order. */
  widths: Float64Array
}

export type RecognizedShape =
  | { kind: 'line'; from: XY; to: XY }
  /** The head is at `to`. */
  | { kind: 'arrow'; from: XY; to: XY }
  | {
      kind: 'rectangle'
      center: XY
      width: number
      height: number
      angleDeg: number
      /** Round from the top-left before turning. */
      corners: [XY, XY, XY, XY]
    }
  /** A circle has `rx === ry`. */
  | { kind: 'ellipse'; center: XY; rx: number; ry: number; angleDeg: number }
  | { kind: 'triangle'; corners: [XY, XY, XY] }

export interface ShapeOptions {
  /** Whether a straight stroke may become a line. Default true. */
  includeLine?: boolean
  /** Input units per reference unit (PDF points at 100%). Default 1. */
  unitScale?: number
}

export interface GroupStroke {
  page: number
  tool: string
  /** Compared as text: strokes group only with the same colour string. */
  color: string
  width: number
  startMs: number
  endMs: number
  /** Bounding box `[x0, y0, x1, y1]` in the units of `pageSize`. */
  rect: [number, number, number, number]
  /** `[width, height]` of the stroke's page. */
  pageSize: [number, number]
}

export interface GroupOptions {
  /** A pause longer than this starts a new group. */
  gapMs: number
  /** A jump farther than this share of the page's longer side starts a new group. */
  distanceRatio: number
}

export const DEFAULT_GROUP_OPTIONS: Readonly<GroupOptions> = Object.freeze({
  gapMs: 2000,
  distanceRatio: 0.2,
})

/** Share of a target that must lie inside the lasso. */
export const DEFAULT_LASSO_RATIO = 0.6

export class InkEngineError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'InkEngineError'
  }
}
