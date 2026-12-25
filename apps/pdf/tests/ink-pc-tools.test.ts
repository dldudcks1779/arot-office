/**
 * PC ink tools (spec S14, plan T18): the requests the new pen, hand highlighter,
 * eraser and annotation text box send, and the rules they keep (signature and
 * memo-highlight protection, the once-per-document redraw notice, save notices).
 * The pure modules are tested here; the ribbon and the page layer only wire them.
 */
import { describe, expect, it } from 'vitest'
import { runEditOps, type Op, type OpContext } from '../src/renderer/edit-ops'
import { savedAnnotsInUse, type EditSnapshot } from '../src/renderer/edit-state'
import type { LocalDrawing } from '../src/renderer/DrawLayer'
import type { LocalMarkup } from '../src/renderer/annotations'
import type { DrawingInput, SavePdfResult } from '../src/shared/ipc'
import type {
  SavedEditableAnnot,
  SavedInkRead,
  SavedShapeRead,
  SavedFreeTextRead,
} from '../src/shared/saved-annots'
import type { PageGeom } from '../src/shared/page-geom'
import {
  buildInkStroke,
  heldAtEnd,
  inkOutlineFromWidths,
  reportsPressure,
  type PenSample,
} from '../src/renderer/ink/ink-stroke'
import { groupInkForSave, recordInkTiming } from '../src/renderer/ink/ink-group'
import { planErase, type EraseContext } from '../src/renderer/ink/ink-erase'
import {
  buildFreeText,
  freeTextBox,
  freeTextBoxWithWidth,
  freeTextLines,
  freeTextViewBox,
  type FreeTextDrawing,
} from '../src/renderer/ink/ink-text'
import {
  editTextBoxOps,
  moveTextBoxOps,
  savedTextStyle,
  textBoxesOnPage,
} from '../src/renderer/ink/ink-textbox'
import { inkSaveNotices, OncePerDocument } from '../src/renderer/ink/ink-notices'
import {
  DEFAULT_INK_PREFS,
  INK_PREFS_KEY,
  loadInkPrefs,
  saveInkPrefs,
} from '../src/renderer/ink/ink-prefs'

const geom: PageGeom = { pw: 600, ph: 800, rot: 0 }

const empty = (): EditSnapshot => ({
  markups: [],
  annotDeletes: [],
  noteEdits: [],
  drawings: [],
  textEdits: [],
  textInserts: [],
  imageEdits: [],
  stampCfg: null,
  formEdits: new Map(),
  formFields: [],
  formWidgetEdits: new Map(),
  blankPages: [],
  rotations: new Map(),
  deleted: new Set(),
  order: null,
  metadata: null,
})

const ctx = (state: EditSnapshot): OpContext => ({
  readOnly: false,
  pageCount: 3,
  deleted: new Set(),
  claimedImages: new Set(),
  savedAnnotsInUse: savedAnnotsInUse(state),
})

let n = 0
const run = (state: EditSnapshot, ops: Op[]) => runEditOps(state, ops, ctx(state), () => `id${++n}`)

/** A left-to-right stroke in view units with the given pressures */
const stroke = (pressures: number[]): PenSample[] =>
  pressures.map((p, i) => ({ x: 100 + i * 6, y: 200 + Math.sin(i / 2) * 3, t: i * 8, p }))

describe('pen strokes', () => {
  it('reads pressure only from a pen that reports it', () => {
    expect(reportsPressure('mouse', [0.5, 0.5])).toBe(false)
    expect(reportsPressure('touch', [0.3, 0.9])).toBe(false)
    expect(reportsPressure('pen', [0.5, 0.5, 0.5])).toBe(false)
    expect(reportsPressure('pen', [0, 0])).toBe(false)
    expect(reportsPressure('pen', [0.2, 0.7])).toBe(true)
  })

  it('writes the fountain pen with per-point widths and a filled outline in PDF space', () => {
    const d = buildInkStroke({
      tool: 'fountain',
      samples: stroke([0.1, 0.3, 0.6, 0.9, 1, 0.8, 0.5, 0.2, 0.1, 0.1]),
      width: 2,
      color: [0.1, 0.1, 0.1],
      geom,
      scale: 1,
      usePressure: true,
    })!
    expect(d.kind).toBe('ink')
    expect(d.tool).toBe('fountain')
    expect(d.paths).toHaveLength(1)
    expect(d.widths).toHaveLength(1)
    expect(d.outlines).toHaveLength(1)
    expect(d.widths![0]!.length * 2).toBe(d.paths[0]!.length)
    expect(new Set(d.widths![0]!.map((w) => w.toFixed(2))).size).toBeGreaterThan(1)
    expect(d.outlines![0]!.length).toBeGreaterThanOrEqual(6)
    // PDF space: y is flipped from the view (page height 800)
    expect(d.paths[0]![1]).toBeGreaterThan(550)
    expect(d.paths[0]![1]).toBeLessThan(620)
    // the request passes the contract's own validation
    const { plan } = run(empty(), [{ op: 'addDrawing', drawing: d }])
    expect(plan.failures).toEqual([])
  })

  it('draws an even fountain line from a mouse (no pressure)', () => {
    const d = buildInkStroke({
      tool: 'fountain',
      samples: stroke([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]),
      width: 2,
      color: [0, 0, 0],
      geom,
      scale: 1,
      usePressure: false,
    })!
    expect(new Set(d.widths![0])).toEqual(new Set([2]))
    expect(d.outlines).toHaveLength(1)
  })

  it('writes the ballpoint and the hand highlighter without widths or outlines', () => {
    const ball = buildInkStroke({
      tool: 'ballpoint',
      samples: stroke([0.2, 0.9, 0.4, 0.6]),
      width: 1.5,
      color: [0.17, 0.4, 1],
      geom,
      scale: 1.5,
      usePressure: true,
    })!
    expect(ball.tool).toBe('ballpoint')
    expect(ball.widths).toBeUndefined()
    expect(ball.outlines).toBeUndefined()
    const hl = buildInkStroke({
      tool: 'highlighter',
      samples: stroke([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]),
      width: 12,
      color: [1, 0.87, 0.35],
      geom,
      scale: 1,
      usePressure: false,
    })!
    expect(hl.tool).toBe('highlighter')
    expect(hl.width).toBe(12)
    expect(hl.widths).toBeUndefined()
    const { plan } = run(empty(), [
      { op: 'addDrawing', drawing: ball },
      { op: 'addDrawing', drawing: hl },
    ])
    expect(plan.failures).toEqual([])
  })

  it('keeps a dot (pen down and up in place) as a stroke', () => {
    const d = buildInkStroke({
      tool: 'ballpoint',
      samples: [{ x: 50, y: 50, t: 0, p: 0.5 }],
      width: 1.5,
      color: [0, 0, 0],
      geom,
      scale: 1,
      usePressure: false,
    })
    expect(d).not.toBeNull()
    expect(d!.paths[0]!.length).toBeGreaterThanOrEqual(2)
  })

  it('straightens a highlighter stroke held still at its end', () => {
    const samples: PenSample[] = [
      ...stroke([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]),
      { x: 142, y: 203, t: 80, p: 0.5 },
    ]
    expect(heldAtEnd(samples, 700)).toBe(true)
    expect(heldAtEnd(samples, 120)).toBe(false)
    const d = buildInkStroke({
      tool: 'highlighter',
      samples,
      width: 12,
      color: [1, 0.87, 0.35],
      geom,
      scale: 1,
      usePressure: false,
      straight: true,
    })!
    expect(d.paths[0]).toHaveLength(4)
  })

  it('maps through the page rotation', () => {
    const d = buildInkStroke({
      tool: 'ballpoint',
      samples: stroke([0.5, 0.5, 0.5]),
      width: 1,
      color: [0, 0, 0],
      geom: { pw: 600, ph: 800, rot: 90 },
      scale: 1,
      usePressure: false,
    })!
    // rot 90: view x → PDF y, view y → PDF x
    expect(d.paths[0]![0]).toBeCloseTo(200, 0)
    expect(d.paths[0]![1]).toBeCloseTo(100, 0)
  })

  it('rebuilds a fountain outline from saved widths', () => {
    const outline = inkOutlineFromWidths([0, 0, 10, 0, 20, 0], [1, 2, 1.2], 2)
    expect(outline.length).toBeGreaterThanOrEqual(6)
    expect(outline.length % 2).toBe(0)
  })
})

describe('grouping strokes for the save', () => {
  const ink = (x: number, tool: 'fountain' | 'ballpoint' = 'ballpoint'): DrawingInput => ({
    kind: 'ink',
    pageIndex: 0,
    color: [0, 0, 0],
    width: 1.5,
    tool,
    paths: [[x, 100, x + 10, 110]],
    ...(tool === 'fountain'
      ? { widths: [[1, 2]], outlines: [[x, 99, x + 10, 109, x + 10, 111, x, 101]] }
      : {}),
  })

  it('puts strokes written one after another with the same pen into one annotation', () => {
    const a = ink(10)
    const b = ink(30)
    const c = ink(50)
    recordInkTiming(a, 0, 100)
    recordInkTiming(b, 300, 400)
    recordInkTiming(c, 9000, 9100) // a long pause starts a new group
    const out = groupInkForSave([a, b, c], () => [600, 800])
    expect(out).toHaveLength(2)
    expect((out[0] as Extract<DrawingInput, { kind: 'ink' }>).paths).toHaveLength(2)
    expect(out[1]).toBe(c)
  })

  it('joins fountain widths and outlines path by path', () => {
    const a = ink(10, 'fountain')
    const b = ink(30, 'fountain')
    recordInkTiming(a, 0, 100)
    recordInkTiming(b, 200, 300)
    const [g] = groupInkForSave([a, b], () => [600, 800]) as Extract<
      DrawingInput,
      { kind: 'ink' }
    >[]
    expect(g!.paths).toHaveLength(2)
    expect(g!.widths).toHaveLength(2)
    expect(g!.outlines).toHaveLength(2)
  })

  it('leaves old-format ink, signatures and rewrites alone (same objects)', () => {
    const legacy: DrawingInput = {
      kind: 'ink',
      pageIndex: 0,
      color: [0, 0, 0],
      width: 1.6,
      paths: [[1, 2, 3, 4]],
    }
    const sig: DrawingInput = { ...legacy, signature: true }
    const rect: DrawingInput = {
      kind: 'rect',
      pageIndex: 0,
      color: [0, 0, 0],
      width: 1,
      rect: [0, 0, 5, 5],
    }
    const input = [legacy, sig, rect]
    const out = groupInkForSave(input, () => [600, 800])
    expect(out).toHaveLength(3)
    out.forEach((d, i) => expect(d).toBe(input[i]))
  })
})

const savedInk = (over: Partial<SavedInkRead> = {}): SavedInkRead => ({
  type: 'ink',
  pageIndex: 0,
  objNum: 12,
  rect: [0, 0, 300, 300],
  hasReplies: false,
  signature: false,
  paths: [
    [10, 10, 100, 10],
    [10, 200, 100, 200],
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

const savedSquare: SavedShapeRead = {
  type: 'square',
  pageIndex: 0,
  objNum: 20,
  rect: [300, 300, 400, 400],
  hasReplies: false,
  signature: false,
  color: [1, 0, 0],
  interiorColor: null,
  width: 1,
  points: [300, 300, 400, 400],
}

const savedBox: SavedFreeTextRead = {
  type: 'freetext',
  pageIndex: 0,
  objNum: 30,
  rect: [0, 500, 200, 560],
  hasReplies: false,
  signature: false,
  text: 'hello',
  ours: null,
  da: { fontSize: 12, color: [0, 0, 0] },
}

const eraseCtx = (over: Partial<EraseContext> = {}): EraseContext => ({
  pageIndex: 0,
  drawings: [],
  markups: [],
  savedAnnots: [],
  savedMarkups: [],
  inUse: new Set(),
  deletedObjNums: new Set(),
  memo: new Set(),
  ...over,
})

/** A short eraser swipe across (x, y) */
const swipe = (x: number, y: number, r = 4) => [x - 3, y, r, x + 3, y, r]

describe('eraser', () => {
  it('removes a pending stroke it touches', () => {
    const d: LocalDrawing = {
      id: 'p1',
      input: {
        kind: 'ink',
        pageIndex: 0,
        color: [0, 0, 0],
        width: 1.5,
        tool: 'ballpoint',
        paths: [[50, 50, 150, 50]],
      },
    }
    const plan = planErase(eraseCtx({ drawings: [d] }), swipe(100, 50))
    expect(plan.ops).toEqual([{ op: 'removeDrawing', id: 'p1' }])
    expect(planErase(eraseCtx({ drawings: [d] }), swipe(100, 300)).ops).toEqual([])
  })

  it('deletes a whole saved annotation when every stroke of it is touched', () => {
    const one = savedInk({ paths: [[10, 10, 100, 10]] })
    const plan = planErase(eraseCtx({ savedAnnots: [one] }), swipe(50, 10))
    expect(plan.ops).toEqual([
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 12, type: 'ink', rect: [0, 0, 300, 300] },
      },
    ])
    const { plan: applied } = run(empty(), plan.ops)
    expect(applied.failures).toEqual([])
  })

  it('rewrites a saved group keeping the untouched strokes, author and date', () => {
    const plan = planErase(eraseCtx({ savedAnnots: [savedInk()] }), swipe(50, 10))
    expect(plan.ops).toHaveLength(1)
    const op = plan.ops[0]!
    expect(op.op).toBe('rewriteSavedAnnot')
    const drawings = op.drawings as Extract<DrawingInput, { kind: 'ink' }>[]
    expect(drawings).toHaveLength(1)
    expect(drawings[0]!.paths).toEqual([[10, 200, 100, 200]])
    expect(drawings[0]!.tool).toBe('ballpoint')
    expect(drawings[0]!.authorRaw).toBe('Kim')
    expect(drawings[0]!.creationDateRaw).toBe("D:20260101000000+09'00'")
    expect(plan.redrawsOthers).toBe(false)
    const { plan: applied, state } = run(empty(), plan.ops)
    expect(applied.failures).toEqual([])
    expect(state.annotDeletes[0]!.replaceKey).toBeDefined()
  })

  it('flags a rewrite of another app’s handwriting for the redraw notice', () => {
    const plan = planErase(eraseCtx({ savedAnnots: [savedInk({ ours: false })] }), swipe(50, 10))
    expect(plan.redrawsOthers).toBe(true)
  })

  it('keeps fountain pressure when rewriting this app’s fountain group', () => {
    const plan = planErase(
      eraseCtx({
        savedAnnots: [
          savedInk({
            tool: 'fountain',
            widths: [
              [1, 2],
              [2, 1],
            ],
          }),
        ],
      }),
      swipe(50, 10),
    )
    const d = (plan.ops[0]!.drawings as Extract<DrawingInput, { kind: 'ink' }>[])[0]!
    expect(d.tool).toBe('fountain')
    expect(d.widths).toEqual([[2, 1]])
    expect(d.outlines).toHaveLength(1)
  })

  it('deletes a group with replies whole instead of rewriting it', () => {
    const plan = planErase(
      eraseCtx({ savedAnnots: [savedInk({ hasReplies: true })] }),
      swipe(50, 10),
    )
    expect(plan.ops.map((o) => o.op)).toEqual(['deleteSavedAnnot'])
  })

  it('never touches a signature', () => {
    const sig = savedInk({ signature: true, paths: [[10, 10, 100, 10]] })
    const pendingSig: LocalDrawing = {
      id: 's1',
      input: {
        kind: 'ink',
        pageIndex: 0,
        color: [0, 0, 0],
        width: 1.6,
        paths: [[10, 10, 100, 10]],
        signature: true,
      },
    }
    const plan = planErase(eraseCtx({ savedAnnots: [sig], drawings: [pendingSig] }), swipe(50, 10))
    expect(plan.ops).toEqual([])
  })

  it('erases saved shapes but not text boxes', () => {
    const plan = planErase(
      eraseCtx({ savedAnnots: [savedSquare, savedBox] }),
      [300, 350, 4, 300, 352, 4, 100, 530, 4, 102, 530, 4],
    )
    expect(plan.ops).toEqual([
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 20, type: 'square', rect: [300, 300, 400, 400] },
      },
    ])
  })

  it('skips a text highlight with a memo and says so', () => {
    const quads = [[10, 720, 200, 720, 10, 700, 200, 700]]
    const plan = planErase(
      eraseCtx({
        savedMarkups: [
          { pageIndex: 0, objNum: 40, type: 'highlight', quads, rect: [10, 700, 200, 720] },
          { pageIndex: 0, objNum: 41, type: 'underline', quads, rect: [10, 700, 200, 720] },
        ],
        memo: new Set(['s:40']),
      }),
      swipe(100, 710),
    )
    expect(plan.skippedMemo).toBe(true)
    expect(plan.ops).toEqual([
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 41, type: 'underline', quads, rect: [10, 700, 200, 720] },
      },
    ])
  })

  it('skips a pending text highlight with a memo, like the mobile eraser', () => {
    const quads = [[10, 720, 200, 720, 10, 700, 200, 700]]
    const marked: LocalMarkup = {
      id: 'm1',
      pageIndex: 0,
      type: 'highlight',
      color: [1, 1, 0],
      quads,
    }
    const plain: LocalMarkup = { ...marked, id: 'm2', type: 'underline' }
    const plan = planErase(
      eraseCtx({ markups: [marked, plain], memo: new Set(['p:m1']) }),
      swipe(100, 710),
    )
    expect(plan.skippedMemo).toBe(true)
    expect(plan.ops).toEqual([{ op: 'removeMarkup', id: 'm2' }])
  })

  it('removes a pending text highlight', () => {
    const m: LocalMarkup = {
      id: 'm1',
      pageIndex: 0,
      type: 'highlight',
      color: [1, 1, 0],
      quads: [[10, 720, 200, 720, 10, 700, 200, 700]],
    }
    expect(planErase(eraseCtx({ markups: [m] }), swipe(100, 710)).ops).toEqual([
      { op: 'removeMarkup', id: 'm1' },
    ])
  })

  it('leaves saved annotations a pending change already holds', () => {
    const plan = planErase(
      eraseCtx({ savedAnnots: [savedInk()], inUse: new Set(['12:ink']) }),
      swipe(50, 10),
    )
    expect(plan.ops).toEqual([])
  })
})

describe('annotation text box', () => {
  it('sizes the box from the text and keeps it upright on a rotated page', () => {
    const box = freeTextBox({
      at: [100, 100],
      lineWidths: [80, 40],
      fontSize: 12,
      geom,
    })
    expect(box[0]).toBeCloseTo(100, 0)
    expect(box[3]).toBeCloseTo(700, 0)
    expect(box[2] - box[0]).toBeGreaterThan(80)
    expect(box[3] - box[1]).toBeGreaterThan(24)
    const rotated = freeTextBox({
      at: [100, 100],
      lineWidths: [80],
      fontSize: 12,
      geom: { pw: 600, ph: 800, rot: 90 },
    })
    expect(rotated[0]).toBeLessThan(rotated[2])
    expect(rotated[1]).toBeLessThan(rotated[3])
  })

  it('builds a freetext drawing the contract accepts', () => {
    const d = buildFreeText({
      pageIndex: 0,
      text: '  안녕하세요\nhello  ',
      rect: [10, 10, 120, 50],
      fontSize: 14,
      color: [0.1, 0.1, 0.1],
      bold: true,
      font: 'arial',
    })!
    expect(d).toMatchObject({ kind: 'freetext', text: '  안녕하세요\nhello', bold: true })
    expect(buildFreeText({ ...d, text: '  \n ' })).toBeNull()
    const { plan } = run(empty(), [{ op: 'addDrawing', drawing: d }])
    expect(plan.failures).toEqual([])
  })
})

describe('notices', () => {
  it('tells the redraw notice once per document', () => {
    const once = new OncePerDocument()
    expect(once.take('a.pdf')).toBe(true)
    expect(once.take('a.pdf')).toBe(false)
    expect(once.take('b.pdf')).toBe(true)
    expect(once.take('a.pdf')).toBe(true)
  })

  it('names the pages of every skipped ink-tool change after a save', () => {
    const t = (key: string, params?: Record<string, string | number>) =>
      `${key}:${params?.pages ?? ''}`
    const result: Extract<SavePdfResult, { ok: true }> = {
      ok: true,
      skippedRewrites: [{ replaceKey: 'k', pageIndex: 2, objNum: 5, reason: 'has-replies' }],
      skippedFreeTexts: [{ drawingIndex: 0, pageIndex: 0, reason: 'undrawable' }],
      skippedPageMargins: [{ marginIndex: 0, pageIndex: 1, reason: 'box-changed' }],
      skippedAnnotMoves: [{ moveIndex: 0, pageIndex: 3, objNum: 7, reason: 'not-found' }],
    }
    // the save's internal reasons (English words) stay out of the translated notice
    expect(inkSaveNotices(result, t)).toEqual([
      'inkRewriteSkipped:3',
      'inkTextBoxSkipped:1',
      'inkMarginSkipped:2',
      'inkMoveSkipped:4',
    ])
    expect(inkSaveNotices({ ok: true }, t)).toEqual([])
  })
})

describe('tool settings', () => {
  it('remembers settings on this device and ignores broken values', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    }
    expect(loadInkPrefs(storage)).toEqual(DEFAULT_INK_PREFS)
    saveInkPrefs({ ...DEFAULT_INK_PREFS, penKind: 'ballpoint', penWidth: 3 }, storage)
    expect(loadInkPrefs(storage).penKind).toBe('ballpoint')
    expect(loadInkPrefs(storage).penWidth).toBe(3)
    store.set(INK_PREFS_KEY, '{"penKind":"crayon","penWidth":99}')
    expect(loadInkPrefs(storage)).toEqual(DEFAULT_INK_PREFS)
  })
})

describe('annotation panel', () => {
  it('lists unsaved annotation text boxes by their first lines', async () => {
    const { pendingFreeTextDrafts } = await import('../src/renderer/ink/ink-panel')
    const t = ((key: string) => key) as unknown as Parameters<typeof pendingFreeTextDrafts>[1]
    const drafts = pendingFreeTextDrafts(
      [
        {
          id: 'f1',
          input: {
            kind: 'freetext',
            pageIndex: 2,
            rect: [10, 10, 100, 60],
            text: 'one\ntwo\nthree',
            fontSize: 12,
            color: [0, 0, 0],
            bold: false,
            font: 'arial',
          },
        },
        {
          id: 'r1',
          input: { kind: 'rect', pageIndex: 0, color: [0, 0, 0], width: 1, rect: [0, 0, 5, 5] },
        },
      ],
      t,
    )
    expect(drafts).toHaveLength(1)
    expect(drafts[0]).toMatchObject({
      key: 'Ff1',
      origin: 'unsaved',
      page: 2,
      text: 'one\ntwo',
      memo: 'one\ntwo\nthree',
    })
  })
})

describe('editing annotation text boxes', () => {
  const ours: SavedFreeTextRead = {
    ...savedBox,
    objNum: 31,
    text: 'saved box',
    ours: { font: 'times', bold: true, fontSize: 16, color: [0.84, 0.16, 0.16] },
    authorRaw: 'Lee',
    creationDateRaw: "D:20260301000000+09'00'",
  }
  const pendingBox: LocalDrawing = {
    id: 'f1',
    input: {
      kind: 'freetext',
      pageIndex: 0,
      rect: [10, 10, 110, 40],
      text: 'pending',
      fontSize: 12,
      color: [0, 0, 0],
      bold: false,
      font: 'arial',
    },
  }

  const items = (state: EditSnapshot, saved: SavedEditableAnnot[] = [savedBox, ours]) =>
    textBoxesOnPage({
      pageIndex: 0,
      drawings: state.drawings,
      savedAnnots: saved,
      annotDeletes: state.annotDeletes,
      annotMoves: state.annotMoves ?? [],
    })

  it('lists pending and saved boxes with the style they are shown in', () => {
    const list = items({ ...empty(), drawings: [pendingBox] })
    expect(list.map((i) => i.key)).toEqual(['Pf1', 'S30', 'S31'])
    expect(list[1]!.style).toEqual({ font: 'arial', fontSize: 12, bold: false, color: [0, 0, 0] })
    expect(list[2]!.style).toEqual(ours.ours)
    expect(savedTextStyle({ ...savedBox, da: { fontSize: null, color: null } }).fontSize).toBe(12)
  })

  it('moves a pending box in place and a saved one with an in-place move', () => {
    let state: EditSnapshot = { ...empty(), drawings: [pendingBox] }
    const [pending, saved] = items(state)
    expect(moveTextBoxOps(pending!, 5, -3)).toEqual([
      { op: 'moveDrawing', id: 'f1', dx: 5, dy: -3 },
    ])
    let r = run(state, moveTextBoxOps(saved!, 5, -3))
    expect(r.plan.failures).toEqual([])
    state = r.state
    expect(state.annotMoves).toHaveLength(1)
    // moved again: the pending move is replaced by the new total
    const moved = items(state).find((i) => i.key === 'S30')!
    expect(moved.rect).toEqual([5, 497, 205, 557])
    expect(moved.drawnByLayer).toBe(true)
    r = run(state, moveTextBoxOps(moved, 1, 1))
    expect(r.plan.failures).toEqual([])
    expect(r.state.annotMoves).toEqual([
      expect.objectContaining({ dx: 6, dy: -2, annot: expect.objectContaining({ objNum: 30 }) }),
    ])
  })

  it('patches a pending box’s text, style and box', () => {
    const state: EditSnapshot = { ...empty(), drawings: [pendingBox] }
    const [pending] = items(state)
    const edit = editTextBoxOps(pending!, {
      text: 'changed\n',
      rect: [10, 0, 80, 40],
      style: { font: 'courier', fontSize: 18, bold: true, color: [0, 0, 1] },
    })
    const { plan, state: next } = run(state, edit.ops)
    expect(plan.failures).toEqual([])
    expect(next.drawings[0]!.input).toMatchObject({
      text: 'changed',
      rect: [10, 0, 80, 40],
      font: 'courier',
      fontSize: 18,
      bold: true,
      color: [0, 0, 1],
    })
  })

  it('rewrites a saved box keeping its author and date, after dropping its pending move', () => {
    let state = run(empty(), moveTextBoxOps(items(empty())[0]!, 0, 10)).state
    const ourItem = items(state).find((i) => i.key === 'S31')!
    const own = editTextBoxOps(ourItem, { text: 'new', rect: [0, 0, 50, 20], style: ourItem.style })
    expect(own.redrawsOthers).toBe(false)
    let r = run(state, own.ops)
    expect(r.plan.failures).toEqual([])
    const box = r.state.drawings[0]!.input as FreeTextDrawing
    expect(box).toMatchObject({ text: 'new', authorRaw: 'Lee', font: 'times' })
    expect(box.creationDateRaw).toBe("D:20260301000000+09'00'")

    const movedOther = items(state).find((i) => i.key === 'S30')!
    const other = editTextBoxOps(movedOther, {
      text: 'hello there',
      rect: movedOther.rect,
      style: movedOther.style,
    })
    expect(other.redrawsOthers).toBe(true)
    expect(other.ops.map((o) => o.op)).toEqual(['clearSavedAnnotMove', 'rewriteSavedAnnot'])
    r = run(state, other.ops)
    expect(r.plan.failures).toEqual([])
    expect(r.state.annotMoves).toEqual([])
    state = r.state
    // the saved box is now held by its rewrite and shows as the pending replacement
    expect(items(state).map((i) => i.key)).toEqual([`P${state.drawings[0]!.id}`, 'S31'])
  })

  it('refuses to rewrite a box with replies and deletes a box whose text is emptied', () => {
    const [, replied] = items(empty(), [
      { ...savedBox, objNum: 33 },
      { ...ours, hasReplies: true },
    ])
    expect(
      editTextBoxOps(replied!, { text: 'x', rect: replied!.rect, style: replied!.style }),
    ).toEqual({ ops: [], redrawsOthers: false, refused: 'has-replies' })
    const [saved] = items(empty())
    expect(
      editTextBoxOps(saved!, { text: '  ', rect: saved!.rect, style: saved!.style }).ops,
    ).toEqual([
      {
        op: 'deleteSavedAnnot',
        annot: {
          pageIndex: 0,
          objNum: 30,
          type: 'freetext',
          rect: [0, 500, 200, 560],
          contents: 'hello',
        },
      },
    ])
  })

  it('lays the text out like the save and sizes the box from a width', () => {
    const measure = (s: string) => s.length * 6
    expect(freeTextLines('aaaa bbbb cccc\n\ndd', 50, measure)).toEqual([
      'aaaa',
      'bbbb',
      'cccc',
      '',
      'dd',
    ])
    const r = freeTextBoxWithWidth({ at: [100, 100], width: 80, lineCount: 3, fontSize: 10, geom })
    expect(r[2] - r[0]).toBeCloseTo(80)
    expect(r[3] - r[1]).toBeCloseTo(3 * 12 + 4)
    expect(r[3]).toBeCloseTo(700)
    const back = freeTextViewBox(r, geom)
    expect(back.x).toBeCloseTo(100)
    expect(back.y).toBeCloseTo(100)
    expect(back.widthPt).toBeCloseTo(80)
  })
})
