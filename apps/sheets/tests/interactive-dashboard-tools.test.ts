import { describe, expect, it, vi } from 'vitest'
import type { WorkbookSnapshot } from '@genoffice/xlsx-gateway/domain/workbook.types'
import {
  buildWorkbookContext,
  executeWorkbookTool,
  WORKBOOK_TOOLS,
  type ActiveSheetInfo,
  type SheetsSkillDeps,
} from '../src/renderer/ai/tools'
import {
  createInteractiveDashboardHandlers,
  type InteractiveWorkbookLike,
} from '../src/renderer/interactive-dashboard'
import type { ChartFilterBinding } from '../src/renderer/interactive-bindings'
import type { SlicerBindingSyncAction } from '../src/renderer/pivot-actions'
import type { CellSlicerUiState, SlicerUiState } from '../src/renderer/SlicerPanel'
import type { LazyWorkbookState } from '../src/renderer/univer-state'
import type { WorkbookPivotDefinition, WorkbookVisualObject } from '../src/shared/desktop-api'

interface MockCell {
  value: unknown
}

function createMockWorkbook(opts: {
  sheets: Array<{
    id: string
    name: string
    cells?: Record<string, unknown>
    validations?: Array<{
      formula1: string
      ranges: Array<{ startRow: number; endRow: number; startColumn: number; endColumn: number }>
    }>
  }>
  definedNames?: Array<{ name: string; ref: string }> | undefined
}) {
  const sheetData = opts.sheets.map((s) => ({
    id: s.id,
    name: s.name,
    cells: new Map<string, MockCell>(
      Object.entries(s.cells ?? {}).map(([k, v]) => [k.toUpperCase(), { value: v }]),
    ),
    validations: s.validations ?? [],
  }))
  const definedNames = new Map<string, string>(
    (opts.definedNames ?? []).map((dn) => [dn.name, dn.ref]),
  )

  const colToA1 = (col: number): string => {
    let n = col + 1
    let s = ''
    while (n > 0) {
      const rem = (n - 1) % 26
      s = String.fromCharCode(65 + rem) + s
      n = Math.floor((n - 1) / 26)
    }
    return s
  }

  const makeSheet = (entry: (typeof sheetData)[number]) => ({
    getSheetId: () => entry.id,
    getSheetName: () => entry.name,
    getMaxRows: () => 100,
    getMaxColumns: () => 26,
    getRange(rowOrRef: number | string, col = 0, numRows = 1, numCols = 1) {
      if (typeof rowOrRef === 'string') {
        const clean = rowOrRef.toUpperCase().replace(/\$/g, '')
        return {
          getValue: () => entry.cells.get(clean)?.value ?? null,
          getValues: () => [[entry.cells.get(clean)?.value ?? null]],
          setValue: (val: unknown) => {
            entry.cells.set(clean, { value: val })
          },
        }
      }
      const r0 = rowOrRef
      const c0 = col
      return {
        getValue: () => entry.cells.get(`${colToA1(c0)}${r0 + 1}`)?.value ?? null,
        getValues: () => {
          const grid: unknown[][] = []
          for (let r = r0; r < r0 + numRows; r += 1) {
            const line: unknown[] = []
            for (let c = c0; c < c0 + numCols; c += 1) {
              line.push(entry.cells.get(`${colToA1(c)}${r + 1}`)?.value ?? null)
            }
            grid.push(line)
          }
          return grid
        },
        setValue: (val: unknown) => {
          entry.cells.set(`${colToA1(c0)}${r0 + 1}`, { value: val })
        },
      }
    },
    getDataValidations: () =>
      entry.validations.map((v) => ({
        rule: { type: 'list', formula1: v.formula1, ranges: v.ranges },
      })),
  })

  const workbook: InteractiveWorkbookLike = {
    getSheets: () => sheetData.map(makeSheet),
    getActiveSheet: () => (sheetData[0] ? makeSheet(sheetData[0]) : null),
    getSheetBySheetId: (id: string) => {
      const found = sheetData.find((s) => s.id === id)
      return found ? makeSheet(found) : null
    },
    getDefinedNames: () =>
      [...definedNames.entries()].map(([name, ref]) => ({
        getName: () => name,
        getFormulaOrRefString: () => `=${ref}`,
      })),
  }

  const syncDefinedName = (action: SlicerBindingSyncAction): void => {
    if (action.kind === 'upsert') {
      definedNames.set(action.name, action.ref)
    } else {
      definedNames.delete(action.name)
    }
  }

  const renameSheet = (sheetId: string, nextName: string): void => {
    const entry = sheetData.find((s) => s.id === sheetId)
    if (entry) entry.name = nextName
  }

  const sheetById = (id: string) => {
    const found = sheetData.find((s) => s.id === id)
    return found ? makeSheet(found) : null
  }

  return { workbook, definedNames, syncDefinedName, renameSheet, sheetData, sheetById }
}

function makeVisual(
  id: string,
  sheetId: string,
  chartPath: string | undefined,
  chartTypes: string[],
  title: string,
): WorkbookVisualObject {
  return {
    id,
    sheetId,
    kind: 'chart',
    ...(chartPath !== undefined ? { chartPath } : {}),
    anchor: {
      fromRow: 1,
      fromColumn: 4,
      fromRowOffset: 0,
      fromColumnOffset: 0,
      toRow: 12,
      toColumn: 10,
      toRowOffset: 0,
      toColumnOffset: 0,
    },
    chart: {
      chartTypes,
      title,
      series: [{ name: 'Revenue', categories: ['North', 'South', 'East'], values: [100, 80, 60] }],
    },
  }
}

function makePivotDefinition(): WorkbookPivotDefinition {
  return {
    sourceSheet: 'Data',
    sourceRef: 'A1:C10',
    outputRef: 'A5:C9',
    firstDataRow: 1,
    firstDataCol: 1,
    rowFields: [0],
    colFields: [],
    pageFields: [],
    dataFields: [{ name: 'Sum of Revenue', field: 1, subtotal: 'sum' }],
    fields: [
      { name: 'Region', sharedItems: ['North', 'South', 'East'] },
      { name: 'Revenue', sharedItems: [] },
    ],
    fieldItems: [
      [
        { x: 0, hidden: false },
        { x: 1, hidden: false },
        { x: 2, hidden: false },
      ],
      [],
    ],
    rowItems: [],
    colItems: [],
    filters: [],
    unsupported: [],
  } as unknown as WorkbookPivotDefinition
}

function makeHarness(options?: {
  visuals?: WorkbookVisualObject[]
  definedNames?: Array<{ name: string; ref: string }>
  withPivot?: boolean
}) {
  const { workbook, definedNames, syncDefinedName, renameSheet, sheetById } = createMockWorkbook({
    sheets: [
      {
        id: 'sheet-dash',
        name: 'Dashboard',
        cells: {
          A2: 'Region',
          B2: 'All',
          D2: 'All',
          D3: 'North',
          D4: 'South',
          D5: 'East',
        },
        validations: [
          {
            formula1: '=Dashboard!$D$2:$D$5',
            ranges: [{ startRow: 1, endRow: 1, startColumn: 1, endColumn: 1 }],
          },
        ],
      },
      {
        id: 'sheet-data',
        name: 'Data',
        cells: { A1: 'Region', B1: 'Revenue' },
      },
    ],
    definedNames: options?.definedNames,
  })

  const visuals = options?.visuals ?? [
    makeVisual('v-bar', 'sheet-dash', 'xl/charts/chart1.xml', ['barChart'], 'Revenue by Region'),
    makeVisual('v-scatter', 'sheet-dash', 'xl/charts/chart2.xml', ['scatterChart'], 'Scatter Plot'),
  ]

  const pivotDefs = new Map<string, WorkbookPivotDefinition>()
  if (options?.withPivot) {
    pivotDefs.set('xl/pivotTables/pivotTable1.xml', makePivotDefinition())
  }

  const lazyState = {
    file: {
      sessionId: 'sess-1',
      visuals,
      sheets: [
        {
          id: 'sheet-dash',
          name: 'Dashboard',
          pivotTables: options?.withPivot
            ? [
                {
                  path: 'xl/pivotTables/pivotTable1.xml',
                  cachePath: 'xl/pivotCache/pivotCacheDefinition1.xml',
                  outputRef: 'A5:C9',
                },
              ]
            : [],
          pivotRanges: [],
        },
        { id: 'sheet-data', name: 'Data', pivotTables: [], pivotRanges: [] },
      ],
    },
    editJournal: {
      visualAdds: [],
      visualEdits: new Map(),
    },
    pivotDefinitions: pivotDefs,
  } as unknown as LazyWorkbookState

  let chartFilterBindings: readonly ChartFilterBinding[] = []
  let slicers: readonly SlicerUiState[] = []
  let cellSlicers: readonly CellSlicerUiState[] = []
  const messages: string[] = []
  const notifySpy = vi.fn()

  const handlers = createInteractiveDashboardHandlers({
    getWorkbook: () => workbook,
    getLazyState: () => lazyState,
    getDemoSnapshot: (): WorkbookSnapshot => ({ revision: 1, sheets: [] }),
    getChartFilterBindings: () => chartFilterBindings,
    setChartFilterBindings: (update) => {
      chartFilterBindings = update(chartFilterBindings)
    },
    getSlicers: () => slicers,
    setSlicers: (update) => {
      slicers = update(slicers)
    },
    getCellSlicers: () => cellSlicers,
    setCellSlicers: (update) => {
      cellSlicers = update(cellSlicers)
    },
    syncDefinedName,
    onNotifyChartFilterChange: notifySpy,
    isFormatPaneOpen: () => false,
    onOpenFormatPane: vi.fn(),
    setMessage: (msg) => messages.push(msg),
  })

  const deps: SheetsSkillDeps = {
    getActiveSheetInfo: (): ActiveSheetInfo => ({
      mode: 'lazy',
      sheetId: 'sheet-dash',
      sheetName: 'Dashboard',
      knownAddresses: ['A2', 'B2'],
      sheets: [
        { id: 'sheet-dash', name: 'Dashboard', rows: 10, columns: 6 },
        { id: 'sheet-data', name: 'Data', rows: 10, columns: 3 },
      ],
      charts: visuals.map((v) => ({
        path: v.chartPath ?? v.id,
        title: v.chart?.title ?? '',
        types: v.chart?.chartTypes.join('+') ?? '',
        sheetId: v.sheetId,
      })),
      interactiveBindings: handlers.readWorkbookBindings(),
    }),
    readCells: () => ({}),
    readFormats: () => ({}),
    readSheetFeatures: () => '',
    findCells: () => ({ matches: [], truncated: false, incompleteSheets: [] }),
    selectRange: () => ({ ok: true }),
    tracePrecedents: () => ({ refs: [] }),
    traceDependents: () => ({ dependents: [], truncated: false, incompleteSheets: [] }),
    proposeOperations: () => ({ ok: false, error: 'unused' }),
    getInteractiveBindings: () => handlers.readWorkbookBindings(),
    bindChartFilter: (req) => handlers.bindChartFilter(req),
    unbindChartFilter: (chartPath) => handlers.unbindChartFilter(chartPath),
    addSlicer: (req) => handlers.addSlicer(req),
    removeSlicer: (id) => handlers.removeSlicer(id),
  }

  return {
    workbook,
    sheetById,
    definedNames,
    renameSheet,
    handlers,
    deps,
    messages,
    notifySpy,
    getState: () => ({ chartFilterBindings, slicers, cellSlicers }),
  }
}

describe('interactive dashboard AI tools and reopen restoration', () => {
  it('registers all four interactive dashboard tools in WORKBOOK_TOOLS', () => {
    const names = new Set(WORKBOOK_TOOLS.map((tool) => tool.name))
    expect(names.has('bind_chart_filter')).toBe(true)
    expect(names.has('unbind_chart_filter')).toBe(true)
    expect(names.has('add_slicer')).toBe(true)
    expect(names.has('remove_slicer')).toBe(true)
  })

  it('binds and unbinds chart click filter, rejects scatter charts, and surfaces bindings in get_workbook_context', async () => {
    const h = makeHarness()

    const bad = await executeWorkbookTool(
      {
        id: 'c1',
        name: 'bind_chart_filter',
        input: { chartPath: 'xl/charts/chart2.xml', targetCell: 'B2' },
      },
      h.deps,
    )
    expect(bad.isError).toBe(true)
    expect(bad.output).toContain('scatter')

    const bound = await executeWorkbookTool(
      {
        id: 'c2',
        name: 'bind_chart_filter',
        input: {
          chartPath: 'xl/charts/chart1.xml',
          targetCell: 'B2',
          targetSheetId: 'sheet-dash',
          allValue: 'All',
        },
      },
      h.deps,
    )
    expect(bound.isError).toBeUndefined()
    expect(bound.mutated).toBe(true)
    expect(bound.output).toContain('Dashboard!$B$2')

    const ctxAfterBind = buildWorkbookContext(h.deps)
    expect(ctxAfterBind).toContain('Interactive bindings:')
    expect(ctxAfterBind).toContain('chart-filter (_ieum_cf_')
    expect(ctxAfterBind).toContain('target=Dashboard!$B$2')
    expect(ctxAfterBind).toContain('all=All')

    const unbound = await executeWorkbookTool(
      {
        id: 'c3',
        name: 'unbind_chart_filter',
        input: { chartPath: 'xl/charts/chart1.xml' },
      },
      h.deps,
    )
    expect(unbound.isError).toBeUndefined()
    expect(unbound.mutated).toBe(true)
    expect(buildWorkbookContext(h.deps)).not.toContain('Interactive bindings:')
    expect(h.getState().chartFilterBindings).toHaveLength(0)
  })

  it('adds and removes both cell and pivot slicers and persists defined names', async () => {
    const h = makeHarness({ withPivot: true })

    const cellRes = await executeWorkbookTool(
      {
        id: 's1',
        name: 'add_slicer',
        input: {
          kind: 'cell',
          title: 'Region Filter',
          targetCell: 'B2',
          targetSheetId: 'sheet-dash',
          allValue: 'All',
        },
      },
      h.deps,
    )
    expect(cellRes.isError).toBeUndefined()
    expect(cellRes.mutated).toBe(true)
    expect(h.getState().cellSlicers).toHaveLength(1)
    expect(h.getState().cellSlicers[0]?.options).toEqual(['All', 'North', 'South', 'East'])

    const pivotRes = await executeWorkbookTool(
      {
        id: 's2',
        name: 'add_slicer',
        input: {
          kind: 'pivot',
          pivotPath: 'xl/pivotTables/pivotTable1.xml',
          fieldName: 'Region',
        },
      },
      h.deps,
    )
    expect(pivotRes.isError).toBeUndefined()
    expect(h.getState().slicers).toHaveLength(1)

    const ctx = buildWorkbookContext(h.deps)
    expect(ctx).toContain('cell-slicer (_ieum_cs_')
    expect(ctx).toContain('pivot-slicer (_ieum_ps_')

    // Click filter cell via controller -> syncs cell slicer activeValue
    const cellSlicerId = h.getState().cellSlicers[0]!.id
    h.handlers.writeFilterCell('Dashboard!$B$2', 'North')
    expect(h.getState().cellSlicers[0]?.activeValue).toBe('North')

    // Removing cell slicer resets the filter cell back to allValue and deletes _ieum_cs_*
    const removedCell = await executeWorkbookTool(
      { id: 's3', name: 'remove_slicer', input: { slicerId: cellSlicerId } },
      h.deps,
    )
    expect(removedCell.isError).toBeUndefined()
    expect(h.getState().cellSlicers).toHaveLength(0)
    expect(h.sheetById('sheet-dash')!.getRange('B2').getValue()).toBe('All')

    const pivotSlicerId = h.getState().slicers[0]!.id
    const removedPivot = await executeWorkbookTool(
      { id: 's4', name: 'remove_slicer', input: { slicerId: pivotSlicerId } },
      h.deps,
    )
    expect(removedPivot.isError).toBeUndefined()
    expect(h.getState().slicers).toHaveLength(0)
  })

  it('restores chart filters, cell slicers, and pivot slicers on reopen while skipping broken entries', async () => {
    const first = makeHarness({ withPivot: true })
    await first.handlers.bindChartFilter({
      chartPath: 'xl/charts/chart1.xml',
      targetCell: 'Dashboard!$B$2',
      allValue: 'All',
    })
    await first.handlers.addSlicer({
      kind: 'cell',
      title: 'Region',
      targetCell: 'Dashboard!$B$2',
      allValue: 'All',
    })
    await first.handlers.addSlicer({
      kind: 'pivot',
      pivotPath: 'xl/pivotTables/pivotTable1.xml',
      fieldName: 'Region',
    })

    // Add a corrupted binding and a binding pointing to a deleted sheet
    const persisted = [
      ...[...first.definedNames.entries()].map(([name, ref]) => ({ name, ref })),
      { name: '_ieum_cf_corrupt', ref: '"not-json"' },
      {
        name: '_ieum_cs_missing',
        ref: '"{"v":1,"title":"Gone","target":"DeletedSheet!$A$1","allValue":"All"}"',
      },
    ]

    const reopened = makeHarness({ definedNames: persisted, withPivot: true })
    reopened.handlers.restoreFromWorkbook()

    expect(reopened.getState().chartFilterBindings).toHaveLength(1)
    expect(reopened.getState().cellSlicers).toHaveLength(1)
    expect(reopened.getState().cellSlicers[0]?.title).toBe('Region')
    expect(reopened.getState().slicers).toHaveLength(1)
    expect(reopened.getState().slicers[0]?.fieldName).toBe('Region')

    // Sheet rename rewrites persisted defined names and live bindings
    reopened.renameSheet('sheet-dash', 'Exec Summary')
    await reopened.handlers.rewriteForSheetRename('Dashboard', 'Exec Summary')
    expect(reopened.getState().chartFilterBindings[0]?.target).toBe("'Exec Summary'!$B$2")
    expect(reopened.getState().cellSlicers[0]?.target).toBe("'Exec Summary'!$B$2")

    // Direct user edit to filter cell syncs cellSlicers immediately
    reopened.sheetById('sheet-dash')!.getRange('B2').setValue('South')
    reopened.handlers.syncCellValuesFromGrid('sheet-dash', {
      startRow: 1,
      endRow: 1,
      startColumn: 1,
      endColumn: 1,
    })
    expect(reopened.getState().cellSlicers[0]?.activeValue).toBe('South')
  })
})
