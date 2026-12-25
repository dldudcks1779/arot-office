import { describe, expect, it } from 'vitest'
import {
  evaluateThresholdFormula,
  percentileInc,
  resolveBarBound,
  type ThresholdReader,
} from '../src/renderer/cf-thresholds'

const limit = 9e307
describe('finite percentile interpolation', () => {
  it.each([
    [0, -1],
    [0.25, -0.5],
    [0.5, 0],
    [0.75, 0.5],
    [1, 1],
  ] as const)('keeps percentile %s inside finite endpoints', (k, normalized) => {
    const value = percentileInc([-limit, limit], k)!
    expect(Number.isFinite(value)).toBe(true)
    expect(value / limit).toBeCloseTo(normalized, 12)
  })
  it('uses the finite result for threshold formulas instead of defaulting', async () => {
    const reader: ThresholdReader = {
      readValues: async () => [-limit, limit],
      definedName: () => null,
      tableColumn: () => null,
    }
    expect(await evaluateThresholdFormula('PERCENTILE($A$1:$A$2,0.5)', reader)).toBe(0)
    expect(await evaluateThresholdFormula('MEDIAN($A$1:$A$2)', reader)).toBe(0)
  })
  it('also keeps percentile data-bar bounds finite', () => {
    expect(resolveBarBound({ kind: 'percentile', value: '50' }, [-limit, limit], 'min')).toBe(0)
  })
  it('keeps ordinary interpolation and invalid percentile handling', () => {
    expect(percentileInc([10, 20, 30], 0.25)).toBe(15)
    expect(percentileInc([], 0.5)).toBeNull()
    expect(percentileInc([1, 2], 1.1)).toBeNull()
  })
})
