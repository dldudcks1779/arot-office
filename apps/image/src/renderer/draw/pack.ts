export interface Packed {
  bytes: Uint8Array
  mime: 'image/jpeg' | 'image/png'
}

/** JPEG is a tenth of the size and has no transparency: PNG only where something shows through. */
export async function packed(bitmap: ImageBitmap, quality: number): Promise<Packed> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  let opaque = true
  for (let i = 3; i < data.length && opaque; i += 4) opaque = data[i] === 255
  const mime = opaque ? 'image/jpeg' : 'image/png'
  const blob = await canvas.convertToBlob({ type: mime, quality })
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime }
}
