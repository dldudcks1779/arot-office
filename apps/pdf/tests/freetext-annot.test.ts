// @vitest-environment node
import { resolve } from 'node:path'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFString,
  degrees,
} from 'pdf-lib'
import { beforeAll, describe, expect, it, vi } from 'vitest'

/**
 * The annotation text box (spec S9, S13 "text box"): a FreeText annotation
 * whose appearance is drawn in the app font (subset with harfbuzz), plus the
 * reader that hands saved text boxes — ours and other apps' — back.
 *
 * Fonts never come from this machine. The edit-font paths text-edit.ts reads
 * are redirected to fonts in the repository, in two shapes:
 *  - 'pc': Latin faces with bold files (Liberation) for arial/times, courier
 *    without a bold file, and a Korean face as the fallback (like a PC whose
 *    Arial lacks Hangul);
 *  - 'mobile': the bundled Korean app fonts at the regular paths only (the
 *    phone's engine worker, apps/mobile/.../engine/fontTable.ts).
 */
const state = vi.hoisted(() => ({ scenario: 'pc' as 'pc' | 'mobile' }))

const repo = resolve(__dirname, '../../..')
const docsFont = (name: string) => resolve(repo, 'apps/docs/src/renderer/fonts', name)
const mobileFont = (name: string) => resolve(repo, 'apps/mobile/src/renderer/assets/fonts', name)

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  // the WOFF2 reader alone (node:zlib only): the package entry reads node:fs,
  // which would wait on this very factory
  const { woff2ToSfnt } = await import('../../../packages/font-metrics/src/woff2')
  const woff2 = (name: string) => woff2ToSfnt(real.readFileSync(mobileFont(name)))!
  const sans = woff2('GenOfficeSansKR-Regular-subset.woff2')
  const serif = woff2('GenOfficeSerifKR-Regular-subset.woff2')
  const gothic = woff2('GenOfficeGothicKR-Regular-subset.woff2')
  const pc: Record<string, () => Buffer> = {
    'Supplemental/Arial.ttf': () => real.readFileSync(docsFont('LiberationSans-Regular.ttf')),
    'Supplemental/Arial Bold.ttf': () => real.readFileSync(docsFont('LiberationSans-Bold.ttf')),
    'Supplemental/Times New Roman.ttf': () =>
      real.readFileSync(docsFont('LiberationSerif-Regular.ttf')),
    'Supplemental/Times New Roman Bold.ttf': () =>
      real.readFileSync(docsFont('LiberationSerif-Bold.ttf')),
    'Supplemental/Courier New.ttf': () => real.readFileSync(docsFont('LiberationMono-Regular.ttf')),
    'Supplemental/Arial Unicode.ttf': () => sans,
  }
  const mobile: Record<string, () => Buffer> = {
    'Supplemental/Arial.ttf': () => sans,
    'Supplemental/Arial Unicode.ttf': () => sans,
    'Supplemental/Times New Roman.ttf': () => serif,
    'Supplemental/Courier New.ttf': () => gothic,
  }
  const readFileSync = ((path: unknown, ...rest: unknown[]) => {
    const value = String(path).replace(/\\/g, '/')
    if (/(?:\/Library\/Fonts|\/usr\/share\/fonts|Windows\/Fonts)/i.test(value)) {
      const table = state.scenario === 'pc' ? pc : mobile
      const hit = Object.keys(table).find((k) => value.endsWith(`/${k}`))
      if (hit) return table[hit]!()
      throw Object.assign(new Error(`ENOENT: ${value}`), { code: 'ENOENT' })
    }
    return (real.readFileSync as (...a: unknown[]) => unknown)(path, ...rest)
  }) as typeof real.readFileSync
  return { ...real, readFileSync, default: { ...real, readFileSync } }
})

// The installed-font index: only the Korean app font, whatever this machine has
vi.mock('../src/main/font-locate', async () => {
  const fs = await vi.importActual<typeof import('node:fs')>('node:fs')
  const { woff2ToSfnt } = await import('../../../packages/font-metrics/src/woff2')
  const { fontCoversText } = await import('../src/main/font-cmap')
  const sans = woff2ToSfnt(fs.readFileSync(mobileFont('GenOfficeSansKR-Regular-subset.woff2')))!
  return {
    findSystemFont: () => null,
    findFontCovering: (text: string) => (fontCoversText(sans, text) ? sans : null),
    isTruetype: (b: Buffer) =>
      b.readUInt32BE(0) === 0x00010000 || b.toString('latin1', 0, 4) === 'true',
  }
})

type Mod = typeof import('../src/main/freetext-annot')
let mod: Mod

async function load(scenario: 'pc' | 'mobile'): Promise<Mod> {
  state.scenario = scenario
  vi.resetModules()
  return import('../src/main/freetext-annot')
}

type FreeText = Parameters<Mod['writeFreeTextAnnots']>[1][number]['drawing']

const box = (over: Partial<FreeText> = {}): FreeText => ({
  kind: 'freetext',
  pageIndex: 0,
  rect: [100, 600, 400, 700],
  text: 'Hello world',
  fontSize: 14,
  color: [0.8, 0.1, 0.2],
  bold: false,
  font: 'arial',
  ...over,
})

const NOW = Date.UTC(2026, 11, 21, 3, 4, 5)

async function blankDoc(pages = 1, rotate = 0): Promise<PDFDocument> {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([595, 842]).setRotation(degrees(rotate))
  return doc
}

/** Write the boxes on a fresh document, save, and reload */
async function writeAndReload(
  drawings: FreeText[],
  opts: Parameters<Mod['writeFreeTextAnnots']>[2] = { author: 'Tester', nowMs: NOW },
  rotate = 0,
): Promise<{
  bytes: Uint8Array
  doc: PDFDocument
  result: Awaited<ReturnType<Mod['writeFreeTextAnnots']>>
}> {
  const doc = await blankDoc(1, rotate)
  const page = doc.getPages()[0]!
  const result = await mod.writeFreeTextAnnots(
    doc,
    drawings.map((drawing) => ({ page, drawing })),
    opts,
  )
  const bytes = await doc.save({ useObjectStreams: false })
  return { bytes, doc: await PDFDocument.load(bytes, { updateMetadata: false }), result }
}

function freeTextDicts(doc: PDFDocument, pageIndex = 0): PDFDict[] {
  const annots = doc.getPages()[pageIndex]!.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
  if (!annots) return []
  const out: PDFDict[] = []
  for (let i = 0; i < annots.size(); i++) {
    const d = doc.context.lookup(annots.get(i), PDFDict)
    if (d.lookup(PDFName.of('Subtype'), PDFName).decodeText() === 'FreeText') out.push(d)
  }
  return out
}

function apOf(doc: PDFDocument, annot: PDFDict): { stream: PDFRawStream; ops: string } {
  const ap = annot.lookup(PDFName.of('AP'), PDFDict)
  const stream = ap.lookup(PDFName.of('N'), PDFRawStream)
  return { stream, ops: Buffer.from(stream.getContents()).toString('latin1') }
}

/** The text box fonts of an appearance: [BaseFont of the Type0 font, its ref] */
function apFont(doc: PDFDocument, stream: PDFRawStream): { baseFont: string; ref: PDFRef } {
  const res = stream.dict.lookup(PDFName.of('Resources'), PDFDict)
  const fonts = res.lookup(PDFName.of('Font'), PDFDict)
  const [, ref] = fonts.entries()[0]!
  const font = doc.context.lookup(ref, PDFDict)
  return { baseFont: font.lookup(PDFName.of('BaseFont'), PDFName).decodeText(), ref: ref as PDFRef }
}

/** Glyph text pdf.js shows for the page's annotation appearances, one string per showText */
async function pdfjsAnnotationText(bytes: Uint8Array): Promise<string[]> {
  const { AnnotationMode, OPS, getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({
    data: bytes.slice(),
    useSystemFonts: false,
    disableFontFace: true,
    isEvalSupported: false,
  })
  try {
    const pdf = await task.promise
    const page = await pdf.getPage(1)
    const list = await page.getOperatorList({ annotationMode: AnnotationMode.ENABLE })
    const shown: string[] = []
    list.fnArray.forEach((fn, i) => {
      if (fn !== OPS.showText) return
      const glyphs = list.argsArray[i]![0] as ({ unicode?: string } | number | null)[]
      shown.push(glyphs.map((g) => (g && typeof g === 'object' ? (g.unicode ?? '') : '')).join(''))
    })
    return shown
  } finally {
    await task.destroy()
  }
}

describe('annotation text box on a PC (Latin edit fonts, Korean fallback)', () => {
  beforeAll(async () => {
    mod = await load('pc')
  })

  it('writes an English box and reads it back with its style', async () => {
    const { doc, bytes, result } = await writeAndReload([box()])
    expect(result.skipped).toEqual([])
    expect(result.written).toHaveLength(1)
    const [annot] = freeTextDicts(doc)
    expect(annot).toBeDefined()
    expect(annot!.lookup(PDFName.of('DA'), PDFString).asString()).toBe('/Helv 14 Tf 0.8 0.1 0.2 rg')
    const bs = annot!.lookup(PDFName.of('BS'), PDFDict)
    expect(bs.get(PDFName.of('W'))?.toString()).toBe('0')
    const read = mod.readFreeTextAnnots(doc, 0)
    expect(read).toHaveLength(1)
    expect(read[0]).toMatchObject({
      pageIndex: 0,
      rect: [100, 600, 400, 700],
      text: 'Hello world',
      ours: { font: 'arial', bold: false, fontSize: 14, color: [0.8, 0.1, 0.2] },
      da: { fontSize: 14, color: [0.8, 0.1, 0.2] },
      authorRaw: 'Tester',
      hasReplies: false,
    })
    expect(read[0]!.objNum).toBe(result.written[0]!.ref.objectNumber)
    expect(read[0]!.creationDateRaw).toBeUndefined()
    expect(await pdfjsAnnotationText(bytes)).toEqual(['Hello world'])
  })

  it('draws Korean with the fallback face and pdf.js shows it', async () => {
    const text = '안녕하세요 글상자'
    const { doc, bytes, result } = await writeAndReload([box({ text })])
    expect(result.skipped).toEqual([])
    const read = mod.readFreeTextAnnots(doc, 0)
    expect(read[0]!.text).toBe(text)
    expect(await pdfjsAnnotationText(bytes)).toEqual([text])
    const { stream } = apOf(doc, freeTextDicts(doc)[0]!)
    expect(apFont(doc, stream).baseFont).toMatch(/SansKR/)
  })

  it('keeps the three fonts and bold, with a real bold face or a stroked one', async () => {
    const { doc, result } = await writeAndReload([
      box({ font: 'arial', bold: true, rect: [50, 700, 300, 760] }),
      box({ font: 'times', bold: false, rect: [50, 600, 300, 660] }),
      box({ font: 'times', bold: true, rect: [50, 500, 300, 560] }),
      box({ font: 'courier', bold: true, rect: [50, 400, 300, 460] }),
    ])
    expect(result.skipped).toEqual([])
    const annots = freeTextDicts(doc)
    const faces = annots.map((a) => apFont(doc, apOf(doc, a).stream).baseFont)
    expect(faces[0]).toMatch(/^[A-Z]{6}\+LiberationSans-Bold$/)
    expect(faces[1]).toMatch(/^[A-Z]{6}\+LiberationSerif$/)
    expect(faces[2]).toMatch(/^[A-Z]{6}\+LiberationSerif-Bold$/)
    expect(faces[3]).toMatch(/^[A-Z]{6}\+LiberationMono$/)
    // Courier has no bold file here: the glyphs are filled and stroked instead
    expect(apOf(doc, annots[3]!).ops).toContain('2 Tr')
    expect(apOf(doc, annots[0]!).ops).not.toContain('2 Tr')
    expect(mod.readFreeTextAnnots(doc, 0).map((r) => r.ours)).toEqual([
      { font: 'arial', bold: true, fontSize: 14, color: [0.8, 0.1, 0.2] },
      { font: 'times', bold: false, fontSize: 14, color: [0.8, 0.1, 0.2] },
      { font: 'times', bold: true, fontSize: 14, color: [0.8, 0.1, 0.2] },
      { font: 'courier', bold: true, fontSize: 14, color: [0.8, 0.1, 0.2] },
    ])
    const gen = annots[1]!.lookup(PDFName.of('GenOfficeText'), PDFDict)
    expect(gen.get(PDFName.of('Font'))?.toString()).toBe('/Serif')
    expect(gen.get(PDFName.of('V'))?.toString()).toBe('1')
  })

  it('embeds one font for boxes that share a face', async () => {
    const { doc } = await writeAndReload([
      box({ text: 'First box', rect: [50, 700, 300, 760] }),
      box({ text: 'Second one', rect: [50, 600, 300, 660] }),
    ])
    const refs = freeTextDicts(doc).map((a) => apFont(doc, apOf(doc, a).stream).ref.objectNumber)
    expect(new Set(refs).size).toBe(1)
  })

  it('breaks lines at \\n and at the box width', async () => {
    const text = 'one two three four five six seven\n둘째 줄'
    const { doc, bytes } = await writeAndReload([box({ text, rect: [100, 500, 200, 700] })])
    const { ops } = apOf(doc, freeTextDicts(doc)[0]!)
    const lines = ops.split('\n').filter((l) => l.endsWith('Tj'))
    expect(lines.length).toBeGreaterThanOrEqual(4)
    const shown = await pdfjsAnnotationText(bytes)
    expect(shown.join(' ')).toBe('one two three four five six seven 둘째 줄')
    // lines run top to bottom
    const ys = ops
      .split('\n')
      .filter((l) => l.endsWith('Tm'))
      .map((l) => Number(l.split(' ')[5]))
    expect(ys).toEqual([...ys].sort((a, b) => b - a))
    expect(mod.readFreeTextAnnots(doc, 0)[0]!.text).toBe(text)
  })

  it('wraps with the same rules as the text box preview', async () => {
    const { wrapTextMeasured } = await import('../src/renderer/text-wrap')
    const per = (s: string) => [...s].length * 10
    expect(wrapTextMeasured('aaa bbb ccc', 75, per)).toEqual(['aaa bbb', 'ccc'])
    expect(wrapTextMeasured('가나다라마', 30, per)).toEqual(['가나다', '라마'])
  })

  it('refuses text no font draws, and still writes the others', async () => {
    expect(mod.canDrawFreeText('Hello 안녕', 'arial', false)).toBe(true)
    expect(mod.canDrawFreeText('face 😀', 'arial', false)).toBe(false)
    const { doc, result } = await writeAndReload([
      box({ text: 'face 😀' }),
      box({ text: 'fine', rect: [10, 10, 200, 60] }),
    ])
    expect(result.skipped).toEqual([{ index: 0, pageIndex: 0, reason: 'undrawable' }])
    expect(result.written.map((w) => w.index)).toEqual([1])
    expect(mod.readFreeTextAnnots(doc, 0).map((r) => r.text)).toEqual(['fine'])
  })

  it('refuses empty text and malformed boxes', async () => {
    const { result } = await writeAndReload([
      box({ text: '  \n ' }),
      box({ rect: [10, 10, 10, 50] }),
      box({ fontSize: 0 }),
      box({ color: [2, 0, 0] }),
      box({ font: 'comic' as never }),
    ])
    expect(result.written).toEqual([])
    expect(result.skipped.map((s) => s.reason)).toEqual([
      'empty-text',
      'invalid',
      'invalid',
      'invalid',
      'invalid',
    ])
  })

  it('keeps the old author and creation date text of a rewritten box', async () => {
    const created = "D:20250101120000+09'00'"
    const { doc } = await writeAndReload([
      box({ replaces: 'k1', authorRaw: '김 선생', creationDateRaw: created }),
      box({ replaces: 'k2', rect: [10, 10, 200, 60] }),
    ])
    const [a, b] = freeTextDicts(doc)
    const read = mod.readFreeTextAnnots(doc, 0)
    expect(read[0]).toMatchObject({ authorRaw: '김 선생', creationDateRaw: created })
    expect(a!.get(PDFName.of('M'))).toBeDefined()
    // the old box had no /T or /CreationDate: none is made up
    expect(b!.get(PDFName.of('T'))).toBeUndefined()
    expect(b!.get(PDFName.of('CreationDate'))).toBeUndefined()
    expect(read[1]!.authorRaw).toBeUndefined()
    // a new box takes the request's author and the "GenOffice" default
    const plain = await writeAndReload([box()], {})
    expect(mod.readFreeTextAnnots(plain.doc, 0)[0]!.authorRaw).toBe('GenOffice')
  })

  it('keeps the text upright on a rotated page', async () => {
    const { doc, bytes } = await writeAndReload([box({ text: 'Rotated' })], undefined, 90)
    const { stream } = apOf(doc, freeTextDicts(doc)[0]!)
    expect(stream.dict.lookup(PDFName.of('Matrix'), PDFArray).toString()).toBe('[ 0 1 -1 0 0 0 ]')
    // the form's box is the visual one: 100 wide, 300 tall on screen
    expect(stream.dict.lookup(PDFName.of('BBox'), PDFArray).toString()).toBe('[ 0 0 100 300 ]')
    expect(await pdfjsAnnotationText(bytes)).toEqual(['Rotated'])
  })

  describe('text that takes more lines in the save than on screen', () => {
    /** Several lines' worth of text in a box made for one: 120 wide, 20.8 high at 14 pt */
    const long = { text: 'see page 12 for the full list of items (필독)', fontSize: 14 }
    const upright = [100, 600, 220, 620.8]
    const sideways = [100, 600, 120.8, 720]

    it.each([0, 90, 180, 270])(
      'grows the box down as shown so that no line is cut (/Rotate %i)',
      async (rotate) => {
        const rect = (rotate % 180 === 0 ? upright : sideways) as FreeText['rect']
        const { doc, bytes } = await writeAndReload([box({ ...long, rect })], undefined, rotate)
        const annot = freeTextDicts(doc)[0]!
        const { ops, stream } = apOf(doc, annot)
        const baselines = ops
          .split('\n')
          .filter((l) => l.endsWith('Tm'))
          .map((l) => Number(l.split(' ')[5]))
        expect(baselines.length).toBeGreaterThan(1)
        expect(Math.min(...baselines)).toBeGreaterThan(0)
        const height = baselines.length * 14 * 1.2 + 4
        const extra = height - 20.8
        // the edge at the bottom of the screen moves; the other three stay
        const grown = [...rect]
        if (rotate === 0) grown[1]! -= extra
        if (rotate === 90) grown[2]! += extra
        if (rotate === 180) grown[3]! += extra
        if (rotate === 270) grown[0]! -= extra
        const numbers = (a: PDFArray) => a.asArray().map((v) => Number(v.toString()))
        const saved = numbers(annot.lookup(PDFName.of('Rect'), PDFArray))
        saved.forEach((v, i) => expect(v).toBeCloseTo(grown[i]!, 1))
        const bbox = numbers(stream.dict.lookup(PDFName.of('BBox'), PDFArray))
        expect(bbox[2]).toBeCloseTo(120, 1)
        expect(bbox[3]).toBeCloseTo(height, 1)
        const clip = ops.split('\n')[1]!.split(' ')
        expect(Number(clip[3])).toBeCloseTo(height, 1)
        expect((await pdfjsAnnotationText(bytes)).join(' ')).toBe(long.text)
      },
    )

    const rectOf = (doc: PDFDocument) =>
      freeTextDicts(doc)[0]!
        .lookup(PDFName.of('Rect'), PDFArray)
        .asArray()
        .map((v) => Number(v.toString()))

    // 10 pt above what the screen shows as the bottom of the 595 x 842 page
    it.each<[number, FreeText['rect'], number, number]>([
      [0, [100, 10, 220, 30.8], 1, 0],
      [90, [564.2, 100, 585, 220], 2, 595],
      [180, [100, 811.2, 220, 832], 3, 842],
      [270, [10, 100, 30.8, 220], 0, 0],
    ])('moves up from the bottom of the page (/Rotate %i)', async (rotate, rect, edge, at) => {
      const { doc, bytes } = await writeAndReload([box({ ...long, rect })], undefined, rotate)
      const saved = rectOf(doc)
      expect(saved[edge]).toBeCloseTo(at, 1)
      const axis = edge % 2
      const lines = (saved[axis + 2]! - saved[axis]! - 4) / (14 * 1.2)
      expect(lines).toBeCloseTo(Math.round(lines), 1)
      expect(lines).toBeGreaterThan(1)
      expect([saved[1 - axis], saved[3 - axis]]).toEqual([rect[1 - axis], rect[3 - axis]])
      expect((await pdfjsAnnotationText(bytes)).join(' ')).toBe(long.text)
    })

    it('goes by the part of the page that is shown, and never past its top', async () => {
      const cropped = async (crop: [number, number, number, number]) => {
        const doc = await blankDoc()
        const page = doc.getPages()[0]!
        page.setCropBox(...crop)
        const drawing = box({ ...long, rect: [100, 210, 220, 230.8] })
        await mod.writeFreeTextAnnots(doc, [{ page, drawing }])
        return rectOf(await PDFDocument.load(await doc.save()))
      }
      expect((await cropped([50, 200, 500, 600]))[1]).toBeCloseTo(200, 1)
      // too little page for every line: the first ones stay in sight
      expect((await cropped([50, 200, 500, 40]))[3]).toBeCloseTo(240, 1)
    })

    it('leaves a box that holds its lines as it was asked for', async () => {
      const tight: FreeText['rect'] = [100, 600, 400, 619]
      const { doc } = await writeAndReload([box({ text: 'one line', rect: tight })])
      const rect = freeTextDicts(doc)[0]!.lookup(PDFName.of('Rect'), PDFArray)
      expect(rect.toString()).toBe('[ 100 600 400 619 ]')
      // also one that was put partly below the page
      const low = await writeAndReload([box({ text: 'one line', rect: [100, -5, 400, 14] })])
      expect(rectOf(low.doc)).toEqual([100, -5, 400, 14])
    })
  })
})

describe('annotation text box on the phone (bundled app fonts only)', () => {
  beforeAll(async () => {
    mod = await load('mobile')
  })

  it('draws Korean in the chosen app font and strokes bold', async () => {
    const text = '모바일 글상자 ABC'
    const { doc, bytes, result } = await writeAndReload([box({ text, font: 'times', bold: true })])
    expect(result.skipped).toEqual([])
    const annot = freeTextDicts(doc)[0]!
    const { stream, ops } = apOf(doc, annot)
    expect(apFont(doc, stream).baseFont).toMatch(/SerifKR/)
    expect(ops).toContain('2 Tr')
    expect((await pdfjsAnnotationText(bytes)).join(' ')).toBe(text)
    expect(mod.readFreeTextAnnots(doc, 0)[0]!.ours).toEqual({
      font: 'times',
      bold: true,
      fontSize: 14,
      color: [0.8, 0.1, 0.2],
    })
  })
})

describe('reading another app’s text box', () => {
  beforeAll(async () => {
    mod = await load('pc')
  })

  it('reads the text, box and /DA of a FreeText without an appearance, and its replies', async () => {
    const doc = await blankDoc()
    const page = doc.getPages()[0]!
    const ctx = doc.context
    const other = ctx.obj({
      Type: 'Annot',
      Subtype: 'FreeText',
      Rect: [300, 400, 120, 340],
      F: 4,
      DA: PDFString.of('/Helv 11 Tf 0 0 1 rg'),
    })
    other.set(PDFName.of('Contents'), PDFHexString.fromText('다른 앱 글'))
    other.set(PDFName.of('T'), PDFString.of('Other User'))
    other.set(PDFName.of('CreationDate'), PDFString.of('D:20240505101010Z'))
    const otherRef = ctx.register(other)
    const gray = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'FreeText',
        Rect: [10, 10, 50, 50],
        DA: PDFString.of('0.5 g /Cour 9.5 Tf'),
      }),
    )
    const reply = ctx.register(
      ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 20, 20], IRT: otherRef }),
    )
    page.node.set(PDFName.of('Annots'), ctx.obj([otherRef, gray, reply]))
    const reloaded = await PDFDocument.load(await doc.save({ useObjectStreams: false }))
    const read = mod.readFreeTextAnnots(reloaded, 0)
    expect(read).toHaveLength(2)
    expect(read[0]).toEqual({
      pageIndex: 0,
      objNum: otherRef.objectNumber,
      rect: [120, 340, 300, 400],
      text: '다른 앱 글',
      ours: null,
      da: { fontSize: 11, color: [0, 0, 1] },
      authorRaw: 'Other User',
      creationDateRaw: 'D:20240505101010Z',
      hasReplies: true,
    })
    expect(read[1]).toMatchObject({
      text: '',
      ours: null,
      da: { fontSize: 9.5, color: [0.5, 0.5, 0.5] },
      hasReplies: false,
    })
  })

  it('falls back to /DA when /GenOfficeText is not a valid one', async () => {
    const doc = await blankDoc()
    const ctx = doc.context
    const ref = ctx.register(
      ctx.obj({
        Type: 'Annot',
        Subtype: 'FreeText',
        Rect: [0, 0, 10, 10],
        DA: PDFString.of('/Helv 8 Tf 0 0 0 1 k'),
        GenOfficeText: { V: 2, Font: 'Sans', Size: 8 },
      }),
    )
    doc.getPages()[0]!.node.set(PDFName.of('Annots'), ctx.obj([ref]))
    const [read] = mod.readFreeTextAnnots(doc, 0)
    expect(read).toMatchObject({ ours: null, da: { fontSize: 8, color: [0, 0, 0] } })
  })
})
