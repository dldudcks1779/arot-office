import { IEditorBridgeService } from '@univerjs/sheets-ui'
import { expect, it, vi } from 'vitest'
import { installFormulaBarSync } from '../src/renderer/editors/sheets/grid/formulaBarSync'
import { boot, settle } from './helpers/sheetsToolbarBoot'

it('refreshes the selected cell after sorting and filtering without interrupting editing', async () => {
  const { runtime, workbook, sheet, toolbar, uninstall, univer } = boot()
  let editing = false
  let displayed: unknown = 30
  const refreshEditCellState = vi.fn(() => {
    displayed = sheet.getRange('B2').getValue()
  })
  univer.__getInjector().add([
    IEditorBridgeService,
    {
      useValue: {
        isVisible: () => ({ visible: editing }),
        getEditLocation: () => ({
          unitId: workbook.getId(),
          sheetId: sheet.getSheetId(),
          row: 1,
          column: 1,
        }),
        refreshEditCellState,
      } as unknown as IEditorBridgeService,
    },
  ])
  const sync = installFormulaBarSync(runtime)
  try {
    const range = sheet.getRange('A1:C4')
    range.setValues([
      ['Region', 'Units', 'Item'],
      ['North', 30, 'Pear'],
      ['South', 10, 'Apple'],
      ['North', 50, 'Plum'],
    ])
    const filter = range.createFilter()!
    refreshEditCellState.mockClear()
    filter.setColumnFilterCriteria(0, { colId: 0, filters: { filters: ['North'] } })
    expect(refreshEditCellState).toHaveBeenCalledTimes(1)
    expect(displayed).toBe(30)

    workbook.setActiveRange(sheet.getRange('B2:C4'))
    toolbar.run('sort:desc')
    await settle()
    expect(sheet.getRange('B2').getValue()).toBe(50)
    expect(displayed).toBe(50)

    editing = true
    refreshEditCellState.mockClear()
    filter.removeColumnFilterCriteria(0)
    expect(refreshEditCellState).not.toHaveBeenCalled()

    editing = false
    sync.dispose()
    filter.setColumnFilterCriteria(0, { colId: 0, filters: { filters: ['North'] } })
    expect(refreshEditCellState).not.toHaveBeenCalled()
  } finally {
    sync.dispose()
    uninstall()
    univer.dispose()
  }
}, 120_000)
