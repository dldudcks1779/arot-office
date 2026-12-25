// The phone's whole chain of typing and saving: save action, hold of the edits, commit of the cell,
// Univer's cell editor, the rules. Only the editor's drawing is stood in for (no canvas).
import {
  DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
  DOCS_NORMAL_EDITOR_UNIT_ID_KEY,
  DataValidationErrorStyle,
  IUniverInstanceService,
  UniverInstanceType,
  type DocumentDataModel,
} from '@univerjs/core'
import { DocSelectionManagerService } from '@univerjs/docs'
import { DeviceInputEventType } from '@univerjs/engine-render'
import { IEditorBridgeService, SheetCellEditorResizeService } from '@univerjs/sheets-ui'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { vi } from 'vitest'
import type { EditorHost } from '../../src/renderer/editors/editorKind'
import {
  createSheetsSaveActions,
  pcSaveModules,
} from '../../src/renderer/editors/sheets/save/documentSlot'
import { sheetsSessions } from '../../src/renderer/editors/sheets/session'
import { closeGrids, openGrid } from './sheetsPhoneGrid'

let originalApi: unknown
/** After each test. */
export function closeEditors(): void {
  closeGrids()
  ;(window as unknown as { desktopApi?: unknown }).desktopApi = originalApi
  for (const id of sheetsSessions.ids()) sheetsSessions.delete(id)
  document.body.innerHTML = ''
}

/** A1:A5 takes numbers from 1 to 10. */
export async function startEditor() {
  const app = await openGrid({ protect: false })
  const { grid, state, workbook, sheet, injector } = app
  const rule = grid.runtime.univerAPI
    .newDataValidation()
    .requireNumberBetween(1, 10)
    .setOptions({
      errorStyle: DataValidationErrorStyle.STOP,
      error: 'From 1 to 10.',
      showErrorMessage: true,
    })
    .build()
  state.appliedDvSheets.add('sheet-1')
  sheet.getRange('A1:A5').setDataValidation(rule)

  const instances = injector.get(IUniverInstanceService)
  for (const id of [DOCS_NORMAL_EDITOR_UNIT_ID_KEY, DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY]) {
    if (!instances.getUnit(id)) {
      instances.createUnit(UniverInstanceType.UNIVER_DOC, {
        id,
        body: { dataStream: '\r\n', textRuns: [], paragraphs: [{ startIndex: 0 }] },
        documentStyle: {},
      } as never)
    }
  }
  const body = (text: string) => ({
    dataStream: `${text}\r\n`,
    textRuns: [],
    paragraphs: [{ startIndex: text.length }],
  })
  const model = (id: string) => instances.getUnit<DocumentDataModel>(id)!
  const setText = (text: string) => {
    for (const id of [DOCS_NORMAL_EDITOR_UNIT_ID_KEY, DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY]) {
      model(id).reset({ ...model(id).getSnapshot(), body: body(text) } as never)
    }
  }
  const textOf = (id: string) => model(id).getSnapshot().body!.dataStream.trim()
  let open = false
  const place = { row: 0, column: 0 }
  const bridgeNow = () => injector.get(IEditorBridgeService)
  /** Fires a facade event as Univer's editor does; false when a listener cancelled it. */
  const fire = (name: string, params: Record<string, unknown>) => {
    const event = { ...params, cancel: false }
    const api = grid.runtime.univerAPI
    ;(api as unknown as { fireEvent(name: string, params: object): void }).fireEvent(name, event)
    return !event.cancel
  }
  const openAt = (row: number) => {
    const api = grid.runtime.univerAPI
    const where = { row, column: 0, eventType: DeviceInputEventType.Keyboard }
    if (!fire(api.Event.BeforeSheetEditStart, where)) return false
    open = true
    place.row = row
    setText(String(app.value(row, 0) ?? ''))
    bridgeNow().changeEditorDirty(false)
    fire(api.Event.SheetEditStarted, {})
    return true
  }
  const bridge = Object.getPrototypeOf(injector.get(IEditorBridgeService)) as {
    isVisible(): unknown
    getEditLocation(): unknown
    getEditCellState(): unknown
  }
  vi.spyOn(bridge, 'getEditLocation').mockImplementation(() =>
    open
      ? {
          unitId: grid.runtime.univerAPI.getActiveWorkbook()!.getId(),
          sheetId: 'sheet-1',
          ...place,
        }
      : null,
  )
  vi.spyOn(bridge, 'isVisible').mockImplementation(() => ({ visible: open }))
  vi.spyOn(bridge, 'getEditCellState').mockImplementation(() =>
    open
      ? {
          unitId: grid.runtime.univerAPI.getActiveWorkbook()!.getId(),
          sheetId: 'sheet-1',
          ...place,
          editorUnitId: DOCS_NORMAL_EDITOR_UNIT_ID_KEY,
          scaleX: 1,
          position: { startX: 0, endX: 80 },
          documentLayoutObject: {
            // the cell as the sheet holds it: what Univer puts into the editor after a write
            documentModel: {
              getSnapshot: () => ({
                ...model(DOCS_NORMAL_EDITOR_UNIT_ID_KEY).getSnapshot(),
                body: body(String(app.value(place.row, place.column) ?? '')),
              }),
            },
          },
        }
      : null,
  )
  vi.spyOn(
    Object.getPrototypeOf(workbook) as { endEditingAsync(): Promise<boolean> },
    'endEditingAsync',
  ).mockImplementation(async () => {
    open = false
    return true
  })
  // the drawn editor's size and cursor
  vi.spyOn(DocSelectionManagerService.prototype, 'replaceDocRanges').mockImplementation(() => {})
  vi.spyOn(SheetCellEditorResizeService.prototype, 'fitTextSize').mockImplementation(() => {})
  const toasts: string[] = []
  const marks: boolean[] = []
  const requests: Array<{ edits: { row: number; value: unknown }[] }> = []
  originalApi = (window as unknown as { desktopApi?: unknown }).desktopApi
  ;(window as unknown as { desktopApi: unknown }).desktopApi = {
    saveWorkbookEdits: async (request: (typeof requests)[number]) => {
      requests.push(request)
      return { canceled: false, file: { ...state.file, sha256: `saved-${requests.length}` } }
    },
  }
  const { pcUniverSync } = await import('../../src/renderer/editors/sheets/grid/pcGridModules')
  const { createLazyWorkbookState } =
    await import('../../src/renderer/editors/sheets/grid/lazyWorkbook')
  grid.load = async (next) => {
    pcUniverSync.clearLazyState(grid.lazyWorkbookRef.current)
    grid.lazyWorkbookRef.current = createLazyWorkbookState(next)
    pcUniverSync.loadWorkbookSkeleton(grid.runtime, next)
  }
  const session = {
    sessionId: 'doc',
    docKey: 'key',
    name: 'book.xlsx',
    ext: 'xlsx',
    format: 'xlsx',
    writable: true,
    ephemeral: false,
  }
  /** What each PDF export saw in A1 when it drew the sheet. */
  const pdfSaw: unknown[] = []
  const actions = createSheetsSaveActions(
    {
      host: {
        client: {} as MobileClient,
        markDirty: (dirty: boolean) => marks.push(dirty),
        updateSession: (meta: { dirty: boolean }) => marks.push(meta.dirty),
        setNotice: () => {},
        showToast: (input: string | { message: string }) =>
          toasts.push(typeof input === 'string' ? input : input.message),
        contentChanged: () => {},
        refreshHome: async () => {},
        openSession: async () => {},
        translate: (key: string) => key,
        windowClass: () => 'compact',
      } as unknown as EditorHost,
      opened: {
        file: state.file,
        document: { ...session, converted: false },
        unlocked: false,
        close: async () => {},
      } as never,
      grid: { grid, handle: null },
    },
    {
      ...pcSaveModules,
      activeSheetPdf: async (drawn) => {
        pdfSaw.push(
          drawn.runtime.univerAPI.getActiveWorkbook()!.getActiveSheet().getRange('A1').getValue(),
        )
        return {
          bytes: new Uint8Array(),
          fileName: 'book.pdf',
          skippedVisuals: 0,
          missingGlyphs: 0,
        }
      },
    },
  )
  const doc = { session, dirty: true, encrypted: false, distribution: false, isUntitled: false }
  app.notices.length = 0
  return {
    ...app,
    toasts,
    marks,
    requests,
    editing: () => open,
    texts: () => [
      textOf(DOCS_NORMAL_EDITOR_UNIT_ID_KEY),
      textOf(DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY),
    ],
    /** Types into a cell; false when its editor does not open there. */
    typing(row: number, text: string) {
      if ((!open || place.row !== row) && !openAt(row)) return false
      setText(text)
      bridgeNow().changeEditorDirty(true)
      return true
    },
    /** Opens the editor on a cell, with the cell's text. */
    open: (row: number) => openAt(row),
    /** Another workbook in the place of this one, its sheet with the same id. */
    otherWorkbook() {
      const next = { ...state.file, sha256: 'other' }
      open = false
      grid.lazyWorkbookRef.current = createLazyWorkbookState(next)
      pcUniverSync.loadWorkbookSkeleton(grid.runtime, next)
    },
    /** Esc (what was typed is dropped). */
    escape() {
      open = false
    },
    textOf: () => textOf(DOCS_NORMAL_EDITOR_UNIT_ID_KEY),
    setText,
    /** Enter: the editor closes, and hands its text over. */
    enter() {
      if (!fire(grid.runtime.univerAPI.Event.BeforeSheetEditEnd, { ...place, column: 0 })) {
        return Promise.resolve(false)
      }
      const { row } = place
      const text = textOf(DOCS_NORMAL_EDITOR_UNIT_ID_KEY)
      open = false
      return app.type(row, 0, text)
    },
    save: () => actions.save!(doc as never, false),
    /** The home's PDF export of the sheet (as printing does). */
    exportPdf: () => actions.exportPdf!(doc as never, 'print'),
    pdfSaw,
  }
}
