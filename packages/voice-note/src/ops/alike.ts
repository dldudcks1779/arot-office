/**
 * Speakers who sound like one person. One person is sometimes heard as several
 * voices in a long recording; the app then asks, and only the person merges.
 */

import { readGroups, readPairs, stillOpen, withGroups, withPairs } from '../model/alike'
import type { VoiceNote } from '../model/types'
import { firstFrom } from '../merge/voices'
import { mergeAll } from './speakers'

/**
 * The groups to ask about, whoever spoke most first. Not among them: speakers
 * who are gone, and whom a person told apart with an answer or with two names.
 */
export function alikeGroups({ transcript }: VoiceNote): string[][] {
  const listed = new Set<unknown>(transcript.speakers.map(({ id }) => id))
  const groups = readGroups(transcript.alike, (id) => (listed.has(id) ? (id as string) : null))
  return stillOpen(transcript, groups)
}

/** "The same person": makes one speaker of the group. For `keep` see `mergeAll`. */
export const joinAlike = (note: VoiceNote, group: readonly string[], keep?: string): VoiceNote =>
  mergeAll(note, group, keep)

/**
 * "Not the same person", of every two in the group. They are never asked about
 * again, whatever is recorded onto the note. The speakers stay as they are.
 */
export function dismissAlike(note: VoiceNote, group: readonly string[]): VoiceNote {
  const { transcript } = note
  const asked = new Set(group)
  const left = (transcript.alike ?? []).filter(
    (one) => one.filter((id) => asked.has(id)).length < 2,
  )
  const next = withGroups(transcript, left)
  if (next === transcript) return note
  const listed = transcript.speakers.map(({ id }) => id).filter((id) => asked.has(id))
  const pairs = listed.flatMap((a, i) => listed.slice(i + 1).map((b) => [a, b]))
  const apart = readPairs([...(transcript.notAlike ?? []), ...pairs], (id) => id as string)
  return { ...note, transcript: withPairs(next, apart) }
}

/** Long enough to know a voice by, and no longer than somebody waits. */
const LISTEN_MS = 5000
/** The edges of a stretch may still hold somebody else. */
const EDGE_MS = 100

/**
 * The few seconds in which a speaker is heard best, in note time: the beginning
 * of the longest stretch in which nobody else speaks. Null when there is none.
 */
export function clearestMoment(
  { transcript, notes }: VoiceNote,
  speaker: string,
): { startMs: number; endMs: number } | null {
  const { lanes, turns } = transcript
  const said = [...(lanes.length > 0 ? lanes : turns)].sort((a, b) => a.startMs - b.startMs)
  // At a gap two sounds touch that were not made one after the other.
  const gaps = notes.gaps.map(({ atMs }) => atMs)
  let best = { startMs: 0, endMs: 0 }
  const alone = (startMs: number, endMs: number) => {
    let from = startMs
    for (let g = firstFrom(gaps.length, (k) => gaps[k]! > from); from < endMs; g++) {
      const to = Math.min(endMs, gaps[g] ?? endMs)
      if (to - from > best.endMs - best.startMs) best = { startMs: from, endMs: to }
      from = to
    }
  }
  let othersEnd = 0
  said.forEach((own, i) => {
    if (own.speaker !== speaker) {
      othersEnd = Math.max(othersEnd, own.endMs)
      return
    }
    let from = Math.max(own.startMs, othersEnd)
    for (let k = i + 1; k < said.length && said[k]!.startMs < own.endMs; k++) {
      const other = said[k]!
      if (other.speaker === speaker) continue
      alone(from, other.startMs)
      from = Math.max(from, other.endMs)
    }
    alone(from, own.endMs)
  })
  const startMs = best.startMs + EDGE_MS
  const endMs = Math.min(startMs + LISTEN_MS, best.endMs - EDGE_MS)
  return endMs > startMs ? { startMs, endMs } : null
}
