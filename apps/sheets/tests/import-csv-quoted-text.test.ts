import { CellValueType } from '@univerjs/core'
import { describe, expect, it } from 'vitest'
import { importCsvText, type DataToolsContext } from '../src/renderer/data-tools-actions'

function imported(text: string) {
  let values: { v: string | number; t?: number }[][] = []
  const worksheet = {
    getRange: () => ({
      setValues: (next: typeof values) => {
        values = next
      },
    }),
  }
  const workbook = {
    getActiveSheet: () => worksheet,
    getActiveRange: () => ({ getRow: () => 0, getColumn: () => 0 }),
  }
  const context = {
    univerRef: { current: { univerAPI: { getActiveWorkbook: () => workbook } } },
    setMessage: () => {},
  } as unknown as DataToolsContext
  importCsvText(context, text)
  return values
}

describe('CSV import constant-text formula notation', () => {
  it.each(['00123', '1234567890123456789', 'a"b', ''])(
    'imports %s as explicitly typed text',
    (text) => {
      const formula = `="${text.replaceAll('"', '""')}"`
      const csvCell = `"${formula.replaceAll('"', '""')}"`
      const values = imported(`code,value\n${csvCell},3\n`)
      expect(values[1]?.[0]).toEqual({ v: text, t: CellValueType.STRING })
      expect(values[1]?.[1]).toEqual({ v: 3 })
    },
  )
  it('retains ordinary numeric and nonconstant formula-looking cells', () => {
    expect(
      imported('name,value\nItem,3\n=SUM(A1:A2),4\n').map((row) => row.map((cell) => cell.v)),
    ).toEqual([
      ['name', 'value'],
      ['Item', 3],
      ['=SUM(A1:A2)', 4],
    ])
  })
})
