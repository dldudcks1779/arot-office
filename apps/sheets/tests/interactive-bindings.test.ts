/** @vitest-environment jsdom */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { applyDefinedNamesState } from '@genoffice/xlsx-gateway/gateway/xlsx-defined-names'
import {
  NameManagerDialog,
  visibleDefinedNameRows,
  type DefinedNameRow,
} from '../src/renderer/NameManagerDialog'
import {
  CELL_SLICER_PREFIX,
  CHART_FILTER_PREFIX,
  DEFAULT_ALL_VALUE,
  INTERACTIVE_BINDING_VERSION,
  INTERNAL_BINDING_PREFIX,
  PIVOT_SLICER_PREFIX,
  decodeExcelStringLiteral,
  encodeCellSlicerBinding,
  encodeCellSlicerRef,
  encodeChartFilterBinding,
  encodeChartFilterRef,
  encodeExcelStringLiteral,
  encodeInteractiveBinding,
  encodePivotSlicerBinding,
  encodePivotSlicerRef,
  formatBindingDefinedName,
  formatInteractiveBindingsContext,
  formatSheetQualifiedRef,
  isInternalBindingDefinedName,
  isValidBindingId,
  matchChartFilterBinding,
  nextBindingId,
  parseBindingDefinedName,
  parseInteractiveBindings,
  parseSheetQualifiedRef,
  parseTargetCellRef,
  resolveChartFilterBindings,
  rewriteBindingsForSheetRename,
  type ChartBindingCandidate,
} from '../src/renderer/interactive-bindings'

const MINIMAL_WORKBOOK_XML =
  '<workbook><sheets><sheet name="Dashboard" sheetId="1" r:id="rId1"/>' +
  '<sheet name="Sales Q1" sheetId="2" r:id="rId2"/></sheets><calcPr/></workbook>'

describe('interactive binding prefixes and names', () => {
  it('identifies _ieum_* defined names and ignores normal and Excel built-in names', () => {
    expect(INTERNAL_BINDING_PREFIX).toBe('_ieum_')
    expect(CHART_FILTER_PREFIX).toBe('_ieum_cf_')
    expect(CELL_SLICER_PREFIX).toBe('_ieum_cs_')
    expect(PIVOT_SLICER_PREFIX).toBe('_ieum_ps_')

    expect(isInternalBindingDefinedName('_ieum_cf_sales')).toBe(true)
    expect(isInternalBindingDefinedName('_ieum_cs_region_1')).toBe(true)
    expect(isInternalBindingDefinedName('_ieum_ps_dept')).toBe(true)
    expect(isInternalBindingDefinedName('_ieum_future_v2')).toBe(true)
    expect(isInternalBindingDefinedName('_IEUM_CF_CASE')).toBe(true)

    expect(isInternalBindingDefinedName('SalesTotal')).toBe(false)
    expect(isInternalBindingDefinedName('_xlnm._FilterDatabase')).toBe(false)
    expect(isInternalBindingDefinedName('ieum_cf_1')).toBe(false)
    expect(isInternalBindingDefinedName('')).toBe(false)
  })

  it('validates binding ids against [a-z0-9_]{1,32}', () => {
    expect(isValidBindingId('a')).toBe(true)
    expect(isValidBindingId('sales_2026_q1')).toBe(true)
    expect(isValidBindingId('a'.repeat(32))).toBe(true)

    expect(isValidBindingId('')).toBe(false)
    expect(isValidBindingId('a'.repeat(33))).toBe(false)
    expect(isValidBindingId('Sales')).toBe(false)
    expect(isValidBindingId('sales-1')).toBe(false)
    expect(isValidBindingId('sales 1')).toBe(false)
    expect(isValidBindingId('매출')).toBe(false)

    expect(formatBindingDefinedName('chartFilter', 'rev_1')).toBe('_ieum_cf_rev_1')
    expect(formatBindingDefinedName('cellSlicer', 'region')).toBe('_ieum_cs_region')
    expect(formatBindingDefinedName('pivotSlicer', 'dept')).toBe('_ieum_ps_dept')
    expect(() => formatBindingDefinedName('chartFilter', 'INVALID')).toThrow()
    expect(() => formatBindingDefinedName('cellSlicer', '')).toThrow()

    expect(parseBindingDefinedName('_ieum_cf_rev_1')).toEqual({ kind: 'chartFilter', id: 'rev_1' })
    expect(parseBindingDefinedName('_ieum_cs_region')).toEqual({ kind: 'cellSlicer', id: 'region' })
    expect(parseBindingDefinedName('_ieum_ps_dept')).toEqual({ kind: 'pivotSlicer', id: 'dept' })
    expect(parseBindingDefinedName('_ieum_cf_')).toBeNull()
    expect(parseBindingDefinedName('_ieum_cf_UPPER')).toBeNull()
    expect(parseBindingDefinedName('_ieum_xx_abc')).toBeNull()
    expect(parseBindingDefinedName('Revenue')).toBeNull()
  })

  it('generates unique valid binding ids avoiding collisions', () => {
    const existing = ['_ieum_cf_region', '_ieum_cf_region_2', 'SalesTotal']
    const id = nextBindingId(existing, 'chartFilter', 'Region!')
    expect(id).toBe('region_3')
    expect(isValidBindingId(id)).toBe(true)

    const longId = nextBindingId(['_ieum_cs_' + 'a'.repeat(32)], 'cellSlicer', 'a'.repeat(40))
    expect(isValidBindingId(longId)).toBe(true)
    expect(longId).not.toBe('a'.repeat(32))
  })
})

describe('Excel string literal codec', () => {
  it('encodes JSON as an Excel string literal with doubled quotes and no leading =', () => {
    const json = JSON.stringify({ v: 1, title: 'Q1 "Top" Sales', note: "O'Brien\\path" })
    const literal = encodeExcelStringLiteral(json)
    expect(literal.startsWith('"')).toBe(true)
    expect(literal.endsWith('"')).toBe(true)
    expect(literal.startsWith('=')).toBe(false)
    expect(literal).toContain('""v"":1')

    expect(decodeExcelStringLiteral(literal)).toBe(json)
    // Univer's getFormulaOrRefString() often prepends '='
    expect(decodeExcelStringLiteral(`=${literal}`)).toBe(json)
    expect(decodeExcelStringLiteral(`  = ${literal}  `)).toBe(json)
  })

  it('rejects non-string formulas and malformed Excel string literals', () => {
    expect(decodeExcelStringLiteral('Sheet1!$A$1')).toBeNull()
    expect(decodeExcelStringLiteral('=SUM(A1:A10)')).toBeNull()
    expect(decodeExcelStringLiteral('"unterminated')).toBeNull()
    expect(decodeExcelStringLiteral('"a"b"')).toBeNull()
    expect(decodeExcelStringLiteral('"""')).toBeNull()
    expect(decodeExcelStringLiteral('')).toBeNull()
    expect(decodeExcelStringLiteral('""')).toBe('')
    expect(decodeExcelStringLiteral('""""')).toBe('"')
  })

  it('round-trips through xlsx-gateway applyDefinedNamesState without errors', () => {
    const cf = encodeChartFilterBinding('rev_by_region', {
      chartKey: 'xl/charts/chart1.xml',
      sheet: 'Dashboard',
      chartTitle: '매출 "Q1" & 비교',
      target: "'Sales Q1'!$B$3",
    })
    const cs = encodeCellSlicerBinding('region_filter', {
      title: '지역 선택',
      target: 'Dashboard!$B$2',
      options: "'Sales Q1'!$A$2:$A$50",
    })
    const ps = encodePivotSlicerBinding('dept_pivot', {
      pivotPath: 'xl/pivotTables/pivotTable1.xml',
      sheet: 'Dashboard',
      field: '부서',
    })

    const xml = applyDefinedNamesState(MINIMAL_WORKBOOK_XML, {
      names: [
        { name: cf.name, formula: cf.ref },
        { name: cs.name, formula: cs.ref },
        { name: ps.name, formula: ps.ref },
      ],
      preserveNames: [],
    })

    expect(xml).toContain(`name="${cf.name}"`)
    expect(xml).toContain(`name="${cs.name}"`)
    expect(xml).toContain(`name="${ps.name}"`)
    // XML text escaping preserves & while keeping Excel literal intact
    expect(xml).toContain('&amp;')
  })
})

describe('sheet-qualified reference helpers', () => {
  it('formats and parses sheet references including spaces, quotes, special chars, and Korean', () => {
    expect(formatSheetQualifiedRef('Dashboard', '$B$3')).toBe('Dashboard!$B$3')
    expect(formatSheetQualifiedRef('대시보드', '$B$3')).toBe('대시보드!$B$3')
    expect(formatSheetQualifiedRef('Sales Q1', '$B$3')).toBe("'Sales Q1'!$B$3")
    expect(formatSheetQualifiedRef("O'Brien", '$B$3')).toBe("'O''Brien'!$B$3")
    expect(formatSheetQualifiedRef('2026_Report', '$A$2:$A$10')).toBe("'2026_Report'!$A$2:$A$10")
    expect(formatSheetQualifiedRef('Q1-Sales', '$B$3')).toBe("'Q1-Sales'!$B$3")
    expect(formatSheetQualifiedRef('Q1! Sales', '$B$3')).toBe("'Q1! Sales'!$B$3")
    expect(formatSheetQualifiedRef('A1', '$B$3')).toBe("'A1'!$B$3")

    expect(parseSheetQualifiedRef('Dashboard!$B$3')).toEqual({
      sheetName: 'Dashboard',
      rawRange: '$B$3',
      range: 'B3',
    })
    expect(parseSheetQualifiedRef("'Sales Q1'!$A$2:$A$50")).toEqual({
      sheetName: 'Sales Q1',
      rawRange: '$A$2:$A$50',
      range: 'A2:A50',
    })
    expect(parseSheetQualifiedRef("'O''Brien'!$B$3")).toEqual({
      sheetName: "O'Brien",
      rawRange: '$B$3',
      range: 'B3',
    })
    expect(parseSheetQualifiedRef("'Q1! Sales'!$C$5")).toEqual({
      sheetName: 'Q1! Sales',
      rawRange: '$C$5',
      range: 'C5',
    })
    expect(parseSheetQualifiedRef('B3')).toBeNull()
    expect(parseSheetQualifiedRef("'Unclosed!$B$3")).toBeNull()

    expect(parseTargetCellRef("'Sales Q1'!$B$3")).toEqual({
      sheetName: 'Sales Q1',
      rawCell: '$B$3',
      cell: 'B3',
    })
    expect(parseTargetCellRef('Dashboard!$A$1:$B$2')).toBeNull()
  })
})

describe('parseInteractiveBindings and round-trip encoding', () => {
  it('encodes and parses all 3 binding kinds from plain and Univer defined-name shapes', () => {
    expect(INTERACTIVE_BINDING_VERSION).toBe(1)
    expect(DEFAULT_ALL_VALUE).toBe('전체')

    const cf = encodeChartFilterBinding('chart_1', {
      chartKey: 'xl/charts/chart1.xml',
      sheet: '대시보드',
      chartTitle: '지역별 매출',
      target: '대시보드!$B$3',
    })
    const cs = encodeCellSlicerBinding('slicer_1', {
      title: '지역',
      target: "'Sales Q1'!$B$2",
      options: "'Raw Data'!$A$2:$A$20",
      allValue: 'All',
    })
    const ps = encodePivotSlicerBinding('pivot_1', {
      pivotPath: 'xl/pivotTables/pivotTable1.xml',
      sheet: 'Pivot Summary',
      field: 'Region',
    })

    const parsed = parseInteractiveBindings([
      // Plain { name, ref }
      cf,
      // File-style { name, formula }
      { name: cs.name, formula: cs.ref },
      // Univer-style { getName(), getFormulaOrRefString() } with leading '='
      {
        getName: () => ps.name,
        getFormulaOrRefString: () => `=${ps.ref}`,
      },
      // Non-internal name ignored
      { name: 'UserRange', ref: 'Dashboard!$A$1:$D$10' },
    ])

    expect(parsed.chartFilters).toEqual([
      {
        kind: 'chartFilter',
        id: 'chart_1',
        name: '_ieum_cf_chart_1',
        v: 1,
        chartKey: 'xl/charts/chart1.xml',
        sheet: '대시보드',
        chartTitle: '지역별 매출',
        target: '대시보드!$B$3',
        allValue: '전체',
      },
    ])
    expect(parsed.cellSlicers).toEqual([
      {
        kind: 'cellSlicer',
        id: 'slicer_1',
        name: '_ieum_cs_slicer_1',
        v: 1,
        title: '지역',
        target: "'Sales Q1'!$B$2",
        options: "'Raw Data'!$A$2:$A$20",
        allValue: 'All',
      },
    ])
    expect(parsed.pivotSlicers).toEqual([
      {
        kind: 'pivotSlicer',
        id: 'pivot_1',
        name: '_ieum_ps_pivot_1',
        v: 1,
        pivotPath: 'xl/pivotTables/pivotTable1.xml',
        sheet: 'Pivot Summary',
        field: 'Region',
      },
    ])

    // Unified encoder round-trips parsed bindings verbatim
    expect(encodeInteractiveBinding(parsed.chartFilters[0]!)).toEqual(cf)
    expect(encodeInteractiveBinding(parsed.cellSlicers[0]!)).toEqual(cs)
    expect(encodeInteractiveBinding(parsed.pivotSlicers[0]!)).toEqual(ps)
  })

  it('omits empty optional fields (chartTitle, options) and defaults allValue to 전체', () => {
    const cfRef = encodeChartFilterRef({
      chartKey: 'added-chart-1',
      sheet: 'Sheet1',
      chartTitle: '   ',
      target: 'Sheet1!$C$2',
    })
    const csRef = encodeCellSlicerRef({
      title: 'Category',
      target: 'Sheet1!$C$3',
      options: '',
    })
    const parsed = parseInteractiveBindings([
      { name: '_ieum_cf_no_title', ref: cfRef },
      { name: '_ieum_cs_no_opts', ref: csRef },
    ])

    expect(parsed.chartFilters[0]).toEqual({
      kind: 'chartFilter',
      id: 'no_title',
      name: '_ieum_cf_no_title',
      v: 1,
      chartKey: 'added-chart-1',
      sheet: 'Sheet1',
      target: 'Sheet1!$C$2',
      allValue: '전체',
    })
    expect('chartTitle' in parsed.chartFilters[0]!).toBe(false)

    expect(parsed.cellSlicers[0]).toEqual({
      kind: 'cellSlicer',
      id: 'no_opts',
      name: '_ieum_cs_no_opts',
      v: 1,
      title: 'Category',
      target: 'Sheet1!$C$3',
      allValue: '전체',
    })
    expect('options' in parsed.cellSlicers[0]!).toBe(false)
  })

  it('silently skips malformed, incompatible-version, or incomplete entries without throwing', () => {
    const validPs = encodePivotSlicerBinding('ok_1', {
      pivotPath: 'xl/pivotTables/pivotTable1.xml',
      sheet: 'Sheet1',
      field: 'Channel',
    })

    const parsed = parseInteractiveBindings([
      // Bad JSON
      { name: '_ieum_cf_bad_json', ref: '"{not json}"' },
      // Non-string formula
      { name: '_ieum_cf_formula', ref: 'Sheet1!$A$1' },
      // Wrong version
      {
        name: '_ieum_cf_v2',
        ref: encodeExcelStringLiteral(
          JSON.stringify({
            v: 2,
            chartKey: 'xl/charts/chart1.xml',
            sheet: 'Sheet1',
            target: 'Sheet1!$B$2',
            allValue: '전체',
          }),
        ),
      },
      // Missing required field (target)
      {
        name: '_ieum_cf_missing_target',
        ref: encodeExcelStringLiteral(
          JSON.stringify({
            v: 1,
            chartKey: 'xl/charts/chart1.xml',
            sheet: 'Sheet1',
            allValue: '전체',
          }),
        ),
      },
      // Invalid target ref (not a sheet-qualified cell)
      {
        name: '_ieum_cf_bad_target',
        ref: encodeExcelStringLiteral(
          JSON.stringify({
            v: 1,
            chartKey: 'xl/charts/chart1.xml',
            sheet: 'Sheet1',
            target: 'B2',
            allValue: '전체',
          }),
        ),
      },
      // Missing allValue on cell slicer
      {
        name: '_ieum_cs_no_all',
        ref: encodeExcelStringLiteral(
          JSON.stringify({
            v: 1,
            title: 'Region',
            target: 'Sheet1!$B$2',
          }),
        ),
      },
      // Wrong optional field type
      {
        name: '_ieum_cs_bad_opts',
        ref: encodeExcelStringLiteral(
          JSON.stringify({
            v: 1,
            title: 'Region',
            target: 'Sheet1!$B$2',
            options: 42,
            allValue: '전체',
          }),
        ),
      },
      // Missing field on pivot slicer
      {
        name: '_ieum_ps_no_field',
        ref: encodeExcelStringLiteral(
          JSON.stringify({
            v: 1,
            pivotPath: 'xl/pivotTables/pivotTable1.xml',
            sheet: 'Sheet1',
          }),
        ),
      },
      // Invalid prefix / id
      { name: '_ieum_cf_UPPER', ref: validPs.ref },
      { name: '_ieum_cf_' + 'a'.repeat(33), ref: validPs.ref },
      { name: '_ieum_unknown_1', ref: validPs.ref },
      // Non-object JSON
      { name: '_ieum_ps_arr', ref: encodeExcelStringLiteral('[1,2,3]') },
      // Throwing Univer entry
      {
        getName: () => '_ieum_cf_throws',
        getFormulaOrRefString: () => {
          throw new Error('corrupted')
        },
      },
      // Valid entry survives alongside all bad entries
      validPs,
    ])

    expect(parsed.chartFilters).toEqual([])
    expect(parsed.cellSlicers).toEqual([])
    expect(parsed.pivotSlicers).toHaveLength(1)
    expect(parsed.pivotSlicers[0]?.id).toBe('ok_1')
  })
})

describe('chart reopen matching priority', () => {
  const candidates: ChartBindingCandidate[] = [
    {
      visualId: 'visual-1',
      chartPath: 'xl/charts/chart1.xml',
      sheet: 'Dashboard',
      title: 'Revenue by Region',
    },
    {
      visualId: 'visual-2',
      chartPath: 'xl/charts/chart2.xml',
      sheet: 'Dashboard',
      title: 'Revenue by Region',
    },
    {
      visualId: 'added-chart-3',
      sheet: 'Dashboard',
      title: 'Monthly Trend',
    },
    {
      visualId: 'visual-4',
      chartPath: 'xl/charts/chart4.xml',
      sheet: 'OtherSheet',
      title: 'Unique Title',
    },
    {
      visualId: 'visual-5',
      chartPath: 'xl/charts/chart5.xml',
      sheet: 'Dashboard',
      title: '',
    },
  ]

  it('prefers chartPath match over visualId and same-sheet chartTitle', () => {
    const matched = matchChartFilterBinding(
      {
        chartKey: 'xl/charts/chart2.xml',
        sheet: 'Dashboard',
        chartTitle: 'Revenue by Region',
      },
      candidates,
    )
    expect(matched?.visualId).toBe('visual-2')
  })

  it('matches by visualId when chartPath is not set (session-added chart)', () => {
    const matched = matchChartFilterBinding(
      {
        chartKey: 'added-chart-3',
        sheet: 'Dashboard',
        chartTitle: 'Old Title',
      },
      candidates,
    )
    expect(matched?.visualId).toBe('added-chart-3')
  })

  it('falls back to same-sheet chartTitle when chartKey changed on reopen', () => {
    const matched = matchChartFilterBinding(
      {
        chartKey: 'xl/charts/chart99.xml',
        sheet: 'Dashboard',
        chartTitle: 'Monthly Trend',
      },
      candidates,
    )
    expect(matched?.visualId).toBe('added-chart-3')

    // Must not match chart with same title on a DIFFERENT sheet
    const wrongSheet = matchChartFilterBinding(
      {
        chartKey: 'xl/charts/chart99.xml',
        sheet: 'Dashboard',
        chartTitle: 'Unique Title',
      },
      candidates,
    )
    expect(wrongSheet).toBeNull()

    // Untitled binding never matches untitled charts by empty title
    const untitled = matchChartFilterBinding(
      {
        chartKey: 'xl/charts/chart99.xml',
        sheet: 'Dashboard',
        chartTitle: '',
      },
      candidates,
    )
    expect(untitled).toBeNull()
  })

  it('resolves exact key matches before title fallbacks so fallbacks do not steal claimed charts', () => {
    const bindings = parseInteractiveBindings([
      // Fallback binding appears first in list, shares title with visual-1 and visual-2
      encodeChartFilterBinding('fallback', {
        chartKey: 'xl/charts/chart99.xml',
        sheet: 'Dashboard',
        chartTitle: 'Revenue by Region',
        target: 'Dashboard!$B$4',
      }),
      // Exact chartPath binding targets visual-1
      encodeChartFilterBinding('exact', {
        chartKey: 'xl/charts/chart1.xml',
        sheet: 'Dashboard',
        chartTitle: 'Revenue by Region',
        target: 'Dashboard!$B$3',
      }),
    ]).chartFilters

    const resolved = resolveChartFilterBindings(bindings, candidates)
    expect(resolved.find((r) => r.binding.id === 'exact')?.chart.visualId).toBe('visual-1')
    expect(resolved.find((r) => r.binding.id === 'fallback')?.chart.visualId).toBe('visual-2')
  })
})

describe('rewriteBindingsForSheetRename', () => {
  it('rewrites sheet, target, and options across all 3 binding kinds with proper Excel quoting', () => {
    const initial = parseInteractiveBindings([
      encodeChartFilterBinding('cf_both', {
        chartKey: 'xl/charts/chart1.xml',
        sheet: '대시보드',
        chartTitle: '매출',
        target: '대시보드!$B$3',
      }),
      encodeChartFilterBinding('cf_target_only', {
        chartKey: 'xl/charts/chart2.xml',
        sheet: 'Summary',
        target: '대시보드!$C$4',
      }),
      encodeCellSlicerBinding('cs_both', {
        title: '지역',
        target: '대시보드!$B$2',
        options: '대시보드!$A$2:$A$10',
      }),
      encodeCellSlicerBinding('cs_opts_only', {
        title: '제품',
        target: 'Summary!$B$2',
        options: "'대시보드'!$D$2:$D$30",
      }),
      encodePivotSlicerBinding('ps_match', {
        pivotPath: 'xl/pivotTables/pivotTable1.xml',
        sheet: '대시보드',
        field: '부서',
      }),
      encodePivotSlicerBinding('ps_other', {
        pivotPath: 'xl/pivotTables/pivotTable2.xml',
        sheet: 'Other',
        field: 'Region',
      }),
    ])

    // Rename Korean bare name -> name containing space, leading digit, and apostrophe
    const updates = rewriteBindingsForSheetRename(initial, '대시보드', "2026 O'Brien Sales")
    expect(updates.map((u) => u.name)).toEqual([
      '_ieum_cf_cf_both',
      '_ieum_cf_cf_target_only',
      '_ieum_cs_cs_both',
      '_ieum_cs_cs_opts_only',
      '_ieum_ps_ps_match',
    ])

    // Re-parse updated definitions and verify exact rewritten fields
    const reparsed = parseInteractiveBindings(updates)
    expect(reparsed.chartFilters[0]).toMatchObject({
      id: 'cf_both',
      sheet: "2026 O'Brien Sales",
      target: "'2026 O''Brien Sales'!$B$3",
    })
    expect(reparsed.chartFilters[1]).toMatchObject({
      id: 'cf_target_only',
      sheet: 'Summary',
      target: "'2026 O''Brien Sales'!$C$4",
    })
    expect(reparsed.cellSlicers[0]).toMatchObject({
      id: 'cs_both',
      target: "'2026 O''Brien Sales'!$B$2",
      options: "'2026 O''Brien Sales'!$A$2:$A$10",
    })
    expect(reparsed.cellSlicers[1]).toMatchObject({
      id: 'cs_opts_only',
      target: 'Summary!$B$2',
      options: "'2026 O''Brien Sales'!$D$2:$D$30",
    })
    expect(reparsed.pivotSlicers[0]).toMatchObject({
      id: 'ps_match',
      sheet: "2026 O'Brien Sales",
    })

    // Rename back to a simple bare identifier and verify quotes drop cleanly
    const backUpdates = rewriteBindingsForSheetRename(reparsed, "2026 O'Brien Sales", 'Dashboard')
    const backParsed = parseInteractiveBindings(backUpdates)
    expect(backParsed.chartFilters[0]).toMatchObject({
      sheet: 'Dashboard',
      target: 'Dashboard!$B$3',
    })
    expect(backParsed.cellSlicers[0]).toMatchObject({
      target: 'Dashboard!$B$2',
      options: 'Dashboard!$A$2:$A$10',
    })
  })

  it('handles no-op renames and case-only renames', () => {
    const bindings = parseInteractiveBindings([
      encodePivotSlicerBinding('p1', {
        pivotPath: 'xl/pivotTables/pivotTable1.xml',
        sheet: 'sales',
        field: 'Region',
      }),
    ])
    expect(rewriteBindingsForSheetRename(bindings, 'sales', 'sales')).toEqual([])
    const caseUpdates = rewriteBindingsForSheetRename(bindings, 'sales', 'Sales')
    expect(caseUpdates).toHaveLength(1)
    expect(parseInteractiveBindings(caseUpdates).pivotSlicers[0]?.sheet).toBe('Sales')
  })
})

describe('formatInteractiveBindingsContext', () => {
  it('returns empty string when there are no interactive bindings', () => {
    const empty = parseInteractiveBindings([])
    expect(formatInteractiveBindingsContext(empty)).toBe('')
  })

  it('formats a structured Interactive bindings summary for AI context', () => {
    const bindings = parseInteractiveBindings([
      encodeChartFilterBinding('rev', {
        chartKey: 'xl/charts/chart1.xml',
        sheet: 'Dashboard',
        chartTitle: 'Regional Revenue',
        target: 'Dashboard!$B$3',
      }),
      encodeCellSlicerBinding('reg', {
        title: 'Region',
        target: 'Dashboard!$B$2',
        options: 'Data!$A$2:$A$50',
        allValue: 'All',
      }),
      encodePivotSlicerBinding('dept', {
        pivotPath: 'xl/pivotTables/pivotTable1.xml',
        sheet: 'Pivot',
        field: 'Department',
      }),
    ])

    const text = formatInteractiveBindingsContext(bindings)
    expect(text).toContain('Interactive bindings:')
    expect(text).toContain('_ieum_cf_rev')
    expect(text).toContain('xl/charts/chart1.xml')
    expect(text).toContain('Regional Revenue')
    expect(text).toContain('Dashboard!$B$3')
    expect(text).toContain('_ieum_cs_reg')
    expect(text).toContain('Data!$A$2:$A$50')
    expect(text).toContain('_ieum_ps_dept')
    expect(text).toContain('xl/pivotTables/pivotTable1.xml')
    expect(text).toContain('Department')
  })
})

describe('NameManagerDialog hides _ieum_* bindings', () => {
  const rows: DefinedNameRow[] = [
    { name: 'Revenue', ref: '=Dashboard!$B$2:$B$10', scopeSheetId: null, scopeLabel: 'Workbook' },
    {
      name: '_ieum_cf_rev',
      ref: `=${encodeChartFilterRef({
        chartKey: 'xl/charts/chart1.xml',
        sheet: 'Dashboard',
        target: 'Dashboard!$B$3',
      })}`,
      scopeSheetId: null,
      scopeLabel: 'Workbook',
    },
    {
      name: '_ieum_cs_region',
      ref: `=${encodeCellSlicerRef({ title: 'Region', target: 'Dashboard!$B$2' })}`,
      scopeSheetId: null,
      scopeLabel: 'Workbook',
    },
    {
      name: '_ieum_ps_dept',
      ref: `=${encodePivotSlicerRef({
        pivotPath: 'xl/pivotTables/pivotTable1.xml',
        sheet: 'Pivot',
        field: 'Dept',
      })}`,
      scopeSheetId: null,
      scopeLabel: 'Workbook',
    },
    { name: 'TaxRate', ref: '=0.1', scopeSheetId: 'sheet-1', scopeLabel: 'Dashboard' },
  ]

  it('filters _ieum_* rows out of visibleDefinedNameRows', () => {
    expect(visibleDefinedNameRows(rows).map((r) => r.name)).toEqual(['Revenue', 'TaxRate'])
  })

  it('renders only user defined names and hides _ieum_* entries in NameManagerDialog', () => {
    const html = renderToStaticMarkup(
      createElement(NameManagerDialog, {
        names: rows,
        sheets: [{ id: 'sheet-1', name: 'Dashboard' }],
        onAction: () => null,
        onClose: () => undefined,
      }),
    )
    expect(html).toContain('Revenue')
    expect(html).toContain('TaxRate')
    expect(html).not.toContain('_ieum_cf_rev')
    expect(html).not.toContain('_ieum_cs_region')
    expect(html).not.toContain('_ieum_ps_dept')
    expect(html).not.toContain('name-manager-empty')
  })

  it('renders the empty state when all defined names are internal _ieum_* bindings', () => {
    const internalOnly = rows.filter((r) => isInternalBindingDefinedName(r.name))
    const html = renderToStaticMarkup(
      createElement(NameManagerDialog, {
        names: internalOnly,
        sheets: [{ id: 'sheet-1', name: 'Dashboard' }],
        onAction: () => null,
        onClose: () => undefined,
      }),
    )
    expect(html).toContain('name-manager-empty')
    expect(html).not.toContain('_ieum_cf_rev')
  })
})
