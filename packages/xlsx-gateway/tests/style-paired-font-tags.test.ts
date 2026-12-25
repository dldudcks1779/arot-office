import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import { applyCellEditsToXlsx } from '../src/gateway/xlsx-gateway'
import { normalizeOoxmlPartPrefix } from '../src/gateway/xlsx-namespace'
import { StylesheetEditor } from '../src/gateway/xlsx-styles'

const SML = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

describe('StylesheetEditor on paired empty font child tags', () => {
  it('replaces paired empty font tags without leaving orphan closing tags', () => {
    const stylesXml =
      `<styleSheet xmlns="${SML}">` +
      `<fonts count="1"><font>` +
      `<b val="1"></b><i val="1"></i><u val="single"></u><strike val="1"></strike>` +
      `<vertAlign val="superscript"></vertAlign><sz val="12"></sz>` +
      `<color rgb="FF112233"></color><name val="Arial"></name><scheme val="minor"></scheme>` +
      `</font></fonts>` +
      `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
      `<borders count="1"><border/></borders>` +
      `<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellXfs>` +
      `</styleSheet>`

    const editor = new StylesheetEditor(stylesXml)
    editor.resolveStyle(0, {
      bold: false,
      italic: false,
      underline: false,
      strikethrough: false,
      vertAlign: null,
      fontSize: 14,
      fontColor: '#445566',
      fontFamily: 'Malgun Gothic',
    })
    const serialized = editor.serialize()
    const fonts = [...serialized.matchAll(/<font\b[^>]*>[\s\S]*?<\/font>/g)].map((m) => m[0])
    expect(fonts).toHaveLength(2)
    expect(fonts[1]).toBe(
      '<font><sz val="14"/><color rgb="FF445566"/><name val="Malgun Gothic"/></font>',
    )
    expect(fonts[1]).not.toMatch(/<\/(?:b|i|u|strike|vertAlign|sz|color|name|scheme)>/)
  })
})

describe('normalizeOoxmlPartPrefix with extension default namespaces', () => {
  it('strips prefix when default xmlns only appears on a self-contained extension subtree', () => {
    const xml =
      `<x:styleSheet xmlns:x="${SML}">` +
      `<x:fonts count="1"><x:font><x:sz val="11"/></x:font></x:fonts>` +
      `<x:extLst><x:ext uri="{EB79DEF2-80B8-43e5-95BD-54CBDDF9020C}">` +
      `<slicerStyles xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" defaultSlicerStyle="SlicerStyleLight1"/>` +
      `</x:ext></x:extLst></x:styleSheet>`
    const normalized = normalizeOoxmlPartPrefix(xml)
    expect(normalized).toContain(`<styleSheet xmlns="${SML}"`)
    expect(normalized).toContain('<fonts count="1">')
    expect(normalized).toContain(
      '<slicerStyles xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"',
    )
    expect(normalized).not.toContain('<x:')
  })

  it('bails out when a prefixed element sits inside a descendant default xmlns scope', () => {
    const xml =
      `<x:styleSheet xmlns:x="${SML}">` +
      `<x:extLst><x:ext uri="{TEST}"><wrap xmlns="urn:other"><x:font/></wrap></x:ext></x:extLst>` +
      `</x:styleSheet>`
    expect(normalizeOoxmlPartPrefix(xml)).toBe(xml)
  })
})

describe('expandWorksheetDimensionToCells preserves sheetPr -> dimension schema order', () => {
  it('inserts missing <dimension> after <sheetPr> rather than before it', async () => {
    const zip = new JSZip()
    zip.file(
      '[Content_Types].xml',
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    )
    zip.file(
      '_rels/.rels',
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    )
    zip.file(
      'xl/workbook.xml',
      `<workbook xmlns="${SML}" xmlns:r="${R}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    )
    zip.file(
      'xl/_rels/workbook.xml.rels',
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    )
    zip.file(
      'xl/worksheets/sheet1.xml',
      `<worksheet xmlns="${SML}"><sheetPr codeName="S1"><tabColor rgb="FF00AA00"/></sheetPr><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>`,
    )
    const buffer = await zip.generateAsync({ type: 'nodebuffer' })

    const result = await applyCellEditsToXlsx(buffer, [
      { sheetName: 'Sheet1', row: 3, column: 2, writeValue: true, cell: { value: 99 } },
    ])
    const saved = await JSZip.loadAsync(result.buffer)
    const sheetXml = (await saved.file('xl/worksheets/sheet1.xml')?.async('string')) ?? ''
    const sheetPrEnd = sheetXml.indexOf('</sheetPr>')
    const dimensionStart = sheetXml.indexOf('<dimension ref="A1:C4"/>')
    expect(sheetPrEnd).toBeGreaterThan(-1)
    expect(dimensionStart).toBe(sheetPrEnd + '</sheetPr>'.length)
  })
})
