import { afterEach, describe, expect, it, vi } from 'vitest'
import { InMemoryWorkbookAdapter } from '@genoffice/xlsx-gateway/domain/in-memory-workbook'
import type { WorkbookSnapshot } from '@genoffice/xlsx-gateway/domain/workbook.types'
import { CellValueType } from '@univerjs/core'

import {
  isLiveSheetEmpty,
  readLiveRangeValues,
  reconcileAdapterFromUniver,
} from '../src/renderer/demo-sync'
import {
  getActiveSheetInfo,
  readCells,
  readSheetFeatures,
  type WorkbookReadContext,
} from '../src/renderer/ai/workbook-readers'
import { findWorkbookCells } from '../src/renderer/ai/workbook-search'
import { patchUniverFromPlan, syncUniver } from '../src/renderer/univer-sync'
import {
  handleInsertChart,
  insertDemoAiChartVisual,
  type VisualActionContext,
} from '../src/renderer/visual-actions'
import type { UniverRuntime } from '../src/renderer/univer-state'
import { parseAddress, parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'

interface MockCell {
  v?: string | number | boolean | null
  f?: string | null
  t?: CellValueType
  s?: Record<string, unknown> | string
  display?: string | number | boolean | null
  bold?: boolean
}

interface MockSheetData {
  id: string
  name: string
  cells: Map<string, MockCell>
  merges?: string[]
  floatDoms?: unknown[]
  images?: unknown[]
}

function createMockUniver(
  initialSheets: MockSheetData[],
  options: {
    activeSheetId?: string
    activeRange?: string
    definedNames?: Array<{ name: string; ref: string }>
  } = {},
) {
  const sheets = [...initialSheets]
  let activeId = options.activeSheetId ?? sheets[0]?.id ?? ''
  const setValueCalls: Array<{ sheetId: string; address: string; value: unknown }> = []
  const setFormulaCalls: Array<{ sheetId: string; address: string; formula: string }> = []
  const clearCalls: Array<{ sheetId: string; address: string }> = []
  const setNameCalls: Array<{ sheetId: string; name: string }> = []
  const formatCalls: Array<{ sheetId: string; range: string; op: string; arg: unknown }> = []

  function cellKey(row: number, col: number): string {
    return `${row}:${col}`
  }

  function makeRange(sheet: MockSheetData, rangeText: string) {
    const clean = rangeText.toUpperCase().replace(/\$/g, '')
    const isSingle = !clean.includes(':')
    const bounds = parseRange(isSingle ? `${clean}:${clean}` : clean)
    const key = cellKey(bounds.startRow, bounds.startColumn)

    return {
      getRow: () => bounds.startRow,
      getColumn: () => bounds.startColumn,
      getWidth: () => bounds.endColumn - bounds.startColumn + 1,
      getHeight: () => bounds.endRow - bounds.startRow + 1,
      getA1Notation: () => clean,
      getFormula: () => sheet.cells.get(key)?.f ?? '',
      getValue: () => {
        const cell = sheet.cells.get(key)
        if (!cell) return null
        if (cell.display !== undefined) return cell.display
        return cell.v ?? null
      },
      getCellDatas: () => {
        const rows: Array<Array<MockCell | null>> = []
        for (let r = bounds.startRow; r <= bounds.endRow; r += 1) {
          const line: Array<MockCell | null> = []
          for (let c = bounds.startColumn; c <= bounds.endColumn; c += 1) {
            line.push(sheet.cells.get(cellKey(r, c)) ?? null)
          }
          rows.push(line)
        }
        return rows
      },
      getRawValues: () => {
        const rows: Array<Array<string | number | boolean | null>> = []
        for (let r = bounds.startRow; r <= bounds.endRow; r += 1) {
          const line: Array<string | number | boolean | null> = []
          for (let c = bounds.startColumn; c <= bounds.endColumn; c += 1) {
            const cell = sheet.cells.get(cellKey(r, c))
            line.push(cell?.v ?? null)
          }
          rows.push(line)
        }
        return rows
      },
      getValues: () => {
        const rows: Array<Array<string | number | boolean | null>> = []
        for (let r = bounds.startRow; r <= bounds.endRow; r += 1) {
          const line: Array<string | number | boolean | null> = []
          for (let c = bounds.startColumn; c <= bounds.endColumn; c += 1) {
            const cell = sheet.cells.get(cellKey(r, c))
            if (!cell) {
              line.push(null)
            } else {
              line.push(cell.display !== undefined ? cell.display : (cell.v ?? null))
            }
          }
          rows.push(line)
        }
        return rows
      },
      setValue: (value: unknown) => {
        setValueCalls.push({ sheetId: sheet.id, address: clean, value })
        if (typeof value === 'object' && value !== null) return
        sheet.cells.set(key, {
          ...(sheet.cells.get(key) ?? {}),
          v: value as string | number | boolean | null,
          f: null,
        })
      },
      setFormula: (formula: string) => {
        setFormulaCalls.push({ sheetId: sheet.id, address: clean, formula })
        sheet.cells.set(key, {
          ...(sheet.cells.get(key) ?? {}),
          f: formula,
        })
      },
      clearContent: () => {
        clearCalls.push({ sheetId: sheet.id, address: clean })
        sheet.cells.delete(key)
      },
      setFontWeight: (weight: string | null) => {
        formatCalls.push({ sheetId: sheet.id, range: clean, op: 'bold', arg: weight })
      },
      setFontStyle: (style: string | null) => {
        formatCalls.push({ sheetId: sheet.id, range: clean, op: 'italic', arg: style })
      },
      setBackground: (color: string | null) => {
        formatCalls.push({ sheetId: sheet.id, range: clean, op: 'fill', arg: color })
      },
      setFontColor: (color: string | null) => {
        formatCalls.push({ sheetId: sheet.id, range: clean, op: 'fontColor', arg: color })
      },
      setNumberFormat: (fmt: string) => {
        formatCalls.push({ sheetId: sheet.id, range: clean, op: 'numfmt', arg: fmt })
      },
    }
  }

  function wrapSheet(sheet: MockSheetData) {
    return {
      getSheetId: () => sheet.id,
      getSheetName: () => sheet.name,
      setName: (name: string) => {
        setNameCalls.push({ sheetId: sheet.id, name })
        sheet.name = name
      },
      getRange: (address: string) => makeRange(sheet, address),
      getMergedRanges: () => (sheet.merges ?? []).map((a1) => ({ getA1Notation: () => a1 })),
      getAllFloatDoms: () => sheet.floatDoms ?? [],
      getImages: () => sheet.images ?? [],
      getFreeze: () => ({ xSplit: 0, ySplit: 0 }),
      getFilter: () => null,
      getConditionalFormattingRules: () => [],
      getDataValidations: () => [],
      getNotes: () => [],
      getSheet: () => ({
        getCellMatrix: () => ({
          forValue: (cb: (row: number, col: number, cell: MockCell | null) => unknown) => {
            for (const [k, cell] of sheet.cells.entries()) {
              const [rStr, cStr] = k.split(':')
              const cont = cb(Number(rStr), Number(cStr), cell)
              if (cont === false) break
            }
          },
        }),
      }),
    }
  }

  const workbook = {
    getId: () => 'new-workbook',
    getSheets: () => sheets.map(wrapSheet),
    getActiveSheet: () => {
      const target = sheets.find((s) => s.id === activeId) ?? sheets[0]
      return target ? wrapSheet(target) : null
    },
    getSheetBySheetId: (id: string) => {
      const found = sheets.find((s) => s.id === id)
      return found ? wrapSheet(found) : null
    },
    getActiveRange: () => {
      const target = sheets.find((s) => s.id === activeId) ?? sheets[0]
      if (!target || !options.activeRange) return null
      return makeRange(target, options.activeRange)
    },
    getDefinedNames: () =>
      (options.definedNames ?? []).map((entry) => ({
        getName: () => entry.name,
        getFormulaOrRefString: () => entry.ref,
      })),
  }

  const runtime = {
    univerAPI: {
      getActiveWorkbook: () => workbook,
    },
  } as unknown as UniverRuntime

  return {
    runtime,
    sheets,
    setActiveId: (id: string) => {
      activeId = id
    },
    setValueCalls,
    setFormulaCalls,
    clearCalls,
    setNameCalls,
    formatCalls,
  }
}

function cellMap(entries: Record<string, MockCell>): Map<string, MockCell> {
  const map = new Map<string, MockCell>()
  for (const [address, cell] of Object.entries(entries)) {
    const { row, column } = parseAddress(address)
    map.set(`${row}:${column}`, cell)
  }
  return map
}

function emptyAdapter(sheets?: WorkbookSnapshot['sheets']): InMemoryWorkbookAdapter {
  return new InMemoryWorkbookAdapter({
    revision: 0,
    sheets: sheets ?? [{ id: 'sheet-1', name: 'Sheet1', cells: {} }],
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('demo mode single source of truth: readers & search', () => {
  it('getActiveSheetInfo reads live sheets, names, edits, and merges from Univer over stale adapter', () => {
    const adapter = emptyAdapter([
      { id: 'sheet-1', name: 'Sheet1', cells: { A1: { value: 'Old' } } },
    ])
    const mock = createMockUniver(
      [
        {
          id: 'sheet-1',
          name: 'Revenue',
          cells: cellMap({
            A1: { v: 'Month' },
            B1: { v: 'Amount' },
            A2: { v: 'Jan' },
            B2: { f: '=100*2', v: 200 },
          }),
          merges: ['A1:B1'],
        },
        {
          id: 'univer-user-sheet',
          name: 'UserAdded',
          cells: cellMap({ C3: { v: 'Pasted' } }),
        },
      ],
      { activeSheetId: 'univer-user-sheet', activeRange: 'C3' },
    )

    const ctx: WorkbookReadContext = {
      univerRef: { current: mock.runtime },
      lazyWorkbookRef: { current: null },
      adapterRef: { current: adapter },
    }

    const info = getActiveSheetInfo(ctx)
    expect(info.mode).toBe('demo')
    expect(info.sheetId).toBe('univer-user-sheet')
    expect(info.sheetName).toBe('UserAdded')
    expect(info.knownAddresses).toEqual(['C3'])
    expect(info.sheets).toEqual([
      { id: 'sheet-1', name: 'Revenue', rows: 2, columns: 2 },
      { id: 'univer-user-sheet', name: 'UserAdded', rows: 3, columns: 3 },
    ])
  })

  it('readCells reads user edits, formula results, cleared cells, and user-added sheets from Univer', () => {
    const adapter = emptyAdapter([
      {
        id: 'sheet-1',
        name: 'Sheet1',
        cells: {
          A1: { value: 'StaleValue' },
          B1: { value: 'DeletedByUser' },
        },
      },
    ])
    const mock = createMockUniver(
      [
        {
          id: 'sheet-1',
          name: 'Sheet1',
          cells: cellMap({
            A1: { v: 'LiveEdit' },
            C1: { f: '=10+5', v: 15 },
          }),
        },
        {
          id: 'univer-new-2',
          name: 'Sheet2',
          cells: cellMap({ A2: { v: 'OnNewSheet' } }),
        },
      ],
      { activeSheetId: 'sheet-1' },
    )

    const ctx: WorkbookReadContext = {
      univerRef: { current: mock.runtime },
      lazyWorkbookRef: { current: null },
      adapterRef: { current: adapter },
    }

    const onSheet1 = readCells(ctx, ['A1', 'B1', 'C1'], 'sheet-1')
    expect(onSheet1.A1?.value).toBe('LiveEdit')
    expect(onSheet1.B1?.value).toBeNull()
    expect(onSheet1.C1).toMatchObject({ value: 15, formula: '=10+5' })

    const onSheet2 = readCells(ctx, ['A2'], 'univer-new-2')
    expect(onSheet2.A2?.value).toBe('OnNewSheet')
  })

  it('findWorkbookCells in demo mode searches live Univer cells including user-added sheets and formula errors', async () => {
    const adapter = emptyAdapter([
      {
        id: 'sheet-1',
        name: 'Sheet1',
        cells: { A1: { value: 'StaleGhost' } },
      },
    ])
    const mock = createMockUniver([
      {
        id: 'sheet-1',
        name: 'LiveMain',
        cells: cellMap({
          A2: { v: 'Fresh Target' },
          B2: { f: '=1/0', v: '#DIV/0!' },
        }),
      },
      {
        id: 'univer-tab-2',
        name: 'Notes',
        cells: cellMap({ D4: { v: 'Another target here' } }),
      },
    ])

    const ctx: WorkbookReadContext = {
      univerRef: { current: mock.runtime },
      lazyWorkbookRef: { current: null },
      adapterRef: { current: adapter },
    }

    const textMatches = await findWorkbookCells(ctx, {
      query: 'target',
      regex: false,
      lookIn: 'both',
      errorsOnly: false,
      maxResults: 50,
    })
    expect(textMatches.error).toBeUndefined()
    expect(textMatches.matches.map((m) => `${m.sheetName}!${m.address}`)).toEqual([
      'LiveMain!A2',
      'Notes!D4',
    ])

    const ghostMatches = await findWorkbookCells(ctx, {
      query: 'StaleGhost',
      regex: false,
      lookIn: 'both',
      errorsOnly: false,
      maxResults: 50,
    })
    expect(ghostMatches.matches).toEqual([])

    const errorMatches = await findWorkbookCells(ctx, {
      query: '',
      regex: false,
      lookIn: 'both',
      errorsOnly: true,
      maxResults: 50,
    })
    expect(errorMatches.matches).toEqual([
      { sheetName: 'LiveMain', address: 'B2', value: '#DIV/0!', formula: '=1/0' },
    ])

    const scoped = await findWorkbookCells(ctx, {
      query: 'target',
      regex: false,
      lookIn: 'values',
      errorsOnly: false,
      sheetId: 'univer-tab-2',
      maxResults: 50,
    })
    expect(scoped.matches.map((m) => `${m.sheetName}!${m.address}`)).toEqual(['Notes!D4'])
  })
})

describe('reconcileAdapterFromUniver', () => {
  it('syncs added, renamed, deleted sheets and cell values/formulas while preserving undo semantics', () => {
    const adapter = emptyAdapter([
      {
        id: 'sheet-1',
        name: 'Sheet1',
        cells: { A1: { value: 'Before' } },
        styles: { A1: { bold: true } },
      },
      {
        id: 'sheet-removed',
        name: 'OldTab',
        cells: { A1: { value: 'Gone' } },
      },
    ])

    const mock = createMockUniver([
      {
        id: 'sheet-1',
        name: 'Budget',
        cells: cellMap({
          A1: { v: 'Updated' },
          B1: { f: '=20+30', v: 50 },
          C1: { v: 1, t: CellValueType.BOOLEAN },
        }),
      },
      {
        id: 'univer-custom-id',
        name: 'Forecast',
        cells: cellMap({
          A1: { v: 'Q1' },
          B1: { v: 1200 },
        }),
      },
    ])

    const changed = reconcileAdapterFromUniver(mock.runtime, adapter)
    expect(changed).toBe(true)
    expect(adapter.canUndo).toBe(false)

    // Idempotent when nothing changed
    expect(reconcileAdapterFromUniver(mock.runtime, adapter)).toBe(false)

    const snap = adapter.getSnapshot()
    expect(snap.sheets.map((s) => ({ id: s.id, name: s.name }))).toEqual([
      { id: 'sheet-1', name: 'Budget' },
      { id: 'univer-custom-id', name: 'Forecast' },
    ])
    expect(snap.sheets[0]?.cells).toEqual({
      A1: { value: 'Updated' },
      B1: { value: 50, formula: '=20+30' },
      C1: { value: true },
    })
    expect(snap.sheets[0]?.styles).toEqual({ A1: { bold: true } })
    expect(snap.sheets[1]?.cells).toEqual({
      A1: { value: 'Q1' },
      B1: { value: 1200 },
    })

    // AI can now plan against the user-added sheet by its exact Univer sheetId
    const plan = adapter.plan({
      dslVersion: 1,
      transactionId: 'ai-tx-1',
      baseRevision: snap.revision,
      summary: 'Write AI cell',
      operations: [{ op: 'set_cell', sheetId: 'univer-custom-id', address: 'C1', value: 1500 }],
    })
    adapter.apply(plan)
    expect(adapter.getSnapshot().sheets[1]?.cells.C1).toEqual({ value: 1500 })

    // Undoing AI change restores the reconciled user state without losing manual edits
    adapter.undo()
    expect(adapter.getSnapshot().sheets[1]?.cells.B1).toEqual({ value: 1200 })
    expect(adapter.getSnapshot().sheets[1]?.cells.C1).toBeUndefined()
  })
})

describe('non-destructive syncUniver and patchUniverFromPlan', () => {
  it('syncUniver with changedAddresses touches only listed cells and preserves manual edits elsewhere', () => {
    const mock = createMockUniver([
      {
        id: 'sheet-1',
        name: 'UserRenamed',
        cells: cellMap({
          A1: { v: 'OldA1' },
          C5: { v: 'ManualUserEdit' },
        }),
      },
    ])
    const snapshot: WorkbookSnapshot = {
      revision: 1,
      sheets: [
        {
          id: 'sheet-1',
          name: 'StaleSnapshotName',
          cells: {
            A1: { value: 'NewA1' },
            C5: { value: 'StaleC5' },
          },
        },
      ],
    }

    syncUniver(mock.runtime, snapshot, {
      changedAddresses: new Map([['sheet-1', new Set(['A1'])]]),
    })

    expect(mock.setValueCalls).toEqual([{ sheetId: 'sheet-1', address: 'A1', value: 'NewA1' }])
    expect(mock.setNameCalls).toEqual([])
    expect(mock.sheets[0]?.cells.get('4:2')?.v).toBe('ManualUserEdit')
    expect(mock.sheets[0]?.name).toBe('UserRenamed')
  })

  it('patchUniverFromPlan applies format-only plans without overwriting any user-edited cell values', () => {
    const mock = createMockUniver([
      {
        id: 'sheet-1',
        name: 'Sheet1',
        cells: cellMap({
          A1: { v: 'UserTypedTitle' },
          B2: { v: 999 },
        }),
      },
    ])
    const adapter = emptyAdapter([
      {
        id: 'sheet-1',
        name: 'Sheet1',
        cells: {
          A1: { value: 'StaleTitle' },
          B2: { value: 1 },
        },
      },
    ])
    const plan = adapter.plan({
      dslVersion: 1,
      transactionId: 'fmt-only-1',
      baseRevision: 0,
      summary: 'Bold header',
      operations: [
        { op: 'format_range', sheetId: 'sheet-1', range: 'A1:A1', format: { bold: true } },
      ],
    })
    adapter.apply(plan)

    patchUniverFromPlan(mock.runtime, adapter.getSnapshot(), plan)

    expect(mock.setValueCalls).toEqual([])
    expect(mock.clearCalls).toEqual([])
    expect(mock.formatCalls).toEqual([
      { sheetId: 'sheet-1', range: 'A1:A1', op: 'bold', arg: 'bold' },
    ])
    expect(mock.sheets[0]?.cells.get('0:0')?.v).toBe('UserTypedTitle')
    expect(mock.sheets[0]?.cells.get('1:1')?.v).toBe(999)
  })
})

describe('demo mode live add_chart with formula results', () => {
  it('handleInsertChart reads evaluated formula values from Univer in demo mode', async () => {
    const adapter = emptyAdapter([
      {
        id: 'sheet-1',
        name: 'Sheet1',
        cells: {
          A1: { value: 'Quarter' },
          B1: { value: 'Sales' },
          A2: { value: 'Q1' },
          B2: { value: null, formula: '=100+50' },
          A3: { value: 'Q2' },
          B3: { value: null, formula: '=200+25' },
        },
      },
    ])
    const mock = createMockUniver(
      [
        {
          id: 'sheet-1',
          name: 'Sheet1',
          cells: cellMap({
            A1: { v: 'Quarter' },
            B1: { v: 'Sales' },
            A2: { v: 'Q1' },
            B2: { f: '=100+50', v: 150 },
            A3: { v: 'Q2' },
            B3: { f: '=200+25', v: 225 },
          }),
        },
      ],
      { activeSheetId: 'sheet-1', activeRange: 'A1:B3' },
    )

    const queueDemoVisualInstall = vi.fn()
    const setRevision = vi.fn()
    const setMessage = vi.fn()
    const ctx = {
      adapterRef: { current: adapter },
      univerRef: { current: mock.runtime },
      lazyWorkbookRef: { current: null },
      visualDisposablesRef: { current: [] },
      visualInstallTimerRef: { current: null },
      chartEditRef: { current: vi.fn() },
      chartVectorRef: { current: vi.fn() },
      shapeEditRef: { current: vi.fn() },
      setMessage,
      setRevision,
      setPreview: vi.fn(),
      setPendingEdits: vi.fn(),
      pivotContext: vi.fn(),
      queueDemoVisualInstall,
      refreshLazyVisuals: vi.fn(),
    } as unknown as VisualActionContext

    await handleInsertChart(ctx, 'column')

    expect(queueDemoVisualInstall).toHaveBeenCalledTimes(1)
    expect(setRevision).toHaveBeenCalledWith(1)
    const visuals = adapter.getSnapshot().sheets[0]?.visuals ?? []
    expect(visuals).toHaveLength(1)
    expect(visuals[0]?.chart.series[0]?.values).toEqual([150, 225])
    expect(visuals[0]?.chart.series[0]?.categories).toEqual(['Q1', 'Q2'])
  })

  it('insertDemoAiChartVisual charts evaluated formula values on a user-added sheet', () => {
    const adapter = emptyAdapter()
    const mock = createMockUniver([
      {
        id: 'sheet-1',
        name: 'Sheet1',
        cells: new Map(),
      },
      {
        id: 'user-sheet-9',
        name: 'Metrics',
        cells: cellMap({
          A1: { v: 'Item' },
          B1: { v: 'Score' },
          A2: { v: 'Alpha' },
          B2: { f: '=5*10', v: 50 },
          A3: { v: 'Beta' },
          B3: { f: '=8*10', v: 80 },
        }),
      },
    ])

    const queueDemoVisualInstall = vi.fn()
    const ctx = {
      adapterRef: { current: adapter },
      univerRef: { current: mock.runtime },
      lazyWorkbookRef: { current: null },
      setMessage: vi.fn(),
      setRevision: vi.fn(),
      setPreview: vi.fn(),
      setPendingEdits: vi.fn(),
      queueDemoVisualInstall,
    } as unknown as VisualActionContext

    insertDemoAiChartVisual(ctx, mock.runtime, {
      op: 'add_chart',
      sheetId: 'user-sheet-9',
      chartType: 'line',
      dataRange: 'A1:B3',
      title: 'Scores',
    })

    const sheet = adapter.getSnapshot().sheets.find((s) => s.id === 'user-sheet-9')
    expect(sheet?.visuals).toHaveLength(1)
    expect(sheet?.visuals?.[0]?.chart.title).toBe('Scores')
    expect(sheet?.visuals?.[0]?.chart.series[0]?.values).toEqual([50, 80])
    expect(queueDemoVisualInstall).toHaveBeenCalledTimes(1)
  })

  it('readLiveRangeValues falls back to display values when raw values are null on formula cells', () => {
    const mock = createMockUniver([
      {
        id: 'sheet-1',
        name: 'Sheet1',
        cells: cellMap({
          A1: { v: 'Label' },
          B1: { v: 'Total' },
          A2: { v: 'X' },
          B2: { f: '=SUM(C1:C5)', v: null, display: 42 },
        }),
      },
    ])
    const worksheet = mock.runtime.univerAPI.getActiveWorkbook()!.getSheetBySheetId('sheet-1')!
    expect(readLiveRangeValues(worksheet, 'A1:B2')).toEqual([
      ['Label', 'Total'],
      ['X', 42],
    ])
  })
})

describe('isLiveSheetEmpty', () => {
  it('returns true only when live grid has zero populated cells and zero visuals', () => {
    const emptyMock = createMockUniver([
      {
        id: 'sheet-1',
        name: 'Sheet1',
        // Style-only cells must not count as populated data
        cells: cellMap({ A1: { s: { bg: { rgb: '#FFFFFF' } } } }),
      },
    ])
    expect(isLiveSheetEmpty(emptyMock.runtime, 'sheet-1')).toBe(true)

    const populatedMock = createMockUniver([
      {
        id: 'sheet-1',
        name: 'Sheet1',
        cells: cellMap({ B4: { v: 'User typed this' } }),
      },
    ])
    expect(isLiveSheetEmpty(populatedMock.runtime, 'sheet-1')).toBe(false)

    const visualMock = createMockUniver([
      {
        id: 'sheet-1',
        name: 'Sheet1',
        cells: new Map(),
        floatDoms: [{ id: 'chart-1' }],
      },
    ])
    expect(isLiveSheetEmpty(visualMock.runtime, 'sheet-1')).toBe(false)

    expect(isLiveSheetEmpty(null, 'sheet-1')).toBe(false)
  })
})

describe('readSheetFeatures: hides internal _ieum_* defined names', () => {
  it('omits _ieum_* binding defined names while keeping user-authored defined names', () => {
    const mock = createMockUniver([{ id: 'sheet-1', name: 'Dashboard', cells: new Map() }], {
      definedNames: [
        { name: 'TaxRate', ref: '=0.1' },
        {
          name: '_ieum_cf_sales',
          ref: '"{""v"":1,""chartKey"":""c1"",""sheet"":""Dashboard"",""target"":""Dashboard!$B$2"",""allValue"":""All""}"',
        },
        {
          name: '_ieum_cs_region',
          ref: '"{""v"":1,""title"":""Region"",""target"":""Dashboard!$B$3"",""allValue"":""All""}"',
        },
        { name: '_IEUM_PS_PIVOT1', ref: '"{""v"":1}"' },
        { name: 'SalesTotal', ref: '=Dashboard!$C$2:$C$10' },
      ],
    })
    const ctx: WorkbookReadContext = {
      univerRef: { current: mock.runtime },
      lazyWorkbookRef: { current: null },
      adapterRef: { current: emptyAdapter() },
    }

    const report = readSheetFeatures(ctx)
    expect(report).toContain('Defined names: TaxRate = =0.1; SalesTotal = =Dashboard!$C$2:$C$10')
    expect(report).not.toContain('_ieum_cf_sales')
    expect(report).not.toContain('_ieum_cs_region')
    expect(report).not.toContain('_IEUM_PS_PIVOT1')
  })

  it('reports Defined names: none when only internal _ieum_* names exist', () => {
    const mock = createMockUniver([{ id: 'sheet-1', name: 'Dashboard', cells: new Map() }], {
      definedNames: [
        { name: '_ieum_cf_only', ref: '"{""v"":1}"' },
        { name: '_ieum_cs_only', ref: '"{""v"":1}"' },
      ],
    })
    const ctx: WorkbookReadContext = {
      univerRef: { current: mock.runtime },
      lazyWorkbookRef: { current: null },
      adapterRef: { current: emptyAdapter() },
    }

    const report = readSheetFeatures(ctx)
    expect(report).toContain('Defined names: none')
    expect(report).not.toContain('_ieum_')
  })
})

describe('getActiveSheetInfo (lazy mode): reflects pasted/journaled cells beyond file extent', () => {
  it('expands 0x0 blank file extent when cells are pasted into a new file-backed sheet', () => {
    const mock = createMockUniver([
      {
        id: 'sheet-1',
        name: 'Sheet1',
        cells: new Map([
          ['0:0', { v: 'Region' }],
          ['0:1', { v: 'Sales' }],
          ['1:0', { v: 'Seoul' }],
          ['1:1', { v: 120 }],
          ['2:0', { v: 'Busan' }],
          ['2:1', { v: 85 }],
        ]),
      },
    ])
    const lazyState = {
      file: {
        sheets: [{ id: 'sheet-1', name: 'Sheet1', rowCount: 0, columnCount: 0 }],
        visuals: [],
      },
      formulaMode: true,
      loadedRanges: new Map(),
      streamAliases: new Map(),
      editJournal: {
        cells: new Map([
          [
            'sheet-1',
            new Map([
              ['0:0', { row: 0, column: 0, hasValue: true, value: 'Region' }],
              ['2:1', { row: 2, column: 1, hasValue: true, value: 85 }],
            ]),
          ],
        ]),
        bulkConstantFills: new Map(),
        structuralOps: new Map(),
        visualAdds: [],
      },
    }
    const ctx: WorkbookReadContext = {
      univerRef: { current: mock.runtime },
      lazyWorkbookRef: { current: lazyState as never },
      adapterRef: { current: emptyAdapter() },
    }

    const info = getActiveSheetInfo(ctx)
    expect(info.mode).toBe('lazy')
    expect(info.sheets).toEqual([{ id: 'sheet-1', name: 'Sheet1', rows: 3, columns: 2 }])
  })
})
