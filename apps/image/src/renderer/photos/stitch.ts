/** Putting several photos together into one, below or beside each other. */
import type { Box } from '../draw/annotation'
import type { Size } from '../draw/viewport'

export interface StitchPlan {
  down: boolean
  /** between two photos, in pixels of the result */
  gap: number
  gapColor: string
}

/** The longest side a canvas can draw without falling back to slow software. */
const LONGEST = 16_384
/** As many pixels as the editor still works with on a small computer. */
const MOST_PIXELS = 50_000_000

/**
 * All photos get the width of the widest (or, side by side, the height of the highest). A result
 * that would grow too large is made smaller as a whole.
 */
export function stitchLayout(
  photos: readonly Size[],
  { down, gap }: Pick<StitchPlan, 'down' | 'gap'>,
): Size & { places: Box[] } {
  const across = Math.max(...photos.map((p) => (down ? p.width : p.height)))
  const lengths = photos.map((p) => (down ? p.height / p.width : p.width / p.height) * across)
  const whole = lengths.reduce((a, b) => a + b, 0) + gap * (photos.length - 1)
  const scale = Math.min(
    1,
    LONGEST / Math.max(whole, across),
    Math.sqrt(MOST_PIXELS / (across * whole)),
  )
  const side = (v: number) => Math.max(1, Math.floor(v * scale))
  const thick = side(across)
  const between = Math.floor(gap * scale)
  let end = -between
  const places = lengths.map((length): Box => {
    const start = end + between
    end = start + side(length)
    return down
      ? { x: 0, y: start, width: thick, height: end - start }
      : { x: start, y: 0, width: end - start, height: thick }
  })
  return { places, width: down ? thick : end, height: down ? end : thick }
}

/** `bytesOf` gives the file of the photo at that place. One photo at a time is in memory. */
export async function stitch(
  photos: readonly Size[],
  plan: StitchPlan,
  bytesOf: (index: number) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const { width, height, places } = stitchLayout(photos, plan)
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = plan.gapColor
  ctx.fillRect(0, 0, width, height)
  for (const [i, place] of places.entries()) {
    const file = new Blob([(await bytesOf(i)) as Uint8Array<ArrayBuffer>])
    const photo = await createImageBitmap(file, {
      resizeWidth: place.width,
      resizeHeight: place.height,
      resizeQuality: 'high',
    })
    ctx.drawImage(photo, place.x, place.y)
    photo.close()
  }
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
}
