import type { ICellData, Workbook } from '@univerjs/core'
import type { IFindMatch } from '@univerjs/find-replace'
import { describe, expect, it } from 'vitest'
import { buildFindAllRows } from '../src/renderer/find-replace-session'

function content(cell: ICellData, matchedText?: string) {
  const workbook = {
    getUnitId: () => 'wb',
    getSheetBySheetId: () => ({ getName: () => 'Data', getCellRaw: () => cell }),
  } as unknown as Workbook
  const match = {
    unitId: 'wb',
    range: { subUnitId: 's1', range: { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 } },
    ...(matchedText === undefined ? {} : { matchedText }),
  } as unknown as IFindMatch
  return buildFindAllRows([match], workbook, 10).rows[0]?.content
}

describe('Find All rich-text result content', () => {
  it.each([null, 'stale cached text'])('shows the rich-text body instead of raw value %s', (v) => {
    const cell = { v, p: { body: { dataStream: 'First\rSecond\r\n' } } } as ICellData
    expect(content(cell)).toBe('First\rSecond')
  })
  it('still prefers text supplied by an out-of-window match', () => {
    expect(content({ p: { body: { dataStream: 'Body\r\n' } } } as ICellData, 'Indexed text')).toBe(
      'Indexed text',
    )
  })
  it('retains numeric values and uncached formula fallback', () => {
    expect(content({ v: 42 })).toBe('42')
    expect(content({ v: null, f: '=A1*2' })).toBe('=A1*2')
  })
})
