import { describe, expect, it } from 'vitest'
import {
  coverRowSpacing,
  coverSpreadWidths,
  rowOfVisIdx,
  spreadRows,
  stepPage,
} from '../src/renderer/spread'

describe('spreadRows', () => {
  it('gives every page its own row in single mode', () => {
    expect(spreadRows([10, 11, 12], 1)).toEqual([[10], [11], [12]])
  })

  it('pairs 1+2, 3+4, … in two-page mode (mainstream default, no cover row)', () => {
    expect(spreadRows([10, 11, 12, 13], 2)).toEqual([
      [10, 11],
      [12, 13],
    ])
  })

  it('leaves a trailing odd page alone in two-page mode', () => {
    expect(spreadRows([10, 11, 12], 2)).toEqual([[10, 11], [12]])
  })

  it('handles empty and single-page lists', () => {
    expect(spreadRows([], 2)).toEqual([])
    expect(spreadRows([7], 2)).toEqual([[7]])
  })

  it('leaves the first visible page alone and then pairs in visible order', () => {
    const visible = [7, 11, 4, 12, 15, 2]
    expect(spreadRows(visible, 'cover')).toEqual([[7], [11, 4], [12, 15], [2]])
    expect(spreadRows(visible.slice(0, 5), 'cover')).toEqual([[7], [11, 4], [12, 15]])
    expect(spreadRows([7], 'cover')).toEqual([[7]])
    expect(spreadRows([], 'cover')).toEqual([])
  })
})

describe('cover spacing', () => {
  it('reserves a facing slot for a one-page PDF', () => {
    const slots = coverSpreadWidths([[0]], () => 400)
    expect(coverRowSpacing([400], 0, slots, 16)).toEqual([416, 0])
  })

  it('aligns inside edges around a shared gutter when page widths differ', () => {
    const widths = [400, 600, 450, 300, 500, 350]
    const rows = spreadRows([0, 1, 2, 3, 4, 5], 'cover')
    const slots = coverSpreadWidths(rows, (i) => widths[i]!)
    expect(slots).toEqual([600, 500])
    expect(
      rows.map((row, i) =>
        coverRowSpacing(
          row.map((p) => widths[p]!),
          i,
          slots,
          16,
        ),
      ),
    ).toEqual([
      [616, 100],
      [0, 50],
      [300, 0],
      [250, 516],
    ])
  })
})

describe('stepPage', () => {
  const five = [0, 1, 2, 3, 4]

  it('steps one page at a time in single mode, clamped at the ends', () => {
    expect(stepPage(five, 1, 2, 1)).toBe(3)
    expect(stepPage(five, 1, 2, -1)).toBe(1)
    expect(stepPage(five, 1, 1, -1)).toBe(1)
    expect(stepPage(five, 1, 5, 1)).toBe(5)
  })

  it('steps a whole row in two-page mode so paired pages are never a dead end', () => {
    expect(stepPage(five, 2, 1, 1)).toBe(3) // row (1,2) -> row (3,4)
    expect(stepPage(five, 2, 2, 1)).toBe(3) // from the right page of a pair too
    expect(stepPage(five, 2, 3, -1)).toBe(1)
    expect(stepPage(five, 2, 4, 1)).toBe(5) // -> trailing odd row
    expect(stepPage(five, 2, 1, -1)).toBe(1) // clamped at the first row
    expect(stepPage(five, 2, 5, 1)).toBe(5) // clamped at the last row
  })

  it('steps from the cover into a pair and from either side of a pair to the next row', () => {
    const visible = [7, 9, 12, 8, 4, 17]
    expect(stepPage(visible, 'cover', 1, -1)).toBe(1)
    expect(stepPage(visible, 'cover', 1, 1)).toBe(2)
    expect(stepPage(visible, 'cover', 3, -1)).toBe(1)
    expect(stepPage(visible, 'cover', 3, 1)).toBe(4)
    expect(stepPage(visible, 'cover', 4, 1)).toBe(6)
    expect(stepPage(visible, 'cover', 6, -1)).toBe(4)
    expect(stepPage(visible, 'cover', 6, 1)).toBe(6)
  })
})

describe('rowOfVisIdx', () => {
  it('is the identity in single mode', () => {
    expect(rowOfVisIdx(0, 1)).toBe(0)
    expect(rowOfVisIdx(5, 1)).toBe(5)
  })

  it('maps pairs to the same row in two-page mode', () => {
    expect(rowOfVisIdx(0, 2)).toBe(0)
    expect(rowOfVisIdx(1, 2)).toBe(0)
    expect(rowOfVisIdx(2, 2)).toBe(1)
    expect(rowOfVisIdx(3, 2)).toBe(1)
    expect(rowOfVisIdx(4, 2)).toBe(2)
  })

  it('maps pages 2 and 3 to the row after the cover', () => {
    expect([0, 1, 2, 3, 4, 5].map((i) => rowOfVisIdx(i, 'cover'))).toEqual([0, 1, 1, 2, 2, 3])
  })
})
