// Pictures dragged from the OS onto the view become new pages. The view reads
// the dropped files itself (no path crosses to the main process) and hands
// over JPEG or PNG bytes; other picture formats are redrawn as PNG first.

const PICTURE_EXT = /\.(jpe?g|png|webp|gif|bmp)$/i

/** A picture file by its type, or by its name when the OS gave no type */
export function isPictureFile(file: { name: string; type: string }): boolean {
  return file.type
    ? file.type.startsWith('image/') && file.type !== 'image/svg+xml'
    : PICTURE_EXT.test(file.name)
}

/** During dragover only the item kinds and types are readable, not the files */
export function dragCarriesPictures(transfer: DataTransfer | null): boolean {
  if (!transfer || !transfer.types.includes('Files')) return false
  const items = Array.from(transfer.items)
  // some OS drags list no item types until the drop: let them through, the drop sorts them
  if (items.length === 0) return true
  return items.some((it) => it.kind === 'file' && (it.type === '' || it.type.startsWith('image/')))
}

export function droppedFiles(transfer: DataTransfer | null): File[] {
  return transfer ? Array.from(transfer.files) : []
}

function isJpegOrPng(bytes: Uint8Array): boolean {
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) return true
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  )
}

/** JPEG or PNG bytes for one dropped picture, or null when it cannot be read */
export async function pageImageBytes(file: File): Promise<Uint8Array | null> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (isJpegOrPng(bytes)) return bytes
    const bitmap = await createImageBitmap(new Blob([bytes]))
    try {
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.drawImage(bitmap, 0, 0)
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      return png ? new Uint8Array(await png.arrayBuffer()) : null
    } finally {
      bitmap.close()
    }
  } catch {
    return null
  }
}

/**
 * Where a drop at `y` lands among stacked boxes (in display order): the index of
 * the box the new pages go before, or `boxes.length` for after the last one.
 * A pointer over a box's upper half goes before it, over the lower half after it.
 */
export function dropSlotAt(
  boxes: ReadonlyArray<{ top: number; bottom: number }>,
  y: number,
): number {
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i]!
    if (y < (box.top + box.bottom) / 2) return i
  }
  return boxes.length
}
