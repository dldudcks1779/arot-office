/**
 * Deleting rows or columns and splitting cells with a cell block (issue #1036). The delete
 * commands read the caret alone, so of five selected rows one went; the split of several rows
 * left every column but the rightmost one half done. Both run here on the real engine, through
 * the functions the studio's commands call (the studio-cell-block-lines patch).
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import {
  HANCOM_KEYS_MODULE,
  cellBlockLines,
  deleteCellBlockLines,
  hancomCellBlockKey,
  nestedTableCommand,
  splitCellBlock,
} from '../studio-plugin/hancom-keys.mjs'
import { STUDIO_PATCHES, applyPatch, patchTargets } from '../scripts/rhwp-patches.mjs'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

interface Range {
  startRow: number
  startCol: number
  endRow: number
  endCol: number
}
interface Step {
  controlIndex: number
  cellIndex: number
  cellParaIndex: number
}
interface Info {
  row: number
  col: number
  rowSpan: number
  colSpan: number
}
interface Table {
  doc: HwpDocument
  at: [number, number, number]
  /** Cell path of the table, for one inside a cell; none for a table in the body. */
  path?: Step[]
}

/** The studio's bridge over the engine: JSON answers parsed, the last layout once per batch. */
function bridgeOf(doc: HwpDocument) {
  return new Proxy({} as Record<string, (...args: unknown[]) => any>, {
    get: (_, name) => {
      if (name === 'runInBatch') {
        return (run: () => unknown) => {
          doc.beginBatch()
          try {
            return run()
          } finally {
            doc.endBatch()
          }
        }
      }
      const call = (doc as unknown as Record<string, unknown>)[String(name)]
      if (typeof call !== 'function') return undefined
      return (...args: unknown[]) => {
        // the studio's bridge takes a cell path as it is and hands the engine its JSON
        const list = args.map((arg) => (Array.isArray(arg) ? JSON.stringify(arg) : arg))
        const answer = call.apply(doc, list)
        return typeof answer === 'string' && /^[[{]/.test(answer) ? JSON.parse(answer) : answer
      }
    },
  })
}

/** A table in the body whose cells say where they started: "r0c0", "r0c1" and so on. */
function bodyTable(rows: number, cols: number): Table {
  const doc = HwpDocument.createEmpty()
  doc.createBlankDocument()
  const made = JSON.parse(
    doc.createTableEx(
      JSON.stringify({
        sectionIdx: 0,
        paraIdx: 0,
        charOffset: 0,
        rowCount: rows,
        colCount: cols,
        treatAsChar: true,
      }),
    ),
  )
  const at: Table['at'] = [0, made.paraIdx, made.controlIdx]
  for (let i = 0; i < rows * cols; i++) {
    doc.insertTextInCell(...at, i, 0, 0, `r${Math.floor(i / cols)}c${i % cols}`)
  }
  return { doc, at }
}

/** The table's grid, each place with the text of the cell that covers it. */
function gridOf({ doc, at }: Table): string[][] {
  const dims = JSON.parse(doc.getTableDimensions(...at))
  const grid: string[][] = Array.from({ length: dims.rowCount }, () =>
    Array(dims.colCount).fill('?'),
  )
  for (let i = 0; i < dims.cellCount; i++) {
    const { row, col, rowSpan, colSpan }: Info = JSON.parse(doc.getCellInfo(...at, i))
    const text = doc.getTextInCell(...at, i, 0, 0, doc.getCellParagraphLength(...at, i, 0))
    for (let r = row; r < row + rowSpan; r++) {
      for (let c = col; c < col + colSpan; c++) {
        expect(grid[r][c], `cell ${i} overlaps at ${r},${c}`).toBe('?')
        grid[r][c] = text || '-'
      }
    }
  }
  return grid
}

/** An input handler with a cell block from `anchor` to `focus`, and one-step undo. */
function editorAt(table: Table, anchor: [number, number], focus: [number, number]) {
  const { doc, at, path } = table
  const wasm = bridgeOf(doc)
  const [sec, ppi, ci] = at
  const pathJson = path ? JSON.stringify(path) : null
  const boxes: (Info & { cellIdx: number })[] = pathJson
    ? wasm.getTableCellBboxesByPath(sec, ppi, pathJson)
    : wasm.getTableCellBboxes(...at)
  const caretCell = boxes.find(
    (b) =>
      anchor[0] >= b.row &&
      anchor[0] < b.row + b.rowSpan &&
      anchor[1] >= b.col &&
      anchor[1] < b.col + b.colSpan,
  )!.cellIdx
  const steps = path ?? [{ controlIndex: ci, cellIndex: 0, cellParaIndex: 0 }]
  const cellPath = steps.map((step, i) =>
    i === steps.length - 1 ? { ...step, cellIndex: caretCell } : step,
  )
  let position: Record<string, any> = {
    sectionIndex: sec,
    paragraphIndex: 0,
    charOffset: 0,
    parentParaIndex: ppi,
    controlIndex: ci,
    cellIndex: caretCell,
    cellParaIndex: 0,
    cellPath,
  }
  let block = true
  const excluded = new Set<string>()
  const undo: number[] = []
  const operations: any[] = []
  const cursor = {
    getPosition: () => position,
    isInCell: () => true,
    isInTextBox: () => false,
    isInHeaderFooter: () => false,
    isInFootnote: () => false,
    isInTableObjectSelection: () => false,
    isInCellSelectionMode: () => block,
    isProtectedCellSelectionMode: () => false,
    getCellTableContext: () => ({ sec, ppi, ci, cellPath }),
    getSelectedCellRange: (): Range | null =>
      block
        ? {
            startRow: Math.min(anchor[0], focus[0]),
            startCol: Math.min(anchor[1], focus[1]),
            endRow: Math.max(anchor[0], focus[0]),
            endCol: Math.max(anchor[1], focus[1]),
          }
        : null,
    getExcludedCells: () => excluded,
    captureCellSelection: () => ({ anchor, focus }),
  }
  const ih = {
    cursor,
    wasm,
    getCursorPosition: () => position,
    exitCellSelectionMode: () => {
      block = false
    },
    executeOperation: (desc: any) => {
      undo.push(doc.saveSnapshot())
      operations.push(desc)
      position = desc.operation(wasm)
    },
  }
  return {
    services: { wasm, getInputHandler: () => ih },
    ih,
    excluded,
    operations,
    inBlock: () => block,
    position: () => position,
    undo: () => doc.restoreSnapshot(undo.pop()!),
  }
}

const firstColumn = (table: Table) => gridOf(table).map((row) => row[0])

describe('deleting the rows or columns of a cell block', () => {
  it('takes every selected row, dragged down or up, in one undo step', () => {
    for (const [anchor, focus] of [
      [
        [1, 0],
        [5, 2],
      ],
      [
        [5, 2],
        [1, 0],
      ],
      // one column of the rows is enough, as for the menu command at the caret
      [
        [1, 1],
        [5, 1],
      ],
    ] as [number, number][][]) {
      const table = bodyTable(8, 3)
      const before = gridOf(table)
      const editor = editorAt(table, anchor, focus)
      expect(deleteCellBlockLines(editor.services, 'row')).toBe(true)
      expect(firstColumn(table)).toEqual(['r0c0', 'r6c0', 'r7c0'])
      expect(editor.operations).toHaveLength(1)
      expect(editor.operations[0].selectionBefore).toEqual({
        mode: 'cellBlock',
        state: { anchor, focus },
      })
      expect(editor.inBlock()).toBe(false)
      editor.undo()
      expect(gridOf(table)).toEqual(before)
    }
  })

  it('leaves the caret in a cell of the smaller table', () => {
    const table = bodyTable(8, 3)
    const editor = editorAt(table, [3, 1], [7, 1])
    deleteCellBlockLines(editor.services, 'row')
    // rows 3 to 7 were the last ones: the caret goes to the new last row, in its column
    const { cellIndex, cellPath } = editor.position()
    expect(JSON.parse(table.doc.getCellInfo(...table.at, cellIndex))).toMatchObject({
      row: 2,
      col: 1,
    })
    expect(cellPath[0].cellIndex).toBe(cellIndex)
  })

  it('takes every selected column', () => {
    const table = bodyTable(3, 6)
    const editor = editorAt(table, [0, 1], [2, 4])
    expect(deleteCellBlockLines(editor.services, 'col')).toBe(true)
    expect(gridOf(table)[0]).toEqual(['r0c0', 'r0c5'])
    expect(editor.operations).toHaveLength(1)
  })

  it('keeps the table when every row is selected, and says how to delete it', () => {
    const table = bodyTable(3, 2)
    const before = gridOf(table)
    const editor = editorAt(table, [0, 0], [2, 1])
    expect(deleteCellBlockLines(editor.services, 'row')).toBe(true)
    expect(editor.operations).toHaveLength(0)
    expect(gridOf(table)).toEqual(before)
    expect(editor.inBlock()).toBe(true)
  })

  it('leaves the command to the studio without a cell block', () => {
    const table = bodyTable(3, 2)
    const editor = editorAt(table, [0, 0], [1, 1])
    editor.ih.exitCellSelectionMode()
    expect(deleteCellBlockLines(editor.services, 'row')).toBe(false)
    expect(editor.operations).toHaveLength(0)
  })

  it('shortens a merged cell that runs past the block', () => {
    const table = bodyTable(6, 3)
    table.doc.mergeTableCells(...table.at, 0, 0, 3, 0)
    const editor = editorAt(table, [2, 1], [4, 2])
    expect(deleteCellBlockLines(editor.services, 'row')).toBe(true)
    const grid = gridOf(table)
    expect(grid.map((row) => row[1])).toEqual(['r0c1', 'r1c1', 'r5c1'])
    // rows 2 and 3 went from under the merged cell
    expect(grid[1][0]).toBe(grid[0][0])
    expect(grid[2][0]).toBe('r5c0')
  })

  /** A 6×2 table in the third cell of a 4×2 one. */
  function tableInCell() {
    const outer = bodyTable(4, 2)
    const [sec, ppi, ci] = outer.at
    const inCell = [{ controlIndex: ci, cellIndex: 2, cellParaIndex: 0 }]
    const made = JSON.parse(
      outer.doc.createTableInCellByPath(
        sec,
        ppi,
        JSON.stringify(inCell),
        0,
        JSON.stringify({ rowCount: 6, colCount: 2 }),
      ),
    )
    expect(made.ok).toBe(true)
    return { outer, path: made.cellPath as Step[] }
  }

  it('reaches a table inside a cell, and the outer table stays', () => {
    const { outer, path } = tableInCell()
    const [sec, ppi] = outer.at
    const outerBefore = JSON.parse(outer.doc.getTableDimensions(...outer.at))
    const editor = editorAt({ ...outer, path }, [1, 0], [3, 1])
    const services = nestedTableCommand('table:delete-row', editor.services)
    expect(services).toBeTruthy()
    expect(deleteCellBlockLines(services, 'row')).toBe(true)
    expect(editor.operations).toHaveLength(1)
    const dims = JSON.parse(outer.doc.getTableDimensionsByPath(sec, ppi, JSON.stringify(path)))
    expect(dims.rowCount).toBe(3)
    expect(JSON.parse(outer.doc.getTableDimensions(...outer.at))).toEqual(outerBefore)
  })

  it('splits a block in a table inside a cell too', () => {
    const { outer, path } = tableInCell()
    const [sec, ppi, ci] = outer.at
    const outerBefore = JSON.parse(outer.doc.getTableDimensions(...outer.at))
    const editor = editorAt({ ...outer, path }, [0, 0], [4, 1])
    const services = nestedTableCommand('table:cell-split', editor.services)
    const range = editor.ih.cursor.getSelectedCellRange()
    splitCellBlock(services.wasm, { sec, ppi, ci }, range, 2, 1, false)
    expect(
      JSON.parse(outer.doc.getTableDimensionsByPath(sec, ppi, JSON.stringify(path))),
    ).toMatchObject({ rowCount: 11, colCount: 2, cellCount: 22 })
    expect(JSON.parse(outer.doc.getTableDimensions(...outer.at))).toEqual(outerBefore)
  })
})

describe('the lines a cell block takes', () => {
  const box = (row: number, col: number, rowSpan = 1, colSpan = 1) => ({
    row,
    col,
    rowSpan,
    colSpan,
  })
  const range = (startRow: number, startCol: number, endRow: number, endCol: number) => ({
    startRow,
    startCol,
    endRow,
    endCol,
  })

  it('go on over a merged cell at its end, but not over a line with a cell outside the block', () => {
    // column 0: rows 0, 1, and 2-3 merged; column 1: four plain rows
    const boxes = [box(0, 0), box(1, 0), box(2, 0, 2), box(0, 1), box(1, 1), box(2, 1), box(3, 1)]
    expect(cellBlockLines(boxes, range(1, 0, 2, 0), 'row')).toEqual([1, 2, 3])
    expect(cellBlockLines(boxes, range(1, 0, 2, 1), 'row')).toEqual([1, 2])
    // the merged cell alone keeps the command's single row
    expect(cellBlockLines(boxes, range(2, 0, 2, 0), 'row')).toEqual([2])
  })

  it('leave out a line whose cells were all taken out with Ctrl+click', () => {
    const boxes = [0, 1, 2].flatMap((row) => [box(row, 0), box(row, 1)])
    const whole = range(0, 0, 2, 1)
    expect(cellBlockLines(boxes, whole, 'row', new Set(['1,0', '1,1']))).toEqual([0, 2])
    expect(cellBlockLines(boxes, whole, 'row', new Set(['1,0']))).toEqual([0, 1, 2])
  })
})

describe('splitting the cells of a block', () => {
  const split = (table: Table, range: Range, rows: number, cols: number) => {
    const [sec, ppi, ci] = table.at
    splitCellBlock(bridgeOf(table.doc), { sec, ppi, ci }, range, rows, cols, false)
  }
  const five = { startRow: 0, startCol: 0, endRow: 4, endCol: 2 }

  it('splits every column of several rows, not the rightmost alone', () => {
    for (const [rows, cols] of [
      [2, 1],
      [1, 2],
      [2, 2],
      [3, 2],
    ]) {
      const table = bodyTable(6, 3)
      split(table, five, rows, cols)
      const dims = JSON.parse(table.doc.getTableDimensions(...table.at))
      // 15 cells into rows × cols each, and the three below as they were
      expect(dims, `${rows}×${cols}`).toEqual({
        rowCount: 5 * rows + 1,
        colCount: 3 * cols,
        cellCount: 15 * rows * cols + 3,
      })
      const grid = gridOf(table)
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 3; c++) expect(grid[r * rows][c * cols]).toBe(`r${r}c${c}`)
      }
      expect(grid[5 * rows]).toEqual([0, 1, 2].flatMap((c) => Array(cols).fill(`r5c${c}`)))
    }
  })

  it('leaves the cells around the block whole', () => {
    const table = bodyTable(5, 4)
    split(table, { startRow: 1, startCol: 1, endRow: 3, endCol: 2 }, 2, 2)
    const dims = JSON.parse(table.doc.getTableDimensions(...table.at))
    expect(dims.cellCount).toBe(20 - 6 + 6 * 4)
    const grid = gridOf(table)
    expect(grid.map((row) => row[0])).toEqual([
      'r0c0',
      ...['r1c0', 'r1c0', 'r2c0', 'r2c0', 'r3c0', 'r3c0'],
      'r4c0',
    ])
  })

  it('does what the engine does for one row', () => {
    const ours = bodyTable(3, 3)
    const engine = bodyTable(3, 3)
    split(ours, { startRow: 1, startCol: 0, endRow: 1, endCol: 2 }, 2, 2)
    engine.doc.splitTableCellsInRange(...engine.at, 1, 0, 1, 2, 2, 2, false)
    expect(gridOf(ours)).toEqual(gridOf(engine))
  })

  it('stays split in the saved files', () => {
    const table = bodyTable(6, 3)
    split(table, five, 2, 1)
    const grid = gridOf(table)
    for (const bytes of [table.doc.exportHwp(), table.doc.exportHwpx()]) {
      expect(gridOf({ ...table, doc: new HwpDocument(bytes) })).toEqual(grid)
    }
  })
})

describe('the keys in a cell block', () => {
  const press = (key: string, mods: Record<string, boolean>, command: string | null) => {
    const dispatch = vi.fn(() => true)
    const exit = vi.fn()
    const ih = {
      cursor: {
        isInCellSelectionMode: () => true,
        isProtectedCellSelectionMode: () => false,
        exitCellSelectionMode: exit,
      },
      dispatcher: { isEnabled: () => true, dispatch },
    }
    const e = { key, code: key, preventDefault: vi.fn(), ...mods }
    const taken = hancomCellBlockKey(ih, e, () => command)
    expect(exit).not.toHaveBeenCalled()
    return { taken, dispatched: dispatch.mock.calls.map((call: unknown[]) => call[0]) }
  }

  it('Ctrl+Backspace deletes the rows, and Alt+Delete asks with the block kept', () => {
    expect(press('Backspace', { ctrlKey: true }, null)).toEqual({
      taken: true,
      dispatched: ['table:delete-row'],
    })
    expect(press('Delete', { altKey: true }, 'table:delete-row-col')).toEqual({
      taken: true,
      dispatched: ['table:delete-row-col'],
    })
    // Backspace alone still empties the cells, which the studio does
    expect(press('Backspace', {}, null)).toEqual({ taken: false, dispatched: [] })
  })
})

describe('the studio-cell-block-lines patch', () => {
  const { rhwp } = JSON.parse(
    readFileSync(join(import.meta.dirname, '../../../vendor/rhwp-core/package.json'), 'utf8'),
  )
  const file = join(
    import.meta.dirname,
    '../node_modules/.cache/rhwp-studio',
    rhwp.tag,
    'rhwp-studio/src/command/commands/table.ts',
  )

  it('is in the studio build', () => {
    expect(STUDIO_PATCHES).toContain('studio-cell-block-lines')
  })

  it.skipIf(!existsSync(file))(
    'hands the block to the module in the dialogs and both commands',
    () => {
      const source = STUDIO_PATCHES.filter((name) => patchTargets(name, file)).reduce(
        (code, name) => applyPatch(name, code),
        readFileSync(file, 'utf8'),
      )
      expect(source).toContain(
        `import { deleteCellBlockLines, splitCellBlock } from '${HANCOM_KEYS_MODULE}';`,
      )
      expect(source).toContain('if (deleteCellBlockLines(services, mode)) {')
      // both delete commands go through the function the block test is in
      expect(source).toContain("applyTableDeleteRowColumn(services, 'row');")
      expect(source).toContain("applyTableDeleteRowColumn(services, 'col');")
      expect(source).toContain(
        'splitCellBlock(wasm, { sec, ppi, ci }, range, nRows, mCols, equalHeight);',
      )
      expect(source).not.toContain('wasm.splitTableCellsInRange')
    },
  )
})
