// The mobile PDF ink layer (T12, spec S4 "dots", S5, S6, S12, S13 "groups"): the pens and the
// hand highlighter write new-format ink (pressure, outline), a tap leaves a dot, a stroke held
// still snaps to a shape that one undo turns back, the highlighter straightens, strokes written
// in a row share one annotation in the save request, saved strokes show up in the stroke list
// (moved ones painted by this layer), the "other apps' handwriting" notice says itself once, and a
// new stroke on a page with thousands of strokes paints only itself.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { savedDrawnOf } from '../../pdf/src/renderer/ink/ink-erase'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import type {
  SavedEditableAnnot,
  SavedInkRead,
  SavedShapeRead,
} from '../../pdf/src/shared/saved-annots'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import {
  buildSavePdfRequest,
  startPdfEditDocument,
  type Op,
  type PdfEditDocument,
  type PdfFeatureContext,
} from '../src/renderer/editors/pdf/edit'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import { saveInkSettings, DEFAULT_INK_SETTINGS } from '../src/renderer/editors/pdf/features/ink'
import {
  HAND_HIGHLIGHTER_KEY,
  HAND_HIGHLIGHTER_PALETTE,
  loadHandHighlighter,
  saveHandHighlighter,
} from '../src/renderer/editors/pdf/features/ink/handHighlighterPrefs'
import {
  createSavedInkStore,
  isOurSavedAnnot,
  pageInkStrokes,
  paintInkItem,
  readSavedPages,
  takeRedrawNotice,
  useInkLayer,
  writtenInk,
  type InkLayerApi,
  type InkPaintContext,
} from '../src/renderer/editors/pdf/features/ink/layer'
import { savePenPrefs } from '../src/renderer/editors/shared/penInput'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { translateMobile } from '../src/renderer/i18n/strings'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))
const tr = (key: Parameters<typeof translateMobile>[1]) => translateMobile('ko', key)

type Ink = Extract<DrawingInput, { kind: 'ink' }>
type Kind = 'pen' | 'touch' | 'mouse'
type Pt = [number, number] | [number, number, number]

// ── pointers ────────────────────────────────────────────────────────────────

function pointer(
  el: Element,
  type: string,
  id: number,
  kind: Kind,
  [x, y, pressure]: Pt,
  extra: { button?: number; buttons?: number } = {},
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
        pressure: pressure ?? (kind === 'touch' ? 1 : 0.5),
        button: extra.button ?? (type === 'pointermove' ? -1 : 0),
        buttons: extra.buttons ?? (type === 'pointerup' ? 0 : 1),
      }),
    )
  })
}

/** Down at the first point, through the rest, and (unless `hold`) up at the last. */
function stroke(el: Element, id: number, kind: Kind, points: Pt[], up = true) {
  pointer(el, 'pointerdown', id, kind, points[0]!)
  for (const p of points.slice(1)) pointer(el, 'pointermove', id, kind, p)
  if (up) pointer(el, 'pointerup', id, kind, points.at(-1)!)
}

/** Points along the corners, `per` to each edge. */
function along(corners: [number, number][], per = 12, pressure?: (i: number) => number): Pt[] {
  const out: Pt[] = []
  for (let c = 0; c + 1 < corners.length; c++) {
    const [ax, ay] = corners[c]!
    const [bx, by] = corners[c + 1]!
    for (let j = 0; j < per; j++) {
      const t = j / per
      const p: Pt = [ax + (bx - ax) * t, ay + (by - ay) * t]
      out.push(pressure ? [p[0], p[1], pressure(out.length)] : p)
    }
  }
  const last = corners.at(-1)!
  out.push(pressure ? [last[0], last[1], pressure(out.length)] : last)
  return out
}

const WAVE: [number, number][] = [
  [40, 60],
  [90, 80],
  [140, 55],
  [190, 85],
  [240, 60],
]
const RECT: [number, number][] = [
  [60, 80],
  [260, 80],
  [260, 200],
  [60, 200],
  [60, 80],
]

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
  for (const text of pages)
    doc.addPage([400, 500]).drawText(text, { x: 40, y: 400, size: 14, font })
  return doc.save({ useObjectStreams: false })
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const fromBase64 = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'))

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

async function startDoc(input: string[] | Uint8Array = ['Hello']) {
  const bytes = input instanceof Uint8Array ? input : await textPdf(input)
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
  return { doc, edit: doc.editSession, fake, model }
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
const writeLayer = (page = 0) => q(`pdf-ink-write-layer-${page}`)!
/** Turns the pen on with slot `index` (unfolding the phone bar when needed). */
function choosePreset(index: number) {
  if (!q(`pdf-ink-preset-${index}`)) click('pdf-ink-expand')
  click(`pdf-ink-preset-${index}`)
}
const inks = (edit: PdfEditDocument['editSession']) =>
  edit.store.getSnapshot().drawings.map((d) => d.input)

async function settle() {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5))
    })
  }
}

// ── a 2D context that counts its calls ──────────────────────────────────────

/** Strokes painted and canvases cleared: what grows with the number of strokes painted. */
let canvasCalls = 0
/** Every call, path points included. */
let canvasPathCalls = 0
function countingContext(): CanvasRenderingContext2D {
  const ctx: Record<string, unknown> = {}
  for (const name of ['beginPath', 'moveTo', 'lineTo', 'closePath', 'arc', 'save', 'restore']) {
    ctx[name] = () => {
      canvasPathCalls += 1
    }
  }
  for (const name of ['fill', 'stroke', 'setTransform', 'clearRect']) {
    ctx[name] = () => {
      canvasCalls += 1
      canvasPathCalls += 1
    }
  }
  return ctx as unknown as CanvasRenderingContext2D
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
  canvasCalls = 0
  canvasPathCalls = 0
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    // the page bitmaps are drawn by PDF.js (none here); the ink canvases count their calls
    return this.classList.contains('m-pdf-ink-canvas') ? countingContext() : null
  } as never)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
})

afterEach(async () => {
  vi.useRealTimers()
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  for (const doc of docs.splice(0)) opened.push(doc.editSession.getModel())
  for (const model of opened.splice(0)) await model.destroy().catch(() => {})
  vi.restoreAllMocks()
})

// ── writing ─────────────────────────────────────────────────────────────────

describe('pens', () => {
  it('writes the fountain pen with pressure: a width at each point and the filled outline', async () => {
    const { doc, edit, model } = await startDoc()
    mountWorkspace(doc)
    choosePreset(0)
    // a pen that reports pressure (a tablet pen reports 0 to 0.9)
    stroke(
      writeLayer(),
      1,
      'pen',
      along(WAVE, 10, (i) => 0.1 + ((i * 7) % 9) / 10),
    )
    const [d] = inks(edit) as Ink[]
    expect(d).toMatchObject({ kind: 'ink', pageIndex: 0, tool: 'fountain', width: 2 })
    expect(d!.paths).toHaveLength(1)
    expect(d!.widths).toHaveLength(1)
    expect(d!.widths![0]).toHaveLength(d!.paths[0]!.length / 2)
    expect(new Set(d!.widths![0]!.map((w) => w.toFixed(2))).size).toBeGreaterThan(1)
    expect(d!.outlines![0]!.length).toBeGreaterThan(d!.paths[0]!.length)

    // the save request carries them as they are
    const request = buildSavePdfRequest(edit.store.getSnapshot(), model)
    expect(request.drawings).toEqual([d])
  })

  it('keeps the fountain pen even for input without pressure, and the ballpoint always', async () => {
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    choosePreset(0)
    // a finger (no pen seen yet: fingers draw) reports no pressure
    stroke(writeLayer(), 1, 'touch', along(WAVE, 10))
    // a pen whose pressure is a constant 0.5 reports none either
    stroke(
      writeLayer(),
      2,
      'pen',
      along(
        WAVE.map(([x, y]) => [x, y + 150]),
        10,
      ),
    )
    choosePreset(2)
    stroke(
      writeLayer(),
      3,
      'pen',
      along(
        WAVE.map(([x, y]) => [x, y + 300]),
        10,
        () => 0.8,
      ),
    )
    const [touch, flatPen, ball] = inks(edit) as Ink[]
    for (const d of [touch!, flatPen!]) {
      expect(d.tool).toBe('fountain')
      expect(new Set(d.widths![0]!.map((w) => w.toFixed(2))).size).toBe(1)
    }
    expect(ball).toMatchObject({ tool: 'ballpoint', color: [0.86, 0.22, 0.18] })
    expect(ball!.widths).toBeUndefined()
    expect(ball!.outlines).toBeUndefined()
  })

  it('leaves a dot for a tap, and saves it as an Ink annotation', async () => {
    const { doc, edit, fake } = await startDoc()
    mountWorkspace(doc)
    choosePreset(2)
    pointer(writeLayer(), 'pointerdown', 1, 'pen', [100, 100])
    pointer(writeLayer(), 'pointerup', 1, 'pen', [100, 100])
    const [dot] = inks(edit) as Ink[]
    const path = dot!.paths[0]!
    // one spot (maybe given twice)
    for (let i = 2; i < path.length; i += 2) {
      expect(path[i]).toBeCloseTo(path[0]!, 3)
      expect(path[i + 1]).toBeCloseTo(path[1]!, 3)
    }
    await act(async () => {
      expect(await edit.services.saveNow()).toBe(true)
    })
    const saved = await PDFDocument.load(fake.saved.at(-1)!, { updateMetadata: false })
    const annots = saved.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray)
    expect(String(annots.lookup(0, PDFDict).get(PDFName.of('Subtype')))).toBe('/Ink')
  }, 60_000)

  it('erases instead of writing while the pen reports its side button', async () => {
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    choosePreset(2)
    // a straight stroke: smoothing cannot move its middle away from the line
    stroke(
      writeLayer(),
      1,
      'pen',
      along(
        [
          [40, 100],
          [240, 100],
        ],
        30,
      ),
    )
    expect(inks(edit)).toHaveLength(1)
    const [x, y] = [140, 100]
    pointer(writeLayer(), 'pointerdown', 2, 'pen', [x, y], { button: 2, buttons: 2 })
    pointer(writeLayer(), 'pointerup', 2, 'pen', [x, y], { button: 2, buttons: 0 })
    expect(inks(edit)).toEqual([])
  })
})

describe('shape snap', () => {
  it('turns a stroke held still at its end into a box; one undo brings the stroke back', async () => {
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    choosePreset(2)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    stroke(writeLayer(), 1, 'pen', along(RECT, 12), false)
    act(() => void vi.advanceTimersByTime(600))
    pointer(writeLayer(), 'pointerup', 1, 'pen', RECT.at(-1)!)
    const [box] = inks(edit)
    expect(box).toMatchObject({ kind: 'rect', color: [0.86, 0.22, 0.18], width: 2 })
    act(() => void edit.store.undo())
    expect(inks(edit).map((d) => d.kind)).toEqual(['ink'])
    expect((inks(edit)[0] as Ink).tool).toBe('ballpoint')
    act(() => void edit.store.undo())
    expect(inks(edit)).toEqual([])
  })

  it('keeps the stroke when the pen lifts without resting, and when the switch is off', async () => {
    saveInkSettings({ settings: { ...DEFAULT_INK_SETTINGS, shapeSnap: true }, lastTool: 'pen' })
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    choosePreset(2)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    stroke(writeLayer(), 1, 'pen', along(RECT, 12))
    expect(inks(edit).map((d) => d.kind)).toEqual(['ink'])

    // the pen menu switch
    if (!q('pdf-ink-pen-menu')) click('pdf-ink-expand')
    click('pdf-ink-pen-menu')
    act(() => q('pdf-ink-switch-snap')!.click())
    stroke(
      writeLayer(),
      2,
      'pen',
      along(
        RECT.map(([x, y]) => [x, y + 200]),
        12,
      ),
      false,
    )
    act(() => void vi.advanceTimersByTime(600))
    pointer(writeLayer(), 'pointerup', 2, 'pen', [60, 280])
    expect(inks(edit).map((d) => d.kind)).toEqual(['ink', 'ink'])
  })
})

describe('hand highlighter', () => {
  it('writes a see-through stroke, straight when held still at its end', async () => {
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    click('pdf-tool-handHighlighter')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    stroke(writeLayer(), 1, 'pen', along(WAVE, 10))
    stroke(
      writeLayer(),
      2,
      'pen',
      along(
        WAVE.map(([x, y]) => [x, y + 150]),
        10,
      ),
      false,
    )
    act(() => void vi.advanceTimersByTime(600))
    pointer(writeLayer(), 'pointerup', 2, 'pen', [240, 210])
    const [wavy, straight] = inks(edit) as Ink[]
    expect(wavy).toMatchObject({ tool: 'highlighter', width: 12, color: [1, 0.87, 0.35] })
    expect(wavy!.paths[0]!.length).toBeGreaterThan(4)
    expect(wavy!.widths).toBeUndefined()
    expect(straight).toMatchObject({ tool: 'highlighter' })
    expect(straight!.paths[0]).toHaveLength(4)
  })

  it('is always straight with the switch on', async () => {
    saveInkSettings({
      settings: { ...DEFAULT_INK_SETTINGS, handHighlighterStraight: true },
      lastTool: 'handHighlighter',
    })
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    click('pdf-tool-handHighlighter')
    stroke(writeLayer(), 1, 'pen', along(WAVE, 10))
    expect((inks(edit)[0] as Ink).paths[0]).toHaveLength(4)
  })

  it('paints settled highlighter strokes on their own multiplying canvas, under the pens', async () => {
    const { doc } = await startDoc()
    mountWorkspace(doc)
    click('pdf-tool-handHighlighter')
    stroke(writeLayer(), 1, 'pen', along(WAVE, 10))
    choosePreset(2)
    stroke(writeLayer(), 2, 'pen', along(RECT, 6))
    await settle()
    const marks = q('pdf-ink-marks-0')!
    const pens = q('pdf-ink-canvas-0')!
    expect(marks.classList.contains('m-pdf-ink-canvas-marks')).toBe(true)
    expect(marks.compareDocumentPosition(pens) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('hand highlighter window', () => {
  const isOn = (testId: string) => {
    const el = q(testId)!
    return el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-checked') === 'true'
  }

  it('opens when the tool is pressed again; the chosen color and width write and save', async () => {
    const { doc, edit, model } = await startDoc()
    mountWorkspace(doc)
    click('pdf-tool-handHighlighter')
    expect(q('pdf-ink-hand-highlighter-window')).toBeNull()
    click('pdf-tool-handHighlighter')
    expect(q('pdf-ink-tool-window')?.contains(q('pdf-ink-hand-highlighter-window'))).toBe(true)
    // first values: the palette's yellow, the middle width
    expect(isOn('pdf-ink-hand-highlighter-color-0')).toBe(true)
    expect(isOn('pdf-ink-hand-highlighter-width-12')).toBe(true)
    // the text highlighter's palette, three widths
    expect(
      document.querySelectorAll('[data-testid^="pdf-ink-hand-highlighter-color-"]'),
    ).toHaveLength(HAND_HIGHLIGHTER_PALETTE.length)
    expect(
      document.querySelectorAll('[data-testid^="pdf-ink-hand-highlighter-width-"]'),
    ).toHaveLength(3)

    click('pdf-ink-hand-highlighter-color-2')
    click('pdf-ink-hand-highlighter-width-18')
    expect(isOn('pdf-ink-hand-highlighter-color-2')).toBe(true)
    expect(isOn('pdf-ink-hand-highlighter-width-18')).toBe(true)
    expect(loadHandHighlighter()).toEqual({ color: HAND_HIGHLIGHTER_PALETTE[2]!.color, width: 18 })

    stroke(writeLayer(), 1, 'pen', along(WAVE, 10))
    const [ink] = inks(edit) as Ink[]
    expect(ink).toMatchObject({
      tool: 'highlighter',
      width: 18,
      color: HAND_HIGHLIGHTER_PALETTE[2]!.color,
    })
    const saved = buildSavePdfRequest(edit.store.getSnapshot(), model).drawings as Ink[]
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({
      tool: 'highlighter',
      width: 18,
      color: HAND_HIGHLIGHTER_PALETTE[2]!.color,
    })

    // writing on the page closed the window; pressed again it opens, once more the tool is off
    expect(q('pdf-ink-hand-highlighter-window')).toBeNull()
    click('pdf-tool-handHighlighter')
    expect(q('pdf-ink-hand-highlighter-window')).not.toBeNull()
    click('pdf-tool-handHighlighter')
    expect(q('pdf-ink-hand-highlighter-window')).toBeNull()
  })

  it('writes with what this device remembers, and ignores what it cannot read', async () => {
    saveHandHighlighter({ color: [...HAND_HIGHLIGHTER_PALETTE[5]!.color], width: 8 })
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    click('pdf-tool-handHighlighter')
    stroke(writeLayer(), 1, 'pen', along(WAVE, 10))
    expect(inks(edit)[0]).toMatchObject({ width: 8, color: HAND_HIGHLIGHTER_PALETTE[5]!.color })
    click('pdf-tool-handHighlighter')
    expect(isOn('pdf-ink-hand-highlighter-color-5')).toBe(true)
    expect(isOn('pdf-ink-hand-highlighter-width-8')).toBe(true)

    window.localStorage.setItem(
      HAND_HIGHLIGHTER_KEY,
      JSON.stringify({ color: [0, 0, 0], width: 5 }),
    )
    expect(loadHandHighlighter()).toEqual({ color: HAND_HIGHLIGHTER_PALETTE[0]!.color, width: 12 })
    window.localStorage.setItem(HAND_HIGHLIGHTER_KEY, '{oops')
    expect(loadHandHighlighter()).toEqual({ color: HAND_HIGHLIGHTER_PALETTE[0]!.color, width: 12 })
  })
})

describe('groups in the save request', () => {
  it('joins strokes written in a row into one ink with several paths', async () => {
    const { doc, edit, model } = await startDoc()
    mountWorkspace(doc)
    choosePreset(2)
    stroke(writeLayer(), 1, 'pen', along(WAVE, 6))
    stroke(
      writeLayer(),
      2,
      'pen',
      along(
        WAVE.map(([x, y]) => [x, y + 40]),
        6,
      ),
    )
    // another pen is another annotation
    choosePreset(3)
    stroke(
      writeLayer(),
      3,
      'pen',
      along(
        WAVE.map(([x, y]) => [x, y + 80]),
        6,
      ),
    )
    expect(inks(edit)).toHaveLength(3)
    const drawings = buildSavePdfRequest(edit.store.getSnapshot(), model).drawings as Ink[]
    expect(drawings.map((d) => d.paths.length)).toEqual([2, 1])
    expect(drawings[0]).toMatchObject({ tool: 'ballpoint', color: [0.86, 0.22, 0.18] })
  })
})

// ── saved strokes ───────────────────────────────────────────────────────────

/** A PDF whose page 0 holds this app's fountain stroke and another app's plain ink. */
async function pdfWithSavedInk(): Promise<Uint8Array> {
  const { edit, fake } = await startDoc()
  const ours = writtenInk({
    style: { tool: 'fountain', color: [0, 0, 1], width: 2 },
    xyp: [40, 40, 0.2, 80, 60, 0.8, 120, 50, 0.5],
    geom: { pw: 400, ph: 500, rot: 0 },
    usePressure: true,
  })!
  const ops: Op[] = [
    { op: 'addDrawing', drawing: ours },
    {
      op: 'addDrawing',
      drawing: {
        kind: 'ink',
        pageIndex: 0,
        color: [1, 0, 0],
        width: 3,
        paths: [[200, 300, 260, 320]],
      },
    },
  ]
  edit.services.dispatch(ops)
  await act(async () => {
    expect(await edit.services.saveNow()).toBe(true)
  })
  return fake.saved.at(-1)!
}

describe('saved strokes', () => {
  it('lists saved strokes by stroke, tells this app’s from others’, moves and leaves out deleted ones', async () => {
    const bytes = await pdfWithSavedInk()
    const [page] = await createInThreadPdfEngine().readSavedAnnots(bytes.slice(), [0])
    const annots = page!.annots as SavedEditableAnnot[]
    const ours = annots.find((a) => a.type === 'ink' && a.ours) as SavedInkRead
    const other = annots.find((a) => a.type === 'ink' && !a.ours) as SavedInkRead
    expect(ours).toBeDefined()
    expect(other).toBeDefined()
    expect(isOurSavedAnnot(ours)).toBe(true)
    expect(isOurSavedAnnot(other)).toBe(false)

    const items = pageInkStrokes({ pageIndex: 0, drawings: [], saved: annots, annotDeletes: [] })
    expect(items.map((i) => [i.source, i.tool, i.ours, i.painter])).toEqual([
      ['saved', 'fountain', true, 'page'],
      ['saved', 'ballpoint', false, 'page'],
    ])
    expect(items[0]!.widths).toHaveLength(items[0]!.points.length / 2)

    const moved = pageInkStrokes({
      pageIndex: 0,
      drawings: [],
      saved: annots,
      annotDeletes: [{ id: 'x', annot: savedDrawnOf(other) }],
      annotMoves: [{ id: 'm', annot: savedDrawnOf(ours), dx: 10, dy: -5 }],
    })
    expect(moved).toHaveLength(1)
    expect(moved[0]!.painter).toBe('canvas')
    expect(moved[0]!.points[0]).toBeCloseTo(ours.paths[0]![0]! + 10)
    expect(moved[0]!.points[1]).toBeCloseTo(ours.paths[0]![1]! - 5)
    // the same stroke is the same object from list to list
    const again = pageInkStrokes({
      pageIndex: 0,
      drawings: [],
      saved: annots,
      annotDeletes: [],
      annotMoves: [{ id: 'm', annot: savedDrawnOf(ours), dx: 10, dy: -5 }],
    })
    expect(again[0]).toBe(moved[0])
  }, 60_000)

  const answerOf = (pages: number[]) =>
    pages.map((pageIndex) => ({
      pageIndex,
      annots: [],
      originalBox: null,
      marginBoxChanged: false,
      marginAnnots: [],
    }))
  const pagesModel = (count: number) =>
    ({
      originalBytes: new Uint8Array([1]),
      password: null,
      pages: Array.from({ length: count }, () => ({})),
    }) as unknown as PdfOpenedDocument
  const ticks = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  }

  it('reads the whole file once, whatever pages come into view and whoever asks', async () => {
    const read = vi.fn(async (_bytes: Uint8Array, pages: number[]) => answerOf(pages))
    const model = pagesModel(100)
    const store = createSavedInkStore(model, read)
    const seen = vi.fn()
    store.subscribe(seen)
    // the pages scrolled past come one after another, before the first answer and after it
    for (let page = 0; page < 50; page++) {
      store.request([page])
      expect(store.get(page)).toBeUndefined()
    }
    await ticks()
    for (let page = 50; page < 100; page++) store.request([page])
    await ticks()
    expect(read).toHaveBeenCalledTimes(1)
    expect(read.mock.calls[0]![1]).toEqual(Array.from({ length: 100 }, (_, i) => i))
    expect(store.get(99)).toEqual([])
    expect(seen).toHaveBeenCalledTimes(1)
    // the margins and the text boxes take the same read
    await readSavedPages(model, read)
    expect(read).toHaveBeenCalledTimes(1)
    // a page added while editing is not in the file: no read for it
    const other = createSavedInkStore(pagesModel(2), read)
    other.request([2])
    await ticks()
    expect(other.get(2)).toEqual([])
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('reads again when the worker was stopped during the read, a few times at most', async () => {
    const read = vi
      .fn(async (_bytes: Uint8Array, pages: number[]) => answerOf(pages))
      .mockRejectedValueOnce(new Error('pdf engine disposed'))
    const store = createSavedInkStore(pagesModel(3), read)
    store.subscribe(() => {})
    store.request([0])
    await ticks()
    expect(read).toHaveBeenCalledTimes(2)
    expect(store.get(0)).toEqual([])

    const broken = vi.fn(async () => {
      throw new Error('pdf engine worker failed')
    })
    const dead = createSavedInkStore(pagesModel(3), broken)
    dead.subscribe(() => {})
    dead.request([0])
    await ticks()
    dead.request([1])
    await ticks()
    expect(broken).toHaveBeenCalledTimes(3)
    expect(dead.get(0)).toEqual([])

    // the document was closed (nobody listens): no new worker for it, until someone asks again
    const closed = vi.fn(async (_bytes: Uint8Array, pages: number[]) => answerOf(pages))
    closed.mockRejectedValueOnce(new Error('pdf engine disposed'))
    const quiet = createSavedInkStore(pagesModel(3), closed)
    quiet.request([0])
    await ticks()
    expect(closed).toHaveBeenCalledTimes(1)
    quiet.request([0])
    await ticks()
    expect(quiet.get(0)).toEqual([])
  })

  it('reads a file locked by an owner password alone with the empty password', async () => {
    const read = vi.fn(async () => [])
    const plain = (encrypted: boolean, password: string | null) =>
      ({
        originalBytes: new Uint8Array([1]),
        encrypted,
        password,
        pages: [{}],
      }) as unknown as PdfOpenedDocument
    createSavedInkStore(plain(true, null), read).request([0])
    createSavedInkStore(plain(true, 'secret'), read).request([0])
    createSavedInkStore(plain(false, null), read).request([0])
    await Promise.resolve()
    expect(read.mock.calls.map((call) => (call as unknown[])[2])).toEqual(['', 'secret', undefined])
  })

  it('draws a saved stroke moved in place on its page (PDF.js leaves it out)', async () => {
    const bytes = await pdfWithSavedInk()
    const [page] = await createInThreadPdfEngine().readSavedAnnots(bytes.slice(), [0])
    const ours = page!.annots.find((a) => a.type === 'ink' && a.ours)!
    const { doc, edit } = await startDoc(bytes)
    mountWorkspace(doc)
    await settle()
    expect(q('pdf-ink-canvas-0')).toBeNull()
    edit.services.dispatch([{ op: 'moveSavedAnnot', annot: savedDrawnOf(ours), dx: 20, dy: 0 }])
    await settle()
    await settle()
    // read from the file once a saved stroke was moved, then painted here
    expect(q('pdf-ink-canvas-0')).not.toBeNull()
    expect(canvasCalls).toBeGreaterThan(0)
  }, 60_000)

  it('says once per document that other apps’ handwriting is redrawn', async () => {
    const bytes = await pdfWithSavedInk()
    const { edit, fake, model } = await startDoc(bytes)
    const [page] = await createInThreadPdfEngine().readSavedAnnots(bytes.slice(), [0])
    const ours = page!.annots.find((a) => a.type === 'ink' && a.ours) as SavedInkRead
    const other = page!.annots.find((a) => a.type === 'ink' && !a.ours) as SavedInkRead
    let api: InkLayerApi | null = null
    function Probe() {
      api = useInkLayer({
        model,
        services: edit.services,
        edits: edit.store.getSnapshot(),
        t: (key: Parameters<typeof tr>[0]) => tr(key),
      } as unknown as PdfFeatureContext)
      return null
    }
    mount(<Probe />)
    const notice = tr('pdfInkRedrawOthers')
    const keep = (a: SavedInkRead): Ink => ({
      kind: 'ink',
      pageIndex: 0,
      color: a.color,
      width: a.width,
      paths: a.paths,
      tool: 'ballpoint',
    })
    // this app's stroke: no notice
    act(() => void api!.rewriteSaved(ours, [keep(ours)]))
    expect(fake.toasts.filter((m) => m === notice)).toHaveLength(0)
    act(() => void edit.store.undo())
    // another app's: once
    act(() => void api!.rewriteSaved(other, [keep(other)]))
    act(() => void edit.store.undo())
    act(() => void api!.rewriteSaved(other, [keep(other)]))
    expect(fake.toasts.filter((m) => m === notice)).toHaveLength(1)
    expect(edit.store.getSnapshot().annotDeletes).toHaveLength(1)
    // a fresh document says it again
    expect(takeRedrawNotice({})).toBe(true)
  }, 60_000)
})

// ── how a moved saved shape is painted (decision 0259, 14: it keeps its look) ───────────────

describe('a saved shape moved in place', () => {
  const shape = (over: Partial<SavedShapeRead>): SavedShapeRead => ({
    type: 'square',
    pageIndex: 0,
    objNum: 21,
    rect: [48, 98, 152, 202],
    hasReplies: false,
    signature: false,
    color: [1, 0, 0],
    interiorColor: null,
    width: 2,
    points: [50, 100, 150, 200],
    ...over,
  })

  /** What the canvas is told for a shape moved by (20, 30), in page view units. */
  function paint(annot: SavedShapeRead): string[] {
    const [item] = pageInkStrokes({
      pageIndex: 0,
      drawings: [],
      saved: [annot],
      annotDeletes: [],
      annotMoves: [{ id: 'm', annot: savedDrawnOf(annot), dx: 20, dy: 30 }],
    })
    expect(item!.painter).toBe('canvas')
    const log: string[] = []
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, name: string) =>
        target[name] ??
        ((...args: unknown[]) => {
          const at = args.map((v) => (typeof v === 'number' ? Math.round(v) : v)).join(',')
          if (name === 'fill') log.push(`fill ${String(target.fillStyle)}`)
          else if (name === 'stroke') log.push(`stroke ${String(target.strokeStyle)}`)
          else if (name !== 'save' && name !== 'restore') log.push(`${name} ${at}`)
        }),
      set: (target, name: string, value) => {
        target[name] = value
        return true
      },
    })
    paintInkItem(
      ctx as unknown as InkPaintContext,
      { geom: { pw: 400, ph: 500, rot: 0 }, scale: 1 },
      item!,
    )
    return log
  }

  it('keeps an arrow’s head at the end that has it', () => {
    const line = { type: 'line' as const, points: [50, 200, 200, 200] }
    const end = paint(shape({ ...line, lineEndings: ['None', 'OpenArrow'] }))
    expect(end.filter((c) => c.startsWith('moveTo'))).toHaveLength(2)
    // the head goes through the tip, now at (220, 230): view y is 500 - 230
    expect(end.filter((c) => c === 'lineTo 220,270')).toHaveLength(2)
    expect(end.at(-1)).toBe('stroke rgb(255, 0, 0)')
    const start = paint(shape({ ...line, lineEndings: ['ClosedArrow', 'None'] }))
    expect(start).toContain('lineTo 70,270')
    expect(paint(shape(line)).filter((c) => c.startsWith('moveTo'))).toHaveLength(1)
  })

  it('fills a filled shape and draws no line it does not have', () => {
    const both = paint(shape({ interiorColor: [0, 1, 0] }))
    expect(both).toContain('fill rgb(0, 255, 0)')
    expect(both.at(-1)).toBe('stroke rgb(255, 0, 0)')
    const onlyFill = paint(shape({ color: null, interiorColor: [0, 1, 0] }))
    expect(onlyFill.at(-1)).toBe('fill rgb(0, 255, 0)')
    expect(onlyFill.some((c) => c.startsWith('stroke'))).toBe(false)
  })

  it('shows a measuring line’s label', () => {
    const line = { type: 'line' as const, points: [50, 200, 200, 200] }
    const log = paint(shape({ ...line, contents: '2.35 m', measure: true }))
    expect(log.at(-1)).toBe('fillText 2.35 m,145,264')
    // a comment on somebody's line is not a label
    expect(paint(shape({ ...line, contents: 'check this' })).join()).not.toContain('fillText')
  })
})

// ── performance (spec S5) ───────────────────────────────────────────────────

describe('a page with thousands of strokes', () => {
  async function newStrokeCost(count: number) {
    const { doc, edit } = await startDoc()
    const ops: Op[] = []
    for (let i = 0; i < count; i++) {
      const y = 20 + (i % 460)
      ops.push({
        op: 'addDrawing',
        drawing: {
          kind: 'ink',
          pageIndex: 0,
          color: [0, 0, 0],
          width: 1,
          paths: [[20 + (i % 7), y, 380 - (i % 5), y + 2]],
          tool: 'ballpoint',
        },
      })
    }
    edit.services.dispatch(ops)
    savePenPrefs({ penSeen: true, fingerDraws: false })
    mountWorkspace(doc)
    choosePreset(2)
    await settle()
    const painted = q('pdf-ink-canvas-0') !== null
    const before = canvasCalls
    const beforeAll = canvasPathCalls
    const layer = writeLayer()
    pointer(layer, 'pointerdown', 1, 'pen', [40, 40])
    for (const p of along(WAVE, 40).slice(1)) pointer(layer, 'pointermove', 1, 'pen', p)
    const whileWriting = canvasPathCalls - beforeAll
    pointer(layer, 'pointerup', 1, 'pen', WAVE.at(-1)!)
    await settle()
    expect(inks(edit)).toHaveLength(count + 1)
    const total = canvasCalls - before
    // the next document's queries must not reach this one
    for (const { root, host } of roots.splice(0)) {
      act(() => root.unmount())
      host.remove()
    }
    return { painted, whileWriting, total }
  }

  it('paints only the new stroke, whatever the page already holds', async () => {
    const few = await newStrokeCost(10)
    const many = await newStrokeCost(3000)
    // writing touches no canvas at all: the stroke being written is one SVG path
    expect(few.whileWriting).toBe(0)
    expect(many.whileWriting).toBe(0)
    // settling the stroke paints that one stroke, on a page of 3,000 strokes as on one of 10
    expect(few.painted).toBe(true)
    expect(many.painted).toBe(true)
    expect(few.total).toBe(2) // the device-pixel transform and the stroke's own fill or stroke
    expect(many.total).toBe(few.total)
  }, 120_000)
})
