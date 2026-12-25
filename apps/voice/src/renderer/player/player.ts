/**
 * Plays the sounds of a note as one. Times are note times. The page is told of
 * the time with every picture it draws; what moves with it changes in place, so
 * nothing is drawn anew while a person types.
 */
import type { Lane } from '@genoffice/voice-note'

export const SPEEDS = [1, 1.2, 1.5, 2] as const
/** A quiet stretch shorter than this belongs to the talk. */
const QUIET_MS = 1_500
/** So much of it is left before the next word. */
const LEAD_MS = 250

/** The stretches in which somebody speaks, in order and without overlaps. */
export function spokenStretches(
  lanes: readonly Pick<Lane, 'startMs' | 'endMs'>[],
): { startMs: number; endMs: number }[] {
  const out: { startMs: number; endMs: number }[] = []
  for (const { startMs, endMs } of [...lanes].sort((a, b) => a.startMs - b.startMs)) {
    const last = out.at(-1)
    if (last && startMs - last.endMs < QUIET_MS) last.endMs = Math.max(last.endMs, endMs)
    else out.push({ startMs, endMs })
  }
  return out
}

/** Where to go on from a quiet place, or null when somebody speaks here or nobody does any more. */
export function afterQuiet(
  spoken: readonly { startMs: number; endMs: number }[],
  atMs: number,
): number | null {
  const next = spoken.find(({ endMs }) => endMs > atMs)
  return next && next.startMs - LEAD_MS > atMs ? next.startMs - LEAD_MS : null
}

/** A sound, or a piece of one. */
export interface PlayerSound {
  startMs: number
  durationMs: number
  /** null: it cannot be read. A function: it is only made when it is wanted. */
  url: string | null | (() => Promise<string>)
}

export interface PlayerState {
  playing: boolean
  /** The sound here cannot be read. */
  failed: boolean
}

export class Player {
  nowMs = 0
  skipQuiet = false
  private state: PlayerState = { playing: false, failed: false }
  private spoken: { startMs: number; endMs: number }[] = []
  private current: PlayerSound | null = null
  /** A time to go to as soon as the sound that was just chosen is known. */
  private waitingMs: number | null = null
  /** Counts the sounds that had to be made first; only the last one that was wanted is opened. */
  private wanted = 0
  /** A sound is being made, and nothing is heard until it comes. */
  private asking = false
  private stopAtMs: number | null = null
  /** Told when the stretch that is played is over, or left before that. */
  private ended: ((whole: boolean) => void) | null = null
  private frame = 0
  private readonly changed = new Set<() => void>()
  private readonly moved = new Set<(atMs: number) => void>()

  constructor(
    private readonly sounds: readonly PlayerSound[],
    private readonly durationMs: number,
    private readonly audio: HTMLAudioElement = new Audio(),
  ) {
    audio.preload = 'metadata'
    audio.addEventListener('loadedmetadata', () => this.arrive())
    audio.addEventListener('ended', () => this.next())
    audio.addEventListener('error', () => {
      if (this.current) this.set({ playing: false, failed: true })
    })
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.changed.add(listener)
    return () => this.changed.delete(listener)
  }
  readonly getState = (): PlayerState => this.state
  onMove(listener: (atMs: number) => void): () => void {
    this.moved.add(listener)
    listener(this.nowMs)
    return () => this.moved.delete(listener)
  }

  get canPlay(): boolean {
    return this.sounds.some(({ url }) => url !== null)
  }
  set speed(speed: number) {
    this.audio.defaultPlaybackRate = speed
    this.audio.playbackRate = speed
  }
  set lanes(lanes: readonly Pick<Lane, 'startMs' | 'endMs'>[]) {
    this.spoken = spokenStretches(lanes)
  }

  toggle(): void {
    if (this.state.playing) this.pause()
    else this.play(this.nowMs >= this.durationMs ? 0 : this.nowMs)
  }

  /**
   * `untilMs`: only so far, to hear a voice. `ended` then says whether all of it
   * was heard.
   */
  play(
    fromMs = this.nowMs,
    untilMs: number | null = null,
    ended: ((whole: boolean) => void) | null = null,
  ): void {
    this.leave(false)
    this.stopAtMs = untilMs
    this.ended = ended
    this.set({ playing: true, failed: false })
    this.seek(fromMs)
    this.start()
    this.follow()
  }

  pause(): void {
    this.stop(false)
  }

  private stop(whole: boolean): void {
    // What is still being made comes too late: it is asked for anew when it is wanted again.
    if (this.asking) {
      this.wanted++
      this.asking = false
      this.current = this.waitingMs = null
    }
    this.audio.pause()
    cancelAnimationFrame(this.frame)
    this.set({ playing: false, failed: false })
    this.leave(whole)
  }

  private leave(whole: boolean): void {
    const { ended } = this
    this.stopAtMs = this.ended = null
    ended?.(whole)
  }

  seek(atMs: number): void {
    const to = Math.max(0, Math.min(this.durationMs, atMs))
    if (this.stopAtMs !== null && to >= this.stopAtMs) this.leave(false)
    this.tell(to)
    const sound =
      this.sounds.find((one) => to < one.startMs + one.durationMs) ?? this.sounds.at(-1) ?? null
    if (!sound) return
    if (sound === this.current && this.waitingMs === null) {
      this.audio.currentTime = (to - sound.startMs) / 1_000
      return
    }
    this.waitingMs = to
    if (sound === this.current) return
    this.current = sound
    const { url } = sound
    if (url === null) return this.set({ playing: false, failed: true })
    if (typeof url === 'string') return this.open(url)
    this.audio.pause()
    const still = () => this.current === sound && this.wanted === asked
    const asked = ++this.wanted
    this.asking = true
    url().then(
      (made) => {
        if (!still()) return
        this.asking = false
        this.open(made)
      },
      () => {
        if (!still()) return
        this.asking = false
        // It is asked for anew the next time.
        this.current = null
        this.set({ playing: false, failed: true })
      },
    )
  }

  private open(url: string): void {
    this.audio.src = url
    this.audio.load()
  }

  /** Back or forward, as a person asks for it. */
  jump(byMs: number): void {
    this.leave(false)
    this.seek(this.nowMs + byMs)
  }

  close(): void {
    this.pause()
    this.current = null
    this.audio.removeAttribute('src')
    this.audio.load()
  }

  private arrive(): void {
    const { current, waitingMs } = this
    this.waitingMs = null
    if (!current || waitingMs === null) return
    this.audio.currentTime = (waitingMs - current.startMs) / 1_000
    if (this.state.playing) this.start()
  }

  private start(): void {
    if (this.waitingMs !== null) return
    this.audio.play().catch((error: unknown) => {
      // Stopped before it began, by a person or by the next sound.
      if (error instanceof DOMException && error.name === 'AbortError') return
      this.set({ playing: false, failed: true })
    })
  }

  /** One sound is over, and the note may go on with another. */
  private next(): void {
    const { current } = this
    if (!current || !this.state.playing) return
    const endMs = current.startMs + current.durationMs
    if (current === this.sounds.at(-1)) {
      this.tell(this.durationMs)
      return this.pause()
    }
    this.seek(endMs)
    this.start()
  }

  private follow(): void {
    cancelAnimationFrame(this.frame)
    const look = () => {
      if (!this.state.playing) return
      this.frame = requestAnimationFrame(look)
      if (!this.current || this.waitingMs !== null) return
      const atMs = this.current.startMs + this.audio.currentTime * 1_000
      if (this.stopAtMs !== null && atMs >= this.stopAtMs) return this.stop(true)
      const quiet = this.skipQuiet && this.stopAtMs === null ? afterQuiet(this.spoken, atMs) : null
      if (quiet !== null) return this.seek(quiet)
      this.tell(atMs)
    }
    this.frame = requestAnimationFrame(look)
  }

  private tell(atMs: number): void {
    this.nowMs = atMs
    for (const listener of this.moved) listener(atMs)
  }

  private set(next: PlayerState): void {
    if (next.playing === this.state.playing && next.failed === this.state.failed) return
    this.state = next
    if (next.failed) this.leave(false)
    for (const listener of this.changed) listener()
  }
}
