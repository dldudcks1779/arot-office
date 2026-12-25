// The phone's grid with its guards, in jsdom: a small workbook whose sheet may be protected.
import type { Lang } from '@genoffice/i18n'
import { ICommandService, LifecycleStages } from '@univerjs/core'
import { IRenderManagerService } from '@univerjs/engine-render'
import {
  EditingRenderController,
  IEditorBridgeService,
  ISheetClipboardService,
} from '@univerjs/sheets-ui'
import { vi } from 'vitest'
import type { WorkbookFile } from '../../../sheets/src/shared/desktop-api'
import { toSaveEdits } from '../../../sheets/src/renderer/edit-journal'
import { fileSheetProtection } from '../../../sheets/src/renderer/sheet-protection'
import type { MobileGrid } from '../../src/renderer/editors/sheets/grid/mobileGrid'
import { stubCanvas } from './sheetsGridBoot'
import { boot } from './sheetsToolbarBoot'

const grids: MobileGrid[] = []
/** After each test. */
export function closeGrids(): void {
  for (const grid of grids.splice(0)) grid.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
}

export async function openGrid(
  options: { protect?: boolean | 'unknown'; view?: boolean; lang?: Lang } = {},
) {
  stubCanvas()
  const { createMobileGrid } = await import('../../src/renderer/editors/sheets/grid/mobileGrid')
  const { createLazyWorkbookState } =
    await import('../../src/renderer/editors/sheets/grid/lazyWorkbook')
  const { pcUniverSync } = await import('../../src/renderer/editors/sheets/grid/pcGridModules')
  const plain = boot()
  const file = structuredClone(plain.state.file) as WorkbookFile
  plain.univer.dispose()
  const notices: string[] = []
  const held = vi.fn()
  /** The waits for a rule's answer that the screen shows. */
  const waits: Array<{ message: string; stop: () => void }> = []
  const grid = createMobileGrid({
    lang: options.lang ?? 'en',
    darkMode: false,
    onMessage: () => undefined,
    onEditRequestInView: () => undefined,
    onCellEditing: () => undefined,
    onEditHeld: held,
    onNotice: (message) => notices.push(message),
    onRuleWait: (message, stop) => {
      waits.push({ message, stop })
      return () => undefined
    },
  })
  grids.push(grid)
  const { runtime } = grid
  const state = createLazyWorkbookState(file)
  grid.lazyWorkbookRef.current = state
  pcUniverSync.loadWorkbookSkeleton(runtime, file)
  state.flags.preloadComplete = true
  ;(state as { formulaMode: boolean }).formulaMode = true
  state.loadedRanges.set('sheet-1', { startRow: 0, endRow: 19, startColumn: 0, endColumn: 7 })
  if (options.protect !== 'unknown') {
    state.sheetProtections.set(
      'sheet-1',
      options.protect
        ? fileSheetProtection({ protected: true, hasPassword: false })
        : fileSheetProtection(null),
    )
  }
  // B3:B4 may be edited, and D1 is not locked
  state.sheetPageBreaks.set('sheet-1', { rowBreaks: [], colBreaks: [] })
  state.sheetProtectedRanges.set('sheet-1', [
    { name: 'open', sqref: 'B3:B4', password: null } as never,
  ])
  const workbook = runtime.univerAPI.getActiveWorkbook()!
  const sheet = workbook.getActiveSheet()
  sheet
    .getSheet()
    .getCellMatrix()
    .setValue(0, 3, { v: 1, t: 2, custom: { xlsxLocked: false } })
  grid.setViewMode(options.view ?? false)
  const injector = runtime.univer.__getInjector()
  const commands = injector.get(ICommandService)
  await vi.waitFor(() => {
    const render = injector.get(IRenderManagerService).getRenderById(workbook.getId())
    if (!render) throw new Error('no render')
    render.with(EditingRenderController)
    if (runtime.univerAPI.getCurrentLifecycleStage() !== LifecycleStages.Steady) {
      throw new Error('not steady')
    }
  }, 30_000)

  return {
    waits,
    grid,
    state,
    sheet,
    workbook,
    notices,
    injector,
    commands,
    edits: () => toSaveEdits(state.editJournal),
    value: (row: number, column: number) => sheet.getSheet().getCellRaw(row, column)?.v,
    select: (a1: string) => sheet.setActiveRange(sheet.getRange(a1)),
    paste: (text: string, html?: string) =>
      injector.get(ISheetClipboardService).legacyPaste(html, text),
    run: (id: string, params: object = {}) =>
      commands.executeCommand(id, { unitId: workbook.getId(), subUnitId: 'sheet-1', ...params }),
    /** Whether the cell editor may open on a cell. */
    opens(row: number, column: number): boolean {
      sheet.setActiveRange(sheet.getRange(row, column))
      try {
        return commands.syncExecuteCommand('sheet.operation.set-cell-edit-visible', {
          visible: true,
          unitId: workbook.getId(),
        })
      } catch {
        // past the guards: there is no editor to draw without a canvas
        return true
      }
    },
    /** The AI's edit tool, with one operation. */
    async ask(operation: object) {
      const { createMobileSheetsAgent } =
        await import('../../src/renderer/editors/sheets/ai/sheetsAgent')
      const agent = createMobileSheetsAgent(grid, { lang: () => 'en', onEdited: () => undefined })
      await agent.begin()
      const call = {
        id: '1',
        name: 'propose_operations',
        input: { summary: 'Edit', operations: [operation] },
      }
      return (await agent.skill.executeTool(call, undefined as never)) as {
        output: string
        isError?: boolean
        mutated?: boolean
      }
    },
    async type(row: number, column: number, text: string) {
      const bridge = injector.get(IEditorBridgeService)
      vi.spyOn(
        Object.getPrototypeOf(bridge) as typeof bridge,
        'getEditCellState',
      ).mockReturnValueOnce({
        unitId: workbook.getId(),
        sheetId: 'sheet-1',
        row,
        column,
      } as never)
      const body = { dataStream: `${text}\r\n`, textRuns: [], paragraphs: [] }
      return injector
        .get(IRenderManagerService)
        .getRenderById(workbook.getId())!
        .with(EditingRenderController)
        .submitCellData({ getSnapshot: () => ({ id: 'd', documentStyle: {}, body }) } as never)
    },
  }
}
