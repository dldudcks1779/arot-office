// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  degrees,
  type PDFDict,
  type PDFPage,
} from 'pdf-lib'
import { strokeOutline } from '@genoffice/ink-engine'
import { addInkAnnot } from '../src/main/ink-annot'
import { growPageMargin } from '../src/main/page-margin'
import { appendAnnot } from '../src/main/annot-write'
import { encryptDocument, permissionsFromP } from '../src/main/pdf-crypt'
import { readAllEditableAnnots, readEditableAnnots } from '../src/main/read-editable-annots'
import { applySaveRequest } from '../src/main/save-pdf'
import type { SavePdfRequest } from '../src/shared/ipc'
import { rewriteInkTool } from '../src/shared/saved-annots'
import type { SavedFreeTextRead, SavedInkRead, SavedShapeRead } from '../src/shared/saved-annots'

/**
 * The read model of saved editable annotations (spec S12 verdict, ours / other
 * handwriting, signature; S11 and S13 "margins" original box): what the ink
 * tools get back from a file to redraw and edit.
 */

const NOW = Date.UTC(2026, 11, 21, 3, 4, 5)

function fountainOf(path: number[], width: number): { outline: number[]; widths: number[] } {
  const pts: number[] = []
  for (let i = 0; i < path.length; i += 2)
    pts.push(path[i]!, path[i + 1]!, 0.3 + (i / path.length) * 0.6)
  const out = strokeOutline(pts, { width, tool: 'fountain', usePressure: true })
  return { outline: Array.from(out.polygon), widths: Array.from(out.widths) }
}

/** Register a hand-built annotation on a page; returns its object number */
function addRaw(doc: PDFDocument, page: PDFPage, fields: Record<string, unknown>): PDFDict {
  const dict = doc.context.obj({ Type: 'Annot', F: 4, P: page.ref, ...fields }) as PDFDict
  const ref = doc.context.register(dict)
  appendAnnot(doc, page, ref)
  return dict
}

const objNumOf = (doc: PDFDocument, dict: PDFDict): number =>
  doc.context.getObjectRef(dict)!.objectNumber

interface Fixture {
  bytes: Uint8Array
  nums: Record<string, number>
}

async function fixture(): Promise<Fixture> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([300, 400])
  const nums: Record<string, number> = {}

  // our fountain pen stroke with pressure
  const path = [50, 300, 60.5, 305, 70, 303, 80.25, 299]
  const { outline, widths } = fountainOf(path, 3)
  const ours = addInkAnnot(
    doc,
    page,
    {
      pageIndex: 0,
      kind: 'ink',
      color: [0.1, 0.2, 0.9],
      width: 3,
      tool: 'fountain',
      paths: [path],
      widths: [widths],
      outlines: [outline],
    },
    { author: 'Kim', nowMs: NOW },
  )!
  nums.ours = ours.objectNumber

  // another app's ink: two strokes, its own appearance stream, author and date
  const ap = doc.context.register(
    doc.context.stream('1 0 0 RG 3 w 20 20 m 40 40 l S 50 20 m 70 40 l S', {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [18, 18, 72, 42],
    }),
  )
  const other = addRaw(doc, page, {
    Subtype: 'Ink',
    Rect: [18, 18, 72, 42],
    InkList: [
      [20, 20, 40, 40],
      [50, 20, 70, 40],
    ],
    C: [1, 0, 0],
    BS: { W: 3 },
    AP: { N: ap },
  })
  other.set(PDFName.of('T'), PDFHexString.fromText('다른 사람'))
  other.set(PDFName.of('CreationDate'), PDFString.of("D:20250101090000+09'00'"))
  nums.other = objNumOf(doc, other)
  // a reply to the other app's ink
  const reply = addRaw(doc, page, { Subtype: 'Text', Rect: [18, 18, 38, 38] })
  reply.set(PDFName.of('IRT'), doc.context.getObjectRef(other)!)
  reply.set(PDFName.of('Contents'), PDFHexString.fromText('reply'))

  // a hand-drawn signature
  const sig = addInkAnnot(
    doc,
    page,
    {
      pageIndex: 0,
      kind: 'ink',
      color: [0, 0, 0],
      width: 1.5,
      tool: 'ballpoint',
      paths: [[100, 50, 140, 60]],
      signature: true,
    },
    { author: 'Kim', nowMs: NOW },
  )!
  nums.signature = sig.objectNumber

  // shapes
  const square = addRaw(doc, page, {
    Subtype: 'Square',
    Rect: [50, 150, 150, 220],
    C: [0, 0, 1],
    IC: [1, 1, 0],
    BS: { W: 4 },
    CA: 0.5,
  })
  nums.square = objNumOf(doc, square)
  const circle = addRaw(doc, page, {
    Subtype: 'Circle',
    Rect: [160, 150, 260, 220],
    RD: [1, 2, 3, 4],
    BS: { W: 2 },
  })
  nums.circle = objNumOf(doc, circle)
  const line = addRaw(doc, page, {
    Subtype: 'Line',
    Rect: [10, 230, 210, 260],
    L: [20, 240, 200, 250],
    LE: [PDFName.of('None'), PDFName.of('OpenArrow')],
    C: [0, 0.5, 0],
    Border: [0, 0, 2],
  })
  nums.line = objNumOf(doc, line)
  const polygon = addRaw(doc, page, {
    Subtype: 'Polygon',
    Rect: [200, 20, 280, 100],
    Vertices: [210, 30, 270, 30, 240, 90],
    C: [0.5, 0.5, 0.5],
  })
  nums.polygon = objNumOf(doc, polygon)

  // text boxes: ours (with /GenOfficeText) and another app's (only /DA)
  const ownText = addRaw(doc, page, {
    Subtype: 'FreeText',
    Rect: [60, 330, 200, 360],
    DA: PDFString.of('/Helv 14 Tf 0 0 0 rg'),
    GenOfficeText: {
      V: 1,
      Font: PDFName.of('Serif'),
      Bold: true,
      Size: 14,
      Color: [0.2, 0.3, 0.4],
    },
  })
  ownText.set(PDFName.of('Contents'), PDFHexString.fromText('안녕하세요'))
  nums.ownText = objNumOf(doc, ownText)
  const otherText = addRaw(doc, page, {
    Subtype: 'FreeText',
    Rect: [200, 380, 100, 365],
    DA: PDFString.of('/Helv 11 Tf 1 0 0 rg'),
  })
  otherText.set(PDFName.of('Contents'), PDFString.of('Other'))
  nums.otherText = objNumOf(doc, otherText)

  // a highlight is not an editable drawn annotation
  addRaw(doc, page, {
    Subtype: 'Highlight',
    Rect: [10, 10, 30, 20],
    QuadPoints: [10, 20, 30, 20, 10, 10, 30, 10],
  })

  // page 2: grown on the right, a note in the margin, a pen stroke inside
  const grown = doc.addPage([300, 400])
  growPageMargin(grown, 'right', 100)
  const inMargin = addRaw(doc, grown, { Subtype: 'Text', Rect: [320, 300, 340, 320] })
  nums.inMargin = objNumOf(doc, inMargin)
  addRaw(doc, grown, { Subtype: 'Popup', Rect: [310, 200, 390, 260] })
  const inside = addRaw(doc, grown, {
    Subtype: 'Ink',
    Rect: [20, 20, 60, 60],
    InkList: [[22, 22, 58, 58]],
  })
  nums.inside = objNumOf(doc, inside)

  // page 3: grown, then resized by another app
  const resized = doc.addPage([300, 400])
  growPageMargin(resized, 'bottom', 50)
  resized.setMediaBox(0, 0, 500, 500)

  const bytes = await doc.save({ useObjectStreams: false })
  return { bytes, nums }
}

describe('readEditableAnnots', () => {
  it('reads our pressure ink with its tool and widths, and calls it ours', async () => {
    const { bytes, nums } = await fixture()
    const [page] = await readEditableAnnots(bytes, [0])
    const ink = page!.annots.find((a) => a.objNum === nums.ours) as SavedInkRead
    expect(ink).toMatchObject({ type: 'ink', pageIndex: 0, ours: true, tool: 'fountain', width: 3 })
    expect(ink.widths).toHaveLength(1)
    expect(ink.widths![0]).toHaveLength(ink.paths[0]!.length / 2)
    expect(ink.authorRaw).toBe('Kim')
    expect(ink.signature).toBe(false)
    expect(ink.hasReplies).toBe(false)
  })

  it('reads another app’s multi-stroke ink as other handwriting, with replies, author and date', async () => {
    const { bytes, nums } = await fixture()
    const [page] = await readEditableAnnots(bytes, [0])
    const ink = page!.annots.find((a) => a.objNum === nums.other) as SavedInkRead
    expect(ink).toMatchObject({
      type: 'ink',
      ours: false,
      tool: 'ballpoint',
      color: [1, 0, 0],
      width: 3,
      hasReplies: true,
      authorRaw: '다른 사람',
      creationDateRaw: "D:20250101090000+09'00'",
      rect: [18, 18, 72, 42],
    })
    expect(ink.paths).toEqual([
      [20, 20, 40, 40],
      [50, 20, 70, 40],
    ])
    expect(ink.widths).toBeUndefined()
  })

  it('marks a hand-drawn signature', async () => {
    const { bytes, nums } = await fixture()
    const [page] = await readEditableAnnots(bytes, [0])
    expect(page!.annots.find((a) => a.objNum === nums.signature)).toMatchObject({
      type: 'ink',
      signature: true,
      ours: true,
    })
  })

  it('reads shapes with their geometry, colors and width', async () => {
    const { bytes, nums } = await fixture()
    const [page] = await readEditableAnnots(bytes, [0])
    const byNum = (n: number) => page!.annots.find((a) => a.objNum === n) as SavedShapeRead
    expect(byNum(nums.square!)).toMatchObject({
      type: 'square',
      color: [0, 0, 1],
      interiorColor: [1, 1, 0],
      width: 4,
      opacity: 0.5,
      rect: [50, 150, 150, 220],
      points: [52, 152, 148, 218],
    })
    expect(byNum(nums.circle!)).toMatchObject({
      type: 'circle',
      color: null,
      interiorColor: null,
      width: 2,
      // /RD is left, top, right, bottom
      points: [161, 154, 257, 218],
    })
    expect(byNum(nums.line!)).toMatchObject({
      type: 'line',
      points: [20, 240, 200, 250],
      lineEndings: ['None', 'OpenArrow'],
      width: 2,
      color: [0, 0.5, 0],
    })
    expect(byNum(nums.polygon!)).toMatchObject({
      type: 'polygon',
      points: [210, 30, 270, 30, 240, 90],
      width: 1,
    })
  })

  it('reads our text box style and another app’s /DA', async () => {
    const { bytes, nums } = await fixture()
    const [page] = await readEditableAnnots(bytes, [0])
    const own = page!.annots.find((a) => a.objNum === nums.ownText) as SavedFreeTextRead
    expect(own).toMatchObject({
      type: 'freetext',
      text: '안녕하세요',
      ours: { font: 'times', bold: true, fontSize: 14, color: [0.2, 0.3, 0.4] },
    })
    const other = page!.annots.find((a) => a.objNum === nums.otherText) as SavedFreeTextRead
    expect(other).toMatchObject({
      type: 'freetext',
      text: 'Other',
      ours: null,
      da: { fontSize: 11, color: [1, 0, 0] },
      rect: [100, 365, 200, 380],
    })
  })

  it('tells the page turn a text box was laid out for', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 400])
    const add = (matrix: unknown[] | null, fields: Record<string, unknown> = {}) =>
      addRaw(doc, page, {
        Subtype: 'FreeText',
        Rect: [100, 100, 200, 120],
        ...(matrix
          ? {
              AP: {
                N: doc.context.register(
                  doc.context.stream('BT ET', {
                    Subtype: 'Form',
                    BBox: [0, 0, 100, 20],
                    ...(matrix.length > 0 ? { Matrix: matrix as number[] } : {}),
                  }),
                ),
              },
            }
          : {}),
        ...fields,
      })
    add([0, 1, -1, 0, 0, 0])
    add([-1, 0, 0, -1, 200, 120])
    add([0, -0.5, 0.5, 0, 0, 0])
    // the appearance is what shows, whatever /Rotate says
    add([0, 1, -1, 0, 0, 0], { Rotate: 180 })
    // pdf.js: turned inside the stream, a /Matrix that only shifts, and the turn in /Rotate
    add([1, 0, 0, 1, -100, -100], { Rotate: 90 })
    add([], { Rotate: 90 })
    add(null, { Rotate: -90 })
    add([])
    add(null)
    add([0, 1], { Rotate: 'x' })
    page.setRotation(degrees(90))
    const [read] = await readEditableAnnots(await doc.save(), [0])
    expect(read!.annots.map((a) => (a as SavedFreeTextRead).textRotation)).toEqual([
      90,
      180,
      270,
      90,
      90,
      90,
      270,
      undefined,
      undefined,
      undefined,
    ])
    expect('textRotation' in read!.annots.at(-1)!).toBe(false)
  })

  it('lists only editable kinds, in /Annots order', async () => {
    const { bytes } = await fixture()
    const [page] = await readEditableAnnots(bytes, [0])
    expect(page!.annots.map((a) => a.type)).toEqual([
      'ink',
      'ink',
      'ink',
      'square',
      'circle',
      'line',
      'polygon',
      'freetext',
      'freetext',
    ])
    expect(page!.originalBox).toBeNull()
    expect(page!.marginBoxChanged).toBe(false)
    expect(page!.marginAnnots).toEqual([])
  })

  it('reads a grown page’s original box and what lies in its margin', async () => {
    const { bytes, nums } = await fixture()
    const [page] = await readEditableAnnots(bytes, [1])
    expect(page!.pageIndex).toBe(1)
    expect(page!.originalBox).toEqual({
      mediaBox: [0, 0, 300, 400],
      cropBox: null,
      expanded: [0, 0, 400, 400],
    })
    expect(page!.marginBoxChanged).toBe(false)
    expect(page!.marginAnnots).toEqual([
      { objNum: nums.inMargin, subtype: 'Text', rect: [320, 300, 340, 320] },
    ])
    expect(page!.annots.map((a) => a.objNum)).toEqual([nums.inside])
  })

  it('tells when another app resized a grown page', async () => {
    const { bytes } = await fixture()
    const [page] = await readEditableAnnots(bytes, [2])
    expect(page!.originalBox).not.toBeNull()
    expect(page!.marginBoxChanged).toBe(true)
  })

  it('answers only the asked pages that exist, each once, in the asked order', async () => {
    const { bytes } = await fixture()
    const pages = await readEditableAnnots(bytes, [2, 0, 2, 9, -1, 1.5])
    expect(pages.map((p) => p.pageIndex)).toEqual([2, 0])
  })

  it('answers nothing for bytes that are not a PDF', async () => {
    expect(await readEditableAnnots(new TextEncoder().encode('nope'), [0])).toEqual([])
  })

  it('reads a protected file with the session password, and nothing without it', async () => {
    const { bytes, nums } = await fixture()
    const doc = await PDFDocument.load(bytes)
    encryptDocument(doc, {
      userPassword: 'pw',
      ownerPassword: 'owner',
      permissions: permissionsFromP(-1),
    })
    const locked = await doc.save({ useObjectStreams: false })
    expect(await readEditableAnnots(locked, [0])).toEqual([])
    const [page] = await readEditableAnnots(locked, [0], { password: 'pw' })
    const other = page!.annots.find((a) => a.objNum === nums.other) as SavedInkRead
    expect(other.authorRaw).toBe('다른 사람')
  })
})

describe('shapes this app wrote (no /RD: the box comes from the appearance)', () => {
  const RECT: [number, number, number, number] = [50.25, 60.5, 180.75, 140]
  const request = (extra: Partial<SavePdfRequest>): SavePdfRequest => ({
    path: '/x.pdf',
    markups: [],
    drawings: [],
    formValues: [],
    stamps: [],
    ...extra,
  })

  async function blankPage(rotation: number): Promise<Uint8Array> {
    const doc = await PDFDocument.create()
    doc.addPage([300, 400]).setRotation(degrees(rotation))
    return doc.save({ useObjectStreams: false })
  }

  async function onlyShape(bytes: Uint8Array): Promise<SavedShapeRead> {
    const [page] = await readEditableAnnots(bytes, [0])
    expect(page!.annots).toHaveLength(1)
    return page!.annots[0] as SavedShapeRead
  }

  for (const rotation of [0, 90]) {
    for (const kind of ['rect', 'ellipse'] as const) {
      it(`gives back the drawn ${kind} box exactly, and a rewrite keeps its size (/Rotate ${rotation})`, async () => {
        const subtype = kind === 'rect' ? 'square' : 'circle'
        const drawing = {
          pageIndex: 0,
          kind,
          color: [0, 0, 1] as [number, number, number],
          width: 4,
        }
        const first = await applySaveRequest(
          await blankPage(rotation),
          request({ drawings: [{ ...drawing, rect: RECT }] }),
        )
        const read1 = await onlyShape(first.bytes)
        expect(read1).toMatchObject({ type: subtype, width: 4, points: RECT })
        // the stored /Rect is the box padded by width + 2
        expect(read1.rect).toEqual([44.25, 54.5, 186.75, 146])

        // a rewrite (color change) with the box read back
        const second = await applySaveRequest(
          first.bytes,
          request({
            annotDeletes: [
              { pageIndex: 0, objNum: read1.objNum, subtype, rect: read1.rect, replaceKey: 'k' },
            ],
            drawings: [
              {
                ...drawing,
                color: [1, 0, 0],
                rect: read1.points as [number, number, number, number],
                replaces: 'k',
              },
            ],
          }),
        )
        const read2 = await onlyShape(second.bytes)
        expect(read2.color).toEqual([1, 0, 0])
        expect(read2.points).toEqual(RECT)
        expect(read2.rect).toEqual(read1.rect)
      })
    }
  }

  it('maps another app’s appearance through its /BBox and /Matrix onto /Rect', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 400])
    // a 100 x 70 form drawn at the origin and scaled by its matrix to 200 x 140,
    // shown in a /Rect of the same size: the square's line sits 4 units inside
    const ap = doc.context.register(
      doc.context.stream('q 1 0 0 RG 2 w 2 2 96 66 re S Q', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 100, 70],
        Matrix: [2, 0, 0, 2, 0, 0],
      }),
    )
    const sq = addRaw(doc, page, { Subtype: 'Square', Rect: [50, 50, 250, 190], AP: { N: ap } })
    // an ellipse drawn with four curves, like most writers do
    const k = 0.5523
    const curve = (cx: number, cy: number, rx: number, ry: number) =>
      [
        `${cx + rx} ${cy} m`,
        `${cx + rx} ${cy + k * ry} ${cx + k * rx} ${cy + ry} ${cx} ${cy + ry} c`,
        `${cx - k * rx} ${cy + ry} ${cx - rx} ${cy + k * ry} ${cx - rx} ${cy} c`,
        `${cx - rx} ${cy - k * ry} ${cx - k * rx} ${cy - ry} ${cx} ${cy - ry} c`,
        `${cx + k * rx} ${cy - ry} ${cx + rx} ${cy - k * ry} ${cx + rx} ${cy} c`,
        'S',
      ].join('\n')
    const ap2 = doc.context.register(
      doc.context.flateStream(curve(50, 30, 45, 25), {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 100, 60],
      }),
    )
    const circ = addRaw(doc, page, {
      Subtype: 'Circle',
      Rect: [100, 300, 200, 360],
      AP: { N: ap2 },
    })
    const bytes = await doc.save({ useObjectStreams: false })
    const [read] = await readEditableAnnots(bytes, [0])
    const byNum = (n: number) => read!.annots.find((a) => a.objNum === n) as SavedShapeRead
    expect(byNum(objNumOf(doc, sq)).points).toEqual([54, 54, 246, 186])
    expect(byNum(objNumOf(doc, circ)).points).toEqual([105, 305, 195, 355])
  })

  it('takes an uneven /RD as left, top, right, bottom, and the drawing before it', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 400])
    const fields = { Subtype: 'Square', Rect: [10, 10, 100, 70], RD: [2, 10, 2, 4] }
    const plain = addRaw(doc, page, fields)
    // a writer that put the bottom second: its own drawing shows where the box is
    const ap = doc.context.register(
      doc.context.stream('1 w 12 20 86 46 re S', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [10, 10, 100, 70],
      }),
    )
    const drawn = addRaw(doc, page, { ...fields, AP: { N: ap } })
    const [read] = await readEditableAnnots(await doc.save({ useObjectStreams: false }), [0])
    const byNum = (n: number) => read!.annots.find((a) => a.objNum === n) as SavedShapeRead
    expect(byNum(objNumOf(doc, plain)).points).toEqual([12, 14, 98, 60])
    expect(byNum(objNumOf(doc, drawn)).points).toEqual([12, 20, 98, 66])
  })
})

describe('annotations nobody can see', () => {
  it('are not offered for editing, though a margin still holds them', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 400])
    growPageMargin(page, 'right', 100)
    const mark = { Subtype: 'Ink', Rect: [320, 20, 360, 60], InkList: [[322, 22, 358, 58]] }
    addRaw(doc, page, { ...mark, F: 2 })
    addRaw(doc, page, { ...mark, Subtype: 'Square', F: 36 })
    addRaw(doc, page, { ...mark, Subtype: 'FreeText', F: 34 })
    const locked = addRaw(doc, page, { ...mark, F: 4 | 64 | 128 })
    const [read] = await readEditableAnnots(await doc.save({ useObjectStreams: false }), [0])
    expect(read!.annots.map((a) => a.objNum)).toEqual([objNumOf(doc, locked)])
    expect(read!.marginAnnots.map((a) => a.subtype)).toEqual(['Ink', 'Square', 'FreeText', 'Ink'])
  })
})

describe('arrows this app saved', () => {
  const save = async (bytes: Uint8Array, over: Partial<SavePdfRequest>) =>
    (
      await applySaveRequest(bytes, {
        path: '/tmp/arrow.pdf',
        markups: [],
        drawings: [],
        formValues: [],
        stamps: [],
        ...over,
      })
    ).bytes
  const shapes = async (bytes: Uint8Array) =>
    (await readEditableAnnots(bytes, [0]))[0]!.annots as SavedShapeRead[]
  const base = { pageIndex: 0, color: [1, 0, 0] as [number, number, number], width: 2 }

  it('are told from plain lines by their drawing, also after a move in place', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([400, 400])
    const bytes = await save(await doc.save({ useObjectStreams: false }), {
      drawings: [
        { ...base, kind: 'arrow', from: [100, 100], to: [300, 200] },
        // a shaft shorter than its head
        { ...base, kind: 'arrow', from: [50, 300], to: [54, 300] },
        { ...base, kind: 'line', from: [100, 50], to: [300, 50] },
      ],
    })
    const read = await shapes(bytes)
    expect(read.map((a) => a.lineEndings)).toEqual([
      ['None', 'OpenArrow'],
      ['None', 'OpenArrow'],
      undefined,
    ])
    const { objNum, rect } = read[0]!
    const moved = await save(bytes, {
      annotMoves: [{ pageIndex: 0, objNum, subtype: 'line', rect, dx: 5, dy: 9 }],
    })
    const after = (await shapes(moved)).find((a) => a.objNum === objNum)
    expect(after).toMatchObject({
      points: [105, 109, 305, 209],
      lineEndings: ['None', 'OpenArrow'],
    })
  })

  it('are not seen in other sets of three strokes', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([400, 400])
    const drawn = (rows: string) => {
      const ap = doc.context.stream(`2 w 1 J 1 j 1 0 0 RG\n${rows}`, {
        Subtype: 'Form',
        BBox: [90, 90, 310, 210],
      })
      addRaw(doc, page, {
        Subtype: 'Line',
        Rect: [90, 90, 310, 210],
        L: [100, 100, 300, 200],
        AP: { N: doc.context.register(ap) },
      })
    }
    drawn('100 100 m 300 200 l S\n300 200 m 310 210 l S\n300 200 m 310 190 l S')
    drawn('100 100 m 300 200 l S\n100 100 m 110 90 l S\n300 200 m 290 210 l S')
    const read = await shapes(await doc.save({ useObjectStreams: false }))
    expect(read.map((a) => a.lineEndings)).toEqual([undefined, undefined])
  })
})

describe('text kept as UTF-8 (PDF 2.0)', () => {
  it('is read as written, so that a delete made from it finds the annotation', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 400])
    const utf8 = (s: string) => PDFHexString.of(Buffer.from(`\ufeff${s}`, 'utf8').toString('hex'))
    addRaw(doc, page, {
      Subtype: 'FreeText',
      Rect: [20, 20, 120, 60],
      Contents: utf8('안녕 memo'),
      T: utf8('김'),
      DA: PDFString.of('/Helv 12 Tf 0 g'),
    })
    addRaw(doc, page, {
      Subtype: 'Ink',
      Rect: [1, 1, 9, 9],
      InkList: [[2, 2, 8, 8]],
      T: utf8('이'),
    })
    addRaw(doc, page, { Subtype: 'Square', Rect: [200, 200, 250, 250], Contents: utf8('박') })
    const bytes = await doc.save({ useObjectStreams: false })
    const [box, ink, square] = (await readEditableAnnots(bytes, [0]))[0]!.annots
    expect(box).toMatchObject({ text: '안녕 memo', authorRaw: '김' })
    expect(ink).toMatchObject({ authorRaw: '이' })
    expect(square).toMatchObject({ contents: '박' })
    const out = await applySaveRequest(bytes, {
      path: '/tmp/utf8.pdf',
      markups: [],
      drawings: [],
      formValues: [],
      stamps: [],
      annotDeletes: [
        {
          pageIndex: 0,
          objNum: box!.objNum,
          subtype: 'freetext',
          rect: box!.rect,
          contents: (box as SavedFreeTextRead).text,
        },
      ],
    })
    const left = (await readEditableAnnots(out.bytes, [0]))[0]!.annots
    expect(left.map((a) => a.type)).toEqual(['ink', 'square'])
  })
})

describe('a malformed annotation or page', () => {
  it('hides nothing of the other pages and annotations', async () => {
    const doc = await PDFDocument.create()
    const [good, bad, dict, number, broken] = Array.from({ length: 5 }, () =>
      doc.addPage([300, 400]),
    )
    const mark = { Subtype: 'Ink', Rect: [1, 1, 9, 9], InkList: [[2, 2, 8, 8]] }
    addRaw(doc, good!, mark)
    const line = { Subtype: 'Line', Rect: [10, 10, 90, 90], L: [20, 20, 80, 80] }
    addRaw(doc, bad!, { ...line, LE: 'OpenArrow' })
    addRaw(doc, bad!, { ...mark, Subtype: 7 })
    addRaw(doc, bad!, { Subtype: 'FreeText', Rect: 'None', GenOfficeText: 3 })
    addRaw(doc, bad!, { Subtype: 'FreeText', Rect: [10, 10, 90, 90], GenOfficeText: 3 })
    bad!.node.Annots()!.push(doc.context.obj(5))
    bad!.node.set(PDFName.of('GenOfficeOriginalBox'), doc.context.obj(1))
    addRaw(doc, bad!, mark)
    dict!.node.set(PDFName.of('Annots'), doc.context.obj({ Type: 'Annot', ...mark }))
    number!.node.set(PDFName.of('Annots'), doc.context.obj(3))
    addRaw(doc, broken!, mark)
    const bytes = await doc.save({ useObjectStreams: false })
    const types = [['ink'], ['line', 'freetext', 'ink'], [], [], ['ink']]
    const all = await readAllEditableAnnots(bytes)
    expect([...all.values()].map((p) => p.annots.map((a) => a.type))).toEqual(types)
    expect(all.get(1)!.annots[0]).not.toHaveProperty('lineEndings')
    const asked = await readEditableAnnots(bytes, [0, 1, 2, 3, 4])
    expect(asked).toEqual([...all.values()])
  })
})

describe('the margin of a grown page', () => {
  /** A 300 x 400 page grown by 100, with marks over its left, top, right and bottom edge */
  const listed = async (side: 'right' | 'bottom', rotate: number, crop = false) => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 400])
    page.setRotation(degrees(rotate))
    if (crop) page.setCropBox(0, 0, 300, 400)
    growPageMargin(page, side, 100)
    const over = { left: [-1, 50, 30, 60], top: [50, 380, 60, 401], right: [280, 50, 302, 60] }
    for (const [name, Rect] of Object.entries({ ...over, bottom: [50, -2, 60, 20] }))
      addRaw(doc, page, { Subtype: name, Rect })
    const [read] = await readEditableAnnots(await doc.save({ useObjectStreams: false }), [0])
    return read!.marginAnnots.map((a) => a.subtype)
  }

  it('holds what lies over the edge that moved, not over another edge of the paper', async () => {
    expect(await listed('right', 0)).toEqual(['right'])
    expect(await listed('right', 0, true)).toEqual(['right'])
    expect(await listed('bottom', 0)).toEqual(['bottom'])
    expect(await listed('right', 90)).toEqual(['top'])
    expect(await listed('bottom', 270)).toEqual(['left'])
  })
})

describe('another app’s ink that is see-through only in its appearance', () => {
  const TWO = [
    [20, 20, 120, 20],
    [20, 80, 120, 80],
  ]
  /** Two wide yellow strokes drawn by `content` with `resources`; /CA and /IT are missing */
  async function yellow(content: string, resources: (doc: PDFDocument) => object, ca?: number) {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 400])
    const ap = doc.context.stream(content, {
      Subtype: 'Form',
      BBox: [0, 0, 300, 400],
      Resources: resources(doc) as never,
    })
    addRaw(doc, page, {
      Subtype: 'Ink',
      Rect: [10, 10, 130, 90],
      InkList: TWO,
      C: [1, 1, 0],
      BS: { W: 12 },
      AP: { N: doc.context.register(ap) },
      ...(ca !== undefined ? { CA: ca } : {}),
    })
    const bytes = await doc.save({ useObjectStreams: false })
    return { bytes, ink: (await readEditableAnnots(bytes, [0]))[0]!.annots[0] as SavedInkRead }
  }
  const STROKES = '1 1 0 RG 12 w 20 20 m 120 20 l S 20 80 m 120 80 l S'
  const state = (gs: object) => () => ({ ExtGState: { GS0: gs } })

  it('stays see-through when one stroke is erased and the rest saved', async () => {
    const { bytes, ink } = await yellow(`/GS0 gs ${STROKES}`, state({ ca: 0.4, BM: 'Multiply' }))
    expect(ink).toMatchObject({ opacity: 0.4, blended: true, tool: 'ballpoint' })
    const out = await applySaveRequest(bytes, {
      path: '/tmp/yellow.pdf',
      markups: [],
      formValues: [],
      stamps: [],
      annotDeletes: [
        { pageIndex: 0, objNum: ink.objNum, subtype: 'ink', rect: ink.rect, replaceKey: 'k' },
      ],
      drawings: [
        {
          kind: 'ink',
          pageIndex: 0,
          color: ink.color,
          width: ink.width,
          tool: rewriteInkTool(ink),
          paths: [TWO[1]!],
          replaces: 'k',
        },
      ],
    })
    const [left] = (await readEditableAnnots(out.bytes, [0]))[0]!.annots as SavedInkRead[]
    expect(left).toMatchObject({ paths: [TWO[1]], tool: 'highlighter', inkHighlight: true })
    expect(left!.opacity).toBeLessThan(1)
  })

  it('is told by opacity, by blending, and by a form inside the appearance', async () => {
    const drawn = `/GS0 gs ${STROKES}`
    const blend = await yellow(drawn, state({ BM: [PDFName.of('Darken'), PDFName.of('Normal')] }))
    expect(blend.ink).not.toHaveProperty('opacity')
    expect(rewriteInkTool(blend.ink)).toBe('highlighter')
    const stroke = await yellow(drawn, state({ CA: 0.5 }), 1)
    expect(stroke.ink.opacity).toBe(0.5)
    const nested = await yellow('q /Fm0 Do Q', (doc) => {
      const form = doc.context.flateStream(drawn, {
        Subtype: 'Form',
        BBox: [0, 0, 300, 400],
        Resources: { ExtGState: { GS0: { ca: 0.3 } } },
      })
      const ref = doc.context.register(form)
      // a form that names itself is followed once
      const own = form.dict.lookup(PDFName.of('Resources')) as PDFDict
      own.set(PDFName.of('XObject'), doc.context.obj({ Fm0: ref }))
      return { XObject: { Fm0: ref } }
    })
    expect(nested.ink.opacity).toBe(0.3)
  })

  it('is not seen in a solid stroke or in a state that is not used', async () => {
    for (const [content, gs] of [
      [`/GS0 gs ${STROKES}`, { ca: 1, CA: 1, BM: 'Normal' }],
      [STROKES, { ca: 0.4, BM: 'Multiply' }],
    ] as const) {
      const { ink } = await yellow(content, state(gs))
      expect(rewriteInkTool(ink)).toBe('ballpoint')
      expect(ink).not.toHaveProperty('opacity')
      expect(ink).not.toHaveProperty('blended')
    }
  })
})
