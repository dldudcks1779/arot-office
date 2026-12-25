/** The open picture as the page knows it: the engine's state, its file, and what is being tried out. */
import type { ImageCommand, ImageFile, ImageInfo, ImageSource } from '@genoffice/image-engine'
import type { LoadResult, OpenedImage } from '../../shared/ipc'
import type { EngineClient } from './client'
import type { Drawn, PictureState, SaveChoice } from './protocol'

/** What the stage draws. A preview is smaller than the picture it stands for. */
export interface Shown {
  bitmap: ImageBitmap
  width: number
  height: number
}

export interface ImageView {
  filePath: string | null
  sizeBytes: number
  source: ImageSource
  info: ImageInfo
  shown: Shown
  dirty: boolean
  /** an edit that takes noticeable time is running */
  busy: boolean
  /** the file itself, to play a moving picture; null for a still one */
  moving: Blob | null
}

/** Enough for a sharp preview on a large screen, and still quick. */
const PREVIEW_SIDE = 1600
/** Head value no history has: a restored copy is unsaved from the start. */
const NEVER_SAVED = -1

export class ImageDocument {
  private view: ImageView | null = null
  private frame: ImageBitmap | null = null
  private savedHead = 0
  private copiedHead: number | null = null
  private encoded: { of: string; file: Promise<ImageFile> } | null = null
  private running = 0
  private trial = 0
  private trialRunning = false
  private nextTrial: ImageCommand[] | null = null
  private readonly listeners = new Set<() => void>()

  constructor(private readonly engine: EngineClient) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  readonly getView = (): ImageView | null => this.view

  async open(image: OpenedImage): Promise<void> {
    const opened = await this.engine.call('open', image.bytes)
    this.savedHead = image.restored ? NEVER_SAVED : opened.info.head
    this.copiedHead = null
    this.dropTrial()
    const old = this.frame
    this.frame = opened.frame
    this.set({
      filePath: image.filePath,
      sizeBytes: image.sizeBytes,
      source: opened.source,
      info: opened.info,
      shown: full(opened.frame),
      dirty: image.restored,
      busy: false,
      moving: opened.source.animated ? new Blob([image.bytes as Uint8Array<ArrayBuffer>]) : null,
    })
    old?.close()
  }

  /** One undo step. */
  apply(label: string, commands: ImageCommand[], drawn: Drawn[] = []): Promise<void> {
    return this.change(() => this.engine.call('apply', label, commands, drawn))
  }

  undo(): Promise<void> {
    return this.change(() => this.engine.call('undo'))
  }

  redo(): Promise<void> {
    return this.change(() => this.engine.call('redo'))
  }

  /**
   * Shows what `commands` would do without keeping it; an empty list shows the picture itself.
   * While one is being worked out only the latest wish is remembered, so a slider never queues up.
   */
  tryOut(commands: ImageCommand[]): void {
    if (commands.length === 0) {
      this.dropTrial()
      if (this.view && this.frame) this.set({ ...this.view, shown: full(this.frame) })
      return
    }
    this.nextTrial = commands
    if (!this.trialRunning) void this.runTrials()
  }

  /** The picture as a file. The last one is kept, so what was measured is what gets saved. */
  encode({ format, quality, maxBytes, keepMetadata }: SaveChoice): Promise<ImageFile> {
    const choice = { format, quality, maxBytes, keepMetadata }
    const of = JSON.stringify([this.view!.info.head, choice])
    if (this.encoded?.of !== of) this.encoded = { of, file: this.engine.call('encode', choice) }
    return this.encoded.file
  }

  dropEncoded(): void {
    this.encoded = null
  }

  isOpaque(): Promise<boolean> {
    return this.engine.call('isOpaque')
  }

  /** The picture as PNG, made by the browser so the engine stays free for editing. */
  async toPng(): Promise<Uint8Array> {
    const frame = this.frame!
    const canvas = new OffscreenCanvas(frame.width, frame.height)
    canvas.getContext('2d')!.drawImage(frame, 0, 0)
    return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
  }

  /** The picture as it stands, at another size. */
  shrunk(width: number, height: number): Promise<ImageBitmap> {
    return createImageBitmap(this.frame!, {
      resizeWidth: width,
      resizeHeight: height,
      resizeQuality: 'high',
    })
  }

  /** What `commands` would make of the picture, shrunk to `maxSide` before they run. Shows nothing. */
  preview(commands: ImageCommand[], maxSide: number): Promise<ImageBitmap> {
    return this.engine.call('preview', commands, maxSide)
  }

  /** The bytes to keep in case of a crash; null when the last copy still stands. */
  async recoveryCopy(): Promise<Uint8Array | null> {
    const view = this.view
    if (!view?.dirty || this.copiedHead === view.info.head) return null
    this.copiedHead = view.info.head
    return this.toPng()
  }

  markSaved(filePath: string, sizeBytes: number, head: number): void {
    this.savedHead = head
    this.copiedHead = null
    if (this.view) {
      this.set({ ...this.view, filePath, sizeBytes, dirty: this.view.info.head !== head })
    }
  }

  /** From watching a moving picture to editing its first frame as a still one. */
  editFirstFrame(): void {
    if (this.view) this.set({ ...this.view, moving: null })
  }

  setFilePath(filePath: string): void {
    if (this.view) this.set({ ...this.view, filePath })
  }

  private async change(call: () => Promise<PictureState>): Promise<void> {
    this.dropTrial()
    this.running++
    if (this.view) this.set({ ...this.view, busy: true })
    try {
      const { info, frame } = await call()
      const old = this.frame
      this.frame = frame
      this.running--
      this.set({
        ...this.view!,
        info,
        shown: full(frame),
        dirty: info.head !== this.savedHead,
        busy: this.running > 0,
      })
      old?.close()
    } catch (err) {
      this.running--
      if (this.view && this.frame) {
        this.set({ ...this.view, shown: full(this.frame), busy: this.running > 0 })
      }
      throw err
    }
  }

  private dropTrial(): void {
    this.trial++
    this.nextTrial = null
  }

  private async runTrials(): Promise<void> {
    this.trialRunning = true
    while (this.nextTrial) {
      const commands = this.nextTrial
      this.nextTrial = null
      const trial = this.trial
      const { width, height } = this.view!.info
      const bitmap = await this.engine.call('preview', commands, PREVIEW_SIDE).catch(() => null)
      if (!bitmap) continue
      if (trial !== this.trial) {
        bitmap.close()
        continue
      }
      const shrunk = Math.min(1, PREVIEW_SIDE / Math.max(width, height))
      const old = this.view!.shown.bitmap
      this.set({
        ...this.view!,
        shown: {
          bitmap,
          width: Math.round(bitmap.width / shrunk),
          height: Math.round(bitmap.height / shrunk),
        },
      })
      if (old !== this.frame) old.close()
    }
    this.trialRunning = false
  }

  private set(view: ImageView): void {
    this.view = view
    for (const listener of this.listeners) listener()
  }
}

function full(frame: ImageBitmap): Shown {
  return { bitmap: frame, width: frame.width, height: frame.height }
}

/** A failed load has no picture; its reason is already in the user's language. */
export function loadedImage(result: LoadResult): OpenedImage {
  if (!result.ok) throw new LoadError(result.error)
  return result.image
}

export class LoadError extends Error {}
