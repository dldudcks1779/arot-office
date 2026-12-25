import { describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import {
  cellSelectionHandles,
  cellSelectionMenuAnchor,
  hwpTableCapabilities,
  hwpTableReasonKey,
  normalizeSplitParams,
  selectionRangeSpan,
  type MobileTableState,
} from '../src/renderer/editors/hwpTableModel'
import { hwpTableStrings, translateHwpTable } from '../src/renderer/i18n/hwpTable'

function baseState(patch: Partial<MobileTableState> = {}): MobileTableState {
  return {
    inTable: true,
    row: 1,
    col: 0,
    rowSpan: 1,
    colSpan: 1,
    rowCount: 4,
    colCount: 3,
    isMergedCell: false,
    inCellSelectionMode: false,
    selectionRange: null,
    hasMultiCellSelection: false,
    isNested: false,
    selectionBounds: null,
    ...patch,
  }
}

describe('hwpTableModel capabilities and split validation', () => {
  it('computes enabled/disabled flags for single cell, merged cell, 1-row/1-col, and multi-cell selection', () => {
    const single = hwpTableCapabilities(baseState())
    expect(single.canMerge).toBe(false)
    expect(single.canDeleteRow).toBe(true)
    expect(single.canDeleteCol).toBe(true)
    expect(single.canMergeBeforeSplit).toBe(false)

    const merged = hwpTableCapabilities(baseState({ rowSpan: 2, colSpan: 1, isMergedCell: true }))
    expect(merged.canMergeBeforeSplit).toBe(true)

    const multi = hwpTableCapabilities(
      baseState({
        inCellSelectionMode: true,
        hasMultiCellSelection: true,
        isMergedCell: true,
        selectionRange: { startRow: 0, startCol: 0, endRow: 1, endCol: 1 },
      }),
    )
    expect(multi.canMerge).toBe(true)
    expect(multi.canMergeBeforeSplit).toBe(false)
    expect(multi.canDeleteRow).toBe(true)
    expect(multi.canDeleteCol).toBe(true)

    // Selecting all rows disables deleteRow; selecting all cols disables deleteCol
    const whole = hwpTableCapabilities(
      baseState({
        inCellSelectionMode: true,
        hasMultiCellSelection: true,
        selectionRange: { startRow: 0, startCol: 0, endRow: 3, endCol: 2 },
      }),
    )
    expect(whole.canDeleteRow).toBe(false)
    expect(whole.canDeleteCol).toBe(false)

    // 1x1 table disables both deleteRow and deleteCol
    const oneByOne = hwpTableCapabilities(baseState({ rowCount: 1, colCount: 1 }))
    expect(oneByOne.canDeleteRow).toBe(false)
    expect(oneByOne.canDeleteCol).toBe(false)
  })

  it('computes selection range span and normalizes split parameters', () => {
    expect(selectionRangeSpan(null)).toBeNull()
    expect(selectionRangeSpan({ startRow: 1, startCol: 0, endRow: 2, endCol: 2 })).toEqual({
      rows: 2,
      cols: 3,
    })

    expect(
      normalizeSplitParams({ rows: 1, cols: 1, equalHeight: false, mergeFirst: false }),
    ).toEqual({
      rows: 1,
      cols: 1,
      equalHeight: false,
      mergeFirst: false,
      valid: false,
    })
    expect(
      normalizeSplitParams({ rows: 300, cols: 0, equalHeight: true, mergeFirst: true }),
    ).toEqual({
      rows: 256,
      cols: 1,
      equalHeight: true,
      mergeFirst: true,
      valid: true,
    })
  })

  it('maps studio refusal reason codes to localized i18n keys', () => {
    expect(hwpTableReasonKey('last_row')).toBe('errLastRow')
    expect(hwpTableReasonKey('last_col')).toBe('errLastCol')
    expect(hwpTableReasonKey('need_multi_cells')).toBe('errNeedMulti')
    expect(hwpTableReasonKey('non_rectangular')).toBe('errNonRectangular')
    expect(hwpTableReasonKey('merged_boundary')).toBe('errMergedBoundary')
    expect(hwpTableReasonKey('block_height_overflow')).toBe('errBlockHeightOverflow')
    expect(hwpTableReasonKey('no_room')).toBe('errNoRoom')
    expect(hwpTableReasonKey('nested_refused')).toBe('errNestedRefused')
    expect(hwpTableReasonKey('no_change')).toBeNull()
    expect(hwpTableReasonKey('unknown')).toBe('errGeneric')
  })
})

describe('cell selection handle and floating menu geometry', () => {
  it('places visible start/end handles within viewport and keeps dragged edge visible', () => {
    const bounds = { left: 40, top: 80, right: 240, bottom: 200 }
    expect(cellSelectionHandles(bounds, 390, 700, null)).toEqual([
      { edge: 'start', x: 40, y: 80 },
      { edge: 'end', x: 240, y: 200 },
    ])

    // Top-left scrolled out of view -> hidden unless currently dragged
    const scrolled = { left: 40, top: -30, right: 240, bottom: 120 }
    expect(cellSelectionHandles(scrolled, 390, 700, null)).toEqual([
      { edge: 'end', x: 240, y: 120 },
    ])
    expect(cellSelectionHandles(scrolled, 390, 700, 'start')).toEqual([
      { edge: 'start', x: 40, y: -30 },
      { edge: 'end', x: 240, y: 120 },
    ])
  })

  it('anchors the floating selection menu above when room exists and below when near top', () => {
    expect(
      cellSelectionMenuAnchor({ left: 40, top: 120, right: 240, bottom: 220 }, 390, 700, 48),
    ).toEqual({
      x: 140,
      top: 64,
    })
    expect(
      cellSelectionMenuAnchor({ left: 40, top: 20, right: 240, bottom: 120 }, 390, 700, 48),
    ).toEqual({
      x: 140,
      top: 144,
    })
    expect(cellSelectionMenuAnchor(null, 390, 700, 48)).toBeNull()
  })
})

describe('hwpTable 22-language i18n bundle', () => {
  it('provides all 22 UI languages with identical keys and non-empty translations', () => {
    expect(Object.keys(hwpTableStrings).sort()).toEqual([...LANGS].sort())
    const zhKeys = Object.keys(hwpTableStrings.zh).sort()
    expect(zhKeys.length).toBeGreaterThan(40)
    for (const lang of LANGS) {
      const dict = hwpTableStrings[lang]
      expect(Object.keys(dict).sort(), `${lang} keys`).toEqual(zhKeys)
      for (const key of zhKeys) {
        expect(dict[key as keyof typeof dict].trim().length, `${lang}.${key}`).toBeGreaterThan(0)
      }
    }
    expect(translateHwpTable('ko', 'positionSummary', { row: 2, col: 1, rows: 4, cols: 3 })).toBe(
      '2행 1열 · 4행 × 3열',
    )
    expect(translateHwpTable('tr', 'tableButton')).not.toBe(translateHwpTable('en', 'tableButton'))
  })
})
