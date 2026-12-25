import type { IDataValidationRule, Workbook } from '@univerjs/core'
import { describe, expect, it } from 'vitest'
import { absoluteListSource, excelAcceptsEntry } from '../src/renderer/data-validation-defaults'
import type { LazyWorkbookState } from '../src/renderer/univer-state'

describe('reversed absolute validation lists', () => {
  it.each(['=$A$3:$A$1', '=$B$3:$A$1', '=$B:$A'])('normalizes endpoints of %s', (formula) => {
    const result = absoluteListSource(formula)!
    expect(result.startRow).toBe(0)
    expect(result.startColumn).toBe(0)
    expect(result.endRow).toBe(formula.includes('$3') ? 2 : Infinity)
    expect(result.endColumn).toBe(formula.includes('$B') ? 1 : 0)
  })
  it('does not accept an unrelated value because a reversed source scans no cells', () => {
    const sheet = {
      getRowCount: () => 3,
      getSheetId: () => 's',
      getCellRaw: () => ({ v: 'Allowed' }),
    }
    const workbook = { getSheetBySheetId: () => sheet } as unknown as Workbook
    const state = { flags: { preloadComplete: true } } as unknown as LazyWorkbookState
    const context = { workbook, sheetId: 's', state }
    const rule = { type: 'list', formula1: '=$A$3:$A$1' } as IDataValidationRule
    expect(excelAcceptsEntry(rule, { v: 'Other' }, context)).toBe(false)
    expect(excelAcceptsEntry(rule, { v: 'allowed' }, context)).toBe(true)
  })
})
