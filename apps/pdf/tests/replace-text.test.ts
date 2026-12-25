// @vitest-environment node
// Find and replace: search hits → pending text edits → what the save writes. The
// documents differ in how the producer cut the same line into text objects, which is
// what decides what one replacement has to rewrite.
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, type PDFFont } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { applyTextEdits, canDrawText, validateTextEdits } from '../src/main/text-edit'
import { planReplacements, withoutReplaced } from '../src/renderer/replace-text'
import { buildSearchIndex, searchInIndex, type SearchIndex } from '../src/renderer/search'
import type { LocalTextEdit } from '../src/renderer/text-edit-preview'
import type { TextEditInput } from '../src/shared/ipc'

type Draw = { text: string; x: number; y: number; bold?: boolean; size?: number }

async function pdfOf(pages: Draw[][]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  for (const draws of pages) {
    const page = doc.addPage([400, 300])
    for (const d of draws) {
      page.drawText(d.text, { x: d.x, y: d.y, size: d.size ?? 12, font: d.bold ? bold : regular })
    }
  }
  return doc.save({ useObjectStreams: false })
}

/** Words of a line as text objects of their own, at their natural places */
async function wordsOf(line: { text: string; bold?: boolean }[], y: number): Promise<Draw[]> {
  const doc = await PDFDocument.create()
  const fonts: Record<string, PDFFont> = {
    false: await doc.embedFont(StandardFonts.Helvetica),
    true: await doc.embedFont(StandardFonts.HelveticaBold),
  }
  let x = 40
  return line.map((w) => {
    const at = x
    const font = fonts[String(!!w.bold)]!
    x += font.widthOfTextAtSize(w.text, 12) + font.widthOfTextAtSize(' ', 12)
    return { ...w, x: at, y }
  })
}

async function indexOf(bytes: Uint8Array): Promise<SearchIndex> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise
  return buildSearchIndex(doc as never)
}

const measure = (text: string) =>
  [...text].reduce((w, ch) => w + (/[il.,' ]/.test(ch) ? 0.25 : 0.55), 0)

let n = 0
function deps(bytes: Uint8Array) {
  return {
    measure,
    newId: () => `r${++n}`,
    validate: (edits: TextEditInput[]) => validateTextEdits(bytes, edits),
    pageSpan: () => [0, 400] as const,
  }
}

async function replaceAll(
  bytes: Uint8Array,
  query: string,
  replacement: string,
  pending: LocalTextEdit[] = [],
) {
  const index = await indexOf(bytes)
  const hits = searchInIndex(index, query, { limit: Infinity })
  const plan = await planReplacements(index, hits, replacement, pending, deps(bytes))
  const saved = await applyTextEdits(
    bytes,
    plan.edits.map((e) => e.input),
  )
  expect(saved.skipped).toEqual([])
  const after = await indexOf(saved.bytes)
  return { index, hits, plan, after, bytes: saved.bytes }
}

const lines = (index: SearchIndex, page = 0) =>
  index[page]!.text.split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

const itemAt = (index: SearchIndex, word: string) => {
  const { text, items } = index[0]!
  const at = text.indexOf(word)
  return items.find((it) => it.start <= at && it.end > at)!
}

describe('replace all', () => {
  it('replaces every hit of a line drawn as one object, in its own place', async () => {
    const bytes = await pdfOf([
      [
        { text: 'the plan for the plant and the plan', x: 40, y: 200 },
        { text: 'a plan', x: 40, y: 170 },
        { text: 'untouched', x: 40, y: 140 },
      ],
    ])
    const { hits, plan, after } = await replaceAll(bytes, 'plan', 'idea')
    expect(hits).toHaveLength(4)
    expect(plan).toMatchObject({ replaced: 4, skipped: 0, tightPages: [] })
    // one text object takes one edit, however many hits it holds
    expect(plan.edits).toHaveLength(2)
    expect(lines(after)).toEqual(['the idea for the ideat and the idea', 'a idea', 'untouched'])
  })

  it('moves the rest of the line when the new text is wider, keeping its own fonts', async () => {
    const words = await wordsOf(
      [
        { text: 'Send' },
        { text: 'it' },
        { text: 'to' },
        { text: 'Kim', bold: true },
        { text: 'today' },
      ],
      200,
    )
    const bytes = await pdfOf([words])
    const { index, plan, after } = await replaceAll(bytes, 'it', 'the whole report')
    expect(plan.replaced).toBe(1)
    expect(lines(after)).toEqual(['Send the whole report to Kim today'])
    const shift = itemAt(after, 'Kim').x - itemAt(index, 'Kim').x
    expect(shift).toBeGreaterThan(60)
    expect(itemAt(after, 'today').x - itemAt(index, 'today').x).toBeCloseTo(shift, 1)
    // the word before the hit did not move, and the bold word is still the bold object
    expect(itemAt(after, 'Send').x).toBeCloseTo(itemAt(index, 'Send').x, 2)
    expect(itemAt(after, 'Kim').w).toBeCloseTo(itemAt(index, 'Kim').w, 1)
  })

  it('moves words of the line that the file draws elsewhere in its stream', async () => {
    const words = await wordsOf(
      [{ text: 'Ask' }, { text: 'us' }, { text: 'at' }, { text: 'K-water' }],
      200,
    )
    const other: Draw = { text: 'Second line', x: 40, y: 170 }
    const bytes = await pdfOf([[...words.slice(0, 3), other, words[3]!]])
    const { index, after } = await replaceAll(bytes, 'us', 'everybody')
    expect(itemAt(after, 'K-water').x - itemAt(index, 'K-water').x).toBeGreaterThan(30)
    expect(itemAt(after, 'Second').x).toBeCloseTo(itemAt(index, 'Second').x, 2)
  })

  it('leaves the words around a replacement of the same width alone', async () => {
    const words = await wordsOf(
      [{ text: 'in' }, { text: '2025' }, { text: 'and' }, { text: '2025' }],
      200,
    )
    const bytes = await pdfOf([words])
    const { plan, after } = await replaceAll(bytes, '2025', '2026')
    expect(plan.edits.map((e) => e.input.oldText)).toEqual(['2025', '2025'])
    expect(lines(after)).toEqual(['in 2026 and 2026'])
  })

  it('stops at a column gap and says when the line runs into the next column', async () => {
    const row = (y: number): Draw[] => [
      { text: 'name', x: 40, y },
      { text: 'other', x: 90, y },
    ]
    const bytes = await pdfOf([row(200)])
    const short = await replaceAll(bytes, 'name', 'nom')
    expect(short.plan.tightPages).toEqual([])
    const { index, plan, after } = await replaceAll(bytes, 'name', 'a much longer name')
    expect(plan.tightPages).toEqual([0])
    expect(itemAt(after, 'other').x).toBeCloseTo(itemAt(index, 'other').x, 2)
  })

  it('says when a line grows past the margin, not when the page has room', async () => {
    const room = await replaceAll(
      await pdfOf([[{ text: 'a short line', x: 40, y: 200 }]]),
      'short',
      'somewhat longer',
    )
    expect(room.plan.tightPages).toEqual([])
    const full = await replaceAll(
      await pdfOf([
        [{ text: 'this line is nearly as wide as the page lets it be, I say', x: 40, y: 200 }],
      ]),
      'nearly',
      'very nearly exactly',
    )
    expect(full.plan.tightPages).toEqual([0])
  })

  it('deletes the hits when the new text is empty', async () => {
    const bytes = await pdfOf([[{ text: 'very good and very bad', x: 40, y: 200 }]])
    const { plan, after } = await replaceAll(bytes, 'very ', '')
    expect(plan.replaced).toBe(2)
    expect(lines(after)).toEqual(['good and bad'])
  })

  it('finds a line whose comma is an object hanging under the baseline', async () => {
    const words = await wordsOf([{ text: 'safe' }, { text: 'work' }], 200)
    const comma = words[0]!.x + 24
    const bytes = await pdfOf([
      [
        words[0]!,
        { text: ',', x: comma, y: 200 },
        { text: '\u2018', x: comma + 6, y: 200 },
        { text: 'safe', x: comma + 10, y: 200 },
        { text: 'first', x: comma + 38, y: 200 },
      ],
    ])
    const { plan, after } = await replaceAll(bytes, 'safe', 'secure')
    expect(plan).toMatchObject({ replaced: 2, skipped: 0 })
    expect(lines(after)[0]!.replace(/ /g, '')).toBe('secure,\u2018securefirst')
  })

  it('changes nothing when the new text is the old one, and keeps the same list', async () => {
    const bytes = await pdfOf([[{ text: 'same', x: 40, y: 200 }]])
    const index = await indexOf(bytes)
    const pending: LocalTextEdit[] = []
    const plan = await planReplacements(
      index,
      searchInIndex(index, 'same'),
      'same',
      pending,
      deps(bytes),
    )
    expect(plan.edits).toBe(pending)
    expect(plan.changed).toEqual([])
  })

  it.skipIf(!canDrawText('\uac00\ub098'))(
    'embeds the font of the new words once, not once per edit',
    async () => {
      const draws = (n: number): Draw[] =>
        Array.from({ length: n }, (_, i) => ({ text: 'row name', x: 40, y: 280 - i * 20 }))
      const programs = async (bytes: Uint8Array) => {
        const doc = await PDFDocument.load(bytes)
        return doc.context
          .enumerateIndirectObjects()
          .filter(
            ([, o]) =>
              o instanceof PDFRawStream &&
              (o.dict.has(PDFName.of('Length1')) ||
                String(o.dict.get(PDFName.of('Subtype'))) === '/OpenType' ||
                String(o.dict.get(PDFName.of('Subtype'))) === '/CIDFontType0C'),
          ).length
      }
      const one = await replaceAll(await pdfOf([draws(1)]), 'name', '\uac00\ub098')
      const many = await replaceAll(await pdfOf([draws(12), draws(12)]), 'name', '\uac00\ub098')
      expect(many.plan.replaced).toBe(24)
      expect(await programs(many.bytes)).toBe(await programs(one.bytes))
    },
  )
})

describe('replace one by one', () => {
  it('plans a later hit of the same object together with the earlier ones', async () => {
    const bytes = await pdfOf([[{ text: 'one cat, two cat, three cat', x: 40, y: 200 }]])
    const index = await indexOf(bytes)
    let edits: LocalTextEdit[] = []
    let left = searchInIndex(index, 'cat')
    for (const word of ['dog', 'horses', 'ox']) {
      const plan = await planReplacements(index, [left[0]!], word, edits, deps(bytes))
      expect(plan).toMatchObject({ replaced: 1, skipped: 0 })
      edits = plan.edits
      left = withoutReplaced(edits, left)
    }
    expect(left).toEqual([])
    expect(edits).toHaveLength(1)
    const saved = await applyTextEdits(
      bytes,
      edits.map((e) => e.input),
    )
    expect(saved.skipped).toEqual([])
    expect(lines(await indexOf(saved.bytes))).toEqual(['one dog, two horses, three ox'])
  })

  it('leaves edits of other lines as they are', async () => {
    const bytes = await pdfOf([
      [
        { text: 'a cat', x: 40, y: 200 },
        { text: 'the cat', x: 40, y: 170 },
      ],
    ])
    const index = await indexOf(bytes)
    const hits = searchInIndex(index, 'cat')
    const first = await planReplacements(index, [hits[0]!], 'dog', [], deps(bytes))
    const before = { ...first.edits[0]!, paper: '#ffeedd' }
    const second = await planReplacements(index, [hits[1]!], 'dog', [before], deps(bytes))
    expect(second.edits).toContain(before)
    expect(second.changed).toHaveLength(1)
  })
})

describe('text the person is already editing', () => {
  const blockEdit = (input: Partial<TextEditInput>): LocalTextEdit => ({
    id: 'mine',
    input: {
      pageIndex: 0,
      rect: [40, 195, 200, 212],
      oldText: 'my cat here',
      newText: 'rewritten by hand',
      fontSize: 12,
      origin: [40, 200],
      lineLeading: 14,
      blockSource: 'rewritten by hand',
      ...input,
    },
  })

  it('is not replaced, and its edit stays', async () => {
    const bytes = await pdfOf([
      [
        { text: 'my cat here', x: 40, y: 200 },
        { text: 'your cat', x: 40, y: 150 },
      ],
    ])
    const index = await indexOf(bytes)
    const mine = blockEdit({})
    const plan = await planReplacements(
      index,
      searchInIndex(index, 'cat'),
      'dog',
      [mine],
      deps(bytes),
    )
    expect(plan).toMatchObject({ replaced: 1, skipped: 1 })
    expect(plan.edits).toContain(mine)
  })

  it('a line edit of the same object stays too', async () => {
    const bytes = await pdfOf([[{ text: 'my cat here', x: 40, y: 200 }]])
    const index = await indexOf(bytes)
    const mine: LocalTextEdit = {
      id: 'mine',
      input: {
        pageIndex: 0,
        rect: [40, 200, 102, 212],
        oldText: 'my cat here',
        newText: 'my cat there',
        fontSize: 12,
      },
    }
    const plan = await planReplacements(
      index,
      searchInIndex(index, 'cat'),
      'dog',
      [mine],
      deps(bytes),
    )
    expect(plan).toMatchObject({ replaced: 0, skipped: 1 })
    expect(plan.edits).toEqual([mine])
  })
})

describe('the engine, for a word that stands in one object several times', () => {
  it('takes the occurrence the rect points at', async () => {
    const bytes = await pdfOf([[{ text: 'plan one, plan two, plan three', x: 40, y: 200 }]])
    const index = await indexOf(bytes)
    const hits = searchInIndex(index, 'plan')
    const answers = await validateTextEdits(
      bytes,
      hits.map((h) => ({
        pageIndex: 0,
        rect: h.rects[0]!,
        oldText: 'plan',
        newText: 'idea',
        fontSize: 12,
      })),
    )
    expect(answers.map((a) => a.run!.newText)).toEqual([
      'idea one, plan two, plan three',
      'plan one, idea two, plan three',
      'plan one, plan two, idea three',
    ])
  })
})

describe('search hits', () => {
  it('say where they sit in the page text, without a cap when asked', async () => {
    const text = 'ab '.repeat(1200)
    const index: SearchIndex = [
      { text, lower: text, items: [{ start: 0, end: text.length, x: 0, y: 0, w: 1000, h: 10 }] },
    ]
    expect(searchInIndex(index, 'ab')).toHaveLength(1000)
    const all = searchInIndex(index, 'ab', { limit: Infinity })
    expect(all).toHaveLength(1200)
    expect(all[1]).toMatchObject({ start: 3, end: 5 })
  })
})
