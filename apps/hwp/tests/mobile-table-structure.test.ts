import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import init, { HwpDocument } from '@rhwp/core'
import {
  equalizeTableCells,
  hancomCommands,
  insertRowBelow,
  nestedTableCommand,
} from '../studio-plugin/hancom-keys.mjs'
import {
  MOBILE_TABLE_STATE_EVENT,
  createMobileTableStructure,
  readMobileTableState,
} from '../studio-plugin/mobile-table-structure.mjs'

const require = createRequire(import.meta.url)
const FIXTURES = join(import.meta.dirname, 'fixtures')
const BLANK_HWP = join(import.meta.dirname, '../src/renderer/assets/blank.hwp')
const CORE_MANIFEST = JSON.parse(
  readFileSync(join(import.meta.dirname, '../../../vendor/rhwp-core/package.json'), 'utf8'),
)
const STUDIO_TABLE_COMMANDS = join(
  import.meta.dirname,
  '..',
  'node_modules',
  '.cache',
  'rhwp-studio',
  CORE_MANIFEST.rhwp.tag,
  'rhwp-studio',
  'src',
  'command',
  'commands',
  'table.ts',
)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

interface CellPathEntry {
  controlIndex: number
  cellIndex: number
  cellParaIndex: number
}

interface CursorPos {
  sectionIndex: number
  paragraphIndex: number
  charOffset: number
  parentParaIndex?: number
  controlIndex?: number
  cellIndex?: number
  cellParaIndex?: number
  cellPath?: CellPathEntry[]
  isTextBox?: boolean
}

function parseJsonResult<T>(value: unknown): T {
  return typeof value === 'string' ? (JSON.parse(value) as T) : (value as T)
}

/**
 * Minimal studio-shaped WasmBridge adapter over a real `@rhwp/core` HwpDocument.
 * Mirrors rhwp-studio's `core/wasm-bridge.ts` + `studio-table-delete-at` +
 * `studio-nested-table-path-calls` so PC command paths and mobile table actions
 * execute against the exact same WASM document and serialize real HWP/HWPX bytes.
 */
function createRealBridge(doc: HwpDocument) {
  let active = doc
  const callJson = (method: string, ...args: unknown[]) =>
    parseJsonResult(
      (active as unknown as Record<string, (...a: unknown[]) => unknown>)[method](
        // the studio's bridge takes a cell path as it is and hands the engine its JSON
        ...args.map((arg) => (Array.isArray(arg) ? JSON.stringify(arg) : arg)),
      ),
    )

  const bridge = {
    get doc() {
      return active
    },
    swapDoc(next: HwpDocument) {
      active = next
    },
    getTableDimensions: (sec: number, ppi: number, ci: number) =>
      callJson<{ rowCount: number; colCount: number; cellCount: number }>(
        'getTableDimensions',
        sec,
        ppi,
        ci,
      ),
    getTableDimensionsByPath: (sec: number, ppi: number, pathJson: string) =>
      callJson<{ rowCount: number; colCount: number; cellCount: number }>(
        'getTableDimensionsByPath',
        sec,
        ppi,
        pathJson,
      ),
    getTableCellBboxes: (sec: number, ppi: number, ci: number) =>
      callJson<
        Array<{
          cellIdx: number
          row: number
          col: number
          rowSpan: number
          colSpan: number
          x: number
          y: number
          w: number
          h: number
          pageIndex?: number
        }>
      >('getTableCellBboxes', sec, ppi, ci),
    getTableCellBboxesByPath: (sec: number, ppi: number, pathJson: string) =>
      callJson<
        Array<{
          cellIdx: number
          row: number
          col: number
          rowSpan: number
          colSpan: number
          x: number
          y: number
          w: number
          h: number
          pageIndex?: number
        }>
      >('getTableCellBboxesByPath', sec, ppi, pathJson),
    getCellParagraphCount: (sec: number, ppi: number, ci: number, cellIdx: number) =>
      active.getCellParagraphCount(sec, ppi, ci, cellIdx),
    getCellParagraphCountByPath: (sec: number, ppi: number, pathJson: string) =>
      active.getCellParagraphCountByPath(sec, ppi, pathJson),
    getCellParagraphLength: (sec: number, ppi: number, ci: number, cellIdx: number, para: number) =>
      active.getCellParagraphLength(sec, ppi, ci, cellIdx, para),
    getCellParagraphLengthByPath: (sec: number, ppi: number, pathJson: string) =>
      active.getCellParagraphLengthByPath(sec, ppi, pathJson),
    resizeTableCells: (sec: number, ppi: number, ci: number, updates: unknown) =>
      callJson<{ ok: boolean }>('resizeTableCells', sec, ppi, ci, JSON.stringify(updates)),
    getCellInfo: (sec: number, ppi: number, ci: number, cellIdx: number) =>
      callJson<{ row: number; col: number; rowSpan: number; colSpan: number }>(
        'getCellInfo',
        sec,
        ppi,
        ci,
        cellIdx,
      ),
    getCellInfoByPath: (sec: number, ppi: number, pathJson: string) =>
      callJson<{ row: number; col: number; rowSpan: number; colSpan: number }>(
        'getCellInfoByPath',
        sec,
        ppi,
        pathJson,
      ),
    getCellProperties: (sec: number, ppi: number, ci: number, cellIdx: number) =>
      callJson<{ width: number; height: number }>('getCellProperties', sec, ppi, ci, cellIdx),
    getCellPropertiesByPath: (sec: number, ppi: number, pathJson: string, cellIdx: number) =>
      callJson<{ width: number; height: number }>(
        'getCellPropertiesByPath',
        sec,
        ppi,
        pathJson,
        cellIdx,
      ),
    insertTableRow: (sec: number, ppi: number, ci: number, row: number, below: boolean) =>
      callJson<{ ok: boolean; rowCount: number; colCount: number }>(
        'insertTableRow',
        sec,
        ppi,
        ci,
        row,
        below,
      ),
    insertTableRowByPath: (
      sec: number,
      ppi: number,
      pathJson: string,
      row: number,
      below: boolean,
    ) =>
      callJson<{ ok: boolean; rowCount: number; colCount: number }>(
        'insertTableRowByPath',
        sec,
        ppi,
        pathJson,
        row,
        below,
      ),
    insertTableColumn: (sec: number, ppi: number, ci: number, col: number, right: boolean) =>
      callJson<{ ok: boolean; rowCount: number; colCount: number }>(
        'insertTableColumn',
        sec,
        ppi,
        ci,
        col,
        right,
      ),
    insertTableColumnByPath: (
      sec: number,
      ppi: number,
      pathJson: string,
      col: number,
      right: boolean,
    ) =>
      callJson<{ ok: boolean; rowCount: number; colCount: number }>(
        'insertTableColumnByPath',
        sec,
        ppi,
        pathJson,
        col,
        right,
      ),
    deleteTableRow: (sec: number, ppi: number, ci: number, row: number) =>
      callJson<{ ok: boolean; rowCount: number; colCount: number }>(
        'deleteTableRow',
        sec,
        ppi,
        ci,
        row,
      ),
    deleteTableRowByPath: (sec: number, ppi: number, pathJson: string, row: number) =>
      callJson<{ ok: boolean; rowCount: number; colCount: number }>(
        'deleteTableRowByPath',
        sec,
        ppi,
        pathJson,
        row,
      ),
    deleteTableColumn: (sec: number, ppi: number, ci: number, col: number) =>
      callJson<{ ok: boolean; rowCount: number; colCount: number }>(
        'deleteTableColumn',
        sec,
        ppi,
        ci,
        col,
      ),
    deleteTableColumnByPath: (sec: number, ppi: number, pathJson: string, col: number) =>
      callJson<{ ok: boolean; rowCount: number; colCount: number }>(
        'deleteTableColumnByPath',
        sec,
        ppi,
        pathJson,
        col,
      ),
    mergeTableCells: (
      sec: number,
      ppi: number,
      ci: number,
      sr: number,
      sc: number,
      er: number,
      ec: number,
    ) => callJson<{ ok: boolean }>('mergeTableCells', sec, ppi, ci, sr, sc, er, ec),
    mergeTableCellsByPath: (
      sec: number,
      ppi: number,
      pathJson: string,
      sr: number,
      sc: number,
      er: number,
      ec: number,
    ) => callJson<{ ok: boolean }>('mergeTableCellsByPath', sec, ppi, pathJson, sr, sc, er, ec),
    splitTableCellInto: (
      sec: number,
      ppi: number,
      ci: number,
      row: number,
      col: number,
      nRows: number,
      mCols: number,
      equalHeight: boolean,
      mergeFirst: boolean,
    ) =>
      callJson<{ ok: boolean }>(
        'splitTableCellInto',
        sec,
        ppi,
        ci,
        row,
        col,
        nRows,
        mCols,
        equalHeight,
        mergeFirst,
      ),
    splitTableCellIntoByPath: (
      sec: number,
      ppi: number,
      pathJson: string,
      row: number,
      col: number,
      nRows: number,
      mCols: number,
      equalHeight: boolean,
      mergeFirst: boolean,
    ) =>
      callJson<{ ok: boolean }>(
        'splitTableCellIntoByPath',
        sec,
        ppi,
        pathJson,
        row,
        col,
        nRows,
        mCols,
        equalHeight,
        mergeFirst,
      ),
    splitTableCellsInRange: (
      sec: number,
      ppi: number,
      ci: number,
      sr: number,
      sc: number,
      er: number,
      ec: number,
      nRows: number,
      mCols: number,
      equalHeight: boolean,
    ) =>
      callJson<{ ok: boolean }>(
        'splitTableCellsInRange',
        sec,
        ppi,
        ci,
        sr,
        sc,
        er,
        ec,
        nRows,
        mCols,
        equalHeight,
      ),
    splitTableCellsInRangeByPath: (
      sec: number,
      ppi: number,
      pathJson: string,
      sr: number,
      sc: number,
      er: number,
      ec: number,
      nRows: number,
      mCols: number,
      equalHeight: boolean,
    ) =>
      callJson<{ ok: boolean }>(
        'splitTableCellsInRangeByPath',
        sec,
        ppi,
        pathJson,
        sr,
        sc,
        er,
        ec,
        nRows,
        mCols,
        equalHeight,
      ),
    setTableCellExtents: (
      sec: number,
      ppi: number,
      ci: number,
      vertical: boolean,
      extents: Array<{ cellIdx: number; start: number; end: number }>,
    ) =>
      callJson<{ ok: boolean }>(
        'setTableCellExtents',
        sec,
        ppi,
        ci,
        vertical,
        JSON.stringify(extents),
      ),
    setTableCellExtentsByPath: (
      sec: number,
      ppi: number,
      pathJson: string,
      vertical: boolean,
      extents: Array<{ cellIdx: number; start: number; end: number }>,
    ) =>
      callJson<{ ok: boolean }>(
        'setTableCellExtentsByPath',
        sec,
        ppi,
        pathJson,
        vertical,
        JSON.stringify(extents),
      ),
    deleteTableControl: (sec: number, ppi: number, ci: number) =>
      callJson<{ ok: boolean }>('deleteTableControl', sec, ppi, ci),
    deleteTableAt: (ref: { sec: number; ppi: number; ci: number; cellPath?: CellPathEntry[] }) => {
      const path = ref.cellPath ?? []
      if (path.length < 2) return bridge.deleteTableControl(ref.sec, ref.ppi, ref.ci)
      return callJson<{ ok: boolean }>(
        'deleteCellTableControlByPath',
        ref.sec,
        ref.ppi,
        JSON.stringify(path.slice(0, -1)),
        path[path.length - 1].controlIndex,
      )
    },
    getControls: (sec: number, para: number) => callJson<unknown[]>('getControls', sec, para),
    getCellControlsByPath: (sec: number, ppi: number, pathJson: string) =>
      callJson<unknown[]>('getCellControlsByPath', sec, ppi, pathJson),
  }
  return bridge
}

/**
 * Test-local studio harness over a real `@rhwp/core` HwpDocument.
 *
 * rhwp-studio's `src/command/commands/table.ts` imports browser dialog modules
 * and `@/` Vite aliases and cannot be imported directly in Node vitest, so this
 * harness provides a minimal command dispatcher stand-in for mobile actions and
 * records every dispatched command ID. Reference parity assertions below execute
 * directly against raw `@rhwp/core` HwpDocument APIs rather than reusing this
 * stand-in dispatcher.
 */
function createStudioHarness(doc: HwpDocument, initialPos: CursorPos) {
  const bridge = createRealBridge(doc)
  const dispatchedCommands: string[] = []
  let pos: CursorPos = { ...initialPos }
  let inCellSelection = false
  let cellPhase = 1
  let cellAnchor: { row: number; col: number } | null = null
  let cellFocus: { row: number; col: number } | null = null
  let cellTableCtx: {
    sec: number
    ppi: number
    ci: number
    rowCount: number
    colCount: number
    cellPath?: CellPathEntry[]
  } | null = null
  const excludedCells = new Set<string>()
  const undoStack: Array<{ hwpx: Uint8Array; pos: CursorPos }> = []
  let formMode = false
  let headerFooter = false
  let footnote = false

  const cursor = {
    wasm: bridge,
    getPosition: () => pos,
    isInCell: () => pos.parentParaIndex !== undefined && pos.cellIndex !== undefined,
    isInTextBox: () => pos.isTextBox === true,
    isInHeaderFooter: () => headerFooter,
    isInFootnote: () => footnote,
    isInCellSelectionMode: () => inCellSelection,
    isInTableObjectSelection: () => false,
    getSelectedTableRef: () => null,
    getCellTableContext: () => {
      if (cellTableCtx) return cellTableCtx
      if (pos.parentParaIndex === undefined || pos.controlIndex === undefined) return null
      return {
        sec: pos.sectionIndex,
        ppi: pos.parentParaIndex,
        ci: pos.controlIndex,
        cellPath: pos.cellPath,
      }
    },
    getSelectedCellRange: () => {
      if (!inCellSelection || !cellAnchor || !cellFocus) return null
      return {
        startRow: Math.min(cellAnchor.row, cellFocus.row),
        startCol: Math.min(cellAnchor.col, cellFocus.col),
        endRow: Math.max(cellAnchor.row, cellFocus.row),
        endCol: Math.max(cellAnchor.col, cellFocus.col),
      }
    },
    getExcludedCells: () => excludedCells,
    enterCellSelectionMode: () => {
      if (!cursor.isInCell() || (cursor.isInTextBox() && (pos.cellPath?.length ?? 0) < 2))
        return false
      const path = pos.cellPath
      const info =
        path && path.length > 0
          ? bridge.getCellInfoByPath(pos.sectionIndex, pos.parentParaIndex!, JSON.stringify(path))
          : bridge.getCellInfo(
              pos.sectionIndex,
              pos.parentParaIndex!,
              pos.controlIndex!,
              pos.cellIndex!,
            )
      const dims =
        path && path.length > 0
          ? bridge.getTableDimensionsByPath(
              pos.sectionIndex,
              pos.parentParaIndex!,
              JSON.stringify(path),
            )
          : bridge.getTableDimensions(pos.sectionIndex, pos.parentParaIndex!, pos.controlIndex!)
      cellAnchor = { row: info.row, col: info.col }
      cellFocus = { row: info.row, col: info.col }
      cellTableCtx = {
        sec: pos.sectionIndex,
        ppi: pos.parentParaIndex!,
        ci: pos.controlIndex!,
        rowCount: dims.rowCount,
        colCount: dims.colCount,
        cellPath: pos.cellPath,
      }
      inCellSelection = true
      cellPhase = 1
      excludedCells.clear()
      return true
    },
    advanceCellSelectionPhase: () => {
      if (!inCellSelection || !cellTableCtx) return
      if (cellPhase === 1) cellPhase = 2
      else if (cellPhase === 2) {
        cellPhase = 3
        cellAnchor = { row: 0, col: 0 }
        cellFocus = { row: cellTableCtx.rowCount - 1, col: cellTableCtx.colCount - 1 }
      }
    },
    setCellSelectionAnchor: (row: number, col: number) => {
      if (!inCellSelection || !cellTableCtx) return
      const r = Math.max(0, Math.min(cellTableCtx.rowCount - 1, row))
      const c = Math.max(0, Math.min(cellTableCtx.colCount - 1, col))
      cellAnchor = { row: r, col: c }
      cellFocus = { row: r, col: c }
      excludedCells.clear()
    },
    setCellSelectionFocus: (row: number, col: number) => {
      if (!inCellSelection || !cellTableCtx) return
      const r = Math.max(0, Math.min(cellTableCtx.rowCount - 1, row))
      const c = Math.max(0, Math.min(cellTableCtx.colCount - 1, col))
      cellFocus = { row: r, col: c }
      excludedCells.clear()
    },
    exitCellSelectionMode: () => {
      inCellSelection = false
      cellPhase = 1
      cellAnchor = null
      cellFocus = null
      cellTableCtx = null
      excludedCells.clear()
    },
    captureCellSelection: () =>
      inCellSelection && cellAnchor && cellFocus && cellTableCtx
        ? { ...cellTableCtx, anchor: { ...cellAnchor }, focus: { ...cellFocus }, phase: cellPhase }
        : null,
  }

  const updateCellSelection = vi.fn()
  const updateCaret = vi.fn()
  const cellSelectionClear = vi.fn()
  const blur = vi.fn()

  const runCommand = (id: string, svc: typeof services): boolean => {
    const wrapped = nestedTableCommand(id, svc)
    if (wrapped === false) return false
    const target = wrapped ?? svc
    const ih2 = target.getInputHandler()
    const wasm = target.wasm
    const curPos = ih2.getCursorPosition()
    switch (id) {
      case 'table:insert-row-above': {
        const info = wasm.getCellInfo(
          curPos.sectionIndex,
          curPos.parentParaIndex!,
          curPos.controlIndex!,
          curPos.cellIndex!,
        )
        ih2.executeOperation({
          kind: 'snapshot',
          operationType: 'insertTableRow',
          operation: (w: typeof wasm) => {
            w.insertTableRow(
              curPos.sectionIndex,
              curPos.parentParaIndex!,
              curPos.controlIndex!,
              info.row,
              false,
            )
            return curPos
          },
        })
        return true
      }
      case 'table:insert-row-below':
        return insertRowBelow(target)
      case 'table:insert-col-left': {
        const info = wasm.getCellInfo(
          curPos.sectionIndex,
          curPos.parentParaIndex!,
          curPos.controlIndex!,
          curPos.cellIndex!,
        )
        ih2.executeOperation({
          kind: 'snapshot',
          operationType: 'insertTableColumn',
          operation: (w: typeof wasm) => {
            w.insertTableColumn(
              curPos.sectionIndex,
              curPos.parentParaIndex!,
              curPos.controlIndex!,
              info.col,
              false,
            )
            return curPos
          },
        })
        return true
      }
      case 'table:insert-col-right': {
        const info = wasm.getCellInfo(
          curPos.sectionIndex,
          curPos.parentParaIndex!,
          curPos.controlIndex!,
          curPos.cellIndex!,
        )
        ih2.executeOperation({
          kind: 'snapshot',
          operationType: 'insertTableColumn',
          operation: (w: typeof wasm) => {
            w.insertTableColumn(
              curPos.sectionIndex,
              curPos.parentParaIndex!,
              curPos.controlIndex!,
              info.col,
              true,
            )
            return curPos
          },
        })
        return true
      }
      case 'table:delete-row': {
        const info = wasm.getCellInfo(
          curPos.sectionIndex,
          curPos.parentParaIndex!,
          curPos.controlIndex!,
          curPos.cellIndex!,
        )
        ih2.executeOperation({
          kind: 'snapshot',
          operationType: 'deleteTableRow',
          operation: (w: typeof wasm) => {
            w.deleteTableRow(
              curPos.sectionIndex,
              curPos.parentParaIndex!,
              curPos.controlIndex!,
              info.row,
            )
            return curPos
          },
        })
        return true
      }
      case 'table:delete-col': {
        const info = wasm.getCellInfo(
          curPos.sectionIndex,
          curPos.parentParaIndex!,
          curPos.controlIndex!,
          curPos.cellIndex!,
        )
        ih2.executeOperation({
          kind: 'snapshot',
          operationType: 'deleteTableColumn',
          operation: (w: typeof wasm) => {
            w.deleteTableColumn(
              curPos.sectionIndex,
              curPos.parentParaIndex!,
              curPos.controlIndex!,
              info.col,
            )
            return curPos
          },
        })
        return true
      }
      case 'table:cell-merge': {
        const range = ih2.cursor.getSelectedCellRange()
        const ctx = ih2.cursor.getCellTableContext()
        if (!range || !ctx) return false
        if (range.startRow === range.endRow && range.startCol === range.endCol) return false
        ih2.executeOperation({
          kind: 'snapshot',
          operationType: 'mergeTableCells',
          operation: (w: typeof wasm) => {
            w.mergeTableCells(
              ctx.sec,
              ctx.ppi,
              ctx.ci,
              range.startRow,
              range.startCol,
              range.endRow,
              range.endCol,
            )
            return ih2.getCursorPosition()
          },
        })
        ih2.exitCellSelectionMode()
        return true
      }
      case 'table:delete': {
        const at = ih2.getCursorPosition()
        if ((at.cellPath?.length ?? 0) > 1) {
          const outer = at.cellPath!.slice(0, -1)
          const cell = outer[outer.length - 1]
          ih2.executeOperation({
            kind: 'snapshot',
            operationType: 'deleteTable',
            operation: (w: typeof wasm) => {
              w.deleteTableAt({
                sec: at.sectionIndex,
                ppi: at.parentParaIndex!,
                ci: at.controlIndex!,
                cellPath: at.cellPath,
              })
              return {
                sectionIndex: at.sectionIndex,
                paragraphIndex: cell.cellParaIndex,
                charOffset: 0,
                parentParaIndex: at.parentParaIndex,
                controlIndex: outer[0].controlIndex,
                cellIndex: cell.cellIndex,
                cellParaIndex: cell.cellParaIndex,
                cellPath: outer,
                isTextBox: at.isTextBox && outer.length === 1 ? true : undefined,
              }
            },
          })
          return true
        }
        ih2.executeOperation({
          kind: 'snapshot',
          operationType: 'deleteTable',
          operation: (w: typeof wasm) => {
            w.deleteTableControl(at.sectionIndex, at.parentParaIndex!, at.controlIndex!)
            return {
              sectionIndex: at.sectionIndex,
              paragraphIndex: at.parentParaIndex!,
              charOffset: 0,
            }
          },
        })
        return true
      }
      default:
        return false
    }
  }

  const ih = {
    cursor,
    wasm: bridge,
    textarea: { blur },
    container: {
      querySelector: () => ({
        clientWidth: 600,
        getBoundingClientRect: () => ({ left: 0, top: 0 }),
      }),
    },
    virtualScroll: {
      getPageOffset: (page = 0) => page * 1000,
      getPageLeftResolved: () => 0,
    },
    viewportManager: { getZoom: () => 1 },
    pagePointFromClientPoint: (x: number, y: number) => ({ pageIdx: 0, pageX: x, pageY: y }),
    cellSelectionRenderer: { clear: cellSelectionClear },
    isFormMode: () => formMode,
    getCursorPosition: () => pos,
    getSelectedTableRef: () => null,
    getSelectedCellRange: () => cursor.getSelectedCellRange(),
    getCellTableContext: () => cursor.getCellTableContext(),
    isInCellSelectionMode: () => cursor.isInCellSelectionMode(),
    exitCellSelectionMode: () => {
      cursor.exitCellSelectionMode()
      cellSelectionClear()
    },
    updateCellSelection,
    updateCaret,
    executeOperation: (desc: { operation: (w: typeof bridge) => CursorPos | null }) => {
      const beforeBytes = bridge.doc.exportHwpx()
      const beforePos = { ...pos }
      try {
        const nextPos = desc.operation(bridge)
        undoStack.push({ hwpx: beforeBytes, pos: beforePos })
        if (nextPos) pos = { ...nextPos }
      } catch (err) {
        bridge.swapDoc(new HwpDocument(beforeBytes))
        pos = beforePos
        throw err
      }
    },
    dispatcher: {
      dispatch: (id: string) => {
        dispatchedCommands.push(id)
        return runCommand(id, services)
      },
      isEnabled: () => true,
    },
  }

  const services = {
    wasm: bridge,
    getInputHandler: () => ih,
  }

  return {
    bridge,
    ih,
    services,
    dispatchedCommands,
    setPos(next: CursorPos) {
      pos = { ...next }
    },
    setFlags(flags: { formMode?: boolean; headerFooter?: boolean; footnote?: boolean }) {
      if (flags.formMode !== undefined) formMode = flags.formMode
      if (flags.headerFooter !== undefined) headerFooter = flags.headerFooter
      if (flags.footnote !== undefined) footnote = flags.footnote
    },
    undo() {
      const snap = undoStack.pop()
      if (!snap) return false
      bridge.swapDoc(new HwpDocument(snap.hwpx))
      pos = snap.pos
      cursor.exitCellSelectionMode()
      return true
    },
    undoCount: () => undoStack.length,
    blur,
    updateCellSelection,
    updateCaret,
  }
}

function makeDocWithTable(rows = 3, cols = 3): { bytes: Uint8Array; pos: CursorPos } {
  const doc = new HwpDocument(readFileSync(BLANK_HWP))
  const created = parseJsonResult<{ ok: boolean; paraIdx: number; controlIdx: number }>(
    doc.createTable(0, 0, 0, rows, cols),
  )
  expect(created.ok).toBe(true)
  const bytes = doc.exportHwpx()
  doc.free()
  return {
    bytes,
    pos: {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 0,
      parentParaIndex: created.paraIdx,
      controlIndex: created.controlIdx,
      cellIndex: 0,
      cellParaIndex: 0,
      cellPath: [{ controlIndex: created.controlIdx, cellIndex: 0, cellParaIndex: 0 }],
    },
  }
}

async function sectionXml(hwpx: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(hwpx)
  const xml = await zip.file('Contents/section0.xml')?.async('string')
  expect(xml).toBeTruthy()
  return xml!
}

describe('equalizeTableCells optional onMessage callback preserves PC default', () => {
  it('calls PC showToast when onMessage is omitted, and invokes onMessage without showToast when provided', () => {
    const showToast = vi.fn()
    hancomCommands('en', { showToast })

    const makeServices = () => {
      const excluded = new Set(['0,1'])
      const ih = {
        cursor: {
          isInCellSelectionMode: () => true,
          getCellTableContext: () => ({ sec: 0, ppi: 0, ci: 0 }),
          getSelectedCellRange: () => ({ startRow: 0, startCol: 0, endRow: 1, endCol: 1 }),
          getExcludedCells: () => excluded,
        },
        getCursorPosition: () => ({
          sectionIndex: 0,
          parentParaIndex: 0,
          controlIndex: 0,
          cellIndex: 0,
        }),
        wasm: {
          getTableDimensions: () => ({ rowCount: 2, colCount: 2, cellCount: 4 }),
          getCellInfo: (_s: number, _p: number, _c: number, i: number) => ({
            row: Math.floor(i / 2),
            col: i % 2,
            rowSpan: 1,
            colSpan: 1,
          }),
          getCellProperties: () => ({ width: 5000, height: 1200 }),
          getTableCellBboxes: () => [],
        },
      }
      return { wasm: ih.wasm, getInputHandler: () => ih }
    }

    // PC default (3 args): notifies via showToast
    expect(equalizeTableCells(makeServices(), 'width', false)).toBe(false)
    expect(showToast).toHaveBeenCalledTimes(1)
    expect(showToast.mock.calls[0][0]).toEqual({
      message: expect.stringContaining('leaves cells out'),
    })

    // Mobile callback (4th arg): receives code + message and does not fire PC toast
    showToast.mockClear()
    const onMessage = vi.fn()
    expect(equalizeTableCells(makeServices(), 'width', false, onMessage)).toBe(false)
    expect(showToast).not.toHaveBeenCalled()
    expect(onMessage).toHaveBeenCalledWith(
      'non_rectangular',
      expect.stringContaining('leaves cells out'),
    )
  })
})

describe('mobile-table-structure state reading and guards', () => {
  it('returns null outside table, inside a text box itself, in header/footer/footnote, or in form mode', () => {
    const { bytes, pos } = makeDocWithTable(2, 2)
    const doc = new HwpDocument(bytes)
    const h = createStudioHarness(doc, pos)

    expect(readMobileTableState(h.services)).toMatchObject({
      inTable: true,
      row: 0,
      col: 0,
      rowCount: 2,
      colCount: 2,
      isMergedCell: false,
      inCellSelectionMode: false,
      hasMultiCellSelection: false,
      isNested: false,
    })

    // Form mode hides table structure tools
    h.setFlags({ formMode: true })
    expect(readMobileTableState(h.services)).toBeNull()
    h.setFlags({ formMode: false })

    // Header/footer and footnote return null
    h.setFlags({ headerFooter: true })
    expect(readMobileTableState(h.services)).toBeNull()
    h.setFlags({ headerFooter: false, footnote: true })
    expect(readMobileTableState(h.services)).toBeNull()
    h.setFlags({ footnote: false })

    // Body position (outside table) returns null
    h.setPos({ sectionIndex: 0, paragraphIndex: 0, charOffset: 0 })
    expect(readMobileTableState(h.services)).toBeNull()

    // Text box itself (depth 1 with isTextBox) is NOT a table
    h.setPos({
      ...pos,
      isTextBox: true,
      cellPath: [{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }],
    })
    expect(readMobileTableState(h.services)).toBeNull()

    doc.free()
  })

  it('supports touch cell selection enter, scope shortcuts, tap/drag extension, and exit', () => {
    const { bytes, pos } = makeDocWithTable(3, 3)
    const doc = new HwpDocument(bytes)
    const h = createStudioHarness(doc, pos)
    const run = createMobileTableStructure()

    const entered = run(h.services, { action: 'enterCellSelect' })
    expect(entered.ok).toBe(true)
    expect(entered.state?.inCellSelectionMode).toBe(true)
    expect(entered.state?.selectionRange).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 0,
      endCol: 0,
    })
    expect(entered.state?.hasMultiCellSelection).toBe(false)
    expect(h.blur).toHaveBeenCalled()

    const rowSel = run(h.services, { action: 'selectScope', scope: 'row' })
    expect(rowSel.ok).toBe(true)
    expect(rowSel.state?.selectionRange).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 0,
      endCol: 2,
    })
    expect(rowSel.state?.hasMultiCellSelection).toBe(true)

    const colSel = run(h.services, { action: 'selectScope', scope: 'col' })
    expect(colSel.state?.selectionRange).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 2,
      endCol: 0,
    })

    const tableSel = run(h.services, { action: 'selectScope', scope: 'table' })
    expect(tableSel.state?.selectionRange).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 2,
      endCol: 2,
    })

    const cellSel = run(h.services, { action: 'selectScope', scope: 'cell' })
    expect(cellSel.state?.selectionRange).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 0,
      endCol: 0,
    })

    // Tap/drag onto cell (1,2) using real layout bbox coordinates
    const bboxes = h.bridge.getTableCellBboxes(0, pos.parentParaIndex!, pos.controlIndex!)
    const targetBox = bboxes.find((b) => b.row === 1 && b.col === 2)
    expect(targetBox).toBeDefined()
    const tapped = run(h.services, {
      action: 'extendCellAt',
      edge: 'tap',
      x: targetBox!.x + targetBox!.w / 2,
      y: targetBox!.y + targetBox!.h / 2,
    })
    expect(tapped.ok).toBe(true)
    expect(tapped.state?.selectionRange).toEqual({
      startRow: 0,
      startCol: 0,
      endRow: 1,
      endCol: 2,
    })
    expect(tapped.state?.selectionBounds).not.toBeNull()

    const exited = run(h.services, { action: 'exitCellSelect' })
    expect(exited.ok).toBe(true)
    expect(exited.state?.inCellSelectionMode).toBe(false)
    expect(exited.state?.selectionBounds).toBeNull()

    expect(MOBILE_TABLE_STATE_EVENT).toBe('ieum:mobile-table-state')
    doc.free()
  })
})

describe('mobile table structure: command routing and @rhwp/core engine API parity', () => {
  it.skipIf(!existsSync(STUDIO_TABLE_COMMANDS))(
    'dispatches only command IDs that exist in the pinned rhwp-studio table command registry',
    () => {
      const tableCommandsSource = readFileSync(STUDIO_TABLE_COMMANDS, 'utf8')
      const expectedIds = [
        'table:insert-row-above',
        'table:insert-row-below',
        'table:insert-col-left',
        'table:insert-col-right',
        'table:delete-row',
        'table:delete-col',
        'table:cell-merge',
        'table:delete',
      ]
      for (const id of expectedIds) {
        expect(tableCommandsSource).toContain(`id: '${id}'`)
      }
    },
  )

  it('routes to PC command IDs and matches direct @rhwp/core engine API output on row/col insert & delete, merge, split, equalize, undo, and deleteTable', async () => {
    const { bytes, pos } = makeDocWithTable(3, 3)
    const ppi = pos.parentParaIndex!
    const ci = pos.controlIndex!

    const refDoc = new HwpDocument(bytes)
    const refBridge = createRealBridge(refDoc)
    const refServicesForPluginHelpers = {
      wasm: refBridge,
      getInputHandler: () => ({
        wasm: refBridge,
        cursor: {
          getPosition: () => pos,
          isInCellSelectionMode: () => false,
          getSelectedCellRange: () => null,
          getCellTableContext: () => null,
          getExcludedCells: () => new Set<string>(),
        },
        getCursorPosition: () => pos,
        getSelectedTableRef: () => null,
        getSelectedCellRange: () => null,
        getCellTableContext: () => null,
        isInCellSelectionMode: () => false,
        executeOperation: (desc: { operation: (w: typeof refBridge) => CursorPos | null }) => {
          desc.operation(refBridge)
        },
      }),
    }
    const mobDoc = new HwpDocument(bytes)
    const mob = createStudioHarness(mobDoc, pos)
    const run = createMobileTableStructure()

    // 1. Insert row above: routes to table:insert-row-above and matches direct engine API
    refDoc.insertTableRow(0, ppi, ci, 0, false)
    expect(run(mob.services, { action: 'insertRowAbove' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:insert-row-above')
    expect(await sectionXml(mob.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refDoc.exportHwpx()),
    )

    // 2. Merge cells (0,0)-(0,1): routes to table:cell-merge and matches direct engine API
    refDoc.mergeTableCells(0, ppi, ci, 0, 0, 0, 1)
    run(mob.services, { action: 'enterCellSelect' })
    mob.ih.cursor.setCellSelectionAnchor(0, 0)
    mob.ih.cursor.setCellSelectionFocus(0, 1)
    expect(run(mob.services, { action: 'mergeCells' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:cell-merge')
    expect(await sectionXml(mob.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refDoc.exportHwpx()),
    )

    // 3. Insert row below under the merged cell: routes to table:insert-row-below (real PC insertRowBelow in hancom-keys.mjs)
    expect(insertRowBelow(refServicesForPluginHelpers)).toBe(true)
    expect(run(mob.services, { action: 'insertRowBelow' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:insert-row-below')
    expect(await sectionXml(mob.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refDoc.exportHwpx()),
    )

    // 4. Insert column left and right: routes to table:insert-col-left/right and matches direct engine API
    refDoc.insertTableColumn(0, ppi, ci, 0, false)
    expect(run(mob.services, { action: 'insertColLeft' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:insert-col-left')
    refDoc.insertTableColumn(0, ppi, ci, 0, true)
    expect(run(mob.services, { action: 'insertColRight' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:insert-col-right')
    expect(await sectionXml(mob.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refDoc.exportHwpx()),
    )

    // 5. Split current cell into 2 rows x 2 cols (equalHeight=true, mergeFirst=false)
    const refCell0 = parseJsonResult<{ row: number; col: number }>(
      refDoc.getCellInfo(0, ppi, ci, 0),
    )
    refDoc.splitTableCellInto(0, ppi, ci, refCell0.row, refCell0.col, 2, 2, true, false)
    expect(
      run(mob.services, {
        action: 'splitCells',
        rows: 2,
        cols: 2,
        equalHeight: true,
        mergeFirst: false,
      }).ok,
    ).toBe(true)
    expect(await sectionXml(mob.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refDoc.exportHwpx()),
    )

    // 6. Equalize column widths and row heights (real PC equalizeTableCells on the reference doc)
    equalizeTableCells(refServicesForPluginHelpers, 'width', false)
    expect(run(mob.services, { action: 'equalWidth' }).ok).toBe(true)
    expect(await sectionXml(mob.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refDoc.exportHwpx()),
    )

    const growRow0 = (doc: HwpDocument) => {
      const dims = parseJsonResult<{ cellCount: number }>(doc.getTableDimensions(0, ppi, ci))
      const updates: Array<{ cellIdx: number; heightDelta: number }> = []
      for (let i = 0; i < dims.cellCount; i += 1) {
        const info = parseJsonResult<{ row: number }>(doc.getCellInfo(0, ppi, ci, i))
        if (info.row === 0) updates.push({ cellIdx: i, heightDelta: 2400 })
      }
      doc.resizeTableCells(0, ppi, ci, JSON.stringify(updates))
    }
    growRow0(refDoc)
    growRow0(mob.bridge.doc)
    expect(equalizeTableCells(refServicesForPluginHelpers, 'height', false)).toBe(true)
    expect(run(mob.services, { action: 'equalHeight' }).ok).toBe(true)
    expect(await sectionXml(mob.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refDoc.exportHwpx()),
    )

    // 7. Delete single row and column: routes to table:delete-row/col and matches direct engine API
    const refCurBeforeDel = parseJsonResult<{ row: number; col: number }>(
      refDoc.getCellInfo(0, ppi, ci, 0),
    )
    refDoc.deleteTableRow(0, ppi, ci, refCurBeforeDel.row)
    expect(run(mob.services, { action: 'deleteRow' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:delete-row')
    const refCurBeforeColDel = parseJsonResult<{ row: number; col: number }>(
      refDoc.getCellInfo(0, ppi, ci, 0),
    )
    refDoc.deleteTableColumn(0, ppi, ci, refCurBeforeColDel.col)
    expect(run(mob.services, { action: 'deleteCol' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:delete-col')
    expect(await sectionXml(mob.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refDoc.exportHwpx()),
    )

    // 8. Export HWP and verify exact byte parity and re-openable dimensions/page count
    const mobHwp = mob.bridge.doc.exportHwp()
    const refHwp = refDoc.exportHwp()
    expect(Buffer.compare(Buffer.from(mobHwp), Buffer.from(refHwp))).toBe(0)
    const reopenedMob = new HwpDocument(mobHwp)
    const reopenedRef = new HwpDocument(refHwp)
    expect(reopenedMob.pageCount).toBe(reopenedRef.pageCount)
    expect(parseJsonResult(reopenedMob.getTableDimensions(0, ppi, ci))).toEqual(
      parseJsonResult(reopenedRef.getTableDimensions(0, ppi, ci)),
    )
    reopenedMob.free()
    reopenedRef.free()

    // 9. Undo round-trip restores exact previous dimensions
    const beforeDeleteRowCount = mob.bridge.getTableDimensions(0, ppi, ci).rowCount
    expect(run(mob.services, { action: 'insertRowBelow' }).ok).toBe(true)
    expect(mob.bridge.getTableDimensions(0, ppi, ci).rowCount).toBe(beforeDeleteRowCount + 1)
    expect(mob.undo()).toBe(true)
    expect(mob.bridge.getTableDimensions(0, ppi, ci).rowCount).toBe(beforeDeleteRowCount)

    // 10. Delete whole table: routes to table:delete and matches direct engine API
    refDoc.deleteTableControl(0, ppi, ci)
    expect(run(mob.services, { action: 'deleteTable' }).ok).toBe(true)
    expect(mob.dispatchedCommands.at(-1)).toBe('table:delete')
    expect(await sectionXml(mob.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refDoc.exportHwpx()),
    )
    expect(readMobileTableState(mob.services)).toBeNull()

    refDoc.free()
    mob.bridge.doc.free()
  })

  it('leaves the caret in its cell when a row or a column is put in', () => {
    const { bytes, pos } = makeDocWithTable(4, 3)
    const ci = pos.controlIndex!
    // 3행 2열 is the eighth cell of the 4 × 3 table; a fourth column makes that number 2행 4열
    const start: CursorPos = {
      ...pos,
      cellIndex: 7,
      cellPath: [{ controlIndex: ci, cellIndex: 7, cellParaIndex: 0 }],
    }
    const run = createMobileTableStructure()
    const cases = [
      ['insertRowAbove', 3, 1],
      ['insertRowBelow', 2, 1],
      ['insertColLeft', 2, 2],
      ['insertColRight', 2, 1],
    ] as const
    for (const [action, row, col] of cases) {
      const mob = createStudioHarness(new HwpDocument(bytes), start)
      Object.assign(mob.ih.cursor, { moveTo: mob.setPos })
      expect(readMobileTableState(mob.services)).toMatchObject({ row: 2, col: 1 })
      const res = run(mob.services, { action })
      expect(res, action).toMatchObject({ ok: true, state: { row, col } })
      const at = mob.ih.getCursorPosition()
      expect(at.cellPath?.at(-1)?.cellIndex, action).toBe(at.cellIndex)
      mob.bridge.doc.free()
    }
  })

  it('matches direct @rhwp/core path APIs on nested table (table inside a table) and table inside a text box', async () => {
    const run = createMobileTableStructure()

    // Case A: table inside a table (nested-depth2.hwp, para 1, path [0,0] -> [0,0])
    const nestedBytes = readFileSync(join(FIXTURES, 'nested-depth2.hwp'))
    const nestedPos: CursorPos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 0,
      parentParaIndex: 1,
      controlIndex: 0,
      cellIndex: 0,
      cellParaIndex: 0,
      cellPath: [
        { controlIndex: 0, cellIndex: 0, cellParaIndex: 0 },
        { controlIndex: 0, cellIndex: 0, cellParaIndex: 0 },
      ],
    }
    const refNested = new HwpDocument(nestedBytes)
    const mobNested = createStudioHarness(new HwpDocument(nestedBytes), nestedPos)

    expect(readMobileTableState(mobNested.services)?.isNested).toBe(true)
    const innerTablePath = JSON.stringify(nestedPos.cellPath)
    refNested.insertTableRowByPath(0, 1, innerTablePath, 0, true)
    expect(run(mobNested.services, { action: 'insertRowBelow' }).ok).toBe(true)
    expect(mobNested.dispatchedCommands.at(-1)).toBe('table:insert-row-below')
    expect(await sectionXml(mobNested.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refNested.exportHwpx()),
    )

    // Deleting inner table leaves outer table intact and returns ok:true as depth drops from 2 to 1
    const outerCellPath = JSON.stringify([{ controlIndex: 0, cellIndex: 0, cellParaIndex: 0 }])
    refNested.deleteCellTableControlByPath(0, 1, outerCellPath, 0)
    const delNested = run(mobNested.services, { action: 'deleteTable' })
    expect(delNested.ok).toBe(true)
    expect(delNested.state?.isNested).toBe(false)
    expect(mobNested.dispatchedCommands.at(-1)).toBe('table:delete')
    expect(await sectionXml(mobNested.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refNested.exportHwpx()),
    )
    refNested.free()
    mobNested.bridge.doc.free()

    // Case B: table inside a text box (textbox-table.hwp, para 0, path [2,0] -> [0,0])
    const tbBytes = readFileSync(join(FIXTURES, 'textbox-table.hwp'))
    const tbPos: CursorPos = {
      sectionIndex: 0,
      paragraphIndex: 0,
      charOffset: 0,
      parentParaIndex: 0,
      controlIndex: 2,
      cellIndex: 0,
      cellParaIndex: 0,
      cellPath: [
        { controlIndex: 2, cellIndex: 0, cellParaIndex: 0 },
        { controlIndex: 0, cellIndex: 0, cellParaIndex: 0 },
      ],
      isTextBox: true,
    }
    const refTb = new HwpDocument(tbBytes)
    const mobTb = createStudioHarness(new HwpDocument(tbBytes), tbPos)

    const tbState = readMobileTableState(mobTb.services)
    expect(tbState?.inTable).toBe(true)
    expect(tbState?.isNested).toBe(true)

    const tbTablePath = JSON.stringify(tbPos.cellPath)
    refTb.insertTableColumnByPath(0, 0, tbTablePath, 0, true)
    expect(run(mobTb.services, { action: 'insertColRight' }).ok).toBe(true)
    expect(mobTb.dispatchedCommands.at(-1)).toBe('table:insert-col-right')
    expect(await sectionXml(mobTb.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refTb.exportHwpx()),
    )

    refTb.free()
    mobTb.bridge.doc.free()
  })

  it('splits every column of a block of several rows into rows (issue #1036)', () => {
    const { bytes, pos } = makeDocWithTable(3, 3)
    const h = createStudioHarness(new HwpDocument(bytes), pos)
    const run = createMobileTableStructure()
    run(h.services, { action: 'enterCellSelect' })
    run(h.services, { action: 'selectScope', scope: 'table' })
    expect(run(h.services, { action: 'splitCells', rows: 2, cols: 1 }).ok).toBe(true)
    expect(
      h.bridge.getTableDimensions(pos.sectionIndex, pos.parentParaIndex!, pos.controlIndex!),
    ).toMatchObject({ rowCount: 6, colCount: 3, cellCount: 18 })
    h.bridge.doc.free()
  })

  it('refuses last row/col delete, single-cell merge, 1x1 split, and multi-row deletion leaving 0 rows', () => {
    const { bytes, pos } = makeDocWithTable(2, 2)
    const h = createStudioHarness(new HwpDocument(bytes), pos)
    const run = createMobileTableStructure()

    // Merge without multi-cell selection -> refused
    expect(run(h.services, { action: 'mergeCells' })).toMatchObject({
      ok: false,
      reason: 'need_multi_cells',
    })

    // 1x1 split -> refused
    expect(run(h.services, { action: 'splitCells', rows: 1, cols: 1 })).toMatchObject({
      ok: false,
      reason: 'invalid_split',
    })

    // Select all rows and try deleteRow -> refused (would delete all rows)
    run(h.services, { action: 'enterCellSelect' })
    run(h.services, { action: 'selectScope', scope: 'table' })
    expect(run(h.services, { action: 'deleteRow' })).toMatchObject({
      ok: false,
      reason: 'last_row',
    })
    expect(run(h.services, { action: 'deleteCol' })).toMatchObject({
      ok: false,
      reason: 'last_col',
    })
    run(h.services, { action: 'exitCellSelect' })

    // Delete 1 row (2 -> 1), then deleting last row is refused
    expect(run(h.services, { action: 'deleteRow' }).ok).toBe(true)
    expect(run(h.services, { action: 'deleteRow' })).toMatchObject({
      ok: false,
      reason: 'last_row',
    })

    // Delete 1 col (2 -> 1), then deleting last col is refused
    expect(run(h.services, { action: 'deleteCol' }).ok).toBe(true)
    expect(run(h.services, { action: 'deleteCol' })).toMatchObject({
      ok: false,
      reason: 'last_col',
    })

    h.bridge.doc.free()
  })

  it('returns refusal code without mutating document when equalize hits a merged cell boundary', async () => {
    const { bytes, pos } = makeDocWithTable(3, 3)
    const h = createStudioHarness(new HwpDocument(bytes), pos)
    const run = createMobileTableStructure()

    // Merge (0,0)-(0,1), then select a partial block (0,1)-(1,2) that cuts through the merged cell
    run(h.services, { action: 'enterCellSelect' })
    h.ih.cursor.setCellSelectionAnchor(0, 0)
    h.ih.cursor.setCellSelectionFocus(0, 1)
    expect(run(h.services, { action: 'mergeCells' }).ok).toBe(true)

    const beforeXml = await sectionXml(h.bridge.doc.exportHwpx())
    run(h.services, { action: 'enterCellSelect' })
    h.ih.cursor.setCellSelectionAnchor(0, 1)
    h.ih.cursor.setCellSelectionFocus(1, 2)
    const res = run(h.services, { action: 'equalWidth' })
    expect(res.ok).toBe(false)
    expect(res.reason).toBe('merged_boundary')
    expect(await sectionXml(h.bridge.doc.exportHwpx())).toBe(beforeXml)

    h.bridge.doc.free()
  })

  it('mobile extension (not in PC studio): deletes multiple selected rows in a single undo step matching sequential engine row deletions', async () => {
    const { bytes, pos } = makeDocWithTable(4, 2)
    const refDoc = new HwpDocument(bytes)
    const mob = createStudioHarness(new HwpDocument(bytes), pos)
    const run = createMobileTableStructure()

    // Reference: direct engine API deletes rows 2 then 1
    refDoc.deleteTableRow(0, pos.parentParaIndex!, pos.controlIndex!, 2)
    refDoc.deleteTableRow(0, pos.parentParaIndex!, pos.controlIndex!, 1)

    run(mob.services, { action: 'enterCellSelect' })
    mob.ih.cursor.setCellSelectionAnchor(1, 0)
    mob.ih.cursor.setCellSelectionFocus(2, 0)
    const beforeUndos = mob.undoCount()
    const res = run(mob.services, { action: 'deleteRow' })
    expect(res.ok).toBe(true)
    expect(res.state?.rowCount).toBe(2)
    expect(res.state?.inCellSelectionMode).toBe(false)
    expect(mob.undoCount()).toBe(beforeUndos + 1)
    expect(await sectionXml(mob.bridge.doc.exportHwpx())).toBe(
      await sectionXml(refDoc.exportHwpx()),
    )

    // Single undo brings back all 4 rows
    expect(mob.undo()).toBe(true)
    expect(mob.bridge.getTableDimensions(0, pos.parentParaIndex!, pos.controlIndex!).rowCount).toBe(
      4,
    )

    refDoc.free()
    mob.bridge.doc.free()
  })

  it('reports ok:false when dispatcher swallows a safeTableOp failure without mutating the table', () => {
    const { bytes, pos } = makeDocWithTable(3, 3)
    const h = createStudioHarness(new HwpDocument(bytes), pos)
    const run = createMobileTableStructure()

    // Simulate rhwp-studio safeTableOp swallowing an exception: dispatch returns true (not false)
    // while leaving the document completely unchanged.
    h.ih.dispatcher.dispatch = () => true

    expect(run(h.services, { action: 'insertRowAbove' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })
    expect(run(h.services, { action: 'insertRowBelow' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })
    expect(run(h.services, { action: 'insertColLeft' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })
    expect(run(h.services, { action: 'insertColRight' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })
    expect(run(h.services, { action: 'deleteRow' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })
    expect(run(h.services, { action: 'deleteCol' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })
    expect(run(h.services, { action: 'deleteTable' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })

    // Merge also returns ok:false even if the command exited cell selection without changing cellCount
    run(h.services, { action: 'enterCellSelect' })
    h.ih.cursor.setCellSelectionAnchor(0, 0)
    h.ih.cursor.setCellSelectionFocus(0, 1)
    h.ih.dispatcher.dispatch = () => {
      h.ih.exitCellSelectionMode()
      return true
    }
    expect(run(h.services, { action: 'mergeCells' })).toMatchObject({
      ok: false,
      reason: 'failed',
    })

    h.bridge.doc.free()
  })
})
