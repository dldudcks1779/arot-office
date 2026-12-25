/**
 * Plays clips of two voices by turns to the diarizer and tells which voices it
 * hears in them. Which clips, and what the answer means: `src/alike.ts`.
 */
import { PER_MS, readSound } from './sound.mjs'

/** @typedef {import('../src/messages').Task} Task */
/** @typedef {import('../src/messages').Comparison} Comparison */
/** @typedef {import('./engine.mjs').Turn} Turn */

/**
 * @param {Pick<Task, 'sounds' | 'tool'> & { alike: NonNullable<Task['alike']> }} task
 * @param {(pcm: Float32Array) => Promise<Turn[]>} tellApart
 * @returns {AsyncGenerator<Comparison>}
 */
export async function* compareVoices({ sounds, tool, alike }, tellApart) {
  const { pairs, clips, pauseMs } = alike
  /** A voice is in several pairs and read once. @type {Map<number, Float32Array[]>} */
  const read = new Map()
  /** @param {number} voice */
  const clipsOf = async (voice) => {
    const known = read.get(voice)
    if (known) return known
    /** @type {Float32Array[]} */
    const own = []
    for (const spans of clips[voice]) {
      /** @type {Float32Array[]} */
      const parts = []
      for (const { startMs: fromMs, endMs: toMs } of spans) {
        const stretch = { fromMs, toMs, partMs: toMs - fromMs }
        for await (const part of readSound(sounds, tool, stretch)) parts.push(part)
      }
      own.push(joined(parts))
    }
    read.set(voice, own)
    return own
  }

  const pause = new Float32Array(pauseMs * PER_MS)
  for (const [pair, voices] of pairs.entries()) {
    const both = [await clipsOf(voices[0]), await clipsOf(voices[1])]
    /** @type {Float32Array[]} */
    const parts = []
    /** Where the clips of the two came to lie. @type {[number, number][][]} */
    const places = [[], []]
    let at = 0
    for (let round = 0; round < Math.max(both[0].length, both[1].length); round++) {
      both.forEach((own, which) => {
        const clip = own[round]
        if (!clip) return
        const ms = clip.length / PER_MS
        places[which].push([at, at + ms])
        parts.push(clip, pause)
        at += ms + pauseMs
      })
    }
    const turns = await tellApart(joined(parts))
    const [a, b] = places.map((own) => heardIn(own, turns))
    yield { kind: 'compared', pair, a, b }
  }
}

/**
 * How long each voice is heard in some places.
 * @param {[number, number][]} places
 * @param {Turn[]} turns
 * @returns {[number, number][]}
 */
function heardIn(places, turns) {
  /** @type {Map<number, number>} */
  const times = new Map()
  for (const [from, to] of places) {
    for (const { speakerId, t0Ms, t1Ms } of turns) {
      const ms = Math.min(to, t1Ms) - Math.max(from, t0Ms)
      if (ms > 0) times.set(speakerId, (times.get(speakerId) ?? 0) + ms)
    }
  }
  return [...times]
}

/** @param {Float32Array[]} parts */
function joined(parts) {
  const whole = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    whole.set(part, at)
    at += part.length
  }
  return whole
}
