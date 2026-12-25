import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
  degrees,
} from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import {
  NOTE_GRID_SPACING_MM,
  NOTE_LINE_SPACING_MM,
  drawNotePaper,
  mmToPt,
  notePaperOperators,
} from '../src/main/note-paper'
import type { NotePaper } from '../src/shared/ipc'

const A4: [number, number] = [595.28, 841.89]

async function blankDoc(rotation = 0): Promise<PDFDocument> {
  const doc = await PDFDocument.create()
  const page = doc.addPage(A4)
  if (rotation) page.setRotation(degrees(rotation))
  return doc
}

/** Decoded text of every content stream of page 0, in order */
async function pageContents(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const page = doc.getPage(0)
  const contents = page.node.get(PDFName.of('Contents'))
  if (contents === undefined) return []
  const resolved = doc.context.lookup(contents)
  const refs = resolved instanceof PDFArray ? resolved.asArray() : [contents]
  return refs.map((ref) => {
    const stream = doc.context.lookup(ref as PDFRef, PDFStream)
    return Buffer.from(decodePDFRawStream(stream as PDFRawStream).decode()).toString('latin1')
  })
}

/** Constant-y ("h") and constant-x ("v") lines of a stroke-only operator string */
function lines(ops: string): { h: number[]; v: number[] } {
  const h: number[] = []
  const v: number[] = []
  const re = /(-?[\d.]+) (-?[\d.]+) m (-?[\d.]+) (-?[\d.]+) l/g
  for (let m = re.exec(ops); m; m = re.exec(ops)) {
    const [x1, y1, x2, y2] = m.slice(1).map(Number)
    if (y1 === y2) h.push(y1)
    else if (x1 === x2) v.push(x1)
    else throw new Error(`diagonal line in ${m[0]}`)
  }
  return { h, v }
}

describe('blank paper adds nothing', () => {
  for (const paper of [undefined, 'blank'] as Array<NotePaper | undefined>) {
    it(`paper ${String(paper)}: same bytes as a plain blank page`, async () => {
      const plain = await (await blankDoc()).save({ useObjectStreams: false })
      const doc = await blankDoc()
      expect(drawNotePaper(doc.getPage(0), paper)).toBe(false)
      const drawn = await doc.save({ useObjectStreams: false })
      expect(Buffer.from(drawn).equals(Buffer.from(plain))).toBe(true)
      expect(await pageContents(drawn)).toEqual([])
      expect(notePaperOperators(paper, [0, 0, 600, 800], 0)).toBeNull()
    })
  }
})

describe('lined paper', () => {
  it('draws light grey horizontal lines 8mm apart across the page', async () => {
    const doc = await blankDoc()
    expect(drawNotePaper(doc.getPage(0), 'lined')).toBe(true)
    const [ops] = await pageContents(await doc.save({ useObjectStreams: false }))
    expect(ops.startsWith('q\n')).toBe(true)
    expect(ops.trimEnd().endsWith('Q')).toBe(true)
    expect(ops).toContain('0.8 0.8 0.8 RG')
    const { h, v } = lines(ops)
    expect(v).toEqual([])
    const step = mmToPt(NOTE_LINE_SPACING_MM)
    expect(step).toBeCloseTo(22.68, 2)
    // From the top edge down, one spacing apart, all inside the page
    expect(h[0]).toBeCloseTo(A4[1] - step, 1)
    for (let i = 1; i < h.length; i++) expect(h[i - 1] - h[i]).toBeCloseTo(step, 1)
    expect(Math.min(...h)).toBeGreaterThan(0)
    expect(h.length).toBe(Math.ceil(A4[1] / step) - 1)
    // Each line spans the full width
    expect(ops).toMatch(new RegExp(`^0 ${h[0]} m ${A4[0]} ${h[0]} l$`, 'm'))
  })

  it('takes a custom spacing and color', () => {
    const ops = notePaperOperators('lined', [0, 0, 100, 100], 0, {
      spacing: 30,
      color: [0.5, 0.6, 0.7],
    })!
    expect(lines(ops).h).toEqual([70, 40, 10])
    expect(ops).toContain('0.5 0.6 0.7 RG')
  })

  it('stays horizontal as displayed on a rotated page', () => {
    // 90: the displayed top is the box's left edge, lines run along y
    expect(lines(notePaperOperators('lined', [0, 0, 100, 200], 90, { spacing: 30 })!)).toEqual({
      h: [],
      v: [30, 60, 90],
    })
    // 180: the displayed top is the box's bottom edge
    expect(lines(notePaperOperators('lined', [0, 0, 100, 100], 180, { spacing: 30 })!)).toEqual({
      h: [30, 60, 90],
      v: [],
    })
    // 270: the displayed top is the box's right edge
    expect(lines(notePaperOperators('lined', [0, 0, 100, 200], 270, { spacing: 30 })!)).toEqual({
      h: [],
      v: [70, 40, 10],
    })
  })

  it('follows a box that does not start at the origin', () => {
    expect(lines(notePaperOperators('lined', [10, 20, 110, 120], 0, { spacing: 30 })!).h).toEqual([
      90, 60, 30,
    ])
  })
})

describe('grid paper', () => {
  it('draws both directions 5mm apart from the displayed top-left corner', async () => {
    const doc = await blankDoc()
    expect(drawNotePaper(doc.getPage(0), 'grid')).toBe(true)
    const [ops] = await pageContents(await doc.save({ useObjectStreams: false }))
    const step = mmToPt(NOTE_GRID_SPACING_MM)
    const { h, v } = lines(ops)
    expect(h.length).toBe(Math.ceil(A4[1] / step) - 1)
    expect(v.length).toBe(Math.ceil(A4[0] / step) - 1)
    expect(v[0]).toBeCloseTo(step, 1)
    expect(h[0]).toBeCloseTo(A4[1] - step, 1)
  })

  it('starts from the displayed top-left corner on rotated pages', () => {
    const box: [number, number, number, number] = [0, 0, 100, 100]
    const at = (rotation: number) =>
      lines(notePaperOperators('grid', box, rotation, { spacing: 40 })!)
    expect(at(0)).toEqual({ h: [60, 20], v: [40, 80] })
    expect(at(90)).toEqual({ h: [40, 80], v: [40, 80] })
    expect(at(180)).toEqual({ h: [40, 80], v: [60, 20] })
    expect(at(270)).toEqual({ h: [60, 20], v: [60, 20] })
  })
})

describe('page structure', () => {
  it('puts the paper under the page content already there', async () => {
    const doc = await blankDoc()
    const page = doc.getPage(0)
    page.drawText('hello', { x: 50, y: 700, size: 12 })
    drawNotePaper(page, 'lined')
    const contents = await pageContents(await doc.save({ useObjectStreams: false }))
    expect(contents.length).toBeGreaterThan(1)
    expect(contents[0]).toContain(' RG')
    expect(contents.slice(1).join('\n')).toContain('Tj')
  })

  it('uses the CropBox when there is one and the page rotation', async () => {
    const doc = await blankDoc(90)
    const page = doc.getPage(0)
    page.node.set(PDFName.of('CropBox'), doc.context.obj([0, 0, 100, 200]))
    drawNotePaper(page, 'lined', { spacing: 30 })
    const [ops] = await pageContents(await doc.save({ useObjectStreams: false }))
    expect(lines(ops)).toEqual({ h: [], v: [30, 60, 90] })
  })

  it('rejects a spacing too small to draw', () => {
    expect(() => notePaperOperators('grid', [0, 0, 100, 100], 0, { spacing: 0 })).toThrow()
    expect(() => notePaperOperators('grid', [0, 0, 100, 100], 0, { spacing: Number.NaN })).toThrow()
  })
})
