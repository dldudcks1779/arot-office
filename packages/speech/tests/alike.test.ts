/** Which voices are compared, with which sound, and what comes of it. */
import { describe, expect, it } from 'vitest'
import { alikeGroupsOf, alikePlan, sureness } from '../src/alike'
import type { Comparison } from '../src/messages'

const HALF_MINUTE = 30_000
/** A voice that speaks at the same place of several half minutes. */
const during = (voice: number, windows: readonly number[], fromMs: number, lengthMs: number) =>
  windows.map((window) => ({
    voice,
    startMs: window * HALF_MINUTE + fromMs,
    endMs: window * HALF_MINUTE + fromMs + lengthMs,
  }))
const from = (first: number, count: number) => Array.from({ length: count }, (_, i) => first + i)

describe('the voices that are compared', () => {
  const first = during(1, from(0, 10), 0, 5000)
  const pairsOf = (...more: ReturnType<typeof during>[]) =>
    alikePlan([first, ...more].flat())?.pairs

  it('hardly ever speak in the same half minute', () => {
    expect(pairsOf(during(2, from(10, 10), 0, 4000))).toEqual([[1, 2]])
    // one of ten together, and two of ten
    expect(pairsOf(during(2, from(9, 10), 6000, 4000))).toEqual([[1, 2]])
    expect(pairsOf(during(2, from(8, 10), 6000, 4000))).toBeUndefined()
    // a word now and then does not count as being there
    const murmur = during(2, from(0, 5), 6000, 1400)
    expect(pairsOf(during(2, from(10, 10), 0, 4000), murmur)).toEqual([[1, 2]])
  })

  it('both speak often enough', () => {
    expect(pairsOf(during(2, from(10, 9), 0, 9000))).toBeUndefined()
    expect(alikePlan([])).toBeNull()
  })

  it('both have enough sound in which nobody else speaks', () => {
    const second = during(2, from(10, 10), 0, 4000)
    // the third speaks under the second nearly all the time
    expect(pairsOf(second, during(3, from(10, 10), 1500, 9000))).toEqual([[3, 1]])
    // only three stretches of two seconds are left
    expect(
      pairsOf(second.slice(0, 3).map((one) => ({ ...one, endMs: one.startMs + 2100 }))),
    ).toBeUndefined()
  })

  it('come with those first who speak most', () => {
    const pairs = pairsOf(during(2, from(10, 10), 0, 3000), during(3, from(20, 10), 0, 8000))
    expect(pairs).toEqual([
      [3, 1],
      [3, 2],
      [1, 2],
    ])
  })
})

describe('the clips', () => {
  it('are spread over the whole time, the longest stretches first, ten seconds each', () => {
    const { clips } = alikePlan([
      ...during(1, from(0, 12), 0, 5000),
      ...during(2, from(12, 11), 0, 3000),
      // the one stretch that fills a clip
      { voice: 2, startMs: 800_000, endMs: 820_000 },
    ])!
    const inWindows = clips[1]!.map((clip) => clip.map(({ startMs }) => startMs / HALF_MINUTE))
    expect(inWindows.map((clip) => clip.map(Math.floor))).toEqual([
      [0, 1, 2],
      [3, 4, 5],
      [6, 7, 8],
      [9, 10, 11],
    ])
    expect(clips[1]![0]).toEqual([
      { startMs: 100, endMs: 4900 },
      { startMs: 30_100, endMs: 34_900 },
      { startMs: 60_100, endMs: 60_500 },
    ])
    expect(clips[2]!.at(-1)).toEqual([{ startMs: 800_100, endMs: 810_100 }])
  })

  it('leave out where somebody else speaks', () => {
    const long = during(1, from(0, 10), 0, 9000)
    const { clips } = alikePlan([
      ...long,
      // begins under the end of what 1 says
      { voice: 3, startMs: 5000, endMs: 11_000 },
      ...during(2, from(10, 10), 0, 9000),
    ])!
    expect(clips[1]!.flat()).not.toContainEqual({ startMs: 100, endMs: 8900 })
    expect(clips[3]).toBeUndefined()
  })
})

describe('what the comparison says', () => {
  const compared = (pair: number, a: [number, number][], b: [number, number][]): Comparison => ({
    kind: 'compared',
    pair,
    a,
    b,
  })
  const same = (pair: number, ms = 1000) => compared(pair, [[0, ms], [1, 1000 - ms]], [[0, 1000]]) // prettier-ignore
  const differ = (pair: number) => compared(pair, [[0, 1000]], [[1, 1000]])

  it('is one person when nearly all of both goes to the same voice', () => {
    expect(sureness(same(0))).toBe(1)
    // the least of one person, read back from Opus, and two people who came near it
    expect(sureness(same(0, 967))).toBe(0.967)
    expect(sureness(same(0, 949))).toBe(0)
    expect(sureness(same(0, 950))).toBe(0.95)
    expect(sureness(differ(0))).toBe(0)
    // nothing was recognised of one of them
    expect(sureness(compared(0, [], [[0, 1000]]))).toBe(0)
  })

  const pairs: [number, number][] = [
    [1, 2],
    [1, 3],
    [2, 3],
    [4, 5],
  ]
  const stretches = [1, 2, 3, 4, 5].map((voice) => ({
    voice,
    startMs: voice * 10_000,
    endMs: voice * 10_000 + (voice === 3 ? 9000 : 1000 + voice),
  }))
  const groups = (...list: Comparison[]) => alikeGroupsOf({ pairs }, list, stretches)

  it('puts everybody together who is the same, whoever spoke most first', () => {
    expect(groups(same(0), same(1), same(2), differ(3))).toEqual([[3, 2, 1]])
    expect(groups(same(0), same(3))).toEqual([
      [5, 4],
      [2, 1],
    ])
    expect(groups(differ(0), differ(3))).toEqual([])
  })

  it('keeps the surest pair when not every two of them are the same', () => {
    expect(groups(same(0, 985), same(1, 995), differ(2))).toEqual([[3, 1]])
    // 2 and 3 were not compared before the time was up
    expect(groups(same(0, 999), same(1, 990))).toEqual([[2, 1]])
  })
})
