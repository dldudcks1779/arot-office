/**
 * The file's pictures on the phone's grid, read-only: the floating pictures
 * (`WorkbookFile.visuals` of kind `image`) and the in-cell pictures
 * (`cellImages`: Excel's "place in cell", WPS DISPIMG) of the sheet on the
 * screen, drawn by the desktop's own picture layer
 * (apps/sheets/src/renderer/WorkbookVisuals.tsx `installWorkbookVisuals`,
 * `installCellImages`), so frames and positions are the desktop's.
 *
 * Install timing follows the desktop's `queueVisualInstall` /
 * `queueSparklineInstall` (univer-sync.ts): a 100 ms timer that waits for the
 * grid's canvas, then installs for the rendered sheet. The desktop queues it
 * after the open's first window, on a sheet switch, when the scrolled viewport
 * changes and after a structural edit (`refreshLazyVisuals`); so does this.
 *
 * Left out on purpose (decision 0194, narrowed): charts, shapes, OLE objects,
 * slicers and sparklines; no editing callbacks go to the desktop layer, so
 * nothing can be moved, resized or deleted. Taps go through to the cell under
 * a picture (sheetPictures.css and `passTapsThrough` below).
 *
 * Showing a picture changes nothing in the document. The desktop layer grows
 * the grid (`setRowCount`/`setColumnCount`) when an anchor lies past it; that
 * runs inside `journalSuppression`, the lazy loader's own exemption, so the
 * edit journal does not record it, the view-mode guard and the edit gates let
 * it through and its undo entry is dropped (installJournalSuppressionUndoFilter).
 * The exemption covers the synchronous install only.
 */
import { IRenderManagerService, type BaseObject } from '@univerjs/engine-render'
import { getDrawingShapeKeyByDrawingSearch } from '@univerjs/drawing'
import type { WorkbookFile } from '../../../../../../sheets/src/shared/desktop-api'
import {
  journalSuppression,
  type LazyWorkbookState,
  type UniverRuntime,
} from '../../../../../../sheets/src/renderer/univer-state'
import { pcAppConstants } from '../journal/pcJournalModules'
import { pcUniverSync, pcWorkbookVisuals } from './pcGridModules'
import './sheetPictures.css'

type Disposable = { dispose(): void }

/** The desktop's install delay (univer-sync.ts `queueVisualInstall`). */
const INSTALL_DELAY_MS = 100

export interface SheetPictures {
  /** Installs the rendered sheet's pictures again (after the timer). */
  queue(): void
  /** Takes the installed pictures down now (a sheet switch, a new file). */
  clear(): void
  dispose(): void
}

/** The floating visuals the phone shows: pictures only. */
export function phoneVisuals(file: Pick<WorkbookFile, 'visuals'>): WorkbookFile['visuals'] {
  return file.visuals.filter((visual) => visual.kind === 'image')
}

/** Whether `file` has anything for this layer to show at all. */
export function hasPictures(file: Pick<WorkbookFile, 'visuals' | 'sheets'>): boolean {
  return (
    file.visuals.some((visual) => visual.kind === 'image') ||
    file.sheets.some((sheet) => (sheet.cellImages ?? []).length > 0)
  )
}

/** True while the grid's canvas is in the page (the desktop's `renderMounted`). */
function renderMounted(runtime: UniverRuntime): boolean {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!workbook) return false
  try {
    const render = runtime.univer
      .__getInjector()
      .get(IRenderManagerService)
      .getRenderById(workbook.getId())
    return Boolean(render?.mainComponent && render.engine.getCanvasElement().isConnected)
  } catch {
    return false
  }
}

/**
 * Univer puts an invisible rectangle for each float on the drawing layer of
 * the grid's scene; it would take the press that the CSS lets through to the
 * canvas, and the cell under it would not be selected. Unless it is
 * `evented`, the scene picks the cell instead (gestureLayer.ts switches
 * `evented` the same way).
 */
function passTapsThrough(runtime: UniverRuntime, sheetId: string, ids: readonly string[]): void {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!workbook || ids.length === 0) return
  const unitId = workbook.getId()
  const scene = runtime.univer
    .__getInjector()
    .get(IRenderManagerService)
    .getRenderById(unitId)?.scene
  if (!scene) return
  for (const drawingId of ids) {
    const key = getDrawingShapeKeyByDrawingSearch({ unitId, subUnitId: sheetId, drawingId })
    const shape = scene.getObject(key) as BaseObject | undefined
    if (shape) shape.evented = false
  }
}

function disposeAll(disposables: Disposable[]): void {
  for (const disposable of disposables.splice(0)) {
    try {
      disposable.dispose()
    } catch {
      // The workbook it was drawn on may already be gone (a new file replaced it).
    }
  }
}

export function installSheetPictures(
  runtime: UniverRuntime,
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null },
): SheetPictures {
  const installed: Disposable[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  let fittedSize = ''
  let disposed = false

  const clear = () => {
    disposeAll(installed)
  }

  const install = (state: LazyWorkbookState) => {
    timer = null
    if (disposed || lazyWorkbookRef.current !== state) return
    if (!renderMounted(runtime)) {
      // Parked or detached (the settings screen): try again, as the desktop does.
      timer = setTimeout(() => install(state), INSTALL_DELAY_MS)
      return
    }
    const sheetId = pcUniverSync.resolveRenderedSheetId(runtime)
    if (!sheetId) return
    clear()
    const file = state.file
    const cellImages = file.sheets.find((sheet) => sheet.id === sheetId)?.cellImages ?? []
    const was = journalSuppression.active
    journalSuppression.active = true
    try {
      const floating = pcWorkbookVisuals.installWorkbookVisuals(
        runtime,
        { sessionId: file.sessionId, visuals: phoneVisuals(file) },
        sheetId,
      )
      installed.push(...floating)
      if (cellImages.length > 0) {
        installed.push(
          ...pcWorkbookVisuals.installCellImages(runtime, file.sessionId, cellImages, sheetId),
        )
      }
    } catch (error) {
      // A picture that cannot be placed leaves its place empty; the grid goes on.
      console.warn('[sheets] pictures not shown', error)
    } finally {
      journalSuppression.active = was
    }
    // The size the pictures were fitted to (an anchor past the grid may just have grown it).
    try {
      const sheet = runtime.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)
      if (sheet) fittedSize = `${sheetId}:${sheet.getMaxRows()}:${sheet.getMaxColumns()}`
    } catch {
      // the next scroll report records it
    }
    // The float ids the desktop layer gives (WorkbookVisuals.tsx).
    passTapsThrough(runtime, sheetId, [
      ...phoneVisuals(file)
        .filter((visual) => visual.sheetId === sheetId)
        .map((visual) => `${file.sessionId}-${visual.id}`),
      ...cellImages.map((image) => `cell-image-${file.sessionId}-${sheetId}-${image.id}`),
    ])
  }

  const queue = () => {
    const state = lazyWorkbookRef.current
    if (disposed || !state || !hasPictures(state.file)) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => install(state), INSTALL_DELAY_MS)
  }

  const api = runtime.univerAPI
  const sheetChanged = api.addEvent(api.Event.ActiveSheetChanged, () => {
    // The previous sheet's pictures go at once (memory); the new sheet's follow.
    clear()
    fittedSize = ''
    queue()
  })
  // The desktop re-fits on every change of the visible range; scrolling alone moves no anchor
  // (the floating boxes follow the scroll by themselves), and a reinstall reloads every picture,
  // which flickers on a phone. Re-fit only when the grid's size changed (rows streamed in).
  const scrolled = api.addEvent(api.Event.Scroll, ({ worksheet }) => {
    let key: string
    try {
      key = `${worksheet.getSheetId()}:${worksheet.getMaxRows()}:${worksheet.getMaxColumns()}`
    } catch {
      return
    }
    if (fittedSize === '') {
      // the first report after an install or a sheet switch only records the size
      fittedSize = key
      return
    }
    if (key === fittedSize) return
    fittedSize = key
    queue()
  })
  const C = pcAppConstants
  const edited = api.addEvent(api.Event.CommandExecuted, (event) => {
    // Row and column inserts, deletes and moves: the journal has shifted the
    // anchors (editJournal.ts), the desktop's `refreshLazyVisuals` moment.
    if (C.ROW_COLUMN_MUTATIONS[event.id] !== undefined || event.id === C.MOVE_ROWS_MUTATION) {
      queue()
    }
  })

  return {
    queue,
    clear() {
      if (timer) clearTimeout(timer)
      timer = null
      fittedSize = ''
      clear()
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (timer) clearTimeout(timer)
      timer = null
      sheetChanged.dispose()
      scrolled.dispose()
      edited.dispose()
      clear()
    },
  }
}
