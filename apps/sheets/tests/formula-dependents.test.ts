import { describe, expect, it } from 'vitest'

import {
  dependentFormulas,
  type ChangedArea,
  type FormulaCellText,
} from '../src/renderer/formula-dependents'

const sheetIds = new Map([
  ['input', 's1'],
  ['월별 합계', 's2'],
])

const cell = (
  sheetId: string,
  row: number,
  column: number,
  formula: string | undefined,
): FormulaCellText => ({ sheetId, row, column, formula })

const at = (sheetId: string, row: number, column: number): ChangedArea => ({
  sheetId,
  startRow: row,
  endRow: row,
  startColumn: column,
  endColumn: column,
})

function reachedBy(
  formulas: FormulaCellText[],
  changed: ChangedArea[],
  names: Record<string, string[]> = {},
) {
  const { reached, unknown } = dependentFormulas(formulas, changed, {
    sheetIds,
    names: new Map(Object.entries(names)),
  })
  return {
    reached: formulas.filter((formula) => reached.has(formula)).map((formula) => formula.formula),
    unknown: formulas.filter((formula) => unknown.has(formula)).map((formula) => formula.formula),
  }
}

describe('dependentFormulas', () => {
  it('follows references through formulas and across sheets, whatever the order', () => {
    const formulas = [
      cell('s2', 0, 0, "=Input!C1+'월별 합계'!B9"),
      cell('s1', 0, 2, 'B1*2'),
      cell('s1', 0, 1, 'A1+1'),
      cell('s1', 5, 5, 'A2'),
      cell('s2', 3, 0, 'A1'),
    ]
    expect(reachedBy(formulas, [at('s1', 0, 0)])).toEqual({
      reached: ["=Input!C1+'월별 합계'!B9", 'B1*2', 'A1+1', 'A1'],
      unknown: [],
    })
  })

  it('finds a cell inside small, large, whole-column and whole-row areas', () => {
    const formulas = [
      cell('s1', 0, 9, 'SUM(B1:B5)'),
      cell('s1', 1, 9, 'SUM(B1:B9000)'),
      cell('s1', 2, 9, 'SUM(B:B)'),
      cell('s1', 3, 9, 'SUM(3:3)'),
      cell('s1', 4, 9, 'SUM(C1:C9000)'),
      cell('s1', 5, 9, 'SUM(B4:B9000)'),
    ]
    expect(reachedBy(formulas, [at('s1', 2, 1)]).reached).toEqual([
      'SUM(B1:B5)',
      'SUM(B1:B9000)',
      'SUM(B:B)',
      'SUM(3:3)',
    ])
  })

  it('takes a changed area larger than the cells it is checked against', () => {
    const area = { sheetId: 's1', startRow: 0, endRow: 1_048_575, startColumn: 1, endColumn: 1 }
    const formulas = [cell('s1', 0, 3, 'B700'), cell('s1', 1, 3, 'C700')]
    expect(reachedBy(formulas, [area]).reached).toEqual(['B700'])
  })

  it('reads defined names through their definitions', () => {
    const formulas = [cell('s1', 0, 3, 'Rate*2'), cell('s1', 1, 3, 'Other*2')]
    const names = { rate: ['Base/100'], base: ['Input!$A$1'], other: ['Input!$A$2'] }
    expect(reachedBy(formulas, [at('s1', 0, 0)], names)).toEqual({
      reached: ['Rate*2'],
      unknown: [],
    })
  })

  it('counts in what the text cannot tell, and what depends on it', () => {
    const formulas = [
      cell('s1', 0, 3, 'INDIRECT("A"&1)'),
      cell('s1', 1, 3, 'Table1[Amount]'),
      cell('s1', 2, 3, undefined),
      cell('s1', 3, 3, 'D3+1'),
      cell('s1', 4, 3, 'Z1'),
    ]
    expect(reachedBy(formulas, [at('s1', 30, 30)])).toEqual({
      reached: ['D3+1'],
      unknown: ['INDIRECT("A"&1)', 'Table1[Amount]', undefined],
    })
  })

  it('ends on circular references', () => {
    const formulas = [cell('s1', 0, 0, 'B1'), cell('s1', 0, 1, 'A1')]
    expect(reachedBy(formulas, [at('s1', 0, 0)]).reached).toEqual(['B1', 'A1'])
  })

  it('follows a running balance of 50,000 rows in reasonable time', () => {
    const formulas = Array.from({ length: 50_000 }, (_unused, index) =>
      cell('s1', index + 1, 1, `B${index + 1}+A${index + 2}`),
    )
    const started = performance.now()
    expect(reachedBy(formulas, [at('s1', 0, 1)]).reached).toHaveLength(50_000)
    expect(performance.now() - started).toBeLessThan(10_000)
  })
})
