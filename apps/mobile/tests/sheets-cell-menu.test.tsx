// Cell long-press and right-click menu (V5): replaces Univer's built-in context
// menu with our ds/ Sheet, keeps multi-cell selections, respects view mode (Q1:
// Copy-only menu), runs PC commands (including 4-direction cell shifts, Q4),
// never raises the virtual keyboard, and honours PR #734's edit hold,
// validation-pending busy state, and sheet protection guard.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CommandType,
  ICommandService,
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  Univer,
  type ICommand,
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverRenderEnginePlugin } from '@univerjs/engine-render'
import {
  ClearSelectionAllCommand,
  ClearSelectionContentCommand,
  ClearSelectionFormatCommand,
  SheetsSelectionsService,
  UniverSheetsPlugin,
} from '@univerjs/sheets'
import { SmartToggleSheetsFilterCommand, UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import sheetsEnUS from '@univerjs/sheets/locale/en-US'
import '@univerjs/sheets/facade'
import '@univerjs/sheets-filter/facade'
import { CopyCommand, CutCommand, PasteCommand } from '@univerjs/ui'
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import type { WorkbookFile } from '../../sheets/src/shared/desktop-api'
import type { LazyWorkbookState, UniverRuntime } from '../../sheets/src/renderer/univer-state'
import { fileSheetProtection } from '../../sheets/src/renderer/sheet-protection'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import { createLazyWorkbookState } from '../src/renderer/editors/sheets/grid/lazyWorkbook'
import { pcUniverSync } from '../src/renderer/editors/sheets/grid/pcGridModules'
import { installEditJournal } from '../src/renderer/editors/sheets/journal/editJournal'
import { installProtectionGuard } from '../src/renderer/editors/sheets/grid/protectionGuard'
import { installViewModeGuard } from '../src/renderer/editors/sheets/grid/viewModeGuard'
import { installKeyboardOnlyWhileEditing } from '../src/renderer/editors/sheets/grid/keyboardHold'
import { installGestureLayer } from '../src/renderer/editors/sheets/grid/gestureLayer'
import {
  capturePressSelection,
  restorePressSelection,
} from '../src/renderer/editors/sheets/grid/pressSelection'
import { LONG_PRESS_MS, TAP_SLOP_PX } from '../src/renderer/editors/sheets/grid/gestureJudge'
import {
  CELL_MENU_COMMANDS,
  isCellInSelection,
  runCellMenuAction,
  selectCellForMenu,
  selectionA1Label,
  type CellMenuAction,
} from '../src/renderer/editors/sheets/grid/cellMenu'
import { CellMenuSheet } from '../src/renderer/editors/sheets/grid/CellMenuSheet'
import type { MobileGrid } from '../src/renderer/editors/sheets/grid/mobileGrid'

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
  rowCount: 20,
  columnCount: 8,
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

function bootHeadless(opts: { protect?: boolean; view?: boolean; preloadComplete?: boolean } = {}) {
  const univer = new Univer({
    logLevel: LogLevel.SILENT,
    locale: LocaleType.EN_US,
    locales: { [LocaleType.EN_US]: sheetsEnUS },
  })
  univer.registerPlugin(UniverRenderEnginePlugin)
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsFilterPlugin)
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

  const commands = univer.__getInjector().get(ICommandService)
  const recordedCommands: Array<{ id: string; params?: unknown }> = []
  const stubIds = [
    CutCommand.id,
    CopyCommand.id,
    PasteCommand.id,
    'sheet.command.paste-value',
    'sheet.command.paste-formula',
    'sheet.command.paste-format',
    'sheet.command.paste-col-width',
    'sheet.command.paste-besides-border',
    ClearSelectionContentCommand.id,
    ClearSelectionFormatCommand.id,
    ClearSelectionAllCommand.id,
    'sheet.command.insert-row-before',
    'sheet.command.insert-col-before',
    'sheet.command.remove-row',
    'sheet.command.remove-col',
    'sheet.command.insert-range-move-right',
    'sheet.command.insert-range-move-down',
    'sheet.command.delete-range-move-left',
    'sheet.command.delete-range-move-up',
  ]
  for (const id of stubIds) {
    if (!commands.hasCommand(id)) {
      const stub: ICommand = {
        id,
        type: CommandType.COMMAND,
        handler: () => true,
      }
      commands.registerCommand(stub)
    }
  }
  if (!commands.hasCommand(SmartToggleSheetsFilterCommand.id)) {
    commands.registerCommand(SmartToggleSheetsFilterCommand)
  }

  const state = createLazyWorkbookState(file)
  state.flags.preloadComplete = opts.preloadComplete ?? true
  state.loadedRanges.set('sheet-1', { startRow: 0, endRow: 19, startColumn: 0, endColumn: 7 })
  state.sheetProtections.set(
    'sheet-1',
    fileSheetProtection(
      opts.protect
        ? { protected: true, hasPassword: false }
        : { protected: false, hasPassword: false },
    ),
  )
  const lazyWorkbookRef: { current: LazyWorkbookState | null } = { current: state }
  const notices: string[] = []
  let busyFlag = false
  const refuseBusy = vi.fn(() => {
    notices.push('busy')
  })

  const disposeJournal = installEditJournal(runtime, lazyWorkbookRef, {
    onMessage: (message) => notices.push(message),
  })
  const viewGuard = installViewModeGuard(runtime, {
    initialView: opts.view ?? false,
    contextMenu: null,
    held: () => busyFlag,
    onHeld: refuseBusy,
  })
  const protection = installProtectionGuard(runtime, {
    getState: () => lazyWorkbookRef.current,
    isViewMode: () => opts.view ?? false,
    notify: (message) => notices.push(message),
  })
  const execSub = univerAPI.addEvent(univerAPI.Event.CommandExecuted, (event) => {
    recordedCommands.push({ id: event.id, params: event.params })
  })

  const grid = {
    element: document.createElement('div'),
    runtime,
    lazyWorkbookRef,
    protection,
    isBusy: () => busyFlag,
    refuseBusy,
    takeNotice: () => null,
  } as unknown as MobileGrid

  cleanups.push(() => {
    execSub.dispose()
    protection.dispose()
    viewGuard.dispose()
    disposeJournal()
    univer.dispose()
  })

  return {
    runtime,
    grid,
    state,
    workbook: univerAPI.getActiveWorkbook()!,
    sheet: univerAPI.getActiveWorkbook()!.getActiveSheet(),
    recordedCommands,
    notices,
    refuseBusy,
    setBusy: (next: boolean) => {
      busyFlag = next
    },
    setViewMode: (view: boolean) => viewGuard.setViewMode(view),
  }
}

describe('cell menu selection and commands', () => {
  it('puts back the range a long press started in after Univer selected the pressed cell', () => {
    const { runtime, workbook, sheet } = bootHeadless()
    workbook.setActiveRange(sheet.getRange('H1:H6'))
    const kept = capturePressSelection(runtime)
    expect(kept).not.toBeNull()
    // what Univer's mobile selection does under the finger
    workbook.setActiveRange(sheet.getRange('H4'))
    expect(selectionA1Label(runtime)).toBe('H4')
    expect(restorePressSelection(runtime, kept!)).toBe(true)
    expect(selectionA1Label(runtime)).toBe('H1:H6')
    // nothing to do when it is already there
    expect(restorePressSelection(runtime, kept!)).toBe(false)
    expect(selectionA1Label(runtime)).toBe('H1:H6')
  })

  it('leaves another sheet alone', () => {
    const { runtime, workbook, sheet } = bootHeadless()
    workbook.setActiveRange(sheet.getRange('B2:B5'))
    const kept = capturePressSelection(runtime)!
    const other = workbook.insertSheet('Other')
    workbook.setActiveSheet(other)
    other.setActiveRange(other.getRange('C3'))
    expect(restorePressSelection(runtime, kept)).toBe(false)
    expect(selectionA1Label(runtime)).toBe('C3')
  })

  it('keeps an existing multi-cell selection when pressing inside, and selects a single or merged cell outside', () => {
    const { runtime, workbook, sheet } = bootHeadless()
    sheet.getRange('E2:F3').merge()
    workbook.setActiveRange(sheet.getRange('B4:D10'))

    expect(isCellInSelection(runtime, 5, 2)).toBe(true)
    expect(selectionA1Label(runtime)).toBe('B4:D10')

    // Inside existing selection: keep B4:D10.
    selectCellForMenu(runtime, 5, 2, true)
    expect(selectionA1Label(runtime)).toBe('B4:D10')

    // Outside existing selection (plain cell): select single cell A1.
    selectCellForMenu(runtime, 0, 0, false)
    expect(selectionA1Label(runtime)).toBe('A1')

    // Outside existing selection (merged cell F3): select full merge E2:F3.
    selectCellForMenu(runtime, 2, 5, false)
    expect(selectionA1Label(runtime)).toBe('E2:F3')
    const sel = runtime.univer
      .__getInjector()
      .get(SheetsSelectionsService)
      .getCurrentLastSelection()
    expect(sel?.primary?.isMerged).toBe(true)
    expect(sel?.primary?.startRow).toBe(1)
    expect(sel?.primary?.endRow).toBe(2)
  })

  it('dispatches the exact PC Univer commands for clipboard, paste special, clear, and 4-way shift', async () => {
    const { grid, workbook, sheet, recordedCommands } = bootHeadless()
    workbook.setActiveRange(sheet.getRange('B2:C3'))
    const actions: Array<[CellMenuAction, string]> = [
      ['cut', CELL_MENU_COMMANDS.cut],
      ['copy', CELL_MENU_COMMANDS.copy],
      ['paste', CELL_MENU_COMMANDS.paste],
      ['pasteValue', CELL_MENU_COMMANDS.pasteValue],
      ['pasteFormula', CELL_MENU_COMMANDS.pasteFormula],
      ['pasteFormat', CELL_MENU_COMMANDS.pasteFormat],
      ['pasteColWidth', CELL_MENU_COMMANDS.pasteColWidth],
      ['pasteBesidesBorder', CELL_MENU_COMMANDS.pasteBesidesBorder],
      ['clearContent', CELL_MENU_COMMANDS.clearContent],
      ['clearFormat', CELL_MENU_COMMANDS.clearFormat],
      ['clearAll', CELL_MENU_COMMANDS.clearAll],
      ['insertRow', CELL_MENU_COMMANDS.insertRow],
      ['insertCol', CELL_MENU_COMMANDS.insertCol],
      ['insertShiftRight', CELL_MENU_COMMANDS.insertShiftRight],
      ['insertShiftDown', CELL_MENU_COMMANDS.insertShiftDown],
      ['deleteRow', CELL_MENU_COMMANDS.deleteRow],
      ['deleteCol', CELL_MENU_COMMANDS.deleteCol],
      ['deleteShiftLeft', CELL_MENU_COMMANDS.deleteShiftLeft],
      ['deleteShiftUp', CELL_MENU_COMMANDS.deleteShiftUp],
    ]
    for (const [action, expectedId] of actions) {
      recordedCommands.length = 0
      const ok = await runCellMenuAction(grid, action)
      expect(ok, action).toBe(true)
      expect(
        recordedCommands.some((entry) => entry.id === expectedId),
        `${action} -> ${expectedId}`,
      ).toBe(true)
    }
  })

  it('filters by selected cell value, fill, font and clears filter; asks full-load on streamed workbook', async () => {
    const { grid, workbook, sheet } = bootHeadless()
    sheet.getRange('A1:B4').setValues([
      ['Team', 'Score'],
      ['Blue', 10],
      ['Red', 20],
      ['Blue', 30],
    ])
    workbook.setActiveRange(sheet.getRange('A2'))
    expect(await runCellMenuAction(grid, 'filterByValue')).toBe(true)
    expect(sheet.getFilter()?.getFilteredOutRows()).toEqual([2])
    expect(await runCellMenuAction(grid, 'clearFilter')).toBe(true)
    expect(sheet.getFilter()?.getFilteredOutRows()).toEqual([])

    // Streamed workbook asks for full load instead of running filter directly.
    const streamed = bootHeadless({ preloadComplete: false })
    ;(streamed.state as { formulaMode: boolean }).formulaMode = false
    streamed.workbook.setActiveRange(streamed.sheet.getRange('A2'))
    const prompts: string[] = []
    expect(
      await runCellMenuAction(streamed.grid, 'filterByValue', {
        onFullLoadPrompt: (p) => prompts.push(p),
      }),
    ).toBe(false)
    expect(prompts).toEqual(['ask'])
  })

  it('reports sheetsCellMenuFilterNoMatch when filter cannot be created or selection is outside filter columns', async () => {
    // 1. Empty sheet: SmartToggleSheetsFilterCommand produces no filter model.
    const empty = bootHeadless()
    empty.workbook.setActiveRange(empty.sheet.getRange('C3'))
    const emptyMessages: string[] = []
    expect(
      await runCellMenuAction(empty.grid, 'filterByValue', {
        lang: 'en',
        onMessage: (message) => emptyMessages.push(message),
      }),
    ).toBe(false)
    expect(emptyMessages).toEqual([translateMobile('en', 'sheetsCellMenuFilterNoMatch')])

    // 2. Existing filter on A1:B4, active cell D2 outside the filter column span.
    const outside = bootHeadless()
    outside.sheet.getRange('A1:B4').setValues([
      ['Team', 'Score'],
      ['Blue', 10],
      ['Red', 20],
      ['Blue', 30],
    ])
    outside.workbook.setActiveRange(outside.sheet.getRange('A2'))
    expect(await runCellMenuAction(outside.grid, 'filterByValue', { lang: 'en' })).toBe(true)

    outside.workbook.setActiveRange(outside.sheet.getRange('D2'))
    const outsideMessages: string[] = []
    expect(
      await runCellMenuAction(outside.grid, 'filterByFill', {
        lang: 'ko',
        onMessage: (message) => outsideMessages.push(message),
      }),
    ).toBe(false)
    expect(outsideMessages).toEqual([translateMobile('ko', 'sheetsCellMenuFilterNoMatch')])
  })

  it('blocks edits while busy (save hold or validation waiting) and blocks protected sheet edits while allowing copy', async () => {
    // 1. Busy state refuses edit actions and invokes refuseBusy(), while Copy still works.
    const busy = bootHeadless()
    busy.workbook.setActiveRange(busy.sheet.getRange('A1'))
    busy.setBusy(true)
    expect(await runCellMenuAction(busy.grid, 'clearContent')).toBe(false)
    expect(busy.refuseBusy).toHaveBeenCalledTimes(1)
    expect(await runCellMenuAction(busy.grid, 'insertShiftDown')).toBe(false)
    expect(busy.refuseBusy).toHaveBeenCalledTimes(2)
    expect(await runCellMenuAction(busy.grid, 'copy')).toBe(true)

    // 2. Protected sheet: Copy passes; cut, clear, insert/delete (including 4-way shifts) are refused.
    const prot = bootHeadless({ protect: true })
    prot.workbook.setActiveRange(prot.sheet.getRange('A1'))
    prot.notices.length = 0
    expect(await runCellMenuAction(prot.grid, 'copy')).toBe(true)
    expect(prot.notices).toEqual([])

    for (const action of [
      'cut',
      'clearContent',
      'clearFormat',
      'insertRow',
      'deleteRow',
      'insertShiftRight',
      'insertShiftDown',
      'deleteShiftLeft',
      'deleteShiftUp',
    ] as const) {
      prot.notices.length = 0
      prot.recordedCommands.length = 0
      await runCellMenuAction(prot.grid, action)
      expect(prot.notices.length, action).toBeGreaterThan(0)
      expect(
        prot.recordedCommands.some((entry) => entry.id === CELL_MENU_COMMANDS[action]),
        action,
      ).toBe(false)
    }
  })

  it('keeps hidden editor inputmode=none after running a cell menu action (no virtual keyboard)', async () => {
    const { grid, workbook, sheet } = bootHeadless()
    workbook.setActiveRange(sheet.getRange('A1'))
    const input = document.createElement('div')
    input.contentEditable = 'true'
    input.tabIndex = 0
    input.dataset.uComp = 'editor'
    document.body.appendChild(input)
    const hold = installKeyboardOnlyWhileEditing(() => false)
    cleanups.push(() => {
      hold.dispose()
      input.remove()
    })
    input.focus()
    expect(input.getAttribute('inputmode')).toBe('none')
    await runCellMenuAction(grid, 'clearContent')
    expect(input.getAttribute('inputmode')).toBe('none')
  })
})

describe('CellMenuSheet UI', () => {
  function mount(props: Parameters<typeof CellMenuSheet>[0]): HTMLElement {
    const div = document.createElement('div')
    document.body.appendChild(div)
    const root = createRoot(div)
    mounts.push({ div, root })
    act(() => {
      root.render(
        <MobileLocaleProvider lang="en">
          <CellMenuSheet {...props} />
        </MobileLocaleProvider>,
      )
    })
    return div
  }

  it('shows only Copy in view mode (Q1) and full menu + sub-screens in edit mode', async () => {
    const { grid, workbook, sheet } = bootHeadless()
    workbook.setActiveRange(sheet.getRange('B4:D10'))
    const onClose = vi.fn()
    const onOpenPanel = vi.fn()

    // View mode: 1-row Copy only.
    const viewEl = mount({
      open: true,
      grid,
      mode: 'view',
      lang: 'en',
      onClose,
      onOpenPanel,
    })
    expect(viewEl.querySelector('.mobile-sheet-title')?.textContent).toBe('B4:D10')
    const viewButtons = [...viewEl.querySelectorAll('button[data-testid^="sheets-cell-"]')]
    expect(viewButtons.map((b) => b.getAttribute('data-testid'))).toEqual(['sheets-cell-copy'])

    // Edit mode: 3 top tiles + main rows + sub-pages.
    const editEl = mount({
      open: true,
      grid,
      mode: 'edit',
      lang: 'en',
      onClose,
      onOpenPanel,
    })
    expect(editEl.querySelector('[data-testid="sheets-cell-cut"]')).not.toBeNull()
    expect(editEl.querySelector('[data-testid="sheets-cell-copy"]')).not.toBeNull()
    expect(editEl.querySelector('[data-testid="sheets-cell-paste"]')).not.toBeNull()

    // Navigate into Insert & Delete sub-page (Q4: rows, cols + 4-way cell shifts).
    act(() => {
      editEl
        .querySelector<HTMLButtonElement>('[data-testid="sheets-cell-sub-insertDelete"]')!
        .click()
    })
    for (const id of [
      'insertRow',
      'insertCol',
      'insertShiftRight',
      'insertShiftDown',
      'deleteRow',
      'deleteCol',
      'deleteShiftLeft',
      'deleteShiftUp',
    ]) {
      expect(editEl.querySelector(`[data-testid="sheets-cell-${id}"]`), id).not.toBeNull()
    }

    // Back to main and open Conditional formatting shortcut.
    act(() => {
      editEl.querySelector<HTMLButtonElement>('[data-testid="sheets-cell-back"]')!.click()
    })
    act(() => {
      editEl.querySelector<HTMLButtonElement>('[data-testid="sheets-cell-open-cf"]')!.click()
    })
    expect(onClose).toHaveBeenCalled()
    expect(onOpenPanel).toHaveBeenCalledWith('conditionalFormat')
  })
})

describe('gesture layer cell long-press and right-click', () => {
  function pointer(
    type: string,
    x: number,
    y: number,
    opts: { primary?: boolean; button?: number; pointerType?: string } = {},
  ): Event {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: opts.button ?? 0,
    })
    Object.defineProperty(event, 'pointerId', { value: opts.primary === false ? 2 : 1 })
    Object.defineProperty(event, 'isPrimary', { value: opts.primary !== false })
    Object.defineProperty(event, 'pointerType', { value: opts.pointerType ?? 'touch' })
    return event
  }

  function mockRuntimeForCell(
    cell: { row: number; column: number } | null,
    viewportKey = 'viewMain',
    opts: { fillHandleHit?: boolean } = {},
  ) {
    const canvas = document.createElement('canvas')
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 400,
      bottom: 600,
      width: 400,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    const handleObj = { oKey: '__SpreadsheetSelectionFillControl_0', evented: true }
    const scene = {
      getActiveViewportByCoord: () => (cell ? { viewportKey, scrollX: 0, scrollY: 0 } : null),
      getCoordRelativeToViewport: (v: { x: number; y: number }) => v,
      getScrollXYInfoByViewport: () => ({ x: 0, y: 0 }),
      getAncestorScale: () => ({ scaleX: 1, scaleY: 1 }),
      getObject: () => null,
      getAllObjects: () => (opts.fillHandleHit ? [handleObj] : []),
      pick: () => (opts.fillHandleHit ? handleObj : null),
      scaleX: 1,
      scaleY: 1,
    }
    const skeleton = {
      getCellPositionByOffset: () =>
        cell ? { row: cell.row, column: cell.column } : { row: -1, column: -1 },
      getCellIndexByOffset: () =>
        cell ? { row: cell.row, column: cell.column } : { row: -1, column: -1 },
      getNoMergeCellWithCoordByIndex: () => ({ startX: 0, startY: 0, endX: 40, endY: 20 }),
      getNoMergeCellWithCoordByOffset: () =>
        cell
          ? { actualRow: cell.row, actualColumn: cell.column }
          : { actualRow: -1, actualColumn: -1 },
      overflowCache: null,
      rowHeaderWidth: 40,
      columnHeaderHeight: 20,
    }
    const render = {
      scene,
      engine: { getCanvasElement: () => canvas },
      with: () => ({ getCurrentParam: () => ({ skeleton }) }),
    }
    const workbook = { getUnitId: () => 'unit-1' }
    const selections = { getCurrentSelections: () => [] }
    return {
      univer: {
        __getInjector: () => ({
          get: (token: unknown) => {
            if (token === IUniverInstanceService) {
              return { getCurrentUnitOfType: () => workbook }
            }
            if (token === SheetsSelectionsService) return selections
            return { getRenderById: () => render }
          },
        }),
      },
    } as unknown as UniverRuntime
  }

  it('does not fire cell long-press on movement > slop, pinch, or while editing a cell', () => {
    vi.useFakeTimers()
    try {
      const element = document.createElement('div')
      const target = document.createElement('canvas')
      element.appendChild(target)
      document.body.appendChild(element)
      let clock = 0
      let editing = false
      const onCellLongPress = vi.fn()
      const layer = installGestureLayer(element, mockRuntimeForCell({ row: 2, column: 3 }), {
        isViewMode: () => false,
        isCellEditing: () => editing,
        onHeaderLongPress: () => undefined,
        onCellLongPress,
        now: () => clock,
      })

      // 1. Movement > TAP_SLOP_PX cancels long-press.
      target.dispatchEvent(pointer('pointerdown', 100, 100))
      target.dispatchEvent(pointer('pointermove', 100 + TAP_SLOP_PX + 5, 100))
      clock += LONG_PRESS_MS + 10
      vi.advanceTimersByTime(LONG_PRESS_MS + 10)
      target.dispatchEvent(pointer('pointerup', 120, 100))
      expect(onCellLongPress).not.toHaveBeenCalled()

      // 2. Second finger (pinch) cancels long-press.
      target.dispatchEvent(pointer('pointerdown', 100, 100))
      target.dispatchEvent(pointer('pointerdown', 200, 200, { primary: false }))
      clock += LONG_PRESS_MS + 10
      vi.advanceTimersByTime(LONG_PRESS_MS + 10)
      target.dispatchEvent(pointer('pointerup', 100, 100))
      expect(onCellLongPress).not.toHaveBeenCalled()

      // 3. While cell editor is open: blocked.
      editing = true
      target.dispatchEvent(pointer('pointerdown', 100, 100))
      clock += LONG_PRESS_MS + 10
      vi.advanceTimersByTime(LONG_PRESS_MS + 10)
      target.dispatchEvent(pointer('pointerup', 100, 100))
      expect(onCellLongPress).not.toHaveBeenCalled()

      // 4. Still long-press (500ms) and right-click open the cell menu in both edit and view modes.
      editing = false
      target.dispatchEvent(pointer('pointerdown', 100, 100))
      clock += LONG_PRESS_MS + 10
      vi.advanceTimersByTime(LONG_PRESS_MS + 10)
      target.dispatchEvent(pointer('pointerup', 100, 100))
      expect(onCellLongPress).toHaveBeenCalledTimes(1)
      expect(onCellLongPress).toHaveBeenLastCalledWith(2, 3, false)

      const ctx = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 100,
        clientY: 100,
      })
      target.dispatchEvent(ctx)
      expect(ctx.defaultPrevented).toBe(true)
      expect(onCellLongPress).toHaveBeenCalledTimes(2)

      layer.dispose()
      element.remove()
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens the menu only once when Android WebView fires contextmenu alongside the long-press timer, and stays closed while grabbing the fill handle', () => {
    vi.useFakeTimers()
    try {
      const element = document.createElement('div')
      const target = document.createElement('canvas')
      element.appendChild(target)
      document.body.appendChild(element)
      let clock = 0
      const onCellLongPress = vi.fn()
      const layer = installGestureLayer(element, mockRuntimeForCell({ row: 2, column: 3 }), {
        isViewMode: () => false,
        onHeaderLongPress: () => undefined,
        onCellLongPress,
        now: () => clock,
      })

      // 1. Timer fires at 500ms, then Android WebView dispatches contextmenu while finger is down.
      target.dispatchEvent(pointer('pointerdown', 100, 100))
      clock += LONG_PRESS_MS + 10
      vi.advanceTimersByTime(LONG_PRESS_MS + 10)
      const afterTimerCtx = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 100,
        clientY: 100,
      })
      target.dispatchEvent(afterTimerCtx)
      target.dispatchEvent(pointer('pointerup', 100, 100))
      expect(afterTimerCtx.defaultPrevented).toBe(true)
      expect(onCellLongPress).toHaveBeenCalledTimes(1)

      // 2. Android WebView dispatches contextmenu BEFORE the 500ms timer fires.
      onCellLongPress.mockClear()
      target.dispatchEvent(pointer('pointerdown', 100, 100))
      clock += 350
      vi.advanceTimersByTime(350)
      const earlyCtx = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 100,
        clientY: 100,
      })
      target.dispatchEvent(earlyCtx)
      clock += LONG_PRESS_MS
      vi.advanceTimersByTime(LONG_PRESS_MS)
      target.dispatchEvent(pointer('pointerup', 100, 100))
      expect(earlyCtx.defaultPrevented).toBe(true)
      expect(onCellLongPress).toHaveBeenCalledTimes(1)

      // 3. Timer fires, Android emits pointercancel, then contextmenu.
      onCellLongPress.mockClear()
      target.dispatchEvent(pointer('pointerdown', 100, 100))
      clock += LONG_PRESS_MS + 10
      vi.advanceTimersByTime(LONG_PRESS_MS + 10)
      target.dispatchEvent(pointer('pointercancel', 100, 100))
      const afterCancelCtx = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 100,
        clientY: 100,
      })
      target.dispatchEvent(afterCancelCtx)
      expect(afterCancelCtx.defaultPrevented).toBe(true)
      expect(onCellLongPress).toHaveBeenCalledTimes(1)

      // 4. Movement > TAP_SLOP_PX blocks trailing contextmenu too.
      onCellLongPress.mockClear()
      target.dispatchEvent(pointer('pointerdown', 100, 100))
      target.dispatchEvent(pointer('pointermove', 100 + TAP_SLOP_PX + 8, 100))
      const afterMoveCtx = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 100 + TAP_SLOP_PX + 8,
        clientY: 100,
      })
      target.dispatchEvent(afterMoveCtx)
      target.dispatchEvent(pointer('pointerup', 100 + TAP_SLOP_PX + 8, 100))
      expect(afterMoveCtx.defaultPrevented).toBe(true)
      expect(onCellLongPress).not.toHaveBeenCalled()

      layer.dispose()

      // 5. Fill handle grabbed (handleGrabbed === true): neither timer nor contextmenu opens the menu.
      const onHandlePress = vi.fn()
      const handleLayer = installGestureLayer(
        element,
        mockRuntimeForCell({ row: 2, column: 3 }, 'viewMain', { fillHandleHit: true }),
        {
          isViewMode: () => false,
          onHeaderLongPress: () => undefined,
          onCellLongPress: onHandlePress,
          now: () => clock,
        },
      )
      target.dispatchEvent(pointer('pointerdown', 180, 100))
      clock += LONG_PRESS_MS + 10
      vi.advanceTimersByTime(LONG_PRESS_MS + 10)
      const handleCtx = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: 180,
        clientY: 100,
      })
      target.dispatchEvent(handleCtx)
      target.dispatchEvent(pointer('pointerup', 180, 100))
      expect(handleCtx.defaultPrevented).toBe(true)
      expect(onHandlePress).not.toHaveBeenCalled()

      handleLayer.dispose()
      element.remove()
    } finally {
      vi.useRealTimers()
    }
  })

  it('still fires cell long-press when WebKit fires setTimeout 1ms before coarsened performance.now(), and swallows a stray lift click without blocking a real tap', () => {
    vi.useFakeTimers()
    try {
      const element = document.createElement('div')
      const target = document.createElement('canvas')
      element.appendChild(target)
      document.body.appendChild(element)
      let clock = 1000
      const onCellLongPress = vi.fn()
      const layer = installGestureLayer(element, mockRuntimeForCell({ row: 4, column: 2 }), {
        isViewMode: () => false,
        onHeaderLongPress: () => undefined,
        onCellLongPress,
        now: () => clock,
      })

      // Simulate WebKit firing setTimeout(500) when coarsened now() reports 499ms elapsed.
      target.dispatchEvent(pointer('pointerdown', 180, 130))
      clock = 1000 + LONG_PRESS_MS - 1
      vi.advanceTimersByTime(LONG_PRESS_MS)
      expect(onCellLongPress).not.toHaveBeenCalled()

      // 1ms later, the rescheduled timer completes and opens the menu.
      clock = 1000 + LONG_PRESS_MS
      vi.advanceTimersByTime(1)
      expect(onCellLongPress).toHaveBeenCalledTimes(1)
      expect(onCellLongPress).toHaveBeenCalledWith(4, 2, false)

      // Lifting the finger followed by a stray synthetic click on a sheet backdrop is swallowed.
      target.dispatchEvent(pointer('pointerup', 180, 130))
      const backdrop = document.createElement('div')
      document.body.appendChild(backdrop)
      const backdropClick = vi.fn()
      backdrop.addEventListener('click', backdropClick)

      const strayClick = new MouseEvent('click', { bubbles: true, cancelable: true })
      backdrop.dispatchEvent(strayClick)
      expect(backdropClick).not.toHaveBeenCalled()
      expect(strayClick.defaultPrevented).toBe(true)

      // A real subsequent tap (pointerdown + click) reaches the menu normally.
      backdrop.dispatchEvent(pointer('pointerdown', 180, 130))
      backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      expect(backdropClick).toHaveBeenCalledTimes(1)

      backdrop.remove()
      layer.dispose()
      element.remove()
    } finally {
      vi.useRealTimers()
    }
  })
})
