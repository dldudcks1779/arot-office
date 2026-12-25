// Per-page overlay for V7 PDF permanent redaction: renders pending redaction
// marks, handles one-finger box dragging (cancelled immediately on two-finger
// pinch/pan and guarded 24px from screen edges), and supports tapping a mark
// to resize via 4 corner handles or delete individually.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { pdfRectToCss } from '../../../../../../../pdf/src/renderer/annotations'
import { Button, iconPx } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { Params } from '@genoffice/i18n'
import type { PdfFeaturePage } from '../../edit/types'
import { pageTouches } from '../../view/pagePresses'
import { IconRedactTrash } from './icons'
import {
  dragPointsToPdfRect,
  isEdgeGestureStart,
  resizeMarkCorner,
  type PdfRect,
  type PendingRedactionMark,
  type RedactCorner,
} from './redactModel'

type Point = [number, number]

const CORNERS: readonly RedactCorner[] = ['nw', 'ne', 'sw', 'se']

function localPoint(
  clientX: number,
  clientY: number,
  layer: HTMLElement,
  page: PdfFeaturePage,
): Point {
  const box = layer.getBoundingClientRect()
  const fx = box.width > 0 ? page.width / box.width : 1
  const fy = box.height > 0 ? page.height / box.height : 1
  return [(clientX - box.left) * fx, (clientY - box.top) * fy]
}

export interface RedactOverlayProps {
  readonly page: PdfFeaturePage
  readonly marks: readonly PendingRedactionMark[]
  /** True while redaction mode is open. */
  readonly active: boolean
  /** True when the box-drawing tool is active (one-finger drag creates a mark). */
  readonly drawing: boolean
  readonly selectedMarkId: string | null
  readonly t: (key: MobileStringKey, params?: Params) => string
  readonly onAddRect: (pageIndex: number, rect: PdfRect) => void
  readonly onTooSmall: () => void
  readonly onSelectMark: (id: string | null) => void
  readonly onResizeMark: (id: string, rect: PdfRect) => void
  readonly onDeleteMark: (id: string) => void
}

export function RedactOverlay({
  page,
  marks,
  active,
  drawing,
  selectedMarkId,
  t,
  onAddRect,
  onTooSmall,
  onSelectMark,
  onResizeMark,
  onDeleteMark,
}: RedactOverlayProps) {
  const layerRef = useRef<HTMLDivElement>(null)
  const activeTouches = useRef(new Set<number>())
  const dragRef = useRef<{ pointerId: number; from: Point; moved: boolean } | null>(null)
  const resizeRef = useRef<{ pointerId: number; markId: string; corner: RedactCorner } | null>(null)
  const [liveDrag, setLiveDrag] = useState<{ from: Point; to: Point } | null>(null)

  const cancelAll = () => {
    dragRef.current = null
    resizeRef.current = null
    setLiveDrag(null)
  }

  // Cancel any in-progress box drag as soon as two fingers touch down so
  // PdfViewer's pinch-zoom and two-finger pan take over seamlessly.
  useEffect(() => {
    const el = layerRef.current
    if (!el || !active) return
    const onTouchStart = (e: TouchEvent) => {
      if (pageTouches(e).length >= 2) {
        cancelAll()
      }
    }
    el.addEventListener('touchstart', onTouchStart, { passive: true })
    return () => el.removeEventListener('touchstart', onTouchStart)
  }, [active])

  if (!active && marks.length === 0) return null

  const onLayerPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drawing) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (e.pointerType === 'touch') {
      activeTouches.current.add(e.pointerId)
      if (activeTouches.current.size > 1) {
        cancelAll()
        return
      }
      const viewportW = typeof window !== 'undefined' ? window.innerWidth : 0
      if (isEdgeGestureStart(e.clientX, viewportW)) return
    }
    if (dragRef.current || resizeRef.current) return
    const target = e.target as HTMLElement
    if (target.closest('.m-pdf-redact-mark, .m-pdf-redact-handle, .m-pdf-redact-delete-pill')) {
      return
    }
    const layer = layerRef.current
    if (!layer) return
    e.preventDefault()
    layer.setPointerCapture?.(e.pointerId)
    const pt = localPoint(e.clientX, e.clientY, layer, page)
    dragRef.current = { pointerId: e.pointerId, from: pt, moved: false }
    setLiveDrag({ from: pt, to: pt })
  }

  const onLayerPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const layer = layerRef.current
    if (!layer) return
    const drag = dragRef.current
    if (drag && drag.pointerId === e.pointerId) {
      const to = localPoint(e.clientX, e.clientY, layer, page)
      if (Math.hypot(to[0] - drag.from[0], to[1] - drag.from[1]) >= 4) {
        drag.moved = true
      }
      setLiveDrag({ from: drag.from, to })
      return
    }
  }

  const onLayerPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') activeTouches.current.delete(e.pointerId)
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    dragRef.current = null
    setLiveDrag(null)
    if (e.type === 'pointercancel') return
    const layer = layerRef.current
    if (!layer) return
    const to = localPoint(e.clientX, e.clientY, layer, page)
    if (!drag.moved) {
      if (selectedMarkId !== null) onSelectMark(null)
      return
    }
    const res = dragPointsToPdfRect(page.geom, page.scale, drag.from, to)
    if (!res.ok) {
      onTooSmall()
      return
    }
    onAddRect(page.pageIndex, res.rect)
  }

  const startResize = (
    e: ReactPointerEvent<HTMLButtonElement>,
    mark: PendingRedactionMark,
    corner: RedactCorner,
  ) => {
    if (!active) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    resizeRef.current = { pointerId: e.pointerId, markId: mark.id, corner }
  }

  const moveResize = (e: ReactPointerEvent<HTMLButtonElement>, mark: PendingRedactionMark) => {
    const resize = resizeRef.current
    const layer = layerRef.current
    if (!resize || resize.pointerId !== e.pointerId || resize.markId !== mark.id || !layer) return
    e.stopPropagation()
    const nextPt = localPoint(e.clientX, e.clientY, layer, page)
    const updated = resizeMarkCorner(page.geom, page.scale, mark.rect, resize.corner, nextPt)
    onResizeMark(mark.id, updated)
  }

  const endResize = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (resizeRef.current?.pointerId === e.pointerId) {
      resizeRef.current = null
    }
  }

  return (
    <div
      ref={layerRef}
      className="m-pdf-redact-layer"
      data-drawing={drawing}
      data-testid={`pdf-redact-layer-${page.pageIndex}`}
      onPointerDown={onLayerPointerDown}
      onPointerMove={onLayerPointerMove}
      onPointerUp={onLayerPointerUp}
      onPointerCancel={onLayerPointerUp}
    >
      {marks.map((mark, idx) => {
        const box = pdfRectToCss(page.geom, mark.rect, page.scale)
        const picked = active && selectedMarkId === mark.id
        const placeDeleteBelow = box.top < 60
        return (
          <div
            key={mark.id}
            className="m-pdf-redact-mark"
            style={box}
            data-interactive={active}
            data-picked={picked || undefined}
            data-testid={`pdf-redact-mark-${mark.id}`}
          >
            <button
              type="button"
              className="m-pdf-redact-mark-hit"
              aria-label={t('pdfRedactMarkLabel', { index: idx + 1 })}
              aria-pressed={picked}
              tabIndex={active ? 0 : -1}
              onClick={(e) => {
                e.stopPropagation()
                if (active) onSelectMark(picked ? null : mark.id)
              }}
              data-testid={`pdf-redact-mark-btn-${mark.id}`}
            />
            {picked && (
              <>
                {CORNERS.map((corner) => (
                  <button
                    key={corner}
                    type="button"
                    className="m-pdf-redact-handle"
                    data-corner={corner}
                    aria-label={t('pdfRedactResizeCorner')}
                    data-testid={`pdf-redact-handle-${corner}`}
                    onPointerDown={(e) => startResize(e, mark, corner)}
                    onPointerMove={(e) => moveResize(e, mark)}
                    onPointerUp={endResize}
                    onPointerCancel={endResize}
                  >
                    <span className="m-pdf-redact-handle-dot" aria-hidden="true" />
                  </button>
                ))}
                <Button
                  variant="danger"
                  className="m-pdf-redact-delete-pill"
                  data-below={placeDeleteBelow || undefined}
                  icon={<IconRedactTrash size={iconPx('s')} />}
                  onClick={(e) => {
                    e.stopPropagation()
                    onDeleteMark(mark.id)
                  }}
                  data-testid="pdf-redact-delete-mark"
                >
                  {t('pdfRedactDeleteMark')}
                </Button>
              </>
            )}
          </div>
        )
      })}
      {liveDrag && (
        <div
          className="m-pdf-redact-live"
          style={{
            left: Math.min(liveDrag.from[0], liveDrag.to[0]),
            top: Math.min(liveDrag.from[1], liveDrag.to[1]),
            width: Math.abs(liveDrag.to[0] - liveDrag.from[0]),
            height: Math.abs(liveDrag.to[1] - liveDrag.from[1]),
          }}
          data-testid="pdf-redact-live"
        />
      )}
    </div>
  )
}
