import { describe, expect, it } from 'vitest'

import {
  applyPageSetupState,
  applyPrintAreas,
} from '@genoffice/xlsx-gateway/gateway/xlsx-page-setup'

import {
  createEditJournal,
  journalSize,
  recordPageSetup,
  recordStructuralOp,
  toSavePageSetupStates,
} from '../src/renderer/edit-journal'
import {
  computePageBoundaries,
  computePreviewLayout,
  effectivePageBreaks,
  planBreakDrag,
  planPrintAreaDrag,
  printablePagePt,
  resolvePreviewAreas,
  snapAxisBoundary,
  type PreviewAxisMetrics,
} from '../src/renderer/page-break-preview'
import {
  applyPageSetupUndoMutation,
  clonePageSetupState,
  PAGE_SETUP_UNDO_COMMAND_ID,
  pushPageSetupUndo,
  type PageSetupUndoParams,
} from '../src/renderer/page-setup-undo'
import { layoutSheetPrint, type PrintWorksheet } from '../src/renderer/print-html'
import { resolveEffectivePageSetup } from '../src/renderer/print-settings'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'

describe('printablePagePt', () => {
  it('defaults to A4 portrait with normal margins', () => {
    const page = printablePagePt({})
    expect(page.width).toBeCloseTo((8.27 - 1.4) * 72, 5)
    expect(page.height).toBeCloseTo((11.69 - 1.5) * 72, 5)
  })

  it('swaps the axes in landscape and honors paper/margin choices', () => {
    const page = printablePagePt({ paperSize: 1, orientation: 'landscape', margins: 'narrow' })
    expect(page.width).toBeCloseTo((11 - 0.5) * 72, 5)
    expect(page.height).toBeCloseTo((8.5 - 1.5) * 72, 5)
  })
})

describe('computePageBoundaries', () => {
  // 100px rows are 75pt scaled at 1; a 200pt page fits two rows.
  const rows100 = () => 100

  it('places automatic boundaries where the next row would overflow', () => {
    const boundaries = computePageBoundaries(rows100, 7, 200, 1, [])
    expect(boundaries).toEqual([
      { index: 2, manual: false },
      { index: 4, manual: false },
      { index: 6, manual: false },
    ])
  })

  it('manual breaks reset the accumulator and suppress the auto break there', () => {
    const boundaries = computePageBoundaries(rows100, 6, 200, 1, [1])
    expect(boundaries).toEqual([
      { index: 1, manual: true },
      { index: 3, manual: false },
      { index: 5, manual: false },
    ])
  })

  it('scale stretches page capacity and out-of-range manual ids are dropped', () => {
    expect(computePageBoundaries(rows100, 4, 200, 0.5, [0, 9])).toEqual([])
  })

  it('an oversized single row never yields a boundary at index 0', () => {
    expect(computePageBoundaries(() => 1000, 2, 200, 1, [])).toEqual([{ index: 1, manual: false }])
  })
})

function stateWith(
  setup: (state: LazyWorkbookState) => void,
  sessionId = 'sess-1',
): LazyWorkbookState {
  const state = {
    file: { sessionId, sheets: [{ id: 'sheet-1', name: 'Sheet1', rowCount: 60, columnCount: 10 }] },
    editJournal: createEditJournal(),
    sheetPageBreaks: new Map(),
    sheetFilePageSetups: new Map(),
  } as unknown as LazyWorkbookState
  setup(state)
  return state
}

describe('effectivePageBreaks', () => {
  it('is null before the sheet finishes indexing', () => {
    const state = stateWith(() => undefined)
    expect(effectivePageBreaks(state, 'sheet-1')).toBeNull()
  })

  it('prefers the journal set over the file set per axis', () => {
    const state = stateWith((current) => {
      current.sheetPageBreaks.set('sheet-1', { rowBreaks: [5], colBreaks: [2] })
      recordPageSetup(current.editJournal, 'sheet-1', { rowBreaks: [9] })
    })
    expect(effectivePageBreaks(state, 'sheet-1')).toEqual({ rowBreaks: [9], colBreaks: [2] })
  })

  it('shifts file breaks through structural ops and drops deleted ones', () => {
    const state = stateWith((current) => {
      current.sheetPageBreaks.set('sheet-1', { rowBreaks: [5, 10], colBreaks: [] })
      recordStructuralOp(
        current.editJournal,
        'sheet-1',
        { kind: 'remove-rows', index: 4, count: 3 },
        'Sheet1',
      )
    })
    // Row 5 fell inside the deleted band; row 10 shifts up by 3.
    expect(effectivePageBreaks(state, 'sheet-1')).toEqual({ rowBreaks: [7], colBreaks: [] })
  })
})

function fakePrintWorksheet(
  rows: number,
  columns: number,
  rowHeight: (row: number) => number,
  colWidth: (col: number) => number,
  hiddenRows: ReadonlySet<number> = new Set(),
  hiddenCols: ReadonlySet<number> = new Set(),
): PrintWorksheet {
  return {
    getLastRow: () => rows - 1,
    getLastColumn: () => columns - 1,
    getRowHeight: rowHeight,
    getColumnWidth: colWidth,
    getSheet: () => ({
      getRowVisible: (r) => !hiddenRows.has(r),
      getColVisible: (c) => !hiddenCols.has(c),
    }),
    getMergedRanges: () => [],
    getRange(r: number, c: number, numRows?: number, numCols?: number) {
      if (numRows !== undefined && numCols !== undefined) {
        return {
          getDisplayValues: () =>
            Array.from({ length: numRows }, (_, ri) =>
              Array.from({ length: numCols }, (_, ci) => `R${r + ri + 1}C${c + ci + 1}`),
            ),
          getValues: () =>
            Array.from({ length: numRows }, (_, ri) =>
              Array.from({ length: numCols }, (_, ci) => `R${r + ri + 1}C${c + ci + 1}`),
            ),
        }
      }
      return { getCellStyleData: () => null }
    },
  } as PrintWorksheet
}

describe('snapAxisBoundary', () => {
  it('snaps to the nearest variable-size boundary in both directions', () => {
    const heights = [20, 40, 20, 60, 20]
    const sizeOf = (i: number) => heights[i] ?? 20
    // Start at boundary 1 (between row 0 and row 1). Row 1 is 40px tall:
    // +19px stays at 1; +20px crosses midpoint -> snaps to 2 (+40px).
    expect(snapAxisBoundary(1, 19, sizeOf, 0, 5)).toEqual({ index: 1, offsetScenePx: 0 })
    expect(snapAxisBoundary(1, 20, sizeOf, 0, 5)).toEqual({ index: 2, offsetScenePx: 40 })
    expect(snapAxisBoundary(1, 55, sizeOf, 0, 5)).toEqual({ index: 3, offsetScenePx: 60 })
    // Backward: row 0 is 20px tall; -10px crosses midpoint -> snaps to 0 (-20px).
    expect(snapAxisBoundary(1, -10, sizeOf, 0, 5)).toEqual({ index: 0, offsetScenePx: -20 })
  })

  it('skips hidden 0px lines when preferVisibleIndex is true', () => {
    // Row 2 is hidden (0px) between visible row 1 (20px) and visible row 3 (20px).
    const heights = [20, 20, 0, 20, 20]
    const sizeOf = (i: number) => heights[i] ?? 20
    expect(snapAxisBoundary(1, 15, sizeOf, 0, 5, true)).toEqual({ index: 3, offsetScenePx: 20 })
    expect(snapAxisBoundary(4, -15, sizeOf, 0, 5, true)).toEqual({ index: 3, offsetScenePx: -20 })
    expect(snapAxisBoundary(4, -15, sizeOf, 0, 5, false)).toEqual({ index: 2, offsetScenePx: -20 })
  })
})

describe('computePreviewLayout parity with layoutSheetPrint', () => {
  it('matches layoutSheetPrint page breaks, print area, and hidden lines identically', () => {
    const hiddenRows = new Set([5, 6])
    const metrics: PreviewAxisMetrics = {
      rowHeightPx: (row) => (hiddenRows.has(row) ? 0 : 20),
      columnWidthPx: () => 100,
    }
    const setup = resolveEffectivePageSetup(
      { printArea: 'B2:I60', printHeadings: true, printTitles: '1:1' },
      null,
      null,
    )
    const breaks = { rowBreaks: [20], colBreaks: [5] }
    const areas = resolvePreviewAreas(
      setup,
      { rows: 60, columns: 10 },
      { maxRows: 100, maxColumns: 20 },
    )
    expect(areas).toEqual([{ startRow: 1, endRow: 59, startColumn: 1, endColumn: 8 }])

    const preview = computePreviewLayout(setup, breaks, areas, metrics)
    const printed = layoutSheetPrint(
      fakePrintWorksheet(
        60,
        10,
        () => 20,
        () => 100,
        hiddenRows,
      ),
      setup,
      'test',
      'Sheet1',
      new Map(),
      { visuals: [], css: '' },
      { breaks },
    )

    const previewPages = preview.areas[0]!.pages.map((p) => ({
      rowStart: p.startRow,
      rowEnd: p.endRow,
      colStart: p.startColumn,
      colEnd: p.endColumn,
    }))
    const printedPages = printed.pages.map((p) => ({
      rowStart: p.page.rowStart,
      rowEnd: p.page.rowEnd,
      colStart: p.page.colStart,
      colEnd: p.page.colEnd,
    }))
    expect(previewPages).toEqual(printedPages)
    expect(preview.areas[0]!.rowBoundaries.some((b) => b.index === 20 && b.manual)).toBe(true)
    expect(preview.areas[0]!.colBoundaries.some((b) => b.index === 5 && b.manual)).toBe(true)
  })
})

describe('planBreakDrag', () => {
  // 60 rows × 20px (=15pt); A4 portrait normal margins holds 48 rows at 100%.
  const uniformMetrics: PreviewAxisMetrics = {
    rowHeightPx: () => 20,
    columnWidthPx: () => 64,
  }
  const area = { startRow: 0, endRow: 59, startColumn: 0, endColumn: 5 }

  it('dragging an automatic break earlier inserts a manual break without changing scale', () => {
    const setup = resolveEffectivePageSetup({}, null, null)
    const breaks = { rowBreaks: [] as number[], colBreaks: [] as number[] }
    const layout = computePreviewLayout(setup, breaks, [area], uniformMetrics)
    const autoRow = layout.areas[0]!.rowBoundaries[0]!
    expect(autoRow).toEqual({ index: 48, manual: false })

    const plan = planBreakDrag({
      axis: 'row',
      sourceIndex: autoRow.index,
      isManual: false,
      targetIndex: 30,
      area,
      boundaries: layout.areas[0]!.rowBoundaries,
      setup,
      layout,
      currentBreaks: breaks,
      metrics: uniformMetrics,
    })
    expect(plan).not.toBeNull()
    expect(plan!.kind).toBe('moved')
    expect(plan!.patch).toEqual({ rowBreaks: [30] })
    expect(plan!.newScale).toBeUndefined()
    expect(plan!.effectiveBefore).toEqual({ rowBreaks: [] })
  })

  it('dragging an automatic break later inserts a manual break and scales down so print matches', () => {
    const setup = resolveEffectivePageSetup({}, null, null)
    const breaks = { rowBreaks: [] as number[], colBreaks: [] as number[] }
    const layout = computePreviewLayout(setup, breaks, [area], uniformMetrics)
    const autoRow = layout.areas[0]!.rowBoundaries[0]!
    expect(autoRow.index).toBe(48)

    const plan = planBreakDrag({
      axis: 'row',
      sourceIndex: 48,
      isManual: false,
      targetIndex: 55,
      area,
      boundaries: layout.areas[0]!.rowBoundaries,
      setup,
      layout,
      currentBreaks: breaks,
      metrics: uniformMetrics,
    })
    expect(plan).not.toBeNull()
    expect(plan!.kind).toBe('moved')
    expect(plan!.patch.rowBreaks).toEqual([55])
    expect(plan!.patch.fitToPage).toBe(false)
    expect(plan!.patch.scale).toBeGreaterThanOrEqual(10)
    expect(plan!.patch.scale).toBeLessThan(100)

    // Verify that print pagination honors the expanded page with NO stray auto break before 55.
    const nextSetup = resolveEffectivePageSetup(plan!.patch, null, null)
    const printed = layoutSheetPrint(
      fakePrintWorksheet(
        60,
        6,
        () => 20,
        () => 64,
      ),
      nextSetup,
      'book',
      'Sheet1',
      new Map(),
      { visuals: [], css: '' },
      { breaks: { rowBreaks: plan!.patch.rowBreaks ?? [], colBreaks: [] } },
    )
    expect(printed.pages.map((p) => [p.page.rowStart, p.page.rowEnd])).toEqual([
      [0, 54],
      [55, 59],
    ])
  })

  it('dragging a manual break moves it, and dragging it off the print area removes it', () => {
    const setup = resolveEffectivePageSetup({}, null, null)
    const breaks = { rowBreaks: [20], colBreaks: [] as number[] }
    const layout = computePreviewLayout(setup, breaks, [area], uniformMetrics)

    const moved = planBreakDrag({
      axis: 'row',
      sourceIndex: 20,
      isManual: true,
      targetIndex: 25,
      area,
      boundaries: layout.areas[0]!.rowBoundaries,
      setup,
      layout,
      currentBreaks: breaks,
      metrics: uniformMetrics,
    })
    expect(moved?.kind).toBe('moved')
    expect(moved?.patch).toEqual({ rowBreaks: [25] })

    const removedTop = planBreakDrag({
      axis: 'row',
      sourceIndex: 20,
      isManual: true,
      targetIndex: 0,
      area,
      boundaries: layout.areas[0]!.rowBoundaries,
      setup,
      layout,
      currentBreaks: breaks,
      metrics: uniformMetrics,
    })
    expect(removedTop?.kind).toBe('removed')
    expect(removedTop?.patch).toEqual({ rowBreaks: [] })

    const removedBottom = planBreakDrag({
      axis: 'row',
      sourceIndex: 20,
      isManual: true,
      targetIndex: 60,
      area,
      boundaries: layout.areas[0]!.rowBoundaries,
      setup,
      layout,
      currentBreaks: breaks,
      metrics: uniformMetrics,
    })
    expect(removedBottom?.kind).toBe('removed')
    expect(removedBottom?.patch).toEqual({ rowBreaks: [] })
  })

  it('dragging an automatic break off the far edge shrinks scale so all rows fit on one page', () => {
    const setup = resolveEffectivePageSetup({}, null, null)
    const breaks = { rowBreaks: [] as number[], colBreaks: [] as number[] }
    const layout = computePreviewLayout(setup, breaks, [area], uniformMetrics)

    const plan = planBreakDrag({
      axis: 'row',
      sourceIndex: 48,
      isManual: false,
      targetIndex: 60,
      area,
      boundaries: layout.areas[0]!.rowBoundaries,
      setup,
      layout,
      currentBreaks: breaks,
      metrics: uniformMetrics,
    })
    expect(plan?.kind).toBe('scaled')
    expect(plan?.patch.rowBreaks).toBeUndefined()
    expect(plan?.patch.fitToPage).toBe(false)
    expect(plan?.patch.scale).toBeLessThan(100)

    const nextSetup = resolveEffectivePageSetup(plan!.patch, null, null)
    const nextLayout = computePreviewLayout(nextSetup, breaks, [area], uniformMetrics)
    expect(nextLayout.areas[0]!.rowBoundaries).toEqual([])
  })

  it('dragging a break while fitToPage is active disables fitToPage and materializes scale', () => {
    const setup = resolveEffectivePageSetup(
      { fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
      null,
      null,
    )
    const breaks = { rowBreaks: [] as number[], colBreaks: [] as number[] }
    const layout = computePreviewLayout(setup, breaks, [area], uniformMetrics)
    expect(layout.areas[0]!.rowBoundaries[0]).toEqual({ index: 48, manual: false })

    const plan = planBreakDrag({
      axis: 'row',
      sourceIndex: 48,
      isManual: false,
      targetIndex: 35,
      area,
      boundaries: layout.areas[0]!.rowBoundaries,
      setup,
      layout,
      currentBreaks: breaks,
      metrics: uniformMetrics,
    })
    expect(plan?.kind).toBe('moved')
    expect(plan?.patch.fitToPage).toBe(false)
    expect(plan?.patch.scale).toBe(100)
    expect(plan?.patch.rowBreaks).toEqual([35])
    expect(plan?.effectiveBefore.fitToPage).toBe(true)
  })

  it('returns null when dragged back to its starting line', () => {
    const setup = resolveEffectivePageSetup({}, null, null)
    const breaks = { rowBreaks: [20], colBreaks: [] as number[] }
    const layout = computePreviewLayout(setup, breaks, [area], uniformMetrics)
    expect(
      planBreakDrag({
        axis: 'row',
        sourceIndex: 20,
        isManual: true,
        targetIndex: 20,
        area,
        boundaries: layout.areas[0]!.rowBoundaries,
        setup,
        layout,
        currentBreaks: breaks,
        metrics: uniformMetrics,
      }),
    ).toBeNull()
  })
})

describe('planPrintAreaDrag', () => {
  const baseArea = { startRow: 1, endRow: 19, startColumn: 1, endColumn: 5 }

  it('resizes each edge and corner and clamps within grid bounds', () => {
    const setup = resolveEffectivePageSetup({ printArea: 'B2:F20' }, null, null)

    const right = planPrintAreaDrag({
      area: baseArea,
      handle: 'right',
      targetColumnBoundary: 9,
      maxRow: 99,
      maxColumn: 25,
      setup,
    })
    expect(right?.areaA1).toBe('B2:I20')
    expect(right?.patch).toEqual({ printArea: 'B2:I20' })
    expect(right?.effectiveBefore).toEqual({ printArea: 'B2:F20' })

    const top = planPrintAreaDrag({
      area: baseArea,
      handle: 'top',
      targetRowBoundary: 0,
      maxRow: 99,
      maxColumn: 25,
      setup,
    })
    expect(top?.areaA1).toBe('B1:F20')

    // Diagonal SE corner shrinks both row and col; clamps so start <= end.
    const se = planPrintAreaDrag({
      area: baseArea,
      handle: 'se',
      targetRowBoundary: 0,
      targetColumnBoundary: 0,
      maxRow: 99,
      maxColumn: 25,
      setup,
    })
    expect(se?.areaA1).toBe('B2:B2')

    // Diagonal NW corner expands to A1.
    const nw = planPrintAreaDrag({
      area: baseArea,
      handle: 'nw',
      targetRowBoundary: 0,
      targetColumnBoundary: 0,
      maxRow: 99,
      maxColumn: 25,
      setup,
    })
    expect(nw?.areaA1).toBe('A1:F20')
  })

  it('records null effectiveBefore when resizing a sheet with no prior print area', () => {
    const setup = resolveEffectivePageSetup({}, null, null)
    const plan = planPrintAreaDrag({
      area: { startRow: 0, endRow: 29, startColumn: 0, endColumn: 7 },
      handle: 'bottom',
      targetRowBoundary: 20,
      maxRow: 99,
      maxColumn: 25,
      setup,
    })
    expect(plan?.areaA1).toBe('A1:H20')
    expect(plan?.effectiveBefore).toEqual({ printArea: null })
  })

  it('returns null when the bounds are unchanged', () => {
    const setup = resolveEffectivePageSetup({ printArea: 'B2:F20' }, null, null)
    expect(
      planPrintAreaDrag({
        area: baseArea,
        handle: 'bottom',
        targetRowBoundary: 20,
        maxRow: 99,
        maxColumn: 25,
        setup,
      }),
    ).toBeNull()
  })
})

describe('page-setup undo/redo and OOXML persistence', () => {
  it('undoes back to clean journal in the same session, redoes, and survives Save session swap', () => {
    const state = stateWith((current) => {
      current.sheetPageBreaks.set('sheet-1', { rowBreaks: [10], colBreaks: [] })
    }, 'sess-1')

    const priorEntry = state.editJournal.pageSetup.get('sheet-1')
    const journalBefore = priorEntry ? clonePageSetupState(priorEntry) : null
    const patch = { rowBreaks: [25], printArea: 'A1:F40' }
    const effectiveBefore = { rowBreaks: [10], printArea: null }
    recordPageSetup(state.editJournal, 'sheet-1', patch)
    expect(journalSize(state.editJournal)).toBe(1)

    // Register & push through Univer's command/undo services.
    const commands = new Map<string, (accessor: unknown, params?: PageSetupUndoParams) => boolean>()
    const undoStack: {
      unitID: string
      undoMutations: { id: string; params: PageSetupUndoParams }[]
      redoMutations: { id: string; params: PageSetupUndoParams }[]
    }[] = []
    const fakeRuntime = {
      univerAPI: { getActiveWorkbook: () => ({ getId: () => 'unit-1' }) },
      univer: {
        __getInjector: () => ({
          get: () => ({
            registerCommand: (cmd: {
              id: string
              handler: (accessor: unknown, params?: PageSetupUndoParams) => boolean
            }) => {
              commands.set(cmd.id, cmd.handler)
            },
            pushUndoRedo: (item: (typeof undoStack)[number]) => {
              undoStack.push(item)
            },
          }),
        }),
      },
    } as unknown as UniverRuntime

    let activeState = state
    pushPageSetupUndo(
      fakeRuntime,
      {
        sheetId: 'sheet-1',
        originSessionId: 'sess-1',
        journalBefore,
        effectiveBefore,
        after: patch,
      },
      (params) => applyPageSetupUndoMutation(activeState, params),
    )

    expect(undoStack).toHaveLength(1)
    const handler = commands.get(PAGE_SETUP_UNDO_COMMAND_ID)!
    expect(handler).toBeDefined()

    // Same-session undo removes the journal entry cleanly (dirty count -> 0).
    expect(handler(null, undoStack[0]!.undoMutations[0]!.params)).toBe(true)
    expect(journalSize(activeState.editJournal)).toBe(0)
    expect(effectivePageBreaks(activeState, 'sheet-1')).toEqual({ rowBreaks: [10], colBreaks: [] })

    // Redo restores both rowBreaks and printArea.
    expect(handler(null, undoStack[0]!.redoMutations[0]!.params)).toBe(true)
    expect(activeState.editJournal.pageSetup.get('sheet-1')).toEqual(patch)

    // Verify OOXML save serialization emits rowBreaks + Print_Area.
    const saveStates = toSavePageSetupStates(activeState.editJournal)
    expect(saveStates).toEqual([{ sheetId: 'sheet-1', rowBreaks: [25], printArea: 'A1:F40' }])
    const sheetXml = applyPageSetupState('<worksheet><sheetData/></worksheet>', {
      sheetName: 'Sheet1',
      ...saveStates[0]!,
    })
    expect(sheetXml).toContain(
      '<rowBreaks count="1" manualBreakCount="1"><brk id="25" max="16383" man="1"/></rowBreaks>',
    )
    const workbookXml = applyPrintAreas(
      '<workbook><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
      [{ sheetName: 'Sheet1', printArea: saveStates[0]!.printArea }],
    )
    expect(workbookXml).toContain(
      '<definedName name="_xlnm.Print_Area" localSheetId="0">\'Sheet1\'!$A$1:$F$40</definedName>',
    )

    // Simulate Save/reopen with a new sessionId; carried undo must still revert.
    activeState = stateWith((current) => {
      current.sheetPageBreaks.set('sheet-1', { rowBreaks: [25], colBreaks: [] })
    }, 'sess-2')
    expect(handler(null, undoStack[0]!.undoMutations[0]!.params)).toBe(true)
    expect(activeState.editJournal.pageSetup.get('sheet-1')).toEqual(effectiveBefore)
    expect(effectivePageBreaks(activeState, 'sheet-1')).toEqual({ rowBreaks: [10], colBreaks: [] })
  })
})
