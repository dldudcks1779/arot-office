// @vitest-environment node
/**
 * What an ordinary save leaves behind when the ink tools delete or rewrite a saved
 * annotation (spec S13): a rewrite keeps the comment, subject and name written on it and
 * takes over its popup and its place in the structure tree; a delete takes the popup and
 * the text out of the file and keeps other people's answers.
 */
import { describe, expect, it } from 'vitest'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFString,
  decodePDFRawStream,
} from 'pdf-lib'
import { applyAnnotDeletesWithRewrites } from '../src/main/annot-delete'
import { removedAnnotsLeftIn } from '../src/main/annot-leftovers'
import { applySaveRequest } from '../src/main/save-pdf'
import { readEditableAnnots } from '../src/main/read-editable-annots'
import type { AnnotDeleteInput, DrawingInput, SavePdfRequest } from '../src/shared/ipc'
import { buildAnnotPdf, readAnnots, stringOf } from './annot-rewrite-helpers'

const N = (s: string) => PDFName.of(s)
const RECT: [number, number, number, number] = [100, 100, 200, 200]
const RED: [number, number, number] = [1, 0, 0]

const request = (over: Partial<SavePdfRequest>): SavePdfRequest => ({
  path: '/tmp/keeps.pdf',
  markups: [],
  drawings: [],
  formValues: [],
  stamps: [],
  ...over,
})

const del = (
  objNum: number,
  subtype: AnnotDeleteInput['subtype'],
  over: Partial<AnnotDeleteInput> = {},
): AnnotDeleteInput => ({ pageIndex: 0, objNum, subtype, rect: RECT, ...over })

const ink = (y: number, replaces?: string): DrawingInput => ({
  kind: 'ink',
  pageIndex: 0,
  color: RED,
  width: 2,
  tool: 'ballpoint',
  paths: [[110, y, 190, y]],
  ...(replaces ? { replaces } : {}),
})

const line = (
  from: [number, number],
  to: [number, number],
  replaces: string,
): Extract<DrawingInput, { kind: 'line' }> => ({
  kind: 'line',
  pageIndex: 0,
  color: RED,
  width: 1,
  from,
  to,
  replaces,
})

/** Every string (decoded) and stream in the file, reached or not */
async function everything(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes)
  let out = ''
  const add = (v: unknown): void => {
    if (v instanceof PDFString || v instanceof PDFHexString) out += `${v.decodeText()}\n`
    else if (v instanceof PDFArray) v.asArray().forEach(add)
    else if (v instanceof PDFDict) v.entries().forEach(([, value]) => add(value))
    else if (v instanceof PDFRawStream) {
      add(v.dict)
      out += `${Buffer.from(decodePDFRawStream(v).decode()).toString('latin1')}\n`
    }
  }
  for (const [, object] of doc.context.enumerateIndirectObjects()) add(object)
  return out
}

describe('the comment on a rewritten annotation', () => {
  it('stays, with its subject and name, on the first of the drawings that replace it', async () => {
    const { bytes, objNums } = await buildAnnotPdf([
      {
        subtype: 'Ink',
        rect: RECT,
        inkList: [
          [110, 110, 190, 110],
          [110, 190, 190, 190],
        ],
        contents: '이 부분을 확인해 주세요',
        nm: 'mark-1',
      },
    ])
    const doc = await PDFDocument.load(bytes)
    doc.context.lookup(PDFRef.of(objNums[0]!), PDFDict).set(N('Subj'), PDFString.of('Pencil'))
    const out = await applySaveRequest(
      await doc.save({ useObjectStreams: false }),
      request({
        annotDeletes: [del(objNums[0]!, 'ink', { replaceKey: 'k' })],
        drawings: [ink(110, 'k'), ink(190, 'k'), ink(150)],
      }),
    )
    const read = (await readAnnots(out.bytes)).map(({ dict }) =>
      ['Contents', 'Subj', 'NM'].map((key) => stringOf(dict, key)),
    )
    expect(read).toEqual([
      ['이 부분을 확인해 주세요', 'Pencil', 'mark-1'],
      [undefined, undefined, undefined],
      [undefined, undefined, undefined],
    ])
  })

  it('stays on a shape', async () => {
    const { bytes, objNums } = await buildAnnotPdf([
      { subtype: 'Square', rect: RECT, contents: 'Please check this figure' },
    ])
    const out = await applySaveRequest(
      bytes,
      request({
        annotDeletes: [del(objNums[0]!, 'square', { replaceKey: 'k' })],
        drawings: [
          {
            kind: 'rect',
            pageIndex: 0,
            color: RED,
            width: 3,
            rect: RECT,
            replaces: 'k',
            contentsRaw: 'what a screen sends is not believed',
          },
        ],
      }),
    )
    const [annot] = await readAnnots(out.bytes)
    expect(stringOf(annot!.dict, 'Contents')).toBe('Please check this figure')
  })

  it('is the label of a measuring line, which its appearance still draws', async () => {
    const { bytes } = await buildAnnotPdf([])
    const label = '7.10 cm (a)'
    const saved = await applySaveRequest(
      bytes,
      request({
        drawings: [
          {
            kind: 'measure',
            pageIndex: 0,
            color: [0, 0, 0],
            width: 1,
            from: [100, 300],
            to: [300, 300],
            label,
          },
        ],
      }),
    )
    const [read] = (await readEditableAnnots(saved.bytes, [0]))[0]!.annots
    expect(read).toMatchObject({ type: 'line', contents: label })
    expect(read).not.toHaveProperty('lineEndings')
    const out = await applySaveRequest(
      saved.bytes,
      request({
        annotDeletes: [del(read!.objNum, 'line', { rect: read!.rect, replaceKey: 'k' })],
        drawings: [line([100, 300], [300, 300], 'k')],
      }),
    )
    const [annot] = await readAnnots(out.bytes)
    expect(stringOf(annot!.dict, 'Contents')).toBe(label)
    const text = await everything(out.bytes)
    expect(text).toContain('1 0 0 rg /F1 9 Tf')
    expect(text).toContain('(7.10 cm \\(a\\)) Tj')
  })

  it('does not become a comment on what is left of a measuring line cut by the eraser', async () => {
    const { bytes } = await buildAnnotPdf([])
    const saved = await applySaveRequest(
      bytes,
      request({
        drawings: [
          {
            kind: 'measure',
            pageIndex: 0,
            color: RED,
            width: 1,
            from: [100, 300],
            to: [300, 300],
            label: '12.3 cm',
          },
        ],
      }),
    )
    const [read] = (await readEditableAnnots(saved.bytes, [0]))[0]!.annots
    const out = await applySaveRequest(
      saved.bytes,
      request({
        annotDeletes: [del(read!.objNum, 'line', { rect: read!.rect, replaceKey: 'k' })],
        drawings: [ink(300, 'k'), ink(310, 'k')],
      }),
    )
    const annots = await readAnnots(out.bytes)
    expect(annots.map((a) => [a.subtype, stringOf(a.dict, 'Contents')])).toEqual([
      ['Ink', undefined],
      ['Ink', undefined],
    ])
    expect(await everything(out.bytes)).not.toContain('12.3 cm')
  })

  it('on a plain line of another app is not drawn as a label', async () => {
    const { bytes, objNums } = await buildAnnotPdf([
      {
        subtype: 'Line',
        rect: RECT,
        line: [100, 100, 200, 200],
        contents: 'why this line?',
        ap: { content: '1 w 100 100 m 200 200 l S', bbox: RECT },
      },
    ])
    const out = await applySaveRequest(
      bytes,
      request({
        annotDeletes: [del(objNums[0]!, 'line', { replaceKey: 'k' })],
        drawings: [line([100, 100], [200, 200], 'k')],
      }),
    )
    expect(stringOf((await readAnnots(out.bytes))[0]!.dict, 'Contents')).toBe('why this line?')
    expect(await everything(out.bytes)).not.toContain('Tj')
  })
})

describe('the popup of an annotation', () => {
  const spec = {
    subtype: 'Square' as const,
    rect: RECT,
    contents: 'SECRETCOMMENT',
    popup: true,
    ap: { content: '(SECRETDRAWN) Tj', bbox: [100, 100, 200, 200] },
  }

  it('goes with a deleted one, and nothing of its text stays in the file', async () => {
    const { bytes, objNums } = await buildAnnotPdf([
      spec,
      { subtype: 'Circle', rect: [300, 300, 350, 350], popup: true, contents: 'OTHER' },
    ])
    const out = await applySaveRequest(
      bytes,
      request({ annotDeletes: [del(objNums[0]!, 'square')] }),
    )
    expect((await readAnnots(out.bytes)).map((a) => a.subtype)).toEqual(['Circle', 'Popup'])
    const text = await everything(out.bytes)
    expect(text).toContain('OTHER')
    expect(text).not.toContain('SECRET')
  })

  it('goes too when only the annotation names it', async () => {
    const { bytes, objNums } = await buildAnnotPdf([spec])
    const doc = await PDFDocument.load(bytes)
    const popup = doc.context.lookup(PDFRef.of(objNums[0]!), PDFDict).lookup(N('Popup'), PDFDict)
    popup.delete(N('Parent'))
    const out = await applySaveRequest(
      await doc.save({ useObjectStreams: false }),
      request({ annotDeletes: [del(objNums[0]!, 'square')] }),
    )
    expect(await readAnnots(out.bytes)).toEqual([])
  })

  it('belongs to the new annotation after a rewrite, and the old one is gone', async () => {
    const { bytes, objNums } = await buildAnnotPdf([spec])
    const out = await applySaveRequest(
      bytes,
      request({
        annotDeletes: [del(objNums[0]!, 'square', { replaceKey: 'k' })],
        drawings: [{ kind: 'rect', pageIndex: 0, color: RED, width: 3, rect: RECT, replaces: 'k' }],
      }),
    )
    const annots = await readAnnots(out.bytes)
    expect(annots.map((a) => a.subtype)).toEqual(['Popup', 'Square'])
    const [popup, square] = annots
    expect((popup!.dict.get(N('Parent')) as PDFRef).objectNumber).toBe(square!.objNum)
    expect((square!.dict.get(N('Popup')) as PDFRef).objectNumber).toBe(popup!.objNum)
    expect(stringOf(square!.dict, 'Contents')).toBe('SECRETCOMMENT')
    expect(await everything(out.bytes)).not.toContain('SECRETDRAWN')
  })

  it('stays, as before, when a sticky note is deleted', async () => {
    const { bytes, objNums } = await buildAnnotPdf([
      { subtype: 'Text', rect: RECT, contents: 'note', popup: true },
    ])
    const out = await applySaveRequest(
      bytes,
      request({ annotDeletes: [del(objNums[0]!, 'note', { contents: 'note' })] }),
    )
    expect((await readAnnots(out.bytes)).map((a) => a.subtype)).toEqual(['Popup'])
  })
})

describe('looking for what a delete left behind', () => {
  const removed = (objNum: number, popupNum = 0) => ({
    objNum,
    popupNum,
    subtype: 'ink' as const,
  })
  const file = (text: string) => Buffer.from(text, 'latin1')

  it('takes a number for itself only, and finds the popup by its own', () => {
    const bytes = file('%PDF-1.7\r\n112 0 obj\r\n<<>>\r\n7 0 obj <<>> 0 obj 30 0 objx 0 0 obj')
    const asked = [removed(12), removed(2), removed(112), removed(5, 7), removed(30), removed(0)]
    expect(removedAnnotsLeftIn(bytes, asked).map((r) => r.objNum)).toEqual([112, 5, 30])
    expect(removedAnnotsLeftIn(file('4 0 obj'), [removed(4)])).toHaveLength(1)
    expect(removedAnnotsLeftIn(file('4 0 ob'), [removed(4)])).toEqual([])
  })

  it('reads the file once, however many annotations went', () => {
    const bytes = new Uint8Array(20 * 1024 * 1024)
    // bytes that look like nothing, as compressed pictures do
    for (let i = 0, x = 1; i < bytes.length; i++) bytes[i] = (x = (x * 48271) % 2147483647) >> 8
    const asked = Array.from({ length: 3000 }, (_, i) => removed(1000 + i, 5000 + i))
    const start = performance.now()
    expect(removedAnnotsLeftIn(bytes, asked)).toEqual([])
    expect(performance.now() - start).toBeLessThan(2000)
  })

  it('works on a file that keeps its annotations in object streams', async () => {
    const built = await buildAnnotPdf([
      { subtype: 'Square', rect: RECT, contents: 'SECRETCOMMENT', popup: true },
    ])
    const packed = await (await PDFDocument.load(built.bytes)).save({ useObjectStreams: true })
    expect(Buffer.from(packed).includes('/ObjStm')).toBe(true)
    const [square] = await readAnnots(packed)
    const deletes = [del(square!.objNum, 'square')]
    // PDFium, whose output is searched, unpacks every object it keeps
    const stage = await applyAnnotDeletesWithRewrites(packed, deletes)
    expect(Buffer.from(stage.bytes).includes('/ObjStm')).toBe(false)
    expect(removedAnnotsLeftIn(stage.bytes, stage.removed)).toEqual(stage.removed)
    const out = await applySaveRequest(packed, request({ annotDeletes: deletes }))
    expect(await readAnnots(out.bytes)).toEqual([])
    expect(await everything(out.bytes)).not.toContain('SECRET')
  })
})

describe('a page whose /Annots is no array', () => {
  const malformed = async () => {
    const { bytes, objNums } = await buildAnnotPdf([
      { subtype: 'Square', rect: RECT, contents: 'SECRETCOMMENT', popup: true },
    ])
    const doc = await PDFDocument.load(bytes)
    const annot = doc.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: RECT })
    doc.addPage([612, 792]).node.set(N('Annots'), doc.context.register(annot))
    doc.addPage([612, 792]).node.set(N('Annots'), doc.context.obj(7))
    return { bytes: await doc.save({ useObjectStreams: false }), objNum: objNums[0]! }
  }

  it('does not stop a delete or a rewrite on another page', async () => {
    const { bytes, objNum } = await malformed()
    const deleted = await applySaveRequest(
      bytes,
      request({ annotDeletes: [del(objNum, 'square')] }),
    )
    expect(await readAnnots(deleted.bytes)).toEqual([])
    expect(await everything(deleted.bytes)).not.toContain('SECRET')
    const rewritten = await applySaveRequest(
      bytes,
      request({
        annotDeletes: [del(objNum, 'square', { replaceKey: 'k' })],
        drawings: [{ kind: 'rect', pageIndex: 0, color: RED, width: 3, rect: RECT, replaces: 'k' }],
      }),
    )
    expect((await readAnnots(rewritten.bytes)).map((a) => a.subtype)).toEqual(['Popup', 'Square'])
  })

  it('can be written on', async () => {
    const { bytes } = await malformed()
    const drawings = [1, 2].map((pageIndex) => ({ ...ink(110), pageIndex }))
    const out = await applySaveRequest(bytes, request({ drawings }))
    const pages = await readEditableAnnots(out.bytes, [1, 2])
    expect(pages.map((p) => p.annots.map((a) => a.type))).toEqual([['ink'], ['ink']])
  })
})

describe('an answer to a deleted annotation', () => {
  it('stays as a comment of its own, and the deleted text does not', async () => {
    const { bytes, objNums } = await buildAnnotPdf([
      { subtype: 'Ink', rect: RECT, inkList: [[110, 110, 190, 190]], nm: 'SECRETNAME' },
      {
        subtype: 'Text',
        rect: [100, 180, 120, 200],
        contents: 'my answer',
        replyTo: 0,
        popup: true,
      },
    ])
    const out = await applySaveRequest(bytes, request({ annotDeletes: [del(objNums[0]!, 'ink')] }))
    const annots = await readAnnots(out.bytes)
    expect(annots.map((a) => a.subtype)).toEqual(['Text', 'Popup'])
    expect(stringOf(annots[0]!.dict, 'Contents')).toBe('my answer')
    expect(annots[0]!.dict.has(N('IRT'))).toBe(false)
    expect(annots[0]!.dict.has(N('RT'))).toBe(false)
    expect(await everything(out.bytes)).not.toContain('SECRETNAME')
  })
})

describe('an annotation in the structure tree of a tagged file', () => {
  /** A text box whose element holds only it, and an ink whose element also holds page text */
  async function tagged(): Promise<{ bytes: Uint8Array; box: number; mark: number }> {
    const doc = await PDFDocument.create()
    const page = doc.addPage([612, 792])
    const ctx = doc.context
    const annot = (fields: Record<string, unknown>) =>
      ctx.register(ctx.obj({ Type: 'Annot', Rect: RECT, F: 4, P: page.ref, ...fields } as never))
    const box = annot({
      Subtype: 'FreeText',
      DA: PDFString.of('/Helv 12 Tf 0 g'),
      Contents: PDFString.of('SECRETBOX'),
      StructParent: 0,
    })
    const mark = annot({ Subtype: 'Ink', InkList: [[110, 110, 190, 190]], StructParent: 1 })
    page.node.set(N('Annots'), ctx.obj([box, mark]))
    const element = (ref: PDFRef, kids: unknown[], alt: string) =>
      ctx.register(
        ctx.obj({
          Type: 'StructElem',
          S: 'Annot',
          Alt: PDFString.of(alt),
          K: [...kids, { Type: 'OBJR', Obj: ref, Pg: page.ref }],
        } as never),
      )
    const boxElement = element(box, [], 'SECRETALT')
    const markElement = element(mark, [0], 'KEPTALT')
    const root = ctx.obj({
      Type: 'StructTreeRoot',
      K: [boxElement, markElement],
      ParentTree: { Nums: [0, boxElement, 1, markElement] },
    } as never)
    doc.catalog.set(N('StructTreeRoot'), ctx.register(root))
    return {
      bytes: await doc.save({ useObjectStreams: false }),
      box: box.objectNumber,
      mark: mark.objectNumber,
    }
  }

  const treeOf = async (bytes: Uint8Array) => {
    const root = (await PDFDocument.load(bytes)).catalog.lookup(N('StructTreeRoot'), PDFDict)
    const elements = root.lookup(N('K'), PDFArray)
    return {
      kids: [0, 1].map((i) => elements.lookup(i, PDFDict).lookup(N('K'), PDFArray)),
      nums: root.lookup(N('ParentTree'), PDFDict).lookup(N('Nums'), PDFArray),
    }
  }

  it('leaves the tree when deleted, along with the text kept there', async () => {
    const { bytes, box, mark } = await tagged()
    const out = await applySaveRequest(
      bytes,
      request({ annotDeletes: [del(box, 'freetext'), del(mark, 'ink')] }),
    )
    expect(await readAnnots(out.bytes)).toEqual([])
    const text = await everything(out.bytes)
    expect(text).not.toContain('SECRET')
    // the second element still describes text of the page
    expect(text).toContain('KEPTALT')
    const { kids, nums } = await treeOf(out.bytes)
    expect(kids.map((k) => k.size())).toEqual([0, 1])
    expect(nums.size()).toBe(2)
    expect(String(nums.get(0))).toBe('1')
  })

  it('hands its place to the annotation that replaces it', async () => {
    const { bytes, mark } = await tagged()
    const out = await applySaveRequest(
      bytes,
      request({
        annotDeletes: [del(mark, 'ink', { replaceKey: 'k' })],
        drawings: [ink(150, 'k')],
      }),
    )
    const written = (await readAnnots(out.bytes)).find((a) => a.subtype === 'Ink')!
    expect(String(written.dict.get(N('StructParent')))).toBe('1')
    const { kids, nums } = await treeOf(out.bytes)
    expect((kids[1]!.lookup(1, PDFDict).get(N('Obj')) as PDFRef).objectNumber).toBe(written.objNum)
    expect(nums.size()).toBe(4)
  })
})

describe('a delete that leaves nothing behind', () => {
  it('does not touch what a later stage wrote under the number of the removed one', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([612, 792])
    const only = doc.context.register(
      doc.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: RECT }),
    )
    page.node.set(N('Annots'), doc.context.obj([only]))
    const out = await applySaveRequest(
      await doc.save({ useObjectStreams: false }),
      request({
        annotDeletes: [del(only.objectNumber, 'square')],
        blankPages: [{ pageIndex: 1, width: 300, height: 300, paper: 'grid' }],
        drawings: [{ kind: 'rect', pageIndex: 1, color: RED, width: 1, rect: [10, 10, 50, 50] }],
      }),
    )
    const saved = await PDFDocument.load(out.bytes)
    expect(saved.getPageCount()).toBe(2)
    expect(saved.getPage(1).node.lookup(N('Annots'), PDFArray).lookup(0, PDFDict)).toBeDefined()
  })
})
