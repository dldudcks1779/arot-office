// @vitest-environment node
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  decodePDFRawStream,
} from 'pdf-lib'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

/**
 * The ink-tool formats through the real save path (spec S13, S18 "save format
 * tests"): applySaveRequest / savePdfBytesToPath with the new request fields,
 * then the files read back with the writers' own readers. The pieces have their
 * own unit tests (ink-annot, annot-delete-rewrite, annot-move, freetext-annot,
 * page-margin, note-paper, signature-mark); this file checks the stages are
 * joined in the right order and that their skips are reported.
 *
 * Fonts for the text boxes never come from this machine: the paths text-edit.ts
 * reads hold the phone's bundled Korean app fonts, as in freetext-annot.test.ts.
 */
const fonts = vi.hoisted(() => ({
  /** A bundled app font of the phone, by file name */
  path: (name: string) =>
    `${__dirname.replace(/\\/g, '/')}/../../mobile/src/renderer/assets/fonts/${name}`,
}))

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  const { woff2ToSfnt } = await import('../../../packages/font-metrics/src/woff2')
  const woff2 = (name: string) => woff2ToSfnt(real.readFileSync(fonts.path(name)))!
  const sans = woff2('GenOfficeSansKR-Regular-subset.woff2')
  const serif = woff2('GenOfficeSerifKR-Regular-subset.woff2')
  const gothic = woff2('GenOfficeGothicKR-Regular-subset.woff2')
  const table: Record<string, () => Buffer> = {
    'Supplemental/Arial.ttf': () => sans,
    'Supplemental/Arial Unicode.ttf': () => sans,
    'Supplemental/Times New Roman.ttf': () => serif,
    'Supplemental/Courier New.ttf': () => gothic,
  }
  const readFileSync = ((path: unknown, ...rest: unknown[]) => {
    const value = String(path).replace(/\\/g, '/')
    if (/(?:\/Library\/Fonts|\/usr\/share\/fonts|Windows\/Fonts)/i.test(value)) {
      const hit = Object.keys(table).find((k) => value.endsWith(`/${k}`))
      if (hit) return table[hit]!()
      throw Object.assign(new Error(`ENOENT: ${value}`), { code: 'ENOENT' })
    }
    return (real.readFileSync as (...a: unknown[]) => unknown)(path, ...rest)
  }) as typeof real.readFileSync
  return { ...real, readFileSync, default: { ...real, readFileSync } }
})

vi.mock('../src/main/font-locate', async () => {
  const fs = await vi.importActual<typeof import('node:fs')>('node:fs')
  const { woff2ToSfnt } = await import('../../../packages/font-metrics/src/woff2')
  const { fontCoversText } = await import('../src/main/font-cmap')
  const sans = woff2ToSfnt(fs.readFileSync(fonts.path('GenOfficeSansKR-Regular-subset.woff2')))!
  return {
    findSystemFont: () => null,
    findFontCovering: (text: string) => (fontCoversText(sans, text) ? sans : null),
    isTruetype: (b: Buffer) =>
      b.readUInt32BE(0) === 0x00010000 || b.toString('latin1', 0, 4) === 'true',
  }
})

import { applyAnnotDeletesWithRewrites } from '../src/main/annot-delete'
import { applySaveRequest, saveRequestHasEdits } from '../src/main/save-pdf'
import { pdfDateString } from '../src/main/annot-write'
import { readFreeTextAnnots } from '../src/main/freetext-annot'
import { readInkAnnots } from '../src/main/ink-annot'
import { readOriginalBox } from '../src/main/page-margin'
import { hasSignatureMark } from '../src/main/signature-mark'
import type { DrawingInput, SavePdfRequest } from '../src/shared/ipc'
import {
  appearanceOf,
  buildAnnotPdf,
  inkListOf,
  numbers,
  readAnnots,
  stringOf,
  type AnnotSpec,
} from './annot-rewrite-helpers'
import { installFixedClock, FIXED_TIME_MS } from './helpers/fixed-clock'
import { pdfObjectGraph } from './helpers/pdf-object-graph'

const request = (over: Partial<SavePdfRequest> = {}): SavePdfRequest => ({
  path: '/tmp/ink-tools.pdf',
  markups: [],
  drawings: [],
  formValues: [],
  stamps: [],
  ...over,
})

const BLUE: [number, number, number] = [0.1, 0.2, 0.9]

async function blankPdf(rotate = 0): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  if (rotate) page.node.set(PDFName.of('Rotate'), PDFNumber.of(rotate))
  return doc.save({ useObjectStreams: false })
}

const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { updateMetadata: false })

/** Another app's two-stroke Ink with its own appearance, author and date */
const OTHER_INK: AnnotSpec = {
  subtype: 'Ink',
  rect: [90, 90, 220, 160],
  inkList: [
    [100, 100, 150, 130, 200, 110],
    [120, 140, 180, 150],
  ],
  author: 'Other App',
  creationDate: "D:20190101120000+09'00'",
  ap: { content: '100 100 m 150 130 l 200 110 l S', bbox: [90, 90, 220, 160] },
}

const deleteOf = (objNum: number, replaceKey?: string) => ({
  pageIndex: 0,
  objNum,
  subtype: 'ink' as const,
  rect: OTHER_INK.rect,
  ...(replaceKey !== undefined ? { replaceKey } : {}),
})

const inkDrawing = (
  over: Partial<Extract<DrawingInput, { kind: 'ink' }>> = {},
): Extract<DrawingInput, { kind: 'ink' }> => ({
  kind: 'ink',
  pageIndex: 0,
  color: BLUE,
  width: 2,
  paths: [[300, 300, 320, 330, 340, 310]],
  ...over,
})

let restoreClock: () => void = () => {}
beforeAll(() => {
  restoreClock = installFixedClock()
})
afterAll(() => restoreClock())

describe('new ink annotations', () => {
  it('writes the fountain pen, a ballpoint group and the hand highlighter and reads them back', async () => {
    const out = await applySaveRequest(
      await blankPdf(),
      request({
        drawings: [
          inkDrawing({
            tool: 'fountain',
            paths: [[100, 100, 110, 120, 130, 125]],
            widths: [[1.5, 2.25, 1]],
            outlines: [[99, 99, 111, 121, 131, 126, 129, 124, 109, 119, 101, 101]],
          }),
          inkDrawing({
            tool: 'ballpoint',
            paths: [
              [200, 200, 250, 260],
              [260, 200, 300, 240],
              [320, 220],
            ],
          }),
          inkDrawing({
            tool: 'highlighter',
            width: 12,
            color: [1, 0.9, 0],
            paths: [[50, 700, 300, 700]],
          }),
        ],
      }),
    )
    expect(out).not.toHaveProperty('skippedRewrites')
    const read = readInkAnnots(await load(out.bytes), 0)
    expect(read.map((a) => [a.tool, a.ours, a.paths.length])).toEqual([
      ['fountain', true, 1],
      ['ballpoint', true, 3],
      ['highlighter', true, 1],
    ])
    expect(read[0]!.widths).toEqual([[1.5, 2.25, 1]])
    // a one-point path is stored as the same point twice
    expect(read[1]!.paths[2]).toEqual([320, 220, 320, 220])
    expect(read[2]!.inkHighlight).toBe(true)
    expect(read.every((a) => a.authorRaw === 'GenOffice' && a.creationDateRaw === undefined)).toBe(
      true,
    )
  })

  it('drops the per-point widths when another app changed the ink list', async () => {
    const out = await applySaveRequest(
      await blankPdf(),
      request({
        drawings: [inkDrawing({ tool: 'fountain', paths: [[10, 10, 20, 20]], widths: [[1, 2]] })],
      }),
    )
    const doc = await load(out.bytes)
    const dict = doc.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray).lookup(0, PDFDict)
    dict.set(PDFName.of('InkList'), doc.context.obj([[10, 10, 25, 20]]))
    const changed = await doc.save({ useObjectStreams: false })
    const [read] = readInkAnnots(await load(changed), 0)
    expect(read).toMatchObject({ ours: false, tool: 'ballpoint' })
    expect(read!.widths).toBeUndefined()
  })

  it('keeps tool-less ink on the old writer', async () => {
    const source = await blankPdf()
    const plain = await applySaveRequest(source, request({ drawings: [inkDrawing()] }))
    const [dict] = (await readAnnots(plain.bytes)).map((a) => a.dict)
    expect(dict!.get(PDFName.of('GenOfficeInk'))).toBeUndefined()
  })
})

describe('signature mark', () => {
  it('adds only /GenOfficeSignature to a plain-ink hand signature', async () => {
    const source = await blankPdf()
    const signature = inkDrawing({ formFieldName: 'Signer' })
    const before = await applySaveRequest(source, request({ drawings: [signature] }))
    const after = await applySaveRequest(
      source,
      request({ drawings: [{ ...signature, signature: true }] }),
    )
    const [marked] = await readAnnots(after.bytes)
    expect(hasSignatureMark(marked!.dict)).toBe(true)
    expect(await pdfObjectGraph(after.bytes)).not.toBe(await pdfObjectGraph(before.bytes))
    expect(await pdfObjectGraph(after.bytes, { omitKeys: ['GenOfficeSignature'] })).toBe(
      await pdfObjectGraph(before.bytes),
    )
  })

  it('marks a new-format signature too, and reads it back as a signature', async () => {
    const out = await applySaveRequest(
      await blankPdf(),
      request({ drawings: [inkDrawing({ tool: 'fountain', signature: true })] }),
    )
    expect(readInkAnnots(await load(out.bytes), 0)[0]!.signature).toBe(true)
  })
})

describe('rewriting saved annotations', () => {
  it('rewrites the rest of another app group, keeping its author and date', async () => {
    const { bytes, objNums } = await buildAnnotPdf([OTHER_INK])
    const out = await applySaveRequest(
      bytes,
      request({
        annotationAuthor: 'Me',
        annotDeletes: [deleteOf(objNums[0]!, 'k1')],
        drawings: [
          inkDrawing({
            tool: 'ballpoint',
            paths: [OTHER_INK.inkList![1]!],
            replaces: 'k1',
            // the screen's copy is replaced by what the file holds
            authorRaw: 'stale',
          }),
        ],
      }),
    )
    expect(out).not.toHaveProperty('skippedRewrites')
    // one Ink left: the old one went (the new one may reuse its object number)
    const annots = await readAnnots(out.bytes)
    expect(annots).toHaveLength(1)
    const dict = annots[0]!.dict
    expect(inkListOf(dict)).toEqual([OTHER_INK.inkList![1]])
    expect(stringOf(dict, 'T')).toBe('Other App')
    expect(stringOf(dict, 'CreationDate')).toBe(OTHER_INK.creationDate)
    expect(stringOf(dict, 'M')).toBe(pdfDateString(FIXED_TIME_MS))
  })

  it('keeps the author and date on a rewritten shape (old writer)', async () => {
    const square: AnnotSpec = {
      subtype: 'Square',
      rect: [200, 200, 260, 240],
      author: 'Shape App',
      creationDate: 'D:20200202',
    }
    const { bytes, objNums } = await buildAnnotPdf([square])
    const out = await applySaveRequest(
      bytes,
      request({
        annotDeletes: [
          {
            pageIndex: 0,
            objNum: objNums[0]!,
            subtype: 'square',
            rect: square.rect,
            replaceKey: 's',
          },
        ],
        drawings: [
          {
            kind: 'rect',
            pageIndex: 0,
            color: [1, 0, 0],
            width: 3,
            rect: [200, 200, 260, 240],
            replaces: 's',
          },
        ],
      }),
    )
    const [annot] = await readAnnots(out.bytes)
    // the new square (width 3), not the old one
    expect(annot!.dict.lookup(PDFName.of('BS'), PDFDict).lookup(PDFName.of('W'))).toEqual(
      PDFNumber.of(3),
    )
    expect(stringOf(annot!.dict, 'T')).toBe('Shape App')
    expect(stringOf(annot!.dict, 'CreationDate')).toBe('D:20200202')
    expect(stringOf(annot!.dict, 'M')).toBe(pdfDateString(FIXED_TIME_MS))
  })

  it('writes no replacement when its delete fails, and reports the key', async () => {
    const { bytes, objNums } = await buildAnnotPdf([OTHER_INK])
    const out = await applySaveRequest(
      bytes,
      request({
        annotDeletes: [{ ...deleteOf(objNums[0]! + 50, 'k1'), rect: [0, 0, 5, 5] }],
        drawings: [
          inkDrawing({ tool: 'ballpoint', replaces: 'k1' }),
          inkDrawing({ tool: 'ballpoint' }),
        ],
      }),
    )
    expect(out.skippedRewrites).toEqual([
      { replaceKey: 'k1', pageIndex: 0, objNum: objNums[0]! + 50, reason: 'not-found' },
    ])
    const annots = await readAnnots(out.bytes)
    // the old annotation stays, the unrelated new drawing is written, the replacement is not
    expect(annots.map((a) => a.objNum)).toContain(objNums[0])
    expect(annots.filter((a) => a.subtype === 'Ink')).toHaveLength(2)
    expect(readInkAnnots(await load(out.bytes), 0).filter((a) => a.ours)).toHaveLength(1)
  })

  it('reports a replacement that no delete of the request carries', async () => {
    const out = await applySaveRequest(
      await blankPdf(),
      request({ drawings: [inkDrawing({ tool: 'ballpoint', replaces: 'orphan' })] }),
    )
    expect(out.skippedRewrites).toEqual([
      { replaceKey: 'orphan', pageIndex: 0, objNum: 0, reason: 'not-found' },
    ])
    expect(await readAnnots(out.bytes)).toEqual([])
  })

  it('refuses to rewrite an annotation that has replies', async () => {
    const { bytes, objNums } = await buildAnnotPdf([
      OTHER_INK,
      { subtype: 'Text', rect: [300, 300, 320, 320], contents: 'reply', replyTo: 0 },
    ])
    const out = await applySaveRequest(
      bytes,
      request({
        annotDeletes: [deleteOf(objNums[0]!, 'k1')],
        drawings: [inkDrawing({ tool: 'ballpoint', replaces: 'k1' })],
      }),
    )
    expect(out.skippedRewrites).toEqual([
      { replaceKey: 'k1', pageIndex: 0, objNum: objNums[0]!, reason: 'has-replies' },
    ])
    expect((await readAnnots(out.bytes)).map((a) => a.objNum)).toEqual(objNums)
  })
})

describe('in-place moves', () => {
  it('moves another app ink without touching its appearance, and reports a miss', async () => {
    const { bytes, objNums } = await buildAnnotPdf([OTHER_INK])
    const apBefore = appearanceOf((await readAnnots(bytes))[0]!.dict)
    const move = {
      pageIndex: 0,
      objNum: objNums[0]!,
      subtype: 'ink' as const,
      rect: OTHER_INK.rect,
    }
    const req = request({
      annotMoves: [
        { ...move, dx: 10, dy: -5 },
        { ...move, objNum: objNums[0]! + 40, rect: [1, 1, 2, 2], dx: 1, dy: 1 },
      ],
    })
    expect(saveRequestHasEdits(req)).toBe(true)
    const out = await applySaveRequest(bytes, req)
    expect(out.skippedAnnotMoves).toEqual([
      { moveIndex: 1, pageIndex: 0, objNum: objNums[0]! + 40, reason: 'not-found' },
    ])
    const [after] = await readAnnots(out.bytes)
    expect(after!.objNum).toBe(objNums[0])
    expect(numbers(after!.dict, 'Rect')).toEqual([100, 85, 230, 155])
    expect(appearanceOf(after!.dict)).toEqual(apBefore)
    expect(stringOf(after!.dict, 'T')).toBe('Other App')
  })
})

describe('annotation text boxes', () => {
  const box = (over: Partial<Extract<DrawingInput, { kind: 'freetext' }>> = {}) =>
    ({
      kind: 'freetext',
      pageIndex: 0,
      rect: [100, 600, 400, 700],
      text: '안녕하세요 Hello',
      fontSize: 14,
      color: [0.8, 0.1, 0.2],
      bold: false,
      font: 'arial',
      ...over,
    }) as Extract<DrawingInput, { kind: 'freetext' }>

  it('writes text boxes in the save and reports the ones it cannot draw', async () => {
    const req = request({
      annotationAuthor: 'Writer',
      drawings: [box(), inkDrawing(), box({ text: '漢字', rect: [100, 400, 300, 450] })],
    })
    expect(saveRequestHasEdits(request({ drawings: [box()] }))).toBe(true)
    const out = await applySaveRequest(await blankPdf(), req)
    expect(out.skippedFreeTexts).toEqual([{ drawingIndex: 2, pageIndex: 0, reason: 'undrawable' }])
    const [read] = readFreeTextAnnots(await load(out.bytes), 0)
    expect(read).toMatchObject({
      text: '안녕하세요 Hello',
      ours: { font: 'arial', bold: false, fontSize: 14 },
      authorRaw: 'Writer',
    })
    expect(read!.creationDateRaw).toBeUndefined()
  })

  it('rewrites another app text box keeping its author and date', async () => {
    const other: AnnotSpec = {
      subtype: 'FreeText',
      rect: [70, 600, 200, 640],
      contents: 'old note',
      author: 'Reviewer',
      creationDate: 'D:20180303',
    }
    const { bytes, objNums } = await buildAnnotPdf([other])
    const out = await applySaveRequest(
      bytes,
      request({
        annotDeletes: [
          {
            pageIndex: 0,
            objNum: objNums[0]!,
            subtype: 'freetext',
            rect: other.rect,
            contents: 'old note',
            replaceKey: 't',
          },
        ],
        drawings: [box({ text: 'new note', rect: other.rect, replaces: 't' })],
      }),
    )
    const read = readFreeTextAnnots(await load(out.bytes), 0)
    expect(read).toHaveLength(1)
    expect(read[0]).toMatchObject({
      text: 'new note',
      authorRaw: 'Reviewer',
      creationDateRaw: 'D:20180303',
    })
  })
})

describe('page margins', () => {
  it('grows a margin, and a later save removes it again', async () => {
    const source = await blankPdf()
    const req = request({ pageMargins: [{ pageIndex: 0, side: 'right', amount: 100 }] })
    expect(saveRequestHasEdits(req)).toBe(true)
    const grown = await applySaveRequest(source, req)
    const page = (await load(grown.bytes)).getPage(0)
    expect(page.getMediaBox()).toMatchObject({ x: 0, y: 0, width: 695, height: 842 })
    expect(readOriginalBox(page)).toMatchObject({ mediaBox: [0, 0, 595, 842] })

    const removed = await applySaveRequest(
      grown.bytes,
      request({ pageMargins: [{ pageIndex: 0, remove: true }] }),
    )
    expect(removed).not.toHaveProperty('skippedPageMargins')
    const back = (await load(removed.bytes)).getPage(0)
    expect(back.getMediaBox()).toMatchObject({ x: 0, y: 0, width: 595, height: 842 })
    expect(readOriginalBox(back)).toBeNull()
  })

  it('applies the request rotation before choosing the side', async () => {
    const out = await applySaveRequest(
      await blankPdf(),
      request({
        rotations: [{ pageIndex: 0, delta: 90 }],
        pageMargins: [{ pageIndex: 0, side: 'right', amount: 100 }],
      }),
    )
    const page = (await load(out.bytes)).getPage(0)
    expect(page.getRotation().angle).toBe(90)
    // shown sideways: the shown width is the box height
    const box = page.getMediaBox()
    expect([box.width, box.height]).toEqual([595, 942])
  })

  it('grows the edge the margin was added at, so ink in it stays on a page turned later', async () => {
    for (const delta of [0, 90, 180, 270]) {
      const out = await applySaveRequest(
        await blankPdf(),
        request({
          rotations: delta ? [{ pageIndex: 0, delta }] : [],
          pageMargins: [{ pageIndex: 0, side: 'right', amount: 100, edge: 'x2' }],
          drawings: [
            {
              kind: 'ink',
              pageIndex: 0,
              color: [0, 0, 0],
              width: 2,
              paths: [[620, 400, 670, 420]],
            },
          ],
        }),
      )
      const page = (await load(out.bytes)).getPage(0)
      expect(page.getMediaBox(), String(delta)).toMatchObject({ x: 0, y: 0, width: 695 })
      const annot = page.node.lookup(PDFName.of('Annots'), PDFArray).lookup(0, PDFDict)
      const rect = numbers(annot, 'Rect')
      expect(rect[0]).toBeGreaterThan(595)
      expect(rect[2]).toBeLessThan(695)
    }
  })

  it('reports a removal on a page that was never grown', async () => {
    const out = await applySaveRequest(
      await blankPdf(),
      request({
        pageMargins: [
          { pageIndex: 0, remove: true },
          { pageIndex: 9, remove: true },
        ],
      }),
    )
    expect(out.skippedPageMargins).toEqual([
      { marginIndex: 0, pageIndex: 0, reason: 'not-expanded' },
      { marginIndex: 1, pageIndex: 9, reason: 'not-found' },
    ])
  })
})

describe('note pages', () => {
  const contentOf = async (bytes: Uint8Array, pageIndex: number): Promise<string> => {
    const page = (await load(bytes)).getPage(pageIndex)
    const contents = page.node.Contents()
    if (!contents) return ''
    const streams = contents instanceof PDFArray ? contents.asArray() : [contents]
    return streams
      .map((s) => {
        const stream = page.doc.context.lookup(s)
        return stream instanceof PDFRawStream
          ? Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')
          : ''
      })
      .join('\n')
  }

  it('draws lined and grid paper, and blank paper writes the plain blank page', async () => {
    const source = await blankPdf()
    const saveWith = (paper?: 'blank' | 'lined' | 'grid') =>
      applySaveRequest(
        source,
        request({
          blankPages: [{ pageIndex: 1, width: 595, height: 842, ...(paper ? { paper } : {}) }],
        }),
      )
    const plain = await saveWith()
    const blank = await saveWith('blank')
    const lined = await saveWith('lined')
    const grid = await saveWith('grid')
    expect(Buffer.from(blank.bytes).equals(Buffer.from(plain.bytes))).toBe(true)
    const linedOps = await contentOf(lined.bytes, 1)
    const gridOps = await contentOf(grid.bytes, 1)
    expect(await contentOf(plain.bytes, 1)).toBe('')
    const lineCount = (ops: string) => (ops.match(/ l\b/g) ?? []).length
    expect(lineCount(linedOps)).toBeGreaterThan(10)
    expect(lineCount(gridOps)).toBeGreaterThan(lineCount(linedOps))
  })
})

describe('what counts as an edit', () => {
  it('counts moves and margins, and nothing new for an empty request', () => {
    expect(saveRequestHasEdits(request())).toBe(false)
    expect(saveRequestHasEdits(request({ annotMoves: [], pageMargins: [] }))).toBe(false)
    expect(saveRequestHasEdits(request({ pageMargins: [{ pageIndex: 0, remove: true }] }))).toBe(
      true,
    )
  })
})

describe('a rewrite never loses the old annotation', () => {
  const otherBox: AnnotSpec = {
    subtype: 'FreeText',
    rect: [70, 600, 200, 640],
    contents: 'old note',
    author: 'Reviewer',
  }
  const boxDelete = (objNum: number) => ({
    pageIndex: 0,
    objNum,
    subtype: 'freetext' as const,
    rect: otherBox.rect,
    contents: 'old note',
    replaceKey: 't',
  })
  const newBox = (text: string): Extract<DrawingInput, { kind: 'freetext' }> => ({
    kind: 'freetext',
    pageIndex: 0,
    rect: otherBox.rect,
    text,
    fontSize: 12,
    color: [0, 0, 0],
    bold: false,
    font: 'arial',
    replaces: 't',
  })

  it('keeps another app text box when its replacement cannot be drawn', async () => {
    const { bytes, objNums } = await buildAnnotPdf([otherBox])
    const out = await applySaveRequest(
      bytes,
      request({ annotDeletes: [boxDelete(objNums[0]!)], drawings: [newBox('漢字')] }),
    )
    expect(out.skippedRewrites).toEqual([
      { replaceKey: 't', pageIndex: 0, objNum: objNums[0]!, reason: 'undrawable' },
    ])
    expect(out).not.toHaveProperty('skippedFreeTexts')
    const annots = await readAnnots(out.bytes)
    expect(annots.map((a) => a.objNum)).toEqual(objNums)
    expect(stringOf(annots[0]!.dict, 'Contents')).toBe('old note')
  })

  it('keeps the old ink when a replacement has no usable path, even beside a good one', async () => {
    const { bytes, objNums } = await buildAnnotPdf([OTHER_INK])
    for (const bad of [
      inkDrawing({ tool: 'ballpoint', paths: [[1, 2, 3]], replaces: 'k1' }),
      inkDrawing({ paths: [[5, 5]], replaces: 'k1' }),
    ]) {
      const out = await applySaveRequest(
        bytes,
        request({
          annotDeletes: [deleteOf(objNums[0]!, 'k1')],
          drawings: [inkDrawing({ tool: 'ballpoint', replaces: 'k1' }), bad],
        }),
      )
      expect(out.skippedRewrites).toEqual([
        { replaceKey: 'k1', pageIndex: 0, objNum: objNums[0]!, reason: 'undrawable' },
      ])
      const annots = await readAnnots(out.bytes)
      expect(annots.map((a) => a.objNum)).toEqual(objNums)
      expect(inkListOf(annots[0]!.dict)).toEqual(OTHER_INK.inkList)
    }
  })

  it('counts two deletes of one annotation under one key once', async () => {
    const { bytes, objNums } = await buildAnnotPdf([OTHER_INK])
    const twice = [deleteOf(objNums[0]!, 'k1'), deleteOf(objNums[0]!, 'k1')]
    const stage = await applyAnnotDeletesWithRewrites(bytes, twice)
    expect(stage.rewriteFailures).toEqual([])
    expect([...stage.succeededReplaceKeys]).toEqual(['k1'])

    const out = await applySaveRequest(
      bytes,
      request({
        annotDeletes: twice,
        drawings: [inkDrawing({ tool: 'ballpoint', paths: [[10, 10, 40, 40]], replaces: 'k1' })],
      }),
    )
    expect(out).not.toHaveProperty('skippedRewrites')
    const annots = await readAnnots(out.bytes)
    expect(annots).toHaveLength(1)
    expect(inkListOf(annots[0]!.dict)).toEqual([[10, 10, 40, 40]])
    expect(stringOf(annots[0]!.dict, 'T')).toBe('Other App')
  })
})
