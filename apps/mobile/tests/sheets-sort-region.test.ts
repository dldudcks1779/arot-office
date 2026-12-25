// [Sort A to Z] on the phone keeps rows whole: a tap on a column header or on
// one cell sorts the table around it, not that column alone.
import { describe, expect, it } from 'vitest'
import { boot, settle } from './helpers/sheetsToolbarBoot'

const STAFF = [
  ['번호', '이름', '점수'],
  [1, '박도윤', 65],
  [2, '김민준', 83],
  [3, '최지우', 97],
  [4, '이서연', 59],
]

async function sorted(
  rows: (string | number | null)[][],
  select: string,
  command = 'sort:asc',
  before?: (sheet: ReturnType<typeof boot>['sheet']) => void,
) {
  const app = boot()
  const last = String.fromCharCode(64 + rows[0]!.length)
  app.sheet.getRange(`A1:${last}${rows.length}`).setValues(rows as never)
  before?.(app.sheet)
  app.workbook.setActiveRange(app.sheet.getRange(select))
  app.messages.length = 0
  app.toolbar.run(command)
  await settle()
  const values = app.sheet.getRange(`A1:${last}${rows.length}`).getValues()
  const lastFormula = app.sheet.getRange(`${last}${rows.length}`).getFormula()
  const out = { values, lastFormula, messages: [...app.messages], executed: [...app.executed] }
  app.uninstall()
  app.univer.dispose()
  return out
}

const BY_NAME = [STAFF[0], STAFF[2], STAFF[1], STAFF[4], STAFF[3]]

describe('sorting on the phone', () => {
  it.each([
    ['one cell', 'B3'],
    ['a whole column', 'B1:B20'],
    ['part of a column', 'B2:B4'],
  ])('sorts whole rows below the header from %s', async (_name, select) => {
    expect((await sorted(STAFF, select)).values).toEqual(BY_NAME)
  })

  it('sorts down by the tapped column', async () => {
    const { values } = await sorted(STAFF, 'C2', 'sort:desc')
    expect(values.map((row) => row[2])).toEqual(['점수', 97, 83, 65, 59])
    expect(values[1]).toEqual(STAFF[3])
  })

  it('leaves the total row at the bottom with its formula', async () => {
    const { values, lastFormula } = await sorted(
      [...STAFF, [null, '평균', null]],
      'B2',
      'sort:asc',
      (sheet) => sheet.getRange('C6').setValue({ f: '=AVERAGE(C2:C5)' }),
    )
    expect(values.slice(0, 5)).toEqual(BY_NAME)
    expect(values[5]![1]).toBe('평균')
    expect(lastFormula).toBe('=AVERAGE(C2:C5)')
  })

  it('leaves a merged title above the table', async () => {
    const { values } = await sorted(
      [['직원 명단', null, null], ...STAFF],
      'B4',
      'sort:asc',
      (sheet) => sheet.getRange('A1:C1').merge(),
    )
    expect(values[0]![0]).toBe('직원 명단')
    expect(values.slice(1)).toEqual(BY_NAME)
  })

  it('knows an all-text header by its look', async () => {
    const rows = [
      ['이름', '부서'],
      ['박도윤', '재무팀'],
      ['김민준', '교육팀'],
    ]
    const bold = await sorted(rows, 'A2', 'sort:asc', (sheet) =>
      sheet.getRange('A1:B1').setFontWeight('bold'),
    )
    expect(bold.values).toEqual([rows[0], rows[2], rows[1]])
  })

  it('sorts a selection of several columns as it is', async () => {
    const { values } = await sorted(STAFF, 'B1:C5')
    expect(values.map((row) => row[0])).toEqual(['번호', 1, 2, 3, 4])
    expect(values.map((row) => row[1])).toEqual(['이름', '김민준', '박도윤', '이서연', '최지우'])
  })

  it('changes nothing and says what to select when rows are merged or missing', async () => {
    const merged = await sorted(STAFF, 'B2', 'sort:asc', (sheet) => sheet.getRange('A3:A4').merge())
    expect(merged.executed).not.toContain('sheet.command.sort-range')
    expect(merged.messages).toHaveLength(1)
    const empty = await sorted(STAFF, 'E9')
    expect(empty.values).toEqual(STAFF)
    expect(empty.executed).not.toContain('sheet.command.sort-range')
    expect(empty.messages).toHaveLength(1)
  })
})
