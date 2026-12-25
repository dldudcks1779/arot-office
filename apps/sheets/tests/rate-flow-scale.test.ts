import { describe, expect, it } from 'vitest'
import { solveRateByBisection } from '../src/renderer/rate-function'
describe('RATE fallback is independent of finite cash-flow scale', () => {
  it.each([
    [9e307, -9e307, 9e307, 1],
    [9e307, -6e307, 9e307, 2],
    [9e307, -4e307, 9e307, 3.5],
  ])('finds the one-period root for payment %s, present %s, future %s', (pmt, pv, fv, expected) => {
    const rate = solveRateByBisection(1, pmt, pv, fv, 0)
    expect(rate).not.toBeNull()
    expect(rate!).toBeCloseTo(expected, 10)
  })
  it('still rejects a same-sign cash-flow equation with no root', () => {
    expect(solveRateByBisection(3, 9e307, 9e307, 9e307, 0)).toBeNull()
  })
})
