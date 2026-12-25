import { describe, expect, it } from 'vitest'

import { carryWords, type Turn, type Word } from '../src/index'
import { turn } from './helpers'

/** Each word of `text` takes 800 ms and starts on a whole second. */
const said = (text: string): Turn => turn('t', 'a', 10_000, text)

const show = (words: readonly Word[]) => words.map((w) => `${w.text} ${w.startMs}-${w.endMs}`)

describe('carrying word times over to changed text', () => {
  it('keeps every word object when the text is the same or only its spaces change', () => {
    const before = said('오늘 회의를 시작합니다')
    for (const text of [before.text, '오늘  회의를\n시작합니다 ']) {
      const after = carryWords(before, text)
      expect(after).toHaveLength(3)
      after.forEach((word, i) => expect(word).toBe(before.words[i]))
    }
  })

  it('gives a corrected word the time of the one it replaces', () => {
    expect(show(carryWords(said('오늘 해의를 시작합니다.'), '오늘 회의를 시작합니다.'))).toEqual([
      '오늘 10000-10800',
      '회의를 11000-11800',
      '시작합니다. 12000-12800',
    ])
  })

  it('puts new words between the words around them', () => {
    expect(show(carryWords(said('오늘 시작합니다'), '오늘 우리 회의 시작합니다'))).toEqual([
      '오늘 10000-10800',
      '우리 10800-10900',
      '회의 10900-11000',
      '시작합니다 11000-11800',
    ])
  })

  it('keeps new words at the start and the end inside the turn', () => {
    const before = { ...said('회의'), startMs: 9000, endMs: 12_800 }
    expect(show(carryWords(before, '자 회의 끝 이요'))).toEqual([
      '자 9000-10000',
      '회의 10000-10800',
      '끝 10800-11467',
      '이요 11467-12800',
    ])
  })

  it('drops the times of deleted words and leaves the rest', () => {
    const before = said('음 오늘 어 회의를 시작합니다')
    expect(show(carryWords(before, '오늘 회의를 시작합니다'))).toEqual([
      '오늘 11000-11800',
      '회의를 13000-13800',
      '시작합니다 14000-14800',
    ])
    expect(carryWords(before, '  ')).toEqual([])
  })

  it('shares the time of a word that is split, and spans words that are joined', () => {
    expect(show(carryWords(said('이건 안된다 정말'), '이건 안 된다 정말'))).toEqual([
      '이건 10000-10800',
      '안 11000-11267',
      '된다 11267-11800',
      '정말 12000-12800',
    ])
    expect(show(carryWords(said('이건 안 된다 정말'), '이건 안된다 정말'))).toEqual([
      '이건 10000-10800',
      '안된다 11000-12800',
      '정말 13000-13800',
    ])
  })

  it('keeps the words between two changes made at once', () => {
    const before = said('하나 둘 셋 넷 다섯 여섯')
    const after = carryWords(before, '한나 둘 셋 넷 다섯 일곱')
    expect(show(after)).toEqual([
      '한나 10000-10800',
      ...show(before.words.slice(1, 5)),
      '일곱 15000-15800',
    ])
  })

  it('tells repeated words apart by their place', () => {
    const before = said('네 네 네 맞아요')
    expect(show(carryWords(before, '네 네 네 네 맞아요')).slice(0, 3)).toEqual(
      show(before.words.slice(0, 3)),
    )
    expect(show(carryWords(before, '네 네 네'))).toEqual(show(before.words.slice(0, 3)))
  })

  it('keeps word times in text that is written without spaces', () => {
    const parts = ['今日は', '会議', 'を', '始め', 'ます']
    const words = parts.map((text, i) => ({ text, startMs: i * 1000, endMs: i * 1000 + 900 }))
    const before: Turn = { ...said(''), startMs: 0, endMs: 4900, text: parts.join(''), words }
    expect(carryWords(before, before.text)).toEqual(words)
    expect(show(carryWords(before, '今日は議会を始めます'))).toEqual([
      '今日は 0-900',
      '議会 1000-1900',
      'を 2000-2900',
      '始め 3000-3900',
      'ます 4000-4900',
    ])
    expect(show(carryWords(before, '今日は会議を全部始めます'))[3]).toBe('全部 2900-3000')
  })

  it('keeps several engine words inside one spaced word', () => {
    const words = [
      { text: '10', startMs: 0, endMs: 500 },
      { text: '%', startMs: 500, endMs: 700 },
      { text: '올랐다', startMs: 800, endMs: 1400 },
    ]
    const before: Turn = { ...said(''), startMs: 0, endMs: 1400, text: '10% 올랐다', words }
    expect(show(carryWords(before, '10% 내렸다'))).toEqual([
      '10 0-500',
      '% 500-700',
      '내렸다 800-1400',
    ])
    expect(show(carryWords(before, '20% 올랐다'))).toEqual(['20% 0-700', '올랐다 800-1400'])
  })

  it('spreads words over the turn when the engine gave none', () => {
    const before: Turn = { ...said(''), startMs: 1000, endMs: 5000, text: '가나 다라' }
    expect(show(carryWords(before, '가나 다라 마바'))).toEqual([
      '가나 1000-2333',
      '다라 2333-3667',
      '마바 3667-5000',
    ])
  })

  it('always gives whole, ordered times inside the turn', () => {
    const vocabulary = ['가', '나다', '회의', '네', 'ok', '今日', '、', '합니다.']
    let x = 1
    const pick = (n: number) => (x = (Math.imul(x, 48271) >>> 0) % 2147483647) % n
    let current = said('가 나다 회의 네 네 ok')
    for (let round = 0; round < 500; round++) {
      const tokens = current.text.split(' ')
      const at = pick(tokens.length + 1)
      tokens.splice(at, pick(3), ...Array.from({ length: pick(3) }, () => vocabulary[pick(8)]!))
      const text = tokens.join(pick(5) === 0 ? '' : ' ')
      const words = carryWords(current, text)
      expect(words.map((w) => w.text).join('')).toBe(text.replace(/\s/g, ''))
      let last = current.startMs
      for (const word of words) {
        expect(Number.isInteger(word.startMs) && Number.isInteger(word.endMs)).toBe(true)
        expect(word.startMs).toBeGreaterThanOrEqual(last)
        expect(word.endMs).toBeGreaterThanOrEqual(word.startMs)
        last = word.startMs
      }
      expect(last).toBeLessThanOrEqual(current.endMs)
      current = { ...current, text, words }
    }
  })
})
