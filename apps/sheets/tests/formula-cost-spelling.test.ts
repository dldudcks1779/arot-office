import { describe, expect, it } from 'vitest'
import { estimateQuadraticCost } from '../src/renderer/formula-cost'
const sheets = [{ name: 'Data', rows: 10000, columns: 3 }]
describe('cost checks independent of formula spelling', () => {
  it.each([
    '=COUNTIF(a1:a10000,a1:a10000)',
    '=COUNTIF (A1:A10000,A1:A10000)',
    '=countif\t(a:a,a:a)',
    '=_xlfn.COUNTIF(A:A,A:A)',
  ])('counts expensive calls in %s', (formula) => {
    expect(estimateQuadraticCost(formula, 'Data', sheets)).toBe(100_000_000)
  })
  it('keeps scalar criteria inexpensive', () => {
    expect(estimateQuadraticCost('=COUNTIF (a:a,"a1:a10000")', 'Data', sheets)).toBe(0)
  })
})
