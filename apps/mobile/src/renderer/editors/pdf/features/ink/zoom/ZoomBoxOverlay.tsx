// The zoom writing box on its page (spec S10, picture 09): an indigo frame, a dashed line where
// writing moves the box on, the dashed place it goes next, and a handle at its bottom-right
// corner. A finger (or the pen) drags the box to move it and the handle to resize it; resizing
// changes the zoom, since the strip keeps its size. A drag that ends over another page moves the
// box there (the module finds that page).
import { useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import type { PdfFeaturePage } from '../../../edit/types'
import type { ZoomBox } from './zoomModel'

export interface ZoomBoxOverlayProps {
  readonly page: PdfFeaturePage
  readonly box: ZoomBox
  /** Where the advance line sits, a share of the box width. */
  readonly advanceRatio: number
  /** Where the box goes next on this page, if it stays on it. */
  readonly next: ZoomBox | null
  readonly label: string
  readonly resizeLabel: string
  /** The box dragged by (dx, dy) view units from where the drag began. */
  readonly onDrag: (start: ZoomBox, dx: number, dy: number) => void
  /** The drag ended at this screen point, grabbed at (gx, gy) view units inside the box. */
  readonly onDrop: (clientX: number, clientY: number, gx: number, gy: number) => void
  readonly onResize: (start: ZoomBox, dx: number, dy: number, done: boolean) => void
}

type Drag = {
  readonly kind: 'move' | 'resize'
  readonly pointerId: number
  readonly startX: number
  readonly startY: number
  readonly box: ZoomBox
  /** Where the box was grabbed, view units from its top-left corner. */
  readonly grabX: number
  readonly grabY: number
  dx: number
  dy: number
}

export function ZoomBoxOverlay(props: ZoomBoxOverlayProps) {
  const { page, box, advanceRatio, next } = props
  const s = page.scale
  const dragRef = useRef<Drag | null>(null)
  // the latest props for a drag that outlives a render
  const propsRef = useRef(props)
  useLayoutEffect(() => {
    propsRef.current = props
  })

  const down = (kind: Drag['kind']) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'touch' && e.button !== 0) return
    // the box is the box's: no stroke, scroll or text selection starts under it
    e.preventDefault()
    e.stopPropagation()
    if (dragRef.current) return
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId)
    } catch {
      // a pointer the browser no longer tracks: the drag still works without capture
    }
    const scale = Math.max(propsRef.current.page.scale, 0.01)
    const start = propsRef.current.box
    const rect = e.currentTarget.getBoundingClientRect()
    const grabbed = kind === 'move' && rect.width > 0
    dragRef.current = {
      kind,
      grabX: grabbed ? (e.clientX - rect.left) / scale : start.w / 2,
      grabY: grabbed ? (e.clientY - rect.top) / scale : start.h / 2,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      box: start,
      dx: 0,
      dy: 0,
    }
  }

  const move = (e: ReactPointerEvent<HTMLElement>) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    e.stopPropagation()
    const scale = Math.max(propsRef.current.page.scale, 0.01)
    d.dx = (e.clientX - d.startX) / scale
    d.dy = (e.clientY - d.startY) / scale
    if (d.kind === 'move') propsRef.current.onDrag(d.box, d.dx, d.dy)
    else propsRef.current.onResize(d.box, d.dx, d.dy, false)
  }

  const up = (e: ReactPointerEvent<HTMLElement>) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    e.stopPropagation()
    dragRef.current = null
    const scale = Math.max(propsRef.current.page.scale, 0.01)
    if (d.kind === 'resize') {
      propsRef.current.onResize(
        d.box,
        (e.clientX - d.startX) / scale,
        (e.clientY - d.startY) / scale,
        true,
      )
      return
    }
    propsRef.current.onDrop(e.clientX, e.clientY, d.grabX, d.grabY)
  }

  const cancel = (e: ReactPointerEvent<HTMLElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null
  }

  const handlers = { onPointerMove: move, onPointerUp: up, onPointerCancel: cancel }
  return (
    <>
      {next && (
        <div
          className="m-pdf-zoom-next"
          data-testid="pdf-ink-zoom-next-box"
          aria-hidden="true"
          style={{ left: next.x * s, top: next.y * s, width: next.w * s, height: next.h * s }}
        />
      )}
      <div
        className="m-pdf-zoom-box"
        role="group"
        aria-label={props.label}
        data-testid="pdf-ink-zoom-box"
        data-page={box.pageIndex}
        data-box={`${box.x},${box.y},${box.w},${box.h}`}
        style={{ left: box.x * s, top: box.y * s, width: box.w * s, height: box.h * s }}
        onPointerDown={down('move')}
        {...handlers}
      >
        <span
          className="m-pdf-zoom-box-line"
          aria-hidden="true"
          style={{ left: `${advanceRatio * 100}%` }}
        />
        <span
          className="m-pdf-zoom-handle"
          role="button"
          aria-label={props.resizeLabel}
          data-testid="pdf-ink-zoom-resize"
          onPointerDown={down('resize')}
          {...handlers}
        >
          <span className="m-pdf-zoom-handle-dot" aria-hidden="true" />
        </span>
      </div>
    </>
  )
}
