/**
 * Finding voices that are one person.
 *
 * In a recording of hours the diarizer sometimes gives one person several
 * numbers, one after another as the sound of the room or of the voice changes.
 * Heard side by side in a short sound it tells the same voices apart correctly,
 * so pairs that never really talk with each other are played to it once more,
 * by turns. This file says which pairs and which moments, and what the result
 * means; `host/alike.mjs` does the hearing.
 *
 * Measured (2026-12-21) on a recording of four and a half hours, in which it
 * found the one person who had become three voices and nothing else, and on 31
 * others of 10 to 60 minutes. Nothing is merged because of it: a person is asked.
 *
 * For the pairs of that one person the share that went to the same voice was 99
 * to 100% with the sound as it was, and 96.7 to 100% when it was read back from
 * Opus of 32 kbit/s, as a note holds it. The nearest two different people came
 * to 94.9%, and they talk with each other, so they are not compared at all.
 */
import type { HeardAlike, Stretch } from '@genoffice/voice-note'
import type { Comparison, Span } from './messages'

// Which pairs: two people who talk with each other are two people.
const WINDOW_MS = 30_000
/** Somebody who speaks this long in a window is there. */
const THERE_MS = 1500
/** Both are there in at least this many windows. */
const LEAST_WINDOWS = 10
/** Of the windows of the rarer one, so many may have the other one as well. */
const MOST_TOGETHER = 0.15

// Which moments: nobody else speaks, and they are spread over all of the time.
const CLEAN_MS = 2000
/** Taken off at both ends of a stretch. */
const EDGE_MS = 100
/** A voice with less clean sound than this is not compared. */
const LEAST_CLEAN_MS = 8000
const CLIPS = 4
const CLIP_MS = 10_000
/** A clip that lacks less than this is full. */
const FULL_MS = 50
/** Silence between two clips. */
export const PAUSE_MS = 500

/** So much of what is recognised of both has to be one and the same voice. */
const SAME_VOICE = 0.95

/** The longest it may take altogether. What was found until then counts. */
export const ALIKE_LIMIT_MS = 120_000

/** What is played for each voice, and which voices are played together, the most telling pairs first. */
export interface AlikePlan {
  pairs: [number, number][]
  clips: Record<number, Span[][]>
}

/** Null when no two voices could be one person. */
export function alikePlan(stretches: readonly Stretch[]): AlikePlan | null {
  const inOrder = [...stretches].sort((a, b) => a.startMs - b.startMs)
  const windows = windowsOf(inOrder)
  const clips = clipsOf(inOrder)
  const spoken = spokenTime(inOrder)
  const voices = bySpeech(Object.keys(clips).map(Number), spoken)
  const pairs: [number, number][] = []
  voices.forEach((a, i) => {
    for (const b of voices.slice(i + 1)) {
      if (seldomTogether(windows.get(a)!, windows.get(b)!)) pairs.push([a, b])
    }
  })
  if (pairs.length === 0) return null
  const both = ([a, b]: [number, number]) => spoken.get(a)! + spoken.get(b)!
  return { pairs: pairs.sort((x, y) => both(y) - both(x)), clips }
}

/** The windows in which each voice is there. */
function windowsOf(stretches: readonly Stretch[]): Map<number, Set<number>> {
  const there = new Map<number, Set<number>>()
  const times = new Map<number, Map<number, number>>()
  for (const { voice, startMs, endMs } of stretches) {
    if (!there.has(voice)) there.set(voice, new Set())
    const own = times.get(voice) ?? new Map<number, number>()
    times.set(voice, own)
    for (let at = Math.floor(startMs / WINDOW_MS); at * WINDOW_MS < endMs; at++) {
      const from = Math.max(startMs, at * WINDOW_MS)
      const time = (own.get(at) ?? 0) + Math.min(endMs, (at + 1) * WINDOW_MS) - from
      own.set(at, time)
      if (time >= THERE_MS) there.get(voice)!.add(at)
    }
  }
  return there
}

function seldomTogether(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  const rarer = Math.min(a.size, b.size)
  if (rarer < LEAST_WINDOWS) return false
  const together = [...a].filter((at) => b.has(at)).length
  return together <= rarer * MOST_TOGETHER
}

/** Takes stretches in order. Voices without enough clean sound are not in the result. */
function clipsOf(stretches: readonly Stretch[]): AlikePlan['clips'] {
  const clean = new Map<number, Span[]>()
  let before = 0
  stretches.forEach(({ voice, startMs, endMs }, i) => {
    const from = Math.max(startMs, before)
    const to = Math.min(endMs, stretches[i + 1]?.startMs ?? Infinity)
    before = Math.max(before, endMs)
    if (to - from < CLEAN_MS) return
    const own = clean.get(voice) ?? []
    own.push({ startMs: from + EDGE_MS, endMs: to - EDGE_MS })
    clean.set(voice, own)
  })
  const clips: AlikePlan['clips'] = {}
  for (const [voice, spans] of clean) {
    if (spans.reduce((sum, span) => sum + lengthOf(span), 0) < LEAST_CLEAN_MS) continue
    const count = Math.min(CLIPS, spans.length)
    const part = (i: number) => Math.floor((spans.length * i) / count)
    clips[voice] = Array.from({ length: count }, (_, i) =>
      clipFrom(spans.slice(part(i), part(i + 1))),
    )
  }
  return clips
}

/** The longest stretches until the clip is full. */
function clipFrom(spans: readonly Span[]): Span[] {
  const clip: Span[] = []
  let room = CLIP_MS
  for (const span of [...spans].sort((a, b) => lengthOf(b) - lengthOf(a))) {
    const { startMs } = span
    clip.push({ startMs, endMs: startMs + Math.min(room, lengthOf(span)) })
    room -= lengthOf(span)
    if (room <= FULL_MS) break
  }
  return clip
}

const lengthOf = ({ startMs, endMs }: Span): number => endMs - startMs

function spokenTime(stretches: readonly Stretch[]): Map<number, number> {
  const times = new Map<number, number>()
  for (const stretch of stretches) {
    times.set(stretch.voice, (times.get(stretch.voice) ?? 0) + lengthOf(stretch))
  }
  return times
}

/** Whoever spoke most comes first. */
const bySpeech = (voices: readonly number[], spoken: ReadonlyMap<number, number>): number[] =>
  [...voices].sort((a, b) => (spoken.get(b) ?? 0) - (spoken.get(a) ?? 0) || a - b)

/**
 * How surely two voices are one: the share of what was recognised of each that
 * went to one and the same voice, the smaller of the two. Zero when they differ.
 */
export function sureness({ a, b }: Pick<Comparison, 'a' | 'b'>): number {
  let best = 0
  const whole = (times: Comparison['a']) => times.reduce((sum, [, ms]) => sum + ms, 0)
  for (const [voice, ms] of a) {
    const other = b.find(([one]) => one === voice)?.[1] ?? 0
    best = Math.max(best, Math.min(ms / whole(a), other / whole(b)))
  }
  return best >= SAME_VOICE ? best : 0
}

/**
 * Puts pairs together to groups in which every two were found to be the same.
 * Where that contradicts itself, the surest pairs are joined first and what
 * does not fit all of a group stays out of it.
 */
export function alikeGroupsOf(
  { pairs }: Pick<AlikePlan, 'pairs'>,
  compared: readonly Comparison[],
  stretches: readonly Stretch[],
): HeardAlike['groups'] {
  const key = (a: number, b: number) => `${Math.min(a, b)} ${Math.max(a, b)}`
  const same = compared
    .map((one) => ({ pair: one.pair, sure: sureness(one) }))
    .filter(({ sure }) => sure > 0)
    .sort((x, y) => y.sure - x.sure || x.pair - y.pair)
    .map(({ pair }) => pairs[pair]!)
  const isSame = new Set(same.map(([a, b]) => key(a, b)))
  const groupOf = new Map<number, number[]>()
  for (const [a, b] of same) {
    const one = groupOf.get(a) ?? [a]
    const other = groupOf.get(b) ?? [b]
    if (one === other || !one.every((x) => other.every((y) => isSame.has(key(x, y))))) continue
    const group = [...one, ...other]
    for (const voice of group) groupOf.set(voice, group)
  }
  const spoken = spokenTime(stretches)
  const groups = [...new Set(groupOf.values())].map((group) => bySpeech(group, spoken))
  const first = bySpeech(
    groups.map(([voice]) => voice!),
    spoken,
  )
  return first.map((voice) => groups.find((group) => group[0] === voice)!)
}
