import { describe, expect, it } from 'vitest'
import { StylesheetEditor } from '../src/gateway/xlsx-styles'
import { workbookStyleEditSchema } from '../src/shared/edit-schemas'

const original =
  `<border outline="0" diagonalDown='true' diagonalUp="1"><left style="thin"/>` +
  '<diagonal style="hair"><color theme="4"/></diagonal><vertical style="dotted"/></border>'
const styles =
  '<styleSheet><fonts count="1"><font/></fonts><fills count="1"><fill/></fills>' +
  `<borders count="2"><border/>${original}</borders>` +
  '<cellXfs count="2"><xf/><xf borderId="1" applyBorder="1"/></cellXfs></styleSheet>'

describe('diagonal border edits', () => {
  it('validates a stroke, a clear, and an omitted direction through the save schema', () => {
    const delta = {
      borderDiagonalDown: { style: 'dashed', color: '#123456' },
      borderDiagonalUp: null,
    }
    expect(workbookStyleEditSchema.parse(delta)).toEqual(delta)
    expect(workbookStyleEditSchema.parse({ borderDiagonalUp: null })).toEqual({
      borderDiagonalUp: null,
    })
    expect(workbookStyleEditSchema.safeParse({ borderDiagonalDown: true }).success).toBe(false)
    expect(
      workbookStyleEditSchema.safeParse({ borderDiagonalUp: { style: 'unknown' } }).success,
    ).toBe(false)
  })

  it('writes both flags and one shared stroke after the straight edges', () => {
    const editor = new StylesheetEditor(styles)
    const stroke = { style: 'dashed' as const, color: '#123456' }
    editor.resolveStyle(0, {
      borderBottom: { style: 'thin' },
      borderDiagonalUp: stroke,
      borderDiagonalDown: stroke,
    })
    expect(editor.serialize()).toContain(
      '<border diagonalDown="1" diagonalUp="1"><bottom style="thin"/>' +
        '<diagonal style="dashed"><color rgb="FF123456"/></diagonal></border>',
    )
  })

  it('clears each direction while preserving the other stroke and the original entry', () => {
    const editor = new StylesheetEditor(styles)
    expect(editor.serialize()).toBe(styles)
    const remaining = editor.resolveStyle(1, { borderDiagonalDown: null })
    editor.resolveStyle(remaining, { borderDiagonalUp: null })
    const xml = editor.serialize()
    expect(xml).toContain(original)
    expect(xml).toContain(
      '<border outline="0" diagonalUp="1"><left style="thin"/>' +
        '<diagonal style="hair"><color theme="4"/></diagonal><vertical style="dotted"/></border>',
    )
    expect(xml).toContain(
      '<border outline="0"><left style="thin"/><diagonal/><vertical style="dotted"/></border>',
    )
  })
})
