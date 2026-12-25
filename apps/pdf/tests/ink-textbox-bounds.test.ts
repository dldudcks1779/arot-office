/**
 * Where annotation text boxes may be (spec S9): a new box wraps at the page edge, a dragged
 * one stays on the page, a saved one on its side is written upright at the width of its lines,
 * and pasted spaces the fonts lack become plain ones. The phone and the PC share these rules.
 */
import { describe, expect, it } from 'vitest'
import {
  buildFreeText,
  freeTextBox,
  freeTextRoom,
  freeTextViewBox,
  newFreeTextBox,
  plainFreeText,
} from '../src/renderer/ink/ink-text'
import {
  boxShiftInPage,
  editTextBoxOps,
  moveTextBoxOps,
  textBoxEditView,
  uprightRect,
  type TextBoxItem,
} from '../src/renderer/ink/ink-textbox'
import { geomDispSize, type PageGeom } from '../src/shared/page-geom'

const measure = (s: string) => s.length * 6
const page = (rot = 0, over: Partial<PageGeom> = {}): PageGeom => ({
  pw: 400,
  ph: 500,
  rot,
  ...over,
})
const pending = (rect: [number, number, number, number]): TextBoxItem => ({
  key: 'Pa',
  pageIndex: 0,
  source: { kind: 'pending', id: 'a' },
  rect,
  text: 'hi',
  style: { font: 'arial', fontSize: 10, bold: false, color: [0, 0, 0] },
  drawnByLayer: false,
})

const inside = (rect: readonly number[], geom: PageGeom) => {
  const b = freeTextViewBox(rect, geom)
  const { width, height } = geomDispSize(geom)
  return b.x > -1e-6 && b.y > -1e-6 && b.x + b.w < width + 1e-6 && b.y + b.h < height + 1e-6
}

describe('a new box', () => {
  const box = (text: string, at: [number, number], geom: PageGeom, width?: number) =>
    newFreeTextBox({ at, text, fontSize: 10, measure, geom, ...(width ? { width } : {}) })

  it('is the fitted box while it has room', () => {
    const geom = page()
    expect(box('abcde\nab', [200, 300], geom)).toEqual({
      rect: freeTextBox({ at: [200, 300], lineWidths: [30, 12], fontSize: 10, geom }),
      wraps: false,
    })
  })

  it.each([0, 90, 180, 270])('wraps at the shown right edge of a page turned by %i', (rot) => {
    const geom = page(rot, { x0: 20, y0: 30 })
    const { width } = geomDispSize(geom)
    const { rect, wraps } = box('word '.repeat(30), [200, 100], geom)
    expect(wraps).toBe(true)
    const shown = freeTextViewBox(rect, geom)
    expect(shown.x).toBeCloseTo(200)
    expect(shown.y).toBeCloseTo(100)
    expect(shown.x + shown.w).toBeCloseTo(width)
    expect(shown.h).toBeGreaterThan(3 * 12)
  })

  it('counts the room in points on a page with a user unit', () => {
    const geom = page(0, { userUnit: 2 })
    expect(freeTextRoom(200, geom)).toBe(100)
    const { rect } = box('word '.repeat(30), [200, 100], geom)
    expect(freeTextViewBox(rect, geom).widthPt).toBeCloseTo(100)
  })

  it('started in the bottom right corner fits on the page', () => {
    const geom = page()
    for (const text of ['ab', 'word '.repeat(30), 'a\nb\nc\nd'])
      expect(inside(box(text, [398, 499], geom).rect, geom)).toBe(true)
  })

  it('keeps a width the person set', () => {
    const geom = page()
    const { rect, wraps } = box('abcde abcde abcde', [200, 300], geom, 40)
    expect(wraps).toBe(true)
    expect(rect[2] - rect[0]).toBeCloseTo(40)
    expect(rect[3] - rect[1]).toBeCloseTo(3 * 12 + 4)
  })
})

describe('a dragged box', () => {
  const rect: [number, number, number, number] = [100, 100, 180, 140]

  it('moves by the drag while it stays on the page', () => {
    expect(boxShiftInPage(rect, 20, -30, page())).toEqual({ dx: 20, dy: -30 })
    expect(moveTextBoxOps(pending(rect), 20, -30, page())).toEqual(
      moveTextBoxOps(pending(rect), 20, -30),
    )
  })

  it.each([0, 90, 180, 270])('stops at every edge of a page turned by %i', (rot) => {
    const geom = page(rot, { x0: 20, y0: 30 })
    for (const [dx, dy] of [
      [900, 900],
      [-900, 900],
      [900, -900],
      [-900, -900],
    ] as const) {
      const kept = boxShiftInPage(rect, dx, dy, geom)
      const [x1, y1, x2, y2] = rect
      const to = [x1 + kept.dx, y1 + kept.dy, x2 + kept.dx, y2 + kept.dy]
      expect(inside(to, geom)).toBe(true)
    }
  })

  it('makes no change when it is at the edge already', () => {
    expect(moveTextBoxOps(pending([320, 100, 400, 140]), 50, 0, page())).toEqual([])
  })
})

describe('a box opened for editing or written again', () => {
  const saved = (rect: [number, number, number, number], textRotation?: number): TextBoxItem => ({
    ...pending(rect),
    key: 'S7',
    source: { kind: 'saved', annot: { textRotation } as never, move: null },
  })
  const rect: [number, number, number, number] = [100, 300, 220, 330]

  it.each([
    [0, 0],
    [180, 0],
    [0, 180],
    [90, 90],
    [90, 270],
    [-90, 270],
  ])('is the shown one on a page turned by %i, laid out for %i', (rot, textRotation) => {
    const item = saved(rect, textRotation || undefined)
    expect(textBoxEditView(item, page(rot))).toEqual(freeTextViewBox(rect, page(rot)))
    expect(uprightRect(item, page(rot))).toEqual(rect)
  })

  it('is the shown one while it is not saved yet', () => {
    expect(textBoxEditView(pending(rect), page(90)).widthPt).toBeCloseTo(30)
    expect(uprightRect(pending(rect), page(90))).toEqual(rect)
  })

  it.each([
    [90, 0],
    [270, 0],
    [0, 90],
    [180, 270],
  ])('stands up on a page turned by %i, laid out for %i', (rot, textRotation) => {
    const geom = page(rot, { x0: 20, y0: 30, userUnit: 2 })
    const wide: [number, number, number, number] =
      rot % 180 === 0 ? [100, 100, 110, 180] : [100, 100, 180, 110]
    const upright = freeTextViewBox(uprightRect(saved(wide, textRotation), geom), geom)
    expect(upright.widthPt).toBeCloseTo(80)
    expect(upright.h).toBeCloseTo(20)
    expect(textBoxEditView(saved(wide, textRotation), geom).x).toBeCloseTo(upright.x)
  })

  it('stands up about its own middle', () => {
    const turned = textBoxEditView(saved(rect), page(90))
    expect(turned.widthPt).toBeCloseTo(120)
    expect(turned.h).toBeCloseTo(30)
    // about the same middle
    const shown = freeTextViewBox(rect, page(90))
    expect(turned.x + turned.w / 2).toBeCloseTo(shown.x + shown.w / 2)
    expect(turned.y + turned.h / 2).toBeCloseTo(shown.y + shown.h / 2)
  })

  it('stays on the page when a resize makes it longer, and only then', () => {
    // on the turned page a strip 24 wide at x 40; its lines run 200 from x 0
    const side: [number, number, number, number] = [60, 40, 260, 64]
    const longer = (by: number) => (r: readonly number[]) =>
      [r[0]!, 40 + (r[1]! - 40) * by, r[2]!, 40 + (r[3]! - 40) * by] as typeof side
    const at = (by: number) =>
      freeTextViewBox(uprightRect(saved(side), page(90), longer(by)), page(90))
    expect(at(1.5)).toMatchObject({ x: 0, w: expect.closeTo(300) })
    // no further than the far edge either
    expect(at(4)).toMatchObject({ x: 0, w: 500 })
    // a box that stood upright goes where the person takes it
    expect(uprightRect(saved(side), page(), longer(-1))).toEqual([60, 40, 260, 16])
    expect(uprightRect(saved(side), page(), (r) => [r[0] - 90, r[1], r[2], r[3]])[0]).toBe(-30)
  })
})

describe('pasted spaces', () => {
  it('no font has become plain ones, in a new box and in a changed one', () => {
    const pasted = 'a\tb\u2009c\u202fd\u2028e\r\nf\ufeff\u200b'
    const plain = 'a b c d\ne\nf'
    expect(plainFreeText(pasted)).toBe(plain)
    // spaces the fonts have stay as they are
    expect(plainFreeText('a\u00a0b\u3000c')).toBe('a\u00a0b\u3000c')
    const style = { font: 'arial', fontSize: 10, bold: false, color: [0, 0, 0] } as const
    const rect: [number, number, number, number] = [0, 0, 50, 20]
    const built = buildFreeText({ ...style, color: [0, 0, 0], pageIndex: 0, text: pasted, rect })
    expect(built?.text).toBe(plain)
    const edit = editTextBoxOps(pending(rect), {
      text: pasted,
      rect,
      style: { ...style, color: [0, 0, 0] },
    })
    expect(edit.ops[0]).toMatchObject({ op: 'patchFreeText', patch: { text: plain } })
  })
})
