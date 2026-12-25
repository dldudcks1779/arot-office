/**
 * An edited .hwp is laid out as the saved file opens (rhwp patch 0068).
 *
 * One edit used to switch the layout rules of the whole document, so tables nobody touched were
 * measured another way until the file was opened again: pages broke elsewhere and rows had other
 * heights. Hangul 2024 prints the files edited this way as they reopen.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'

const require = createRequire(import.meta.url)
const fixture = (name: string) =>
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', name))

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

/** The table createTable puts in a blank document: section 0, paragraph 0, control 2. */
const AT = [0, 0, 2] as const

interface Run {
  text: string
  x: number
  y: number
}

/** Every text run of every page, in page order, at the place it is drawn. */
function layout(doc: HwpDocument): string[][] {
  return Array.from({ length: doc.pageCount() }, (_, page) =>
    (JSON.parse(doc.getPageTextLayout(page)).runs as Run[]).map(
      (run) => `${run.text}@${Math.round(run.x)},${Math.round(run.y)}`,
    ),
  )
}

/** A saved 40×2 table of two-line cells over three pages, with three paragraphs below it. */
function savedTable(): HwpDocument {
  const doc = HwpDocument.createEmpty()
  doc.createBlankDocument()
  expect(JSON.parse(doc.createTable(0, 0, 0, 40, 2))).toMatchObject({ ok: true, controlIdx: 2 })
  for (let cell = 0; cell < 80; cell++) {
    doc.insertTextInCell(...AT, cell, 0, 0, `cell ${cell}`)
    doc.splitParagraphInCell(...AT, cell, 0, `cell ${cell}`.length)
    doc.insertTextInCell(...AT, cell, 1, 0, 'second')
  }
  const last = doc.getParagraphCount(0) - 1
  for (let i = 0; i < 3; i++) {
    doc.insertText(0, last + i, 0, `below ${i}`)
    doc.splitParagraph(0, last + i, `below ${i}`.length)
  }
  return new HwpDocument(doc.exportHwp())
}

const reopened = (doc: HwpDocument) => layout(new HwpDocument(doc.exportHwp()))

describe('an edited .hwp is laid out as the saved file opens', () => {
  it('after a letter typed into a cell and deleted again', () => {
    const doc = savedTable()
    const before = layout(doc)
    expect(before.length).toBeGreaterThan(1)
    doc.insertTextInCell(...AT, 0, 0, 0, '가')
    doc.deleteTextInCell(...AT, 0, 0, 0, 1)
    expect(layout(doc)).toEqual(before)
    expect(reopened(doc)).toEqual(before)
  })

  it('after a row grew by four lines', () => {
    const doc = savedTable()
    for (let k = 0; k < 4; k++)
      doc.splitParagraphInCell(...AT, 0, k, doc.getCellParagraphLength(...AT, 0, k))
    expect(reopened(doc)).toEqual(layout(doc))
  })

  it('after rows got a smaller line spacing', () => {
    const doc = savedTable()
    for (let cell = 0; cell < 20; cell++)
      for (let k = 0; k < 2; k++)
        doc.applyParaFormatInCell(
          ...AT,
          cell,
          k,
          JSON.stringify({ lineSpacing: 100, lineSpacingType: 'Percent' }),
        )
    expect(reopened(doc)).toEqual(layout(doc))
  })

  it('after a paragraph was added above the table', () => {
    const doc = savedTable()
    const last = doc.getParagraphCount(0) - 1
    doc.insertText(0, last, 0, 'one more paragraph')
    expect(reopened(doc)).toEqual(layout(doc))
  })
})

describe('a file Hangul saved', () => {
  it('keeps the layout of its other pages after paragraphs were added on the first', () => {
    const doc = new HwpDocument(fixture('memo-short-header-tail.hwp'))
    const at = [0, 1, 2, 3, 4, 5, 6, 7].find((para) => doc.getParagraphLength(0, para) > 5)!
    for (let i = 0; i < 5; i++) doc.splitParagraph(0, at, doc.getParagraphLength(0, at))
    expect(reopened(doc)).toEqual(layout(doc))
  })
})

describe('a row stored lower than its text and cell margins', () => {
  // 1000 stored, 1000 of text and 141+141 of margins: Hangul 2024 draws 1281–1282
  it('opens tall enough for both', () => {
    const doc = new HwpDocument(fixture('memo.hwp'))
    const [cell] = JSON.parse(doc.getTableCellBboxes(0, 1, 0))
    expect(cell.h * 75).toBeGreaterThan(1270)
    expect(cell.h * 75).toBeLessThan(1295)
  })
})
