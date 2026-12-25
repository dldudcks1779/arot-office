import { crc32, deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { PDFBool, PDFDict, PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import {
  PdfToolRefusal,
  MAX_PASSWORD_BYTES,
  acceptsFileKind,
  checkOptions,
  encryptedPageCount,
  foundBlankPagesOf,
  inspectDocument,
  inspectImage,
  inspectPdf,
  isBatchTool,
  isChainTarget,
  isPdfToolId,
  jobBytesOf,
  outputNames,
  pagesToText,
  readBookmarksBytes,
  runPdfTool,
  runSplitPdfTool,
  toolAccepts,
  toolInputKind,
  toolMinInputs,
  toolOutputExtension,
  toolRunsAsJob,
  toolTakesMany,
} from '../src/main/pdf-tools/tools'
import {
  PDF_EDITOR_TOOL_IDS,
  PDF_TOOL_ANNOT_KINDS,
  PDF_TOOL_IDS,
} from '../src/shared/pdf-tools-api'
import { ANNOT_KINDS } from '../../pdf/src/main/annot-strip'
import { readPdfText } from '../../pdf/src/main/read-text'
import { applySaveRequest } from '../../pdf/src/main/save-pdf'
import { fallbackFontFor } from '../../pdf/src/main/text-edit'

/**
 * The PDF tools window's work: each tool's file is read back (page count,
 * order, size, rotation) and the source bytes are never touched.
 */

/** pages whose widths 100, 101, … tell them apart after any reorder */
async function pdf(pageCount: number, base = 100): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pageCount; i++) doc.addPage([base + i, 300])
  return doc.save({ useObjectStreams: false })
}

async function widths(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes)
  return doc.getPages().map((p) => Math.round(p.getWidth()))
}

/** a PDF whose trailer names an encryption dictionary */
async function encryptedPdf(): Promise<Uint8Array> {
  const text = Buffer.from(await pdf(1)).toString('latin1')
  const marked = text.replace(/trailer\s*<</, (m) => `${m}\n/Encrypt << /Filter /Standard >>`)
  expect(marked).not.toBe(text)
  return new Uint8Array(Buffer.from(marked, 'latin1'))
}

/** A real grey RGB PNG */
function png(width: number, height: number): Uint8Array {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const typed = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(typed))
    return Buffer.concat([len, typed, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x80)])
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  )
}

/** a PDF with one line of text per entry; '' makes a page without text */
async function textPdf(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const line of lines) {
    const page = doc.addPage([300, 300])
    if (line) page.drawText(line, { x: 20, y: 200, size: 14, font })
  }
  return doc.save({ useObjectStreams: false })
}

async function runUntouched(
  tool: Parameters<typeof runPdfTool>[0],
  inputs: Uint8Array[],
  options: Parameters<typeof runPdfTool>[2],
): Promise<Uint8Array[]> {
  const before = inputs.map((b) => Buffer.from(b))
  const out = await runPdfTool(tool, inputs, options)
  inputs.forEach((b, i) => expect(Buffer.from(b).equals(before[i]!)).toBe(true))
  return out
}

describe('reading a picked PDF', () => {
  it('counts the pages of a PDF', async () => {
    expect(await inspectPdf(await pdf(3))).toEqual({ ok: true, pages: 3 })
  })

  it('names a password-protected PDF and bytes that are no PDF', async () => {
    expect(await inspectPdf(await encryptedPdf())).toEqual({ ok: false, problem: 'encrypted' })
    expect(await inspectPdf(new TextEncoder().encode('not a pdf'))).toEqual({
      ok: false,
      problem: 'unreadable',
    })
  })

  it('takes a JPEG or PNG picture as one page and names anything else', () => {
    expect(inspectImage(png(4, 3))).toEqual({ ok: true, pages: 1 })
    expect(inspectImage(new TextEncoder().encode('%PDF-1.7'))).toEqual({
      ok: false,
      problem: 'not-image',
    })
  })
})

describe('checking options', () => {
  it('takes a page range only when every page exists', () => {
    expect(checkOptions('extract', { pages: '3-1, 5' }, 5)).toEqual({
      ok: true,
      options: { pages: '1,2,3,5' },
    })
    expect(checkOptions('extract', { pages: '2-9' }, 5)).toEqual({ ok: false, error: 'range' })
    expect(checkOptions('extract', { pages: 'abc' }, 5)).toEqual({ ok: false, error: 'range' })
    expect(checkOptions('extract', {}, 5)).toEqual({ ok: false, error: 'range' })
  })

  it('falls back to the dialog defaults for anything out of range', () => {
    expect(checkOptions('split', { chunkSize: 0 }, 4).options).toEqual({ chunkSize: 1 })
    expect(checkOptions('split', { chunkSize: 9 }, 4).options).toEqual({ chunkSize: 1 })
    expect(checkOptions('nup', { perSheet: 40, direction: 'diagonal' }, 4).options).toEqual({
      perSheet: 2,
      direction: 'horizontal',
      separator: false,
    })
    expect(checkOptions('rotate', { rotation: 45 }, 4).options).toEqual({ rotation: 90 })
    expect(checkOptions('pageSize', { paper: 'B4' }, 4).options).toEqual({ paper: 'A4' })
    expect(checkOptions('pageSize', { paper: 'B5' }, 4).options).toEqual({ paper: 'B5' })
    expect(checkOptions('splitPages', { perPage: 3 }, 4).options).toEqual({ perPage: 2 })
    expect(checkOptions('imagesToPdf', { imagePaper: 'B4', margin: 'huge' }, 1).options).toEqual({
      imagePaper: 'A4',
      margin: 'small',
    })
    expect(checkOptions('imagesToPdf', { imagePaper: 'B5', margin: 'none' }, 1).options).toEqual({
      imagePaper: 'B5',
      margin: 'none',
    })
    expect(checkOptions('imagesToPdf', { imagePaper: 'image', margin: 'none' }, 1).options).toEqual(
      { imagePaper: 'image', margin: 'none' },
    )
    expect(checkOptions('toText', { pages: '1' }, 3).options).toEqual({})
    expect(checkOptions('duplex', { sheetPages: 3 }, 3).options).toEqual({ sheetPages: 1 })
    expect(checkOptions('duplex', { sheetPages: 4 }, 3).options).toEqual({ sheetPages: 4 })
    expect(checkOptions('overlay', { layer: 'side', backgroundPage: 5 }, 3, 2).options).toEqual({
      layer: 'behind',
      backgroundPage: 1,
      applyPages: '',
    })
    expect(
      checkOptions('overlay', { layer: 'front', backgroundPage: 2, applyPages: '3,1' }, 3, 2)
        .options,
    ).toEqual({ layer: 'front', backgroundPage: 2, applyPages: '1,3' })
    expect(checkOptions('stripAnnots', {}, 3).options).toEqual({
      annotKinds: ['comments', 'highlights', 'drawings', 'stamps', 'other'],
      applyPages: '',
    })
    expect(
      checkOptions('stripAnnots', { annotKinds: ['links', 'bogus'], applyPages: '2' }, 3).options,
    ).toEqual({ annotKinds: ['links'], applyPages: '2' })
    expect(checkOptions('stripAnnots', { annotKinds: [] }, 3)).toEqual({
      ok: false,
      error: 'no-kinds',
    })
    expect(checkOptions('compress', {}, 3).options).toEqual({ compressLevel: 'medium' })
    expect(checkOptions('compress', { compressLevel: 'strong' }, 3).options).toEqual({
      compressLevel: 'strong',
    })
    expect(checkOptions('compress', { compressLevel: 'max' }, 3).options).toEqual({
      compressLevel: 'medium',
    })
    expect(checkOptions('blankPages', { removePages: '4, 2,2,9' }, 5).options).toEqual({
      removePages: '2,4',
    })
    expect(checkOptions('blankPages', { removePages: '' }, 5)).toEqual({
      ok: false,
      error: 'none-chosen',
    })
    expect(checkOptions('blankPages', { removePages: '1,2' }, 2)).toEqual({
      ok: false,
      error: 'all-pages',
    })
    expect(checkOptions('overlay', { applyPages: '4' }, 3, 1)).toEqual({
      ok: false,
      error: 'range',
    })
  })

  it('takes passwords exactly as typed, and checks them before anything runs', () => {
    expect(checkOptions('encrypt', { password: ' a b ', passwordConfirm: 'x' }, 1)).toEqual({
      ok: true,
      options: { password: ' a b ' },
    })
    expect(checkOptions('encrypt', { password: '' }, 1)).toEqual({
      ok: false,
      error: 'password-empty',
    })
    expect(checkOptions('encrypt', { password: 'a', restrict: true }, 1)).toEqual({
      ok: false,
      error: 'password-empty',
    })
    expect(
      checkOptions('encrypt', { password: 'a', restrict: true, permissionPassword: 'a' }, 1),
    ).toEqual({ ok: false, error: 'password-same' })
    expect(
      checkOptions('encrypt', { password: 'a', restrict: true, permissionPassword: 'b' }, 1),
    ).toEqual({ ok: true, options: { password: 'a', restrict: true, permissionPassword: 'b' } })
    // 127 bytes of UTF-8 is the most AES-256 keeps: 42 Korean syllables fit, 43 do not
    expect(MAX_PASSWORD_BYTES).toBe(127)
    expect(checkOptions('encrypt', { password: '가'.repeat(42) }, 1).ok).toBe(true)
    expect(checkOptions('encrypt', { password: '가'.repeat(43) }, 1)).toEqual({
      ok: false,
      error: 'password-long',
    })
    expect(checkOptions('decrypt', {}, 1)).toEqual({ ok: false, error: 'password-empty' })
    expect(checkOptions('decrypt', { password: 'p', restrict: true }, 1)).toEqual({
      ok: true,
      options: { password: 'p' },
    })
    expect(checkOptions('repair', { password: 'p' }, 0)).toEqual({ ok: true, options: {} })
  })

  it('takes password-protected PDFs only to remove the password, and damaged ones only to repair', async () => {
    expect(toolAccepts('decrypt')).toBe('encrypted')
    expect(toolAccepts('repair')).toBe('damaged')
    expect(toolAccepts('encrypt')).toBe('pdf')
    expect(toolAccepts('merge')).toBe('pdf')
    for (const tool of ['encrypt', 'decrypt', 'repair'] as const) {
      expect(toolRunsAsJob(tool)).toBe(true)
      await expect(runPdfTool(tool, [await pdf(1)], {})).rejects.toThrow(/runs as a job/)
    }
    expect(toolRunsAsJob('compress')).toBe(false)
    expect(await encryptedPageCount(await encryptedPdf())).toBe(1)
    expect(await encryptedPageCount(new TextEncoder().encode('nothing'))).toBe(0)
  })

  it('reads only bytes from a tool job', () => {
    const bytes = new Uint8Array([1, 2])
    expect(jobBytesOf({ bytes })).toBe(bytes)
    expect(jobBytesOf({ bytes: new Uint8Array(0) })).toBeNull()
    expect(jobBytesOf({ bytes: [1, 2] })).toBeNull()
    expect(jobBytesOf(null)).toBeNull()
  })

  it('keeps only the options the tool reads', () => {
    expect(checkOptions('reverse', { pages: '1', chunkSize: 2 }, 3).options).toEqual({})
  })

  it('knows its tools and which one takes several files', () => {
    expect(isPdfToolId('merge')).toBe(true)
    expect(isPdfToolId('stamps')).toBe(false)
    expect(isPdfToolId(undefined)).toBe(false)
    expect(toolTakesMany('merge')).toBe(true)
    expect(toolTakesMany('split')).toBe(false)
    expect(toolTakesMany('imagesToPdf')).toBe(true)
    expect(toolTakesMany('duplex')).toBe(true)
    expect(toolMinInputs('duplex')).toBe(1)
    expect(toolMinInputs('merge')).toBe(2)
    expect(toolMinInputs('imagesToPdf')).toBe(1)
    expect(toolInputKind('imagesToPdf')).toBe('image')
    expect(toolInputKind('toText')).toBe('pdf')
    expect(toolOutputExtension('toText')).toBe('txt')
    expect(toolOutputExtension('imagesToPdf')).toBe('pdf')
  })
})

describe('running each tool', () => {
  // a Linux runner may have no face with Hangul
  it.skipIf(!fallbackFontFor('홍길동'))(
    'keeps a Korean field value on an N-up sheet, though the file leaves it to its reader',
    async () => {
      const doc = await PDFDocument.create()
      const form = doc.getForm()
      const field = form.createTextField('name')
      field.addToPage(doc.addPage([400, 300]), { x: 20, y: 200, width: 200, height: 24 })
      form.updateFieldAppearances()
      field.setText('홍길동')
      form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
      const bytes = await doc.save({ updateFieldAppearances: false })
      const [sheet] = await runPdfTool('nup', [bytes], { perSheet: 2 })
      const read = await readPdfText(sheet!)
      expect(read.pages.map((page) => page.text).join('')).toContain('홍길동')
    },
  )

  it('merges the inputs in the given order', async () => {
    const [out] = await runUntouched('merge', [await pdf(2, 100), await pdf(1, 200)], {})
    expect(await widths(out!)).toEqual([100, 101, 200])
  })

  it('splits into files of the chosen page count', async () => {
    const parts = await runUntouched('split', [await pdf(5)], { chunkSize: 2 })
    expect(await Promise.all(parts.map(widths))).toEqual([[100, 101], [102, 103], [104]])
  })

  it('splits by custom ranges, merged ranges, equal file count, bookmarks and maxSize', async () => {
    const source = await pdf(6)
    expect(checkOptions('split', { splitMode: 'ranges', splitRanges: '1-2, 4-6' }, 6)).toEqual({
      ok: true,
      options: {
        splitMode: 'ranges',
        splitRanges: '1-2, 4-6',
        splitMergeRanges: false,
        splitPattern: 'numbered',
        splitCreateSubfolder: false,
      },
    })
    expect(checkOptions('split', { splitMode: 'ranges', splitRanges: '1-9' }, 6)).toEqual({
      ok: false,
      error: 'range',
    })
    expect(checkOptions('split', { splitMode: 'maxSize', splitMaxBytes: 100 }, 6)).toEqual({
      ok: false,
      error: 'invalid-size',
    })

    const rangeOut = await runSplitPdfTool(source, 'Report.pdf', {
      splitMode: 'ranges',
      splitRanges: '1-2, 5-6',
      splitPattern: 'range',
    })
    expect(rangeOut.names).toEqual(['Report_p1-2.pdf', 'Report_p5-6.pdf'])
    expect(await Promise.all(rangeOut.parts.map(widths))).toEqual([
      [100, 101],
      [104, 105],
    ])

    const mergedOut = await runSplitPdfTool(source, 'Report.pdf', {
      splitMode: 'ranges',
      splitRanges: '1-2, 5-6',
      splitMergeRanges: true,
    })
    expect(mergedOut.parts).toHaveLength(1)
    expect(await widths(mergedOut.parts[0]!)).toEqual([100, 101, 104, 105])

    const equalOut = await runSplitPdfTool(source, 'Report.pdf', {
      splitMode: 'fixed',
      splitFixedKind: 'fileCount',
      splitFixedValue: 3,
      splitPrefix: 'Part',
    })
    expect(equalOut.names).toEqual(['Part-1.pdf', 'Part-2.pdf', 'Part-3.pdf'])
    expect(await Promise.all(equalOut.parts.map(widths))).toEqual([
      [100, 101],
      [102, 103],
      [104, 105],
    ])

    // Bookmarks refusal when absent, and chapter split when present
    await expect(
      runSplitPdfTool(source, 'Plain.pdf', { splitMode: 'bookmarks', splitBookmarkLevel: 1 }),
    ).rejects.toBeInstanceOf(PdfToolRefusal)

    const withOutline = (
      await applySaveRequest(source, {
        path: '',
        markups: [],
        drawings: [],
        formValues: [],
        stamps: [],
        outline: [
          { title: 'Intro', pageIndex: 0 },
          { title: 'Body', pageIndex: 3 },
        ],
      })
    ).bytes
    expect(await readBookmarksBytes(withOutline)).toEqual([
      { title: 'Intro', level: 1, page: 1 },
      { title: 'Body', level: 1, page: 4 },
    ])
    const bmOut = await runSplitPdfTool(withOutline, 'Book.pdf', {
      splitMode: 'bookmarks',
      splitBookmarkLevel: 1,
      splitPattern: 'bookmark',
    })
    expect(bmOut.names).toEqual(['1_Intro.pdf', '2_Body.pdf'])
    expect(await Promise.all(bmOut.parts.map(widths))).toEqual([
      [100, 101, 102],
      [103, 104, 105],
    ])

    // maxSize splits cleanly within a generous cap
    const sizedOut = await runSplitPdfTool(source, 'Sized.pdf', {
      splitMode: 'maxSize',
      splitMaxBytes: 50 * 1024,
    })
    expect(sizedOut.parts.length).toBeGreaterThanOrEqual(1)
    expect(sizedOut.oversizedPages).toEqual([])
    expect(outputNames('split', 'a.pdf', 12, {})[0]).toBe('a-01.pdf')
    expect(outputNames('split', 'a.pdf', 12, {})[11]).toBe('a-12.pdf')
  })

  it('extracts the chosen pages', async () => {
    const [out] = await runUntouched('extract', [await pdf(5)], { pages: '2,4,5' })
    expect(await widths(out!)).toEqual([101, 103, 104])
  })

  it('reverses the page order', async () => {
    const [out] = await runUntouched('reverse', [await pdf(3)], {})
    expect(await widths(out!)).toEqual([102, 101, 100])
  })

  it('rotates every page by the chosen angle', async () => {
    const [out] = await runUntouched('rotate', [await pdf(2)], { rotation: 270 })
    const doc = await PDFDocument.load(out!)
    expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([270, 270])
  })

  it('places several pages on each sheet', async () => {
    const [out] = await runUntouched('nup', [await pdf(5)], {
      perSheet: 4,
      direction: 'horizontal',
      separator: false,
    })
    expect((await PDFDocument.load(out!)).getPageCount()).toBe(2)
  })

  it('fits every page to the chosen paper', async () => {
    const [out] = await runUntouched('pageSize', [await pdf(2)], { paper: 'A5' })
    const doc = await PDFDocument.load(out!)
    for (const page of doc.getPages()) {
      expect([Math.round(page.getWidth()), Math.round(page.getHeight())]).toEqual([420, 595])
    }
    const [b5Out] = await runUntouched('pageSize', [await pdf(2)], { paper: 'B5' })
    const b5Doc = await PDFDocument.load(b5Out!)
    for (const page of b5Doc.getPages()) {
      expect([Math.round(page.getWidth()), Math.round(page.getHeight())]).toEqual([516, 729])
    }
  })

  it('cuts each page into pieces', async () => {
    const [out] = await runUntouched('splitPages', [await pdf(3)], { perPage: 2 })
    expect((await PDFDocument.load(out!)).getPageCount()).toBe(6)
  })

  it('makes one page per picture, in order, on the chosen paper', async () => {
    const [out] = await runUntouched('imagesToPdf', [png(40, 20), png(20, 40)], {
      imagePaper: 'A5',
      margin: 'large',
    })
    const doc = await PDFDocument.load(out!)
    expect(doc.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([
      [595, 420],
      [420, 595],
    ])
    const [b5Out] = await runUntouched('imagesToPdf', [png(40, 20), png(20, 40)], {
      imagePaper: 'B5',
      margin: 'none',
    })
    const b5Doc = await PDFDocument.load(b5Out!)
    expect(b5Doc.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([
      [729, 516],
      [516, 729],
    ])
  })

  it('makes pages the size of each picture when asked', async () => {
    const [out] = await runUntouched('imagesToPdf', [png(40, 20)], {
      imagePaper: 'image',
      margin: 'small',
    })
    const page = (await PDFDocument.load(out!)).getPage(0)
    expect([page.getWidth(), page.getHeight()]).toEqual([30, 15])
  })

  it('saves the text page by page, skipping pages without text', async () => {
    const [out] = await runUntouched('toText', [await textPdf(['Page one', '', 'Page three'])], {})
    expect(new TextDecoder().decode(out!)).toBe('Page one\n\nPage three\n')
  })

  it('pads each file to an even page count before combining them', async () => {
    const [out] = await runUntouched('duplex', [await pdf(3, 100), await pdf(2, 200)], {
      sheetPages: 1,
    })
    expect(await widths(out!)).toEqual([100, 101, 102, 102, 200, 201])
  })

  it('pads to whole sheets when the pages are put several to a side later', async () => {
    const [out] = await runUntouched('duplex', [await pdf(3, 100), await pdf(1, 200)], {
      sheetPages: 2,
    })
    expect(await widths(out!)).toEqual([100, 101, 102, 102, 200, 200, 200, 200])
  })

  it('lays the chosen background page on the chosen pages only', async () => {
    const [out] = await runUntouched('overlay', [await pdf(3, 100), await textPdf(['a', 'b'])], {
      layer: 'behind',
      backgroundPage: 2,
      applyPages: '1,3',
    })
    const doc = await PDFDocument.load(out!)
    expect(await widths(out!)).toEqual([100, 101, 102])
    const drawn = doc
      .getPages()
      .map(
        (p) => p.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict)?.keys().length ?? 0,
      )
    expect(drawn).toEqual([1, 0, 1])
  })

  it('names a PDF with none of the chosen annotations rather than writing a copy', async () => {
    await expect(
      runPdfTool('stripAnnots', [await pdf(2)], { annotKinds: ['comments'], applyPages: '' }),
    ).rejects.toBeInstanceOf(PdfToolRefusal)
  })

  it('leaves locked annotations and says how many, and refuses when all are locked', async () => {
    const notes = async (flags: readonly number[]) => {
      const doc = await PDFDocument.load(await pdf(1))
      for (const F of flags) {
        const note = { Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 30, 30], F }
        doc.getPage(0).node.addAnnot(doc.context.register(doc.context.obj(note)))
      }
      return doc.save()
    }
    const run = async (flags: readonly number[]) => {
      const told: number[] = []
      const [out] = await runPdfTool(
        'stripAnnots',
        [await notes(flags)],
        {},
        {
          onLockedKept: (n) => told.push(n),
        },
      )
      const left = (await PDFDocument.load(out!)).getPage(0).node.Annots()?.size() ?? 0
      return { told, left }
    }
    expect(await run([4, 132, 68])).toEqual({ told: [2], left: 2 })
    expect(await run([4, 4])).toEqual({ told: [], left: 0 })
    await expect(run([132, 132])).rejects.toMatchObject({ reason: 'annots-locked' })
  })

  it('offers the same annotation kinds the editor module removes', () => {
    expect([...PDF_TOOL_ANNOT_KINDS]).toEqual([...ANNOT_KINDS])
  })

  it('removes the chosen pages and keeps the rest in order', async () => {
    const [out] = await runUntouched('blankPages', [await pdf(5)], { removePages: '2,4' })
    expect(await widths(out!)).toEqual([100, 102, 104])
  })

  it('makes smaller only with the picture code, and names a file that did not shrink', async () => {
    await expect(runPdfTool('compress', [await pdf(2)], {})).rejects.toThrow()
    // already as small as pdf-lib writes it: nothing to win
    const tight = await (await PDFDocument.load(await pdf(1))).save({ useObjectStreams: true })
    await expect(
      runPdfTool('compress', [tight], { compressLevel: 'light' }, { recode: async () => null }),
    ).rejects.toBeInstanceOf(PdfToolRefusal)
  })

  it('refuses a PDF with no text at all', async () => {
    await expect(runPdfTool('toText', [await textPdf(['', ''])], {})).rejects.toBeInstanceOf(
      PdfToolRefusal,
    )
  })
})

describe('the blank-page job answer', () => {
  const thumb = { width: 2, height: 1, bgra: new Uint8Array(8) }
  it('takes a well-formed answer', () => {
    const value = { pageCount: 3, candidates: [{ page: 2, reason: 'empty', thumb }] }
    expect(foundBlankPagesOf(value)).toEqual(value)
    expect(
      foundBlankPagesOf({
        pageCount: 3,
        candidates: [{ page: 3, reason: 'nearly-white', thumb: null }],
      }),
    ).toEqual({ pageCount: 3, candidates: [{ page: 3, reason: 'nearly-white', thumb: null }] })
  })

  it('refuses pages out of range, unknown reasons and short pixel data', () => {
    expect(
      foundBlankPagesOf({ pageCount: 3, candidates: [{ page: 4, reason: 'empty' }] }),
    ).toBeNull()
    expect(foundBlankPagesOf({ pageCount: 3, candidates: [{ page: 1, reason: 'odd' }] })).toBeNull()
    expect(
      foundBlankPagesOf({
        pageCount: 3,
        candidates: [{ page: 1, reason: 'empty', thumb: { ...thumb, bgra: new Uint8Array(4) } }],
      }),
    ).toBeNull()
    expect(foundBlankPagesOf(null)).toBeNull()
  })
})

describe('text output', () => {
  it('joins the pages with a blank line and ends with one line break', () => {
    expect(pagesToText([{ text: 'a\nb  ' }, { text: '   ' }, { text: 'c' }])).toBe('a\nb\n\nc\n')
  })
})

describe('suggested file names', () => {
  it('names the result after the first source', () => {
    expect(outputNames('merge', 'Report.PDF', 1, {})).toEqual(['Report-merged.pdf'])
    expect(outputNames('nup', 'a.pdf', 1, { perSheet: 4 })).toEqual(['a-4up.pdf'])
    expect(outputNames('pageSize', 'a.pdf', 1, { paper: 'Letter' })).toEqual(['a-Letter.pdf'])
    expect(outputNames('split', 'a.pdf', 3, {})).toEqual(['a-1.pdf', 'a-2.pdf', 'a-3.pdf'])
    expect(outputNames('imagesToPdf', 'Photo 1.JPEG', 1, {})).toEqual(['Photo 1.pdf'])
    expect(outputNames('toText', 'Report.pdf', 1, {})).toEqual(['Report.txt'])
    expect(outputNames('duplex', 'a.pdf', 1, {})).toEqual(['a-duplex.pdf'])
    expect(outputNames('overlay', 'a.pdf', 1, {})).toEqual(['a-background.pdf'])
    expect(outputNames('stripAnnots', 'a.pdf', 1, {})).toEqual(['a-clean.pdf'])
    expect(outputNames('compress', 'a.pdf', 1, {})).toEqual(['a-smaller.pdf'])
    expect(outputNames('encrypt', 'a.pdf', 1, {})).toEqual(['a-locked.pdf'])
    expect(outputNames('decrypt', 'a.pdf', 1, {})).toEqual(['a-unlocked.pdf'])
    expect(outputNames('repair', 'a.pdf', 1, {})).toEqual(['a-repaired.pdf'])
  })
})

describe('piiMask (개인정보 가리기)', () => {
  it('names the redacted PDF and the pseudonymised text after the source', () => {
    expect(outputNames('piiMask', 'a.pdf', 1, {})).toEqual(['a-지움.pdf', 'a-가명.txt'])
    expect(toolOutputExtension('piiMask')).toBe('pdf')
    expect(toolAccepts('piiMask')).toBe('pdf')
    expect(toolMinInputs('piiMask')).toBe(1)
  })

  it('names only the results the person kept switched on', () => {
    expect(outputNames('piiMask', 'a.pdf', 1, { piiOutputs: ['pdf'] })).toEqual(['a-지움.pdf'])
    expect(outputNames('piiMask', 'a.pdf', 1, { piiOutputs: ['text'] })).toEqual(['a-가명.txt'])
  })

  it('refuses when neither result is chosen', () => {
    expect(checkOptions('piiMask', { piiFindId: 'find-1', piiOutputs: [] }, 3)).toEqual({
      ok: false,
      error: 'none-chosen',
    })
  })

  it('refuses to make a file before anything was found', () => {
    expect(checkOptions('piiMask', { piiOutputs: ['pdf', 'text'] }, 3)).toEqual({
      ok: false,
      error: 'none-chosen',
    })
    expect(checkOptions('piiMask', { piiFindId: '   ', piiOutputs: ['pdf'] }, 3)).toEqual({
      ok: false,
      error: 'none-chosen',
    })
  })

  it('keeps the find session, both results and the names it was given', () => {
    expect(
      checkOptions(
        'piiMask',
        {
          piiFindId: ' find-1 ',
          piiOutputs: ['text', 'pdf'],
          piiKinds: ['rrn', ' rrn ', 'phone', ''],
          piiNames: [' 홍길동 ', '홍길동', ''],
          piiPicked: ['c1', ' c1 ', 'c2'],
          piiStrict: true,
          piiClassNo: 'yes',
        },
        3,
      ),
    ).toEqual({
      ok: true,
      options: {
        piiFindId: 'find-1',
        piiOutputs: ['pdf', 'text'],
        piiKinds: ['rrn', 'phone'],
        piiNames: ['홍길동'],
        piiPicked: ['c1', 'c2'],
        piiStrict: true,
        piiClassNo: false,
      },
    })
  })
})

describe('PDF tools v2 contracts', () => {
  it('exposes 25 direct tools, 3 editor tools, and excludes split from batch & chaining', () => {
    expect(PDF_TOOL_IDS).toHaveLength(25)
    expect(PDF_EDITOR_TOOL_IDS).toEqual(['stamps', 'crop', 'edit'])
    expect(isBatchTool('split')).toBe(false)
    expect(isChainTarget('split')).toBe(false)
    expect(isBatchTool('compress')).toBe(true)
    expect(isBatchTool('ocr')).toBe(true)
    expect(isChainTarget('organize')).toBe(true)
    expect(isChainTarget('decrypt')).toBe(false)
    expect(isChainTarget('docsToPdf')).toBe(false)
    expect(toolInputKind('merge')).toBe('mixed')
    expect(toolInputKind('docsToPdf')).toBe('document')
    expect(acceptsFileKind('mixed', 'pdf')).toBe(true)
    expect(acceptsFileKind('mixed', 'image')).toBe(true)
    expect(acceptsFileKind('mixed', 'document')).toBe(true)
    expect(acceptsFileKind('pdf', 'image')).toBe(false)
    expect(acceptsFileKind('document', 'document')).toBe(true)
  })

  it('validates documents (accepts supported, rejects .odp) and v2 options', () => {
    expect(inspectDocument('/a/b.docx', 100)).toEqual({ ok: true, pages: 0 })
    expect(inspectDocument('/a/b.epub', 100)).toEqual({ ok: true, pages: 0 })
    expect(inspectDocument('/a/b.odp', 100)).toEqual({ ok: false, problem: 'unsupported-document' })

    expect(checkOptions('compress', { compressMode: 'target', targetSizeMb: 0 }, 3)).toEqual({
      ok: false,
      error: 'invalid-target-size',
    })
    expect(
      checkOptions(
        'compress',
        { compressMode: 'lossless', grayscaleImages: true, linearize: true },
        3,
      ),
    ).toEqual({
      ok: true,
      options: {
        compressLevel: 'medium',
        compressMode: 'lossless',
        grayscaleImages: false,
        linearize: true,
        stripMetadata: false,
      },
    })
    expect(checkOptions('interleave', { reverseEven: false }, 3)).toEqual({
      ok: true,
      options: { reverseEven: false },
    })
    expect(checkOptions('pdfToImages', { imageDpi: 300, imageQuality: 'high' }, 3)).toEqual({
      ok: true,
      options: {
        pdfToImagesMode: 'pages',
        imageFormat: 'jpg',
        imageDpi: 300,
        imageQuality: 'high',
        imageOutMode: 'zip',
        applyPages: '',
      },
    })
    expect(checkOptions('convertFromPdf', { targetFormat: 'hwpx', applyPages: '1-2' }, 3)).toEqual({
      ok: true,
      options: {
        targetFormat: 'hwpx',
        applyPages: '1,2',
        epubCover: true,
        epubPageBreaks: false,
      },
    })
  })

  it('runs interleave, organize, and merge v2 with per-file ranges and bookmarks', async () => {
    const [interleaved] = await runUntouched('interleave', [await pdf(2, 100), await pdf(2, 200)], {
      reverseEven: true,
    })
    expect(await widths(interleaved!)).toEqual([100, 201, 101, 200])

    const srcA = await pdf(2, 100)
    const srcB = await pdf(2, 200)
    const [mergedV2] = await runPdfTool(
      'merge',
      [srcA, srcB],
      { addBookmarks: true, unifyPaper: 'keep', mergeRanges: { id1: '2', id2: '1' } },
      { inputIds: ['id1', 'id2'], sourceNames: ['First.pdf', 'Second.pdf'] },
    )
    expect(await widths(mergedV2!)).toEqual([101, 200])

    const [organized] = await runPdfTool(
      'organize',
      [srcA],
      {},
      {
        sourceMap: new Map([
          ['a', srcA],
          ['b', srcB],
        ]),
        organizePlan: [
          { sourceId: 'b', sourcePageIndex: 1, extraRotation: 90 },
          { sourceId: 'blank', sourcePageIndex: 0, extraRotation: 0, widthPt: 300, heightPt: 400 },
          { sourceId: 'a', sourcePageIndex: 0, extraRotation: 0 },
        ],
      },
    )
    expect(await widths(organized!)).toEqual([201, 300, 100])
  })

  it('suggests v2 output names cleanly', () => {
    expect(outputNames('organize', 'Plan.pdf', 1, {})).toEqual(['Plan-organized.pdf'])
    expect(outputNames('interleave', 'Scan.pdf', 1, {})).toEqual(['Scan-interleaved.pdf'])
    expect(outputNames('ocr', 'Scan.pdf', 1, {})).toEqual(['Scan-ocr.pdf'])
    expect(outputNames('docsToPdf', 'Memo.docx', 1, { docsOutputMode: 'each' })).toEqual([
      'Memo.pdf',
    ])
    expect(outputNames('docsToPdf', 'Memo.docx', 2, { docsOutputMode: 'merge' })).toEqual([
      'Memo-merged.pdf',
    ])
    expect(outputNames('pdfToImages', 'Deck.pdf', 1, { imageOutMode: 'zip' })).toEqual([
      'Deck-images.zip',
    ])
    expect(outputNames('convertFromPdf', 'Deck.pdf', 1, { targetFormat: 'epub' })).toEqual([
      'Deck.epub',
    ])
    // mixed merge strips image/doc extensions cleanly
    expect(outputNames('merge', 'photo.jpg', 1, {})).toEqual(['photo-merged.pdf'])
    expect(outputNames('merge', 'a.docx', 1, {})).toEqual(['a-merged.pdf'])
    // split keeps non-.pdf/.jpg/.png extensions intact (exact parity with origin/main)
    expect(outputNames('split', 'scan.2024', 2, {})).toEqual(['scan.2024-1.pdf', 'scan.2024-2.pdf'])
  })
})
