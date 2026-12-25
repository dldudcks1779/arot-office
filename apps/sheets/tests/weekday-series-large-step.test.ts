import { describe, expect, it, vi } from 'vitest'

import { stepDate } from '../src/renderer/fill-series'

const MONDAY_2024 = 45292

describe('large weekday-series steps', () => {
  it.each([
    [1, false],
    [-1, false],
    [1, true],
    [-1, true],
  ] as const)('skips full weeks for direction %s and date1904=%s', (direction, date1904) => {
    const start = MONDAY_2024 - (date1904 ? 1462 : 0) + 0.5
    const original = Date.prototype.getUTCDay
    let reads = 0
    const spy = vi.spyOn(Date.prototype, 'getUTCDay').mockImplementation(function (this: Date) {
      if (++reads > 50) throw new Error('Weekday stepping scanned individual days')
      return original.call(this)
    })
    try {
      expect(stepDate(start, 'weekday', direction * 1_000_000, date1904)).toBe(
        start + direction * 1_400_000,
      )
      expect(reads).toBeLessThanOrEqual(10)
    } finally {
      spy.mockRestore()
    }
  })

  it('agrees with a calendar walk from every starting weekday, forward and backward', () => {
    for (const date1904 of [false, true]) {
      for (let offset = 0; offset < 7; offset += 1) {
        for (const count of [-27, -11, -5, -1, -0.25, 0, 0.25, 1, 4, 5, 27]) {
          const start = MONDAY_2024 + offset - (date1904 ? 1462 : 0) + 0.5
          const calendar = new Date(Date.UTC(2024, 0, 1 + offset))
          let expected = start
          let remaining = Math.abs(count)
          while (remaining > 0) {
            calendar.setUTCDate(calendar.getUTCDate() + Math.sign(count))
            expected += Math.sign(count)
            if (calendar.getUTCDay() !== 0 && calendar.getUTCDay() !== 6) remaining -= 1
          }
          expect(stepDate(start, 'weekday', count, date1904)).toBe(expected)
        }
      }
    }
  })
})
