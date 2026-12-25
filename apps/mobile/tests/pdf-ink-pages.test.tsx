// Page margins and note pages of the mobile handwriting tools (T17, spec S11, S13 "margins",
// "note pages", S16 3·4): [⋯] → Organize pages → Add margin (side, scope, three widths; rotated
// pages grow on the side they are shown on), the unsaved preview (a bigger page box), the saved
// record that lets "Remove margin" work after reopening, the question listing what lies in the
// margin (deleted with the margin as one undo step), no removal where another app changed the
// box, the three note papers, the unsaved note page shown in its place and written on before
// the save (decided 2026-12-21), and the block while redaction marks are pending.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  StandardFonts,
} from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import {
  growPageMargin,
  MARGIN_STEPS as MAIN_MARGIN_STEPS,
  marginAmountForStep as mainMarginAmount,
} from '../../pdf/src/main/page-margin'
import { geomDispSize, pdfToView } from '../../pdf/src/shared/page-geom'
import { savedAnnotsInUse } from '../../pdf/src/renderer/edit-state'
import type { Op } from '../../pdf/src/renderer/edit-ops'
import type { SavedPageAnnots } from '../../pdf/src/shared/saved-annots'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import {
  emptyEditSnapshot,
  startPdfEditDocument,
  type EditSnapshot,
  type PdfEditDocument,
} from '../src/renderer/editors/pdf/edit'
import { createPdfEditStore } from '../src/renderer/editors/pdf/edit/editStore'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import {
  countedKinds,
  growMarginOps,
  MARGIN_STEPS,
  marginAmountForStep,
  marginBaseGeom,
  marginRemovalKind,
  marginTargetPages,
  NOTE_PAPER_KEY,
  originalVisibleBox,
  pageBoxOf,
  planMarginGrow,
  planMarginRemoval,
  type PageMarginFacts,
} from '../src/renderer/editors/pdf/features/ink/pageTools/marginPlan'
import { loadSavedMargins } from '../src/renderer/editors/pdf/features/ink/pageTools/marginFacts'
import { ZoomPicture } from '../src/renderer/editors/pdf/features/ink/zoom/ZoomPicture'
import { anchorVisiblePage } from '../src/renderer/editors/pdf/features/pages/pageOps'
import { pdfPageGeom, type PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import {
  filePageCss,
  grownPageGeom,
  growthOf,
  pendingGrowth,
  shownEdge,
} from '../src/renderer/editors/pdf/view/pageGrowth'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { translateMobile, type MobileStringKey } from '../src/renderer/i18n/strings'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))
const tk = (key: MobileStringKey, params?: Record<string, string | number>) =>
  translateMobile('ko', key, params)

// ── fixtures ────────────────────────────────────────────────────────────────

async function textPdf(pages: string[], size: [number, number] = [400, 500]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const text of pages) doc.addPage(size).drawText(text, { x: 40, y: 100, size: 14, font })
  return doc.save({ useObjectStreams: false })
}

/** Two 400×500 pages; the first grown on the right by 200 points with things in its margin. */
async function grownPdf(
  opts: {
    ink?: boolean
    stamp?: boolean
    link?: boolean
    widget?: boolean
    changeBox?: boolean
  } = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await textPdf(['A', 'B']))
  const page = doc.getPage(0)
  growPageMargin(page, 'right', 200)
  const annots: PDFRef[] = []
  if (opts.ink) {
    annots.push(
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Ink',
          Rect: [480, 300, 520, 340],
          InkList: [[490, 310, 500, 330, 510, 320]],
          C: [0, 0, 1],
          BS: { W: 2 },
          F: 4,
        }),
      ),
    )
  }
  if (opts.stamp) {
    annots.push(
      doc.context.register(
        doc.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [450, 100, 550, 150], F: 4 }),
      ),
    )
  }
  if (opts.link) {
    annots.push(
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [460, 200, 540, 220],
          Border: [0, 0, 0],
          A: { S: 'URI', URI: PDFString.of('https://example.com/') },
        }),
      ),
    )
  }
  if (opts.widget) {
    annots.push(
      doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Widget',
          FT: 'Sig',
          T: PDFString.of('Signature1'),
          Rect: [450, 300, 550, 340],
          F: 4,
        }),
      ),
    )
  }
  if (annots.length) page.node.set(PDFName.of('Annots'), doc.context.obj(annots))
  if (opts.changeBox) page.node.set(PDFName.of('MediaBox'), doc.context.obj([0, 0, 650, 500]))
  return doc.save({ useObjectStreams: false })
}

async function pageBoxes(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  return doc.getPages().map((p) => {
    const box = p.node.lookup(PDFName.of('MediaBox'), PDFArray)
    const annots = p.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
    const subtypes: string[] = []
    for (let i = 0; i < (annots?.size() ?? 0); i++) {
      const a = annots!.lookup(i, PDFDict)
      subtypes.push(a.lookup(PDFName.of('Subtype'), PDFName).decodeText())
    }
    return {
      mediaBox: box.asArray().map((n) => (n as PDFNumber).asNumber()),
      original: p.node.get(PDFName.of('GenOfficeOriginalBox')) !== undefined,
      subtypes,
    }
  })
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

function fakeClient(fileBytes: Uint8Array) {
  const saved: Uint8Array[] = []
  const client = {
    readFileBytes: async () => ({ bytesBase64: toBase64(fileBytes) }),
    saveFileBytes: async (_sessionId: string, bytesBase64: string) => {
      saved.push(fromBase64(bytesBase64))
      return {}
    },
    saveAsFileBytes: async () => session(),
    recoveryWrite: async () => ({ ok: true }),
    recoveryDiscard: async () => ({ ok: true }),
    shareFile: async () => ({ ok: true }),
  } as unknown as MobileClient
  return { client, saved }
}

const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []

async function startDoc(bytes: Uint8Array) {
  const fake = fakeClient(bytes)
  const toasts: string[] = []
  const host: EditorHost = {
    client: fake.client,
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
  const doc = startPdfEditDocument(host, model, { session: session(), unlockProbe: pcUnlockProbe })
  docs.push(doc)
  return { doc, edit: doc.editSession, fake, toasts }
}

const roots: { root: Root; host: HTMLElement }[] = []

function mountWorkspace(doc: PdfEditDocument): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  const Workspace = doc.Workspace
  function Harness() {
    const [mode, setMode] = useState<'view' | 'edit'>('edit')
    return (
      <MobileLocaleProvider lang="ko">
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
          canEdit
          lang="ko"
          theme="light"
        />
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

async function settle(until: () => boolean, rounds = 300) {
  for (let i = 0; i < rounds && !until(); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5))
    })
  }
  expect(until()).toBe(true)
}

/** Original page indices of the shown pages, top to bottom. */
function shownPages(): string[] {
  return [...document.querySelectorAll<HTMLElement>('.m-pdf-page')]
    .sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top))
    .map((p) => p.dataset.page!)
}

const pageEl = (page: number) =>
  document.querySelector<HTMLElement>(`.m-pdf-page[data-page="${page}"]`)!

function insertNote(paper: 'blank' | 'lined' | 'grid') {
  openOrganizer()
  click('pdf-pages-note')
  click(`pdf-ink-note-paper-${paper}`)
  click('pdf-ink-note-insert')
}

/** Presses a bar entry, unfolding the phone bar when it is in the folded row. */
function pressTool(testId: string) {
  if (!q(testId)) click('pdf-ink-expand')
  click(testId)
}

/** Turns the pen on with slot `index`. */
const choosePreset = (index: number) => pressTool(`pdf-ink-preset-${index}`)

/** `n` steps from `a` to `b`, both ends included. */
function line(a: [number, number], b: [number, number], n = 20): [number, number][] {
  return Array.from({ length: n + 1 }, (_, i): [number, number] => [
    a[0] + ((b[0] - a[0]) * i) / n,
    a[1] + ((b[1] - a[1]) * i) / n,
  ])
}

/** A pen press through `points`; `sideButton` holds the pen's eraser button the whole time. */
function penStroke(el: Element, points: [number, number][], sideButton = false, id = 7) {
  const send = (type: string, [x, y]: [number, number]) =>
    act(() => {
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: id,
          pointerType: 'pen',
          clientX: x,
          clientY: y,
          pressure: 0.5,
          button: type === 'pointermove' ? -1 : sideButton ? 2 : 0,
          buttons: type === 'pointerup' ? 0 : sideButton ? 2 : 1,
        }),
      )
    })
  send('pointerdown', points[0]!)
  for (const p of points.slice(1)) send('pointermove', p)
  send('pointerup', points.at(-1)!)
}

/** The pen layers paint on 2D canvases: give those a context that does nothing. */
function inkCanvases() {
  const noop = new Proxy({}, { get: (_t, key) => (key === 'canvas' ? undefined : () => {}) })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return this.classList.contains('m-pdf-ink-canvas') ? noop : null
  } as never)
}

function pageBoxSize(host: HTMLElement, page: number) {
  const el = host.querySelector<HTMLElement>(`.m-pdf-page[data-page="${page}"]`)!
  return { width: parseFloat(el.style.width), height: parseFloat(el.style.height) }
}

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setEngineAssetLoader(async (asset) => {
    if (asset === 'pdfium.wasm') {
      return new Uint8Array(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
    }
    if (asset === 'hb-subset.wasm') {
      return new Uint8Array(readFileSync(mobileRequire.resolve('harfbuzzjs/hb-subset.wasm')))
    }
    throw new Error(`asset not used by these tests: ${asset}`)
  })
  if (!Element.prototype.setPointerCapture) Element.prototype.setPointerCapture = () => {}
})

afterAll(() => {
  setEngineAssetLoader(null)
  setSharedPdfEngine(null)
})

beforeEach(() => {
  setSharedPdfEngine(createInThreadPdfEngine())
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
  window.localStorage.removeItem(NOTE_PAPER_KEY)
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

// ── the plan (no screen) ────────────────────────────────────────────────────

/** A page of the file, `width` × 500 points, its margin included */
const fileGeom = (width: number) => ({ pw: width, ph: 500, rot: 0, x0: 0, y0: 0, userUnit: 1 })

const store = (pages: number) =>
  createPdfEditStore({
    context: (s) => ({
      readOnly: false,
      pageCount: pages + s.blankPages.length,
      deleted: s.deleted,
      claimedImages: new Set(),
      fieldNames: new Set(),
      radioGroups: new Set(),
      savedAnnotsInUse: savedAnnotsInUse(s),
    }),
  })

describe('margin widths and the grown page geometry', () => {
  it('computes the same widths as the save code (page-margin.ts)', () => {
    expect([...MARGIN_STEPS]).toEqual([...MAIN_MARGIN_STEPS])
    for (const step of MARGIN_STEPS) {
      for (const width of [400, 595.28, 0.01, 30000])
        expect(marginAmountForStep(step, width)).toBe(mainMarginAmount(step, width))
    }
  })

  it('grows the box the save grows, on the shown side, keeping every point in place', async () => {
    for (const rot of [0, 90, 180, 270] as const) {
      for (const side of ['right', 'bottom'] as const) {
        const doc = await PDFDocument.create()
        const page = doc.addPage([400, 500])
        page.setMediaBox(10, 20, 400, 500)
        page.setRotation({ type: 'degrees', angle: rot } as never)
        growPageMargin(page, side, 50)
        const grownBox = page.node
          .lookup(PDFName.of('MediaBox'), PDFArray)
          .asArray()
          .map((n) => (n as PDFNumber).asNumber())
        const geom = { pw: 400, ph: 500, rot, x0: 10, y0: 20, userUnit: 1 }
        const grown = grownPageGeom(geom, { side, amount: 50 })
        expect(
          [grown.x0, grown.y0, grown.x0! + grown.pw, grown.y0! + grown.ph],
          `${rot} ${side}`,
        ).toEqual(grownBox)
        // the original content keeps its place on screen
        expect(pdfToView(grown, 100, 200)).toEqual(pdfToView(geom, 100, 200))
        // the shown width (right) or height (bottom) is the one that grew
        const was = geomDispSize(geom)
        const now = geomDispSize(grown)
        expect(now).toEqual(
          side === 'right'
            ? { width: was.width + 50, height: was.height }
            : { width: was.width, height: was.height + 50 },
        )
      }
    }
  })

  it('a margin keeps its page edge through every turn, and the save grows the same box', async () => {
    const geomAt = (rot: number) => ({ pw: 400, ph: 500, rot, x0: 10, y0: 20, userUnit: 1 })
    for (const at of [0, 90, 180, 270]) {
      for (const side of ['right', 'bottom'] as const) {
        const edge = shownEdge(at, side)
        const inMargin = pageBoxOf(grownPageGeom(geomAt(at), { side, amount: 50, edge }))
        for (const later of [0, 90, 180, 270]) {
          const shown = grownPageGeom(geomAt(at + later), { side, amount: 50, edge })
          expect(pageBoxOf(shown), `${at}+${later} ${side}`).toEqual(inMargin)
          // the file's picture keeps every point where the page's own geometry puts it
          const file = filePageCss(shown, geomAt(at + later), 2)
          const [ax, ay] = pdfToView(geomAt(at + later), 100, 200)
          const [bx, by] = pdfToView(shown, 100, 200)
          expect([file.left + ax * 2, file.top + ay * 2]).toEqual([bx * 2, by * 2])
          // the save, after the request's rotation
          const doc = await PDFDocument.create()
          const page = doc.addPage([400, 500])
          page.setMediaBox(10, 20, 400, 500)
          page.setRotation(degrees((at + later) % 360))
          growPageMargin(page, side, 50, edge)
          const { x, y, width, height } = page.getMediaBox()
          expect([x, y, x + width, y + height]).toEqual(inMargin)
        }
      }
    }
  })

  it('shows a page whose saved margin goes at the size it goes back to', () => {
    const file = { pw: 1200, ph: 1000, rot: 0, x0: -200, y0: 0, userUnit: 2 }
    const removal = growthOf({ pageIndex: 0, remove: true, originalBox: [0, 0, 400, 500] })
    const shown = grownPageGeom(file, removal)
    expect(shown).toEqual({ pw: 800, ph: 1000, rot: 0, x0: 0, y0: 0, userUnit: 2 })
    // the margin was on the left: the file's picture starts before the page
    expect(filePageCss(shown, file, 1)).toEqual({ left: -400, top: 0, width: 1200, height: 1000 })
    // with a new one in its place
    const replaced = growthOf({
      pageIndex: 0,
      side: 'bottom',
      amount: 100,
      edge: 'y1',
      removeSaved: true,
      originalBox: [0, 0, 400, 500],
    })
    expect(pageBoxOf(grownPageGeom(file, replaced))).toEqual([0, -100, 400, 500])
  })

  it('keeps only pending grows for the preview', () => {
    expect(pendingGrowth(undefined)).toBeUndefined()
    expect(
      pendingGrowth(
        new Map([
          [0, { pageIndex: 0, side: 'right' as const, amount: 40 }],
          [1, { pageIndex: 1, remove: true as const }],
        ]),
      ),
    ).toEqual(new Map([[0, { side: 'right', amount: 40 }]]))
  })
})

describe('margin ops', () => {
  const geomOf = (rotations: Map<number, number>) => (p: number) => ({
    pw: 400,
    ph: 500,
    rot: rotations.get(p) ?? 0,
    x0: 0,
    y0: 0,
    userUnit: 1,
  })

  it('grows the current page or every page of the document, leaving blank pages out', () => {
    expect(marginTargetPages('current', 1, [0, 1, 2], 3)).toEqual([1])
    expect(marginTargetPages('all', 1, [2, 0, 3], 3)).toEqual([2, 0])
    expect(marginTargetPages('current', 3, [0, 3], 3)).toEqual([])
    expect(marginTargetPages('current', null, [0], 1)).toEqual([])
    expect(growMarginOps([0, 1], 'bottom', 0.25, geomOf(new Map()))).toEqual([
      { op: 'setPageMargin', margin: { pageIndex: 0, side: 'bottom', amount: 100, edge: 'y1' } },
      { op: 'setPageMargin', margin: { pageIndex: 1, side: 'bottom', amount: 100, edge: 'y1' } },
    ])
  })

  it('takes the shown size of a turned page (its pending rotation)', () => {
    // 500 wide as shown, right and bottom alike
    for (const [side, edge] of [
      ['right', 'y2'],
      ['bottom', 'x2'],
    ] as const)
      expect(growMarginOps([0], side, 0.5, geomOf(new Map([[0, 90]])))).toEqual([
        { op: 'setPageMargin', margin: { pageIndex: 0, side, amount: 250, edge } },
      ])
  })

  const facts = (saved: SavedPageAnnots | null, extra: Partial<PageMarginFacts> = {}) =>
    ({ saved, markups: [], notes: [], ...extra }) as PageMarginFacts

  const savedPage = (over: Partial<SavedPageAnnots> = {}): SavedPageAnnots => ({
    pageIndex: 0,
    annots: [],
    originalBox: { mediaBox: [0, 0, 400, 500], cropBox: null, expanded: [0, 0, 600, 500] },
    marginBoxChanged: false,
    marginAnnots: [],
    ...over,
  })

  it('takes back an unsaved grow with the drawings left in its margin', () => {
    const s = store(2)
    s.dispatch([{ op: 'setPageMargin', margin: { pageIndex: 0, side: 'right', amount: 200 } }])
    s.dispatch([
      {
        op: 'addDrawing',
        drawing: {
          kind: 'ink',
          pageIndex: 0,
          color: [0, 0, 0],
          width: 2,
          paths: [[450, 100, 470, 120]],
        },
      },
      {
        op: 'addDrawing',
        drawing: { kind: 'rect', pageIndex: 0, color: [0, 0, 0], width: 1, rect: [10, 10, 50, 50] },
      },
      {
        op: 'addDrawing',
        drawing: { kind: 'note', pageIndex: 0, color: [1, 1, 0], at: [500, 300], contents: 'x' },
      },
    ])
    const edits = s.getSnapshot()
    const [inMargin, onPage, note] = edits.drawings
    const plan = planMarginRemoval(
      [0, 1],
      edits,
      () => facts(null),
      () => fileGeom(400),
    )
    expect(plan.pages).toEqual([0])
    expect(plan.ops).toEqual([
      { op: 'removeDrawing', id: inMargin!.id },
      { op: 'removeDrawing', id: note!.id },
      { op: 'clearPageMargin', pageIndex: 0 },
    ])
    expect(onPage).toBeDefined()
    expect([...plan.counts]).toEqual([
      ['pen', 1],
      ['note', 1],
    ])
    // one undo step brings the margin and its drawings back
    s.dispatch([...plan.ops])
    expect(s.getSnapshot().margins?.size ?? 0).toBe(0)
    expect(s.getSnapshot().drawings).toHaveLength(1)
    s.undo()
    expect(s.getSnapshot().margins?.get(0)).toEqual({ pageIndex: 0, side: 'right', amount: 200 })
    expect(s.getSnapshot().drawings).toHaveLength(3)
  })

  it('removes a saved margin with the saved annotations in it; others block it', () => {
    const edits: EditSnapshot = emptyEditSnapshot()
    const ink = {
      type: 'ink' as const,
      pageIndex: 0,
      objNum: 12,
      rect: [480, 300, 520, 340] as [number, number, number, number],
      hasReplies: false,
      signature: false,
      paths: [[490, 310, 510, 320]],
      color: [0, 0, 1] as [number, number, number],
      width: 2,
      tool: 'ballpoint' as const,
      ours: false,
      inkHighlight: false,
    }
    const note = {
      pageIndex: 0,
      objNum: 13,
      type: 'note' as const,
      rect: [500, 400, 520, 420] as [number, number, number, number],
      color: null,
      author: '',
      contents: 'hello',
      timeMs: null,
      inReplyTo: null,
    }
    const read = savedPage({
      annots: [ink],
      marginAnnots: [
        { objNum: 12, subtype: 'Ink', rect: ink.rect },
        { objNum: 13, subtype: 'Text', rect: note.rect },
      ],
    })
    const plan = planMarginRemoval(
      [0],
      edits,
      () => facts(read, { notes: [note] }),
      () => fileGeom(600),
    )
    expect(plan.ops).toEqual([
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 12, type: 'ink', rect: [480, 300, 520, 340] },
      },
      { op: 'deleteSavedAnnot', annot: note },
      {
        op: 'setPageMargin',
        margin: { pageIndex: 0, remove: true, originalBox: [0, 0, 400, 500] },
      },
    ])
    expect([...plan.counts]).toEqual([
      ['pen', 1],
      ['note', 1],
    ])
    expect(plan.blocked.size).toBe(0)

    // a picture signature, a link, another app's annotation and a pen the edit read did not
    // list go with the margin too (spec S11), in one batch: one undo step
    const others = savedPage({
      marginAnnots: [
        { objNum: 20, subtype: 'Stamp', rect: [450, 100, 550, 150] },
        { objNum: 21, subtype: 'Link', rect: [460, 200, 540, 220] },
        { objNum: 22, subtype: 'FileAttachment', rect: [470, 230, 490, 250] },
        { objNum: 23, subtype: 'Ink', rect: [480, 260, 500, 280] },
      ],
    })
    const taken = planMarginRemoval(
      [0],
      edits,
      () => facts(others),
      () => fileGeom(600),
    )
    expect(taken.ops).toEqual([
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 20, type: 'stamp', rect: [450, 100, 550, 150] },
      },
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 21, type: 'link', rect: [460, 200, 540, 220] },
      },
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 22, type: 'fileattachment', rect: [470, 230, 490, 250] },
      },
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 23, type: 'ink', rect: [480, 260, 500, 280] },
      },
      {
        op: 'setPageMargin',
        margin: { pageIndex: 0, remove: true, originalBox: [0, 0, 400, 500] },
      },
    ])
    expect(countedKinds(taken.counts)).toEqual([
      { kind: 'pen', n: 1 },
      { kind: 'signature', n: 1 },
      { kind: 'link', n: 1 },
      { kind: 'other', n: 1 },
    ])
    expect(taken.blocked.size).toBe(0)
    const s = store(1)
    s.dispatch([...taken.ops])
    expect(s.getSnapshot().annotDeletes.map((d) => d.annot.type)).toEqual([
      'stamp',
      'link',
      'fileattachment',
      'ink',
    ])
    expect(s.getSnapshot().margins?.get(0)).toEqual({
      pageIndex: 0,
      remove: true,
      originalBox: [0, 0, 400, 500],
    })
    s.undo()
    expect(s.getSnapshot().annotDeletes).toEqual([])
    expect(s.getSnapshot().margins?.size ?? 0).toBe(0)

    // a form field (a signature field too) is not an annotation the save deletes, and an
    // annotation without an object number cannot be addressed: the margin stays
    const blocked = planMarginRemoval(
      [0],
      edits,
      () =>
        facts(
          savedPage({
            marginAnnots: [
              { objNum: 20, subtype: 'Stamp', rect: [450, 100, 550, 150] },
              { objNum: 30, subtype: 'Widget', rect: [450, 300, 550, 340] },
              { objNum: null, subtype: 'Stamp', rect: [450, 400, 550, 440] },
            ],
          }),
        ),
      () => fileGeom(600),
    )
    expect(countedKinds(blocked.blocked)).toEqual([
      { kind: 'signature', n: 1 },
      { kind: 'formField', n: 1 },
    ])
  })

  it('does not offer removal where another app changed the box, or twice', () => {
    const read: SavedPageAnnots = {
      pageIndex: 0,
      annots: [],
      originalBox: { mediaBox: [0, 0, 400, 500], cropBox: null, expanded: [0, 0, 600, 500] },
      marginBoxChanged: true,
      marginAnnots: [],
    }
    expect(marginRemovalKind(0, emptyEditSnapshot(), read)).toBeNull()
    expect(
      planMarginRemoval(
        [0],
        emptyEditSnapshot(),
        () => facts(read),
        () => fileGeom(650),
      ).ops,
    ).toEqual([])
    const pendingRemove = {
      ...emptyEditSnapshot(),
      margins: new Map([[0, { pageIndex: 0, remove: true as const }]]),
    }
    expect(marginRemovalKind(0, pendingRemove, { ...read, marginBoxChanged: false })).toBeNull()
  })

  it('counts what this session put in the margin: moved saved marks, highlights, texts, check marks', () => {
    const quad = (x1: number, x2: number) => [x1, 50, x2, 50, x1, 30, x2, 30]
    const annot = {
      pageIndex: 0,
      objNum: 12,
      type: 'ink' as const,
      rect: [90, 90, 130, 130] as [number, number, number, number],
    }
    const put: Op[] = [
      { op: 'moveSavedAnnot', annot, dx: 380, dy: 0 },
      {
        op: 'moveSavedAnnot',
        annot: { ...annot, objNum: 13, type: 'freetext', contents: 'x' },
        dx: 5,
        dy: 0,
      },
      {
        op: 'addMarkup',
        markup: { type: 'highlight', pageIndex: 0, color: [1, 1, 0], quads: [quad(450, 550)] },
      },
      {
        op: 'addMarkup',
        markup: { type: 'highlight', pageIndex: 0, color: [1, 1, 0], quads: [quad(50, 150)] },
      },
      {
        op: 'addTextInsert',
        input: { pageIndex: 0, origin: [450, 300], text: 'x', fontSize: 12, color: [0, 0, 0] },
      },
      {
        op: 'addImageEdit',
        input: {
          kind: 'insertImage',
          pageIndex: 0,
          image: 'AAA',
          rect: [500, 200, 520, 220],
          layer: 'front',
        },
      },
    ]
    // a margin of this session, and one the file has
    const marginSet: Op = {
      op: 'setPageMargin',
      margin: { pageIndex: 0, side: 'right', amount: 200, edge: 'x2' },
    }
    for (const [start, read, last] of [
      [[marginSet], null, 'clearPageMargin'],
      [[], savedPage(), 'setPageMargin'],
    ] as const) {
      const s = store(1)
      if (start.length > 0) s.dispatch([...start])
      expect(s.dispatch(put).failures).toEqual([])
      const plan = planMarginRemoval(
        [0],
        s.getSnapshot(),
        () => facts(read),
        () => fileGeom(read ? 600 : 400),
      )
      expect(plan.ops.map((o) => o.op)).toEqual([
        'clearSavedAnnotMove',
        'deleteSavedAnnot',
        'removeMarkup',
        'removeTextInsert',
        'removeImageEdit',
        last,
      ])
      expect(countedKinds(plan.counts)).toEqual([
        { kind: 'pen', n: 1 },
        { kind: 'highlighter', n: 1 },
        { kind: 'textBox', n: 1 },
        { kind: 'other', n: 1 },
      ])
      expect(s.dispatch([...plan.ops]).failures).toEqual([])
      const left = s.getSnapshot()
      expect(left.markups).toHaveLength(1)
      expect(left.annotMoves!.map((m) => m.annot.objNum)).toEqual([13])
      expect(left.annotDeletes.map((d) => d.annot.objNum)).toEqual([12])
    }
  })

  it('leaves a stroke at the rim of the paper alone: only what the margin held goes', () => {
    const s = store(1)
    s.dispatch([
      {
        op: 'setPageMargin',
        margin: { pageIndex: 0, side: 'right', amount: 200, edge: 'x2' },
      },
      {
        op: 'addDrawing',
        drawing: { kind: 'ink', pageIndex: 0, color: [0, 0, 0], width: 4, paths: [[1, 9, 1, 90]] },
      },
    ])
    const plan = planMarginRemoval(
      [0],
      s.getSnapshot(),
      () => facts(null),
      () => fileGeom(400),
    )
    expect(plan.ops.map((o) => o.op)).toEqual(['clearPageMargin'])
    // a wider margin on the same side takes nothing away either
    const wider = planMarginGrow([0], 'right', 1, s.getSnapshot(), geomOf(new Map()))
    expect(wider.ops.map((o) => o.op)).toEqual(['setPageMargin'])
  })

  const penAt = (paths: number[][], over: object = {}): Op => ({
    op: 'addDrawing',
    drawing: { kind: 'ink', pageIndex: 0, color: [0, 0, 0], width: 4, paths, ...over } as never,
  })
  /** A saved ink of `paths`; /Rect reaches a little past the strokes, as the save writes it */
  const savedInk = (objNum: number, paths: number[][], over: object = {}) => {
    const xs = paths.flatMap((p) => p.filter((_, i) => i % 2 === 0))
    const ys = paths.flatMap((p) => p.filter((_, i) => i % 2 === 1))
    return {
      type: 'ink' as const,
      pageIndex: 0,
      objNum,
      rect: [Math.min(...xs) - 3, Math.min(...ys) - 3, Math.max(...xs) + 3, Math.max(...ys) + 3],
      hasReplies: false,
      signature: false,
      paths,
      color: [0, 0, 1],
      width: 4,
      tool: 'ballpoint' as const,
      ours: true,
      inkHighlight: false,
      ...over,
    } as SavedPageAnnots['annots'][number]
  }
  const savedWith = (...annots: SavedPageAnnots['annots']) =>
    savedPage({
      annots,
      marginAnnots: annots.map((a) => ({ objNum: a.objNum, subtype: 'Ink', rect: a.rect })),
    })
  const removal = (s: ReturnType<typeof store>, read: SavedPageAnnots | null) =>
    planMarginRemoval(
      [0],
      s.getSnapshot(),
      () => facts(read),
      () => fileGeom(read ? 600 : 400),
    )

  it('takes only the strokes of a joined ink that lie in the margin, and counts those', () => {
    const paths = [
      [300, 100, 330, 100],
      // over the old edge: a part stays visible, so it stays
      [380, 100, 420, 100],
      [410, 100, 440, 100],
      [450, 100, 480, 100],
    ]
    const s = store(1)
    const saved = savedInk(12, paths, { authorRaw: 'me' })
    const plan = removal(s, savedWith(saved))
    expect([...plan.counts]).toEqual([['pen', 2]])
    expect(plan.redrawsOthers).toBe(false)
    expect(s.dispatch([...plan.ops]).failures).toEqual([])
    const left = s.getSnapshot()
    expect(left.annotDeletes).toHaveLength(1)
    expect(left.drawings.map((d) => d.input)).toMatchObject([
      {
        kind: 'ink',
        paths: paths.slice(0, 2),
        authorRaw: 'me',
        replaces: left.annotDeletes[0]!.replaceKey,
      },
    ])
    s.undo()
    expect(s.getSnapshot().annotDeletes).toEqual([])
    expect(s.getSnapshot().drawings).toEqual([])

    // moved by this session: judged and written again where it shows
    const annot = { pageIndex: 0, objNum: 12, type: 'ink' as const, rect: saved.rect }
    s.dispatch([{ op: 'moveSavedAnnot', annot, dx: 50, dy: 7 }])
    const moved = removal(s, savedWith(saved))
    expect(moved.ops.map((o) => o.op)).toEqual([
      'clearSavedAnnotMove',
      'rewriteSavedAnnot',
      'setPageMargin',
    ])
    expect([...moved.counts]).toEqual([['pen', 3]])
    expect(s.dispatch([...moved.ops]).failures).toEqual([])
    expect(s.getSnapshot().drawings[0]!.input).toMatchObject({ paths: [[350, 107, 380, 107]] })

    // the same for an unsaved drawing of several strokes, its pressure kept stroke by stroke
    const s2 = store(1)
    s2.dispatch([
      { op: 'setPageMargin', margin: { pageIndex: 0, side: 'right', amount: 200, edge: 'x2' } },
      penAt(paths, { tool: 'fountain', widths: paths.map((_, i) => [i + 1, i + 1]) }),
    ])
    const pending = removal(s2, null)
    expect([...pending.counts]).toEqual([['pen', 2]])
    s2.dispatch([...pending.ops])
    expect(s2.getSnapshot().drawings.map((d) => d.input)).toMatchObject([
      {
        paths: paths.slice(0, 2),
        widths: [
          [1, 1],
          [2, 2],
        ],
      },
    ])
  })

  it('keeps or takes a signature and an annotation with replies as one', () => {
    const across = [
      [300, 100, 330, 100],
      [450, 100, 480, 100],
    ]
    const inside = [across[1]!, [500, 100, 520, 100]]
    for (const whole of [{ hasReplies: true }, { signature: true }]) {
      const s = store(1)
      const kept = removal(s, savedWith(savedInk(12, across, whole)))
      expect(kept.ops.map((o) => o.op)).toEqual(['setPageMargin'])
      expect(kept.counts.size).toBe(0)
      const taken = removal(s, savedWith(savedInk(12, inside, whole)))
      expect(taken.ops.map((o) => o.op)).toEqual(['deleteSavedAnnot', 'setPageMargin'])
      expect([...taken.counts]).toEqual([
        ['signature' in whole ? 'signature' : 'pen', 2 - +('signature' in whole)],
      ])
    }
  })

  it('leaves saved writing that only touches an edge of the paper, moved or not', () => {
    const rims = [
      [1, 100, 80, 100],
      [100, 499, 120, 499],
      [100, 1, 120, 1],
      // along the edge the margin was added at: half of its width is past it
      [399, 100, 399, 200],
    ].map((path, i) => savedInk(20 + i, [path]))
    const s = store(1)
    expect(removal(s, savedWith(...rims)).ops.map((o) => o.op)).toEqual(['setPageMargin'])
    const { objNum, rect } = rims[0]!
    s.dispatch([
      { op: 'moveSavedAnnot', annot: { pageIndex: 0, objNum, type: 'ink', rect }, dx: 0, dy: 30 },
    ])
    expect(removal(s, savedWith(...rims)).ops.map((o) => o.op)).toEqual(['setPageMargin'])
    // the same strokes before the save
    const s2 = store(1)
    s2.dispatch([
      { op: 'setPageMargin', margin: { pageIndex: 0, side: 'right', amount: 200, edge: 'x2' } },
      ...rims.map((r) => penAt((r as { paths: number[][] }).paths)),
    ])
    expect(removal(s2, null).ops.map((o) => o.op)).toEqual(['clearPageMargin'])
    // a stamp and a note at another edge stay too
    const others = savedPage({
      marginAnnots: [
        { objNum: 30, subtype: 'Stamp', rect: [-5, 100, 50, 150] },
        { objNum: 31, subtype: 'Text', rect: [100, 495, 120, 513] },
      ],
    })
    expect(removal(s, others).counts.size).toBe(0)
  })

  it('goes by the stroke itself, not by its bounds, where two margins meet at a corner', () => {
    // grown on the right and at the bottom; the stroke runs round the corner of the page
    const read = savedPage({
      originalBox: { mediaBox: [0, 100, 400, 500], cropBox: null, expanded: [0, 0, 600, 500] },
      annots: [savedInk(12, [[300, 50, 450, 50, 450, 300]])],
    })
    const plan = removal(store(1), read)
    expect([...plan.counts]).toEqual([['pen', 1]])
    expect(plan.ops.map((o) => o.op)).toEqual(['deleteSavedAnnot', 'setPageMargin'])
  })

  it('a new unsaved margin counts what the old one held', () => {
    const s = store(1)
    const ink = (x: number): Op => ({
      op: 'addDrawing',
      drawing: {
        kind: 'ink',
        pageIndex: 0,
        color: [0, 0, 0],
        width: 2,
        paths: [[x, 100, x + 20, 120]],
      },
    })
    s.dispatch(planMarginGrow([0], 'right', 0.5, s.getSnapshot(), geomOf(new Map())).ops as Op[])
    s.dispatch([ink(420), ink(550), ink(100)])
    const ids = s.getSnapshot().drawings.map((d) => d.id)
    // narrower: only what is past the new edge; the other side: all of it
    const narrow = planMarginGrow([0], 'right', 0.25, s.getSnapshot(), geomOf(new Map()))
    expect(narrow.ops[0]).toEqual({ op: 'removeDrawing', id: ids[1] })
    expect([...narrow.counts]).toEqual([['pen', 1]])
    const other = planMarginGrow([0], 'bottom', 0.5, s.getSnapshot(), geomOf(new Map()))
    expect([...other.counts]).toEqual([['pen', 2]])
    // the page turned since: its old margin is at the bottom now, "bottom" keeps it
    const turned = geomOf(new Map([[0, 90]]))
    expect([...planMarginGrow([0], 'right', 0.5, s.getSnapshot(), turned).counts]).toEqual([
      ['pen', 2],
    ])
    expect(planMarginGrow([0], 'bottom', 0.5, s.getSnapshot(), turned).counts.size).toBe(0)
  })

  it('a margin after a pending removal replaces the saved one, measured from the original page', () => {
    const s = store(1)
    const file = () => ({ pw: 600, ph: 500, rot: 0, x0: 0, y0: 0, userUnit: 1 })
    const read = savedPage()
    const remove = () => planMarginRemoval([0], s.getSnapshot(), () => facts(read), file)
    s.dispatch([...remove().ops])
    const removing = s.getSnapshot().margins!.get(0)
    expect(pageBoxOf(marginBaseGeom(file(), removing))).toEqual([0, 0, 400, 500])
    const add = planMarginGrow([0], 'right', 0.5, s.getSnapshot(), file)
    expect(add.ops).toEqual([
      {
        op: 'setPageMargin',
        margin: {
          pageIndex: 0,
          side: 'right',
          amount: 200,
          edge: 'x2',
          removeSaved: true,
          originalBox: [0, 0, 400, 500],
        },
      },
    ])
    s.dispatch([...add.ops])
    // changing it again still drops the saved one, and removing it leaves the original page
    expect(planMarginGrow([0], 'bottom', 1, s.getSnapshot(), file).ops[0]).toMatchObject({
      margin: { amount: 400, removeSaved: true },
    })
    const gone = { pageIndex: 0, remove: true, originalBox: [0, 0, 400, 500] }
    expect(remove().ops).toEqual([{ op: 'setPageMargin', margin: gone }])
    // also when the file's margin record could not be read
    expect(planMarginRemoval([0], s.getSnapshot(), () => null, file).ops).toEqual([
      { op: 'setPageMargin', margin: gone },
    ])
  })

  it('goes back to the visible part of the original boxes', () => {
    const expanded: [number, number, number, number] = [0, 0, 600, 500]
    expect(
      originalVisibleBox({ mediaBox: [400, 500, 0, 0], cropBox: [-50, 20, 380, 700], expanded }),
    ).toEqual([0, 20, 380, 500])
    expect(
      originalVisibleBox({ mediaBox: [0, 0, 400, 500], cropBox: [900, 0, 950, 10], expanded }),
    ).toEqual([0, 0, 400, 500])
  })

  it('leaves a saved annotation moved back onto the page and frees a moved one before deleting it', () => {
    const s = store(1)
    const annot = {
      pageIndex: 0,
      objNum: 12,
      type: 'ink' as const,
      rect: [480, 300, 520, 340] as [number, number, number, number],
    }
    s.dispatch([{ op: 'moveSavedAnnot', annot, dx: -200, dy: 0 }])
    const ink = {
      ...annot,
      hasReplies: false,
      signature: false,
      paths: [[490, 310]],
      color: [0, 0, 0] as [number, number, number],
      width: 1,
      tool: 'ballpoint' as const,
      ours: false,
      inkHighlight: false,
    }
    const read: SavedPageAnnots = {
      pageIndex: 0,
      annots: [ink],
      originalBox: { mediaBox: [0, 0, 400, 500], cropBox: null, expanded: [0, 0, 600, 500] },
      marginBoxChanged: false,
      marginAnnots: [{ objNum: 12, subtype: 'Ink', rect: annot.rect }],
    }
    const back = planMarginRemoval(
      [0],
      s.getSnapshot(),
      () => facts(read),
      () => fileGeom(600),
    )
    expect(back.ops).toEqual([
      {
        op: 'setPageMargin',
        margin: { pageIndex: 0, remove: true, originalBox: [0, 0, 400, 500] },
      },
    ])

    const s2 = store(1)
    s2.dispatch([{ op: 'moveSavedAnnot', annot, dx: 20, dy: 0 }])
    const still = planMarginRemoval(
      [0],
      s2.getSnapshot(),
      () => facts(read),
      () => fileGeom(600),
    )
    expect(still.ops.map((o) => o.op)).toEqual([
      'clearSavedAnnotMove',
      'deleteSavedAnnot',
      'setPageMargin',
    ])
    expect(s2.dispatch([...still.ops]).failures).toEqual([])
  })
})

// ── the sheets ──────────────────────────────────────────────────────────────

describe('add margin', () => {
  it('grows the chosen pages, shows the bigger page at once, and saves the record', async () => {
    const { doc, edit, fake, toasts } = await startDoc(await textPdf(['A', 'B']))
    const host = mountWorkspace(doc)
    const before = pageBoxSize(host, 0)
    openOrganizer()
    click('pdf-pages-margin')
    expect(q('pdf-pages-sheet')).toBeNull()
    expect(q('pdf-ink-margin-sheet')).not.toBeNull()
    // right, this page, medium are the first choices
    expect(q('pdf-ink-margin-side-right')?.getAttribute('aria-checked')).toBe('true')
    expect(q('pdf-ink-margin-scope-current')?.getAttribute('aria-checked')).toBe('true')
    expect(q('pdf-ink-margin-step-0.5')?.getAttribute('aria-checked')).toBe('true')
    expect(q('pdf-ink-margin-remove')).toBeNull()
    click('pdf-ink-margin-apply')
    expect(q('pdf-ink-margin-sheet')).toBeNull()
    expect([...(edit.store.getSnapshot().margins ?? [])]).toEqual([
      [0, { pageIndex: 0, side: 'right', amount: 200, edge: 'x2' }],
    ])
    // the unsaved preview: the page box is wider by the margin, the next page is not
    const after = pageBoxSize(host, 0)
    expect(after.width / before.width).toBeCloseTo(1.5, 5)
    expect(after.height).toBeCloseTo(before.height, 5)
    expect(pageBoxSize(host, 1).width).toBeCloseTo(before.width, 5)
    expect(q('pdf-ink-margin-edge-0')).not.toBeNull()

    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    const boxes = await pageBoxes(fake.saved.at(-1)!)
    expect(boxes[0]).toMatchObject({ mediaBox: [0, 0, 600, 500], original: true })
    expect(boxes[1]).toMatchObject({ mediaBox: [0, 0, 400, 500], original: false })
  }, 60_000)

  it('grows every page at the bottom by the wide step, turned pages on their shown bottom', async () => {
    const { doc, edit } = await startDoc(await textPdf(['A', 'B']))
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-pick-1')
    click('pdf-pages-rotate')
    click('pdf-pages-margin')
    click('pdf-ink-margin-side-bottom')
    click('pdf-ink-margin-scope-all')
    click('pdf-ink-margin-step-1')
    click('pdf-ink-margin-apply')
    expect([...(edit.store.getSnapshot().margins ?? [])]).toEqual([
      [0, { pageIndex: 0, side: 'bottom', amount: 400, edge: 'y1' }],
      // turned a quarter: 500 points wide as shown, its right edge at the bottom
      [1, { pageIndex: 1, side: 'bottom', amount: 500, edge: 'x2' }],
    ])
  }, 60_000)

  it('is blocked while redaction marks are pending', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf(['A']))
    mountWorkspace(doc)
    openOrganizer()
    act(() => edit.services.setPendingRedactions(1))
    click('pdf-pages-margin')
    expect(q('pdf-ink-margin-sheet')).toBeNull()
    expect(toasts.at(-1)).toBe(tk('pdfRedactStructureBlocked'))
    // the frame refuses the op itself too
    expect(
      edit.services.dispatch([
        { op: 'setPageMargin', margin: { pageIndex: 0, side: 'right', amount: 10 } },
      ]).failures,
    ).toHaveLength(1)
    expect(edit.store.getSnapshot().margins?.size ?? 0).toBe(0)
  }, 60_000)
})

/** The page-box and the rects of the annotations of a page of saved bytes */
async function savedPageOf(bytes: Uint8Array, index = 0) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const page = doc.getPage(index)
  const nums = (d: PDFDict, key: string) =>
    d
      .lookup(PDFName.of(key), PDFArray)
      .asArray()
      .map((n) => (n as PDFNumber).asNumber())
  const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
  return {
    box: nums(page.node, 'MediaBox'),
    rotate: page.getRotation().angle,
    rects: Array.from({ length: annots?.size() ?? 0 }, (_, i) =>
      nums(annots!.lookup(i, PDFDict), 'Rect'),
    ),
  }
}

const inkAt = (x: number, y = 300): Op => ({
  op: 'addDrawing',
  drawing: {
    kind: 'ink',
    pageIndex: 0,
    color: [0, 0, 0],
    width: 2,
    paths: [[x, y, x + 20, y + 10]],
  },
})

/** Whether the pending drawing `k` lies on its page as the viewer shows it */
function drawingShownOnPage(edit: PdfEditDocument['editSession'], host: HTMLElement, k = 0) {
  const edits = edit.store.getSnapshot()
  const input = edits.drawings[k]!.input
  if (input.kind !== 'ink') throw new Error('not ink')
  const geom = grownPageGeom(
    pdfPageGeom(edit.getModel(), 0, edits.rotations.get(0) ?? 0),
    growthOf(edits.margins?.get(0)),
  )
  const box = pageBoxSize(host, 0)
  const size = geomDispSize(geom)
  expect(box.width / box.height).toBeCloseTo(size.width / size.height, 5)
  const [x, y] = pdfToView(geom, input.paths[0]![0]!, input.paths[0]![1]!)
  return x >= 0 && y >= 0 && x <= size.width && y <= size.height
}

describe('a margin and a page turned later', () => {
  it('keeps what was written in the margin on the page through all four turns, and in the file', async () => {
    const { doc, edit, fake, toasts } = await startDoc(await textPdf(['A']))
    const host = mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    click('pdf-ink-margin-apply')
    act(() => void edit.services.dispatch([inkAt(500)]))
    const flat = pageBoxSize(host, 0)
    openOrganizer()
    click('pdf-pages-pick-0')
    const file = () => pageEl(0).querySelector<HTMLElement>('.m-pdf-page-file')!.style
    const sides = () => q('pdf-ink-margin-edge-0')?.dataset.sides
    expect(sides()).toBe('right')
    // the margin turns with the page: at the bottom, on the left, at the top, back on the right
    for (const side of ['bottom', 'left', 'top', 'right']) {
      click('pdf-pages-rotate')
      expect(drawingShownOnPage(edit, host), side).toBe(true)
      expect(sides()).toBe(side)
      const box = pageBoxSize(host, 0)
      expect(parseFloat(file().left)).toBeCloseTo(side === 'left' ? box.width / 3 : 0, 3)
      expect(parseFloat(file().top)).toBeCloseTo(side === 'top' ? box.height / 3 : 0, 3)
    }
    expect(pageBoxSize(host, 0)).toEqual(flat)
    // the organizer's picture leaves the margin empty instead of stretching the page
    click('pdf-pages-rotate')
    const thumb = q('pdf-pages-tile-0')!.querySelector<HTMLElement>('.m-pdf-pages-file')!.style
    expect(parseFloat(thumb.width)).toBeCloseTo(100, 3)
    expect(parseFloat(thumb.height)).toBeCloseTo((400 / 600) * 100, 3)

    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    const saved = await savedPageOf(fake.saved.at(-1)!)
    expect(saved).toMatchObject({ box: [0, 0, 600, 500], rotate: 90 })
    expect(saved.rects[0]![0]).toBeGreaterThan(400)
    expect(saved.rects[0]![2]).toBeLessThan(600)
  }, 90_000)

  it('turned first, the margin goes to the shown side and stays there', async () => {
    const { doc, edit, fake, toasts } = await startDoc(await textPdf(['A']))
    const host = mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-pick-0')
    click('pdf-pages-rotate')
    click('pdf-pages-margin')
    click('pdf-ink-margin-apply')
    // the top edge of the paper is on the right
    expect(edit.store.getSnapshot().margins?.get(0)).toEqual({
      pageIndex: 0,
      side: 'right',
      amount: 250,
      edge: 'y2',
    })
    act(() => void edit.services.dispatch([inkAt(100, 600)]))
    expect(drawingShownOnPage(edit, host)).toBe(true)
    act(() => void edit.services.dispatch([{ op: 'rotatePages', pages: [0], dir: 90 }]))
    expect(drawingShownOnPage(edit, host)).toBe(true)
    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    const saved = await savedPageOf(fake.saved.at(-1)!)
    expect(saved).toMatchObject({ box: [0, 0, 400, 750], rotate: 180 })
    expect(saved.rects[0]![1]).toBeGreaterThan(500)
  }, 60_000)

  it('keeps a pending text box its size on the turned page, on the page', async () => {
    const { edit } = await startDoc(await textPdf(['A']))
    const rect = [180, 470, 395, 490]
    edit.services.dispatch([
      {
        op: 'addDrawing',
        drawing: {
          kind: 'freetext',
          pageIndex: 0,
          rect,
          text: 'Meeting notes for today',
          fontSize: 14,
          color: [0, 0, 0],
          bold: false,
          font: 'arial',
        },
      },
      { op: 'rotatePages', pages: [0], dir: 90 },
    ])
    const input = edit.store.getSnapshot().drawings[0]!.input
    if (input.kind !== 'freetext') throw new Error('not a text box')
    const [x1, y1, x2, y2] = input.rect
    // as wide on the turned page as before (its width runs along the paper's height now)
    expect([x2 - x1, y2 - y1]).toEqual([20, 215])
    expect(y2).toBeLessThanOrEqual(500)
    expect(y1).toBeGreaterThanOrEqual(0)
  }, 60_000)

  it('draws the zoom strip picture from where the file page starts', async () => {
    const asked: { offsetX: number; offsetY: number }[] = []
    const proxy = {
      annotationStorage: {},
      getPage: async () => ({
        view: [0, 0, 400, 500],
        getViewport: (o: { offsetX: number; offsetY: number }) => {
          asked.push(o)
          return {}
        },
        render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
      }),
    }
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    roots.push({ root, host })
    // a right margin of 200 on a page turned a half since: it is on the left
    const geom = grownPageGeom(
      { pw: 400, ph: 500, rot: 180, x0: 0, y0: 0, userUnit: 1 },
      { side: 'right', amount: 200, edge: 'x2' },
    )
    act(() =>
      root.render(
        <ZoomPicture
          doc={proxy as never}
          pageIndex={0}
          geom={geom}
          x={50}
          y={30}
          zoom={2}
          width={100}
          height={80}
        />,
      ),
    )
    await settle(() => asked.length > 0)
    expect(asked[0]).toMatchObject({ offsetX: 300, offsetY: -60 })
  })
})

describe('an unsaved margin changed for another', () => {
  it('asks before what was written in the old one goes, and deletes it with it', async () => {
    const { doc, edit, fake, toasts } = await startDoc(await textPdf(['A']))
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    click('pdf-ink-margin-apply')
    act(() => void edit.services.dispatch([inkAt(500), inkAt(100)]))
    const before = edit.store.getSnapshot()
    openOrganizer()
    click('pdf-pages-margin')
    click('pdf-ink-margin-side-bottom')
    click('pdf-ink-margin-apply')
    // the dialog is about the margin that comes, not about removing one
    const dialog = q('pdf-ink-margin-remove-dialog')!.querySelector('[role="alertdialog"]')!
    expect(dialog.getAttribute('aria-label')).toBe(tk('pdfInkPagesMarginAdd'))
    expect(dialog.querySelector('h2')?.textContent).toBe(tk('pdfInkPagesMarginAdd'))
    expect(q('pdf-ink-margin-remove-confirm')?.textContent).toBe(tk('pdfInkPagesReplaceConfirm'))
    expect(q('pdf-ink-margin-remove-message')?.textContent).toBe(
      tk('pdfInkPagesReplaceAsk', { list: tk('pdfInkPagesCountPen', { n: 1 }) }),
    )
    expect(edit.store.getSnapshot()).toBe(before)
    click('pdf-ink-margin-remove-cancel')
    expect(edit.store.getSnapshot()).toBe(before)
    // wider on the same side takes nothing: no question
    click('pdf-ink-margin-side-right')
    click('pdf-ink-margin-step-1')
    click('pdf-ink-margin-apply')
    expect(q('pdf-ink-margin-remove-dialog')).toBeNull()
    expect(edit.store.getSnapshot().drawings).toHaveLength(2)
    openOrganizer()
    click('pdf-pages-margin')
    click('pdf-ink-margin-step-0.25')
    click('pdf-ink-margin-side-bottom')
    click('pdf-ink-margin-apply')
    click('pdf-ink-margin-remove-confirm')
    expect(q('pdf-ink-margin-sheet')).toBeNull()
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)
    // one step back
    act(() => void edit.store.undo())
    expect(edit.store.getSnapshot().drawings).toHaveLength(2)
    expect(edit.store.getSnapshot().margins?.get(0)).toMatchObject({ side: 'right', amount: 400 })
    act(() => void edit.store.redo())
    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    const saved = await savedPageOf(fake.saved.at(-1)!)
    expect(saved.box).toEqual([0, -100, 400, 500])
    expect(saved.rects).toHaveLength(1)
    expect(saved.rects[0]![2]).toBeLessThan(400)
  }, 90_000)
})

describe('text selection beside an unsaved margin', () => {
  it('finds the word under the finger on the wider page', async () => {
    const { doc, edit } = await startDoc(await textPdf(['Alpha']))
    const host = mountWorkspace(doc)
    const real = Element.prototype.getBoundingClientRect
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.classList.contains('m-pdf-scroll')) return new DOMRect(0, 0, 390, 700)
      if (!this.classList.contains('m-pdf-page')) return real.call(this)
      const { width, height } = pageBoxSize(host, 0)
      return new DOMRect(0, 0, width, height)
    })
    const hold = async (type: string, x: number, y: number) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
      })
      Object.defineProperties(event, {
        pointerType: { value: 'touch' },
        pointerId: { value: 1 },
        isPrimary: { value: true },
      })
      await act(async () => void pageEl(0).dispatchEvent(event))
    }
    for (const margin of [0, 200]) {
      if (margin > 0)
        act(() => {
          edit.services.dispatch([
            {
              op: 'setPageMargin',
              margin: { pageIndex: 0, side: 'right', amount: margin, edge: 'x2' },
            },
          ])
        })
      const scale = pageBoxSize(host, 0).width / (400 + margin)
      // "Alpha" at (40, 100), 14 pt
      await hold('pointerdown', 55 * scale, 395 * scale)
      await act(async () => {
        await new Promise((r) => setTimeout(r, 600))
      })
      await hold('pointerup', 55 * scale, 395 * scale)
      await settle(() => q('pdf-selection-start') !== null)
      await hold('pointerdown', 5, 5)
      await hold('pointerup', 5, 5)
      await settle(() => q('pdf-selection-start') === null)
    }
  }, 60_000)
})

describe('remove margin', () => {
  const REMOVED = { pageIndex: 0, remove: true, originalBox: [0, 0, 400, 500] }

  it('after reopening, lists what is in the margin and deletes it with the margin as one step', async () => {
    const { doc, edit, fake, toasts } = await startDoc(await grownPdf({ ink: true }))
    const host = mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(() => q('pdf-ink-margin-remove-dialog') !== null)
    expect(q('pdf-ink-margin-remove-message')?.textContent).toBe(
      tk('pdfInkPagesRemoveAsk', { list: tk('pdfInkPagesCountPen', { n: 1 }) }),
    )
    // the confirm is the one filled button, cancel a text button
    expect(q('pdf-ink-margin-remove-confirm')?.className).toContain('mobile-btn-primary')
    expect(q('pdf-ink-margin-remove-cancel')?.className).not.toContain('mobile-btn-primary')
    click('pdf-ink-margin-remove-confirm')
    expect(q('pdf-ink-margin-remove-dialog')).toBeNull()
    const snap = edit.store.getSnapshot()
    expect(snap.annotDeletes.map((d) => d.annot.type)).toEqual(['ink'])
    expect(snap.margins?.get(0)).toEqual(REMOVED)
    // the page is shown at the size it goes back to
    expect(pageBoxSize(host, 0)).toEqual(pageBoxSize(host, 1))

    act(() => void edit.store.undo())
    expect(edit.store.getSnapshot().annotDeletes).toEqual([])
    expect(edit.store.getSnapshot().margins?.size ?? 0).toBe(0)
    act(() => void edit.store.redo())

    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    const boxes = await pageBoxes(fake.saved.at(-1)!)
    expect(boxes[0]).toEqual({ mediaBox: [0, 0, 400, 500], original: false, subtypes: [] })
  }, 60_000)

  /** The strokes of every Ink on the first page of saved bytes */
  async function savedInks(bytes: Uint8Array): Promise<number[][][]> {
    const file = await PDFDocument.load(bytes, { updateMetadata: false })
    const annots = file.getPage(0).node.lookupMaybe(PDFName.of('Annots'), PDFArray)
    return Array.from({ length: annots?.size() ?? 0 }, (_, i) =>
      annots!
        .lookup(i, PDFDict)
        .lookup(PDFName.of('InkList'), PDFArray)
        .asArray()
        .map((path) => (path as PDFArray).asArray().map((n) => (n as PDFNumber).asNumber())),
    )
  }

  for (const [pen, preset] of [
    ['fountain', 0],
    ['ballpoint', 2],
  ] as const)
    it(`keeps the words on the page that were written in one go with the ones in the margin (${pen})`, async () => {
      inkCanvases()
      const { doc, edit, fake, toasts } = await startDoc(await textPdf(['A']))
      const host = mountWorkspace(doc)
      const save = () =>
        act(async () => {
          expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
        })
      openOrganizer()
      click('pdf-pages-margin')
      click('pdf-ink-margin-apply')
      choosePreset(preset)
      const px = pageBoxSize(host, 0).width / 600
      const spans = [
        [0.5, 330],
        [340, 380],
        [390, 415],
        [420, 440],
      ]
      // written without a pause, however slow the machine is
      const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now())
      for (const [from, to] of spans)
        penStroke(q('pdf-ink-write-layer-0')!, line([from! * px, 100 * px], [to! * px, 100 * px]))
      clock.mockRestore()
      expect(edit.store.getSnapshot().drawings).toHaveLength(4)
      await save()
      // the save joined them into one annotation
      expect((await savedInks(fake.saved.at(-1)!)).map((ink) => ink.length)).toEqual([4])

      openOrganizer()
      click('pdf-pages-margin')
      await settle(() => q('pdf-ink-margin-remove') !== null)
      click('pdf-ink-margin-remove')
      await settle(() => q('pdf-ink-margin-remove-dialog') !== null)
      expect(q('pdf-ink-margin-remove-dialog')!.querySelector('h2')?.textContent).toBe(
        tk('pdfInkPagesMarginRemove'),
      )
      expect(q('pdf-ink-margin-remove-message')?.textContent).toBe(
        tk('pdfInkPagesRemoveAsk', { list: tk('pdfInkPagesCountPen', { n: 1 }) }),
      )
      click('pdf-ink-margin-remove-confirm')
      await save()
      expect((await savedPageOf(fake.saved.at(-1)!)).box).toEqual([0, 0, 400, 500])
      const [ink, ...more] = await savedInks(fake.saved.at(-1)!)
      expect(more).toEqual([])
      expect(ink!.map((path) => Math.round(path[0]! / 10) * 10)).toEqual([0, 340, 390])
      expect(toasts).not.toContain(tk('pdfInkRedrawOthers'))
    }, 90_000)

  it('asks nothing for saved writing at another edge of the paper, and keeps it', async () => {
    inkCanvases()
    const { doc, edit, fake, toasts } = await startDoc(await grownPdf())
    const host = mountWorkspace(doc)
    choosePreset(2)
    const px = pageBoxSize(host, 0).width / 600
    penStroke(q('pdf-ink-write-layer-0')!, line([0.5 * px, 100 * px], [80 * px, 100 * px]))
    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    expect((await savedPageOf(fake.saved.at(-1)!)).rects[0]![0]).toBeLessThan(0)
    openOrganizer()
    click('pdf-pages-margin')
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(
      () =>
        q('pdf-ink-margin-remove-dialog') !== null || edit.store.getSnapshot().margins?.size === 1,
    )
    expect(q('pdf-ink-margin-remove-dialog')).toBeNull()
    expect(edit.store.getSnapshot().annotDeletes).toEqual([])
    expect(edit.store.getSnapshot().margins?.get(0)).toEqual(REMOVED)
  }, 60_000)

  it('drops an open question when a save puts another version of the file behind it', async () => {
    const { doc, edit, fake, toasts } = await startDoc(await grownPdf({ ink: true }))
    mountWorkspace(doc)
    act(() => void edit.services.dispatch([inkAt(100)]))
    openOrganizer()
    click('pdf-pages-margin')
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(() => q('pdf-ink-margin-remove-dialog') !== null)
    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    expect(fake.saved).toHaveLength(1)
    // its answer names annotations of the file as it was
    expect(q('pdf-ink-margin-remove-dialog')).toBeNull()
    // asked again, from the file as it is
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(() => q('pdf-ink-margin-remove-dialog') !== null)
    click('pdf-ink-margin-remove-confirm')
    expect(edit.store.getSnapshot().annotDeletes).toHaveLength(1)
  }, 60_000)

  it('says that another app’s handwriting is redrawn when only a part of it goes', async () => {
    const source = await PDFDocument.load(await grownPdf())
    const ink = source.context.register(
      source.context.obj({
        Type: 'Annot',
        Subtype: 'Ink',
        Rect: [298, 298, 502, 322],
        InkList: [
          [300, 300, 330, 320],
          [450, 300, 500, 320],
        ],
        C: [0, 0, 1],
        BS: { W: 2 },
        F: 4,
      }),
    )
    source.getPage(0).node.set(PDFName.of('Annots'), source.context.obj([ink]))
    const { doc, fake, edit, toasts } = await startDoc(await source.save())
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(() => q('pdf-ink-margin-remove-dialog') !== null)
    expect(toasts).toEqual([])
    click('pdf-ink-margin-remove-confirm')
    expect(toasts).toEqual([tk('pdfInkRedrawOthers')])
    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    expect(await savedInks(fake.saved.at(-1)!)).toEqual([[[300, 300, 330, 320]]])
  }, 60_000)

  it('asks nothing when the margin is empty, and refuses what it cannot delete', async () => {
    const empty = await startDoc(await grownPdf())
    mountWorkspace(empty.doc)
    openOrganizer()
    click('pdf-pages-margin')
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(() => empty.edit.store.getSnapshot().margins?.size === 1)
    expect(q('pdf-ink-margin-remove-dialog')).toBeNull()
    expect(empty.edit.store.getSnapshot().margins?.get(0)).toEqual(REMOVED)
    for (const { root, host } of roots.splice(0)) {
      act(() => root.unmount())
      host.remove()
    }

    // a form field in the margin (here a signature field) is not deleted: the margin stays
    const field = await startDoc(await grownPdf({ widget: true }))
    mountWorkspace(field.doc)
    openOrganizer()
    click('pdf-pages-margin')
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(() => field.toasts.length > 0)
    expect(field.toasts.at(-1)).toBe(
      tk('pdfInkPagesRemoveBlocked', { list: tk('pdfInkPagesCountFormField', { n: 1 }) }),
    )
    expect(q('pdf-ink-margin-remove-dialog')).toBeNull()
    expect(field.edit.store.getSnapshot().margins?.size ?? 0).toBe(0)
    expect(field.edit.store.getSnapshot().annotDeletes).toEqual([])
  }, 60_000)

  it('lists a picture signature and a link in the margin and deletes them with it', async () => {
    const { doc, edit, fake, toasts } = await startDoc(
      await grownPdf({ ink: true, stamp: true, link: true }),
    )
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(() => q('pdf-ink-margin-remove-dialog') !== null)
    const list = [
      tk('pdfInkPagesCountPen', { n: 1 }),
      tk('pdfInkPagesCountSignature', { n: 1 }),
      tk('pdfInkPagesCountLink', { n: 1 }),
    ].join(tk('pdfInkPagesListJoin'))
    expect(q('pdf-ink-margin-remove-message')?.textContent).toBe(
      tk('pdfInkPagesRemoveAsk', { list }),
    )

    // cancel changes nothing
    click('pdf-ink-margin-remove-cancel')
    expect(q('pdf-ink-margin-remove-dialog')).toBeNull()
    expect(edit.store.getSnapshot().annotDeletes).toEqual([])
    expect(edit.store.getSnapshot().margins?.size ?? 0).toBe(0)

    click('pdf-ink-margin-remove')
    await settle(() => q('pdf-ink-margin-remove-dialog') !== null)
    click('pdf-ink-margin-remove-confirm')
    const snap = edit.store.getSnapshot()
    expect(snap.annotDeletes.map((d) => d.annot.type)).toEqual(['ink', 'stamp', 'link'])
    expect(snap.margins?.get(0)).toEqual(REMOVED)

    // one undo takes back the deletes and the margin together
    act(() => void edit.store.undo())
    expect(edit.store.getSnapshot().annotDeletes).toEqual([])
    expect(edit.store.getSnapshot().margins?.size ?? 0).toBe(0)
    act(() => void edit.store.redo())

    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    const boxes = await pageBoxes(fake.saved.at(-1)!)
    expect(boxes[0]).toEqual({ mediaBox: [0, 0, 400, 500], original: false, subtypes: [] })
  }, 60_000)

  it('shows the page at its old size at once: nothing can be written where it ends', async () => {
    inkCanvases()
    const { doc, edit, fake, toasts } = await startDoc(await grownPdf())
    const host = mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(() => edit.store.getSnapshot().margins?.size === 1)
    expect(pageBoxSize(host, 0)).toEqual(pageBoxSize(host, 1))
    expect(q('pdf-ink-margin-edge-0')).toBeNull()
    // the right half of the page as shown is the right half of the page as saved
    choosePreset(2)
    const { width } = pageBoxSize(host, 0)
    penStroke(q('pdf-ink-write-layer-0')!, line([width * 0.6, 60], [width * 0.95, 80]))
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)
    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    const saved = await savedPageOf(fake.saved.at(-1)!)
    expect(saved.box).toEqual([0, 0, 400, 500])
    expect(saved.rects[0]![0]).toBeGreaterThan(220)
    expect(saved.rects[0]![2]).toBeLessThan(400)
  }, 60_000)

  it('a margin added after it takes the place of the saved one', async () => {
    const { doc, edit, fake, toasts } = await startDoc(await grownPdf({ ink: true }))
    const host = mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    await settle(() => q('pdf-ink-margin-remove') !== null)
    click('pdf-ink-margin-remove')
    await settle(() => q('pdf-ink-margin-remove-dialog') !== null)
    click('pdf-ink-margin-remove-confirm')
    openOrganizer()
    click('pdf-pages-margin')
    click('pdf-ink-margin-side-bottom')
    click('pdf-ink-margin-apply')
    expect(q('pdf-ink-margin-remove-dialog')).toBeNull()
    const { width, height } = pageBoxSize(host, 0)
    expect(height / width).toBeCloseTo(700 / 400, 5)
    expect(q('pdf-ink-margin-edge-0')?.dataset.sides).toBe('bottom')
    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    const saved = await savedPageOf(fake.saved.at(-1)!)
    expect(saved).toEqual({ box: [0, -200, 400, 500], rotate: 0, rects: [] })
    // the first size is still the one to go back to
    const read = await loadSavedMargins(edit.services, edit.getModel())
    expect(read.get(0)?.originalBox?.mediaBox).toEqual([0, 0, 400, 500])
  }, 60_000)

  it('asks about saved handwriting moved into the margin in this session', async () => {
    const source = await PDFDocument.load(await textPdf(['A']))
    const ink = source.context.register(
      source.context.obj({
        Type: 'Annot',
        Subtype: 'Ink',
        Rect: [90, 290, 140, 330],
        InkList: [[100, 300, 130, 320]],
        C: [0, 0, 1],
        BS: { W: 2 },
        F: 4,
      }),
    )
    source.getPage(0).node.set(PDFName.of('Annots'), source.context.obj([ink]))
    const { doc, edit, fake, toasts } = await startDoc(await source.save())
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    click('pdf-ink-margin-apply')
    const read = await loadSavedMargins(edit.services, edit.getModel())
    const { objNum, rect } = read.get(0)!.annots[0]!
    act(() => {
      edit.services.dispatch([
        {
          op: 'moveSavedAnnot',
          annot: { pageIndex: 0, objNum, type: 'ink', rect },
          dx: 380,
          dy: 0,
        },
      ])
    })
    openOrganizer()
    click('pdf-pages-margin')
    click('pdf-ink-margin-remove')
    await settle(() => q('pdf-ink-margin-remove-dialog') !== null)
    expect(q('pdf-ink-margin-remove-message')?.textContent).toContain(
      tk('pdfInkPagesCountPen', { n: 1 }),
    )
    click('pdf-ink-margin-remove-confirm')
    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    expect(await savedPageOf(fake.saved.at(-1)!)).toEqual({
      box: [0, 0, 400, 500],
      rotate: 0,
      rects: [],
    })
  }, 60_000)

  it('hides the removal where another app changed the page size', async () => {
    const { doc, edit } = await startDoc(await grownPdf({ changeBox: true }))
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    // the file's read (the sheet started it) has come back: the entry stays hidden
    await act(async () => {
      const read = await loadSavedMargins(edit.services, edit.getModel())
      expect(read.get(0)?.marginBoxChanged).toBe(true)
    })
    expect(q('pdf-ink-margin-sheet')).not.toBeNull()
    expect(q('pdf-ink-margin-remove')).toBeNull()
  }, 60_000)
})

describe('note pages', () => {
  it('inserts a page of the picked paper after the current page, sized like it', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf(['A', 'B']))
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-note')
    expect(q('pdf-ink-note-sheet')).not.toBeNull()
    // lined the first time
    expect(q('pdf-ink-note-paper-lined')?.getAttribute('aria-checked')).toBe('true')
    expect(q('pdf-ink-note-where')?.textContent).toBe(tk('pdfInkPagesNoteWhere', { n: 1 }))
    click('pdf-ink-note-paper-grid')
    click('pdf-ink-note-insert')
    expect(q('pdf-ink-note-sheet')).toBeNull()
    const snap = edit.store.getSnapshot()
    expect(snap.blankPages.map((b) => b.input)).toEqual([
      { pageIndex: 2, width: 400, height: 500, paper: 'grid' },
    ])
    expect(snap.order).toEqual([0, 2, 1])
    // no "save to write on it": the page shows at once, in its place, with its paper
    expect(toasts).toEqual([])
    expect(shownPages()).toEqual(['0', '2', '1'])
    const note = pageEl(2)
    expect(note.dataset.pending).toBe('true')
    expect(note.querySelector<HTMLElement>('[data-testid="pdf-note-paper"]')?.dataset.paper).toBe(
      'grid',
    )
    expect(note.querySelectorAll('line').length).toBeGreaterThan(0)
    expect(pageBoxSize(document.body, 2)).toEqual(pageBoxSize(document.body, 0))
    // remembered on this device
    openOrganizer()
    click('pdf-pages-note')
    expect(q('pdf-ink-note-paper-grid')?.getAttribute('aria-checked')).toBe('true')
    click('pdf-ink-note-paper-blank')
    click('pdf-ink-note-insert')
    expect(edit.store.getSnapshot().blankPages.map((b) => b.input.paper)).toEqual(['grid', 'blank'])
    // the second one went after the current page too, before the first one
    expect(shownPages()).toEqual(['0', '3', '2', '1'])
    expect(pageEl(3).querySelector('[data-testid="pdf-note-paper"] svg')).toBeNull()
  }, 60_000)

  it('goes after the nearest page left when the page in view is marked for deletion', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf(['A', 'B', 'C']))
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-pick-0')
    click('pdf-pages-delete')
    click('pdf-pages-note')
    expect(q('pdf-ink-note-where')?.textContent).toBe(tk('pdfInkPagesNoteWhere', { n: 1 }))
    click('pdf-ink-note-insert')
    expect(toasts).toEqual([])
    expect(edit.store.getSnapshot().order).toEqual([0, 1, 3, 2])
    // a margin for "this page" has a page to grow too
    openOrganizer()
    click('pdf-pages-margin')
    expect((q('pdf-ink-margin-apply') as HTMLButtonElement).disabled).toBe(false)

    expect(anchorVisiblePage(2, [0, 1, 3], [0, 1, 2, 3])).toBe(1)
    expect(anchorVisiblePage(1, [0, 1, 3], [0, 1, 2, 3])).toBe(1)
    expect(anchorVisiblePage(0, [2, 1], [0, 1, 2])).toBe(2)
    expect(anchorVisiblePage(null, [2, 1], [0, 1, 2])).toBe(2)
    expect(anchorVisiblePage(0, [], [0])).toBeNull()
  }, 60_000)

  it('is written on with the pen before the save, and the save puts the Ink on that page', async () => {
    inkCanvases()
    const { doc, edit, fake, toasts } = await startDoc(await textPdf(['A', 'B']))
    mountWorkspace(doc)
    insertNote('lined')
    expect(shownPages()).toEqual(['0', '2', '1'])
    choosePreset(2)
    const layer = q('pdf-ink-write-layer-2')!
    expect(layer).not.toBeNull()
    penStroke(layer, [
      [40, 60],
      [90, 80],
      [140, 55],
      [190, 85],
    ])
    const drawings = edit.store.getSnapshot().drawings.map((d) => d.input)
    expect(drawings).toHaveLength(1)
    expect(drawings[0]).toMatchObject({ kind: 'ink', pageIndex: 2 })
    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    // the note page is the second page of the file, with its lines and the Ink on it
    const boxes = await pageBoxes(fake.saved.at(-1)!)
    expect(boxes.map((b) => b.subtypes)).toEqual([[], ['Ink'], []])
    expect(boxes[1]!.mediaBox).toEqual([0, 0, 400, 500])
    const saved = await PDFDocument.load(fake.saved.at(-1)!, { updateMetadata: false })
    const ink = saved.getPage(1).node.lookup(PDFName.of('Annots'), PDFArray).lookup(0, PDFDict)
    const rect = ink.lookup(PDFName.of('Rect'), PDFArray).asArray()
    // written near the top of the page (PDF y up): the stroke stayed where it was drawn
    expect((rect[3] as PDFNumber).asNumber()).toBeGreaterThan(300)
    // after the reload the page is an ordinary page of the file
    await settle(() => !document.querySelector('.m-pdf-page[data-pending]'))
    expect(shownPages()).toEqual(['0', '1', '2'])
  }, 60_000)

  it('takes the eraser, the pen’s side button and the lasso like any page', async () => {
    const { doc, edit } = await startDoc(await textPdf(['A', 'B']))
    mountWorkspace(doc)
    insertNote('grid')
    const drawings = () => edit.store.getSnapshot().drawings
    const writeTwo = () => {
      choosePreset(2)
      const layer = q('pdf-ink-write-layer-2')!
      penStroke(layer, line([40, 60], [240, 60]), false, 1)
      penStroke(layer, line([40, 160], [240, 160]), false, 2)
      expect(drawings().map((d) => d.input.pageIndex)).toEqual([2, 2])
    }
    writeTwo()
    // the eraser tool on the note page takes the first stroke
    pressTool('pdf-tool-eraser')
    const eraser = q('pdf-ink-erase-layer-2')!
    expect(eraser).not.toBeNull()
    penStroke(eraser, line([140, 30], [140, 100]), false, 3)
    expect(drawings()).toHaveLength(1)
    act(() => void edit.store.undo())
    expect(drawings()).toHaveLength(2)
    // the pen with its side button held erases there too, then writes again
    choosePreset(2)
    const layer = q('pdf-ink-write-layer-2')!
    penStroke(layer, line([140, 130], [140, 190]), true, 4)
    await settle(() => drawings().length === 1)
    penStroke(layer, line([40, 260], [240, 260]), false, 5)
    expect(drawings()).toHaveLength(2)
    // the lasso picks strokes of the note page
    pressTool('pdf-tool-lasso')
    const lasso = q('pdf-ink-lasso-layer-2')!
    expect(lasso).not.toBeNull()
    const loop: [number, number][] = [
      [20, 20],
      [300, 20],
      [300, 300],
      [20, 300],
      [20, 20],
    ]
    penStroke(
      lasso,
      loop.flatMap((pt, i) => (i === 0 ? [pt] : line(loop[i - 1]!, pt, 8).slice(1))),
      false,
      6,
    )
    expect(q('pdf-ink-lasso-frame-2')).not.toBeNull()
  }, 90_000)

  it('moves and deletes like any page in the organizer, and undo takes it away', async () => {
    // a tablet keeps the page indicator while editing
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true })
    const { doc, edit } = await startDoc(await textPdf(['A', 'B', 'C']))
    mountWorkspace(doc)
    insertNote('grid')
    expect(shownPages()).toEqual(['0', '3', '1', '2'])
    // the page indicator counts the shown pages
    expect(q('pdf-page-chip')?.textContent).toBe('1 / 4')
    // no page says it moved: each shows where it will be
    expect(document.querySelector('[data-testid^="pdf-pages-moved-"]')).toBeNull()
    act(() => {
      edit.services.dispatch([{ op: 'setPageOrder', order: [0, 1, 2, 3] }])
    })
    expect(shownPages()).toEqual(['0', '1', '2', '3'])
    expect(document.querySelector('[data-testid^="pdf-pages-moved-"]')).toBeNull()
    act(() => {
      edit.services.dispatch([{ op: 'setPageOrder', order: [3, 0, 1, 2] }])
    })
    expect(shownPages()).toEqual(['3', '0', '1', '2'])
    act(() => {
      edit.services.dispatch([{ op: 'deletePage', pageIndex: 3 }])
    })
    expect(shownPages()).toEqual(['0', '1', '2'])
    act(() => void edit.store.undo())
    expect(shownPages()).toEqual(['3', '0', '1', '2'])
    act(() => void edit.store.undo())
    act(() => void edit.store.undo())
    expect(shownPages()).toEqual(['0', '3', '1', '2'])
    act(() => void edit.store.undo())
    expect(edit.store.getSnapshot().blankPages).toEqual([])
    expect(shownPages()).toEqual(['0', '1', '2'])
    expect(document.querySelector('.m-pdf-page[data-pending]')).toBeNull()
  }, 60_000)

  it('takes the size of a page with a pending margin, and every paper reaches the save', async () => {
    const { doc, edit, fake, toasts } = await startDoc(await textPdf(['A']))
    mountWorkspace(doc)
    openOrganizer()
    click('pdf-pages-margin')
    click('pdf-ink-margin-apply')
    for (const paper of ['lined', 'blank'] as const) {
      openOrganizer()
      click('pdf-pages-note')
      click(`pdf-ink-note-paper-${paper}`)
      click('pdf-ink-note-insert')
    }
    expect(edit.store.getSnapshot().blankPages.map((b) => b.input)).toEqual([
      { pageIndex: 1, width: 600, height: 500, paper: 'lined' },
      { pageIndex: 2, width: 600, height: 500, paper: 'blank' },
    ])
    await act(async () => {
      expect(await edit.services.saveNow(), toasts.join('\n')).toBe(true)
    })
    const boxes = await pageBoxes(fake.saved.at(-1)!)
    expect(boxes.map((b) => b.mediaBox)).toEqual([
      [0, 0, 600, 500],
      [0, 0, 600, 500],
      [0, 0, 600, 500],
    ])
  }, 60_000)

  it('is blocked while redaction marks are pending', async () => {
    const { doc, edit, toasts } = await startDoc(await textPdf(['A']))
    mountWorkspace(doc)
    openOrganizer()
    act(() => edit.services.setPendingRedactions(2))
    click('pdf-pages-note')
    expect(q('pdf-ink-note-sheet')).toBeNull()
    expect(toasts.at(-1)).toBe(tk('pdfRedactStructureBlocked'))
    expect(edit.store.getSnapshot().blankPages).toEqual([])
  }, 60_000)
})
