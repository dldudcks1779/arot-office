import { describe, expect, it } from 'vitest'
import type { FilterModel } from '@univerjs/sheets-filter'
import {
  filterNeedsResidentCells,
  isLargeFilterSheet,
  usesStreamedFilter,
} from '../src/renderer/large-filter'
import type { LazyWorkbookState } from '../src/renderer/univer-state'

// Ten sheets of 5 000 rows × 12 columns: past formula mode, within Full Load.
const tenSheets = Array.from({ length: 10 }, (_, i) => ({
  id: `s${i}`,
  rowCount: 5_000,
  columnCount: 12,
  storedCellCount: 60_000,
  valueCellCount: 60_000,
}))

function workbook(
  overrides: {
    formulaMode?: boolean
    preloadComplete?: boolean
    added?: string[]
    sheets?: typeof tenSheets
  } = {},
): LazyWorkbookState {
  return {
    formulaMode: overrides.formulaMode ?? false,
    flags: { preloadComplete: overrides.preloadComplete ?? false },
    file: { sheets: overrides.sheets ?? tenSheets },
    editJournal: { sheets: { added: new Set(overrides.added ?? []) } },
  } as unknown as LazyWorkbookState
}

function model(columns: Record<string, unknown>[]): FilterModel {
  return {
    getAllFilterColumns: () =>
      columns.map((data, i) => [i, { getColumnData: () => ({ colId: i, ...data }) }]),
  } as unknown as FilterModel
}

describe('which filters Rust evaluates', () => {
  it('streams a value-mode workbook within the Full Load budget instead of loading it all', () => {
    const state = workbook()
    expect(usesStreamedFilter(state, 's3')).toBe(true)
    expect(isLargeFilterSheet(state, 's3')).toBe(false)
  })

  it('streams a workbook past the budget, as before', () => {
    const huge = tenSheets.map((sheet) => ({
      ...sheet,
      rowCount: 200_000,
      storedCellCount: 2_400_000,
      valueCellCount: 2_400_000,
    }))
    const state = workbook({ sheets: huge })
    expect(usesStreamedFilter(state, 's0')).toBe(true)
    expect(isLargeFilterSheet(state, 's0')).toBe(true)
  })

  it('leaves formula mode, a fully loaded workbook and sheets added this session to Univer', () => {
    expect(usesStreamedFilter(workbook({ formulaMode: true }), 's0')).toBe(false)
    expect(usesStreamedFilter(workbook({ preloadComplete: true }), 's0')).toBe(false)
    expect(usesStreamedFilter(workbook({ added: ['s0'] }), 's0')).toBe(false)
    expect(usesStreamedFilter(workbook({ added: ['s0'] }), 's1')).toBe(true)
  })

  it('asks for resident cells only when a colour criterion is involved', () => {
    const set = 'sheet.command.set-filter-criteria'
    expect(
      filterNeedsResidentCells(
        set,
        { col: 0, criteria: { colId: 0, filters: { filters: ['a'] } } },
        model([]),
      ),
    ).toBe(false)
    expect(
      filterNeedsResidentCells(
        set,
        { col: 0, criteria: { colId: 0, customFilters: { customFilters: [{ val: 1 }] } } },
        null,
      ),
    ).toBe(false)
    expect(filterNeedsResidentCells(set, { col: 0, criteria: null }, null)).toBe(false)
    expect(
      filterNeedsResidentCells(
        set,
        { col: 0, criteria: { colId: 0, colorFilters: { cellFillColors: ['#ff0000'] } } },
        null,
      ),
    ).toBe(true)
    // A colour criterion already on another column would be dropped by Rust.
    const coloured = model([
      { filters: { filters: ['a'] } },
      { colorFilters: { cellTextColors: ['#000'] } },
    ])
    expect(
      filterNeedsResidentCells('sheet.command.clear-filter-criteria', undefined, coloured),
    ).toBe(true)
    expect(
      filterNeedsResidentCells(
        'sheet.operation.open-filter-panel',
        { col: 0 },
        model([{ filters: {} }]),
      ),
    ).toBe(false)
  })
})
