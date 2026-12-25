// The settled strokes of one page (spec S5 "performance"): pen strokes on one canvas, hand
// highlighter strokes on another under it that multiplies with the page (spec S6: it looks laid
// under the text). A stroke is painted once: when the list only grew, just the new strokes are
// painted; only a change in the middle (undo, an erase, a move) or a new zoom paints the canvas
// again. The stroke being written is not here (InkWriteLayer draws it).
import { useCallback, useLayoutEffect, useRef } from 'react'
import { pageRenderDpr } from '../../../view/PdfPageCanvas'
import type { PdfFeaturePage } from '../../../edit/types'
import type { InkStrokeItem } from './inkItems'
import { paintInkItem, type InkPaintContext } from './inkPaint'

interface Painted {
  /** Canvas size and zoom the strokes were painted at. */
  key: string
  items: readonly InkStrokeItem[]
}

function paintList(
  canvas: HTMLCanvasElement | null,
  state: Painted,
  page: PdfFeaturePage,
  items: readonly InkStrokeItem[],
) {
  if (!canvas) return
  const dpr = pageRenderDpr(page.width, page.height, window.devicePixelRatio)
  const w = Math.max(1, Math.floor(page.width * dpr))
  const h = Math.max(1, Math.floor(page.height * dpr))
  const key = `${w}x${h}@${page.scale}:${page.geom.rot}`
  let from = 0
  const old = state.items
  const sameSize = state.key === key
  if (sameSize && old.length <= items.length && old.every((item, i) => items[i] === item)) {
    from = old.length
  }
  if (from === items.length && sameSize) {
    state.items = items
    return
  }
  if (!sameSize) {
    canvas.width = w
    canvas.height = h
  }
  const ctx = canvas.getContext('2d') as InkPaintContext | null
  state.key = key
  state.items = items
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  if (from === 0 && sameSize) ctx.clearRect(0, 0, page.width, page.height)
  const view = { geom: page.geom, scale: page.scale }
  for (let i = from; i < items.length; i++) paintInkItem(ctx, view, items[i]!)
}

function release(canvas: HTMLCanvasElement | null) {
  if (!canvas) return
  // iOS WebKit frees canvas memory only on GC otherwise (as the page bitmaps do)
  canvas.width = 0
  canvas.height = 0
}

export interface InkPageCanvasProps {
  readonly page: PdfFeaturePage
  /** The strokes this layer paints, in painting order (`canvasInkItems`). */
  readonly items: readonly InkStrokeItem[]
}

export function InkPageCanvas({ page, items }: InkPageCanvasProps) {
  const penRef = useRef<HTMLCanvasElement | null>(null)
  const markRef = useRef<HTMLCanvasElement | null>(null)
  const penState = useRef<Painted>({ key: '', items: [] })
  const markState = useRef<Painted>({ key: '', items: [] })

  const pens: InkStrokeItem[] = []
  const marks: InkStrokeItem[] = []
  for (const item of items) (item.tool === 'highlighter' ? marks : pens).push(item)

  useLayoutEffect(() => {
    paintList(penRef.current, penState.current, page, pens)
    paintList(markRef.current, markState.current, page, marks)
  })

  // a canvas that leaves (no strokes of its kind, the page out of the render window) gives its
  // memory back in its ref callback below
  const setPen = useCallback((el: HTMLCanvasElement | null) => {
    if (!el) {
      release(penRef.current)
      penState.current = { key: '', items: [] }
    }
    penRef.current = el
  }, [])
  const setMark = useCallback((el: HTMLCanvasElement | null) => {
    if (!el) {
      release(markRef.current)
      markState.current = { key: '', items: [] }
    }
    markRef.current = el
  }, [])

  const style = { width: page.width, height: page.height }
  return (
    <>
      {marks.length > 0 && (
        <canvas
          ref={setMark}
          className="m-pdf-ink-canvas m-pdf-ink-canvas-marks"
          data-testid={`pdf-ink-marks-${page.pageIndex}`}
          style={style}
        />
      )}
      {pens.length > 0 && (
        <canvas
          ref={setPen}
          className="m-pdf-ink-canvas"
          data-testid={`pdf-ink-canvas-${page.pageIndex}`}
          style={style}
        />
      )}
    </>
  )
}
