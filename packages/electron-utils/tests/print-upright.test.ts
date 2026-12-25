import { describe, expect, it } from 'vitest'
import { uprightPageRules, uprightPaper, uprightPaperPt } from '../src/print-upright'

describe('a sheet sent straight to a printer', () => {
  it('keeps an upright sheet as it is, its box a hair short of the paper', () => {
    expect(
      uprightPageRules({
        page: 'p1',
        paper: '.paper-p1',
        sheet: '.p1',
        width: 8.27,
        height: 11.69,
        unit: 'in',
      }),
    ).toEqual([
      '@page p1 { size: 8.27in 11.69in; margin: 0; }',
      '.paper-p1 { page: p1; position: relative; overflow: hidden; width: 8.27in; height: 11.68in; }',
      '.p1 { width: 8.27in; height: 11.69in; }',
    ])
  })

  it('turns a wide sheet clockwise onto upright paper', () => {
    const [page, box, sheet] = uprightPageRules({
      page: 'p1',
      paper: '.paper-p1',
      sheet: '.p1',
      width: 297,
      height: 210,
      unit: 'mm',
    })
    expect(page).toBe('@page p1 { size: 210mm 297mm; margin: 0; }')
    expect(box).toContain('width: 210mm; height: 296.75mm;')
    expect(sheet).toBe(
      '.p1 { width: 297mm; height: 210mm; position: absolute; top: 0; left: 210mm; ' +
        'transform-origin: 0 0; transform: rotate(90deg); }',
    )
    expect(uprightPaper({ width: 297, height: 210 }).turned).toBe(true)
  })

  it('tells the printer the upright paper in points', () => {
    const paper = uprightPaperPt({ width: 297, height: 210 }, 'mm')
    expect(paper.widthPt).toBeCloseTo(595.28, 2)
    expect(paper.heightPt).toBeCloseTo(841.89, 2)
    expect(uprightPaperPt({ width: 8.5, height: 11 }, 'in')).toEqual({
      widthPt: 612,
      heightPt: 792,
    })
  })
})
