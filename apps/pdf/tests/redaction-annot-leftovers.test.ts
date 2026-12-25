import { describe, expect, it } from 'vitest'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
} from 'pdf-lib'
import { cutRemovedAnnotations } from '../src/main/annot-leftovers'
import { redactPdf } from '../src/main/redaction'

const N = (s: string) => PDFName.of(s)
/** Covers the marked line and nothing at x > 220 */
const AREA = { pageIndex: 0, rect: [40, 290, 210, 330] as [number, number, number, number] }
const INSIDE = [50, 300, 200, 320]
const OUTSIDE = [300, 100, 390, 160]

type Fields = Record<string, unknown>

/** One page with a line of text; `build` adds annotations and returns those it lists. */
async function file(
  build: (add: (fields: Fields) => PDFRef, doc: PDFDocument, page: PDFRef) => PDFRef[],
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([400, 400])
  page.drawText('body', { x: 60, y: 305, font: await doc.embedFont(StandardFonts.Helvetica) })
  const add = (fields: Fields) =>
    doc.context.register(doc.context.obj({ Type: 'Annot', ...fields } as never))
  page.node.set(N('Annots'), doc.context.obj(build(add, doc, page.ref)))
  return doc.save({ useObjectStreams: false })
}

/** Everything readable in the file: strings and decoded streams, reached or not */
async function textOf(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes)
  let out = Buffer.from(bytes).toString('latin1')
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    out += object.toString()
    if (!(object instanceof PDFRawStream)) continue
    try {
      out += Buffer.from(decodePDFRawStream(object).decode()).toString('latin1')
    } catch {
      // an undecodable stream holds no text of ours
    }
  }
  return out
}

async function annotsOf(bytes: Uint8Array): Promise<PDFDict[]> {
  const doc = await PDFDocument.load(bytes)
  const list = doc.getPage(0).node.lookupMaybe(N('Annots'), PDFArray)
  return list ? list.asArray().map((_, i) => list.lookup(i, PDFDict)) : []
}

const highlight = (contents: string, more: Fields = {}): Fields => ({
  Subtype: 'Highlight',
  Rect: INSIDE,
  QuadPoints: [50, 320, 200, 320, 50, 300, 200, 300],
  Contents: PDFString.of(contents),
  ...more,
})

describe('permanent redaction takes a covered comment out of the file', () => {
  it('when its popup lies outside the area', async () => {
    const input = await file((add, doc) => {
      const mark = add(highlight('SECRETMEMO'))
      const popup = add({ Subtype: 'Popup', Rect: OUTSIDE, Parent: mark })
      doc.context.lookup(mark, PDFDict).set(N('Popup'), popup)
      return [mark, popup]
    })
    expect(await textOf(input)).toContain('SECRETMEMO')
    const out = await redactPdf(input, [AREA])
    expect(await textOf(out)).not.toContain('SECRETMEMO')
    expect(await annotsOf(out)).toHaveLength(0)
  })

  it('with the replies to it, wherever they lie, and their popups', async () => {
    const input = await file((add) => {
      const mark = add(highlight('SECRETMEMO'))
      const reply = add({
        Subtype: 'Text',
        Rect: OUTSIDE,
        IRT: mark,
        Contents: PDFString.of('SECRETREPLY'),
      })
      const answer = add({
        Subtype: 'Text',
        Rect: OUTSIDE,
        IRT: reply,
        Contents: PDFString.of('SECRETANSWER'),
      })
      const popup = add({ Subtype: 'Popup', Rect: OUTSIDE, Parent: answer })
      return [mark, reply, answer, popup]
    })
    const out = await redactPdf(input, [AREA])
    expect(await textOf(out)).not.toMatch(/SECRET/)
    expect(await annotsOf(out)).toHaveLength(0)
  })

  it('and keeps other marks: a separate note, and one only grouped with it', async () => {
    const input = await file((add) => {
      const mark = add(highlight('SECRETMEMO'))
      const grouped = add({ Subtype: 'Square', Rect: OUTSIDE, IRT: mark, RT: 'Group' })
      const note = add({ Subtype: 'Text', Rect: OUTSIDE, Contents: PDFString.of('PUBLICNOTE') })
      const popup = add({ Subtype: 'Popup', Rect: OUTSIDE, Parent: note })
      return [mark, grouped, note, popup]
    })
    const out = await redactPdf(input, [AREA])
    const text = await textOf(out)
    expect(text).not.toContain('SECRETMEMO')
    expect(text).toContain('PUBLICNOTE')
    const kinds = (await annotsOf(out)).map((a) => String(a.get(N('Subtype'))))
    expect(kinds).toEqual(['/Square', '/Text', '/Popup'])
    expect((await annotsOf(out))[0]!.has(N('IRT'))).toBe(false)
  })

  it('when the structure tree refers to it, along with the text kept there', async () => {
    const input = await file((add, doc, page) => {
      const box = add({
        Subtype: 'FreeText',
        Rect: INSIDE,
        DA: PDFString.of('/Helv 12 Tf 0 g'),
        Contents: PDFString.of('SECRETBOX'),
        StructParent: 0,
      })
      const ctx = doc.context
      const marked = ctx.register(
        ctx.obj({
          Type: 'StructElem',
          S: 'Annot',
          Alt: PDFString.of('SECRETALT'),
          K: [{ Type: 'OBJR', Obj: box, Pg: page }],
        } as never),
      )
      const other = ctx.register(
        ctx.obj({ Type: 'StructElem', S: 'P', Alt: PDFString.of('PUBLICALT') } as never),
      )
      const root = ctx.register(
        ctx.obj({
          Type: 'StructTreeRoot',
          K: [marked, other],
          ParentTree: { Nums: [0, marked] },
        } as never),
      )
      doc.catalog.set(N('StructTreeRoot'), root)
      return [box]
    })
    const out = await redactPdf(input, [AREA])
    const text = await textOf(out)
    expect(text).not.toMatch(/SECRET/)
    expect(text).toContain('PUBLICALT')
    const root = (await PDFDocument.load(out)).catalog.lookup(N('StructTreeRoot'), PDFDict)
    expect(root.lookup(N('K'), PDFArray).size()).toBe(2)
  })
})

describe('cutRemovedAnnotations', () => {
  it('leaves the bytes alone when nothing of the removed annotations is there', async () => {
    const input = await file((add) => [add(highlight('a'))])
    expect(await cutRemovedAnnotations(input, new Set())).toBeNull()
    expect(await cutRemovedAnnotations(input, new Set([9999]))).toBeNull()
  })
})
