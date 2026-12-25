import { describe, expect, it } from 'vitest'
import {
  findFunctionCallAtCaret,
  finishedFormula,
  splitTopLevelArgs,
} from '../src/renderer/function-arguments'

describe('function argument literal boundaries', () => {
  it.each([
    ['Sales[[#Headers],[Revenue, USD]],A1', ['Sales[[#Headers],[Revenue, USD]]', 'A1']],
    ['Sales[Cost (USD)],2', ['Sales[Cost (USD)]', '2']],
    ['{"}",1},A1', ['{"}",1}', 'A1']],
    ["Table[Value'] label],A1", ["Table[Value'] label]", 'A1']],
  ] as const)('keeps %s in its original argument slots', (input, expected) => {
    expect(splitTopLevelArgs(input)).toEqual(expected)
  })

  it('does not detect a function call inside a structured-reference header', () => {
    const formula = '=SUM(Sales[Rate(USD)],2)'
    expect(findFunctionCallAtCaret(formula, formula.indexOf('USD'))).toMatchObject({
      name: 'SUM',
      args: ['Sales[Rate(USD)]', '2'],
    })
  })

  it('retains structured arguments when an unchanged function is applied', () => {
    const formula = '=SUM(Sales[[#Headers],[Revenue, USD]],2)+1'
    const span = findFunctionCallAtCaret(formula, formula.indexOf('Revenue'))!
    expect(span.args).toEqual(['Sales[[#Headers],[Revenue, USD]]', '2'])
    expect(finishedFormula({ formula, caret: 5 }, span, span.name, span.args)).toBe(
      '=SUM(Sales[[#Headers],[Revenue, USD]], 2)+1',
    )
  })
})
