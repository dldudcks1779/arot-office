import { describe, expect, it } from 'vitest'
import { SharedFormulaLookup } from '../src/renderer/shared-formula-index'
import type { WorkbookSharedFormulaGroup } from '../src/shared/desktop-api'
describe('master lookup for explicit shared-formula groups', () => {
  const group: WorkbookSharedFormulaGroup = {
    si: 1,
    row: 2,
    column: 1,
    formula: '=A3+$C$1',
    cells: [
      [3, 1],
      [5, 1],
    ],
  }
  it('resolves the master even when the group has no rectangular range', () => {
    const index = new SharedFormulaLookup([group])
    expect(index.groupAt(2, 1)).toBe(group)
    expect(index.textAt(2, 1)).toBe('=A3+$C$1')
  })
  it('does not count or visit the added master as a follower', () => {
    const index = new SharedFormulaLookup([group])
    expect(index.followerCount).toBe(2)
    const seen: string[] = []
    index.forEachFollower((r, c) => seen.push(`${r}:${c}`))
    expect(seen).toEqual(['3:1', '5:1'])
    expect(index.textAt(4, 1)).toBeUndefined()
  })
})
