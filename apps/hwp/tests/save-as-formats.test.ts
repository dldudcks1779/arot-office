// Modified for arot-office from IeumOffice / GenOffice (Apache-2.0).
// @vitest-environment node
/**
 * Arot Office saves HWPX and offers PDF copies.
 */
import { describe, expect, it } from 'vitest'
import {
  saveAsDefaultPath,
  saveAsFilters,
  saveAsHwpxDefaultPath,
  saveAsHwpxFilters,
  saveAsTarget,
  type SaveAsLabelKey,
} from '../src/main/save-as-formats'

const label = (key: SaveAsLabelKey): string => key

describe('the filters', () => {
  it('Save As lists HWPX and PDF for either source format', () => {
    expect(saveAsFilters('hwp', true, label)).toEqual([
      { name: 'filterHwpx', extensions: ['hwpx'] },
      { name: 'filterPdf', extensions: ['pdf'] },
    ])
    expect(saveAsFilters('hwpx', true, label).map((f) => f.extensions)).toEqual([
      ['hwpx'],
      ['pdf'],
    ])
  })

  it('the first save of a new document offers only HWPX', () => {
    expect(saveAsFilters('hwpx', false, label).map((f) => f.extensions)).toEqual([
      ['hwpx'],
    ])
  })
})

describe('the suggestion', () => {
  it('drops .hwp/.hwpx only when PDF is offered', () => {
    expect(saveAsDefaultPath('C:/d/Report.hwp', true)).toBe('C:/d/Report')
    expect(saveAsDefaultPath('C:/d/Report.HWPX', true)).toBe('C:/d/Report')
    expect(saveAsDefaultPath('C:/d/Report.hwpx', false)).toBe('C:/d/Report.hwpx')
  })
})

describe('the answer', () => {
  it('a .pdf name picks the PDF copy, as typed', () => {
    expect(saveAsTarget('C:/d/a.pdf', 'hwp', true)).toEqual({ path: 'C:/d/a.pdf', kind: 'pdf' })
    expect(saveAsTarget('C:/d/a.PDF', 'hwpx', true)).toEqual({
      path: 'C:/d/a.PDF',
      kind: 'pdf',
    })
  })

  it('converts typed legacy extensions and bare names to HWPX', () => {
    expect(saveAsTarget('C:/d/a.hwpx', 'hwp', true)).toEqual({
      path: 'C:/d/a.hwpx',
      kind: 'hwpx',
    })
    expect(saveAsTarget('C:/d/a', 'hwpx', true)).toEqual({ path: 'C:/d/a.hwpx', kind: 'hwpx' })
    expect(saveAsTarget('C:/d/a', 'hwp', true)).toEqual({ path: 'C:/d/a.hwpx', kind: 'hwpx' })
    expect(saveAsTarget('C:/d/a.HWP', 'hwp', true)).toEqual({ path: 'C:/d/a.hwpx', kind: 'hwpx' })
  })

  it('without PDF offered a .pdf name is saved as a Hangul document', () => {
    expect(saveAsTarget('C:/d/a.pdf', 'hwp', false)).toEqual({
      path: 'C:/d/a.pdf.hwpx',
      kind: 'hwpx',
    })
  })
})

describe('the HWPX-only Save As path', () => {
  it('offers only HWPX and keeps the .hwpx extension in the default name', () => {
    expect(saveAsHwpxFilters(label)).toEqual([{ name: 'filterHwpx', extensions: ['hwpx'] }])
    expect(saveAsHwpxDefaultPath('/home/u/doc.hwp')).toBe('/home/u/doc.hwpx')
    expect(saveAsHwpxDefaultPath('/home/u/doc.HWPX')).toBe('/home/u/doc.hwpx')
    expect(saveAsHwpxDefaultPath('/home/u/doc')).toBe('/home/u/doc.hwpx')
  })
})
