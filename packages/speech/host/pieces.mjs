/**
 * Writing down a sound of any length, a piece of at most 90 seconds at a time.
 *
 * Where a piece ends depends only on where it begins and on its sound, and a
 * piece is heard on its own. So whoever goes on at the end of a finished piece
 * gets the very pieces an uninterrupted run would have given.
 */
import { PER_MS, RATE } from './sound.mjs'

/** The most a piece has, and the end of it a quiet place is looked for in */
export const PIECE_MS = 90_000
const LOOK = 20
/** seconds of sound judged together when looking for a quiet place */
const HUSH = 0.3
/** seconds of the pieces that are heard again when the engine ran in circles */
const AGAIN = [12, 5]
/** the same words said this many times in a row are the engine's, not a person's */
const LOOP = 12
/** shorter than this the engine does not take */
const LEAST = RATE / 10

/**
 * @typedef {object} Word
 * @property {string} text
 * @property {number} from its first sample
 * @property {number} to
 */
/** @typedef {{ text: string, words: Word[] }} Said */
/**
 * What the engine gives: the text in stretches of its own, and words that name
 * the stretch they are in.
 * @typedef {object} EngineResult
 * @property {string} text
 * @property {readonly { t0Ms: number, t1Ms: number, text: string }[]} segments
 * @property {readonly { t0Ms: number, t1Ms: number, text: string, segIndex: number }[]} words
 */
/** @typedef {(pcm: Float32Array) => Promise<EngineResult>} Transcribe */
/** @typedef {{ from: number, to: number }} Span samples from and up to */

/**
 * Where to end a piece: the middle of the quietest moment of its last seconds.
 * @param {Float32Array} samples
 */
export function quietEnd(samples, { rate = RATE, look = LOOK, hush = HUSH } = {}) {
  const size = Math.round(hush * rate)
  const step = Math.round(size / 3)
  let best = samples.length
  let least = Infinity
  for (
    let at = Math.ceil(samples.length - Math.min(look * rate, samples.length / 3));
    at + size <= samples.length;
    at += step
  ) {
    let sum = 0
    for (let i = at; i < at + size; i++) {
      sum += samples[i] * samples[i]
    }
    if (sum < least) {
      least = sum
      best = at + (size >> 1)
    }
  }
  return best
}

const RUN = new RegExp(`(\\S.{0,39}?)(?:\\s*\\1){${LOOP - 1},}`, 'su')

/** Whether the same few words come again and again. @param {string} text */
export const runsInCircles = (text) => RUN.test(text)

/** Each run of the same words cut to three of them. @param {string} text */
const shortened = (text) =>
  text.replace(new RegExp(RUN, 'gsu'), (all, /** @type {string} */ unit) => {
    let end = 0
    for (let i = 0; i < 3; i++) end = all.indexOf(unit, end) + unit.length
    return all.slice(0, end)
  })

const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u

/** Texts that follow each other, as the engine joins its own. @param {string[]} texts */
function joined(texts) {
  let out = ''
  for (const text of texts.map((one) => one.trim()).filter(Boolean)) {
    const close = out !== '' && UNSPACED.test(out.slice(-1)) && UNSPACED.test(text.slice(0, 1))
    out += (out === '' || close ? '' : ' ') + text
  }
  return out
}

/** @param {string} text */
const readable = (text) => text.replaceAll('\ufffd', '').trim()

/**
 * Hears a piece. The engine can fall into saying the same thing over and over,
 * which costs it everything else in that stretch of sound: then what it heard
 * of the other stretches is kept, and that one is heard again in smaller
 * pieces. A small piece that still fails gives what there is of it.
 *
 * Only when not one part of the piece could be heard is it an error: then it is
 * the engine that does not work, and the note must not end up empty and done.
 *
 * @param {Float32Array} pcm
 * @param {Transcribe} transcribe
 * @returns {Promise<Said>}
 */
export async function hearPiece(pcm, transcribe) {
  const { error, ...said } = await hearParts(pcm, transcribe, AGAIN)
  if (error !== undefined) throw error
  return said
}

/**
 * @param {Float32Array} pcm
 * @param {Transcribe} transcribe
 * @param {readonly number[]} again
 * @returns {Promise<Said & { error?: unknown }>} `error` when nothing of it could be heard
 */
async function hearParts(pcm, transcribe, again) {
  if (pcm.length < LEAST) return { text: '', words: [] }
  /** @type {EngineResult} */
  let result
  let cut = false
  /** @type {unknown} */
  let failure
  try {
    result = await transcribe(pcm)
  } catch (error) {
    const kept = /** @type {{ partialResult?: EngineResult }} */ (error).partialResult
    if (!kept) failure = error
    cut = true
    result = kept ?? { text: '', segments: [], words: [] }
  }
  const stretches =
    result.segments.length > 0
      ? result.segments
      : [{ t0Ms: 0, t1Ms: pcm.length / PER_MS, text: result.text }]
  const bad = new Set(stretches.flatMap((one, i) => (runsInCircles(one.text) ? [i] : [])))
  if (cut && bad.size === 0) {
    // It ran out of room without a pattern we know: the stretch with the most text is the one.
    const most = Math.max(...stretches.map((one) => one.text.length))
    bad.add(stretches.findIndex((one) => one.text.length === most))
  }
  const words = result.words.flatMap((word) => {
    const text = readable(word.text)
    const place = { from: word.t0Ms * PER_MS, to: word.t1Ms * PER_MS }
    return text === '' ? [] : [{ word: { text, ...place }, stretch: word.segIndex }]
  })
  if (bad.size === 0) return { text: readable(result.text), words: words.map(({ word }) => word) }

  const [size, ...smaller] = again.filter((seconds) => seconds * RATE < pcm.length)
  if (size === undefined && failure !== undefined) return { text: '', words: [], error: failure }
  /** @type {string[]} */
  const texts = []
  /** @type {Word[]} */
  const out = []
  let heard = failure === undefined
  for (const [i, stretch] of stretches.entries()) {
    if (!bad.has(i)) {
      texts.push(readable(stretch.text))
      out.push(...words.filter((one) => one.stretch === i).map(({ word }) => word))
    } else if (size === undefined) {
      // The times of words said in circles mean nothing; the text has what is left of them.
      texts.push(readable(shortened(stretch.text)))
    } else {
      const start = stretch.t0Ms * PER_MS
      for (const part of smallParts(pcm.subarray(start, stretch.t1Ms * PER_MS), size)) {
        const said = await hearParts(part.pcm, transcribe, smaller)
        if (said.error === undefined) heard = true
        const by = start + part.from
        texts.push(said.text)
        out.push(
          ...said.words.map(({ text, from, to }) => ({ text, from: from + by, to: to + by })),
        )
      }
    }
  }
  return { text: joined(texts), words: out, ...(heard ? {} : { error: failure }) }
}

/**
 * @param {Float32Array} pcm
 * @param {number} seconds
 */
function* smallParts(pcm, seconds) {
  for (let from = 0; from < pcm.length;) {
    const part = pcm.subarray(from, from + seconds * RATE)
    const last = from + part.length >= pcm.length
    const end = last ? part.length : quietEnd(part, { look: seconds / 3 })
    yield { from, pcm: part.subarray(0, end) }
    from += end
  }
}

/**
 * Writes down the note from `fromMs` to its end. As many pieces are heard at once
 * as there are engines; where they end and what they say does not depend on it,
 * and they are given in order.
 *
 * @param {object} task
 * @param {(fromMs: number, toMs: number) => Promise<Float32Array>} task.read
 * @param {Transcribe | readonly Transcribe[]} task.transcribe one for each engine
 * @param {(pcm: Float32Array) => Promise<Span[]>} task.findSpeech the stretches worth hearing
 * @param {boolean} task.skipSilence whether only those are heard, or all of a piece that has any
 * @param {number} task.fromMs
 * @param {number} task.durationMs
 * @param {readonly number[]} task.gaps where the recording was interrupted; no piece goes across
 * @param {boolean} [task.grows] More sound is still to come. A piece that would end otherwise
 *   once it is there is left out, with all behind it.
 * @param {number} [task.pieceMs]
 * @returns {AsyncGenerator<import('@genoffice/voice-note').HeardText>}
 */
export async function* hearNote({
  read,
  transcribe,
  findSpeech,
  skipSilence,
  fromMs,
  durationMs,
  gaps,
  grows = false,
  pieceMs = PIECE_MS,
}) {
  const engines = typeof transcribe === 'function' ? [transcribe] : transcribe
  /** @type {Promise<import('@genoffice/voice-note').HeardText>[]} */
  const begun = []
  let count = 0
  for (let at = fromMs; at < durationMs;) {
    const stop = Math.min(durationMs, ...gaps.filter((gap) => gap > at))
    if (grows && stop === durationMs && at + pieceMs >= stop) break
    const whole = await read(at, Math.min(stop, at + pieceMs))
    const endMs = at + pieceMs < stop ? at + Math.floor(quietEnd(whole) / PER_MS) : stop
    const pcm = whole.subarray(0, (endMs - at) * PER_MS)
    const speech = await findSpeech(pcm)
    const spans = skipSilence || speech.length === 0 ? speech : [{ from: 0, to: pcm.length }]
    // The piece this engine had before has been given away by now, so it is free.
    const piece = writtenDown(pcm, spans, at, endMs, engines[count++ % engines.length])
    // It is waited for below; until then a failure must not count as one nobody looks at.
    piece.catch(() => {})
    begun.push(piece)
    if (begun.length === engines.length) yield await /** @type {typeof piece} */ (begun.shift())
    at = endMs
  }
  for (const piece of begun) yield await piece
}

/**
 * @param {Float32Array} pcm
 * @param {readonly Span[]} spans what of it is heard
 * @param {number} startMs
 * @param {number} endMs
 * @param {Transcribe} transcribe
 * @returns {Promise<import('@genoffice/voice-note').HeardText>}
 */
async function writtenDown(pcm, spans, startMs, endMs, transcribe) {
  const said = spans.length > 0 ? await hearPiece(together(pcm, spans), transcribe) : NOTHING
  const back = placesIn(spans)
  const inNote = (/** @type {number} */ sample) => startMs + Math.round(sample / PER_MS)
  return {
    kind: 'piece',
    startMs,
    endMs,
    text: said.text,
    words: said.words.map(({ text, from, to }) => {
      const place = back(from, to)
      return { text, startMs: inNote(place.from), endMs: inNote(place.to) }
    }),
  }
}

/** @type {Said} */
const NOTHING = { text: '', words: [] }

/**
 * @param {Float32Array} pcm
 * @param {readonly Span[]} spans
 */
function together(pcm, spans) {
  const out = new Float32Array(spans.reduce((sum, { from, to }) => sum + to - from, 0))
  let at = 0
  for (const { from, to } of spans) {
    out.set(pcm.subarray(from, to), at)
    at += to - from
  }
  return out
}

/**
 * Finds a word's place before the silence was taken out. A word lies in the
 * span it begins in; it cannot reach over the silence behind it.
 * @param {readonly Span[]} spans
 */
function placesIn(spans) {
  return (/** @type {number} */ from, /** @type {number} */ to) => {
    let before = 0
    for (const [i, span] of spans.entries()) {
      const size = span.to - span.from
      if (from < before + size || i === spans.length - 1) {
        const start = Math.min(span.to, span.from + from - before)
        return { from: start, to: Math.max(start, Math.min(span.to, span.from + to - before)) }
      }
      before += size
    }
    return { from, to }
  }
}
