/**
 * Shares of a whole and progress toward a target, computed from confirmed
 * values with the rounded figure kept apart from the exact one.
 */
import { describe, expect, it } from 'vitest'
import {
  decimalsOf,
  isPercentUnit,
  progressToTarget,
  roundHalfAway,
  sharesOfTotal,
} from '../src/infographics/index'

describe('sharesOfTotal', () => {
  it('returns the total, the exact ratio and the rounded percent of every part', () => {
    const result = sharesOfTotal([1, 1, 1])
    expect(result).not.toBeNull()
    expect(result!.total).toBe(3)
    expect(result!.parts.map((p) => p.value)).toEqual([1, 1, 1])
    expect(result!.parts[0]!.ratio).toBeCloseTo(1 / 3, 12)
    expect(result!.parts[0]!.percent).toBeCloseTo(100 / 3, 12)
    expect(result!.parts.map((p) => p.roundedPercent)).toEqual([33.3, 33.3, 33.3])
    // the rounded figures are not forced to 100
    expect(result!.roundedTotal).toBe(99.9)
  })

  it('rounds to the asked number of decimals, half away from zero', () => {
    expect(sharesOfTotal([1, 7], 0)!.parts.map((p) => p.roundedPercent)).toEqual([13, 88])
    expect(sharesOfTotal([1, 2], 2)!.parts.map((p) => p.roundedPercent)).toEqual([33.33, 66.67])
  })

  it('allows a zero part but not a negative, missing or non-finite one, nor a zero total', () => {
    expect(sharesOfTotal([0, 5])!.parts.map((p) => p.roundedPercent)).toEqual([0, 100])
    expect(sharesOfTotal([-1, 5])).toBeNull()
    expect(sharesOfTotal([0, 0])).toBeNull()
    expect(sharesOfTotal([])).toBeNull()
    expect(sharesOfTotal([Number.NaN, 1])).toBeNull()
    expect(sharesOfTotal([Infinity, 1])).toBeNull()
    expect(sharesOfTotal([1, 2], -1)).toBeNull()
    expect(sharesOfTotal([1, 2], 1.5)).toBeNull()
  })
})

describe('progressToTarget', () => {
  it('computes the achievement rate and keeps the excess visible', () => {
    expect(progressToTarget(100, 120)).toEqual({
      target: 100,
      actual: 120,
      ratio: 1.2,
      percent: 120,
      roundedPercent: 120,
      exceeded: true,
      excess: 20,
      shortfall: 0,
    })
    const under = progressToTarget(3, 2)!
    expect(under.percent).toBeCloseTo(66.6667, 3)
    expect(under.roundedPercent).toBe(66.7)
    expect([under.exceeded, under.excess, under.shortfall]).toEqual([false, 0, 1])
  })

  it('accepts a zero actual, refuses a non-positive target or a negative actual', () => {
    expect(progressToTarget(10, 0)!.roundedPercent).toBe(0)
    expect(progressToTarget(0, 5)).toBeNull()
    expect(progressToTarget(-1, 5)).toBeNull()
    expect(progressToTarget(10, -1)).toBeNull()
    expect(progressToTarget(Number.NaN, 1)).toBeNull()
  })
})

describe('roundHalfAway', () => {
  it('rounds the decimal halves that binary floats store just below', () => {
    expect(roundHalfAway(1.005, 2)).toBe(1.01)
    expect(roundHalfAway(2.5, 0)).toBe(3)
    expect(roundHalfAway(-2.5, 0)).toBe(-3)
    expect(Object.is(roundHalfAway(-0.01, 1), 0)).toBe(true)
  })
})

describe('decimalsOf and isPercentUnit, shared with the figure writer', () => {
  it('counts the decimals a number was given with, also in exponent form', () => {
    expect(decimalsOf(12)).toBe(0)
    expect(decimalsOf(-3.25)).toBe(2)
    expect(decimalsOf(0.1)).toBe(1)
    expect(decimalsOf(1e-7)).toBe(7)
    expect(decimalsOf(1.5e-7)).toBe(8)
    expect(decimalsOf(1e21)).toBe(0)
  })

  it('reads a unit as percent in any common spelling', () => {
    for (const unit of ['%', ' % ', '％', 'Percent', 'per  cent', '퍼센트', '프로'])
      expect(isPercentUnit(unit), unit).toBe(true)
    for (const unit of ['', 'units', '%p', 'percentage points'])
      expect(isPercentUnit(unit), unit).toBe(false)
  })
})
