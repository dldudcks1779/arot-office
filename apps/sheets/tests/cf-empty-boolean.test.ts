import { CellValueType } from '@univerjs/core'
import { describe, expect, it } from 'vitest'
import { cfDisplayKey, wrapCalculateUnit } from '../src/renderer/cf-duplicate-key'

describe('empty boolean cells in duplicate/unique formatting', () => {
  it.each([null, undefined, ''])('does not treat a cleared value %s as FALSE', (v) => {
    expect(cfDisplayKey({ v, t: CellValueType.BOOLEAN })).toBeNull()
  })
  it.each(['duplicateValues', 'uniqueValues'])('hands %s calculation an empty cell', (subType) => {
    const unit = wrapCalculateUnit({
      _rule: { rule: { subType } },
      _context: { getCellValue: () => ({ v: null, t: CellValueType.BOOLEAN }) },
    })!
    expect(unit._context!.getCellValue(0, 0)).toEqual({})
  })
  it('keeps real false values separate from blanks and true values', () => {
    expect(cfDisplayKey({ v: 0, t: CellValueType.BOOLEAN })).toBe('FALSE')
    expect(cfDisplayKey({ v: false, t: CellValueType.BOOLEAN })).toBe('FALSE')
    expect(cfDisplayKey({ v: 1, t: CellValueType.BOOLEAN })).toBe('TRUE')
  })
})
