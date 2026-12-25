/**
 * Reading a page's characters together with one ink box per character (spec C1),
 * and turning a character span into the rectangles `redactPdf` can erase.
 *
 * Fixtures are generated in the test (pdf-lib where the standard fonts can draw the
 * sample text, PDFium with a shipped Korean face for the spaced Korean sample) and
 * every assertion is made against PDFium's own per-character tight boxes, read here
 * independently of the module under test.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { loadPdfium, withDocument, type Pdfium } from '../src/main/text-edit'
import { readPdfText } from '../src/main/read-text'
import { redactPdf } from '../src/main/redaction'
import { hasInkBoxes, mergeRects, readPageChars, rectsForSpan } from '../src/main/pii-boxes'

type Box = [number, number, number, number]

/** PDFium surface the fixture authors and the reference read need on top of Pdfium */
type FixturePdfium = Pdfium & {
  _FPDF_CreateNewDocument(): number
  _FPDFPage_New(doc: number, index: number, width: number, height: number): number
  _FPDFText_GetCharBox(
    textPage: number,
    index: number,
    left: number,
    right: number,
    bottom: number,
    top: number,
  ): number
}

const EPS = 0.01

// ── fixtures ──

/** one line holding a label and a name */
async function singleLine(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([400, 300])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('Name: HONG GILDONG', { x: 30, y: 180, size: 18, font })
  return doc.save({ useObjectStreams: false })
}

/** an address that wraps onto a second line, with a leading that keeps the lines apart */
async function wrapped(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([400, 300])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('Address: 42 Fake-ro', { x: 30, y: 220, size: 18, font })
  page.drawText('Sample-gu, Seoul', { x: 30, y: 190, size: 18, font })
  return doc.save({ useObjectStreams: false })
}

/** two lines close enough that their padded boxes overlap (leading below line height) */
async function tightLines(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([400, 300])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('Value line one', { x: 30, y: 220, size: 18, font })
  page.drawText('continues here', { x: 30, y: 200, size: 18, font })
  return doc.save({ useObjectStreams: false })
}

/** a page on each of two sheets, at different heights */
async function twoPages(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const first = doc.addPage([400, 300])
  first.drawText('ALPHA NAME', { x: 30, y: 220, size: 18, font })
  const second = doc.addPage([400, 300])
  second.drawText('BETA NAME', { x: 30, y: 80, size: 18, font })
  return doc.save({ useObjectStreams: false })
}

/**
 * `성 명 : 홍 길 동` with the glyphs spaced apart, the way Korean forms print a label
 * and a value in one line. pdf-lib cannot embed a non-standard face without fontkit,
 * so this page is authored by PDFium itself with a Korean face shipped in the repo.
 */
function koreanSpaced(m: Pdfium): Uint8Array {
  const fx = m as FixturePdfium
  const face = readFileSync(
    join(__dirname, '../../../packages/ui/template-fonts/DoHyeon-Regular.ttf'),
  )
  const doc = fx._FPDF_CreateNewDocument()
  try {
    const page = fx._FPDFPage_New(doc, 0, 400, 200)
    const facePtr = fx._malloc(face.length)
    fx.HEAPU8.set(face, facePtr)
    const font = fx._FPDFText_LoadFont(doc, facePtr, face.length, 2, 1)
    fx._free(facePtr)
    expect(font).toBeTruthy()
    const textObj = fx._FPDFPageObj_CreateTextObj(doc, font, 18)
    const bytes = Buffer.from('성 명 : 홍 길 동\0', 'utf16le')
    const textPtr = fx._malloc(bytes.length)
    fx.HEAPU8.set(bytes, textPtr)
    expect(fx._FPDFText_SetText(textObj, textPtr)).toBe(1)
    fx._free(textPtr)
    fx._FPDFPageObj_Transform(textObj, 1, 0, 0, 1, 40, 90)
    fx._FPDFPage_InsertObject(page, textObj)
    expect(fx._FPDFPage_GenerateContent(page)).toBe(1)
    fx._FPDF_ClosePage(page)
    const writer = fx._PDFiumExt_OpenFileWriter()
    expect(fx._PDFiumExt_SaveAsCopy(doc, writer)).toBe(1)
    const size = fx._PDFiumExt_GetFileWriterSize(writer)
    const buffer = fx._malloc(size)
    fx._PDFiumExt_GetFileWriterData(writer, buffer, size)
    const out = Uint8Array.from(fx.HEAPU8.subarray(buffer, buffer + size))
    fx._free(buffer)
    fx._PDFiumExt_CloseFileWriter(writer)
    return out
  } finally {
    fx._FPDF_CloseDocument(doc)
  }
}

// ── an independent reference read ──

interface ReferencePage {
  text: string
  /** tight glyph boxes, [x0, y0, x1, y1]; null where PDFium draws no box */
  boxes: (Box | null)[]
}

/**
 * Per-character read straight from PDFium: `_FPDFText_GetUnicode` for the text and
 * `_FPDFText_GetCharBox` (FS_RECTF: left, top, right, bottom) for the tight ink box.
 * Deliberately not the module's loose-box read, so the module's own geometry is
 * checked against a second source.
 */
function referencePage(m: Pdfium, doc: number, pageIndex: number): ReferencePage {
  const fx = m as FixturePdfium
  const page = fx._FPDF_LoadPage(doc, pageIndex)
  const textPage = fx._FPDFText_LoadPage(page)
  try {
    const count = fx._FPDFText_CountChars(textPage)
    const ptr = fx._malloc(32)
    try {
      let text = ''
      const boxes: (Box | null)[] = []
      for (let i = 0; i < count; i++) {
        text += String.fromCharCode(fx._FPDFText_GetUnicode(textPage, i))
        const ok = fx._FPDFText_GetCharBox(textPage, i, ptr, ptr + 8, ptr + 16, ptr + 24)
        if (!ok) {
          boxes.push(null)
          continue
        }
        const left = fx.HEAPF64[ptr >> 3]!
        const right = fx.HEAPF64[(ptr >> 3) + 1]!
        const bottom = fx.HEAPF64[(ptr >> 3) + 2]!
        const top = fx.HEAPF64[(ptr >> 3) + 3]!
        // A real glyph is taller than a hair; spaces get a paper-thin box
        boxes.push(right > left && top - bottom > 0.5 ? [left, bottom, right, top] : null)
      }
      return { text, boxes }
    } finally {
      fx._free(ptr)
    }
  } finally {
    fx._FPDFText_ClosePage(textPage)
    fx._FPDF_ClosePage(page)
  }
}

// ── helpers ──

function span(text: string, needle: string): [number, number] {
  const at = text.indexOf(needle)
  expect(at, `"${needle}" must be on the page`).toBeGreaterThanOrEqual(0)
  return [at, at + needle.length]
}

const boxAt = (ref: ReferencePage, index: number): Box => {
  const box = ref.boxes[index]
  expect(box, `character ${index} must draw ink`).not.toBeNull()
  return box!
}

const covers = (rect: Box, box: Box): boolean =>
  rect[0] <= box[0] + 0.5 &&
  rect[1] <= box[1] + 0.5 &&
  rect[2] >= box[2] - 0.5 &&
  rect[3] >= box[3] - 0.5

const intersects = (a: Box, b: Box): boolean =>
  a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

describe('readPageChars', () => {
  it('gives one JS char and one ink box per PDFium character index', async () => {
    const bytes = await singleLine()
    const m = await loadPdfium()
    await withDocument(m, bytes, async (doc) => {
      const chars = readPageChars(m, doc, 0)
      const ref = referencePage(m, doc, 0)

      expect(chars.text).toContain('HONG GILDONG')
      expect(chars.text).toBe(ref.text)
      expect(chars.boxes).toHaveLength(chars.text.length)
      expect(chars.boxes).toHaveLength(ref.boxes.length)
      // One 16-bit unit per PDFium index: text[i] is PDFium char i
      for (let i = 0; i < chars.text.length; i++) {
        expect(chars.text.charCodeAt(i)).toBe(ref.text.charCodeAt(i))
      }

      // A space advances the pen but draws no ink
      const space = span(chars.text, 'HONG ')[0] + 4
      expect(chars.text[space]).toBe(' ')
      expect(chars.boxes[space]).toBeNull()
      // Real glyphs do carry a box in PDF user space with y up
      const [gildongStart] = span(chars.text, 'GILDONG')
      const g = chars.boxes[gildongStart]!
      expect(g).not.toBeNull()
      expect(g[2]).toBeGreaterThan(g[0])
      expect(g[3]).toBeGreaterThan(g[1])
      const ref_g = boxAt(ref, gildongStart)
      expect(g[1]).toBeLessThan(180) // baseline at y=180: the box bottom sits below it
      expect(g[3]).toBeGreaterThan(180) // and its top above
      // The module's loose box is neither narrower nor wildly wider than the tight ink
      expect(g[0]).toBeLessThanOrEqual(ref_g[0] + 2)
      expect(g[2]).toBeGreaterThanOrEqual(ref_g[2] - 2)
      expect(g[0]).toBeGreaterThan(ref_g[0] - 6)
      expect(g[2]).toBeLessThan(ref_g[2] + 6)

      expect(hasInkBoxes(chars)).toBe(true)
    })
  })

  it('reads boxes per page, page indices starting at 0', async () => {
    const bytes = await twoPages()
    const m = await loadPdfium()
    await withDocument(m, bytes, async (doc) => {
      const first = readPageChars(m, doc, 0)
      const second = readPageChars(m, doc, 1)
      expect(first.text).toContain('ALPHA NAME')
      expect(first.text).not.toContain('BETA')
      expect(second.text).toContain('BETA NAME')
      expect(second.text).not.toContain('ALPHA')

      const [a0, a1] = span(first.text, 'ALPHA')
      const [b0, b1] = span(second.text, 'BETA')
      const onFirst = rectsForSpan(first, a0, a1)
      const onSecond = rectsForSpan(second, b0, b1)
      expect(onFirst).toHaveLength(1)
      expect(onSecond).toHaveLength(1)
      // Sheet 1 keeps its value at the top of the page, sheet 2 at the bottom
      expect(onFirst[0]![1]).toBeGreaterThan(200)
      expect(onSecond[0]![3]).toBeLessThan(120)
      expect(hasInkBoxes(first) && hasInkBoxes(second)).toBe(true)

      // A missing page is empty, not a crash
      const missing = readPageChars(m, doc, 9)
      expect(missing).toEqual({ text: '', boxes: [] })
    })
  })

  it('reports a page without any text layer as having no ink boxes', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([200, 200])
    page.drawRectangle({ x: 20, y: 20, width: 60, height: 40 })
    const bytes = await doc.save({ useObjectStreams: false })
    const m = await loadPdfium()
    await withDocument(m, bytes, async (doc) => {
      const chars = readPageChars(m, doc, 0)
      expect(chars.text).toBe('')
      expect(chars.boxes).toEqual([])
      expect(hasInkBoxes(chars)).toBe(false)
    })
  })
})

describe('rectsForSpan', () => {
  it('covers a name on one line with a single rectangle', async () => {
    const bytes = await singleLine()
    const m = await loadPdfium()
    await withDocument(m, bytes, async (doc) => {
      const chars = readPageChars(m, doc, 0)
      const ref = referencePage(m, doc, 0)
      const [start, end] = span(chars.text, 'HONG GILDONG')
      const rects = rectsForSpan(chars, start, end)

      expect(rects).toHaveLength(1)
      const rect = rects[0]!
      for (let i = start; i < end; i++) {
        const box = ref.boxes[i]
        if (box) expect(covers(rect, box), `character ${i}`).toBe(true)
      }
      // Nothing before the label's colon comes along
      const colon = boxAt(ref, span(chars.text, ':')[0])
      expect(rect[0]).toBeGreaterThan(colon[2])
      // The rectangle hugs the glyphs: only padding and loose-box slack sticks out
      const firstBox = boxAt(ref, start)
      const lastBox = boxAt(ref, end - 1)
      expect(rect[0]).toBeLessThanOrEqual(firstBox[0] + EPS)
      expect(rect[2]).toBeGreaterThanOrEqual(lastBox[2] - EPS)
      expect(rect[0]).toBeGreaterThan(firstBox[0] - 8)
      expect(rect[2]).toBeLessThan(lastBox[2] + 8)
      // Wider than the ink it erases, tall enough to hide the glyph edges
      expect(rect[3] - rect[1]).toBeGreaterThan(ref.boxes[start]![3] - ref.boxes[start]![1])
    })
  })

  it('splits a span that wraps onto a second line into two rectangles', async () => {
    const bytes = await wrapped()
    const m = await loadPdfium()
    await withDocument(m, bytes, async (doc) => {
      const chars = readPageChars(m, doc, 0)
      const ref = referencePage(m, doc, 0)
      const [start] = span(chars.text, '42 Fake-ro')
      const [, end] = span(chars.text, 'Seoul')
      // The span crosses the generated line break
      const lineBreak = chars.text.indexOf('\r\n', start)
      expect(lineBreak).toBeGreaterThan(start)
      expect(lineBreak).toBeLessThan(end)
      expect(chars.boxes[lineBreak]).toBeNull()
      expect(chars.boxes[lineBreak + 1]).toBeNull()

      const rects = rectsForSpan(chars, start, end)
      expect(rects).toHaveLength(2)
      const [upper, lower] = rects as [Box, Box]
      expect(upper[1]).toBeGreaterThan(lower[3])
      for (let i = start; i < lineBreak; i++) {
        const box = ref.boxes[i]
        if (box) expect(covers(upper, box)).toBe(true)
      }
      for (let i = end - 'Seoul'.length; i < end; i++) {
        const box = ref.boxes[i]
        if (box) expect(covers(lower, box)).toBe(true)
      }
    })
  })

  it('covers only the spaced value glyphs, not the label', async () => {
    const m = await loadPdfium()
    const bytes = koreanSpaced(m)
    await withDocument(m, bytes, async (doc) => {
      const chars = readPageChars(m, doc, 0)
      const ref = referencePage(m, doc, 0)
      expect(chars.text).toBe('성 명 : 홍 길 동')
      expect(chars.text).toBe(ref.text)

      const [start, end] = span(chars.text, '홍 길 동')
      expect(start).toBe(6)
      // The spaces inside the value draw no ink but keep their index
      expect(chars.boxes[7]).toBeNull()
      expect(chars.boxes[9]).toBeNull()
      expect(chars.text).toHaveLength(11)

      const rects = rectsForSpan(chars, start, end)
      expect(rects).toHaveLength(1)
      const rect = rects[0]!
      // The three name glyphs are inside
      for (const i of [6, 8, 10]) expect(covers(rect, boxAt(ref, i)), `char ${i}`).toBe(true)
      // The label and its colon stay outside
      for (const i of [0, 2, 4]) {
        expect(intersects(rect, boxAt(ref, i)), `char ${i} must not be covered`).toBe(false)
      }
      expect(rect[0]).toBeGreaterThan(boxAt(ref, 4)[2])
    })
  })

  it('merges overlapping spans and touching line rectangles into one', async () => {
    const bytes = await singleLine()
    const m = await loadPdfium()
    await withDocument(m, bytes, async (doc) => {
      const chars = readPageChars(m, doc, 0)
      const [hongStart, hongEnd] = span(chars.text, 'HONG')
      const [gilStart, gilEnd] = span(chars.text, 'GILDONG')
      const first = rectsForSpan(chars, hongStart, hongEnd + 1)
      const second = rectsForSpan(chars, gilStart - 2, gilEnd)
      expect(first).toHaveLength(1)
      expect(second).toHaveLength(1)
      expect(intersects(first[0]!, second[0]!)).toBe(true)

      const merged = mergeRects([...first, ...second])
      expect(merged).toHaveLength(1)
      expect(merged[0]![0]).toBeCloseTo(first[0]![0], 1)
      expect(merged[0]![2]).toBeCloseTo(second[0]![2], 1)
    })

    const tight = await tightLines()
    await withDocument(m, tight, async (doc) => {
      const chars = readPageChars(m, doc, 0)
      const [start] = span(chars.text, 'one')
      const [, end] = span(chars.text, 'here')
      // Two line rectangles that overlap after the 10% widening become one
      expect(rectsForSpan(chars, start, end)).toHaveLength(1)
    })
  })

  it('keeps the glyphs on both sides of a boxless space in one rectangle', async () => {
    const bytes = await singleLine()
    const m = await loadPdfium()
    await withDocument(m, bytes, async (doc) => {
      const chars = readPageChars(m, doc, 0)
      const ref = referencePage(m, doc, 0)
      const [start, end] = span(chars.text, 'HONG GILDONG')
      const space = chars.text.indexOf(' ', start)
      expect(space).toBeGreaterThan(start)
      expect(space).toBeLessThan(end)
      expect(chars.boxes[space]).toBeNull()

      const rects = rectsForSpan(chars, start, end)
      expect(rects).toHaveLength(1)
      const rect = rects[0]!
      expect(covers(rect, boxAt(ref, space - 1))).toBe(true)
      expect(covers(rect, boxAt(ref, space + 1))).toBe(true)
      expect(rect[0]).toBeLessThan(boxAt(ref, space - 1)[0])
      expect(rect[2]).toBeGreaterThan(boxAt(ref, space + 1)[2])
      expect(rect[0]).toBeGreaterThan(boxAt(ref, span(chars.text, ':')[0])[2])
    })
  })

  it('clamps out-of-range spans instead of throwing', async () => {
    const bytes = await singleLine()
    const m = await loadPdfium()
    await withDocument(m, bytes, async (doc) => {
      const chars = readPageChars(m, doc, 0)
      expect(rectsForSpan(chars, 3, 3)).toEqual([])
      expect(rectsForSpan(chars, 8, 4)).toEqual([])
      expect(rectsForSpan(chars, -1000, -999)).toEqual([])
      expect(rectsForSpan(chars, chars.text.length + 5, chars.text.length + 9)).toEqual([])
      expect(rectsForSpan(chars, -10, 2)).toEqual(rectsForSpan(chars, 0, 2))
      expect(rectsForSpan(chars, 0, 1e9)).toEqual(rectsForSpan(chars, 0, chars.text.length))
      // Fractions land on whole character indices
      expect(rectsForSpan(chars, 1.4, 2.6)).toEqual(rectsForSpan(chars, 1, 3))
    })
  })

  it('erases exactly the span when handed to redactPdf, and the value is gone', async () => {
    const bytes = await singleLine()
    const m = await loadPdfium()
    const chars = await withDocument(m, bytes, async (doc) => readPageChars(m, doc, 0))
    const [start, end] = span(chars.text, 'HONG GILDONG')
    const rects = rectsForSpan(chars, start, end)
    expect(rects).toHaveLength(1)

    const out = await redactPdf(
      bytes,
      rects.map((rect) => ({ pageIndex: 0, rect })),
    )
    const text = (await readPdfText(out)).pages[0]?.text ?? ''
    expect(text).toContain('Name:')
    expect(text).not.toContain('HONG')
    expect(text).not.toContain('GILDONG')
  })
})
