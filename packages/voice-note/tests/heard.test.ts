import { describe, expect, it } from 'vitest'

import { addRecord, heardLine, parseHeard, type HeardRecord } from '../src/index'
import { heardFrom, MODELS, piece, recordsOf, start, voices } from './heard-helpers'

const RECORDS: HeardRecord[] = [
  start('run'),
  voices('1@0-900 2@1000-2900'),
  piece(0, 1000, '안녕하세요.@0-900'),
  piece(1000, 2000, '네@1000-1400 반갑습니다.@1400-1900'),
  piece(2000, 3000, '시작할까요?@2100-2900'),
]
const file = RECORDS.map(heardLine).join('')

describe('what the engine heard', () => {
  it('reads back from the file exactly as it was added', () => {
    expect(parseHeard(file)).toEqual({ heard: heardFrom(RECORDS), damaged: false })
    const real = recordsOf('z4-1-pieces')
    expect(parseHeard(real.map(heardLine).join('')).heard).toEqual(heardFrom(real))
  })

  it('knows where to go on', () => {
    expect(heardFrom(RECORDS).nextMs).toBe(3000)
    expect(heardFrom([start('run', 4000)])).toMatchObject({ fromMs: 4000, nextMs: 4000 })
  })

  it('keeps everything before a line that was cut off, wherever it was cut', () => {
    const whole = RECORDS.slice(0, 4).map(heardLine).join('')
    const last = heardLine(RECORDS[4]!)
    for (let cut = 1; cut < last.length - 2; cut++) {
      const { heard, damaged } = parseHeard(whole + last.slice(0, cut))
      expect(heard).toEqual(heardFrom(RECORDS.slice(0, 4)))
      expect(damaged).toBe(cut > 1)
    }
  })

  it('loses nothing that is added after a torn line', () => {
    const torn = file.slice(0, -20)
    const { heard } = parseHeard(torn)
    expect(heard!.nextMs).toBe(2000)
    expect(parseHeard(torn + heardLine(RECORDS[4]!)).heard).toEqual(heardFrom(RECORDS))
  })

  it('hears again what stands behind a damaged line, instead of leaving a hole', () => {
    const broken = [RECORDS[0]!, RECORDS[1]!].map(heardLine).join('') + '\n{"kind":"pie\n'
    const { heard, damaged } = parseHeard(broken + heardLine(RECORDS[3]!))
    expect(damaged).toBe(true)
    expect(heard).toMatchObject({ nextMs: 0, pieces: [] })
  })

  it('takes a piece only once and only at its place', () => {
    const heard = heardFrom(RECORDS)
    for (const record of [
      RECORDS[2]!,
      RECORDS[4]!,
      piece(3500, 4000, ''),
      start('b'),
      voices(''),
    ]) {
      expect(addRecord(heard, record)).toBe(heard)
    }
    expect(addRecord(heard, piece(3001, 4000, ''))).toMatchObject({ nextMs: 4000 })
  })

  it('gives nothing for a file without a beginning or from a newer version', () => {
    expect(parseHeard('')).toEqual({ heard: null, damaged: false })
    expect(parseHeard(heardLine(RECORDS[2]!))).toEqual({ heard: null, damaged: true })
    expect(parseHeard('{"kind":"start","version":2,"run":"a","fromMs":0,"models":{}}').heard).toBe(
      null,
    )
  })

  it('keeps times whole, inside the piece and in order', () => {
    const record = {
      kind: 'piece',
      startMs: 1000,
      endMs: 2000,
      text: 'a b c d',
      words: [
        { text: ' a ', startMs: 900.4, endMs: 1200.6 },
        { text: 'b', startMs: 1100, endMs: 1050 },
        { text: 'c', startMs: 1050, endMs: 2300 },
        { text: 'd', startMs: null, endMs: 'x' },
        { text: ' ', startMs: 1500, endMs: 1600 },
        7,
      ],
    }
    const { pieces } = addRecord(heardFrom([start('run', 1000)]), record)!
    expect(pieces[0]!.words.map(({ text, startMs, endMs }) => [text, startMs, endMs])).toEqual([
      ['a', 1000, 1201],
      ['b', 1100, 1100],
      ['c', 1100, 2000],
      ['d', 1100, 1100],
    ])
  })

  it('leaves out stretches that cannot be', () => {
    const stretches = [
      { voice: 1, startMs: 500, endMs: 900 },
      { voice: 2, startMs: 100, endMs: 100 },
      { voice: 'x', startMs: 100, endMs: 200 },
      null,
      { voice: 0, startMs: 10.2, endMs: 200 },
    ]
    expect(addRecord(heardFrom([start('run')]), { kind: 'voices', stretches })!.stretches).toEqual([
      { voice: 0, startMs: 10, endMs: 200 },
      { voice: 1, startMs: 500, endMs: 900 },
    ])
  })

  it('fills in the models it was not told about', () => {
    const { heard } = parseHeard('{"kind":"start","version":1,"run":"a","fromMs":0,"models":{}}')
    expect(heard!.models).toEqual({ transcribe: null, diarize: null })
    expect(heardFrom([start('run')]).models).toEqual(MODELS)
  })
})

describe('the words of a piece', () => {
  const wordsOf = (text: string, words: string) =>
    heardFrom([start('run'), { ...piece(0, 10_000, words), text }]).pieces[0]!.words

  it('gives time to words the engine could write but not place', () => {
    const words = wordsOf(
      '오늘 회의는 세 시에 합니다.',
      '오늘@0-400 회의는@400-1000 합니다.@3000-3600',
    )
    expect(words.map(({ text, startMs, endMs }) => [text, startMs, endMs])).toEqual([
      ['오늘', 0, 400],
      ['회의는', 400, 1000],
      ['세', 1000, 1667],
      ['시에', 1667, 3000],
      ['합니다.', 3000, 3600],
    ])
    expect(wordsOf('말은 있다', '').map((word) => word.text)).toEqual(['말은', '있다'])
  })

  it('puts the tokens of unspaced scripts together as the text writes them', () => {
    const words = wordsOf(
      '今日はOpenを使う。次も',
      '今日@0-400 は@400-500 Op@500-700 en@700-900 を@900-1000 使う@1000-1400 。@1400-1400 次@1500-1700 も@1700-1900',
    )
    expect(words.map(({ text, glued }) => (glued ? '' : ' ') + text)).toEqual([
      ' 今日',
      'は',
      'Open',
      'を',
      '使う。',
      '次',
      'も',
    ])
    expect(words[2]).toMatchObject({ startMs: 500, endMs: 900 })
  })
})
