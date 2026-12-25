import { describe, expect, it } from 'vitest'
import { isIos, textChange } from '../src/renderer/editors/sheets/grid/iosTyping'

describe('what the iOS keyboard changed in the input', () => {
  it.each([
    ['', 'ㅇ', 0, 0, 'ㅇ'],
    ['ㅇ', '어', 0, 1, '어'],
    ['우리 엄', '우리 어머', 3, 1, '어머'],
    ['어', '어어', 1, 0, '어'],
    ['어머니', '어머', 2, 1, ''],
    ['가나다', '가라다', 1, 1, '라'],
    // emoji that share half of their code units
    ['a😀', 'a😁', 1, 2, '😁'],
    ['😀b', '🀀b', 0, 2, '🀀'],
    ['😀', '🨀', 0, 2, '🨀'],
  ])('%j to %j', (before, after, at, removed, inserted) => {
    expect(textChange(before, after)).toEqual({ at, removed, inserted })
  })
})

it('knows an iPhone and an iPad, which calls itself a Mac', () => {
  const nav = (userAgent: string, maxTouchPoints: number) =>
    ({ userAgent, maxTouchPoints }) as Navigator
  expect(isIos(nav('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)', 5))).toBe(true)
  expect(isIos(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5))).toBe(true)
  expect(isIos(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0))).toBe(false)
  expect(isIos(nav('Mozilla/5.0 (Linux; Android 16; SM-T975N)', 10))).toBe(false)
  expect(isIos(nav('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10))).toBe(false)
})
