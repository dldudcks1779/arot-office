import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFHexString, PDFName } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { hasSignatureMark, markSignature } from '../src/main/signature-mark'
import { countDictEntries, pdfObjectGraph } from './helpers/pdf-object-graph'

/** A page with one hand-drawn Ink annotation, built like save-pdf's drawing writer */
async function inkDoc(mark: boolean): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([600, 800])
  const ap = doc.context.stream('1.5 w 1 J 1 j 0 0 0 RG\n100 100 m\n150 120 l\nS', {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [96.5, 96.5, 153.5, 123.5],
  })
  const annot = doc.context.obj({
    Type: 'Annot',
    Subtype: 'Ink',
    Rect: [96.5, 96.5, 153.5, 123.5],
    InkList: [[100, 100, 150, 120]],
    F: 4,
    P: page.ref,
    C: [0, 0, 0],
    BS: { W: 1.5 },
    AP: { N: doc.context.register(ap) },
  })
  annot.set(PDFName.of('T'), PDFHexString.fromText('GenOffice'))
  if (mark) markSignature(annot)
  page.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(annot)]))
  return doc.save({ useObjectStreams: false })
}

function firstAnnot(doc: PDFDocument): PDFDict {
  return doc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray).lookup(0, PDFDict)
}

describe('signature mark', () => {
  it('writes /GenOfficeSignature true on the annotation', async () => {
    const bytes = await inkDoc(true)
    expect(Buffer.from(bytes).toString('latin1')).toContain('/GenOfficeSignature true')
    const annot = firstAnnot(await PDFDocument.load(bytes))
    expect(annot.get(PDFName.of('GenOfficeSignature'))).toBe(PDFBool.True)
    expect(hasSignatureMark(annot)).toBe(true)
    expect(await countDictEntries(bytes, 'GenOfficeSignature', 'true')).toBe(1)
  })

  it('changes nothing else: the graph without that key equals the unmarked one', async () => {
    const plain = await inkDoc(false)
    const marked = await inkDoc(true)
    expect(Buffer.from(marked).equals(Buffer.from(plain))).toBe(false)
    const without = await pdfObjectGraph(marked, { omitKeys: ['GenOfficeSignature'] })
    expect(without).toBe(await pdfObjectGraph(plain))
    // The comparison does see the key when it is not left out
    expect(await pdfObjectGraph(marked)).not.toBe(await pdfObjectGraph(plain))
  })

  it('is idempotent', async () => {
    const doc = await PDFDocument.create()
    const dict = doc.context.obj({ Type: 'Annot', Subtype: 'Ink' })
    markSignature(dict)
    markSignature(dict)
    expect(dict.entries().filter(([k]) => k.asString() === '/GenOfficeSignature')).toHaveLength(1)
  })

  it('reads an unmarked or differently valued annotation as not a signature', async () => {
    const annot = firstAnnot(await PDFDocument.load(await inkDoc(false)))
    expect(hasSignatureMark(annot)).toBe(false)
    annot.set(PDFName.of('GenOfficeSignature'), PDFBool.False)
    expect(hasSignatureMark(annot)).toBe(false)
    annot.set(PDFName.of('GenOfficeSignature'), PDFName.of('true'))
    expect(hasSignatureMark(annot)).toBe(false)
  })
})

describe('pdfObjectGraph helper', () => {
  it('notices any other difference in the annotation', async () => {
    const plain = await inkDoc(false)
    const doc = await PDFDocument.load(plain)
    firstAnnot(doc).set(PDFName.of('F'), doc.context.obj(0))
    const changed = await doc.save({ useObjectStreams: false })
    expect(await pdfObjectGraph(changed)).not.toBe(await pdfObjectGraph(plain))
  })

  it('ignores dictionary key order and object numbering', async () => {
    const plain = await inkDoc(false)
    const doc = await PDFDocument.load(plain)
    const annot = firstAnnot(doc)
    const entries = annot.entries()
    for (const [k] of entries) annot.delete(k)
    for (const [k, v] of [...entries].reverse()) annot.set(k, v)
    const reordered = await doc.save({ useObjectStreams: true })
    expect(Buffer.from(reordered).equals(Buffer.from(plain))).toBe(false)
    expect(await pdfObjectGraph(reordered)).toBe(await pdfObjectGraph(plain))
  })
})
