import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNull,
  PDFNumber,
  PDFPage,
  degrees,
} from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import {
  MARGIN_STEPS,
  applyPageMargin,
  growPageMargin,
  marginAmountForStep,
  marginBoxChanged,
  readOriginalBox,
  rectOutsideBox,
  removePageMargin,
  type PdfBox,
} from '../src/main/page-margin'

const ORIGINAL_BOX = PDFName.of('GenOfficeOriginalBox')

function boxOf(dict: PDFDict, key: 'MediaBox' | 'CropBox'): PdfBox | undefined {
  const arr = dict.lookupMaybe(PDFName.of(key), PDFArray)
  if (!arr) return undefined
  return arr
    .asArray()
    .map((n) => (dict.context.lookup(n, PDFNumber) as PDFNumber).asNumber()) as PdfBox
}

function annotRect(page: PDFPage): number[] {
  const annots = page.node.lookup(PDFName.of('Annots'), PDFArray)
  const annot = annots.lookup(0, PDFDict)
  return annot
    .lookup(PDFName.of('Rect'), PDFArray)
    .asArray()
    .map((n) => (n as PDFNumber).asNumber())
}

interface FixtureOptions {
  rotation?: number
  cropBox?: PdfBox
  /** Put the MediaBox (and CropBox, when given) on the /Pages root instead of the pages */
  inherited?: boolean
}

/** Two 600×800 pages, each with one Square annotation at [10 10 50 50] */
async function fixture(opts: FixtureOptions = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (let i = 0; i < 2; i++) {
    const page = doc.addPage([600, 800])
    page.drawText(`page ${i + 1}`, { x: 50, y: 700, size: 24 })
    if (opts.rotation) page.setRotation(degrees(opts.rotation))
    if (opts.cropBox && !opts.inherited)
      page.node.set(PDFName.of('CropBox'), doc.context.obj(opts.cropBox))
    const annot = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Square',
      Rect: [10, 10, 50, 50],
      C: [1, 0, 0],
    })
    page.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(annot)]))
  }
  if (opts.inherited) {
    const root = doc.catalog.lookup(PDFName.of('Pages'), PDFDict)
    root.set(PDFName.of('MediaBox'), doc.context.obj([0, 0, 600, 800]))
    if (opts.cropBox) root.set(PDFName.of('CropBox'), doc.context.obj(opts.cropBox))
    for (const page of doc.getPages()) page.node.delete(PDFName.of('MediaBox'))
  }
  return doc.save({ useObjectStreams: false })
}

const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { updateMetadata: false })
const save = (doc: PDFDocument) => doc.save({ useObjectStreams: false })

/** load → save with no change: the reference a full grow/remove round trip must reproduce */
async function resaved(bytes: Uint8Array): Promise<Uint8Array> {
  return save(await load(bytes))
}

async function grownBytes(
  bytes: Uint8Array,
  side: 'right' | 'bottom',
  amount: number,
): Promise<Uint8Array> {
  const doc = await load(bytes)
  growPageMargin(doc.getPage(0), side, amount)
  return save(doc)
}

async function removedBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await load(bytes)
  expect(removePageMargin(doc.getPage(0))).toEqual({ ok: true })
  return save(doc)
}

describe('growPageMargin on the displayed side', () => {
  // [rotation, side, expected MediaBox after growing 100pt]
  const cases: Array<[number, 'right' | 'bottom', PdfBox]> = [
    [0, 'right', [0, 0, 700, 800]],
    [0, 'bottom', [0, -100, 600, 800]],
    [90, 'right', [0, 0, 600, 900]],
    [90, 'bottom', [0, 0, 700, 800]],
    [180, 'right', [-100, 0, 600, 800]],
    [180, 'bottom', [0, 0, 600, 900]],
    [270, 'right', [0, -100, 600, 800]],
    [270, 'bottom', [-100, 0, 600, 800]],
  ]

  for (const [rotation, side, expected] of cases) {
    it(`rotation ${rotation}, ${side}: grows the box edge shown on that side and round-trips`, async () => {
      const original = await fixture({ rotation })
      const grown = await grownBytes(original, side, 100)

      const doc = await load(grown)
      const page = doc.getPage(0)
      expect(boxOf(page.node, 'MediaBox')).toEqual(expected)
      expect(page.node.get(PDFName.of('CropBox'))).toBeUndefined()
      expect(readOriginalBox(page)).toEqual({
        mediaBox: [0, 0, 600, 800],
        cropBox: null,
        expanded: expected,
      })
      const record = page.node.lookup(ORIGINAL_BOX, PDFDict)
      // Written as an explicit null (spec S13 key table)
      expect(record.get(PDFName.of('CropBox'), true)).toBe(PDFNull)
      // Existing annotations keep their place
      expect(annotRect(page)).toEqual([10, 10, 50, 50])
      // The other page is untouched
      expect(boxOf(doc.getPage(1).node, 'MediaBox')).toEqual([0, 0, 600, 800])
      expect(doc.getPage(1).node.get(ORIGINAL_BOX)).toBeUndefined()

      // The displayed size grew on the chosen side only
      const turned = rotation % 180 !== 0
      const shownW = turned ? page.getHeight() : page.getWidth()
      const shownH = turned ? page.getWidth() : page.getHeight()
      const [baseW, baseH] = turned ? [800, 600] : [600, 800]
      expect([shownW, shownH]).toEqual(
        side === 'right' ? [baseW + 100, baseH] : [baseW, baseH + 100],
      )

      const removed = await removedBytes(grown)
      expect(Buffer.from(removed).equals(Buffer.from(await resaved(original)))).toBe(true)
    })
  }
})

describe('the page-box edge named when the margin was added', () => {
  const EDGES: Array<['x1' | 'y1' | 'x2' | 'y2', PdfBox]> = [
    ['x1', [-100, 0, 600, 800]],
    ['y1', [0, -100, 600, 800]],
    ['x2', [0, 0, 700, 800]],
    ['y2', [0, 0, 600, 900]],
  ]
  for (const rotation of [0, 90, 180, 270]) {
    it(`grows that edge whatever the rotation is now (${rotation})`, async () => {
      for (const [edge, expected] of EDGES) {
        const doc = await load(await fixture({ rotation }))
        const page = doc.getPage(0)
        expect(applyPageMargin(page, { pageIndex: 0, side: 'right', amount: 100, edge })).toEqual({
          ok: true,
        })
        expect(boxOf(page.node, 'MediaBox'), edge).toEqual(expected)
        expect(removePageMargin(page)).toEqual({ ok: true })
        expect(boxOf(page.node, 'MediaBox')).toEqual([0, 0, 600, 800])
      }
    })
  }

  it('refuses an unknown edge and leaves the page as it is', async () => {
    const doc = await load(await fixture())
    const page = doc.getPage(0)
    for (const edge of ['left', 'toString'])
      expect(() => growPageMargin(page, 'right', 10, edge as never)).toThrow()
    expect(boxOf(page.node, 'MediaBox')).toEqual([0, 0, 600, 800])
    expect(readOriginalBox(page)).toBeNull()
  })
})

describe('a new margin in place of the saved one', () => {
  it('takes the saved margin away first and records the first original box', async () => {
    const doc = await load(await grownBytes(await fixture({ inherited: true }), 'right', 200))
    const page = doc.getPage(0)
    expect(
      applyPageMargin(page, {
        pageIndex: 0,
        side: 'bottom',
        amount: 400,
        edge: 'y1',
        removeSaved: true,
      }),
    ).toEqual({ ok: true })
    expect(boxOf(page.node, 'MediaBox')).toEqual([0, -400, 600, 800])
    expect(readOriginalBox(page)).toEqual({
      mediaBox: [0, 0, 600, 800],
      cropBox: null,
      expanded: [0, -400, 600, 800],
    })
  })

  it('changes nothing when the saved margin cannot be removed', async () => {
    const doc = await load(await grownBytes(await fixture(), 'right', 200))
    const page = doc.getPage(0)
    page.setMediaBox(0, 0, 900, 800)
    expect(
      applyPageMargin(page, { pageIndex: 0, side: 'bottom', amount: 400, removeSaved: true }),
    ).toEqual({ ok: false, reason: 'box-changed' })
    expect(boxOf(page.node, 'MediaBox')).toEqual([0, 0, 900, 800])
  })
})

describe('rotation sources', () => {
  it('follows a /Rotate inherited from /Pages', async () => {
    const doc = await load(await fixture({ inherited: true }))
    const root = doc.catalog.lookup(PDFName.of('Pages'), PDFDict)
    root.set(PDFName.of('Rotate'), doc.context.obj(90))
    growPageMargin(doc.getPage(0), 'right', 100)
    expect(boxOf(doc.getPage(0).node, 'MediaBox')).toEqual([0, 0, 600, 900])
  })

  it('uses the rotation already applied by the same save (rotate first, then the margin)', async () => {
    const doc = await load(await fixture())
    const page = doc.getPage(0)
    page.setRotation(degrees(270))
    growPageMargin(page, 'bottom', 100)
    expect(boxOf(page.node, 'MediaBox')).toEqual([-100, 0, 600, 800])
  })

  it('reads a non-standard /Rotate (negative, above 360) as its quarter turn', async () => {
    const doc = await load(await fixture())
    const page = doc.getPage(0)
    page.node.set(PDFName.of('Rotate'), doc.context.obj(-90))
    growPageMargin(page, 'right', 100)
    // -90 is shown like 270
    expect(boxOf(page.node, 'MediaBox')).toEqual([0, -100, 600, 800])
  })
})

describe('CropBox', () => {
  it('grows a page CropBox by the same amount and restores it', async () => {
    const original = await fixture({ cropBox: [20, 30, 580, 770] })
    const grown = await grownBytes(original, 'right', 150)
    const page = (await load(grown)).getPage(0)
    expect(boxOf(page.node, 'MediaBox')).toEqual([0, 0, 750, 800])
    expect(boxOf(page.node, 'CropBox')).toEqual([20, 30, 730, 770])
    expect(readOriginalBox(page)).toEqual({
      mediaBox: [0, 0, 600, 800],
      cropBox: [20, 30, 580, 770],
      expanded: [0, 0, 750, 800],
    })
    expect(annotRect(page)).toEqual([10, 10, 50, 50])

    const removed = await removedBytes(grown)
    expect(Buffer.from(removed).equals(Buffer.from(await resaved(original)))).toBe(true)
  })

  it('grows a CropBox on a rotated page on the displayed side', async () => {
    const original = await fixture({ rotation: 90, cropBox: [20, 30, 580, 770] })
    const page = (await load(await grownBytes(original, 'bottom', 50))).getPage(0)
    expect(boxOf(page.node, 'MediaBox')).toEqual([0, 0, 650, 800])
    expect(boxOf(page.node, 'CropBox')).toEqual([20, 30, 630, 770])
  })
})

describe('inherited boxes', () => {
  it('writes the inherited MediaBox on the page, grows it, and drops it again on remove', async () => {
    const original = await fixture({ inherited: true })
    const before = (await load(original)).getPage(0)
    expect(before.node.get(PDFName.of('MediaBox'))).toBeUndefined()

    const grown = await grownBytes(original, 'bottom', 200)
    const doc = await load(grown)
    expect(boxOf(doc.getPage(0).node, 'MediaBox')).toEqual([0, -200, 600, 800])
    expect(readOriginalBox(doc.getPage(0))?.mediaBox).toEqual([0, 0, 600, 800])
    // The parent and the other page are unchanged: page 2 still inherits
    expect(doc.getPage(1).node.get(PDFName.of('MediaBox'))).toBeUndefined()
    expect(doc.getPage(1).getSize()).toEqual({ width: 600, height: 800 })
    const root = doc.catalog.lookup(PDFName.of('Pages'), PDFDict)
    expect(boxOf(root, 'MediaBox')).toEqual([0, 0, 600, 800])

    const removed = await removedBytes(grown)
    const back = (await load(removed)).getPage(0)
    expect(back.node.get(PDFName.of('MediaBox'))).toBeUndefined()
    expect(back.node.get(ORIGINAL_BOX)).toBeUndefined()
    expect(Buffer.from(removed).equals(Buffer.from(await resaved(original)))).toBe(true)
  })

  it('writes an inherited CropBox on the page too, so the new margin is not cropped away', async () => {
    const original = await fixture({ inherited: true, cropBox: [0, 0, 600, 800] })
    const grown = await grownBytes(original, 'right', 100)
    const doc = await load(grown)
    expect(boxOf(doc.getPage(0).node, 'CropBox')).toEqual([0, 0, 700, 800])
    expect(doc.getPage(1).node.get(PDFName.of('CropBox'))).toBeUndefined()

    const removed = await removedBytes(grown)
    const back = (await load(removed)).getPage(0)
    expect(back.node.get(PDFName.of('CropBox'))).toBeUndefined()
    expect(back.node.get(PDFName.of('MediaBox'))).toBeUndefined()
    expect(Buffer.from(removed).equals(Buffer.from(await resaved(original)))).toBe(true)
  })
})

describe('growing twice', () => {
  it('keeps the first original box and records the latest expanded box', async () => {
    const original = await fixture()
    const once = await grownBytes(original, 'right', 100)
    const twice = await grownBytes(once, 'bottom', 50)
    const page = (await load(twice)).getPage(0)
    expect(boxOf(page.node, 'MediaBox')).toEqual([0, -50, 700, 800])
    expect(readOriginalBox(page)).toEqual({
      mediaBox: [0, 0, 600, 800],
      cropBox: null,
      expanded: [0, -50, 700, 800],
    })
    const removed = await removedBytes(twice)
    expect(Buffer.from(removed).equals(Buffer.from(await resaved(original)))).toBe(true)
  })
})

describe('a box another app changed', () => {
  it('refuses to remove and leaves the page as it is', async () => {
    const grown = await grownBytes(await fixture(), 'right', 100)
    const doc = await load(grown)
    const page = doc.getPage(0)
    expect(marginBoxChanged(page)).toBe(false)
    page.node.set(PDFName.of('MediaBox'), doc.context.obj([0, 0, 650, 800]))
    expect(marginBoxChanged(page)).toBe(true)
    expect(removePageMargin(page)).toEqual({ ok: false, reason: 'box-changed' })
    expect(boxOf(page.node, 'MediaBox')).toEqual([0, 0, 650, 800])
    expect(page.node.get(ORIGINAL_BOX)).toBeInstanceOf(PDFDict)
  })

  it('refuses to remove a margin that was never grown', async () => {
    const doc = await load(await fixture())
    const page = doc.getPage(0)
    expect(readOriginalBox(page)).toBeNull()
    expect(marginBoxChanged(page)).toBe(false)
    expect(removePageMargin(page)).toEqual({ ok: false, reason: 'not-expanded' })
  })

  it('starts a fresh record when growing a page whose box was changed elsewhere', async () => {
    const grown = await grownBytes(await fixture(), 'right', 100)
    const doc = await load(grown)
    const page = doc.getPage(0)
    page.node.set(PDFName.of('MediaBox'), doc.context.obj([0, 0, 650, 800]))
    growPageMargin(page, 'right', 10)
    expect(readOriginalBox(page)).toEqual({
      mediaBox: [0, 0, 650, 800],
      cropBox: null,
      expanded: [0, 0, 660, 800],
    })
  })
})

describe('input checks and the request shape', () => {
  it('rejects a non-positive or non-finite amount', async () => {
    const page = (await load(await fixture())).getPage(0)
    expect(() => growPageMargin(page, 'right', 0)).toThrow()
    expect(() => growPageMargin(page, 'right', -5)).toThrow()
    expect(() => growPageMargin(page, 'right', Number.NaN)).toThrow()
    expect(page.node.get(ORIGINAL_BOX)).toBeUndefined()
  })

  it('applyPageMargin grows or removes from a PageMarginInput', async () => {
    const doc = await load(await fixture())
    const page = doc.getPage(0)
    expect(applyPageMargin(page, { pageIndex: 0, side: 'right', amount: 40 })).toEqual({ ok: true })
    expect(boxOf(page.node, 'MediaBox')).toEqual([0, 0, 640, 800])
    expect(applyPageMargin(page, { pageIndex: 0, remove: true })).toEqual({ ok: true })
    expect(boxOf(page.node, 'MediaBox')).toEqual([0, 0, 600, 800])
    expect(applyPageMargin(page, { pageIndex: 0, remove: true })).toEqual({
      ok: false,
      reason: 'not-expanded',
    })
  })

  it('keeps unnormalized original boxes exactly as written', async () => {
    const doc = await load(await fixture())
    const page = doc.getPage(0)
    page.node.set(PDFName.of('MediaBox'), doc.context.obj([600, 800, 0, 0]))
    growPageMargin(page, 'right', 100)
    expect(boxOf(page.node, 'MediaBox')).toEqual([0, 0, 700, 800])
    expect(readOriginalBox(page)?.mediaBox).toEqual([600, 800, 0, 0])
    expect(removePageMargin(page)).toEqual({ ok: true })
    expect(boxOf(page.node, 'MediaBox')).toEqual([600, 800, 0, 0])
  })
})

describe('what lies in the margin', () => {
  it('rectOutsideBox is true when any part of the rect leaves the box', () => {
    const box: PdfBox = [0, 0, 600, 800]
    expect(rectOutsideBox([10, 10, 50, 50], box)).toBe(false)
    expect(rectOutsideBox([0, 0, 600, 800], box)).toBe(false)
    expect(rectOutsideBox([590, 10, 620, 50], box)).toBe(true)
    expect(rectOutsideBox([10, -5, 50, 50], box)).toBe(true)
    expect(rectOutsideBox([650, 10, 700, 50], box)).toBe(true)
    // Unnormalized rects and boxes
    expect(rectOutsideBox([50, 50, 10, 10], [600, 800, 0, 0])).toBe(false)
  })

  it('rectOutsideBox ignores float noise below a hundredth of a point', () => {
    expect(rectOutsideBox([10, 10, 600.004, 50], [0, 0, 600, 800])).toBe(false)
  })
})

describe('margin steps', () => {
  it('offers 25%, 50% and 100% of the displayed width', () => {
    expect(MARGIN_STEPS).toEqual([0.25, 0.5, 1])
    expect(marginAmountForStep(0.25, 595.28)).toBe(148.82)
    expect(marginAmountForStep(0.5, 595.28)).toBe(297.64)
    expect(marginAmountForStep(1, 595.28)).toBe(595.28)
  })

  it('stays within the save contract (positive, at most 14400 points)', () => {
    expect(marginAmountForStep(1, 20000)).toBe(14400)
    expect(marginAmountForStep(0.25, 0.001)).toBe(0.01)
  })
})
