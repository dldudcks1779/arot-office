import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'

import { itemsTable, noteToCsv, noteToXlsx, spokenTable, type ExportChoice } from '../src/index'
import { item, LABELS, noteOf, spoken } from './export-note'

const ALL: ExportChoice = { speakers: true, times: true, items: true }
const SPOKEN: ExportChoice = { ...ALL, items: false }

const note = noteOf({
  turns: [
    spoken('t1', 'a', 1_200, 9_900, '표지 사진은 "새로" 찍죠, 화요일에'),
    spoken('t2', 'b', 3_601_000, 3_665_000, '=합계는 400부'),
  ],
  speakers: [
    { id: 'a', name: '김하나' },
    { id: 'b', name: null },
  ],
  items: [item('m', 'memo', 5_000, '인쇄 부수\n작년 500부'), item('k', 'mark', 7_000, '')],
  gaps: [{ atMs: 9_900, lengthMs: 180_000, reason: 'call' }],
})

describe('the note as a table', () => {
  it('has a row for each turn, with its times, who spoke and what was said', () => {
    const { columns, rows } = spokenTable(note, LABELS, SPOKEN)
    expect(columns.map(({ name }) => name)).toEqual(['시작', '끝', '화자', '말'])
    expect(rows).toEqual([
      [{ seconds: 1 }, { seconds: 9 }, '김하나', '표지 사진은 "새로" 찍죠, 화요일에'],
      // Nobody said it, so nobody is named.
      [{ seconds: 9 }, null, null, '[3분 끊김(전화)]'],
      [{ seconds: 3_601 }, { seconds: 3_665 }, '화자 2', '=합계는 400부'],
    ])
  })

  it('leaves out the columns that are not wanted', () => {
    const { columns, rows } = spokenTable(note, LABELS, {
      speakers: false,
      times: false,
      items: false,
    })
    expect(columns).toHaveLength(1)
    expect(rows[0]).toEqual(['표지 사진은 "새로" 찍죠, 화요일에'])
  })

  it('has marks and memos apart, with every line of them', () => {
    expect(itemsTable(note, LABELS).rows).toEqual([
      [{ seconds: 5 }, '메모', '인쇄 부수\n작년 500부'],
      [{ seconds: 7 }, '표시', ''],
    ])
  })
})

describe('CSV', () => {
  it('opens in Excel as it is: with its mark, whole times, and no formula', () => {
    expect(noteToCsv(note, LABELS, SPOKEN)).toBe(
      '\ufeff시작,끝,화자,말\r\n' +
        '0:00:01,0:00:09,김하나,"표지 사진은 ""새로"" 찍죠, 화요일에"\r\n' +
        '0:00:09,,,[3분 끊김(전화)]\r\n' +
        "1:00:01,1:01:05,화자 2,'=합계는 400부\r\n",
    )
  })

  it('has marks and memos between the turns when they are wanted', () => {
    const lines = noteToCsv(note, LABELS, ALL).split('\r\n')
    expect(lines.slice(2, 4)).toEqual([
      '0:00:05,,,"[메모] 인쇄 부수\n작년 500부"',
      '0:00:07,,,[표시]',
    ])
  })
})

describe('the Excel file', () => {
  async function open(choice: ExportChoice, of = note) {
    const bytes = await noteToXlsx(of, LABELS, choice)
    const zip = await JSZip.loadAsync(bytes)
    return { zip, read: (name: string) => zip.file(name)!.async('string') }
  }

  it('has times as times and text as text, also when it begins like a formula', async () => {
    const { read, zip } = await open(SPOKEN)
    const sheet = await read('xl/worksheets/sheet1.xml')
    expect(sheet).toContain(`<c r="A4" s="2"><v>${3_601 / 86_400}</v></c>`)
    expect(sheet).toContain('t="inlineStr"><is><t xml:space="preserve">=합계는 400부</t>')
    expect(sheet).toContain('<c r="D2" s="4" t="inlineStr">')
    expect(sheet).toContain('표지 사진은 &quot;새로&quot; 찍죠, 화요일에')
    expect(await read('xl/workbook.xml')).toContain(
      '<sheet name="받아쓴 글" sheetId="1" r:id="rId1"/>',
    )
    expect(zip.file('xl/worksheets/sheet2.xml')).toBeNull()
  })

  it('names only files that are in it, and every sheet once', async () => {
    const { zip, read } = await open(ALL)
    const names = Object.keys(zip.files).filter((name) => !name.endsWith('/'))
    const types = [...(await read('[Content_Types].xml')).matchAll(/PartName="\/([^"]+)"/g)]
    for (const [, part] of types) expect(names).toContain(part)
    const rels = [...(await read('xl/_rels/workbook.xml.rels')).matchAll(/Target="([^"]+)"/g)]
    expect(rels.map(([, target]) => `xl/${target}`).sort()).toEqual(
      names.filter((name) => /^xl\/(styles|worksheets)/.test(name)).sort(),
    )
    expect(await read('xl/workbook.xml')).toContain('<sheet name="표시와 메모" sheetId="2"')
    expect(await read('xl/worksheets/sheet2.xml')).toContain('인쇄 부수\n작년 500부')
  })

  it('is well formed, whatever was said', async () => {
    const odd = noteOf({
      turns: [spoken('t1', 'a', 0, 1_000, 'a < b & c > d _x0041_ \u0007 \ud83d\ude00 "x"')],
    })
    const { read } = await open(SPOKEN, odd)
    const sheet = await read('xl/worksheets/sheet1.xml')
    expect(sheet).toContain('a &lt; b &amp; c &gt; d _x005F_x0041_  \ud83d\ude00 &quot;x&quot;')
  })

  it('goes on in the next row where a cell would be too long', async () => {
    const long = `${'가나다라 '.repeat(8_000)}끝`
    const { read } = await open(SPOKEN, noteOf({ turns: [spoken('t1', 'a', 0, 1_000, long)] }))
    const cells = [
      ...(await read('xl/worksheets/sheet1.xml')).matchAll(
        /<c r="D\d+" s="4"[^>]*><is><t[^>]*>([^<]*)/g,
      ),
    ].map(([, text]) => text!)
    expect(cells).toHaveLength(2)
    expect(cells.every((text) => text.length <= 32_000)).toBe(true)
    expect(cells.join(' ')).toBe(long)
  })

  it('keeps to what a sheet may be called', async () => {
    const table = { ...LABELS.table, transcript: "'What/was [said]: all of it, word by word'" }
    const bytes = await noteToXlsx(note, { ...LABELS, table }, SPOKEN)
    const book = await (await JSZip.loadAsync(bytes)).file('xl/workbook.xml')!.async('string')
    expect(/sheet name="([^"]*)"/.exec(book)![1]).toBe('What was  said   all of it, wor')
  })

  it('begins on the right in Arabic and Hebrew', async () => {
    const views = async (labels: typeof LABELS) => {
      const zip = await JSZip.loadAsync(await noteToXlsx(note, labels, ALL))
      const sheets = await Promise.all(
        [1, 2].map((i) => zip.file(`xl/worksheets/sheet${i}.xml`)!.async('string')),
      )
      return sheets.map((sheet) => /<sheetView[^s>][^>]*>/.exec(sheet)![0])
    }
    expect(await views(LABELS)).toEqual([
      '<sheetView tabSelected="1" workbookViewId="0">',
      '<sheetView workbookViewId="0">',
    ])
    for (const [start, time] of [
      ['البداية', 'الوقت'],
      ['התחלה', 'זמן'],
    ] as const) {
      expect(await views({ ...LABELS, table: { ...LABELS.table, start, time } })).toEqual([
        '<sheetView rightToLeft="1" tabSelected="1" workbookViewId="0">',
        '<sheetView rightToLeft="1" workbookViewId="0">',
      ])
    }
  })

  it('is made on a phone that cannot compress as well', async () => {
    vi.stubGlobal('CompressionStream', undefined)
    try {
      const { read } = await open(ALL)
      expect(await read('xl/worksheets/sheet1.xml')).toContain('김하나')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
