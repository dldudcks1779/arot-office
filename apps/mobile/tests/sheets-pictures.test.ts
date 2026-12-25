// The file's pictures on the phone's grid (spec B3): the drawing plugins on the mobile UI, the
// rendered sheet's floating and in-cell pictures only, taken down on a sheet switch and on close,
// charts and shapes left out, and showing them changes nothing (journal, undo, view-mode guard).
// Also the open's toast for what the phone does not draw.
import { IUndoRedoService } from '@univerjs/core'
import { IRenderManagerService } from '@univerjs/engine-render'
import { getDrawingShapeKeyByDrawingSearch } from '@univerjs/drawing'
import { SheetCanvasFloatDomManagerService } from '@univerjs/sheets-drawing-ui'
import { CanvasFloatDomService } from '@univerjs/ui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkbookFile } from '../../sheets/src/shared/desktop-api'
import { journalSize } from '../../sheets/src/renderer/edit-journal'
import { MOBILE_UNIVER_PLUGINS } from '../src/renderer/editors/sheets/grid/createMobileUniver'
import { hasPictures, phoneVisuals } from '../src/renderer/editors/sheets/grid/sheetPictures'
import { hiddenVisualsNoticeKey } from '../src/renderer/editors/sheets/open/openDocument'
import { bootGrid } from './helpers/sheetsGridBoot'

// Univer's UI packages draw icons with Path2D when they load; jsdom has none.
vi.hoisted(() => {
  ;(globalThis as { Path2D?: unknown }).Path2D ??= class {}
})

const SESSION = '11111111-2222-4333-8444-555555555555'

function sheet(id: string, name: string, extra: object = {}) {
  return {
    id,
    name,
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
    cellImages: [],
    showFormulas: false,
    valueCellCount: 0,
    storedCellCount: 0,
    ...extra,
  }
}

function anchor(fromRow: number, fromColumn: number, toRow: number, toColumn: number) {
  return {
    fromRow,
    fromColumn,
    toRow,
    toColumn,
    fromRowOffset: 0,
    fromColumnOffset: 0,
    toRowOffset: 0,
    toColumnOffset: 0,
  }
}

function visual(id: string, sheetId: string, kind: string, at = anchor(1, 1, 4, 3)) {
  return { id, sheetId, kind, anchor: at }
}

/** Two sheets: on the first a picture (its anchor moved past the grid's rows below), a chart, a shape and an in-cell picture; a picture on the second. */
function picturesFile(): WorkbookFile {
  return {
    sessionId: SESSION,
    path: '/w/book.xlsx',
    name: 'book.xlsx',
    sha256: 'abc123',
    fileBytes: 4096,
    entryCount: 5,
    visuals: [
      visual('img-1', 'sheet-1', 'image', anchor(2, 1, 30, 3)),
      visual('chart-1', 'sheet-1', 'chart'),
      visual('shape-1', 'sheet-1', 'shape'),
      visual('img-2', 'sheet-2', 'image'),
    ],
    styles: [],
    dxfStyles: [],
    definedNames: [],
    sheets: [
      sheet('sheet-1', 'Sheet1', { cellImages: [{ id: 'cell-1', row: 5, column: 2 }] }),
      sheet('sheet-2', 'Sheet2'),
    ],
  } as unknown as WorkbookFile
}

describe('what the phone draws and what it tells', () => {
  it('registers the drawing plugins (the floating boxes pictures show in)', () => {
    expect(MOBILE_UNIVER_PLUGINS).toEqual(
      expect.arrayContaining([
        'UniverDrawingPlugin',
        'UniverDocsDrawingPlugin',
        'UniverSheetsDrawingPlugin',
        expect.stringMatching(/^UniverDrawingUIPlugin /),
        expect.stringMatching(/^UniverSheetsDrawingUIPlugin /),
      ]),
    )
  })

  it('draws pictures only: no chart, shape, OLE object or slicer', () => {
    const file = picturesFile()
    expect(phoneVisuals(file).map((item) => item.id)).toEqual(['img-1', 'img-2'])
    expect(hasPictures(file)).toBe(true)
    const charts = {
      visuals: [visual('c', 'sheet-1', 'chart')],
      sheets: [sheet('sheet-1', 'S')],
    } as unknown as WorkbookFile
    expect(hasPictures(charts)).toBe(false)
    const inCell = {
      ...charts,
      sheets: [sheet('sheet-1', 'S', { cellImages: [{ id: 'x', row: 0, column: 0 }] })],
    } as unknown as WorkbookFile
    expect(hasPictures(inCell)).toBe(true)
  })

  it('tells about charts, shapes, OLE objects, slicers and sparklines, not about pictures', () => {
    const only = (kinds: string[], sparklines = 0) =>
      ({
        visuals: kinds.map((kind, at) => visual(`v${at}`, 'sheet-1', kind)),
        sheets: [
          sheet('sheet-1', 'S', {
            sparklines: Array.from({ length: sparklines }, () => ({ type: 'line', cells: [] })),
          }),
        ],
      }) as unknown as WorkbookFile
    expect(hiddenVisualsNoticeKey(only([]))).toBeNull()
    expect(hiddenVisualsNoticeKey(only(['image', 'image']))).toBeNull()
    for (const kind of ['chart', 'shape', 'ole', 'slicer']) {
      expect(hiddenVisualsNoticeKey(only(['image', kind]))).toBe('sheetsNoticeHiddenVisuals')
    }
    expect(hiddenVisualsNoticeKey(only([], 1))).toBe('sheetsNoticeHiddenVisuals')
  })
})

describe('pictures on the phone grid', () => {
  let close: (() => void) | null = null
  afterEach(() => {
    close?.()
    close = null
  })

  it('installs the rendered sheet only, swaps on a sheet switch, goes on close, and edits nothing', async () => {
    const grid = await bootGrid('phone', picturesFile())
    // the bytes: one picture reads, the other cannot (its place stays empty)
    vi.stubGlobal('desktopApi', {
      readWorkbookMedia: ({ visualId }: { visualId: string }) =>
        visualId === 'img-1'
          ? Promise.resolve({ mediaType: 'image/png', base64: 'iVBORw0KGgo=' })
          : Promise.reject(new Error('unreadable')),
    })
    const disposePictures: Array<() => void> = []
    close = () => {
      for (const dispose of disposePictures) dispose()
      grid.dispose()
    }
    const { runtime, injector, state, lazyWorkbookRef, workbook } = grid
    const { installViewModeGuard } =
      await import('../src/renderer/editors/sheets/grid/viewModeGuard')
    const { installSheetPictures } =
      await import('../src/renderer/editors/sheets/grid/sheetPictures')
    expect(injector.get(SheetCanvasFloatDomManagerService)).toBeTruthy()
    expect(typeof grid.sheet.addFloatDomToRange).toBe('function')
    // reading: the guard refuses every edit and says so through onHeld
    const refused = vi.fn()
    const guard = installViewModeGuard(runtime, {
      initialView: true,
      contextMenu: null,
      held: () => false,
      onHeld: refused,
    })
    disposePictures.push(() => guard.dispose())
    const undo = injector.get(IUndoRedoService)
    const undoBefore = undo.pitchTopUndoElement()
    // The grid opens sized to the file's anchors; an anchor shifted by a row insert (the journal
    // moves it in memory) can lie past it: the desktop layer then grows the grid.
    const rowsBefore = grid.sheet.getMaxRows()
    const first = state.file.visuals[0]!
    state.file.visuals[0] = { ...first, anchor: { ...first.anchor, toRow: rowsBefore + 10 } }
    const pictures = installSheetPictures(runtime, lazyWorkbookRef)
    disposePictures.push(() => pictures.dispose())
    const floats = injector.get(CanvasFloatDomService)
    const ids = () => floats.domLayers.map(([id]) => id).sort()

    pictures.queue()
    await vi.waitFor(() => expect(ids()).toHaveLength(2), { timeout: 10_000 })
    expect(ids()).toEqual([`${SESSION}-img-1`, `cell-image-${SESSION}-sheet-1-cell-1`].sort())
    // the picture's anchor grew the grid, as on the desktop, without an edit
    expect(grid.sheet.getMaxRows()).toBe(rowsBefore + 11)
    expect(journalSize(state.editJournal)).toBe(0)
    expect(refused).not.toHaveBeenCalled()
    expect(grid.messages).toEqual([])
    expect(undo.pitchTopUndoElement()).toBe(undoBefore)
    // no frame, no handle: the scene's stand-ins leave a press to the cell
    const scene = injector.get(IRenderManagerService).getRenderById(workbook.getId())!.scene
    for (const drawingId of [`${SESSION}-img-1`, `cell-image-${SESSION}-sheet-1-cell-1`]) {
      const shape = scene.getObject(
        getDrawingShapeKeyByDrawingSearch({
          unitId: workbook.getId(),
          subUnitId: 'sheet-1',
          drawingId,
        }),
      )
      expect(shape?.evented, drawingId).toBe(false)
    }
    expect(scene.getTransformer()?.getSelectedObjectMap().size ?? 0).toBe(0)

    // the second sheet: the first one's pictures go at once, the second's come
    workbook.setActiveSheet(workbook.getSheetBySheetId('sheet-2')!)
    expect(ids()).toEqual([])
    await vi.waitFor(() => expect(ids()).toEqual([`${SESSION}-img-2`]), { timeout: 10_000 })
    expect(journalSize(state.editJournal)).toBe(0)

    // back again
    workbook.setActiveSheet(workbook.getSheetBySheetId('sheet-1')!)
    await vi.waitFor(() => expect(ids()).toHaveLength(2), { timeout: 10_000 })

    pictures.dispose()
    expect(ids()).toEqual([])
    expect(journalSize(state.editJournal)).toBe(0)
    expect(refused).not.toHaveBeenCalled()
  }, 120_000)

  it('keeps the pictures in place while the grid scrolls, and re-fits them when it grows', async () => {
    const grid = await bootGrid('phone', picturesFile())
    vi.stubGlobal('desktopApi', {
      readWorkbookMedia: () => Promise.resolve({ mediaType: 'image/png', base64: 'iVBORw0KGgo=' }),
    })
    const { installSheetPictures } =
      await import('../src/renderer/editors/sheets/grid/sheetPictures')
    const pictures = installSheetPictures(grid.runtime, grid.lazyWorkbookRef)
    close = () => {
      pictures.dispose()
      grid.dispose()
    }
    const floats = grid.injector.get(CanvasFloatDomService)
    const layers = () => floats.domLayers.map(([, layer]) => layer)
    pictures.queue()
    await vi.waitFor(() => expect(floats.domLayers).toHaveLength(2), { timeout: 10_000 })
    const first = layers()
    const api = grid.runtime.univerAPI as unknown as {
      Event: { Scroll: string }
      fireEvent(name: string, params: unknown): void
    }
    const size = { rows: grid.sheet.getMaxRows(), columns: grid.sheet.getMaxColumns() }
    const scrolled = (startRow: number) =>
      api.fireEvent(api.Event.Scroll, {
        workbook: grid.runtime.univerAPI.getActiveWorkbook(),
        worksheet: {
          getSheetId: () => 'sheet-1',
          getVisibleRange: () => ({
            startRow,
            endRow: startRow + 30,
            startColumn: 0,
            endColumn: 6,
          }),
          getMaxRows: () => size.rows,
          getMaxColumns: () => size.columns,
        },
      })
    // the reader pushes the grid down and back: the visible rows change, the anchors do not
    for (const startRow of [20, 45, 5]) {
      scrolled(startRow)
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
    expect(layers()).toEqual(first)
    // more rows were streamed in: the desktop re-fits the pictures, so does the phone
    size.rows += 500
    scrolled(60)
    await vi.waitFor(() => expect(layers()).not.toEqual(first), { timeout: 10_000 })
    expect(floats.domLayers).toHaveLength(2)
  }, 120_000)

  it('installs nothing for a workbook with charts only', async () => {
    const file = picturesFile()
    const charts = {
      ...file,
      visuals: file.visuals.filter((item) => item.kind !== 'image'),
      sheets: file.sheets.map((item) => ({ ...item, cellImages: [] })),
    } as WorkbookFile
    const grid = await bootGrid('phone', charts)
    const { installSheetPictures } =
      await import('../src/renderer/editors/sheets/grid/sheetPictures')
    const rows = grid.sheet.getMaxRows()
    const pictures = installSheetPictures(grid.runtime, grid.lazyWorkbookRef)
    close = () => {
      pictures.dispose()
      grid.dispose()
    }
    pictures.queue()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(grid.injector.get(CanvasFloatDomService).domLayers).toEqual([])
    expect(grid.sheet.getMaxRows()).toBe(rows)
  }, 120_000)
})
