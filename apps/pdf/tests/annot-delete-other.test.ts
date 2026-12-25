// Deleting the other annotation kinds "remove margin" lists (spec S11): a picture
// signature (Stamp), a link and the kinds other apps leave go with the margin, matched
// like every saved delete (object number, else subtype + /Rect). Form fields (Widget)
// are not annotations the delete addresses: they stay.
import { describe, expect, it } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from 'pdf-lib'
import { applyAnnotDeletes } from '../src/main/annot-delete'
import { applySaveRequest } from '../src/main/save-pdf'
import {
  SAVED_OTHER_SUBTYPE_BY_NAME,
  savedOtherSubtypeOf,
  type AnnotDeleteInput,
  type SavePdfRequest,
} from '../src/shared/ipc'

type Rect = [number, number, number, number]

const OTHER_NAMES = Object.keys(SAVED_OTHER_SUBTYPE_BY_NAME)

/** A one-page PDF with one annotation of every other kind, a Widget and an Ink, each at its own rect. */
async function otherKindsPdf(): Promise<{ bytes: Uint8Array; rects: Map<string, Rect> }> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([612, 792])
  const rects = new Map<string, Rect>()
  const refs: PDFRef[] = []
  for (const [i, name] of [...OTHER_NAMES, 'Widget', 'Ink'].entries()) {
    const rect: Rect = [
      10 + (i % 5) * 110,
      10 + Math.floor(i / 5) * 60,
      90 + (i % 5) * 110,
      50 + Math.floor(i / 5) * 60,
    ]
    rects.set(name, rect)
    refs.push(
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: name,
          Rect: rect,
          F: 4,
          ...(name === 'Ink' ? { InkList: [[rect[0], rect[1], rect[2], rect[3]]] } : {}),
          ...(name === 'Widget' ? { FT: 'Btn', T: 'Sign here' } : {}),
        }),
      ),
    )
  }
  page.node.set(PDFName.of('Annots'), doc.context.obj(refs))
  return { bytes: await doc.save({ useObjectStreams: false }), rects }
}

async function annotsOf(bytes: Uint8Array): Promise<{ subtype: string; objNum: number }[]> {
  const doc = await PDFDocument.load(bytes)
  const annots = doc.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray)
  const out: { subtype: string; objNum: number }[] = []
  for (let i = 0; i < (annots?.size() ?? 0); i++) {
    const ref = annots!.get(i) as PDFRef
    const dict = annots!.lookup(i, PDFDict)
    out.push({
      subtype: dict.lookup(PDFName.of('Subtype'), PDFName).decodeText(),
      objNum: ref.objectNumber,
    })
  }
  return out
}

async function deleteOf(bytes: Uint8Array, rects: Map<string, Rect>, name: string) {
  const a = (await annotsOf(bytes)).find((x) => x.subtype === name)!
  return {
    pageIndex: 0,
    objNum: a.objNum,
    subtype: SAVED_OTHER_SUBTYPE_BY_NAME[name]!,
    rect: rects.get(name)!,
  } satisfies AnnotDeleteInput
}

describe('the other annotation kinds a margin removal deletes', () => {
  it('names every addressable kind but Widget, Popup and the kinds the ink tools already have', () => {
    expect(SAVED_OTHER_SUBTYPE_BY_NAME).toMatchObject({ Stamp: 'stamp', Link: 'link' })
    for (const name of ['Widget', 'Popup', 'Ink', 'Text', 'Highlight', 'FreeText', 'Square'])
      expect(SAVED_OTHER_SUBTYPE_BY_NAME[name]).toBeUndefined()
    expect(savedOtherSubtypeOf('Stamp')).toBe('stamp')
    // a file's /Subtype is any name: inherited object keys are not kinds
    for (const name of ['Widget', 'constructor', 'toString', '__proto__'])
      expect(savedOtherSubtypeOf(name)).toBeNull()
  })

  for (const name of OTHER_NAMES) {
    it(`removes exactly the addressed ${name}`, async () => {
      const { bytes, rects } = await otherKindsPdf()
      const before = (await annotsOf(bytes)).map((a) => a.subtype)
      const out = await applyAnnotDeletes(bytes, [await deleteOf(bytes, rects, name)])
      expect((await annotsOf(out)).map((a) => a.subtype)).toEqual(before.filter((s) => s !== name))
    })
  }

  it('falls back to subtype + rect when the object number moved', async () => {
    const { bytes, rects } = await otherKindsPdf()
    const stamp = await deleteOf(bytes, rects, 'Stamp')
    const link = await deleteOf(bytes, rects, 'Link')
    const out = await applyAnnotDeletes(bytes, [{ ...stamp, objNum: link.objNum }])
    const left = (await annotsOf(out)).map((a) => a.subtype)
    expect(left).not.toContain('Stamp')
    expect(left).toContain('Link')
  })

  it('does not take a form field (Widget) or an annotation of another kind at the same rect', async () => {
    const { bytes, rects } = await otherKindsPdf()
    const widget = (await annotsOf(bytes)).find((a) => a.subtype === 'Widget')!
    const asStamp: AnnotDeleteInput = {
      pageIndex: 0,
      objNum: widget.objNum,
      subtype: 'stamp',
      rect: rects.get('Widget')!,
    }
    expect(await applyAnnotDeletes(bytes, [asStamp])).toBe(bytes)
    const link = await deleteOf(bytes, rects, 'Link')
    expect(await applyAnnotDeletes(bytes, [{ ...link, subtype: 'stamp' }])).toBe(bytes)
  })

  it('goes through the save request like any saved delete', async () => {
    const { bytes, rects } = await otherKindsPdf()
    const request: SavePdfRequest = {
      path: '/tmp/test.pdf',
      markups: [],
      drawings: [],
      formValues: [],
      stamps: [],
      annotDeletes: [await deleteOf(bytes, rects, 'Stamp'), await deleteOf(bytes, rects, 'Link')],
    }
    const { bytes: out } = await applySaveRequest(bytes, request)
    const left = (await annotsOf(out)).map((a) => a.subtype)
    expect(left).not.toContain('Stamp')
    expect(left).not.toContain('Link')
    expect(left).toContain('Widget')
    expect(left).toContain('Ink')
  })
})
