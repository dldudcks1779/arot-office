// @vitest-environment node
/**
 * The PC eraser over a group of strokes saved as one Ink annotation (spec S7, S12, S13):
 * swipe after swipe and save after save it takes only the strokes it touches, through the
 * real path (planErase, the edit operations, the save request, the save, the reader).
 */
import { PDFDocument } from 'pdf-lib'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runEditOps, type OpContext } from '../src/renderer/edit-ops'
import {
  drawnAnnotDeleteInput,
  previewExcludedAnnots,
  replacesSaved,
  savedAnnotsInUse,
  type EditSnapshot,
} from '../src/renderer/edit-state'
import { planErase, savedDrawnOf, type ErasePlan } from '../src/renderer/ink/ink-erase'
import { copyInkTiming, groupInkForSave, recordInkTiming } from '../src/renderer/ink/ink-group'
import { inkOutlineFromWidths, type InkDrawing } from '../src/renderer/ink/ink-stroke'
import { readEditableAnnots } from '../src/main/read-editable-annots'
import { applySaveRequest } from '../src/main/save-pdf'
import type { DrawingInput } from '../src/shared/ipc'
import {
  rewriteInkTool,
  type SavedEditableAnnot,
  type SavedInkRead,
} from '../src/shared/saved-annots'
import { appearanceOf, buildAnnotPdf, readAnnots } from './annot-rewrite-helpers'

const engine = vi.hoisted(() => ({ sent: 0 }))
vi.mock('@genoffice/ink-engine', async (importOriginal) => {
  const real = await importOriginal<typeof import('@genoffice/ink-engine')>()
  return {
    ...real,
    hitTargets: (...args: Parameters<typeof real.hitTargets>) => {
      engine.sent += args[0].length
      return real.hitTargets(...args)
    },
  }
})
beforeEach(() => {
  engine.sent = 0
})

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

let n = 0
/** One stretch of an eraser press, as App.eraseInk applies it */
function erase(
  state: EditSnapshot,
  saved: readonly SavedEditableAnnot[],
  trail: number[],
): { state: EditSnapshot; plan: ErasePlan } {
  const plan = planErase(
    {
      pageIndex: 0,
      drawings: state.drawings,
      markups: state.markups,
      savedAnnots: saved,
      savedMarkups: [],
      inUse: savedAnnotsInUse(state),
      deletedObjNums: new Set(state.annotDeletes.map((d) => d.annot.objNum)),
      memo: new Set(),
    },
    trail,
  )
  for (const { from, to } of plan.replacedDrawings) copyInkTiming(from, to)
  const ctx: OpContext = {
    readOnly: false,
    pageCount: 1,
    deleted: new Set(),
    claimedImages: new Set(),
    savedAnnotsInUse: savedAnnotsInUse(state),
  }
  const ran = runEditOps(state, plan.ops, ctx, () => `id${++n}`)
  expect(ran.plan.failures).toEqual([])
  return { state: ran.state, plan }
}

/** The save request of the pending edits, written over `bytes` */
async function save(bytes: Uint8Array, state: EditSnapshot): Promise<Uint8Array> {
  const out = await applySaveRequest(bytes, {
    path: '/tmp/ink.pdf',
    markups: [],
    drawings: groupInkForSave(
      state.drawings.map((d) => d.input),
      () => [612, 792],
    ),
    formValues: [],
    stamps: [],
    annotDeletes: state.annotDeletes.map((d) => drawnAnnotDeleteInput(d)!),
  })
  expect(out).not.toHaveProperty('skippedRewrites')
  return out.bytes
}

const savedOn = async (bytes: Uint8Array): Promise<SavedInkRead[]> =>
  (await readEditableAnnots(bytes, [0]))[0]!.annots as SavedInkRead[]

/** Stroke k of the fixtures lies along y = 100 + 40k */
const yOf = (k: number) => 100 + 40 * k
const swipe = (k: number) => [97, yOf(k), 4, 103, yOf(k), 4]
const strokeYs = (paths: readonly (readonly number[])[]) => paths.map((p) => p[1])

/** A file whose `count` fountain strokes, written in a row, the save made one annotation */
async function groupFile(count: number): Promise<Uint8Array> {
  const state = empty()
  for (let k = 0; k < count; k++) {
    const path = [50, yOf(k), 100, yOf(k), 150, yOf(k)]
    const widths = [1, 2, 1 + k / 10]
    const input: InkDrawing = {
      kind: 'ink',
      pageIndex: 0,
      color: [0, 0, 1],
      width: 2,
      tool: 'fountain',
      paths: [path],
      widths: [widths],
      outlines: [inkOutlineFromWidths(path, widths, 2)],
    }
    recordInkTiming(input, k * 300, k * 300 + 200)
    state.drawings.push({ id: `w${k}`, input })
  }
  const doc = await PDFDocument.create()
  doc.addPage([612, 792])
  return save(await doc.save({ useObjectStreams: false }), state)
}

describe('PC eraser on a saved stroke group', () => {
  it('takes one stroke per touch over many swipes, two saves, undo and redo', async () => {
    let bytes = await groupFile(10)
    let saved = await savedOn(bytes)
    expect(saved.map((a) => a.paths.length)).toEqual([10])

    // one press over strokes 0, 1 and 2, then another over 5
    const steps = [empty()]
    for (const k of [0, 1, 2, 5]) steps.push(erase(steps.at(-1)!, saved, swipe(k)).state)
    const left = steps.map((s) =>
      s.drawings.flatMap((d) => strokeYs((d.input as InkDrawing).paths)),
    )
    expect(left[1]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(yOf))
    expect(left[4]).toEqual([3, 4, 6, 7, 8, 9].map(yOf))
    // the first touch deletes the saved group; the later ones only change what stands for it
    for (const s of steps.slice(1)) {
      expect(s.annotDeletes).toBe(steps[1]!.annotDeletes)
      expect(s.drawings).toHaveLength(1)
      expect((s.drawings[0]!.input as InkDrawing).replaces).toBe(s.annotDeletes[0]!.replaceKey)
    }
    // an undo goes back to the state before; the same touch again gives the same strokes
    const again = erase(steps[3]!, saved, swipe(5)).state
    expect((again.drawings[0]!.input as InkDrawing).paths).toEqual(
      (steps[4]!.drawings[0]!.input as InkDrawing).paths,
    )

    bytes = await save(bytes, steps[4]!)
    saved = await savedOn(bytes)
    expect(saved).toHaveLength(1)
    expect(strokeYs(saved[0]!.paths)).toEqual([3, 4, 6, 7, 8, 9].map(yOf))
    expect(saved[0]).toMatchObject({ ours: true, tool: 'fountain' })
    expect(saved[0]!.widths!.map((w) => Number(w[2]!.toFixed(1)))).toEqual([
      1.3, 1.4, 1.6, 1.7, 1.8, 1.9,
    ])

    // and once more on the file just written
    let state = erase(empty(), saved, swipe(3)).state
    state = erase(state, saved, swipe(9)).state
    saved = await savedOn(await save(bytes, state))
    expect(saved.map((a) => strokeYs(a.paths))).toEqual([[4, 6, 7, 8].map(yOf)])
  })

  it('keeps the author and the date of another app through every touch, then deletes the last', async () => {
    const built = await buildAnnotPdf([
      {
        subtype: 'Ink',
        rect: [40, 90, 160, 230],
        inkList: [0, 1, 2].map((k) => [50, yOf(k), 150, yOf(k)]),
        author: 'Other App',
        creationDate: "D:20190101120000+09'00'",
      },
    ])
    const saved = await savedOn(built.bytes)
    const two = erase(erase(empty(), saved, swipe(0)).state, saved, swipe(1)).state
    const [kept] = await savedOn(await save(built.bytes, two))
    expect(kept).toMatchObject({
      authorRaw: 'Other App',
      creationDateRaw: "D:20190101120000+09'00'",
    })
    expect(strokeYs(kept!.paths)).toEqual([yOf(2)])

    const none = erase(two, saved, swipe(2)).state
    expect(none.drawings).toEqual([])
    expect(await savedOn(await save(built.bytes, none))).toEqual([])
  })

  it('carries the writing time of a pending group over to what is left of it', () => {
    const input: InkDrawing = {
      kind: 'ink',
      pageIndex: 0,
      color: [0, 0, 0],
      width: 2,
      tool: 'ballpoint',
      paths: [
        [50, yOf(0), 150, yOf(0)],
        [50, yOf(1), 150, yOf(1)],
      ],
    }
    recordInkTiming(input, 0, 100)
    const { state } = erase({ ...empty(), drawings: [{ id: 'a', input }] }, [], swipe(0))
    const rest = state.drawings[0]!.input
    const next: DrawingInput = { ...input, paths: [[160, yOf(1), 170, yOf(1)]] }
    recordInkTiming(next, 300, 400)
    // only strokes with a writing time are joined
    expect(groupInkForSave([rest, next], () => [612, 792])).toHaveLength(1)
  })

  it('a touch made while a save writes the rewrite belongs to that save', async () => {
    const saved = await savedOn(await groupFile(3))
    const writing = erase(empty(), saved, swipe(0)).state
    const written = new Set(writing.annotDeletes.map((d) => d.id))
    const later = erase(writing, saved, swipe(1)).state
    // a new drawing the save did not write, standing for an annotation it did replace
    expect(later.drawings[0]!.id).not.toBe(writing.drawings[0]!.id)
    expect(replacesSaved(later.drawings[0]!.input, written)).toBe(true)
    expect(
      replacesSaved({ ...later.drawings[0]!.input, replaces: undefined } as DrawingInput, written),
    ).toBe(false)
  })
})

describe('what a rewrite looks like', () => {
  const seeThrough = {
    subtype: 'Ink' as const,
    rect: [40, 90, 160, 150] as [number, number, number, number],
    inkList: [0, 1].map((k) => [50, yOf(k), 150, yOf(k)]),
  }

  it("keeps another app's see-through ink see-through", async () => {
    const built = await buildAnnotPdf([seeThrough])
    const saved = (await savedOn(built.bytes)).map((a) => ({ ...a, opacity: 0.4 }))
    const { state } = erase(empty(), saved, swipe(0))
    const out = await save(built.bytes, state)
    const [kept] = await savedOn(out)
    expect(kept).toMatchObject({ tool: 'highlighter', inkHighlight: true })
    expect(kept!.opacity).toBeLessThan(1)
    expect(appearanceOf((await readAnnots(out))[0]!.dict).dict).toContain('ExtGState')
  })

  it('picks the pen of a rewrite', async () => {
    const [ink] = await savedOn((await buildAnnotPdf([seeThrough])).bytes)
    expect(rewriteInkTool(ink!)).toBe('ballpoint')
    expect(rewriteInkTool({ ...ink!, opacity: 0.4 })).toBe('highlighter')
    expect(rewriteInkTool({ ...ink!, inkHighlight: true })).toBe('highlighter')
    // this app's own strokes keep their pen whatever the file says about opacity
    expect(rewriteInkTool({ ...ink!, ours: true, tool: 'fountain', opacity: 0.4 })).toBe('fountain')
  })
})

describe('eraser notices and cost', () => {
  it('says when a reply makes it take strokes it did not touch', async () => {
    const built = await buildAnnotPdf([
      {
        subtype: 'Ink',
        rect: [40, 90, 160, 150],
        inkList: [0, 1].map((k) => [50, yOf(k), 150, yOf(k)]),
      },
      { subtype: 'Text', rect: [0, 0, 20, 20], contents: 'why?', replyTo: 0 },
    ])
    const saved = await savedOn(built.bytes)
    expect(saved[0]!.hasReplies).toBe(true)
    const one = erase(empty(), saved, swipe(0))
    expect(one.plan.ops.map((o) => o.op)).toEqual(['deleteSavedAnnot'])
    expect(one.plan.deletedWhole).toBe(true)
    // both strokes touched: nothing untouched went with them
    const both = erase(empty(), saved, [100, yOf(0), 4, 100, yOf(1), 4])
    expect(both.plan.deletedWhole).toBe(false)
  })

  it('sends only the strokes near the trail to the engine', async () => {
    const saved = await savedOn(await groupFile(10))
    const { state } = erase(empty(), saved, [500, 700, 8, 510, 700, 8])
    expect(engine.sent).toBe(0)
    expect(state.annotDeletes).toEqual([])
    erase(empty(), saved, swipe(4))
    expect(engine.sent).toBe(1)
  })
})

describe('live preview picture', () => {
  it('leaves out deleted and moved annotations of the page', async () => {
    const saved = await savedOn(await groupFile(1))
    const annot = savedDrawnOf(saved[0]!)
    const box = { ...annot, objNum: 90, type: 'freetext' as const, contents: 'hi' }
    const elsewhere = { ...box, objNum: 91, pageIndex: 1 }
    const out = previewExcludedAnnots(0, {
      annotDeletes: [{ id: 'a', annot }],
      annotMoves: [
        { id: 'b', annot: box, dx: 5, dy: 5 },
        { id: 'c', annot: elsewhere, dx: 5, dy: 5 },
      ],
    })
    expect(out.map((a) => [a.objNum, a.subtype, a.contents])).toEqual([
      [annot.objNum, 'ink', undefined],
      [90, 'freetext', 'hi'],
    ])
  })
})
