/**
 * The sound of a note as 16 kHz mono samples, a stretch at a time.
 *
 * A note's sound lies in one or more files, one after another: what was
 * recorded or put in as it was is read through `ieum-voice-tool`, and sound
 * that was decoded beforehand is bare numbers in a file. However many samples a
 * file turns out to hold, a stretch has exactly 16 for every millisecond, so a
 * word's place in the samples is its place in the note.
 */
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'

export const RATE = 16000
export const PER_MS = RATE / 1000

/** @typedef {import('../src/messages').Sound} Sound */

/** The sound could not be read; `code` is the tool's own word for it. */
export class SoundError extends Error {
  /** @param {string} code */
  constructor(code) {
    super(`the sound could not be read (${code})`)
    this.code = code
  }
}

/**
 * The bytes of a stretch, as the file or the tool gives them.
 * @param {Sound} sound
 * @param {string} tool
 * @param {number} fromMs of the sound, not of the note
 * @param {number} toMs
 * @returns {AsyncGenerator<Buffer>}
 */
async function* bytesOf(sound, tool, fromMs, toMs) {
  if (sound.raw) {
    const size = PER_MS * (sound.raw === 's16' ? 2 : 4)
    const at = sound.at ?? 0
    const end = Math.min(toMs * size, sound.length ?? Infinity)
    if (fromMs * size >= end) return
    try {
      yield* createReadStream(sound.path, { start: at + fromMs * size, end: at + end - 1 })
    } catch (error) {
      throw new SoundError(/** @type {NodeJS.ErrnoException} */ (error).code ?? 'io')
    }
    return
  }
  const part = sound.at === undefined ? [] : ['--at', `${sound.at}`, '--len', `${sound.length}`]
  const range = ['--from-ms', `${fromMs}`, '--to-ms', `${toMs}`, '--format', 's16']
  const child = spawn(tool, ['range', '--in', sound.path, ...part, ...range], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let said = ''
  child.stderr.on('data', (chunk) => (said += chunk))
  /** @type {Promise<number | null>} */
  const ended = new Promise((done) => {
    child.on('error', () => done(-1))
    child.on('close', done)
  })
  try {
    yield* child.stdout
    if ((await ended) === 0) return
    throw new SoundError(/"error":"([a-z-]+)"/.exec(said)?.[1] ?? 'tool')
  } finally {
    child.kill()
  }
}

/**
 * @param {Buffer} bytes
 * @param {'s16' | 'f32'} format
 */
function samplesOf(bytes, format) {
  const size = format === 's16' ? 2 : 4
  const out = new Float32Array(bytes.length / size)
  for (let i = 0; i < out.length; i++) {
    out[i] = format === 's16' ? bytes.readInt16LE(i * 2) / 32768 : bytes.readFloatLE(i * 4)
  }
  return out
}

/**
 * The note from `fromMs` to `toMs` in parts of `partMs`; only the last is shorter.
 * @param {readonly Sound[]} sounds
 * @param {string} tool
 * @param {{ fromMs: number, toMs: number, partMs: number }} stretch
 */
export async function* readSound(sounds, tool, { fromMs, toMs, partMs }) {
  let part = new Float32Array(Math.min(partMs, toMs - fromMs) * PER_MS)
  let filled = 0
  let place = fromMs * PER_MS
  const end = toMs * PER_MS
  /** Puts samples, or silence up to a place, into parts. @param {Float32Array | number} more */
  function* put(more) {
    const count = typeof more === 'number' ? more - place : more.length
    for (let taken = 0; taken < count;) {
      const n = Math.min(count - taken, part.length - filled)
      if (typeof more !== 'number') part.set(more.subarray(taken, taken + n), filled)
      filled += n
      taken += n
      place += n
      if (filled < part.length) continue
      yield part
      part = new Float32Array(Math.min(partMs * PER_MS, end - place))
      filled = 0
    }
  }
  for (const sound of sounds) {
    const from = Math.max(fromMs, sound.startMs)
    const to = Math.min(toMs, sound.startMs + sound.durationMs)
    if (from >= to) continue
    yield* put(from * PER_MS)
    const format = sound.raw ?? 's16'
    const size = format === 's16' ? 2 : 4
    /** @type {Buffer} */
    let rest = Buffer.alloc(0)
    for await (const bytes of bytesOf(sound, tool, from - sound.startMs, to - sound.startMs)) {
      const all = rest.length > 0 ? Buffer.concat([rest, bytes]) : bytes
      const whole = all.length - (all.length % size)
      rest = all.subarray(whole)
      const room = to * PER_MS - place
      yield* put(samplesOf(all.subarray(0, whole), format).subarray(0, room))
    }
    yield* put(to * PER_MS)
  }
  yield* put(end)
}
