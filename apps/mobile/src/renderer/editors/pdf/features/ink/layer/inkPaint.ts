// Painting strokes of the stroke list on a page canvas (spec S5, S6): the fountain pen fills its
// outline, the ballpoint and shapes stroke their centre line with round ends, a one-point stroke
// is a round dot, and the hand highlighter strokes once per stroke at its opacity, so a stroke
// that crosses itself does not get darker (the canvas holding highlighters multiplies with the
// page, see InkPageCanvas). The same picture the saved appearance draws (apps/pdf ink-annot.ts).
// A saved shape moved in place keeps its look in the file, so its fill and arrow heads are painted
// too, and a shape without a line gets none.
import { isInkEngineReady } from '@genoffice/ink-engine'
import { pdfToView, type PageGeom } from '../../../../../../../../pdf/src/renderer/annotations'
import { cssRgb } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import { inkOutlineFromWidths } from '../../../../../../../../pdf/src/renderer/ink/ink-stroke'
import type { InkStrokeItem } from './inkItems'

/** The part of a 2D canvas context the painter uses (a test can count the calls). */
export type InkPaintContext = Pick<
  CanvasRenderingContext2D,
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'closePath'
  | 'arc'
  | 'fill'
  | 'stroke'
  | 'save'
  | 'restore'
  | 'setTransform'
  | 'clearRect'
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineCap'
  | 'lineJoin'
  | 'globalAlpha'
  | 'globalCompositeOperation'
  | 'fillText'
  | 'font'
  | 'textAlign'
>

/** Page view: PDF point → canvas CSS pixel. */
export interface InkPaintView {
  readonly geom: PageGeom
  /** CSS pixels per view unit (the zoom). */
  readonly scale: number
}

function trace(ctx: InkPaintContext, view: InkPaintView, flat: readonly number[], close: boolean) {
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const [vx, vy] = pdfToView(view.geom, flat[i]!, flat[i + 1]!)
    if (i === 0) ctx.moveTo(vx * view.scale, vy * view.scale)
    else ctx.lineTo(vx * view.scale, vy * view.scale)
  }
  if (close) ctx.closePath()
}

/** A stroke whose points all sit on one spot: drawn as a dot of the stroke's width. */
function dotAt(points: readonly number[]): [number, number] | null {
  if (points.length < 2) return null
  const [x, y] = [points[0]!, points[1]!]
  for (let i = 2; i + 1 < points.length; i += 2) {
    if (Math.abs(points[i]! - x) > 1e-6 || Math.abs(points[i + 1]! - y) > 1e-6) return null
  }
  return [x, y]
}

/** Paints one stroke. The caller sets the transform for the device pixel ratio. */
export function paintInkItem(ctx: InkPaintContext, view: InkPaintView, item: InkStrokeItem): void {
  const unit = view.geom.userUnit ?? 1
  const color = cssRgb(item.color)
  const px = item.width * unit * view.scale
  ctx.save()
  if (item.opacity !== undefined && item.opacity < 1) ctx.globalAlpha = item.opacity
  if (item.tool === 'highlighter') ctx.globalCompositeOperation = 'multiply'
  if (item.fill) {
    ctx.beginPath()
    trace(ctx, view, item.points, true)
    ctx.fillStyle = cssRgb(item.fill)
    ctx.fill()
  }
  if (item.unstroked) {
    ctx.restore()
    return
  }
  ctx.beginPath()
  const dot = dotAt(item.points)
  let outline = item.outline
  if (!outline && item.tool === 'fountain' && item.widths && isInkEngineReady()) {
    outline = inkOutlineFromWidths(item.points, item.widths, item.width)
  }
  if (outline && outline.length >= 6) {
    trace(ctx, view, outline, true)
    ctx.fillStyle = color
    ctx.fill('nonzero')
  } else if (dot) {
    const [vx, vy] = pdfToView(view.geom, dot[0], dot[1])
    ctx.arc(vx * view.scale, vy * view.scale, Math.max(px, 0.5) / 2, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
  } else {
    trace(ctx, view, item.points, false)
    for (const head of item.heads ?? []) trace(ctx, view, head, false)
    ctx.strokeStyle = color
    ctx.lineWidth = px
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke()
  }
  if (item.label && item.points.length >= 4) {
    // as the shape layer shows a measuring line (DrawPageLayer.tsx)
    const [ax, ay] = pdfToView(view.geom, item.points[0]!, item.points[1]!)
    const [bx, by] = pdfToView(view.geom, item.points[2]!, item.points[3]!)
    ctx.font = `${Math.max(9, 9 * view.scale)}px sans-serif`
    ctx.textAlign = 'center'
    ctx.fillStyle = color
    ctx.fillText(
      item.label,
      ((ax + bx) / 2) * view.scale,
      ((ay + by) / 2) * view.scale - 6 * view.scale,
    )
  }
  ctx.restore()
}
