/**
 * PC parity verification for V2 Document Scan PDF & invisible OCR text layer baking.
 *
 * Verifies:
 * 1. Image-only scanned PDF matches PC `@genoffice/pdf-ops` `imagesToPdfBytes` SHA-256 byte-for-byte.
 * 2. Searchable OCR PDF produced by mobile `buildScanOutput` + mobile PDF engine (`applyEdits`)
 *    produces invisible text objects (PDF render mode 3) matching PC `applyTextInserts`, with
 *    identical extracted Korean + English text in PDFium and matching text search hits in PDF.js.
 * 3. Text-only (.txt / .md), empty-OCR refusal, and multi-page JPEG + ZIP outputs.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { MARGIN_POINTS, PAPER_POINTS, imagesToPdfBytes, readImageInfo } from '@genoffice/pdf-ops'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import type { NormalizedOcrLine } from '../../pdf/src/shared/ocr-bake'
import { setEngineAssetLoader, type EngineAsset } from '../src/renderer/editors/pdf/engine/assets'
import { BUNDLED_FONTS } from '../src/renderer/editors/pdf/engine/fontTable'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine/client'
import {
  SCAN_PDF_PAPERS,
  buildScanOcrTextInserts,
  buildScanOutput,
  computeA4ImagePlacement,
  computeScanImagePlacement,
  zipScanFiles,
  type ScanPdfPaper,
  type ScanReviewPage,
} from '../src/renderer/tools/scan/scanEngine'

const MOBILE_ROOT = resolve(__dirname, '..')
const FONT_DIR = resolve(MOBILE_ROOT, 'src/renderer/assets/fonts')
const mobileRequire = createRequire(join(MOBILE_ROOT, 'package.json'))

function assetPath(asset: EngineAsset): string {
  if (asset === 'pdfium.wasm') return mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')
  if (asset === 'hb-subset.wasm') return mobileRequire.resolve('harfbuzzjs/hb-subset.wasm')
  return join(FONT_DIR, BUNDLED_FONTS.find((f) => f.asset === asset)!.woff2)
}

/** A JPEG header pdf-lib can embed (same fixture format as packages/pdf-ops/tests/images.test.ts). */
function makeMinimalJpeg(width: number, height: number): Uint8Array {
  return Uint8Array.from([
    0xff,
    0xd8,
    0xff,
    0xc0,
    0x00,
    0x11,
    8,
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    3,
    1,
    0x11,
    0,
    2,
    0x11,
    0,
    3,
    0x11,
    0,
    0xff,
    0xd9,
  ])
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

interface PdfiumCharBox {
  ch: string
  left: number
  right: number
  bottom: number
  top: number
}

interface PdfiumBounds {
  left: number
  bottom: number
  right: number
  top: number
}

interface PdfiumExtractedPage {
  text: string
  renderModes: number[]
  charBoxes: PdfiumCharBox[]
  imageBounds: PdfiumBounds[]
}

async function inspectWithPdfium(bytes: Uint8Array): Promise<PdfiumExtractedPage[]> {
  const { init } = await import('@embedpdf/pdfium')
  const wasmBinary = readFileSync(assetPath('pdfium.wasm'))
  const wrapped = (await init({ wasmBinary, thisProgram: 'ieum-scan-test' })) as unknown as {
    pdfium?: unknown
  }
  const m = (wrapped.pdfium ?? wrapped) as unknown as {
    _PDFiumExt_Init(): void
    _malloc(size: number): number
    _free(ptr: number): void
    HEAPU8: Uint8Array
    HEAPU16: Uint16Array
    HEAPF32: Float32Array
    HEAPF64: Float64Array
    _FPDF_LoadMemDocument(ptr: number, len: number, pass: number): number
    _FPDF_CloseDocument(doc: number): void
    _FPDF_GetPageCount(doc: number): number
    _FPDF_LoadPage(doc: number, idx: number): number
    _FPDF_ClosePage(page: number): void
    _FPDFText_LoadPage(page: number): number
    _FPDFText_ClosePage(tp: number): void
    _FPDFText_CountChars(tp: number): number
    _FPDFText_GetUnicode(tp: number, idx: number): number
    _FPDFText_GetCharBox(
      tp: number,
      idx: number,
      left: number,
      right: number,
      bottom: number,
      top: number,
    ): number
    _FPDFText_GetText(tp: number, start: number, count: number, buf: number): number
    _FPDFPage_CountObjects(page: number): number
    _FPDFPage_GetObject(page: number, idx: number): number
    _FPDFPageObj_GetType(obj: number): number
    _FPDFPageObj_GetBounds(
      obj: number,
      left: number,
      bottom: number,
      right: number,
      top: number,
    ): number
    _FPDFTextObj_GetTextRenderMode(obj: number): number
  }
  m._PDFiumExt_Init()
  const ptr = m._malloc(bytes.length)
  m.HEAPU8.set(bytes, ptr)
  const doc = m._FPDF_LoadMemDocument(ptr, bytes.length, 0)
  expect(doc).toBeGreaterThan(0)
  const out: PdfiumExtractedPage[] = []
  const f64Buf = m._malloc(4 * 8)
  const f32Buf = m._malloc(4 * 4)
  try {
    const count = m._FPDF_GetPageCount(doc)
    for (let i = 0; i < count; i++) {
      const page = m._FPDF_LoadPage(doc, i)
      const tp = m._FPDFText_LoadPage(page)
      const chars = m._FPDFText_CountChars(tp)
      let text = ''
      const charBoxes: PdfiumCharBox[] = []
      if (chars > 0) {
        const buf = m._malloc((chars + 1) * 2)
        try {
          const written = m._FPDFText_GetText(tp, 0, chars, buf)
          const units = m.HEAPU16.subarray(buf >> 1, (buf >> 1) + Math.max(0, written - 1))
          text = String.fromCharCode(...units)
        } finally {
          m._free(buf)
        }
        for (let c = 0; c < chars; c++) {
          const code = m._FPDFText_GetUnicode(tp, c)
          const ch = String.fromCharCode(code)
          if (m._FPDFText_GetCharBox(tp, c, f64Buf, f64Buf + 8, f64Buf + 16, f64Buf + 24)) {
            const base = f64Buf >> 3
            charBoxes.push({
              ch,
              left: m.HEAPF64[base]!,
              right: m.HEAPF64[base + 1]!,
              bottom: m.HEAPF64[base + 2]!,
              top: m.HEAPF64[base + 3]!,
            })
          }
        }
      }
      const renderModes: number[] = []
      const imageBounds: PdfiumBounds[] = []
      const objCount = m._FPDFPage_CountObjects(page)
      for (let o = 0; o < objCount; o++) {
        const obj = m._FPDFPage_GetObject(page, o)
        const objType = m._FPDFPageObj_GetType(obj)
        // FPDF_PAGEOBJ_TEXT === 1, FPDF_PAGEOBJ_IMAGE === 3
        if (objType === 1) {
          renderModes.push(m._FPDFTextObj_GetTextRenderMode(obj))
        } else if (
          objType === 3 &&
          m._FPDFPageObj_GetBounds(obj, f32Buf, f32Buf + 4, f32Buf + 8, f32Buf + 12)
        ) {
          const base = f32Buf >> 2
          imageBounds.push({
            left: m.HEAPF32[base]!,
            bottom: m.HEAPF32[base + 1]!,
            right: m.HEAPF32[base + 2]!,
            top: m.HEAPF32[base + 3]!,
          })
        }
      }
      out.push({ text, renderModes, charBoxes, imageBounds })
      m._FPDFText_ClosePage(tp)
      m._FPDF_ClosePage(page)
    }
  } finally {
    m._free(f32Buf)
    m._free(f64Buf)
    m._FPDF_CloseDocument(doc)
    m._free(ptr)
  }
  return out
}

async function extractPdfJsText(bytes: Uint8Array): Promise<string[]> {
  const model = await openPdfModel({
    bytes,
    fileName: 'scan.pdf',
    writable: true,
    isUntitled: true,
    fromRecovery: false,
    askPassword: async () => null,
    unlockProbe: pcUnlockProbe,
  })
  try {
    const texts: string[] = []
    for (let p = 1; p <= model.proxy.numPages; p++) {
      const page = await model.proxy.getPage(p)
      const content = await page.getTextContent()
      texts.push(
        content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .trim(),
      )
    }
    return texts
  } finally {
    await model.destroy()
  }
}

describe('V2 document scan PC parity', () => {
  const jpg1 = makeMinimalJpeg(1240, 1754)
  const jpg2 = makeMinimalJpeg(1754, 1240)
  const pages: ScanReviewPage[] = [
    { id: 'p1', pageId: 'page-001.jpg', width: 1240, height: 1754, rotation: 0, thumbBase64: '' },
    { id: 'p2', pageId: 'page-002.jpg', width: 1754, height: 1240, rotation: 90, thumbBase64: '' },
  ]
  const pageBytesMap: Record<string, Uint8Array> = {
    'page-001.jpg': jpg1,
    'page-002.jpg': jpg2,
  }
  const sampleOcr: Record<string, NormalizedOcrLine[]> = {
    'page-001.jpg': [
      {
        text: '이음오피스 문서 스캔',
        box: { x0: 0.1, y0: 0.82, x1: 0.65, y1: 0.88 },
        confidence: 0.96,
      },
      {
        text: 'Invoice 2026-12-02',
        box: { x0: 0.1, y0: 0.72, x1: 0.55, y1: 0.77 },
        confidence: 0.94,
      },
    ],
    'page-002.jpg': [
      {
        text: '결재 승인 확인',
        box: { x0: 0.15, y0: 0.6, x1: 0.6, y1: 0.68 },
        confidence: 0.91,
      },
    ],
  }

  beforeAll(() => {
    // The PDF dates are written to the second; freeze the clock so the mobile and PC builds
    // cannot straddle a second boundary on a slow runner.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-02T05:00:00Z') })
    setEngineAssetLoader(async (asset) => new Uint8Array(readFileSync(assetPath(asset))))
    setSharedPdfEngine(createInThreadPdfEngine())
  })

  afterAll(() => {
    vi.useRealTimers()
  })

  it('produces identical SHA-256 bytes to PC imagesToPdfBytes when OCR is off', async () => {
    const mobileOutcome = await buildScanOutput({
      baseName: '스캔 2026-12-02 14-00',
      format: 'pdf',
      ocrEnabled: false,
      pages,
      readPageBytes: async (p) => pageBytesMap[p.pageId]!,
      recognizePage: async () => [],
    })
    expect(mobileOutcome.ok).toBe(true)
    if (!mobileOutcome.ok) return

    const pcBytes = await imagesToPdfBytes([jpg1, jpg2], {
      paper: PAPER_POINTS.A4,
      marginPt: MARGIN_POINTS.none,
      orientation: 'auto',
      rotations: [0, 90],
    })
    expect(mobileOutcome.files).toHaveLength(1)
    expect(mobileOutcome.files[0]!.name).toBe('스캔 2026-12-02 14-00.pdf')
    expect(sha256(mobileOutcome.files[0]!.bytes)).toBe(sha256(pcBytes))
  })

  it('matches PC imagesToPdfBytes SHA-256 across all 7 paper sizes when quality is original and OCR is off', async () => {
    expect(SCAN_PDF_PAPERS).toEqual(['image', 'A4', 'A3', 'A5', 'B5', 'Letter', 'Legal'])
    for (const paper of SCAN_PDF_PAPERS) {
      const mobileOutcome = await buildScanOutput({
        baseName: `scan-${paper}`,
        format: 'pdf',
        paper,
        quality: 'original',
        ocrEnabled: false,
        pages,
        readPageBytes: async (p) => pageBytesMap[p.pageId]!,
        recognizePage: async () => [],
      })
      expect(mobileOutcome.ok, `mobile build failed for paper=${paper}`).toBe(true)
      if (!mobileOutcome.ok) continue

      const pcPaper = paper === 'image' ? null : PAPER_POINTS[paper]
      const pcBytes = await imagesToPdfBytes([jpg1, jpg2], {
        paper: pcPaper,
        marginPt: MARGIN_POINTS.none,
        orientation: 'auto',
        rotations: [0, 90],
      })
      expect(sha256(mobileOutcome.files[0]!.bytes), `SHA-256 mismatch for paper=${paper}`).toBe(
        sha256(pcBytes),
      )
    }
  })

  it('bakes invisible render-mode-3 OCR layer accurately on image-size and B5 papers', async () => {
    for (const paper of ['image', 'B5'] as const satisfies readonly ScanPdfPaper[]) {
      const mobileOutcome = await buildScanOutput({
        baseName: `scan-ocr-${paper}`,
        format: 'pdf',
        paper,
        quality: 'original',
        ocrEnabled: true,
        pages: [pages[0]!],
        readPageBytes: async (p) => pageBytesMap[p.pageId]!,
        recognizePage: async (p) => sampleOcr[p.pageId] ?? [],
      })
      expect(mobileOutcome.ok).toBe(true)
      if (!mobileOutcome.ok) continue

      const placement = computeScanImagePlacement(readImageInfo(jpg1)!, 0, paper)
      const [extracted] = await inspectWithPdfium(mobileOutcome.files[0]!.bytes)
      expect(extracted).toBeDefined()
      expect(extracted!.renderModes.length).toBeGreaterThan(0)
      expect(extracted!.renderModes.every((mode) => mode === 3)).toBe(true)
      expect(extracted!.text).toContain('이음오피스')
      expect(extracted!.imageBounds[0]!.right - extracted!.imageBounds[0]!.left).toBeCloseTo(
        placement.boxW,
        1,
      )
      expect(extracted!.imageBounds[0]!.top - extracted!.imageBounds[0]!.bottom).toBeCloseTo(
        placement.boxH,
        1,
      )
    }
  })

  it('returns storage-full reason when reading or writing fails with ENOSPC', async () => {
    const outcome = await buildScanOutput({
      baseName: 'disk-full',
      format: 'pdf',
      ocrEnabled: false,
      pages,
      readPageBytes: async () => {
        throw new Error('ENOSPC: no space left on device')
      },
      recognizePage: async () => [],
    })
    expect(outcome).toEqual({ ok: false, reason: 'storage-full' })
  })

  it('bakes invisible render-mode-3 OCR layer matching PC applyTextInserts (circular insert-list comparison)', async () => {
    const mobileOutcome = await buildScanOutput({
      baseName: 'scan-ocr',
      format: 'pdf',
      ocrEnabled: true,
      pages,
      readPageBytes: async (p) => pageBytesMap[p.pageId]!,
      recognizePage: async (p) => sampleOcr[p.pageId] ?? [],
    })
    expect(mobileOutcome.ok).toBe(true)
    if (!mobileOutcome.ok) return
    const mobilePdf = mobileOutcome.files[0]!.bytes

    // Note: this comparison is circular for the insert list itself because both sides use the
    // mobile helper `buildScanOcrTextInserts`; it proves mobile PDF engine baking matches PC
    // `applyTextInserts` on the same inserts. Independent geometry for a 90-degree rotated page
    // is checked against PDFium image bounds and `FPDFText_GetCharBox` in the test below.
    const pcBasePdf = await imagesToPdfBytes([jpg1, jpg2], {
      paper: PAPER_POINTS.A4,
      marginPt: MARGIN_POINTS.none,
      orientation: 'auto',
      rotations: [0, 90],
    })
    const placements = [
      computeA4ImagePlacement(readImageInfo(jpg1)!, 0),
      computeA4ImagePlacement(readImageInfo(jpg2)!, 90),
    ]
    const inserts = buildScanOcrTextInserts(
      placements,
      [0, 90],
      [sampleOcr['page-001.jpg']!, sampleOcr['page-002.jpg']!],
    )
    const { applyTextInserts } = await import('../../pdf/src/main/text-edit')
    const pcApplied = await applyTextInserts(pcBasePdf, inserts)
    expect(pcApplied.skipped).toEqual([])

    const mobilePages = await inspectWithPdfium(mobilePdf)
    const pcPages = await inspectWithPdfium(pcApplied.bytes)

    expect(mobilePages).toHaveLength(2)
    expect(pcPages).toHaveLength(2)
    for (let i = 0; i < 2; i++) {
      expect(mobilePages[i]!.renderModes.length).toBeGreaterThan(0)
      // Render mode 3 = FPDF_TEXTRENDERMODE_INVISIBLE
      expect(mobilePages[i]!.renderModes.every((mode) => mode === 3)).toBe(true)
      expect(mobilePages[i]!.renderModes).toEqual(pcPages[i]!.renderModes)
      expect(mobilePages[i]!.text).toBe(pcPages[i]!.text)
      expect(mobilePages[i]!.charBoxes).toEqual(pcPages[i]!.charBoxes)
    }

    // Confirm PDF.js search text extraction matches on both pages.
    const pdfjsMobile = await extractPdfJsText(mobilePdf)
    const pdfjsPc = await extractPdfJsText(pcApplied.bytes)
    expect(pdfjsMobile).toEqual(pdfjsPc)
    expect(pdfjsMobile[0]).toContain('이음오피스')
    expect(pdfjsMobile[0]).toContain('Invoice 2026-12-02')
    expect(pdfjsMobile[1]).toContain('결재 승인 확인')
  })

  it('places 90-degree rotated OCR char boxes (FPDFText_GetCharBox) inside the expected image area (circular insert-list comparison with PC)', async () => {
    // Wide landscape image (1600x800) rotated 90 deg CW becomes tall portrait (800x1600) centered
    // on A4 with real left/right letterbox margins (~87 pt each side).
    const narrowJpg = makeMinimalJpeg(1600, 800)
    const rotPage: ScanReviewPage = {
      id: 'rot-1',
      pageId: 'page-rot.jpg',
      width: 1600,
      height: 800,
      rotation: 90,
      thumbBase64: '',
    }
    const rawLine: NormalizedOcrLine = {
      text: '회전 확인 Test90',
      // Pre-rotation bottom-left normalized image box near top-left (u in [0.10, 0.45], v in [0.75, 0.85]).
      box: { x0: 0.1, y0: 0.75, x1: 0.45, y1: 0.85 },
      confidence: 0.95,
    }

    const mobileOutcome = await buildScanOutput({
      baseName: 'scan-rot90',
      format: 'pdf',
      ocrEnabled: true,
      pages: [rotPage],
      readPageBytes: async () => narrowJpg,
      recognizePage: async () => [rawLine],
    })
    expect(mobileOutcome.ok).toBe(true)
    if (!mobileOutcome.ok) return

    // Circular insert-list comparison against PC applyTextInserts (both sides use mobile
    // `buildScanOcrTextInserts` for the TextInsertInput list).
    const pcBasePdf = await imagesToPdfBytes([narrowJpg], {
      paper: PAPER_POINTS.A4,
      marginPt: MARGIN_POINTS.none,
      orientation: 'auto',
      rotations: [90],
    })
    const placement = computeA4ImagePlacement(readImageInfo(narrowJpg)!, 90)
    const inserts = buildScanOcrTextInserts([placement], [90], [[rawLine]])
    const { applyTextInserts } = await import('../../pdf/src/main/text-edit')
    const pcApplied = await applyTextInserts(pcBasePdf, inserts)
    expect(pcApplied.skipped).toEqual([])

    const [mobilePage] = await inspectWithPdfium(mobileOutcome.files[0]!.bytes)
    const [pcPage] = await inspectWithPdfium(pcApplied.bytes)
    expect(mobilePage).toBeDefined()
    expect(pcPage).toBeDefined()
    expect(mobilePage!.charBoxes).toEqual(pcPage!.charBoxes)
    expect(mobilePage!.renderModes.length).toBeGreaterThan(0)
    expect(mobilePage!.renderModes.every((mode) => mode === 3)).toBe(true)

    // Verify actual PDF image bounds reported by PDFium match A4 letterboxed placement.
    expect(mobilePage!.imageBounds).toHaveLength(1)
    const img = mobilePage!.imageBounds[0]!
    const imgW = img.right - img.left
    const imgH = img.top - img.bottom
    expect(img.left).toBeCloseTo(placement.boxX, 1)
    expect(img.bottom).toBeCloseTo(placement.boxY, 1)
    expect(imgW).toBeCloseTo(placement.boxW, 1)
    expect(imgH).toBeCloseTo(placement.boxH, 1)
    expect(img.left).toBeGreaterThan(50)

    // Under 90-degree CW image transform (orientedImageMatrix case 6: X = x + v*w, Y = y + (1-u)*h),
    // u in [0.10, 0.45], v in [0.75, 0.85] maps to X in [x + 0.75*w, x + 0.85*w],
    // Y in [y + 0.55*h, y + 0.90*h].
    const expectedX0 = img.left + rawLine.box.y0 * imgW
    const expectedX1 = img.left + rawLine.box.y1 * imgW
    const expectedY0 = img.bottom + (1 - rawLine.box.x1) * imgH
    const expectedY1 = img.bottom + (1 - rawLine.box.x0) * imgH

    const visibleChars = mobilePage!.charBoxes.filter((cb) => cb.ch.trim().length > 0)
    expect(visibleChars.length).toBeGreaterThanOrEqual(8)
    const tol = 6
    for (const cb of visibleChars) {
      // Every character box must lie strictly inside the rendered image area (not in letterbox margins).
      expect(cb.left).toBeGreaterThanOrEqual(img.left - tol)
      expect(cb.right).toBeLessThanOrEqual(img.right + tol)
      expect(cb.bottom).toBeGreaterThanOrEqual(img.bottom - tol)
      expect(cb.top).toBeLessThanOrEqual(img.top + tol)
      // And its center must fall inside the expected 90-degree-rotated OCR region.
      const cx = (cb.left + cb.right) / 2
      const cy = (cb.bottom + cb.top) / 2
      expect(cx).toBeGreaterThanOrEqual(expectedX0 - tol)
      expect(cx).toBeLessThanOrEqual(expectedX1 + tol)
      expect(cy).toBeGreaterThanOrEqual(expectedY0 - tol)
      expect(cy).toBeLessThanOrEqual(expectedY1 + tol)
    }
  })

  it('exports .txt and .md from OCR and refuses when no text is recognized', async () => {
    const txtOutcome = await buildScanOutput({
      baseName: 'notes',
      format: 'txt',
      ocrEnabled: true,
      pages,
      readPageBytes: async (p) => pageBytesMap[p.pageId]!,
      recognizePage: async (p) => sampleOcr[p.pageId] ?? [],
    })
    expect(txtOutcome.ok).toBe(true)
    if (txtOutcome.ok) {
      expect(txtOutcome.files[0]!.name).toBe('notes.txt')
      expect(txtOutcome.files[0]!.mime).toBe('text/plain')
      const content = new TextDecoder().decode(txtOutcome.files[0]!.bytes)
      expect(content).toContain('이음오피스 문서 스캔')
      expect(content).toContain('결재 승인 확인')
    }

    const mdOutcome = await buildScanOutput({
      baseName: 'notes',
      format: 'md',
      ocrEnabled: true,
      pages,
      readPageBytes: async (p) => pageBytesMap[p.pageId]!,
      recognizePage: async (p) => sampleOcr[p.pageId] ?? [],
    })
    expect(mdOutcome.ok).toBe(true)
    if (mdOutcome.ok) {
      expect(mdOutcome.files[0]!.name).toBe('notes.md')
      expect(mdOutcome.files[0]!.mime).toBe('text/markdown')
      const content = new TextDecoder().decode(mdOutcome.files[0]!.bytes)
      expect(content).toContain('## 1')
      expect(content).toContain('## 2')
    }

    const emptyOutcome = await buildScanOutput({
      baseName: 'blank',
      format: 'txt',
      ocrEnabled: true,
      pages,
      readPageBytes: async (p) => pageBytesMap[p.pageId]!,
      recognizePage: async () => [],
    })
    expect(emptyOutcome).toEqual({ ok: false, reason: 'no-text' })
  })

  it('exports per-page JPEG and zips multiple JPEGs cleanly', async () => {
    const jpegOutcome = await buildScanOutput({
      baseName: 'receipt',
      format: 'jpeg',
      ocrEnabled: false,
      pages,
      readPageBytes: async (p) => pageBytesMap[p.pageId]!,
      recognizePage: async () => [],
      rotateJpeg: async (bytes) => bytes,
    })
    expect(jpegOutcome.ok).toBe(true)
    if (!jpegOutcome.ok) return
    expect(jpegOutcome.files.map((f) => f.name)).toEqual(['receipt-01.jpg', 'receipt-02.jpg'])

    const zip = await zipScanFiles(jpegOutcome.files, 'receipt')
    expect(zip.name).toBe('receipt.zip')
    expect(zip.mime).toBe('application/zip')
    // ZIP local file header magic PK\x03\x04
    expect(zip.bytes[0]).toBe(0x50)
    expect(zip.bytes[1]).toBe(0x4b)
  })

  it('stages JPEG pages without reading or re-rotating bytes in JS (rotation belongs solely to scan-engine)', async () => {
    const readPageBytes = vi.fn(async (p: ScanReviewPage) => pageBytesMap[p.pageId]!)
    const rotateJpeg = vi.fn(async (bytes: Uint8Array) => bytes)
    const stageJpeg = vi.fn(async (page: ScanReviewPage) => ({
      pageId: `staged-${page.pageId}.jpg`,
      sizeBytes: 1234,
      sessionId: 'staged-sess-1',
    }))

    const outcome = await buildScanOutput({
      baseName: 'rotated-stage',
      format: 'jpeg',
      ocrEnabled: false,
      pages: [
        {
          id: 'p1',
          pageId: 'p1',
          width: 800,
          height: 1200,
          rotation: 90,
          thumbBase64: '',
        },
      ],
      readPageBytes,
      recognizePage: async () => [],
      rotateJpeg,
      stageJpeg,
    })

    expect(outcome.ok).toBe(true)
    expect(readPageBytes).not.toHaveBeenCalled()
    expect(rotateJpeg).not.toHaveBeenCalled()
    expect(stageJpeg).toHaveBeenCalledTimes(1)
    expect(stageJpeg.mock.calls[0]).toHaveLength(1)
  })
})
