/** Shows the covers over the photo while they can still be changed. The engine makes the real ones. */
import type { Shown } from '../engine/image-document'
import { blockOf, stickerBox, stickerOf, type Cover, type FaceMark } from './face-marks'
import { drawSticker } from './stickers'

let blocks: OffscreenCanvas | null = null

/** Draws in picture coordinates: the caller has set the transform. */
export function paintCovers(
  ctx: CanvasRenderingContext2D,
  shown: Shown,
  marks: readonly FaceMark[],
  cover: Cover,
): void {
  if (shown.bitmap.width === 0) return
  const k = shown.bitmap.width / shown.width
  ctx.save()
  for (const mark of marks) {
    if (!mark.covered) continue
    if (cover.kind === 'sticker') {
      drawSticker(ctx, stickerOf(cover.sticker, mark), stickerBox(mark.box))
      continue
    }
    const { x, y, width, height } = mark.box
    const block = blockOf(mark.box)
    const [across, down] = [Math.ceil(width / block), Math.ceil(height / block)]
    blocks ??= new OffscreenCanvas(8, 8)
    const small = blocks.getContext('2d')!
    small.imageSmoothingQuality = 'high'
    small.clearRect(0, 0, 8, 8)
    small.drawImage(shown.bitmap, x * k, y * k, width * k, height * k, 0, 0, across, down)
    ctx.imageSmoothingEnabled = cover.kind === 'blur'
    ctx.drawImage(blocks, 0, 0, across, down, x, y, width, height)
  }
  ctx.restore()
}
