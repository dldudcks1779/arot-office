import { describe, expect, it } from 'vitest'
import { bandIndices, planPrintPages, type PaginationInput } from '../src/renderer/print-paginate'

describe('manual page breaks inside skipped indices', () => {
  it('breaks before the next visible index after a hidden row', () => {
    expect(bandIndices([0, 2, 3], () => 10, 100, new Set([1]))).toEqual([
      { start: 0, end: 0 },
      { start: 2, end: 3 },
    ])
  })
  it('collapses several breaks in one hidden gap without creating blank pages', () => {
    expect(bandIndices([0, 7], () => 10, 100, new Set([6, 2, 4]))).toEqual([
      { start: 0, end: 0 },
      { start: 7, end: 7 },
    ])
  })
  it('does not open an empty page for breaks before the first visible item', () => {
    expect(bandIndices([2, 3], () => 10, 100, new Set([0, 1]))).toEqual([{ start: 2, end: 3 }])
  })
  it.each(['row', 'column'])('honors a break on a hidden %s in the page planner', (axis) => {
    const input: PaginationInput = {
      areas: [
        {
          startRow: 0,
          endRow: axis === 'row' ? 2 : 0,
          startColumn: 0,
          endColumn: axis === 'column' ? 2 : 0,
        },
      ],
      rowHeightPt: (i) => (i === 1 ? 0 : 10),
      columnWidthPt: (i) => (i === 1 ? 0 : 10),
      titleRows: null,
      titleColumns: null,
      rowBreaks: axis === 'row' ? [1] : [],
      colBreaks: axis === 'column' ? [1] : [],
      pageWidthPt: 100,
      pageHeightPt: 100,
      headingWidthPt: 0,
      headingHeightPt: 0,
    }
    expect(planPrintPages(input)).toHaveLength(2)
  })
})
