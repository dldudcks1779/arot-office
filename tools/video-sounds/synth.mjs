/**
 * The video editor's sound effects that are computed rather than recorded: no
 * sample and no recording goes into them, only the recipes below. A recipe
 * draws its noise from a generator of its own with a fixed seed, so the same
 * recipe always gives the same bytes, and a sound the list marks as made
 * (`source: { kind: 'made', recipe }`) can be made again and told apart.
 *
 *   node tools/video-sounds/synth.mjs --out <dir> [--only pop,ding]
 *
 * writes `<recipe>.wav` (48 kHz, 16-bit, mono) for each recipe; a recipe is
 * named by the slug of the sound it makes, so `prepare.mjs effects --from <dir>`
 * takes them from there. A few recipes make a sound the list now takes from a
 * recording (whoosh, ding, rimshot); they stay so it can be made again if the
 * recording is dropped.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

export const RATE = 48000
const TAU = Math.PI * 2
/** the peak every made sound is brought to before it is written (about -1.5 dBFS) */
const PEAK = 0.84
/** the fade at the end, so no sound stops on a click */
const TAIL = 0.02
/** what counts as silence before a sound starts, against its peak (-60 dB) */
const QUIET = 0.001
/** the silence left before a sound starts */
const LEAD = 0.01

/** White noise in [-1, 1) from a seeded linear congruential generator. */
function noise(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 31 - 1
  }
}

const silence = (seconds) => new Float64Array(Math.ceil(seconds * RATE))

/** Adds `voice(t)`, t in seconds from `at`, to `out` for `seconds` or until it ends. */
function mix(out, at, seconds, voice) {
  const start = Math.round(at * RATE)
  for (let i = 0; i < seconds * RATE && start + i < out.length; i++)
    out[start + i] += voice(i / RATE)
}

/** A linear rise over `attack`, then an exponential fall with time constant `decay`. */
const env = (t, attack, decay) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay))

/** A struck bar or bell: partials as [ratio to the fundamental, level, decay]. */
function bell(out, at, freq, level, partials, seconds = 2) {
  for (const [ratio, part, decay] of partials) {
    if (freq * ratio >= 18000) continue
    mix(
      out,
      at,
      seconds,
      (t) => level * part * env(t, 0.002, decay) * Math.sin(TAU * freq * ratio * t),
    )
  }
}
const XYLOPHONE = [
  [1, 1, 0.16],
  [3, 0.35, 0.06],
  [6.1, 0.18, 0.03],
  [9.2, 0.07, 0.015],
]
const CHIME = [
  [1, 1, 0.7],
  [2.0, 0.35, 0.45],
  [2.99, 0.22, 0.3],
  [5.4, 0.1, 0.12],
]

/** A band of noise whose centre follows `cutoff(t)` (a state-variable filter run twice per sample). */
function sweep(out, at, seconds, cutoff, q, level, random) {
  let low = 0
  let band = 0
  mix(out, at, seconds, (t) => {
    const f = 2 * Math.sin((Math.PI * Math.min(cutoff(t), 9000)) / RATE)
    for (let k = 0; k < 2; k++) {
      low += (f / 2) * band
      const high = random() - low - band / q
      band += (f / 2) * high
    }
    return band * level(t)
  })
}

/** A small room: four damped feedback delays mixed under the dry sound. */
function room(dry, wet = 0.16, length = 0.5) {
  const out = Float64Array.from(dry)
  for (const [delay, gain] of [
    [0.0297, 0.78],
    [0.0371, 0.76],
    [0.0411, 0.74],
    [0.0437, 0.72],
  ]) {
    const line = new Float64Array(Math.round(delay * RATE))
    const feedback = gain * Math.min(1, length + 0.4)
    let at = 0
    let damped = 0
    for (let i = 0; i < dry.length; i++) {
      const echo = line[at]
      damped = echo * 0.65 + damped * 0.35
      line[at] = dry[i] + damped * feedback
      at = (at + 1) % line.length
      out[i] += echo * wet * 0.5
    }
  }
  return out
}

/** A drum: a tone falling from `from` to `to` Hz, with a click of noise at the stroke. */
function drum(out, at, from, to, decay, level, random, click = 0.25) {
  let phase = 0
  mix(out, at, decay * 7, (t) => {
    phase += (TAU * (to + (from - to) * Math.exp(-t / 0.035))) / RATE
    return (
      level * (env(t, 0.001, decay) * Math.sin(phase) + click * random() * Math.exp(-t / 0.012))
    )
  })
}

/** A plain beep: a sine with a little of its octave, a short rise and a short fall. */
function beep(out, at, freq, seconds, level = 0.8) {
  mix(out, at, seconds, (t) => {
    const edge = Math.min(1, t / 0.003, (seconds - t) / 0.02)
    return level * edge * (Math.sin(TAU * freq * t) + 0.3 * Math.sin(2 * TAU * freq * t))
  })
}

/** Each recipe returns the sound as samples at RATE; `finish` sets its level and edges. */
export const RECIPES = {
  whoosh: () => {
    const random = noise(1)
    const out = silence(0.55)
    const length = 0.5
    sweep(
      out,
      0,
      length,
      (t) => 500 + 4200 * Math.sin((Math.PI * t) / length) ** 2,
      1.6,
      (t) => Math.sin(Math.PI * Math.min(1, t / length)) ** 2.2 * 0.9,
      random,
    )
    return out
  },
  'whoosh-long': () => {
    const random = noise(2)
    const out = silence(1.4)
    const length = 1.3
    sweep(
      out,
      0,
      length,
      (t) => 250 + 3200 * (t / length) ** 2.2,
      1.3,
      (t) => (t / length) ** 2.2 * (t > length - 0.14 ? (length - t) / 0.14 : 1),
      random,
    )
    return room(out, 0.1)
  },
  // a whoosh falling away into a room, played backwards: it swells and stops dead on the cut
  'suck-in': () => {
    const random = noise(3)
    const out = silence(1.3)
    const length = 0.8
    sweep(
      out,
      0,
      length,
      (t) => 600 + 4400 * Math.exp(-t / 0.25),
      1.4,
      (t) => env(t, 0.004, 0.18),
      random,
    )
    return room(out, 0.45, 0.9).reverse()
  },
  pop: () => {
    const out = silence(0.22)
    let phase = 0
    mix(out, 0, 0.2, (t) => {
      phase += (TAU * (380 + 900 * (1 - Math.exp(-t / 0.028)))) / RATE
      return env(t, 0.003, 0.035) * Math.sin(phase)
    })
    return out
  },
  'dun-dun': () => {
    const random = noise(5)
    const out = silence(3.4)
    drum(out, 0, 150, 62, 0.3, 0.9, random)
    drum(out, 0.22, 140, 48, 0.75, 1.1, random)
    return room(out, 0.35, 0.9)
  },
  sparkle: () => {
    const out = silence(2.2)
    ;[1047, 1319, 1568, 2093, 2637, 3136, 4186].forEach((freq, i) =>
      bell(out, i * 0.062, freq, 0.34 - i * 0.02, CHIME, 1.6),
    )
    return room(out, 0.3, 0.8)
  },
  ding: () => {
    const out = silence(2.6)
    bell(out, 0, 1318.5, 0.5, CHIME, 2.5)
    bell(out, 0.11, 1760, 0.55, CHIME, 2.4)
    return room(out, 0.2)
  },
  correct: () => {
    const out = silence(2.9)
    for (const [at, freq] of [
      [0, 784],
      [0.2, 988],
      [0.4, 1175],
      [0.62, 1568],
    ]) {
      bell(out, at, freq, 0.5, XYLOPHONE, 2.2)
      bell(out, at, freq, 0.16, CHIME, 2.2)
    }
    return room(out, 0.18)
  },
  // a buzzer: three square-ish tones a little apart, so they grate
  wrong: () => {
    const out = silence(0.95)
    mix(out, 0, 0.85, (t) => {
      let sum = 0
      for (const freq of [146.8, 155.6, 220])
        for (let k = 1; k < 24; k += 2) sum += Math.sin(TAU * freq * k * t) / k
      return 0.28 * sum * Math.min(1, t / 0.006) * (t > 0.75 ? (0.85 - t) / 0.1 : 1)
    })
    return out
  },
  // the tone that covers a word: 1 kHz
  bleep: () => {
    const out = silence(1)
    beep(out, 0, 1000, 1)
    return out
  },
  // three, two, one: three short beeps a second apart, then a long higher one
  countdown: () => {
    const out = silence(3.65)
    for (const at of [0, 1, 2]) beep(out, at, 880, 0.14)
    beep(out, 3, 1760, 0.6)
    return out
  },
  boing: () => {
    const out = silence(1.1)
    let phase = 0
    mix(out, 0, 1.05, (t) => {
      const wobble = 12 + 5 * t
      phase +=
        (TAU *
          (190 + 150 * Math.exp(-t / 0.5) * (1 + 0.55 * Math.sin(TAU * wobble * t)) + 120 * t)) /
        RATE
      return (
        env(t, 0.004, 0.3) *
        (Math.sin(phase) +
          0.5 * Math.sin(2 * phase) +
          0.28 * Math.sin(3 * phase) +
          0.12 * Math.sin(5 * phase)) *
        0.6
      )
    })
    return out
  },
  // ba dum, then a cymbal: filtered noise under a few clashing square partials
  rimshot: () => {
    const random = noise(13)
    const out = silence(1.9)
    drum(out, 0, 210, 130, 0.12, 0.8, random)
    drum(out, 0.17, 180, 95, 0.15, 0.9, random)
    drum(out, 0.42, 120, 55, 0.12, 0.8, random)
    let high = 0
    let last = 0
    mix(out, 0.42, 1.4, (t) => {
      const n = random()
      high = 0.82 * (high + n - last)
      last = n
      let metal = 0
      for (const freq of [3170, 4230, 5410, 6730, 8290])
        metal += Math.sign(Math.sin(TAU * freq * t))
      return env(t, 0.001, 0.28) * (0.42 * high + 0.035 * metal)
    })
    return room(out, 0.14)
  },
}

/**
 * The samples brought to PEAK, the silence before the sound cut to LEAD, and
 * the last TAIL faded out, as 16-bit PCM.
 */
export function finish(samples) {
  const peak = samples.reduce((most, v) => Math.max(most, Math.abs(v)), 0)
  if (!(peak > 0)) throw new Error('a recipe made only silence')
  const first = samples.findIndex((v) => Math.abs(v) >= peak * QUIET)
  const sound = samples.subarray(Math.max(0, first - Math.round(LEAD * RATE)))
  const tail = TAIL * RATE
  const pcm = new Int16Array(sound.length)
  sound.forEach((v, i) => {
    pcm[i] = Math.round((v / peak) * PEAK * Math.min(1, (sound.length - 1 - i) / tail) * 32767)
  })
  return pcm
}

/** A mono 16-bit WAV file of the samples. */
export function wav(pcm) {
  const head = Buffer.alloc(44)
  head.write('RIFF', 0, 'ascii')
  head.writeUInt32LE(36 + pcm.byteLength, 4)
  head.write('WAVEfmt ', 8, 'ascii')
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(RATE, 24)
  head.writeUInt32LE(RATE * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36, 'ascii')
  head.writeUInt32LE(pcm.byteLength, 40)
  const body = Buffer.alloc(pcm.byteLength)
  pcm.forEach((v, i) => body.writeInt16LE(v, i * 2))
  return Buffer.concat([head, body])
}

/** The WAV file of one recipe. */
export function render(recipe) {
  const make = RECIPES[recipe]
  if (!make) throw new Error(`no recipe ${recipe}`)
  return wav(finish(make()))
}

function main() {
  const { values } = parseArgs({
    options: { out: { type: 'string' }, only: { type: 'string' } },
  })
  if (!values.out) {
    console.error('usage: synth.mjs --out <dir> [--only <recipe>,<recipe>]')
    process.exit(2)
  }
  const names = values.only ? values.only.split(',') : Object.keys(RECIPES)
  mkdirSync(values.out, { recursive: true })
  for (const name of names) {
    const file = render(name)
    writeFileSync(join(values.out, `${name}.wav`), file)
    console.log(`${name}: ${((file.length - 44) / 2 / RATE).toFixed(2)} s`)
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main()
