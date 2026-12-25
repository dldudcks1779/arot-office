// Mobile annotation text boxes (T15; spec S9, S12, S13, S16 2-3): [Text box] on empty page
// area writes a FreeText annotation (a `freetext` drawing), which can be moved, widened,
// restyled and deleted before and after a save; saved boxes of other apps are redrawn with a
// once-per-document notice, a box with replies only moves or goes as a whole, glyphs no app
// font has are refused before the box goes in, and tapping document text still edits it.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { degrees, PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import {
  createMobileSessionController,
  type ActiveDocState,
} from '@genoffice/mobile-bridge/session-state'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { Op } from '../../pdf/src/renderer/edit-ops'
import type { SavePdfRequest } from '../../pdf/src/shared/ipc'
import type { SavedFreeTextRead } from '../../pdf/src/shared/saved-annots'
import type { ToastRequest } from '../src/renderer/components/Toast'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import { startPdfEditDocument, type PdfEditDocument } from '../src/renderer/editors/pdf/edit'
import { setSharedPdfEngine, type PdfEngine } from '../src/renderer/editors/pdf/engine'
import { setEngineAssetLoader, type EngineAsset } from '../src/renderer/editors/pdf/engine/assets'
import { BUNDLED_FONTS } from '../src/renderer/editors/pdf/engine/fontTable'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import {
  freeTextDraftAt,
  freeTextDraftOf,
  freeTextDraftUnchanged,
  freeTextRectOf,
  newFreeTextDrawing,
} from '../src/renderer/editors/pdf/features/text/freeTextModel'
import { createDraftHistory } from '../src/renderer/editors/pdf/features/text/draftHistory'
import { uncoverableChars } from '../src/renderer/editors/pdf/features/text/textModel'
import { takeRedrawNotice } from '../src/renderer/editors/pdf/features/ink/layer'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider, SYSTEM_BACK } from '../src/renderer/shell/backStack'
import { translateMobile } from '../src/renderer/i18n/strings'

const MOBILE_ROOT = resolve(__dirname, '..')
const FONT_DIR = resolve(MOBILE_ROOT, 'src/renderer/assets/fonts')
const mobileRequire = createRequire(join(MOBILE_ROOT, 'package.json'))

function assetBytes(asset: EngineAsset): Uint8Array {
  if (asset === 'pdfium.wasm')
    return new Uint8Array(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
  if (asset === 'hb-subset.wasm')
    return new Uint8Array(readFileSync(mobileRequire.resolve('harfbuzzjs/hb-subset.wasm')))
  const font = BUNDLED_FONTS.find((f) => f.asset === asset)!
  return new Uint8Array(readFileSync(join(FONT_DIR, font.woff2)))
}

const ko = (key: Parameters<typeof translateMobile>[1], params?: Record<string, string>) =>
  translateMobile('ko', key, params)

// ── fixtures ────────────────────────────────────────────────────────────────

/** 400×500 pages with 'Hello World' in Helvetica at (40, 400), 14 pt. */
async function textPdf(pages = 1): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < pages; i++)
    doc.addPage([400, 500]).drawText('Hello World', { x: 40, y: 400, size: 14, font })
  return doc.save({ useObjectStreams: false })
}

/**
 * The same page with three boxes another app wrote (no /GenOfficeText): A and C plain,
 * B with a reply pointing at it (/IRT).
 */
async function otherAppPdf(turn = 0): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([400, 500])
  page.drawText('Hello World', { x: 40, y: 400, size: 14, font })
  const add = (fields: Record<string, unknown>) => {
    const ref = doc.context.register(doc.context.obj({ Type: 'Annot', F: 4, ...fields }))
    page.node.addAnnot(ref)
    return ref
  }
  const box = (rect: number[], text: string) =>
    add({
      Subtype: 'FreeText',
      Rect: rect,
      Contents: PDFString.of(text),
      DA: PDFString.of('/Helv 12 Tf 1 0 0 rg'),
      T: PDFString.of('Someone'),
      CreationDate: PDFString.of('D:20200101000000Z'),
    })
  box([100, 300, 220, 330], 'Box A')
  const b = box([100, 200, 220, 230], 'Box B')
  box([100, 100, 220, 130], 'Box C')
  add({ Subtype: 'Text', Rect: [250, 200, 270, 220], Contents: PDFString.of('reply'), IRT: b })
  void PDFName
  page.setRotation(degrees(turn))
  return doc.save({ useObjectStreams: false })
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const fromBase64 = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'))

function session(): MobileDocSession {
  return {
    sessionId: 's1',
    docKey: 'k1',
    name: 'sample.pdf',
    ext: 'pdf',
    format: 'pdf',
    writable: true,
    ephemeral: false,
  }
}

function docState(s: MobileDocSession): ActiveDocState {
  return {
    session: s,
    dirty: true,
    encrypted: false,
    distribution: false,
    trackingDropped: false,
    isUntitled: false,
  }
}

function fakeClient(fileBytes: Uint8Array) {
  const saved: Uint8Array[] = []
  const shared: Uint8Array[] = []
  const copies: Uint8Array[] = []
  const client = {
    getAppPrefs: async () => ({
      lang: 'ko',
      theme: 'system',
      hwpDefaultFormat: 'hwp',
      aiEnabled: false,
    }),
    readFileBytes: async () => ({ bytesBase64: toBase64(fileBytes) }),
    saveFileBytes: async (_sessionId: string, bytesBase64: string) => {
      saved.push(fromBase64(bytesBase64))
      return {}
    },
    shareFile: async (params: { bytesBase64?: string }) => {
      shared.push(fromBase64(params.bytesBase64 ?? ''))
      return { ok: true }
    },
    recoveryWrite: async (params: { bytesBase64: string }) => {
      copies.push(fromBase64(params.bytesBase64))
      return { ok: true }
    },
    recoveryDiscard: async () => ({ ok: true }),
  } as unknown as MobileClient
  return { client, saved, shared, copies }
}

function fakeHost(client: MobileClient) {
  const toasts: string[] = []
  const state = {
    dirty: false,
    /** The toast on screen, with its button. */
    shown: null as ToastRequest | null,
    onDirty: (_dirty: boolean) => {},
  }
  const host: EditorHost = {
    client,
    markDirty: (dirty) => {
      state.dirty = dirty
      state.onDirty(dirty)
    },
    updateSession: () => {},
    setNotice: () => {},
    showToast: (input) => {
      state.shown = typeof input === 'string' ? { message: input } : input
      toasts.push(state.shown.message)
    },
    dismissToast: (id) => {
      if (state.shown?.id === id) state.shown = null
    },
    contentChanged: () => {},
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (key, params) => translateMobile('ko', key, params),
    windowClass: () => 'compact',
  }
  return { host, toasts, state }
}

function recordingEngine() {
  const inner = createInThreadPdfEngine()
  const requests: SavePdfRequest[] = []
  const engine: PdfEngine = {
    ...inner,
    saveBytes: async (source, request) => {
      requests.push(request)
      return inner.saveBytes(source, request)
    },
  }
  return { engine, inner, requests }
}

const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []

async function openModel(bytes: Uint8Array): Promise<PdfOpenedDocument> {
  const model = await openPdfModel({
    bytes,
    fileName: 'sample.pdf',
    writable: true,
    isUntitled: false,
    fromRecovery: false,
    askPassword: async () => null,
    unlockProbe: pcUnlockProbe,
  })
  opened.push(model)
  return model
}

async function startDoc(bytes: Uint8Array) {
  const fake = fakeClient(bytes)
  const { host, toasts, state } = fakeHost(fake.client)
  const s = session()
  const model = await openModel(bytes)
  const doc = startPdfEditDocument(host, model, { session: s, unlockProbe: pcUnlockProbe })
  docs.push(doc)
  return { doc, fake, toasts, state, s, edit: doc.editSession }
}

const roots: { root: Root; host: HTMLElement }[] = []

function mountWorkspace(doc: PdfEditDocument): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  const Workspace = doc.Workspace
  const frame = {
    docTitle: 'sample.pdf',
    docFormat: 'pdf' as const,
    saveState: 'saved' as const,
    mode: 'edit' as const,
    canEdit: true,
    aiEnabled: false,
    noticeBanner: null,
    onBack: () => {},
    onEnterEdit: () => {},
    onDone: () => {},
    onExitEdit: () => {},
    onSave: () => {},
    onSaveAs: () => {},
    onShare: () => {},
    onOpenBackups: () => {},
    aiPanelContent: null,
  }
  act(() => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <Workspace frame={frame} mode="edit" canEdit lang="ko" theme="light" />
      </MobileLocaleProvider>,
    )
  })
  return host
}

type StartedDoc = Awaited<ReturnType<typeof startDoc>>

/** The Workspace in App's hands: the mode, [Done] by App's rule, and the back stack. */
function mountEditor(started: StartedDoc, width = 390) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
  const { doc, state, s } = started
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  const app = { mode: 'edit' as 'view' | 'edit', setMode: (_: 'view' | 'edit') => {}, done: 0 }
  function App() {
    const [mode, setMode] = useState<'view' | 'edit'>('edit')
    app.mode = mode
    app.setMode = setMode
    const Workspace = doc.Workspace
    const frame = {
      docTitle: 'sample.pdf',
      docFormat: 'pdf' as const,
      saveState: 'saved' as const,
      mode,
      canEdit: true,
      aiEnabled: false,
      noticeBanner: null,
      onBack: () => {},
      onEnterEdit: () => setMode('edit'),
      // App.handleDone
      onDone: () =>
        void (async () => {
          if (!state.dirty || (await doc.save!(docState(s), false))) setMode('view')
          app.done += 1
        })(),
      onExitEdit: () => setMode('view'),
      onSave: () => {},
      onSaveAs: () => {},
      onShare: () => {},
      onOpenBackups: () => {},
      aiPanelContent: null,
    }
    return <Workspace frame={frame} mode={mode} canEdit lang="ko" theme="light" />
  }
  act(() => {
    root.render(
      <BackStackProvider>
        <MobileLocaleProvider lang="ko">
          <App />
        </MobileLocaleProvider>
      </BackStackProvider>,
    )
  })
  const press = (key: 'done' | 'undo' | 'redo') =>
    act(() =>
      (key === 'done'
        ? q(host, 'editor-mode-toggle')!
        : host.querySelector<HTMLElement>(`button[aria-label="${ko(key)}"]`)!
      ).click(),
    )
  return { host, app, press }
}

/** The system's Back (Android asks this first). */
const systemBack = () =>
  act(async () => void (window as unknown as Record<string, () => boolean>)[SYSTEM_BACK]!())

async function waitFor<T>(
  probe: () => T | null | undefined | false,
  what: string,
  ms = 30_000,
): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const value = probe()
    if (value) return value
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    })
  }
}

const q = <T extends Element = HTMLElement>(host: ParentNode, testId: string) =>
  host.querySelector<T>(`[data-testid="${testId}"]`)

function pressTextTool(host: HTMLElement) {
  if (!q(host, 'pdf-tool-textbox')) {
    const expand = q<HTMLElement>(host, 'pdf-ink-expand')!
    act(() => expand.click())
  }
  const icon = q(host, 'pdf-tool-textbox')!
  act(() => icon.closest('button')!.click())
}

function pageScale(host: HTMLElement, pageIndex = 0): number {
  const page = host.querySelector<HTMLElement>(`.m-pdf-page[data-page="${pageIndex}"]`)!
  return Number(page.style.getPropertyValue('--scale-factor'))
}

function pointer(el: Element, type: string, clientX: number, clientY: number) {
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY }))
}

/** A finger tap at page view coordinates (PDF pt, y down). */
function tap(host: HTMLElement, vx: number, vy: number) {
  const scale = pageScale(host)
  const catcher = q(host, 'pdf-text-catcher-0')!
  act(() => {
    pointer(catcher, 'pointerdown', vx * scale, vy * scale)
    pointer(catcher, 'pointerup', vx * scale, vy * scale)
  })
}

/** Press and release on `el`, moving (dx, dy) page view units in between (0 = a tap). */
function drag(host: HTMLElement, el: Element, dx: number, dy: number) {
  const scale = pageScale(host)
  act(() => {
    pointer(el, 'pointerdown', 0, 0)
    pointer(el, 'pointermove', dx * scale, dy * scale)
    pointer(el, 'pointerup', dx * scale, dy * scale)
  })
}

function typeInto(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function click(host: ParentNode, testId: string) {
  act(() => q(host, testId)!.click())
}

const draftBox = (host: HTMLElement) => q<HTMLTextAreaElement>(host, 'pdf-text-draft')

const boxes = (host: HTMLElement, source?: 'pending' | 'saved') =>
  [...host.querySelectorAll<HTMLElement>('[data-testid="pdf-text-box"]')].filter(
    (el) => !source || el.dataset.source === source,
  )

const boxWithText = (host: HTMLElement, text: string) =>
  boxes(host).find((el) => el.dataset.text === text)

async function savedBoxes(bytes: Uint8Array): Promise<SavedFreeTextRead[]> {
  const pages = await recorder.inner.readSavedAnnots(bytes, [0])
  return (pages[0]?.annots ?? []).filter((a): a is SavedFreeTextRead => a.type === 'freetext')
}

let recorder: ReturnType<typeof recordingEngine>

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setEngineAssetLoader(async (asset) => assetBytes(asset))
  if (!Element.prototype.setPointerCapture) Element.prototype.setPointerCapture = () => {}
})

afterAll(() => {
  setEngineAssetLoader(null)
  setSharedPdfEngine(null)
})

beforeEach(() => {
  recorder = recordingEngine()
  setSharedPdfEngine(recorder.engine)
  // jsdom has no 2D canvas: the box measure falls back to 0.6 em per character
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
})

afterEach(async () => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  for (const doc of docs.splice(0)) opened.push(doc.editSession.getModel())
  for (const model of opened.splice(0)) await model.destroy().catch(() => {})
  vi.restoreAllMocks()
})

// ── model ───────────────────────────────────────────────────────────────────

describe('annotation text box model', () => {
  const geom = { pw: 400, ph: 500, rot: 0 }

  it('lays a new box out from its top-left corner the way the save does', () => {
    const d = {
      ...freeTextDraftAt(0, 200, 300, {
        fontSize: 10,
        color: '#2b66ff',
        font: 'times',
        bold: true,
      }),
      value: 'abcde\nab  \n',
    }
    // widest line 5 × 6 pt, padding 2 + 1 pt slack each side, 2 lines × 12 pt + padding
    const w = 30 * 1.08 + 6
    const h = 2 * 12 + 4
    expect(newFreeTextDrawing(d, geom)).toEqual({
      kind: 'freetext',
      pageIndex: 0,
      rect: [200, 200 - h, 200 + w, 200],
      text: 'abcde\nab',
      fontSize: 10,
      color: [43 / 255, 102 / 255, 1],
      bold: true,
      font: 'times',
    })
    expect(newFreeTextDrawing({ ...d, value: ' \n ' }, geom)).toBeNull()
    // a fixed width wraps the text to it: 3 lines
    const narrow = freeTextRectOf({ ...d, value: 'abcde abcde abcde', widthPt: 40 }, geom)
    expect(narrow[2] - narrow[0]).toBeCloseTo(40)
    expect(narrow[3] - narrow[1]).toBeCloseTo(3 * 12 + 4)
  })

  it('reopens a box at its place and width and tells an untouched draft', () => {
    const item = {
      key: 'Pa',
      pageIndex: 0,
      source: { kind: 'pending' as const, id: 'a' },
      rect: [100, 150, 180, 200] as [number, number, number, number],
      text: 'hi',
      style: {
        font: 'courier' as const,
        fontSize: 12,
        bold: false,
        color: [1, 0, 0] as [number, number, number],
      },
      drawnByLayer: false,
    }
    const d = freeTextDraftOf(item, geom)
    expect(d).toMatchObject({ at: [100, 300], widthPt: 80, value: 'hi', color: '#ff0000' })
    expect(freeTextDraftUnchanged(d, geom)).toBe(true)
    expect(freeTextDraftUnchanged({ ...d, value: 'ho' }, geom)).toBe(false)
    expect(freeTextDraftUnchanged({ ...d, widthPt: 90 }, geom)).toBe(false)
    expect(freeTextDraftUnchanged({ ...d, bold: true }, geom)).toBe(false)
  })
})

// ── the tool ────────────────────────────────────────────────────────────────

describe('[Text box] writes annotation text boxes', () => {
  it('writes new text on empty area as a FreeText drawing, not page text', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf())
    const host = mountWorkspace(doc)
    pressTextTool(host)
    expect(toasts.at(-1)).toBe(ko('pdfInkTextHint'))
    tap(host, 200, 300)
    const box = await waitFor(() => draftBox(host), 'the new box')
    expect(box.dataset.kind).toBe('freetext')
    typeInto(box, '안녕 Hello\n둘째 줄')
    click(host, 'pdf-text-bold')
    click(host, 'pdf-text-size-up')
    click(host, 'pdf-text-font')
    click(host, 'pdf-text-font-times')
    click(host, 'pdf-text-color')
    act(() =>
      host
        .querySelector<HTMLButtonElement>('[role="group"] button[aria-label$=" #2b66ff" i]')!
        .click(),
    )
    click(host, 'pdf-text-confirm')
    const drawings = await waitFor(
      () => edit.store.getSnapshot().drawings.length === 1 && edit.store.getSnapshot().drawings,
      'the text box',
    )
    const w = 8 * 16 * 0.6 * 1.08 + 6
    const h = 2 * 16 * 1.2 + 4
    const input = drawings[0]!.input
    expect(input).toMatchObject({
      kind: 'freetext',
      pageIndex: 0,
      text: '안녕 Hello\n둘째 줄',
      fontSize: 16,
      bold: true,
      font: 'times',
    })
    if (input.kind !== 'freetext') throw new Error('not a text box')
    expect(input.color.map((c) => Math.round(c * 255))).toEqual([43, 102, 255])
    input.rect.forEach((v, i) => expect(v).toBeCloseTo([200, 200 - h, 200 + w, 200][i]!, 5))
    expect(edit.store.getSnapshot().textInserts).toHaveLength(0)
    expect(draftBox(host)).toBeNull()
    const shown = await waitFor(() => boxes(host, 'pending')[0], 'the drawn box')
    expect(shown.textContent).toContain('안녕 Hello')
    expect(shown.textContent).toContain('둘째 줄')

    // the next new box starts in the style just used
    tap(host, 40, 60)
    await waitFor(() => draftBox(host), 'the second box')
    expect(q(host, 'pdf-text-bold')!.getAttribute('aria-pressed')).toBe('true')
    expect(q(host, 'pdf-text-size')!.textContent).toBe('16')
  }, 60_000)

  it('refuses glyphs no app font draws before the box goes in and keeps the box open', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf())
    const host = mountWorkspace(doc)
    pressTextTool(host)
    tap(host, 200, 300)
    typeInto(await waitFor(() => draftBox(host), 'the new box'), 'Hi 뷁 漢')
    click(host, 'pdf-text-confirm')
    await waitFor(() => toasts.includes(ko('pdfTextCannotDraw', { chars: '뷁 漢' })), 'the refusal')
    expect(edit.store.getSnapshot().drawings).toHaveLength(0)
    expect(draftBox(host)?.value).toBe('Hi 뷁 漢')
  }, 60_000)

  it('moves, widens, rewrites and deletes a box typed in this session', async () => {
    const { doc, edit } = await startDoc(await textPdf())
    const host = mountWorkspace(doc)
    pressTextTool(host)
    tap(host, 200, 300)
    typeInto(await waitFor(() => draftBox(host), 'the new box'), 'abc')
    click(host, 'pdf-text-confirm')
    await waitFor(() => boxes(host, 'pending')[0], 'the drawn box')
    const rectOf = () => {
      const d = edit.store.getSnapshot().drawings[0]!.input
      if (d.kind !== 'freetext') throw new Error('not a text box')
      return d.rect
    }
    const first = rectOf()

    // a drag moves it by the drag (PC moveDrawing)
    drag(host, boxes(host)[0]!, 20, 10)
    const moved = rectOf()
    expect(moved[0]).toBeCloseTo(first[0] + 20)
    expect(moved[3]).toBeCloseTo(first[3] - 10)
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)

    // a tap reopens it; the width handle and new text patch the same drawing
    drag(host, boxes(host)[0]!, 0, 0)
    const again = await waitFor(() => draftBox(host), 'the reopened box')
    expect(again.value).toBe('abc')
    const width = moved[2] - moved[0]
    drag(host, q(host, 'pdf-text-box-resize')!, 30, 0)
    typeInto(again, 'abc def')
    click(host, 'pdf-text-confirm')
    await waitFor(() => {
      const d = edit.store.getSnapshot().drawings[0]?.input
      return d?.kind === 'freetext' && d.text === 'abc def'
    }, 'the patch')
    const patched = rectOf()
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)
    expect(patched[0]).toBeCloseTo(moved[0])
    expect(patched[3]).toBeCloseTo(moved[3])
    expect(patched[2] - patched[0]).toBeCloseTo(width + 30)

    // [Delete] removes it; undo brings it back
    drag(host, boxes(host)[0]!, 0, 0)
    await waitFor(() => draftBox(host), 'the reopened box')
    click(host, 'pdf-text-delete')
    expect(edit.store.getSnapshot().drawings).toHaveLength(0)
    expect(draftBox(host)).toBeNull()
    expect(edit.store.undo()).toBe(true)
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)
  }, 60_000)

  it('saves a FreeText annotation that reopens to move, rewrite and delete', async () => {
    const { doc, edit, fake, s } = await startDoc(await textPdf())
    const host = mountWorkspace(doc)
    pressTextTool(host)
    tap(host, 200, 300)
    typeInto(await waitFor(() => draftBox(host), 'the new box'), '저장할 글')
    click(host, 'pdf-text-confirm')
    await waitFor(() => edit.store.getSnapshot().drawings.length === 1, 'the text box')

    const before = edit.getModel()
    expect(await doc.save!(docState(s), false)).toBe(true)
    expect(recorder.requests.at(-1)?.drawings?.[0]).toMatchObject({ kind: 'freetext' })
    const [written] = await savedBoxes(fake.saved[0]!)
    expect(written).toMatchObject({
      text: '저장할 글',
      ours: { font: 'arial', bold: false, fontSize: 14 },
      hasReplies: false,
    })

    // after the reload the saved box is the file's own annotation
    await waitFor(() => edit.getModel() !== before && !edit.store.hasEdits(), 'the reload')
    await waitFor(() => q(host, 'pdf-ink-bar'), 'the edit bar')
    if (!q(host, 'pdf-text-catcher-0')) pressTextTool(host)
    const saved = await waitFor(() => boxes(host, 'saved')[0], 'the saved box')
    expect(saved.dataset.text).toBe('저장할 글')

    // moving only: in place, twice gives one move by the total
    drag(host, saved, 20, 10)
    drag(host, await waitFor(() => boxes(host, 'saved')[0], 'the moved box'), 20, 10)
    const moves = edit.store.getSnapshot().annotMoves ?? []
    expect(moves).toHaveLength(1)
    expect(moves[0]).toMatchObject({ annot: { objNum: written!.objNum, type: 'freetext' } })
    expect(moves[0]!.dx).toBeCloseTo(40)
    expect(moves[0]!.dy).toBeCloseTo(-20)
    // the bitmap no longer draws a moved box: this layer does
    expect(boxes(host, 'saved')[0]!.textContent).toContain('저장할 글')

    // new text rewrites it: one delete and one box under the same key, where it was moved to
    drag(host, boxes(host, 'saved')[0]!, 0, 0)
    typeInto(await waitFor(() => draftBox(host), 'the saved box opened'), '고친 글')
    click(host, 'pdf-text-confirm')
    await waitFor(() => edit.store.getSnapshot().drawings.length === 1, 'the rewrite')
    const snap = edit.store.getSnapshot()
    expect(snap.annotMoves ?? []).toHaveLength(0)
    expect(snap.annotDeletes).toHaveLength(1)
    const key = snap.annotDeletes[0]!.replaceKey
    expect(key).toBeDefined()
    const rewrite = snap.drawings[0]!.input
    expect(rewrite).toMatchObject({ kind: 'freetext', text: '고친 글', replaces: key })
    if (rewrite.kind !== 'freetext') throw new Error('not a text box')
    expect(rewrite.rect[0]).toBeCloseTo(written!.rect[0] + 40)
    expect(rewrite.rect[3]).toBeCloseTo(written!.rect[3] - 20)
    expect(boxes(host, 'saved')).toHaveLength(0)
    expect(boxes(host, 'pending')[0]!.dataset.text).toBe('고친 글')

    const second = edit.getModel()
    expect(await doc.save!(docState(s), false)).toBe(true)
    const after = await savedBoxes(fake.saved[1]!)
    expect(after).toHaveLength(1)
    expect(after[0]).toMatchObject({ text: '고친 글', ours: { font: 'arial' } })
    expect(after[0]!.rect[0]).toBeCloseTo(written!.rect[0] + 40, 1)

    // and [Delete] on the saved box deletes the annotation as a whole
    await waitFor(() => edit.getModel() !== second && !edit.store.hasEdits(), 'the second reload')
    await waitFor(() => q(host, 'pdf-ink-bar'), 'the edit bar')
    if (!q(host, 'pdf-text-catcher-0')) pressTextTool(host)
    drag(host, await waitFor(() => boxes(host, 'saved')[0], 'the saved box'), 0, 0)
    await waitFor(() => draftBox(host), 'the saved box opened')
    click(host, 'pdf-text-delete')
    const deletes = edit.store.getSnapshot().annotDeletes
    expect(deletes).toHaveLength(1)
    expect(deletes[0]!.replaceKey).toBeUndefined()
    expect(deletes[0]!.annot).toMatchObject({ type: 'freetext', objNum: after[0]!.objNum })
  }, 120_000)

  it('keeps quiet about a redrawn box when the handwriting tools already said it for the document', async () => {
    const { doc, edit, toasts } = await startDoc(await otherAppPdf())
    // the eraser or the lasso told this document that other apps' handwriting is redrawn
    expect(takeRedrawNotice(edit.services)).toBe(true)
    const host = mountWorkspace(doc)
    pressTextTool(host)
    const a = await waitFor(() => boxWithText(host, 'Box A'), 'box A')
    drag(host, a, 0, 0)
    typeInto(await waitFor(() => draftBox(host), 'box A opened'), 'Box A2')
    click(host, 'pdf-text-confirm')
    await waitFor(() => edit.store.getSnapshot().drawings.length === 1, 'the rewrite of A')
    expect(toasts.filter((m) => m === ko('pdfInkTextRedrawOthers'))).toHaveLength(0)
  }, 120_000)

  it("redraws other apps' boxes with one notice per document, and only moves or deletes a box with replies", async () => {
    const { doc, edit, toasts } = await startDoc(await otherAppPdf())
    const host = mountWorkspace(doc)
    pressTextTool(host)
    const a = await waitFor(() => boxWithText(host, 'Box A'), 'box A')
    expect(boxes(host, 'saved')).toHaveLength(3)

    drag(host, a, 0, 0)
    const draft = await waitFor(() => draftBox(host), 'box A opened')
    // another app's box opens in its /DA size and color
    expect(q(host, 'pdf-text-size')!.textContent).toBe('12')
    typeInto(draft, 'Box A2')
    click(host, 'pdf-text-confirm')
    await waitFor(() => edit.store.getSnapshot().drawings.length === 1, 'the rewrite of A')
    const notice = ko('pdfInkTextRedrawOthers')
    expect(toasts.filter((m) => m === notice)).toHaveLength(1)
    expect(edit.store.getSnapshot().drawings[0]!.input).toMatchObject({
      kind: 'freetext',
      text: 'Box A2',
      color: [1, 0, 0],
      fontSize: 12,
      authorRaw: 'Someone',
      creationDateRaw: 'D:20200101000000Z',
    })

    // the second one in the same document says nothing more
    drag(host, boxWithText(host, 'Box C')!, 0, 0)
    typeInto(await waitFor(() => draftBox(host), 'box C opened'), 'Box C2')
    click(host, 'pdf-text-confirm')
    await waitFor(() => edit.store.getSnapshot().drawings.length === 2, 'the rewrite of C')
    expect(toasts.filter((m) => m === notice)).toHaveLength(1)

    // a box with a reply: changing its text is refused, said, and nothing changes
    const replied = ko('pdfInkTextReplied')
    drag(host, boxWithText(host, 'Box B')!, 0, 0)
    const b = await waitFor(() => draftBox(host), 'box B opened')
    expect(toasts.at(-1)).toBe(replied)
    typeInto(b, 'Box B2')
    click(host, 'pdf-text-confirm')
    await waitFor(() => draftBox(host) === null, 'box B closed')
    expect(edit.store.getSnapshot().drawings).toHaveLength(2)
    expect(edit.store.getSnapshot().annotDeletes).toHaveLength(2)

    // ... but it moves in place and deletes as a whole
    drag(host, boxWithText(host, 'Box B')!, 30, 0)
    expect(edit.store.getSnapshot().annotMoves).toHaveLength(1)
    drag(host, boxWithText(host, 'Box B')!, 0, 0)
    await waitFor(() => draftBox(host), 'box B opened again')
    click(host, 'pdf-text-delete')
    expect(edit.store.getSnapshot().annotMoves ?? []).toHaveLength(0)
    expect(edit.store.getSnapshot().annotDeletes).toHaveLength(3)
  }, 120_000)

  it('still edits document text in place when the tap is on it', async () => {
    const { doc, edit } = await startDoc(await textPdf())
    const host = mountWorkspace(doc)
    pressTextTool(host)
    tap(host, 60, 95)
    const box = await waitFor(() => draftBox(host), 'the edit box')
    expect(box.dataset.kind).toBe('edit')
    typeInto(box, 'Hello Mobile')
    click(host, 'pdf-text-confirm')
    await waitFor(() => edit.store.getSnapshot().textEdits.length === 1, 'the edit')
    expect(edit.store.getSnapshot().drawings).toHaveLength(0)
  }, 60_000)
})

// ── what is typed is never lost ─────────────────────────────────────────────

/** [Text box] on, a new box at `at` and `text` typed into it. */
async function typeNewBox(host: HTMLElement, text: string, at: [number, number] = [200, 300]) {
  if (!q(host, 'pdf-text-catcher-0')) pressTextTool(host)
  tap(host, ...at)
  typeInto(await waitFor(() => draftBox(host), 'the new box'), text)
}

/** A box placed with the check mark. */
async function placeBox(started: StartedDoc, host: HTMLElement, text: string) {
  const before = started.edit.store.getSnapshot().drawings.length
  await typeNewBox(host, text, [40, 200])
  click(host, 'pdf-text-confirm')
  await waitFor(
    () => started.edit.store.getSnapshot().drawings.length === before + 1 && !draftBox(host),
    'the placed box',
  )
}

const pendingTexts = (started: StartedDoc) =>
  started.edit.store
    .getSnapshot()
    .drawings.map((d) => (d.input.kind === 'freetext' ? d.input.text : d.input.kind))

const settle = (ms = 40) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })

describe('a text the app fonts cannot write whole', () => {
  const LONG = 'my long note 😀'
  const refusal = ko('pdfTextCannotDraw', { chars: '😀' })

  it('stops [Done] with the box open and the reason on screen, and is saved once put right', async () => {
    const started = await startDoc(await textPdf())
    const { host, app, press } = mountEditor(started)
    await placeBox(started, host, 'first')
    await typeNewBox(host, LONG)
    press('done')
    await waitFor(() => app.done === 1, '[Done]')
    expect(app.mode).toBe('edit')
    expect(started.fake.saved).toHaveLength(0)
    expect(draftBox(host)?.value).toBe(LONG)
    expect(started.toasts.at(-1)).toBe(refusal)
    expect(started.toasts).not.toContain(ko('savedNotice'))
    expect(pendingTexts(started)).toEqual(['first'])

    typeInto(draftBox(host)!, 'my long note')
    press('done')
    await waitFor(() => app.mode === 'view', 'view mode')
    const texts = (await savedBoxes(started.fake.saved[0]!)).map((b) => b.text)
    expect(texts.sort()).toEqual(['first', 'my long note'])
    expect(started.toasts.at(-1)).toBe(ko('savedNotice'))
  }, 120_000)

  it('stops save, share, PDF export and closing', async () => {
    const started = await startDoc(await textPdf())
    const { doc, fake, s, toasts } = started
    const { host } = mountEditor(started)
    await typeNewBox(host, LONG)
    const refusals = () => toasts.filter((m) => m === refusal).length

    await act(async () => expect(await doc.save!(docState(s), false)).toBe(false))
    expect(refusals()).toBe(1)
    await act(async () => doc.share(docState(s)))
    expect(refusals()).toBe(2)
    await act(async () => expect(await doc.exportPdf!(docState(s), 'print')).toBeNull())
    expect(refusals()).toBe(3)
    // leaving the document with "save"
    const controller = createMobileSessionController({
      confirmUnsavedSwitch: async () => 'save',
      saveCurrentDocument: (current) => doc.save!(current, false),
    })
    await controller.handleExternalOpenIntent({ session: s })
    controller.markDirty(true)
    await act(async () =>
      expect(await controller.closeActive()).toEqual({ switched: false, reason: 'save-failed' }),
    )
    expect(controller.getActive()).not.toBeNull()
    expect(fake.saved).toHaveLength(0)
    expect(fake.shared).toHaveLength(0)
    expect(draftBox(host)?.value).toBe(LONG)
  }, 60_000)

  it('brings the tool back with the box open when another tool is picked', async () => {
    const started = await startDoc(await textPdf())
    const { host } = mountEditor(started, 820)
    await typeNewBox(host, LONG)
    click(host, 'pdf-tool-eraser')
    await waitFor(() => started.toasts.at(-1) === refusal, 'the refusal')
    await settle()
    expect(started.toasts.at(-1)).toBe(refusal)
    expect(draftBox(host)?.value).toBe(LONG)
    expect(q(host, 'pdf-text-bar')).not.toBeNull()
    // put right, the tool change goes through and the box is in
    typeInto(draftBox(host)!, 'my long note')
    click(host, 'pdf-tool-eraser')
    await waitFor(() => pendingTexts(started).length === 1, 'the box')
    expect(pendingTexts(started)).toEqual(['my long note'])
    expect(draftBox(host)).toBeNull()
    expect(q(host, 'pdf-text-catcher-0')).toBeNull()
  }, 60_000)

  it('stays through Back and through edit mode being left', async () => {
    const started = await startDoc(await textPdf())
    const { host, app } = mountEditor(started)
    await typeNewBox(host, LONG)
    await systemBack()
    await waitFor(() => started.toasts.at(-1) === refusal, 'the refusal')
    expect(draftBox(host)?.value).toBe(LONG)
    expect(app.mode).toBe('edit')

    started.toasts.length = 0
    act(() => app.setMode('view'))
    await waitFor(() => started.toasts.at(-1) === refusal, 'the refusal')
    expect(app.mode).toBe('edit')
    expect(draftBox(host)?.value).toBe(LONG)
    expect(q(host, 'pdf-text-bar')).not.toBeNull()

    // Back puts a box that fits into the document, as a tap elsewhere does
    typeInto(draftBox(host)!, 'my long note')
    await systemBack()
    await waitFor(() => !draftBox(host), 'the box closed')
    expect(pendingTexts(started)).toEqual(['my long note'])
    expect(app.mode).toBe('edit')
  }, 60_000)

  it('keeps a refused change of document text open too', async () => {
    const started = await startDoc(await textPdf())
    const { host, app, press } = mountEditor(started)
    pressTextTool(host)
    tap(host, 60, 95)
    typeInto(await waitFor(() => draftBox(host), 'the edit box'), 'Hello 😀')
    press('done')
    await waitFor(() => app.done === 1, '[Done]')
    expect(app.mode).toBe('edit')
    expect(draftBox(host)?.value).toBe('Hello 😀')
    expect(started.toasts.at(-1)).toBe(refusal)
  }, 60_000)

  it('names a character that cannot be seen by its number', async () => {
    const started = await startDoc(await textPdf())
    const { host } = mountEditor(started)
    await typeNewBox(host, 'a\u200db')
    click(host, 'pdf-text-confirm')
    await waitFor(
      () => started.toasts.at(-1) === ko('pdfTextCannotDraw', { chars: 'U+200D' }),
      'the refusal',
    )
  }, 60_000)
})

describe('a check mark still at work', () => {
  it('is waited for by another tool', async () => {
    const started = await startDoc(await textPdf())
    const { host } = mountEditor(started, 820)
    await typeNewBox(host, 'plain text')
    click(host, 'pdf-text-confirm')
    click(host, 'pdf-tool-eraser')
    await waitFor(() => pendingTexts(started).length === 1, 'the box')
    await settle()
    expect(pendingTexts(started)).toEqual(['plain text'])
    expect(draftBox(host)).toBeNull()
  }, 60_000)

  it('is waited for by [Done], and what was typed after it is saved too', async () => {
    const started = await startDoc(await textPdf())
    const { host, app, press } = mountEditor(started)
    await placeBox(started, host, 'first')
    await typeNewBox(host, 'second')
    click(host, 'pdf-text-confirm')
    typeInto(draftBox(host)!, 'second and more')
    press('done')
    await waitFor(() => app.mode === 'view', 'view mode')
    const texts = (await savedBoxes(started.fake.saved[0]!)).map((b) => b.text)
    expect(texts.sort()).toEqual(['first', 'second and more'])
    // no developer message on the way
    expect(started.toasts.filter((m) => /[A-Za-z]{4}/.test(m))).toEqual([])
  }, 120_000)

  it('opens no box while a save is written', async () => {
    const started = await startDoc(await textPdf())
    const { doc, s, toasts } = started
    const { host } = mountEditor(started)
    await placeBox(started, host, 'first')
    let saving!: Promise<boolean>
    act(() => {
      saving = doc.save!(docState(s), false)
    })
    tap(host, 200, 300)
    await waitFor(() => toasts.includes(ko('saveStateSaving')), 'the notice')
    expect(draftBox(host)).toBeNull()
    await act(async () => expect(await saving).toBe(true))
  }, 60_000)
})

describe('undo and redo while a box is open', () => {
  it('step through the typing, close the unchanged box, and only then reach the document', async () => {
    const started = await startDoc(await textPdf())
    const { host, press } = mountEditor(started)
    await placeBox(started, host, 'first')
    await typeNewBox(host, 'one')
    typeInto(draftBox(host)!, 'one two')
    click(host, 'pdf-text-bold')
    press('undo')
    expect(q(host, 'pdf-text-bold')!.getAttribute('aria-pressed')).toBe('false')
    expect(draftBox(host)?.value).toBe('one two')
    press('undo')
    expect(draftBox(host)?.value).toBe('one')
    press('redo')
    expect(draftBox(host)?.value).toBe('one two')
    press('redo')
    expect(q(host, 'pdf-text-bold')!.getAttribute('aria-pressed')).toBe('true')
    // nothing more to redo: the document is not touched either
    press('redo')
    expect(draftBox(host)?.value).toBe('one two')
    for (const left of ['one two', 'one', '']) {
      press('undo')
      expect(draftBox(host)?.value).toBe(left)
    }
    press('undo')
    expect(draftBox(host)).toBeNull()
    expect(pendingTexts(started)).toEqual(['first'])
    press('undo')
    expect(pendingTexts(started)).toEqual([])
    press('redo')
    expect(pendingTexts(started)).toEqual(['first'])
  }, 60_000)

  it('leave a reopened box as it was', async () => {
    const started = await startDoc(await textPdf())
    const { host, press } = mountEditor(started)
    await placeBox(started, host, 'abc')
    drag(host, boxes(host)[0]!, 0, 0)
    typeInto(await waitFor(() => draftBox(host), 'the box'), 'abc with much more text')
    press('undo')
    expect(draftBox(host)?.value).toBe('abc')
    press('undo')
    expect(draftBox(host)).toBeNull()
    expect(pendingTexts(started)).toEqual(['abc'])
  }, 60_000)

  it('take one drag of the width handle as one step', async () => {
    const started = await startDoc(await textPdf())
    const { host, press } = mountEditor(started)
    await typeNewBox(host, 'some words here')
    const handle = () => q(host, 'pdf-text-box-resize')!
    const left = () => Number.parseFloat(handle().style.left)
    const send = (type: string, x: number) => act(() => pointer(handle(), type, x, 0))
    const wide = left()

    // a press that goes nowhere is no step, and the box goes on fitting its text
    send('pointerdown', 0)
    send('pointerup', 0)
    press('undo')
    expect(draftBox(host)?.value).toBe('')
    press('redo')
    expect(draftBox(host)?.value).toBe('some words here')

    // more moves than the history keeps
    send('pointerdown', 0)
    for (let i = 1; i <= 250; i += 1) send('pointermove', -i / 5)
    send('pointerup', -50)
    const narrow = left()
    expect(narrow).toBeCloseTo(wide - 50, 1)
    send('pointerdown', 0)
    send('pointermove', 10)
    // typed in the middle of a drag: a step of its own
    typeInto(draftBox(host)!, 'some words here!')
    send('pointermove', 20)
    send('pointermove', 30)
    send('pointercancel', 30)
    expect(left()).toBeCloseTo(narrow + 30, 1)

    const back = () => {
      press('undo')
      return [draftBox(host)?.value, draftBox(host) && Math.round(left() - narrow)]
    }
    expect(back()).toEqual(['some words here!', 10])
    expect(back()).toEqual(['some words here', 10])
    expect(back()).toEqual(['some words here', 0])
    expect(back()).toEqual(['some words here', 50])
    // the width is free again, as before the drag
    typeInto(draftBox(host)!, 'some words')
    expect(left()).toBeLessThan(wide - 5)
    press('undo')
    press('undo')
    expect(draftBox(host)?.value).toBe('')
    press('undo')
    expect(draftBox(host)).toBeNull()
  }, 60_000)

  it('group letters typed in a row and part them at words and pauses', () => {
    let at = 0
    const history = createDraftHistory(() => at)
    const style = { fontSize: 14, color: '#111111', font: 'arial' as const, bold: false }
    const empty = freeTextDraftAt(0, 0, 0, style)
    const draft = (value: string) => ({ ...empty, value })
    let now = draft('')
    const type = (value: string, ms = 100) => {
      at += ms
      history.record(now, draft(value))
      now = draft(value)
    }
    for (const v of ['가', '가나', '가나 ', '가나 다', '가나 다라']) type(v)
    type('가나 다라마', 5_000)
    const back = () => {
      const prev = history.undo(now)
      if (prev) now = prev as typeof now
      return prev?.value ?? null
    }
    expect([back(), back(), back(), back()]).toEqual(['가나 다라', '가나 ', '', null])
  })
})

describe('the box a draft was opened from', () => {
  it('is looked up again: gone from the document, the text goes in as a new box', async () => {
    const started = await startDoc(await textPdf())
    const { host } = mountEditor(started)
    await placeBox(started, host, 'abc')
    drag(host, boxes(host)[0]!, 0, 0)
    typeInto(await waitFor(() => draftBox(host), 'the box'), 'abc and more')
    act(() => void started.edit.store.undo())
    expect(pendingTexts(started)).toEqual([])
    click(host, 'pdf-text-confirm')
    await waitFor(() => !draftBox(host), 'the box closed')
    expect(pendingTexts(started)).toEqual(['abc and more'])
  }, 60_000)

  it('is changed and deleted by the move it has now', async () => {
    const started = await startDoc(await otherAppPdf())
    const { edit, toasts } = started
    const { host } = mountEditor(started)
    pressTextTool(host)
    const open = async (text: string) => {
      drag(host, await waitFor(() => boxWithText(host, text), text), 20, 0)
      expect(edit.store.getSnapshot().annotMoves).toHaveLength(1)
      drag(host, boxWithText(host, text)!, 0, 0)
      const box = await waitFor(() => draftBox(host), 'the box')
      act(() => void edit.store.undo())
      expect(edit.store.getSnapshot().annotMoves ?? []).toHaveLength(0)
      return box
    }
    typeInto(await open('Box A'), 'Box A changed')
    click(host, 'pdf-text-confirm')
    await waitFor(() => !draftBox(host), 'the box closed')
    expect(pendingTexts(started)).toEqual(['Box A changed'])

    await open('Box C')
    click(host, 'pdf-text-delete')
    expect(draftBox(host)).toBeNull()
    expect(edit.store.getSnapshot().annotDeletes).toHaveLength(2)
    expect(toasts.filter((m) => /Usage|pending/.test(m))).toEqual([])
  }, 60_000)

  it('is the saved box again when its rewrite was undone, not a second one', async () => {
    const started = await startDoc(await otherAppPdf())
    const { edit } = started
    const { host } = mountEditor(started)
    pressTextTool(host)
    drag(host, await waitFor(() => boxWithText(host, 'Box A'), 'box A'), 0, 0)
    typeInto(await waitFor(() => draftBox(host), 'the box'), 'Box A2')
    click(host, 'pdf-text-confirm')
    await waitFor(() => pendingTexts(started).length === 1, 'the rewrite')
    drag(host, boxWithText(host, 'Box A2')!, 0, 0)
    typeInto(await waitFor(() => draftBox(host), 'the box'), 'Box A3')
    act(() => void edit.store.undo())
    click(host, 'pdf-text-confirm')
    await waitFor(() => !draftBox(host), 'the box closed')
    expect(pendingTexts(started)).toEqual(['Box A3'])
    expect(edit.store.getSnapshot().annotDeletes).toHaveLength(1)
  }, 60_000)

  it('with replies opens to be read, not typed in', async () => {
    const started = await startDoc(await otherAppPdf())
    const { host } = mountEditor(started)
    pressTextTool(host)
    drag(host, await waitFor(() => boxWithText(host, 'Box B'), 'box B'), 0, 0)
    const box = await waitFor(() => draftBox(host), 'the box')
    expect(box.readOnly).toBe(true)
    click(host, 'pdf-text-bold')
    expect(started.toasts.at(-1)).toBe(ko('pdfInkTextReplied'))
    expect(q(host, 'pdf-text-bold')!.getAttribute('aria-pressed')).toBe('false')
  }, 60_000)

  it.each([
    ['but not saved', 0],
    ['and saved', 90],
  ])(
    'opens a saved box of a page turned %s at the width of its lines',
    async (_how, turn) => {
      const started = await startDoc(await otherAppPdf(turn))
      const { edit } = started
      const { host } = mountEditor(started)
      if (!turn)
        act(() => void edit.services.dispatch([{ op: 'rotatePages', pages: [0], dir: 90 }]))
      pressTextTool(host)
      // the box is 120 wide and 30 tall in the file; on the turned page it stands on its side
      const box = await waitFor(() => boxWithText(host, 'Box A'), 'box A')
      drag(host, box, 0, 0)
      const input = await waitFor(() => draftBox(host), 'the box')
      expect(Number.parseFloat(input.style.width)).toBeCloseTo(120 * pageScale(host), 0)
      typeInto(input, 'Box A2')
      click(host, 'pdf-text-confirm')
      await waitFor(() => pendingTexts(started).length === 1, 'the rewrite')
      const d = edit.store.getSnapshot().drawings[0]!.input
      if (d.kind !== 'freetext') throw new Error('not a text box')
      // upright on the turned page: its width runs along the page's y axis
      expect(d.rect[3] - d.rect[1]).toBeCloseTo(120)
      expect(d.rect[2] - d.rect[0]).toBeCloseTo(12 * 1.2 + 4)
    },
    60_000,
  )
})

describe('two fingers on the page', () => {
  /** Two fingers down and up on `el`, `liftFirst` naming the one that leaves first. */
  function twoFingers(el: Element, liftFirst: 11 | 12) {
    const send = (type: string, id: number) => {
      const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 90, clientY: 90 })
      Object.defineProperties(e, {
        pointerId: { value: id },
        pointerType: { value: 'touch' },
        isPrimary: { value: id === 11 },
      })
      el.dispatchEvent(e)
    }
    act(() => {
      send('pointerdown', 11)
      send('pointerdown', 12)
      send('pointerup', liftFirst)
      send('pointerup', liftFirst === 11 ? 12 : 11)
    })
  }

  for (const lift of [11, 12] as const) {
    it(`only undo, whichever lifts first (${lift})`, async () => {
      const started = await startDoc(await textPdf())
      const { host } = mountEditor(started)
      await placeBox(started, host, 'first')
      twoFingers(q(host, 'pdf-text-catcher-0')!, lift)
      await settle()
      expect(pendingTexts(started)).toEqual([])
      expect(draftBox(host)).toBeNull()

      // on a box
      act(() => void started.edit.store.redo())
      twoFingers(boxes(host)[0]!, lift)
      await settle()
      expect(draftBox(host)).toBeNull()

      // with one open: the typing goes back, nothing is confirmed
      act(() => void started.edit.store.redo())
      drag(host, boxes(host)[0]!, 0, 0)
      typeInto(await waitFor(() => draftBox(host), 'the box'), 'first and more')
      twoFingers(q(host, 'pdf-text-catcher-0')!, lift)
      await settle()
      expect(draftBox(host)?.value).toBe('first')
      expect(pendingTexts(started)).toEqual(['first'])

      // one finger afterwards is a tap again
      tap(host, 200, 300)
      await waitFor(() => !draftBox(host), 'the box closed')
    }, 60_000)
  }
})

describe('pasted spaces', () => {
  it('no font has go in as plain spaces and reach the file', async () => {
    const started = await startDoc(await otherAppPdf())
    const { doc, s, fake, toasts } = started
    const { host } = mountEditor(started)
    await typeNewBox(host, '이름\t점수\u20283:45\u202fPM\ufeff A\u2009B')
    click(host, 'pdf-text-confirm')
    await waitFor(() => !draftBox(host), 'the box closed')
    expect(pendingTexts(started)).toEqual(['이름 점수\n3:45 PM A B'])
    // another app's box, changed
    drag(host, await waitFor(() => boxWithText(host, 'Box A'), 'box A'), 0, 0)
    typeInto(await waitFor(() => draftBox(host), 'the box'), 'Box A\tplus')
    await act(async () => expect(await doc.save!(docState(s), false)).toBe(true))
    expect(toasts.at(-1)).toBe(ko('savedNotice'))
    const texts = (await savedBoxes(fake.saved[0]!)).map((b) => b.text)
    expect(texts).toContain('이름 점수\n3:45 PM A B')
    expect(texts).toContain('Box A plus')
  }, 60_000)

  it('are counted in the check like in the save', async () => {
    const asked: string[] = []
    const canDraw = async (text: string) => {
      asked.push(text)
      return !text.includes('\u2009')
    }
    expect(await uncoverableChars(canDraw, 'a b\n\u2009')).toEqual(['\u2009'])
    expect(asked[0]).toBe('ab\u2009')
  })
})

describe('a box stays on its page', () => {
  const inPage = ([x1, y1, x2, y2]: readonly number[]) =>
    x1! >= -1e-6 && y1! >= -1e-6 && x2! <= 400 + 1e-6 && y2! <= 500 + 1e-6

  const rectOf = (started: StartedDoc) => {
    const d = started.edit.store.getSnapshot().drawings[0]!.input
    if (d.kind !== 'freetext') throw new Error('not a text box')
    return d.rect
  }

  it('wraps a long sentence at the page edge, with the handle in reach', async () => {
    const started = await startDoc(await textPdf())
    const { host } = mountEditor(started)
    const sentence =
      '오른쪽 반에서 시작한 평범한 한 문장이 쪽 끝을 넘어가지 않고 아래 줄로 이어진다'
    await typeNewBox(host, 'short')
    expect(draftBox(host)!.getAttribute('wrap')).toBe('off')
    typeInto(draftBox(host)!, sentence)
    expect(draftBox(host)!.getAttribute('wrap')).toBe('soft')
    const handle = q(host, 'pdf-text-box-resize')!
    expect(Number.parseFloat(handle.style.left)).toBeCloseTo(400 * pageScale(host), 1)
    // the handle goes no further than the edge
    drag(host, handle, 300, 0)
    click(host, 'pdf-text-confirm')
    await waitFor(() => !draftBox(host), 'the box closed')
    const rect = rectOf(started)
    expect(rect[0]).toBeCloseTo(200)
    expect(rect[2]).toBeCloseTo(400)
    expect(rect[3] - rect[1]).toBeGreaterThan(2 * 14 * 1.2)
    expect(boxes(host)[0]!.querySelectorAll('.m-pdf-text-box-line').length).toBeGreaterThan(1)
  }, 60_000)

  it('starts further in at the edge and grows upwards at the bottom', async () => {
    const started = await startDoc(await textPdf())
    const { host } = mountEditor(started)
    await typeNewBox(host, '구석에서 시작한 글\n둘째 줄\n셋째 줄', [396, 497])
    click(host, 'pdf-text-confirm')
    await waitFor(() => !draftBox(host), 'the box closed')
    const rect = rectOf(started)
    expect(inPage(rect)).toBe(true)
    expect(rect[2] - rect[0]).toBeGreaterThan(80)
  }, 60_000)

  it('is not dragged past the page edge', async () => {
    const started = await startDoc(await textPdf())
    const { host } = mountEditor(started)
    await placeBox(started, host, 'abc')
    drag(host, boxes(host)[0]!, 900, -900)
    const rect = rectOf(started)
    expect(inPage(rect)).toBe(true)
    expect(rect[2]).toBeCloseTo(400)
    expect(rect[3]).toBeCloseTo(500)
    // already in the corner: no empty undo step
    const steps = started.edit.store.undoSnapshots().length
    drag(host, boxes(host)[0]!, 50, 0)
    expect(started.edit.store.undoSnapshots()).toHaveLength(steps)
  }, 60_000)
})

describe('a box opened again', () => {
  const inPage = ([x1, y1, x2, y2]: readonly number[]) =>
    x1! >= -1e-6 && y1! >= -1e-6 && x2! <= 400 + 1e-6 && y2! <= 500 + 1e-6
  const place = async (
    started: StartedDoc,
    host: HTMLElement,
    text: string,
    at: [number, number],
  ) => {
    await typeNewBox(host, text, at)
    click(host, 'pdf-text-confirm')
    await waitFor(() => !draftBox(host), 'the placed box')
    drag(host, boxWithText(host, text)!, 0, 0)
    return waitFor(() => draftBox(host), 'the box again')
  }
  const left = (box: HTMLElement) => Number.parseFloat(box.style.left)
  const width = (box: HTMLElement) => Number.parseFloat(box.style.width)

  it('moves up as it grows past the bottom, and is saved inside the page', async () => {
    const started = await startDoc(await textPdf())
    const { host, app, press } = mountEditor(started)
    const text = 'note\nline two\nline three\nline four'
    typeInto(await place(started, host, 'note', [40, 470]), text)
    press('done')
    await waitFor(() => app.mode === 'view', 'view mode')
    const [box] = await savedBoxes(started.fake.saved[0]!)
    expect(box!.text).toBe(text)
    expect(inPage(box!.rect)).toBe(true)
    // the text is what decides: all four lines are inside
    expect(box!.rect[3] - box!.rect[1]).toBeGreaterThanOrEqual(4 * 14 * 1.2)
  }, 120_000)

  it('goes on fitting its text, unless its width was set by hand', async () => {
    const started = await startDoc(await textPdf())
    const { host } = mountEditor(started)
    const opened = await place(started, host, 'note', [40, 200])
    const was = width(opened)
    typeInto(opened, 'note and a longer sentence')
    expect(draftBox(host)!.getAttribute('wrap')).toBe('off')
    expect(width(draftBox(host)!)).toBeGreaterThan(was * 3)
    typeInto(draftBox(host)!, 'note')
    drag(host, q(host, 'pdf-text-box-resize')!, 30, 0)
    const set = width(draftBox(host)!)
    click(host, 'pdf-text-confirm')
    await waitFor(() => !draftBox(host), 'the box closed')
    drag(host, boxWithText(host, 'note')!, 0, 0)
    typeInto(await waitFor(() => draftBox(host), 'the box'), 'note and a longer sentence')
    expect(draftBox(host)!.getAttribute('wrap')).toBe('soft')
    expect(width(draftBox(host)!)).toBeCloseTo(set, 3)
  }, 60_000)

  it('stays at the right edge it was moved to until its text needs the room', async () => {
    const started = await startDoc(await textPdf())
    const { host } = mountEditor(started)
    await placeBox(started, host, 'ab')
    drag(host, boxes(host)[0]!, 900, 0)
    const at = left(boxes(host)[0]!)
    drag(host, boxes(host)[0]!, 0, 0)
    const box = await waitFor(() => draftBox(host), 'the box')
    expect(left(box)).toBeCloseTo(at, 3)
    typeInto(box, 'ab with a good deal more text')
    click(host, 'pdf-text-confirm')
    await waitFor(() => !draftBox(host), 'the box closed')
    const d = started.edit.store.getSnapshot().drawings[0]!.input
    if (d.kind !== 'freetext') throw new Error('not a text box')
    expect(inPage(d.rect)).toBe(true)
    expect(d.rect[2] - d.rect[0]).toBeGreaterThan(5 * 14)
  }, 60_000)
})

describe('the hand resting beside the pen', () => {
  const send = (el: Element, type: string, id: number, kind: 'pen' | 'touch', x = 90, y = 90) =>
    act(() => {
      const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
      Object.defineProperties(e, {
        pointerId: { value: id },
        pointerType: { value: kind },
        isPrimary: { value: true },
      })
      el.dispatchEvent(e)
    })
  const PALM = 5
  const PEN = 9

  it('spoils neither a pen tap nor a pen drag, whichever touches first', async () => {
    const started = await startDoc(await textPdf())
    const { host } = mountEditor(started)
    await placeBox(started, host, 'first')
    const catcher = q(host, 'pdf-text-catcher-0')!
    const rect = () => {
      const d = started.edit.store.getSnapshot().drawings[0]!.input
      return d.kind === 'freetext' ? d.rect : []
    }
    // the hand first: a drag of the box, then a tap on empty page
    send(catcher, 'pointerdown', PALM, 'touch', 300, 400)
    const x = rect()[0]!
    const box = boxes(host)[0]!
    send(box, 'pointerdown', PEN, 'pen', 0, 0)
    send(box, 'pointermove', PEN, 'pen', 40, 0)
    send(box, 'pointerup', PEN, 'pen', 40, 0)
    expect(rect()[0]! - x).toBeCloseTo(40 / pageScale(host), 3)
    send(catcher, 'pointerdown', PEN, 'pen', 90, 300)
    send(catcher, 'pointerup', PEN, 'pen', 90, 300)
    await waitFor(() => draftBox(host), 'the box of the pen tap')
    // lifting the hand is not a tap: the box stays open
    send(catcher, 'pointerup', PALM, 'touch', 300, 400)
    await settle()
    expect(draftBox(host)).not.toBeNull()
    act(() => void started.edit.services.undo())
    expect(draftBox(host)).toBeNull()

    // the pen first, the hand put down and taken away by the system before it lifts
    send(catcher, 'pointerdown', PEN, 'pen', 90, 300)
    send(catcher, 'pointerdown', PALM, 'touch', 300, 400)
    send(catcher, 'pointercancel', PALM, 'touch', 300, 400)
    send(catcher, 'pointerup', PEN, 'pen', 90, 300)
    await waitFor(() => draftBox(host), 'the box of the pen tap')
  }, 60_000)
})

describe('page operations while a box is open', () => {
  const pagesSheet = () => document.querySelector('[data-testid="pdf-pages-sheet"]')
  const inDocument = (testId: string) =>
    act(() => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!.click())
  const chooseOrganize = () => {
    inDocument('editor-more-btn')
    inDocument('editor-more-pdfEdit-pages')
  }
  const middle = (r: readonly number[]) => [(r[0]! + r[2]!) / 2, (r[1]! + r[3]!) / 2]

  it('put the box in the document first, so it turns with its page', async () => {
    const started = await startDoc(await textPdf())
    const { host, app, press } = mountEditor(started)
    await typeNewBox(host, 'note', [40, 400])
    chooseOrganize()
    await waitFor(pagesSheet, 'the organizer')
    expect(draftBox(host)).toBeNull()
    expect(pendingTexts(started)).toEqual(['note'])
    const d = started.edit.store.getSnapshot().drawings[0]!.input
    const before = middle(d.kind === 'freetext' ? d.rect : [])
    inDocument('pdf-pages-pick-0')
    inDocument('pdf-pages-rotate')
    expect(started.edit.store.getSnapshot().rotations.get(0)).toBe(90)
    press('done')
    await waitFor(() => app.mode === 'view', 'view mode')
    const [box] = await savedBoxes(started.fake.saved[0]!)
    expect(box!.text).toBe('note')
    expect(middle(box!.rect)[0]).toBeCloseTo(before[0]!, 0)
    expect(middle(box!.rect)[1]).toBeCloseTo(before[1]!, 0)
  }, 120_000)

  it('delete the box with its page, and [Done] saves', async () => {
    const started = await startDoc(await textPdf(2))
    const { host, app, press } = mountEditor(started)
    await typeNewBox(host, 'note', [40, 400])
    chooseOrganize()
    await waitFor(pagesSheet, 'the organizer')
    inDocument('pdf-pages-pick-0')
    inDocument('pdf-pages-delete')
    expect([...started.edit.store.getSnapshot().deleted]).toEqual([0])
    press('done')
    await waitFor(() => app.mode === 'view', 'view mode')
    expect((await PDFDocument.load(started.fake.saved[0]!)).getPageCount()).toBe(1)
    expect(started.toasts.at(-1)).toBe(ko('savedNotice'))
  }, 120_000)

  it('ask before a margin with the box typed in it is removed', async () => {
    const started = await startDoc(await textPdf())
    const { host } = mountEditor(started)
    act(
      () =>
        void started.edit.services.dispatch([
          { op: 'setPageMargin', margin: { pageIndex: 0, side: 'right', amount: 200 } },
        ]),
    )
    await typeNewBox(host, 'margin note', [440, 300])
    chooseOrganize()
    await waitFor(pagesSheet, 'the organizer')
    inDocument('pdf-pages-margin')
    const remove = () =>
      document.querySelector<HTMLButtonElement>('[data-testid="pdf-ink-margin-remove"]')
    await waitFor(() => remove() && !remove()!.disabled, 'Remove margin')
    act(() => remove()!.click())
    await waitFor(
      () => document.querySelector('[data-testid="pdf-ink-margin-remove-message"]'),
      'the question',
    )
    expect(pendingTexts(started)).toEqual(['margin note'])
  }, 60_000)

  it('wait for a text the document cannot take: the organizer stays closed and says why', async () => {
    const started = await startDoc(await textPdf())
    const { host } = mountEditor(started)
    await typeNewBox(host, 'smile 😀')
    chooseOrganize()
    await waitFor(
      () => started.toasts.at(-1) === ko('pdfTextCannotDraw', { chars: '😀' }),
      'the refusal',
    )
    await settle()
    expect(pagesSheet()).toBeNull()
    expect(draftBox(host)?.value).toBe('smile 😀')
    typeInto(draftBox(host)!, 'smile')
    chooseOrganize()
    await waitFor(pagesSheet, 'the organizer')
    expect(pendingTexts(started)).toEqual(['smile'])
  }, 60_000)

  it('made past the organizer leave the box on its place, or take it with its page', async () => {
    const started = await startDoc(await textPdf(2))
    const { edit } = started
    const { host, app, press } = mountEditor(started)
    const rectNow = () => {
      const d = edit.store.getSnapshot().drawings[0]!.input
      if (d.kind !== 'freetext') throw new Error('not a text box')
      return d.rect
    }
    // the same box in the document before the turn and open during it
    await typeNewBox(host, 'note', [40, 400])
    click(host, 'pdf-text-confirm')
    await waitFor(() => pendingTexts(started).length === 1, 'the box')
    act(() => void edit.services.dispatch([{ op: 'rotatePages', pages: [0], dir: 90 }]))
    const turned = rectNow()
    act(() => void edit.store.undo())
    act(() => void edit.store.undo())
    await typeNewBox(host, 'note', [40, 400])
    act(() => void edit.services.dispatch([{ op: 'rotatePages', pages: [0], dir: 90 }]))
    // typing goes on from where the box shows, the start of the line staying where it is
    const { left } = draftBox(host)!.style
    typeInto(draftBox(host)!, 'note and more')
    expect(Number.parseFloat(draftBox(host)!.style.left)).toBeCloseTo(Number.parseFloat(left), 3)
    typeInto(draftBox(host)!, 'note')
    click(host, 'pdf-text-confirm')
    await waitFor(() => pendingTexts(started).length === 1, 'the box')
    rectNow().forEach((v, i) => expect(v).toBeCloseTo(turned[i]!, 0))

    // no box opens on a page about to go, and the one open on it does not hold back the save
    await typeNewBox(host, 'gone with its page', [40, 200])
    act(() => void edit.services.dispatch([{ op: 'deletePage', pageIndex: 0 }]))
    press('done')
    await waitFor(() => app.mode === 'view', 'view mode')
    expect((await PDFDocument.load(started.fake.saved[0]!)).getPageCount()).toBe(1)
  }, 120_000)

  it('leave no way to type on a page about to go', async () => {
    const started = await startDoc(await textPdf(2))
    const { host } = mountEditor(started)
    pressTextTool(host)
    act(() => void started.edit.services.dispatch([{ op: 'deletePage', pageIndex: 0 }]))
    tap(host, 200, 300)
    await waitFor(() => started.toasts.at(-1) === ko('pdfPagesDeletedHint'), 'the notice')
    expect(draftBox(host)).toBeNull()
  }, 60_000)
})

describe('closing with [Save]', () => {
  /** The document in App's session controller, the person answering "save". */
  async function controlled(started: StartedDoc) {
    const { doc, s, state } = started
    const controller = createMobileSessionController({
      confirmUnsavedSwitch: async () => 'save',
      saveCurrentDocument: (current) => doc.save!(current, false),
    })
    await controller.handleExternalOpenIntent({ session: s })
    state.onDirty = (dirty) => controller.markDirty(dirty)
    return controller
  }

  it('closes at once when the open box holds no change', async () => {
    for (const at of [
      [200, 300],
      [60, 95],
    ] as const) {
      const started = await startDoc(await textPdf())
      const { host } = mountEditor(started)
      const controller = await controlled(started)
      pressTextTool(host)
      tap(host, at[0], at[1])
      await waitFor(() => draftBox(host), 'the box')
      expect(controller.getActive()?.dirty).toBe(true)
      await act(async () => expect((await controller.closeActive()).switched).toBe(true))
      expect(started.fake.saved).toHaveLength(0)
    }
  }, 60_000)
})

describe('one Undo too many', () => {
  it('is taken back by Redo, with what was typed', async () => {
    const started = await startDoc(await textPdf())
    const { host, press } = mountEditor(started)
    await placeBox(started, host, 'first')
    await typeNewBox(host, 'a long note')
    press('undo')
    expect(draftBox(host)?.value).toBe('')
    press('undo')
    expect(draftBox(host)).toBeNull()
    // even past the document's own last step
    press('undo')
    expect(pendingTexts(started)).toEqual([])
    press('redo')
    expect(pendingTexts(started)).toEqual(['first'])
    expect(draftBox(host)).toBeNull()
    press('redo')
    expect(draftBox(host)?.value).toBe('')
    press('redo')
    expect(draftBox(host)?.value).toBe('a long note')
    click(host, 'pdf-text-confirm')
    await waitFor(() => pendingTexts(started).length === 2, 'the note')
    expect(pendingTexts(started)).toEqual(['first', 'a long note'])
  }, 60_000)

  it('of a reopened box too, with the tool turned off meanwhile', async () => {
    const started = await startDoc(await textPdf())
    const { host, press } = mountEditor(started, 820)
    await placeBox(started, host, 'abc')
    drag(host, boxes(host)[0]!, 0, 0)
    typeInto(await waitFor(() => draftBox(host), 'the box'), 'abc and more')
    press('undo')
    press('undo')
    expect(draftBox(host)).toBeNull()
    click(host, 'pdf-tool-eraser')
    press('redo')
    expect(draftBox(host)?.value).toBe('abc')
    expect(q(host, 'pdf-text-bar')).not.toBeNull()
    press('redo')
    await settle()
    expect(draftBox(host)?.value).toBe('abc and more')
    expect(pendingTexts(started)).toEqual(['abc'])
  }, 60_000)

  it('is over once the document changed or another box was opened', async () => {
    const started = await startDoc(await textPdf())
    const { edit } = started
    const { host, press } = mountEditor(started)
    const undone = async () => {
      await typeNewBox(host, 'typed')
      press('undo')
      press('undo')
      expect(draftBox(host)).toBeNull()
      expect(edit.services.canRedo()).toBe(true)
    }
    await undone()
    act(() => void edit.services.dispatch([{ op: 'rotatePages', pages: [0], dir: 90 }]))
    expect(edit.services.canRedo()).toBe(false)
    press('redo')
    expect(draftBox(host)).toBeNull()
    await undone()
    tap(host, 100, 200)
    await waitFor(() => draftBox(host), 'another box')
    press('undo')
    expect(draftBox(host)).toBeNull()
    press('redo')
    expect(draftBox(host)).toBeNull()
  }, 60_000)

  const stroke = (color: [number, number, number]): Op => ({
    op: 'addDrawing',
    drawing: { kind: 'ink', pageIndex: 0, color, width: 2, paths: [[10, 10, 20, 20]] },
  })

  it('does not come back in place of strokes written and undone since', async () => {
    const started = await startDoc(await textPdf())
    const { edit } = started
    const { host, press } = mountEditor(started)
    await typeNewBox(host, 'a long note')
    press('undo')
    press('undo')
    expect(draftBox(host)).toBeNull()
    // the AI and others write to the store without the services
    act(() => void edit.services.dispatch([stroke([0, 0, 1])]))
    act(() => void edit.store.dispatch([stroke([1, 0, 0])]))
    press('undo')
    press('undo')
    expect(pendingTexts(started)).toEqual([])
    press('redo')
    expect(draftBox(host)).toBeNull()
    expect(pendingTexts(started)).toEqual(['ink'])
    press('redo')
    expect(pendingTexts(started)).toEqual(['ink', 'ink'])
    expect(edit.services.canRedo()).toBe(false)
  }, 60_000)

  it('still comes back after a step that was refused or taken back, before older redo steps', async () => {
    const started = await startDoc(await textPdf())
    const { edit } = started
    const { host, press } = mountEditor(started)
    await placeBox(started, host, 'first')
    press('undo')
    await typeNewBox(host, 'typed')
    press('undo')
    press('undo')
    expect(draftBox(host)).toBeNull()
    act(() => {
      edit.services.dispatch([])
      const none = edit.services.dispatch([{ op: 'rotatePages', pages: [99], dir: 90 }])
      expect(none.failures).toHaveLength(1)
      edit.services.dispatch([stroke([0, 0, 1])], { coalesceKey: 'erase' })
      edit.services.dispatch([stroke([1, 0, 0])], { coalesceKey: 'erase' })
    })
    expect(pendingTexts(started)).toEqual(['ink', 'ink'])
    act(() => void edit.services.takeBack('erase'))
    expect(pendingTexts(started)).toEqual([])
    press('redo')
    expect(draftBox(host)?.value).toBe('')
    press('undo')
    expect(draftBox(host)).toBeNull()
    act(() => void edit.store.redo())
    expect(pendingTexts(started)).toEqual(['first'])
  }, 60_000)
})

describe('giving up a change the document cannot take', () => {
  it('is offered by the refusal, touches nothing in the document, and Redo takes it back', async () => {
    const started = await startDoc(await textPdf())
    const { edit, state } = started
    const { host, press } = mountEditor(started)
    recorder.engine.validateTextEdits = async (_bytes, list) =>
      list.map(() => ({ reason: 'not found' }) as never)
    pressTextTool(host)
    tap(host, 60, 95)
    const box = await waitFor(() => draftBox(host), 'the edit box')
    await settle()
    for (const text of [
      'Hello there World',
      'Hello there big World',
      'Hello there big wide World',
    ]) {
      typeInto(box, text)
    }
    await systemBack()
    await waitFor(() => state.shown?.message === ko('pdfTextNoMatch'), 'the refusal')
    // refused again and again, it is never dropped by itself
    await systemBack()
    await settle()
    expect(draftBox(host)?.value).toBe('Hello there big wide World')

    expect(state.shown?.action?.label).toBe(ko('pdfTextDiscard'))
    act(() => state.shown!.action!.onPress())
    expect(draftBox(host)).toBeNull()
    expect(edit.store.hasEdits()).toBe(false)
    expect(state.dirty).toBe(false)
    expect(state.shown).toBeNull()

    press('redo')
    expect(draftBox(host)?.value).toBe('Hello there big wide World')
    press('undo')
    expect(draftBox(host)?.value).toBe('Hello there big World')
  }, 60_000)

  it('leaves the document closable', async () => {
    const started = await startDoc(await textPdf())
    const { host, app, press } = mountEditor(started)
    await placeBox(started, host, 'first')
    await typeNewBox(host, 'smile 😀')
    press('done')
    await waitFor(() => app.done === 1, '[Done]')
    expect(app.mode).toBe('edit')
    act(() => started.state.shown!.action!.onPress())
    press('done')
    await waitFor(() => app.mode === 'view', 'view mode')
    expect((await savedBoxes(started.fake.saved[0]!)).map((b) => b.text)).toEqual(['first'])
  }, 120_000)

  it('is said to the person the way the rest of the screen speaks', () => {
    // these two address the reader informally everywhere else
    expect(translateMobile('es', 'pdfTextFailed')).toContain('Lo que escribiste')
    expect(translateMobile('es', 'pdfTextFailed')).toContain('inténtalo')
    expect(translateMobile('nl', 'pdfTextFailed')).not.toMatch(/\bu\b/)
  })
})

describe('without a pointer', () => {
  const key = (el: Element, name: string) =>
    act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })))
  const clickCount = (el: Element, detail: number) =>
    act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail })))

  it('a box opens by a click or Enter, and arrow keys set its width', async () => {
    const started = await startDoc(await textPdf())
    const { host } = mountEditor(started)
    await placeBox(started, host, 'abc')
    const box = () => boxes(host)[0]!
    expect(box().tabIndex).toBe(0)
    // the click that follows a tap has a count: the tap has opened the box already
    clickCount(box(), 1)
    expect(draftBox(host)).toBeNull()
    clickCount(box(), 0)
    expect(draftBox(host)?.value).toBe('abc')
    act(() => void started.edit.services.undo())
    expect(draftBox(host)).toBeNull()
    key(box(), 'Enter')
    expect(draftBox(host)?.value).toBe('abc')
    const handle = q(host, 'pdf-text-box-resize')!
    const width = Number(handle.getAttribute('aria-valuenow'))
    key(handle, 'ArrowRight')
    expect(Number(handle.getAttribute('aria-valuenow'))).toBe(width + 10)
    // every press is a step
    key(handle, 'ArrowRight')
    act(() => void started.edit.services.undo())
    expect(Number(handle.getAttribute('aria-valuenow'))).toBe(width + 10)
    expect(Number(handle.getAttribute('aria-valuemax'))).toBe(360)
  }, 60_000)
})

describe('a recovery copy', () => {
  it('holds the box being typed in, which stays open', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    const started = await startDoc(await textPdf())
    const { doc, s, fake } = started
    const { host } = mountEditor(started)
    const copy = () => act(async () => doc.writeRecovery!(docState(s)))
    // an empty box is nothing to keep
    pressTextTool(host)
    tap(host, 200, 300)
    await waitFor(() => draftBox(host), 'the new box')
    await copy()
    expect(fake.copies).toHaveLength(0)

    typeInto(draftBox(host)!, '아직 쓰는 중 😀')
    await copy()
    expect(fake.copies).toHaveLength(1)
    expect((await savedBoxes(fake.copies[0]!)).map((b) => b.text)).toEqual(['아직 쓰는 중 ?'])
    expect(draftBox(host)?.value).toBe('아직 쓰는 중 😀')
    expect(started.edit.store.hasEdits()).toBe(false)
    // nothing new typed: no second copy; more typed: a new one
    await copy()
    expect(fake.copies).toHaveLength(1)
    typeInto(draftBox(host)!, '아직 쓰는 중!')
    await copy()
    expect((await savedBoxes(fake.copies[1]!)).map((b) => b.text)).toEqual(['아직 쓰는 중!'])
  }, 60_000)
})
