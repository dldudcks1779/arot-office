/**
 * Readers of saved annotations meeting the kinds the ink tools write (ink spec S15):
 * pen groups, hand highlighter strokes (/IT /InkHighlight), ink signatures, text
 * boxes (FreeText) and the /GenOffice* keys. The annotation panel lists a text box
 * with its text and exports it; the AI's reader (`loadSavedAnnots`, the source of
 * read_annotations and the annotation counts) keeps reading markups and notes and
 * passes the rest by without an error.
 */
import { describe, expect, it } from 'vitest'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { createI18n } from '@genoffice/i18n'
import { strings } from '../src/renderer/i18n/strings'
import type { TFunc } from '../src/renderer/i18n/locale'
import { scanDocumentAnnots, scanPageAnnots } from '../src/renderer/annot-panel/scan'
import { buildAnnotItems, type AnnotBuildInput } from '../src/renderer/annot-panel/items'
import { annotHtml, annotMarkdown } from '../src/renderer/annot-panel/export'
import { createSavedAnnotCountsLoader, loadSavedAnnots } from '../src/renderer/annotation-catalog'
import {
  FREETEXT_RECT,
  FREETEXT_TEXT,
  SECOND_FREETEXT_TEXT,
  inkKindsPdf,
} from './helpers/ink-kinds-pdf'

const translate = createI18n(strings)
const tEn: TFunc = (key, params) => translate('en', key, params)

async function withPdf<T>(fn: (doc: PDFDocumentProxy) => Promise<T>): Promise<T> {
  const task = getDocument({ data: (await inkKindsPdf()).slice() })
  try {
    return await fn((await task.promise) as unknown as PDFDocumentProxy)
  } finally {
    await task.destroy()
  }
}

const buildInput = (saved: AnnotBuildInput['saved']): AnnotBuildInput => ({
  saved,
  unsavedMarkups: [],
  pendingNotes: [],
  deletedObjNums: new Set(),
  editedNotes: new Map(),
  pageTexts: new Map(),
  cards: [],
  cardPage: () => null,
  cardsLocated: true,
  displayPage: (i) => i + 1,
  t: tEn,
  languageName: (code) => code,
})

describe('annotation panel over the ink kinds', () => {
  it('lists the pen strokes by kind and a text box with its text', async () => {
    const page = await withPdf((doc) => scanPageAnnots(doc, 0))
    expect(page.markups.map((m) => [m.type, m.text])).toEqual([['highlight', 'Hello']])
    expect(page.notes.map((n) => n.contents)).toEqual(['Look here'])
    expect(page.others.map((o) => o.subtype)).toEqual(['Ink', 'Ink', 'Ink', 'FreeText'])
    const box = page.others.find((o) => o.subtype === 'FreeText')!
    expect(box.contents).toBe(FREETEXT_TEXT)
    expect(box.rect).toEqual(FREETEXT_RECT)
    // pen strokes carry no text
    expect(page.others.filter((o) => o.subtype === 'Ink').every((o) => !('contents' in o))).toBe(
      true,
    )
  })

  it('shows the text box as "Text box" with its first lines and exports its whole text', async () => {
    const saved = await withPdf((doc) => scanDocumentAnnots(doc))
    const items = buildAnnotItems(buildInput(saved))
    const boxes = items.filter((i) => i.kindLabel === tEn('apTypeFreeText'))
    expect(boxes.map((b) => [b.pageNo, b.text])).toEqual([
      [1, FREETEXT_TEXT],
      [2, SECOND_FREETEXT_TEXT],
    ])
    expect(items.filter((i) => i.kindLabel === tEn('apTypeInk'))).toHaveLength(3)
    for (const ink of items.filter((i) => i.kindLabel === tEn('apTypeInk')))
      expect(ink.text).toBe('')

    const md = annotMarkdown({ title: 'Doc', items, t: tEn })
    expect(md).toContain(
      ['> First line', '> Second line', '>', `> — ${tEn('apTypeFreeText')}`].join('\n'),
    )
    expect(md).toContain(['> Margin box', '>', `> — ${tEn('apTypeFreeText')}`].join('\n'))
    const html = annotHtml({ title: 'Doc', items, t: tEn })
    expect(html).toContain('<p>First line<br>Second line</p>')
  })

  it('keeps a long text box to two lines in the list and whole in the export', async () => {
    const saved = await withPdf((doc) => scanDocumentAnnots(doc))
    const box = saved.others.find((o) => o.subtype === 'FreeText')!
    box.contents = 'One\nTwo\nThree'
    const items = buildAnnotItems(buildInput(saved))
    const item = items.find((i) => i.key === `O${box.objNum}`)!
    expect(item.text).toBe('One\nTwo')
    expect(annotMarkdown({ title: 'Doc', items, t: tEn })).toContain('> One\n> Two\n> Three\n>')
  })
})

describe('the AI reader over the ink kinds', () => {
  it('reads markups and notes and passes pens, text boxes and margins by', async () => {
    const [first, second] = await withPdf(async (doc) => [
      await loadSavedAnnots(doc, 0),
      await loadSavedAnnots(doc, 1),
    ])
    expect(first!.markups.map((m) => m.type)).toEqual(['highlight'])
    expect(first!.notes.map((n) => [n.type, n.contents])).toEqual([['note', 'Look here']])
    expect(second).toEqual({ markups: [], notes: [] })
  })

  it('counts only the notes and markups', async () => {
    const counts = await withPdf((doc) => createSavedAnnotCountsLoader(doc)())
    expect(counts).toEqual({ threads: [1, 0], markups: [1, 0] })
  })
})
