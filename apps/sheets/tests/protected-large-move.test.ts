import { describe, expect, it } from 'vitest'
import { mapProtectedRanges } from '../src/renderer/protected-ranges'
describe('large allow-edit ranges after row moves', () => {
  it('keeps column edits independent from the exact row mapping', () => {
    const input = [{ name: 'Data', sqref: 'B2:D4', hasPassword: false }]
    expect(
      mapProtectedRanges(input, [
        { kind: 'move-rows', index: 1, count: 2, before: 6 },
        { kind: 'remove-cols', index: 0, count: 1 },
      ]),
    ).toEqual([{ ...input[0], sqref: 'A2:C2 A5:C6' }])
  })
  it('keeps a disjoint allowed set above the old row-scan cap', () => {
    const input = [{ name: 'Data', sqref: 'A1:A60001', hasPassword: false }]
    const moved = mapProtectedRanges(input, [
      { kind: 'move-rows', index: 0, count: 1, before: 100000 },
    ])
    expect(moved).toEqual([{ ...input[0], sqref: 'A1:A60000 A100000' }])
  })
  it('handles a full column without opening the gap between survivors', () => {
    const input = [{ name: 'Data', sqref: 'B1:B1000000', hasPassword: true }]
    const moved = mapProtectedRanges(input, [
      { kind: 'move-rows', index: 999999, count: 1, before: 1048576 },
    ])
    expect(moved).toEqual([{ ...input[0], sqref: 'B1:B999999 B1048576' }])
  })
})
