/**
 * A row or column added to a table takes the look of the row or column it is added from (rhwp
 * patch 0091), above and below, left and right, and under a merged cell, as Hancom Hangul 2024
 * writes it (2026-12-19). The engine took the next row's. Runs the vendored engine itself.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

const YELLOW = '#ffff00'

/** A table with some cells yellow under a double line: `look()` reads Y or . per cell, by row. */
function table(rows: number, cols: number, marked: (row: number, col: number) => boolean) {
  const doc = HwpDocument.createEmpty()
  doc.createBlankDocument()
  const { paraIdx, controlIdx } = JSON.parse(doc.createTable(0, 0, 0, rows, cols))
  const at = [0, paraIdx, controlIdx] as const
  const cells = () =>
    Array.from({ length: JSON.parse(doc.getTableDimensions(...at)).cellCount }, (_, i) => ({
      ...JSON.parse(doc.getCellInfo(...at, i)),
      ...JSON.parse(doc.getCellProperties(...at, i)),
      i,
    }))
  const mark = () => {
    for (const cell of cells()) {
      if (!marked(cell.row, cell.col)) continue
      const line = { type: 7, width: 5, color: '#ff0000' }
      doc.setCellProperties(
        ...at,
        cell.i,
        JSON.stringify({ borderBottom: line, fillType: 'solid', fillColor: YELLOW }),
      )
    }
  }
  const look = () => {
    const out: string[] = []
    for (const cell of cells()) {
      out[cell.row] = (out[cell.row] ?? '') + (cell.fillColor === YELLOW ? 'Y' : '.')
    }
    return out
  }
  return { doc, at, cells, mark, look }
}

describe('a row or column added to a table', () => {
  it.each([
    [true, ['...', 'YYY', 'YYY', '...']],
    [false, ['...', 'YYY', 'YYY', '...']],
  ])('takes the look of the row it is added from (below: %s)', (below, expected) => {
    const t = table(3, 3, (row) => row === 1)
    t.mark()
    t.doc.insertTableRow(...t.at, 1, below)
    expect(t.look()).toEqual(expected)
    const added = t.cells().filter((cell) => cell.row === (below ? 2 : 1))
    expect(added.map((cell) => cell.borderBottom.type)).toEqual([7, 7, 7])
  })

  it('does not take the look of the marked row when it is added from a plain one', () => {
    const t = table(3, 3, (row) => row === 1)
    t.mark()
    t.doc.insertTableRow(...t.at, 0, true)
    expect(t.look()).toEqual(['...', '...', 'YYY', '...'])
  })

  it.each([true, false])('takes the look of the column it is added from (right: %s)', (right) => {
    const t = table(2, 3, (_row, col) => col === 1)
    t.mark()
    t.doc.insertTableColumn(...t.at, 1, right)
    expect(t.look()).toEqual(['.YY.', '.YY.'])
  })

  it('takes the look of a merged cell over the row', () => {
    const t = table(4, 3, (row, col) => row === 0 && col === 0)
    t.doc.mergeTableCells(...t.at, 0, 0, 1, 0)
    t.mark()
    // from the merged cell's last row, as Ctrl+Enter in it does
    t.doc.insertTableRow(...t.at, 1, true)
    expect(t.look()[2]).toBe('Y..')
  })

  it('keeps the look in the saved file', () => {
    const t = table(2, 2, (row) => row === 0)
    t.mark()
    t.doc.insertTableRow(...t.at, 0, true)
    const reopened = new HwpDocument(t.doc.exportHwpx())
    const colours = [0, 2, 4].map(
      (i) => JSON.parse(reopened.getCellProperties(...t.at, i)).fillColor === YELLOW,
    )
    expect(colours).toEqual([true, true, false])
  })
})
