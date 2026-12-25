import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import ts from 'typescript'
import { BorderStyleTypes, ICommandService, LocaleType, LogLevel, Univer } from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { SetRangeValuesMutation, UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import sheetsEnUS from '@univerjs/sheets/locale/en-US'

import { xlsxBufferFromSheets } from '@genoffice/xlsx-gateway/gateway/csv-import'
import { saveWorkbookViaSidecar } from '@genoffice/xlsx-gateway/gateway/xlsx-package-io'
import { StylesheetEditor } from '@genoffice/xlsx-gateway/gateway/xlsx-styles'
import { XlsxSidecarClient } from '../src/main/xlsx-sidecar-client'
import {
  workbookCellEditSchema,
  workbookFileSchema,
  workbookRangeResultSchema,
} from '../src/shared/desktop-api'
import {
  createEditJournal,
  fromNeutralStyle,
  recordSetRangeValues,
  toNeutralStyle,
  toSaveEdits,
} from '../src/renderer/edit-journal'
import { handleRibbonCommand, type RibbonCommandContext } from '../src/renderer/ribbon-actions'
import { toUniverStyle } from '../src/renderer/univer-sync'

const STYLES = `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="1"><font/></fonts>
  <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
  <borders count="2"><border/><border diagonalUp="1"><left style="thin"/><diagonal style="hair"><color rgb="FF888888"/></diagonal></border></borders>
  <cellStyleXfs count="1"><xf/></cellStyleXfs>
  <cellXfs count="2"><xf/><xf borderId="1" applyBorder="1" fillId="1"/></cellXfs>
</styleSheet>`

function preloadStyleValidator(): (style: unknown) => boolean {
  const source = ts.createSourceFile(
    'preload.ts',
    readFileSync(new URL('../src/preload/index.ts', import.meta.url), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  )
  const statements = source.statements.filter((node) =>
    ts.isFunctionDeclaration(node)
      ? node.name?.text === 'isStyleEdit' || node.name?.text === 'isRecord'
      : ts.isVariableStatement(node) &&
        node.declarationList.declarations.some(
          (declaration) => declaration.name.getText(source) === 'BORDER_STYLE_NAMES',
        ),
  )
  return runInNewContext(
    ts.transpile(
      statements.map((statement) => statement.getText(source)).join('\n') + '\nisStyleEdit',
    ),
  ) as (style: unknown) => boolean
}

describe('StylesheetEditor borders', () => {
  it('derives a new border with edges in schema order and dedupes', () => {
    const editor = new StylesheetEditor(STYLES)
    const first = editor.resolveStyle(0, {
      borderBottom: { style: 'medium', color: '#FF0000' },
      borderTop: { style: 'thin' },
    })
    const again = editor.resolveStyle(0, {
      borderBottom: { style: 'medium', color: '#FF0000' },
      borderTop: { style: 'thin' },
    })
    expect(again).toBe(first)
    const xml = editor.serialize()
    expect(xml).toContain(
      '<border><top style="thin"/><bottom style="medium"><color rgb="FFFF0000"/></bottom></border>',
    )
    expect(xml).toContain('<borders count="3">')
    expect(xml).toContain('borderId="2" applyBorder="1"')
  })

  it('keeps untouched edges, diagonals, and border attributes', () => {
    const editor = new StylesheetEditor(STYLES)
    editor.resolveStyle(1, { borderRight: { style: 'double' } })
    const xml = editor.serialize()
    expect(xml).toContain(
      '<border diagonalUp="1"><left style="thin"/><right style="double"/>' +
        '<diagonal style="hair"><color rgb="FF888888"/></diagonal></border>',
    )
  })

  it('removes an edge with null and clears fills back to none', () => {
    const editor = new StylesheetEditor(STYLES)
    editor.resolveStyle(1, { borderLeft: null, fillColor: null })
    const xml = editor.serialize()
    expect(xml).toContain('<border diagonalUp="1"><left/><diagonal style="hair">')
    expect(xml).toContain('fillId="0"')
  })
})

describe('journal border mapping', () => {
  it('maps Univer bd deltas to neutral border edges and back', () => {
    const neutral = toNeutralStyle({
      bd: {
        t: { s: 1, cl: { rgb: '#FF0000' } },
        b: null,
        tl_br: null,
      },
    })
    expect(neutral).toEqual({
      borderTop: { style: 'thin', color: '#FF0000' },
      borderBottom: null,
      borderDiagonalDown: null,
    })
    expect(fromNeutralStyle(neutral ?? {})).toEqual({
      bd: {
        t: { s: 1, cl: { rgb: '#FF0000' } },
        b: null,
        tl_br: null,
      },
    })
  })

  it('maps fill clearing through bg null', () => {
    const neutral = toNeutralStyle({ bg: null })
    expect(neutral).toEqual({ fillColor: null })
    // The overlay replays a clear with the same empty-rgb sentinel the
    // installer uses: bg: null would be stripped by the mutation's
    // removeNull and let a <col style=> fill compose back through.
    expect(fromNeutralStyle(neutral ?? {})).toEqual({ bg: { rgb: '' } })
    expect(toNeutralStyle(fromNeutralStyle(neutral ?? {}))).toEqual({ fillColor: null })
  })

  it('accepts both diagonal edits at the preload boundary and rejects invalid colors', () => {
    const validate = preloadStyleValidator()
    expect(
      validate({
        borderDiagonalDown: { style: 'dashed', color: '#AA3300' },
        borderDiagonalUp: null,
      }),
    ).toBe(true)
    expect(validate({ borderDiagonalUp: { style: 'dotted', color: 'invalid' } })).toBe(false)
  })
})

describe('diagonal borders across the ribbon and XLSX save', () => {
  it('reopens one or both directions, clears old diagonals, and preserves untouched cells', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'xlsx-diagonal-borders-'))
    const source = join(directory, 'source.xlsx')
    const target = join(directory, 'saved.xlsx')
    const client = new XlsxSidecarClient(sidecarBinaryPath())
    const univer = new Univer({
      logLevel: LogLevel.SILENT,
      locale: LocaleType.EN_US,
      locales: { [LocaleType.EN_US]: sheetsEnUS },
    })
    const sessions: string[] = []
    const sheetPath = 'xl/worksheets/sheet1.xml'
    try {
      const sourceValues = [
        'one diagonal',
        'two diagonals',
        'clear',
        'spacer',
        'untouched',
        'spacer',
        'straight edit',
      ]
      const original = await JSZip.loadAsync(
        await xlsxBufferFromSheets([
          { name: 'Data', rows: [sourceValues] },
          { name: 'Untouched', rows: [['other sheet']] },
        ]),
      )
      original.file('xl/styles.xml', STYLES)
      // The save planner already marks edited workbooks for recalculation.
      const workbookXml = await original.file('xl/workbook.xml')!.async('string')
      original.file(
        'xl/workbook.xml',
        workbookXml.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>'),
      )
      const originalSheet = (await original.file(sheetPath)!.async('string')).replace(
        /<c r="([CEG]1)"/g,
        '<c r="$1" s="1"',
      )
      original.file(sheetPath, originalSheet)
      const sourceBytes = await original.generateAsync({ type: 'nodebuffer' })
      await writeFile(source, sourceBytes)

      const opened = (await client.open(source)) as { sessionId: string; styles: unknown }
      sessions.push(opened.sessionId)
      const originalStyles = workbookFileSchema.shape.styles.parse(opened.styles)
      const style = originalStyles[1]!
      expect(style).toMatchObject({
        diagonalDown: false,
        diagonalUp: true,
        borderDiagonal: { style: 'hair', color: '#888888' },
      })

      univer.registerPlugin(UniverRenderEnginePlugin)
      univer.registerPlugin(UniverFormulaEnginePlugin)
      univer.registerPlugin(UniverSheetsPlugin)
      const univerAPI = FUniver.newAPI(univer)
      const book = univerAPI.createWorkbook({
        id: 'diagonal-borders',
        sheetOrder: ['sheet-1'],
        sheets: { 'sheet-1': { id: 'sheet-1', name: 'Data' } },
      })
      const sheet = book.getActiveSheet()
      for (const column of [2, 4, 6])
        sheet.getRange(0, column).setValue({ s: toUniverStyle(style) })
      const journal = createEditJournal()
      univer
        .__getInjector()
        .get(ICommandService)
        .onCommandExecuted(({ id, params }) => {
          if (id !== SetRangeValuesMutation.id) return
          const mutation = params as { subUnitId: string; cellValue: unknown }
          recordSetRangeValues(journal, mutation.subUnitId, mutation.cellValue)
        })
      const ctx = {
        univerRef: { current: { univer, univerAPI } },
        lazyWorkbookRef: { current: null },
        setMessage: () => {},
      } as unknown as RibbonCommandContext
      const border = (column: number, command: string): void => {
        book.setActiveRange(sheet.getRange(0, column))
        handleRibbonCommand(ctx, command)
      }
      border(0, 'border:diagonal-down:#AA3300:dashed')
      border(1, 'border:diagonal-down:#AA3300:dashed')
      border(1, 'border:diagonal-up:#0055AA:dotted')
      border(2, 'border:none:#000000')
      border(6, 'border:right:#002233:double')
      const stroke = { s: BorderStyleTypes.DOTTED, cl: { rgb: '#0055AA' } }
      expect(sheet.getSheet().getComposedCellStyle(0, 1).bd).toMatchObject({
        tl_br: stroke,
        bl_tr: stroke,
      })

      const edits = toSaveEdits(journal).map((edit) => workbookCellEditSchema.parse(edit))
      const acceptsStyle = preloadStyleValidator()
      expect(edits.every(({ style: delta }) => delta === undefined || acceptsStyle(delta))).toBe(
        true,
      )
      expect(edits.find(({ column }) => column === 0)?.style).toMatchObject({
        borderDiagonalDown: { style: 'dashed', color: '#AA3300' },
      })
      expect(edits.find(({ column }) => column === 2)?.style).toMatchObject({
        borderDiagonalDown: null,
        borderDiagonalUp: null,
      })
      expect(edits.some(({ column }) => column === 4)).toBe(false)
      await saveWorkbookViaSidecar({
        client,
        sourcePath: source,
        targetPath: target,
        edits: edits.map(({ sheetId: _, value, ...edit }) => ({
          ...edit,
          sheetName: 'Data',
          cell: { value },
        })),
      })

      const reopened = (await client.open(target)) as { sessionId: string; styles: unknown }
      sessions.push(reopened.sessionId)
      const styles = workbookFileSchema.shape.styles.parse(reopened.styles)
      let range
      for (let attempt = 0; attempt < 100; attempt += 1) {
        range = workbookRangeResultSchema.parse(
          await client.readRange({
            sessionId: reopened.sessionId,
            sheetId: 'sheet-1',
            range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 6 },
          }),
        )
        if (range.indexingComplete) break
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
      expect(range?.indexingComplete).toBe(true)
      const at = (column: number) =>
        styles[range!.cells.find((cell) => cell.column === column)!.styleIndex ?? 0]!
      expect(range!.cells.map((cell) => cell.value)).toEqual(sourceValues)
      expect(at(0)).toMatchObject({
        diagonalDown: true,
        diagonalUp: false,
        borderDiagonal: { style: 'dashed', color: '#AA3300' },
      })
      expect(toUniverStyle(at(1)).bd).toMatchObject({ tl_br: stroke, bl_tr: stroke })
      expect(at(2)).toMatchObject({ diagonalDown: false, diagonalUp: false })
      expect(at(2).borderDiagonal).toBeUndefined()
      expect(at(4)).toEqual(style)
      expect(at(6)).toMatchObject({
        diagonalUp: true,
        borderDiagonal: style.borderDiagonal,
        borderLeft: style.borderLeft,
        borderRight: { style: 'double', color: '#002233' },
      })
      const saved = await JSZip.loadAsync(await readFile(target))
      const savedSheet = await saved.file(sheetPath)!.async('string')
      expect(savedSheet).toContain(originalSheet.match(/<c r="E1"[^>]*>.*?<\/c>/)![0])
      for (const [name, entry] of Object.entries(original.files)) {
        if (!entry.dir && name !== 'xl/styles.xml' && name !== sheetPath) {
          expect(await saved.file(name)!.async('nodebuffer'), name).toEqual(
            await entry.async('nodebuffer'),
          )
        }
      }
      expect(await readFile(source)).toEqual(sourceBytes)
    } finally {
      univer.dispose()
      for (const sessionId of sessions) await client.close(sessionId).catch(() => undefined)
      client.stop()
      await rm(directory, { recursive: true, force: true })
    }
  }, 30_000)
})

// The sidecar used to drop value-less styled cells, losing borders
// on blank cells and around merged ranges.
describe('sidecar read side keeps styled blanks', () => {
  it('returns value-less bordered/filled cells with their style index', async () => {
    const zip = new JSZip()
    zip.file(
      'xl/workbook.xml',
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    )
    zip.file(
      'xl/_rels/workbook.xml.rels',
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    )
    zip.file(
      'xl/styles.xml',
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="1"><font/></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFCC00"/></patternFill></fill></fills>
<borders count="2"><border/><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thick"/></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs>
<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf borderId="1" applyBorder="1"/><xf fillId="2" applyFill="1"/></cellXfs>
</styleSheet>`,
    )
    zip.file(
      'xl/worksheets/sheet1.xml',
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData>
<row r="1"><c r="A1"><v>1</v></c><c r="B1" s="1"/><c r="C1" s="1"></c><c r="D1" s="0"/></row>
<row r="2"><c r="A2" s="2"/><c r="B2" s="2"/></row>
</sheetData>
<mergeCells count="1"><mergeCell ref="A2:B2"/></mergeCells>
</worksheet>`,
    )

    const directory = await mkdtemp(join(tmpdir(), 'xlsx-borders-read-'))
    const path = join(directory, 'styled-blanks.xlsx')
    await writeFile(path, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
    const client = new XlsxSidecarClient(sidecarBinaryPath())
    let sessionId: string | null = null
    try {
      const opened = (await client.open(path)) as {
        sessionId: string
        styles: { borderBottom?: { style: string }; fillColor?: string }[]
      }
      sessionId = opened.sessionId
      // Merges only surface once the worksheet part is fully indexed; an
      // immediate read races the streaming indexer on slow runners.
      let result
      for (;;) {
        result = workbookRangeResultSchema.parse(
          await client.readRange({
            sessionId,
            sheetId: 'sheet-1',
            range: { startRow: 0, endRow: 1, startColumn: 0, endColumn: 3 },
          }),
        )
        if (result.indexingComplete) break
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
      const shape = result.cells
        .map((cell) => ({ row: cell.row, column: cell.column, styleIndex: cell.styleIndex }))
        .sort((a, b) => a.row - b.row || a.column - b.column)
      expect(shape).toEqual([
        // No s= is cellXfs[0], not "no style".
        { row: 0, column: 0, styleIndex: 0 },
        { row: 0, column: 1, styleIndex: 1 },
        { row: 0, column: 2, styleIndex: 1 },
        { row: 1, column: 0, styleIndex: 2 },
        { row: 1, column: 1, styleIndex: 2 },
      ])
      expect(opened.styles[1]?.borderBottom).toEqual({ style: 'thick' })
      expect(opened.styles[2]?.fillColor).toBe('#FFCC00')
      expect(result.merges).toEqual([{ startRow: 1, startColumn: 0, endRow: 1, endColumn: 1 }])
    } finally {
      if (sessionId) await client.close(sessionId)
      client.stop()
      await rm(directory, { recursive: true, force: true })
    }
  })
})

function sidecarBinaryPath(): string {
  const executable = process.platform === 'win32' ? 'xlsx-sidecar.exe' : 'xlsx-sidecar'
  return (
    process.env.XLSX_SIDECAR_PATH ??
    fileURLToPath(new URL(`../native/xlsx-engine/target/release/${executable}`, import.meta.url))
  )
}
