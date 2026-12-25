import { describe, expect, it } from 'vitest'

import { isValidConsolidateReference, parseConsolidateReference } from '../src/renderer/consolidate'

describe('consolidation source grid bounds', () => {
  it.each([
    'A1048577',
    'XFE1',
    'ZZZ99',
    'A1:B1048577',
    'XFE2:A1',
    "'Source sheet'!$XFD$1:$XFE$2",
    'Sheet1!A999999999999999999999999999999999999',
  ])('rejects the unaddressable source %s before it reaches the grid', (reference) => {
    expect(parseConsolidateReference(reference)).toBeNull()
    expect(isValidConsolidateReference(reference)).toBe(false)
  })

  it.each([
    'A1',
    'XFD1048576',
    '$XFD$1048576:$A$1',
    "'Source sheet'!$XFD$1048576",
    'sheet1!xfd1048576',
  ])('keeps valid boundary references %s', (reference) => {
    expect(isValidConsolidateReference(reference)).toBe(true)
    expect(parseConsolidateReference(reference)).not.toBeNull()
  })

  it('still rejects a zero row and malformed source', () => {
    expect(parseConsolidateReference('A0')).toBeNull()
    expect(parseConsolidateReference('A1:B2 extra')).toBeNull()
  })
})
