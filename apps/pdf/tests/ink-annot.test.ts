// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFString,
} from 'pdf-lib'
import { createCanvas } from '@napi-rs/canvas'
import { AnnotationMode, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { strokeOutline } from '@genoffice/ink-engine'
import { addInkAnnot, readInkAnnots, type InkDrawingInput } from '../src/main/ink-annot'
import { inkFingerprint, roundInkPaths } from '../src/shared/ink-fingerprint'

/**
 * The new-format Ink annotation (spec S13 "pen writing", "hand highlighter",
 * "groups", key table, fingerprint, re-reading; S12 "verdict"; S5 one-point path).
 */

const NOW = Date.UTC(2026, 11, 21, 3, 4, 5)

async function blankDoc(): Promise<PDFDocument> {
  const doc = await PDFDocument.create()
  doc.addPage([300, 400])
  return doc
}

/** Writes the drawings on page 0, saves and reopens the file. */
async function writeAndReopen(
  drawings: InkDrawingInput[],
  author = 'GenOffice',
): Promise<{ doc: PDFDocument; bytes: Uint8Array }> {
  const doc = await blankDoc()
  const page = doc.getPages()[0]!
  for (const d of drawings) addInkAnnot(doc, page, d, { author, nowMs: NOW })
  const bytes = await doc.save({ useObjectStreams: false })
  return { doc: await PDFDocument.load(bytes, { updateMetadata: false }), bytes }
}

function inkDicts(doc: PDFDocument, pageIndex = 0): PDFDict[] {
  const annots = doc.getPages()[pageIndex]!.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
  if (!annots) return []
  return annots
    .asArray()
    .map((entry) => doc.context.lookup(entry, PDFDict))
    .filter((d) => d.get(PDFName.of('Subtype'))?.toString() === '/Ink')
}

function apOf(doc: PDFDocument, annot: PDFDict): { stream: PDFRawStream; contents: string } {
  const ap = doc.context.lookup(annot.get(PDFName.of('AP')), PDFDict)
  const stream = doc.context.lookup(ap.get(PDFName.of('N'))) as PDFRawStream
  return { stream, contents: stream.getContentsString() }
}

const numbersOf = (doc: PDFDocument, value: unknown): number[] =>
  doc.context
    .lookup(value as PDFArray, PDFArray)
    .asArray()
    .map((n) => doc.context.lookup(n, PDFNumber).asNumber())

const base = {
  pageIndex: 0,
  color: [0.1, 0.2, 0.9] as [number, number, number],
  width: 2,
}

/** A wobbly stroke with unrounded coordinates. */
const wobble = (x0: number, y0: number): number[] => [
  x0 + 0.123456,
  y0 + 0.004,
  x0 + 10.555,
  y0 + 5.0049,
  x0 + 20.0001,
  y0 + 3.3333,
  x0 + 30.9876,
  y0 - 1.111,
]

/** The fountain pen's outline of a path from the ink engine, and its widths. */
function fountainOf(path: number[], width: number): { outline: number[]; widths: number[] } {
  const pts: number[] = []
  for (let i = 0; i < path.length; i += 2)
    pts.push(path[i]!, path[i + 1]!, 0.3 + (i / path.length) * 0.6)
  const out = strokeOutline(pts, { width, tool: 'fountain', usePressure: true })
  return { outline: Array.from(out.polygon), widths: Array.from(out.widths) }
}

function rectContains(rect: number[], x: number, y: number): boolean {
  return rect[0]! <= x && x <= rect[2]! && rect[1]! <= y && y <= rect[3]!
}

describe('writing a new-format ink annotation', () => {
  it('round-trips a fountain pen stroke with its widths and fills the outline', async () => {
    const path = wobble(50, 100)
    const { outline, widths } = fountainOf(path, 3)
    const { doc } = await writeAndReopen([
      {
        ...base,
        kind: 'ink',
        width: 3,
        tool: 'fountain',
        paths: [path],
        widths: [widths],
        outlines: [outline],
      },
    ])
    const [annot] = inkDicts(doc)
    const { contents, stream } = apOf(doc, annot!)
    expect(contents).toMatch(/\bf\b/)
    expect(contents).not.toMatch(/\bS\b/)
    // the written ink list is the rounded one, so the fingerprint is ours
    const inkList = doc.context.lookup(annot!.get(PDFName.of('InkList')), PDFArray)
    expect(numbersOf(doc, inkList.get(0))).toEqual(roundInkPaths([path])[0])
    const gen = doc.context.lookup(annot!.get(PDFName.of('GenOfficeInk')), PDFDict)
    expect(gen.get(PDFName.of('Tool'))?.toString()).toBe('/Fountain')
    expect(gen.get(PDFName.of('V'))?.toString()).toBe('1')
    const fp = gen.get(PDFName.of('FP'))
    expect(fp instanceof PDFString || fp instanceof PDFHexString).toBe(true)
    expect((fp as PDFString).decodeText()).toBe(inkFingerprint([path]))
    // /Rect (= /BBox) holds the whole outline
    const rect = numbersOf(doc, annot!.get(PDFName.of('Rect')))
    expect(numbersOf(doc, stream.dict.get(PDFName.of('BBox')))).toEqual(rect)
    for (let i = 0; i < outline.length; i += 2)
      expect(rectContains(rect, outline[i]!, outline[i + 1]!)).toBe(true)

    const [read] = readInkAnnots(doc, 0)
    expect(read).toMatchObject({
      tool: 'fountain',
      ours: true,
      signature: false,
      hasReplies: false,
      inkHighlight: false,
      width: 3,
      color: base.color,
      paths: roundInkPaths([path]),
      widths: [widths.map((w) => Math.round(w * 100) / 100)],
      authorRaw: 'GenOffice',
    })
    const firstRef = doc.getPages()[0]!.node.lookup(PDFName.of('Annots'), PDFArray).get(0)
    expect(read!.objNum).toBe((firstRef as PDFRef).objectNumber)
    expect(read!.rect).toEqual(rect)
  })

  it('round-trips a ballpoint stroke as a round-capped line without widths', async () => {
    const path = wobble(40, 200)
    const { doc } = await writeAndReopen([
      { ...base, kind: 'ink', tool: 'ballpoint', paths: [path], widths: [[1, 2, 3, 4]] },
    ])
    const [annot] = inkDicts(doc)
    const { contents } = apOf(doc, annot!)
    expect(contents).toContain('2 w 1 J 1 j 0.1 0.2 0.9 RG')
    expect(contents).toMatch(/\bS\b/)
    const gen = doc.context.lookup(annot!.get(PDFName.of('GenOfficeInk')), PDFDict)
    expect(gen.get(PDFName.of('Tool'))?.toString()).toBe('/Ballpoint')
    expect(gen.get(PDFName.of('W'))).toBeUndefined()
    expect(annot!.get(PDFName.of('IT'))).toBeUndefined()
    expect(annot!.get(PDFName.of('CA'))).toBeUndefined()
    const bs = doc.context.lookup(annot!.get(PDFName.of('BS')), PDFDict)
    expect(bs.get(PDFName.of('W'))?.toString()).toBe('2')

    const [read] = readInkAnnots(doc, 0)
    expect(read).toMatchObject({ tool: 'ballpoint', ours: true, paths: roundInkPaths([path]) })
    expect(read!.widths).toBeUndefined()
  })

  it('writes the hand highlighter translucent with a multiply blend', async () => {
    const path = wobble(30, 300)
    const { doc } = await writeAndReopen([
      { ...base, kind: 'ink', tool: 'highlighter', width: 12, color: [1, 0.9, 0], paths: [path] },
    ])
    const [annot] = inkDicts(doc)
    expect(annot!.get(PDFName.of('IT'))?.toString()).toBe('/InkHighlight')
    expect(doc.context.lookup(annot!.get(PDFName.of('CA')), PDFNumber).asNumber()).toBe(0.4)
    const { stream, contents } = apOf(doc, annot!)
    const resources = doc.context.lookup(stream.dict.get(PDFName.of('Resources')), PDFDict)
    const ext = doc.context.lookup(resources.get(PDFName.of('ExtGState')), PDFDict)
    const gs0 = doc.context.lookup(ext.get(PDFName.of('GS0')), PDFDict)
    expect(gs0.get(PDFName.of('BM'))?.toString()).toBe('/Multiply')
    expect(doc.context.lookup(gs0.get(PDFName.of('CA')), PDFNumber).asNumber()).toBe(0.4)
    expect(doc.context.lookup(gs0.get(PDFName.of('ca')), PDFNumber).asNumber()).toBe(0.4)
    expect(contents).toContain('/GS0 gs')
    const gen = doc.context.lookup(annot!.get(PDFName.of('GenOfficeInk')), PDFDict)
    expect(gen.get(PDFName.of('Tool'))?.toString()).toBe('/Highlighter')
    expect(gen.get(PDFName.of('W'))).toBeUndefined()
    // the stroke reaches its half width past the centre line
    const rect = numbersOf(doc, annot!.get(PDFName.of('Rect')))
    expect(rect[2]).toBeGreaterThanOrEqual(Math.max(...path.filter((_, i) => i % 2 === 0)) + 6)

    const [read] = readInkAnnots(doc, 0)
    expect(read).toMatchObject({ tool: 'highlighter', ours: true, inkHighlight: true, width: 12 })
    expect(read!.widths).toBeUndefined()
  })

  it('paints each highlighter stroke on its own, so crossings darken as on screen', async () => {
    const paths = [
      [10, 50, 90, 50],
      [50, 10, 50, 90],
      [20, 20],
      [24, 20],
    ]
    const { doc } = await writeAndReopen([
      { ...base, kind: 'ink', tool: 'highlighter', width: 12, paths },
    ])
    const ops = apOf(doc, inkDicts(doc)[0]!).contents.split('\n')
    expect(ops.filter((op) => op === 'S')).toHaveLength(2)
    expect(ops.filter((op) => op === 'f')).toHaveLength(2)
  })

  it('writes a group of three strokes as one annotation with a /W entry per path', async () => {
    const paths = [wobble(20, 50), wobble(80, 60), wobble(140, 70)]
    const parts = paths.map((p) => fountainOf(p, 2))
    const { doc } = await writeAndReopen([
      {
        ...base,
        kind: 'ink',
        tool: 'fountain',
        paths,
        widths: parts.map((p) => p.widths),
        outlines: parts.map((p) => p.outline),
      },
    ])
    const annots = inkDicts(doc)
    expect(annots).toHaveLength(1)
    const inkList = doc.context.lookup(annots[0]!.get(PDFName.of('InkList')), PDFArray)
    expect(inkList.size()).toBe(3)
    const gen = doc.context.lookup(annots[0]!.get(PDFName.of('GenOfficeInk')), PDFDict)
    const w = doc.context.lookup(gen.get(PDFName.of('W')), PDFArray)
    expect(w.size()).toBe(3)
    for (let i = 0; i < 3; i += 1)
      expect(numbersOf(doc, w.get(i))).toHaveLength(paths[i]!.length / 2)
    const rect = numbersOf(doc, annots[0]!.get(PDFName.of('Rect')))
    for (const { outline } of parts) {
      for (let i = 0; i < outline.length; i += 2)
        expect(rectContains(rect, outline[i]!, outline[i + 1]!)).toBe(true)
    }

    const [read] = readInkAnnots(doc, 0)
    expect(read!.paths).toEqual(roundInkPaths(paths))
    expect(read!.widths).toHaveLength(3)
    expect(read!.tool).toBe('fountain')
  })

  it('draws a one-point path as a dot as wide as the stroke', async () => {
    const { doc } = await writeAndReopen([
      { ...base, kind: 'ink', tool: 'ballpoint', width: 6, paths: [[100, 100, 100, 100]] },
      // one point given once is written as the same point twice
      { ...base, kind: 'ink', tool: 'highlighter', width: 10, paths: [[200, 150]] },
    ])
    const [ball, high] = inkDicts(doc)
    const ballRect = numbersOf(doc, ball!.get(PDFName.of('Rect')))
    expect(rectContains(ballRect, 97, 97) && rectContains(ballRect, 103, 103)).toBe(true)
    expect(apOf(doc, ball!).contents).toMatch(/\bc\b[\s\S]*\bf\b/)
    const highList = doc.context.lookup(high!.get(PDFName.of('InkList')), PDFArray)
    expect(numbersOf(doc, highList.get(0))).toEqual([200, 150, 200, 150])
    const [readBall, readHigh] = readInkAnnots(doc, 0)
    expect(readBall!.paths).toEqual([[100, 100, 100, 100]])
    expect(readHigh!.paths).toEqual([[200, 150, 200, 150]])
    expect(readHigh!.ours).toBe(true)
  })

  it('shows the one-point dot when pdf.js renders the page', async () => {
    const { bytes } = await writeAndReopen([
      {
        ...base,
        kind: 'ink',
        tool: 'ballpoint',
        color: [1, 0, 0],
        width: 8,
        paths: [[100, 100, 100, 100]],
      },
      {
        ...base,
        kind: 'ink',
        tool: 'fountain',
        color: [0, 0, 1],
        width: 8,
        paths: [[200, 100, 200, 100]],
      },
    ])
    const loadingTask = getDocument({ data: bytes.slice() })
    try {
      const pdf = await loadingTask.promise
      const page = await pdf.getPage(1)
      const viewport = page.getViewport({ scale: 1 })
      const canvas = createCanvas(viewport.width, viewport.height)
      const context = canvas.getContext('2d')
      await page.render({
        canvas: canvas as unknown as HTMLCanvasElement,
        canvasContext: context as unknown as CanvasRenderingContext2D,
        viewport,
        annotationMode: AnnotationMode.ENABLE,
      }).promise
      // PDF y=100 on a 400pt page is canvas row 300
      const pixel = (x: number, y: number) => Array.from(context.getImageData(x, y, 1, 1).data)
      const red = pixel(100, 300)
      expect(red[0]).toBeGreaterThan(200)
      expect(red[1]).toBeLessThan(60)
      const blue = pixel(200, 300)
      expect(blue[2]).toBeGreaterThan(200)
      expect(blue[0]).toBeLessThan(60)
      // the dot is about the stroke's width: 3pt from the centre is inked, 6pt is not
      expect(pixel(103, 300)[1]).toBeLessThan(60)
      expect(pixel(106, 300)[1]).toBeGreaterThan(200)
    } finally {
      await loadingTask.destroy()
    }
  })

  it('marks a hand-drawn signature and reads the form-field binding as one too', async () => {
    const { doc } = await writeAndReopen([
      { ...base, kind: 'ink', tool: 'ballpoint', paths: [wobble(10, 10)], signature: true },
      { ...base, kind: 'ink', tool: 'ballpoint', paths: [wobble(10, 80)], formFieldName: 'Sign1' },
      { ...base, kind: 'ink', tool: 'ballpoint', paths: [wobble(10, 150)] },
    ])
    const [sig, field, plain] = inkDicts(doc)
    expect(sig!.get(PDFName.of('GenOfficeSignature'))).toBe(PDFBool.True)
    expect(field!.get(PDFName.of('GenOfficeSignature'))).toBeUndefined()
    expect(plain!.get(PDFName.of('GenOfficeSignature'))).toBeUndefined()
    expect(readInkAnnots(doc, 0).map((r) => r.signature)).toEqual([true, true, false])
  })
})

describe('author and time of a written ink annotation', () => {
  it('writes the request author and no times on a new drawing', async () => {
    const { doc } = await writeAndReopen(
      [{ ...base, kind: 'ink', tool: 'ballpoint', paths: [wobble(10, 10)], authorRaw: 'Ignored' }],
      'Lee',
    )
    const [annot] = inkDicts(doc)
    expect((annot!.get(PDFName.of('T')) as PDFHexString).decodeText()).toBe('Lee')
    expect(annot!.get(PDFName.of('CreationDate'))).toBeUndefined()
    expect(annot!.get(PDFName.of('M'))).toBeUndefined()
  })

  it('copies the old /T and /CreationDate text on a rewrite and stamps /M', async () => {
    const created = "D:20200102030405+09'00'"
    const { doc } = await writeAndReopen([
      {
        ...base,
        kind: 'ink',
        tool: 'ballpoint',
        paths: [wobble(10, 10)],
        replaces: 'op-1',
        authorRaw: '박 선생',
        creationDateRaw: created,
      },
    ])
    const [annot] = inkDicts(doc)
    expect((annot!.get(PDFName.of('T')) as PDFHexString).decodeText()).toBe('박 선생')
    expect((annot!.get(PDFName.of('CreationDate')) as PDFString).decodeText()).toBe(created)
    expect((annot!.get(PDFName.of('M')) as PDFString).decodeText()).toMatch(/^D:\d{14}[+-Z]/)
    const [read] = readInkAnnots(doc, 0)
    expect(read).toMatchObject({ authorRaw: '박 선생', creationDateRaw: created })
  })

  it('writes no /T or /CreationDate on a rewrite of an annotation that had none', async () => {
    const { doc } = await writeAndReopen(
      [{ ...base, kind: 'ink', tool: 'ballpoint', paths: [wobble(10, 10)], replaces: 'op-2' }],
      'Lee',
    )
    const [annot] = inkDicts(doc)
    expect(annot!.get(PDFName.of('T'))).toBeUndefined()
    expect(annot!.get(PDFName.of('CreationDate'))).toBeUndefined()
    expect(annot!.get(PDFName.of('M'))).toBeDefined()
    const [read] = readInkAnnots(doc, 0)
    expect(read!.authorRaw).toBeUndefined()
    expect(read!.creationDateRaw).toBeUndefined()
  })
})

describe('reading ink annotations back', () => {
  it('drops the widths and the tool when another app changed /InkList', async () => {
    const path = wobble(50, 100)
    const { outline, widths } = fountainOf(path, 3)
    const { doc } = await writeAndReopen([
      {
        ...base,
        kind: 'ink',
        tool: 'fountain',
        width: 3,
        paths: [path],
        widths: [widths],
        outlines: [outline],
      },
    ])
    const [annot] = inkDicts(doc)
    const inkList = doc.context.lookup(annot!.get(PDFName.of('InkList')), PDFArray)
    const first = doc.context.lookup(inkList.get(0), PDFArray)
    first.set(0, PDFNumber.of(first.lookup(0, PDFNumber).asNumber() + 1))
    const reopened = await PDFDocument.load(await doc.save({ useObjectStreams: false }))
    const [read] = readInkAnnots(reopened, 0)
    expect(read).toMatchObject({ ours: false, tool: 'ballpoint', width: 3 })
    expect(read!.widths).toBeUndefined()
    expect(read!.paths[0]![0]).toBeCloseTo(roundInkPaths([path])[0]![0]! + 1, 5)
  })

  it("reads another app's ink: paths, colour, border width, rect and the replies to it", async () => {
    const doc = await blankDoc()
    const page = doc.getPages()[0]!
    const ink = doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Ink',
        Rect: [10, 10, 60, 60],
        InkList: [
          [10, 10, 20, 20],
          [30, 30, 40, 40, 50, 50],
        ],
        C: [0.5],
        Border: [0, 0, 4],
        T: PDFString.of('Other'),
        CreationDate: PDFString.of('D:20190101'),
      }),
    )
    const reply = doc.context.register(
      doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 20, 20], IRT: ink }),
    )
    const lone = doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Ink',
        Rect: [0, 0, 5, 5],
        InkList: [[1, 1, 2, 2]],
      }),
    )
    page.node.set(PDFName.of('Annots'), doc.context.obj([ink, reply, lone]))

    const reads = readInkAnnots(doc, 0)
    expect(reads).toHaveLength(2)
    expect(reads[0]).toMatchObject({
      objNum: ink.objectNumber,
      paths: [
        [10, 10, 20, 20],
        [30, 30, 40, 40, 50, 50],
      ],
      color: [0.5, 0.5, 0.5],
      width: 4,
      tool: 'ballpoint',
      ours: false,
      signature: false,
      hasReplies: true,
      authorRaw: 'Other',
      creationDateRaw: 'D:20190101',
      rect: [10, 10, 60, 60],
      inkHighlight: false,
    })
    expect(reads[1]).toMatchObject({
      objNum: lone.objectNumber,
      hasReplies: false,
      width: 1,
      color: [0, 0, 0],
    })
  })
})
