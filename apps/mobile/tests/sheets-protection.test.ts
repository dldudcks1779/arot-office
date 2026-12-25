// Sheet protection on the phone's whole grid, by the desktop's rules: the cell editor, the commands of
// the toolbar and menus, every way to paste, and the AI's edits.
import type { IRange } from '@univerjs/core'
import { SetRangeValuesCommand } from '@univerjs/sheets'
import { CutCommand } from '@univerjs/ui'
import { afterEach, describe, expect, it } from 'vitest'
import { workbookOperationSchema } from '@genoffice/xlsx-gateway/domain/workbook-dsl'
import { recordTableAdd } from '../../sheets/src/renderer/edit-journal'
import { t } from '../../sheets/src/renderer/i18n/locale'
import { commandGuardKind, fileSheetProtection } from '../../sheets/src/renderer/sheet-protection'
import { closeGrids, openGrid } from './helpers/sheetsPhoneGrid'

const TIMEOUT = 120_000
afterEach(closeGrids)

const at = (startRow: number, startColumn: number, endRow = startRow, endColumn = startColumn) =>
  ({ startRow, startColumn, endRow, endColumn }) satisfies IRange

describe('a protected sheet', () => {
  it(
    'does not open the cell editor on a locked cell, and says why',
    async () => {
      const app = await openGrid({ protect: true })
      expect(app.opens(0, 0)).toBe(false)
      expect(app.notices).toEqual([t('appProtectedCellBlocked')])
      expect(app.opens(2, 1)).toBe(true)
    },
    TIMEOUT,
  )

  it(
    'refuses a value for a locked cell, and takes one in an allowed range or an unlocked cell',
    async () => {
      const app = await openGrid({ protect: true })
      await app.type(0, 0, '12')
      app.sheet.getRange('A2').setValue(5)
      expect(app.edits()).toEqual([])
      expect(app.value(1, 0)).toBeUndefined()
      expect(new Set(app.notices)).toEqual(new Set([t('appProtectedCellBlocked')]))
      app.notices.length = 0
      await app.type(2, 1, '12')
      await app.type(0, 3, '7')
      app.sheet.getRange('B4').setValue(5)
      expect(app.notices).toEqual([])
      expect(app.edits().map(({ row, column, value }) => [row, column, value])).toEqual([
        [2, 1, 12],
        [0, 3, 7],
        [3, 1, 5],
      ])
    },
    TIMEOUT,
  )

  it(
    'judges a paste by the cells it lands on',
    async () => {
      const app = await openGrid({ protect: true })
      app.select('A1')
      await app.paste('12')
      // B4 may be edited; B5, which the second line lands on, may not
      app.select('B4')
      await app.paste('1\n2')
      app.select('B4')
      await app.paste('1\t2', '<table><tr><td>1</td><td>2</td></tr></table>')
      expect(app.edits()).toEqual([])
      expect(app.notices).toEqual(Array(3).fill(t('appProtectedCellBlocked')))
      app.notices.length = 0
      app.select('B3')
      await app.paste('1\n2')
      expect(app.notices).toEqual([])
      expect(app.edits().map(({ row, column, value }) => [row, column, value])).toEqual([
        [2, 1, 1],
        [3, 1, 2],
      ])
    },
    TIMEOUT,
  )

  it(
    'refuses clearing, filling, cutting and what the sheet does not allow',
    async () => {
      const app = await openGrid({ protect: true })
      app.select('A1')
      await app.run('sheet.command.clear-selection-content')
      await app.run(CutCommand.id)
      await app.run('sheet.command.auto-fill', {
        sourceRange: at(2, 1),
        targetRange: at(2, 1, 5, 1),
      })
      await app.run('sheet.command.set-range-bold', { value: 1 })
      await app.run('sheet.command.numfmt.set.numfmt', {
        values: [{ row: 0, col: 0, pattern: '0%' }],
      })
      await app.run('sheet.command.insert-row', { range: at(0, 0, 0, 7), direction: 1 })
      expect(app.notices).toHaveLength(6)
      expect(app.edits()).toEqual([])
      expect(app.state.editJournal.structuralOps.size).toBe(0)
    },
    TIMEOUT,
  )

  it(
    'takes what its own flags allow',
    async () => {
      const app = await openGrid({ protect: true })
      const protection = app.state.sheetProtections.get('sheet-1')!
      app.state.sheetProtections.set('sheet-1', {
        ...protection,
        allow: { ...protection.allow, formatCells: true },
      })
      app.select('A1')
      await app.run('sheet.command.numfmt.set.numfmt', {
        values: [{ row: 0, col: 0, pattern: '0%' }],
      })
      expect(app.notices).toEqual([])
      expect(app.edits()[0]?.style?.numberFormat).toBe('0%')
    },
    TIMEOUT,
  )

  it(
    'refuses edits until it is known whether the sheet is protected',
    async () => {
      const app = await openGrid({ protect: 'unknown' })
      await app.type(0, 0, '12')
      expect(app.edits()).toEqual([])
      expect(app.notices).toEqual([t('appProtectionNeedsIndexed')])
    },
    TIMEOUT,
  )

  it(
    'has no notice of its own in view mode, where nothing is edited',
    async () => {
      const app = await openGrid({ protect: true, view: true })
      await new Promise((resolve) => setTimeout(resolve, 50))
      app.run(SetRangeValuesCommand.id, { range: at(0, 0), value: { v: 1 } })
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(app.notices).toEqual([])
      expect(app.edits()).toEqual([])
    },
    TIMEOUT,
  )

  it(
    'leaves a sheet that is not protected alone',
    async () => {
      const app = await openGrid({ protect: false })
      await app.type(0, 0, '12')
      app.select('A2')
      await app.paste('1\n2')
      expect(app.notices).toEqual([])
      expect(app.edits()).toHaveLength(3)
    },
    TIMEOUT,
  )

  it.each([
    ['a cell', { op: 'set_cell', address: 'A1', value: 42 }],
    ['cleared cells', { op: 'clear_range', range: 'A1:B4' }],
    ['a fill', { op: 'fill_range', source: 'B3', target: 'B3:B6' }],
    [
      'a copy that reaches further than its target',
      { op: 'copy_range', source: 'D1:D2', target: 'B4' },
    ],
    ['a move out of locked cells', { op: 'move_range', source: 'A1', target: 'B3' }],
    ['a format', { op: 'format_range', range: 'B3', format: { bold: true } }],
    ['a new row', { op: 'insert_rows', row: 2, count: 1 }],
    [
      'a conditional format',
      {
        op: 'add_conditional_format',
        range: 'B3:B4',
        rule: {
          kind: 'number',
          operator: 'greaterThan',
          value: 10,
          format: { fillColor: '#FFC7CE' },
        },
      },
    ],
    ['clearing conditional formats', { op: 'clear_conditional_formats' }],
  ])(
    'refuses the AI %s, and tells it so',
    async (_name, op) => {
      const app = await openGrid({ protect: true })
      const answer = await app.ask({ sheetId: 'sheet-1', ...op })
      expect(answer.isError).toBe(true)
      expect(answer.output).toContain('UNCHANGED')
      expect(
        [t('appProtectedCellBlocked'), t('appProtectedSheetCommandBlocked')].some((reason) =>
          answer.output.includes(reason),
        ),
      ).toBe(true)
      expect(app.edits()).toEqual([])
      expect(app.state.editJournal.structuralOps.size).toBe(0)
    },
    TIMEOUT,
  )

  it(
    'takes what the AI writes in an allowed range',
    async () => {
      const app = await openGrid({ protect: true })
      const answer = await app.ask({ op: 'set_cell', sheetId: 'sheet-1', address: 'B3', value: 42 })
      expect(answer.mutated).toBe(true)
      expect(app.value(2, 1)).toBe(42)
    },
    TIMEOUT,
  )

  it.each([
    ['add_table_row', { tableName: 'T', count: 2 }],
    ['delete_table_row', { tableName: 'T', row: 1, count: 1 }],
    ['add_table_column', { tableName: 'T', columnName: 'C' }],
    ['delete_table_column', { tableName: 'T', column: 1, count: 1 }],
  ])(
    'keeps the cells and the range of a table from the AI (%s)',
    async (op, params) => {
      const app = await openGrid({ protect: false })
      for (const [a1, text] of [
        ['A1', 'a'],
        ['B1', 'b'],
        ['A2', 'x'],
        ['A3', 'y'],
      ]) {
        app.sheet.getRange(a1!).setValue(text!)
      }
      recordTableAdd(app.state.editJournal, {
        sheetId: 'sheet-1',
        area: { startRow: 0, startColumn: 0, endRow: 2, endColumn: 1 },
        name: 'T',
        columnNames: ['a', 'b'],
        bandedRows: true,
      })
      app.state.sheetProtections.set(
        'sheet-1',
        fileSheetProtection({ protected: true, hasPassword: false }),
      )
      const before = [structuredClone(app.state.editJournal.tableAdds), app.edits()]
      const operation = { op, sheetId: 'sheet-1', ...params }
      const answer = await app.ask(operation)
      expect(answer.output).toContain(t('appProtectedSheetCommandBlocked'))
      expect(answer.isError).toBe(true)
      expect([app.state.editJournal.tableAdds, app.edits()]).toEqual(before)
      expect(app.state.editJournal.structuralOps.size).toBe(0)
      // and it is made where the sheet allows it and the cells are not locked
      const protection = app.state.sheetProtections.get('sheet-1')!
      const allow = { ...protection.allow }
      for (const key of ['insertRows', 'insertColumns', 'deleteRows', 'deleteColumns'] as const) {
        allow[key] = true
      }
      app.state.sheetProtections.set('sheet-1', { ...protection, allow })
      const allowed = await app.ask(operation)
      if (op === 'add_table_column') {
        // the header of the new column is locked
        expect(allowed.output).toContain(t('appProtectedCellBlocked'))
        expect(app.state.editJournal.tableAdds).toEqual(before[0])
      } else {
        expect(allowed.mutated).toBe(true)
        expect(app.state.editJournal.tableAdds).not.toEqual(before[0])
      }
    },
    TIMEOUT,
  )

  it('judges every operation there is, or says why not', async () => {
    const { OP_COMMANDS, LISTED_OPS, UNJUDGED_OPS } =
      await import('../src/renderer/editors/sheets/ai/protectedPlan')
    const { PHONE_UNAVAILABLE_OPS } = await import('../src/renderer/editors/sheets/ai/phoneLimits')
    const lists = [
      Object.keys(OP_COMMANDS),
      [...LISTED_OPS],
      [...UNJUDGED_OPS],
      [...PHONE_UNAVAILABLE_OPS],
    ].flat()
    const all = workbookOperationSchema.options.map((option) => option.shape.op.value as string)
    expect(all.length).toBeGreaterThan(50)
    expect([...lists].sort()).toEqual([...all].sort())
  })

  it('knows every command it stands for', async () => {
    const { OP_COMMANDS } = await import('../src/renderer/editors/sheets/ai/protectedPlan')
    const { COMMAND_ALIASES } = await import('../src/renderer/editors/sheets/grid/protectionGuard')
    for (const id of [...Object.values(OP_COMMANDS).flat(), ...COMMAND_ALIASES.values()]) {
      expect(commandGuardKind(id), id).toBeDefined()
    }
    // an alias is for a command the guard does not know by its own id
    for (const id of COMMAND_ALIASES.keys()) expect(commandGuardKind(id), id).toBeUndefined()
  })
})
