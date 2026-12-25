// The desktop save path without a window: a real Univer in jsdom, the real
// preload bridge and main-process handlers behind a stubbed electron, and the
// real xlsx sidecar. A test edits cells as the grid does, saves, and reads the
// saved file's XML.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ICommandService, LocaleType, mergeLocales } from '@univerjs/core'
import { UniverSheetsCorePreset } from '@univerjs/preset-sheets-core'
import UniverPresetSheetsCoreEnUS from '@univerjs/preset-sheets-core/locales/en-US'
import JSZip from 'jszip'
import { vi } from 'vitest'

import type { DesktopApi, WorkbookFile } from '../src/shared/desktop-api'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'
import type { SaveOutcome } from '../src/renderer/save-actions'

type Handler = (event: { sender: unknown }, ...args: unknown[]) => unknown

/** What the stubbed electron module of the test file shares with the harness. */
export interface ElectronStub {
  readonly handlers: Map<string, Handler>
  readonly exposed: Map<string, unknown>
  readonly bridge: { contents: unknown }
  readonly module: Record<string, unknown>
}

export type FixtureCell = number | string | { f: string; v?: number | string | boolean; s?: number }
export type FixtureSheet = readonly [name: string, cells: Record<string, FixtureCell>]

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function cellXml(address: string, cell: FixtureCell): string {
  if (typeof cell === 'number') return `<c r="${address}"><v>${cell}</v></c>`
  if (typeof cell === 'string') {
    return `<c r="${address}" t="inlineStr"><is><t>${escape(cell)}</t></is></c>`
  }
  const type = typeof cell.v === 'boolean' ? ' t="b"' : typeof cell.v === 'string' ? ' t="str"' : ''
  const value =
    cell.v === undefined ? '' : `<v>${typeof cell.v === 'boolean' ? Number(cell.v) : cell.v}</v>`
  return `<c r="${address}"${type}><f>${escape(cell.f)}</f>${value}</c>`
}

/** A workbook as Excel lays one out: single-line XML with a complete styles part. */
export async function buildWorkbook(sheets: readonly FixtureSheet[]): Promise<Buffer> {
  const zip = new JSZip()
  const parts = sheets.map((_sheet, index) => `worksheets/sheet${index + 1}.xml`)
  zip.file(
    '[Content_Types].xml',
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      parts
        .map(
          (part) =>
            `<Override PartName="/xl/${part}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join('') +
      '</Types>',
  )
  zip.file(
    '_rels/.rels',
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets>` +
      sheets
        .map(
          ([name], index) =>
            `<sheet name="${name}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`,
        )
        .join('') +
      '</sheets></workbook>',
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      parts
        .map(
          (part, index) =>
            `<Relationship Id="rId${index + 1}" Type="${RELS}/worksheet" Target="${part}"/>`,
        )
        .join('') +
      `<Relationship Id="rId${parts.length + 1}" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`,
  )
  zip.file(
    'xl/styles.xml',
    `${XML}<styleSheet xmlns="${MAIN}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  )
  sheets.forEach(([, cells], index) => {
    const rows = new Map<number, [number, string][]>()
    for (const [address, cell] of Object.entries(cells)) {
      const { row, column } = parseAddress(address)
      const list = rows.get(row) ?? []
      list.push([column, cellXml(address, cell)])
      rows.set(row, list)
    }
    zip.file(
      `xl/${parts[index]}`,
      `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData>` +
        [...rows]
          .sort(([left], [right]) => left - right)
          .map(
            ([row, list]) =>
              `<row r="${row + 1}">${list
                .sort(([left], [right]) => left - right)
                .map(([, xml]) => xml)
                .join('')}</row>`,
          )
          .join('') +
        '</sheetData></worksheet>',
    )
  })
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

function parseAddress(address: string): { row: number; column: number } {
  const match = /^([A-Z]+)(\d+)$/.exec(address)!
  let column = 0
  for (const letter of match[1]!) column = column * 26 + letter.charCodeAt(0) - 64
  return { row: Number(match[2]) - 1, column: column - 1 }
}

/** `<v>` of a cell in the saved file with its type, e.g. `45`, `b:1`, `e:#DIV/0!`; null without one. */
export async function savedCell(
  bytes: Buffer,
  sheetNumber: number,
  address: string,
): Promise<string | null> {
  const zip = await JSZip.loadAsync(bytes)
  const xml = (await zip.file(`xl/worksheets/sheet${sheetNumber}.xml`)?.async('text')) ?? ''
  const cell = new RegExp(`<c\\b([^>]*\\br="${address}"[^>]*)>([\\s\\S]*?)</c>`).exec(xml)
  const value = /<v>([\s\S]*?)<\/v>/.exec(cell?.[2] ?? '')?.[1]
  if (value === undefined) return null
  const type = /\bt="([^"]*)"/.exec(cell?.[1] ?? '')?.[1]
  return type && type !== 'n' ? `${type}:${value}` : value
}

/** `<f>` of a cell in the saved file; null without one. */
export async function savedFormula(
  bytes: Buffer,
  sheetNumber: number,
  address: string,
): Promise<string | null> {
  const zip = await JSZip.loadAsync(bytes)
  const xml = (await zip.file(`xl/worksheets/sheet${sheetNumber}.xml`)?.async('text')) ?? ''
  const cell = new RegExp(`<c\\b[^>]*\\br="${address}"[^>]*>([\\s\\S]*?)</c>`).exec(xml)
  return /<f>([\s\S]*?)<\/f>/.exec(cell?.[1] ?? '')?.[1]?.replace(/&amp;/g, '&') ?? null
}

/** Whether the file asks Excel to calculate everything when it opens. */
export async function calculatesOnOpen(bytes: Buffer): Promise<boolean> {
  const zip = await JSZip.loadAsync(bytes)
  const xml = (await zip.file('xl/workbook.xml')?.async('text')) ?? ''
  return /<calcPr\b[^>]*\bfullCalcOnLoad="1"/.test(xml)
}

function stubBrowser(): void {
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
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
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
  } as never)
}

/** Which engine calculates the open workbook: the grid's, or the sidecar's (cached values on screen). */
export type CalculatedBy = 'grid' | 'closure' | 'sidecar'

export type PastedCell =
  { v: number | string } | { f: string; si: string } | { si: string; f?: undefined }

export interface SaveSession {
  readonly api: DesktopApi
  readonly runtime: UniverRuntime
  readonly state: LazyWorkbookState
  readonly messages: string[]
  /** The formula values the last save request carried. */
  readonly sent: unknown[][]
  /** Commits a cell the way the grid does (SetRangeValues), with the journal and recalculation hooks of App.tsx. */
  type(sheetName: string, address: string, value: number | string | null): void
  /** Writes cells as a paste does: one mutation, followers of a shared formula by its id only. */
  paste(sheetName: string, cells: Record<string, PastedCell>): void
  /** On-screen model value. */
  shown(sheetName: string, address: string): unknown
  save(quiet?: boolean): Promise<SaveOutcome>
  bytes(): Buffer
  settled(): Promise<void>
  dispose(): Promise<void>
}

export async function openForSave(
  electron: ElectronStub,
  bytes: Buffer,
  calculatedBy: CalculatedBy,
): Promise<SaveSession> {
  stubBrowser()
  const dir = mkdtempSync(join(tmpdir(), 'genoffice-save-recalc-'))
  const path = join(dir, 'book.xlsx')
  writeFileSync(path, bytes)

  const main = await import('../src/main/sheets-main')
  if (!electron.bridge.contents) main.createSheetsView({ includeAiHandlers: false })
  await import('../src/preload/index')
  const exposed = electron.exposed.get('desktopApi') as DesktopApi
  const sent: unknown[][] = []
  const api: DesktopApi = {
    ...exposed,
    saveWorkbookEdits: (request) => {
      sent.push([...request.formulaValues])
      return exposed.saveWorkbookEdits(request)
    },
  }
  ;(window as unknown as { desktopApi: DesktopApi }).desktopApi = api
  main.queueWorkbookForView(electron.bridge.contents as never, path)
  const file = (await api.selectWorkbook()) as WorkbookFile

  const { createUniver } = await import('../src/renderer/create-univer')
  const sync = await import('../src/renderer/univer-sync')
  const { createEditJournal, recordSetRangeValues } = await import('../src/renderer/edit-journal')
  const { installFormulaStreamHold } = await import('../src/renderer/formula-stream-hold')
  const { startFullLoad } = await import('../src/renderer/full-load')
  const { journalSuppression } = await import('../src/renderer/univer-state')
  const { handleSave } = await import('../src/renderer/save-actions')
  const { sharedFormulaResolverFor } = await import('../src/renderer/shared-formula-journal')

  const container = document.body.appendChild(document.createElement('div'))
  container.id = 'univer-container'
  const runtime = createUniver({
    locale: LocaleType.EN_US,
    locales: { [LocaleType.EN_US]: mergeLocales(UniverPresetSheetsCoreEnUS) },
    presets: [UniverSheetsCorePreset({ container: 'univer-container' })],
  }) as unknown as UniverRuntime
  installFormulaStreamHold(runtime)
  sync.loadWorkbookSkeleton(runtime, file)

  const state = {
    file,
    generation: 1,
    loadedRanges: new Map(),
    streamAliases: new Map(),
    loadingKeys: new Map(),
    retryTimers: new Map(),
    appliedMerges: new Map(),
    appliedRowKeys: new Map(),
    measuredWrapRows: new Map(),
    rowColStyleKeys: new Map(),
    sheetProtections: new Map(),
    sheetPageBreaks: new Map(),
    sheetFilePageSetups: new Map(),
    sheetProtectedRanges: new Map(),
    uninstalledDefinedNames: new Set(),
    appliedCfSheets: new Set(),
    appliedFilterSheets: new Set(),
    appliedDvSheets: new Set(),
    decorationsPendingSheets: new Set(),
    hyperlinkTargets: new Map(),
    frozenStripKeys: new Map(),
    filterOrigins: new Map(),
    restoredFilterSpans: new Map(),
    showFormulaSheets: new Set(),
    formulaMode: calculatedBy === 'grid',
    editJournal: createEditJournal(),
    flags: { preloadComplete: false, preloadRunning: false },
    closure: { status: calculatedBy === 'sidecar' ? 'unavailable' : 'idle', pinned: new Map() },
    formulaText: new Map(),
    formulaTextTruncated: new Set(),
    sharedFormulaGroups: new Map(),
    cachedFormulaValues: new Map(),
    pivotDefinitions: new Map(),
    hiddenFileRows: new Map(),
    hiddenRowsCoveredThrough: new Map(),
    outline: new Map(),
    recalc: {
      timer: null,
      generation: 0,
      failures: 0,
      engineOverBudget: false,
      formulaCells: new Map(),
      overlay: new Map(),
      follow: new Map(),
      running: false,
      lastRunAt: 0,
    },
  } as unknown as LazyWorkbookState
  const ref: { current: LazyWorkbookState | null } = { current: state }
  const messages: string[] = []
  const setMessage = (message: string): void => void messages.push(message)

  const { univerAPI } = runtime
  const journal = univerAPI.addEvent(univerAPI.Event.CommandExecuted, (event) => {
    if (journalSuppression.active || event.id !== 'sheet.mutation.set-range-values') return
    if ((event.options as { fromFormula?: boolean } | undefined)?.fromFormula) return
    const params = event.params as { subUnitId: string; cellValue: unknown }
    recordSetRangeValues(
      state.editJournal,
      params.subUnitId,
      params.cellValue,
      sharedFormulaResolverFor(runtime, params.subUnitId),
    )
    sync.queueFormulaRecalc(runtime, ref, setMessage)
  })
  if (calculatedBy === 'grid') await startFullLoad(runtime, ref, setMessage)
  else if (calculatedBy === 'closure') {
    await sync.activateFormulaClosure(runtime, ref, setMessage)
  }

  const sheetNamed = (name: string) => univerAPI.getActiveWorkbook()!.getSheetByName(name)!
  const settled = async (): Promise<void> => {
    const { formulaEngineIdle } = await import('../src/renderer/formula-stream-hold')
    await vi.waitUntil(() => formulaEngineIdle(runtime), { timeout: 20_000, interval: 25 })
  }
  return {
    api,
    runtime,
    state,
    messages,
    sent,
    type(sheetName, address, value) {
      const { row, column } = parseAddress(address)
      const sheet = sheetNamed(sheetName)
      const formula = typeof value === 'string' && value.startsWith('=')
      runtime.univer
        .__getInjector()
        .get(ICommandService)
        .syncExecuteCommand('sheet.command.set-range-values', {
          unitId: univerAPI.getActiveWorkbook()!.getId(),
          subUnitId: sheet.getSheetId(),
          range: { startRow: row, endRow: row, startColumn: column, endColumn: column },
          value: formula ? { f: value, v: null, p: null } : { v: value, f: null, p: null },
        })
    },
    paste(sheetName, cells) {
      const cellValue: Record<number, Record<number, unknown>> = {}
      for (const [address, cell] of Object.entries(cells)) {
        const { row, column } = parseAddress(address)
        ;(cellValue[row] ??= {})[column] = 'si' in cell ? { ...cell, v: null } : cell
      }
      runtime.univer
        .__getInjector()
        .get(ICommandService)
        .syncExecuteCommand('sheet.mutation.set-range-values', {
          unitId: univerAPI.getActiveWorkbook()!.getId(),
          subUnitId: sheetNamed(sheetName).getSheetId(),
          cellValue,
        })
    },
    shown(sheetName, address) {
      const { row, column } = parseAddress(address)
      return sheetNamed(sheetName).getSheet().getCellRaw(row, column)?.v
    },
    save: (quiet = false) =>
      handleSave(
        {
          univerRef: { current: runtime },
          lazyWorkbookRef: ref,
          setMessage,
          openLazyWorkbook: async () => true,
          stashViewRestore: () => {},
        },
        'save',
        quiet,
      ),
    bytes: () => readFileSync(path),
    settled,
    async dispose() {
      if (state.recalc.timer) clearTimeout(state.recalc.timer)
      ref.current = null
      journal.dispose()
      const { disposeFormulaStreamHold } = await import('../src/renderer/formula-stream-hold')
      disposeFormulaStreamHold(runtime)
      runtime.univer.dispose()
      container.remove()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
