import { describe, expect, it } from 'vitest'
import { analyzeCfFormulaFold } from '../src/renderer/cf-formula-fold'
describe('folding references with double quotes in worksheet names', () => {
  it.each([`='A"B'!$A1+'C"D'!B$1`, `='A"B'!A$1+'C"D'!$B1`])(
    'keeps both variable axes in %s',
    (formula) => {
      expect(analyzeCfFormulaFold(formula)).toEqual({ foldRows: false, foldColumns: false })
    },
  )
  it('can still fold when all actual references pin columns', () => {
    expect(analyzeCfFormulaFold(`='A"B'!$A1+'C"D'!$B2`)).toEqual({
      foldRows: false,
      foldColumns: true,
    })
  })
})
