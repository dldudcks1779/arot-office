import type {
  Face,
  ImageCommand,
  ImageErrorCode,
  ImageFile,
  ImageInfo,
  ImageSource,
  Pixels,
  SaveFormat,
} from '@genoffice/image-engine'

/** The picture as it stands now. `frame` is a finished bitmap: the page only draws it. */
export interface PictureState {
  info: ImageInfo
  frame: ImageBitmap
}

export interface OpenedPicture extends PictureState {
  source: ImageSource
}

/** A bitmap the page drew. Commands name it by its place in the list that travels with them. */
export type Drawn = Pixels

export interface GlancedPhoto {
  width: number
  height: number
  source: ImageSource
  /** a small picture of it */
  frame: ImageBitmap
}

export interface ScannedPhoto extends GlancedPhoto {
  faces: Face[]
}

/** How to write the picture as a file. */
export interface SaveChoice {
  format: SaveFormat
  /** 1 to 100, for a JPEG without `maxBytes` */
  quality: number
  /** the most the file may take; the picture gets smaller where it has to */
  maxBytes: number | null
  /** where and when a photo was taken, and with what */
  keepMetadata: boolean
}

/** As good as the engine makes it, with everything the file carried. */
export const PLAIN_SAVE: Omit<SaveChoice, 'format'> = {
  quality: 92,
  maxBytes: null,
  keepMetadata: true,
}

export interface EngineCalls {
  open(bytes: Uint8Array): OpenedPicture
  apply(label: string, commands: ImageCommand[], drawn: Drawn[]): PictureState
  undo(): PictureState
  redo(): PictureState
  /** The picture with `commands` applied but not kept, shrunk to `maxSide`. */
  preview(commands: ImageCommand[], maxSide: number): ImageBitmap
  isOpaque(): boolean
  encode(choice: SaveChoice): ImageFile
  /** The faces in the picture as it stands. */
  faces(): Face[]
  /** Looks at a file without opening it as the picture. */
  glance(bytes: Uint8Array, thumbSide: number): GlancedPhoto
  /** The same, and finds the faces in it. */
  scan(bytes: Uint8Array, thumbSide: number): ScannedPhoto
  /** A file with `commands` applied, as a file again. */
  rewrite(
    bytes: Uint8Array,
    commands: ImageCommand[],
    drawn: Drawn[],
    choice: SaveChoice,
  ): Uint8Array
}

export type EngineCall = keyof EngineCalls

export interface EngineRequest {
  id: number
  call: EngineCall
  args: unknown[]
}

export interface EngineFailure {
  code: ImageErrorCode | 'crashed'
  message: string
  /** which command of the list was refused */
  index?: number
}

export type EngineReply = { id: number; value: unknown } | { id: number; failure: EngineFailure }
