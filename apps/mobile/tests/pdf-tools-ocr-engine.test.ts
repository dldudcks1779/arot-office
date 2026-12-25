/**
 * Mobile PDF tools "Scan PDF OCR" engine and pipeline tests.
 *
 * Exercises real PDFium wasm rendering (200 DPI, 2400px long-side cap),
 * PC-identical visible-text skip detection (`hasVisibleText`), fake on-device
 * recognition, PC `ocr-bake.ts` + mobile PDF engine render-mode-3 baking,
 * stop/abort cleanup, offline-model handling, and PC `ocrPdfBytes` parity.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument, degrees } from 'pdf-lib'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { parseMobileCommandError } from '@genoffice/mobile-bridge/transport'
import { isScanOfflineModelError } from '@genoffice/mobile-bridge/scan'
import type { ImageRecoder } from '@genoffice/pdf-ops'
import {
  buildOcrBakeInserts,
  ocrLinesToWords,
  type NormalizedOcrLine,
} from '../../pdf/src/shared/ocr-bake'
import { setEngineAssetLoader, type EngineAsset } from '../src/renderer/editors/pdf/engine/assets'
import { BUNDLED_FONTS } from '../src/renderer/editors/pdf/engine/fontTable'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine/client'
import { createPdfToolsEngine, type WorkerLike } from '../src/renderer/tools/engine/client'
import { createEngineCore, initPdfium, type EnginePdfium } from '../src/renderer/tools/engine/core'
import { serveEngine, type HostScope } from '../src/renderer/tools/engine/host'
import {
  OCR_DEFAULT_DPI,
  OCR_DEFAULT_MAX_LONG_SIDE,
  computeOcrRenderSize,
} from '../src/renderer/tools/engine/ocr'
import type { PictureOps } from '../src/renderer/tools/engine/picture'
import type { ToWorker } from '../src/renderer/tools/engine/protocol'
import type { ToolFile } from '../src/renderer/tools/engine/types'
import { runOcrPdfTool, type OcrToolDeps } from '../src/renderer/tools/ocr/runOcrTool'
import { jpeg, textPdf } from '../../shell/tests/helpers/pdf-tools-fixtures'

const here = dirname(fileURLToPath(import.meta.url))
const MOBILE_ROOT = resolve(here, '..')
const FONT_DIR = resolve(MOBILE_ROOT, 'src/renderer/assets/fonts')
const require = createRequire(join(MOBILE_ROOT, 'package.json'))

function assetPath(asset: EngineAsset): string {
  if (asset === 'pdfium.wasm') return require.resolve('@embedpdf/pdfium/pdfium.wasm')
  if (asset === 'hb-subset.wasm') return require.resolve('harfbuzzjs/hb-subset.wasm')
  return join(FONT_DIR, BUNDLED_FONTS.find((f) => f.asset === asset)!.woff2)
}

let pdfiumPromise: Promise<EnginePdfium> | null = null
function loadNodePdfium(): Promise<EnginePdfium> {
  pdfiumPromise ??= (async () => {
    const { init } = await import('@embedpdf/pdfium')
    const raw = readFileSync(assetPath('pdfium.wasm'))
    const wasmBinary = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)
    return initPdfium(init as (o: object) => Promise<unknown>, { wasmBinary })
  })()
  return pdfiumPromise
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** Records exact rendered pixel dimensions and emits a valid minimal JPEG. */
function makeRecordingPictures(recorded: Array<{ width: number; height: number }>): PictureOps {
  const recode: ImageRecoder = async (source, target) => {
    const scale = Math.min(1, target.longSide / Math.max(source.width, source.height))
    const width = Math.max(1, Math.round(source.width * scale))
    const height = Math.max(1, Math.round(source.height * scale))
    recorded.push({ width, height })
    return { jpeg: jpeg(width, height, 64), width, height }
  }
  return {
    decodable: async () => false,
    toJpeg: async () => null,
    recode,
  }
}

type Listener = (event: { data: unknown }) => void

function clonePayload<T>(value: T): T {
  if (value instanceof Uint8Array) return new Uint8Array(value) as unknown as T
  if (Array.isArray(value)) return value.map((item) => clonePayload(item)) as unknown as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) out[k] = clonePayload(v)
    return out as T
  }
  return value
}

class FakeWorker implements WorkerLike {
  terminated = false
  private screen: Listener[] = []
  private host: Listener[] = []

  constructor(start: (scope: HostScope) => void) {
    const scope: HostScope = {
      postMessage: (message, _transfer) => {
        if (this.terminated) return
        const copy = clonePayload(message)
        setTimeout(() => {
          if (this.terminated) return
          for (const listener of this.screen) listener({ data: copy })
        })
      },
      addEventListener: (_type, listener) => void this.host.push(listener as Listener),
    }
    start(scope)
  }

  postMessage(message: ToWorker, _transfer: Transferable[]): void {
    if (this.terminated) return
    const copy = clonePayload(message)
    setTimeout(() => {
      if (this.terminated) return
      for (const listener of this.host) listener({ data: copy })
    })
  }

  addEventListener(type: string, listener: (event: never) => void): void {
    if (type === 'message') this.screen.push(listener as Listener)
  }

  terminate(): void {
    this.terminated = true
  }
}

function makeToolsEngine(recorded: Array<{ width: number; height: number }> = []) {
  const pics = makeRecordingPictures(recorded)
  return createPdfToolsEngine({
    createWorker: () =>
      new FakeWorker((scope) =>
        serveEngine(
          scope,
          (pictures) =>
            createEngineCore({
              loadPdfium: loadNodePdfium,
              loadQpdf: async () => {
                throw new Error('qpdf not used')
              },
              fieldTextFont: async () => {
                throw new Error('field font not used')
              },
              pictures,
              randomBytes: (n) => new Uint8Array(n),
            }),
          pics,
        ),
      ),
  })
}

function toolFile(name: string, bytes: Uint8Array): ToolFile {
  return {
    name,
    mime: 'application/pdf',
    readBytes: async () => bytes.slice(),
  }
}

/** Creates an image-only (scanned) PDF with the given page sizes and optional rotations. */
async function scannedPdf(
  pages: Array<{ width: number; height: number; rotate?: number }>,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (const spec of pages) {
    const page = doc.addPage([spec.width, spec.height])
    if (spec.rotate) page.setRotation(degrees(spec.rotate))
    const img = await doc.embedJpg(jpeg(100, 140))
    page.drawImage(img, { x: 0, y: 0, width: spec.width, height: spec.height })
  }
  return doc.save()
}

/** Extracts text and text-object render modes from every page via PDFium. */
async function inspectBakedPdf(
  bytes: Uint8Array,
): Promise<Array<{ text: string; renderModes: number[] }>> {
  const m = (await loadNodePdfium()) as unknown as EnginePdfium & {
    _FPDFPage_CountObjects(p: number): number
    _FPDFPage_GetObject(p: number, idx: number): number
    _FPDFPageObj_GetType(obj: number): number
    _FPDFTextObj_GetTextRenderMode(obj: number): number
  }
  const ptr = m._malloc(bytes.length)
  m.HEAPU8.set(bytes, ptr)
  const doc = m._FPDF_LoadMemDocument(ptr, bytes.length, 0)
  expect(doc).toBeGreaterThan(0)
  try {
    const count = m._FPDF_GetPageCount(doc)
    const out: Array<{ text: string; renderModes: number[] }> = []
    for (let i = 0; i < count; i++) {
      const page = m._FPDF_LoadPage(doc, i)
      const tp = m._FPDFText_LoadPage(page)
      let text = ''
      const chars = m._FPDFText_CountChars(tp)
      for (let c = 0; c < chars; c++) {
        const code = m._FPDFText_GetUnicode(tp, c)
        if (code > 0) text += String.fromCharCode(code)
      }
      m._FPDFText_ClosePage(tp)
      const renderModes: number[] = []
      const objCount = m._FPDFPage_CountObjects(page)
      for (let o = 0; o < objCount; o++) {
        const obj = m._FPDFPage_GetObject(page, o)
        if (m._FPDFPageObj_GetType(obj) === 1) {
          renderModes.push(m._FPDFTextObj_GetTextRenderMode(obj))
        }
      }
      m._FPDF_ClosePage(page)
      out.push({ text, renderModes })
    }
    return out
  } finally {
    m._FPDF_CloseDocument(doc)
    m._free(ptr)
  }
}

beforeAll(async () => {
  setEngineAssetLoader(async (asset) => new Uint8Array(readFileSync(assetPath(asset))))
  setSharedPdfEngine(createInThreadPdfEngine())
  await loadNodePdfium()
}, 60_000)

afterAll(() => {
  setSharedPdfEngine(null)
  setEngineAssetLoader(null)
})

describe('OCR render sizing', () => {
  it('computes 200 DPI dimensions capped at 2400px long side, matching PC ocr-pdf.ts', () => {
    expect(OCR_DEFAULT_DPI).toBe(200)
    expect(OCR_DEFAULT_MAX_LONG_SIDE).toBe(2400)
    // A4 (595 x 842 pt) at 200 DPI: 1653 x 2339 (under 2400)
    expect(computeOcrRenderSize(595, 842)).toEqual({ width: 1653, height: 2339 })
    // A3 (842 x 1191 pt) at 200 DPI: clamped so long side = 2400
    const a3 = computeOcrRenderSize(842, 1191)
    expect(Math.max(a3.width, a3.height)).toBe(2400)
    expect(a3).toEqual({ width: 1697, height: 2400 })
  })
})

describe('mobile Scan PDF OCR pipeline', () => {
  it('renders scanned pages at 200dpi/2400px, bakes invisible render-mode-3 text into a new PDF, and matches PC ocrPdfBytes', async () => {
    const source = await scannedPdf([
      { width: 595, height: 842 },
      { width: 842, height: 1191 },
    ])
    const sourceHash = sha256(source)
    const renderedSizes: Array<{ width: number; height: number }> = []
    const engine = makeToolsEngine(renderedSizes)
    const imported: Array<{ width: number; height: number; bytesLen: number }> = []
    const discarded: string[] = []
    const progress: Array<[number, number]> = []

    const pageLines: readonly NormalizedOcrLine[][] = [
      [
        {
          text: '안녕하세요 Hello 1',
          box: { x0: 0.1, y0: 0.7, x1: 0.6, y1: 0.78 },
          confidence: 0.95,
        },
      ],
      [
        {
          text: '두번째 쪽 Page 2',
          box: { x0: 0.12, y0: 0.6, x1: 0.55, y1: 0.66 },
          confidence: 0.92,
        },
      ],
    ]
    let callIdx = 0
    const deps: Partial<OcrToolDeps> = {
      importImage: async (payload) => {
        imported.push({
          width: payload.width,
          height: payload.height,
          bytesLen: payload.bytes.length,
        })
        return {
          sessionId: payload.sessionId ?? 'sess-1',
          page: { pageId: `page-${imported.length}.jpg` },
        }
      },
      recognizePage: async () => pageLines[callIdx++] ?? [],
      discardSession: async (sid) => {
        discarded.push(sid)
        return { ok: true }
      },
    }

    try {
      const outcome = await runOcrPdfTool(
        engine,
        toolFile('scan.pdf', source),
        { applyPages: '', reocrExisting: false },
        ['ko-KR', 'en-US'],
        deps,
        (done, total) => progress.push([done, total]),
      )

      expect(outcome.ok).toBe(true)
      if (!outcome.ok) return
      expect(outcome.files).toHaveLength(1)
      expect(outcome.files[0]!.name).toBe('scan-ocr.pdf')
      expect(outcome.files[0]!.mime).toBe('application/pdf')
      expect(outcome.ocrSummary).toEqual({ ocredPages: 2, skippedPages: 0 })
      // Original bytes untouched; result is a new PDF
      expect(sha256(source)).toBe(sourceHash)
      expect(sha256(outcome.files[0]!.bytes)).not.toBe(sourceHash)
      // Rendered at 200dpi capped at 2400px
      expect(renderedSizes).toEqual([
        { width: 1653, height: 2339 },
        { width: 1697, height: 2400 },
      ])
      expect(imported.map((i) => ({ width: i.width, height: i.height }))).toEqual(renderedSizes)
      expect(discarded).toEqual(['sess-1'])
      expect(progress).toEqual([
        [1, 2],
        [2, 2],
      ])

      const mobileInspect = await inspectBakedPdf(outcome.files[0]!.bytes)
      expect(mobileInspect).toHaveLength(2)
      expect(mobileInspect[0]!.text).toContain('안녕하세요')
      expect(mobileInspect[0]!.text).toContain('Hello')
      expect(mobileInspect[1]!.text).toContain('두번째')
      expect(mobileInspect[1]!.text).toContain('Page')
      // All baked text objects use invisible render mode 3
      expect(mobileInspect[0]!.renderModes.every((mode) => mode === 3)).toBe(true)
      expect(mobileInspect[1]!.renderModes.every((mode) => mode === 3)).toBe(true)

      // Compare baked text layer directly against PC ocr-bake + applyTextInserts on the same source
      const { applyTextInserts } = await import('../../pdf/src/main/text-edit')
      const metaDoc = await PDFDocument.load(source, { updateMetadata: false })
      const pcInserts = metaDoc.getPages().flatMap((p, idx) => {
        const crop = p.getCropBox()
        const rot = ((p.getRotation().angle % 360) + 360) % 360
        const geom = { pw: crop.width, ph: crop.height, rot, x0: crop.x, y0: crop.y }
        const words = ocrLinesToWords(pageLines[idx] ?? [], geom)
        return buildOcrBakeInserts(idx, words, geom)
      })
      const pcApplied = await applyTextInserts(source, pcInserts)
      expect(pcApplied.skipped).toEqual([])
      const pcInspect = await inspectBakedPdf(pcApplied.bytes)
      expect(mobileInspect).toEqual(pcInspect)
    } finally {
      engine.dispose()
    }
  }, 60_000)

  it('skips pages that already have visible text by default, and re-recognizes them when reocrExisting is true', async () => {
    // Page 1 has text, page 2 is blank (no text), page 3 has text
    const mixed = await textPdf(['Already searchable', '', 'Also searchable'])
    const engine = makeToolsEngine()
    const recognizedPages: number[] = []
    const makeDeps = (): Partial<OcrToolDeps> => ({
      importImage: async (payload) => ({
        sessionId: payload.sessionId ?? 'sess-skip',
        page: { pageId: `p-${recognizedPages.length + 1}.jpg` },
      }),
      recognizePage: async (_sid, pid) => {
        recognizedPages.push(Number(pid.replace(/\D/g, '')))
        return [
          { text: 'Scanned line', box: { x0: 0.1, y0: 0.7, x1: 0.5, y1: 0.76 }, confidence: 0.9 },
        ]
      },
      discardSession: async () => ({ ok: true }),
    })

    try {
      const skippedOutcome = await runOcrPdfTool(
        engine,
        toolFile('mixed.pdf', mixed),
        { applyPages: '', reocrExisting: false },
        ['en-US'],
        makeDeps(),
      )
      expect(skippedOutcome.ok).toBe(true)
      if (!skippedOutcome.ok) return
      expect(skippedOutcome.ocrSummary).toEqual({ ocredPages: 1, skippedPages: 2 })
      expect(recognizedPages).toHaveLength(1)

      recognizedPages.length = 0
      const reocrOutcome = await runOcrPdfTool(
        engine,
        toolFile('mixed.pdf', mixed),
        { applyPages: '', reocrExisting: true },
        ['en-US'],
        makeDeps(),
      )
      expect(reocrOutcome.ok).toBe(true)
      if (!reocrOutcome.ok) return
      expect(reocrOutcome.ocrSummary).toEqual({ ocredPages: 3, skippedPages: 0 })
      expect(recognizedPages).toHaveLength(3)
    } finally {
      engine.dispose()
    }
  }, 60_000)

  it('handles rotated pages and applyPages ranges', async () => {
    const rotated = await scannedPdf([
      { width: 595, height: 842 },
      { width: 595, height: 842, rotate: 90 },
    ])
    const engine = makeToolsEngine()
    const recognize = vi.fn(async (): Promise<NormalizedOcrLine[]> => [
      { text: 'Rotated text', box: { x0: 0.1, y0: 0.7, x1: 0.5, y1: 0.76 }, confidence: 0.95 },
    ])
    try {
      const outcome = await runOcrPdfTool(
        engine,
        toolFile('rot.pdf', rotated),
        { applyPages: '2', reocrExisting: false },
        ['en-US'],
        {
          importImage: async (p) => ({
            sessionId: p.sessionId ?? 'sess-rot',
            page: { pageId: 'p1.jpg' },
          }),
          recognizePage: recognize,
          discardSession: async () => ({ ok: true }),
        },
      )
      expect(outcome.ok).toBe(true)
      if (!outcome.ok) return
      expect(recognize).toHaveBeenCalledTimes(1)
      expect(outcome.ocrSummary).toEqual({ ocredPages: 1, skippedPages: 0 })
      const inspected = await inspectBakedPdf(outcome.files[0]!.bytes)
      expect(inspected[0]!.text.trim()).toBe('')
      expect(inspected[1]!.text).toContain('Rotated')
      expect(inspected[1]!.renderModes.every((mode) => mode === 3)).toBe(true)
    } finally {
      engine.dispose()
    }
  }, 60_000)

  it('returns no-ocr-changes when all pages already have text or recognizer returns no text', async () => {
    const allText = await textPdf(['Page one', 'Page two'])
    const scanOnly = await scannedPdf([{ width: 595, height: 842 }])
    const engine = makeToolsEngine()
    const recognize = vi.fn(async (): Promise<NormalizedOcrLine[]> => [])
    const discard = vi.fn(async () => ({ ok: true }))
    try {
      const r1 = await runOcrPdfTool(
        engine,
        toolFile('text.pdf', allText),
        { applyPages: '', reocrExisting: false },
        ['en-US'],
        {
          importImage: async () => ({ sessionId: 's', page: { pageId: 'p.jpg' } }),
          recognizePage: recognize,
          discardSession: discard,
        },
      )
      expect(r1).toEqual({ ok: false, reason: 'no-ocr-changes' })
      expect(recognize).not.toHaveBeenCalled()

      const r2 = await runOcrPdfTool(
        engine,
        toolFile('empty-scan.pdf', scanOnly),
        { applyPages: '', reocrExisting: false },
        ['en-US'],
        {
          importImage: async () => ({ sessionId: 's-empty', page: { pageId: 'p.jpg' } }),
          recognizePage: recognize,
          discardSession: discard,
        },
      )
      expect(r2).toEqual({ ok: false, reason: 'no-ocr-changes' })
      expect(recognize).toHaveBeenCalledTimes(1)
      expect(discard).toHaveBeenCalledWith('s-empty')
    } finally {
      engine.dispose()
    }
  }, 60_000)

  it('stops immediately on offline-ocr model error and discards the temp session', async () => {
    const source = await scannedPdf([
      { width: 595, height: 842 },
      { width: 595, height: 842 },
    ])
    const engine = makeToolsEngine()
    const offlineErr = parseMobileCommandError({
      code: 'NETWORK_ERROR',
      messageKey: 'mobile.scan.offlineModelRequired',
    })
    expect(isScanOfflineModelError(offlineErr)).toBe(true)
    const recognize = vi.fn(async () => {
      throw offlineErr
    })
    const discard = vi.fn(async () => ({ ok: true }))
    try {
      const res = await runOcrPdfTool(
        engine,
        toolFile('offline.pdf', source),
        { applyPages: '', reocrExisting: false },
        ['ko-KR'],
        {
          importImage: async () => ({ sessionId: 'sess-off', page: { pageId: 'p1.jpg' } }),
          recognizePage: recognize,
          discardSession: discard,
        },
      )
      expect(res).toEqual({ ok: false, reason: 'offline-ocr' })
      expect(recognize).toHaveBeenCalledTimes(1)
      expect(discard).toHaveBeenCalledWith('sess-off')
    } finally {
      engine.dispose()
    }
  }, 60_000)

  it('returns stopped and discards the temp session when aborted mid-run', async () => {
    const source = await scannedPdf([
      { width: 595, height: 842 },
      { width: 595, height: 842 },
    ])
    const engine = makeToolsEngine()
    const controller = new AbortController()
    const discard = vi.fn(async () => ({ ok: true }))
    try {
      const res = await runOcrPdfTool(
        engine,
        toolFile('stop.pdf', source),
        { applyPages: '', reocrExisting: false },
        ['ko-KR'],
        {
          importImage: async () => ({ sessionId: 'sess-stop', page: { pageId: 'p1.jpg' } }),
          recognizePage: async () => {
            controller.abort()
            engine.stop()
            return [{ text: 'Ignored', box: { x0: 0.1, y0: 0.7, x1: 0.4, y1: 0.76 } }]
          },
          discardSession: discard,
        },
        undefined,
        controller.signal,
      )
      expect(res).toEqual({ ok: false, reason: 'stopped' })
      expect(discard).toHaveBeenCalledWith('sess-stop')
    } finally {
      engine.dispose()
    }
  }, 60_000)
})
