/**
 * Evens out loudness before the voices are told apart, so that somebody far
 * from the microphone is not taken for the room. Only the diarizer and the
 * speech detector hear it; what is written down is heard as it was recorded.
 *
 * Every frame gets the gain that would bring its peak to PEAK. A frame takes
 * the smallest of those around it, so a quiet moment between loud words is not
 * pulled up, and the gains are then smoothed. That needs a few frames of what
 * comes next and nothing of the length of the sound.
 *
 * The values were measured on five hours of real Korean conversation
 * (2026-12-20). Words given to the right person, without and with it: eight
 * interviews with one far speaker 96.8% and 99.3% (in five of them that speaker
 * was not found at all without it), six council meetings 99.4% and 99.5%,
 * twelve videos 93.2% and 95.3%. Slower gains (500 ms frames, 15 to each side)
 * found none of the five.
 */

/** samples judged together: 150 ms */
const FRAME = 2400
/** frames looked at on each side */
const LOOK = 2
/** where the loudest sample of a frame is brought to */
const PEAK = 0.6
/** the highest gain */
const MOST = 30

const bell = Array.from({ length: 2 * LOOK + 1 }, (_, i) =>
  Math.exp(-((i - LOOK) ** 2) / (2 * (LOOK / 3) ** 2)),
)
const WEIGHTS = bell.map((x) => x / bell.reduce((sum, y) => sum + y))

export class Leveller {
  constructor() {
    /** @type {Float32Array[]} frames not given out yet */
    this.frames = []
    /** @type {number[]} what each frame alone would ask for; the first belongs to frame `firstAsk` */
    this.asks = []
    this.firstAsk = 0
    /** @type {number[]} the smallest ask around each frame */
    this.least = []
    this.firstLeast = 0
    this.given = 0
    this.before = 0
    this.rest = new Float32Array(0)
  }

  /**
   * Takes more sound and gives what can already be levelled.
   * @param {Float32Array} pcm
   */
  push(pcm) {
    const all = new Float32Array(this.rest.length + pcm.length)
    all.set(this.rest)
    all.set(pcm, this.rest.length)
    let at = 0
    for (; at + FRAME <= all.length; at += FRAME) this.take(all.slice(at, at + FRAME))
    this.rest = all.slice(at)
    return this.give(false)
  }

  /** The rest of the sound. */
  end() {
    if (this.rest.length > 0) this.take(this.rest)
    this.rest = new Float32Array(0)
    return this.give(true)
  }

  /** @param {Float32Array} frame */
  take(frame) {
    let peak = 0
    for (const x of frame) peak = Math.max(peak, Math.abs(x))
    this.frames.push(frame)
    this.asks.push(Math.min(MOST, PEAK / Math.max(peak, 1e-6)))
  }

  /** @param {boolean} ended */
  give(ended) {
    const asked = this.firstAsk + this.asks.length
    for (let i = this.firstLeast + this.least.length; i < asked; i++) {
      if (!ended && i + LOOK >= asked) break
      const from = Math.max(0, i - LOOK) - this.firstAsk
      this.least.push(Math.min(...this.asks.slice(from, i + LOOK + 1 - this.firstAsk)))
    }
    const known = this.firstLeast + this.least.length
    /** @type {Float32Array[]} */
    const out = []
    while (this.frames.length > 0) {
      if (!ended && this.given + LOOK >= known) break
      let gain = 0
      WEIGHTS.forEach((weight, k) => {
        const at = Math.min(known - 1, Math.max(0, this.given + k - LOOK))
        gain += weight * this.least[at - this.firstLeast]
      })
      const frame = /** @type {Float32Array} */ (this.frames.shift())
      const before = this.given === 0 ? gain : this.before
      for (let i = 0; i < frame.length; i++) {
        const now = before + ((gain - before) * (i + 1)) / frame.length
        frame[i] = Math.max(-1, Math.min(1, frame[i] * now))
      }
      this.before = gain
      this.given++
      out.push(frame)
      // frame 0 stands in for what lies before the beginning
      while (this.firstLeast < this.given - LOOK) {
        this.least.shift()
        this.firstLeast++
      }
      while (this.firstAsk < this.firstLeast + this.least.length - LOOK) {
        this.asks.shift()
        this.firstAsk++
      }
    }
    const whole = new Float32Array(out.reduce((sum, frame) => sum + frame.length, 0))
    let at = 0
    for (const frame of out) {
      whole.set(frame, at)
      at += frame.length
    }
    return whole
  }
}

/** A whole sound at once. @param {Float32Array} pcm */
export function level(pcm) {
  const leveller = new Leveller()
  const first = leveller.push(pcm)
  const rest = leveller.end()
  const out = new Float32Array(first.length + rest.length)
  out.set(first)
  out.set(rest, first.length)
  return out
}
