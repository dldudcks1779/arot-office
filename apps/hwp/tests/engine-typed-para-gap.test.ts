/**
 * Typing in a paragraph keeps the space below it and around its neighbours (rhwp patch 0093).
 *
 * Document tools write files whose stored line positions leave out the space after each paragraph.
 * Hangul 2024 draws that space all the same, and the engine opens such a file that way. An edit
 * used to write the space into the two boundaries it touched only, and the layout, taking those
 * for true positions, pulled the next paragraph up by what the boundaries before had left out.
 * Runs the vendored engine itself.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

/** A notice a document tool wrote: a title, ten lines of one paragraph shape, a table, a closing. */
const notice = () =>
  new HwpDocument(
    readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'spacing-after-omitted-ladder.hwp'),
    ),
  )
/** The same notice opened from .hwpx. */
const noticeHwpx = () => new HwpDocument(notice().exportHwpx())

/** The paragraphs above the table: one title line and ten lines of one shape. */
const BODY = Array.from({ length: 11 }, (_, i) => i)
/** The page pitch of those lines: 13.3 of text, 6.7 of line spacing, 4.7 of space after. */
const PITCH = 24.7

const top = (doc: HwpDocument, para: number) => {
  const { pageIndex, y } = JSON.parse(doc.getCursorRect(0, para, 0))
  return pageIndex * 10000 + y
}
const tops = (doc: HwpDocument, count = doc.getParagraphCount(0)) =>
  Array.from({ length: count }, (_, para) => top(doc, para))
const expectTops = (doc: HwpDocument, expected: number[], count?: number) => {
  const now = tops(doc, count)
  expect(now).toHaveLength(expected.length)
  now.forEach((y, para) => expect(y, `paragraph ${para}`).toBeCloseTo(expected[para], 0))
}

describe.each([
  ['.hwp', notice],
  ['.hwpx', noticeHwpx],
])('a notice whose stored lines leave out the space after a paragraph (%s)', (_, open) => {
  it('opens with that space', () => {
    const y = tops(open())
    for (const para of BODY.slice(2)) expect(y[para] - y[para - 1]).toBeCloseTo(PITCH, 0)
  })

  it.each(BODY)('keeps every line where it was when text is typed in paragraph %i', (para) => {
    const before = tops(open())
    const doc = open()
    doc.insertText(0, para, 1, 'Q')
    expectTops(doc, before)
    doc.insertText(0, para, 2, '가나')
    expectTops(doc, before)
    expectTops(new HwpDocument(doc.exportHwp()), before)
    expectTops(new HwpDocument(doc.exportHwpx()), before)
    // taken back, as undo does
    doc.deleteText(0, para, 1, 3)
    expectTops(doc, before)
  })

  it('moves the lines below a paragraph that wraps by the added lines only', () => {
    const before = tops(open(), 11)
    const doc = open()
    doc.insertText(0, 3, 3, '가나다라 마바사아 '.repeat(10))
    const grown = tops(doc, 11)
    const added = grown[4] - before[4]
    expect(added).toBeGreaterThan(30)
    expect(added / 20).toBeCloseTo(Math.round(added / 20), 1)
    expectTops(
      doc,
      before.map((y, para) => (para > 3 ? y + added : y)),
      11,
    )
    expectTops(new HwpDocument(doc.exportHwp()), grown, 11)
    expectTops(new HwpDocument(doc.exportHwpx()), grown, 11)
  })

  it.each([1, 3, 6])('spaces the paragraph that Enter makes out of paragraph %i alike', (para) => {
    const before = tops(open(), 11)
    const doc = open()
    doc.splitParagraph(0, para, 2)
    const split = tops(doc, 12)
    expect(split.slice(0, para + 1)).toEqual(before.slice(0, para + 1))
    for (let i = Math.max(para, 2); i < 12; i++) {
      expect(split[i] - split[i - 1], `below paragraph ${i - 1}`).toBeCloseTo(PITCH, 0)
    }
    doc.mergeParagraph(0, para + 1)
    expectTops(doc, before, 11)
  })
})

describe('a document whose stored lines hold the space after a paragraph', () => {
  it('still gets the space a paragraph is given', () => {
    const doc = HwpDocument.createEmpty()
    doc.createBlankDocument()
    for (let i = 0; i < 5; i++) {
      doc.insertText(0, i, 0, `line ${i}`)
      doc.splitParagraph(0, i, 6)
    }
    const saved = new HwpDocument(doc.exportHwp())
    const before = tops(saved, 5)
    saved.applyParaFormat(0, 2, JSON.stringify({ spacingAfter: 2000 }))
    const after = tops(saved, 5)
    expect(after.slice(0, 3)).toEqual(before.slice(0, 3))
    expect(after[3] - before[3]).toBeGreaterThan(10)
    expect(after[4] - before[4]).toBeCloseTo(after[3] - before[3], 0)
    expectTops(new HwpDocument(saved.exportHwp()), after, 5)
  })
})
