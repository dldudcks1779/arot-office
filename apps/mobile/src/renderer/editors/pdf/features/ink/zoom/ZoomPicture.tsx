// The page under the zoom writing strip (spec S10): PDF.js draws just the box's part of the page
// at the strip's zoom, sharp at that size (the page bitmap would be blurred when stretched). The
// saved annotations a pending delete, rewrite or move holds are left out, as on the page. A new
// picture replaces the old one only once it is drawn, so moving the box never flashes white; the
// picture of another page goes at once, for what is written over it would not be on that page.
// Annotations hidden one after another (the eraser) do not start a render over (latestRender.ts).
import { useEffect, useRef } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { normRot, type PageGeom } from '../../../../../../../../pdf/src/shared/page-geom'
import {
  hiddenAnnotIdsKey,
  planHiddenAnnotRender,
  withHiddenAnnots,
} from '../../../../../../../../pdf/src/renderer/hidden-annots'
import { AnnotationMode } from '../../../view/pdfjs'
import { latestRender } from '../../../view/latestRender'
import { pageRenderDpr } from '../../../view/PdfPageCanvas'
import { filePageOrigin } from '../../../view/pageGrowth'

/** How long the box must rest before its picture is drawn again (a drag draws once at the end). */
export const ZOOM_PICTURE_DELAY_MS = 60

export interface ZoomPictureProps {
  readonly doc: PDFDocumentProxy
  readonly pageIndex: number
  /** The page geometry (rotation included) the box is placed in. */
  readonly geom: PageGeom
  /** The box's top-left corner, page view units. */
  readonly x: number
  readonly y: number
  readonly zoom: number
  /** The strip size, CSS px. */
  readonly width: number
  readonly height: number
  readonly hiddenAnnotIds?: readonly string[]
}

function release(canvas: HTMLCanvasElement): void {
  // iOS WebKit frees canvas memory only on GC otherwise
  canvas.width = 0
  canvas.height = 0
}

function clear(holder: HTMLElement): void {
  for (const old of holder.querySelectorAll('canvas')) release(old)
  holder.replaceChildren()
}

export function ZoomPicture(props: ZoomPictureProps) {
  const { doc, pageIndex, geom, x, y, zoom, width, height, hiddenAnnotIds } = props
  const holderRef = useRef<HTMLDivElement>(null)
  const hiddenKey = hiddenAnnotIdsKey(hiddenAnnotIds)
  const rotation = normRot(geom.rot)
  const { pw, ph, x0, y0, userUnit } = geom
  /** The list the picture should be drawn with; a change of it alone asks for one more render. */
  const wantedKeyRef = useRef(hiddenKey)
  const redrawRef = useRef<(() => void) | null>(null)
  // before the render effect: a render that starts in the same commit takes the new list
  useEffect(() => {
    wantedKeyRef.current = hiddenKey
    redrawRef.current?.()
  }, [hiddenKey])

  useEffect(() => {
    const holder = holderRef.current
    if (!holder || width <= 0 || height <= 0) return
    let cancelled = false
    let task: RenderTask | null = null
    const draw = async (key: string) => {
      let canvas: HTMLCanvasElement | null = null
      try {
        const page = await doc.getPage(pageIndex + 1)
        if (cancelled) return
        // the file's page does not start at the corner when an unsaved margin is left of or above it
        const [left, top] = filePageOrigin({ pw, ph, rot: rotation, x0, y0, userUnit }, page.view)
        // the page at the strip's zoom, moved so the box's corner is the canvas origin
        const viewport = page.getViewport({
          scale: zoom,
          rotation,
          offsetX: (left - x) * zoom,
          offsetY: (top - y) * zoom,
        })
        const dpr = pageRenderDpr(width, height, window.devicePixelRatio)
        canvas = document.createElement('canvas')
        canvas.className = 'm-pdf-zoom-picture-canvas'
        canvas.width = Math.max(1, Math.floor(width * dpr))
        canvas.height = Math.max(1, Math.floor(height * dpr))
        canvas.style.width = `${width}px`
        canvas.style.height = `${height}px`
        const plan = await planHiddenAnnotRender(
          doc,
          page,
          key ? key.split(',') : [],
          AnnotationMode.ENABLE,
        ).catch(() => ({ annotationMode: AnnotationMode.ENABLE, storageIds: [] }))
        if (cancelled) return release(canvas)
        const target = canvas
        task = withHiddenAnnots(doc.annotationStorage, plan.storageIds, () =>
          page.render({
            canvas: target,
            viewport,
            annotationMode: plan.annotationMode,
            transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
          }),
        )
        await task.promise
        if (cancelled) return release(canvas)
        clear(holder)
        holder.replaceChildren(canvas)
      } catch {
        if (canvas) release(canvas)
        // a page PDF.js cannot draw: plain paper, not what was drawn before it
        if (!cancelled) clear(holder)
      }
    }
    const timer = setTimeout(() => {
      redrawRef.current = latestRender(
        () => wantedKeyRef.current,
        draw,
        () => cancelled,
      )
      redrawRef.current()
    }, ZOOM_PICTURE_DELAY_MS)
    return () => {
      cancelled = true
      redrawRef.current = null
      clearTimeout(timer)
      task?.cancel()
    }
  }, [doc, pageIndex, rotation, pw, ph, x0, y0, userUnit, x, y, zoom, width, height])

  // the picture (and its memory) goes with its page, and when the strip closes
  useEffect(() => {
    const holder = holderRef.current
    return () => {
      if (holder) clear(holder)
    }
  }, [doc, pageIndex])

  return <div ref={holderRef} className="m-pdf-zoom-picture" aria-hidden="true" />
}
