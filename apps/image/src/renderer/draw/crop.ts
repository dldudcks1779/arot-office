/** The crop frame: where it starts, and how it follows a dragged handle. Picture pixels. */
import type { Box, Point } from './annotation'

/** Which sides a handle moves; `move` carries the whole frame. */
export type CropHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw' | 'move'

/** width / height; null when the sides are free */
export type Ratio = number | null

const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high)

/** The largest frame of this ratio in the middle of `within`. */
export function fitRatio(within: Box, ratio: Ratio): Box {
  if (!ratio) return within
  const width = Math.min(within.width, within.height * ratio)
  const height = width / ratio
  return {
    x: within.x + (within.width - width) / 2,
    y: within.y + (within.height - height) / 2,
    width,
    height,
  }
}

export function dragCrop(
  start: Box,
  handle: CropHandle,
  by: Point,
  picture: { width: number; height: number },
  ratio: Ratio,
): Box {
  if (handle === 'move') {
    return {
      ...start,
      x: clamp(start.x + by.x, 0, picture.width - start.width),
      y: clamp(start.y + by.y, 0, picture.height - start.height),
    }
  }
  let left = start.x
  let top = start.y
  let right = start.x + start.width
  let bottom = start.y + start.height
  if (handle.includes('w')) left = clamp(left + by.x, 0, right - 1)
  if (handle.includes('e')) right = clamp(right + by.x, left + 1, picture.width)
  if (handle.includes('n')) top = clamp(top + by.y, 0, bottom - 1)
  if (handle.includes('s')) bottom = clamp(bottom + by.y, top + 1, picture.height)
  if (!ratio) return { x: left, y: top, width: right - left, height: bottom - top }

  // The side opposite the handle stays; the frame may grow until it meets the picture's edge.
  const fromLeft = !handle.includes('w')
  const fromTop = !handle.includes('n')
  const roomX = fromLeft ? picture.width - left : right
  const roomY = fromTop ? picture.height - top : bottom
  const wanted = /[ew]/.test(handle) ? right - left : (bottom - top) * ratio
  const width = Math.min(wanted, roomX, roomY * ratio)
  const height = width / ratio
  return {
    x: fromLeft ? left : right - width,
    y: fromTop ? top : bottom - height,
    width,
    height,
  }
}

/** Whole pixels inside the picture, at least one each way. */
export function wholePixels(box: Box, picture: { width: number; height: number }): Box {
  const x = clamp(Math.round(box.x), 0, picture.width - 1)
  const y = clamp(Math.round(box.y), 0, picture.height - 1)
  return {
    x,
    y,
    width: clamp(Math.round(box.x + box.width) - x, 1, picture.width - x),
    height: clamp(Math.round(box.y + box.height) - y, 1, picture.height - y),
  }
}

/** The box between two dragged corners, cut to the picture; null when nothing is inside. */
export function boxBetween(
  a: Point,
  b: Point,
  picture: { width: number; height: number },
): Box | null {
  const left = clamp(Math.min(a.x, b.x), 0, picture.width)
  const top = clamp(Math.min(a.y, b.y), 0, picture.height)
  const width = clamp(Math.max(a.x, b.x), 0, picture.width) - left
  const height = clamp(Math.max(a.y, b.y), 0, picture.height) - top
  return width < 1 || height < 1 ? null : wholePixels({ x: left, y: top, width, height }, picture)
}
