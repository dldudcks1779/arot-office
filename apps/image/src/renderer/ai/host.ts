/** What the AI panel may do with the open picture. The page gives it; the tools only go through here. */
import type { Face, ImageCommand, ImageSource } from '@genoffice/image-engine'
import type { Drawn } from '../engine/protocol'
import type { ImageView } from '../engine/image-document'

/** A state of one picture: numbers alone start over with the next file. */
export interface PictureMark {
  source: ImageSource
  head: number
}

export interface ImageAiHost {
  view(): ImageView | null
  /** the note the user has selected */
  selected(): number | null
  /** Makes an edit in the user's hands part of the picture first. */
  settle(): Promise<void>
  /** One undo step. Rejects, with nothing changed, when the engine refuses. */
  edit(commands: ImageCommand[], drawn: Drawn[]): Promise<void>
  /** Every face in the picture, found on this computer. */
  faces(): Promise<Face[]>
  /** Takes back the last `steps` edits, unless the picture changed after `mark`. */
  takeBack(steps: number, mark: PictureMark): Promise<boolean>
  /** The whole picture, shrunk. */
  shrunk(width: number, height: number): Promise<ImageBitmap>
  /** The picture as `commands` would leave it, shrunk to `maxSide` before they run. */
  preview(commands: ImageCommand[], maxSide: number): Promise<ImageBitmap>
}
