/** What was changed while a save was writing it, set against the file as the save left it */
import { describe, expect, it } from 'vitest'
import type { LocalDrawing } from '../src/renderer/DrawLayer'
import type { LocalAnnotDelete, LocalAnnotMove, SavedDrawnAnnot } from '../src/renderer/edit-state'
import {
  lateInk,
  lateInkEdits,
  lateMarkupEdits,
  lateMarkups,
  leftAfterSave,
  withoutOldBoxes,
  writtenAnnotOf,
} from '../src/renderer/ink/late-ink'
import type { DrawingInput } from '../src/shared/ipc'
import type { SavedEditableAnnot } from '../src/shared/saved-annots'

const same = new Map([0, 1, 2].map((p) => [p, p]))
const annot = (objNum: number, x = 100, pageIndex = 0): SavedDrawnAnnot => ({
  pageIndex,
  objNum,
  type: 'freetext',
  rect: [x, 600, x + 150, 630],
  contents: 'box',
})
const move = (id: string, a: SavedDrawnAnnot, dx: number, dy = 0): LocalAnnotMove => ({
  id,
  annot: a,
  dx,
  dy,
})
const left = (d: {
  moves?: LocalAnnotMove[]
  deletes?: LocalAnnotDelete[]
  sent: LocalAnnotMove[]
  written?: LocalAnnotMove[]
  deleted?: LocalAnnotDelete[]
  pageMap?: Map<number, number>
}) =>
  leftAfterSave({
    moves: d.moves ?? [],
    deletes: d.deletes ?? [],
    written: d.written ?? d.sent,
    deleted: d.deleted ?? [],
    sentMoves: new Set(d.sent.map((m) => m.id)),
    sentDeletes: new Set(),
    pageMap: d.pageMap ?? same,
    newId: () => 'new',
  })

describe('moves and deletes of saved annotations', () => {
  const sent = move('m1', annot(5), 600)

  it('that the save took along are done', () => {
    expect(left({ moves: [sent], sent: [sent] })).toEqual({ moves: [], deletes: [] })
  })

  it('count from where the save left the box', () => {
    const again = move('m2', annot(5), 650, 20)
    expect(left({ moves: [again], sent: [sent] }).moves).toEqual([
      { id: 'm2', annot: annot(5, 700), dx: 50, dy: 20 },
    ])
    const del = { id: 'd', annot: annot(5) }
    expect(left({ deletes: [del], sent: [sent] })).toEqual({
      moves: [],
      deletes: [{ id: 'd', annot: annot(5, 700) }],
    })
  })

  it('are not shifted when they were made on the reloaded page already', () => {
    const again = move('m2', annot(5, 700), 650)
    expect(left({ moves: [again], sent: [sent] }).moves).toEqual([
      { id: 'm2', annot: annot(5, 700), dx: 50, dy: 0 },
    ])
  })

  it('that were taken back during the save go back, and one it skipped stays as it is', () => {
    expect(left({ sent: [sent] }).moves).toEqual([
      { id: 'new', annot: annot(5, 700), dx: -600, dy: 0 },
    ])
    const again = move('m2', annot(5), 650)
    expect(left({ moves: [again], sent: [sent], written: [] }).moves).toEqual([again])
  })

  it('of an annotation the save deleted have nothing left to do, whoever holds it now', () => {
    const deleted = [{ id: 'd1', annot: annot(5) }]
    const again = { id: 'd2', annot: annot(5) }
    const kept = { id: 'd3', annot: annot(6) }
    expect(
      left({ moves: [move('m', annot(5), 10)], deletes: [again, kept], sent: [], deleted }),
    ).toEqual({ moves: [], deletes: [kept] })
  })

  it('follow their page', () => {
    const other = move('m2', annot(6, 100, 2), 10)
    const gone = move('m3', annot(7, 100, 1), 10)
    const pageMap = new Map([
      [0, 0],
      [2, 1],
    ])
    expect(left({ moves: [other, gone], sent: [], pageMap }).moves).toEqual([
      { id: 'm2', annot: annot(6, 100, 1), dx: 10, dy: 0 },
    ])
  })
})

describe('new drawings', () => {
  const text = (id: string, t: string, over: object = {}): LocalDrawing => ({
    id,
    input: {
      kind: 'freetext',
      pageIndex: 0,
      rect: [100, 600, 200, 620],
      text: t,
      fontSize: 12,
      color: [0, 0, 0],
      bold: false,
      font: 'arial',
      ...over,
    } as DrawingInput,
  })
  const inFile = (objNum: number, t: string): SavedEditableAnnot => ({
    type: 'freetext',
    pageIndex: 0,
    objNum,
    // the save made the box a line taller for its own font
    rect: [100, 585.6, 200, 620],
    hasReplies: false,
    signature: false,
    authorRaw: 'Kim',
    text: t,
    ours: { font: 'arial', bold: false, fontSize: 12, color: [0, 0, 0] },
    da: { fontSize: 12, color: [0, 0, 0] },
  })
  const ink = (id: string, paths: number[][], over: object = {}): LocalDrawing => ({
    id,
    input: {
      kind: 'ink',
      pageIndex: 0,
      color: [0, 0, 0],
      width: 2,
      tool: 'ballpoint',
      paths,
      ...over,
    } as DrawingInput,
  })
  const inkInFile = (objNum: number, paths: number[][]): SavedEditableAnnot => ({
    type: 'ink',
    pageIndex: 0,
    objNum,
    rect: [0, 0, 100, 100],
    hasReplies: false,
    signature: false,
    paths,
    color: [0, 0, 0],
    width: 2,
    tool: 'ballpoint',
    ours: true,
    inkHighlight: false,
  })
  const geom = { pw: 600, ph: 800, rot: 0 }
  interface Rewrites {
    sent?: LocalAnnotDelete[]
    now?: LocalAnnotDelete[]
    moves?: LocalAnnotMove[]
    original?: SavedEditableAnnot
    deletedPages?: Set<number>
  }
  const late = (was: LocalDrawing[], now: LocalDrawing[], d: Rewrites = {}) =>
    lateInk({
      sent: { drawings: was, deletes: d.sent ?? [] },
      now: { drawings: now, deletes: d.now ?? [], moves: d.moves ?? [] },
      deletedPages: d.deletedPages ?? new Set(),
      original: () => d.original ?? null,
    })
  const edits = (
    was: LocalDrawing[],
    now: LocalDrawing[],
    file: SavedEditableAnnot[],
    d?: Rewrites,
    shown = geom,
  ) =>
    lateInkEdits(
      late(was, now, d),
      same,
      () => file,
      () => shown,
    )

  it('that are as they were sent need nothing', () => {
    const a = text('a', 'one')
    expect(edits([a], [a], [inFile(9, 'one')])).toEqual([])
  })

  it('that changed rewrite the annotation the save made, removed ones delete it', () => {
    const was = [text('a', 'one'), text('b', 'two')]
    const [changed, removed] = edits(
      was,
      [text('a', 'one more', { replaces: 'k' })],
      [inFile(9, 'one'), inFile(10, 'two')],
    )
    expect(changed!.ops).toMatchObject([
      {
        op: 'rewriteSavedAnnot',
        annot: { objNum: 9, contents: 'one' },
        drawings: [{ text: 'one more', authorRaw: 'Kim' }],
      },
    ])
    expect((changed!.ops[0]!.drawings as object[])[0]).not.toHaveProperty('replaces')
    expect(removed!.ops).toMatchObject([{ op: 'deleteSavedAnnot', annot: { objNum: 10 } }])
  })

  it('are not taken for a locked look-alike', () => {
    const locked = { ...inFile(10, 'one'), locked: true as const }
    const [removed] = edits([text('a', 'one')], [], [inFile(9, 'one'), locked])
    expect(removed!.ops).toMatchObject([{ op: 'deleteSavedAnnot', annot: { objNum: 9 } }])
    expect(edits([text('a', 'one')], [], [locked])).toEqual([])
  })

  it('a measuring line that was taken back goes too', () => {
    const line = { kind: 'measure', pageIndex: 0, color: [0, 0, 0], width: 1, label: '2 m' }
    const was = { id: 'm', input: { ...line, from: [1, 2], to: [30, 40] } as DrawingInput }
    const file = { ...inFile(6, ''), type: 'line', points: [1, 2, 30, 40] } as unknown
    expect(edits([was], [], [file as SavedEditableAnnot])[0]!.ops).toMatchObject([
      { op: 'deleteSavedAnnot', annot: { objNum: 6 } },
    ])
  })

  it('a box the save moved up at the page bottom is found, on the page as it was written', () => {
    const sent = text('a', 'one', { rect: [100, 10, 200, 30] })
    const moved = { ...inFile(9, 'one'), rect: [100, 0, 200, 44.4] } as SavedEditableAnnot
    const taller = { ...moved, rect: [100, 5, 200, 44.4] } as SavedEditableAnnot
    expect(writtenAnnotOf(sent.input, [moved], geom)).toBe(moved)
    // its text in the same column, but not where the writer puts it
    expect(writtenAnnotOf(sent.input, [taller], geom)).toBeNull()
    expect(writtenAnnotOf(sent.input, [moved], { ...geom, rot: 90 })).toBeNull()
    // the page was turned while the save ran
    const ops = lateInkEdits(
      late([sent], []),
      same,
      () => [moved],
      () => ({ ...geom, rot: 90 }),
      () => geom,
    )
    expect(ops[0]!.ops).toMatchObject([{ op: 'deleteSavedAnnot', annot: { objNum: 9 } }])
  })

  it('a box that was in the file before the save is not what it wrote', () => {
    const old = inFile(9, 'one')
    const wrote = inFile(12, 'one')
    const others = [inFile(11, 'two'), inkInFile(3, [[1, 1, 5, 5]])]
    expect(withoutOldBoxes([old, ...others, wrote], [{ ...old, objNum: 4 }])).toEqual([
      ...others,
      wrote,
    ])
    expect(withoutOldBoxes([old], [old])).toEqual([])
  })

  it('a dot is found among the strokes of its group, though it is written as two points', () => {
    const line = [1, 1, 5, 5]
    const b = ink('b', [line])
    const file = [inkInFile(3, [line, [7, 8, 7, 8]])]
    expect(edits([ink('a', [[7, 8]]), b], [b], file)[0]!.ops).toMatchObject([
      { op: 'rewriteSavedAnnot', annot: { objNum: 3 }, drawings: [{ paths: [line] }] },
    ])
  })

  it('that the save did not write are added again as they are now', () => {
    expect(edits([text('a', 'one')], [text('a', 'one more')], [])[0]!.ops).toMatchObject([
      { op: 'addDrawing', drawing: { text: 'one more' } },
    ])
    expect(edits([text('a', 'one')], [], [])).toEqual([])
  })

  it('on a page deleted during the save go with the page', () => {
    expect(late([text('a', 'one')], [], { deletedPages: new Set([0]) })).toEqual([])
  })

  it('erased from a stroke group leave the rest of the group', () => {
    const [p1, p2] = [
      [1, 1, 5, 5],
      [1, 9, 5, 9],
    ]
    const out = edits(
      [ink('a', [p1!]), ink('b', [p2!])],
      [ink('b', [p2!])],
      [inkInFile(3, [p1!, p2!])],
    )
    // b is another object here, so it counts as moved: what it is now replaces the group
    expect(out).toHaveLength(1)
    expect(out[0]!.ops).toMatchObject([
      { op: 'rewriteSavedAnnot', annot: { objNum: 3 }, drawings: [{ paths: [p2] }] },
    ])
    const b = ink('b', [p2!])
    expect(edits([ink('a', [p1!]), b], [b], [inkInFile(3, [p1!, p2!])])[0]!.ops).toMatchObject([
      { op: 'rewriteSavedAnnot', annot: { objNum: 3 }, drawings: [{ paths: [p2] }] },
    ])
  })

  it('erased once more from a rewrite put back what the eraser left', () => {
    const [p1, p2] = [
      [1, 1, 5, 5],
      [1, 9, 5, 9],
    ]
    const was = ink('k-0', [p1!, p2!], { replaces: 'k' })
    const rest = ink('r', [p2!], { replaces: 'k' })
    const held = [{ id: 'k', annot: annot(8), replaceKey: 'k' }]
    const ops = edits([was], [rest], [inkInFile(3, [p1!, p2!])], { sent: held, now: held }).flatMap(
      (e) => e.ops,
    )
    expect(ops).toMatchObject([
      { op: 'rewriteSavedAnnot', annot: { objNum: 3 }, drawings: [{ paths: [p2] }] },
    ])
    expect((ops[0]!.drawings as object[])[0]).not.toHaveProperty('replaces')
  })

  it('an undone rewrite or delete brings back what was there, moved where it was moved', () => {
    const was = [text('k-0', 'after', { replaces: 'k' })]
    const sent = [{ id: 'k', annot: annot(8), replaceKey: 'k' }]
    const original = { ...inFile(8, 'before'), rect: [50, 600, 150, 620] } as SavedEditableAnnot
    const file = [inFile(9, 'after')]
    const moves = [move('m', annot(8), 30, 5)]
    expect(edits(was, [], file, { sent, original, moves }).flatMap((e) => e.ops)).toMatchObject([
      {
        op: 'rewriteSavedAnnot',
        annot: { objNum: 9 },
        drawings: [{ kind: 'freetext', text: 'before', rect: [80, 605, 180, 625] }],
      },
    ])
    expect(edits([], [], [], { sent: [{ id: 'k', annot: annot(8) }], original })).toMatchObject([
      { names: ['8:freetext'], ops: [{ op: 'addDrawing', drawing: { text: 'before' } }] },
    ])
    // on a page the save turned it is written upright: 100 along the page's y axis
    const turned = edits(was, [], file, { sent, original }, { ...geom, rot: 90 })
    expect((turned[0]!.ops[0]!.drawings as object[])[0]).toMatchObject({
      rect: [90, 560, 110, 660],
    })
    // nobody read the old one: what the save wrote is better than nothing
    expect(edits(was, [], file, { sent })).toEqual([])
  })

  it('shapes come back as they were read', () => {
    const shape = (type: string, points: number[], over: object = {}) =>
      ({
        type,
        pageIndex: 0,
        objNum: 8,
        rect: [0, 0, 100, 100],
        hasReplies: false,
        signature: false,
        color: [1, 0, 0],
        interiorColor: null,
        width: 3,
        points,
        ...over,
      }) as SavedEditableAnnot
    const back = (original: SavedEditableAnnot) => {
      const sent = [{ id: 'k', annot: { ...annot(8), type: original.type } }]
      return edits([], [], [], { sent, original })[0]!.ops[0]!.drawing
    }
    expect(back(shape('square', [1, 2, 3, 4]))).toMatchObject({ kind: 'rect', rect: [1, 2, 3, 4] })
    expect(back(shape('circle', [1, 2, 3, 4]))).toMatchObject({ kind: 'ellipse', width: 3 })
    expect(back(shape('line', [1, 2, 3, 4]))).toMatchObject({ kind: 'line', from: [1, 2] })
    expect(back(shape('line', [1, 2, 3, 4], { lineEndings: ['None', 'OpenArrow'] }))).toMatchObject(
      { kind: 'arrow', from: [1, 2], to: [3, 4] },
    )
    expect(
      back(shape('line', [1, 2, 3, 4], { lineEndings: ['ClosedArrow', 'None'] })),
    ).toMatchObject({ kind: 'arrow', from: [3, 4], to: [1, 2] })
    expect(back(shape('line', [1, 2, 3, 4], { measure: true, contents: '2 m' }))).toMatchObject({
      kind: 'measure',
      label: '2 m',
    })
    expect(back(shape('polygon', [1, 2, 3, 4, 5, 6]))).toMatchObject({
      kind: 'polygon',
      vertices: [
        [1, 2],
        [3, 4],
        [5, 6],
      ],
    })
    expect(back(shape('polyline', [1, 2, 3, 4]))).toMatchObject({ kind: 'ink', color: [1, 0, 0] })
  })
})

describe('text markups', () => {
  const quads = [[100, 620, 200, 620, 100, 600, 200, 600]]
  const pending = { id: 'm', pageIndex: 1, type: 'highlight' as const, color: [1, 1, 0], quads }
  const mark = pending as typeof pending & { color: [number, number, number] }
  const saved = { ...mark, objNum: 4, rect: [100, 600, 200, 620] as SavedDrawnAnnot['rect'] }
  const { id: _id, ...inFile } = saved
  const ops = (
    sent: { markups?: (typeof mark)[]; deletes?: LocalAnnotDelete[] },
    now: { markups?: (typeof mark)[]; deletes?: LocalAnnotDelete[] },
  ) => {
    const all = (d: typeof sent) => ({ markups: [], deletes: [], ...d })
    const changed = lateMarkups({ sent: all(sent), now: all(now), deletedPages: new Set() })
    return lateMarkupEdits(changed, new Map([[1, 0]]), () => [
      { ...inFile, pageIndex: 0 },
      // painted over: never taken for what the save wrote
      { ...inFile, pageIndex: 0, objNum: 5, locked: true },
    ])
  }

  it('erased, recoloured and brought back during the save', () => {
    expect(ops({ markups: [mark] }, { markups: [mark] })).toEqual([])
    expect(ops({ markups: [mark] }, {})).toMatchObject([
      { op: 'deleteSavedAnnot', annot: { objNum: 4 } },
    ])
    expect(ops({ markups: [mark] }, { markups: [{ ...mark, color: [0, 1, 0] }] })).toMatchObject([
      { op: 'deleteSavedAnnot', annot: { objNum: 4 } },
      { op: 'addMarkup', markup: { color: [0, 1, 0], pageIndex: 0 } },
    ])
    const deletes = [{ id: 'd', annot: inFile }]
    expect(ops({ deletes }, { deletes })).toEqual([])
    expect(ops({ deletes }, {})).toMatchObject([
      { op: 'addMarkup', markup: { quads, pageIndex: 0 } },
    ])
  })
})
