/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_ALL_VALUE, parseInteractiveBindings } from '../src/renderer/interactive-bindings'
import { t } from '../src/renderer/i18n/locale'
import { handleRibbonCommand, type RibbonCommandContext } from '../src/renderer/ribbon-actions'
import {
  SlicerFieldPicker,
  SlicerPanels,
  SlicerPickerDialog,
  nextCellSlicerValue,
  type CellSlicerUiState,
  type SlicerUiState,
} from '../src/renderer/SlicerPanel'
import {
  buildCellSlicerFromBinding,
  extractDropdownOptionsForCell,
  extractDropdownOptionsFromFormula,
  handleCellSlicerClear,
  handleCellSlicerSelect,
  handleCreateCellSlicer,
  handleCreateSlicer,
  handleOpenSlicerPicker,
  handleRemoveCellSlicer,
  handleRemoveSlicer,
  listDropdownFilterCells,
  type DropdownCellCandidate,
  type PivotActionContext,
  type SlicerPickerState,
} from '../src/renderer/pivot-actions'

interface MockDvRule {
  readonly type: string
  readonly formula1?: string
  readonly ranges: readonly {
    readonly startRow: number
    readonly endRow: number
    readonly startColumn: number
    readonly endColumn: number
  }[]
}

function makeMockWorkbook(
  sheets: Array<{
    readonly id: string
    readonly name: string
    readonly cells: Record<string, string | number | null>
    readonly validations?: readonly MockDvRule[]
  }>,
) {
  const cellStores = new Map(sheets.map((s) => [s.id, { ...s.cells }]))
  const colToIdx = (col: string): number => {
    let n = 0
    for (const ch of col.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64
    return n - 1
  }
  const idxToCol = (idx: number): string => {
    let n = idx + 1
    let out = ''
    while (n > 0) {
      const rem = (n - 1) % 26
      out = String.fromCharCode(65 + rem) + out
      n = Math.floor((n - 1) / 26)
    }
    return out
  }
  const parseRef = (ref: string) => {
    const clean = ref.replaceAll('$', '')
    const [a, b] = clean.split(':')
    const m1 = /^([A-Z]+)(\d+)$/i.exec(a ?? '')!
    const m2 = b ? /^([A-Z]+)(\d+)$/i.exec(b)! : m1
    return {
      startRow: Number(m1[2]) - 1,
      startColumn: colToIdx(m1[1]!),
      endRow: Number(m2[2]) - 1,
      endColumn: colToIdx(m2[1]!),
    }
  }

  const sheetObjects = sheets.map((spec) => {
    const store = cellStores.get(spec.id)!
    return {
      getSheetId: () => spec.id,
      getSheetName: () => spec.name,
      getMaxRows: () => 200,
      getMaxColumns: () => 26,
      getDataValidations: () => (spec.validations ?? []).map((rule) => ({ rule })),
      getRange: (rowOrRef: number | string, col?: number, numRows?: number, numCols?: number) => {
        const bounds =
          typeof rowOrRef === 'string'
            ? parseRef(rowOrRef)
            : {
                startRow: rowOrRef,
                startColumn: col ?? 0,
                endRow: rowOrRef + (numRows ?? 1) - 1,
                endColumn: (col ?? 0) + (numCols ?? 1) - 1,
              }
        const firstAddr = `${idxToCol(bounds.startColumn)}${bounds.startRow + 1}`
        const readGrid = () => {
          const rows: Array<Array<string | number | null>> = []
          for (let r = bounds.startRow; r <= bounds.endRow; r += 1) {
            const line: Array<string | number | null> = []
            for (let c = bounds.startColumn; c <= bounds.endColumn; c += 1) {
              line.push(store[`${idxToCol(c)}${r + 1}`] ?? null)
            }
            rows.push(line)
          }
          return rows
        }
        return {
          getRow: () => bounds.startRow,
          getColumn: () => bounds.startColumn,
          getHeight: () => bounds.endRow - bounds.startRow + 1,
          getWidth: () => bounds.endColumn - bounds.startColumn + 1,
          getValue: () => store[firstAddr] ?? null,
          setValue: (val: string | number | null) => {
            store[firstAddr] = val
          },
          getValues: readGrid,
          getRawValues: readGrid,
          getNumberFormats: () =>
            Array.from({ length: bounds.endRow - bounds.startRow + 1 }, () =>
              Array.from({ length: bounds.endColumn - bounds.startColumn + 1 }, () => 'General'),
            ),
        }
      },
    }
  })

  return {
    cellStores,
    workbook: {
      getSheets: () => sheetObjects,
      getActiveSheet: () => sheetObjects[0],
      getActiveRange: () => sheetObjects[0]?.getRange(0, 0, 1, 1),
      getSheetBySheetId: (id: string) => sheetObjects.find((s) => s.getSheetId() === id),
      getDefinedNames: () => [],
    },
  }
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('dropdown list extraction and discovery', () => {
  it('extracts options from inline comma lists and cross-sheet range references', () => {
    const { workbook } = makeMockWorkbook([
      {
        id: 'sheet-1',
        name: 'Dashboard',
        cells: {
          A2: 'Region',
          B2: '전체',
          A3: 'Quarter',
          B3: 'Q1',
        },
        validations: [
          {
            type: 'list',
            formula1: "='Lookup Data'!$A$2:$A$5",
            ranges: [{ startRow: 1, endRow: 1, startColumn: 1, endColumn: 1 }],
          },
          {
            type: 'list',
            formula1: '"Q1, Q2, Q3, Q4, Q2"',
            ranges: [{ startRow: 2, endRow: 2, startColumn: 1, endColumn: 1 }],
          },
          // Large data-entry column (> 8 cells) should not flood filter cell candidates
          {
            type: 'list',
            formula1: 'Yes,No',
            ranges: [{ startRow: 1, endRow: 50, startColumn: 5, endColumn: 5 }],
          },
        ],
      },
      {
        id: 'sheet-2',
        name: 'Lookup Data',
        cells: {
          A2: '전체',
          A3: 'Seoul',
          A4: 'Busan',
          A5: 'Seoul',
        },
      },
    ])

    expect(
      extractDropdownOptionsFromFormula(
        'Seoul, Busan, Daegu, Seoul',
        workbook,
        workbook.getSheets()[0],
      ),
    ).toEqual(['Seoul', 'Busan', 'Daegu'])

    const regionInfo = extractDropdownOptionsForCell(workbook, 'Dashboard!$B$2')
    expect(regionInfo.options).toEqual(['전체', 'Seoul', 'Busan'])
    expect(regionInfo.optionsRef).toBe("'Lookup Data'!$A$2:$A$5")

    const quarterInfo = extractDropdownOptionsForCell(workbook, 'Dashboard!$B$3')
    expect(quarterInfo.options).toEqual(['Q1', 'Q2', 'Q3', 'Q4'])
    expect(quarterInfo.optionsRef).toBeUndefined()

    const candidates = listDropdownFilterCells(workbook)
    expect(candidates).toHaveLength(2)
    expect(candidates[0]).toMatchObject({
      target: 'Dashboard!$B$2',
      label: 'Dashboard!B2 (Region)',
      options: ['전체', 'Seoul', 'Busan'],
      optionsRef: "'Lookup Data'!$A$2:$A$5",
      currentValue: '전체',
    })
    expect(candidates[1]).toMatchObject({
      target: 'Dashboard!$B$3',
      label: 'Dashboard!B3 (Quarter)',
      options: ['Q1', 'Q2', 'Q3', 'Q4'],
      currentValue: 'Q1',
    })
  })
})

describe('unified SlicerPanels and dual-mode SlicerPickerDialog', () => {
  it('computes single-select toggle and allValue clear for cell slicers', () => {
    expect(nextCellSlicerValue({ activeValue: '전체', allValue: '전체' }, 'Seoul')).toBe('Seoul')
    expect(nextCellSlicerValue({ activeValue: 'Seoul', allValue: '전체' }, 'Busan')).toBe('Busan')
    expect(nextCellSlicerValue({ activeValue: 'Seoul', allValue: '전체' }, 'Seoul')).toBe('전체')
    expect(nextCellSlicerValue({ activeValue: 'Seoul', allValue: '전체' }, '전체')).toBe('전체')
  })

  it('renders both pivot slicers and cell slicers in one .slicer-stack with proper interactions', () => {
    const onToggle = vi.fn()
    const onSelectAll = vi.fn()
    const onRemove = vi.fn()
    const onCellSelect = vi.fn()
    const onCellClear = vi.fn()
    const onCellRemove = vi.fn()

    const pivotSlicers: SlicerUiState[] = [
      {
        id: 'ps-1',
        bindingName: '_ieum_ps_dept',
        sheetId: 'sheet-1',
        pivotPath: 'xl/pivotTables/pivotTable1.xml',
        field: 0,
        fieldName: 'Department',
        members: [
          { member: 0, label: 'Sales' },
          { member: 1, label: 'R&D' },
        ],
        selected: [0],
      },
    ]

    const cellSlicers: CellSlicerUiState[] = [
      {
        id: 'cs-1',
        bindingName: '_ieum_cs_region',
        title: 'Region',
        target: 'Dashboard!$B$2',
        options: ['Seoul', 'Busan', 'Daegu'],
        activeValue: 'Seoul',
        allValue: DEFAULT_ALL_VALUE,
      },
    ]

    act(() => {
      root.render(
        createElement(SlicerPanels, {
          slicers: pivotSlicers,
          cellSlicers,
          onToggle,
          onSelectAll,
          onRemove,
          onCellSelect,
          onCellClear,
          onCellRemove,
        }),
      )
    })

    const stack = host.querySelector('.slicer-stack')
    expect(stack).not.toBeNull()
    expect(stack!.querySelectorAll('.slicer-panel')).toHaveLength(2)

    const pivotCard = stack!.querySelector<HTMLElement>('[data-slicer-kind="pivot"]')!
    const cellCard = stack!.querySelector<HTMLElement>('[data-slicer-kind="cell"]')!
    expect(pivotCard).not.toBeNull()
    expect(cellCard).not.toBeNull()

    // Pivot slicer multi-select
    const pivotBtns = pivotCard.querySelectorAll<HTMLButtonElement>('.slicer-member')
    expect(pivotBtns[0]?.classList.contains('selected')).toBe(true)
    expect(pivotBtns[1]?.classList.contains('selected')).toBe(false)
    act(() => {
      pivotBtns[1]!.click()
    })
    expect(onToggle).toHaveBeenCalledWith('ps-1', 1)

    // Cell slicer single-select + toggle off + clear + remove
    const cellBtns = cellCard.querySelectorAll<HTMLButtonElement>('.slicer-member')
    expect(cellBtns[0]?.classList.contains('selected')).toBe(true)
    expect(cellBtns[1]?.classList.contains('selected')).toBe(false)

    // Clicking another item selects it
    act(() => {
      cellBtns[1]!.click()
    })
    expect(onCellSelect).toHaveBeenCalledWith('cs-1', 'Busan')

    // Re-clicking active item toggles back to allValue
    act(() => {
      cellBtns[0]!.click()
    })
    expect(onCellSelect).toHaveBeenLastCalledWith('cs-1', DEFAULT_ALL_VALUE)

    // Clear button calls onCellClear
    const clearBtn = cellCard.querySelector<HTMLButtonElement>('.slicer-clear')!
    expect(clearBtn.disabled).toBe(false)
    act(() => {
      clearBtn.click()
    })
    expect(onCellClear).toHaveBeenCalledWith('cs-1')

    // Remove button calls onCellRemove
    const closeBtn = cellCard.querySelector<HTMLButtonElement>('.slicer-close')!
    act(() => {
      closeBtn.click()
    })
    expect(onCellRemove).toHaveBeenCalledWith('cs-1')
  })

  it('supports pivot mode, cell mode, and empty cell state in SlicerPickerDialog', () => {
    expect(SlicerPickerDialog).toBe(SlicerFieldPicker)
    const onPick = vi.fn(() => null)
    const onPickCell = vi.fn(() => null)
    const onClose = vi.fn()
    const cellTargets: DropdownCellCandidate[] = [
      {
        target: 'Dashboard!$B$2',
        label: 'Dashboard!B2 (Region)',
        sheetId: 'sheet-1',
        sheetName: 'Dashboard',
        cell: 'B2',
        options: ['Seoul', 'Busan'],
      },
    ]

    act(() => {
      root.render(
        createElement(SlicerPickerDialog, {
          fields: [{ field: 0, name: 'Department' }],
          cellTargets,
          onPick,
          onPickCell,
          onClose,
        }),
      )
    })

    // Starts in pivot mode when pivot fields exist
    const modeBtns = [...host.querySelectorAll<HTMLButtonElement>('.slicer-mode-tab')]
    expect(modeBtns.map((b) => b.textContent)).toEqual([
      t('dlgSlicerModePivot'),
      t('dlgSlicerModeCell'),
    ])
    expect(host.textContent).toContain('Department')

    // Switch to cell mode and pick dropdown cell
    act(() => {
      modeBtns[1]!.click()
    })
    const cellPickBtn = host.querySelector<HTMLButtonElement>('.slicer-picker-field')
    expect(cellPickBtn?.textContent).toContain('Dashboard!B2 (Region)')
    act(() => {
      cellPickBtn!.click()
    })
    expect(onPickCell).toHaveBeenCalledWith(cellTargets[0])
    expect(onClose).toHaveBeenCalledTimes(1)

    // Empty cell targets renders dlgSlicerCellEmpty
    act(() => {
      root.render(
        createElement(SlicerPickerDialog, {
          fields: [],
          cellTargets: [],
          initialMode: 'cell',
          onPick,
          onPickCell,
          onClose,
        }),
      )
    })
    expect(host.textContent).toContain(t('dlgSlicerCellEmpty'))
  })
})

describe('pivot-actions cell slicers and _ieum_cs_/_ieum_ps_ defined-name sync', () => {
  it('opens picker in cell mode outside pivots and creates, filters, clears, and removes cell slicers with defined-name sync', () => {
    const { workbook, cellStores } = makeMockWorkbook([
      {
        id: 'sheet-1',
        name: 'Dashboard',
        cells: { A2: 'Region', B2: DEFAULT_ALL_VALUE },
        validations: [
          {
            type: 'list',
            formula1: '전체,Seoul,Busan',
            ranges: [{ startRow: 1, endRow: 1, startColumn: 1, endColumn: 1 }],
          },
        ],
      },
    ])

    let picker: SlicerPickerState | null = null
    let cellSlicers: readonly CellSlicerUiState[] = []
    const synced: Array<
      | { readonly kind: 'upsert'; readonly name: string; readonly ref: string }
      | { readonly kind: 'delete'; readonly name: string }
    > = []
    const messages: string[] = []

    const makeCtx = (): PivotActionContext => ({
      univerRef: { current: { univerAPI: { getActiveWorkbook: () => workbook } } as never },
      lazyWorkbookRef: { current: null },
      pivotEditContextRef: { current: null },
      slicers: [],
      slicerPicker: picker,
      setSlicers: () => undefined,
      setSlicerPicker: (next) => {
        picker = next
      },
      cellSlicers,
      setCellSlicers: (updater) => {
        cellSlicers = updater(cellSlicers)
      },
      onSyncBindingDefinedName: (action) => synced.push(action),
      existingDefinedNames: () => synced.filter((a) => a.kind === 'upsert').map((a) => a.name),
      timelines: [],
      timelinePicker: null,
      setTimelines: () => undefined,
      setTimelinePicker: () => undefined,
      setMessage: (msg) => messages.push(msg),
      setPendingEdits: () => undefined,
    })

    // 1. Open picker outside a pivot -> enters cell mode with discovered dropdown cell
    handleOpenSlicerPicker(makeCtx())
    expect(picker).not.toBeNull()
    expect(picker!.mode).toBe('cell')
    expect(picker!.cellTargets).toHaveLength(1)

    // 2. Create cell slicer -> upserts _ieum_cs_* defined name
    const createErr = handleCreateCellSlicer(makeCtx(), picker!.cellTargets[0]!)
    expect(createErr).toBeNull()
    expect(cellSlicers).toHaveLength(1)
    expect(cellSlicers[0]!.bindingName).toMatch(/^_ieum_cs_/)
    expect(synced).toHaveLength(1)
    expect(synced[0]!.kind).toBe('upsert')

    // Persisted defined name round-trips through parseInteractiveBindings & buildCellSlicerFromBinding
    const upserted = synced[0]!
    expect(upserted.kind).toBe('upsert')
    if (upserted.kind === 'upsert') {
      const parsed = parseInteractiveBindings([{ name: upserted.name, ref: upserted.ref }])
      expect(parsed.cellSlicers).toHaveLength(1)
      const rehydrated = buildCellSlicerFromBinding(workbook, parsed.cellSlicers[0]!)
      expect(rehydrated).toMatchObject({
        bindingName: upserted.name,
        target: 'Dashboard!$B$2',
        options: ['전체', 'Seoul', 'Busan'],
        activeValue: DEFAULT_ALL_VALUE,
      })
    }

    // 3. Select "Seoul" -> writes target cell and updates activeValue
    handleCellSlicerSelect(makeCtx(), cellSlicers[0]!.id, 'Seoul')
    expect(cellStores.get('sheet-1')!.B2).toBe('Seoul')
    expect(cellSlicers[0]!.activeValue).toBe('Seoul')

    // 4. Clear -> restores allValue
    handleCellSlicerClear(makeCtx(), cellSlicers[0]!.id)
    expect(cellStores.get('sheet-1')!.B2).toBe(DEFAULT_ALL_VALUE)
    expect(cellSlicers[0]!.activeValue).toBe(DEFAULT_ALL_VALUE)

    // 5. Select again, then remove -> restores allValue and deletes _ieum_cs_* defined name
    handleCellSlicerSelect(makeCtx(), cellSlicers[0]!.id, 'Busan')
    expect(cellStores.get('sheet-1')!.B2).toBe('Busan')
    const bindingName = cellSlicers[0]!.bindingName!
    handleRemoveCellSlicer(makeCtx(), cellSlicers[0]!.id)
    expect(cellSlicers).toHaveLength(0)
    expect(cellStores.get('sheet-1')!.B2).toBe(DEFAULT_ALL_VALUE)
    expect(synced[synced.length - 1]).toEqual({ kind: 'delete', name: bindingName })
  })

  it('syncs _ieum_ps_* defined name on pivot slicer create and remove', () => {
    const synced: Array<
      | { readonly kind: 'upsert'; readonly name: string; readonly ref: string }
      | { readonly kind: 'delete'; readonly name: string }
    > = []
    let slicers: readonly SlicerUiState[] = []

    const pivotDef = {
      sourceSheet: 'Data',
      sourceRef: 'A1:B3',
      outputRef: 'D1:E3',
      firstDataRow: 1,
      firstDataCol: 1,
      rowFields: [0],
      colFields: [],
      pageFields: [],
      dataFields: [{ field: 1, name: 'Sum of Val', subtotal: 'sum' }],
      fields: [
        { name: 'Region', sharedItems: ['Seoul', 'Busan'] },
        { name: 'Val', sharedItems: [] },
      ],
      fieldItems: [
        [
          { x: 0, hidden: false },
          { x: 1, hidden: false },
        ],
        [],
      ],
      filters: [],
      unsupported: [],
    }

    const { workbook } = makeMockWorkbook([
      { id: 'sheet-1', name: 'PivotSheet', cells: {} },
      {
        id: 'sheet-2',
        name: 'Data',
        cells: { A1: 'Region', B1: 'Val', A2: 'Seoul', B2: 10, A3: 'Busan', B3: 20 },
      },
    ])

    const lazyState = {
      formulaMode: true,
      flags: { preloadComplete: true, preloadRunning: false },
      file: {
        date1904: false,
        sheets: [
          {
            id: 'sheet-1',
            name: 'PivotSheet',
            pivotTables: [
              { path: 'xl/pivotTables/pivotTable1.xml', cachePath: null, outputRef: 'D1:E3' },
            ],
            pivotRanges: [{ startRow: 0, endRow: 2, startColumn: 3, endColumn: 4 }],
          },
          { id: 'sheet-2', name: 'Data', pivotTables: [], pivotRanges: [] },
        ],
      },
      pivotDefinitions: new Map([['xl/pivotTables/pivotTable1.xml', pivotDef]]),
      editJournal: {
        pivotRefreshUpdates: new Map(),
        pivotAdds: [],
      },
    }

    const makeCtx = (): PivotActionContext => ({
      univerRef: { current: { univerAPI: { getActiveWorkbook: () => workbook } } as never },
      lazyWorkbookRef: { current: lazyState as never },
      pivotEditContextRef: { current: null },
      slicers,
      slicerPicker: {
        mode: 'pivot',
        sheetId: 'sheet-1',
        pivotPath: 'xl/pivotTables/pivotTable1.xml',
        fields: [{ field: 0, name: 'Region' }],
        cellTargets: [],
      },
      setSlicers: (updater) => {
        slicers = updater(slicers)
      },
      setSlicerPicker: () => undefined,
      onSyncBindingDefinedName: (action) => synced.push(action),
      timelines: [],
      timelinePicker: null,
      setTimelines: () => undefined,
      setTimelinePicker: () => undefined,
      setMessage: () => undefined,
      setPendingEdits: () => undefined,
    })

    const err = handleCreateSlicer(makeCtx(), 0)
    expect(err).toBeNull()
    expect(slicers).toHaveLength(1)
    expect(slicers[0]!.bindingName).toMatch(/^_ieum_ps_/)
    expect(synced).toHaveLength(1)
    expect(synced[0]!.kind).toBe('upsert')
    if (synced[0]!.kind === 'upsert') {
      const parsed = parseInteractiveBindings([{ name: synced[0]!.name, ref: synced[0]!.ref }])
      expect(parsed.pivotSlicers).toEqual([
        expect.objectContaining({
          pivotPath: 'xl/pivotTables/pivotTable1.xml',
          sheet: 'PivotSheet',
          field: 'Region',
        }),
      ])
    }

    const psName = slicers[0]!.bindingName!
    handleRemoveSlicer(makeCtx(), slicers[0]!.id)
    expect(slicers).toHaveLength(0)
    expect(synced[synced.length - 1]).toEqual({ kind: 'delete', name: psName })
  })

  it('routes ribbon slicer-open command to the unified slicer picker outside pivots', () => {
    const { workbook } = makeMockWorkbook([
      {
        id: 'sheet-1',
        name: 'Dashboard',
        cells: { A2: 'Region', B2: DEFAULT_ALL_VALUE },
        validations: [
          {
            type: 'list',
            formula1: '전체,Seoul,Busan',
            ranges: [{ startRow: 1, endRow: 1, startColumn: 1, endColumn: 1 }],
          },
        ],
      },
    ])

    let picker: SlicerPickerState | null = null
    const runtime = { univerAPI: { getActiveWorkbook: () => workbook } }
    const pivotCtx: PivotActionContext = {
      univerRef: { current: runtime as never },
      lazyWorkbookRef: { current: null },
      pivotEditContextRef: { current: null },
      slicers: [],
      slicerPicker: picker,
      setSlicers: () => undefined,
      setSlicerPicker: (next) => {
        picker = next
      },
      timelines: [],
      timelinePicker: null,
      setTimelines: () => undefined,
      setTimelinePicker: () => undefined,
      setMessage: () => undefined,
      setPendingEdits: () => undefined,
    }
    const ribbonCtx = {
      univerRef: { current: runtime },
      lazyWorkbookRef: { current: null },
      pivotContext: () => pivotCtx,
      setMessage: () => undefined,
    } as unknown as RibbonCommandContext

    handleRibbonCommand(ribbonCtx, 'slicer-open')
    expect(picker).not.toBeNull()
    expect(picker!.mode).toBe('cell')
    expect(picker!.cellTargets).toHaveLength(1)
  })
})
