/** Where a picture lies on the paper: A4 in the picture's own direction. */

/** points: 1/72 inch */
const A4 = { short: 595.28, long: 841.89 }
const MARGIN = 28.35
/** A pixel is never printed larger than on a screen, or small pictures would fill the sheet blurred. */
const PT_PER_PIXEL = 72 / 96

export interface PrintPage {
  width: number
  height: number
  picture: { x: number; y: number; width: number; height: number }
}

export function printPageOf(picture: { width: number; height: number }): PrintPage {
  const lying = picture.width > picture.height
  const width = lying ? A4.long : A4.short
  const height = lying ? A4.short : A4.long
  const scale = Math.min(
    PT_PER_PIXEL,
    (width - MARGIN * 2) / picture.width,
    (height - MARGIN * 2) / picture.height,
  )
  const [w, h] = [picture.width * scale, picture.height * scale]
  return {
    width,
    height,
    picture: { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h },
  }
}
