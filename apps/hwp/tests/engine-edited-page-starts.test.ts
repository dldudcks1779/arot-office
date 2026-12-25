/**
 * vendor/rhwp-core patch 0097: an edited .hwp or .hwpx flows on past the page starts Hangul wrote.
 *
 * Hangul writes the first line of every page at vpos 0. The engine kept those page starts after
 * an edit and broke the page there, while Hangul 2024 lays the text out again from the edit:
 * lines pushed down got a page of their own, a deletion left a gap instead of pulling the next
 * page's text up, and the last line before an old page start went over the footnote area.
 *
 * edited-page-starts.hwp was made with Hangul 2024 (automation): 120 one-line paragraphs
 * "문단 001." to "문단 120." over three A4 pages, with a footnote in paragraph 70. Its pages
 * start at paragraphs 42 and 80. The expected pages are what Hangul 2024 shows after the same
 * edit (first and last paragraph number on each page).
 *
 * edited-page-starts-notes.hwp was made the same way with "hide empty lines" on, two empty
 * paragraphs after every fifth numbered one, and an eleven-line footnote in paragraph 58 that
 * Hangul splits over pages 2 and 3.
 *
 * The .hwpx files are the same documents saved as HWPX. Hangul's automation left the lines of
 * the last paragraphs (and in the second file of others too) out of them, which is also what a
 * file looks like that this engine saved after an edit.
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

const LONG =
  ' 이 문단에 덧붙인 시험 글은 한 줄을 넘겨 모두 세 줄이 되도록 충분히 길게 적었으며 쪽의 흐름을 바꾼다.' +
  ' 같은 길이의 글을 한 번 더 이어 적어 줄 수를 맞춘다.'
const ONE_LINE = ' 한 줄을 더 늘리려고 덧붙인 짧은 시험 글이다.'

/** First and last paragraph number drawn on each page, as "001-041". */
function pages(doc: HwpDocument): string[] {
  return Array.from({ length: doc.pageCount() }, (_, page) => {
    const text = (JSON.parse(doc.getPageTextLayout(page)).runs as { text: string }[])
      .map((run) => run.text)
      .join('')
    const numbers = [...text.matchAll(/문단 (\d{3})\./g)].map((match) => match[1])
    return `${numbers[0]}-${numbers[numbers.length - 1]}`
  })
}

/** Paragraph holding `text` in the body and the offset just after it. */
function after(doc: HwpDocument, text: string): { para: number; end: number } {
  const hit = JSON.parse(doc.searchText(text, 0, 0, 0, true, true, false))
  expect(hit.found, text).toBe(true)
  return { para: hit.para, end: hit.charOffset + hit.length }
}

const typeAtEnd = (doc: HwpDocument, label: string, text: string) => {
  const { para } = after(doc, label)
  doc.insertText(0, para, doc.getParagraphLength(0, para), text)
}

/** Deletes the paragraph's opening words, then joins the next paragraph to it (Backspace). */
const deleteWordsAndJoinNext = (doc: HwpDocument, label: string, next: string) => {
  const words = `${label} 한 줄짜리 채움 글`
  const hit = JSON.parse(doc.searchText(words, 0, 0, 0, true, true, false))
  doc.deleteText(0, hit.para, hit.charOffset, hit.length)
  doc.mergeParagraph(0, after(doc, next).para)
}

describe.each(['hwp', 'hwpx'])('an edited .%s flows on past Hangul page starts (0097)', (ext) => {
  const open = () => new HwpDocument(fixture(`edited-page-starts.${ext}`))
  const reopened = (doc: HwpDocument) =>
    new HwpDocument(ext === 'hwp' ? doc.exportHwp() : doc.exportHwpx())

  it('opens on the pages Hangul drew', () => {
    expect(pages(open())).toEqual(['001-041', '042-079', '080-120'])
  })

  it('pulls the next page up into the room a deletion made', () => {
    const doc = open()
    deleteWordsAndJoinNext(doc, '문단 005.', '문단 006.')
    deleteWordsAndJoinNext(doc, '문단 006.', '문단 007.')
    // Before: '001-041' kept its old end, the two freed lines stayed empty.
    expect(pages(doc)).toEqual(['001-042', '043-080', '081-120'])
    expect(pages(reopened(doc))).toEqual(pages(doc))
  })

  it('carries pushed lines onto the next page after a paragraph was added earlier', () => {
    const doc = open()
    const { para } = after(doc, '문단 010.')
    doc.splitParagraph(0, para, doc.getParagraphLength(0, para))
    doc.insertText(0, para + 1, 0, '새로 넣은 문단')
    typeAtEnd(doc, '문단 040.', LONG)
    // Before: paragraph 41 got a page of its own ahead of the old page start at 42.
    expect(pages(doc)).toEqual(['001-040', '041-076', '077-117', '118-120'])
    expect(pages(reopened(doc))).toEqual(pages(doc))
  })

  it('moves a line that would reach the footnote area to the next page', () => {
    const doc = open()
    typeAtEnd(doc, '문단 077.', LONG)
    typeAtEnd(doc, '문단 072.', ONE_LINE)
    // Before: the third line of paragraph 77 stayed on page 2 over its footnote area.
    expect(pages(doc)).toEqual(['001-041', '042-077', '078-117', '118-120'])
    expect(pages(reopened(doc))).toEqual(pages(doc))
  })

  it('keeps the pages Hangul drew for an edit that fills pages to the brim', () => {
    const grown = open()
    typeAtEnd(grown, '문단 010.', LONG)
    expect(pages(grown)).toEqual(['001-039', '040-077', '078-118', '119-120'])
    const footnotePage = open()
    typeAtEnd(footnotePage, '문단 075.', LONG)
    expect(pages(footnotePage)).toEqual(['001-041', '042-077', '078-118', '119-120'])
  })

  it('gives back the opened layout when the typed text is deleted again', () => {
    const opened = open()
    const layout = (doc: HwpDocument) =>
      Array.from({ length: doc.pageCount() }, (_, page) => doc.getPageTextLayout(page))
    const doc = open()
    const { para } = after(doc, '문단 040.')
    const end = doc.getParagraphLength(0, para)
    doc.insertText(0, para, end, LONG)
    expect(doc.pageCount()).toBe(4)
    doc.deleteText(0, para, end, [...LONG].length)
    expect(layout(doc)).toEqual(layout(opened))
  })

  describe('with a footnote split over two pages and hidden empty lines', () => {
    const open = () => new HwpDocument(fixture(`edited-page-starts-notes.${ext}`))
    /** Clears the paragraph and joins the next one to it. */
    const drop = (doc: HwpDocument, label: string, next: string) => {
      const { para } = after(doc, label)
      doc.deleteText(0, para, 0, doc.getParagraphLength(0, para))
      doc.mergeParagraph(0, after(doc, next).para)
    }

    it('opens on the pages Hangul drew', () => {
      expect(pages(open())).toEqual(['001-030', '031-058', '059-082', '083-111', '112-120'])
    })

    it('moves the split of the footnote with the text above it', () => {
      const doc = open()
      drop(doc, '문단 041.', '문단 042.')
      drop(doc, '문단 042.', '문단 043.')
      // Before: page 2 kept three lines of the footnote, so page 3 still ended at paragraph 82.
      expect(pages(doc)).toEqual(['001-030', '031-058', '059-085', '086-115', '116-120'])
      expect(pages(reopened(doc))).toEqual(pages(doc))
    })

    it('carries more of the footnote over when text is added', () => {
      const doc = open()
      typeAtEnd(doc, '문단 028.', ONE_LINE)
      typeAtEnd(doc, '문단 056.', LONG)
      expect(pages(doc)).toEqual(['001-030', '031-058', '059-081', '082-110', '111-120'])
      expect(pages(reopened(doc))).toEqual(pages(doc))
    })

    it('gives back the opened layout when the typed text is deleted again', () => {
      const layout = (doc: HwpDocument) =>
        Array.from({ length: doc.pageCount() }, (_, page) => doc.getPageTextLayout(page))
      const doc = open()
      const { para } = after(doc, '문단 050.')
      const end = doc.getParagraphLength(0, para)
      doc.insertText(0, para, end, LONG)
      doc.deleteText(0, para, end, [...LONG].length)
      expect(layout(doc)).toEqual(layout(open()))
    })
  })
})
