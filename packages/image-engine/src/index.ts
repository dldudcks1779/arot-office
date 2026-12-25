/**
 * The image engine for a renderer or a worker. Only standard Web APIs.
 *
 * The calls are synchronous and can take seconds on a large photo: run them in a worker.
 */
import init, { initSync, WasmSession } from '../pkg/image_engine.js'
import type { InitInput, SyncInitInput, WasmPicture } from '../pkg/image_engine.js'
import {
  ImageEngineError,
  type Face,
  type ImageCommand,
  type ImageFile,
  type ImageInfo,
  type ImageSource,
  type Pixels,
  type SaveFormat,
} from './types'

export * from './types'

export async function initImageEngine(
  moduleOrPath?: InitInput | Promise<InitInput>,
): Promise<void> {
  await (moduleOrPath === undefined ? init() : init({ module_or_path: moduleOrPath }))
}

export function initImageEngineSync(module: SyncInitInput): void {
  initSync({ module })
}

/** The engine throws its errors as JSON text. Anything else (a trap) means the module is unusable. */
function toError(thrown: unknown): unknown {
  if (typeof thrown !== 'string') return thrown
  const { code, message, index } = JSON.parse(thrown)
  return new ImageEngineError(code, message, index)
}

function guarded<T>(call: () => T): T {
  try {
    return call()
  } catch (thrown) {
    throw toError(thrown)
  }
}

function takePixels(picture: WasmPicture): Pixels {
  const data = picture.rgba as Uint8ClampedArray<ArrayBuffer>
  const { width, height } = picture
  picture.free()
  return { width, height, data }
}

function bytesOf(data: Uint8ClampedArray | Uint8Array): Uint8Array {
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

/** One open picture. Call `dispose` when its tab closes: the pixels live outside the JS heap. */
export class ImageSession {
  private constructor(private readonly inner: WasmSession) {}

  static open(file: Uint8Array): ImageSession {
    return guarded(() => new ImageSession(WasmSession.open(file)))
  }

  /** For formats only the browser can read. */
  static fromPixels({ width, height, data }: Pixels): ImageSession {
    return guarded(() => new ImageSession(WasmSession.from_rgba(width, height, bytesOf(data))))
  }

  dispose(): void {
    this.inner.free()
  }

  source(): ImageSource {
    return JSON.parse(this.inner.source())
  }

  info(): ImageInfo {
    return JSON.parse(this.inner.info())
  }

  /** Hands a picture over for `addLayer` or `updateLayer`. */
  addResource({ width, height, data }: Pixels): number {
    return guarded(() => this.inner.add_resource(width, height, bytesOf(data)))
  }

  /** One undo step. Either every command takes effect or none does. */
  apply(label: string, commands: readonly ImageCommand[]): void {
    guarded(() => this.inner.apply(label, JSON.stringify(commands)))
  }

  /** False when there is nothing to undo. */
  undo(): boolean {
    return guarded(() => this.inner.undo())
  }

  redo(): boolean {
    return guarded(() => this.inner.redo())
  }

  goTo(position: number): void {
    guarded(() => this.inner.go_to(position))
  }

  composite(): Pixels {
    return guarded(() => takePixels(this.inner.composite()))
  }

  /** The faces in the picture as it stands, the surest first. Takes about a second, whatever its size. */
  faces(): Face[] {
    return guarded(() => JSON.parse(this.inner.faces()))
  }

  /** The picture as the commands would leave it, shrunk to `maxSide`. Lengths in the commands stay full-size. */
  preview(commands: readonly ImageCommand[], maxSide: number): Pixels {
    return guarded(() => takePixels(this.inner.preview(JSON.stringify(commands), maxSide)))
  }

  /** `quality` (1 to 100) counts for JPEG only. Without `keepMetadata` camera and place data are left out. */
  encode(
    format: SaveFormat,
    { quality = 92, keepMetadata = true }: { quality?: number; keepMetadata?: boolean } = {},
  ): Uint8Array {
    return guarded(() => this.inner.encode(format, quality, keepMetadata))
  }

  /**
   * A file of at most `maxBytes`. A JPEG loses quality first, down to where it would show; after that,
   * and for the other formats, the picture gets smaller. Throws `cannot_fit` when that is not enough.
   */
  encodeWithin(format: SaveFormat, maxBytes: number, keepMetadata = true): ImageFile {
    return guarded(() => {
      const file = this.inner.encode_within(format, maxBytes, keepMetadata)
      const { bytes, width, height } = file
      file.free()
      return { bytes, width, height }
    })
  }

  /** How much memory may hold earlier states. Less makes undo slower, never shorter. */
  setCacheBytes(bytes: number): void {
    this.inner.set_cache_bytes(bytes)
  }
}
