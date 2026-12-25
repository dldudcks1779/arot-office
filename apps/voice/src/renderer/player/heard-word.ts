/** Which turn and which word of it is heard at a time. */
import { wordPlaces, type Turn } from '@genoffice/voice-note'

/** The last turn that has begun. Turns are in time order. */
export function turnAt(turns: readonly Turn[], atMs: number): Turn | null {
  let low = 0
  let high = turns.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (turns[middle]!.startMs <= atMs) low = middle + 1
    else high = middle
  }
  return turns[low - 1] ?? null
}

/** Its place in the text, or null between words and after the last one. */
export function heardPlace(turn: Turn, atMs: number): { start: number; end: number } | null {
  let at = turn.words.length - 1
  while (at >= 0 && turn.words[at]!.startMs > atMs) at--
  const word = turn.words[at]
  if (!word || atMs > word.endMs + 300) return null
  const place = wordPlaces(turn)[at]!
  return place.end > place.start ? place : null
}
