// The mobile PDF lasso (T14, spec S8, S12, S16 5): picking by a loop (mostly inside, protected
// things never), moving (pending drawings in place, saved ones by an in-place move whose second
// move replaces the first with the total), resizing and turning (rewrites; a turned box becomes a
// polygon, a turned ellipse a stroke), no turning with a text box picked, color and width, copy and
// paste (same place, pulled inside the page, another page, another document), cut, delete, one
// undo per action, and annotations with replies (move or whole delete only).
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  decodePDFRawStream,
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFStream,
  PDFString,
  StandardFonts,
  type PDFNumber,
  type PDFRawStream,
} from 'pdf-lib'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'
import { savedAnnotKey } from '../../pdf/src/renderer/edit-state'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import type {
  SavedEditableAnnot,
  SavedFreeTextRead,
  SavedInkRead,
  SavedShapeRead,
} from '../../pdf/src/shared/saved-annots'
import type { EditorHost } from '../src/renderer/editors/editorKind'
import { startPdfEditDocument, type PdfEditDocument } from '../src/renderer/editors/pdf/edit'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { setSharedPdfEngine } from '../src/renderer/editors/pdf/engine'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import {
  IDENTITY,
  canRotateSelection,
  copySelection,
  keepOnPage,
  lassoClipboard,
  lassoSelection,
  pickLasso,
  planCut,
  planDelete,
  planPaste,
  planRestyle,
  planTransform,
  rotationAbout,
  scalingAbout,
  selectedAfter,
  translation,
  type Affine,
  type LassoPage,
  type LassoPlan,
} from '../src/renderer/editors/pdf/features/ink/lasso/lassoModel'
import { gestureTransform } from '../src/renderer/editors/pdf/features/ink/lasso/LassoLayer'
import { pageInkStrokes } from '../src/renderer/editors/pdf/features/ink/layer'
import { lassoWidthFor } from '../src/renderer/editors/pdf/features/ink/tools/lasso'
import { freeTextBoxesOn } from '../src/renderer/editors/pdf/features/text/freeTextModel'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'
import { DEFAULT_FINGER_TAP_OPTIONS } from '../src/renderer/editors/shared/penInput'
import { BUNDLED_FONTS } from '../src/renderer/editors/pdf/engine/fontTable'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { translateMobile } from '../src/renderer/i18n/strings'

const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))

type Ink = Extract<DrawingInput, { kind: 'ink' }>
type Edit = PdfEditDocument['editSession']

/** Pages are 400 × 500 points, not turned: view (x, y) is PDF (x, 500 - y). */
const GEOM = { pw: 400, ph: 500, rot: 0 }

// ── documents ───────────────────────────────────────────────────────────────

async function textPdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < pages; i++)
    doc.addPage([400, 500]).drawText(`Page ${i + 1}`, { x: 40, y: 400, size: 14, font })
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

async function startDoc(input: number | Uint8Array = 2) {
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

// ── saved annotations as the reader gives them ──────────────────────────────

const common = { pageIndex: 0, hasReplies: false, signature: false } as const

/** Another app's two-stroke ink group, with author and date. */
const otherInk = (over: Partial<SavedInkRead> = {}): SavedInkRead => ({
  ...common,
  type: 'ink',
  objNum: 11,
  rect: [195, 275, 265, 325],
  paths: [
    [200, 300, 260, 320],
    [200, 280, 260, 290],
  ],
  color: [1, 0, 0],
  width: 3,
  tool: 'ballpoint',
  ours: false,
  inkHighlight: false,
  authorRaw: 'Kim',
  creationDateRaw: 'D:20260101000000Z',
  ...over,
})

/** This app's fountain stroke (view y 60..80). */
const ourInk = (): SavedInkRead => ({
  ...common,
  type: 'ink',
  objNum: 12,
  rect: [38, 418, 122, 442],
  paths: [[40, 440, 80, 420, 120, 430]],
  widths: [[1.5, 2, 2.5]],
  color: [0, 0, 1],
  width: 2,
  tool: 'fountain',
  ours: true,
  inkHighlight: false,
})

const savedSquare = (): SavedShapeRead => ({
  ...common,
  type: 'square',
  objNum: 13,
  rect: [49, 99, 151, 161],
  color: [0, 0, 0],
  interiorColor: null,
  width: 2,
  points: [50, 100, 150, 160],
})

const savedSignature = (): SavedInkRead => ({
  ...otherInk({ objNum: 14, rect: [295, 45, 355, 65], paths: [[300, 50, 350, 60]] }),
  signature: true,
})

const savedBox = (): SavedFreeTextRead => ({
  ...common,
  type: 'freetext',
  objNum: 15,
  rect: [250, 100, 350, 130],
  text: 'Hi',
  ours: { font: 'arial', bold: false, fontSize: 12, color: [0, 0, 0] },
  da: { fontSize: 12, color: [0, 0, 0] },
})

// ── the lasso's view of the page ────────────────────────────────────────────

function pageOf(edit: Edit, saved: readonly SavedEditableAnnot[] = [], pageIndex = 0): LassoPage {
  const s = edit.store.getSnapshot()
  return {
    pageIndex,
    geom: GEOM,
    strokes: pageInkStrokes({
      pageIndex,
      drawings: s.drawings,
      saved: saved.filter((a) => a.pageIndex === pageIndex),
      annotDeletes: s.annotDeletes,
      annotMoves: s.annotMoves,
    }),
    boxes: freeTextBoxesOn(
      pageIndex,
      s,
      saved.filter(
        (a): a is SavedFreeTextRead => a.type === 'freetext' && a.pageIndex === pageIndex,
      ),
    ),
    drawings: s.drawings,
    annotMoves: s.annotMoves ?? [],
  }
}

/** A loop around a view-space box. */
const loopAround = (x0: number, y0: number, x1: number, y1: number) => [
  x0,
  y0,
  x1,
  y0,
  x1,
  y1,
  x0,
  y1,
  x0,
  y0,
]

/** Everything on the page. */
const ALL = loopAround(-10, -10, 410, 510)

function pick(edit: Edit, saved: readonly SavedEditableAnnot[], loop: number[], pageIndex = 0) {
  const page = pageOf(edit, saved, pageIndex)
  return lassoSelection(page, new Set(pickLasso(page, loop)))
}

/** Runs a plan as the module does: one dispatch, the picked keys after it. */
function run(edit: Edit, plan: LassoPlan): string[] {
  const result = edit.services.dispatch(plan.ops)
  expect(result.failures).toEqual([])
  return selectedAfter(plan, result)
}

const add = (edit: Edit, drawing: DrawingInput): string => {
  const plan = edit.services.dispatch([{ op: 'addDrawing', drawing }])
  return plan.records[0]!.created![0]!
}

const pen = (paths: number[][], over: Partial<Ink> = {}): Ink => ({
  kind: 'ink',
  pageIndex: 0,
  color: [0, 0, 0],
  width: 2,
  paths,
  tool: 'ballpoint',
  ...over,
})

const drawings = (edit: Edit) => edit.store.getSnapshot().drawings
const undoSteps = (edit: Edit) => edit.store.undoSnapshots().length

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  setEngineAssetLoader(async (asset) => {
    if (asset === 'pdfium.wasm') {
      return new Uint8Array(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
    }
    if (asset === 'hb-subset.wasm') {
      return new Uint8Array(readFileSync(mobileRequire.resolve('harfbuzzjs/hb-subset.wasm')))
    }
    const font = BUNDLED_FONTS.find((f) => f.asset === asset)
    if (font)
      return new Uint8Array(
        readFileSync(resolve(__dirname, '../src/renderer/assets/fonts', font.woff2)),
      )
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
  lassoClipboard.set(null)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null as never)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
})

const roots: { root: Root; host: HTMLElement }[] = []

afterEach(async () => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  for (const doc of docs.splice(0)) opened.push(doc.editSession.getModel())
  for (const model of opened.splice(0)) await model.destroy().catch(() => {})
  vi.restoreAllMocks()
})

// ── picking ─────────────────────────────────────────────────────────────────

describe('picking', () => {
  it('picks what lies mostly inside the loop, and never a signature', async () => {
    const { edit } = await startDoc()
    // view y 100: PDF y 400
    add(edit, pen([[50, 400, 150, 400]]))
    // mostly outside the loop (x 150..350)
    add(edit, pen([[150, 380, 350, 380]]))
    add(edit, pen([[60, 390, 140, 390]], { signature: true }))
    add(edit, pen([[60, 395, 140, 395]], { formFieldName: 'Sig1' }))
    const saved = [savedSignature(), savedBox()]
    const sel = pick(edit, saved, loopAround(40, 90, 200, 130))
    expect(sel.strokes.map((s) => s.points)).toEqual([[50, 400, 150, 400]])
    expect(sel.boxes).toEqual([])

    // the saved text box (view 250..350 × 370..400) and nothing protected
    const all = pick(edit, saved, ALL)
    expect(all.boxes.map((b) => b.key)).toEqual(['S15'])
    expect(all.strokes.some((s) => s.protected)).toBe(false)
    expect(all.strokes).toHaveLength(2)
  }, 60_000)

  it('picks a group with replies whole', async () => {
    const { edit } = await startDoc()
    const group = otherInk({ hasReplies: true })
    // a loop around the first stroke only (view y 180..200)
    const sel = pick(edit, [group], loopAround(190, 170, 270, 205))
    expect(sel.strokes.map((s) => s.pathIndex)).toEqual([0, 1])
  }, 60_000)
})

// ── moving ──────────────────────────────────────────────────────────────────

describe('moving', () => {
  it('moves a pending drawing in place, one undo step, and keeps it picked', async () => {
    const { edit } = await startDoc()
    const id = add(edit, pen([[50, 400, 150, 400]]))
    const rectId = add(edit, {
      kind: 'rect',
      pageIndex: 0,
      color: [0, 0, 0],
      width: 2,
      rect: [10, 60, 30, 80],
    })
    const page = pageOf(edit)
    const sel = lassoSelection(page, new Set(pickLasso(page, ALL)))
    const steps = undoSteps(edit)
    const keys = run(edit, planTransform(page, sel, translation(10, 20)))
    expect(undoSteps(edit)).toBe(steps + 1)
    const [ink, rect] = drawings(edit)
    expect(ink!.id).toBe(id)
    expect((ink!.input as Ink).paths).toEqual([[60, 380, 160, 380]])
    expect(rect!.id).toBe(rectId)
    expect(rect!.input).toMatchObject({ rect: [20, 40, 40, 60] })
    expect(new Set(keys)).toEqual(new Set(sel.strokes.map((s) => s.key)))
    act(() => void edit.store.undo())
    expect((drawings(edit)[0]!.input as Ink).paths).toEqual([[50, 400, 150, 400]])
  }, 60_000)

  it('moves saved ones in place, ours and others; a second move takes the total', async () => {
    const { edit } = await startDoc()
    const saved = [ourInk(), otherInk(), savedSquare(), savedBox()]
    const sel = pick(edit, saved, ALL)
    expect(sel.strokes).toHaveLength(4)
    run(edit, planTransform(pageOf(edit, saved), sel, translation(10, -20)))
    const moves = () =>
      (edit.store.getSnapshot().annotMoves ?? []).map((m) => [m.annot.objNum, m.dx, m.dy])
    expect(moves().sort()).toEqual([
      [11, 10, 20],
      [12, 10, 20],
      [13, 10, 20],
      [15, 10, 20],
    ])
    expect(edit.store.getSnapshot().annotDeletes).toEqual([])
    expect(drawings(edit)).toEqual([])

    // picked again where they show now, moved again: one move each, by the total
    const again = pick(edit, saved, ALL)
    const steps = undoSteps(edit)
    run(edit, planTransform(pageOf(edit, saved), again, translation(5, 0)))
    expect(undoSteps(edit)).toBe(steps + 1)
    expect(moves().sort()).toEqual([
      [11, 15, 20],
      [12, 15, 20],
      [13, 15, 20],
      [15, 15, 20],
    ])
    act(() => void edit.store.undo())
    expect(moves().sort()).toEqual([
      [11, 10, 20],
      [12, 10, 20],
      [13, 10, 20],
      [15, 10, 20],
    ])
  }, 60_000)

  it('stops at the page’s edge, however far it is dragged', async () => {
    const { edit } = await startDoc()
    add(edit, pen([[50, 300, 150, 300]]))
    const box = () => {
      const p = (drawings(edit)[0]!.input as Ink).paths[0]!
      return [p[0]!, p[1]!]
    }
    const drag = (dx: number, dy: number) =>
      planTransform(pageOf(edit), pick(edit, [], ALL), translation(dx, dy))
    // onto the next page: the 2 pt line rests on the bottom edge
    run(edit, drag(0, 400))
    expect(box()).toEqual([50, 1])
    run(edit, drag(-500, -900))
    expect(box()).toEqual([1, 499])
    // at the edge already: nothing changes, and no undo step is made
    expect(drag(-5, 0).ops).toEqual([])

    // a saved arrow's in-place move as well
    const saved = [savedSquare()]
    const sel = lassoSelection(pageOf(edit, saved), new Set([`s:${savedAnnotKey(saved[0]!)}/0`]))
    run(edit, planTransform(pageOf(edit, saved), sel, translation(1000, 1000)))
    expect(edit.store.getSnapshot().annotMoves).toMatchObject([{ dx: 249, dy: -99 }])

    // something larger than the page still moves, and keeps covering it
    const wide = { x0: -50, y0: 0, x1: 450, y1: 100 }
    expect(keepOnPage(translation(30, 0), wide, GEOM)).toEqual([1, 0, 0, 1, 30, 0])
    expect(keepOnPage(translation(90, 0), wide, GEOM)).toEqual([1, 0, 0, 1, 50, 0])
  }, 60_000)

  it('leaves the part past the edge where it is: a move across does not push it in', async () => {
    const { edit } = await startDoc()
    // written over the right edge of the 400 pt wide page
    add(edit, pen([[200, 300, 440, 300]]))
    const path0 = () => (drawings(edit)[0]!.input as Ink).paths[0]!
    const drag = (dx: number, dy: number) =>
      run(edit, planTransform(pageOf(edit), pick(edit, [], ALL), translation(dx, dy)))
    drag(0, 50)
    expect(path0()).toEqual([200, 250, 440, 250])
    // further out it does not go; inwards it does
    drag(30, 0.5)
    expect(path0()).toEqual([200, 249.5, 440, 249.5])
    drag(-10, 0)
    expect(path0()).toEqual([190, 249.5, 430, 249.5])
    // and the same past the left edge
    expect(keepOnPage(translation(-5, 7), { x0: -40, y0: 10, x1: 100, y1: 20 }, GEOM)).toEqual([
      1, 0, 0, 1, 0, 7,
    ])
  }, 60_000)

  it('rewrites a group of which only some strokes were moved', async () => {
    const { edit } = await startDoc()
    const saved = [otherInk()]
    const sel = pick(edit, saved, loopAround(190, 170, 270, 205))
    expect(sel.strokes.map((s) => s.pathIndex)).toEqual([0])
    const plan = planTransform(pageOf(edit, saved), sel, translation(0, -10))
    expect(plan.redrawsOthers).toBe(true)
    const keys = run(edit, plan)
    const s = edit.store.getSnapshot()
    expect(s.annotDeletes).toHaveLength(1)
    const [kept, moved] = s.drawings.map((d) => d.input as Ink)
    expect(kept!.paths).toEqual([[200, 280, 260, 290]])
    expect(moved!.paths).toEqual([[200, 310, 260, 330]])
    for (const d of [kept!, moved!]) {
      expect(d.replaces).toBe(s.annotDeletes[0]!.replaceKey)
      expect(d).toMatchObject({ authorRaw: 'Kim', creationDateRaw: 'D:20260101000000Z' })
    }
    // the moved stroke stays picked
    expect(keys).toEqual([`d:${s.drawings[1]!.id}/0`])
  }, 60_000)
})

// ── resizing and turning ────────────────────────────────────────────────────

describe('resizing and turning', () => {
  it('rewrites a saved stroke that is resized, keeping the pen and its pressure', async () => {
    const { edit } = await startDoc()
    const saved = [ourInk()]
    const sel = pick(edit, saved, ALL)
    // twice as large about view (40, 60) = PDF (40, 440)
    const plan = planTransform(pageOf(edit, saved), sel, scalingAbout(40, 60, 2, 2))
    expect(plan.redrawsOthers).toBe(false)
    run(edit, plan)
    const s = edit.store.getSnapshot()
    expect(s.annotDeletes[0]).toMatchObject({ annot: { objNum: 12, type: 'ink' } })
    expect(s.annotDeletes[0]!.replaceKey).toBeDefined()
    const d = s.drawings[0]!.input as Ink
    expect(d.paths).toEqual([[40, 440, 120, 400, 200, 420]])
    expect(d).toMatchObject({ tool: 'fountain', widths: [[1.5, 2, 2.5]], color: [0, 0, 1] })
    expect(d.outlines![0]!.length).toBeGreaterThan(6)
  }, 60_000)

  it('turns a box into a polygon and an ellipse into a stroke; a saved square too', async () => {
    const { edit } = await startDoc()
    add(edit, {
      kind: 'rect',
      pageIndex: 0,
      color: [0, 0, 0],
      width: 2,
      rect: [100, 300, 200, 400],
    })
    add(edit, {
      kind: 'ellipse',
      pageIndex: 0,
      color: [0, 0, 0],
      width: 2,
      rect: [100, 300, 200, 400],
    })
    const saved = [savedSquare()]
    const sel = pick(edit, saved, ALL)
    expect(canRotateSelection(sel)).toBe(true)
    run(edit, planTransform(pageOf(edit, saved), sel, rotationAbout(150, 150, Math.PI / 6)))
    const inputs = drawings(edit).map((d) => d.input)
    expect(inputs.map((d) => d.kind).sort()).toEqual(['ink', 'polygon', 'polygon'])
    const ellipse = inputs.find((d) => d.kind === 'ink') as Ink
    expect(ellipse.tool).toBe('ballpoint')
    // the saved square's rewrite is a polygon under its key
    const s = edit.store.getSnapshot()
    expect(s.annotDeletes).toHaveLength(1)
    const rewrite = inputs.find((d) => (d as { replaces?: string }).replaces)!
    expect(rewrite.kind).toBe('polygon')
    // a quarter turn keeps a box a box
    act(() => void edit.store.undo())
    const quarter = pick(edit, [], ALL)
    run(edit, planTransform(pageOf(edit, []), quarter, rotationAbout(150, 150, Math.PI / 2)))
    expect(drawings(edit).map((d) => d.input.kind)).toEqual(['rect', 'ellipse'])
  }, 60_000)

  it('has no turning with a text box picked, and resizes a box by its text size', async () => {
    const { edit } = await startDoc()
    const saved = [savedBox(), ourInk()]
    const sel = pick(edit, saved, ALL)
    expect(canRotateSelection(sel)).toBe(false)
    // a vertical stretch from the box's top edge, view y 370
    run(edit, planTransform(pageOf(edit, saved), sel, scalingAbout(0, 370, 1, 2)))
    const s = edit.store.getSnapshot()
    const box = s.drawings.map((d) => d.input).find((d) => d.kind === 'freetext')!
    expect(box).toMatchObject({ text: 'Hi', fontSize: 24, rect: [250, 70, 350, 130] })
  }, 60_000)

  it('makes the transform of each frame drag', () => {
    const box = { x0: 0, y0: 0, x1: 100, y1: 50 }
    const g = { pointerId: 1, start: [100, 50] as const, box }
    // a corner keeps the proportions
    const corner = gestureTransform({ ...g, kind: 'scale', handle: [1, 1] }, [200, 60])
    expect(corner[0]).toBeCloseTo(1.84)
    expect(corner[3]).toBeCloseTo(1.84)
    expect([corner[1], corner[2], corner[4], corner[5]]).toEqual([0, 0, 0, 0])
    // an edge stretches one way, and never flips
    const edge = gestureTransform(
      { ...g, kind: 'scale', handle: [1, 0], start: [100, 25] },
      [-50, 0],
    )
    expect(edge[0]).toBeCloseTo(0.1)
    expect(edge[3]).toBe(1)
    // near a quarter turn snaps to it
    const turn = gestureTransform({ ...g, kind: 'rotate', start: [50, 100] }, [-24, 27.5])
    expect(turn[0]).toBeCloseTo(0)
    expect(turn[1]).toBeCloseTo(1)
    expect(gestureTransform({ ...g, kind: 'move' }, [110, 45])).toEqual(translation(10, -5))
  })
})

// ── color and width ─────────────────────────────────────────────────────────

describe('color and width', () => {
  it('recolors strokes, shapes and the text of a box; rewidths pens and highlighters apart', async () => {
    const { edit } = await startDoc()
    add(edit, pen([[50, 400, 150, 400]]))
    add(edit, pen([[50, 300, 150, 300]], { tool: 'highlighter', width: 12, color: [1, 0.87, 0.2] }))
    add(edit, {
      kind: 'freetext',
      pageIndex: 0,
      rect: [200, 200, 300, 230],
      text: 'Note',
      fontSize: 12,
      color: [0, 0, 0],
      bold: false,
      font: 'arial',
    })
    const blue: [number, number, number] = [0, 0, 1]
    let sel = pick(edit, [], ALL)
    run(edit, planRestyle(pageOf(edit), sel, { color: blue }))
    expect(drawings(edit).map((d) => (d.input as { color: number[] }).color)).toEqual([
      blue,
      blue,
      blue,
    ])
    sel = pick(edit, [], ALL)
    const steps = undoSteps(edit)
    run(edit, planRestyle(pageOf(edit), sel, { width: (hl) => lassoWidthFor(3, hl) }))
    expect(undoSteps(edit)).toBe(steps + 1)
    const inputs = drawings(edit).map((d) => d.input)
    const p = inputs.find((d) => d.kind === 'ink' && d.tool === 'ballpoint')
    const h = inputs.find((d) => d.kind === 'ink' && d.tool === 'highlighter')
    const box = inputs.find((d) => d.kind === 'freetext')
    expect((p as Ink).width).toBe(lassoWidthFor(3, false))
    expect((h as Ink).width).toBe(18)
    // a text box has no width
    expect(box).toMatchObject({ kind: 'freetext', fontSize: 12, color: blue })
  }, 60_000)

  it('rewrites saved ones in the new color and says it once for other apps’ handwriting', async () => {
    const { edit } = await startDoc()
    const saved = [otherInk(), savedSquare()]
    const sel = pick(edit, saved, ALL)
    const plan = planRestyle(pageOf(edit, saved), sel, { color: [0, 1, 0] })
    expect(plan.redrawsOthers).toBe(true)
    run(edit, plan)
    const s = edit.store.getSnapshot()
    expect(s.annotDeletes).toHaveLength(2)
    expect(s.drawings.map((d) => d.input.kind).sort()).toEqual(['ink', 'rect'])
    for (const d of s.drawings) expect((d.input as Ink).color).toEqual([0, 1, 0])
  }, 60_000)
})

// ── copy, cut, paste ────────────────────────────────────────────────────────

describe('copy and paste', () => {
  it('pastes at the same place, as new drawings without the source’s ties', async () => {
    const { edit } = await startDoc()
    const saved = [otherInk(), savedBox()]
    const sel = pick(edit, saved, ALL)
    const clip = copySelection(pageOf(edit, saved), sel)
    expect(clip.drawings.some((d) => 'authorRaw' in d)).toBe(false)
    const keys = run(edit, planPaste(clip, 0, GEOM))
    const inputs = drawings(edit).map((d) => d.input)
    expect(inputs.map((d) => d.kind)).toEqual(['ink', 'freetext'])
    expect((inputs[0] as Ink).paths).toEqual(otherInk().paths)
    expect(inputs[1]).toMatchObject({ rect: [250, 100, 350, 130], text: 'Hi' })
    // the pasted copy is what is picked now
    expect(keys).toEqual([
      `d:${drawings(edit)[0]!.id}/0`,
      `d:${drawings(edit)[0]!.id}/1`,
      `P${drawings(edit)[1]!.id}`,
    ])
  }, 60_000)

  it('pulls a paste inside the page, and pastes on another page and in another document', async () => {
    const { edit } = await startDoc()
    add(edit, pen([[380, 495, 420, 520]]))
    const clip = copySelection(pageOf(edit), pick(edit, [], loopAround(-100, -100, 600, 600)))
    expect(clip.drawings).toHaveLength(1)
    // on page 1, a smaller page: inside it
    run(edit, planPaste(clip, 1, { pw: 300, ph: 400, rot: 0 }))
    const pasted = drawings(edit)[1]!.input as Ink
    expect(pasted.pageIndex).toBe(1)
    const xs = pasted.paths[0]!.filter((_, i) => i % 2 === 0)
    const ys = pasted.paths[0]!.filter((_, i) => i % 2 === 1)
    expect(Math.max(...xs)).toBeLessThanOrEqual(300)
    expect(Math.max(...ys)).toBeLessThanOrEqual(400)
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0)
    // the clipboard outlives the document
    lassoClipboard.set(clip)
    const other = await startDoc(1)
    run(other.edit, planPaste(lassoClipboard.get()!, 0, GEOM))
    expect(drawings(other.edit)).toHaveLength(1)
  }, 60_000)

  it('cuts: the copy, and the picked things gone in one undo step', async () => {
    const { edit } = await startDoc()
    add(edit, pen([[50, 400, 150, 400]]))
    const saved = [savedSquare()]
    const steps = undoSteps(edit)
    const cut = planCut(pageOf(edit, saved), pick(edit, saved, ALL))
    run(edit, cut.plan)
    expect(cut.clip.drawings.map((d) => d.kind).sort()).toEqual(['ink', 'rect'])
    expect(drawings(edit)).toEqual([])
    expect(edit.store.getSnapshot().annotDeletes.map((d) => d.annot.objNum)).toEqual([13])
    expect(undoSteps(edit)).toBe(steps + 1)
  }, 60_000)
})

// ── deleting and replies ────────────────────────────────────────────────────

describe('deleting', () => {
  it('deletes pending and saved things; part of a group leaves the rest as a rewrite', async () => {
    const { edit } = await startDoc()
    add(edit, pen([[50, 400, 150, 400]]))
    const saved = [otherInk(), savedBox(), ourInk()]
    // the first stroke of the group, the pending pen and the saved stroke of ours, not the box
    const sel = pick(edit, saved, loopAround(30, 50, 270, 205))
    expect(sel.boxes).toEqual([])
    run(edit, planDelete(pageOf(edit, saved), sel))
    const s = edit.store.getSnapshot()
    const deleted = s.annotDeletes.map((d) => [d.annot.objNum, d.replaceKey !== undefined])
    expect(deleted.sort()).toEqual([
      [11, true],
      [12, false],
    ])
    expect(s.drawings.map((d) => (d.input as Ink).paths)).toEqual([[[200, 280, 260, 290]]])
  }, 60_000)

  it('moves or deletes a group with replies, and leaves it for other changes', async () => {
    const { edit } = await startDoc()
    const saved = [otherInk({ hasReplies: true })]
    const sel = pick(edit, saved, loopAround(190, 170, 270, 205))
    const resize = planTransform(pageOf(edit, saved), sel, scalingAbout(0, 0, 2, 2))
    expect(resize.refused).toBe(1)
    expect(resize.ops).toEqual([])
    expect(planRestyle(pageOf(edit, saved), sel, { color: [0, 0, 1] }).refused).toBe(1)
    run(edit, planTransform(pageOf(edit, saved), sel, translation(5, 5)))
    expect(edit.store.getSnapshot().annotMoves).toHaveLength(1)
    run(edit, planDelete(pageOf(edit, saved), pick(edit, saved, ALL)))
    const s = edit.store.getSnapshot()
    expect(s.annotMoves).toEqual([])
    expect(s.annotDeletes.map((d) => [savedAnnotKey(d.annot), d.replaceKey])).toEqual([
      ['11:ink', undefined],
    ])
  }, 60_000)

  it('does nothing for an identity drag', async () => {
    const { edit } = await startDoc()
    add(edit, pen([[50, 400, 150, 400]]))
    expect(planTransform(pageOf(edit), pick(edit, [], ALL), IDENTITY).ops).toEqual([])
  }, 60_000)
})

// ── what a rewrite keeps ────────────────────────────────────────────────────

/** Page 0's saved annotations of a written file, as the app reads them. */
async function savedOf(bytes: Uint8Array): Promise<SavedEditableAnnot[]> {
  const [page] = await createInThreadPdfEngine().readSavedAnnots(bytes.slice(), [0])
  return page!.annots
}

/** Every change of the lasso that writes a saved thing again. */
const CHANGES: [string, (page: LassoPage, sel: ReturnType<typeof lassoSelection>) => LassoPlan][] =
  [
    ['color', (p, s) => planRestyle(p, s, { color: [0, 0, 1] })],
    ['width', (p, s) => planRestyle(p, s, { width: () => 4 })],
    ['size', (p, s) => planTransform(p, s, scalingAbout(0, 0, 0.5, 0.5))],
    ['turn', (p, s) => planTransform(p, s, rotationAbout(200, 250, 0.4))],
  ]

describe('what a rewrite keeps', () => {
  it('keeps the head of an arrow this app saved, through every change, copy and save', async () => {
    const first = await startDoc()
    const arrow = {
      kind: 'arrow',
      pageIndex: 0,
      color: [1, 0, 0],
      width: 2,
      from: [50, 300],
      to: [200, 300],
    } as DrawingInput
    add(first.edit, arrow)
    expect(pageOf(first.edit).strokes[0]!.heads).toHaveLength(1)
    expect(await first.edit.services.saveNow()).toBe(true)
    const bytes = first.fake.saved.at(-1)!
    const saved = await savedOf(bytes)
    expect(saved).toHaveLength(1)

    for (const [name, change] of CHANGES) {
      const { edit, fake } = await startDoc(bytes)
      const sel = pick(edit, saved, ALL)
      expect(sel.strokes[0]!.heads, name).toHaveLength(1)
      const keys = run(edit, change(pageOf(edit, saved), sel))
      expect(drawings(edit)[0]!.input.kind, name).toBe('arrow')
      // what replaced it is picked, and shows its head
      const next = lassoSelection(pageOf(edit, saved), new Set(keys))
      expect(next.strokes[0]!.heads, name).toHaveLength(1)
      expect(await edit.services.saveNow()).toBe(true)
      const [again] = await savedOf(fake.saved.at(-1)!)
      expect((again as SavedShapeRead).lineEndings, name).toEqual(['None', 'OpenArrow'])
    }

    const { edit } = await startDoc(bytes)
    const cut = planCut(pageOf(edit, saved), pick(edit, saved, ALL))
    expect(cut.clip.drawings).toMatchObject([{ kind: 'arrow', from: [50, 300], to: [200, 300] }])
    run(edit, planPaste(cut.clip, 0, GEOM))
    expect(drawings(edit)[0]!.input.kind).toBe('arrow')
  }, 120_000)

  it('turns round an arrow with its head at the start only', async () => {
    const { edit } = await startDoc()
    const line: SavedShapeRead = {
      ...savedSquare(),
      type: 'line',
      points: [50, 100, 150, 160],
      lineEndings: ['ClosedArrow', 'None'],
    }
    const clip = copySelection(pageOf(edit, [line]), pick(edit, [line], ALL))
    expect(clip.drawings).toMatchObject([{ kind: 'arrow', from: [150, 160], to: [50, 100] }])
  }, 60_000)

  it('keeps the kind and the label of a measuring line, with the number of its new length', async () => {
    const first = await startDoc()
    add(first.edit, {
      kind: 'measure',
      pageIndex: 0,
      color: [1, 0, 0],
      width: 1,
      from: [50, 300],
      to: [200, 300],
      label: '7.1 (cm)',
    })
    expect(await first.edit.services.saveNow()).toBe(true)
    const bytes = first.fake.saved.at(-1)!
    const saved = await savedOf(bytes)
    expect(saved).toMatchObject([{ type: 'line', contents: '7.1 (cm)', measure: true }])

    for (const [name, change] of CHANGES) {
      const { edit, fake } = await startDoc(bytes)
      const keys = run(edit, change(pageOf(edit, saved), pick(edit, saved, ALL)))
      const label = name === 'size' ? '3.55 (cm)' : '7.1 (cm)'
      expect(drawings(edit)[0]!.input, name).toMatchObject({ kind: 'measure', label })
      // still picked, so another change can follow
      expect(lassoSelection(pageOf(edit, saved), new Set(keys)).strokes, name).toHaveLength(1)
      expect(await edit.services.saveNow()).toBe(true)
      expect(await savedOf(fake.saved.at(-1)!), name).toMatchObject([
        { type: 'line', contents: label, measure: true },
      ])
    }
    const { edit } = await startDoc(bytes)
    const clip = copySelection(pageOf(edit, saved), pick(edit, saved, ALL))
    run(edit, planPaste(clip, 1, GEOM))
    expect(drawings(edit)[0]!.input).toMatchObject({
      kind: 'measure',
      label: '7.1 (cm)',
      pageIndex: 1,
      from: [50, 300],
    })
  }, 120_000)

  it('works out the number of a measuring line at every resize', async () => {
    const first = await startDoc()
    // 141.42 pt at 100 pt/m
    add(first.edit, {
      kind: 'measure',
      pageIndex: 0,
      color: [1, 0, 0],
      width: 1,
      from: [150, 250],
      to: [250, 350],
      label: '1.41 m',
    })
    expect(await first.edit.services.saveNow()).toBe(true)
    const bytes = first.fake.saved.at(-1)!
    const saved = await savedOf(bytes)

    const { edit, fake } = await startDoc(bytes)
    const label = () => (drawings(edit)[0]!.input as { label: string }).label
    let picked = pick(edit, saved, ALL)
    const change = (m: Affine) => {
      const keys = run(edit, planTransform(pageOf(edit, saved), picked, m))
      picked = lassoSelection(pageOf(edit, saved), new Set(keys))
    }
    // however small it was meanwhile, it grows back at the same scale
    change(scalingAbout(100, 100, 0.001, 0.001))
    expect(label()).toBe('0.00 m')
    change(scalingAbout(100, 100, 2000, 2000))
    expect(label()).toBe('2.82 m')
    act(() => edit.services.undo())
    expect(label()).toBe('0.00 m')
    act(() => edit.services.redo())
    change(translation(5, -5))
    change(rotationAbout(200, 200, 0.4))
    expect(label()).toBe('2.82 m')
    expect(await edit.services.saveNow()).toBe(true)
    expect(await savedOf(fake.saved.at(-1)!)).toMatchObject([{ contents: '2.82 m', measure: true }])
  }, 120_000)

  it('counts the length along the line on a turned page, whichever side is dragged', async () => {
    const line: SavedShapeRead = {
      ...savedSquare(),
      type: 'line',
      points: [50, 300, 200, 300],
      contents: '1.50 m',
      measure: true,
    }
    for (const [rot, x, y, label] of [
      [0, 2, 1, '3.00 m'],
      [0, 1, 2, '1.50 m'],
      [90, 2, 1, '1.50 m'],
      [90, 1, 2, '3.00 m'],
    ] as const) {
      const { edit } = await startDoc()
      const page = { ...pageOf(edit, [line]), geom: { ...GEOM, rot } }
      const plan = planTransform(page, pick(edit, [line], ALL), scalingAbout(0, 0, x, y))
      expect(plan.ops, `${rot} ${x} ${y}`).toMatchObject([
        { drawings: [{ kind: 'measure', label }] },
      ])
    }
  }, 60_000)

  it('keeps the scale of a resized measuring line pasted on a page with larger units', async () => {
    const { edit } = await startDoc(2)
    add(edit, {
      kind: 'measure',
      pageIndex: 0,
      color: [1, 0, 0],
      width: 1,
      from: [100, 300],
      to: [200, 300],
      label: '2.00 m',
    })
    run(edit, planTransform(pageOf(edit), pick(edit, [], ALL), scalingAbout(0, 0, 0.5, 0.5)))
    const cut = planCut(pageOf(edit), pick(edit, [], ALL))
    run(edit, cut.plan)
    const geom = { pw: 200, ph: 250, rot: 0, userUnit: 2 }
    run(edit, planPaste(cut.clip, 1, geom))
    expect(drawings(edit)[0]!.input).toMatchObject({ label: '1.00 m' })
    const page = { ...pageOf(edit, [], 1), geom }
    const sel = lassoSelection(page, new Set(pickLasso(page, ALL)))
    run(edit, planTransform(page, sel, scalingAbout(0, 0, 2, 2)))
    expect(drawings(edit)[0]!.input).toMatchObject({ label: '2.00 m' })
  }, 60_000)

  it.each(['킬로미터', '한칸', 'm (a)', 'a\\b', '㎞'])(
    'follows the length of a line measured in %s through the file',
    async (unit) => {
      const first = await startDoc()
      add(first.edit, {
        kind: 'measure',
        pageIndex: 0,
        color: [1, 0, 0],
        width: 1,
        from: [50, 300],
        to: [250, 300],
        label: `2.00 ${unit}`,
      })
      let { edit, fake } = first
      for (const now of ['1.00', '0.50']) {
        expect(await edit.services.saveNow()).toBe(true)
        const bytes = fake.saved.at(-1)!
        const saved = await savedOf(bytes)
        ;({ edit, fake } = await startDoc(bytes))
        const half = scalingAbout(0, 0, 0.5, 0.5)
        run(edit, planTransform(pageOf(edit, saved), pick(edit, saved, ALL), half))
        const label = `${now} ${unit}`
        expect(drawings(edit)[0]!.input).toMatchObject({ kind: 'measure', label })
      }
    },
    60_000,
  )

  it('leaves a measuring line’s label that says no length as it is', async () => {
    const { edit } = await startDoc()
    add(edit, {
      kind: 'measure',
      pageIndex: 0,
      color: [1, 0, 0],
      width: 1,
      from: [50, 300],
      to: [200, 300],
      label: 'gap A',
    })
    run(edit, planTransform(pageOf(edit), pick(edit, [], ALL), scalingAbout(0, 0, 0.5, 0.5)))
    expect(drawings(edit)[0]!.input).toMatchObject({ kind: 'measure', label: 'gap A' })
  }, 60_000)

  it('keeps somebody’s comment on the drawing and never puts it on a copy', async () => {
    const pdf = await PDFDocument.load(await textPdf(1))
    const comment = 'Please check this figure'
    const square = pdf.context.obj({
      Type: 'Annot',
      Subtype: 'Square',
      Rect: [49, 99, 151, 161],
      C: [0, 0, 0],
      BS: { W: 2 },
      F: 4,
    })
    square.set(PDFName.of('Contents'), PDFString.of(comment))
    const line = pdf.context.obj({
      Type: 'Annot',
      Subtype: 'Line',
      Rect: [198, 98, 302, 102],
      L: [200, 100, 300, 100],
      C: [0, 0, 0],
      F: 4,
    })
    line.set(PDFName.of('Contents'), PDFString.of(comment))
    pdf
      .getPage(0)
      .node.set(
        PDFName.of('Annots'),
        pdf.context.obj([pdf.context.register(square), pdf.context.register(line)]),
      )
    const { edit, fake } = await startDoc(await pdf.save({ useObjectStreams: false }))
    const saved = await savedOf(edit.getModel().originalBytes)
    expect(saved).toHaveLength(2)
    const sel = pick(edit, saved, ALL)
    const clip = copySelection(pageOf(edit, saved), sel)
    expect(JSON.stringify(clip.drawings)).not.toContain(comment)
    // somebody's comment is not a measuring line's label
    expect(clip.drawings.map((d) => d.kind)).toEqual(['rect', 'line'])
    run(edit, planRestyle(pageOf(edit, saved), sel, { color: [0, 0, 1] }))
    run(edit, planPaste(clip, 0, GEOM))
    expect(await edit.services.saveNow()).toBe(true)
    const after = (await savedOf(fake.saved.at(-1)!)) as SavedShapeRead[]
    const blue = (a: SavedShapeRead) => a.color![2] === 1
    expect(after.filter(blue).map((a) => a.contents)).toEqual([comment, comment])
    expect(after.filter((a) => !blue(a)).map((a) => a.contents)).toEqual([undefined, undefined])
  }, 60_000)

  it('keeps another app’s see-through strokes see-through', async () => {
    const { edit } = await startDoc()
    // a freehand highlight of an app that writes /CA but no /IT
    const marks = otherInk({ width: 14, color: [1, 1, 0], opacity: 0.4 })
    const sel = pick(edit, [marks], loopAround(190, 170, 270, 205))
    expect(copySelection(pageOf(edit, [marks]), sel).drawings).toMatchObject([
      { tool: 'highlighter' },
    ])
    run(edit, planRestyle(pageOf(edit, [marks]), sel, { color: [0, 1, 0] }))
    expect(drawings(edit).map((d) => (d.input as Ink).tool)).toEqual(['highlighter', 'highlighter'])
  }, 60_000)
})

// ── the tool on the page ────────────────────────────────────────────────────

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

function pointer(el: Element, type: string, id: number, kind: string, x: number, y: number) {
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
        button: type === 'pointermove' ? -1 : 0,
        buttons: type === 'pointerup' ? 0 : 1,
      }),
    )
  })
}

async function settle() {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5))
    })
  }
}

describe('the lasso on the page', () => {
  it('picks with a pen loop, drags the frame, and deletes from the menu', async () => {
    const { doc, edit } = await startDoc(1)
    mountWorkspace(doc)
    add(edit, pen([[50, 400, 150, 400]]))
    click('pdf-tool-lasso')
    await settle()
    const layer = q('pdf-ink-lasso-layer-0')!
    expect(layer).not.toBeNull()
    // a pen loop around the whole page
    const loop: [number, number][] = [
      [-5, -5],
      [2000, -5],
      [2000, 2000],
      [-5, 2000],
      [-5, -5],
    ]
    pointer(layer, 'pointerdown', 1, 'pen', ...loop[0]!)
    for (const p of loop.slice(1)) pointer(layer, 'pointermove', 1, 'pen', ...p)
    pointer(layer, 'pointerup', 1, 'pen', ...loop.at(-1)!)
    expect(q('pdf-ink-lasso-frame-0')).not.toBeNull()
    expect(q('pdf-ink-lasso-menu')).not.toBeNull()
    // a pen stroke and no text box: the rotate handle shows; nothing to paste yet
    expect(q('pdf-ink-lasso-rotate-0')).not.toBeNull()
    expect(q('pdf-ink-lasso-paste')).toBeNull()

    // a finger drags the frame to the right
    const body = q('pdf-ink-lasso-body-0')!
    pointer(body, 'pointerdown', 2, 'touch', 100, 100)
    pointer(layer, 'pointermove', 2, 'touch', 160, 100)
    pointer(layer, 'pointerup', 2, 'touch', 160, 100)
    const moved = drawings(edit)[0]!.input as Ink
    expect(moved.paths[0]![0]).toBeGreaterThan(50)
    expect(moved.paths[0]![1]).toBeCloseTo(400)

    click('pdf-ink-lasso-copy')
    expect(q('pdf-ink-lasso-paste')).not.toBeNull()
    click('pdf-ink-lasso-delete')
    expect(drawings(edit)).toEqual([])
    expect(q('pdf-ink-lasso-frame-0')).toBeNull()
    act(() => void edit.store.undo())
    expect(drawings(edit)).toHaveLength(1)

    // a tap with nothing picked offers [Paste] there
    pointer(layer, 'pointerdown', 3, 'pen', 30, 30)
    pointer(layer, 'pointerup', 3, 'pen', 30, 30)
    expect(q('pdf-ink-lasso-frame-0')).toBeNull()
    click('pdf-ink-lasso-paste')
    expect(drawings(edit)).toHaveLength(2)
    expect(q('pdf-ink-lasso-frame-0')).not.toBeNull()
  }, 60_000)

  it('keeps the clipboard when a cut is refused', async () => {
    const { doc, edit } = await startDoc(1)
    mountWorkspace(doc)
    add(edit, pen([[50, 400, 150, 400]]))
    click('pdf-tool-lasso')
    await settle()
    const layer = q('pdf-ink-lasso-layer-0')!
    const loop: [number, number][] = [
      [-5, -5],
      [2000, -5],
      [2000, 2000],
      [-5, 2000],
      [-5, -5],
    ]
    pointer(layer, 'pointerdown', 1, 'pen', ...loop[0]!)
    for (const p of loop.slice(1)) pointer(layer, 'pointermove', 1, 'pen', ...p)
    pointer(layer, 'pointerup', 1, 'pen', ...loop.at(-1)!)
    expect(q('pdf-ink-lasso-menu')).not.toBeNull()
    vi.spyOn(edit.services, 'dispatch').mockReturnValue({
      failures: [{ index: 0, error: 'locked' }],
    } as never)
    click('pdf-ink-lasso-cut')
    expect(drawings(edit)).toHaveLength(1)
    expect(lassoClipboard.get()).toBeNull()
  }, 60_000)

  it('says by the bar what the lasso does until something is picked (no toast)', async () => {
    const { doc, edit, fake } = await startDoc(1)
    mountWorkspace(doc)
    add(edit, pen([[50, 400, 150, 400]]))
    expect(q('pdf-ink-hint')).toBeNull()
    click('pdf-tool-lasso')
    await settle()
    const hint = q('pdf-ink-hint')!
    expect(hint.textContent).toBe(translateMobile('ko', 'pdfInkLassoHint'))
    // a quiet line in the bar's dock, not a toast
    expect(hint.closest('[data-testid="pdf-ink-dock"]')).not.toBeNull()
    expect(fake.toasts).not.toContain(translateMobile('ko', 'pdfInkLassoHint'))

    const layer = q('pdf-ink-lasso-layer-0')!
    const loop: [number, number][] = [
      [-5, -5],
      [2000, -5],
      [2000, 2000],
      [-5, 2000],
      [-5, -5],
    ]
    pointer(layer, 'pointerdown', 1, 'pen', ...loop[0]!)
    for (const p of loop.slice(1)) pointer(layer, 'pointermove', 1, 'pen', ...p)
    pointer(layer, 'pointerup', 1, 'pen', ...loop.at(-1)!)
    expect(q('pdf-ink-lasso-frame-0')).not.toBeNull()
    // something is picked: the hint goes
    expect(q('pdf-ink-hint')).toBeNull()
    click('pdf-ink-lasso-delete')
    expect(q('pdf-ink-hint')).not.toBeNull()
    // another tool: no lasso hint
    click('pdf-tool-eraser')
    expect(q('pdf-ink-hint')).toBeNull()
  }, 60_000)

  /** A pen loop around the whole page. */
  function loopAll(layer: Element, id: number) {
    const loop: [number, number][] = [
      [-5, -5],
      [2000, -5],
      [2000, 2000],
      [-5, 2000],
      [-5, -5],
    ]
    pointer(layer, 'pointerdown', id, 'pen', ...loop[0]!)
    for (const p of loop.slice(1)) pointer(layer, 'pointermove', id, 'pen', ...p)
    pointer(layer, 'pointerup', id, 'pen', ...loop.at(-1)!)
  }

  /** Two strokes, the one at PDF y = 300 written first; both picked. */
  async function startPicked() {
    const { doc, edit } = await startDoc(2)
    mountWorkspace(doc)
    add(edit, pen([[50, 300, 150, 300]]))
    add(edit, pen([[50, 400, 150, 400]]))
    click('pdf-tool-lasso')
    await settle()
    const layer = q('pdf-ink-lasso-layer-0')!
    loopAll(layer, 1)
    const ys = () => drawings(edit).map((d) => (d.input as Ink).paths[0]![1])
    // fingers right after the pen would be a palm, not an undo tap
    await act(async () => {
      await new Promise((r) => setTimeout(r, DEFAULT_FINGER_TAP_OPTIONS.palmGuardMs + 20))
    })
    return { edit, layer, body: q('pdf-ink-lasso-body-0')!, ys }
  }

  it.each([
    ['the finger on the frame lifts first', [2, 3], 'pdf-ink-lasso-layer-0'],
    ['the finger on the frame lifts last', [3, 2], 'pdf-ink-lasso-layer-0'],
    ['the other finger is on the next page', [3, 2], 'pdf-ink-lasso-layer-1'],
  ])(
    'undoes with a two-finger tap that touches the frame: %s',
    async (_name, order, on) => {
      const { edit, layer, body, ys } = await startPicked()
      const other = q(on)!
      pointer(body, 'pointerdown', 2, 'touch', 100, 100)
      pointer(other, 'pointerdown', 3, 'touch', 200, 300)
      pointer(layer, 'pointermove', 2, 'touch', 101, 103)
      for (const id of order)
        if (id === 2) pointer(layer, 'pointerup', 2, 'touch', 101, 103)
        else pointer(other, 'pointerup', 3, 'touch', 200, 300)
      expect(ys()).toEqual([300])
      expect(edit.services.canRedo()).toBe(true)
      act(() => void edit.services.redo())
      expect(ys()).toEqual([300, 400])
    },
    60_000,
  )

  it('drops a frame drag when a second finger lands, and starts none with that finger', async () => {
    const { edit, layer, body, ys } = await startPicked()
    const steps = undoSteps(edit)
    pointer(body, 'pointerdown', 2, 'touch', 100, 100)
    pointer(layer, 'pointermove', 2, 'touch', 100, 160)
    expect(layer.querySelector('.m-pdf-lasso-ghost')).not.toBeNull()
    pointer(body, 'pointerdown', 3, 'touch', 120, 100)
    expect(layer.querySelector('.m-pdf-lasso-ghost')).toBeNull()
    for (const id of [2, 3]) pointer(layer, 'pointermove', id, 'touch', 100, 220)
    for (const id of [2, 3]) pointer(layer, 'pointerup', id, 'touch', 100, 220)
    expect(undoSteps(edit)).toBe(steps)
    expect(ys()).toEqual([300, 400])
  }, 60_000)

  it('moves the frame by a hair with a pen, not with a finger’s tremble', async () => {
    const { edit, layer, body, ys } = await startPicked()
    const steps = undoSteps(edit)
    pointer(body, 'pointerdown', 2, 'touch', 100, 100)
    pointer(layer, 'pointermove', 2, 'touch', 104, 103)
    pointer(layer, 'pointerup', 2, 'touch', 104, 103)
    expect(undoSteps(edit)).toBe(steps)
    pointer(body, 'pointerdown', 4, 'pen', 100, 100)
    pointer(layer, 'pointermove', 4, 'pen', 100, 104)
    pointer(layer, 'pointerup', 4, 'pen', 100, 104)
    expect(undoSteps(edit)).toBe(steps + 1)
    expect(ys()[0]).toBeLessThan(300)
    // a finger that went out and came back a little way means the small move
    pointer(q('pdf-ink-lasso-body-0')!, 'pointerdown', 5, 'touch', 100, 100)
    pointer(layer, 'pointermove', 5, 'touch', 100, 130)
    pointer(layer, 'pointermove', 5, 'touch', 100, 104)
    pointer(layer, 'pointerup', 5, 'touch', 100, 104)
    expect(undoSteps(edit)).toBe(steps + 2)
  }, 60_000)

  it('gives the frame to a pen that lands while a palm is dragging it', async () => {
    const { layer, body, ys } = await startPicked()
    pointer(body, 'pointerdown', 2, 'touch', 100, 100)
    pointer(layer, 'pointermove', 2, 'touch', 100, 200)
    pointer(q('pdf-ink-lasso-body-0')!, 'pointerdown', 4, 'pen', 90, 100)
    pointer(layer, 'pointermove', 4, 'pen', 90, 80)
    pointer(layer, 'pointerup', 2, 'touch', 100, 200)
    expect(ys()).toEqual([300, 400])
    pointer(layer, 'pointerup', 4, 'pen', 90, 80)
    expect(ys()[0]).toBeGreaterThan(300)
  }, 60_000)

  /** Size and number of text lines of page 0's text boxes as written, and where they lie. */
  async function writtenBoxes(bytes: Uint8Array) {
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false })
    const annots = pdf.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray)
    const numbers = (a: PDFArray) => a.asArray().map((n) => (n as PDFNumber).asNumber())
    return annots
      .asArray()
      .map((ref) => pdf.context.lookup(ref, PDFDict))
      .filter((a) => String(a.get(PDFName.of('Subtype'))) === '/FreeText')
      .map((a) => {
        const look = a
          .lookup(PDFName.of('AP'), PDFDict)
          .lookup(PDFName.of('N'), PDFStream) as PDFRawStream
        const [x0, y0, x1, y1] = numbers(look.dict.lookup(PDFName.of('BBox'), PDFArray))
        const text = Buffer.from(decodePDFRawStream(look).decode()).toString('latin1')
        return {
          size: { w: x1! - x0!, h: y1! - y0!, lines: text.match(/ Tj/g)!.length },
          rect: numbers(a.lookup(PDFName.of('Rect'), PDFArray)),
        }
      })
  }

  const ONE_LINE = { w: 200, h: 24, lines: 1 }
  const turnPage = (edit: Edit, dir: number) =>
    act(() => void edit.services.dispatch([{ op: 'rotatePages', pages: [0], dir }]))
  const saveNow = (edit: Edit) =>
    act(async () => void expect(await edit.services.saveNow()).toBe(true))

  /** A file with one box of one line, 200 × 24, its page turned by `turn` before it was typed. */
  async function boxFile(rect: number[], turn = 0): Promise<Uint8Array> {
    const { edit, fake } = await startDoc(1)
    if (turn) turnPage(edit, turn)
    add(edit, {
      kind: 'freetext',
      pageIndex: 0,
      rect,
      text: 'Meeting notes for today',
      fontSize: 12,
      color: [0, 0, 0],
      bold: false,
      font: 'arial',
    } as DrawingInput)
    await saveNow(edit)
    const bytes = fake.saved.at(-1)!
    expect(await writtenBoxes(bytes)).toEqual([{ size: ONE_LINE, rect }])
    return bytes
  }

  /** The same file with its page turned and saved. */
  async function turnedFile(bytes: Uint8Array, dir: number): Promise<Uint8Array> {
    const { edit, fake } = await startDoc(bytes)
    turnPage(edit, dir)
    await saveNow(edit)
    return fake.saved.at(-1)!
  }

  /**
   * The same box as another app writes it: no style of ours, and no /Matrix or /Rotate. With
   * `turn` as pdf.js types it on a page turned so: turned inside the stream, a /Matrix that only
   * shifts, and the turn in /Rotate.
   */
  async function otherAppFile(rect: number[], turn?: 90 | 270): Promise<Uint8Array> {
    const pdf = await PDFDocument.load(await textPdf(1))
    if (turn) pdf.getPage(0).setRotation(degrees(turn))
    const text = 'BT /Helv 12 Tf 2 8 Td (Meeting notes for today) Tj ET'
    const [x0, y0, x1, y1] = rect as [number, number, number, number]
    const cm = turn === 90 ? `0 1 -1 0 ${x1} ${y0}` : `0 -1 1 0 ${x0} ${y1}`
    const look = pdf.context.stream(turn ? `${cm} cm ${text}` : text, {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: turn ? rect : [0, 0, 200, 24],
      ...(turn ? { Matrix: [1, 0, 0, 1, -x0, -y0] } : {}),
    })
    const box = pdf.context.obj({
      Type: 'Annot',
      Subtype: 'FreeText',
      Rect: rect,
      F: 4,
      ...(turn ? { Rotate: turn } : {}),
      AP: { N: pdf.context.register(look) },
    })
    box.set(PDFName.of('Contents'), PDFString.of('Meeting notes for today'))
    box.set(PDFName.of('DA'), PDFString.of('/Helv 12 Tf 0 0 0 rg'))
    pdf.getPage(0).node.addAnnot(pdf.context.register(box))
    return pdf.save({ useObjectStreams: false })
  }

  /** The file open with everything on page 0 picked, after `turns` (each saved with 'save'). */
  async function pickAll(bytes: Uint8Array, turns: readonly (number | 'save')[]) {
    const { doc, edit, fake } = await startDoc(bytes)
    mountWorkspace(doc)
    for (const turn of turns) {
      if (turn === 'save') await saveNow(edit)
      else turnPage(edit, turn)
    }
    click('pdf-tool-lasso')
    await settle()
    const layer = q('pdf-ink-lasso-layer-0')!
    loopAll(layer, 1)
    return {
      /** Drags the corner handle and saves. */
      resize: (dx: number, dy: number) => {
        const corner = q('pdf-ink-lasso-handle-1-1')!
        const at = corner.querySelector('circle')!
        const [x, y] = [Number(at.getAttribute('cx')), Number(at.getAttribute('cy'))]
        pointer(corner, 'pointerdown', 4, 'pen', x, y)
        pointer(layer, 'pointermove', 4, 'pen', x + dx, y + dy)
        pointer(layer, 'pointerup', 4, 'pen', x + dx, y + dy)
      },
      written: async () => {
        await saveNow(edit)
        const boxes = await writtenBoxes(fake.saved.at(-1)!)
        for (const { root, host } of roots.splice(0)) {
          act(() => root.unmount())
          host.remove()
        }
        return boxes
      },
    }
  }

  const ON_PAGE = [100, 300, 300, 324]
  it.each<[string, () => Promise<Uint8Array>, (number | 'save')[]]>([
    ['turned but not saved', () => boxFile(ON_PAGE), [90]],
    ['turned and saved', async () => turnedFile(await boxFile(ON_PAGE), 90), []],
    ['turned and saved in this session', () => boxFile(ON_PAGE), [90, 'save']],
    ['turned back after that save', async () => turnedFile(await boxFile(ON_PAGE), 90), [-90]],
    ['turned before the box was typed', () => boxFile([150, 100, 174, 300], 90), []],
    ['turned by half', () => boxFile(ON_PAGE), [180]],
    ['turned under another app’s box', () => otherAppFile(ON_PAGE), [90]],
    ['turned and saved under one', async () => turnedFile(await otherAppFile(ON_PAGE), 90), []],
    ['turned before pdf.js typed it', () => otherAppFile([150, 100, 174, 300], 90), []],
    ['turned the other way before that', () => otherAppFile([150, 100, 174, 300], 270), []],
    ['turned back after pdf.js typed it', () => otherAppFile([150, 100, 174, 300], 90), [-90]],
  ])(
    'keeps the lines of a saved text box on a page %s',
    async (_name, file, turns) => {
      const bytes = await file()
      const color = await pickAll(bytes, turns)
      click('pdf-ink-lasso-color')
      act(() =>
        document.querySelector<HTMLElement>('[data-testid^="pdf-ink-lasso-color-"]')!.click(),
      )
      expect((await color.written()).map((b) => b.size)).toEqual([ONE_LINE])

      const copy = await pickAll(bytes, turns)
      click('pdf-ink-lasso-copy')
      click('pdf-ink-lasso-paste')
      // the one copied stays as it was written
      const [original] = await writtenBoxes(bytes)
      expect((await copy.written()).map((b) => b.size)).toEqual([original!.size, ONE_LINE])

      const size = await pickAll(bytes, turns)
      size.resize(20, 40)
      const [resized] = await size.written()
      expect(resized!.size.lines).toBe(1)
      expect(resized!.size.w).toBeGreaterThan(200)
    },
    120_000,
  )

  it('keeps a text box it writes upright on the page when it is made larger', async () => {
    // on the turned page a narrow strip near the left edge; its lines reach further left
    const bytes = await boxFile([60, 40, 260, 64])
    const saved = await turnedFile(bytes, 90)
    for (const [file, turns] of [
      [bytes, [90]],
      [saved, []],
    ] as const) {
      const size = await pickAll(file, turns)
      size.resize(15, 100)
      const [{ rect, size: made }] = (await size.written()) as [
        Awaited<ReturnType<typeof writtenBoxes>>[0],
      ]
      expect(made.w).toBeGreaterThan(250)
      // the page's own y axis runs to the right there
      expect(rect[1]).toBeGreaterThanOrEqual(0)
      expect(rect[3]).toBeLessThanOrEqual(500)
    }
  }, 120_000)

  /** A document with one saved square whose read is held back until `release()`. */
  async function startHeld() {
    const first = await startDoc(1)
    add(first.edit, {
      kind: 'rect',
      pageIndex: 0,
      color: [0, 0, 0],
      width: 2,
      rect: [50, 100, 150, 160],
    })
    expect(await first.edit.services.saveNow()).toBe(true)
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
    const { doc, edit } = await startDoc(first.fake.saved.at(-1)!)
    mountWorkspace(doc)
    click('pdf-tool-lasso')
    await settle()
    return { edit, release: () => release(), layer: q('pdf-ink-lasso-layer-0')! }
  }

  it('picks with a loop drawn before the saved strokes were read, once they are', async () => {
    const { edit, release, layer } = await startHeld()
    loopAll(layer, 1)
    expect(q('pdf-ink-lasso-frame-0')).toBeNull()
    release()
    await settle()
    expect(q('pdf-ink-lasso-frame-0')).not.toBeNull()
    click('pdf-ink-lasso-delete')
    expect(edit.store.getSnapshot().annotDeletes).toHaveLength(1)
  }, 60_000)

  it('forgets such a loop when the person tapped elsewhere meanwhile', async () => {
    const { release, layer } = await startHeld()
    loopAll(layer, 1)
    pointer(layer, 'pointerdown', 2, 'pen', 30, 30)
    pointer(layer, 'pointerup', 2, 'pen', 30, 30)
    release()
    await settle()
    expect(q('pdf-ink-lasso-frame-0')).toBeNull()
  }, 60_000)

  it('shows the dragged frame stopping at the page’s edge', async () => {
    const { doc, edit } = await startDoc(1)
    mountWorkspace(doc)
    add(edit, pen([[50, 400, 150, 400]]))
    click('pdf-tool-lasso')
    await settle()
    const layer = q('pdf-ink-lasso-layer-0')!
    loopAll(layer, 1)
    const body = q('pdf-ink-lasso-body-0')!
    pointer(body, 'pointerdown', 2, 'touch', 100, 100)
    pointer(layer, 'pointermove', 2, 'touch', 100, 5000)
    const height = Number(layer.getAttribute('height'))
    const ys = [...layer.querySelectorAll('.m-pdf-lasso-ghost')].flatMap((el) =>
      el
        .getAttribute('d')!
        .match(/[\d.-]+ [\d.-]+/g)!
        .map((pt) => Number(pt.split(' ')[1])),
    )
    expect(ys.length).toBeGreaterThan(0)
    expect(Math.max(...ys)).toBeLessThan(height)
    pointer(layer, 'pointerup', 2, 'touch', 100, 5000)
    expect((drawings(edit)[0]!.input as Ink).paths[0]![1]).toBeCloseTo(1)
  }, 60_000)
})
