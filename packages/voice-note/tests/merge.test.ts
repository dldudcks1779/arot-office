import { describe, expect, it } from 'vitest'

import { withHeard, type Gap } from '../src/index'
import {
  allWords,
  conversations,
  growing,
  heardFrom,
  lines,
  MODELS,
  piece,
  recording,
  recordsOf,
  start,
  voices,
} from './heard-helpers'

const gap = (atMs: number): Gap => ({ atMs, lengthMs: 60_000, reason: 'call' })

/** The note made of one piece of sound. */
const join = (stretches: string, words: string, gaps: readonly Gap[] = [], durationMs = 200_000) =>
  withHeard(
    recording(durationMs, gaps),
    heardFrom([start('run'), voices(stretches), piece(0, durationMs, words)]),
  )

/** One word a second, from a second on. */
const talk = (count: number, fromMs = 0, text = '말') =>
  Array.from(
    { length: count },
    (_, i) => `${text}${i}@${fromMs + i * 1000}-${fromMs + i * 1000 + 900}`,
  ).join(' ')

describe('who said a word', () => {
  it('is the voice that shares the most time with it', () => {
    const note = join('1@0-1400 2@1300-3000', '하나@0-900 둘@1200-1800 셋@1900-2500')
    expect(lines(note)).toEqual(['A: 하나', 'B: 둘 셋'])
  })

  it('is the one who was speaking when two share the same time', () => {
    expect(lines(join('1@0-2000 2@1000-4000', '하나@0-900 둘@1000-1900 셋@2100-2500'))).toEqual([
      'A: 하나 둘',
      'B: 셋',
    ])
  })

  it('is the nearest voice when nobody was heard there', () => {
    const note = join('1@0-1000 2@5000-6000', '하나@0-900 둘@1400-1800 셋@4600-4900 넷@5000-5900')
    expect(lines(note)).toEqual(['A: 하나 둘', 'B: 셋 넷'])
    expect(lines(join('2@5000-6000', '앞@1000-1500 뒤@9000-9500'))).toEqual(['A: 앞', 'A: 뒤'])
  })

  it('is one voice for words nobody was heard under that were said in one breath', () => {
    // Word by word the last one would go to the voice after it.
    const note = join('1@0-1000 2@5000-6000', '하나@0-900 한@2400-2600 삼십@2600-3000 분@3000-3500')
    expect(lines(note)).toEqual(['A: 하나 한 삼십 분'])
  })

  it('is a single speaker when no voice was told apart', () => {
    const note = join('', '하나@0-900 둘@1000-1900')
    expect(lines(note)).toEqual(['A: 하나 둘'])
    expect(note.transcript.lanes).toEqual([])
  })
})

describe('a quick change of voice', () => {
  const inside = '1@0-2000 2@2000-2400 1@2400-5000'

  it('does not cut a sentence in three', () => {
    const note = join(inside, '바꾸었기@0-900 때문에@1000-1900 그@2000-2400 분들과도@2500-3500')
    expect(lines(note)).toEqual(['A: 바꾸었기 때문에 그 분들과도'])
    expect(note.transcript.speakers).toHaveLength(1)
    expect(note.transcript.lanes.every((lane) => lane.speaker === 'run-s1')).toBe(true)
  })

  it.each([
    ['after a full stop', '하시죠?@1000-1900 네@2000-2400 그럼@2500-3500'],
    ['with a full stop', '하시죠@1000-1900 네.@2000-2400 그럼@2500-3500'],
  ])('stays an answer %s', (_, words) => {
    expect(join(inside, words).transcript.turns).toHaveLength(3)
  })

  it('stays when it is long, or when there is a pause beside it', () => {
    const longer = '1@0-2000 2@2000-2900 1@2900-5000'
    expect(join(longer, '가@1000-1900 나@2000-2700 다@3000-3500').transcript.turns).toHaveLength(3)
    const pause = '1@0-900 2@2000-2400 1@2400-5000'
    expect(join(pause, '가@0-900 나@2000-2400 다@2500-3500').transcript.turns).toHaveLength(3)
  })
})

describe('where a turn ends', () => {
  it('ends at a long pause', () => {
    expect(lines(join('1@0-9000', '가@0-900 나@2800-3000 다@5000-5500'))).toEqual([
      'A: 가 나',
      'A: 다',
    ])
  })

  it('ends with a sentence once it is long enough, and not before', () => {
    const words = `${talk(10)} 끝.@10000-10900 ${talk(20, 11_000)} 끝.@31000-31900 ${talk(3, 32_000)}`
    const { turns } = join('1@0-60000', words).transcript
    expect(turns.map((turn) => turn.text.slice(-5))).toEqual(['19 끝.', '말1 말2'])
  })

  it('ends at a small pause when no sentence ever ends', () => {
    const words = `${talk(62).replace(/-(\d+)900/g, '-$1990')} 쉼@62400-62900`
    const { turns } = join('1@0-90000', words).transcript
    expect(turns.map((turn) => turn.words.length)).toEqual([62, 1])
  })

  it('never reaches across a break in the recording', () => {
    const words = '가@0-900 나@950-1300 다@1350-1900'
    const note = join('1@0-9000', words, [gap(1000)])
    expect(note.transcript.turns.map(({ text, startMs, endMs }) => [text, startMs, endMs])).toEqual(
      [
        ['가', 0, 900],
        ['나 다', 1000, 1900],
      ],
    )
    expect(lines(join('1@0-9000', '가@0-900 나@900-1300', [gap(900)]))).toEqual(['A: 가', 'A: 나'])
    // The longer side of the word lies before the break.
    expect(join('1@0-9000', '가@0-1200 나@1200-1900', [gap(1000)]).transcript.turns).toMatchObject([
      { text: '가', endMs: 1000 },
      { text: '나', startMs: 1200 },
    ])
  })

  it('does not hold a sentence together across a break either', () => {
    const words = '가@0-900 나@1000-1400 다@1500-2000'
    expect(
      join('1@0-1000 2@1000-1400 1@1400-3000', words, [gap(1450)]).transcript.turns,
    ).toHaveLength(3)
  })
})

describe('speaking at the same time', () => {
  it('is marked on the turns it happens in', () => {
    const { turns } = join(
      '1@0-4000 2@3000-9000',
      '가@0-900 나.@1000-1900 다@3000-3900 라@4100-4900 마@8000-8900',
    ).transcript
    expect(turns.map(({ text, overlap }) => [text, overlap])).toEqual([
      ['가 나. 다', true],
      ['라', false],
      ['마', false],
    ])
  })

  it('is not marked where one stretch only brushes the next', () => {
    expect(join('1@0-1100 2@1000-3000', '가@0-1100 나@1150-1900').transcript.turns).toMatchObject([
      { overlap: false },
      { overlap: false },
    ])
  })
})

describe('the note', () => {
  it('gets speakers, lanes, models and how far it has come', () => {
    const records = [
      start('run'),
      voices('3@100-900 1@1000-5000 2@200-300'),
      piece(0, 2000, '가@100-800 나@1000-1900'),
    ]
    const [begun, , half] = growing(recording(5000), records)
    expect(begun!.transcript).toMatchObject({ state: 'none' })
    expect(half!.transcript).toMatchObject({ state: 'partial', nextMs: 2000 })
    expect(half!.transcript.speakers).toEqual([
      { id: 'run-s3', name: null },
      { id: 'run-s1', name: null },
    ])
    // Voice 2 never said a word, so there is nobody to show.
    expect(half!.transcript.lanes).toEqual([
      { speaker: 'run-s3', startMs: 100, endMs: 900 },
      { speaker: 'run-s1', startMs: 1000, endMs: 5000 },
    ])
    expect(half!.manifest.models).toEqual(MODELS)
    const done = withHeard(half!, heardFrom([...records, piece(2000, 5000, '')]))
    expect(done.transcript).toMatchObject({ state: 'done', nextMs: 5000 })
    expect(done.transcript.turns).toBe(half!.transcript.turns)
  })

  it('waits for the voices', () => {
    const note = recording(5000)
    expect(withHeard(note, heardFrom([start('run'), piece(0, 5000, '가@0-900')]))).toBe(note)
  })

  it('is done without text when nobody spoke', () => {
    const note = join('', '')
    expect(note.transcript).toMatchObject({ state: 'done', speakers: [], turns: [], lanes: [] })
  })

  it('stays stopped until it is done', () => {
    const records = [start('run'), voices('1@0-5000'), piece(0, 2000, ''), piece(2000, 5000, '')]
    const note = recording(5000)
    const stopped = { ...note, transcript: { ...note.transcript, state: 'stopped' as const } }
    expect(withHeard(stopped, heardFrom(records.slice(0, 3))).transcript.state).toBe('stopped')
    expect(withHeard(stopped, heardFrom(records)).transcript.state).toBe('done')
  })
})

describe('piece by piece', () => {
  /** Pieces of about `length` ms, cut between words as the engine cuts at quiet places. */
  function cut(name: string, length: number) {
    const { durationMs, pieces } = conversations[name]!
    const [first, stretches] = recordsOf(name)
    const out = [first!, stretches!]
    let from = 0
    let words: string[] = []
    for (const token of pieces.flatMap((part) => part.words.split(' '))) {
      const startMs = Number(/@(\d+)-/.exec(token)![1])
      if (startMs - from >= length) {
        out.push(piece(from, startMs, words.join(' ')))
        from = startMs
        words = []
      }
      words.push(token)
    }
    return [...out, piece(from, durationMs, words.join(' '))]
  }

  const cases = Object.keys(conversations).flatMap((name) =>
    [700, 5000, 20_000].map((length) => [name, length] as const),
  )

  it.each(cases)('%s in pieces of %i ms ends like all at once', (name, length) => {
    const records = cut(name, length)
    const { durationMs } = conversations[name]!
    const gaps = [gap(8050), gap(31_000)]
    const note = recording(durationMs, gaps)
    const steps = growing(note, records)
    expect(steps[steps.length - 1]).toEqual(withHeard(note, heardFrom(records)))
    expect(allWords(steps[steps.length - 1]!)).toEqual(
      heardFrom(records).pieces.flatMap((part) => part.words.map((word) => word.text)),
    )

    // What is on the screen stays there: only the last turn grows, and only at its end.
    for (let i = 1; i < steps.length; i++) {
      const before = steps[i - 1]!.transcript.turns
      const after = steps[i]!.transcript.turns
      before.slice(0, -1).forEach((turn, k) => expect(after[k]).toBe(turn))
      const last = before[before.length - 1]
      if (last === undefined) continue
      expect(after[before.length - 1]).toMatchObject({
        id: last.id,
        speaker: last.speaker,
        startMs: last.startMs,
      })
      expect(after[before.length - 1]!.text.startsWith(last.text)).toBe(true)
    }
  })

  it('does not bring the same pieces in twice', () => {
    const heard = heardFrom(recordsOf('z4-1-pieces'))
    const note = withHeard(recording(heard.nextMs), heard)
    expect(withHeard(note, heard)).toBe(note)
  })
})
