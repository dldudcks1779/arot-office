import { describe, expect, it } from 'vitest'

import { withHeard, type Heard, type HeardRecord } from '../src/index'
import {
  conversations,
  heardFrom,
  piece,
  recording,
  recordsOf,
  spans,
  start,
  voices,
} from './heard-helpers'

/** Words whose middle lies in exactly one person's speech, and how many went to that person. */
function score(name: string): { right: number; of: number; turns: number; changes: number } {
  const { durationMs, spoken } = conversations[name]!
  const note = withHeard(recording(durationMs), heardFrom(recordsOf(name)))
  const truth = spans(spoken)
  const shared = new Map<string, number>()
  const judged: { speaker: string; person: string }[] = []
  for (const { speaker, words } of note.transcript.turns) {
    for (const { startMs, endMs } of words) {
      const at = (startMs + endMs) / 2
      const here = truth.filter((time) => time.startMs <= at && at <= time.endMs)
      if (here.length !== 1) continue
      judged.push({ speaker, person: here[0]!.what })
      const key = `${speaker} ${here[0]!.what}`
      shared.set(key, (shared.get(key) ?? 0) + 1)
    }
  }
  // Each speaker is the person it shares the most words with, and each person only one speaker.
  const person = new Map<string, string>()
  for (const [key] of [...shared].sort((a, b) => b[1] - a[1])) {
    const [speaker, who] = key.split(' ') as [string, string]
    if (!person.has(speaker) && ![...person.values()].includes(who)) person.set(speaker, who)
  }
  const right = judged.filter(({ speaker, person: who }) => person.get(speaker) === who).length
  const changes = truth.filter(({ what }, i) => i > 0 && truth[i - 1]!.what !== what).length
  return { right, of: judged.length, turns: note.transcript.turns.length, changes }
}

describe('real engine results', () => {
  it('gives at least as many words to the right person as measured before', () => {
    const measured = ['z2-1', 'z3-1', 'z4-1', 'z4-2', 'z6-1'].map(score)
    const right = measured.reduce((sum, set) => sum + set.right, 0)
    const of = measured.reduce((sum, set) => sum + set.of, 0)
    expect({ right, of }).toEqual({ right: 544, of: 571 })
    // With six people the diarizer takes two of them for one; up to four nobody is confused.
    expect(measured.slice(0, 4).every((set) => set.right === set.of)).toBe(true)
  })

  it.each(Object.keys(conversations))('%s is not shredded', (name) => {
    const { turns, changes } = score(name)
    expect(turns).toBeLessThanOrEqual(changes + 1)
  })
})

describe('a note of three hours', () => {
  it('takes the next piece without a pause on the screen', () => {
    const HOURS = 3 * 3600 * 1000
    const PIECE = 90_000
    const stretches: string[] = []
    const pieces: HeardRecord[] = []
    for (let from = 0, word = 0; from < HOURS; from += PIECE) {
      const words: string[] = []
      for (let at = from; at < from + PIECE; at += 360, word++) {
        words.push(`낱말${word}${word % 12 === 11 ? '.' : ''}@${at}-${at + 330}`)
      }
      for (let at = from; at < from + PIECE; at += 4500) {
        stretches.push(`${1 + ((at / 4500) % 7)}@${at}-${at + 4800}`)
      }
      pieces.push(piece(from, from + PIECE, words.join(' ')))
    }
    const records = [start('run'), voices(stretches.join(' ')), ...pieces]
    const last = records.pop()!
    const before = heardFrom(records)
    const note = withHeard(recording(HOURS), before)
    const words = before.pieces.reduce((sum, { words: list }) => sum + list.length, 0)
    expect(words).toBeGreaterThan(29_000)

    const after: Heard = heardFrom([...records, last])
    const steps = Array.from({ length: 5 }, () => {
      const began = performance.now()
      const next = withHeard(note, after)
      expect(next.transcript.state).toBe('done')
      return performance.now() - began
    }).sort((a, b) => a - b)
    // About 3 ms on a desktop; the bound only catches work that grows with the square of the length.
    expect(steps[2]).toBeLessThan(100)
  })
})
