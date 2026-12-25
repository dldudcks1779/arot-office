/**
 * Where somebody speaks, by Silero VAD (MIT), a small model the engine runs.
 *
 * It errs on the side of hearing too much: what it leaves out is never written
 * down. So it listens to evened-out sound, starts at a low probability, and
 * only a long silence counts as one. Of 30,000 words in real conversations that
 * left out 67, nearly all of them a machine's voice (scripts/check-models.mjs).
 */
import { level } from './level.mjs'
import { RATE } from './sound.mjs'

const OPTIONS = { threshold: 0.15, minSpeechMs: 100, minSilenceMs: 300, speechPadMs: 500 }
/** Silence shorter than this stays in: the engine takes it for the pause it is. */
const SILENCE = 5 * RATE

/**
 * @typedef {object} VadSession
 * @property {(pcm: Float32Array, options: typeof OPTIONS) =>
 *   Promise<{ segments: { startSample: number, endSample: number }[] }>} run
 */

/** @param {VadSession} session */
export function speechFinder(session) {
  return async (/** @type {Float32Array} */ pcm) => {
    if (pcm.length === 0) return []
    const { segments } = await session.run(level(pcm), OPTIONS)
    /** @type {import('./pieces.mjs').Span[]} */
    const spans = []
    for (const { startSample, endSample } of segments) {
      const last = spans.at(-1)
      const to = Math.min(endSample, pcm.length)
      if (last && startSample - last.to < SILENCE) last.to = Math.max(last.to, to)
      else spans.push({ from: startSample, to })
    }
    return spans
  }
}
