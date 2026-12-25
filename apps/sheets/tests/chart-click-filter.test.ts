/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ChartVisualState } from '@genoffice/xlsx-gateway/domain/chart-visual'
import { ChartFormatPane, type DropdownCellCandidate } from '../src/renderer/ChartPanels'
import { DEFAULT_ALL_VALUE, type ChartFilterBinding } from '../src/renderer/interactive-bindings'
import { t } from '../src/renderer/i18n/locale'
import {
  ChartVisual,
  clearVisualSelection,
  getChartElementSelection,
  isClickFilterableChart,
  nextChartFilterValue,
  setChartElementSelection,
  type ChartClickFilterController,
} from '../src/renderer/WorkbookVisuals'

const SAMPLE_BINDING: ChartFilterBinding = {
  kind: 'chartFilter',
  id: 'region_cf',
  name: '_ieum_cf_region_cf',
  v: 1,
  chartKey: 'xl/charts/chart1.xml',
  sheet: 'Dashboard',
  chartTitle: 'Sales by Region',
  target: 'Dashboard!$B$2',
  allValue: DEFAULT_ALL_VALUE,
}

function makeChart(chartTypes: string[], extra: Partial<ChartVisualState> = {}): ChartVisualState {
  return {
    title: 'Sales by Region',
    chartTypes,
    series: [
      {
        name: 'Revenue',
        categories: ['Seoul', 'Busan', 'Daegu'],
        values: [120, 80, 50],
      },
    ],
    ...extra,
  }
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  setChartElementSelection('v1', null)
  clearVisualSelection()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  setChartElementSelection('v1', null)
  clearVisualSelection()
  vi.unstubAllGlobals()
})

describe('chart click-filter helpers', () => {
  it('supports all 7 categorical chart families and excludes scatter/radar', () => {
    expect(isClickFilterableChart({ chartTypes: ['barChart'] })).toBe(true)
    expect(isClickFilterableChart({ chartTypes: ['pieChart'] })).toBe(true)
    expect(isClickFilterableChart({ chartTypes: ['doughnutChart'] })).toBe(true)
    expect(isClickFilterableChart({ chartTypes: ['lineChart'] })).toBe(true)
    expect(isClickFilterableChart({ chartTypes: ['areaChart'] })).toBe(true)
    expect(isClickFilterableChart({ chartTypes: ['barChart', 'lineChart'] })).toBe(true)

    expect(isClickFilterableChart({ chartTypes: ['scatterChart'] })).toBe(false)
    expect(isClickFilterableChart({ chartTypes: ['radarChart'] })).toBe(false)
    expect(isClickFilterableChart({ chartTypes: [] })).toBe(false)
  })

  it('computes toggle behavior with allValue fallback', () => {
    expect(nextChartFilterValue(SAMPLE_BINDING, DEFAULT_ALL_VALUE, 'Seoul')).toBe('Seoul')
    expect(nextChartFilterValue(SAMPLE_BINDING, '', 'Seoul')).toBe('Seoul')
    expect(nextChartFilterValue(SAMPLE_BINDING, 'Busan', 'Seoul')).toBe('Seoul')
    // Clicking the already-active category toggles back to allValue
    expect(nextChartFilterValue(SAMPLE_BINDING, 'Seoul', 'Seoul')).toBe(DEFAULT_ALL_VALUE)
    expect(nextChartFilterValue({ allValue: 'All' }, 'Seoul', 'Seoul')).toBe('All')
  })
})

describe('ChartVisual click cross-filtering', () => {
  const categoricalCases: Array<{
    readonly label: string
    readonly chart: ChartVisualState
  }> = [
    { label: 'column', chart: makeChart(['barChart'], { barDirection: 'col' }) },
    { label: 'bar', chart: makeChart(['barChart'], { barDirection: 'bar' }) },
    { label: 'pie', chart: makeChart(['pieChart']) },
    { label: 'doughnut', chart: makeChart(['doughnutChart']) },
    { label: 'line', chart: makeChart(['lineChart']) },
    { label: 'area', chart: makeChart(['areaChart']) },
    {
      label: 'combo',
      chart: makeChart(['barChart', 'lineChart'], {
        series: [
          {
            name: 'Sales',
            categories: ['Seoul', 'Busan', 'Daegu'],
            values: [120, 80, 50],
            plot: 'barChart',
          },
          {
            name: 'Margin',
            categories: ['Seoul', 'Busan', 'Daegu'],
            values: [20, 15, 10],
            plot: 'lineChart',
          },
        ],
      }),
    },
  ]

  for (const { label, chart } of categoricalCases) {
    it(`applies and toggles click filter on ${label} chart and highlights active category`, () => {
      const onApplyFilter = vi.fn()
      const makeController = (activeValue: string): ChartClickFilterController => ({
        resolve: () => ({ binding: SAMPLE_BINDING, activeValue }),
        onApplyFilter,
      })

      // Unfiltered state: clicking "Seoul" applies "Seoul"
      act(() => {
        root.render(
          createElement(ChartVisual, {
            chart,
            visualId: 'chart-1',
            chartPath: 'xl/charts/chart1.xml',
            sheetId: 'sheet-1',
            chartEditing: { edits: new Map(), onEdit: vi.fn() },
            chartClickFilter: makeController(DEFAULT_ALL_VALUE),
          }),
        )
      })

      const badge = host.querySelector('.chart-filter-badge')
      expect(badge).not.toBeNull()
      expect(badge?.textContent).toContain(t('dlgChartClickFilterBadge'))

      const seoulHit = host.querySelector<SVGElement>(
        '[data-chart-filter-hit="true"][data-filter-category="Seoul"]',
      )
      expect(seoulHit).not.toBeNull()
      act(() => {
        seoulHit!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
      expect(onApplyFilter).toHaveBeenCalledTimes(1)
      expect(onApplyFilter).toHaveBeenCalledWith(SAMPLE_BINDING, 'Seoul')

      // Filtered state ("Seoul"): Seoul is highlighted, Busan is dimmed, clicking Seoul clears to allValue
      act(() => {
        root.render(
          createElement(ChartVisual, {
            chart,
            visualId: 'chart-1',
            chartPath: 'xl/charts/chart1.xml',
            sheetId: 'sheet-1',
            chartEditing: { edits: new Map(), onEdit: vi.fn() },
            chartClickFilter: makeController('Seoul'),
          }),
        )
      })

      const activeHit = host.querySelector<SVGElement>(
        '[data-chart-filter-hit="true"][data-filter-category="Seoul"]',
      )
      const dimmedHit = host.querySelector<SVGElement>(
        '[data-chart-filter-hit="true"][data-filter-category="Busan"]',
      )
      expect(activeHit?.classList.contains('chart-filter-active')).toBe(true)
      expect(dimmedHit?.classList.contains('chart-filter-dimmed')).toBe(true)

      act(() => {
        activeHit!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
      expect(onApplyFilter).toHaveBeenCalledTimes(2)
      expect(onApplyFilter).toHaveBeenLastCalledWith(SAMPLE_BINDING, DEFAULT_ALL_VALUE)
    })
  }

  it('reverts to element formatting selection when formatPaneOpen or inline chart editor is open', () => {
    const onApplyFilter = vi.fn()
    const chart = makeChart(['barChart'], { barDirection: 'col' })

    // Format pane open suppresses click filter
    act(() => {
      root.render(
        createElement(ChartVisual, {
          chart,
          visualId: 'chart-1',
          chartPath: 'xl/charts/chart1.xml',
          sheetId: 'sheet-1',
          chartEditing: { edits: new Map(), onEdit: vi.fn() },
          chartClickFilter: {
            resolve: () => ({ binding: SAMPLE_BINDING, activeValue: DEFAULT_ALL_VALUE }),
            isFormatPaneOpen: () => true,
            onApplyFilter,
          },
        }),
      )
    })

    expect(host.querySelector('[data-chart-filter-hit="true"]')).toBeNull()
    const firstBar = host.querySelector<SVGRectElement>('svg.chart-svg rect')
    expect(firstBar).not.toBeNull()
    act(() => {
      firstBar!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onApplyFilter).not.toHaveBeenCalled()
    expect(getChartElementSelection()).toEqual({
      visualId: 'chart-1',
      element: { kind: 'series', seriesIndex: 0 },
    })

    // Inline editor open also suppresses click filter
    act(() => {
      setChartElementSelection('chart-1', null)
    })
    act(() => {
      root.render(
        createElement(ChartVisual, {
          chart,
          visualId: 'chart-1',
          chartPath: 'xl/charts/chart1.xml',
          sheetId: 'sheet-1',
          chartEditing: { edits: new Map(), onEdit: vi.fn() },
          chartClickFilter: {
            resolve: () => ({ binding: SAMPLE_BINDING, activeValue: DEFAULT_ALL_VALUE }),
            isFormatPaneOpen: false,
            onApplyFilter,
          },
        }),
      )
    })

    const editBtn = host.querySelector<HTMLButtonElement>('.chart-edit-button')
    expect(editBtn).not.toBeNull()
    act(() => {
      editBtn!.click()
    })
    expect(host.querySelector('.chart-editor')).not.toBeNull()
    expect(host.querySelector('[data-chart-filter-hit="true"]')).toBeNull()

    const barWhileEditing = host.querySelector<SVGRectElement>('svg.chart-svg rect')
    act(() => {
      barWhileEditing!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onApplyFilter).not.toHaveBeenCalled()
    expect(getChartElementSelection()).toEqual({
      visualId: 'chart-1',
      element: { kind: 'series', seriesIndex: 0 },
    })
  })

  it('keeps unbound charts and scatter charts identical to default behavior', () => {
    const onApplyFilter = vi.fn()

    // Unbound column chart: no badge, no filter hits, clicking selects series
    act(() => {
      root.render(
        createElement(ChartVisual, {
          chart: makeChart(['barChart']),
          visualId: 'chart-unbound',
          chartEditing: { edits: new Map(), onEdit: vi.fn() },
          chartClickFilter: {
            resolve: () => null,
            onApplyFilter,
          },
        }),
      )
    })
    expect(host.querySelector('.chart-filter-badge')).toBeNull()
    expect(host.querySelector('[data-chart-filter-hit="true"]')).toBeNull()

    // Bound scatter chart: excluded from click filter
    act(() => {
      root.render(
        createElement(ChartVisual, {
          chart: makeChart(['scatterChart']),
          visualId: 'chart-scatter',
          chartPath: 'xl/charts/chart1.xml',
          chartEditing: { edits: new Map(), onEdit: vi.fn() },
          chartClickFilter: {
            resolve: () => ({ binding: SAMPLE_BINDING, activeValue: DEFAULT_ALL_VALUE }),
            onApplyFilter,
          },
        }),
      )
    })
    expect(host.querySelector('.chart-filter-badge')).toBeNull()
    expect(host.querySelector('[data-chart-filter-hit="true"]')).toBeNull()
  })

  it('exposes bind/unbind click-filter entries in the chart context menu', () => {
    const onRequestBind = vi.fn()
    const onUnbindFilter = vi.fn()

    // Unbound -> shows Bind entry
    act(() => {
      root.render(
        createElement(ChartVisual, {
          chart: makeChart(['barChart']),
          visualId: 'chart-1',
          chartPath: 'xl/charts/chart1.xml',
          chartEditing: { edits: new Map(), onEdit: vi.fn() },
          chartClickFilter: {
            resolve: () => null,
            onApplyFilter: vi.fn(),
            onRequestBind,
            onUnbindFilter,
          },
        }),
      )
    })

    const figure = host.querySelector('figure.xlsx-chart')!
    act(() => {
      figure.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, clientX: 50, clientY: 50 }),
      )
    })
    const bindMenuBtn = [
      ...document.body.querySelectorAll<HTMLButtonElement>('.chart-menu button'),
    ].find((btn) => btn.textContent === t('dlgChartClickFilterBind'))
    expect(bindMenuBtn).toBeDefined()
    act(() => {
      bindMenuBtn!.click()
    })
    expect(onRequestBind).toHaveBeenCalledWith('xl/charts/chart1.xml')

    // Bound -> shows Unbind entry
    act(() => {
      root.render(
        createElement(ChartVisual, {
          chart: makeChart(['barChart']),
          visualId: 'chart-1',
          chartPath: 'xl/charts/chart1.xml',
          chartEditing: { edits: new Map(), onEdit: vi.fn() },
          chartClickFilter: {
            resolve: () => ({ binding: SAMPLE_BINDING, activeValue: DEFAULT_ALL_VALUE }),
            onApplyFilter: vi.fn(),
            onRequestBind,
            onUnbindFilter,
          },
        }),
      )
    })

    act(() => {
      host
        .querySelector('figure.xlsx-chart')!
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 50, clientY: 50 }))
    })
    const unbindMenuBtn = [
      ...document.body.querySelectorAll<HTMLButtonElement>('.chart-menu button'),
    ].find((btn) => btn.textContent === t('dlgChartClickFilterUnbind'))
    expect(unbindMenuBtn).toBeDefined()
    act(() => {
      unbindMenuBtn!.click()
    })
    expect(onUnbindFilter).toHaveBeenCalledWith(SAMPLE_BINDING)
  })
})

describe('ChartFormatPane click-filter binding controls', () => {
  const dropdownCells: DropdownCellCandidate[] = [
    {
      target: 'Dashboard!$B$2',
      label: 'Dashboard!B2 (Region)',
      sheetId: 'sheet-1',
      sheetName: 'Dashboard',
      cell: 'B2',
      options: ['전체', 'Seoul', 'Busan'],
      currentValue: '전체',
    },
    {
      target: "'Sales Q1'!$C$3",
      label: 'Sales Q1!C3 (Category)',
      sheetId: 'sheet-2',
      sheetName: 'Sales Q1',
      cell: 'C3',
      options: ['All', 'Tech', 'Office'],
      currentValue: 'All',
    },
  ]

  it('binds a dropdown target cell and allValue and supports unbinding', () => {
    const onBindClickFilter = vi.fn(() => null)
    const onUnbindClickFilter = vi.fn(() => null)

    act(() => {
      root.render(
        createElement(ChartFormatPane, {
          chart: makeChart(['barChart']),
          element: null,
          onEdit: vi.fn(),
          onClose: vi.fn(),
          dropdownCells,
          clickFilterBinding: null,
          onBindClickFilter,
          onUnbindClickFilter,
        }),
      )
    })

    const select = host.querySelector<HTMLSelectElement>('.chart-click-filter-select')
    expect(select).not.toBeNull()
    expect(select!.options.length).toBe(2)

    const allInput = host.querySelector<HTMLInputElement>('.chart-click-filter-all')
    expect(allInput?.value).toBe(DEFAULT_ALL_VALUE)

    const bindBtn = host.querySelector<HTMLButtonElement>('.chart-click-filter-bind')
    expect(bindBtn).not.toBeNull()
    expect(host.querySelector('.chart-click-filter-unbind')).toBeNull()

    act(() => {
      bindBtn!.click()
    })
    expect(onBindClickFilter).toHaveBeenCalledWith({
      target: 'Dashboard!$B$2',
      allValue: DEFAULT_ALL_VALUE,
    })

    // Re-render as bound: unbind button appears and invokes callback
    act(() => {
      root.render(
        createElement(ChartFormatPane, {
          chart: makeChart(['barChart']),
          element: null,
          onEdit: vi.fn(),
          onClose: vi.fn(),
          dropdownCells,
          clickFilterBinding: SAMPLE_BINDING,
          onBindClickFilter,
          onUnbindClickFilter,
        }),
      )
    })

    const unbindBtn = host.querySelector<HTMLButtonElement>('.chart-click-filter-unbind')
    expect(unbindBtn).not.toBeNull()
    act(() => {
      unbindBtn!.click()
    })
    expect(onUnbindClickFilter).toHaveBeenCalledWith(SAMPLE_BINDING)
  })

  it('shows empty dropdown hint and omits click-filter section for scatter charts', () => {
    act(() => {
      root.render(
        createElement(ChartFormatPane, {
          chart: makeChart(['pieChart']),
          element: null,
          onEdit: vi.fn(),
          onClose: vi.fn(),
          dropdownCells: [],
          clickFilterBinding: null,
          onBindClickFilter: vi.fn(),
        }),
      )
    })
    expect(host.textContent).toContain(t('dlgSlicerCellEmpty'))

    act(() => {
      root.render(
        createElement(ChartFormatPane, {
          chart: makeChart(['scatterChart']),
          element: null,
          onEdit: vi.fn(),
          onClose: vi.fn(),
          dropdownCells,
          clickFilterBinding: null,
          onBindClickFilter: vi.fn(),
        }),
      )
    })
    expect(host.querySelector('.chart-click-filter-section')).toBeNull()
  })

  it('switches ChartVisual between cross-filter and bar-format mode via chartClickFilter external store when format pane toggles', () => {
    let formatOpen = false
    let version = 0
    const listeners = new Set<() => void>()
    const notify = () => {
      version += 1
      for (const listener of listeners) listener()
    }
    const onApplyFilter = vi.fn()
    const controller: ChartClickFilterController = {
      resolve: () => ({ binding: SAMPLE_BINDING, activeValue: DEFAULT_ALL_VALUE }),
      isFormatPaneOpen: () => formatOpen,
      onApplyFilter,
      onRequestBind: vi.fn(),
      onUnbindFilter: vi.fn(),
      subscribe: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      getVersion: () => version,
    }

    const chart = makeChart(['barChart'], { barDirection: 'col' })
    act(() => {
      root.render(
        createElement(ChartVisual, {
          chart,
          visualId: 'chart-1',
          chartPath: 'xl/charts/chart1.xml',
          sheetId: 'sheet-1',
          chartEditing: { edits: new Map(), onEdit: vi.fn() },
          chartClickFilter: controller,
        }),
      )
    })

    const filterHit = () =>
      host.querySelector<SVGElement>('[data-chart-filter-hit="true"][data-filter-category="Seoul"]')
    expect(filterHit()).not.toBeNull()
    act(() => {
      filterHit()!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onApplyFilter).toHaveBeenCalledTimes(1)
    expect(onApplyFilter).toHaveBeenLastCalledWith(SAMPLE_BINDING, 'Seoul')

    // Opening ChartFormatPane notifies the external store without re-rendering
    // ChartVisual from a parent React tree (separate Univer float-DOM root).
    act(() => {
      formatOpen = true
      notify()
    })
    expect(host.querySelector('[data-chart-filter-hit="true"]')).toBeNull()
    const firstBar = host.querySelector<SVGRectElement>('svg.chart-svg rect')
    expect(firstBar).not.toBeNull()
    act(() => {
      firstBar!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onApplyFilter).toHaveBeenCalledTimes(1)
    expect(getChartElementSelection()).toEqual({
      visualId: 'chart-1',
      element: { kind: 'series', seriesIndex: 0 },
    })

    // Closing ChartFormatPane re-enables click filtering immediately.
    act(() => {
      formatOpen = false
      notify()
    })
    expect(filterHit()).not.toBeNull()
    act(() => {
      filterHit()!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(onApplyFilter).toHaveBeenCalledTimes(2)
  })
})
