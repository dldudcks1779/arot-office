/** Decides which voice said each word. It sees one piece of sound at a time, so the answer never changes later. */

import type { Word } from '../model/types'
import type { Stretch } from './heard'

type Span = { startMs: number; endMs: number }

/** The voice of words in a sound in which no voice was told apart. */
export const ANY_VOICE = -1

/** Words no further apart than this can be one sentence. */
const BREATH_MS = 1000

/**
 * A change to another voice and back within this time, in the middle of a
 * sentence, is a slip of the diarizer. In real meetings people do say "yes" in
 * between that quickly, but the engine then writes a full stop before or after
 * it, so the sentence marks tell the two apart.
 */
const SLIP_MS = 600

const SENTENCE_END = /[.?!。！？؟\u037e]["'”’」』)\]]*$/

export const endsSentence = (text: string): boolean => SENTENCE_END.test(text)

/** Whether the recording was interrupted between two words that follow each other. */
export const gapBetween = (gaps: readonly number[], beforeMs: number, afterMs: number): boolean => {
  const at = firstFrom(gaps.length, (i) => gaps[i]! >= beforeMs)
  return at < gaps.length && gaps[at]! <= afterMs
}

/** The first index for which `holds` is true, when it stays true from there on. */
export function firstFrom(length: number, holds: (index: number) => boolean): number {
  let low = 0
  let high = length
  while (low < high) {
    const middle = (low + high) >> 1
    if (holds(middle)) high = middle
    else low = middle + 1
  }
  return low
}

export class Voices {
  /** For each voice its stretches in time order, with overlapping ones made one. */
  readonly spans = new Map<number, readonly Span[]>()

  constructor(stretches: readonly Stretch[]) {
    const spans = new Map<number, Span[]>()
    for (const { voice, startMs, endMs } of stretches) {
      const own = spans.get(voice) ?? []
      const last = own[own.length - 1]
      if (last && startMs <= last.endMs) last.endMs = Math.max(last.endMs, endMs)
      else own.push({ startMs, endMs })
      spans.set(voice, own)
    }
    this.spans = spans
  }

  /** The parts of one voice's stretches that lie within a time. */
  within(voice: number, startMs: number, endMs: number): Span[] {
    const own = this.spans.get(voice) ?? []
    const out: Span[] = []
    for (let i = firstFrom(own.length, (k) => own[k]!.endMs > startMs); i < own.length; i++) {
      const span = own[i]!
      if (span.startMs >= endMs) break
      out.push({ startMs: Math.max(span.startMs, startMs), endMs: Math.min(span.endMs, endMs) })
    }
    return out
  }

  private distance(voice: number, { startMs, endMs }: Span): number {
    const own = this.spans.get(voice)!
    const next = firstFrom(own.length, (i) => own[i]!.endMs > startMs)
    const before = next > 0 ? startMs - own[next - 1]!.endMs : Infinity
    const after = next < own.length ? Math.max(0, own[next]!.startMs - endMs) : Infinity
    return Math.min(before, after)
  }

  /** The voice for which `measure` is highest. The voice that was speaking wins a tie. */
  private best(measure: (voice: number) => number, speaking: number): number {
    let best = speaking
    let most = this.spans.has(speaking) ? measure(speaking) : -Infinity
    for (const voice of this.spans.keys()) {
      const value = measure(voice)
      if (value > most) {
        most = value
        best = voice
      }
    }
    return best
  }

  /** The voice of each word. `gaps` are the times at which the recording was interrupted. */
  of(words: readonly Word[], gaps: readonly number[]): number[] {
    if (this.spans.size === 0) return words.map(() => ANY_VOICE)
    const together = (i: number) =>
      i > 0 &&
      i < words.length &&
      words[i]!.startMs - words[i - 1]!.endMs < BREATH_MS &&
      !gapBetween(gaps, words[i - 1]!.endMs, words[i]!.startMs)
    const covered = (voice: number, { startMs, endMs }: Span) =>
      this.within(voice, startMs, Math.max(endMs, startMs + 1)).reduce(
        (sum, span) => sum + span.endMs - span.startMs,
        0,
      )

    const out: number[] = []
    for (let i = 0; i < words.length;) {
      const speaking = out[i - 1] ?? ANY_VOICE
      const voice = this.best((candidate) => covered(candidate, words[i]!), speaking)
      if (voice !== ANY_VOICE && covered(voice, words[i]!) > 0) {
        out.push(voice)
        i++
        continue
      }
      // Nobody was heard here. What was said in one breath goes to one voice, the nearest.
      let end = i + 1
      while (together(end) && this.silentUnder(words[end]!)) end++
      const breath = { startMs: words[i]!.startMs, endMs: words[end - 1]!.endMs }
      const nearest = this.best((candidate) => -this.distance(candidate, breath), speaking)
      while (i < end) {
        out.push(nearest)
        i++
      }
    }
    return withoutSlips(out, words, together)
  }

  private silentUnder({ startMs, endMs }: Span): boolean {
    const until = Math.max(endMs, startMs + 1)
    return [...this.spans.keys()].every((voice) => this.within(voice, startMs, until).length === 0)
  }
}

function withoutSlips(
  voices: number[],
  words: readonly Word[],
  together: (index: number) => boolean,
): number[] {
  for (let start = 1; start < voices.length;) {
    let end = start + 1
    while (end < voices.length && voices[end] === voices[start]) end++
    const around = voices[start - 1]!
    const slip =
      voices[start] !== around &&
      voices[end] === around &&
      words[end - 1]!.endMs - words[start]!.startMs <= SLIP_MS &&
      together(start) &&
      together(end) &&
      !endsSentence(words[start - 1]!.text) &&
      !endsSentence(words[end - 1]!.text)
    if (slip) voices.fill(around, start, end)
    start = end
  }
  return voices
}
