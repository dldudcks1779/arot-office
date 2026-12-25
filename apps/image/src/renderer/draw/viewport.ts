/** Where the picture sits in the window: `scale` screen pixels per picture pixel, `x`/`y` its corner. */
import type { Point } from './annotation'

export interface Size {
  width: number
  height: number
}

export interface Viewport {
  scale: number
  x: number
  y: number
}

const MAX_SCALE = 32
const MIN_SCALE = 0.05
const MARGIN = 24

/** The whole picture, never enlarged: a small icon stays its own size. */
export function fitViewport(picture: Size, stage: Size): Viewport {
  const scale = Math.min(
    1,
    Math.max(1, stage.width - MARGIN * 2) / picture.width,
    Math.max(1, stage.height - MARGIN * 2) / picture.height,
  )
  return settle({ scale, x: 0, y: 0 }, picture, stage)
}

/** Centres the picture where it is smaller than the window, and keeps its edges from leaving it. */
export function settle({ scale, x, y }: Viewport, picture: Size, stage: Size): Viewport {
  const along = (at: number, length: number, room: number) =>
    length + MARGIN * 2 <= room
      ? (room - length) / 2
      : Math.min(MARGIN, Math.max(room - length - MARGIN, at))
  return {
    scale,
    x: along(x, picture.width * scale, stage.width),
    y: along(y, picture.height * scale, stage.height),
  }
}

/** Zooms so that what is under `at` stays there. */
export function zoomAt(
  view: Viewport,
  scale: number,
  at: Point,
  picture: Size,
  stage: Size,
): Viewport {
  const smallest = Math.min(MIN_SCALE, fitViewport(picture, stage).scale)
  const next = Math.min(MAX_SCALE, Math.max(smallest, scale))
  const ratio = next / view.scale
  return settle(
    { scale: next, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio },
    picture,
    stage,
  )
}

export function toPicture(view: Viewport, at: Point): Point {
  return { x: (at.x - view.x) / view.scale, y: (at.y - view.y) / view.scale }
}
