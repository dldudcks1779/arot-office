// In-place move of saved annotations (spec S13 "in-place move"): /Rect, the
// coordinate key and /GenOfficeInk /FP shift; the appearance stream, stacking
// order, author, /NM and /Popup stay.
import { describe, expect, it } from 'vitest'
import { PDFDict, PDFName, PDFRef } from 'pdf-lib'
import { applyAnnotMoves } from '../src/main/annot-rewrite'
import { inkFingerprint } from '../src/shared/ink-fingerprint'
import type { AnnotMoveInput } from '../src/shared/ipc'
import {
  appearanceOf,
  buildAnnotPdf,
  fpOf,
  inkListOf,
  numbers,
  readAnnots,
  stringOf,
} from './annot-rewrite-helpers'
import type { AnnotSpec } from './annot-rewrite-helpers'

const OUR_INK: AnnotSpec = {
  subtype: 'Ink',
  rect: [96, 96, 204.5, 154],
  inkList: [
    [100, 100, 150.25, 130.5, 200.5, 110],
    [120, 140, 121.33, 150],
  ],
  author: 'GenOffice',
  nm: 'ink-1',
  creationDate: "D:20261201090000+09'00'",
  genOfficeInk: {
    tool: 'Fountain',
    widths: [
      [1, 1.5, 2],
      [1, 1],
    ],
  },
  ap: { content: '0 0 1 rg\n100 100 m 150.25 130.5 l 200.5 110 l f', bbox: [96, 96, 204.5, 154] },
  popup: true,
}

/** Another app's pen: no /GenOfficeInk, a local-space appearance mapped with /Matrix */
const OTHER_INK: AnnotSpec = {
  subtype: 'Ink',
  rect: [300, 400, 360, 440],
  inkList: [[302.123456, 402.5, 358.9, 438.25]],
  author: 'Someone Else',
  ap: {
    content: '1 0 0 RG 2 w 2.12 2.5 m 58.9 38.25 l S',
    bbox: [0, 0, 60, 40],
    matrix: [1, 0, 0, 1, 0, 0],
  },
}

const LINE: AnnotSpec = {
  subtype: 'Line',
  rect: [46, 496, 154, 524],
  line: [50, 500, 150, 520],
  ap: { content: '50 500 m 150 520 l S', bbox: [46, 496, 154, 524] },
}

const POLYGON: AnnotSpec = {
  subtype: 'Polygon',
  rect: [400, 400, 450, 470],
  vertices: [400, 400, 450, 420, 420, 470],
  ap: { content: '400 400 m 450 420 l 420 470 l h S', bbox: [400, 400, 450, 470] },
}

const POLYLINE: AnnotSpec = {
  subtype: 'PolyLine',
  rect: [10, 10, 60, 40],
  vertices: [12, 12, 30, 38, 58, 20],
}

const SQUARE: AnnotSpec = {
  subtype: 'Square',
  rect: [200, 200, 260, 240],
  ap: { content: '200 200 60 40 re S', bbox: [200, 200, 260, 240] },
}

const FREETEXT: AnnotSpec = {
  subtype: 'FreeText',
  rect: [70, 600, 200, 640],
  contents: 'margin note',
  ap: { content: 'BT /Helv 12 Tf 72 620 Td (margin note) Tj ET', bbox: [70, 600, 200, 640] },
}

const moveOf = (
  spec: AnnotSpec,
  objNum: number,
  subtype: AnnotMoveInput['subtype'],
  dx: number,
  dy: number,
): AnnotMoveInput => ({
  pageIndex: 0,
  objNum,
  subtype,
  rect: spec.rect,
  dx,
  dy,
  ...(spec.contents !== undefined ? { contents: spec.contents } : {}),
})

const shifted = (values: number[], dx: number, dy: number) =>
  values.map((v, i) => v + (i % 2 === 0 ? dx : dy))

async function byObjNum(bytes: Uint8Array, objNum: number): Promise<PDFDict> {
  const a = (await readAnnots(bytes)).find((x) => x.objNum === objNum)
  if (!a) throw new Error(`annotation ${objNum} is gone`)
  return a.dict
}

describe('applyAnnotMoves', () => {
  it('returns the input bytes when there is nothing to move', async () => {
    const { bytes } = await buildAnnotPdf([OUR_INK])
    const out = await applyAnnotMoves(bytes, [])
    expect(out.bytes).toBe(bytes)
    expect(out.failures).toEqual([])
  })

  it('moves our ink: rect, rounded ink list and a fingerprint that still matches', async () => {
    const { bytes, objNums } = await buildAnnotPdf([OUR_INK, SQUARE])
    const before = await byObjNum(bytes, objNums[0]!)
    const apBefore = appearanceOf(before)
    const out = await applyAnnotMoves(bytes, [moveOf(OUR_INK, objNums[0]!, 'ink', 10.111, -20.5)])
    expect(out.failures).toEqual([])
    const after = await byObjNum(out.bytes, objNums[0]!)
    const rect = numbers(after, 'Rect')
    shifted(OUR_INK.rect, 10.111, -20.5).forEach((v, i) => expect(rect[i]).toBeCloseTo(v, 3))
    // Rounded to two decimals like a fresh write, so the fingerprint matches exactly
    const ink = inkListOf(after)
    expect(ink).toEqual([
      [110.11, 79.5, 160.36, 110, 210.61, 89.5],
      [130.11, 119.5, 131.44, 129.5],
    ])
    expect(fpOf(after)).toBe(inkFingerprint(ink))
    // The appearance stream and everything else stays
    expect(appearanceOf(after)).toEqual(apBefore)
    expect(stringOf(after, 'T')).toBe('GenOffice')
    expect(stringOf(after, 'NM')).toBe('ink-1')
    expect(stringOf(after, 'CreationDate')).toBe(OUR_INK.creationDate)
    expect(after.get(PDFName.of('Popup'))).toEqual(before.get(PDFName.of('Popup')))
    const widths = after.lookup(PDFName.of('GenOfficeInk'), PDFDict).lookup(PDFName.of('W'))
    expect(String(widths)).toBe('[ [ 1 1.5 2 ] [ 1 1 ] ]')
    // Stacking order and object numbers are unchanged
    expect((await readAnnots(out.bytes)).map((a) => a.objNum)).toEqual(
      (await readAnnots(bytes)).map((a) => a.objNum),
    )
  })

  it('keeps a stale fingerprint stale (another app changed the ink list)', async () => {
    const stale: AnnotSpec = {
      ...OUR_INK,
      popup: false,
      genOfficeInk: {
        tool: 'Fountain',
        fp: '0123456789abcdef',
        widths: [
          [1, 1, 1],
          [1, 1],
        ],
      },
    }
    const { bytes, objNums } = await buildAnnotPdf([stale])
    const out = await applyAnnotMoves(bytes, [moveOf(stale, objNums[0]!, 'ink', 5, 5)])
    const after = await byObjNum(out.bytes, objNums[0]!)
    expect(fpOf(after)).toBe('0123456789abcdef')
    expect(inkListOf(after)[0]).toEqual(shifted(stale.inkList![0]!, 5, 5))
  })

  it("keeps another app's ink appearance and moves its ink list", async () => {
    const { bytes, objNums } = await buildAnnotPdf([OTHER_INK])
    const apBefore = appearanceOf(await byObjNum(bytes, objNums[0]!))
    const out = await applyAnnotMoves(bytes, [moveOf(OTHER_INK, objNums[0]!, 'ink', -30, 12)])
    expect(out.failures).toEqual([])
    const after = await byObjNum(out.bytes, objNums[0]!)
    expect(appearanceOf(after)).toEqual(apBefore)
    expect(numbers(after, 'Rect')).toEqual([270, 412, 330, 452])
    const ink = inkListOf(after)[0]!
    shifted(OTHER_INK.inkList![0]!, -30, 12).forEach((v, i) => expect(ink[i]).toBeCloseTo(v, 4))
    expect(after.has(PDFName.of('GenOfficeInk'))).toBe(false)
    expect(stringOf(after, 'T')).toBe('Someone Else')
  })

  it('moves /L of a line, /Vertices of polygon and polyline, and a square and text box', async () => {
    const specs = [LINE, POLYGON, POLYLINE, SQUARE, FREETEXT]
    const { bytes, objNums } = await buildAnnotPdf(specs)
    const kinds: AnnotMoveInput['subtype'][] = ['line', 'polygon', 'polyline', 'square', 'freetext']
    const out = await applyAnnotMoves(
      bytes,
      specs.map((s, i) => moveOf(s, objNums[i]!, kinds[i]!, 7, 3)),
    )
    expect(out.failures).toEqual([])
    const line = await byObjNum(out.bytes, objNums[0]!)
    expect(numbers(line, 'L')).toEqual([57, 503, 157, 523])
    expect(numbers(await byObjNum(out.bytes, objNums[1]!), 'Vertices')).toEqual(
      shifted(POLYGON.vertices!, 7, 3),
    )
    expect(numbers(await byObjNum(out.bytes, objNums[2]!), 'Vertices')).toEqual(
      shifted(POLYLINE.vertices!, 7, 3),
    )
    for (const [i, spec] of specs.entries()) {
      const dict = await byObjNum(out.bytes, objNums[i]!)
      expect(numbers(dict, 'Rect')).toEqual(shifted(spec.rect, 7, 3))
      if (spec.ap)
        expect(appearanceOf(dict)).toEqual(appearanceOf(await byObjNum(bytes, objNums[i]!)))
    }
  })

  it('finds the annotation by subtype + rect when the object number is stale', async () => {
    const { bytes, objNums } = await buildAnnotPdf([SQUARE, LINE])
    const out = await applyAnnotMoves(bytes, [{ ...moveOf(SQUARE, 9999, 'square', 1, 1) }])
    expect(out.failures).toEqual([])
    expect(numbers(await byObjNum(out.bytes, objNums[0]!), 'Rect')).toEqual(
      shifted(SQUARE.rect, 1, 1),
    )
  })

  it('reports a move that matches nothing and leaves the file alone', async () => {
    const { bytes, objNums } = await buildAnnotPdf([SQUARE, FREETEXT])
    const out = await applyAnnotMoves(bytes, [
      // Right number, wrong kind
      moveOf(SQUARE, objNums[0]!, 'circle', 5, 5),
      // Right box, different text
      { ...moveOf(FREETEXT, objNums[1]!, 'freetext', 5, 5), contents: 'another note' },
      // Page out of range
      { ...moveOf(SQUARE, objNums[0]!, 'square', 5, 5), pageIndex: 3 },
    ])
    expect(out.bytes).toBe(bytes)
    expect(out.failures.map((f) => [f.moveIndex, f.reason])).toEqual([
      [0, 'not-found'],
      [1, 'not-found'],
      [2, 'not-found'],
    ])
    expect(out.failures[0]).toMatchObject({ pageIndex: 0, objNum: objNums[0] })
  })

  it('moves the rest when one move fails', async () => {
    const { bytes, objNums } = await buildAnnotPdf([SQUARE, LINE])
    const out = await applyAnnotMoves(bytes, [
      moveOf(SQUARE, objNums[0]!, 'square', 0, 10),
      { ...moveOf(LINE, objNums[1]!, 'line', 0, 10), rect: [0, 0, 1, 1], objNum: 9999 },
    ])
    expect(out.failures.map((f) => f.moveIndex)).toEqual([1])
    expect(numbers(await byObjNum(out.bytes, objNums[0]!), 'Rect')).toEqual(
      shifted(SQUARE.rect, 0, 10),
    )
    expect(numbers(await byObjNum(out.bytes, objNums[1]!), 'L')).toEqual(LINE.line)
  })

  it('refuses a shift that is not a finite number', async () => {
    const { bytes, objNums } = await buildAnnotPdf([SQUARE])
    const out = await applyAnnotMoves(bytes, [moveOf(SQUARE, objNums[0]!, 'square', NaN, 1)])
    expect(out.bytes).toBe(bytes)
    expect(out.failures.map((f) => f.reason)).toEqual(['invalid-shift'])
  })

  it('moves a single annotation once when two moves resolve to it', async () => {
    const { bytes, objNums } = await buildAnnotPdf([SQUARE])
    const out = await applyAnnotMoves(bytes, [
      moveOf(SQUARE, objNums[0]!, 'square', 1, 0),
      moveOf(SQUARE, objNums[0]!, 'square', 1, 0),
    ])
    expect(out.failures.map((f) => [f.moveIndex, f.reason])).toEqual([[1, 'duplicate']])
    expect(numbers(await byObjNum(out.bytes, objNums[0]!), 'Rect')).toEqual(
      shifted(SQUARE.rect, 1, 0),
    )
  })

  it('keeps the appearance stream as an indirect object at the same number', async () => {
    const { bytes, objNums } = await buildAnnotPdf([OTHER_INK])
    const apRef = (d: PDFDict) => d.lookup(PDFName.of('AP'), PDFDict).get(PDFName.of('N'))
    const before = apRef(await byObjNum(bytes, objNums[0]!)) as PDFRef
    const out = await applyAnnotMoves(bytes, [moveOf(OTHER_INK, objNums[0]!, 'ink', 1, 1)])
    const after = apRef(await byObjNum(out.bytes, objNums[0]!)) as PDFRef
    expect(after.objectNumber).toBe(before.objectNumber)
  })
})
