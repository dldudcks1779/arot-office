/** Shapes that cross into the Rust engine as JSON. The meaning of each command is in `rust/src/command.rs`. */

export interface ImageRect {
  x: number
  y: number
  width: number
  height: number
}

/** A face found in the picture. The box goes from brow to chin and may reach outside the picture. */
export interface Face extends ImageRect {
  /** 0 to 1. Under 0.7 it is often something else. */
  score: number
}

/** A colour command changes the photo unless `layer` names another one, and all of it unless `region` says where. */
interface PaintTarget {
  layer?: number
  region?: ImageRect
}

/** Where a brush went, in picture pixels. */
export interface BrushPath {
  points: [x: number, y: number][]
  width: number
}

export type ImageCommand =
  | ({ op: 'crop' } & ImageRect)
  | { op: 'rotate'; degrees: number }
  | { op: 'straighten'; degrees: number }
  | { op: 'flip'; axis: 'horizontal' | 'vertical' }
  | { op: 'resize'; width: number; height: number }
  | ({ op: 'brightnessContrast'; brightness?: number; contrast?: number } & PaintTarget)
  | ({ op: 'hueSaturation'; hue?: number; saturation?: number; lightness?: number } & PaintTarget)
  | ({ op: 'temperature'; amount: number } & PaintTarget)
  | ({ op: 'gamma'; value: number } & PaintTarget)
  | ({ op: 'autoLevels' } & PaintTarget)
  | ({ op: 'grayscale' } & PaintTarget)
  | ({ op: 'sepia' } & PaintTarget)
  | ({ op: 'invert' } & PaintTarget)
  | ({ op: 'sharpen'; amount: number } & PaintTarget)
  | ({ op: 'blur'; radius: number } & PaintTarget)
  /** With a `path` only what the brush passed over. */
  | ({ op: 'mosaic'; blockSize: number; path?: BrushPath } & PaintTarget)
  /** Takes a small thing out, under the brush or in the region, and fills the place from around it. */
  | { op: 'erase'; path: BrushPath; layer?: number }
  | { op: 'erase'; region: ImageRect; layer?: number }
  | { op: 'removeBackground'; tolerance?: number; layer?: number }
  | {
      op: 'addLayer'
      /** From `ImageSession.addResource`. */
      resource: number
      x?: number
      y?: number
      name?: string
      opacity?: number
      /** What the app drew into the layer, to edit it again later. */
      meta?: string
    }
  | {
      op: 'updateLayer'
      layer: number
      x?: number
      y?: number
      name?: string
      visible?: boolean
      opacity?: number
      resource?: number
      meta?: string
    }
  /** Draws a resource into the photo (or `layer`) for good, so later colour commands change it too. */
  | { op: 'stamp'; resource: number; x: number; y: number; layer?: number }
  /** Draws a line with round ends into the photo (or `layer`) for good; below an opacity of 1 as a highlighter. */
  | {
      op: 'stroke'
      points: BrushPath['points']
      width: number
      /** like `#ff0000` */
      color: string
      opacity?: number
      layer?: number
    }
  | { op: 'deleteLayer'; layer: number }
  | { op: 'moveLayer'; layer: number; to: number }
  | { op: 'flatten' }

export type ImageFormat = 'png' | 'jpeg' | 'webp' | 'gif' | 'bmp'
export type SaveFormat = 'png' | 'jpeg' | 'webp'

export interface ImageSource {
  /** `null` when the picture came as pixels. */
  format: ImageFormat | null
  /** More than one frame. Only the first is edited, so do not save over the file. */
  animated: boolean
  /** More than 8 bits per channel. Saving writes 8. */
  deep: boolean
}

export interface ImageLayer extends ImageRect {
  id: number
  name: string
  visible: boolean
  opacity: number
  meta?: string
}

export interface ImageInfo {
  width: number
  height: number
  /** Bottom first; the first one is the photo. */
  layers: ImageLayer[]
  history: { id: number; label: string }[]
  /** How many entries of `history` are in effect; the rest can be redone. */
  position: number
  /** Changes with the picture: remember it when saving to know later whether anything is unsaved. */
  head: number
}

/** Straight RGBA, ready for `new ImageData(data, width, height)`. */
export interface Pixels {
  width: number
  height: number
  data: Uint8ClampedArray<ArrayBuffer>
}

/** A finished file and the size of the picture in it. */
export interface ImageFile {
  bytes: Uint8Array
  width: number
  height: number
}

export type ImageErrorCode =
  | 'unsupported_format'
  | 'damaged'
  | 'out_of_memory'
  | 'invalid_command'
  | 'out_of_range'
  | 'unknown_layer'
  | 'unknown_resource'
  | 'encode_failed'
  | 'cannot_fit'

export class ImageEngineError extends Error {
  constructor(
    readonly code: ImageErrorCode,
    /** English, for a model or a log. The app shows its own text by `code`. */
    message: string,
    /** Which command of the list failed. */
    readonly index?: number,
  ) {
    super(message)
    this.name = 'ImageEngineError'
  }
}
