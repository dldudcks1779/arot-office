import { useMemo, useState } from 'react'
import type { Point } from './draw/annotation'
import { fitViewport, settle, zoomAt, type Size, type Viewport } from './draw/viewport'

const ZOOM_STEP = 1.15

/** Where the window looks at a picture of this size. */
export function useViewport(picture: Size) {
  /** null: the whole picture fits the window, whatever its size */
  const [zoom, setZoom] = useState<Viewport | null>(null)
  const [stageSize, setStageSize] = useState<Size>({ width: 0, height: 0 })
  const { width, height } = picture
  const viewport = useMemo(
    () =>
      zoom ? settle(zoom, { width, height }, stageSize) : fitViewport({ width, height }, stageSize),
    [zoom, width, height, stageSize],
  )
  const middle: Point = { x: stageSize.width / 2, y: stageSize.height / 2 }
  const zoomTo = (scale: number, at: Point = middle) =>
    setZoom(zoomAt(viewport, scale, at, { width, height }, stageSize))
  return {
    viewport,
    stageSize,
    setStageSize,
    /** null fits the picture into the window again */
    setZoom,
    zoomTo,
    zoomBy: (direction: 1 | -1, at?: Point) => zoomTo(viewport.scale * ZOOM_STEP ** direction, at),
  }
}
