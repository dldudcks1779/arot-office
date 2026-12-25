import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  hancomCellBlockKey,
  hancomCellKey,
  hancomCellShiftArrow,
} from '../studio-plugin/hancom-keys.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '..', '..', '..')

interface Pos {
  sectionIndex: number
  paragraphIndex: number
  charOffset: number
  parentParaIndex?: number
  controlIndex?: number
  cellIndex?: number
  cellParaIndex?: number
  cellPath?: Array<{ controlIndex: number; cellIndex: number; cellParaIndex: number }>
  isTextBox?: boolean
}

function keyEvent(init: Partial<KeyboardEvent> & { key: string }) {
  return {
    key: init.key,
    code: init.code ?? init.key,
    shiftKey: Boolean(init.shiftKey),
    ctrlKey: Boolean(init.ctrlKey),
    metaKey: Boolean(init.metaKey),
    altKey: Boolean(init.altKey),
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  }
}

interface FakeTableOpts {
  rows?: number
  cols?: number
  bboxes?: Array<{
    cellIdx: number
    row: number
    col: number
    rowSpan: number
    colSpan: number
    pageIndex?: number
    x?: number
    y?: number
    w?: number
    h?: number
  }>
  cellParas?: Record<number, number[]>
  formMode?: boolean
  isTextBoxLeaf?: boolean
  verticalCell?: boolean
}

function makeFakeIh(initialPos: Pos, opts: FakeTableOpts = {}) {
  const rows = opts.rows ?? 3
  const cols = opts.cols ?? 2
  const bboxes =
    opts.bboxes ??
    Array.from({ length: rows * cols }, (_, idx) => ({
      cellIdx: idx,
      row: Math.floor(idx / cols),
      col: idx % cols,
      rowSpan: 1,
      colSpan: 1,
    }))
  const cellParas = opts.cellParas ?? {}
  const paraLengths = (cellIdx: number) => cellParas[cellIdx] ?? [10]

  let position: Pos = { ...initialPos }
  let anchor: Pos | null = null
  let cellSelMode = false
  let cellPhase = 1
  let cellAnchor: { row: number; col: number } | null = null
  let cellFocus: { row: number; col: number } | null = null
  let cellCtx: {
    sec: number
    ppi: number
    ci: number
    rowCount: number
    colCount: number
    cellPath?: Pos['cellPath']
  } | null = null

  const findCellInfo = (cellIdx: number) => {
    const box = bboxes.find((b) => b.cellIdx === cellIdx)
    if (!box) throw new Error(`no cell ${cellIdx}`)
    return { row: box.row, col: box.col, rowSpan: box.rowSpan, colSpan: box.colSpan }
  }

  const wasm = {
    getCellInfo: (_sec: number, _ppi: number, _ci: number, cellIdx: number) =>
      findCellInfo(cellIdx),
    getCellInfoByPath: (_sec: number, _ppi: number, pathJson: string) => {
      const path = JSON.parse(pathJson) as Array<{ cellIndex: number }>
      return findCellInfo(path[path.length - 1].cellIndex)
    },
    getTableDimensions: () => ({ rowCount: rows, colCount: cols, cellCount: bboxes.length }),
    getTableDimensionsByPath: () => {
      if (opts.isTextBoxLeaf) throw new Error('not a table')
      return { rowCount: rows, colCount: cols, cellCount: bboxes.length }
    },
    getTableCellBboxes: () => bboxes,
    getTableCellBboxesByPath: () => bboxes,
    getCellParagraphCount: (_sec: number, _ppi: number, _ci: number, cellIdx: number) =>
      paraLengths(cellIdx).length,
    getCellParagraphCountByPath: (_sec: number, _ppi: number, pathJson: string) => {
      const path = JSON.parse(pathJson) as Array<{ cellIndex: number }>
      return paraLengths(path[path.length - 1].cellIndex).length
    },
    getCellParagraphLength: (
      _sec: number,
      _ppi: number,
      _ci: number,
      cellIdx: number,
      paraIdx: number,
    ) => paraLengths(cellIdx)[paraIdx] ?? 0,
    getCellParagraphLengthByPath: (_sec: number, _ppi: number, pathJson: string) => {
      const path = JSON.parse(pathJson) as Array<{ cellIndex: number; cellParaIndex: number }>
      const leaf = path[path.length - 1]
      return paraLengths(leaf.cellIndex)[leaf.cellParaIndex] ?? 0
    },
  }

  const cursor = {
    getPosition: () => ({ ...position }),
    getSelection: () => (anchor ? { anchor: { ...anchor }, focus: { ...position } } : null),
    setAnchor: () => {
      if (!anchor) anchor = { ...position }
    },
    clearSelection: vi.fn(() => {
      anchor = null
    }),
    moveTo: vi.fn((next: Pos) => {
      position = { ...next }
    }),
    isInCell: () => position.parentParaIndex !== undefined || (position.cellPath?.length ?? 0) > 0,
    isInVerticalCell: () => Boolean(opts.verticalCell),
    isInCellSelectionMode: () => cellSelMode,
    isProtectedCellSelectionMode: () => false,
    getCellSelectionPhase: () => cellPhase,
    getCellSelectionFocus: () => (cellFocus ? { ...cellFocus } : null),
    getSelectedCellRange: () =>
      cellSelMode && cellAnchor && cellFocus
        ? {
            startRow: Math.min(cellAnchor.row, cellFocus.row),
            startCol: Math.min(cellAnchor.col, cellFocus.col),
            endRow: Math.max(cellAnchor.row, cellFocus.row),
            endCol: Math.max(cellAnchor.col, cellFocus.col),
          }
        : null,
    getCellTableContext: () => cellCtx,
    enterCellSelectionMode: vi.fn(() => {
      if (position.parentParaIndex === undefined) return false
      const leafIdx = position.cellPath?.length
        ? position.cellPath[position.cellPath.length - 1].cellIndex
        : position.cellIndex!
      const info = findCellInfo(leafIdx)
      cellAnchor = { row: info.row, col: info.col }
      cellFocus = { row: info.row, col: info.col }
      cellCtx = {
        sec: position.sectionIndex,
        ppi: position.parentParaIndex,
        ci: position.controlIndex ?? 0,
        rowCount: rows,
        colCount: cols,
        cellPath: position.cellPath,
      }
      cellSelMode = true
      cellPhase = 1
      return true
    }),
    setCellSelectionAnchor: vi.fn((row: number, col: number) => {
      cellAnchor = { row, col }
      cellFocus = { row, col }
      cellPhase = 1
    }),
    advanceCellSelectionPhase: vi.fn(() => {
      if (cellPhase === 1) cellPhase = 2
      else if (cellPhase === 2) cellPhase = 3
    }),
    setCellSelectionFocus: vi.fn((row: number, col: number) => {
      cellFocus = { row, col }
    }),
    expandCellSelection: vi.fn((dr: number, dc: number) => {
      if (!cellFocus) return
      cellFocus = {
        row: Math.max(0, Math.min(rows - 1, cellFocus.row + dr)),
        col: Math.max(0, Math.min(cols - 1, cellFocus.col + dc)),
      }
    }),
    exitCellSelectionMode: vi.fn(() => {
      cellSelMode = false
      cellPhase = 1
      cellAnchor = null
      cellFocus = null
      cellCtx = null
    }),
    moveToCellByIndex: vi.fn(
      (
        sec: number,
        ppi: number,
        ci: number,
        cellPath: Pos['cellPath'],
        targetCellIdx: number,
        where: 'start' | 'end',
      ) => {
        const lens = paraLengths(targetCellIdx)
        const para = where === 'end' ? lens.length - 1 : 0
        const off = where === 'end' ? lens[para] : 0
        position = {
          sectionIndex: sec,
          paragraphIndex: para,
          charOffset: off,
          parentParaIndex: ppi,
          controlIndex: ci,
          cellIndex: targetCellIdx,
          cellParaIndex: para,
          ...(cellPath ? { cellPath } : {}),
        }
      },
    ),
    setPhaseForTest: (phase: number) => {
      cellPhase = phase
    },
    setPosForTest: (next: Pos) => {
      position = { ...next }
    },
    setAnchorForTest: (next: Pos | null) => {
      anchor = next ? { ...next } : null
    },
  }

  const ih: Record<string, any> = {
    wasm,
    cursor,
    isFormMode: () => Boolean(opts.formMode),
    caret: { hide: vi.fn() },
    fieldMarker: { hide: vi.fn() },
    selectionRenderer: { clear: vi.fn() },
    cellSelectionRenderer: { clear: vi.fn() },
    updateCaret: vi.fn(),
    updateSelection: vi.fn(),
    updateCellSelection: vi.fn(),
    eventBus: { emit: vi.fn() },
    dispatcher: {
      isEnabled: vi.fn(() => true),
      dispatch: vi.fn(),
    },
  }
  return ih
}

describe('hancomCellShiftArrow and shift-promoted cell block selection', () => {
  it('leaves body text Shift+ArrowDown untouched', () => {
    const start: Pos = { sectionIndex: 0, paragraphIndex: 0, charOffset: 2 }
    const ih = makeFakeIh(start)
    ih.cursor.setAnchor()
    ih.cursor.setPosForTest({ sectionIndex: 0, paragraphIndex: 1, charOffset: 2 })
    expect(hancomCellShiftArrow(ih, start, null, 1)).toBe(false)
    expect(ih.cursor.enterCellSelectionMode).not.toHaveBeenCalled()
  })

  it('keeps normal intra-cell selection when Shift+ArrowDown stays in the same cell', () => {
    const start: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 2,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
    }
    const ih = makeFakeIh(start, { cellParas: { 0: [12, 10] } })
    ih.cursor.setAnchor()
    ih.cursor.setPosForTest({ ...start, paragraphIndex: 1, cellParaIndex: 1, charOffset: 2 })
    expect(hancomCellShiftArrow(ih, start, null, 1)).toBe(false)
    expect(ih.cursor.isInCellSelectionMode()).toBe(false)
    expect(ih.cursor.getSelection()?.anchor.cellParaIndex).toBe(0)
    expect(ih.cursor.getPosition().cellParaIndex).toBe(1)
  })

  it('promotes to cell-block selection when Shift+ArrowDown crosses from last line into the cell below', () => {
    const start: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 2,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
    }
    const ih = makeFakeIh(start, { rows: 3, cols: 2 })
    ih.cursor.setAnchorForTest({ ...start, charOffset: 0 })
    // Simulate wasm.moveVertical(1) moving into Cell 2 (row 1, col 0)
    ih.cursor.setPosForTest({ ...start, cellIndex: 2, cellParaIndex: 0, charOffset: 2 })

    expect(hancomCellShiftArrow(ih, start, null, 1)).toBe(true)
    expect(ih.cursor.isInCellSelectionMode()).toBe(true)
    expect(ih.cursor.getCellSelectionPhase()).toBe(2)
    expect(ih.cursor.getSelectedCellRange()).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 1,
      endCol: 0,
    })
    expect(ih.caret.hide).toHaveBeenCalled()
    expect(ih.selectionRenderer.clear).toHaveBeenCalled()
    expect(ih.updateCellSelection).toHaveBeenCalled()
    expect(ih._ieumShiftCellSelection).toBe(true)
  })

  it('extends and shrinks shift-promoted cell block on repeated Shift+Arrow without resizing cells', () => {
    const start: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 0,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
    }
    const ih = makeFakeIh(start, { rows: 3, cols: 2 })
    ih.cursor.setAnchor()
    ih.cursor.setPosForTest({ ...start, cellIndex: 2 })
    expect(hancomCellShiftArrow(ih, start, null, 1)).toBe(true)

    // 2nd Shift+ArrowDown extends to row 2
    const down2 = keyEvent({ key: 'ArrowDown', shiftKey: true })
    expect(hancomCellBlockKey(ih, down2)).toBe(true)
    expect(down2.preventDefault).toHaveBeenCalled()
    expect(ih.dispatcher.dispatch).not.toHaveBeenCalled()
    expect(ih.cursor.getSelectedCellRange()).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 2,
      endCol: 0,
    })

    // 3rd Shift+ArrowDown stays clamped at bottom row (row 2)
    const down3 = keyEvent({ key: 'ArrowDown', shiftKey: true })
    expect(hancomCellBlockKey(ih, down3)).toBe(true)
    expect(ih.cursor.getSelectedCellRange()).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 2,
      endCol: 0,
    })

    // Shift+ArrowRight expands to col 1
    const right = keyEvent({ key: 'ArrowRight', shiftKey: true })
    expect(hancomCellBlockKey(ih, right)).toBe(true)
    expect(ih.cursor.getSelectedCellRange()).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 2,
      endCol: 1,
    })

    // Shift+ArrowUp shrinks back to row 1
    const up = keyEvent({ key: 'ArrowUp', shiftKey: true })
    expect(hancomCellBlockKey(ih, up)).toBe(true)
    expect(ih.cursor.getSelectedCellRange()).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 1,
      endCol: 1,
    })
  })

  it('steps cleanly across merged cells during Shift+Arrow expansion', () => {
    // 4x1 table where rows 1..2 are merged into a single cell (rowSpan: 2)
    const bboxes = [
      { cellIdx: 0, row: 0, col: 0, rowSpan: 1, colSpan: 1 },
      { cellIdx: 1, row: 1, col: 0, rowSpan: 2, colSpan: 1 },
      { cellIdx: 2, row: 3, col: 0, rowSpan: 1, colSpan: 1 },
    ]
    const start: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 0,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
    }
    const ih = makeFakeIh(start, { rows: 4, cols: 1, bboxes })
    ih.cursor.setAnchor()
    ih.cursor.setPosForTest({ ...start, cellIndex: 1 })
    expect(hancomCellShiftArrow(ih, start, null, 1)).toBe(true)
    expect(ih.cursor.getSelectedCellRange()).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 1,
      endCol: 0,
    })

    // Next Shift+ArrowDown skips past the 2-row merged cell directly to row 3
    const down = keyEvent({ key: 'ArrowDown', shiftKey: true })
    expect(hancomCellBlockKey(ih, down)).toBe(true)
    expect(ih.cursor.getSelectedCellRange()).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 3,
      endCol: 0,
    })
  })

  it('exits shift-promoted cell block to focus cell on plain arrow key', () => {
    const start: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 0,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
    }
    const ih = makeFakeIh(start, { rows: 3, cols: 2, cellParas: { 2: [8] } })
    ih.cursor.setAnchor()
    ih.cursor.setPosForTest({ ...start, cellIndex: 2 })
    expect(hancomCellShiftArrow(ih, start, null, 1)).toBe(true)

    const plainDown = keyEvent({ key: 'ArrowDown' })
    expect(hancomCellBlockKey(ih, plainDown)).toBe(true)
    expect(plainDown.preventDefault).toHaveBeenCalled()
    expect(ih.cursor.isInCellSelectionMode()).toBe(false)
    expect(ih._ieumShiftCellSelection).toBe(false)
    expect(ih.cursor.moveToCellByIndex).toHaveBeenCalledWith(0, 1, 0, undefined, 2, 'end')
    expect(ih.updateCaret).toHaveBeenCalled()
  })

  it('preserves Hancom F5 cell-border resize on Shift+Arrow and resets shift flag on F5 or mouse drag', () => {
    const start: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 0,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
    }
    const ih = makeFakeIh(start, { rows: 2, cols: 2 })
    // Explicit F5 cell selection -> Shift+Arrow resizes
    ih.cursor.enterCellSelectionMode()
    const resizeEv = keyEvent({ key: 'ArrowRight', shiftKey: true })
    expect(hancomCellBlockKey(ih, resizeEv)).toBe(true)
    expect(ih.dispatcher.dispatch).toHaveBeenCalledWith('ieum:table-cell-resize', {
      direction: 'right',
    })

    // Shift-promoted block, then user presses F5 -> shift flag clears
    ih.cursor.exitCellSelectionMode()
    ih.dispatcher.dispatch.mockClear()
    ih.cursor.setAnchor()
    ih.cursor.setPosForTest({ ...start, cellIndex: 2 })
    expect(hancomCellShiftArrow(ih, start, null, 1)).toBe(true)
    expect(ih._ieumShiftCellSelection).toBe(true)

    const f5 = keyEvent({ key: 'F5' })
    expect(hancomCellBlockKey(ih, f5)).toBe(false)
    expect(ih._ieumShiftCellSelection).toBe(false)

    // After F5 cleared the flag, Shift+Arrow resizes again
    const resizeAfterF5 = keyEvent({ key: 'ArrowDown', shiftKey: true })
    expect(hancomCellBlockKey(ih, resizeAfterF5)).toBe(true)
    expect(ih.dispatcher.dispatch).toHaveBeenCalledWith('ieum:table-cell-resize', {
      direction: 'down',
    })
  })

  it('clears the shift-promoted flag when F7/F8 or F3 explicitly switches the cell block', () => {
    const start: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 0,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
    }
    const ih = makeFakeIh(start, { rows: 2, cols: 2 })
    ih.cursor.setAnchor()
    ih.cursor.setPosForTest({ ...start, cellIndex: 2 })
    expect(hancomCellShiftArrow(ih, start, null, 1)).toBe(true)
    expect(ih._ieumShiftCellSelection).toBe(true)

    expect(hancomCellKey(ih, keyEvent({ key: 'F7' }))).toBe(true)
    expect(ih._ieumShiftCellSelection).toBe(false)

    const resize = keyEvent({ key: 'ArrowRight', shiftKey: true })
    expect(hancomCellBlockKey(ih, resize)).toBe(true)
    expect(ih.dispatcher.dispatch).toHaveBeenCalledWith('ieum:table-cell-resize', {
      direction: 'right',
    })
  })

  it('clamps to end of anchor cell instead of escaping below table on last row Shift+ArrowDown', () => {
    const start: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 3,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 4,
      cellParaIndex: 0,
    }
    const ih = makeFakeIh(start, { rows: 3, cols: 2, cellParas: { 4: [10, 7] } })
    ih.cursor.setAnchorForTest({ ...start, charOffset: 0 })
    // Simulate wasm.moveVertical(1) escaping out of the table into body paragraph 2
    ih.cursor.setPosForTest({ sectionIndex: 0, paragraphIndex: 2, charOffset: 3 })

    expect(hancomCellShiftArrow(ih, start, null, 1)).toBe(true)
    expect(ih.cursor.isInCellSelectionMode()).toBe(false)
    expect(ih.cursor.getPosition()).toEqual({
      sectionIndex: 0,
      paragraphIndex: 1,
      charOffset: 7,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 4,
      cellParaIndex: 1,
    })
    expect(ih.cursor.getSelection()?.anchor.charOffset).toBe(0)
    expect(ih.updateCaret).toHaveBeenCalled()
    expect(ih.updateSelection).toHaveBeenCalled()
  })

  it('clamps to start of anchor cell instead of escaping above table on first row Shift+ArrowUp', () => {
    const start: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 5,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
    }
    const ih = makeFakeIh(start, { rows: 3, cols: 2, cellParas: { 0: [10] } })
    ih.cursor.setAnchorForTest({ ...start, charOffset: 8 })
    // Simulate wasm.moveVertical(-1) escaping into body paragraph above the table
    ih.cursor.setPosForTest({ sectionIndex: 0, paragraphIndex: 0, charOffset: 5 })

    expect(hancomCellShiftArrow(ih, start, null, -1)).toBe(true)
    expect(ih.cursor.getPosition()).toEqual({
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 0,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
    })
    expect(ih.cursor.getSelection()?.anchor.charOffset).toBe(8)
  })

  it('extends to cell end when moveVerticalByPath stays stuck on nested table last row', () => {
    const path = [
      { controlIndex: 0, cellIndex: 0, cellParaIndex: 0 },
      { controlIndex: 0, cellIndex: 2, cellParaIndex: 0 },
    ]
    const start: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 2,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 2,
      cellParaIndex: 0,
      cellPath: path,
    }
    const ih = makeFakeIh(start, { rows: 2, cols: 2, cellParas: { 2: [9] } })
    ih.cursor.setAnchorForTest({ ...start, charOffset: 0 })
    // Simulate moveVerticalByPath returning the exact same position on the last row
    ih.cursor.setPosForTest({ ...start })

    expect(hancomCellShiftArrow(ih, start, null, 1)).toBe(true)
    expect(ih.cursor.getPosition().charOffset).toBe(9)
    expect(ih.cursor.getPosition().cellPath).toEqual(path)
  })

  it('prevents diagonal row wrap on horizontal Shift+ArrowRight at rightmost column', () => {
    const start: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 10,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 1,
      cellParaIndex: 0,
    }
    const ih = makeFakeIh(start, { rows: 2, cols: 2, cellParas: { 1: [10] } })
    ih.cursor.setAnchorForTest({ ...start, charOffset: 4 })
    // Simulate moveToCellNext wrapping from (0,1) to (1,0)
    ih.cursor.setPosForTest({ ...start, cellIndex: 2, charOffset: 0 })

    expect(hancomCellShiftArrow(ih, start, 1, null)).toBe(true)
    expect(ih.cursor.isInCellSelectionMode()).toBe(false)
    expect(ih.cursor.getPosition().cellIndex).toBe(1)
    expect(ih.cursor.getPosition().charOffset).toBe(10)
  })

  it('clamps inside the editable cell in form mode and inside plain text boxes', () => {
    const cellPos: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 2,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
    }
    const formIh = makeFakeIh(cellPos, { rows: 2, cols: 2, cellParas: { 0: [6] }, formMode: true })
    formIh.cursor.setAnchorForTest({ ...cellPos, charOffset: 0 })
    formIh.cursor.setPosForTest({ ...cellPos, cellIndex: 2, charOffset: 2 })
    expect(hancomCellShiftArrow(formIh, cellPos, null, 1)).toBe(true)
    expect(formIh.cursor.isInCellSelectionMode()).toBe(false)
    expect(formIh.cursor.getPosition().cellIndex).toBe(0)
    expect(formIh.cursor.getPosition().charOffset).toBe(6)

    const tbPos: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 2,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
      isTextBox: true,
    }
    const tbIh = makeFakeIh(tbPos, { cellParas: { 0: [11] }, isTextBoxLeaf: true })
    tbIh.cursor.setAnchorForTest({ ...tbPos, charOffset: 0 })
    tbIh.cursor.setPosForTest({ sectionIndex: 0, paragraphIndex: 2, charOffset: 0 })
    expect(hancomCellShiftArrow(tbIh, tbPos, null, 1)).toBe(true)
    expect(tbIh.cursor.isInCellSelectionMode()).toBe(false)
    expect(tbIh.cursor.getPosition().isTextBox).toBe(true)
    expect(tbIh.cursor.getPosition().charOffset).toBe(11)
  })
})

describe('real @rhwp/core WASM table Shift+ArrowDown/Up integration', () => {
  async function loadWasmDoc() {
    const coreDir = join(REPO, 'vendor', 'rhwp-core')
    const rhwp = await import('file:///' + join(coreDir, 'rhwp.js').replaceAll('\\', '/'))
    rhwp.initSync({ module: readFileSync(join(coreDir, 'rhwp_bg.wasm')) })
    const blankBytes = readFileSync(join(HERE, '..', 'src', 'renderer', 'assets', 'blank.hwp'))
    const doc = new rhwp.HwpDocument(blankBytes)
    doc.insertText(0, 0, 0, 'Before table')
    doc.splitParagraph(0, 0, 12)
    doc.createTable(0, 1, 0, 3, 2)
    doc.splitParagraph(0, 1, doc.getParagraphLength(0, 1))
    doc.insertText(0, 2, 0, 'After table')
    // Cell 0 (r0,c0): long Korean text wrapping across 3 lines
    doc.insertTextInCell(
      0,
      1,
      0,
      0,
      0,
      0,
      '가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라마바사아자차카타파하',
    )
    // Cell 1 (r0,c1): single line
    doc.insertTextInCell(0, 1, 0, 1, 0, 0, 'Row0Col1')
    // Cell 2 (r1,c0): single line
    doc.insertTextInCell(0, 1, 0, 2, 0, 0, 'Row1Col0')
    // Cell 4 (r2,c0, last row): single line
    doc.insertTextInCell(0, 1, 0, 4, 0, 0, 'Row2Col0')
    doc.pageCount()
    return doc
  }

  function bridgeFromDoc(doc: any) {
    return {
      getCellInfo: (sec: number, ppi: number, ci: number, cei: number) =>
        JSON.parse(doc.getCellInfo(sec, ppi, ci, cei)),
      getCellInfoByPath: (sec: number, ppi: number, pathJson: string) =>
        JSON.parse(doc.getCellInfoByPath(sec, ppi, pathJson)),
      getTableDimensions: (sec: number, ppi: number, ci: number) =>
        JSON.parse(doc.getTableDimensions(sec, ppi, ci)),
      getTableDimensionsByPath: (sec: number, ppi: number, pathJson: string) =>
        JSON.parse(doc.getTableDimensionsByPath(sec, ppi, pathJson)),
      getTableCellBboxes: (sec: number, ppi: number, ci: number) =>
        JSON.parse(doc.getTableCellBboxes(sec, ppi, ci)),
      getTableCellBboxesByPath: (sec: number, ppi: number, pathJson: string) =>
        JSON.parse(doc.getTableCellBboxesByPath(sec, ppi, pathJson)),
      getCellParagraphCount: (sec: number, ppi: number, ci: number, cei: number) =>
        doc.getCellParagraphCount(sec, ppi, ci, cei),
      getCellParagraphCountByPath: (sec: number, ppi: number, pathJson: string) =>
        doc.getCellParagraphCountByPath(sec, ppi, pathJson),
      getCellParagraphLength: (sec: number, ppi: number, ci: number, cei: number, cpi: number) =>
        doc.getCellParagraphLength(sec, ppi, ci, cei, cpi),
      getCellParagraphLengthByPath: (sec: number, ppi: number, pathJson: string) =>
        doc.getCellParagraphLengthByPath(sec, ppi, pathJson),
      moveVertical: (pos: Pos, delta: number): Pos => {
        const res = JSON.parse(
          doc.moveVertical(
            pos.sectionIndex,
            pos.paragraphIndex,
            pos.charOffset,
            delta,
            -1,
            pos.parentParaIndex ?? 0xffffffff,
            pos.controlIndex ?? 0xffffffff,
            pos.cellIndex ?? 0xffffffff,
            pos.cellParaIndex ?? 0xffffffff,
          ),
        )
        return {
          sectionIndex: res.sectionIndex,
          paragraphIndex: res.paragraphIndex,
          charOffset: res.charOffset,
          ...(res.parentParaIndex !== undefined ? { parentParaIndex: res.parentParaIndex } : {}),
          ...(res.controlIndex !== undefined ? { controlIndex: res.controlIndex } : {}),
          ...(res.cellIndex !== undefined ? { cellIndex: res.cellIndex } : {}),
          ...(res.cellParaIndex !== undefined ? { cellParaIndex: res.cellParaIndex } : {}),
        }
      },
    }
  }

  it('extends line-by-line inside a wrapped cell, then promotes to cell block, then clamps at table bottom', async () => {
    const doc = await loadWasmDoc()
    const bridge = bridgeFromDoc(doc)
    const start: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 2,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
    }
    const ih = makeFakeIh(start, { rows: 3, cols: 2 })
    ih.wasm = bridge

    const pressShiftDown = () => {
      const ev = keyEvent({ key: 'ArrowDown', shiftKey: true })
      if (hancomCellBlockKey(ih, ev)) return
      const before = ih.cursor.getPosition()
      ih.cursor.setAnchor()
      ih.cursor.setPosForTest(bridge.moveVertical(before, 1))
      hancomCellShiftArrow(ih, before, null, 1)
    }

    // Start with the first two characters selected in line 0 of Cell 0
    ih.cursor.setAnchorForTest({ ...start, charOffset: 0 })

    // Press 1: line 0 -> line 1 (still inside Cell 0)
    pressShiftDown()
    expect(ih.cursor.isInCellSelectionMode()).toBe(false)
    expect(ih.cursor.getPosition().cellIndex).toBe(0)
    expect(ih.cursor.getPosition().charOffset).toBeGreaterThan(15)

    // Press 2: line 1 -> line 2 (still inside Cell 0)
    const line1Offset = ih.cursor.getPosition().charOffset
    pressShiftDown()
    expect(ih.cursor.isInCellSelectionMode()).toBe(false)
    expect(ih.cursor.getPosition().cellIndex).toBe(0)
    expect(ih.cursor.getPosition().charOffset).toBeGreaterThan(line1Offset)

    // Press 3: line 2 (last line) -> promotes to cell block (0,0)..(1,0)
    pressShiftDown()
    expect(ih.cursor.isInCellSelectionMode()).toBe(true)
    expect(ih.cursor.getSelectedCellRange()).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 1,
      endCol: 0,
    })

    // Press 4: extends cell block to (0,0)..(2,0)
    pressShiftDown()
    expect(ih.cursor.getSelectedCellRange()).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 2,
      endCol: 0,
    })

    // Press 5: stays clamped at bottom row (0,0)..(2,0) without escaping below table
    pressShiftDown()
    expect(ih.cursor.isInCellSelectionMode()).toBe(true)
    expect(ih.cursor.getSelectedCellRange()).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 2,
      endCol: 0,
    })
  })

  it('selects to cell end on last row Shift+ArrowDown instead of jumping below the table', async () => {
    const doc = await loadWasmDoc()
    const bridge = bridgeFromDoc(doc)
    const lastRowStart: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 4,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 4,
      cellParaIndex: 0,
    }
    const ih = makeFakeIh(lastRowStart, { rows: 3, cols: 2 })
    ih.wasm = bridge
    // User selected "Row2" (0..4) inside "Row2Col0" in the last row
    ih.cursor.setAnchorForTest({ ...lastRowStart, charOffset: 0 })

    // Verify raw WASM moveVertical(1) would indeed jump out of the table into body para 2
    const rawMoved = bridge.moveVertical(lastRowStart, 1)
    expect(rawMoved.parentParaIndex).toBeUndefined()
    expect(rawMoved.paragraphIndex).toBe(2)

    // With hancomCellShiftArrow, selection clamps to end of cell 4 ("Row2Col0")
    ih.cursor.setPosForTest(rawMoved)
    expect(hancomCellShiftArrow(ih, lastRowStart, null, 1)).toBe(true)
    expect(ih.cursor.isInCellSelectionMode()).toBe(false)
    expect(ih.cursor.getPosition().parentParaIndex).toBe(1)
    expect(ih.cursor.getPosition().cellIndex).toBe(4)
    expect(ih.cursor.getPosition().charOffset).toBe(8)
    expect(ih.cursor.getSelection()?.anchor.charOffset).toBe(0)
  })

  it('selects to cell start on first row Shift+ArrowUp instead of jumping above the table', async () => {
    const doc = await loadWasmDoc()
    const bridge = bridgeFromDoc(doc)
    const firstRowStart: Pos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 4,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 1,
      cellParaIndex: 0,
    }
    const ih = makeFakeIh(firstRowStart, { rows: 3, cols: 2 })
    ih.wasm = bridge
    ih.cursor.setAnchorForTest({ ...firstRowStart, charOffset: 8 })

    const rawMoved = bridge.moveVertical(firstRowStart, -1)
    expect(rawMoved.parentParaIndex).toBeUndefined()

    ih.cursor.setPosForTest(rawMoved)
    expect(hancomCellShiftArrow(ih, firstRowStart, null, -1)).toBe(true)
    expect(ih.cursor.getPosition().parentParaIndex).toBe(1)
    expect(ih.cursor.getPosition().cellIndex).toBe(1)
    expect(ih.cursor.getPosition().charOffset).toBe(0)
    expect(ih.cursor.getSelection()?.anchor.charOffset).toBe(8)
  })
})
