/** The note as an Excel file, written by itself: it is only text, times and a head row. */

import { joinChunks } from '../file/bytes'
import { packedPart, writeZip } from '../file/zip-writer'
import type { VoiceNote } from '../model/types'
import { itemsTable, spokenTable, type Cell, type Table } from './table'
import type { ExportChoice, ExportLabels } from './timeline'

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

/** Excel takes a file for broken when a cell holds more than 32,767 characters. */
const LONGEST_CELL = 32_000

/** The places in `cellXfs` below. */
const STYLE = { head: 1, time: 2, name: 3, text: 4 }
const WIDTH = { time: 10, name: 16, text: 90 }
const STYLES =
  `${HEAD}<styleSheet xmlns="${MAIN}">` +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  // 46 is `[h]:mm:ss` in every Excel.
  '<xf numFmtId="46" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'

export async function noteToXlsx(
  note: VoiceNote,
  labels: Omit<ExportLabels, 'title'>,
  choice: ExportChoice,
): Promise<Uint8Array> {
  const tables = [spokenTable(note, labels, choice)]
  const items = choice.items ? itemsTable(note, labels) : null
  if (items && items.rows.length > 0) tables.push(items)

  const names = tables.map(({ name }, i) => sheetName(name, i))
  const each = (one: (at: number, name: string) => string) =>
    names.map((name, i) => one(i + 1, name)).join('')
  const files: [name: string, text: string][] = [
    [
      '[Content_Types].xml',
      `${HEAD}<Types xmlns="${PACKAGE}/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        `<Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>` +
        each(
          (i) =>
            `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="${TYPE}.worksheet+xml"/>`,
        ) +
        '</Types>',
    ],
    [
      '_rels/.rels',
      `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">` +
        `<Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      'xl/workbook.xml',
      `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>` +
        each((i, name) => `<sheet name="${xml(name)}" sheetId="${i}" r:id="rId${i}"/>`) +
        '</sheets></workbook>',
    ],
    [
      'xl/_rels/workbook.xml.rels',
      `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">` +
        each(
          (i) =>
            `<Relationship Id="rId${i}" Type="${OFFICE}/worksheet" Target="worksheets/sheet${i}.xml"/>`,
        ) +
        `<Relationship Id="rId${names.length + 1}" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`,
    ],
    ['xl/styles.xml', STYLES],
    ...tables.map((table, i): [string, string] => [
      `xl/worksheets/sheet${i + 1}.xml`,
      sheet(table, i === 0),
    ]),
  ]

  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  await writeZip(
    await Promise.all(files.map(([name, text]) => packedPart(name, encoder.encode(text)))),
    { write: async (chunk) => void chunks.push(chunk.slice()) },
  )
  return joinChunks(chunks)
}

/** Hebrew and Arabic. */
const RIGHT_TO_LEFT = /[\u0590-\u08ff]/

function sheet({ columns, rows }: Table, isShown: boolean): string {
  const row = (at: number, cells: string[]) => `<row r="${at}">${cells.join('')}</row>`
  const head = columns.map(({ name }, i) => cell(name, `${LETTERS[i]}1`, STYLE.head))
  const body = rows.flatMap(cutLong).map((cells, y) =>
    row(
      y + 2,
      cells.map((value, x) => cell(value, `${LETTERS[x]}${y + 2}`, STYLE[columns[x]!.holds])),
    ),
  )
  return (
    `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews>` +
    // Where one reads from the right, the first column stands there.
    `<sheetView${RIGHT_TO_LEFT.test(columns[0]!.name) ? ' rightToLeft="1"' : ''}` +
    `${isShown ? ' tabSelected="1"' : ''} workbookViewId="0">` +
    // The head stays in sight.
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
    columns
      .map(
        ({ holds }, i) =>
          `<col min="${i + 1}" max="${i + 1}" width="${WIDTH[holds]}" customWidth="1"/>`,
      )
      .join('') +
    `</cols><sheetData>${row(1, head)}${body.join('')}</sheetData></worksheet>`
  )
}

const LETTERS = 'ABCDEFGH'

function cell(value: Cell, at: string, style: number): string {
  if (value === null) return ''
  if (typeof value !== 'string')
    return `<c r="${at}" s="${style}"><v>${value.seconds / 86_400}</v></c>`
  // Text for good: whatever it begins with, it is no formula.
  return `<c r="${at}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`
}

/** One that a cell cannot hold goes on in the next row, which says the same beside it. */
function cutLong(cells: Cell[]): Cell[][] {
  const text = cells[cells.length - 1]!
  if (typeof text !== 'string' || text.length <= LONGEST_CELL) return [cells]
  const space = text.lastIndexOf(' ', LONGEST_CELL)
  let at = space > 0 ? space : LONGEST_CELL
  // Not between the two halves of one character.
  if (/[\ud800-\udbff]/.test(text[at - 1]!)) at--
  const beside = cells.slice(0, -1)
  return [[...beside, text.slice(0, at)], ...cutLong([...beside, text.slice(at).trimStart()])]
}

/** What a sheet may be called. */
function sheetName(name: string, at: number): string {
  const allowed = name.replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '')
  return [...allowed].slice(0, 31).join('').trim() || `Sheet${at + 1}`
}

const xml = (text: string): string =>
  text
    // Excel reads `_x0041_` as the letter A.
    .replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')
    .replace(/[&<>"]/g, (sign) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' }[sign]};`)
