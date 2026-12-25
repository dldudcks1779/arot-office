/**
 * Edit ops of the ink-tool contract (spec S13, plan T2): rewriting and moving saved
 * pen/shape/text-box annotations, page margins, note pages and annotation text boxes.
 * Ops without the new fields must leave the snapshot exactly as before, and the AI's
 * op list must not change.
 */
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  BUCKETS,
  planEditOps,
  reduceBucket,
  reduceEditOps,
  runEditOps,
  type Op,
  type OpContext,
} from '../src/renderer/edit-ops'
import {
  drawnAnnotDeleteInput,
  isSavedDrawnAnnot,
  savedAnnotsInUse,
  type EditSnapshot,
  type SavedDrawnAnnot,
} from '../src/renderer/edit-state'
import { callableOpNames, opSignatureIndex, opVocabulary } from '../src/shared/op-docs'
import { freeTextViewBox } from '../src/renderer/ink/ink-text'
import type { DrawingInput } from '../src/shared/ipc'
import { geomDispSize } from '../src/shared/page-geom'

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

const ctx = (over: Partial<OpContext> = {}): OpContext => ({
  readOnly: false,
  pageCount: 3,
  deleted: new Set(),
  claimedImages: new Set(),
  ...over,
})

let n = 0
const newId = () => `id${++n}`
/** Plans against the state's own held saved annotations, as the editors do */
const run = (state: EditSnapshot, ops: Op[], c = ctx()) =>
  runEditOps(state, ops, { savedAnnotsInUse: savedAnnotsInUse(state), ...c }, newId)

const savedInk = (objNum = 12): SavedDrawnAnnot => ({
  pageIndex: 0,
  objNum,
  type: 'ink',
  rect: [10, 10, 60, 40],
})

const pen = (over: Partial<Extract<DrawingInput, { kind: 'ink' }>> = {}): DrawingInput => ({
  kind: 'ink',
  pageIndex: 0,
  color: [0, 0, 0],
  width: 2,
  paths: [[10, 10, 20, 20, 30, 15]],
  ...over,
})

const textBox = (over: Partial<Extract<DrawingInput, { kind: 'freetext' }>> = {}) =>
  ({
    kind: 'freetext',
    pageIndex: 1,
    rect: [50, 50, 200, 90],
    text: '안녕 hello',
    fontSize: 14,
    color: [0.07, 0.07, 0.07],
    bold: false,
    font: 'arial',
    ...over,
  }) as DrawingInput

describe('the AI op list does not change', () => {
  // Recorded on origin/main e390b15bf before the ink ops were added
  it('keeps the callable names, vocabulary and signature index', () => {
    const sha = (s: string) => createHash('sha256').update(s).digest('hex')
    expect(callableOpNames()).toEqual([
      'removeMarkup',
      'setNoteContents',
      'removeTextInsert',
      'setFormValue',
      'addFormField',
      'rotatePages',
      'deletePage',
      'setPageOrder',
      'setMetadata',
    ])
    expect(sha(opSignatureIndex())).toBe(
      '41908feda3498b033134c7a85a7e961291dcbe6ed40bcbffb8d854208770b57c',
    )
    expect(sha(opVocabulary())).toBe(
      '1aa40144215e9103da6d81fbb83a6ff21cfa098694cd4c5fade7ab8c98485f6b',
    )
  })
})

describe('ops without the new fields keep their old results', () => {
  it('insertBlankPage without paper writes no paper key', () => {
    const { state } = run(empty(), [
      { op: 'insertBlankPage', after: 0, pageIndex: 3, width: 100, height: 200 },
    ])
    expect(state.blankPages[0]!.input).toEqual({ pageIndex: 3, width: 100, height: 200 })
    expect('paper' in state.blankPages[0]!.input).toBe(false)
  })

  it('moveDrawing of a plain ink adds no outlines key', () => {
    const base = run(empty(), [{ op: 'addDrawing', id: 'p', drawing: pen() }]).state
    const moved = run(base, [{ op: 'moveDrawing', id: 'p', dx: 5, dy: -5 }]).state
    expect(moved.drawings[0]!.input).toEqual(pen({ paths: [[15, 5, 25, 15, 35, 10]] }))
  })

  it('deleteSavedAnnot of a markup adds no move bucket', () => {
    const { state } = run(empty(), [
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 4, type: 'highlight', quads: [], rect: [0, 0, 1, 1] },
      },
    ])
    expect('annotMoves' in state).toBe(false)
    expect('margins' in state).toBe(false)
  })

  it('a pending markup or note delete is not a drawn delete', () => {
    const { state } = run(empty(), [
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 4, type: 'highlight', quads: [], rect: [0, 0, 1, 1] },
      },
    ])
    expect(drawnAnnotDeleteInput(state.annotDeletes[0]!)).toBeNull()
  })
})

describe('new-format ink and text boxes', () => {
  it('adds a fountain pen stroke with widths and outlines', () => {
    const d = pen({
      tool: 'fountain',
      widths: [[1, 2, 1.5]],
      outlines: [[9, 9, 31, 14, 21, 21]],
    })
    const { state, plan } = run(empty(), [{ op: 'addDrawing', drawing: d }])
    expect(plan.failures).toEqual([])
    expect(state.drawings[0]!.input).toEqual(d)
  })

  it('rejects widths that do not pair with the points', () => {
    const { plan } = run(empty(), [
      { op: 'addDrawing', drawing: pen({ tool: 'fountain', widths: [[1, 2]] }) },
    ])
    expect(plan.failures[0]!.error).toContain('one non-negative width per point')
  })

  it('keeps widths for the fountain pen only', () => {
    const { plan } = run(empty(), [
      { op: 'addDrawing', drawing: pen({ tool: 'ballpoint', widths: [[1, 2, 3]] }) },
    ])
    expect(plan.failures[0]!.error).toContain('fountain pen only')
  })

  it('moves outlines with the stroke', () => {
    const base = run(empty(), [
      {
        op: 'addDrawing',
        id: 'p',
        drawing: pen({ tool: 'highlighter', outlines: [[0, 0, 10, 0, 10, 10]] }),
      },
    ]).state
    const moved = run(base, [{ op: 'moveDrawing', id: 'p', dx: 1, dy: 2 }]).state
    const input = moved.drawings[0]!.input as Extract<DrawingInput, { kind: 'ink' }>
    expect(input.outlines).toEqual([[1, 2, 11, 2, 11, 12]])
  })

  it('adds, patches, moves and resizes a text box', () => {
    let s = run(empty(), [{ op: 'addDrawing', id: 't', drawing: textBox() }]).state
    s = run(s, [{ op: 'patchFreeText', id: 't', patch: { text: '고침', bold: true } }]).state
    s = run(s, [{ op: 'moveDrawing', id: 't', dx: 10, dy: 0 }]).state
    s = run(s, [{ op: 'setDrawingRect', id: 't', rect: [60, 50, 260, 100] }]).state
    expect(s.drawings[0]!.input).toEqual(
      textBox({ text: '고침', bold: true, rect: [60, 50, 260, 100] }),
    )
  })

  it('rejects a text box in a font outside the text tool set', () => {
    const { plan } = run(empty(), [
      { op: 'addDrawing', drawing: { ...textBox(), font: 'helvetica' } as unknown as DrawingInput },
    ])
    expect(plan.failures[0]!.error).toContain('arial | times | courier')
  })

  it('patchFreeText refuses fields a text box does not have', () => {
    const base = run(empty(), [{ op: 'addDrawing', id: 't', drawing: textBox() }]).state
    const { plan } = run(base, [{ op: 'patchFreeText', id: 't', patch: { width: 3 } }])
    expect(plan.failures[0]!.error).toContain('patch may only set')
  })
})

describe('rewriting a saved annotation is one unit', () => {
  it('pairs the delete and its replacements under one key, in one undo step', () => {
    const before = empty()
    const { state, plan } = run(before, [
      {
        op: 'rewriteSavedAnnot',
        annot: savedInk(),
        drawings: [
          pen({ authorRaw: 'Other App', creationDateRaw: "D:20260810120000+08'00'" }),
          pen({ color: [1, 0, 0] }),
        ],
      },
    ])
    expect(plan.failures).toEqual([])
    const key = plan.ops[0]!.id as string
    expect(state.annotDeletes).toEqual([{ id: key, annot: savedInk(), replaceKey: key }])
    expect(state.drawings.map((d) => d.id)).toEqual([`${key}-0`, `${key}-1`])
    expect(state.drawings.every((d) => 'replaces' in d.input && d.input.replaces === key)).toBe(
      true,
    )
    // the old /T and /CreationDate travel as stored; the second piece had none to carry
    expect(state.drawings[0]!.input).toMatchObject({
      authorRaw: 'Other App',
      creationDateRaw: "D:20260810120000+08'00'",
    })
    expect(state.drawings[1]!.input).not.toHaveProperty('creationDateRaw')
    expect(drawnAnnotDeleteInput(state.annotDeletes[0]!)).toEqual({
      pageIndex: 0,
      objNum: 12,
      subtype: 'ink',
      rect: [10, 10, 60, 40],
      replaceKey: key,
    })
    // one batch → the caller pushes one undo snapshot; the previous one has neither half
    expect(before.annotDeletes).toEqual([])
    expect(before.drawings).toEqual([])
  })

  it('without replacements is a plain delete (no key)', () => {
    const { state } = run(empty(), [{ op: 'rewriteSavedAnnot', annot: savedInk(), drawings: [] }])
    expect(state.annotDeletes[0]!.replaceKey).toBeUndefined()
    expect(drawnAnnotDeleteInput(state.annotDeletes[0]!)).not.toHaveProperty('replaceKey')
  })

  it('refuses replacement kinds that cannot stand for a drawn annotation', () => {
    const { plan } = run(empty(), [
      {
        op: 'rewriteSavedAnnot',
        annot: savedInk(),
        drawings: [{ kind: 'note', pageIndex: 0, color: [1, 0, 0], at: [0, 0], contents: 'x' }],
      },
    ])
    expect(plan.failures).toHaveLength(1)
  })

  it('refuses a saved annotation of another subtype', () => {
    const { plan } = run(empty(), [
      { op: 'rewriteSavedAnnot', annot: { ...savedInk(), type: 'highlight' }, drawings: [] },
    ])
    expect(plan.failures[0]!.error).toContain('annot.type must be')
  })

  it('carries FreeText contents for matching', () => {
    const box: SavedDrawnAnnot = {
      pageIndex: 1,
      objNum: 30,
      type: 'freetext',
      rect: [0, 0, 100, 20],
      contents: 'old text',
    }
    const { state } = run(empty(), [
      { op: 'rewriteSavedAnnot', annot: box, drawings: [textBox({ text: 'new text' })] },
    ])
    expect(isSavedDrawnAnnot(state.annotDeletes[0]!.annot)).toBe(true)
    expect(drawnAnnotDeleteInput(state.annotDeletes[0]!)).toMatchObject({
      subtype: 'freetext',
      contents: 'old text',
    })
  })
})

describe('moving a saved annotation in place', () => {
  it('records one move; moving again clears it and moves by the new total in one batch', () => {
    let s = run(empty(), [{ op: 'moveSavedAnnot', annot: savedInk(), dx: 5, dy: 1 }]).state
    expect(s.annotMoves).toEqual([expect.objectContaining({ annot: savedInk(), dx: 5, dy: 1 })])
    const again = run(s, [
      { op: 'clearSavedAnnotMove', annot: savedInk() },
      { op: 'moveSavedAnnot', annot: savedInk(), dx: 7, dy: -2 },
    ])
    expect(again.plan.failures).toEqual([])
    s = again.state
    expect(s.annotMoves).toEqual([expect.objectContaining({ annot: savedInk(), dx: 7, dy: -2 })])
  })

  it('rejects non-finite shifts', () => {
    const { plan } = run(empty(), [
      { op: 'moveSavedAnnot', annot: savedInk(), dx: Number.NaN, dy: 0 },
    ])
    expect(plan.failures).toHaveLength(1)
  })

  it('clearSavedAnnotMove refuses an annotation without a pending move', () => {
    const deleted = run(empty(), [{ op: 'deleteSavedAnnot', annot: savedInk() }]).state
    expect(
      run(deleted, [{ op: 'clearSavedAnnotMove', annot: savedInk() }]).plan.failures,
    ).toHaveLength(1)
    expect(
      run(empty(), [{ op: 'clearSavedAnnotMove', annot: savedInk() }]).plan.failures,
    ).toHaveLength(1)
  })
})

describe('a saved annotation takes one delete, rewrite or move (spec S13)', () => {
  const ops: Record<string, Op> = {
    delete: { op: 'deleteSavedAnnot', annot: savedInk() },
    rewrite: { op: 'rewriteSavedAnnot', annot: savedInk(), drawings: [pen()] },
    move: { op: 'moveSavedAnnot', annot: savedInk(), dx: 3, dy: 3 },
  }
  for (const [firstName, first] of Object.entries(ops)) {
    for (const [secondName, second] of Object.entries(ops)) {
      it(`${secondName} after a pending ${firstName} is refused`, () => {
        const held = run(empty(), [first]).state
        const { plan, state } = run(held, [second])
        expect(plan.failures[0]!.error).toContain('already has a pending delete, rewrite or move')
        expect(state).toBe(held)
      })

      it(`${secondName} after ${firstName} in the same batch is refused`, () => {
        const { plan } = run(empty(), [first, second])
        expect(plan.failures).toHaveLength(1)
        expect(plan.failures[0]!.index).toBe(1)
      })
    }
  }

  it('the same object number under another subtype is another annotation', () => {
    const held = run(empty(), [ops.delete!]).state
    const { plan } = run(held, [
      { op: 'deleteSavedAnnot', annot: { ...savedInk(), type: 'square' } },
    ])
    expect(plan.failures).toEqual([])
  })

  it('markups and notes keep the old rule (no check)', () => {
    const highlight = {
      pageIndex: 0,
      objNum: 4,
      type: 'highlight',
      quads: [],
      rect: [0, 0, 1, 1],
    }
    const held = run(empty(), [{ op: 'deleteSavedAnnot', annot: highlight }]).state
    expect(run(held, [{ op: 'deleteSavedAnnot', annot: highlight }]).plan.failures).toEqual([])
  })

  it('undoing the first change frees the annotation again', () => {
    const before = empty()
    const held = run(before, [ops.move!]).state
    expect(run(held, [ops.rewrite!]).plan.failures).toHaveLength(1)
    // undo restores the earlier snapshot; planning against it sees nothing held
    expect(run(before, [ops.rewrite!]).plan.failures).toEqual([])
  })
})

describe('page margins and note pages', () => {
  it('sets, replaces and clears the margin of a page', () => {
    let s = run(empty(), [
      { op: 'setPageMargin', margin: { pageIndex: 1, side: 'right', amount: 150 } },
    ]).state
    s = run(s, [
      { op: 'setPageMargin', margin: { pageIndex: 1, side: 'bottom', amount: 80 } },
    ]).state
    s = run(s, [{ op: 'setPageMargin', margin: { pageIndex: 2, remove: true } }]).state
    expect([...s.margins!.entries()]).toEqual([
      [1, { pageIndex: 1, side: 'bottom', amount: 80 }],
      [2, { pageIndex: 2, remove: true }],
    ])
    s = run(s, [{ op: 'clearPageMargin', pageIndex: 1 }]).state
    expect([...s.margins!.keys()]).toEqual([2])
  })

  it('every page at once is one batch', () => {
    const ops: Op[] = [0, 1, 2].map((p) => ({
      op: 'setPageMargin',
      margin: { pageIndex: p, side: 'right', amount: 100 },
    }))
    const plan = planEditOps(ops, ctx(), newId)
    expect(plan.failures).toEqual([])
    expect(reduceEditOps(empty(), plan.ops).margins!.size).toBe(3)
  })

  it('rejects bad sides, amounts and pages', () => {
    for (const margin of [
      { pageIndex: 0, side: 'left', amount: 10 },
      { pageIndex: 0, side: 'right', amount: 0 },
      { pageIndex: 0, side: 'right', amount: Infinity },
      { pageIndex: 7, side: 'right', amount: 10 },
      { pageIndex: 0, remove: false },
    ]) {
      expect(run(empty(), [{ op: 'setPageMargin', margin }]).plan.failures).toHaveLength(1)
    }
  })

  it('keeps the page-box edge and the removal of the saved margin, and rejects bad ones', () => {
    const margin = {
      pageIndex: 0,
      side: 'right',
      amount: 50,
      edge: 'y2',
      removeSaved: true,
      originalBox: [0, 0, 400, 500],
    }
    expect(run(empty(), [{ op: 'setPageMargin', margin }]).state.margins!.get(0)).toEqual(margin)
    for (const bad of [{ edge: 'top' }, { removeSaved: 'yes' }, { originalBox: [0, 0, 400] }]) {
      const { plan } = run(empty(), [{ op: 'setPageMargin', margin: { ...margin, ...bad } }])
      expect(plan.failures, JSON.stringify(bad)).toHaveLength(1)
    }
  })

  it('inserts a note page with its paper', () => {
    const { state } = run(empty(), [
      { op: 'insertBlankPage', after: 1, pageIndex: 3, width: 595, height: 842, paper: 'grid' },
    ])
    expect(state.blankPages[0]!.input).toEqual({
      pageIndex: 3,
      width: 595,
      height: 842,
      paper: 'grid',
    })
    expect(state.order).toEqual([0, 1, 3, 2])
  })

  it('rejects an unknown paper', () => {
    const { plan } = run(empty(), [
      { op: 'insertBlankPage', after: 1, pageIndex: 3, width: 1, height: 1, paper: 'dots' },
    ])
    expect(plan.failures[0]!.error).toContain('blank | lined | grid')
  })
})

describe('turning a page with a pending text box', () => {
  /** A 600x800 page with the context the editors give: its geometry with the pending turn */
  const turn = (state: EditSnapshot, ops: Op[], page = { pw: 600, ph: 800 }) =>
    run(
      state,
      ops,
      ctx({
        pageGeom: (p) => ({ ...page, rot: state.rotations.get(p) ?? 0, x0: 0, y0: 0, userUnit: 1 }),
      }),
    ).state
  const rotate = (dir: 90 | -90 | 180): Op => ({ op: 'rotatePages', pages: [1], dir })
  const withBox = (rect: number[], fontSize = 14) =>
    run(empty(), [{ op: 'addDrawing', drawing: textBox({ rect: rect as never, fontSize }) }]).state
  const rectOf = (s: EditSnapshot) => {
    const input = s.drawings[0]!.input
    if (input.kind !== 'freetext') throw new Error('not a text box')
    return input.rect
  }
  const shown = (s: EditSnapshot, page = { pw: 600, ph: 800 }) => {
    const box = freeTextViewBox(rectOf(s), { ...page, rot: s.rotations.get(1) ?? 0 })
    return { ...box, size: geomDispSize({ ...page, rot: s.rotations.get(1) ?? 0 }) }
  }

  it('keeps the width and height the box has on screen, about the same point', () => {
    const start = withBox([200, 390, 380, 410])
    for (const dir of [90, -90] as const) {
      const s = turn(start, [rotate(dir)])
      expect(rectOf(s)).toEqual([280, 310, 300, 490])
      expect(shown(s)).toMatchObject({ w: 180, h: 20 })
      // and back
      const back = turn(s, [rotate(dir === 90 ? -90 : 90)])
      expect(rectOf(back)).toEqual([200, 390, 380, 410])
    }
    // two quarter turns in one batch are a half turn
    expect(rectOf(turn(start, [rotate(90), rotate(90)]))).toEqual([200, 390, 380, 410])
    const half = turn(start, [rotate(180)])
    expect(half.drawings[0]).toBe(start.drawings[0])
    // other pages keep theirs; without page sizes the box is swapped about its center
    expect(run(start, [{ op: 'rotatePages', pages: [0], dir: 90 }]).state.drawings[0]).toBe(
      start.drawings[0],
    )
    expect(rectOf(run(start, [rotate(90)]).state)).toEqual([280, 310, 300, 490])
  })

  it('keeps a box at the rim of the page on the page', () => {
    for (const rect of [
      [0, 780, 200, 800],
      [400, 0, 600, 20],
      [0, 0, 200, 20],
      [400, 780, 600, 800],
    ]) {
      for (const dir of [90, -90] as const) {
        const box = shown(turn(withBox(rect), [rotate(dir)]))
        expect(box).toMatchObject({ w: 200, h: 20 })
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.y).toBeGreaterThanOrEqual(0)
        expect(box.x + box.w).toBeLessThanOrEqual(box.size.width)
        expect(box.y + box.h).toBeLessThanOrEqual(box.size.height)
      }
    }
  })

  it('narrows a box wider than the turned page and makes room for the wrapped lines', () => {
    const wide = { pw: 800, ph: 600 }
    // one line of 10 pt text, 700 points long
    const box = shown(turn(withBox([50, 300, 750, 316], 10), [rotate(90)], wide), wide)
    expect(box.w).toBe(600)
    expect(box.x).toBe(0)
    // two lines
    expect(box.h).toBeCloseTo(28, 6)
  })
})

describe('the new buckets reduce one at a time like the whole snapshot', () => {
  it('per-bucket reduction equals whole reduction', () => {
    const base: EditSnapshot = { ...empty(), margins: new Map(), annotMoves: [] }
    const ops = planEditOps(
      [
        { op: 'moveSavedAnnot', annot: savedInk(3), dx: 1, dy: 1 },
        { op: 'rewriteSavedAnnot', annot: savedInk(4), drawings: [pen()] },
        { op: 'setPageMargin', margin: { pageIndex: 0, side: 'right', amount: 50 } },
      ],
      ctx(),
      newId,
    ).ops
    const whole = reduceEditOps(base, ops)
    for (const b of BUCKETS) expect(reduceBucket(b, base[b], ops, base)).toEqual(whole[b])
  })
})
