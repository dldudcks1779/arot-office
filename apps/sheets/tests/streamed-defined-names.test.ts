import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LocaleType, Univer, UniverInstanceType } from '@univerjs/core'
import { FUniver } from '@univerjs/core/facade'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import '@univerjs/sheets-formula/facade'
import JSZip from 'jszip'
import { expect, it, vi } from 'vitest'

import { saveWorkbookViaSidecar } from '@genoffice/xlsx-gateway/gateway/xlsx-package-io'
import { XlsxSidecarClient } from '../src/main/xlsx-sidecar-client'
import { opensInFormulaMode, workbookCellCounts } from '../src/renderer/load-budget'
import {
  activateFormulaClosure,
  applyDefinedNames,
  setRecalculableNames,
} from '../src/renderer/univer-sync'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'
import {
  workbookFileSchema,
  workbookFormulaCellsResultSchema,
  workbookRangeResultSchema,
} from '../src/shared/desktop-api'
import { buildEditFixture } from './fixture-builder'

async function largeWorkbook(): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await buildEditFixture())
  const workbook = await zip.file('xl/workbook.xml')!.async('string')
  zip.file(
    'xl/workbook.xml',
    workbook.replace(
      /<definedNames>.*<\/definedNames>/,
      '<definedNames>' +
        '<definedName name="부가세율">Data!$A$50001</definedName>' +
        '<definedName name="가중치">0.25</definedName>' +
        '<definedName name="적용세율">부가세율*가중치*2</definedName>' +
        '</definedNames>',
    ),
  )
  const rows = Array.from({ length: 49_999 }, (_, index) => {
    const row = index + 2
    return `<row r="${row}"><c r="A${row}"><v>1</v></c></row>`
  })
  zip.file(
    'xl/worksheets/sheet1.xml',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<dimension ref="A1:C50001"/><sheetData>' +
      '<row r="1"><c r="A1"><v>200</v></c>' +
      '<c r="B1"><f>A1*부가세율</f><v>999</v></c>' +
      '<c r="C1"><f>A1*적용세율</f><v>999</v></c></row>' +
      rows.join('') +
      '<row r="50001"><c r="A50001"><v>0.125</v></c></row>' +
      '</sheetData></worksheet>',
  )
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

it('recalculates Korean defined names whose precedents are outside the streamed viewport', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'xlsx-streamed-names-'))
  const executable = process.platform === 'win32' ? 'xlsx-sidecar.exe' : 'xlsx-sidecar'
  const client = new XlsxSidecarClient(
    process.env.XLSX_SIDECAR_PATH ??
      fileURLToPath(new URL(`../native/xlsx-engine/target/release/${executable}`, import.meta.url)),
  )
  const univer = new Univer({ locale: LocaleType.EN_US, locales: {} })
  let sessionId: string | undefined
  try {
    const path = join(directory, 'defined-names.xlsx')
    const bytes = await largeWorkbook()
    await writeFile(path, bytes)
    const sidecarFile = (await client.open(path)) as object
    const file = workbookFileSchema.parse({
      ...sidecarFile,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      readOnly: false,
    })
    sessionId = file.sessionId
    const counts = workbookCellCounts(file.sheets)
    expect(counts.valueCells).toBe(50_003)
    expect(opensInFormulaMode(counts)).toBe(false)

    univer.registerPlugin(UniverFormulaEnginePlugin)
    univer.registerPlugin(UniverSheetsPlugin)
    univer.registerPlugin(UniverSheetsFormulaPlugin)
    const api = FUniver.newAPI(univer)
    const [sheet] = file.sheets
    if (!sheet) throw new Error('Fixture has no sheet')
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
      id: 'streamed-names',
      sheetOrder: [sheet.id],
      sheets: {
        [sheet.id]: {
          id: sheet.id,
          name: sheet.name,
          rowCount: sheet.rowCount,
          columnCount: sheet.columnCount,
        },
      },
    })
    const runtime = { univer, univerAPI: api } as unknown as UniverRuntime
    const state = {
      file,
      formulaMode: opensInFormulaMode(counts),
      editJournal: { structuralOps: new Map(), cells: new Map() },
      closure: { status: 'idle', pinned: new Map() },
      uninstalledDefinedNames: new Set(),
      formulaText: new Map(),
      sharedFormulaGroups: new Map(),
      cachedFormulaValues: new Map(),
      rowColStyleKeys: new Map(),
      hiddenFileRows: new Map(),
      hiddenRowsCoveredThrough: new Map(),
    } as unknown as LazyWorkbookState
    vi.stubGlobal('window', {
      desktopApi: {
        readWorkbookFormulas: async (input: Parameters<typeof client.readFormulaCells>[0]) =>
          workbookFormulaCellsResultSchema.parse(await client.readFormulaCells(input)),
        readWorkbookRange: async (input: Parameters<typeof client.readRange>[0]) =>
          workbookRangeResultSchema.parse(await client.readRange(input)),
      },
    })
    applyDefinedNames(runtime, file, state)
    await activateFormulaClosure(runtime, { current: state }, () => undefined)
    expect(state.closure.status).toBe('active')
    const pinned = state.closure.pinned.get(sheet.id)
    expect(pinned?.size).toBe(4)
    expect(pinned?.get('50000:0')).toEqual({ v: 0.125 })
    const grid = api.getActiveWorkbook()!.getSheetBySheetId(sheet.id)!
    const result = grid.getRange('B1:C1')
    await api.getFormula().executeCalculation()
    await vi.waitFor(() => expect(result.getValues()).toEqual([[25, 12.5]]))
    grid.getRange('A50001').setValue(0.25)
    await vi.waitFor(() => expect(result.getValues()).toEqual([[50, 25]]))

    const targetPath = join(directory, 'saved.xlsx')
    await saveWorkbookViaSidecar({
      client,
      sourcePath: path,
      targetPath,
      edits: [
        {
          sheetName: sheet.name,
          row: 50_000,
          column: 0,
          writeValue: true,
          cell: { value: grid.getRange('A50001').getValue() },
        },
      ],
    })
    const saved = await JSZip.loadAsync(await readFile(targetPath))
    const sheetXml = await saved.file('xl/worksheets/sheet1.xml')!.async('string')
    expect(sheetXml).toContain('<f>A1*부가세율</f>')
    expect(sheetXml).toContain('<f>A1*적용세율</f>')
    expect(sheetXml).toMatch(/<c r="A50001"[^>]*><v>0\.25<\/v>/)
    const workbookXml = await saved.file('xl/workbook.xml')!.async('string')
    expect(workbookXml).toContain('<definedName name="부가세율">Data!$A$50001</definedName>')
    expect(workbookXml).toMatch(/<calcPr[^>]*fullCalcOnLoad="1"/)
  } finally {
    vi.unstubAllGlobals()
    setRecalculableNames(new Map())
    univer.dispose()
    try {
      if (sessionId) await client.close(sessionId)
    } finally {
      client.stop()
      await rm(directory, { recursive: true, force: true })
    }
  }
}, 30_000)
