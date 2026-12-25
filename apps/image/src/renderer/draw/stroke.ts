/**
 * Lines drawn by hand. The engine paints them into the photo: one bitmap per line, as the notes have,
 * would fill the memory after a few lines across a large photo.
 */
import type { BrushPath, ImageCommand } from '@genoffice/image-engine'
import type { Point } from './annotation'

export interface Stroke {
  points: Point[]
  color: string
  width: number
  opacity: number
}

/** How the brushes show where they went until it is done: no colour of a photo hides it. */
export const BRUSH_MARK = { color: '#7048e8', opacity: 0.5 }

/** Yellow enough on white, and what it lies on can still be read, also in a dark picture. */
export const MARKER_OPACITY = 0.4

/**
 * The line as it is drawn: a curve through the middles between the points, so that a quick hand
 * leaves no corners. A straight line stays two points.
 */
export function smooth(points: readonly Point[], step: number): Point[] {
  if (points.length < 3) return [...points]
  const middle = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
  const out = [points[0]]
  let from = points[0]
  for (let i = 1; i < points.length - 1; i++) {
    const turn = points[i]
    const to = i === points.length - 2 ? points[i + 1] : middle(turn, points[i + 1])
    const length =
      Math.hypot(turn.x - from.x, turn.y - from.y) + Math.hypot(to.x - turn.x, to.y - turn.y)
    const parts = Math.min(16, Math.max(1, Math.ceil(length / step)))
    for (let part = 1; part <= parts; part++) {
      const t = part / parts
      const [a, b, c] = [(1 - t) ** 2, 2 * t * (1 - t), t * t]
      out.push({ x: a * from.x + b * turn.x + c * to.x, y: a * from.y + b * turn.y + c * to.y })
    }
    from = to
  }
  return out
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

/** Draws in picture coordinates, the same way the engine will. */
export function drawStroke(ctx: Context, { points, color, width, opacity }: Stroke): void {
  ctx.save()
  ctx.globalAlpha = opacity
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(points[0].x, points[0].y)
  for (const { x, y } of points.length > 1 ? points.slice(1) : points) ctx.lineTo(x, y)
  ctx.stroke()
  ctx.restore()
}

/** Where the line went, in short numbers. */
export function pathOf({ points, width }: Pick<Stroke, 'points' | 'width'>): BrushPath {
  const tenths = (v: number) => Math.round(v * 10) / 10
  return { points: points.map(({ x, y }) => [tenths(x), tenths(y)]), width }
}

export function strokeCommand({ color, opacity, ...line }: Stroke): ImageCommand {
  return {
    op: 'stroke',
    ...pathOf(line),
    color,
    ...(opacity < 1 && { opacity }),
  }
}
