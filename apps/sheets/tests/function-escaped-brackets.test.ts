import { describe, expect, it } from 'vitest'
import { extractFunctionNames } from '../src/renderer/formula-functions'
describe('escaped structured-reference header brackets', () => {
  it.each(["=SUM(Table[Cost']MISSING(USD)])", "=SUM(Table[Cost'[USD]) + ABS(A1)"])(
    'ignores header punctuation in %s',
    (formula) => {
      expect(extractFunctionNames(formula)).toEqual(
        formula.includes('ABS') ? ['SUM', 'ABS'] : ['SUM'],
      )
    },
  )
  it('still discovers calls after a completed reference', () => {
    expect(extractFunctionNames('=SUM(Table[Cost])+ROUND(A1,0)')).toEqual(['SUM', 'ROUND'])
  })
})
