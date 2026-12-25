/**
 * Whether this run offers the image editor (decisions 0249 and 0265):
 * development runs always have it, an installed app where
 * `apps/image/release.json` says it is released. The packaging config reads
 * the same switch, and the Windows installer keeps its own in step.
 *
 * Pure: `index.ts` sets the answer once at startup, before any list that
 * depends on it is built. Unset (tests), the editor is on.
 */
let on = true

export function setImageEditorOn(value: boolean): void {
  on = value
}

export function imageEditorOn(): boolean {
  return on
}

/** The picture formats the editor opens */
export const PICTURE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'jfif', 'webp', 'gif', 'bmp'] as const

/** A picture and nothing else: a draw.io or Excalidraw drawing also ends in `.png`. */
export function isPlainPicture(path: string): boolean {
  return (
    /\.(png|jpe?g|jfif|webp|gif|bmp)$/i.test(path) && !/\.(drawio|excalidraw)\.png$/i.test(path)
  )
}
