/** Many photo files in a row: looked through one after the other, and written anew. */
import type { ImageCommand, ImageSource, SaveFormat } from '@genoffice/image-engine'
import type { ImagePhotosApi, PhotoFile } from '../../shared/photos-api'
import type { EngineClient } from '../engine/client'
import type { Drawn, SaveChoice } from '../engine/protocol'
import type { FaceMark } from '../faces/face-marks'

export interface Photo extends PhotoFile {
  state: 'waiting' | 'reading' | 'ready' | 'unreadable' | 'moving'
  /** of the file that was looked at */
  version: string
  width: number
  height: number
  source: ImageSource | null
  thumb: ImageBitmap | null
  /** its faces, when they are looked for */
  marks: readonly FaceMark[]
  /** the user has had it in view since it was looked at */
  seen: boolean
}

export interface SaveOutcome {
  saved: number
  failed: string[]
}

/** What to do with one photo. */
export interface PhotoWork {
  commands: ImageCommand[]
  drawn: Drawn[]
  choice: SaveChoice
}

/** Told how many photos are done; the work stops when it answers false. */
export type OnStep = (done: number, total: number) => boolean

type Found = Partial<Photo> & Pick<Photo, 'source'>

/** The format the result is written in: its own where that can be written. */
export function ownFormat(source: ImageSource): SaveFormat {
  const { format } = source
  return format === 'jpeg' || format === 'webp' ? format : 'png'
}

export class PhotoList {
  private photos: readonly Photo[] = []
  private reading = false
  private stopped = false
  private readonly listeners = new Set<() => void>()

  constructor(
    protected readonly engine: Pick<EngineClient, 'call'>,
    private readonly files: ImagePhotosApi,
    private readonly thumbSide = 192,
  ) {}

  protected async look(bytes: Uint8Array, thumbSide: number): Promise<Found> {
    const { frame, ...rest } = await this.engine.call('glance', bytes, thumbSide)
    return { ...rest, thumb: frame }
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  readonly getPhotos = (): readonly Photo[] => this.photos

  add(files: readonly PhotoFile[]): void {
    const known = new Set(this.photos.map((photo) => photo.id))
    const fresh = files
      .filter((file) => !known.has(file.id))
      .map((file): Photo => ({
        ...file,
        state: 'waiting',
        version: '',
        width: 0,
        height: 0,
        source: null,
        thumb: null,
        marks: [],
        seen: false,
      }))
    if (fresh.length === 0) return
    this.set([...this.photos, ...fresh])
    void this.readAll()
  }

  remove(id: string): void {
    this.photos.find((photo) => photo.id === id)?.thumb?.close()
    this.set(this.photos.filter((photo) => photo.id !== id))
  }

  /** `to` is the place it gets, counted from 0. */
  move(id: string, to: number): void {
    const photo = this.photos.find((p) => p.id === id)
    if (!photo || to < 0 || to >= this.photos.length) return
    const photos = this.photos.filter((p) => p !== photo)
    photos.splice(to, 0, photo)
    this.set(photos)
  }

  setMarks(id: string, marks: readonly FaceMark[]): void {
    this.change(id, { marks })
  }

  markSeen(id: string): void {
    const photo = this.photos.find((p) => p.id === id)
    if (photo?.state === 'ready' && !photo.seen) this.change(id, { seen: true })
  }

  /** The file, as long as it is still the one that was looked at. */
  async bytesOf({ id, version }: Photo): Promise<Uint8Array | null> {
    const file = await this.files.read(id)
    return file?.version === version ? file.bytes : null
  }

  /**
   * Each photo that could be read becomes a new file, in their order. Where `work` answers null the
   * file is copied, so a photo nothing happens to keeps its quality.
   */
  async saveAll(work: (photo: Photo) => PhotoWork | null, onStep: OnStep): Promise<SaveOutcome> {
    const ready = this.photos.filter((photo) => photo.state === 'ready')
    const outcome: SaveOutcome = { saved: 0, failed: [] }
    for (const [done, photo] of ready.entries()) {
      if (!onStep(done, ready.length)) break
      const written = await this.saveOne(photo, work(photo)).catch((err) => {
        console.error('[image]', photo.name, err)
        return false
      })
      if (written) outcome.saved++
      else outcome.failed.push(photo.name)
    }
    return outcome
  }

  private async saveOne(photo: Photo, work: PhotoWork | null): Promise<boolean> {
    const { id, version } = photo
    if (!work) {
      return this.files.write({ id, version, format: ownFormat(photo.source!), bytes: null })
    }
    const original = await this.bytesOf(photo)
    if (!original) return false
    const { commands, drawn, choice } = work
    const bytes = await this.engine.call('rewrite', original, commands, drawn, choice)
    return this.files.write({ id, version, format: choice.format, bytes })
  }

  stop(): void {
    this.stopped = true
    for (const photo of this.photos) photo.thumb?.close()
    this.listeners.clear()
  }

  private async readAll(): Promise<void> {
    if (this.reading) return
    this.reading = true
    for (;;) {
      const next = this.photos.find((photo) => photo.state === 'waiting')
      if (!next || this.stopped) break
      this.change(next.id, { state: 'reading' })
      const found = await this.read(next.id).catch((): Partial<Photo> => ({ state: 'unreadable' }))
      if (this.stopped || !this.photos.some((photo) => photo.id === next.id)) found.thumb?.close()
      else this.change(next.id, found)
    }
    this.reading = false
  }

  private async read(id: string): Promise<Partial<Photo>> {
    const file = await this.files.read(id)
    if (!file) return { state: 'unreadable' }
    const found = await this.look(file.bytes, this.thumbSide)
    // only its first frame could be worked on, and what is in the others would go unseen
    const state = found.source?.animated ? 'moving' : 'ready'
    return { ...found, state, version: file.version }
  }

  private change(id: string, change: Partial<Photo>): void {
    this.set(this.photos.map((photo) => (photo.id === id ? { ...photo, ...change } : photo)))
  }

  private set(photos: readonly Photo[]): void {
    this.photos = photos
    for (const listener of this.listeners) listener()
  }
}
