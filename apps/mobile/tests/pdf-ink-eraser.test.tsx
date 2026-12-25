// The mobile PDF eraser (T13, spec S7, S12, S4 "S Pen button"): what one stretch takes (each
// target, the protected ones, the filters, whole strokes or cut parts, text highlights whole, a
// memo keeping one), and the tool on a page: one press is one undo step, the window remembers
// its choices, saved strokes and highlights go at once, another app's handwriting cut in part is
// redrawn after the notice, an annotation with replies goes whole, and the pen's side button
// erases with this eraser while it is held, whatever tool is chosen.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { LocalMarkup } from '../../pdf/src/renderer/annotations'
import type { LocalDrawing } from '../../pdf/src/renderer/DrawLayer'
import type { SavedMarkupAnnot } from '../../pdf/src/renderer/edit-state'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import type { SavedInkRead, SavedShapeRead } from '../../pdf/src/shared/saved-annots'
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
  markupsWithMemo,
  planInkErase,
  type EraseWorld,
  type EraserOptions,
} from '../src/renderer/editors/pdf/features/ink/eraser/erasePlan'
import {
  INK_ERASER_KEY,
  loadEraserOptions,
} from '../src/renderer/editors/pdf/features/ink/eraser/eraserPrefs'
import { pageInkStrokes } from '../src/renderer/editors/pdf/features/ink/layer'
import { NATIVE_PEN_ERASER_EVENT } from '../src/renderer/editors/shared/penInput'
import { linkedNoteOps } from '../src/renderer/editors/pdf/features/annot/noteLink'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { translateMobile } from '../src/renderer/i18n/strings'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))
const tr = (key: Parameters<typeof translateMobile>[1]) => translateMobile('ko', key)

type Ink = Extract<DrawingInput, { kind: 'ink' }>
type Kind = 'pen' | 'touch'

// ── plans (no screen) ───────────────────────────────────────────────────────

const STROKE: EraserOptions = { mode: 'stroke', filter: 'all' }
const PART: EraserOptions = { mode: 'part', filter: 'all' }

const pending = (id: string, input: DrawingInput): LocalDrawing => ({ id, input })
const line = (y: number, extra: Partial<Ink> = {}): Ink => ({
  kind: 'ink',
  pageIndex: 0,
  color: [0, 0, 0],
  width: 2,
  tool: 'ballpoint',
  paths: [[40, y, 240, y]],
  ...extra,
})

function world(
  drawings: LocalDrawing[],
  more: Partial<Omit<EraseWorld, 'items'>> & {
    saved?: (SavedInkRead | SavedShapeRead)[]
  } = {},
): EraseWorld {
  return {
    pageIndex: 0,
    items: pageInkStrokes({
      pageIndex: 0,
      drawings,
      saved: more.saved,
      annotDeletes: [],
      annotMoves: more.annotMoves ?? [],
    }),
    drawings,
    markups: more.markups ?? [],
    savedMarkups: more.savedMarkups ?? [],
    annotMoves: more.annotMoves ?? [],
    memo: more.memo ?? new Set(),
  }
}

/** A trail crossing x = 140 from y = lo to y = hi (PDF units, radius 2). */
const across = (lo: number, hi: number, x = 140): number[] => [x, lo, 2, x, hi, 2]

const savedInk = (over: Partial<SavedInkRead> = {}): SavedInkRead => ({
  type: 'ink',
  pageIndex: 0,
  objNum: 12,
  rect: [30, 90, 250, 210],
  hasReplies: false,
  signature: false,
  paths: [
    [40, 100, 240, 100],
    [40, 200, 240, 200],
  ],
  color: [0, 0, 1],
  width: 2,
  tool: 'ballpoint',
  ours: true,
  inkHighlight: false,
  authorRaw: 'Kim',
  creationDateRaw: "D:20260101000000+09'00'",
  ...over,
})

const opNames = (ops: Op[]) => ops.map((o) => o.op)
const drawingOf = (op: Op | undefined) => (op as unknown as { drawing: Ink }).drawing
const drawingsOf = (op: Op | undefined) => (op as unknown as { drawings: Ink[] }).drawings

describe('what one stretch of the eraser takes', () => {
  it('takes pen strokes, shapes and hand highlighter strokes whole, and leaves signatures', () => {
    const drawings = [
      pending('a', line(100)),
      pending('b', {
        kind: 'rect',
        pageIndex: 0,
        color: [1, 0, 0],
        width: 2,
        rect: [100, 80, 180, 140],
      }),
      pending('c', line(120, { tool: 'highlighter' })),
      pending('sig', line(130, { signature: true })),
      pending('field', line(135, { formFieldName: 'Sig1' })),
    ]
    const plan = planInkErase(world(drawings), across(60, 160), STROKE)
    expect(plan.ops).toEqual([
      { op: 'removeDrawing', id: 'a' },
      { op: 'removeDrawing', id: 'b' },
      { op: 'removeDrawing', id: 'c' },
    ])
  })

  it('leaves notes, links, images and text boxes (none is a stroke)', () => {
    const drawings = [
      pending('n', {
        kind: 'note',
        pageIndex: 0,
        color: [1, 1, 0],
        width: 1,
        at: [140, 100],
        contents: 'x',
      } as DrawingInput),
      pending('l', {
        kind: 'link',
        pageIndex: 0,
        rect: [100, 90, 180, 110],
        url: 'https://example.com',
      }),
      pending('t', {
        kind: 'freetext',
        pageIndex: 0,
        rect: [100, 90, 180, 110],
        text: 'box',
        fontSize: 12,
        color: [0, 0, 0],
        bold: false,
        font: 'arial',
        width: 1,
      } as DrawingInput),
    ]
    expect(planInkErase(world(drawings), across(60, 160), STROKE).ops).toEqual([])
  })

  it('filters: pens only takes strokes and shapes; highlighters only takes both highlighters', () => {
    const markup: LocalMarkup = {
      id: 'm',
      pageIndex: 0,
      type: 'underline',
      color: [0, 0, 1],
      quads: [[100, 156, 180, 156, 100, 150, 180, 150]],
    }
    const drawings = [pending('pen', line(100)), pending('hl', line(120, { tool: 'highlighter' }))]
    const pens = planInkErase(world(drawings, { markups: [markup] }), across(60, 160), {
      mode: 'stroke',
      filter: 'pen',
    })
    expect(pens.ops).toEqual([{ op: 'removeDrawing', id: 'pen' }])
    const marks = planInkErase(world(drawings, { markups: [markup] }), across(60, 160), {
      mode: 'stroke',
      filter: 'highlighter',
    })
    expect(marks.ops).toEqual([
      { op: 'removeDrawing', id: 'hl' },
      { op: 'removeMarkup', id: 'm' },
    ])
  })

  it('cuts a stroke in two in part mode, keeping pressure widths and its writing time', () => {
    const fountain = line(100, {
      tool: 'fountain',
      paths: [[40, 100, 90, 100, 140, 100, 190, 100, 240, 100]],
      widths: [[1, 2, 3, 2, 1]],
    })
    const plan = planInkErase(world([pending('a', fountain)]), across(90, 110), PART)
    expect(opNames(plan.ops)).toEqual(['removeDrawing', 'addDrawing'])
    const rest = drawingOf(plan.ops[1])
    expect(rest.paths).toHaveLength(2)
    expect(Math.max(...rest.paths[0]!.filter((_, i) => i % 2 === 0))).toBeLessThan(140)
    expect(Math.min(...rest.paths[1]!.filter((_, i) => i % 2 === 0))).toBeGreaterThan(140)
    expect(rest.widths).toHaveLength(2)
    expect(rest.widths![0]).toHaveLength(rest.paths[0]!.length / 2)
    expect(rest.outlines).toHaveLength(2)
    expect(plan.replacedDrawings).toEqual([{ from: fountain, to: rest }])
  })

  it('cuts a shape in part mode into ballpoint ink of what is left of its outline', () => {
    const rect: DrawingInput = {
      kind: 'rect',
      pageIndex: 0,
      color: [1, 0, 0],
      width: 2,
      rect: [100, 80, 180, 140],
    }
    const plan = planInkErase(world([pending('r', rect)]), across(130, 150, 140), PART)
    const rest = drawingOf(plan.ops[1])
    expect(rest).toMatchObject({ kind: 'ink', tool: 'ballpoint', color: [1, 0, 0], width: 2 })
    expect(rest.paths.length).toBeGreaterThanOrEqual(1)
  })

  it('takes a text highlight whole even in part mode, and skips one with a memo', () => {
    const quads = [[60, 110, 220, 110, 60, 95, 220, 95]]
    const markups: LocalMarkup[] = [
      { id: 'plain', pageIndex: 0, type: 'highlight', color: [1, 1, 0], quads },
      { id: 'memo', pageIndex: 0, type: 'highlight', color: [1, 1, 0], quads },
    ]
    const plan = planInkErase(
      world([], { markups, memo: new Set(['p:memo']) }),
      across(100, 105),
      PART,
    )
    expect(plan.ops).toEqual([{ op: 'removeMarkup', id: 'plain' }])
    expect(plan.skippedMemo).toBe(true)
  })

  it('finds a memo: a highlight paired with a note, and a saved markup with a comment thread', () => {
    const quads = [[60, 110, 220, 110, 60, 95, 220, 95]]
    const empty = {
      drawings: [],
      markups: [],
      annotDeletes: [],
      noteEdits: [],
    } as unknown as Parameters<typeof markupsWithMemo>[0]
    const ops = linkedNoteOps({
      world: { edits: empty, saved: () => [] },
      pageIndex: 0,
      quads,
      noteId: 'n1',
      contents: 'remember',
      author: '',
      now: 0,
      page: { pw: 400 },
    })
    const markup = (ops[0] as unknown as { markup: Omit<LocalMarkup, 'id'> }).markup
    const note = drawingOf(ops[1]) as DrawingInput
    const edits = {
      ...empty,
      markups: [{ ...markup, id: 'hl' }],
      drawings: [{ id: 'n1', input: { ...note, localId: 'n1' } }],
    } as unknown as Parameters<typeof markupsWithMemo>[0]
    expect([...markupsWithMemo(edits, 0, [], [])]).toEqual(['p:hl'])
  })

  it('deletes a saved annotation it takes all of, and rewrites one it takes part of', () => {
    const annot = savedInk()
    const all = planInkErase(world([], { saved: [annot] }), across(60, 240), STROKE)
    expect(all.ops).toEqual([
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 12, type: 'ink', rect: annot.rect },
      },
    ])
    const one = planInkErase(world([], { saved: [annot] }), across(90, 110), STROKE)
    expect(opNames(one.ops)).toEqual(['rewriteSavedAnnot'])
    const [d] = drawingsOf(one.ops[0])
    expect(d).toMatchObject({
      paths: [[40, 200, 240, 200]],
      tool: 'ballpoint',
      color: [0, 0, 1],
      authorRaw: 'Kim',
      creationDateRaw: "D:20260101000000+09'00'",
    })
    expect(one.redrawsOthers).toBe(false)
  })

  it('redraws another app’s strokes cut in part, and deletes whole one with replies', () => {
    const other = savedInk({ ours: false, paths: [[40, 100, 240, 100]] })
    const cut = planInkErase(world([], { saved: [other] }), across(90, 110), PART)
    expect(opNames(cut.ops)).toEqual(['rewriteSavedAnnot'])
    expect(drawingsOf(cut.ops[0])[0]!.paths).toHaveLength(2)
    expect(cut.redrawsOthers).toBe(true)

    const replied = savedInk({ hasReplies: true })
    const plan = planInkErase(world([], { saved: [replied] }), across(90, 110), PART)
    expect(opNames(plan.ops)).toEqual(['deleteSavedAnnot'])
    expect(plan.redrawsOthers).toBe(false)
    // one of its two strokes was touched: the plan says the rest went with it
    expect(plan.deletedWhole).toBe(true)
    expect(
      planInkErase(world([], { saved: [replied] }), across(90, 110), STROKE).deletedWhole,
    ).toBe(true)
    // both touched: nothing went that was not erased
    const all = planInkErase(world([], { saved: [replied] }), across(60, 240), STROKE)
    expect(opNames(all.ops)).toEqual(['deleteSavedAnnot'])
    expect(all.deletedWhole).toBe(false)
  })

  it('keeps what is left of another app’s see-through strokes see-through', () => {
    // a freehand highlight of an app that writes /CA but no /IT
    const marks = savedInk({ ours: false, width: 14, color: [1, 1, 0], opacity: 0.4 })
    for (const options of [STROKE, PART]) {
      const plan = planInkErase(world([], { saved: [marks] }), across(90, 110), options)
      expect(drawingsOf(plan.ops[0])[0]!.tool).toBe('highlighter')
    }
    // it counts as a highlighter for the filter too
    const pens = { mode: 'stroke', filter: 'pen' } as const
    expect(planInkErase(world([], { saved: [marks] }), across(90, 110), pens).ops).toEqual([])
    const solid = savedInk({ ours: false, width: 14, color: [1, 1, 0] })
    const plan = planInkErase(world([], { saved: [solid] }), across(90, 110), STROKE)
    expect(drawingsOf(plan.ops[0])[0]!.tool).toBe('ballpoint')
  })

  it('leaves saved signatures, and drops a pending move before erasing a moved one', () => {
    const sig = savedInk({ objNum: 13, signature: true })
    expect(planInkErase(world([], { saved: [sig] }), across(60, 240), STROKE).ops).toEqual([])

    const annot = savedInk({ paths: [[40, 100, 240, 100]] })
    const ref = { pageIndex: 0, objNum: 12, type: 'ink' as const, rect: annot.rect }
    const moves = [{ id: 'mv', annot: ref, dx: 0, dy: 50 }]
    // the stroke shows at y = 150 now
    expect(
      planInkErase(world([], { saved: [annot], annotMoves: moves }), across(90, 110), STROKE).ops,
    ).toEqual([])
    const plan = planInkErase(
      world([], { saved: [annot], annotMoves: moves }),
      across(140, 160),
      STROKE,
    )
    expect(plan.ops).toEqual([
      { op: 'clearSavedAnnotMove', annot: ref },
      { op: 'deleteSavedAnnot', annot: ref },
    ])
  })

  it('takes saved text highlights as deletes', () => {
    const saved: SavedMarkupAnnot = {
      pageIndex: 0,
      objNum: 30,
      type: 'squiggly',
      quads: [[60, 110, 220, 110, 60, 95, 220, 95]],
      rect: [60, 95, 220, 110],
    }
    const plan = planInkErase(world([], { savedMarkups: [saved] }), across(100, 105), STROKE)
    expect(plan.ops).toEqual([{ op: 'deleteSavedAnnot', annot: saved }])
    const memo = planInkErase(
      world([], { savedMarkups: [saved], memo: new Set(['s:30']) }),
      across(100, 105),
      STROKE,
    )
    expect(memo.ops).toEqual([])
    expect(memo.skippedMemo).toBe(true)
  })
})

// ── the tool on a page ──────────────────────────────────────────────────────

function pointer(
  el: Element,
  type: string,
  id: number,
  kind: Kind,
  [x, y]: [number, number],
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
        pressure: 0.5,
        button: extra.button ?? (type === 'pointermove' ? -1 : 0),
        buttons: extra.buttons ?? (type === 'pointerup' ? 0 : 1),
      }),
    )
  })
}

/** Down at the first point, through the rest, up at the last. */
function drag(el: Element, id: number, points: [number, number][], kind: Kind = 'pen') {
  pointer(el, 'pointerdown', id, kind, points[0]!)
  for (const p of points.slice(1)) pointer(el, 'pointermove', id, kind, p)
  pointer(el, 'pointerup', id, kind, points.at(-1)!)
}

/** Points from a to b, `n` steps. */
function path(a: [number, number], b: [number, number], n = 20): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i <= n; i++)
    out.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n])
  return out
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

async function textPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([400, 500]).drawText('Hello eraser', { x: 40, y: 400, size: 14, font })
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

async function startDoc(input?: Uint8Array) {
  const bytes = input ?? (await textPdf())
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
/** Presses a bar entry, unfolding the phone bar when it is in the folded row. */
function press(testId: string) {
  if (!q(testId)) click('pdf-ink-expand')
  click(testId)
}
const writeLayer = () => q('pdf-ink-write-layer-0')!
const eraseLayer = () => q('pdf-ink-erase-layer-0')!
/** Page CSS px per PDF point. */
const scaleOf = (el: Element) => Number(el.getAttribute('width')) / 400
/** A PDF point → client coordinates on page 0 (the layer sits at 0, 0 in jsdom). */
const client = (el: Element, x: number, y: number): [number, number] => {
  const s = scaleOf(el)
  return [x * s, (500 - y) * s]
}

const snapshot = (edit: PdfEditDocument['editSession']) => edit.store.getSnapshot()

async function settle() {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5))
    })
  }
}

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setEngineAssetLoader(async (asset) => {
    if (asset === 'pdfium.wasm')
      return new Uint8Array(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
    if (asset === 'hb-subset.wasm')
      return new Uint8Array(readFileSync(mobileRequire.resolve('harfbuzzjs/hb-subset.wasm')))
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
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null as never)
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

/** Two straight ballpoint strokes at PDF y = 300 and y = 200, written with the pen. */
function writeTwo(edit: PdfEditDocument['editSession']) {
  press('pdf-ink-preset-2')
  const el = writeLayer()
  drag(el, 1, path(client(el, 60, 300), client(el, 300, 300), 30))
  drag(el, 2, path(client(el, 60, 200), client(el, 300, 200), 30))
  expect(snapshot(edit).drawings).toHaveLength(2)
}

describe('the eraser tool', () => {
  it('erases everything one press touches as one undo step', async () => {
    const { doc, edit, fake } = await startDoc()
    mountWorkspace(doc)
    writeTwo(edit)
    const told = fake.toasts.length
    press('pdf-tool-eraser')
    // no "unsaved strokes only" notice any more
    expect(fake.toasts.slice(told)).toEqual([])
    const el = eraseLayer()
    drag(el, 3, path(client(el, 180, 350), client(el, 180, 150), 30))
    expect(snapshot(edit).drawings).toEqual([])
    act(() => void edit.store.undo())
    expect(snapshot(edit).drawings).toHaveLength(2)
  }, 60_000)

  it('remembers the window’s choices and cuts a stroke in two in part mode', async () => {
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    writeTwo(edit)
    press('pdf-tool-eraser')
    // pressed again: the window
    press('pdf-tool-eraser')
    expect(q('pdf-ink-eraser-window')).not.toBeNull()
    expect(q('pdf-ink-eraser-mode-stroke')!.getAttribute('aria-checked')).toBe('true')
    click('pdf-ink-eraser-mode-part')
    click('pdf-ink-eraser-filter-pen')
    expect(loadEraserOptions()).toEqual({ mode: 'part', filter: 'pen' })
    expect(JSON.parse(window.localStorage.getItem(INK_ERASER_KEY)!)).toEqual({
      mode: 'part',
      filter: 'pen',
    })
    const el = eraseLayer()
    drag(el, 3, path(client(el, 180, 320), client(el, 180, 280), 10))
    const drawings = snapshot(edit).drawings.map((d) => d.input as Ink)
    expect(drawings).toHaveLength(2)
    expect(drawings.find((d) => d.paths[0]![1]! > 250)!.paths).toHaveLength(2)
    act(() => void edit.store.undo())
    expect(snapshot(edit).drawings.map((d) => (d.input as Ink).paths.length)).toEqual([1, 1])
  }, 60_000)

  it('erases saved strokes at once and another app’s in part after the notice', async () => {
    const bytes = await pdfWithSaved()
    const { doc, edit, fake } = await startDoc(bytes)
    window.localStorage.setItem(INK_ERASER_KEY, JSON.stringify({ mode: 'part', filter: 'all' }))
    mountWorkspace(doc)
    press('pdf-tool-eraser')
    await settle()
    const el = eraseLayer()
    // another app's stroke at PDF y = 300: cut in two, redrawn after the notice
    drag(el, 3, path(client(el, 180, 320), client(el, 180, 280), 10))
    const s1 = snapshot(edit)
    expect(s1.annotDeletes).toHaveLength(1)
    expect(s1.annotDeletes[0]!.replaceKey).toBeDefined()
    expect((s1.drawings[0]!.input as Ink).paths).toHaveLength(2)
    expect(fake.toasts.filter((m) => m === tr('pdfInkRedrawOthers'))).toHaveLength(1)
    // this app's stroke, wiped along its whole length: deleted
    drag(el, 4, path(client(el, 40, 150), client(el, 320, 150), 40))
    const s2 = snapshot(edit)
    expect(s2.annotDeletes).toHaveLength(2)
    // the saved text highlight under the text goes too
    drag(el, 5, path(client(el, 100, 420), client(el, 100, 390), 10))
    expect(snapshot(edit).annotDeletes).toHaveLength(3)
    // saved: nothing of them stays in the file but the redrawn pieces
    await act(async () => {
      expect(await edit.services.saveNow()).toBe(true)
    })
    const out = await PDFDocument.load(fake.saved.at(-1)!, { updateMetadata: false })
    const annots = out.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray)
    const subtypes = annots
      .asArray()
      .map((ref) => String(out.context.lookup(ref, PDFDict).get(PDFName.of('Subtype'))))
    expect(subtypes).toEqual(['/Ink'])
  }, 90_000)

  it('skips a highlight with a memo and says how to remove it, once a press', async () => {
    const { doc, edit, fake } = await startDoc()
    const quads = [[40, 416, 200, 416, 40, 396, 200, 396]]
    edit.services.dispatch(
      linkedNoteOps({
        world: { edits: snapshot(edit), saved: () => [] },
        pageIndex: 0,
        quads,
        noteId: edit.services.newId(),
        contents: 'remember',
        author: '',
        now: 0,
        page: { pw: 400 },
      }),
    )
    edit.services.dispatch([
      {
        op: 'addMarkup',
        markup: {
          pageIndex: 0,
          type: 'strikeout',
          color: [1, 0, 0],
          quads: [[40, 380, 200, 380, 40, 365, 200, 365]],
        },
      },
    ])
    mountWorkspace(doc)
    press('pdf-tool-eraser')
    await settle()
    const el = eraseLayer()
    drag(el, 3, path(client(el, 100, 430), client(el, 100, 360), 20))
    const s = snapshot(edit)
    expect(s.markups.map((m) => m.type)).toEqual(['highlight'])
    expect(fake.toasts.filter((m) => m === tr('pdfInkEraserMemoSkipped'))).toHaveLength(1)
  }, 60_000)

  it('erases with the pen’s side button while it is held, then the pen writes again', async () => {
    const bytes = await pdfWithSaved()
    const { doc, edit } = await startDoc(bytes)
    mountWorkspace(doc)
    press('pdf-ink-preset-2')
    const el = writeLayer()
    // the saved stroke of another app at PDF y = 300, erased with the button held
    const pts = path(client(el, 180, 330), client(el, 180, 270), 20)
    pointer(el, 'pointerdown', 7, 'pen', pts[0]!, { button: 2, buttons: 2 })
    await settle()
    for (const p of pts.slice(1))
      pointer(el, 'pointermove', 7, 'pen', p, { button: -1, buttons: 2 })
    pointer(el, 'pointerup', 7, 'pen', pts.at(-1)!, { button: 2, buttons: 0 })
    expect(snapshot(edit).annotDeletes).toHaveLength(1)
    expect(snapshot(edit).drawings).toEqual([])
    // let go: the pen writes
    drag(el, 8, path(client(el, 60, 100), client(el, 300, 100), 30))
    expect(snapshot(edit).drawings.map((d) => (d.input as Ink).tool)).toEqual(['ballpoint'])
    // one undo brings back the erased stroke press after the written one
    act(() => void edit.store.undo())
    act(() => void edit.store.undo())
    expect(snapshot(edit).annotDeletes).toEqual([])
  }, 90_000)
})

describe('the eraser and two fingers (fingers draw: no pen was seen)', () => {
  const ys = (edit: PdfEditDocument['editSession']) =>
    snapshot(edit).drawings.map((d) => (d.input as Ink).paths[0]![1])

  /** Three strokes (PDF y = 300, 200, 100, in this order), the eraser on. */
  async function start() {
    const { doc, edit } = await startDoc()
    for (const y of [300, 200, 100])
      edit.services.dispatch([{ op: 'addDrawing', drawing: line(y, { paths: [[60, y, 300, y]] }) }])
    mountWorkspace(doc)
    press('pdf-tool-eraser')
    await settle()
    expect(eraseLayer().style.touchAction).toBe('none')
    return { edit, el: eraseLayer() }
  }

  it('erase nothing, however the page is moved', async () => {
    const { edit, el } = await start()
    pointer(el, 'pointerdown', 21, 'touch', client(el, 180, 200))
    expect(ys(edit)).toEqual([300, 200, 100])
    pointer(el, 'pointerdown', 22, 'touch', client(el, 300, 250))
    for (const p of path(client(el, 180, 200), client(el, 180, 90), 10))
      pointer(el, 'pointermove', 21, 'touch', p)
    pointer(el, 'pointerup', 21, 'touch', client(el, 180, 90))
    pointer(el, 'pointerup', 22, 'touch', client(el, 300, 250))
    expect(ys(edit)).toEqual([300, 200, 100])
    expect(edit.services.canRedo()).toBe(false)
  }, 60_000)

  it.each(['the same page', 'the ground beside the page'])(
    'undo the last step with a tap on a stroke, the second finger on %s',
    async (where) => {
      const { edit, el } = await start()
      const second =
        where === 'the same page' ? el : document.querySelector<HTMLElement>('.m-pdf-scroll')!
      const [x, y] = client(el, 180, 200)
      pointer(el, 'pointerdown', 21, 'touch', [x, y])
      pointer(second, 'pointerdown', 22, 'touch', [x + 100, y])
      pointer(el, 'pointermove', 21, 'touch', [x + 2, y + 3])
      pointer(el, 'pointerup', 21, 'touch', [x + 2, y + 3])
      pointer(second, 'pointerup', 22, 'touch', [x + 100, y])
      expect(ys(edit)).toEqual([300, 200])
      act(() => void edit.services.redo())
      expect(ys(edit)).toEqual([300, 200, 100])
    },
    60_000,
  )

  it('bring back what the first one had erased, with what could be redone', async () => {
    const { edit, el } = await start()
    act(() => void edit.services.undo())
    const before = snapshot(edit)
    pointer(el, 'pointerdown', 21, 'touch', client(el, 180, 330))
    for (const p of path(client(el, 180, 330), client(el, 180, 180), 10))
      pointer(el, 'pointermove', 21, 'touch', p)
    expect(ys(edit)).toEqual([])
    pointer(document.querySelector('.m-pdf-scroll')!, 'pointerdown', 22, 'touch', [5, 5])
    expect(snapshot(edit)).toBe(before)
    // the finger still on the page erases no more
    pointer(el, 'pointermove', 21, 'touch', client(el, 180, 300))
    pointer(el, 'pointerup', 21, 'touch', client(el, 180, 300))
    pointer(el, 'pointerup', 22, 'touch', [5, 5])
    expect(ys(edit)).toEqual([300, 200])
    act(() => void edit.services.redo())
    expect(ys(edit)).toEqual([300, 200, 100])
    act(() => void edit.services.undo())
    act(() => void edit.services.undo())
    expect(ys(edit)).toEqual([300])
  }, 60_000)

  it('leave a lone finger to erase: a tap when it lifts, a drag from where it landed', async () => {
    const { edit, el } = await start()
    pointer(el, 'pointerdown', 21, 'touch', client(el, 180, 300))
    expect(ys(edit)).toEqual([300, 200, 100])
    pointer(el, 'pointerup', 21, 'touch', client(el, 180, 300))
    expect(ys(edit)).toEqual([200, 100])
    pointer(el, 'pointerdown', 23, 'touch', client(el, 180, 200))
    pointer(el, 'pointermove', 23, 'touch', client(el, 180, 160))
    expect(ys(edit)).toEqual([100])
    pointer(el, 'pointerup', 23, 'touch', client(el, 180, 160))
    act(() => void edit.services.undo())
    act(() => void edit.services.undo())
    expect(ys(edit)).toEqual([300, 200, 100])
  }, 60_000)

  it('never hold a pen back: it erases as it lands', async () => {
    const { edit, el } = await start()
    pointer(el, 'pointerdown', 30, 'pen', client(el, 180, 300))
    expect(ys(edit)).toEqual([200, 100])
    pointer(el, 'pointerup', 30, 'pen', client(el, 180, 300))
  }, 60_000)

  it('give way to a pen: what a palm erased before it landed comes back', async () => {
    const { edit, el } = await start()
    pointer(el, 'pointerdown', 21, 'touch', client(el, 180, 120))
    pointer(el, 'pointermove', 21, 'touch', client(el, 180, 80))
    expect(ys(edit)).toEqual([300, 200])
    pointer(el, 'pointerdown', 30, 'pen', client(el, 180, 300))
    expect(ys(edit)).toEqual([200, 100])
    pointer(el, 'pointermove', 21, 'touch', client(el, 180, 100))
    pointer(el, 'pointerup', 21, 'touch', client(el, 180, 100))
    pointer(el, 'pointerup', 30, 'pen', client(el, 180, 300))
    expect(ys(edit)).toEqual([200, 100])
  }, 60_000)

  it('drop a stroke being written, also when the second one lands on another page', async () => {
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    press('pdf-ink-preset-2')
    const el = writeLayer()
    pointer(el, 'pointerdown', 21, 'touch', client(el, 60, 300))
    for (const p of path(client(el, 60, 300), client(el, 200, 300), 10))
      pointer(el, 'pointermove', 21, 'touch', p)
    pointer(document.querySelector('.m-pdf-scroll')!, 'pointerdown', 22, 'touch', [5, 5])
    pointer(el, 'pointerup', 21, 'touch', client(el, 200, 300))
    pointer(el, 'pointerup', 22, 'touch', [5, 5])
    expect(snapshot(edit).drawings).toEqual([])
    // a finger alone writes again
    drag(el, 24, path(client(el, 60, 300), client(el, 200, 300), 10), 'touch')
    expect(snapshot(edit).drawings).toHaveLength(1)
  }, 60_000)
})

/** The shared engine with its read of the saved annotations held back until `release()`. */
function holdSavedRead() {
  const engine = createInThreadPdfEngine()
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  setSharedPdfEngine({
    ...engine,
    readSavedAnnots: async (...args) => {
      await gate
      return engine.readSavedAnnots(...args)
    },
  })
  return () => release()
}

describe('a press before the file’s saved strokes were read', () => {
  /** A pending stroke at y = 350 over the saved ones; one press down x = 180 through them all. */
  async function pressEarly() {
    const bytes = await pdfWithSaved()
    const release = holdSavedRead()
    const { doc, edit, fake } = await startDoc(bytes)
    edit.services.dispatch([
      { op: 'addDrawing', drawing: line(350, { paths: [[60, 350, 300, 350]] }) },
    ])
    mountWorkspace(doc)
    press('pdf-tool-eraser')
    const el = eraseLayer()
    drag(el, 3, path(client(el, 180, 420), client(el, 180, 120), 40))
    return { edit, fake, release, el }
  }

  it('erases the saved ones it went over when the read arrives, in the same undo step', async () => {
    const { edit, release } = await pressEarly()
    expect(snapshot(edit).drawings).toEqual([])
    await settle()
    // the text highlight is read by another way and may be gone already; the strokes are not
    const inkDeletes = () => snapshot(edit).annotDeletes.filter((d) => d.annot.type === 'ink')
    expect(inkDeletes()).toEqual([])
    release()
    await settle()
    expect(inkDeletes()).toHaveLength(2)
    expect(snapshot(edit).annotDeletes).toHaveLength(3)
    act(() => void edit.store.undo())
    expect(snapshot(edit).annotDeletes).toEqual([])
    expect(snapshot(edit).drawings).toHaveLength(1)
  }, 90_000)

  it('leaves alone what was written since', async () => {
    const { edit, release } = await pressEarly()
    // written over the erased place while the read is still out
    act(() => {
      edit.services.dispatch([
        { op: 'addDrawing', drawing: line(250, { paths: [[60, 250, 300, 250]] }) },
      ])
    })
    release()
    await settle()
    expect(snapshot(edit).annotDeletes).toHaveLength(3)
    expect(snapshot(edit).drawings.map((d) => (d.input as Ink).paths[0]![1])).toEqual([250])
  }, 90_000)

  it('drops a press that was undone', async () => {
    const { edit, release } = await pressEarly()
    await settle()
    act(() => void edit.store.undo())
    expect(snapshot(edit).drawings).toHaveLength(1)
    release()
    await settle()
    expect(snapshot(edit).annotDeletes).toEqual([])
  }, 90_000)

  /** One written stroke, then a press over saved strokes only, before their read came. */
  async function pressOverSavedOnly(kind: Kind = 'pen') {
    const bytes = await pdfWithSaved()
    const release = holdSavedRead()
    const { doc, edit } = await startDoc(bytes)
    edit.services.dispatch([
      { op: 'addDrawing', drawing: line(350, { paths: [[60, 350, 300, 350]] }) },
    ])
    mountWorkspace(doc)
    press('pdf-tool-eraser')
    await settle()
    const el = eraseLayer()
    drag(el, 3, path(client(el, 180, 320), client(el, 180, 280), 20), kind)
    expect(snapshot(edit).annotDeletes).toEqual([])
    return { edit, release, el }
  }

  it('drops it when the person undid something since, and leaves the redo', async () => {
    const { edit, release } = await pressOverSavedOnly()
    act(() => void edit.services.undo())
    expect(snapshot(edit).drawings).toEqual([])
    release()
    await settle()
    expect(snapshot(edit).annotDeletes).toEqual([])
    expect(edit.services.canRedo()).toBe(true)
    act(() => void edit.services.redo())
    expect(snapshot(edit).drawings).toHaveLength(1)
  }, 90_000)

  it('erases when a finger’s press was alone, and not when a second finger took it back', async () => {
    const { edit, release, el } = await pressOverSavedOnly('touch')
    // the second press goes over the other saved stroke (y = 150) and is taken back
    pointer(el, 'pointerdown', 41, 'touch', client(el, 180, 170))
    pointer(el, 'pointermove', 41, 'touch', client(el, 180, 130))
    pointer(el, 'pointerdown', 42, 'touch', client(el, 300, 130))
    pointer(el, 'pointerup', 41, 'touch', client(el, 180, 130))
    pointer(el, 'pointerup', 42, 'touch', client(el, 300, 130))
    release()
    await settle()
    expect(snapshot(edit).annotDeletes).toHaveLength(1)
  }, 90_000)
})

describe('a drawing with replies', () => {
  it('goes whole, and the eraser says so once a press', async () => {
    const { doc, edit, fake } = await startDoc(await pdfWithReply())
    mountWorkspace(doc)
    press('pdf-tool-eraser')
    await settle()
    const el = eraseLayer()
    drag(el, 3, path(client(el, 180, 320), client(el, 180, 280), 10))
    expect(snapshot(edit).annotDeletes).toHaveLength(1)
    expect(snapshot(edit).annotDeletes[0]!.replaceKey).toBeUndefined()
    expect(snapshot(edit).drawings).toEqual([])
    expect(fake.toasts.filter((m) => m === tr('pdfInkEraserRepliedWhole'))).toHaveLength(1)
  }, 90_000)
})

describe('the pen’s side button under the other tools', () => {
  afterEach(() => {
    window.dispatchEvent(new CustomEvent(NATIVE_PEN_ERASER_EVENT, { detail: { active: false } }))
  })

  it('erases with the lasso on while the button is held, then the lasso picks again', async () => {
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    writeTwo(edit)
    press('pdf-tool-lasso')
    const lasso = q('pdf-ink-lasso-layer-0')!
    const pts = path(client(lasso, 180, 350), client(lasso, 180, 250), 20)
    pointer(lasso, 'pointerdown', 7, 'pen', pts[0]!, { button: 2, buttons: 2 })
    for (const p of pts.slice(1))
      pointer(lasso, 'pointermove', 7, 'pen', p, { button: -1, buttons: 2 })
    pointer(lasso, 'pointerup', 7, 'pen', pts.at(-1)!, { button: 2, buttons: 0 })
    const left = snapshot(edit).drawings.map((d) => (d.input as Ink).paths[0]![1])
    expect(left).toEqual([200])
    // no loop was drawn by the press
    expect(q('pdf-ink-lasso-frame-0')).toBeNull()
    // one undo brings it back
    act(() => void edit.store.undo())
    expect(snapshot(edit).drawings).toHaveLength(2)
    // let go: the pen draws a loop and picks again
    const loop: [number, number][] = [
      client(lasso, 40, 230),
      client(lasso, 320, 230),
      client(lasso, 320, 170),
      client(lasso, 40, 170),
      client(lasso, 40, 230),
    ]
    drag(
      lasso,
      8,
      loop.flatMap((pt, i) => (i === 0 ? [pt] : path(loop[i - 1]!, pt, 8).slice(1))),
    )
    expect(q('pdf-ink-lasso-frame-0')).not.toBeNull()
    expect(snapshot(edit).drawings).toHaveLength(2)
  }, 60_000)

  it('leaves the next tap on a button alone: an erase brings no click of its own', async () => {
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    writeTwo(edit)
    press('pdf-tool-lasso')
    const lasso = q('pdf-ink-lasso-layer-0')!
    const pts = path(client(lasso, 180, 350), client(lasso, 180, 250), 20)
    pointer(lasso, 'pointerdown', 7, 'pen', pts[0]!, { button: 2, buttons: 2 })
    for (const p of pts.slice(1))
      pointer(lasso, 'pointermove', 7, 'pen', p, { button: -1, buttons: 2 })
    pointer(lasso, 'pointerup', 7, 'pen', pts.at(-1)!, { button: 2, buttons: 0 })
    expect(snapshot(edit).drawings).toHaveLength(1)
    // a finger taps a button of the app: its click goes through the first time
    const button = document.createElement('button')
    const taps = vi.fn()
    button.addEventListener('click', taps)
    document.body.appendChild(button)
    pointer(button, 'pointerdown', 20, 'touch', [5, 5])
    pointer(button, 'pointerup', 20, 'touch', [5, 5])
    act(() => {
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
    })
    expect(taps).toHaveBeenCalledTimes(1)
    button.remove()
  }, 60_000)

  it('erases under the text highlighter while the app reports the button held', async () => {
    const { doc, edit } = await startDoc()
    mountWorkspace(doc)
    writeTwo(edit)
    // the page's scale, read from the pen's surface before it goes
    const pts = path(client(writeLayer(), 180, 230), client(writeLayer(), 180, 170), 10)
    press('pdf-tool-highlighter')
    const pageBox = document.querySelector('.m-pdf-ink-erase-anchor')!.parentElement!
    window.dispatchEvent(new CustomEvent(NATIVE_PEN_ERASER_EVENT, { detail: { active: true } }))
    pointer(pageBox, 'pointerdown', 9, 'pen', pts[0]!)
    for (const p of pts.slice(1)) pointer(pageBox, 'pointermove', 9, 'pen', p)
    pointer(pageBox, 'pointerup', 9, 'pen', pts.at(-1)!)
    expect(snapshot(edit).drawings.map((d) => (d.input as Ink).paths[0]![1])).toEqual([300])
    expect(snapshot(edit).markups).toEqual([])
  }, 60_000)
})

/**
 * A PDF whose page 0 holds this app's stroke at PDF y = 150, another app's plain ink at
 * y = 300 and a text highlight over the text at y ≈ 400.
 */
async function pdfWithSaved(): Promise<Uint8Array> {
  const { edit, fake } = await startDoc()
  const ops: Op[] = [
    { op: 'addDrawing', drawing: line(150, { paths: [[60, 150, 300, 150]] }) },
    {
      op: 'addDrawing',
      drawing: {
        kind: 'ink',
        pageIndex: 0,
        color: [1, 0, 0],
        width: 3,
        paths: [[60, 300, 300, 300]],
      },
    },
    {
      op: 'addMarkup',
      markup: {
        pageIndex: 0,
        type: 'highlight',
        color: [1, 1, 0],
        quads: [[40, 416, 200, 416, 40, 396, 200, 396]],
      },
    },
  ]
  edit.services.dispatch(ops)
  await act(async () => {
    expect(await edit.services.saveNow()).toBe(true)
  })
  return fake.saved.at(-1)!
}

/** A PDF whose page 0 holds another app's two-stroke ink (y = 300 and 200) with a reply to it. */
async function pdfWithReply(): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(await textPdf())
  const page = pdf.getPage(0)
  const ink = pdf.context.register(
    pdf.context.obj({
      Type: 'Annot',
      Subtype: 'Ink',
      Rect: [58, 198, 302, 302],
      C: [1, 0, 0],
      BS: { W: 2 },
      F: 4,
      InkList: [
        [60, 300, 300, 300],
        [60, 200, 300, 200],
      ],
    }),
  )
  const reply = pdf.context.register(
    pdf.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [310, 300, 330, 320], IRT: ink }),
  )
  page.node.set(PDFName.of('Annots'), pdf.context.obj([ink, reply]))
  return pdf.save({ useObjectStreams: false })
}
