/** @vitest-environment jsdom */
// Print "Current page" in sheets: active cell -> laid-out print page across
// breaks, print areas, scaling, selection, and multi-sheet workbooks; preview
// opens on the active cell's page and follows user preview navigation.
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SAVE_PDF_DEST } from '@genoffice/ui'
import { createEditJournal, type PageSetupJournalState } from '../src/renderer/edit-journal'
import { LocaleProvider, setModuleLang } from '../src/renderer/i18n/locale'
import {
  createPrintPreviewHost,
  type PageLayoutContext,
  type PrintPreviewHost,
} from '../src/renderer/page-layout-actions'
import { PrintDialog } from '../src/renderer/PrintDialog'
import { findJobPageOfCell } from '../src/renderer/print-layout-pages'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'

interface SheetSpec {
  readonly id: string
  readonly name: string
  readonly rows: number
  readonly cols: number
  readonly rowHeightPx?: number
  readonly colWidthPx?: number
  readonly pageSetup?: PageSetupJournalState
}

function makeFakeSheet(spec: SheetSpec) {
  const rowHeight = spec.rowHeightPx ?? 200
  const colWidth = spec.colWidthPx ?? 100
  return {
    getSheetId: () => spec.id,
    getSheetName: () => spec.name,
    getLastRow: () => spec.rows - 1,
    getLastColumn: () => spec.cols - 1,
    getRowHeight: () => rowHeight,
    getColumnWidth: () => colWidth,
    getMergedRanges: () => [],
    getRange: (row: number, column: number, numRows = 1, numColumns = 1) => {
      const grid = Array.from({ length: numRows }, (_, r) =>
        Array.from({ length: numColumns }, (_, c) => `${spec.name}:R${row + r}C${column + c}`),
      )
      return {
        getValues: () => grid,
        getDisplayValues: () => grid,
        getCellStyleData: () => null,
      }
    },
    getMaxRows: () => Math.max(spec.rows, 100),
    getMaxColumns: () => Math.max(spec.cols, 26),
    isSheetHidden: () => false,
  }
}

interface HostOptions {
  readonly sheets: readonly SheetSpec[]
  readonly activeSheetIndex?: number
  readonly activeCell?: { readonly row: number; readonly column: number } | null
  readonly selection?: {
    readonly row: number
    readonly column: number
    readonly width: number
    readonly height: number
  } | null
}

function buildHost(options: HostOptions) {
  const fakeSheets = options.sheets.map(makeFakeSheet)
  const activeSheet = fakeSheets[options.activeSheetIndex ?? 0]!
  const selectionRange = options.selection
    ? {
        getRow: () => options.selection!.row,
        getColumn: () => options.selection!.column,
        getWidth: () => options.selection!.width,
        getHeight: () => options.selection!.height,
      }
    : options.activeCell
      ? {
          getRow: () => options.activeCell!.row,
          getColumn: () => options.activeCell!.column,
          getWidth: () => 1,
          getHeight: () => 1,
        }
      : null
  const activeCellObj = options.activeCell
    ? {
        getRow: () => options.activeCell!.row,
        getColumn: () => options.activeCell!.column,
      }
    : null
  const workbook = {
    getActiveSheet: () => activeSheet,
    getActiveRange: () => selectionRange,
    getActiveCell: () => activeCellObj,
    getSheets: () => fakeSheets,
    getSheetBySheetId: (id: string) => fakeSheets.find((s) => s.getSheetId() === id) ?? null,
  }
  const runtime = { univerAPI: { getActiveWorkbook: () => workbook } } as unknown as UniverRuntime

  const editJournal = createEditJournal()
  const sheetFilePageSetups = new Map()
  for (const spec of options.sheets) {
    if (spec.pageSetup) editJournal.pageSetup.set(spec.id, spec.pageSetup)
    sheetFilePageSetups.set(spec.id, {})
  }
  const lazyState = {
    file: {
      sessionId: 'sess-1',
      name: 'Book1.xlsx',
      sheets: options.sheets.map((s) => ({ id: s.id, name: s.name })),
      visuals: [],
    },
    flags: { preloadComplete: true },
    editJournal,
    sheetFilePageSetups,
    sheetPageBreaks: new Map(
      options.sheets.map((s) => [s.id, { rowBreaks: [] as number[], colBreaks: [] as number[] }]),
    ),
  } as unknown as LazyWorkbookState

  const ctx: PageLayoutContext = {
    univerRef: { current: runtime },
    lazyWorkbookRef: { current: lazyState },
    setMessage: vi.fn(),
    setPendingEdits: vi.fn(),
    requestVisualInstall: vi.fn(),
    runOps: () => Promise.resolve({ ok: true } as never),
  }
  const host = createPrintPreviewHost(ctx)
  if (!host) throw new Error('expected print host')
  const print = vi.fn<PrintPreviewHost['print']>().mockResolvedValue('Sent to the printer.')
  const exportPdf = vi.fn<PrintPreviewHost['exportPdf']>().mockResolvedValue('Exported PDF.')
  const printArranged = vi
    .fn<PrintPreviewHost['printArranged']>()
    .mockResolvedValue('Sent to the printer.')
  const saveArrangedPdf = vi
    .fn<PrintPreviewHost['saveArrangedPdf']>()
    .mockResolvedValue('Exported arranged PDF.')
  const spied: PrintPreviewHost = {
    ...host,
    listPrinters: async () => [{ name: 'Office printer', displayName: 'Office printer' }],
    print,
    exportPdf,
    printArranged,
    saveArrangedPdf,
    setMessage: vi.fn(),
  }
  return { host: spied, print, exportPdf, printArranged, saveArrangedPdf }
}

describe('findJobPageOfCell', () => {
  it('adds page offsets from preceding sheets in multi-sheet jobs', () => {
    const docs = [
      {
        pages: [
          { page: { area: 0, rowStart: 0, rowEnd: 9, colStart: 0, colEnd: 2 }, body: '' },
          { page: { area: 0, rowStart: 10, rowEnd: 19, colStart: 0, colEnd: 2 }, body: '' },
        ],
      },
      {
        pages: [
          { page: { area: 0, rowStart: 0, rowEnd: 4, colStart: 0, colEnd: 2 }, body: '' },
          { page: { area: 0, rowStart: 5, rowEnd: 9, colStart: 0, colEnd: 2 }, body: '' },
        ],
      },
    ]
    expect(findJobPageOfCell(docs, 1, { row: 7, column: 1 })).toBe(4)
    expect(findJobPageOfCell(docs, 1, { row: 25, column: 1 })).toBeNull()
    expect(findJobPageOfCell(docs, -1, { row: 0, column: 0 })).toBeNull()
    expect(findJobPageOfCell(docs, 0, null)).toBeNull()
  })
})

describe('PrintJob activeCellPage across breaks, areas, selection and workbook', () => {
  beforeEach(() => {
    setModuleLang('en')
    vi.stubGlobal('window', {
      desktopApi: {
        onLanguageChanged: () => () => undefined,
        printLayout: {
          onProgress: () => () => undefined,
          cancel: vi.fn().mockResolvedValue(undefined),
          getLabelSpec: vi.fn().mockResolvedValue(null),
          setLabelSpec: vi.fn().mockResolvedValue({ ok: true }),
        },
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('uses the active cell (not top-left of selection) and honours manual breaks and fit-to-page', async () => {
    // 12 rows split into 4 pages via manual breaks at rows 3, 6, 9.
    const { host } = buildHost({
      sheets: [
        {
          id: 's1',
          name: 'Sheet1',
          rows: 12,
          cols: 3,
          rowHeightPx: 20,
          colWidthPx: 60,
          pageSetup: { rowBreaks: [3, 6, 9], colBreaks: [] },
        },
      ],
      // Selection covers A1:C10, while active cell is C8 (row 7, col 2) -> page 3!
      selection: { row: 0, column: 0, width: 3, height: 10 },
      activeCell: { row: 7, column: 2 },
    })

    const activeJob = await host.buildJob('active', {})
    expect(activeJob.pageCount).toBe(4)
    expect(activeJob.activeCellPage).toBe(3)

    // Fit to 1x1 page collapses everything to 1 page -> active cell moves to page 1.
    const fitJob = await host.buildJob('active', {
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
    })
    expect(fitJob.pageCount).toBe(1)
    expect(fitJob.activeCellPage).toBe(1)

    // Selection range prints A1:C10 (rows 0..9 -> 4 pages with breaks at 3, 6, 9); active cell C8 is on page 3.
    const selJob = await host.buildJob('selection', {})
    expect(selJob.pageCount).toBe(4)
    expect(selJob.activeCellPage).toBe(3)
  })

  it('returns null when the active cell is outside the print area', async () => {
    const { host } = buildHost({
      sheets: [
        {
          id: 's1',
          name: 'Sheet1',
          rows: 12,
          cols: 5,
          rowHeightPx: 20,
          colWidthPx: 60,
          pageSetup: { printArea: 'A1:C6', rowBreaks: [3], colBreaks: [] },
        },
      ],
      activeCell: { row: 10, column: 4 },
    })
    const job = await host.buildJob('active', {})
    expect(job.pageCount).toBe(2)
    expect(job.activeCellPage).toBeNull()
  })

  it('computes the workbook-wide page number on the active sheet for entire workbook range', async () => {
    const { host } = buildHost({
      sheets: [
        {
          id: 's1',
          name: 'Sheet1',
          rows: 6,
          cols: 2,
          rowHeightPx: 20,
          colWidthPx: 60,
          pageSetup: { rowBreaks: [3], colBreaks: [] },
        },
        {
          id: 's2',
          name: 'Sheet2',
          rows: 9,
          cols: 2,
          rowHeightPx: 20,
          colWidthPx: 60,
          pageSetup: { rowBreaks: [3, 6], colBreaks: [] },
        },
      ],
      activeSheetIndex: 1,
      activeCell: { row: 4, column: 0 }, // 2nd page of Sheet2
    })
    // Active sheet alone: 3 pages, active cell on page 2.
    const activeJob = await host.buildJob('active', {})
    expect(activeJob.pageCount).toBe(3)
    expect(activeJob.activeCellPage).toBe(2)

    // Entire workbook: Sheet1 (2 pages) + Sheet2 (3 pages) = 5 pages; Sheet2 page 2 = job page 4.
    const wbJob = await host.buildJob('workbook', {})
    expect(wbJob.pageCount).toBe(5)
    expect(wbJob.activeCellPage).toBe(4)
  })
})

describe('PrintDialog current page behavior', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    )
    setModuleLang('en')
    ;(window as unknown as { desktopApi: unknown }).desktopApi = {
      onLanguageChanged: () => () => undefined,
      printLayout: {
        onProgress: () => () => undefined,
        cancel: vi.fn().mockResolvedValue(undefined),
        getLabelSpec: vi.fn().mockResolvedValue(null),
        setLabelSpec: vi.fn().mockResolvedValue({ ok: true }),
      },
    }
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    delete (window as { desktopApi?: unknown }).desktopApi
    vi.unstubAllGlobals()
  })

  const $ = <T extends Element>(selector: string) => container.querySelector<T>(selector)

  async function settle(ms = 250): Promise<void> {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms))
    })
  }

  async function open(host: PrintPreviewHost, lang: 'en' | 'ko' = 'en'): Promise<void> {
    setModuleLang(lang)
    act(() => {
      root.render(
        createElement(LocaleProvider, {
          initial: lang,
          children: createElement(PrintDialog, {
            host,
            onClose: vi.fn(),
            onPageSetup: vi.fn(),
            revision: 0,
          }),
        }),
      )
    })
    await settle()
  }

  function setSelect(selector: string, value: string): void {
    const select = $<HTMLSelectElement>(selector)
    if (!select) throw new Error(`missing select ${selector}`)
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(
        select,
        value,
      )
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }

  it('opens preview on the active cell page, follows preview navigation, and passes {from, to} to Print and PDF', async () => {
    const { host, print, exportPdf, printArranged, saveArrangedPdf } = buildHost({
      sheets: [
        {
          id: 's1',
          name: 'Sheet1',
          rows: 12,
          cols: 2,
          rowHeightPx: 20,
          colWidthPx: 60,
          pageSetup: { rowBreaks: [3, 6, 9], colBreaks: [] },
        },
      ],
      activeCell: { row: 7, column: 1 }, // page 3 of 4
    })

    await open(host, 'ko')
    // Preview opened directly on page 3 of 4.
    const bar = $('.print-preview-bar span')!
    expect(bar.textContent).toContain('3')
    expect(bar.textContent).toContain('4')

    // Current page option uses the shared print-layout string ('현재 쪽').
    const pagesSelect = $<HTMLSelectElement>('select[data-print="pages-mode"]')!
    const currentOpt = pagesSelect.querySelector<HTMLOptionElement>('option[value="current"]')!
    expect(currentOpt.textContent).toBe('현재 쪽')

    setSelect('select[data-print="pages-mode"]', 'current')
    const numberInputs = [...container.querySelectorAll<HTMLInputElement>('.print-pages-row input')]
    expect(numberInputs).toHaveLength(2)
    expect(numberInputs[0]!.disabled).toBe(true)
    expect(numberInputs[0]!.value).toBe('3')
    expect(numberInputs[1]!.disabled).toBe(true)
    expect(numberInputs[1]!.value).toBe('3')

    // Print sends pages: { from: 3, to: 3 }.
    act(() => $<HTMLButtonElement>('[data-print-action="print"]')!.click())
    await settle(0)
    expect(print).toHaveBeenCalledTimes(1)
    expect(print.mock.calls[0]![1].pages).toEqual({ from: 3, to: 3 })

    // Flip to page 4 in preview -> Current page follows the viewed page (4).
    const nextBtn = $<HTMLButtonElement>('.print-preview-bar button[aria-label]')
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.print-preview-bar button')]
    expect(nextBtn).not.toBeNull()
    act(() => buttons[1]!.click())
    expect($('.print-preview-bar span')!.textContent).toContain('4')
    expect(numberInputs[0]!.value).toBe('4')

    // "Print to PDF" button receives { from: 4, to: 4 }.
    const actionButtons = [
      ...container.querySelectorAll<HTMLButtonElement>('.dialog-actions button'),
    ]
    const pdfBtn = actionButtons[actionButtons.length - 2]!
    act(() => pdfBtn.click())
    await settle(0)
    expect(exportPdf).toHaveBeenCalledTimes(1)
    expect(exportPdf.mock.calls[0]![1]).toEqual({ from: 4, to: 4 })

    // Arranged print (grayscale) receives { from: 4, to: 4 }.
    act(() => $<HTMLInputElement>('[data-pl="grayscale"]')!.click())
    act(() => $<HTMLButtonElement>('[data-print-action="print"]')!.click())
    await settle(0)
    expect(printArranged).toHaveBeenCalledTimes(1)
    expect(printArranged.mock.calls[0]![1].pages).toEqual({ from: 4, to: 4 })

    // Destination "Save as PDF" receives { from: 4, to: 4 }.
    setSelect('select[data-print="printer"]', SAVE_PDF_DEST)
    act(() => $<HTMLButtonElement>('[data-print-action="print"]')!.click())
    await settle(0)
    expect(saveArrangedPdf).toHaveBeenCalledTimes(1)
    expect(saveArrangedPdf.mock.calls[0]![1]).toEqual({ from: 4, to: 4 })
  })

  it('re-anchors to the active cell page when switching between active sheet, workbook, and selection', async () => {
    const { host, print } = buildHost({
      sheets: [
        {
          id: 's1',
          name: 'Sheet1',
          rows: 6,
          cols: 2,
          rowHeightPx: 20,
          colWidthPx: 60,
          pageSetup: { rowBreaks: [3], colBreaks: [] },
        },
        {
          id: 's2',
          name: 'Sheet2',
          rows: 9,
          cols: 2,
          rowHeightPx: 20,
          colWidthPx: 60,
          pageSetup: { rowBreaks: [3, 6], colBreaks: [] },
        },
      ],
      activeSheetIndex: 1,
      selection: { row: 3, column: 0, width: 2, height: 6 }, // rows 3..8 -> 2 pages (3..5, 6..8)
      activeCell: { row: 7, column: 1 }, // page 3 of Sheet2, page 5 of workbook, page 2 of selection
    })

    await open(host)
    expect($('.print-preview-bar span')!.textContent).toBe('Page 3 of 3')
    setSelect('select[data-print="pages-mode"]', 'current')

    // Switch to Entire workbook -> jumps to page 5 of 5.
    setSelect('select[data-print="range"]', 'workbook')
    await settle()
    expect($('.print-preview-bar span')!.textContent).toBe('Page 5 of 5')
    act(() => $<HTMLButtonElement>('[data-print-action="print"]')!.click())
    await settle(0)
    expect(print).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ pages: { from: 5, to: 5 } }),
    )

    // Switch to Selection -> jumps to page 2 of 2.
    setSelect('select[data-print="range"]', 'selection')
    await settle()
    expect($('.print-preview-bar span')!.textContent).toBe('Page 2 of 2')
    act(() => $<HTMLButtonElement>('[data-print-action="print"]')!.click())
    await settle(0)
    expect(print).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ pages: { from: 2, to: 2 } }),
    )
  })

  it('falls back to page 1 when the active cell is outside the print area and still follows preview navigation', async () => {
    const { host, print } = buildHost({
      sheets: [
        {
          id: 's1',
          name: 'Sheet1',
          rows: 10,
          cols: 4,
          rowHeightPx: 20,
          colWidthPx: 60,
          pageSetup: { printArea: 'A1:B6', rowBreaks: [3], colBreaks: [] },
        },
      ],
      activeCell: { row: 9, column: 3 }, // outside A1:B6
    })

    await open(host)
    expect($('.print-preview-bar span')!.textContent).toBe('Page 1 of 2')
    setSelect('select[data-print="pages-mode"]', 'current')

    act(() => $<HTMLButtonElement>('[data-print-action="print"]')!.click())
    await settle(0)
    expect(print).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ pages: { from: 1, to: 1 } }),
    )

    // User flips to page 2 -> Current page now prints page 2.
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('.print-preview-bar button')]
    act(() => buttons[1]!.click())
    expect($('.print-preview-bar span')!.textContent).toBe('Page 2 of 2')
    act(() => $<HTMLButtonElement>('[data-print-action="print"]')!.click())
    await settle(0)
    expect(print).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ pages: { from: 2, to: 2 } }),
    )
  })
})
