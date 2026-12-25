import { describe, expect, it } from 'vitest'
import {
  evaluateArithmetic,
  evaluateThresholdFormula,
  type ThresholdReader,
} from '../src/renderer/cf-thresholds'

describe('decimal literal forms in threshold arithmetic', () => {
  it.each([
    ['.5', 0.5],
    ['1.', 1],
    ['-.25', -0.25],
    ['+1.e2', 100],
    ['(.5+1.)*2', 3],
    ['1.e-2', 0.01],
  ] as const)('evaluates %s', (expression, expected) => {
    expect(evaluateArithmetic(expression)).toBe(expected)
  })
  it.each(['.', '..5', '1..', '1.e', '.e2', '1e--2'])(
    'still rejects malformed %s',
    (expression) => {
      expect(evaluateArithmetic(expression)).toBeNull()
    },
  )
  it('folds the same decimal forms around a referenced cell', async () => {
    const reader: ThresholdReader = {
      readValues: async () => [42],
      definedName: () => null,
      tableColumn: () => null,
    }
    expect(await evaluateThresholdFormula('.5*$A$1', reader)).toBe(21)
    expect(await evaluateThresholdFormula('$A$1/2.', reader)).toBe(21)
  })
})
