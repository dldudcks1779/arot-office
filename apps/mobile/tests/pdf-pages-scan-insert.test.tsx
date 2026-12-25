/**
 * PDF editor "Scan to insert" (spec §2-3, §3, §8):
 * - Opens scan flow in ephemeral temp-draft mode (`hidden: true`) from [Organize pages]
 * - Start screen offers [Document], [Book] (only when available), [Import from photos]
 *   with no in-progress draft list
 * - Review [Insert] chains into existing ImportSheet position picker (`front` / `after` / `end`)
 * - Inserted pages take the size of the preceding page (or following page at the very front),
 *   centering each image with preserved aspect ratio and zero margin
 * - OCR follows the remembered output preference (invisible text layer when enabled)
 * - Cancelling at any step deletes the temporary draft and leaves the PDF untouched
 * - Normal scan flow behavior remains unchanged
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type {
  ScanCapability,
  ScanDraftDetail,
  ScanDraftPage,
  ScanDraftRenderedPage,
  ScanDraftSource,
  ScanOcrLine,
} from '@genoffice/mobile-bridge/scan'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import {
  emptyEditSnapshot,
  startPdfEditDocument,
  type PdfEditDocument,
} from '../src/renderer/editors/pdf/edit'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine'
import { setEngineAssetLoader, type EngineAsset } from '../src/renderer/editors/pdf/engine/assets'
import { BUNDLED_FONTS } from '../src/renderer/editors/pdf/engine/fontTable'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import {
  buildScanInsertPdf,
  computeFixedPageImagePlacement,
  scanInsertTargetSize,
} from '../src/renderer/editors/pdf/features/pages/scanInsertPdf'
import { moveOps, rotateOps } from '../src/renderer/editors/pdf/features/pages/pageOps'
import { pdfPageGeom, type PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { resetHomeRuntimeForTest, setHomeRuntime } from '../src/renderer/home/homeRuntime'
import { resetHomePrefsForTest, updateHomePrefs } from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { translateMobile, type MobileStringKey } from '../src/renderer/i18n/strings'
import { SCAN_MLKIT_NOTICE_TIP_ID, ScanEnvProvider, type ScanEnv } from '../src/renderer/tools/scan'
import ScanFlowScreen from '../src/renderer/tools/scan/ScanFlow'
import { resetOpenScanDraftRegistryForTest } from '../src/renderer/tools/scan/draftLockRegistry'
import {
  DEFAULT_SCAN_OUTPUT_PREFS,
  SCAN_OUTPUT_PREFS_KEY,
  saveScanOutputPrefs,
} from '../src/renderer/tools/scan/scanOutputPrefs'

const MOBILE_ROOT = resolve(__dirname, '..')
const FONT_DIR = resolve(MOBILE_ROOT, 'src/renderer/assets/fonts')
const mobileRequire = createRequire(join(MOBILE_ROOT, 'package.json'))
const tk = (key: MobileStringKey, params?: Record<string, string | number>) =>
  translateMobile('ko', key, params)

function assetPath(asset: EngineAsset): string {
  if (asset === 'pdfium.wasm') return mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')
  if (asset === 'hb-subset.wasm') return mobileRequire.resolve('harfbuzzjs/hb-subset.wasm')
  return join(FONT_DIR, BUNDLED_FONTS.find((f) => f.asset === asset)!.woff2)
}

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

async function multiSizePdf(
  specs: ReadonlyArray<{ readonly text: string; readonly size: [number, number] }>,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const spec of specs) {
    doc.addPage(spec.size).drawText(spec.text, { x: 40, y: 100, size: 14, font })
  }
  return doc.save({ useObjectStreams: false })
}

async function extractPdfiumPageTextAndModes(
  bytes: Uint8Array,
): Promise<Array<{ text: string; renderModes: number[] }>> {
  const { init } = await import('@embedpdf/pdfium')
  const wasmBinary = readFileSync(assetPath('pdfium.wasm'))
  const wrapped = (await init({ wasmBinary, thisProgram: 'ieum-scan-insert-test' })) as unknown as {
    pdfium?: unknown
  }
  const m = (wrapped.pdfium ?? wrapped) as unknown as {
    _PDFiumExt_Init(): void
    _malloc(size: number): number
    _free(ptr: number): void
    HEAPU8: Uint8Array
    HEAPU16: Uint16Array
    _FPDF_LoadMemDocument(ptr: number, len: number, pass: number): number
    _FPDF_CloseDocument(doc: number): void
    _FPDF_GetPageCount(doc: number): number
    _FPDF_LoadPage(doc: number, idx: number): number
    _FPDF_ClosePage(page: number): void
    _FPDFText_LoadPage(page: number): number
    _FPDFText_ClosePage(tp: number): void
    _FPDFText_CountChars(tp: number): number
    _FPDFText_GetUnicode(tp: number, idx: number): number
    _FPDFPage_CountObjects(page: number): number
    _FPDFPage_GetObject(page: number, idx: number): number
    _FPDFPageObj_GetType(obj: number): number
    _FPDFTextObj_GetTextRenderMode(obj: number): number
  }
  m._PDFiumExt_Init()
  const ptr = m._malloc(bytes.length)
  m.HEAPU8.set(bytes, ptr)
  const doc = m._FPDF_LoadMemDocument(ptr, bytes.length, 0)
  expect(doc).toBeGreaterThan(0)
  const out: Array<{ text: string; renderModes: number[] }> = []
  try {
    const count = m._FPDF_GetPageCount(doc)
    for (let i = 0; i < count; i++) {
      const page = m._FPDF_LoadPage(doc, i)
      const tp = m._FPDFText_LoadPage(page)
      const chars: string[] = []
      const nChars = m._FPDFText_CountChars(tp)
      for (let c = 0; c < nChars; c++) {
        const u = m._FPDFText_GetUnicode(tp, c)
        if (u > 0) chars.push(String.fromCharCode(u))
      }
      const renderModes: number[] = []
      const nObjs = m._FPDFPage_CountObjects(page)
      for (let o = 0; o < nObjs; o++) {
        const obj = m._FPDFPage_GetObject(page, o)
        if (m._FPDFPageObj_GetType(obj) === 1) {
          renderModes.push(m._FPDFTextObj_GetTextRenderMode(obj))
        }
      }
      m._FPDFText_ClosePage(tp)
      m._FPDF_ClosePage(page)
      out.push({ text: chars.join(''), renderModes })
    }
  } finally {
    m._FPDF_CloseDocument(doc)
    m._free(ptr)
  }
  return out
}

const ANDROID_CAP: ScanCapability = {
  platform: 'android',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: true,
  hasCamera: true,
}

const IOS_CAP: ScanCapability = {
  platform: 'ios',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: false,
  hasCamera: true,
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const fromBase64 = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'))

function makeSession(over: Partial<MobileDocSession> = {}): MobileDocSession {
  return {
    sessionId: 's1',
    docKey: 'k1',
    name: 'sample.pdf',
    ext: 'pdf',
    format: 'pdf',
    writable: true,
    ephemeral: false,
    ...over,
  }
}

interface FakeTempDraftTracker {
  readonly drafts: Map<string, ScanDraftDetail>
  readonly createdTempIds: string[]
  readonly closedIds: string[]
  readonly listCalls: number[]
  readonly addHiddenFlags: Array<boolean | undefined>
  readonly recognizeCalls: string[]
  readonly renderCalls: string[]
  makeEnv(opts?: {
    readonly capability?: ScanCapability
    readonly ocrLines?: readonly ScanOcrLine[]
    readonly scannedImages?: readonly { width: number; height: number }[]
    readonly onScanBook?: ScanEnv['onScanBook']
    readonly bookCameraReady?: boolean
  }): ScanEnv
  makeTransportInvoke(): (cmd: string, args?: Record<string, unknown>) => Promise<unknown>
}

function createFakeDraftTracker(): FakeTempDraftTracker {
  const drafts = new Map<string, ScanDraftDetail>()
  const pageBytes = new Map<string, Uint8Array>()
  const createdTempIds: string[] = []
  const closedIds: string[] = []
  const listCalls: number[] = []
  const addHiddenFlags: Array<boolean | undefined> = []
  const recognizeCalls: string[] = []
  const renderCalls: string[] = []
  let seq = 1

  const ensureDraft = (draftId: string | undefined, hidden: boolean, name?: string) => {
    if (draftId && drafts.has(draftId)) return drafts.get(draftId)!
    const id = draftId ?? `draft-${seq++}`
    const created: ScanDraftDetail = {
      id,
      formatVersion: 1,
      name: name ?? 'Scan',
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
      hidden,
      sources: [],
      pages: [],
      hasDamagedPages: false,
      damagedPageIds: [],
    }
    drafts.set(id, created)
    return created
  }

  const appendPages = (
    draftId: string | undefined,
    hidden: boolean,
    images: ReadonlyArray<{ bytes: Uint8Array; width: number; height: number }>,
    origin: 'document-scanner' | 'photo',
    defaultName?: string,
  ) => {
    const cur = ensureDraft(draftId, hidden, defaultName)
    const nextSources = [...cur.sources]
    const nextPages = [...cur.pages]
    const addedSourceIds: string[] = []
    const addedPageIds: string[] = []

    for (const img of images) {
      const n = seq++
      const sid = `src-${n}`
      const pid = `page-${n}`
      const src: ScanDraftSource = {
        id: sid,
        file: `${sid}.jpg`,
        sha256: `sha-${sid}`,
        origin,
        settings: {
          formatVersion: 1,
          kind: 'document',
          layout: 'single',
          split: null,
          finger: false,
          order: 'left-first',
        },
        diagnostics: {
          dewarpFailed: false,
          splitFailed: false,
          fingerOverText: false,
          possibleDuplicate: false,
          width: img.width,
          height: img.height,
        },
      }
      const page: ScanDraftPage = {
        id: pid,
        sourceId: sid,
        part: 'whole',
        settings: {
          formatVersion: 1,
          part: 'whole',
          quad: null,
          fineRotation: 0,
          rotation90: 0,
          look: 'original',
        },
        flags: [],
        damaged: false,
        width: img.width,
        height: img.height,
      }
      nextSources.push(src)
      nextPages.push(page)
      addedSourceIds.push(sid)
      addedPageIds.push(pid)
      pageBytes.set(pid, img.bytes)
    }

    const updated: ScanDraftDetail = {
      ...cur,
      updatedAt: cur.updatedAt + 1000,
      sources: nextSources,
      pages: nextPages,
    }
    drafts.set(updated.id, updated)
    return { draft: updated, addedSourceIds, addedPageIds }
  }

  const closeById = (draftId: string) => {
    closedIds.push(draftId)
    const existing = drafts.get(draftId)
    if (existing?.hidden) {
      drafts.delete(draftId)
    }
    return { ok: true }
  }

  const makeTransportInvoke = () => {
    return async (cmd: string, args: Record<string, unknown> = {}): Promise<unknown> => {
      if (cmd === 'mobile_scan_draft_create_temp') {
        const id = `temp-draft-${seq++}`
        const detail = ensureDraft(id, true, (args.defaultName as string | undefined) ?? 'Scan')
        createdTempIds.push(id)
        return { lockToken: `lock-${id}`, draft: detail, ingestedFromIncoming: 0 }
      }
      if (cmd === 'mobile_scan_draft_close') {
        return closeById(String(args.draftId))
      }
      if (cmd === 'mobile_scan_draft_list') {
        listCalls.push(Date.now())
        return [...drafts.values()].filter((d) => !d.hidden)
      }
      return { ok: true }
    }
  }

  const makeEnv = (opts?: {
    readonly capability?: ScanCapability
    readonly ocrLines?: readonly ScanOcrLine[]
    readonly scannedImages?: readonly { width: number; height: number }[]
    readonly onScanBook?: ScanEnv['onScanBook']
    readonly bookCameraReady?: boolean
  }): ScanEnv => {
    const cap = opts?.capability ?? ANDROID_CAP
    const scannedImages = opts?.scannedImages ?? [{ width: 800, height: 1200 }]
    const ocrLines = opts?.ocrLines ?? [
      { text: 'Scanned Insert Line', box: { x0: 0.1, y0: 0.4, x1: 0.9, y1: 0.55 } },
    ]
    return {
      checkCapability: vi.fn(async () => cap),
      listDrafts: vi.fn(async () => {
        listCalls.push(Date.now())
        return []
      }),
      launchScanner: vi.fn(async () => ({
        sessionId: `sess-${seq++}`,
        pages: scannedImages.map((img, i) => ({
          pageId: `os-p-${i + 1}`,
          width: img.width,
          height: img.height,
          thumbBase64: toBase64(makeMinimalJpeg(img.width, img.height)),
        })),
      })),
      discardSession: vi.fn(async () => ({ ok: true })),
      addSessionPagesToDraft: vi.fn(async (_h, payload) => {
        addHiddenFlags.push(payload.hidden)
        const imgs = payload.pageIds.map((_: string, idx: number) => {
          const spec = scannedImages[idx] ?? { width: 800, height: 1200 }
          return {
            bytes: makeMinimalJpeg(spec.width, spec.height),
            width: spec.width,
            height: spec.height,
          }
        })
        return appendPages(
          payload.draftId,
          Boolean(payload.hidden),
          imgs,
          'document-scanner',
          payload.defaultName,
        )
      }),
      addPhotoToDraft: vi.fn(async (_h, payload) => {
        addHiddenFlags.push(payload.hidden)
        return appendPages(
          payload.draftId,
          Boolean(payload.hidden),
          [{ bytes: payload.bytes, width: 600, height: 900 }],
          'photo',
          payload.defaultName,
        )
      }),
      closeDraft: vi.fn(async (_h, draftId) => closeById(draftId)),
      thumbnailDraftPage: vi.fn(async (_h, _draftId, pageId) => ({
        bytesBase64: toBase64(pageBytes.get(pageId) ?? makeMinimalJpeg(100, 140)),
        width: 100,
        height: 140,
      })),
      renderDraftPage: vi.fn(async (_h, _draftId, pageId) => {
        renderCalls.push(pageId)
        const bytes = pageBytes.get(pageId) ?? makeMinimalJpeg(800, 1200)
        return {
          bytes,
          cacheKey: `ck-${pageId}`,
          diagnostics: {
            dewarpFailed: false,
            splitFailed: false,
            fingerOverText: false,
            possibleDuplicate: false,
            width: 800,
            height: 1200,
            passthrough: true,
          },
        }
      }),
      recognizeDraftPage: vi.fn(async (_h, _draftId, pageId) => {
        recognizeCalls.push(pageId)
        return { cacheKey: `ocr-${pageId}`, cached: false, lines: ocrLines }
      }),
      onScanBook: opts?.onScanBook,
      bookCameraReady: opts?.bookCameraReady,
    }
  }

  return {
    drafts,
    createdTempIds,
    closedIds,
    listCalls,
    addHiddenFlags,
    recognizeCalls,
    renderCalls,
    makeEnv,
    makeTransportInvoke,
  }
}

const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []
const roots: { root: Root; host: HTMLElement }[] = []

function makeFakeClients(
  fileBytes: Uint8Array,
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>,
) {
  const saved: { sessionId: string; bytes: Uint8Array }[] = []
  const toasts: string[] = []
  const client = {
    transport: { invoke: vi.fn(invoke), listen: async () => () => {} },
    readFileBytes: async () => ({ bytesBase64: toBase64(fileBytes) }),
    saveFileBytes: async (sessionId: string, bytesBase64: string) => {
      saved.push({ sessionId, bytes: fromBase64(bytesBase64) })
      return {}
    },
    saveAsFileBytes: async () => makeSession({ sessionId: 's2', docKey: 'k2' }),
    recoveryWrite: async () => ({ ok: true }),
    recoveryDiscard: async () => ({ ok: true }),
    shareFile: async () => ({ ok: true }),
    setAppPrefs: async () => ({}),
    getAppPrefs: async () => ({}),
  } as unknown as MobileClient

  const editorHost: EditorHost = {
    client,
    markDirty: () => {},
    updateSession: () => {},
    setNotice: () => {},
    showToast: (input) => toasts.push(typeof input === 'string' ? input : input.message),
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }

  const homeHost: HomeHost = {
    client,
    openSession: vi.fn(async () => {}),
    createNew: vi.fn(async () => {}),
    showToast: (input) => toasts.push(typeof input === 'string' ? input : input.message),
    refreshHome: vi.fn(async () => {}),
    openSettings: vi.fn(),
  }

  return { client, editorHost, homeHost, saved, toasts }
}

async function startPdfDoc(
  bytes: Uint8Array,
  tracker: FakeTempDraftTracker,
  options: {
    readonly sessionOver?: Partial<MobileDocSession>
    readonly modelOver?: Partial<Parameters<typeof openPdfModel>[0]>
    readonly setRuntime?: boolean
  } = {},
) {
  const { client, editorHost, homeHost, saved, toasts } = makeFakeClients(
    bytes,
    tracker.makeTransportInvoke(),
  )
  if (options.setRuntime !== false) {
    setHomeRuntime(homeHost)
  }
  const s = makeSession(options.sessionOver)
  const model = await openPdfModel({
    bytes,
    fileName: 'sample.pdf',
    writable: s.writable,
    isUntitled: false,
    fromRecovery: false,
    askPassword: async () => null,
    unlockProbe: pcUnlockProbe,
    ...options.modelOver,
  })
  opened.push(model)
  const doc = startPdfEditDocument(editorHost, model, {
    session: s,
    unlockProbe: pcUnlockProbe,
  })
  docs.push(doc)
  const writes: Uint8Array[] = []
  Object.assign(doc.editSession.services, {
    async writeFileBytes(next: Uint8Array) {
      writes.push(next)
      await client.saveFileBytes(doc.editSession.getSession().sessionId, toBase64(next))
      return true
    },
  })
  return { doc, edit: doc.editSession, homeHost, saved, writes, toasts }
}

function mountWorkspace(doc: PdfEditDocument, env: ScanEnv): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  const Workspace = doc.Workspace
  function Harness() {
    const [mode, setMode] = useState<'view' | 'edit'>('edit')
    return (
      <MobileLocaleProvider lang="ko">
        <ScanEnvProvider value={env}>
          <Workspace
            frame={{
              docTitle: 'sample.pdf',
              docFormat: 'pdf',
              saveState: 'saved',
              mode,
              canEdit: true,
              aiEnabled: false,
              noticeBanner: null,
              onBack: () => {},
              onEnterEdit: () => setMode('edit'),
              onDone: () => {},
              onExitEdit: () => {},
              onSave: () => {},
              onSaveAs: () => {},
              onShare: () => {},
              onOpenBackups: () => {},
              aiPanelContent: null,
            }}
            mode={mode}
            canEdit={true}
            lang="ko"
            theme="light"
          />
        </ScanEnvProvider>
      </MobileLocaleProvider>
    )
  }
  act(() => root.render(<Harness />))
  return host
}

const q = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const click = (testId: string) => act(() => q(testId)!.click())

function openOrganizer() {
  click('editor-more-btn')
  click('editor-more-pdfEdit-pages')
}

async function settle(until: () => boolean, rounds = 250) {
  for (let i = 0; i < rounds && !until(); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10))
    })
  }
  expect(until()).toBe(true)
}

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setEngineAssetLoader(async (asset) => new Uint8Array(readFileSync(assetPath(asset))))
})

afterAll(() => {
  setEngineAssetLoader(null)
  setSharedPdfEngine(null)
})

beforeEach(async () => {
  setSharedPdfEngine(createInThreadPdfEngine())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
  window.localStorage.removeItem(SCAN_OUTPUT_PREFS_KEY)
  resetHomeRuntimeForTest()
  resetHomePrefsForTest()
  resetOpenScanDraftRegistryForTest()
  await updateHomePrefs({ tipsSeen: [SCAN_MLKIT_NOTICE_TIP_ID] })
})

afterEach(async () => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  for (const doc of docs.splice(0)) opened.push(doc.editSession.getModel())
  for (const model of opened.splice(0)) await model.destroy().catch(() => {})
  resetHomeRuntimeForTest()
  resetOpenScanDraftRegistryForTest()
  vi.restoreAllMocks()
})

// ── Pure page-size & placement rules ────────────────────────────────────────

describe('scan-to-insert page size and image placement rules', () => {
  it('picks preceding page size for middle/end and following page size for front, respecting rotation and order', async () => {
    const bytes = await multiSizePdf([
      { text: 'P1', size: [300, 600] },
      { text: 'P2', size: [700, 400] },
      { text: 'P3', size: [500, 500] },
    ])
    const model = await openPdfModel({
      bytes,
      fileName: 'sizes.pdf',
      writable: true,
      isUntitled: false,
      fromRecovery: false,
      askPassword: async () => null,
      unlockProbe: pcUnlockProbe,
    })
    opened.push(model)

    const edits = {
      ...emptyEditSnapshot(),
      rotations: new Map([[0, 90]]),
    }
    const geom = (i: number) => pdfPageGeom(model, i, edits.rotations.get(i) ?? 0)

    // Front uses first visible page (page 0 rotated 90 -> 600x300)
    expect(scanInsertTargetSize(edits, 3, geom, [0, 1, 2], { kind: 'front' })).toEqual({
      width: 600,
      height: 300,
    })
    // Middle after page 1 uses page 1 (700x400)
    expect(scanInsertTargetSize(edits, 3, geom, [0, 1, 2], { kind: 'after', page: 1 })).toEqual({
      width: 700,
      height: 400,
    })
    // End uses last visible page (page 2 -> 500x500)
    expect(scanInsertTargetSize(edits, 3, geom, [0, 1, 2], { kind: 'end' })).toEqual({
      width: 500,
      height: 500,
    })
    // Reordered visible list [2, 0, 1]: front takes visible[0] = page 2 (500x500), end takes page 1 (700x400)
    expect(scanInsertTargetSize(edits, 3, geom, [2, 0, 1], { kind: 'front' })).toEqual({
      width: 500,
      height: 500,
    })
    expect(scanInsertTargetSize(edits, 3, geom, [2, 0, 1], { kind: 'end' })).toEqual({
      width: 700,
      height: 400,
    })
  })

  it('centers the image inside fixed target dimensions with preserved aspect ratio and zero margin', () => {
    // Portrait photo (500x1000) placed inside landscape target page (700x400)
    const landscapeBox = computeFixedPageImagePlacement(
      { kind: 'jpg', width: 500, height: 1000, orientation: 1 },
      { width: 700, height: 400 },
    )
    expect(landscapeBox).toEqual({
      pageW: 700,
      pageH: 400,
      boxW: 200,
      boxH: 400,
      boxX: 250,
      boxY: 0,
    })

    // Landscape photo (1000x500) placed inside portrait target page (300x600)
    const portraitBox = computeFixedPageImagePlacement(
      { kind: 'jpg', width: 1000, height: 500, orientation: 1 },
      { width: 300, height: 600 },
    )
    expect(portraitBox).toEqual({
      pageW: 300,
      pageH: 600,
      boxW: 300,
      boxH: 150,
      boxX: 0,
      boxY: 225,
    })
  })

  it('builds a fixed-size PDF without OCR when ocrEnabled=false and bakes invisible text when ocrEnabled=true', async () => {
    const page: ScanDraftPage = {
      id: 'p1',
      sourceId: 's1',
      part: 'whole',
      settings: {
        formatVersion: 1,
        part: 'whole',
        quad: null,
        fineRotation: 0,
        rotation90: 0,
        look: 'original',
      },
      flags: [],
      damaged: false,
      width: 500,
      height: 1000,
    }
    const imgBytes = makeMinimalJpeg(500, 1000)
    const engine = createInThreadPdfEngine()

    const recognizeOff = vi.fn(async () => [])
    const offRes = await buildScanInsertPdf({
      pages: [page],
      targetSize: { width: 700, height: 400 },
      ocrEnabled: false,
      readPageBytes: async () => imgBytes,
      recognizePage: recognizeOff,
      bakePdfText: (pdf, inserts) =>
        engine.applyEdits(pdf, {
          path: '',
          markups: [],
          drawings: [],
          formValues: [],
          stamps: [],
          textInserts: inserts,
        }),
    })
    expect(offRes.ok).toBe(true)
    if (!offRes.ok) throw new Error('expected ok')
    expect(recognizeOff).not.toHaveBeenCalled()
    const offDoc = await PDFDocument.load(offRes.bytes)
    expect(Math.round(offDoc.getPage(0).getWidth())).toBe(700)
    expect(Math.round(offDoc.getPage(0).getHeight())).toBe(400)
    const offInspect = await extractPdfiumPageTextAndModes(offRes.bytes)
    expect(offInspect[0]!.text.trim()).toBe('')

    const recognizeOn = vi.fn(async () => [
      { text: 'Hello Scan', box: { x0: 0.1, y0: 0.4, x1: 0.9, y1: 0.6 } },
    ])
    const onRes = await buildScanInsertPdf({
      pages: [page],
      targetSize: { width: 700, height: 400 },
      ocrEnabled: true,
      readPageBytes: async () => imgBytes,
      recognizePage: recognizeOn,
      bakePdfText: (pdf, inserts) =>
        engine.applyEdits(pdf, {
          path: '',
          markups: [],
          drawings: [],
          formValues: [],
          stamps: [],
          textInserts: inserts,
        }),
    })
    expect(onRes.ok).toBe(true)
    if (!onRes.ok) throw new Error('expected ok')
    expect(recognizeOn).toHaveBeenCalledTimes(1)
    const onDoc = await PDFDocument.load(onRes.bytes)
    expect(Math.round(onDoc.getPage(0).getWidth())).toBe(700)
    expect(Math.round(onDoc.getPage(0).getHeight())).toBe(400)
    const onInspect = await extractPdfiumPageTextAndModes(onRes.bytes)
    expect(onInspect[0]!.text).toContain('Hello')
    expect(onInspect[0]!.text).toContain('Scan')
    expect(onInspect[0]!.renderModes.length).toBeGreaterThan(0)
    expect(onInspect[0]!.renderModes.every((mode) => mode === 3)).toBe(true)
  }, 60_000)
})

// ── End-to-end UI flow inside PDF editor [Organize pages] ───────────────────

describe('PDF editor Organize pages: Scan to insert flow', () => {
  it('opens temp-draft insert start screen without draft list and gates [Book] by availability', async () => {
    const tracker = createFakeDraftTracker()
    const bytes = await multiSizePdf([{ text: 'P1', size: [400, 600] }])
    const { doc } = await startPdfDoc(bytes, tracker)
    const onScanBook = vi.fn()
    mountWorkspace(
      doc,
      tracker.makeEnv({ capability: ANDROID_CAP, onScanBook, bookCameraReady: true }),
    )

    openOrganizer()
    expect(q('pdf-pages-scan-insert')).not.toBeNull()
    click('pdf-pages-scan-insert')

    await settle(() => q('scan-insert-start-step') !== null)
    // Start actions: Document, Book (Android + camera + ready), Photos
    expect(q('scan-home-doc')).not.toBeNull()
    expect(q('scan-home-book')).not.toBeNull()
    expect(q('scan-home-photos')).not.toBeNull()
    // No in-progress draft list is rendered or fetched in insert mode
    expect(q('scan-home-drafts-group')).toBeNull()
    expect(q('scan-home-draft-list')).toBeNull()
    expect(tracker.listCalls).toHaveLength(0)
    expect(tracker.createdTempIds).toHaveLength(1)

    // Closing from start screen deletes the temporary draft and leaves nothing in draft store
    click('scan-back-btn')
    await settle(() => q('scan-flow') === null)
    expect(tracker.closedIds).toContain(tracker.createdTempIds[0])
    expect(tracker.drafts.size).toBe(0)
  })

  it('hides [Book] on iOS when bookScanIos is disabled', async () => {
    const tracker = createFakeDraftTracker()
    const bytes = await multiSizePdf([{ text: 'P1', size: [400, 600] }])
    const { doc } = await startPdfDoc(bytes, tracker)
    mountWorkspace(
      doc,
      tracker.makeEnv({ capability: IOS_CAP, onScanBook: vi.fn(), bookCameraReady: true }),
    )

    openOrganizer()
    click('pdf-pages-scan-insert')
    await settle(() => q('scan-insert-start-step') !== null)
    expect(q('scan-home-doc')).not.toBeNull()
    expect(q('scan-home-photos')).not.toBeNull()
    expect(q('scan-home-book')).toBeNull()
  })

  it('inserts at the very front matching the following page size with OCR off when remembered off', async () => {
    saveScanOutputPrefs({ ...DEFAULT_SCAN_OUTPUT_PREFS, ocrEnabled: false })
    const tracker = createFakeDraftTracker()
    const bytes = await multiSizePdf([
      { text: 'First', size: [300, 600] },
      { text: 'Second', size: [700, 400] },
    ])
    const { doc, fake, writes, toasts } = await startPdfDoc(bytes, tracker).then((r) => ({
      ...r,
      fake: r.saved,
    }))
    mountWorkspace(doc, tracker.makeEnv({ scannedImages: [{ width: 1000, height: 500 }] }))

    openOrganizer()
    click('pdf-pages-scan-insert')
    await settle(() => q('scan-insert-start-step') !== null)
    click('scan-home-doc')
    await settle(() => q('scan-insert-review-step') !== null)

    // Temp draft was used with hidden: true; no normal file-name / discard controls shown
    expect(tracker.addHiddenFlags.every((flag) => flag === true)).toBe(true)
    expect(q('scan-filename-input')).toBeNull()
    expect(q('scan-discard-draft')).toBeNull()

    click('scan-insert-confirm')
    await settle(() => q('pdf-pages-import-sheet') !== null)
    click('pdf-pages-import-front')
    click('pdf-pages-import-confirm')

    await settle(() => toasts.includes(tk('pdfPagesImportDone', { n: 1 })))

    expect(writes).toHaveLength(1)
    expect(fake.length).toBeGreaterThanOrEqual(1)
    expect(tracker.recognizeCalls).toHaveLength(0)

    const merged = await PDFDocument.load(writes[0]!)
    expect(merged.getPageCount()).toBe(3)
    // Inserted page 0 matches following page (First: 300x600)
    expect(Math.round(merged.getPage(0).getWidth())).toBe(300)
    expect(Math.round(merged.getPage(0).getHeight())).toBe(600)
    expect(Math.round(merged.getPage(1).getWidth())).toBe(300)
    expect(Math.round(merged.getPage(2).getWidth())).toBe(700)

    // Temp draft cleaned up and nothing remains in draft list
    expect(tracker.closedIds).toContain(tracker.createdTempIds[0])
    expect(tracker.drafts.size).toBe(0)
  }, 60_000)

  it('inserts in the middle (after page 2) matching preceding page size with invisible OCR layer when remembered on', async () => {
    saveScanOutputPrefs({ ...DEFAULT_SCAN_OUTPUT_PREFS, ocrEnabled: true })
    const tracker = createFakeDraftTracker()
    const bytes = await multiSizePdf([
      { text: 'P1', size: [300, 600] },
      { text: 'P2', size: [700, 400] },
      { text: 'P3', size: [500, 500] },
    ])
    const { doc, writes, toasts } = await startPdfDoc(bytes, tracker)
    mountWorkspace(
      doc,
      tracker.makeEnv({
        scannedImages: [
          { width: 600, height: 900 },
          { width: 600, height: 900 },
        ],
        ocrLines: [{ text: 'Inserted OCR Text', box: { x0: 0.1, y0: 0.4, x1: 0.9, y1: 0.6 } }],
      }),
    )

    openOrganizer()
    click('pdf-pages-pick-1') // Page 2 (700x400)
    click('pdf-pages-scan-insert')
    await settle(() => q('scan-insert-start-step') !== null)
    click('scan-home-doc')
    await settle(() => q('scan-insert-review-step') !== null)
    click('scan-insert-confirm')
    await settle(() => q('pdf-pages-import-sheet') !== null)
    // Anchor defaults to "after page 2"
    expect(q('pdf-pages-import-after')?.getAttribute('aria-checked')).toBe('true')
    click('pdf-pages-import-confirm')

    await settle(() => toasts.includes(tk('pdfPagesImportDone', { n: 2 })))

    expect(writes).toHaveLength(1)
    expect(tracker.recognizeCalls).toHaveLength(2)

    const merged = await PDFDocument.load(writes[0]!)
    expect(merged.getPageCount()).toBe(5)
    // Pages at indices 2 and 3 (after page 2) match preceding page 2 (700x400)
    expect(
      merged.getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]),
    ).toEqual([
      [300, 600],
      [700, 400],
      [700, 400],
      [700, 400],
      [500, 500],
    ])

    const inspected = await extractPdfiumPageTextAndModes(writes[0]!)
    expect(inspected[2]!.text).toContain('Inserted')
    expect(inspected[2]!.renderModes.every((m) => m === 3)).toBe(true)
    expect(inspected[3]!.text).toContain('Inserted')
    expect(inspected[3]!.renderModes.every((m) => m === 3)).toBe(true)

    expect(tracker.drafts.size).toBe(0)
  }, 60_000)

  it('inserts at the end matching the last page size even after pending reorder/rotation', async () => {
    saveScanOutputPrefs({ ...DEFAULT_SCAN_OUTPUT_PREFS, ocrEnabled: false })
    const tracker = createFakeDraftTracker()
    const bytes = await multiSizePdf([
      { text: 'P1', size: [300, 600] },
      { text: 'P2', size: [500, 400] },
    ])
    const { doc, edit, writes, toasts } = await startPdfDoc(bytes, tracker)
    // Rotate page 0 (becomes 600x300) and move it to the end -> visible order [1, 0]
    edit.services.dispatch(rotateOps([0]))
    edit.services.dispatch(moveOps([0, 1], new Set([0]), 2, 2)!)
    mountWorkspace(doc, tracker.makeEnv())

    openOrganizer()
    click('pdf-pages-scan-insert')
    await settle(() => q('scan-insert-start-step') !== null)
    click('scan-home-doc')
    await settle(() => q('scan-insert-review-step') !== null)
    click('scan-insert-confirm')
    await settle(() => q('pdf-pages-import-sheet') !== null)
    click('pdf-pages-import-end')
    click('pdf-pages-import-confirm')

    await settle(() => toasts.includes(tk('pdfPagesImportDone', { n: 1 })))

    const merged = await PDFDocument.load(writes[0]!)
    expect(merged.getPageCount()).toBe(3)
    // Page 2 (inserted at end) matches the rotated last page (600x300)
    expect(Math.round(merged.getPage(2).getWidth())).toBe(600)
    expect(Math.round(merged.getPage(2).getHeight())).toBe(300)
    expect(tracker.drafts.size).toBe(0)
  }, 60_000)

  it('cancelling on review or on ImportSheet cleans up the temporary draft and changes nothing in the PDF', async () => {
    const tracker = createFakeDraftTracker()
    const bytes = await multiSizePdf([
      { text: 'P1', size: [400, 500] },
      { text: 'P2', size: [400, 500] },
    ])
    const { doc, edit, saved, writes } = await startPdfDoc(bytes, tracker)
    edit.services.dispatch(rotateOps([0]))
    const saveSpy = vi.spyOn(edit.services, 'saveNow')
    mountWorkspace(doc, tracker.makeEnv())

    // Cancel from review screen
    openOrganizer()
    click('pdf-pages-scan-insert')
    await settle(() => q('scan-insert-start-step') !== null)
    click('scan-home-doc')
    await settle(() => q('scan-insert-review-step') !== null)
    click('scan-insert-cancel')
    await settle(() => q('scan-flow') === null)

    expect(tracker.drafts.size).toBe(0)
    expect(tracker.closedIds).toHaveLength(1)
    expect(saveSpy).not.toHaveBeenCalled()
    expect(writes).toHaveLength(0)
    expect(saved).toHaveLength(0)

    // Cancel from ImportSheet after clicking [Insert]
    openOrganizer()
    click('pdf-pages-scan-insert')
    await settle(() => q('scan-insert-start-step') !== null)
    click('scan-home-doc')
    await settle(() => q('scan-insert-review-step') !== null)
    click('scan-insert-confirm')
    await settle(() => q('pdf-pages-import-sheet') !== null)
    click('pdf-pages-import-cancel')
    await settle(() => q('pdf-pages-import-sheet') === null)

    expect(tracker.drafts.size).toBe(0)
    expect(tracker.closedIds).toHaveLength(2)
    expect(saveSpy).not.toHaveBeenCalled()
    expect(writes).toHaveLength(0)
    expect(saved).toHaveLength(0)
    expect([...edit.store.getSnapshot().rotations]).toEqual([[0, 90]])
  })

  it('keeps normal ScanFlow behavior untouched (shows draft list and creates visible drafts)', async () => {
    const tracker = createFakeDraftTracker()
    const { homeHost } = makeFakeClients(new Uint8Array(0), tracker.makeTransportInvoke())
    const hostEl = document.createElement('div')
    document.body.appendChild(hostEl)
    const root = createRoot(hostEl)
    roots.push({ root, host: hostEl })

    act(() => {
      root.render(
        <MobileLocaleProvider lang="ko">
          <ScanEnvProvider value={tracker.makeEnv()}>
            <ScanFlowScreen host={homeHost} onClose={() => {}} />
          </ScanEnvProvider>
        </MobileLocaleProvider>,
      )
    })

    await settle(() => q('scan-home-step') !== null)
    expect(q('scan-home-drafts-group')).not.toBeNull()
    expect(tracker.listCalls.length).toBeGreaterThanOrEqual(1)
    expect(tracker.createdTempIds).toHaveLength(0)

    click('scan-home-doc')
    await settle(() => q('scan-review-step') !== null)
    expect(q('scan-review-create')).not.toBeNull()
    expect(tracker.addHiddenFlags[0]).toBeFalsy()
  })

  it('reuses ScanReviewStep in insert mode so book camera and book source controls work inside temp drafts', async () => {
    const tracker = createFakeDraftTracker()
    const bytes = await multiSizePdf([{ text: 'P1', size: [400, 600] }])
    const { doc } = await startPdfDoc(bytes, tracker)
    const ingestHiddenFlags: Array<boolean | undefined> = []
    const bookLaunchDraftIds: Array<string | undefined> = []

    const env: ScanEnv = {
      ...tracker.makeEnv({ capability: ANDROID_CAP }),
      launchBookCamera: vi.fn(async (_h, opts) => {
        bookLaunchDraftIds.push(opts?.draftId)
        return {
          draftId: opts?.draftId ?? 'fallback-book-draft',
          capturedCount: 1,
          cancelled: false,
        }
      }),
      ingestDraftIncoming: vi.fn(async (_h, draftId, opts) => {
        ingestHiddenFlags.push(opts?.hidden)
        const existing = tracker.drafts.get(draftId)
        const bookSource: ScanDraftSource = {
          id: 'src-book-1',
          file: 'src-book-1.jpg',
          sha256: 'sha-book-1',
          origin: 'book-camera',
          settings: {
            formatVersion: 1,
            kind: 'book',
            layout: 'single',
            split: null,
            finger: true,
            order: 'left-first',
          },
          diagnostics: {
            dewarpFailed: false,
            splitFailed: false,
            fingerOverText: false,
            possibleDuplicate: false,
            width: 800,
            height: 1200,
          },
        }
        const bookPage: ScanDraftPage = {
          id: 'p-book-1',
          sourceId: bookSource.id,
          part: 'whole',
          settings: {
            formatVersion: 1,
            part: 'whole',
            quad: null,
            fineRotation: 0,
            rotation90: 0,
            look: 'clear',
          },
          flags: [],
          damaged: false,
          width: 800,
          height: 1200,
        }
        const updated: ScanDraftDetail = {
          id: draftId,
          formatVersion: 1,
          name: existing?.name ?? 'Scan',
          createdAt: existing?.createdAt ?? 1_700_000_000_000,
          updatedAt: 1_700_000_001_000,
          hidden: Boolean(opts?.hidden ?? existing?.hidden),
          sources: [...(existing?.sources ?? []), bookSource],
          pages: [...(existing?.pages ?? []), bookPage],
          hasDamagedPages: false,
          damagedPageIds: [],
        }
        tracker.drafts.set(draftId, updated)
        return {
          draft: updated,
          ingestedSources: 1,
          discardedIncomplete: 0,
          addedPageIds: [bookPage.id],
        }
      }),
    }

    mountWorkspace(doc, env)

    openOrganizer()
    click('pdf-pages-scan-insert')
    await settle(() => q('scan-insert-start-step') !== null)
    click('scan-home-book')
    await settle(() => q('scan-insert-review-step') !== null)

    // Book capture targeted the hidden temp draft with hidden: true
    expect(bookLaunchDraftIds[0]).toBe(tracker.createdTempIds[0])
    expect(ingestHiddenFlags).toEqual([true])
    // Shared ScanReviewStep renders [Scan more - Book] and insert controls without normal output fields
    expect(q('scan-add-book')).not.toBeNull()
    expect(q('scan-insert-confirm')).not.toBeNull()
    expect(q('scan-filename-input')).toBeNull()
    expect(q('scan-discard-draft')).toBeNull()

    // Tapping the page opens ScanPageEditor with the Book source settings tab
    click('scan-thumb-0')
    await settle(() => q('scan-editor-tab-book') !== null)
    click('scan-editor-tab-book')
    expect(q('scan-editor-tab-book')?.getAttribute('aria-selected')).toBe('true')
  })

  it('shows preparing progress screen while OCR runs after confirming scan insert, and hides it when done', async () => {
    saveScanOutputPrefs({ ...DEFAULT_SCAN_OUTPUT_PREFS, ocrEnabled: true })
    const tracker = createFakeDraftTracker()
    const bytes = await multiSizePdf([{ text: 'P1', size: [400, 600] }])
    const { doc, toasts } = await startPdfDoc(bytes, tracker)
    let resolveOcr!: (res: { cacheKey: string; cached: boolean; lines: ScanOcrLine[] }) => void
    const baseEnv = tracker.makeEnv()
    mountWorkspace(doc, {
      ...baseEnv,
      recognizeDraftPage: vi.fn(
        () =>
          new Promise<{ cacheKey: string; cached: boolean; lines: ScanOcrLine[] }>((resolve) => {
            resolveOcr = resolve
          }),
      ),
    })

    openOrganizer()
    click('pdf-pages-scan-insert')
    await settle(() => q('scan-insert-start-step') !== null)
    click('scan-home-doc')
    await settle(() => q('scan-insert-review-step') !== null)
    click('scan-insert-confirm')
    await settle(() => q('pdf-pages-import-sheet') !== null)
    click('pdf-pages-import-confirm')

    // ImportSheet closes and preparing screen appears with scanInsertPreparing text while OCR runs
    await settle(() => q('pdf-pages-scan-preparing') !== null)
    expect(q('pdf-pages-import-sheet')).toBeNull()
    expect(q('pdf-pages-scan-preparing')?.textContent).toContain(tk('scanInsertPreparing'))

    act(() => {
      resolveOcr({
        cacheKey: 'ocr-prep',
        cached: false,
        lines: [{ text: 'OCR Ready', box: { x0: 0.1, y0: 0.4, x1: 0.9, y1: 0.55 } }],
      })
    })
    await settle(() => toasts.includes(tk('pdfPagesImportDone', { n: 1 })))
    expect(q('pdf-pages-scan-preparing')).toBeNull()
  }, 60_000)

  it('shows preparing progress screen while building scan insert even when OCR is disabled', async () => {
    saveScanOutputPrefs({ ...DEFAULT_SCAN_OUTPUT_PREFS, ocrEnabled: false })
    const tracker = createFakeDraftTracker()
    const bytes = await multiSizePdf([{ text: 'P1', size: [400, 600] }])
    const { doc, toasts } = await startPdfDoc(bytes, tracker)
    let resolveRender!: (res: ScanDraftRenderedPage) => void
    const baseEnv = tracker.makeEnv()
    mountWorkspace(doc, {
      ...baseEnv,
      renderDraftPage: vi.fn(
        () =>
          new Promise<ScanDraftRenderedPage>((resolve) => {
            resolveRender = resolve
          }),
      ),
    })

    openOrganizer()
    click('pdf-pages-scan-insert')
    await settle(() => q('scan-insert-start-step') !== null)
    click('scan-home-doc')
    await settle(() => q('scan-insert-review-step') !== null)
    click('scan-insert-confirm')
    await settle(() => q('pdf-pages-import-sheet') !== null)
    click('pdf-pages-import-confirm')

    // Preparing screen must appear even though OCR is turned off.
    await settle(() => q('pdf-pages-scan-preparing') !== null)
    expect(q('pdf-pages-import-sheet')).toBeNull()
    expect(q('pdf-pages-scan-preparing')?.textContent).toContain(tk('scanInsertPreparing'))

    act(() => {
      resolveRender({
        bytes: makeMinimalJpeg(800, 1200),
        cacheKey: 'ck-no-ocr',
        diagnostics: {
          dewarpFailed: false,
          splitFailed: false,
          fingerOverText: false,
          possibleDuplicate: false,
          width: 800,
          height: 1200,
          passthrough: true,
        },
      })
    })
    await settle(() => toasts.includes(tk('pdfPagesImportDone', { n: 1 })))
    expect(q('pdf-pages-scan-preparing')).toBeNull()
  }, 60_000)
})
