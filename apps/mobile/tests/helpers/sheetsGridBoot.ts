// A whole grid in jsdom, with the cell editor's own way out of a cell: the phone's Univer, and the
// desktop's presets (apps/sheets/src/renderer/App.tsx) to compare it with. Both go on with the same
// journal, so what a typed text becomes in the save request is told apart by the plugins alone.
import { LifecycleStages, LocaleType, mergeLocales } from '@univerjs/core'
import type { DocumentDataModel } from '@univerjs/core'
import { IRenderManagerService } from '@univerjs/engine-render'
import { EditingRenderController, IEditorBridgeService } from '@univerjs/sheets-ui'
import { vi } from 'vitest'
import type { WorkbookCellEdit, WorkbookFile } from '../../../sheets/src/shared/desktop-api'
import { toSaveEdits } from '../../../sheets/src/renderer/edit-journal'
import type { LazyWorkbookState, UniverRuntime } from '../../../sheets/src/renderer/univer-state'
import { disposeFormulaStreamHold } from '../../../sheets/src/renderer/formula-stream-hold'

/** Let Univer reach its rendered stage in jsdom, which has no canvas renderer. */
export function stubCanvas(): void {
  vi.stubGlobal('Path2D', class {})
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => setTimeout(callback, 0))
  vi.stubGlobal('cancelIdleCallback', clearTimeout)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return new Proxy(
      {
        canvas: this,
        measureText: () => ({
          width: 10,
          actualBoundingBoxAscent: 8,
          actualBoundingBoxDescent: 2,
          fontBoundingBoxAscent: 8,
          fontBoundingBoxDescent: 2,
        }),
        getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      },
      { get: (target, key) => Reflect.get(target, key) ?? (() => undefined) },
    ) as unknown as CanvasRenderingContext2D
  })
}

async function pcUniver(container: HTMLElement): Promise<UniverRuntime> {
  const { createUniver } = await import('../../../sheets/src/renderer/create-univer')
  const { UniverSheetsCorePreset } = await import('@univerjs/preset-sheets-core')
  const { UniverSheetsDataValidationPreset } =
    await import('@univerjs/preset-sheets-data-validation')
  const { UniverSheetsConditionalFormattingPreset } =
    await import('@univerjs/preset-sheets-conditional-formatting')
  const { UniverSheetsFilterPreset } = await import('@univerjs/preset-sheets-filter')
  const { UniverSheetsNotePreset } = await import('@univerjs/preset-sheets-note')
  const { UniverSheetsSortPreset } = await import('@univerjs/preset-sheets-sort')
  const core = (await import('@univerjs/preset-sheets-core/locales/en-US')).default
  const validation = (await import('@univerjs/preset-sheets-data-validation/locales/en-US')).default
  return createUniver({
    locale: LocaleType.EN_US,
    locales: { [LocaleType.EN_US]: mergeLocales(core, validation) },
    presets: [
      UniverSheetsCorePreset({
        container,
        header: true,
        toolbar: false,
        formulaBar: true,
        sheets: { isRowStylePrecedeColumnStyle: true },
      }),
      UniverSheetsConditionalFormattingPreset(),
      UniverSheetsFilterPreset(),
      UniverSheetsDataValidationPreset(),
      UniverSheetsNotePreset(),
      UniverSheetsSortPreset(),
    ],
  } as never) as UniverRuntime
}

async function phoneUniver(container: HTMLElement): Promise<UniverRuntime> {
  const { createMobileUniver } =
    await import('../../src/renderer/editors/sheets/grid/createMobileUniver')
  return createMobileUniver({ container, darkMode: false })
}

export type GridKind = 'pc' | 'phone'

/** `stream`: the cells come from the engine (`window.desktopApi`), else the grid starts empty. */
export async function bootGrid(
  kind: GridKind,
  file: WorkbookFile,
  options: { readonly stream?: boolean } = {},
) {
  stubCanvas()
  const { installExcelCompat } = await import('../../src/renderer/editors/sheets/grid/excelCompat')
  const { installEditJournal } =
    await import('../../src/renderer/editors/sheets/journal/editJournal')
  const { createLazyWorkbookState } =
    await import('../../src/renderer/editors/sheets/grid/lazyWorkbook')
  const { pcUniverSync } = await import('../../src/renderer/editors/sheets/grid/pcGridModules')
  const container = document.body.appendChild(document.createElement('div'))
  const runtime = await (kind === 'pc' ? pcUniver(container) : phoneUniver(container))
  runtime.univerAPI.createWorkbook({})
  const lazyWorkbookRef: { current: LazyWorkbookState | null } = { current: null }
  // the phone's grid installs Univer's conditional formats itself (the mobile UI plugin does not)
  const disposeCfPaint =
    kind === 'phone'
      ? (
          await import('../../src/renderer/editors/sheets/grid/conditionalFormatPaint')
        ).installConditionalFormatPaint(runtime)
      : null
  const disposeCompat = installExcelCompat(runtime, lazyWorkbookRef)
  const messages: string[] = []
  const disposeJournal = installEditJournal(runtime, lazyWorkbookRef, {
    onMessage: (message) => messages.push(message),
  })
  const state = createLazyWorkbookState(file)
  lazyWorkbookRef.current = state
  pcUniverSync.loadWorkbookSkeleton(runtime, file)
  if (options.stream) {
    const active = runtime.univerAPI.getActiveWorkbook()!.getActiveSheet()
    await pcUniverSync.loadVisibleRange(runtime, lazyWorkbookRef, active, () => undefined)
  }
  state.flags.preloadComplete = true
  const injector = runtime.univer.__getInjector()
  const workbook = runtime.univerAPI.getActiveWorkbook()!
  // the plugins are up once they are steady
  await vi.waitFor(
    () => {
      if (!injector.get(IRenderManagerService).getRenderById(workbook.getId())) {
        throw new Error('no render')
      }
      if (runtime.univerAPI.getCurrentLifecycleStage() !== LifecycleStages.Steady) {
        throw new Error('not steady')
      }
    },
    { timeout: 30_000 },
  )
  const sheet = workbook.getActiveSheet()
  const sheetId = sheet.getSheetId()

  /** The cell editor's own end of an edit (Enter), with `text` in the editor. */
  async function type(row: number, column: number, text: string): Promise<boolean> {
    const live = runtime.univerAPI.getActiveWorkbook()!
    // a workbook opened anew has its grid drawn a little later
    const render = await vi.waitFor(() => {
      const found = injector.get(IRenderManagerService).getRenderById(live.getId())
      if (!found) throw new Error('no render')
      return found
    })
    const bridge = injector.get(IEditorBridgeService)
    const spy = vi.spyOn(Object.getPrototypeOf(bridge) as typeof bridge, 'getEditCellState')
    spy.mockReturnValueOnce({
      unitId: live.getId(),
      sheetId: live.getActiveSheet().getSheetId(),
      row,
      column,
    } as never)
    try {
      const controller = render.with(EditingRenderController)
      const body = {
        dataStream: `${text}\r\n`,
        textRuns: [],
        paragraphs: [{ startIndex: text.length }],
      }
      return await controller.submitCellData({
        getSnapshot: () => ({ id: 'd', documentStyle: {}, body }),
      } as unknown as DocumentDataModel)
    } finally {
      spy.mockRestore()
    }
  }

  return {
    runtime,
    state,
    lazyWorkbookRef,
    workbook,
    sheet,
    sheetId,
    messages,
    type,
    injector,
    /** The save request's cell at a place. */
    saved(row: number, column: number): WorkbookCellEdit | undefined {
      return toSaveEdits(state.editJournal).find(
        (edit) => edit.row === row && edit.column === column && edit.sheetId === sheetId,
      )
    },
    raw: (row: number, column: number) => sheet.getSheet().getCellRaw(row, column),
    dispose() {
      disposeJournal()
      disposeCfPaint?.dispose()
      disposeCompat()
      // as mobileGrid's dispose: the hold's flush timer would outlive the grid
      disposeFormulaStreamHold(runtime)
      runtime.univer.dispose()
      container.remove()
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    },
  }
}
