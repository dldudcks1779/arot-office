import { Marked, Tokenizer } from 'marked'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Markdown } from '../src/Markdown'
import { keepKoreanDatesAndRanges, startsWithKoreanDate } from '../src/korean-markdown'

const parser = new Marked()
keepKoreanDatesAndRanges(parser, Tokenizer)
const html = (text: string) =>
  String(parser.parse(text, { gfm: true, async: false })).replaceAll('\n', '')
const stock = (text: string) =>
  String(new Marked().parse(text, { gfm: true, async: false })).replaceAll('\n', '')

describe('dates at the start of a line', () => {
  it.each([
    '2026. 3. 2.(월) 개학식을 엽니다.',
    '2026. 12. 30.~1. 2. 방학',
    '2026. 3. 계획',
    '26. 3. 5. 회의',
    '3. 2.~3. 6. / 3. 9.~3. 13.',
    '3. 2.(월) 개학식',
    '12. 31.까지 제출',
  ])('keeps %s as text', (line) => {
    expect(html(line)).toBe(`<p>${line}</p>`)
  })

  it('keeps a date inside a list item', () => {
    expect(html('- 2026. 3. 2. 시작')).toBe('<ul><li>2026. 3. 2. 시작</li></ul>')
    expect(html('1. 3. 2. 개학\n2. 3. 9. 상담')).toBe(
      '<ol><li>3. 2. 개학</li><li>3. 9. 상담</li></ol>',
    )
  })

  it('ends an ordered list before a line that starts with a year', () => {
    expect(html('1. 입학식\n2026. 3. 2. 강당')).toBe(
      '<ol><li>입학식</li></ol><p>2026. 3. 2. 강당</p>',
    )
  })

  it.each([
    '1. 첫째\n2. 둘째',
    '3. 셋째부터\n4. 넷째',
    '1. 2단계 준비',
    '1. 1.5배 확대',
    '10) 열째\n11) 열한째',
    '1. 일시: 2026. 3. 2.\n2. 장소: 강당',
    '1. 목록\n   1. 안쪽\n   2. 안쪽',
  ])('leaves an ordinary list as it was: %s', (text) => {
    expect(html(text)).toBe(stock(text))
  })

  it('tells a date from a list number', () => {
    expect(startsWithKoreanDate('1999. 12. 31.')).toBe(true)
    expect(startsWithKoreanDate('2026. 예산')).toBe(false)
    expect(startsWithKoreanDate('13. 2. 항목')).toBe(false)
    expect(startsWithKoreanDate('1. 3. 2. 개학')).toBe(false)
    expect(startsWithKoreanDate('1.5. 2.')).toBe(false)
  })
})

describe('ranges written with a tilde', () => {
  it.each([
    '14:00~16:00, 3~4명이 참여',
    '3월~5월, 9월~11월',
    '가~나 또는 다~라',
    '약 ~16:00 또는 ~18:00',
    'A~B, C~D',
  ])('keeps %s as text', (text) => {
    expect(html(text)).toBe(`<p>${text}</p>`)
  })

  it('still strikes out with two tildes, and with one around whole words', () => {
    expect(html('14:00~~16:00~~, 값 ~~100원~~')).toBe(
      '<p>14:00<del>16:00</del>, 값 <del>100원</del></p>',
    )
    expect(html('값은 ~백원~ 이다')).toBe('<p>값은 <del>백원</del> 이다</p>')
  })
})

it('installs once on an instance', () => {
  const before = parser.defaults.tokenizer
  keepKoreanDatesAndRanges(parser, Tokenizer)
  expect(parser.defaults.tokenizer).toBe(before)
})

describe('the chat bubble renderer (Markdown)', () => {
  const bubble = (text: string) => renderToStaticMarkup(createElement(Markdown, { text }))

  it('keeps the year of a line that starts with a date', () => {
    const out = bubble('일정은 다음과 같습니다.\n\n2026. 3. 2.(월) 개학식\n\n1. 첫째\n2. 둘째')
    expect(out).toContain('2026. 3. 2.(월) 개학식')
    expect(out).toContain('첫째</li>')
    expect(out.match(/<ol/g)).toHaveLength(1)
  })
})
