// ConditionalFormatSheet UI (V5): entry from [Cell format] and Cell menu,
// non-modal Sheet (Q5: shared Sheet on both phone and tablet), scope filter
// (Selection vs Current sheet), rule preview & CRUD (add, edit, move up/down,
// delete, clear selection, clear sheet with confirmation), all 17 OOXML icon
// sets (Q3), and PR #734 busy/edit-hold blocking.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocaleType, LogLevel, Univer } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import {
  AddCfCommand,
  CFRuleType,
  CFSubRuleType,
  CFTimePeriodOperator,
  UniverSheetsConditionalFormattingPlugin,
} from '@univerjs/sheets-conditional-formatting'
import sheetsEnUS from '@univerjs/sheets/locale/en-US'
import '@univerjs/sheets/facade'
import '@univerjs/sheets-conditional-formatting/facade'
import type { WorkbookFile } from '../../sheets/src/shared/desktop-api'
import { fileSheetProtection } from '../../sheets/src/renderer/sheet-protection'
import type { LazyWorkbookState, UniverRuntime } from '../../sheets/src/renderer/univer-state'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { createEditHold } from '../src/renderer/editors/sheets/grid/editHold'
import { createLazyWorkbookState } from '../src/renderer/editors/sheets/grid/lazyWorkbook'
import { pcUniverSync } from '../src/renderer/editors/sheets/grid/pcGridModules'
import type { MobileGrid } from '../src/renderer/editors/sheets/grid/mobileGrid'
import { installEditJournal } from '../src/renderer/editors/sheets/journal/editJournal'
import { markX14CfRuleId } from '../src/renderer/editors/sheets/journal/x14Cf'
import { readSheetCfRules } from '../src/renderer/editors/sheets/toolbar/cfModel'
import { ConditionalFormatSheet } from '../src/renderer/editors/sheets/toolbar/ConditionalFormatSheet'

const mounts: Array<{ div: HTMLElement; root: Root }> = []
const cleanups: Array<() => void> = []

afterEach(async () => {
  await act(async () => {
    for (const { div, root } of mounts.splice(0)) {
      root.unmount()
      div.remove()
    }
  })
  for (const fn of cleanups.splice(0)) fn()
})

const SHEET = {
  id: 'sheet-1',
  name: 'Sheet1',
  rowCount: 30,
  columnCount: 10,
  hidden: false,
  showGridLines: true,
  tabColor: null,
  defaultRowHeight: null,
  defaultColumnWidth: null,
  freeze: null,
  columnWidths: [],
  cells: {},
  tables: [],
  protections: [],
  merges: [],
  notes: [],
  pivotTables: [],
  pivotRanges: [],
  sparklines: [],
  showFormulas: false,
  valueCellCount: 0,
  storedCellCount: 0,
}

const FILE = {
  sessionId: '11111111-2222-4333-8444-555555555555',
  path: '/w/book.xlsx',
  name: 'book.xlsx',
  sha256: 'abc123',
  fileBytes: 4096,
  entryCount: 5,
  visuals: [],
  styles: [],
  dxfStyles: [],
  definedNames: [],
  sheets: [SHEET],
} as unknown as WorkbookFile

function bootUiGrid() {
  const univer = new Univer({
    logLevel: LogLevel.SILENT,
    locale: LocaleType.EN_US,
    locales: { [LocaleType.EN_US]: sheetsEnUS },
  })
  univer.registerPlugin(UniverRenderEnginePlugin)
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
  const univerAPI = FUniver.newAPI(univer)
  const runtime = { univer, univerAPI } as unknown as UniverRuntime
  univer
    .__getInjector()
    .add([
      ISheetClipboardService,
      { useValue: { addClipboardHook: () => ({ dispose: () => undefined }) } as never },
    ])
  const file = structuredClone(FILE)
  pcUniverSync.loadWorkbookSkeleton(runtime, file)
  const state = createLazyWorkbookState(file)
  state.flags.preloadComplete = true
  state.loadedRanges.set('sheet-1', { startRow: 0, endRow: 29, startColumn: 0, endColumn: 9 })
  state.sheetProtections.set(
    'sheet-1',
    fileSheetProtection({ protected: false, hasPassword: false }),
  )
  const lazyWorkbookRef: { current: LazyWorkbookState | null } = { current: state }
  const disposeJournal = installEditJournal(runtime, lazyWorkbookRef, {})

  let busy = false
  const refuseBusy = vi.fn()
  const grid = {
    element: document.createElement('div'),
    runtime,
    lazyWorkbookRef,
    edits: createEditHold(async () => true),
    isBusy: () => busy,
    refuseBusy,
    takeNotice: () => null,
  } as unknown as MobileGrid

  cleanups.push(() => {
    disposeJournal()
    univer.dispose()
  })

  const workbook = univerAPI.getActiveWorkbook()!
  const sheet = workbook.getActiveSheet()
  return {
    grid,
    runtime,
    workbook,
    sheet,
    refuseBusy,
    setBusy: (next: boolean) => {
      busy = next
    },
  }
}

function mountSheet(grid: MobileGrid, onClose = vi.fn()): HTMLElement {
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  mounts.push({ div, root })
  act(() => {
    root.render(
      <MobileLocaleProvider lang="en">
        <ConditionalFormatSheet grid={grid} lang="en" onClose={onClose} />
      </MobileLocaleProvider>,
    )
  })
  return div
}

function setInput(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('ConditionalFormatSheet UI', () => {
  it('renders non-modal sheet, adds/edits/moves/deletes/clears rules, and exposes all 17 icon sets', async () => {
    const { grid, runtime, workbook, sheet } = bootUiGrid()
    workbook.setActiveRange(sheet.getRange('B2:B10'))
    const el = mountSheet(grid)

    // Non-modal shared Sheet (Q5: grid stays interactive behind it).
    const layer = el.querySelector<HTMLElement>(
      '[data-testid="sheets-toolbar-sheet-conditionalFormat"]',
    )!
    expect(layer.classList.contains('mobile-sheet-layer-nonmodal')).toBe(true)
    expect(layer.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('false')

    // Empty state shown initially.
    expect(el.querySelector('[data-testid="sheets-cf-empty"]')).not.toBeNull()

    // 1. Add a Highlight Cell rule.
    act(() => {
      el.querySelector<HTMLButtonElement>('[data-testid="sheets-cf-new"]')!.click()
    })
    const valueInput = el.querySelector<HTMLInputElement>('[data-testid="sheets-cf-value1"]')!
    setInput(valueInput, '100')
    await act(async () => {
      el.querySelector<HTMLButtonElement>('[data-testid="sheets-cf-apply"]')!.click()
    })
    expect(readSheetCfRules(runtime, sheet.getSheetId())).toHaveLength(1)
    expect(el.querySelectorAll('li[data-testid^="sheets-cf-card-"]')).toHaveLength(1)

    // 2. Add an Icon Set rule and verify all 17 OOXML sets are selectable (Q3).
    act(() => {
      el.querySelector<HTMLButtonElement>('[data-testid="sheets-cf-new"]')!.click()
    })
    act(() => {
      el.querySelector<HTMLButtonElement>('[data-testid="sheets-cf-type-iconSet"]')!.click()
    })
    const iconOptions = el.querySelectorAll('[data-testid^="sheets-cf-iconset-"]')
    expect(iconOptions).toHaveLength(17)
    act(() => {
      el.querySelector<HTMLButtonElement>('[data-testid="sheets-cf-iconset-5Rating"]')!.click()
    })
    await act(async () => {
      el.querySelector<HTMLButtonElement>('[data-testid="sheets-cf-apply"]')!.click()
    })
    expect(readSheetCfRules(runtime, sheet.getSheetId())).toHaveLength(2)

    // 3. Reorder rules using Move Up button on second card.
    const beforeIds = readSheetCfRules(runtime, sheet.getSheetId()).map((r) => r.cfId)
    const moveUpButtons = el.querySelectorAll<HTMLButtonElement>('[data-testid^="sheets-cf-up-"]')
    await act(async () => {
      moveUpButtons[1]!.click()
    })
    const afterIds = readSheetCfRules(runtime, sheet.getSheetId()).map((r) => r.cfId)
    expect(afterIds).toEqual([beforeIds[1], beforeIds[0]])

    // 4. Open Clear Rules menu -> Clear entire sheet requires confirmation.
    act(() => {
      el.querySelector<HTMLButtonElement>('[data-testid="sheets-cf-clear"]')!.click()
    })
    act(() => {
      el.querySelector<HTMLButtonElement>('[data-testid="sheets-cf-clear-sheet"]')!.click()
    })
    expect(el.querySelector('[data-testid="sheets-cf-clear-confirm"]')).not.toBeNull()
    // Rules not cleared until confirmed.
    expect(readSheetCfRules(runtime, sheet.getSheetId())).toHaveLength(2)
    await act(async () => {
      el.querySelector<HTMLButtonElement>('[data-testid="sheets-cf-clear-confirm-ok"]')!.click()
    })
    expect(readSheetCfRules(runtime, sheet.getSheetId())).toHaveLength(0)
  })

  it('refuses CF mutations while grid.isBusy() (PR #734 edit hold / validation pending)', async () => {
    const { grid, runtime, workbook, sheet, setBusy, refuseBusy } = bootUiGrid()
    workbook.setActiveRange(sheet.getRange('A1:A5'))
    const el = mountSheet(grid)

    act(() => {
      el.querySelector<HTMLButtonElement>('[data-testid="sheets-cf-new"]')!.click()
    })
    setBusy(true)
    await act(async () => {
      el.querySelector<HTMLButtonElement>('[data-testid="sheets-cf-apply"]')!.click()
    })
    expect(refuseBusy).toHaveBeenCalledTimes(1)
    expect(readSheetCfRules(runtime, sheet.getSheetId())).toHaveLength(0)
  })

  it('marks uneditable extended rules as delete-only', async () => {
    const { grid, runtime, workbook, sheet } = bootUiGrid()
    // Bypass journal gate (simulate a rule loaded from a file) by inserting under journalSuppression.
    const { journalSuppression } = await import('../../sheets/src/renderer/univer-state')
    journalSuppression.active = true
    try {
      await runtime.univerAPI.executeCommand(AddCfCommand.id, {
        unitId: workbook.getId(),
        subUnitId: sheet.getSheetId(),
        rule: {
          ranges: [{ startRow: 0, endRow: 3, startColumn: 0, endColumn: 0 }],
          stopIfTrue: false,
          rule: {
            type: CFRuleType.highlightCell,
            subType: CFSubRuleType.timePeriod,
            operator: CFTimePeriodOperator.today,
            style: { bg: { rgb: '#FFC7CE' } },
          },
        },
      })
    } finally {
      journalSuppression.active = false
    }
    workbook.setActiveRange(sheet.getRange('A1:A4'))
    const el = mountSheet(grid)
    expect(el.textContent).toContain('Extended rule')
    // Clicking the read-only card does NOT open the editor form.
    act(() => {
      el.querySelector<HTMLButtonElement>('[data-testid^="sheets-cf-card-body-"]')!.click()
    })
    expect(el.querySelector('[data-testid="sheets-cf-apply"]')).toBeNull()
    // Delete button still removes it.
    await act(async () => {
      el.querySelector<HTMLButtonElement>('[data-testid^="sheets-cf-delete-"]')!.click()
    })
    expect(readSheetCfRules(runtime, sheet.getSheetId())).toHaveLength(0)
  })

  it('marks x14-linked dataBar rules as delete-only and blocks overlapping clear-selection', async () => {
    const { grid, runtime, workbook, sheet } = bootUiGrid()
    const { journalSuppression } = await import('../../sheets/src/renderer/univer-state')
    journalSuppression.active = true
    try {
      await runtime.univerAPI.executeCommand(AddCfCommand.id, {
        unitId: workbook.getId(),
        subUnitId: sheet.getSheetId(),
        rule: {
          ranges: [{ startRow: 0, endRow: 3, startColumn: 0, endColumn: 0 }],
          stopIfTrue: false,
          rule: {
            type: CFRuleType.dataBar,
            isShowValue: true,
            config: {
              min: { type: 'min' },
              max: { type: 'max' },
              isGradient: false,
              positiveColor: '#638EC6',
              nativeColor: '#FF0000',
            },
          },
        },
      })
    } finally {
      journalSuppression.active = false
    }
    const [barRule] = readSheetCfRules(runtime, sheet.getSheetId())
    markX14CfRuleId(grid.lazyWorkbookRef.current!, sheet.getSheetId(), barRule!.cfId)
    workbook.setActiveRange(sheet.getRange('A1'))
    const el = mountSheet(grid)
    expect(el.textContent).toContain('Extended rule')
    const cardBody = el.querySelector<HTMLButtonElement>(
      `[data-testid="sheets-cf-card-body-${barRule!.cfId}"]`,
    )!
    expect(cardBody.disabled).toBe(true)

    // Overlapping "Clear rules from selected cells" is blocked and keeps the x14 rule intact.
    act(() => {
      el.querySelector<HTMLButtonElement>('[data-testid="sheets-cf-clear"]')!.click()
    })
    await act(async () => {
      el.querySelector<HTMLButtonElement>('[data-testid="sheets-cf-clear-selection"]')!.click()
    })
    expect(readSheetCfRules(runtime, sheet.getSheetId())).toHaveLength(1)

    // Whole-rule delete still removes the x14 rule.
    await act(async () => {
      el.querySelector<HTMLButtonElement>(
        `[data-testid="sheets-cf-delete-${barRule!.cfId}"]`,
      )!.click()
    })
    expect(readSheetCfRules(runtime, sheet.getSheetId())).toHaveLength(0)
  })
})
