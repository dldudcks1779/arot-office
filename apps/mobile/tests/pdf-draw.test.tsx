// Mobile PDF drawing (track T2, PDF-T6, spec 3.5): the pen/finger rule and its memory,
// palm rejection, drawings equal to what the PC DrawLayer records for the same pointer
// path, the eraser, and nothing changing outside edit mode.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { PageGeom } from '../../pdf/src/renderer/annotations'
import { MARKUP_PALETTE, pdfToView } from '../../pdf/src/renderer/annotations'
import { DrawLayer, type DrawTool } from '../../pdf/src/renderer/DrawLayer'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import {
  startPdfEditDocument,
  type Op,
  type PdfEditDocument,
} from '../src/renderer/editors/pdf/edit'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import {
  createPenInputRouter,
  loadPenPrefs,
  PEN_PREFS_KEY,
  savePenPrefs,
  startStroke,
  type DrawShapeTool,
} from '../src/renderer/editors/pdf/features/draw'
import { DrawPageLayer } from '../src/renderer/editors/pdf/features/draw/DrawPageLayer'
import {
  DEFAULT_INK_PRESETS,
  DEFAULT_INK_SETTINGS,
  INK_BAR_GEOMETRY,
  INK_PRESETS_KEY,
  INK_SETTINGS_KEY,
  loadInkPresets,
  loadInkSettings,
  inkPhoneRows,
  inkRowCapacity,
} from '../src/renderer/editors/pdf/features/ink'
import { HAND_HIGHLIGHTER_KEY } from '../src/renderer/editors/pdf/features/ink/handHighlighterPrefs'
import { DEFAULT_PEN_SLOTS } from '../src/renderer/editors/pdf/features/annot/penSlots'
import { FINGER_TAP_PREFS_KEY } from '../src/renderer/editors/shared/penInput'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { translateMobile } from '../src/renderer/i18n/strings'
import { spyScrollTop, stageItemsAbovePages } from './helpers/pdfStageLayout'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))
const tr = (key: Parameters<typeof translateMobile>[1]) => translateMobile('ko', key)

// ── pointer helpers ─────────────────────────────────────────────────────────

type Kind = 'pen' | 'touch' | 'mouse'

function pointer(el: Element, type: string, id: number, kind: Kind, x: number, y: number) {
  let event!: PointerEvent
  act(() => {
    event = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: id,
      pointerType: kind,
      clientX: x,
      clientY: y,
      button: 0,
    })
    el.dispatchEvent(event)
  })
  return event
}

/** down at the first point, move through the rest, up at the last. */
function stroke(el: Element, id: number, kind: Kind, points: [number, number][]) {
  pointer(el, 'pointerdown', id, kind, ...points[0]!)
  for (const p of points.slice(1)) pointer(el, 'pointermove', id, kind, ...p)
  pointer(el, 'pointerup', id, kind, ...points.at(-1)!)
}

// ── mounting ────────────────────────────────────────────────────────────────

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

async function textPdf(pages: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const text of pages) {
    doc.addPage([400, 500]).drawText(text, { x: 40, y: 400, size: 14, font })
  }
  return doc.save({ useObjectStreams: false })
}

async function annotSubtypes(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const out: string[] = []
  for (const page of doc.getPages()) {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
    if (!annots) continue
    for (let i = 0; i < annots.size(); i++) {
      out.push(String(annots.lookup(i, PDFDict).get(PDFName.of('Subtype'))))
    }
  }
  return out
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const fromBase64 = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'))

function session(over: Partial<MobileDocSession> = {}): MobileDocSession {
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

function fakeHost(fileBytes: Uint8Array) {
  const saved: Uint8Array[] = []
  const toasts: string[] = []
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
  return { host, saved, toasts }
}

const opened: PdfOpenedDocument[] = []
const docs: PdfEditDocument[] = []

async function startDoc(pages = ['Hello']) {
  const bytes = await textPdf(pages)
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
  return { doc, edit: doc.editSession, fake }
}

function mountWorkspace(doc: PdfEditDocument, mode: 'view' | 'edit' = 'edit'): HTMLElement {
  const Workspace = doc.Workspace
  return mount(
    <Workspace
      frame={{
        docTitle: 'sample.pdf',
        docFormat: 'pdf' as const,
        saveState: 'saved' as const,
        mode,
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
      mode={mode}
      canEdit
      lang="ko"
      theme="dark"
    />,
  )
}

const layerOf = (host: HTMLElement, page = 0) =>
  host.querySelector<SVGSVGElement>(`[data-testid="pdf-draw-layer-${page}"]`)
/** The pens' writing surface on a page (the ink layer, features/ink/layer). */
const writeLayerOf = (host: HTMLElement, page = 0) =>
  host.querySelector<SVGSVGElement>(`[data-testid="pdf-ink-write-layer-${page}"]`)
/** CSS px per PDF unit of the 400×500 test page. */
const scaleOf = (layer: SVGSVGElement) => Number(layer.getAttribute('width')) / 400
const click = (selector: string) =>
  act(() => document.querySelector<HTMLElement>(selector)!.click())
const q = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
/** Turns the pen on with slot `index`, unfolding the phone bar when the slot is in its fold-out row. */
function choosePreset(host: HTMLElement, index: number) {
  if (!host.querySelector(`[data-testid="pdf-ink-preset-${index}"]`)) {
    act(() => host.querySelector<HTMLElement>('[data-testid="pdf-ink-expand"]')!.click())
  }
  act(() => host.querySelector<HTMLElement>(`[data-testid="pdf-ink-preset-${index}"]`)!.click())
}
/** The pen with slot 2 (ballpoint, red, 2 pt: what the old single pen wrote). */
const pressPen = (host: HTMLElement) => choosePreset(host, 2)
/** Opens the pen menu (the phone's sheet, the tablet's window) unless it is open. */
function openPenMenu() {
  if (q('pdf-ink-pen-menu-body')) return
  if (!q('pdf-ink-pen-menu')) click('[data-testid="pdf-ink-expand"]')
  click('[data-testid="pdf-ink-pen-menu"]')
}
/** The "draw with finger too" switch, in the pen menu (opened if needed). */
function fingerSwitch(): HTMLInputElement {
  openPenMenu()
  return q('pdf-ink-switch-finger') as HTMLInputElement
}
/** Shows the phone's fold-out row when `testId` is not in the base row. */
function reach(testId: string) {
  if (!q(testId)) click('[data-testid="pdf-ink-expand"]')
}
/** Draws `shape` next: [Shapes] on, then its window when another shape is drawn now. */
function pickShape(shape: Exclude<DrawShapeTool, 'ink'>) {
  reach('pdf-ink-shapes')
  if (q('pdf-ink-shapes')!.getAttribute('aria-pressed') !== 'true') {
    click('[data-testid="pdf-ink-shapes"]')
  }
  reach('pdf-ink-shapes')
  if (q('pdf-ink-shapes')!.querySelector(`[data-picture="shapes-${shape}"]`)) return
  click('[data-testid="pdf-ink-shapes"]')
  click(`[data-testid="pdf-ink-shape-${shape}"]`)
}
/** The spoken name of a bar button that is named by its contents. */
const spokenName = (el: HTMLElement) =>
  el.getAttribute('aria-label') ?? el.querySelector('.mobile-sr-only')?.textContent ?? ''
/** The document color a bar button's picture shows. */
const pictureColor = (el: HTMLElement) =>
  el.querySelector('[data-ink-color]')?.getAttribute('data-ink-color') ?? null
/** The test ids of a bar row's buttons, in order. */
const rowIds = (row: HTMLElement) =>
  [...row.querySelectorAll('button')].map((b) => b.getAttribute('data-testid'))

/** Lets jsdom run its queued history traversals (popstate) and React finish. */
async function settle() {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5))
    })
  }
}

/** The declarations of the first rule in `file` whose selector list holds `selector`. */
function cssRule(file: string, selector: string): Record<string, string> {
  const css = readFileSync(resolve(__dirname, '../src/renderer/editors/pdf', file), 'utf8')
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (!m[1]!.split(',').some((sel) => sel.trim() === selector)) continue
    return Object.fromEntries(
      m[2]!.split(';').flatMap((d) => {
        const i = d.indexOf(':')
        return i < 0
          ? []
          : [
              [
                d.slice(0, i).trim(),
                d
                  .slice(i + 1)
                  .trim()
                  .replace(/\s+/g, ' '),
              ],
            ]
      }),
    )
  }
  return {}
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
  // jsdom has no pointer capture; the PC layer calls it unguarded
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {}
  }
})

afterAll(() => {
  setEngineAssetLoader(null)
  setSharedPdfEngine(null)
})

beforeEach(() => {
  setSharedPdfEngine(createInThreadPdfEngine())
  window.localStorage.clear()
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

// ── the pen/finger state machine ────────────────────────────────────────────

describe('pen and finger', () => {
  it('lets a finger draw until a pen is used, then the finger moves the view', () => {
    const changes: unknown[] = []
    const router = createPenInputRouter({ onChange: (p) => changes.push(p) })
    expect(router.down(1, 'touch')).toEqual({ route: 'draw', abortLive: false })
    router.up(1)
    expect(router.prefs().penSeen).toBe(false)

    expect(router.down(2, 'pen')).toEqual({ route: 'draw', abortLive: false })
    router.up(2)
    expect(router.prefs()).toEqual({ penSeen: true, fingerDraws: false })
    expect(changes).toEqual([{ penSeen: true, fingerDraws: false }])

    expect(router.down(3, 'touch').route).toBe('pass')
    router.up(3)
    // the pen still draws, and so does a mouse
    expect(router.down(4, 'pen').route).toBe('draw')
    router.up(4)
    expect(router.down(5, 'mouse').route).toBe('draw')
    router.up(5)
  })

  it('makes the finger draw again with the switch on, even after a pen', () => {
    const router = createPenInputRouter({ initial: { penSeen: true, fingerDraws: false } })
    expect(router.down(1, 'touch').route).toBe('pass')
    router.up(1)
    router.setFingerDraws(true)
    expect(router.down(2, 'touch').route).toBe('draw')
    router.up(2)
    router.setFingerDraws(false)
    expect(router.down(3, 'touch').route).toBe('pass')
  })

  it('ignores touches while a pen is down (palm), in either mode', () => {
    for (const fingerDraws of [false, true]) {
      const router = createPenInputRouter({ initial: { penSeen: true, fingerDraws } })
      expect(router.down(1, 'pen').route).toBe('draw')
      expect(router.penDown()).toBe(true)
      expect(router.down(2, 'touch')).toEqual({ route: 'block', abortLive: false })
      router.up(2)
      router.up(1)
      expect(router.penDown()).toBe(false)
      expect(router.down(3, 'touch').route).toBe(fingerDraws ? 'draw' : 'pass')
    }
  })

  it('drops a palm stroke when the pen comes down, and a finger stroke when a second finger joins', () => {
    const router = createPenInputRouter()
    expect(router.down(1, 'touch').route).toBe('draw')
    expect(router.down(2, 'pen')).toEqual({ route: 'draw', abortLive: true })
    router.up(1)
    router.up(2)

    const zoom = createPenInputRouter()
    expect(zoom.down(1, 'touch').route).toBe('draw')
    expect(zoom.down(2, 'touch')).toEqual({ route: 'pass', abortLive: true })
    expect(zoom.down(3, 'touch')).toEqual({ route: 'pass', abortLive: false })
  })

  it('remembers the state on the device and ignores anything unreadable', () => {
    expect(PEN_PREFS_KEY.startsWith('ieum-mobile-pdf-')).toBe(true)
    expect(loadPenPrefs(window.localStorage)).toEqual({ penSeen: false, fingerDraws: false })
    savePenPrefs({ penSeen: true, fingerDraws: true }, window.localStorage)
    expect(JSON.parse(window.localStorage.getItem(PEN_PREFS_KEY)!)).toEqual({
      penSeen: true,
      fingerDraws: true,
    })
    expect(loadPenPrefs(window.localStorage)).toEqual({ penSeen: true, fingerDraws: true })
    for (const junk of ['{', '42', 'null', '{"penSeen":"yes"}']) {
      window.localStorage.setItem(PEN_PREFS_KEY, junk)
      expect(loadPenPrefs(window.localStorage)).toEqual({ penSeen: false, fingerDraws: false })
    }
  })
})

// ── same drawings as the PC layer ───────────────────────────────────────────

describe('drawings match the PC DrawLayer', () => {
  const GEOMS: { geom: PageGeom; scale: number }[] = [
    { geom: { pw: 400, ph: 500, rot: 0 }, scale: 1.5 },
    { geom: { pw: 400, ph: 500, rot: 90, x0: 10, y0: 20 }, scale: 0.75 },
  ]
  const PATHS: Record<DrawShapeTool, [number, number][]> = {
    ink: [
      [10, 10],
      [20, 15],
      [30, 25],
      [45, 40],
    ],
    rect: [
      [100, 120],
      [60, 50],
      [20, 30],
    ],
    ellipse: [
      [20, 30],
      [140, 90],
    ],
    line: [
      [10, 10],
      [80, 90],
    ],
    arrow: [
      [80, 90],
      [10, 200],
    ],
  }
  const RED: [number, number, number] = [0.86, 0.22, 0.18]

  function pcRecord(tool: DrawTool, geom: PageGeom, scale: number, path: [number, number][]) {
    const commits: DrawingInput[] = []
    const host = mount(
      <DrawLayer
        geom={geom}
        scale={scale}
        pageWidth={400}
        pageHeight={500}
        drawings={[]}
        savedNotes={[]}
        activeNoteKey={null}
        tool={tool}
        color={RED}
        strokeWidth={2}
        selectedId={null}
        selectTitle=""
        noteOpenTitle=""
        onCommit={(input) => commits.push(input)}
        onNoteAt={() => {}}
        onNoteOpen={() => {}}
        onSelect={() => {}}
      />,
    )
    stroke(host.querySelector('svg.pdf-draw-layer')!, 1, 'mouse', path)
    return commits
  }

  function mobileRecord(
    tool: DrawShapeTool,
    geom: PageGeom,
    scale: number,
    path: [number, number][],
    kind: Kind = 'mouse',
  ) {
    const commits: { pageIndex: number; input: DrawingInput }[] = []
    const host = mount(
      <DrawPageLayer
        page={{
          pageIndex: 3,
          geom,
          scale,
          width: 400 * scale,
          height: 500 * scale,
          rendered: true,
        }}
        drawings={[]}
        active
        tool={tool}
        style={{ color: RED, width: 2 }}
        fingerDraws
        router={createPenInputRouter()}
        onCommit={(pageIndex, input) => commits.push({ pageIndex, input })}
        onErase={() => {}}
      />,
    )
    stroke(host.querySelector('[data-testid="pdf-draw-layer-3"]')!, 1, kind, path)
    return commits
  }

  for (const tool of Object.keys(PATHS) as DrawShapeTool[]) {
    it(`records the same ${tool} as the PC for the same pointer path`, () => {
      for (const { geom, scale } of GEOMS) {
        const pc = pcRecord(tool, geom, scale, PATHS[tool])
        expect(pc).toHaveLength(1)
        for (const kind of ['mouse', 'pen', 'touch'] as const) {
          const mobile = mobileRecord(tool, geom, scale, PATHS[tool], kind)
          expect(mobile).toEqual([{ pageIndex: 3, input: pc[0] }])
        }
      }
    })
  }

  it('drops a click-and-release of a shape exactly like the PC, and keeps a tap of ink as a dot', () => {
    const { geom, scale } = GEOMS[0]!
    const taps: Record<DrawShapeTool, [number, number][]> = {
      ink: [
        [10, 10],
        [11, 11],
      ],
      rect: [
        [10, 10],
        [12, 12],
      ],
      ellipse: [[10, 10]],
      line: [
        [10, 10],
        [13, 12],
      ],
      arrow: [
        [10, 10],
        [10, 10],
      ],
    }
    for (const tool of Object.keys(taps) as DrawShapeTool[]) {
      expect(pcRecord(tool, geom, scale, taps[tool])).toEqual([])
      // spec S4 "dots": a short pen touch stays on the page (the PC's old pen drops it)
      if (tool === 'ink') expect(mobileRecord(tool, geom, scale, taps[tool])).toHaveLength(1)
      else expect(mobileRecord(tool, geom, scale, taps[tool])).toEqual([])
    }
  })

  it('builds each kind with the PC DrawingInput fields', () => {
    const style = { color: RED, width: 4 }
    const ink = startStroke('ink', [1, 2], style)
    ink.move([3, 4])
    ink.move([5, 6])
    expect(ink.finish()).toEqual({
      kind: 'ink',
      pageIndex: 0,
      color: RED,
      width: 4,
      paths: [[1, 2, 3, 4, 5, 6]],
    })
    const rect = startStroke('rect', [50, 60], style)
    rect.move([10, 20])
    expect(rect.finish()).toEqual({
      kind: 'rect',
      pageIndex: 0,
      color: RED,
      width: 4,
      rect: [10, 20, 50, 60],
    })
    const arrow = startStroke('arrow', [0, 0], style)
    arrow.move([30, 40])
    expect(arrow.finish()).toMatchObject({ kind: 'arrow', from: [0, 0], to: [30, 40] })
  })
})

// ── in the editor ───────────────────────────────────────────────────────────

describe('drawing in the editor', () => {
  it('changes nothing outside edit mode, but still shows pending drawings', async () => {
    const { doc, edit } = await startDoc()
    edit.services.dispatch([
      {
        op: 'addDrawing',
        drawing: {
          kind: 'rect',
          pageIndex: 0,
          color: [1, 0, 0],
          width: 2,
          rect: [50, 50, 150, 120],
        },
      },
    ])
    const host = mountWorkspace(doc, 'view')
    expect(host.querySelector('[data-testid="pdf-ink-preset-0"]')).toBeNull()
    const layer = layerOf(host)!
    expect(layer.getAttribute('data-active')).toBe('false')
    expect(layer.querySelectorAll('rect')).toHaveLength(1)
    const before = edit.store.getSnapshot()
    stroke(layer, 1, 'touch', [
      [10, 10],
      [40, 40],
      [80, 90],
    ])
    stroke(layer, 2, 'pen', [
      [10, 10],
      [40, 40],
      [80, 90],
    ])
    expect(edit.store.getSnapshot()).toBe(before)
    expect(window.localStorage.getItem(PEN_PREFS_KEY)).toBeNull()
    expect(q('pdf-ink-bar')).toBeNull()
  })

  it('puts every tool in one bottom bar on a phone and switches tools without closing anything', async () => {
    const { doc } = await startDoc()
    const host = mountWorkspace(doc)
    // the shell's edit toolbar never shows: the handwriting bar is the one bottom bar
    expect(q('phone-quick-toolbar')).toBeNull()
    const bar = q('pdf-ink-bar')!
    expect(bar.getAttribute('role')).toBe('toolbar')
    expect(rowIds(bar)).toEqual([
      'pdf-ink-preset-0',
      'pdf-ink-preset-1',
      'pdf-tool-handHighlighter',
      'pdf-tool-eraser',
      'pdf-tool-lasso',
      'pdf-ink-expand',
    ])
    // the bar sits after the pages in the stage, its windows in the same dock
    const dock = q('pdf-ink-dock')!
    expect(dock.parentElement).toBe(q('pdf-stage'))
    expect(dock.getAttribute('data-layout')).toBe('bottom')
    // no layer until a tool that draws is on (nothing pending)
    expect(layerOf(host)).toBeNull()

    // a pen slot turns the pen on; its spoken name says kind, color and width
    choosePreset(host, 0)
    expect(q('pdf-ink-preset-0')!.getAttribute('aria-pressed')).toBe('true')
    expect(spokenName(q('pdf-ink-preset-0')!)).toBe(
      `${tr('pdfInkPreset').replace('{n}', '1')}: ${tr('pdfInkFountain')}, ${tr('pdfDrawColorBlack')}, ${tr('pdfInkWidthMedium')}`,
    )
    expect(q('pdf-ink-preset-0')!.title).toBe(spokenName(q('pdf-ink-preset-0')!))
    expect(writeLayerOf(host)).not.toBeNull()
    expect(document.querySelector('.mobile-sheet')).toBeNull()

    // another tool straight from the bar: no [Close] in between
    click('[data-testid="pdf-tool-eraser"]')
    expect(q('pdf-tool-eraser')!.getAttribute('aria-pressed')).toBe('true')
    expect(q('pdf-ink-preset-0')!.getAttribute('aria-pressed')).toBe('false')
    // the eraser has its own surface (features/ink/eraser), not the old draw layer
    expect(q('pdf-ink-erase-layer-0')).not.toBeNull()
    click('[data-testid="pdf-tool-lasso"]')
    expect(q('pdf-tool-lasso')!.getAttribute('aria-pressed')).toBe('true')
    expect(q('pdf-tool-eraser')!.getAttribute('aria-pressed')).toBe('false')
    // the lasso does not use the old draw layer: the empty layer is gone
    expect(layerOf(host)).toBeNull()
    // a tool without a window turns off when pressed again
    click('[data-testid="pdf-tool-lasso"]')
    expect(q('pdf-tool-lasso')!.getAttribute('aria-pressed')).toBe('false')
    expect(q('pdf-ink-bar')).not.toBeNull()
  })

  it('puts one row under the app bar on a tablet, with names when wide and pictures only when narrower', async () => {
    const before = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { value: 1317, configurable: true })
    try {
      const { doc } = await startDoc()
      mountWorkspace(doc)
      await settle()
      expect(q('tablet-toolbar')).toBeNull()
      expect(q('phone-quick-toolbar')).toBeNull()
      const dock = q('pdf-ink-dock')!
      expect(dock.getAttribute('data-layout')).toBe('top')
      const bar = q('pdf-ink-bar')!
      expect(rowIds(bar)).toEqual([
        'pdf-ink-preset-0',
        'pdf-ink-preset-1',
        'pdf-ink-preset-2',
        'pdf-ink-preset-3',
        'pdf-ink-pen-menu',
        'pdf-tool-handHighlighter',
        'pdf-tool-highlighter',
        'pdf-tool-eraser',
        'pdf-tool-lasso',
        'pdf-tool-textbox',
        'pdf-tool-sign',
        'pdf-ink-shapes',
        'pdf-ink-zoom',
        'pdf-ink-more',
      ])
      // three groups set apart (pens and pen menu / highlighters, eraser, lasso / text box,
      // sign, shapes, zoom), [⋯] kept at the end
      const groups: string[][] = [[]]
      for (const el of bar.querySelector('.ds-edit-bar-scroll')!.children) {
        if (el.classList.contains('ds-edit-bar-separator')) groups.push([])
        else groups.at(-1)!.push(el.getAttribute('data-testid')!)
      }
      expect(groups).toEqual([
        [
          'pdf-ink-preset-0',
          'pdf-ink-preset-1',
          'pdf-ink-preset-2',
          'pdf-ink-preset-3',
          'pdf-ink-pen-menu',
        ],
        ['pdf-tool-handHighlighter', 'pdf-tool-highlighter', 'pdf-tool-eraser', 'pdf-tool-lasso'],
        ['pdf-tool-textbox', 'pdf-tool-sign', 'pdf-ink-shapes', 'pdf-ink-zoom'],
      ])
      expect(q('pdf-ink-more')!.parentElement).toBe(bar)
      expect(q('pdf-ink-expand')).toBeNull()
      // names beside the tools, not beside the slots
      expect(q('pdf-tool-eraser')!.querySelector('.ds-edit-bar-label')?.textContent).toBe(
        tr('pdfInkToolEraser'),
      )
      expect(q('pdf-ink-shapes')!.querySelector('.ds-edit-bar-label')?.textContent).toBe(
        tr('pdfInkShapes'),
      )
      expect(q('pdf-ink-preset-0')!.querySelector('.ds-edit-bar-label')).toBeNull()
      // the page chip stays on a tablet
      expect(q('pdf-page-chip')).not.toBeNull()
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: before, configurable: true })
    }
    Object.defineProperty(window, 'innerWidth', { value: 900, configurable: true })
    try {
      const { doc } = await startDoc()
      mountWorkspace(doc)
      await settle()
      const bars = document.querySelectorAll('[data-testid="pdf-ink-bar"]')
      const narrow = bars[bars.length - 1] as HTMLElement
      expect(narrow.closest('[data-layout="top"]')).not.toBeNull()
      expect(narrow.querySelector('.ds-edit-bar-label')).toBeNull()
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: before, configurable: true })
    }
    // a tablet held upright is just under 840px wide (Galaxy Tab S7+: 824px): still the top row
    Object.defineProperty(window, 'innerWidth', { value: 824, configurable: true })
    try {
      const { doc } = await startDoc()
      mountWorkspace(doc)
      await settle()
      const bars = document.querySelectorAll('[data-testid="pdf-ink-bar"]')
      const upright = bars[bars.length - 1] as HTMLElement
      expect(upright.closest('[data-layout="top"]')).not.toBeNull()
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: before, configurable: true })
    }
  })

  it('draws the last shape from [Shapes], opens the shape window on a second press, and remembers the choice', async () => {
    const { doc, edit } = await startDoc()
    const host = mountWorkspace(doc)
    pressPen(host)
    // the phone keeps [Shapes] and [Zoom writing] in the fold-out row; the base row is as before
    expect(q('pdf-ink-shapes')).toBeNull()
    reach('pdf-ink-shapes')
    const shapes = q('pdf-ink-shapes')!
    expect(shapes.getAttribute('aria-pressed')).toBe('false')
    // first press: the pen draws the last shape (first: a rectangle), the slot steps back
    expect(shapes.querySelector('[data-picture="shapes-rect"]')).not.toBeNull()
    click('[data-testid="pdf-ink-shapes"]')
    reach('pdf-ink-shapes')
    expect(q('pdf-ink-shapes')!.getAttribute('aria-pressed')).toBe('true')
    expect(q('pdf-ink-preset-2')!.getAttribute('aria-pressed')).toBe('false')
    expect(q('pdf-ink-shapes-window')).toBeNull()
    stroke(layerOf(host)!, 1, 'pen', [
      [20, 20],
      [120, 220],
    ])
    expect(edit.store.getSnapshot().drawings.map((d) => d.input.kind)).toEqual(['rect'])
    // a shape is drawn once: then the pen writes strokes again and [Shapes] is off
    reach('pdf-ink-shapes')
    expect(q('pdf-ink-shapes')!.getAttribute('aria-pressed')).toBe('false')
    expect(q('pdf-ink-preset-2')!.getAttribute('aria-pressed')).toBe('true')

    // on, a second press opens the shape window with the four shapes
    click('[data-testid="pdf-ink-shapes"]')
    reach('pdf-ink-shapes')
    click('[data-testid="pdf-ink-shapes"]')
    const win = q('pdf-ink-shapes-window')!
    expect(win.closest('[data-testid="pdf-ink-dock"]')).toBe(q('pdf-ink-dock'))
    expect(
      [...win.querySelectorAll('[data-testid^="pdf-ink-shape-"]')].map((b) => b.textContent),
    ).toEqual(
      (
        ['pdfInkShapeRect', 'pdfInkShapeEllipse', 'pdfInkShapeLine', 'pdfInkShapeArrow'] as const
      ).map((key) => tr(key)),
    )
    expect(q('pdf-ink-shape-rect')!.getAttribute('aria-checked')).toBe('true')
    click('[data-testid="pdf-ink-shape-arrow"]')
    expect(q('pdf-ink-shapes-window')).toBeNull()
    stroke(layerOf(host)!, 2, 'pen', [
      [20, 300],
      [120, 400],
    ])
    stroke(writeLayerOf(host)!, 3, 'pen', [
      [30, 300],
      [60, 320],
      [90, 340],
    ])
    expect(edit.store.getSnapshot().drawings.map((d) => d.input.kind)).toEqual([
      'rect',
      'arrow',
      'ink',
    ])
    // the choice is remembered on the device: the next press (and the next document) draws it
    expect(loadInkSettings().lastShape).toBe('arrow')
    reach('pdf-ink-shapes')
    expect(q('pdf-ink-shapes')!.querySelector('[data-picture="shapes-arrow"]')).not.toBeNull()
    const next = await startDoc()
    const nextHost = mountWorkspace(next.doc)
    const inNext = (id: string) => nextHost.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    const reachNext = (id: string) => {
      if (!inNext(id)) act(() => inNext('pdf-ink-expand')!.click())
      return inNext(id)!
    }
    pressPen(nextHost)
    expect(
      reachNext('pdf-ink-shapes').querySelector('[data-picture="shapes-arrow"]'),
    ).not.toBeNull()
    // on, then its window, then off (the pen off too, like any tool pressed a third time)
    act(() => reachNext('pdf-ink-shapes').click())
    expect(reachNext('pdf-ink-shapes').getAttribute('aria-pressed')).toBe('true')
    act(() => reachNext('pdf-ink-shapes').click())
    expect(inNext('pdf-ink-shapes-window')).not.toBeNull()
    act(() => reachNext('pdf-ink-shapes').click())
    expect(inNext('pdf-ink-shapes-window')).toBeNull()
    expect(reachNext('pdf-ink-shapes').getAttribute('aria-pressed')).toBe('false')
    expect(inNext('pdf-ink-preset-2')!.getAttribute('aria-pressed')).toBe('false')
  })

  it('turns zoom writing on and off from its own bar button', async () => {
    const { doc } = await startDoc()
    mountWorkspace(doc)
    reach('pdf-ink-zoom')
    expect(q('pdf-ink-zoom')!.getAttribute('aria-pressed')).toBe('false')
    expect(q('pdf-ink-zoom')!.getAttribute('title')).toBe(tr('pdfInkToolZoomWriting'))
    click('[data-testid="pdf-ink-zoom"]')
    expect(q('pdf-ink-zoom-box')).not.toBeNull()
  })

  it('keeps only tremor smoothing and the four switches in the pen menu', async () => {
    const { doc } = await startDoc()
    mountWorkspace(doc)
    openPenMenu()
    const body = q('pdf-ink-pen-menu-body')!
    expect(body.querySelector('[data-testid^="pdf-ink-shape-"]')).toBeNull()
    expect(body.querySelector('[data-testid="pdf-ink-zoom-writing"]')).toBeNull()
    expect(body.textContent).not.toContain(tr('pdfInkToolZoomWriting'))
    expect(
      [...body.querySelectorAll('[data-testid^="pdf-ink-switch-"]')].map((el) =>
        el.getAttribute('data-testid'),
      ),
    ).toEqual([
      'pdf-ink-switch-finger',
      'pdf-ink-switch-snap',
      'pdf-ink-switch-straight',
      'pdf-ink-switch-tap',
    ])
    expect(body.querySelectorAll('[data-testid^="pdf-ink-smoothing-"]')).toHaveLength(3)
  })

  it('draws every bar tool as a picture; pen slots and both highlighters show their color', async () => {
    window.localStorage.setItem(
      HAND_HIGHLIGHTER_KEY,
      JSON.stringify({ color: [0.847, 0.106, 0.376], width: 12 }),
    )
    const { doc } = await startDoc()
    const host = mountWorkspace(doc)
    click('[data-testid="pdf-ink-expand"]')
    // the pens: the slot's kind and its document color on the band and the tip
    const rgb = (c: readonly number[]) => `rgb(${c.map((v) => Math.round(v * 255)).join(', ')})`
    DEFAULT_INK_PRESETS.forEach((preset, i) => {
      const slot = q(`pdf-ink-preset-${i}`)!
      const pic = slot.querySelector<SVGElement>('[data-picture]')!
      expect(pic.getAttribute('data-picture')).toBe(`pen-${preset.kind}`)
      expect(pictureColor(slot)).toBe(rgb(preset.color))
      const fills = [...pic.querySelectorAll<SVGElement>('[style]')].map((el) => el.style.fill)
      expect(fills.length).toBeGreaterThanOrEqual(2)
      expect(new Set(fills)).toEqual(new Set([rgb(preset.color)]))
      // the width (PDF points) at the lower end, out of the spoken name
      expect(slot.querySelector('.m-pdf-ink-slot-width')!.textContent).toBe(String(preset.width))
    })
    // the hand highlighter shows its remembered color, the text highlighter its chosen slot's
    expect(pictureColor(q('pdf-tool-handHighlighter')!)).toBe(rgb([0.847, 0.106, 0.376]))
    expect(pictureColor(q('pdf-tool-highlighter')!)).toBe(rgb(DEFAULT_PEN_SLOTS[0]!.color))
    // a change shows at once: the hand highlighter's window, then the text highlighter's slot
    click('[data-testid="pdf-tool-handHighlighter"]')
    click('[data-testid="pdf-tool-handHighlighter"]')
    click('[data-testid="pdf-ink-hand-highlighter-color-1"]')
    expect(pictureColor(q('pdf-tool-handHighlighter')!)).toBe(rgb(MARKUP_PALETTE[1]!.color))
    reach('pdf-tool-highlighter')
    click('[data-testid="pdf-tool-highlighter"]')
    reach('pdf-tool-highlighter')
    click('[data-testid="pdf-tool-highlighter"]')
    click('[data-testid="pdf-annot-slot-1"]')
    reach('pdf-tool-highlighter')
    expect(pictureColor(q('pdf-tool-highlighter')!)).toBe(rgb(DEFAULT_PEN_SLOTS[1]!.color))
    // every tool button carries a picture, never an emoji or an image
    for (const id of [
      'pdf-ink-pen-menu',
      'pdf-tool-eraser',
      'pdf-tool-lasso',
      'pdf-tool-textbox',
      'pdf-tool-sign',
      'pdf-ink-shapes',
      'pdf-ink-zoom',
    ]) {
      const el = q(id)
      if (!el) continue
      expect(el.querySelector('svg[data-picture]'), id).not.toBeNull()
      expect(el.querySelector('img'), id).toBeNull()
      expect(spokenName(el) || el.title, id).not.toBe('')
    }
    void host
  })

  it('opens a slot window by pressing the chosen slot again, keeps it for the opening press, closes it outside or on Back, and turns the pen off on the next press', async () => {
    const { doc } = await startDoc()
    const host = mountWorkspace(doc)
    choosePreset(host, 0)

    // the whole press (pointerdown, pointerup, then its click) leaves the window open
    const press = (el: HTMLElement) => {
      pointer(el, 'pointerdown', 7, 'touch', 5, 5)
      pointer(el, 'pointerup', 7, 'touch', 5, 5)
      act(() => {
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
      })
    }
    press(q('pdf-ink-preset-0')!)
    const win = q('pdf-ink-preset-window')!
    expect(win).not.toBeNull()
    // on a phone it is over the bar, in the bar's dock
    expect(win.closest('[data-testid="pdf-ink-dock"]')).toBe(q('pdf-ink-dock'))
    // a press inside the window keeps it
    press(q('pdf-ink-kind-ballpoint')!)
    expect(q('pdf-ink-preset-window')).not.toBeNull()
    // a tap outside (on the page) closes it; the pen stays on
    pointer(writeLayerOf(host)!, 'pointerdown', 8, 'mouse', 300, 300)
    pointer(writeLayerOf(host)!, 'pointerup', 8, 'mouse', 300, 300)
    expect(q('pdf-ink-preset-window')).toBeNull()
    expect(q('pdf-ink-preset-0')!.getAttribute('aria-pressed')).toBe('true')

    // pressing the slot again opens its window; once more closes it and turns the pen off
    press(q('pdf-ink-preset-0')!)
    expect(q('pdf-ink-preset-window')).not.toBeNull()
    press(q('pdf-ink-preset-0')!)
    expect(q('pdf-ink-preset-window')).toBeNull()
    expect(q('pdf-ink-preset-0')!.getAttribute('aria-pressed')).toBe('false')
    expect(layerOf(host)).toBeNull()

    // Back closes the window only; the pen and edit mode stay
    choosePreset(host, 0)
    press(q('pdf-ink-preset-0')!)
    expect(q('pdf-ink-preset-window')).not.toBeNull()
    await settle()
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
    await settle()
    expect(q('pdf-ink-preset-window')).toBeNull()
    expect(q('pdf-ink-preset-0')!.getAttribute('aria-pressed')).toBe('true')
    expect(q('pdf-ink-bar')).not.toBeNull()
  })

  it('keeps the pages still: nothing above them, no scroll writes for tools, windows and the fold-out row', async () => {
    const { doc } = await startDoc(['One', 'Two'])
    const host = mountWorkspace(doc)
    const spy = spyScrollTop(host)
    const orderOf = (el: HTMLElement) => {
      if (el.getAttribute('data-layout') === 'top') return -1
      for (const cls of el.classList) {
        const order = cssRule('features/ink/ink.css', `.${cls}`).order
        if (order !== undefined) return Number(order)
      }
      return 0
    }
    const checkStill = () => {
      expect(stageItemsAbovePages(host, { orderOf })).toEqual([])
      expect(spy.writes).toEqual([])
    }
    checkStill()
    // the bar keeps its place after the pages; its windows are out of the flow
    const dockRule = cssRule('features/ink/ink.css', '.m-pdf-ink-dock')
    expect(dockRule.position).toBe('relative')
    expect(dockRule['flex-shrink']).toBe('0')
    expect(dockRule.order).toBeUndefined()
    expect(cssRule('features/ink/ink.css', '.m-pdf-ink-window').position).toBe('absolute')

    choosePreset(host, 0)
    checkStill()
    click('[data-testid="pdf-ink-preset-0"]')
    expect(q('pdf-ink-preset-window')).not.toBeNull()
    checkStill()
    click('[data-testid="pdf-tool-eraser"]')
    checkStill()
    click('[data-testid="pdf-ink-expand"]')
    expect(q('pdf-ink-extra-row')).not.toBeNull()
    checkStill()
    click('[data-testid="pdf-tool-highlighter"]')
    // choosing in the fold-out row folds it
    expect(q('pdf-ink-extra-row')).toBeNull()
    checkStill()
    click('[data-testid="pdf-ink-expand"]')
    click('[data-testid="pdf-ink-pen-menu"]')
    checkStill()
    click('[data-testid="pdf-ink-switch-snap"]')
    checkStill()
    spy.restore()
  })

  it('keeps the pages still on a tablet: the row above them stays for the whole edit mode', async () => {
    const before = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { value: 1138, configurable: true })
    try {
      const { doc } = await startDoc(['One', 'Two'])
      const host = mountWorkspace(doc)
      await settle()
      const spy = spyScrollTop(host)
      const above = () =>
        stageItemsAbovePages(host, {
          orderOf: (el) => (el.getAttribute('data-layout') === 'top' ? -1 : 0),
        }).map((item) => item.testId)
      expect(above()).toEqual(['pdf-ink-dock'])
      expect(cssRule('features/ink/ink.css', ".m-pdf-ink-dock[data-layout='top']").order).toBe('-1')
      for (const step of [
        '[data-testid="pdf-ink-preset-1"]',
        '[data-testid="pdf-ink-preset-1"]',
        '[data-testid="pdf-ink-pen-menu"]',
        '[data-testid="pdf-tool-handHighlighter"]',
        '[data-testid="pdf-tool-highlighter"]',
        '[data-testid="pdf-tool-highlighter"]',
        '[data-testid="pdf-tool-lasso"]',
      ]) {
        click(step)
        expect(above()).toEqual(['pdf-ink-dock'])
        expect(spy.writes).toEqual([])
      }
      // a window under the row floats over the pages
      click('[data-testid="pdf-ink-pen-menu"]')
      expect(q('pdf-ink-pen-menu-window')!.closest('[data-testid="pdf-ink-dock"]')).not.toBeNull()
      spy.restore()
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: before, configurable: true })
    }
  })

  it('says once on the device how fingers work when the pen first turns on', async () => {
    const { doc, fake } = await startDoc()
    const host = mountWorkspace(doc)
    const hint = tr('pdfDrawFirstHint')
    pressPen(host)
    expect(fake.toasts.filter((m) => m === hint)).toHaveLength(1)
    click('[data-testid="pdf-tool-lasso"]')
    pressPen(host)
    expect(fake.toasts.filter((m) => m === hint)).toHaveLength(1)

    // remembered on the device: the next document does not say it again
    const next = await startDoc()
    const nextHost = mountWorkspace(next.doc)
    pressPen(nextHost)
    expect(next.fake.toasts.filter((m) => m === hint)).toHaveLength(0)
  })

  it('draws with a finger before any pen, then only the pen draws until the switch is on', async () => {
    const { doc, edit } = await startDoc()
    const host = mountWorkspace(doc)
    pressPen(host)
    const layer = writeLayerOf(host)!
    const scale = scaleOf(layer)
    expect(layer.style.touchAction).toBe('none')

    stroke(layer, 1, 'touch', [
      [30, 30],
      [60, 45],
      [90, 75],
    ])
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)
    // slot 2 is the red 2 pt ballpoint: a new-format ink stroke from the first to the last point
    const first = edit.store.getSnapshot().drawings[0]!.input as Extract<
      DrawingInput,
      { kind: 'ink' }
    >
    expect(first).toMatchObject({
      kind: 'ink',
      pageIndex: 0,
      color: [0.86, 0.22, 0.18],
      width: 2,
      tool: 'ballpoint',
    })
    expect(first.widths).toBeUndefined()
    const path = first.paths[0]!
    expect(path[0]).toBeCloseTo(30 / scale, 1)
    expect(path[1]).toBeCloseTo(500 - 30 / scale, 1)
    expect(path.at(-2)).toBeCloseTo(90 / scale, 1)
    expect(path.at(-1)).toBeCloseTo(500 - 75 / scale, 1)
    expect(window.localStorage.getItem(PEN_PREFS_KEY)).toBeNull()

    stroke(layer, 2, 'pen', [
      [30, 130],
      [60, 145],
      [90, 175],
    ])
    expect(edit.store.getSnapshot().drawings).toHaveLength(2)
    expect(loadPenPrefs()).toEqual({ penSeen: true, fingerDraws: false })
    expect(writeLayerOf(host)!.style.touchAction).toBe('pan-x pan-y')

    // the finger now moves the view: not captured, not prevented, nothing drawn
    const down = pointer(layer, 'pointerdown', 3, 'touch', 30, 230)
    expect(down.defaultPrevented).toBe(false)
    pointer(layer, 'pointermove', 3, 'touch', 60, 245)
    pointer(layer, 'pointermove', 3, 'touch', 90, 275)
    pointer(layer, 'pointerup', 3, 'touch', 90, 275)
    expect(edit.store.getSnapshot().drawings).toHaveLength(2)

    // the switch: the finger draws again, remembered on the device
    const toggle = fingerSwitch()
    expect(toggle.checked).toBe(false)
    act(() => toggle.click())
    expect(loadPenPrefs()).toEqual({ penSeen: true, fingerDraws: true })
    expect(writeLayerOf(host)!.style.touchAction).toBe('none')
    stroke(layer, 4, 'touch', [
      [30, 330],
      [60, 345],
      [90, 375],
    ])
    expect(edit.store.getSnapshot().drawings).toHaveLength(3)
  })

  it('starts from the remembered state in the next document', async () => {
    savePenPrefs({ penSeen: true, fingerDraws: false })
    const { doc, edit } = await startDoc()
    const host = mountWorkspace(doc)
    pressPen(host)
    const layer = writeLayerOf(host)!
    expect(layer.style.touchAction).toBe('pan-x pan-y')
    stroke(layer, 1, 'touch', [
      [30, 30],
      [60, 45],
      [90, 75],
    ])
    expect(edit.store.getSnapshot().drawings).toHaveLength(0)
    expect(fingerSwitch().checked).toBe(false)
  })

  it('ignores the palm while the pen is down', async () => {
    savePenPrefs({ penSeen: true, fingerDraws: true })
    const { doc, edit } = await startDoc()
    const host = mountWorkspace(doc)
    pressPen(host)
    const layer = writeLayerOf(host)!

    pointer(layer, 'pointerdown', 1, 'pen', 30, 30)
    // the palm's touches can neither draw nor scroll nor start a zoom
    const touch = new TouchEvent('touchstart', { bubbles: true, cancelable: true })
    act(() => void layer.dispatchEvent(touch))
    expect(touch.defaultPrevented).toBe(true)
    const palm = pointer(layer, 'pointerdown', 2, 'touch', 200, 200)
    expect(palm.defaultPrevented).toBe(true)
    pointer(layer, 'pointermove', 2, 'touch', 220, 230)
    pointer(layer, 'pointermove', 1, 'pen', 60, 50)
    pointer(layer, 'pointermove', 2, 'touch', 240, 260)
    pointer(layer, 'pointermove', 1, 'pen', 90, 80)
    pointer(layer, 'pointerup', 2, 'touch', 240, 260)
    pointer(layer, 'pointerup', 1, 'pen', 90, 80)

    const drawings = edit.store.getSnapshot().drawings
    expect(drawings).toHaveLength(1)
    // only the pen's samples: the stroke stays in the pen's corner, nothing toward the palm
    const ink = drawings[0]!.input as Extract<DrawingInput, { kind: 'ink' }>
    const xs = ink.paths[0]!.filter((_, i) => i % 2 === 0)
    expect(Math.max(...xs) * scaleOf(layer)).toBeLessThan(100)

    // with no pen down, touches are the finger's again
    const free = new TouchEvent('touchstart', { bubbles: true, cancelable: true })
    act(() => void layer.dispatchEvent(free))
    expect(free.defaultPrevented).toBe(false)
  })

  it('drops the palm stroke when the pen lands, and a stroke that turns into a two-finger zoom', async () => {
    const { doc, edit } = await startDoc()
    const host = mountWorkspace(doc)
    pressPen(host)
    const layer = writeLayerOf(host)!

    pointer(layer, 'pointerdown', 1, 'touch', 200, 200)
    pointer(layer, 'pointermove', 1, 'touch', 220, 220)
    pointer(layer, 'pointermove', 1, 'touch', 240, 240)
    stroke(layer, 2, 'pen', [
      [30, 30],
      [60, 50],
      [90, 80],
    ])
    pointer(layer, 'pointermove', 1, 'touch', 260, 260)
    pointer(layer, 'pointerup', 1, 'touch', 260, 260)
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)
    expect(edit.store.getSnapshot().drawings[0]!.input).toMatchObject({
      kind: 'ink',
      paths: [expect.any(Array)],
    })

    // with the switch on, a second finger turns the stroke into a zoom
    const toggle = fingerSwitch()
    act(() => toggle.click())
    pointer(layer, 'pointerdown', 3, 'touch', 100, 300)
    pointer(layer, 'pointermove', 3, 'touch', 120, 320)
    pointer(layer, 'pointermove', 3, 'touch', 140, 340)
    pointer(layer, 'pointerdown', 4, 'touch', 200, 300)
    pointer(layer, 'pointermove', 3, 'touch', 100, 380)
    pointer(layer, 'pointerup', 3, 'touch', 100, 380)
    pointer(layer, 'pointerup', 4, 'touch', 200, 300)
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)
  })

  it('drops a finger’s shape when a second finger lands on another page', async () => {
    const { doc, edit } = await startDoc(['One', 'Two'])
    const host = mountWorkspace(doc)
    pressPen(host)
    pickShape('rect')
    const [first, second] = [layerOf(host, 0)!, layerOf(host, 1)!]
    pointer(first, 'pointerdown', 5, 'touch', 20, 20)
    pointer(first, 'pointermove', 5, 'touch', 120, 120)
    pointer(second, 'pointerdown', 6, 'touch', 200, 300)
    pointer(first, 'pointerup', 5, 'touch', 120, 120)
    pointer(second, 'pointerup', 6, 'touch', 200, 300)
    expect(edit.store.getSnapshot().drawings).toEqual([])
    stroke(first, 7, 'touch', [
      [20, 20],
      [120, 120],
    ])
    expect(edit.store.getSnapshot().drawings).toHaveLength(1)
  })

  it('draws the chosen shape, color and width as a PC addDrawing', async () => {
    const { doc, edit } = await startDoc(['One', 'Two'])
    const host = mountWorkspace(doc)
    pressPen(host)
    // the chosen slot again: its window changes its color and width
    choosePreset(host, 2)
    click('[data-testid="pdf-ink-color-blue"]')
    click('[data-testid="pdf-ink-width-4"]')
    expect(q('pdf-ink-color-blue')!.getAttribute('aria-pressed')).toBe('true')
    // the slot shows and says its new color and width
    expect(q('pdf-ink-preset-2')!.textContent).toContain(tr('pdfDrawColorBlue'))
    expect(q('pdf-ink-preset-2')!.textContent).toContain(tr('pdfInkWidthThick'))
    pickShape('arrow')
    const layer = layerOf(host, 1)!
    const scale = scaleOf(layer)
    stroke(layer, 1, 'pen', [
      [20, 20],
      [120, 220],
    ])
    expect(edit.store.getSnapshot().drawings.map((d) => d.input)).toEqual([
      {
        kind: 'arrow',
        pageIndex: 1,
        color: [0.17, 0.4, 1],
        width: 4,
        from: [20 / scale, 500 - 20 / scale],
        to: [120 / scale, 500 - 220 / scale],
        label: '',
      },
    ])
    // one stroke is one undo step
    act(() => void edit.store.undo())
    expect(edit.store.getSnapshot().drawings).toEqual([])
  })

  it('erases whole pending strokes and shapes under the eraser, one undo step per swipe', async () => {
    const { doc, edit, fake } = await startDoc()
    const ops: Op[] = [
      {
        op: 'addDrawing',
        drawing: {
          kind: 'rect',
          pageIndex: 0,
          color: [1, 0, 0],
          width: 2,
          rect: [50, 300, 150, 400],
        },
      },
      {
        op: 'addDrawing',
        drawing: {
          kind: 'ink',
          pageIndex: 0,
          color: [0, 0, 1],
          width: 2,
          paths: [[200, 300, 250, 350, 300, 300]],
        },
      },
      {
        op: 'addDrawing',
        drawing: {
          kind: 'line',
          pageIndex: 0,
          color: [0, 0, 0],
          width: 2,
          from: [50, 50],
          to: [350, 50],
        },
      },
    ]
    edit.services.dispatch(ops)
    const ids = edit.store.getSnapshot().drawings.map((d) => d.id)
    const host = mountWorkspace(doc)
    const told = fake.toasts.length
    click('[data-testid="pdf-tool-eraser"]')
    expect(q('pdf-tool-eraser')!.getAttribute('aria-pressed')).toBe('true')
    // it erases saved drawings too now: no "unsaved ones only" notice
    expect(fake.toasts.slice(told)).toEqual([])
    expect(layerOf(host)!.querySelectorAll('[data-drawing-id]')).toHaveLength(3)
    const layer = host.querySelector<SVGSVGElement>('[data-testid="pdf-ink-erase-layer-0"]')!
    const scale = scaleOf(layer)
    const geom: PageGeom = { pw: 400, ph: 500, rot: 0, x0: 0, y0: 0, userUnit: 1 }
    const at = (x: number, y: number): [number, number] => {
      const [vx, vy] = pdfToView(geom, x, y)
      return [vx * scale, vy * scale]
    }

    // empty paper: nothing
    stroke(layer, 1, 'touch', [at(100, 200), at(110, 210)])
    expect(edit.store.getSnapshot().drawings).toHaveLength(3)
    // inside the rectangle but away from its outline: nothing
    stroke(layer, 2, 'touch', [at(100, 350)])
    expect(edit.store.getSnapshot().drawings).toHaveLength(3)

    // one swipe across the rectangle's edge and the ink
    stroke(layer, 3, 'touch', [at(150, 350), at(200, 330), at(250, 350)])
    expect(edit.store.getSnapshot().drawings.map((d) => d.id)).toEqual([ids[2]])
    expect(edit.store.getSnapshot().annotDeletes).toEqual([])
    act(() => void edit.store.undo())
    expect(edit.store.getSnapshot().drawings.map((d) => d.id)).toEqual(ids)

    // a pen erases too
    stroke(layer, 4, 'pen', [at(200, 50)])
    expect(edit.store.getSnapshot().drawings.map((d) => d.id)).toEqual([ids[0], ids[1]])
  })

  it('saves a drawn stroke as the PC writes it', async () => {
    const { doc, edit, fake } = await startDoc()
    const host = mountWorkspace(doc)
    pressPen(host)
    stroke(writeLayerOf(host)!, 1, 'touch', [
      [30, 30],
      [60, 45],
      [90, 75],
    ])
    pickShape('ellipse')
    stroke(layerOf(host)!, 2, 'touch', [
      [100, 100],
      [200, 180],
    ])
    expect(edit.store.getSnapshot().drawings.map((d) => d.input.kind)).toEqual(['ink', 'ellipse'])
    await act(async () => {
      expect(await edit.services.saveNow()).toBe(true)
    })
    expect(await annotSubtypes(fake.saved.at(-1)!)).toEqual(['/Ink', '/Circle'])
  }, 60_000)

  it('tells the person when a drawing is refused', async () => {
    const { doc, edit, fake } = await startDoc()
    const host = mountWorkspace(doc)
    pressPen(host)
    edit.store.setLocked(true)
    stroke(writeLayerOf(host)!, 1, 'touch', [
      [30, 30],
      [60, 45],
      [90, 75],
    ])
    edit.store.setLocked(false)
    expect(edit.store.getSnapshot().drawings).toEqual([])
    expect(fake.toasts.at(-1)).toBe(tr('pdfDrawRefused'))
  })
})

// ── the handwriting bar: memory, fold-out row, [⋯] ──────────────────────────

describe('handwriting bar', () => {
  const stored = (key: string) => JSON.parse(window.localStorage.getItem(key) ?? 'null') as unknown

  it('starts with the four first slots and the first switch values', async () => {
    const { doc } = await startDoc()
    const host = mountWorkspace(doc)
    expect(q('pdf-ink-preset-0')!.textContent).toContain(tr('pdfInkFountain'))
    expect(q('pdf-ink-preset-1')!.textContent).toContain(tr('pdfDrawColorBlue'))
    choosePreset(host, 2)
    expect(q('pdf-ink-preset-2')).toBeNull()
    click('[data-testid="pdf-ink-expand"]')
    expect(q('pdf-ink-preset-2')!.textContent).toContain(tr('pdfInkBallpoint'))
    expect(q('pdf-ink-preset-2')!.textContent).toContain(tr('pdfDrawColorRed'))
    expect(q('pdf-ink-preset-3')!.textContent).toContain(tr('pdfDrawColorBlack'))
    openPenMenu()
    const checked = (id: string) => (q(id) as HTMLInputElement).checked
    expect(checked('pdf-ink-switch-finger')).toBe(false)
    expect(checked('pdf-ink-switch-snap')).toBe(true)
    expect(checked('pdf-ink-switch-straight')).toBe(false)
    expect(checked('pdf-ink-switch-tap')).toBe(true)
    expect(q('pdf-ink-smoothing-medium')!.getAttribute('aria-checked')).toBe('true')
  })

  it('remembers the slots, the chosen slot, the switches and the last tool on this device', async () => {
    const { doc } = await startDoc()
    const host = mountWorkspace(doc)
    choosePreset(host, 1)
    click('[data-testid="pdf-ink-preset-1"]')
    click('[data-testid="pdf-ink-kind-ballpoint"]')
    click('[data-testid="pdf-ink-color-green"]')
    click('[data-testid="pdf-ink-width-6"]')
    openPenMenu()
    click('[data-testid="pdf-ink-switch-snap"]')
    click('[data-testid="pdf-ink-switch-straight"]')
    click('[data-testid="pdf-ink-switch-tap"]')
    click('[data-testid="pdf-ink-switch-finger"]')
    click('[data-testid="pdf-ink-smoothing-high"]')
    click('[data-testid="pdf-tool-eraser"]')

    expect(stored(INK_PRESETS_KEY)).toMatchObject({
      selected: 1,
      presets: [
        { kind: 'fountain' },
        { kind: 'ballpoint', color: [0.13, 0.65, 0.35], width: 6 },
        { kind: 'ballpoint' },
        { kind: 'ballpoint' },
      ],
    })
    expect(stored(INK_SETTINGS_KEY)).toEqual({
      shapeSnap: false,
      handHighlighterStraight: true,
      smoothing: 'high',
      lastTool: 'eraser',
      lastShape: 'rect',
    })
    expect(window.localStorage.getItem(FINGER_TAP_PREFS_KEY)).toBe('false')
    expect(loadPenPrefs().fingerDraws).toBe(true)

    // the next document starts from them
    const next = await startDoc()
    const nextHost = mountWorkspace(next.doc)
    const slot = nextHost.querySelector<HTMLElement>('[data-testid="pdf-ink-preset-1"]')!
    expect(slot.textContent).toContain(tr('pdfInkBallpoint'))
    expect(slot.textContent).toContain(tr('pdfDrawColorGreen'))
    expect(slot.textContent).toContain(tr('pdfInkWidthHeavy'))
    choosePreset(nextHost, 1)
    stroke(writeLayerOf(nextHost)!, 1, 'touch', [
      [30, 30],
      [60, 45],
      [90, 75],
    ])
    expect(next.edit.store.getSnapshot().drawings[0]!.input).toMatchObject({
      kind: 'ink',
      color: [0.13, 0.65, 0.35],
      width: 6,
    })
    openPenMenu()
    const sheets = document.querySelectorAll('[data-testid="pdf-ink-switch-snap"]')
    expect((sheets[sheets.length - 1] as HTMLInputElement).checked).toBe(false)
  })

  it('reads a damaged memory as the first values', async () => {
    window.localStorage.setItem(INK_PRESETS_KEY, '{"presets":[{"kind":"brush"}],"selected":9}')
    window.localStorage.setItem(INK_SETTINGS_KEY, 'not json')
    expect(loadInkPresets()).toEqual({ presets: DEFAULT_INK_PRESETS, selected: 0 })
    expect(loadInkSettings()).toEqual({
      settings: DEFAULT_INK_SETTINGS,
      lastTool: 'pen',
      lastShape: 'rect',
    })
  })

  it('unfolds the phone bar inside itself and folds it after a choice', async () => {
    const { doc } = await startDoc()
    const host = mountWorkspace(doc)
    const expand = q('pdf-ink-expand')!
    expect(expand.getAttribute('aria-expanded')).toBe('false')
    expect(expand.getAttribute('aria-label')).toBe(tr('pdfInkMoreTools'))
    click('[data-testid="pdf-ink-expand"]')
    const extra = q('pdf-ink-extra-row')!
    // the same dock grows: the fold-out rows sit right above the base row
    expect(extra.closest('[data-testid="pdf-ink-dock"]')).toBe(q('pdf-ink-dock'))
    // 390px: [Text box] moved out of the base row, nine entries in two even rows
    expect(rowIds(extra)).toEqual([
      'pdf-tool-textbox',
      'pdf-ink-preset-2',
      'pdf-ink-preset-3',
      'pdf-ink-pen-menu',
      'pdf-tool-highlighter',
    ])
    expect(rowIds(q('pdf-ink-extra-row-1')!)).toEqual([
      'pdf-tool-sign',
      'pdf-ink-shapes',
      'pdf-ink-zoom',
      'pdf-ink-more',
    ])
    expect(q('pdf-ink-expand')!.getAttribute('aria-expanded')).toBe('true')
    expect(q('pdf-ink-expand')!.getAttribute('aria-label')).toBe(tr('pdfInkFold'))
    choosePreset(host, 3)
    expect(q('pdf-ink-extra-row')).toBeNull()
    expect(q('pdf-ink-extra-row-1')).toBeNull()
    expect(q('pdf-ink-expand')!.getAttribute('aria-expanded')).toBe('false')
    // a tool moved out of the base row works from the fold-out rows
    click('[data-testid="pdf-ink-expand"]')
    click('[data-testid="pdf-tool-textbox"]')
    expect(q('pdf-ink-extra-row')).toBeNull()
    click('[data-testid="pdf-ink-expand"]')
    expect(q('pdf-tool-textbox')!.getAttribute('aria-pressed')).toBe('true')
  })

  // what a row of n buttons takes in a ds/EditBar, with [More tools] at its end or not
  const rowWidth = (n: number, trailing: boolean) => {
    const { button, gap, edge, trailingMargin } = INK_BAR_GEOMETRY
    const buttons = n + (trailing ? 1 : 0)
    return 2 * edge + buttons * button + (buttons - 1) * gap + (trailing ? trailingMargin : 0)
  }

  it('fits every phone row in its width without sideways scrolling (360, 390, 412px)', () => {
    const ids = (row: readonly { kind: string; index?: number; tool?: string }[]) =>
      row.map((e) =>
        e.kind === 'preset' ? `preset-${e.index}` : e.kind === 'tool' ? e.tool : e.kind,
      )
    const expected = {
      360: {
        base: ['preset-0', 'preset-1', 'handHighlighter', 'eraser', 'lasso'],
        extra: [
          ['textbox', 'preset-2', 'preset-3', 'penMenu', 'highlighter'],
          ['sign', 'shapes', 'zoom', 'more'],
        ],
      },
      390: {
        base: ['preset-0', 'preset-1', 'handHighlighter', 'eraser', 'lasso'],
        extra: [
          ['textbox', 'preset-2', 'preset-3', 'penMenu', 'highlighter'],
          ['sign', 'shapes', 'zoom', 'more'],
        ],
      },
      412: {
        base: ['preset-0', 'preset-1', 'handHighlighter', 'eraser', 'lasso', 'textbox'],
        extra: [
          ['preset-2', 'preset-3', 'penMenu', 'highlighter'],
          ['sign', 'shapes', 'zoom', 'more'],
        ],
      },
    } as const
    for (const [w, want] of Object.entries(expected)) {
      const width = Number(w)
      const rows = inkPhoneRows(width)
      expect(ids(rows.base), `${width} base`).toEqual(want.base)
      expect(rows.extraRows.map(ids), `${width} fold-out`).toEqual(want.extra)
      expect(rowWidth(rows.base.length, true), `${width} base width`).toBeLessThanOrEqual(width)
      for (const row of rows.extraRows) {
        expect(rowWidth(row.length, false), `${width} fold-out width`).toBeLessThanOrEqual(width)
      }
      // one more button in the base row would not fit
      if (rows.base.length < 6) expect(rowWidth(rows.base.length + 1, true)).toBeGreaterThan(width)
    }
    // narrower still: the base row gives up its tools from the end, lasso after text box
    expect(ids(inkPhoneRows(320).base)).toEqual([
      'preset-0',
      'preset-1',
      'handHighlighter',
      'eraser',
    ])
    expect(inkRowCapacity(320, 1)).toBe(4)
  })

  for (const width of [360, 390, 412]) {
    it(`draws the ${width}px phone bar with rows that fit and every tool reachable`, async () => {
      const before = window.innerWidth
      Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
      try {
        const { doc } = await startDoc()
        mountWorkspace(doc)
        await settle()
        const base = q('pdf-ink-bar')!
        expect(rowWidth(base.querySelectorAll('button').length - 1, true)).toBeLessThanOrEqual(
          width,
        )
        click('[data-testid="pdf-ink-expand"]')
        const rows = [
          ...document.querySelectorAll<HTMLElement>('[data-testid^="pdf-ink-extra-row"]'),
        ]
        expect(rows.length).toBe(2)
        for (const row of rows) {
          expect(rowWidth(row.querySelectorAll('button').length, false)).toBeLessThanOrEqual(width)
        }
        // every tool of the bar is somewhere in the bar
        const all = [base, ...rows].flatMap((row) => rowIds(row))
        for (const id of [
          'pdf-ink-preset-0',
          'pdf-ink-preset-1',
          'pdf-ink-preset-2',
          'pdf-ink-preset-3',
          'pdf-ink-pen-menu',
          'pdf-tool-handHighlighter',
          'pdf-tool-highlighter',
          'pdf-tool-eraser',
          'pdf-tool-lasso',
          'pdf-tool-textbox',
          'pdf-tool-sign',
          'pdf-ink-shapes',
          'pdf-ink-zoom',
          'pdf-ink-more',
        ]) {
          expect(all, id).toContain(id)
        }
      } finally {
        Object.defineProperty(window, 'innerWidth', { value: before, configurable: true })
      }
    })
  }

  it('lists the document entries under the bar [⋯] and opens them from there', async () => {
    const { doc } = await startDoc()
    mountWorkspace(doc)
    click('[data-testid="pdf-ink-expand"]')
    click('[data-testid="pdf-ink-more"]')
    const sheet = q('pdf-ink-more-sheet')!
    expect(sheet).not.toBeNull()
    for (const id of ['pdfEdit-pages', 'pdfEdit-link', 'pdfEdit-redact', 'pdfAnnotList']) {
      expect(q(`pdf-ink-more-${id}`), id).not.toBeNull()
    }
    click('[data-testid="pdf-ink-more-pdfEdit-pages"]')
    await settle()
    expect(q('pdf-ink-more-sheet')).toBeNull()
    expect(q('pdf-pages-sheet')).not.toBeNull()
  })
})
