import { describe, expect, it } from 'vitest'

import {
  dragCentreInPane,
  frozenHeaderHover,
  lineEdgeUnderPointer,
  type FrozenPaneAxis,
  type HeaderLineSpan,
} from '../src/renderer/frozen-header-resize'

// A sheet with a 20px column header strip. Row 0 is 72px tall (a heading row),
// every other row 24px. Coordinates include the header strip, like Univer's.
const HEADER = 20
const HEIGHTS = [72, ...Array.from({ length: 200 }, () => 24)]

function rowAt(coordinate: number): HeaderLineSpan {
  let start = HEADER
  for (let index = 0; index < HEIGHTS.length; index++) {
    const end = start + (HEIGHTS[index] ?? 0)
    if (coordinate <= end) return { index, start, end }
    start = end
  }
  throw new Error(`no row at ${coordinate}`)
}

function rowStart(index: number): number {
  return HEADER + HEIGHTS.slice(0, index).reduce((sum, height) => sum + height, 0)
}

/// Rows `first..last` frozen, the scrolling pane moved `gap` px past its home.
function pane(first: number, last: number, gap: number): FrozenPaneAxis {
  return {
    first,
    last,
    paneEnd: rowStart(last + 1),
    frozenScroll: rowStart(first) - HEADER,
    gap,
    reach: 12,
  }
}

describe('lineEdgeUnderPointer', () => {
  const line: HeaderLineSpan = { index: 3, start: 100, end: 124 }

  it('gives the trailing half-handle to the line itself', () => {
    expect(lineEdgeUnderPointer(120, line, 12)).toEqual({ index: 3, edge: 124 })
    expect(lineEdgeUnderPointer(124, line, 12)).toEqual({ index: 3, edge: 124 })
  })

  it('gives the leading half-handle to the line before', () => {
    expect(lineEdgeUnderPointer(100, line, 12)).toEqual({ index: 2, edge: 100 })
    expect(lineEdgeUnderPointer(106, line, 12)).toEqual({ index: 2, edge: 100 })
  })

  it('finds no edge in the middle of a line', () => {
    expect(lineEdgeUnderPointer(112, line, 12)).toBeNull()
  })
})

describe('frozenHeaderHover', () => {
  it('leaves the stock controller alone while the panes are aligned', () => {
    expect(frozenHeaderHover(pane(0, 0, 0), 90, rowAt)).toEqual({ kind: 'stock' })
  })

  it('shows the handle on a frozen row after the sheet is scrolled', () => {
    // The heading row ends at 92; the sheet is scrolled 480px down. The stock
    // controller adds those 480px to the pointer and finds no edge here.
    expect(frozenHeaderHover(pane(0, 0, 480), 90, rowAt)).toEqual({
      kind: 'handle',
      index: 0,
      position: 86,
      onFreezeLine: true,
    })
  })

  it('hides the handle in the middle of a frozen row', () => {
    expect(frozenHeaderHover(pane(0, 0, 480), 50, rowAt)).toEqual({ kind: 'hide' })
  })

  it('offers no handle for the row hidden above the frozen pane', () => {
    // Rows 10-11 are frozen; the top edge of row 10 would resize row 9.
    const frozen = pane(10, 11, 300)
    expect(frozenHeaderHover(frozen, HEADER + 2, rowAt)).toEqual({ kind: 'hide' })
  })

  it('resizes the row above between two frozen rows', () => {
    const frozen = pane(0, 1, 480)
    // The edge between the two frozen rows is not on the freeze line.
    expect(frozenHeaderHover(frozen, 94, rowAt)).toEqual({
      kind: 'handle',
      index: 0,
      position: 86,
      onFreezeLine: false,
    })
    expect(frozenHeaderHover(frozen, 114, rowAt)).toEqual({
      kind: 'handle',
      index: 1,
      position: 110,
      onFreezeLine: true,
    })
  })

  it('uses the frozen pane offset when the pane does not start at the first row', () => {
    // Rows 10-11 frozen: row 10 is drawn right under the header strip.
    const frozen = pane(10, 11, 300)
    const row10End = rowStart(11)
    expect(frozenHeaderHover(frozen, HEADER + 22, rowAt)).toEqual({
      kind: 'handle',
      index: 10,
      position: row10End - 6,
      onFreezeLine: false,
    })
  })

  it('gives the edge just past the freeze line to the last frozen row', () => {
    // 3px below the freeze line the pointer is on a scrolled-away row. It is
    // the same handle as from above the line, reaching across it.
    expect(frozenHeaderHover(pane(0, 0, 480), 95, rowAt)).toEqual({
      kind: 'handle',
      index: 0,
      position: 86,
      onFreezeLine: true,
    })
  })

  it('leaves the rest of the scrolling pane to the stock controller', () => {
    expect(frozenHeaderHover(pane(0, 0, 480), 100, rowAt)).toEqual({ kind: 'stock' })
  })
})

describe('dragCentreInPane', () => {
  const frozen = { paneEnd: 92, gap: 480 }

  it('keeps the guide in place inside the frozen pane', () => {
    expect(dragCentreInPane(60, frozen)).toBe(60)
    expect(dragCentreInPane(92, frozen)).toBe(92)
  })

  it('moves the guide into the scrolling pane past the freeze line', () => {
    expect(dragCentreInPane(130, frozen)).toBe(610)
  })
})
