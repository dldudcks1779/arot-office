// Mobile zoom writing (T16, spec S10, approved layout pictures 09 and 10): the strip maps onto the
// box (rotated pages and /UserUnit included), writing past 80% moves the box right and at the end
// of the line to the next line's start (then the next page), the box moves and resizes by drag,
// what is written in the strip is a stroke of the box's page, the strip's eraser and undo work,
// and on a phone the strip takes the bottom bar's place while a tablet keeps its row.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { degrees, PDFDocument, StandardFonts } from 'pdf-lib'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { pdfToView, viewToPdf, type PageGeom } from '../../pdf/src/renderer/annotations'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import {
  buildSavePdfRequest,
  startPdfEditDocument,
  type PdfEditDocument,
} from '../src/renderer/editors/pdf/edit'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import {
  advancePlace,
  clampZoom,
  dragPlace,
  firstPlace,
  pdfToStrip,
  reachesAdvance,
  resizeZoom,
  stripToPdf,
  zoomBox,
  zoomLabel,
  zoomNextPage,
  zoomStartPage,
  zoomSubGeom,
  ZOOM_ADVANCE_RATIO,
  ZOOM_DEFAULT,
  ZOOM_WRITING_PREFS_KEY,
  type ZoomBox,
} from '../src/renderer/editors/pdf/features/ink/zoom/zoomModel'
import {
  ZOOM_PICTURE_DELAY_MS,
  ZoomPicture,
} from '../src/renderer/editors/pdf/features/ink/zoom/ZoomPicture'
import { pdfPageGeom, type PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { FINGER_TAP_PREFS_KEY } from '../src/renderer/editors/shared/penInput'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { translateMobile } from '../src/renderer/i18n/strings'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))
const tr = (key: Parameters<typeof translateMobile>[1], params?: Record<string, string>) =>
  translateMobile('ko', key, params)

type Ink = Extract<DrawingInput, { kind: 'ink' }>
type Kind = 'pen' | 'touch'

// ── the model ───────────────────────────────────────────────────────────────

describe('zoom model', () => {
  const geoms: PageGeom[] = [0, 90, 180, 270].flatMap((rot) => [
    { pw: 400, ph: 500, rot },
    { pw: 612, ph: 792, rot, x0: 30, y0: -12 },
    { pw: 1200, ph: 1000, rot, x0: 5, y0: 7, userUnit: 2 },
  ])

  it('maps the strip onto the box on every rotation, crop origin and user unit', () => {
    for (const g of geoms) {
      const box = { x: 37.5, y: 61.25 }
      const sub = zoomSubGeom(g, box)
      for (const [vx, vy] of [
        [0, 0],
        [12.5, 3],
        [80, 40.75],
      ] as const) {
        const want = viewToPdf(g, box.x + vx, box.y + vy)
        const got = viewToPdf(sub, vx, vy)
        expect(got[0]).toBeCloseTo(want[0], 6)
        expect(got[1]).toBeCloseTo(want[1], 6)
        // and back: a PDF point shows at the same strip place
        const back = pdfToView(sub, want[0], want[1])
        expect(back[0]).toBeCloseTo(vx, 6)
        expect(back[1]).toBeCloseTo(vy, 6)
      }
      // a strip point at zoom 2.5 is a fifth-and-a-half of it in the box
      const p = stripToPdf(g, box, 2.5, 100, 50)
      const v = viewToPdf(g, box.x + 40, box.y + 20)
      expect(p[0]).toBeCloseTo(v[0], 6)
      expect(p[1]).toBeCloseTo(v[1], 6)
      const s = pdfToStrip(g, box, 2.5, p[0], p[1])
      expect(s[0]).toBeCloseTo(100, 6)
      expect(s[1]).toBeCloseTo(50, 6)
    }
  })

  const strip = { width: 400, height: 160 }
  const page = { width: 600, height: 800 }

  it('keeps the zoom in range and the box on the page', () => {
    expect(clampZoom(ZOOM_DEFAULT, strip, page)).toBe(2.5)
    expect(clampZoom(20, strip, page)).toBe(6)
    expect(clampZoom(0.2, strip, page)).toBe(1.5)
    // a page narrower than the strip at 1.5x: the box may not be wider than the page
    expect(clampZoom(1.5, strip, { width: 200, height: 800 })).toBe(2)
    const box = zoomBox({ pageIndex: 0, x: 590, y: -5, lineStartX: 0 }, 2.5, strip, page)
    expect(box).toEqual({ pageIndex: 0, x: 440, y: 0, w: 160, h: 64 })
  })

  it('moves right by 80% of the box, then to the right edge, then to the next line', () => {
    const at = (x: number, y = 100): ZoomBox => ({ pageIndex: 0, x, y, w: 160, h: 64 })
    expect(advancePlace(at(48), 48, page, { page: null })).toEqual({
      place: { pageIndex: 0, x: 48 + 128, y: 100, lineStartX: 48 },
      kind: 'right',
    })
    // 300 + 128 = 428 still fits (right edge 440)
    expect(advancePlace(at(300), 48, page, { page: null }).place.x).toBe(428)
    // past the right edge: it first reaches the edge
    expect(advancePlace(at(400), 48, page, { page: null })).toMatchObject({
      place: { x: 440, y: 100 },
      kind: 'right',
    })
    // at the edge: the next line, from where the line started
    expect(advancePlace(at(440), 48, page, { page: null })).toEqual({
      place: { pageIndex: 0, x: 48, y: 164, lineStartX: 48 },
      kind: 'line',
    })
  })

  it('goes to the next page after the last line, and stays on the last page', () => {
    const bottom: ZoomBox = { pageIndex: 2, x: 440, y: 736, w: 160, h: 64 }
    expect(advancePlace(bottom, 48, page, { page: { width: 500, height: 700 } })).toEqual({
      place: { pageIndex: 3, x: 48, y: 700 * 0.06, lineStartX: 48 },
      kind: 'page',
    })
    expect(advancePlace(bottom, 48, page, { page: null }).kind).toBe('none')
    // a last line that does not fit whole is the bottom of the page
    const low: ZoomBox = { ...bottom, y: 700 }
    expect(advancePlace(low, 48, page, { page: null }).place).toMatchObject({ x: 48, y: 736 })
  })

  it('goes to the page the order shown names, and opens on a page that takes writing', () => {
    const bottom: ZoomBox = { pageIndex: 2, x: 440, y: 736, w: 160, h: 64 }
    const step = advancePlace(bottom, 48, page, {
      page: { width: 500, height: 700 },
      pageIndex: 7,
    })
    expect(step.place.pageIndex).toBe(7)
    // shown: 0, the note page 4, 1, 2, 3; page 2 is marked for deletion
    const shown = [0, 4, 1, 2, 3]
    const deleted = new Set([2])
    expect(zoomNextPage(shown, deleted, 0)).toBe(4)
    expect(zoomNextPage(shown, deleted, 4)).toBe(1)
    expect(zoomNextPage(shown, deleted, 1)).toBe(3)
    expect(zoomNextPage(shown, deleted, 3)).toBeNull()
    expect(zoomNextPage(shown, deleted, 9)).toBeNull()
    // the note page in view is where the box opens; a deleted one gives the next shown page
    expect(zoomStartPage(shown, deleted, 4)).toBe(4)
    expect(zoomStartPage(shown, deleted, 2)).toBe(3)
    expect(zoomStartPage([0, 1], new Set([1]), 1)).toBe(0)
    expect(zoomStartPage([0], new Set([0]), 0)).toBeNull()
  })

  it('says when a stroke reaches past the advance line', () => {
    const g: PageGeom = { pw: 600, ph: 800, rot: 90 }
    const box: ZoomBox = { pageIndex: 0, x: 100, y: 50, w: 160, h: 64 }
    const line = box.x + box.w * ZOOM_ADVANCE_RATIO
    const path = (vx: number) => [...viewToPdf(g, 110, 70), ...viewToPdf(g, vx, 80)]
    expect(reachesAdvance(g, box, [path(line - 1)])).toBe(false)
    expect(reachesAdvance(g, box, [path(line + 1)])).toBe(true)
  })

  it('drags the box on its page and resizes it by its corner', () => {
    const start: ZoomBox = { pageIndex: 1, x: 100, y: 100, w: 160, h: 64 }
    expect(dragPlace(start, 30, -20, page)).toEqual({
      pageIndex: 1,
      x: 130,
      y: 80,
      lineStartX: 130,
    })
    expect(dragPlace(start, 1000, 1000, page)).toMatchObject({ x: 440, y: 736 })
    // twice as wide → half the zoom
    expect(resizeZoom(start, 160, 0, strip, page)).toBeCloseTo(1.5, 6)
    expect(resizeZoom(start, -80, 0, strip, page)).toBeCloseTo(5, 6)
    // the taller drag decides: 64 → 32 high is 5x
    expect(resizeZoom(start, -10, -32, strip, page)).toBeCloseTo(5, 6)
    expect(zoomLabel(2.5)).toBe('2.5')
    expect(zoomLabel(3)).toBe('3')
  })

  it('first sits at the line margin, under what is scrolled away', () => {
    expect(firstPlace(4, page, { width: 160, height: 64 })).toEqual({
      pageIndex: 4,
      x: 48,
      y: 48,
      lineStartX: 48,
    })
    expect(firstPlace(0, page, { width: 160, height: 64 }, 300).y).toBe(300)
    expect(firstPlace(0, page, { width: 160, height: 64 }, 790).y).toBe(736)
  })
})

// ── the strip in the editor ─────────────────────────────────────────────────

function pointer(
  el: Element,
  type: string,
  id: number,
  kind: Kind,
  [x, y]: [number, number],
  held = 1,
) {
  act(() => {
    el.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: id,
        pointerType: kind,
        clientX: x,
        clientY: y,
        pressure: kind === 'touch' ? 1 : 0.5,
        button: type === 'pointermove' ? -1 : 0,
        buttons: type === 'pointerup' ? 0 : held,
      }),
    )
  })
}

/** A straight stroke of `steps` moves; `held` are the pointer's buttons (1 | 32 = side button). */
function line(
  el: Element,
  id: number,
  kind: Kind,
  from: [number, number],
  to: [number, number],
  held = 1,
) {
  const steps = 12
  pointer(el, 'pointerdown', id, kind, from, held)
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    pointer(
      el,
      'pointermove',
      id,
      kind,
      [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t],
      held,
    )
  }
  pointer(el, 'pointerup', id, kind, to, held)
}

const roots: { root: Root; host: HTMLElement }[] = []
function mount(node: ReactNode): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  act(() => {
    root.render(
      <BackStackProvider>
        <MobileLocaleProvider lang="ko">{node}</MobileLocaleProvider>
      </BackStackProvider>,
    )
  })
  return host
}

async function textPdf(pages: number, rotate = 0): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([400, 500])
    page.drawText(`Page ${i + 1}`, { x: 40, y: 400, size: 14, font })
    if (rotate) page.setRotation(degrees(rotate))
  }
  return doc.save({ useObjectStreams: false })
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

function fakeHost(fileBytes: Uint8Array) {
  const toasts: string[] = []
  const client = {
    getAppPrefs: async () => ({
      lang: 'ko',
      theme: 'system',
      hwpDefaultFormat: 'hwp',
      aiEnabled: false,
    }),
    readFileBytes: async () => ({ bytesBase64: toBase64(fileBytes) }),
    saveFileBytes: async () => ({}),
    recoveryWrite: async () => ({ ok: true }),
    recoveryDiscard: async () => ({ ok: true }),
  } as unknown as MobileClient
  const host: EditorHost = {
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
  return { host, toasts }
}

const session = (): MobileDocSession => ({
  sessionId: 's1',
  docKey: 'k1',
  name: 'sample.pdf',
  ext: 'pdf',
  format: 'pdf',
  writable: true,
  ephemeral: false,
})

const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []

async function startDoc(pages = 1, rotate = 0) {
  const bytes = await textPdf(pages, rotate)
  const fake = fakeHost(bytes)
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
  const doc = startPdfEditDocument(fake.host, model, {
    session: session(),
    unlockProbe: pcUnlockProbe,
  })
  docs.push(doc)
  return { doc, edit: doc.editSession, model, fake }
}

function mountWorkspace(doc: PdfEditDocument): HTMLElement {
  const Workspace = doc.Workspace
  return mount(
    <Workspace
      frame={{
        docTitle: 'sample.pdf',
        docFormat: 'pdf' as const,
        saveState: 'saved' as const,
        mode: 'edit',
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
      }}
      mode="edit"
      canEdit
      lang="ko"
      theme="dark"
    />,
  )
}

const q = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const click = (testId: string) => act(() => q(testId)!.click())
const inks = (edit: PdfEditDocument['editSession']) =>
  edit.store.getSnapshot().drawings.map((d) => d.input) as Ink[]

/** Turns [Zoom writing] on from the bar (its own button since 2026-12-22). */
function openZoom() {
  if (!q('pdf-ink-zoom')) click('pdf-ink-expand')
  click('pdf-ink-zoom')
}

/** The box as the overlay says it (view units) and the page scale (CSS px per view unit). */
function boxNow(): ZoomBox & { scale: number } {
  const el = q('pdf-ink-zoom-box')!
  const [x, y, w, h] = el.dataset.box!.split(',').map(Number) as [number, number, number, number]
  return { pageIndex: Number(el.dataset.page), x, y, w, h, scale: parseFloat(el.style.left) / x }
}

const stripWrite = () => q('pdf-ink-zoom-area')!.querySelector('.m-pdf-ink-write')!

async function settle() {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5))
    })
  }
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
  window.localStorage.clear()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as never)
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

describe('zoom writing strip', () => {
  it('opens from the pen menu, and on a phone takes the bottom bar’s place until closed', async () => {
    const { doc } = await startDoc()
    mountWorkspace(doc)
    expect(q('pdf-ink-dock')).not.toBeNull()
    openZoom()
    await settle()
    expect(q('pdf-ink-zoom-strip')!.dataset.layout).toBe('phone')
    expect(q('pdf-ink-dock')).toBeNull()
    // three pen slots on a phone, the eraser, undo (nothing to take back yet) and close
    expect(q('pdf-ink-zoom-slot-2')).not.toBeNull()
    expect(q('pdf-ink-zoom-slot-3')).toBeNull()
    expect(q('pdf-ink-zoom-eraser')).not.toBeNull()
    expect((q('pdf-ink-zoom-undo') as HTMLButtonElement).disabled).toBe(true)
    // the box sits on the page at the line margin; 2.5x of a 390 px strip is 156 view units
    const box = boxNow()
    expect(box).toMatchObject({ pageIndex: 0, x: 400 * 0.08, y: 500 * 0.06 })
    expect(box.w).toBeCloseTo(390 / 2.5, 6)
    click('pdf-ink-zoom-close')
    expect(q('pdf-ink-zoom-strip')).toBeNull()
    expect(q('pdf-ink-zoom-box')).toBeNull()
    expect(q('pdf-ink-dock')).not.toBeNull()
  })

  it('keeps the tablet row above and shows the zoom', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true })
    const { doc } = await startDoc()
    mountWorkspace(doc)
    openZoom()
    await settle()
    expect(q('pdf-ink-zoom-strip')!.dataset.layout).toBe('tablet')
    expect(q('pdf-ink-dock')).not.toBeNull()
    expect(q('pdf-ink-zoom-slot-3')).not.toBeNull()
    expect(q('pdf-ink-zoom-title')!.textContent).toBe(tr('pdfInkZoomTitle', { zoom: '2.5' }))
  })

  it('writes into the box, smaller, as a stroke of the same page', async () => {
    const { doc, edit, model } = await startDoc()
    mountWorkspace(doc)
    openZoom()
    await settle()
    const box = boxNow()
    const zoom = 390 / box.w
    line(stripWrite(), 1, 'pen', [20, 80], [200, 80])
    const [d] = inks(edit)
    expect(d).toMatchObject({ kind: 'ink', pageIndex: 0, tool: 'fountain', width: 2 })
    const g = pdfPageGeom(model, 0)
    const [x1, y1] = stripToPdf(g, box, zoom, 20, 80)
    const [x2] = stripToPdf(g, box, zoom, 200, 80)
    const path = d!.paths[0]!
    const xs = path.filter((_, i) => i % 2 === 0)
    const ys = path.filter((_, i) => i % 2 === 1)
    expect(Math.min(...xs)).toBeCloseTo(x1, 0)
    expect(Math.max(...xs)).toBeCloseTo(x2, 0)
    for (const y of ys) expect(y).toBeCloseTo(y1, 1)
    // the pen keeps its page width (the strip shows it larger)
    expect(d!.width).toBe(2)
    // the box did not move: the stroke stayed before the advance line
    expect(boxNow().x).toBeCloseTo(box.x, 6)
    // the save request writes it as any pen stroke of the page
    expect(buildSavePdfRequest(edit.store.getSnapshot(), model).drawings).toEqual([d])
  })

  it('writes on a turned page where the strip shows it', async () => {
    const { doc, edit, model } = await startDoc(1, 90)
    mountWorkspace(doc)
    openZoom()
    await settle()
    const box = boxNow()
    const zoom = 390 / box.w
    line(stripWrite(), 1, 'pen', [30, 60], [150, 60])
    const g = pdfPageGeom(model, 0)
    expect(g.rot).toBe(90)
    const path = inks(edit)[0]!.paths[0]!
    // every point shows on the strip's line y = 60, between x 30 and 150
    for (let i = 0; i + 1 < path.length; i += 2) {
      const [sx, sy] = pdfToStrip(g, box, zoom, path[i]!, path[i + 1]!)
      expect(sy).toBeCloseTo(60, 0)
      expect(sx).toBeGreaterThan(29)
      expect(sx).toBeLessThan(151)
    }
  })

  it('moves the box right past the advance line, and [Next] at once', async () => {
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    openZoom()
    await settle()
    const box = boxNow()
    // written past 80% of the strip (312 px): the box moves on by 80% of its width
    line(stripWrite(), 1, 'pen', [250, 80], [350, 80])
    expect(inks(edit)).toHaveLength(1)
    expect(boxNow().x).toBeCloseTo(box.x + box.w * ZOOM_ADVANCE_RATIO, 6)
    expect(boxNow().y).toBeCloseTo(box.y, 6)
    // [Next]: to the page's right edge (400 - w), then the next line at the line start
    click('pdf-ink-zoom-next')
    expect(boxNow().x).toBeCloseTo(400 - box.w, 6)
    click('pdf-ink-zoom-next')
    expect(boxNow().x).toBeCloseTo(box.x, 6)
    expect(boxNow().y).toBeCloseTo(box.y + box.h, 6)
  })

  it('goes on to the next page after the last line', async () => {
    const { doc } = await startDoc(2)
    mountWorkspace(doc)
    openZoom()
    await settle()
    const start = boxNow()
    for (let i = 0; i < 40 && boxNow().pageIndex === 0; i++) click('pdf-ink-zoom-next')
    const next = boxNow()
    expect(next.pageIndex).toBe(1)
    expect(next.x).toBeCloseTo(start.x, 6)
    expect(next.y).toBeCloseTo(500 * 0.06, 6)
  })

  it('goes on in the shown order: to an unsaved note page, past a page marked for deletion', async () => {
    const { doc, edit } = await startDoc(3)
    // a note page after page 0 (shown 0, 3, 1, 2), and page 1 marked for deletion
    const plan = edit.services.dispatch([
      { op: 'insertBlankPage', after: 0, pageIndex: 3, width: 300, height: 400 },
      { op: 'deletePage', pageIndex: 1 },
    ] as never)
    expect(plan.failures).toEqual([])
    mountWorkspace(doc)
    openZoom()
    await settle()
    const start = boxNow()
    expect(start.pageIndex).toBe(0)
    for (let i = 0; i < 40 && boxNow().pageIndex === 0; i++) click('pdf-ink-zoom-next')
    const onNote = boxNow()
    expect(onNote.pageIndex).toBe(3)
    // placed on the note page by its own size (300 x 400)
    expect(onNote.y).toBeCloseTo(400 * 0.06, 6)
    expect(onNote.x + onNote.w).toBeLessThanOrEqual(300 + 1e-6)
    // written on there as a stroke of that page
    line(stripWrite(), 1, 'pen', [40, 80], [120, 80])
    expect(inks(edit).at(-1)!.pageIndex).toBe(3)
    for (let i = 0; i < 40 && boxNow().pageIndex === 3; i++) click('pdf-ink-zoom-next')
    // page 1 goes away on save: the box skips it
    expect(boxNow().pageIndex).toBe(2)
  })

  it('shows the paper of a note page that is not in the file yet, where the box is', async () => {
    const { doc, edit } = await startDoc(1)
    const plan = edit.services.dispatch([
      { op: 'insertBlankPage', after: 0, pageIndex: 1, width: 400, height: 500, paper: 'lined' },
    ] as never)
    expect(plan.failures).toEqual([])
    mountWorkspace(doc)
    openZoom()
    await settle()
    const area = q('pdf-ink-zoom-area')!
    expect(area.querySelector('[data-testid="pdf-note-paper"]')).toBeNull()
    expect(area.querySelector('.m-pdf-zoom-picture')).not.toBeNull()
    for (let i = 0; i < 40 && boxNow().pageIndex === 0; i++) click('pdf-ink-zoom-next')
    const box = boxNow()
    expect(box.pageIndex).toBe(1)
    // the paper takes the place of the picture of the page before it
    expect(area.querySelector('.m-pdf-zoom-picture')).toBeNull()
    const lines = [...area.querySelectorAll('[data-testid="pdf-note-paper"] line')]
    const pageLines = [
      ...document.querySelectorAll(
        '.m-pdf-page[data-page="1"] [data-testid="pdf-note-paper"] line',
      ),
    ]
    expect(lines.length).toBeGreaterThan(5)
    expect(lines).toHaveLength(pageLines.length)
    // each line where the box shows it: the page's place, less the box corner, times the zoom
    const zoom = 390 / box.w
    const y = (el: Element) => Number(el.getAttribute('y1'))
    lines.forEach((el, i) =>
      expect(y(el)).toBeCloseTo((y(pageLines[i]!) / box.scale - box.y) * zoom, 1),
    )
  })

  it('never keeps the picture of another page, also when the new one cannot be drawn', async () => {
    const drawable = {
      rotate: 0,
      view: [0, 0, 400, 500],
      getViewport: () => ({ width: 400, height: 500 }),
      render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
      getAnnotations: async () => [],
    }
    const proxy = {
      getPage: async (n: number) => {
        if (n > 1) throw new Error('no such page')
        return drawable
      },
    } as unknown as PDFDocumentProxy
    let show: (at: { page: number; x: number }) => void = () => {}
    function Picture() {
      const [at, setAt] = useState({ page: 0, x: 0 })
      show = setAt
      return (
        <ZoomPicture
          doc={proxy}
          pageIndex={at.page}
          geom={{ pw: 400, ph: 500, rot: 0 }}
          x={at.x}
          y={0}
          zoom={2}
          width={300}
          height={100}
        />
      )
    }
    const drawn = () =>
      act(async () => {
        await new Promise((r) => setTimeout(r, ZOOM_PICTURE_DELAY_MS + 40))
      })
    const host = mount(<Picture />)
    await drawn()
    const first = host.querySelector('canvas')
    expect(first).not.toBeNull()
    // moved on the same page: the old picture stays until the new one is there
    act(() => show({ page: 0, x: 50 }))
    expect(host.querySelector('canvas')).toBe(first)
    await drawn()
    expect(host.querySelector('canvas')).not.toBe(first)
    // another page: gone at once
    act(() => show({ page: 1, x: 50 }))
    expect(host.querySelector('canvas')).toBeNull()
    await drawn()
    expect(host.querySelector('canvas')).toBeNull()
  })

  it('shows erased saved strokes gone while the eraser goes on over a slow page', async () => {
    const marks = new Map<string, unknown>()
    const renders: { hidden: string[]; canvas: HTMLCanvasElement; finish(): Promise<void> }[] = []
    const proxy = {
      annotationStorage: {
        getRawValue: (id: string) => marks.get(id),
        setValue: (id: string, value: unknown) => void marks.set(id, value),
        remove: (id: string) => void marks.delete(id),
      },
      getPage: async () => ({
        rotate: 0,
        view: [0, 0, 400, 500],
        getViewport: () => ({ width: 400, height: 500 }),
        getAnnotations: async () => [],
        render: ({ canvas }: { canvas: HTMLCanvasElement }) => {
          let done = () => {}
          let fail = (_: Error) => {}
          const promise = new Promise<void>((resolve, reject) => {
            done = resolve
            fail = reject
          })
          renders.push({
            hidden: [...marks.keys()],
            canvas,
            finish: () => act(async () => done()),
          })
          return { promise, cancel: () => fail(new Error('cancelled')) }
        },
      }),
    } as unknown as PDFDocumentProxy
    let erase: (hidden: string[]) => void = () => {}
    function Picture() {
      const [hidden, setHidden] = useState<string[]>([])
      erase = setHidden
      return (
        <ZoomPicture
          doc={proxy}
          pageIndex={0}
          geom={{ pw: 400, ph: 500, rot: 0 }}
          x={0}
          y={0}
          zoom={2}
          width={300}
          height={100}
          hiddenAnnotIds={hidden}
        />
      )
    }
    const wait = () =>
      act(async () => {
        await new Promise((r) => setTimeout(r, ZOOM_PICTURE_DELAY_MS + 40))
      })
    const host = mount(<Picture />)
    const shown = () => host.querySelector('canvas')
    await wait()
    await renders[0]!.finish()
    expect(shown()).toBe(renders[0]!.canvas)
    // one more stroke goes while each render is under way
    act(() => erase(['1R']))
    await wait()
    act(() => erase(['1R', '2R']))
    await wait()
    act(() => erase(['1R', '2R', '3R']))
    await wait()
    expect(renders.map((r) => r.hidden)).toEqual([[], ['1R']])
    await renders[1]!.finish()
    expect(shown()).toBe(renders[1]!.canvas)
    // then the picture is drawn once more, with the list of the moment
    expect(renders.map((r) => r.hidden).slice(2)).toEqual([['1R', '2R', '3R']])
    await renders[2]!.finish()
    expect(shown()).toBe(renders[2]!.canvas)
    expect(renders).toHaveLength(3)
  })

  it('shows unsaved highlights, text boxes and signatures under the pen', async () => {
    const { doc, edit, model } = await startDoc()
    mountWorkspace(doc)
    openZoom()
    await settle()
    const box = boxNow()
    const g = pdfPageGeom(model, 0)
    const [x1, y1] = viewToPdf(g, box.x + 10, box.y + 10)
    const [x2, y2] = viewToPdf(g, box.x + 90, box.y + 30)
    const rect = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]
    let plan: ReturnType<typeof edit.services.dispatch>
    act(() => {
      plan = edit.services.dispatch([
        {
          op: 'addMarkup',
          markup: {
            pageIndex: 0,
            type: 'highlight',
            color: [1, 1, 0],
            quads: [[x1, y1, x2, y1, x1, y2, x2, y2]],
          },
        },
        {
          op: 'addDrawing',
          drawing: {
            kind: 'freetext',
            pageIndex: 0,
            rect,
            text: 'boxed',
            font: 'arial',
            bold: false,
            fontSize: 12,
            color: [0, 0, 0],
          },
        },
        {
          op: 'addDrawing',
          drawing: { kind: 'image', pageIndex: 0, rect, image: 'AAAA' },
        },
      ] as never)
    })
    expect(plan!.failures).toEqual([])
    await settle()
    const area = q('pdf-ink-zoom-area')!
    const mark = area.querySelector<HTMLElement>('[data-type="highlight"]')!
    const zoom = 390 / box.w
    expect(parseFloat(mark.style.left)).toBeCloseTo(10 * zoom, 3)
    expect(parseFloat(mark.style.top)).toBeCloseTo(10 * zoom, 3)
    expect(parseFloat(mark.style.width)).toBeCloseTo(80 * zoom, 3)
    const text = area.querySelector<HTMLElement>('[data-testid="pdf-text-box"]')!
    expect(text.dataset.text).toBe('boxed')
    expect(parseFloat(text.style.left)).toBeCloseTo(10 * zoom, 3)
    expect(area.querySelector('[data-testid="pdf-sign-placed"] img')).not.toBeNull()
    // only shown: the pen writes over them
    line(stripWrite(), 1, 'pen', [20, 80], [200, 80])
    expect(edit.store.getSnapshot().drawings).toHaveLength(3)
  })

  it('leaves the box where it is while a stroke is being written', async () => {
    const { doc, edit, model } = await startDoc()
    mountWorkspace(doc)
    openZoom()
    await settle()
    const before = boxNow()
    const el = stripWrite()
    pointer(el, 'pointerdown', 1, 'pen', [10, 80])
    pointer(el, 'pointermove', 1, 'pen', [70, 80])
    click('pdf-ink-zoom-next')
    const boxEl = q('pdf-ink-zoom-box')!
    pointer(boxEl, 'pointerdown', 5, 'touch', [100, 100])
    pointer(boxEl, 'pointermove', 5, 'touch', [130, 140])
    pointer(boxEl, 'pointerup', 5, 'touch', [130, 140])
    const handle = q('pdf-ink-zoom-resize')!
    pointer(handle, 'pointerdown', 6, 'touch', [300, 300])
    pointer(handle, 'pointermove', 6, 'touch', [260, 300])
    pointer(handle, 'pointerup', 6, 'touch', [260, 300])
    pointer(stripWrite(), 'pointermove', 1, 'pen', [90, 80])
    pointer(stripWrite(), 'pointerup', 1, 'pen', [100, 80])
    expect(boxNow()).toEqual(before)
    const g = pdfPageGeom(model, 0)
    const zoom = 390 / before.w
    const path = inks(edit)[0]!.paths[0]!
    expect(path[0]!).toBeCloseTo(stripToPdf(g, before, zoom, 10, 80)[0], 0)
    expect(path.at(-2)!).toBeCloseTo(stripToPdf(g, before, zoom, 100, 80)[0], 0)
    // with the pen up [Next] moves it again
    click('pdf-ink-zoom-next')
    expect(boxNow().x).toBeGreaterThan(before.x)
  })

  it('drags the box with a finger and resizes it by its corner, kept on this device', async () => {
    const { doc } = await startDoc()
    mountWorkspace(doc)
    openZoom()
    await settle()
    const box = boxNow()
    const el = q('pdf-ink-zoom-box')!
    pointer(el, 'pointerdown', 5, 'touch', [100, 100])
    pointer(el, 'pointermove', 5, 'touch', [100 + 20 * box.scale, 100 + 30 * box.scale])
    pointer(el, 'pointerup', 5, 'touch', [100 + 20 * box.scale, 100 + 30 * box.scale])
    const moved = boxNow()
    expect(moved.x).toBeCloseTo(box.x + 20, 6)
    expect(moved.y).toBeCloseTo(box.y + 30, 6)

    // the corner made smaller by a third of the width: the zoom grows by half
    const handle = q('pdf-ink-zoom-resize')!
    const dx = -(moved.w / 3) * moved.scale
    pointer(handle, 'pointerdown', 6, 'touch', [300, 300])
    pointer(handle, 'pointermove', 6, 'touch', [300 + dx, 300])
    pointer(handle, 'pointerup', 6, 'touch', [300 + dx, 300])
    const resized = boxNow()
    expect(resized.x).toBeCloseTo(moved.x, 6)
    expect(resized.w).toBeCloseTo((moved.w * 2) / 3, 4)
    expect(JSON.parse(window.localStorage.getItem(ZOOM_WRITING_PREFS_KEY)!).zoom).toBeCloseTo(
      3.75,
      4,
    )
  })

  it('takes back its own strokes with undo, and erases with the eraser', async () => {
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    openZoom()
    await settle()
    line(stripWrite(), 1, 'pen', [20, 50], [200, 50])
    line(stripWrite(), 2, 'pen', [20, 110], [200, 110])
    expect(inks(edit)).toHaveLength(2)
    expect((q('pdf-ink-zoom-undo') as HTMLButtonElement).disabled).toBe(false)
    click('pdf-ink-zoom-undo')
    expect(inks(edit)).toHaveLength(1)
    expect(inks(edit)[0]!.paths[0]![1]).toBeGreaterThan(0)
    click('pdf-ink-zoom-undo')
    expect(inks(edit)).toHaveLength(0)
    expect((q('pdf-ink-zoom-undo') as HTMLButtonElement).disabled).toBe(true)

    // the eraser (whole strokes by default) takes a stroke the pen crosses in the strip
    line(stripWrite(), 3, 'pen', [20, 80], [200, 80])
    expect(inks(edit)).toHaveLength(1)
    click('pdf-ink-zoom-eraser')
    expect(q('pdf-ink-zoom-area')!.querySelector('.m-pdf-ink-write')).toBeNull()
    const erase = q('pdf-ink-zoom-area')!.querySelector('.m-pdf-ink-erase')!
    line(erase, 4, 'pen', [100, 40], [100, 120])
    expect(inks(edit)).toHaveLength(0)
    // back to a pen slot: it writes again
    click('pdf-ink-zoom-slot-1')
    expect(stripWrite()).not.toBeNull()
  })

  /** Fingers `ids` land together on `el` and lift at once. */
  function fingerTap(el: Element, ids: number[]) {
    for (const id of ids) pointer(el, 'pointerdown', id, 'touch', [150 + id, 60])
    for (const id of ids) pointer(el, 'pointerup', id, 'touch', [150 + id, 60])
  }
  // fingers that land just after a pen lifted are a palm (penInput.ts palmGuardMs)
  const pastPalmGuard = () => new Promise((done) => setTimeout(done, 320))

  it('shares the app history: the strip undo, the bar redo, and finger taps on the strip and page', async () => {
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    openZoom()
    await settle()
    line(stripWrite(), 1, 'pen', [20, 50], [200, 50])
    line(stripWrite(), 2, 'pen', [20, 110], [200, 110])
    expect(inks(edit)).toHaveLength(2)
    click('pdf-ink-zoom-undo')
    expect(inks(edit)).toHaveLength(1)
    // the app's redo brings the strip's stroke back: one history
    act(() => void edit.store.redo())
    expect(inks(edit)).toHaveLength(2)

    await pastPalmGuard()
    fingerTap(q('pdf-ink-zoom-area')!, [11, 12])
    expect(inks(edit)).toHaveLength(1)
    fingerTap(document.querySelector('.m-pdf-page')!, [13, 14])
    expect(inks(edit)).toHaveLength(0)
    fingerTap(q('pdf-ink-zoom-area')!, [15, 16, 17])
    expect(inks(edit)).toHaveLength(1)
  })

  it('leaves finger taps alone when the switch is off', async () => {
    window.localStorage.setItem(FINGER_TAP_PREFS_KEY, 'false')
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    openZoom()
    await settle()
    line(stripWrite(), 1, 'pen', [20, 50], [200, 50])
    await pastPalmGuard()
    fingerTap(q('pdf-ink-zoom-area')!, [11, 12])
    expect(inks(edit)).toHaveLength(1)
  })

  it('erases with the pen side button in the strip, also while a page tool takes that button', async () => {
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    // the lasso is on: the page-wide side-button path is listening, but the strip is no page
    click('pdf-tool-lasso')
    openZoom()
    await settle()
    line(stripWrite(), 1, 'pen', [20, 80], [200, 80])
    expect(inks(edit)).toHaveLength(1)
    line(stripWrite(), 2, 'pen', [100, 40], [100, 120], 1 | 32)
    expect(inks(edit)).toHaveLength(0)
    // and the pen writes again once the button is let go
    line(stripWrite(), 3, 'pen', [20, 60], [200, 60])
    expect(inks(edit)).toHaveLength(1)
  })

  it('closes when edit mode ends', async () => {
    const { doc } = await startDoc()
    const host = mountWorkspace(doc)
    openZoom()
    await settle()
    expect(q('pdf-ink-zoom-strip')).not.toBeNull()
    void host
    const Workspace = doc.Workspace
    act(() => {
      roots[0]!.root.render(
        <BackStackProvider>
          <MobileLocaleProvider lang="ko">
            <Workspace
              frame={{
                docTitle: 'sample.pdf',
                docFormat: 'pdf' as const,
                saveState: 'saved' as const,
                mode: 'view',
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
              }}
              mode="view"
              canEdit
              lang="ko"
              theme="dark"
            />
          </MobileLocaleProvider>
        </BackStackProvider>,
      )
    })
    await settle()
    expect(q('pdf-ink-zoom-strip')).toBeNull()
  })
})
