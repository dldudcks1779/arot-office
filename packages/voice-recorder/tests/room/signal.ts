/**
 * A sound in which every moment can be told from every other: a tone that hops
 * to another pitch twenty times a second. Opus keeps its waveform, so a stretch
 * of what was recorded can be found again in what was played.
 */
const SLOT_S = 0.05
export const SOUND_S = 60

const slots = Math.round(SOUND_S / SLOT_S)
const pitch = new Float64Array(slots)
const phase = new Float64Array(slots)
let seed = 12345
for (let i = 0; i < slots; i++) {
  seed = (seed * 1103515245 + 12345) % 2147483648
  pitch[i] = 300 + (1200 * seed) / 2147483648
  if (i > 0) phase[i] = (phase[i - 1]! + pitch[i - 1]! * SLOT_S) % 1
}

/** One channel of s16 at `rate`. */
export function playedSound(rate: number): Int16Array {
  const out = new Int16Array(SOUND_S * rate)
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    const slot = Math.min(Math.floor(t / SLOT_S + 1e-9), slots - 1)
    const turns = phase[slot]! + pitch[slot]! * (t - slot * SLOT_S)
    out[i] = Math.round(9000 * Math.sin(2 * Math.PI * turns))
  }
  return out
}

export interface Stretch {
  /** where it lies in the recording and where it was played, in milliseconds */
  atMs: number
  playedMs: number
  lengthMs: number
}

const RATE = 16_000
/** longer than a tone: one tone is like another of nearly the same pitch */
const WINDOW = 2_400
const HOP = 160

function likeness(a: Int16Array, at: number, b: Int16Array, from: number, step = 4): number {
  let [ab, aa, bb] = [0, 0, 0]
  for (let i = 0; i < WINDOW; i += step) {
    const [x, y] = [a[at + i]!, b[from + i]!]
    ab += x * y
    aa += x * x
    bb += y * y
  }
  return ab / Math.sqrt(aa * bb + 1)
}

/**
 * Finds the recording again in what was played: stretches without a hole, in
 * order. Both at 16 kHz. The ends are exact to some 20 ms.
 */
export function stretches(recorded: Int16Array, played: Int16Array): Stretch[] {
  const found: { from: number; to: number; shift: number }[] = []
  let current: (typeof found)[number] | null = null
  for (let at = 0; at + WINDOW <= recorded.length; at += HOP) {
    if (current) {
      const same: number = at + current.shift
      const fits = [0, -1, 1].some(
        (d) => same + d + WINDOW <= played.length && likeness(recorded, at, played, same + d) > 0.9,
      )
      if (fits) {
        current.to = at + WINDOW
        continue
      }
    }
    current = null
    // It only ever goes on later than where it stopped.
    const last = found.at(-1)
    const first = last ? Math.max(0, last.to + last.shift - 2 * WINDOW) : 0
    let [best, shift] = [0.9, 0]
    for (let from = first; from + WINDOW <= played.length; from++) {
      if (likeness(recorded, at, played, from, 101) < 0.7) continue
      const like = likeness(recorded, at, played, from)
      if (like > best) [best, shift] = [like, from - at]
    }
    if (best > 0.9) {
      current = { from: at, to: at + WINDOW, shift }
      found.push(current)
    }
  }
  return found.map(({ from, to, shift }) => ({
    atMs: (from / RATE) * 1000,
    playedMs: ((from + shift) / RATE) * 1000,
    lengthMs: ((to - from) / RATE) * 1000,
  }))
}
