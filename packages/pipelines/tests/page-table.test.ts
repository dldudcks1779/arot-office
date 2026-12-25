/** The table element of a page spec: shorthand → full form → a native table, read back from the bytes. */
import { describe, expect, it } from 'vitest'
import { openPptx, type TableElement } from '@genoffice/pptx-engine'
import { buildRenderSlide, HeuristicMetrics } from '@genoffice/pptx-render'
import JSZip from 'jszip'
import { auditTypeScale } from '../src/slides/layout-audit'
import { buildPagePptx, parsePageSpec, type PageSpec } from '../src/slides/page-spec'
import { TABLE_MAX_COLS, TABLE_MAX_ROWS, type SpecTable } from '../src/slides/page-table'
import { pageColors, pageText } from '../src/slides/stage-check'
import { localizePage } from '../src/slides/template-samples/index'

const table = (extra: Record<string, unknown> = {}) => ({
  type: 'table',
  x: 72,
  y: 184,
  w: 1136,
  h: 220,
  colWidths: [420, 358, 358],
  rowHeights: [60, 80, 80],
  font: 'Pretendard',
  sizePt: 20,
  color: '#1A1A1A',
  padX: 20,
  header: { fill: '#1B3A5C', color: '#FFFFFF', bold: true },
  bandFill: '#F3F4F6',
  rule: { color: '#6B728040', widthPt: 0.75, where: 'bottom' },
  rows: [
    ['Item', 'Before', 'After'],
    ['Visitors', 210, { text: '268', bold: true, color: '#1B3A5C' }],
    ['Loans', '145', '190'],
  ],
  ...extra,
})

function parse(...elements: unknown[]) {
  const r = parsePageSpec(JSON.stringify({ background: '#FFFFFF', elements }))
  if (!r.ok) throw new Error(r.error)
  return r
}
const first = (spec: PageSpec) => spec.elements.find((e): e is SpecTable => e.type === 'table')!
const build = async (spec: PageSpec) =>
  (await buildPagePptx(spec, { fetchImage: async () => null, fontMetrics: new HeuristicMetrics() }))
    .bytes
const slideXml = async (bytes: Uint8Array) =>
  (await JSZip.loadAsync(bytes)).file('ppt/slides/slide1.xml')!.async('string')

describe('parsing', () => {
  it('expands shorthand cells with the table, header and band styles', () => {
    const { spec, warnings } = parse(table())
    expect(warnings).toEqual([])
    const t = first(spec)
    expect(t.headerRow).toBe(true)
    expect(t.rows[0]![0]).toEqual({
      paragraphs: [
        { runs: [{ text: 'Item', sizePt: 20, bold: true, color: '#FFFFFF', font: 'Pretendard' }] },
      ],
      fill: '#1B3A5C',
      valign: 'middle',
    })
    // the band starts at the second body row
    expect(t.rows.map((r) => r[0]!.fill)).toEqual(['#1B3A5C', undefined, '#F3F4F6'])
    expect(t.rows[1]![1]!.paragraphs[0]!.runs[0]).toMatchObject({ text: '210', color: '#1A1A1A' })
    expect(t.rows[1]![2]!.paragraphs[0]!.runs[0]).toMatchObject({ color: '#1B3A5C', bold: true })
  })

  it('parses its own output to itself', () => {
    const { spec } = parse(table())
    expect(parse(...spec.elements).spec).toEqual(spec)
  })

  it('scales the tracks to the box, and takes the box from the tracks when it is left out', () => {
    const scaled = first(parse(table({ colWidths: [1, 1, 2], rowHeights: undefined })).spec)
    expect(scaled.colWidths).toEqual([284, 284, 568])
    expect(scaled.rowHeights.map(Math.round)).toEqual([73, 73, 73])
    const sized = first(parse(table({ w: undefined, h: undefined })).spec)
    expect([sized.w, sized.h]).toEqual([1136, 220])
  })

  it('pads short rows, caps rows and columns, and drops a table without text', () => {
    const short = parse(table({ rows: [['A', 'B', 'C'], ['D']] }))
    expect(first(short.spec).rows[1]).toHaveLength(3)
    expect(short.warnings.join()).toContain('padded')
    const big = parse(
      table({
        colWidths: undefined,
        rowHeights: undefined,
        rows: Array.from({ length: 30 }, () => Array.from({ length: 20 }, () => 'x')),
      }),
    )
    expect(first(big.spec).rows).toHaveLength(TABLE_MAX_ROWS)
    expect(first(big.spec).colWidths).toHaveLength(TABLE_MAX_COLS)
    expect(big.warnings).toHaveLength(2)
    const text = { type: 'text', x: 0, y: 0, w: 99, h: 40, paragraphs: [{ runs: [{ text: 'a' }] }] }
    for (const rows of [undefined, [], [[]], [['', ' ']], 'x', [null]]) {
      const r = parse(text, table({ rows }))
      expect(r.spec.elements).toHaveLength(1)
      expect(r.warnings.join()).toContain('table without any text')
    }
  })
})

describe('building', () => {
  it('writes one native table with its grid, fills, line and text, between its neighbours', async () => {
    const label = (text: string, y: number) => ({
      type: 'text',
      x: 72,
      y,
      w: 900,
      h: 60,
      paragraphs: [{ runs: [{ text, sizePt: 24 }] }],
    })
    const bytes = await build(parse(label('above', 60), table(), label('below', 500)).spec)
    const slide = (await openPptx(bytes)).deck.slides[0]!
    expect(slide.elements.map((e) => e.type)).toEqual(['text', 'table', 'text'])
    const el = slide.elements[1] as TableElement
    expect(el.colWidths.map((w) => Math.round(w / 9525))).toEqual([420, 358, 358])
    expect(el.rowHeights.map((h) => Math.round(h / 9525))).toEqual([60, 80, 80])
    expect(
      el.rows.map((row) => row.map((c) => c.text?.paragraphs[0]?.runs.map((r) => r.text).join(''))),
    ).toEqual([
      ['Item', 'Before', 'After'],
      ['Visitors', '210', '268'],
      ['Loans', '145', '190'],
    ])
    const xml = await slideXml(bytes)
    expect(xml).toContain('<a:tblPr firstRow="1"')
    const cells = [...xml.matchAll(/<a:tcPr[^>]*>(.*?)<\/a:tcPr>/g)].map((m) => m[1]!)
    expect(cells).toHaveLength(9)
    expect(cells.filter((c) => c.includes('1B3A5C'))).toHaveLength(3)
    // only the last row carries the line; the line comes before the fill, as the schema wants
    expect(cells.map((c) => c.includes('<a:lnB'))).toEqual([
      ...Array<boolean>(6).fill(false),
      ...Array<boolean>(3).fill(true),
    ])
    expect(cells[8]).toMatch(
      /^<a:lnB w="9525"[^>]*>.*<a:alpha val="25098"\/>.*<\/a:lnB><a:solidFill>.*F3F4F6/,
    )
  })

  it('writes a line between rows on both cells that share the edge', async () => {
    const xml = await slideXml(
      await build(parse(table({ rule: { color: '#111111', widthPt: 1 } })).spec),
    )
    const rows = [...xml.matchAll(/<a:tr .*?<\/a:tr>/g)].map((m) => m[0])
    expect(rows.map((r) => [r.includes('<a:lnT'), r.includes('<a:lnB')])).toEqual([
      [false, true],
      [true, true],
      [true, true],
    ])
  })

  it('keeps a translucent fill and escapes text', async () => {
    const bytes = await build(
      parse(
        table({
          header: undefined,
          bandFill: undefined,
          rows: [[{ text: 'A <b> & C', fill: '#1E2BFA14' }]],
        }),
      ).spec,
    )
    const xml = await slideXml(bytes)
    expect(xml).toMatch(/1E2BFA"><a:alpha val="7843"\/>/)
    expect(xml).toContain('A &lt;b&gt; &amp; C')
  })
})

describe('what reads a page', () => {
  const { spec } = parse(table())

  it('sees the text and colors of a table', () => {
    expect(pageText(spec)).toContain('Visitors')
    expect(new Set(pageColors(spec))).toEqual(
      new Set(['#FFFFFF', '#1B3A5C', '#1A1A1A', '#F3F4F6', '#6B7280']),
    )
  })

  it('translates its cells', () => {
    expect(pageText(localizePage(spec, { Visitors: 'Besucher' }))).toContain('Besucher')
  })

  it('checks its type size for a projected deck', async () => {
    const audit = async (sizePt: number) => {
      const opened = await openPptx(await build(parse(table({ sizePt })).spec))
      return auditTypeScale(
        buildRenderSlide(opened.deck.slides[0]!, opened.deck.size, {
          fitWidthPx: 1280,
          metrics: new HeuristicMetrics(),
        }),
      )
    }
    expect(await audit(20)).toEqual([])
    expect((await audit(10)).join()).toContain('below 14pt')
  })
})
