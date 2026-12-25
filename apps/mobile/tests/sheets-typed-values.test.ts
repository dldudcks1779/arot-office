// What a typed text becomes: the value and the format the save request carries, by the cell editor's
// own way out of a cell, on the phone's grid and on the desktop's plugins next to it.
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { WorkbookFile } from '../../sheets/src/shared/desktop-api'
import { getLang, setModuleLang } from '../../sheets/src/renderer/i18n/locale'
import { bootGrid, type GridKind } from './helpers/sheetsGridBoot'
import { boot } from './helpers/sheetsToolbarBoot'
import { TYPED } from './helpers/sheetsTypedValues'

type Grid = Awaited<ReturnType<typeof bootGrid>>

const TIMEOUT = 180_000

function bigFile(): WorkbookFile {
  const { state, univer } = boot()
  const file = structuredClone(state.file)
  univer.dispose()
  return { ...file, sheets: [{ ...file.sheets[0]!, rowCount: 200 }] }
}

/** The value and number format saved for a cell. */
function saved(grid: Grid, row: number, column = 0) {
  const edit = grid.saved(row, column)
  if (!edit) return null
  const numberFormat = edit.style?.numberFormat
  return {
    value: edit.value,
    ...(edit.formula === undefined ? {} : { formula: edit.formula }),
    ...(numberFormat === undefined ? {} : { numberFormat }),
  }
}

const undo = async (grid: Grid) => void (await grid.runtime.univerAPI.undo())
const redo = async (grid: Grid) => void (await grid.runtime.univerAPI.redo())
const paste = async (grid: Grid, row: number, html: string | undefined, text: string) => {
  grid.sheet.setActiveRange(grid.sheet.getRange(row, 0))
  await grid.injector.get(ISheetClipboardService).legacyPaste(html, text)
}
const formatted = (pattern: string, text: string) => async (grid: Grid, row: number) => {
  grid.sheet.getRange(row, 0).setNumberFormat(pattern)
  await grid.type(row, 0, text)
}

type Scenario = readonly [
  name: string,
  run: (grid: Grid, row: number) => Promise<unknown>,
  expected: readonly unknown[],
]

/** What the first cells of the row (and of the rows below it, when there are more) are saved as. */
const SCENARIOS: readonly Scenario[] = [
  [
    'a number over a number',
    async (grid, row) => {
      grid.sheet.getRange(row, 0).setValue(5)
      await grid.type(row, 0, '77')
    },
    [{ value: 77 }],
  ],
  [
    'a number over a text',
    async (grid, row) => {
      grid.sheet.getRange(row, 0).setValue('abc')
      await grid.type(row, 0, '12')
    },
    [{ value: 12 }],
  ],
  [
    'a number over a forced text',
    async (grid, row) => {
      await grid.type(row, 0, "'007")
      await grid.type(row, 0, '12')
    },
    [{ value: 12 }],
  ],
  [
    'a number over a formula',
    async (grid, row) => {
      grid.sheet.getRange(row, 0).setValue('=1+2')
      await grid.type(row, 0, '12')
    },
    [{ value: 12 }],
  ],
  ['a number in a text cell', formatted('@', '012'), [{ value: '012', numberFormat: '@' }]],
  ['a percentage in a text cell', formatted('@', '12%'), [{ value: '12%', numberFormat: '@' }]],
  [
    'a date in a text cell',
    formatted('@', '2026-12-02'),
    [{ value: '2026-12-02', numberFormat: '@' }],
  ],
  ['a number in a percent cell', formatted('0%', '12'), [{ value: 12, numberFormat: '0%' }]],
  [
    'another currency in a currency cell',
    formatted('₩#,##0', '$12'),
    [{ value: 12, numberFormat: '₩#,##0' }],
  ],
  [
    'another date form in a date cell',
    formatted('yyyy-mm-dd', '2026/12/02'),
    [{ value: 46358, numberFormat: 'yyyy-mm-dd' }],
  ],
  [
    'an undone number',
    async (grid, row) => {
      grid.sheet.getRange(row, 0).setValue(5)
      await grid.type(row, 0, '77')
      await undo(grid)
    },
    [{ value: 5 }],
  ],
  [
    'an undone percentage',
    async (grid, row) => {
      await grid.type(row, 0, '12%')
      await undo(grid)
    },
    [null],
  ],
  [
    'a percentage undone and redone',
    async (grid, row) => {
      await grid.type(row, 0, '12%')
      await undo(grid)
      await redo(grid)
    },
    [{ value: 0.12, numberFormat: '0%' }],
  ],
  [
    'a Korean date',
    async (grid, row) => {
      const lang = getLang()
      setModuleLang('ko')
      await grid.type(row, 0, '2026년 12월 2일')
      setModuleLang(lang)
    },
    [{ value: 46358, numberFormat: 'm/d/yyyy' }],
  ],
  // the desktop too saves one plain number pasted alone as a text
  ['one plain number pasted', (grid, row) => paste(grid, row, undefined, '12'), [{ value: '12' }]],
  [
    'one plain percentage pasted',
    (grid, row) => paste(grid, row, undefined, '12%'),
    [{ value: 0.12, numberFormat: '0%' }],
  ],
  [
    'cells pasted as plain text',
    (grid, row) => paste(grid, row, undefined, '12\t1,234\t007\tabc'),
    [
      { value: 12, numberFormat: 'General' },
      { value: 1234, numberFormat: '#,##0' },
      { value: 7, numberFormat: 'General' },
      { value: 'abc', numberFormat: 'General' },
    ],
  ],
  [
    'cells pasted from another app',
    (grid, row) => paste(grid, row, '<table><tr><td>12</td><td>12%</td></tr></table>', '12\t12%'),
    [
      { value: 12, numberFormat: 'General' },
      { value: 0.12, numberFormat: '0%' },
    ],
  ],
  [
    'typed numbers filled to the right',
    async (grid, row) => {
      await grid.type(row, 0, '12')
      await grid.type(row, 1, '13')
      const range = (columns: number) => grid.sheet.getRange(row, 0, 1, columns)
      await range(2).autoFill(range(4))
    },
    [{ value: 12 }, { value: 13 }, { value: 14 }, { value: 15 }],
  ],
  [
    'values set by a command after a typed percentage',
    async (grid, row) => {
      await grid.type(row, 0, '50%')
      grid.sheet.getRange(row, 1, 1, 2).setValues([[12, 'x']])
    },
    [{ value: 0.5, numberFormat: '0%' }, { value: 12 }, { value: 'x' }],
  ],
]

describe.each(['pc', 'phone'] satisfies GridKind[])('on the %s grid', (kind) => {
  let grid: Grid
  beforeAll(async () => {
    grid = await bootGrid(kind, bigFile())
  }, TIMEOUT)
  afterAll(() => grid?.dispose())

  it.each(TYPED.map((one, index) => ({ ...one, row: index })))(
    '$text is saved as $value',
    async ({ text, row, ...expected }) => {
      await grid.type(row, 0, text)
      const { value, ...rest } = saved(grid, row)!
      const { value: wanted, ...wantedRest } = expected
      expect(typeof value).toBe(typeof wanted)
      if (typeof wanted === 'number') expect(value).toBeCloseTo(wanted, 9)
      else expect(value).toBe(wanted)
      expect(rest).toEqual(wantedRest)
    },
    TIMEOUT,
  )

  it.each(SCENARIOS.map(([name, run, expected], index) => ({ name, run, expected, index })))(
    'saves $name as the desktop does',
    async ({ run, expected, index }) => {
      const row = 100 + index
      await run(grid, row)
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(expected.map((_, column) => saved(grid, row, column))).toEqual(expected)
    },
    TIMEOUT,
  )

  it('shows the number, not its format, when a formatted number is edited again', async () => {
    await grid.type(199, 0, '1,234')
    const { SheetInterceptorService, BEFORE_CELL_EDIT } = await import('@univerjs/sheets')
    const worksheet = grid.sheet.getSheet()
    const workbook = worksheet && grid.workbook.getWorkbook()
    const edited = grid.injector
      .get(SheetInterceptorService)
      .writeCellInterceptor.fetchThroughInterceptors(BEFORE_CELL_EDIT)(worksheet.getCell(199, 0), {
      row: 199,
      col: 0,
      unitId: grid.workbook.getId(),
      subUnitId: grid.sheetId,
      workbook,
      worksheet,
    } as never)
    expect(edited?.v).toBe(1234)
  })
})
