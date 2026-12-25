import { describe, expect, it } from 'vitest'
import { hearNote, hearPiece, quietEnd, runsInCircles } from '../host/pieces.mjs'

const RATE = 16000
type Task = Parameters<typeof hearNote>[0]
type Engine = Extract<Task['transcribe'], (...of: never[]) => unknown>
type Result = Awaited<ReturnType<Engine>>

/** Loud sound, silent from `from` to `to` (seconds). */
const sound = (seconds: number, quiet: [number, number][] = []) =>
  Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) =>
    quiet.some(([from, to]) => i >= from * RATE && i < to * RATE) ? 0 : Math.sin(i / 5) / 2,
  )
const all = async (pcm: Float32Array) => [{ from: 0, to: pcm.length }]
const result = (text: string, ms: number): Result => ({
  text,
  segments: [{ t0Ms: 0, t1Ms: ms, text }],
  words: text
    .split(' ')
    .filter(Boolean)
    .map((word, i) => ({ text: word, t0Ms: i * 100, t1Ms: i * 100 + 50, segIndex: 0 })),
})

async function run(pcm: Float32Array, rest: Partial<Task> = {}) {
  const lengths: number[] = []
  const pieces = []
  const steps = hearNote({
    read: async (from, to) => pcm.slice((from * RATE) / 1000, (to * RATE) / 1000),
    transcribe: async (part) => {
      lengths.push(part.length / RATE)
      return result(`part ${lengths.length}`, part.length / 16)
    },
    findSpeech: all,
    skipSilence: false,
    fromMs: 0,
    durationMs: Math.floor(pcm.length / 16),
    gaps: [],
    ...rest,
  })
  for await (const piece of steps) pieces.push(piece)
  return { pieces, lengths }
}

describe('where a piece ends', () => {
  it('is where it is quiet, not in a word', () => {
    const at = quietEnd(sound(30, [[21, 21.5]])) / RATE
    expect(at).toBeGreaterThan(21)
    expect(at).toBeLessThan(21.5)
  })

  it('leaves no hole, and the last one ends with the note', async () => {
    const { pieces } = await run(
      sound(250, [
        [85, 85.4],
        [160, 160.4],
      ]),
    )
    expect(pieces.map(({ startMs }) => startMs)).toEqual([
      0,
      ...pieces.slice(0, -1).map((p) => p.endMs),
    ])
    expect(pieces.at(-1)!.endMs).toBe(250_000)
    expect(pieces[0]!.endMs).toBeGreaterThan(85_000)
    expect(pieces[0]!.endMs).toBeLessThan(85_400)
    expect(Math.max(...pieces.map(({ startMs, endMs }) => endMs - startMs))).toBeLessThanOrEqual(
      90_000,
    )
  })

  it('is the same for whoever begins at the end of an earlier one', async () => {
    const pcm = sound(250, [
      [85.0123, 85.4],
      [160, 160.4],
    ])
    const whole = await run(pcm)
    for (const { endMs } of whole.pieces.slice(0, -1)) {
      const rest = await run(pcm, { fromMs: endMs })
      const ends = whole.pieces.filter(({ startMs }) => startMs >= endMs)
      expect(rest.pieces.map(({ startMs, endMs: to }) => [startMs, to])).toEqual(
        ends.map(({ startMs, endMs: to }) => [startMs, to]),
      )
    }
  })

  it('is never behind a place where the recording was interrupted', async () => {
    const { pieces } = await run(sound(100), { gaps: [0, 30_000, 30_040, 70_000, 100_000] })
    expect(pieces.map(({ endMs }) => endMs)).toEqual([30_000, 30_040, 70_000, 100_000])
    expect(pieces[1]!.text).toBe('')
  })
})

describe('a sound that still grows', () => {
  const gaps = [130_000, 250_500, 400_000]
  const whole = sound(420, [
    [85, 85.4],
    [200.2, 200.5],
    [311, 311.4],
    [380, 380.4],
  ])
  /** What is heard while there is only this much of it; the breaks behind that are not known yet. */
  const upTo = async (durationMs: number, fromMs: number, grows: boolean) => {
    const pcm = whole.subarray(0, (durationMs * RATE) / 1000)
    const known = gaps.filter((gap) => gap <= durationMs)
    const transcribe = async (part: Float32Array) => result(`${part.length}`, part.length / 16)
    return (await run(pcm, { fromMs, gaps: known, grows, transcribe })).pieces
  }

  it('gives the pieces it would have given had it been whole, however it grew', async () => {
    const alone = await upTo(420_000, 0, false)
    expect(alone.length).toBeGreaterThan(5)
    for (const step of [1_000, 7_300, 61_000, 170_000]) {
      const pieces: typeof alone = []
      const end = () => pieces.at(-1)?.endMs ?? 0
      for (let length = step; length < 420_000; length += step) {
        pieces.push(...(await upTo(length, end(), true)))
        expect(end()).toBeLessThan(length)
      }
      expect(pieces).toEqual(alone.slice(0, pieces.length))
      expect([...pieces, ...(await upTo(420_000, end(), false))]).toEqual(alone)
    }
  })

  it('gives none that ends where the sound ends for now', async () => {
    expect(await upTo(90_000, 0, true)).toEqual([])
    expect(await upTo(90_001, 0, true)).toHaveLength(1)
    // At a break the piece is over, but only once there is something behind it.
    expect((await upTo(130_000, 85_200, true)).map(({ endMs }) => endMs)).toEqual([])
    expect((await upTo(130_001, 85_200, true)).map(({ endMs }) => endMs)).toEqual([130_000])
  })
})

describe('silence', () => {
  const speech = async () => [
    { from: 10 * RATE, to: 12 * RATE },
    { from: 40 * RATE, to: 45 * RATE },
  ]

  it('gives no text, whatever the language', async () => {
    for (const skipSilence of [true, false]) {
      const { pieces, lengths } = await run(sound(30), { findSpeech: async () => [], skipSilence })
      expect(pieces).toEqual([{ kind: 'piece', startMs: 0, endMs: 30_000, text: '', words: [] }])
      expect(lengths).toEqual([])
    }
  })

  it('is taken out when the language is held, and the words keep their places', async () => {
    const heard: number[] = []
    const { pieces } = await run(sound(60), {
      findSpeech: speech,
      skipSilence: true,
      transcribe: async (pcm) => {
        heard.push(pcm.length / RATE)
        return {
          text: 'a b c',
          segments: [{ t0Ms: 0, t1Ms: 7000, text: 'a b c' }],
          words: [
            { text: 'a', t0Ms: 500, t1Ms: 900, segIndex: 0 },
            { text: 'b', t0Ms: 1800, t1Ms: 2300, segIndex: 0 },
            { text: 'c', t0Ms: 6900, t1Ms: 7200, segIndex: 0 },
          ],
        }
      },
    })
    expect(heard).toEqual([7])
    expect(pieces[0]!.words).toEqual([
      { text: 'a', startMs: 10_500, endMs: 10_900 },
      { text: 'b', startMs: 11_800, endMs: 12_000 },
      { text: 'c', startMs: 44_900, endMs: 45_000 },
    ])
    expect(pieces[0]!.endMs).toBe(60_000)
  })

  it('stays in when the engine finds out the language', async () => {
    expect((await run(sound(60), { findSpeech: speech })).lengths).toEqual([60])
  })
})

/** The engine's error when it has no room left. */
class Truncated extends Error {
  constructor(readonly partialResult: Result) {
    super('output truncated')
  }
}

describe('an engine that runs in circles', () => {
  const circles = Array(300).fill('뿡,').join(' ')

  it('is recognised by what it says', () => {
    expect(runsInCircles(`그래서 ${circles}`)).toBe(true)
    expect(runsInCircles(Array(20).fill('샘플을 또 샘플을 ').join(''))).toBe(true)
    expect(runsInCircles('这个'.repeat(15))).toBe(true)
    expect(runsInCircles('네, 네, 네, 네. 맞아요, 맞아요. 하하하하하')).toBe(false)
  })

  it('keeps the good stretches and hears the bad one again in smaller pieces', async () => {
    const asked: number[] = []
    const said = await hearPiece(sound(80), async (pcm) => {
      asked.push(pcm.length / RATE)
      if (asked.length > 1) return result(`again ${asked.length}`, pcm.length / 16)
      throw new Truncated({
        text: '',
        segments: [
          { t0Ms: 0, t1Ms: 30_000, text: 'first' },
          { t0Ms: 30_000, t1Ms: 60_000, text: `그래서 ${circles}` },
          { t0Ms: 60_000, t1Ms: 80_000, text: 'last' },
        ],
        words: [
          { text: 'first', t0Ms: 100, t1Ms: 900, segIndex: 0 },
          { text: '그래서', t0Ms: 30_100, t1Ms: 30_900, segIndex: 1 },
          { text: 'last', t0Ms: 60_100, t1Ms: 60_900, segIndex: 2 },
        ],
      })
    })
    expect(asked[0]).toBe(80)
    expect(asked.slice(1).reduce((a, b) => a + b)).toBeCloseTo(30)
    expect(Math.max(...asked.slice(1))).toBeLessThanOrEqual(12)
    expect(said.text).toBe('first again 2 again 3 again 4 again 5 last')
    expect(said.words.map(({ text }) => text).join(' ')).toBe(said.text)
    expect(said.words.map(({ from }) => from)).toEqual(
      said.words.map(({ from }) => from).sort((a, b) => a - b),
    )
    expect(said.words[1]!.from).toBe(30 * RATE)
  })

  it('does not lose a piece when nothing helps', async () => {
    const said = await hearPiece(sound(40), async (pcm) => {
      const text = `네 ${circles} \ufffd`
      throw new Truncated({ text, segments: [{ t0Ms: 0, t1Ms: pcm.length / 16, text }], words: [] })
    })
    expect(said.text).toMatch(/^네 뿡, 뿡, 뿡,( 네 뿡, 뿡, 뿡,)+$/)
    const nothing = await hearPiece(sound(40), async () => {
      throw new Truncated({ text: '', segments: [], words: [] })
    })
    expect(nothing).toEqual({ text: '', words: [] })
  })

  it('is heard again also when it stopped by itself', async () => {
    let runs = 0
    const said = await hearPiece(sound(10), async (pcm) =>
      result(runs++ === 0 ? circles : 'fine', pcm.length / 16),
    )
    expect(said.text).toBe('fine fine fine')
  })

  it('gives no word that is none', async () => {
    const odd = result('yes', 5000)
    const words = [...odd.words, { text: ' ', t0Ms: 1, t1Ms: 2, segIndex: 0 }]
    const said = await hearPiece(sound(5), async () => ({ ...odd, words }))
    expect(said.words.map(({ text }) => text)).toEqual(['yes'])
  })
})

describe('an engine that fails', () => {
  it('on a moment of a piece loses that moment, not the note', async () => {
    const said = await hearPiece(sound(30, [[10, 12]]), async (pcm) => {
      // it cannot take the silence
      if (pcm.some((x, i) => i % 100 === 0 && x === 0 && pcm[i + 50] === 0)) throw new Error('bad')
      return result('fine', pcm.length / 16)
    })
    expect(said.text).toMatch(/^fine( fine)+$/)
  })

  it('on all of a piece is an error', async () => {
    const broken = hearPiece(sound(30), () => Promise.reject(new Error('no memory')))
    await expect(broken).rejects.toThrow('no memory')
  })
})

describe('two engines', () => {
  const minutes = sound(400, [
    [85, 85.4],
    [160, 160.4],
    [240, 240.4],
    [320, 320.4],
  ])
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

  it('give the pieces in order, and none is asked for two at once', async () => {
    let busy = 0
    let most = 0
    const engine = (ms: number): Engine => {
      let running = false
      return async (part) => {
        expect(running).toBe(false)
        running = true
        most = Math.max(most, ++busy)
        await wait(ms)
        busy--
        running = false
        return result(`long ${part.length}`, part.length / 16)
      }
    }
    const alone = await run(minutes, { transcribe: engine(0) })
    most = 0
    const both = await run(minutes, { transcribe: [engine(30), engine(1)] })
    expect(both.pieces).toEqual(alone.pieces)
    expect(alone.pieces.length).toBeGreaterThan(3)
    expect(most).toBe(2)
  })

  it('keep what was before the piece that failed', async () => {
    const good: Engine = async (part) => {
      await wait(20)
      return result('good', part.length / 16)
    }
    const bad: Engine = () => Promise.reject(new Error('no'))
    const given: string[] = []
    const steps = hearNote({
      read: async (from, to) => minutes.slice(from * 16, to * 16),
      transcribe: [good, bad],
      findSpeech: all,
      skipSilence: false,
      fromMs: 0,
      durationMs: 400_000,
      gaps: [],
    })
    await expect(
      (async () => {
        for await (const piece of steps) given.push(piece.text)
      })(),
    ).rejects.toThrow('no')
    expect(given).toEqual(['good'])
  })
})
