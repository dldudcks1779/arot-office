import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import JSZip from 'jszip'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { saveWorkbookViaSidecar } from '@genoffice/xlsx-gateway/gateway/xlsx-package-io'
import { XlsxSidecarClient } from '../src/main/xlsx-sidecar-client'
import { workbookFileSchema, workbookRangeResultSchema } from '../src/shared/desktop-api'

const sidecarOpenResultSchema = workbookFileSchema.omit({
  sha256: true,
  readOnly: true,
})

const SML = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const HS = 'http://schemas.haansoft.com/office/spreadsheet/8.0'
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main'

function sidecarBinaryPath(): string {
  const executable = process.platform === 'win32' ? 'xlsx-sidecar.exe' : 'xlsx-sidecar'
  return fileURLToPath(
    new URL(`../native/xlsx-engine/target/release/${executable}`, import.meta.url),
  )
}

async function writeZip(path: string, entries: Record<string, string>): Promise<void> {
  const zip = new JSZip()
  for (const [name, content] of Object.entries(entries)) {
    zip.file(name, content)
  }
  await writeFile(path, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
}

const DEFAULT_THEME =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<a:theme xmlns:a="${A}" name="Office Theme">` +
  `<a:themeElements>` +
  `<a:clrScheme name="Office">` +
  `<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1>` +
  `<a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>` +
  `<a:dk2><a:srgbClr val="44546A"/></a:dk2>` +
  `<a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>` +
  `<a:accent1><a:srgbClr val="4472C4"/></a:accent1>` +
  `<a:accent2><a:srgbClr val="ED7D31"/></a:accent2>` +
  `<a:accent3><a:srgbClr val="A5A5A5"/></a:accent3>` +
  `<a:accent4><a:srgbClr val="FFC000"/></a:accent4>` +
  `<a:accent5><a:srgbClr val="5B9BD5"/></a:accent5>` +
  `<a:accent6><a:srgbClr val="70AD47"/></a:accent6>` +
  `<a:hlink><a:srgbClr val="0563C1"/></a:hlink>` +
  `<a:folHlink><a:srgbClr val="954F72"/></a:folHlink>` +
  `</a:clrScheme>` +
  `<a:fontScheme name="Office">` +
  `<a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>` +
  `<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont>` +
  `</a:fontScheme>` +
  `<a:fmtScheme name="Office"><a:fillStyleLst/><a:lnStyleLst/><a:effectStyleLst/><a:bgFillStyleLst/></a:fmtScheme>` +
  `</a:themeElements></a:theme>`

function minimalPackage(options: {
  workbookXml: string
  workbookRels: string
  stylesXml?: string
  sheets: Record<string, string>
  extraEntries?: Record<string, string>
  extraOverrides?: string
}): Record<string, string> {
  const sheetOverrides = Object.keys(options.sheets)
    .map(
      (name) =>
        `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('')
  const stylesOverride =
    options.stylesXml === undefined
      ? ''
      : `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
  return {
    '[Content_Types].xml':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      stylesOverride +
      sheetOverrides +
      (options.extraOverrides ?? '') +
      `</Types>`,
    '_rels/.rels':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`,
    'xl/workbook.xml': options.workbookXml,
    'xl/_rels/workbook.xml.rels': options.workbookRels,
    ...(options.stylesXml === undefined ? {} : { 'xl/styles.xml': options.stylesXml }),
    ...options.sheets,
    ...(options.extraEntries ?? {}),
  }
}

describe('external-producer xlsx edit -> save -> reopen round-trips', () => {
  let workDir: string
  let client: XlsxSidecarClient

  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'xlsx-external-rt-'))
    client = new XlsxSidecarClient(sidecarBinaryPath())
  })

  afterAll(async () => {
    client.stop()
    await rm(workDir, { recursive: true, force: true })
  })

  async function openAndRead(
    path: string,
    sheetIndex = 0,
    locale = 'ko',
    shortDateFormat = 'yyyy. m. d.',
  ) {
    const opened = sidecarOpenResultSchema.parse(await client.open(path, locale, shortDateFormat))
    const sheet = opened.sheets[sheetIndex]!
    let range = workbookRangeResultSchema.parse(
      await client.readRange({
        sessionId: opened.sessionId,
        sheetId: sheet.id,
        range: {
          startRow: 0,
          endRow: Math.max(sheet.rowCount - 1, 0),
          startColumn: 0,
          endColumn: Math.max(sheet.columnCount - 1, 0),
        },
      }),
    )
    for (let attempt = 0; attempt < 40 && !range.indexingComplete; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      range = workbookRangeResultSchema.parse(
        await client.readRange({
          sessionId: opened.sessionId,
          sheetId: sheet.id,
          range: {
            startRow: 0,
            endRow: Math.max(sheet.rowCount - 1, 0),
            startColumn: 0,
            endColumn: Math.max(sheet.columnCount - 1, 0),
          },
        }),
      )
    }
    expect(range.indexingComplete).toBe(true)
    await client.close(opened.sessionId)
    return { opened, range }
  }

  it('1. preserves custom date formats (yyyy-mm-dd, Korean date, builtin 14, CJK 27) across value and style edits', async () => {
    const source = join(workDir, 'dates.xlsx')
    const target = join(workDir, 'dates-saved.xlsx')
    const styles =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="${SML}">` +
      `<numFmts count="3">` +
      `<numFmt numFmtId="164" formatCode="yyyy-mm-dd"/>` +
      `<numFmt numFmtId="165" formatCode="yyyy&quot;년&quot; m&quot;월&quot; d&quot;일&quot;"/>` +
      `<numFmt numFmtId="176" formatCode="[$-412]yyyy-mm-dd (aaa)"/>` +
      `</numFmts>` +
      `<fonts count="1"><font><sz val="11"/><name val="맑은 고딕"/></font></fonts>` +
      `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
      `<borders count="1"><border/></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="7">` +
      `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
      `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
      `<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
      `<xf numFmtId="176" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
      `<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
      `<xf numFmtId="27" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
      `<xf numFmtId="31" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
      `</cellXfs></styleSheet>`

    await writeZip(
      source,
      minimalPackage({
        workbookXml:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<workbook xmlns="${SML}" xmlns:r="${R}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        workbookRels:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
          `</Relationships>`,
        stylesXml: styles,
        sheets: {
          'xl/worksheets/sheet1.xml':
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<worksheet xmlns="${SML}"><dimension ref="A1:F2"/><sheetData>` +
            `<row r="1">` +
            `<c r="A1" s="1"><v>45500</v></c>` +
            `<c r="B1" s="2"><v>45501</v></c>` +
            `<c r="C1" s="3"><v>45502</v></c>` +
            `<c r="D1" s="4"><v>45503</v></c>` +
            `<c r="E1" s="5"><v>45504</v></c>` +
            `<c r="F1" s="6"><v>45505</v></c>` +
            `</row></sheetData></worksheet>`,
        },
      }),
    )

    await saveWorkbookViaSidecar({
      client,
      sourcePath: source,
      targetPath: target,
      edits: [
        // Style edit on custom date cell A1 must keep yyyy-mm-dd
        {
          sheetName: 'Sheet1',
          row: 0,
          column: 0,
          writeValue: false,
          cell: { value: null },
          style: { bold: true },
        },
        // Value edit on Korean date cell B1 must keep its style index
        { sheetName: 'Sheet1', row: 0, column: 1, writeValue: true, cell: { value: 45600 } },
        // New cell with custom Korean date format
        {
          sheetName: 'Sheet1',
          row: 1,
          column: 0,
          writeValue: true,
          cell: { value: 45650 },
          style: { numberFormat: 'yyyy"년" mm"월" dd"일"' },
        },
      ],
    })

    const { opened, range } = await openAndRead(target)
    const cellAt = (r: number, c: number) => range.cells.find((x) => x.row === r && x.column === c)
    const styleOf = (r: number, c: number) => {
      const idx = cellAt(r, c)?.styleIndex
      return idx === undefined ? undefined : opened.styles[idx]
    }
    expect(cellAt(0, 0)?.value).toBe(45500)
    expect(styleOf(0, 0)?.bold).toBe(true)
    expect(styleOf(0, 0)?.numberFormat).toBe('yyyy-mm-dd')
    expect(cellAt(0, 1)?.value).toBe(45600)
    expect(styleOf(0, 1)?.numberFormat).toBe('yyyy"년" m"월" d"일"')
    expect(styleOf(0, 2)?.numberFormat).toBe('[$-412]yyyy-mm-dd (aaa)')
    expect(styleOf(0, 3)?.numberFormat).toBe('yyyy. m. d.')
    // MS-OI29500 under ko: id 27 is Hanja date, id 31 is Hangul date
    expect(styleOf(0, 4)?.numberFormat).toBe('yyyy"年" mm"月" dd"日"')
    expect(styleOf(0, 5)?.numberFormat).toBe('yyyy"년" mm"월" dd"일"')
    expect(cellAt(1, 0)?.value).toBe(45650)
    expect(styleOf(1, 0)?.numberFormat).toBe('yyyy"년" mm"월" dd"일"')
  })

  it('2. preserves 1904 date system across edits and save', async () => {
    const source = join(workDir, 'date1904.xlsx')
    const target = join(workDir, 'date1904-saved.xlsx')
    const styles =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="${SML}">` +
      `<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts>` +
      `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
      `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
      `<borders count="1"><border/></borders>` +
      `<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/></cellXfs>` +
      `</styleSheet>`

    await writeZip(
      source,
      minimalPackage({
        workbookXml:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<workbook xmlns="${SML}" xmlns:r="${R}"><workbookPr date1904="1"/><sheets><sheet name="MacSheet" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        workbookRels:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
          `</Relationships>`,
        stylesXml: styles,
        sheets: {
          'xl/worksheets/sheet1.xml':
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<worksheet xmlns="${SML}"><dimension ref="A1:B1"/><sheetData>` +
            `<row r="1"><c r="A1" s="1"><v>44000</v></c><c r="B1" t="inlineStr"><is><t>mac</t></is></c></row>` +
            `</sheetData></worksheet>`,
        },
      }),
    )

    const before = await openAndRead(source)
    expect(before.opened.date1904).toBe(true)

    await saveWorkbookViaSidecar({
      client,
      sourcePath: source,
      targetPath: target,
      edits: [
        {
          sheetName: 'MacSheet',
          row: 0,
          column: 1,
          writeValue: true,
          cell: { value: 'edited' },
          style: { italic: true },
        },
      ],
    })

    const after = await openAndRead(target)
    expect(after.opened.date1904).toBe(true)
    const a1 = after.range.cells.find((c) => c.row === 0 && c.column === 0)
    expect(a1?.value).toBe(44000)
    expect(after.opened.styles[a1!.styleIndex!]?.numberFormat).toBe('yyyy-mm-dd')
  })

  it('3. handles Hancom-style styles.xml (x: prefix, non-standard numFmtId, empty cellStyleXfs, AlternateContent)', async () => {
    const source = join(workDir, 'hancom-quirks.xlsx')
    const target = join(workDir, 'hancom-quirks-saved.xlsx')
    const wrap = (choice: string, fallback: string) =>
      `<mc:AlternateContent xmlns:mc="${MC}"><mc:Choice xmlns:hs="${HS}" Requires="hs">${choice}</mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`
    const styles =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<x:styleSheet xmlns:r="${R}" xmlns:x="${SML}">` +
      `<x:numFmts count="3">` +
      `<x:numFmt numFmtId="100" formatCode="yyyy-mm-dd"/>` +
      wrap(
        `<x:numFmt numFmtId="176" formatCode="yyyy&quot;년&quot; m&quot;월&quot; d&quot;일&quot;" hs:ext="1"/>`,
        `<x:numFmt numFmtId="176" formatCode="yyyy&quot;년&quot; m&quot;월&quot; d&quot;일&quot;"/>`,
      ) +
      `<x:numFmt numFmtId="180" formatCode="#,##0&quot;원&quot;"/>` +
      `</x:numFmts>` +
      `<x:fonts count="2"><x:font><x:sz val="10"/><x:name val="함초롬돋움"/></x:font>` +
      wrap(
        `<x:font hs:extension="1"><x:b/><x:sz val="12"/><x:name val="함초롬돋움"/><hs:ratio val="95"/></x:font>`,
        `<x:font><x:b/><x:sz val="12"/><x:name val="함초롬돋움"/></x:font>`,
      ) +
      `</x:fonts>` +
      `<x:fills count="2"><x:fill><x:patternFill patternType="none"/></x:fill><x:fill><x:patternFill patternType="gray125"/></x:fill></x:fills>` +
      `<x:borders count="1"><x:border/></x:borders>` +
      `<x:cellStyleXfs count="0"/>` +
      `<x:cellXfs count="3">` +
      `<x:xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>` +
      wrap(
        `<x:xf numFmtId="176" fontId="1" fillId="0" borderId="0" applyNumberFormat="1" applyFont="1" hs:ext="1"/>`,
        `<x:xf numFmtId="176" fontId="1" fillId="0" borderId="0" applyNumberFormat="1" applyFont="1"/>`,
      ) +
      `<x:xf numFmtId="100" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>` +
      `</x:cellXfs>` +
      `</x:styleSheet>`

    await writeZip(
      source,
      minimalPackage({
        workbookXml:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<x:workbook xmlns:r="${R}" xmlns:x="${SML}"><x:sheets><x:sheet name="한셀시트" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>`,
        workbookRels:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
          `</Relationships>`,
        stylesXml: styles,
        sheets: {
          'xl/worksheets/sheet1.xml':
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<x:worksheet xmlns:r="${R}" xmlns:x="${SML}"><x:sheetData>` +
            `<x:row r="1"><x:c r="A1" s="1"><x:v>45500</x:v></x:c><x:c r="B1" s="2"><x:v>45501</x:v></x:c></x:row>` +
            `</x:sheetData></x:worksheet>`,
        },
      }),
    )

    await saveWorkbookViaSidecar({
      client,
      sourcePath: source,
      targetPath: target,
      edits: [
        {
          sheetName: '한셀시트',
          row: 0,
          column: 0,
          writeValue: false,
          cell: { value: null },
          style: { fillColor: '#FFF2CC' },
        },
        {
          sheetName: '한셀시트',
          row: 1,
          column: 0,
          writeValue: true,
          cell: { value: '추가값' },
          style: { numberFormat: 'yyyy/mm/dd' },
        },
      ],
    })

    const { opened, range } = await openAndRead(target)
    const a1 = range.cells.find((c) => c.row === 0 && c.column === 0)
    const b1 = range.cells.find((c) => c.row === 0 && c.column === 1)
    const a2 = range.cells.find((c) => c.row === 1 && c.column === 0)
    expect(a1?.value).toBe(45500)
    expect(opened.styles[a1!.styleIndex!]?.numberFormat).toBe('yyyy"년" m"월" d"일"')
    expect(opened.styles[a1!.styleIndex!]?.bold).toBe(true)
    expect(opened.styles[a1!.styleIndex!]?.fillColor).toBe('#FFF2CC')
    expect(opened.styles[b1!.styleIndex!]?.numberFormat).toBe('yyyy-mm-dd')
    expect(a2?.value).toBe('추가값')
    expect(opened.styles[a2!.styleIndex!]?.numberFormat).toBe('yyyy/mm/dd')
  })

  it('4. handles inlineStr-only workbook without sharedStrings.xml, plus merges, CF, DV, comments, theme colors, missing sheetPr/dimension, and multiple sheets', async () => {
    const source = join(workDir, 'complex.xlsx')
    const target = join(workDir, 'complex-saved.xlsx')
    const styles =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="${SML}">` +
      `<numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts>` +
      `<fonts count="2">` +
      `<font><sz val="11"/><color theme="1"/><name val="Calibri"/><scheme val="minor"/></font>` +
      `<font><b/><sz val="12"/><color theme="4" tint="-0.25"/><name val="Calibri"/></font>` +
      `</fonts>` +
      `<fills count="3">` +
      `<fill><patternFill patternType="none"/></fill>` +
      `<fill><patternFill patternType="gray125"/></fill>` +
      `<fill><patternFill patternType="solid"><fgColor theme="5" tint="0.6"/><bgColor indexed="64"/></patternFill></fill>` +
      `</fills>` +
      `<borders count="2"><border/><border><left style="thin"><color theme="4"/></left><right style="thin"/><top style="thin"/><bottom style="thin"/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="3">` +
      `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
      `<xf numFmtId="164" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center"/></xf>` +
      `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
      `</cellXfs>` +
      `<dxfs count="1"><dxf><font><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf></dxfs>` +
      `</styleSheet>`

    const sheet1Xml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="${SML}" xmlns:r="${R}">` +
      `<sheetData>` +
      `<row r="1">` +
      `<c r="A1" s="2" t="inlineStr"><is><t>제목 영역</t></is></c>` +
      `<c r="D1" s="1"><v>45500</v></c>` +
      `</row>` +
      `<row r="2">` +
      `<c r="A2" t="inlineStr"><is><r><rPr><b/></rPr><t>굵은</t></r><r><t> 일반</t></r></is></c>` +
      `<c r="B2"><v>120</v></c>` +
      `</row>` +
      `</sheetData>` +
      `<mergeCells count="1"><mergeCell ref="A1:C1"/></mergeCells>` +
      `<conditionalFormatting sqref="B2:B10"><cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>100</formula></cfRule></conditionalFormatting>` +
      `<dataValidations count="1"><dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="C2:C10"><formula1>"예,아니오"</formula1></dataValidation></dataValidations>` +
      `<legacyDrawing r:id="rId2"/>` +
      `</worksheet>`

    // Sheet 2 has <sheetPr> but NO <dimension>
    const sheet2Xml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="${SML}" xmlns:r="${R}">` +
      `<sheetPr><tabColor theme="4"/></sheetPr>` +
      `<sheetData>` +
      `<row r="1"><c r="A1"><f>'매출현황'!B2*2</f><v>240</v></c></row>` +
      `</sheetData>` +
      `</worksheet>`

    const comments1Xml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<comments xmlns="${SML}"><authors><author>Tester</author></authors>` +
      `<commentList><comment ref="A1" authorId="0"><text><t>기존 메모</t></text></comment></commentList></comments>`

    const vml1 =
      `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">` +
      `<v:shape id="_x0000_s1025" type="#_x0000_t202"><x:ClientData ObjectType="Note"><x:Row>0</x:Row><x:Column>0</x:Column></x:ClientData></v:shape></xml>`

    await writeZip(
      source,
      minimalPackage({
        workbookXml:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<workbook xmlns="${SML}" xmlns:r="${R}"><sheets>` +
          `<sheet name="매출현황" sheetId="1" r:id="rId1"/>` +
          `<sheet name="요약" sheetId="2" r:id="rId2"/>` +
          `</sheets></workbook>`,
        workbookRels:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>` +
          `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
          `<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>` +
          `</Relationships>`,
        stylesXml: styles,
        sheets: {
          'xl/worksheets/sheet1.xml': sheet1Xml,
          'xl/worksheets/sheet2.xml': sheet2Xml,
        },
        extraOverrides:
          `<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>` +
          `<Override PartName="/xl/comments1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>`,
        extraEntries: {
          'xl/theme/theme1.xml': DEFAULT_THEME,
          'xl/comments1.xml': comments1Xml,
          'xl/drawings/vmlDrawing1.vml': vml1,
          'xl/worksheets/_rels/sheet1.xml.rels':
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
            `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments1.xml"/>` +
            `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing" Target="../drawings/vmlDrawing1.vml"/>` +
            `</Relationships>`,
        },
      }),
    )

    await saveWorkbookViaSidecar({
      client,
      sourcePath: source,
      targetPath: target,
      edits: [
        // Edit D1 (themed + date format) to add italic; theme color & date format must survive
        {
          sheetName: '매출현황',
          row: 0,
          column: 3,
          writeValue: false,
          cell: { value: null },
          style: { italic: true },
        },
        // Edit B2 value
        { sheetName: '매출현황', row: 1, column: 1, writeValue: true, cell: { value: 250 } },
        // Edit sheet2 (which had <sheetPr> but no <dimension>)
        {
          sheetName: '요약',
          row: 2,
          column: 2,
          writeValue: true,
          cell: { value: '합계' },
          style: { bold: true },
        },
      ],
    })

    const { opened, range: range1 } = await openAndRead(target, 0)
    const { range: range2 } = await openAndRead(target, 1)

    expect(opened.sheets.map((s) => s.name)).toEqual(['매출현황', '요약'])
    // Merges, CF, DV, comments survive
    expect(range1.merges).toEqual([{ startRow: 0, endRow: 0, startColumn: 0, endColumn: 2 }])
    expect(range1.conditionalRules).toHaveLength(1)
    expect(range1.dataValidations).toHaveLength(1)
    expect(opened.sheets[0]?.comments).toHaveLength(1)
    expect(opened.sheets[0]?.comments[0]?.text).toBe('기존 메모')

    // D1 keeps value, date format, theme font color, theme fill color, and gets italic
    const d1 = range1.cells.find((c) => c.row === 0 && c.column === 3)
    expect(d1?.value).toBe(45500)
    const d1Style = opened.styles[d1!.styleIndex!]!
    expect(d1Style.italic).toBe(true)
    expect(d1Style.bold).toBe(true)
    expect(d1Style.numberFormat).toBe('yyyy-mm-dd')
    expect(d1Style.fontColorTheme).toBe(4)
    expect(d1Style.fillColorTheme).toBe(5)

    // Sheet 2 value & schema order: <sheetPr> MUST precede <dimension>
    const c3 = range2.cells.find((c) => c.row === 2 && c.column === 2)
    expect(c3?.value).toBe('합계')
    const savedZip = await JSZip.loadAsync(await readFile(target))
    const savedSheet2 = (await savedZip.file('xl/worksheets/sheet2.xml')?.async('string')) ?? ''
    const sheetPrAt = savedSheet2.indexOf('<sheetPr')
    const dimAt = savedSheet2.indexOf('<dimension')
    expect(sheetPrAt).toBeGreaterThan(-1)
    expect(dimAt).toBeGreaterThan(sheetPrAt)
  })

  it('5. handles paired empty font tags (<b></b>, <sz val="11"></sz>, <name val="Calibri"></name>, <color ...></color>) on style edit', async () => {
    const source = join(workDir, 'paired-font-tags.xlsx')
    const target = join(workDir, 'paired-font-tags-saved.xlsx')
    const styles =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="${SML}">` +
      `<fonts count="2">` +
      `<font><sz val="11"></sz><name val="Calibri"></name><color rgb="FF000000"></color><scheme val="minor"></scheme></font>` +
      `<font><b val="1"></b><i val="1"></i><u val="single"></u><strike val="0"></strike><sz val="14"></sz><name val="Arial"></name><color rgb="FF112233"></color></font>` +
      `</fonts>` +
      `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
      `<borders count="1"><border/></borders>` +
      `<cellXfs count="2">` +
      `<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>` +
      `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" applyFont="1"/>` +
      `</cellXfs></styleSheet>`

    await writeZip(
      source,
      minimalPackage({
        workbookXml:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<workbook xmlns="${SML}" xmlns:r="${R}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        workbookRels:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
          `</Relationships>`,
        stylesXml: styles,
        sheets: {
          'xl/worksheets/sheet1.xml':
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<worksheet xmlns="${SML}"><dimension ref="A1:B1"/><sheetData>` +
            `<row r="1"><c r="A1" s="0"><v>1</v></c><c r="B1" s="1"><v>2</v></c></row>` +
            `</sheetData></worksheet>`,
        },
      }),
    )

    await saveWorkbookViaSidecar({
      client,
      sourcePath: source,
      targetPath: target,
      edits: [
        {
          sheetName: 'Sheet1',
          row: 0,
          column: 1,
          writeValue: false,
          cell: { value: null },
          style: {
            bold: false,
            italic: false,
            fontSize: 16,
            fontColor: '#445566',
            fontFamily: 'Malgun Gothic',
          },
        },
      ],
    })

    const { opened, range } = await openAndRead(target)
    const b1 = range.cells.find((c) => c.row === 0 && c.column === 1)
    const style = opened.styles[b1!.styleIndex!]!
    expect(style.bold).toBe(false)
    expect(style.italic).toBe(false)
    expect(style.fontSize).toBe(16)
    expect(style.fontColor).toBe('#445566')
    expect(style.fontFamily).toBe('Malgun Gothic')
  })

  it('6. handles prefixed <x:styleSheet> with an extension using default xmlns inside <x:extLst>', async () => {
    const source = join(workDir, 'prefixed-extlst-xmlns.xlsx')
    const target = join(workDir, 'prefixed-extlst-xmlns-saved.xlsx')
    const styles =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<x:styleSheet xmlns:r="${R}" xmlns:x="${SML}">` +
      `<x:numFmts count="1"><x:numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></x:numFmts>` +
      `<x:fonts count="1"><x:font><x:sz val="11"/><x:name val="Calibri"/></x:font></x:fonts>` +
      `<x:fills count="2"><x:fill><x:patternFill patternType="none"/></x:fill><x:fill><x:patternFill patternType="gray125"/></x:fill></x:fills>` +
      `<x:borders count="1"><x:border/></x:borders>` +
      `<x:cellXfs count="2"><x:xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><x:xf numFmtId="164" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/></x:cellXfs>` +
      `<x:extLst><x:ext uri="{EB79DEF2-80B8-43e5-95BD-54CBDDF9020C}">` +
      `<slicerStyles xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" defaultSlicerStyle="SlicerStyleLight1"/>` +
      `</x:ext></x:extLst>` +
      `</x:styleSheet>`

    await writeZip(
      source,
      minimalPackage({
        workbookXml:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<x:workbook xmlns:r="${R}" xmlns:x="${SML}"><x:sheets><x:sheet name="Sheet1" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>`,
        workbookRels:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
          `</Relationships>`,
        stylesXml: styles,
        sheets: {
          'xl/worksheets/sheet1.xml':
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<x:worksheet xmlns:r="${R}" xmlns:x="${SML}"><x:sheetData>` +
            `<x:row r="1"><x:c r="A1" s="1"><x:v>45500</x:v></x:c></x:row>` +
            `</x:sheetData></x:worksheet>`,
        },
      }),
    )

    await saveWorkbookViaSidecar({
      client,
      sourcePath: source,
      targetPath: target,
      edits: [
        {
          sheetName: 'Sheet1',
          row: 0,
          column: 0,
          writeValue: false,
          cell: { value: null },
          style: { bold: true },
        },
      ],
    })

    const { opened, range } = await openAndRead(target)
    const a1 = range.cells.find((c) => c.row === 0 && c.column === 0)
    expect(opened.styles[a1!.styleIndex!]?.bold).toBe(true)
    expect(opened.styles[a1!.styleIndex!]?.numberFormat).toBe('yyyy-mm-dd')
  })

  it('7. handles t="d" ISO date cells and unescaped > in numFmt formatCode', async () => {
    const source = join(workDir, 'iso-date-and-gt.xlsx')
    const target = join(workDir, 'iso-date-and-gt-saved.xlsx')
    const styles =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="${SML}">` +
      `<numFmts count="2">` +
      `<numFmt numFmtId="164" formatCode="yyyy-mm-dd"/>` +
      `<numFmt numFmtId="165" formatCode="[>100]#,##0;0"/>` +
      `</numFmts>` +
      `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
      `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
      `<borders count="1"><border/></borders>` +
      `<cellXfs count="3">` +
      `<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>` +
      `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>` +
      `<xf numFmtId="165" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/>` +
      `</cellXfs></styleSheet>`

    await writeZip(
      source,
      minimalPackage({
        workbookXml:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<workbook xmlns="${SML}" xmlns:r="${R}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        workbookRels:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
          `</Relationships>`,
        stylesXml: styles,
        sheets: {
          'xl/worksheets/sheet1.xml':
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<worksheet xmlns="${SML}"><dimension ref="A1:B1"/><sheetData>` +
            `<row r="1"><c r="A1" s="1" t="d"><v>2024-07-27</v></c><c r="B1" s="2"><v>250</v></c></row>` +
            `</sheetData></worksheet>`,
        },
      }),
    )

    await saveWorkbookViaSidecar({
      client,
      sourcePath: source,
      targetPath: target,
      edits: [
        {
          sheetName: 'Sheet1',
          row: 0,
          column: 0,
          writeValue: false,
          cell: { value: null },
          style: { bold: true },
        },
        {
          sheetName: 'Sheet1',
          row: 0,
          column: 1,
          writeValue: false,
          cell: { value: null },
          style: { italic: true },
        },
      ],
    })

    const { opened, range } = await openAndRead(target)
    const a1 = range.cells.find((c) => c.row === 0 && c.column === 0)
    const b1 = range.cells.find((c) => c.row === 0 && c.column === 1)
    expect(opened.styles[a1!.styleIndex!]?.bold).toBe(true)
    expect(opened.styles[a1!.styleIndex!]?.numberFormat).toBe('yyyy-mm-dd')
    expect(opened.styles[b1!.styleIndex!]?.italic).toBe(true)
    expect(opened.styles[b1!.styleIndex!]?.numberFormat).toBe('[>100]#,##0;0')
  })

  it('8. edits merges, conditional formatting, data validation, and comments on an external workbook and reopens cleanly', async () => {
    const source = join(workDir, 'features-edit.xlsx')
    const target = join(workDir, 'features-edit-saved.xlsx')
    const styles =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="${SML}">` +
      `<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
      `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
      `<borders count="1"><border/></borders>` +
      `<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellXfs>` +
      `</styleSheet>`

    await writeZip(
      source,
      minimalPackage({
        workbookXml:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<workbook xmlns="${SML}" xmlns:r="${R}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        workbookRels:
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
          `</Relationships>`,
        stylesXml: styles,
        sheets: {
          'xl/worksheets/sheet1.xml':
            `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<worksheet xmlns="${SML}"><sheetData>` +
            `<row r="1"><c r="A1" t="inlineStr"><is><t>Header</t></is></c><c r="B1"><v>50</v></c></row>` +
            `</sheetData></worksheet>`,
        },
      }),
    )

    await saveWorkbookViaSidecar({
      client,
      sourcePath: source,
      targetPath: target,
      edits: [{ sheetName: 'Sheet1', row: 1, column: 1, writeValue: true, cell: { value: 150 } }],
      structuralOps: [
        {
          sheetName: 'Sheet1',
          ops: [
            {
              kind: 'merge-cells',
              range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 1 },
            },
          ],
        },
      ],
      cfStates: [
        {
          sheetName: 'Sheet1',
          rules: [
            {
              ranges: [{ startRow: 1, endRow: 5, startColumn: 1, endColumn: 1 }],
              stopIfTrue: false,
              rule: {
                type: 'highlightCell',
                subType: 'number',
                operator: 'greaterThan',
                value: 100,
                style: { cl: { rgb: '#9C0006' }, bg: { rgb: '#FFC7CE' } },
              },
            },
          ],
        },
      ],
      dvStates: [
        {
          sheetName: 'Sheet1',
          rules: [
            {
              ranges: [{ startRow: 1, endRow: 5, startColumn: 2, endColumn: 2 }],
              rule: {
                type: 'list',
                formula1: 'A,B,C',
                allowBlank: true,
              },
            },
          ],
        },
      ],
      noteStates: [
        {
          sheetName: 'Sheet1',
          notes: [{ row: 1, column: 1, author: 'Reviewer', text: 'Updated note' }],
        },
      ],
    })

    const { opened, range } = await openAndRead(target)
    expect(range.merges).toEqual([{ startRow: 0, endRow: 0, startColumn: 0, endColumn: 1 }])
    expect(range.conditionalRules).toHaveLength(1)
    expect(range.dataValidations).toHaveLength(1)
    expect(opened.sheets[0]?.comments).toHaveLength(1)
    expect(opened.sheets[0]?.comments[0]?.text).toBe('Updated note')
    expect(opened.dxfStyles).toHaveLength(1)
  })
})
