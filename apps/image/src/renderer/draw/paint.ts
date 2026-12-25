/** Draws the visible part of the picture into the window's canvas. */
import type { Shown } from '../engine/image-document'
import type { Size, Viewport } from './viewport'

/** From here on single pixels are shown as squares, which is what one zooms in for. */
const PIXEL_SCALE = 3

/**
 * A canvas skips pixels when it shrinks a bitmap to less than half, and the picture turns jagged.
 * Halved copies are made once per picture and drawn instead.
 */
export class Shrinker {
  private source: ImageBitmap | null = null
  private halvings = 0
  private small: ImageBitmap | null = null

  /** The best bitmap at hand. When a better one is still being made, `onReady` comes later. */
  pick(source: ImageBitmap, pixelScale: number, onReady: () => void): ImageBitmap {
    const halvings = Math.max(0, Math.floor(Math.log2(1 / pixelScale)))
    if (source !== this.source) {
      this.source = source
      this.halvings = 0
      this.small?.close()
      this.small = null
    }
    if (halvings !== this.halvings) {
      this.halvings = halvings
      if (halvings > 0) void this.shrink(source, halvings, onReady)
    }
    return halvings > 0 && this.small ? this.small : source
  }

  private async shrink(source: ImageBitmap, halvings: number, onReady: () => void): Promise<void> {
    const side = (length: number) => Math.max(1, Math.round(length / 2 ** halvings))
    const made = await createImageBitmap(source, {
      resizeWidth: side(source.width),
      resizeHeight: side(source.height),
      resizeQuality: 'high',
    }).catch(() => null) // the picture was replaced meanwhile
    if (!made) return
    if (this.source !== source || this.halvings !== halvings) {
      made.close()
      return
    }
    this.small?.close()
    this.small = made
    onReady()
  }
}

export function paintPicture(
  ctx: CanvasRenderingContext2D,
  shown: Shown,
  view: Viewport,
  stage: Size,
  shrinker: Shrinker,
  redraw: () => void,
): void {
  // a closed bitmap has no size: its successor is already on the way
  if (shown.bitmap.width === 0) return
  const perPicturePixel = shown.bitmap.width / shown.width
  const pixelScale = (view.scale * window.devicePixelRatio) / perPicturePixel
  const bitmap = shrinker.pick(shown.bitmap, pixelScale, redraw)
  ctx.imageSmoothingEnabled = pixelScale < PIXEL_SCALE
  ctx.imageSmoothingQuality = 'high'

  // only the part in the window: a 50-megapixel picture at 3200% would be too large to ask for
  const left = Math.max(0, Math.floor(-view.x / view.scale))
  const top = Math.max(0, Math.floor(-view.y / view.scale))
  const right = Math.min(shown.width, Math.ceil((stage.width - view.x) / view.scale))
  const bottom = Math.min(shown.height, Math.ceil((stage.height - view.y) / view.scale))
  if (right <= left || bottom <= top) return
  const kx = bitmap.width / shown.width
  const ky = bitmap.height / shown.height
  ctx.drawImage(
    bitmap,
    left * kx,
    top * ky,
    (right - left) * kx,
    (bottom - top) * ky,
    view.x + left * view.scale,
    view.y + top * view.scale,
    (right - left) * view.scale,
    (bottom - top) * view.scale,
  )
}
