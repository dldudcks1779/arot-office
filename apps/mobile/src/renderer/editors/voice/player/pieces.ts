/**
 * A sound in pieces of two minutes or less. The player of an old phone does not know how
 * a note keeps its sound, so each piece is made readable when it is wanted, and the
 * next one a little ahead.
 */
import {
  spokenStretches,
  type PlayerSound,
} from '../../../../../../voice/src/renderer/player/player'
import type { AudioSegment, Lane } from '@genoffice/voice-note'

const PIECE_MS = 120_000
/**
 * Two minutes of AAC take the phone more than a second, and the person waits for them at
 * every place they tap. Other kinds take a tenth of that, so they keep the fewer breaks.
 */
const SLOW_PIECE_MS = 30_000
const SLOW = /\.(m4a|mp4|aac)$/i
/** The one that is heard, and one on each side. */
const KEPT = 3

interface Piece {
  file: string
  /** in the time of the note */
  startMs: number
  endMs: number
  /** of the sound it is a piece of */
  soundStartMs: number
}

/**
 * Where the pieces of one sound end: in quiet places, as a short break is heard between
 * them. For one, a piece may be a sixth longer or shorter.
 */
export function pieceEnds(
  startMs: number,
  endMs: number,
  lanes: readonly Pick<Lane, 'startMs' | 'endMs'>[],
  pieceMs = PIECE_MS,
): number[] {
  const mayMoveMs = pieceMs / 6
  const spoken = spokenStretches(lanes)
  const quiet = spoken.slice(1).map((next, i) => (spoken[i]!.endMs + next.startMs) / 2)
  const ends: number[] = []
  let from = startMs
  while (endMs - from > pieceMs + mayMoveMs) {
    const wanted = from + pieceMs
    const near = quiet.filter((atMs) => Math.abs(atMs - wanted) < mayMoveMs)
    const best = near.sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0]
    from = Math.round(best ?? wanted)
    ends.push(from)
  }
  return [...ends, endMs]
}

export class SoundPieces {
  readonly sounds: readonly PlayerSound[]
  private readonly pieces: Piece[]
  /** By the place of the piece, the one that was wanted last at the end. */
  private readonly made = new Map<number, Promise<string>>()
  private closed = false

  constructor(
    audio: readonly Pick<AudioSegment, 'file' | 'startMs' | 'durationMs'>[],
    lanes: readonly Pick<Lane, 'startMs' | 'endMs'>[],
    readable: ReadonlySet<string>,
    private readonly make: (file: string, fromMs: number, toMs: number) => Promise<Blob>,
  ) {
    this.pieces = audio.flatMap(({ file, startMs, durationMs }) => {
      const ends = pieceEnds(
        startMs,
        startMs + durationMs,
        lanes,
        SLOW.test(file) ? SLOW_PIECE_MS : PIECE_MS,
      )
      return ends.map((endMs, i) => ({
        file,
        startMs: i === 0 ? startMs : ends[i - 1]!,
        endMs,
        soundStartMs: startMs,
      }))
    })
    this.sounds = this.pieces.map(({ file, startMs, endMs }, i) => ({
      startMs,
      durationMs: endMs - startMs,
      url: readable.has(file) ? () => this.want(i) : null,
    }))
  }

  private async want(i: number): Promise<string> {
    const url = await this.get(i)
    // One after the other: the phone does not work on two at once for this.
    if (!this.closed && this.sounds[i + 1]?.url) this.get(i + 1).catch(() => {})
    return url
  }

  private get(i: number): Promise<string> {
    const { file, startMs, endMs, soundStartMs } = this.pieces[i]!
    const known = this.made.get(i)
    const url =
      known ??
      this.make(file, startMs - soundStartMs, endMs - soundStartMs).then(URL.createObjectURL)
    this.made.delete(i)
    this.made.set(i, url)
    if (!known) {
      // What failed is asked for anew the next time.
      url.catch(() => this.made.get(i) === url && this.made.delete(i))
      for (const old of [...this.made.keys()].slice(0, -KEPT)) this.drop(old)
    }
    return url
  }

  private drop(i: number): void {
    const url = this.made.get(i)
    this.made.delete(i)
    url?.then(URL.revokeObjectURL, () => {})
  }

  close(): void {
    this.closed = true
    for (const i of [...this.made.keys()]) this.drop(i)
  }
}
