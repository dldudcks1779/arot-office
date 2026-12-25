import { LocaleType, LogLevel, Univer, UniverInstanceType } from '@univerjs/core'
import { FUniver } from '@univerjs/core/facade'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import '@univerjs/sheets-formula/facade'
import { describe, expect, it, vi } from 'vitest'

import { localTodayFunction, waitForOpeningToday } from '../src/renderer/local-today'

describe('TODAY', () => {
  it.each([
    ['2026-12-02T22:10:00Z', 3, 46359, true],
    ['2026-12-03T01:10:00Z', 2, 46358, false],
  ])('uses the local calendar day at %s', async (utc, localDay, serial, installsLater) => {
    const now = new Date(utc)
    vi.spyOn(now, 'getFullYear').mockReturnValue(2026)
    vi.spyOn(now, 'getMonth').mockReturnValue(11)
    vi.spyOn(now, 'getDate').mockReturnValue(localDay)
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => setTimeout(callback, 0))
    vi.stubGlobal(
      'Date',
      new Proxy(Date, {
        construct: (target, args) => (args.length === 0 ? now : Reflect.construct(target, args)),
      }),
    )
    const univer = new Univer({ locale: LocaleType.EN_US, locales: {}, logLevel: LogLevel.ERROR })
    const cached = [
      { f: '=TODAY()', v: serial - 1 },
      { f: '=A1+1', v: serial },
      { f: '=INT(NOW())', v: serial - 1 },
    ]
    try {
      univer.registerPlugin(UniverFormulaEnginePlugin, { function: [localTodayFunction] })
      univer.registerPlugin(UniverSheetsPlugin)
      univer.registerPlugin(UniverSheetsFormulaPlugin)
      univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
        id: 'wb',
        sheetOrder: ['s1'],
        sheets: {
          s1: {
            id: 's1',
            name: 'Sheet1',
            rowCount: 10,
            columnCount: 10,
            cellData: installsLater ? {} : { 0: { ...cached } },
          },
        },
      })
      const api = FUniver.newAPI(univer)
      const sheet = api.getActiveWorkbook()!.getActiveSheet()
      const formula = api.getFormula()
      let cellsArrived: () => void = () => undefined
      const pendingCells = installsLater
        ? new Promise<void>((resolve) => {
            cellsArrived = resolve
          })
        : undefined
      let opened = false
      const opening = waitForOpeningToday(formula, sheet, pendingCells).then(() => {
        opened = true
      })
      if (pendingCells) {
        await Promise.resolve()
        expect(opened).toBe(false)
        sheet.getRange('A1:C1').setValues([cached])
        cellsArrived()
      }
      formula.executeCalculation()
      await opening
      expect(sheet.getRange('A1:C1').getRawValues()).toEqual([[serial, serial + 1, serial]])
    } finally {
      univer.dispose()
      vi.unstubAllGlobals()
    }
  })
})
