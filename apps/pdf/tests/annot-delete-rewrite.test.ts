// Deleting saved pen, shape and text-box annotations, and the delete half of a
// rewrite (spec S13 "editing saved annotations"): per-key success and failure,
// refusing to rewrite an annotation that has replies, and the old /T and
// /CreationDate the rewrite copies.
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { applyAnnotDeletes, applyAnnotDeletesWithRewrites } from '../src/main/annot-delete'
import { selectRewriteDrawings } from '../src/main/annot-rewrite'
import { applySaveRequest } from '../src/main/save-pdf'
import type { AnnotDeleteInput, DrawingInput, SavePdfRequest } from '../src/shared/ipc'
import { buildAnnotPdf, readAnnots, numbers } from './annot-rewrite-helpers'
import type { AnnotSpec } from './annot-rewrite-helpers'

const request = (over: Partial<SavePdfRequest> = {}): SavePdfRequest => ({
  path: '/tmp/test.pdf',
  markups: [],
  drawings: [],
  formValues: [],
  stamps: [],
  ...over,
})

const SUBTYPE_KEY: Record<string, AnnotDeleteInput['subtype']> = {
  Ink: 'ink',
  Square: 'square',
  Circle: 'circle',
  Line: 'line',
  Polygon: 'polygon',
  PolyLine: 'polyline',
  FreeText: 'freetext',
}

/** Every drawn kind the save path writes, plus PolyLine and FreeText from another app */
async function everyKindPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([612, 792])
  const base = { pageIndex: 0, color: [0.2, 0.3, 0.9] as [number, number, number], width: 2 }
  const { bytes } = await applySaveRequest(
    await doc.save({ useObjectStreams: false }),
    request({
      drawings: [
        { ...base, kind: 'ink', paths: [[100, 100, 150, 130, 180, 110]] },
        { ...base, kind: 'rect', rect: [200, 200, 260, 240] },
        { ...base, kind: 'ellipse', rect: [300, 300, 360, 350] },
        { ...base, kind: 'line', from: [50, 500], to: [150, 520] },
        {
          ...base,
          kind: 'polygon',
          vertices: [
            [400, 400],
            [450, 420],
            [420, 470],
          ],
        },
      ],
    }),
  )
  // Append another app's PolyLine and FreeText to the same page
  const out = await PDFDocument.load(bytes)
  const page = out.getPage(0)
  const extra = [
    out.context.obj({
      Type: 'Annot',
      Subtype: 'PolyLine',
      Rect: [10, 10, 60, 40],
      Vertices: [12, 12, 30, 38, 58, 20],
    }),
    out.context.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [70, 600, 200, 640] }),
  ]
  for (const dict of extra) page.node.addAnnot(out.context.register(dict))
  return out.save({ useObjectStreams: false })
}

const deleteOf = async (bytes: Uint8Array, subtype: string): Promise<AnnotDeleteInput> => {
  const a = (await readAnnots(bytes)).find((x) => x.subtype === subtype)!
  return {
    pageIndex: 0,
    objNum: a.objNum,
    subtype: SUBTYPE_KEY[subtype]!,
    rect: numbers(a.dict, 'Rect') as [number, number, number, number],
  }
}

describe('deleting saved drawn annotations', () => {
  for (const subtype of Object.keys(SUBTYPE_KEY)) {
    it(`removes exactly the addressed ${subtype}`, async () => {
      const bytes = await everyKindPdf()
      const before = await readAnnots(bytes)
      const out = await applyAnnotDeletes(bytes, [await deleteOf(bytes, subtype)])
      const after = (await readAnnots(out)).map((a) => a.subtype)
      expect(after).toEqual(before.map((a) => a.subtype).filter((s) => s !== subtype))
    })
  }

  it('skips a stale object number whose rect matches nothing', async () => {
    const bytes = await everyKindPdf()
    const ink = await deleteOf(bytes, 'Ink')
    const square = await deleteOf(bytes, 'Square')
    // The Ink's number with a rect no annotation has: neither lookup matches
    const out = await applyAnnotDeletes(bytes, [{ ...square, objNum: ink.objNum, subtype: 'ink' }])
    expect(out).toBe(bytes)
  })

  it('falls back to subtype + rect when the object number moved', async () => {
    const bytes = await everyKindPdf()
    const square = await deleteOf(bytes, 'Square')
    const ink = await deleteOf(bytes, 'Ink')
    const out = await applyAnnotDeletes(bytes, [{ ...square, objNum: ink.objNum }])
    expect((await readAnnots(out)).map((a) => a.subtype)).not.toContain('Square')
    expect((await readAnnots(out)).map((a) => a.subtype)).toContain('Ink')
  })

  it('does not take a same-rect annotation of another kind', async () => {
    const bytes = await everyKindPdf()
    const square = await deleteOf(bytes, 'Square')
    const out = await applyAnnotDeletes(bytes, [{ ...square, subtype: 'circle' }])
    expect(out).toBe(bytes)
  })
})

describe('applyAnnotDeletesWithRewrites', () => {
  it('gives the same bytes as applyAnnotDeletes for plain deletes', async () => {
    const bytes = await everyKindPdf()
    const deletes = [await deleteOf(bytes, 'Ink'), await deleteOf(bytes, 'FreeText')]
    const plain = await applyAnnotDeletes(bytes, deletes)
    const detailed = await applyAnnotDeletesWithRewrites(bytes, deletes)
    expect(Buffer.from(detailed.bytes).equals(Buffer.from(plain))).toBe(true)
    expect(detailed.succeededReplaceKeys.size).toBe(0)
    expect(detailed.rewriteFailures).toEqual([])
  })

  it('reports each rewrite key as succeeded or not found', async () => {
    const bytes = await everyKindPdf()
    const ink = await deleteOf(bytes, 'Ink')
    const line = await deleteOf(bytes, 'Line')
    const out = await applyAnnotDeletesWithRewrites(bytes, [
      { ...ink, replaceKey: 'k-ink' },
      { ...line, rect: [1, 1, 2, 2], objNum: 9999, replaceKey: 'k-line' },
    ])
    expect([...out.succeededReplaceKeys]).toEqual(['k-ink'])
    expect(out.rewriteFailures).toEqual([
      { replaceKey: 'k-line', pageIndex: 0, objNum: 9999, reason: 'not-found' },
    ])
    const after = (await readAnnots(out.bytes)).map((a) => a.subtype)
    expect(after).not.toContain('Ink')
    expect(after).toContain('Line')
  })

  it('reports a key on a page that does not exist as not found', async () => {
    const bytes = await everyKindPdf()
    const ink = await deleteOf(bytes, 'Ink')
    const out = await applyAnnotDeletesWithRewrites(bytes, [
      { ...ink, pageIndex: 4, replaceKey: 'k' },
    ])
    expect(out.succeededReplaceKeys.size).toBe(0)
    expect(out.rewriteFailures.map((f) => f.reason)).toEqual(['not-found'])
    expect(out.bytes).toBe(bytes)
  })

  it('needs every delete of a key: a key with one failing delete removes nothing', async () => {
    const bytes = await everyKindPdf()
    const ink = await deleteOf(bytes, 'Ink')
    const square = await deleteOf(bytes, 'Square')
    const out = await applyAnnotDeletesWithRewrites(bytes, [
      { ...ink, replaceKey: 'k' },
      { ...square, rect: [1, 1, 2, 2], objNum: 9999, replaceKey: 'k' },
    ])
    expect(out.succeededReplaceKeys.size).toBe(0)
    expect(out.rewriteFailures).toHaveLength(1)
    expect(out.bytes).toBe(bytes)
  })

  describe('an annotation with replies', () => {
    const specs: AnnotSpec[] = [
      { subtype: 'Ink', rect: [100, 100, 200, 200], inkList: [[110, 110, 190, 190]] },
      {
        subtype: 'Text',
        rect: [100, 180, 120, 200],
        contents: 'about this stroke',
        replyTo: 0,
      },
      { subtype: 'Square', rect: [300, 300, 350, 350] },
    ]

    it('refuses the rewrite and keeps the annotation', async () => {
      const { bytes, objNums } = await buildAnnotPdf(specs)
      const out = await applyAnnotDeletesWithRewrites(bytes, [
        {
          pageIndex: 0,
          objNum: objNums[0]!,
          subtype: 'ink',
          rect: [100, 100, 200, 200],
          replaceKey: 'k',
        },
        {
          pageIndex: 0,
          objNum: objNums[2]!,
          subtype: 'square',
          rect: [300, 300, 350, 350],
          replaceKey: 'k2',
        },
      ])
      expect(out.rewriteFailures).toEqual([
        { replaceKey: 'k', pageIndex: 0, objNum: objNums[0]!, reason: 'has-replies' },
      ])
      expect([...out.succeededReplaceKeys]).toEqual(['k2'])
      expect((await readAnnots(out.bytes)).map((a) => a.subtype)).toEqual(['Ink', 'Text'])
    })

    it('still deletes it whole when no rewrite key is given', async () => {
      const { bytes, objNums } = await buildAnnotPdf(specs)
      const out = await applyAnnotDeletesWithRewrites(bytes, [
        { pageIndex: 0, objNum: objNums[0]!, subtype: 'ink', rect: [100, 100, 200, 200] },
      ])
      expect(out.rewriteFailures).toEqual([])
      expect((await readAnnots(out.bytes)).map((a) => a.subtype)).toEqual(['Text', 'Square'])
    })
  })

  it('reads the old /T and /CreationDate of each rewritten annotation', async () => {
    const { bytes, objNums } = await buildAnnotPdf([
      {
        subtype: 'Ink',
        rect: [100, 100, 200, 200],
        inkList: [[110, 110, 190, 190]],
        author: 'Kim Minji',
        creationDate: "D:20260810120000+09'00'",
      },
      { subtype: 'Square', rect: [300, 300, 350, 350] },
    ])
    const out = await applyAnnotDeletesWithRewrites(bytes, [
      {
        pageIndex: 0,
        objNum: objNums[0]!,
        subtype: 'ink',
        rect: [100, 100, 200, 200],
        replaceKey: 'a',
      },
      {
        pageIndex: 0,
        objNum: objNums[1]!,
        subtype: 'square',
        rect: [300, 300, 350, 350],
        replaceKey: 'b',
      },
    ])
    expect(out.rewriteOrigins.get('a')).toEqual({
      authorRaw: 'Kim Minji',
      creationDateRaw: "D:20260810120000+09'00'",
    })
    // No /T, no /CreationDate: none is invented
    expect(out.rewriteOrigins.get('b')).toEqual({})
  })
})

describe('selectRewriteDrawings', () => {
  const base = { pageIndex: 0, color: [0, 0, 0] as [number, number, number], width: 1 }
  const plain: DrawingInput = { ...base, kind: 'rect', rect: [1, 1, 5, 5] }
  const ok: DrawingInput = {
    ...base,
    kind: 'ink',
    paths: [[1, 1, 2, 2]],
    replaces: 'ok',
    authorRaw: 'screen value',
  }
  const failed: DrawingInput = { ...base, kind: 'ink', paths: [[3, 3, 4, 4]], replaces: 'bad' }
  const orphan: DrawingInput = { ...base, kind: 'line', from: [0, 0], to: [1, 1], replaces: 'x' }

  it('drops the drawings of keys whose delete did not succeed', () => {
    const out = selectRewriteDrawings([plain, ok, failed, orphan], {
      succeededReplaceKeys: new Set(['ok']),
      rewriteOrigins: new Map([['ok', { authorRaw: 'Lee', creationDateRaw: 'D:2025' }]]),
    })
    expect(out).toHaveLength(2)
    // Untouched drawings pass through as the same objects (no byte change)
    expect(out[0]).toBe(plain)
    expect(out[1]).toMatchObject({ replaces: 'ok', authorRaw: 'Lee', creationDateRaw: 'D:2025' })
  })

  it('takes the file as the truth: no old /T means no authorRaw', () => {
    const out = selectRewriteDrawings([ok], {
      succeededReplaceKeys: new Set(['ok']),
      rewriteOrigins: new Map([['ok', {}]]),
    })
    expect(out[0]).not.toHaveProperty('authorRaw')
    expect(out[0]).not.toHaveProperty('creationDateRaw')
  })

  it('returns the same array when nothing is a rewrite', () => {
    const list = [plain]
    expect(
      selectRewriteDrawings(list, { succeededReplaceKeys: new Set(), rewriteOrigins: new Map() }),
    ).toBe(list)
  })
})
