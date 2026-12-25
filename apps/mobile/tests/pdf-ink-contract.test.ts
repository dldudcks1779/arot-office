/**
 * The ink-tool save contract on the phone side (spec S13, plan T2): the new edit
 * buckets (page margins, in-place moves of saved annotations), rewrites of saved
 * annotations, and how they become the save request. Requests without them keep
 * their old shape, and the phone's AI op list stays as it was.
 */
import { describe, expect, it } from 'vitest'
import { savedAnnotsInUse, type SavedDrawnAnnot } from '../../pdf/src/renderer/edit-state'
import { callableOpNames } from '../../pdf/src/shared/op-docs'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import { MOBILE_APPLY_OPS } from '../src/renderer/editors/pdf/ai/applyOps'
import {
  createPdfEditStore,
  emptyEditSnapshot,
  snapshotHasEdits,
} from '../src/renderer/editors/pdf/edit/editStore'
import { buildSavePdfRequest } from '../src/renderer/editors/pdf/edit/saveRequest'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view'

const model = {
  pages: [{}, {}, {}],
  encrypted: false,
} as unknown as Pick<PdfOpenedDocument, 'pages' | 'encrypted' | 'password'>

const store = () =>
  createPdfEditStore({
    context: (s) => ({
      readOnly: false,
      pageCount: 3 + s.blankPages.length,
      deleted: s.deleted,
      claimedImages: new Set(),
      savedAnnotsInUse: savedAnnotsInUse(s),
    }),
  })

const savedInk: SavedDrawnAnnot = { pageIndex: 0, objNum: 12, type: 'ink', rect: [10, 10, 60, 40] }

const pen: DrawingInput = {
  kind: 'ink',
  pageIndex: 0,
  color: [0, 0, 1],
  width: 2,
  paths: [[10, 10, 20, 20]],
  tool: 'ballpoint',
  authorRaw: 'Other App',
  creationDateRaw: "D:20260810120000+08'00'",
}

describe('the phone AI op list does not change', () => {
  it('keeps the allowed ops and what it advertises', () => {
    expect([...MOBILE_APPLY_OPS]).toEqual([
      'addMarkup',
      'removeMarkup',
      'recolorMarkup',
      'deleteSavedAnnot',
      'editSavedNote',
      'setNoteContents',
      'addDrawing',
      'removeDrawing',
      'setFormValue',
      'insertBlankPage',
      'rotatePages',
      'deletePage',
      'setPageOrder',
    ])
    const allowed = new Set<string>(MOBILE_APPLY_OPS)
    expect(callableOpNames().filter((n) => allowed.has(n))).toEqual([
      'removeMarkup',
      'setNoteContents',
      'setFormValue',
      'rotatePages',
      'deletePage',
      'setPageOrder',
    ])
  })
})

describe('the new buckets', () => {
  it('start empty and count as edits once used', () => {
    const s = emptyEditSnapshot()
    expect(s.margins).toEqual(new Map())
    expect(s.annotMoves).toEqual([])
    expect(snapshotHasEdits(s)).toBe(false)
    expect(
      snapshotHasEdits({
        ...s,
        margins: new Map([[0, { pageIndex: 0, side: 'right' as const, amount: 100 }]]),
      }),
    ).toBe(true)
    expect(
      snapshotHasEdits({
        ...s,
        annotMoves: [{ id: 'm', annot: savedInk, dx: 1, dy: 0 }],
      }),
    ).toBe(true)
  })

  it('a rewrite is one undo step', () => {
    const edits = store()
    const plan = edits.dispatch([
      { op: 'rewriteSavedAnnot', annot: savedInk, drawings: [pen, { ...pen, color: [1, 0, 0] }] },
    ])
    expect(plan.failures).toEqual([])
    expect(edits.getSnapshot().annotDeletes).toHaveLength(1)
    expect(edits.getSnapshot().drawings).toHaveLength(2)
    expect(edits.undo()).toBe(true)
    expect(edits.getSnapshot().annotDeletes).toEqual([])
    expect(edits.getSnapshot().drawings).toEqual([])
    expect(edits.canUndo()).toBe(false)
  })

  it('refuses a second change to a saved annotation, and allows it again after undo', () => {
    const edits = store()
    expect(
      edits.dispatch([{ op: 'moveSavedAnnot', annot: savedInk, dx: 4, dy: 0 }]).failures,
    ).toEqual([])
    const refused = edits.dispatch([{ op: 'deleteSavedAnnot', annot: savedInk }])
    expect(refused.failures[0]!.error).toContain('already has a pending delete, rewrite or move')
    expect(edits.getSnapshot().annotDeletes).toEqual([])
    edits.undo()
    expect(edits.dispatch([{ op: 'deleteSavedAnnot', annot: savedInk }]).failures).toEqual([])
  })

  it('margins for every page are one undo step', () => {
    const edits = store()
    edits.dispatch(
      [0, 1, 2].map((p) => ({
        op: 'setPageMargin',
        margin: { pageIndex: p, side: 'right', amount: 120 },
      })),
    )
    expect(edits.getSnapshot().margins!.size).toBe(3)
    edits.undo()
    expect(edits.getSnapshot().margins!.size).toBe(0)
    expect(edits.hasEdits()).toBe(false)
  })
})

describe('the save request', () => {
  it('has no new keys when the new edits are unused', () => {
    const edits = store()
    edits.dispatch([
      {
        op: 'deleteSavedAnnot',
        annot: { pageIndex: 0, objNum: 4, type: 'highlight', quads: [], rect: [0, 0, 1, 1] },
      },
      { op: 'insertBlankPage', after: 0, pageIndex: 3, width: 100, height: 100 },
    ])
    const request = buildSavePdfRequest(edits.getSnapshot(), model)
    expect(request).not.toHaveProperty('annotMoves')
    expect(request).not.toHaveProperty('pageMargins')
    expect(request.annotDeletes).toEqual([
      { pageIndex: 0, objNum: 4, subtype: 'highlight', rect: [0, 0, 1, 1] },
    ])
    expect(request.blankPages).toEqual([{ pageIndex: 3, width: 100, height: 100 }])
  })

  it('carries rewrites, moves, margins and note pages', () => {
    const edits = store()
    const box: SavedDrawnAnnot = {
      pageIndex: 1,
      objNum: 30,
      type: 'freetext',
      rect: [0, 0, 100, 20],
      contents: 'old',
    }
    edits.dispatch([
      { op: 'rewriteSavedAnnot', id: 'rw', annot: savedInk, drawings: [pen] },
      { op: 'moveSavedAnnot', annot: box, dx: 5, dy: -2 },
      { op: 'deleteSavedAnnot', annot: { ...savedInk, objNum: 13, type: 'square' } },
      { op: 'setPageMargin', margin: { pageIndex: 2, side: 'bottom', amount: 200 } },
      { op: 'setPageMargin', margin: { pageIndex: 1, remove: true } },
      { op: 'insertBlankPage', after: 2, pageIndex: 3, width: 595, height: 842, paper: 'lined' },
    ])
    const request = buildSavePdfRequest(edits.getSnapshot(), model)
    expect(request.annotDeletes).toEqual([
      { pageIndex: 0, objNum: 12, subtype: 'ink', rect: [10, 10, 60, 40], replaceKey: 'rw' },
      { pageIndex: 0, objNum: 13, subtype: 'square', rect: [10, 10, 60, 40] },
    ])
    expect(request.drawings).toEqual([{ ...pen, replaces: 'rw' }])
    expect(request.annotMoves).toEqual([
      {
        pageIndex: 1,
        objNum: 30,
        subtype: 'freetext',
        rect: [0, 0, 100, 20],
        contents: 'old',
        dx: 5,
        dy: -2,
      },
    ])
    expect(request.pageMargins).toEqual([
      { pageIndex: 2, side: 'bottom', amount: 200 },
      { pageIndex: 1, remove: true },
    ])
    expect(request.blankPages).toEqual([{ pageIndex: 3, width: 595, height: 842, paper: 'lined' }])
  })
})
