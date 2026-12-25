// Pure annotation models for the mobile PDF editor (spec 3.2, 3.4, 3.6, 3.7):
// overlap painting (invariant I7), the area highlight on sparse pages, pen slots,
// the highlight + note link, and the annotation list.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MARKUP_COLORS, MARKUP_PALETTE } from '../../pdf/src/renderer/annotations'
import type { SavedMarkupAnnot } from '../../pdf/src/renderer/edit-state'
import { planEditOps } from '../../pdf/src/renderer/edit-ops'
import type { SavedNoteAnnot } from '../../pdf/src/renderer/note-threads'
import { HIGHLIGHT_PENS_KEY } from '../../pdf/src/renderer/selection-colors'
import type { MarkupInput } from '../../pdf/src/shared/ipc'
import { createPdfEditStore, emptyEditSnapshot } from '../src/renderer/editors/pdf/edit/editStore'
import type { EditSnapshot, Op } from '../src/renderer/editors/pdf/edit/types'
import {
  AREA_MIN_SIDE_PT,
  areaHighlightInput,
  areaKindFor,
  areaKindNotice,
  isSparseTextPage,
  startsAreaHighlight,
} from '../src/renderer/editors/pdf/features/annot/areaHighlight'
import {
  annotListDeleteOps,
  collectAnnotList,
  createAnnotListLoader,
  type AnnotListPage,
} from '../src/renderer/editors/pdf/features/annot/annotList'
import {
  PC_DEFAULT_ANNOT_AUTHOR,
  shownAuthor,
} from '../src/renderer/editors/pdf/features/annot/authorName'
import type { MarkupWorld } from '../src/renderer/editors/pdf/features/annot/markupOps'
import {
  findNoteLinks,
  linkedDeleteOps,
  linkedNoteOps,
  NOTE_LINK_HIGHLIGHT,
  noteAnchorFor,
} from '../src/renderer/editors/pdf/features/annot/noteLink'
import { pageThreads } from '../src/renderer/editors/pdf/features/annot/noteOps'
import {
  overlapPaintOps,
  planOverlapPaint,
} from '../src/renderer/editors/pdf/features/annot/paintPlan'
import {
  colorForKind,
  DEFAULT_PEN_SLOTS,
  defaultPenSlots,
  parsePenSlots,
  rememberSlotChoice,
} from '../src/renderer/editors/pdf/features/annot/penSlots'
import {
  loadLastSlotByKind,
  loadPenSlots,
  loadSelectedPenSlot,
  saveLastSlotByKind,
  savePenSlots,
  saveSelectedPenSlot,
} from '../src/renderer/editors/pdf/features/annot/prefs'
import type { TextRun } from '../src/renderer/editors/pdf/features/annot/textRuns'

type Rgb = [number, number, number]

const palette = (hex: string): Rgb => [...MARKUP_PALETTE.find((p) => p.hex === hex)!.color]
const YELLOW = palette('#FFDE59')
const GREEN = palette('#7CB342')
const BLUE = palette('#2B66FF')
const RED = palette('#DB382E')

/** An axis-aligned quad in the PC order [x1,yMax,x2,yMax,x1,yMin,x2,yMin]. */
const q = (x1: number, x2: number, yMin = 398, yMax = 414): number[] => [
  x1,
  yMax,
  x2,
  yMax,
  x1,
  yMin,
  x2,
  yMin,
]

function snapshot(over: Partial<EditSnapshot> = {}): EditSnapshot {
  return { ...emptyEditSnapshot(), ...over }
}

function world(edits: EditSnapshot, saved: Record<number, SavedMarkupAnnot[]> = {}): MarkupWorld {
  return { edits, saved: (pageIndex) => saved[pageIndex] ?? [] }
}

function savedMarkup(over: Partial<SavedMarkupAnnot> & { quads: number[][] }): SavedMarkupAnnot {
  return {
    pageIndex: 0,
    objNum: 12,
    type: 'highlight',
    rect: [0, 0, 1, 1],
    color: [...YELLOW],
    ...over,
  }
}

const opNames = (ops: readonly Op[]): string[] => ops.map((o) => String(o.op))

const validates = (ops: Op[]): void => {
  let n = 0
  const plan = planEditOps(
    ops,
    { readOnly: false, pageCount: 3, deleted: new Set(), claimedImages: new Set() },
    () => `v${++n}`,
  )
  expect(plan.failures).toEqual([])
}

// ── 1. overlap paint plan ───────────────────────────────────────────────────

describe('overlap paint plan (spec 3.2, I7)', () => {
  it('repainting a fully covered range in the same color does nothing', () => {
    const edits = snapshot({
      markups: [
        { id: 'm1', pageIndex: 0, type: 'highlight', color: [...YELLOW], quads: [q(40, 200)] },
      ],
    })
    const plan = planOverlapPaint(world(edits), {
      pageIndex: 0,
      quads: [q(60, 120)],
      type: 'highlight',
      color: YELLOW,
    })
    expect(plan.recolor).toEqual([])
    expect(plan.add).toEqual([])
    expect(overlapPaintOps(plan, YELLOW)).toEqual([])
  })

  it('a different color recolors the whole pending markup in place', () => {
    const edits = snapshot({
      markups: [
        { id: 'm1', pageIndex: 0, type: 'highlight', color: [...YELLOW], quads: [q(40, 200)] },
      ],
    })
    const plan = planOverlapPaint(world(edits), {
      pageIndex: 0,
      quads: [q(60, 120)],
      type: 'highlight',
      color: GREEN,
    })
    const ops = overlapPaintOps(plan, GREEN)
    expect(ops).toEqual([{ op: 'recolorMarkup', id: 'm1', color: GREEN }])
  })

  it('a saved markup is replaced on its own quads, keeping /Subj', () => {
    const saved = savedMarkup({ objNum: 31, quads: [q(40, 200)] })
    const plan = planOverlapPaint(world(snapshot(), { 0: [saved] }), {
      pageIndex: 0,
      quads: [q(100, 150)],
      type: 'highlight',
      color: GREEN,
    })
    expect(plan.savedNeedingSubjects).toEqual([saved])
    const ops = overlapPaintOps(plan, GREEN, new Map([[31, 'Key idea']]))
    expect(ops).toEqual([
      { op: 'deleteSavedAnnot', annot: saved },
      {
        op: 'addMarkup',
        markup: {
          pageIndex: 0,
          type: 'highlight',
          color: GREEN,
          quads: [q(40, 200)],
          subject: 'Key idea',
        },
      },
    ])
    validates(ops)
  })

  it("another author's saved markup is recolored the same way", () => {
    const saved = savedMarkup({
      objNum: 7,
      type: 'underline',
      color: [...BLUE],
      quads: [q(40, 90)],
    })
    const ops = overlapPaintOps(
      planOverlapPaint(world(snapshot(), { 0: [saved] }), {
        pageIndex: 0,
        quads: [q(40, 90)],
        type: 'underline',
        color: RED,
      }),
      RED,
    )
    expect(opNames(ops)).toEqual(['deleteSavedAnnot', 'addMarkup'])
  })

  it('partial overlap adds only the uncovered remainder (no double layer)', () => {
    const edits = snapshot({
      markups: [
        { id: 'm1', pageIndex: 0, type: 'highlight', color: [...YELLOW], quads: [q(80, 120)] },
      ],
    })
    const plan = planOverlapPaint(world(edits), {
      pageIndex: 0,
      quads: [q(40, 160), q(40, 100, 380, 396)],
      type: 'highlight',
      color: YELLOW,
    })
    expect(plan.recolor).toEqual([])
    expect(plan.add).toHaveLength(1)
    expect(plan.add[0]!.quads).toEqual([q(40, 80), q(120, 160), q(40, 100, 380, 396)])
    validates(overlapPaintOps(plan, YELLOW))
  })

  it('drops slivers below the tolerance', () => {
    const edits = snapshot({
      markups: [
        { id: 'm1', pageIndex: 0, type: 'highlight', color: [...YELLOW], quads: [q(41, 160)] },
      ],
    })
    const plan = planOverlapPaint(world(edits), {
      pageIndex: 0,
      quads: [q(40, 160.5)],
      type: 'highlight',
      color: YELLOW,
    })
    expect(plan.add).toEqual([])
  })

  it('a partially covered range in another color recolors and adds the rest', () => {
    const edits = snapshot({
      markups: [
        { id: 'm1', pageIndex: 0, type: 'highlight', color: [...YELLOW], quads: [q(80, 120)] },
      ],
    })
    const plan = planOverlapPaint(world(edits), {
      pageIndex: 0,
      quads: [q(40, 160)],
      type: 'highlight',
      color: GREEN,
    })
    const ops = overlapPaintOps(plan, GREEN)
    expect(ops[0]).toEqual({ op: 'recolorMarkup', id: 'm1', color: GREEN })
    expect(ops[1]).toMatchObject({ op: 'addMarkup', markup: { quads: [q(40, 80), q(120, 160)] } })
  })

  it('different kinds live side by side', () => {
    const edits = snapshot({
      markups: [
        { id: 'm1', pageIndex: 0, type: 'highlight', color: [...YELLOW], quads: [q(40, 160)] },
      ],
    })
    const plan = planOverlapPaint(world(edits), {
      pageIndex: 0,
      quads: [q(40, 160)],
      type: 'underline',
      color: RED,
    })
    expect(plan.recolor).toEqual([])
    expect(plan.add).toEqual([{ pageIndex: 0, type: 'underline', color: RED, quads: [q(40, 160)] }])
  })

  it('ignores markups on other lines, other pages and saved ones pending deletion', () => {
    const gone = savedMarkup({ objNum: 3, quads: [q(40, 160)] })
    const edits = snapshot({
      markups: [
        {
          id: 'a',
          pageIndex: 0,
          type: 'highlight',
          color: [...YELLOW],
          quads: [q(40, 160, 300, 316)],
        },
        { id: 'b', pageIndex: 1, type: 'highlight', color: [...YELLOW], quads: [q(40, 160)] },
      ],
      annotDeletes: [{ id: 'd', annot: gone }],
    })
    const plan = planOverlapPaint(world(edits, { 0: [gone] }), {
      pageIndex: 0,
      quads: [q(40, 160)],
      type: 'highlight',
      color: GREEN,
    })
    expect(plan.recolor).toEqual([])
    expect(plan.add).toHaveLength(1)
  })

  it('never deletes without re-adding, whatever overlaps', () => {
    const saved = [
      savedMarkup({ objNum: 1, quads: [q(40, 60)], color: [...GREEN] }),
      savedMarkup({ objNum: 2, quads: [q(90, 110)], color: [...YELLOW] }),
      savedMarkup({ objNum: 3, quads: [q(130, 150)], color: [...BLUE] }),
    ]
    const ops = overlapPaintOps(
      planOverlapPaint(world(snapshot(), { 0: saved }), {
        pageIndex: 0,
        quads: [q(40, 200)],
        type: 'highlight',
        color: YELLOW,
      }),
      YELLOW,
    )
    const deletes = ops.filter((o) => o.op === 'deleteSavedAnnot').length
    const readds = ops.filter(
      (o) => o.op === 'addMarkup' && (o.markup as MarkupInput).quads.length === 1,
    )
    expect(deletes).toBe(2)
    expect(readds.length).toBeGreaterThanOrEqual(2)
    expect(ops.some((o) => o.op === 'removeMarkup')).toBe(false)
    validates(ops)
  })
})

// ── 2. area highlight ───────────────────────────────────────────────────────

const run = (x: number, y: number, width: number, str = 'x'.repeat(10)): TextRun => ({
  str,
  x,
  y,
  cos: 1,
  sin: 0,
  width,
  height: 12,
  ascent: 9.6,
})
const PAGE = { width: 600, height: 800 }

describe('area highlight (spec 3.2)', () => {
  const dense = Array.from({ length: 40 }, (_, i) => run(40, 760 - i * 18, 500))
  const sparse = [run(280, 20, 30, '12')] // a page number on a scan

  it('tells sparse pages from text pages', () => {
    expect(isSparseTextPage([], PAGE)).toBe(true)
    expect(isSparseTextPage(sparse, PAGE)).toBe(true)
    expect(isSparseTextPage(dense, PAGE)).toBe(false)
  })

  it('starts a box only away from text on a sparse page', () => {
    expect(startsAreaHighlight(sparse, PAGE, [300, 400], 10)).toBe(true)
    expect(startsAreaHighlight(sparse, PAGE, [290, 24], 10)).toBe(false)
    expect(startsAreaHighlight(dense, PAGE, [20, 20], 10)).toBe(false)
    expect(startsAreaHighlight([], PAGE, [20, 20], 10)).toBe(true)
  })

  it('makes one highlight quad from a box in any drag direction', () => {
    const input = areaHighlightInput(2, [200, 300, 100, 250], GREEN)
    expect(input).toEqual({
      pageIndex: 2,
      type: 'highlight',
      color: GREEN,
      quads: [q(100, 200, 250, 300)],
    })
    validates([{ op: 'addMarkup', markup: input }])
  })

  it('drops tiny boxes', () => {
    expect(areaHighlightInput(0, [10, 10, 10 + AREA_MIN_SIDE_PT - 1, 100], YELLOW)).toBeNull()
    expect(areaHighlightInput(0, [10, 10, 100, 10 + AREA_MIN_SIDE_PT - 1], YELLOW)).toBeNull()
    expect(
      areaHighlightInput(0, [10, 10, 10 + AREA_MIN_SIDE_PT, 10 + AREA_MIN_SIDE_PT], YELLOW),
    ).not.toBeNull()
  })

  it('paints a box as highlight even from an underline slot', () => {
    expect(areaKindFor('underline')).toBe('highlight')
    expect(areaKindFor('highlight')).toBe('highlight')
    expect(areaKindNotice('underline')).toBe(true)
    expect(areaKindNotice('highlight')).toBe(false)
  })
})

// ── 3. pen slots ────────────────────────────────────────────────────────────

describe('pen slots (spec 3.2, 3.4)', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => window.localStorage.clear())

  it('starts with yellow, green highlight, red underline, blue strikeout from the palette', () => {
    expect(DEFAULT_PEN_SLOTS.map((s) => s.kind)).toEqual([
      'highlight',
      'highlight',
      'underline',
      'strikeout',
    ])
    expect(DEFAULT_PEN_SLOTS.map((s) => s.color)).toEqual([YELLOW, GREEN, RED, BLUE])
    for (const slot of DEFAULT_PEN_SLOTS) {
      expect(MARKUP_PALETTE.some((p) => p.color.every((v, i) => v === slot.color[i]))).toBe(true)
    }
  })

  it('takes over the first two changed PC pens, snapped to the palette', () => {
    expect(defaultPenSlots([YELLOW, GREEN, palette('#00ACC1')])).toEqual(DEFAULT_PEN_SLOTS)
    const slots = defaultPenSlots([[0.85, 0.1, 0.38], [0.5, 0.34, 0.76], palette('#00ACC1')])
    expect(slots[0]).toEqual({ kind: 'highlight', color: palette('#D81B60') })
    expect(slots[1]).toEqual({ kind: 'highlight', color: palette('#7E57C2') })
    expect(slots.slice(2)).toEqual(DEFAULT_PEN_SLOTS.slice(2))
  })

  it('migrates from storage only when the PC pens were changed', () => {
    expect(loadPenSlots()).toEqual(DEFAULT_PEN_SLOTS)
    window.localStorage.setItem(HIGHLIGHT_PENS_KEY, JSON.stringify([BLUE, RED, YELLOW]))
    expect(
      loadPenSlots()
        .slice(0, 2)
        .map((s) => s.color),
    ).toEqual([BLUE, RED])
    // once slots are saved they win over the PC pens
    savePenSlots(DEFAULT_PEN_SLOTS)
    expect(loadPenSlots()).toEqual(DEFAULT_PEN_SLOTS)
  })

  it('repairs malformed stored slots per slot', () => {
    const parsed = parsePenSlots(
      JSON.stringify([{ kind: 'squiggly', color: GREEN }, { kind: 'bogus', color: GREEN }, null]),
      DEFAULT_PEN_SLOTS,
    )
    expect(parsed[0]).toEqual({ kind: 'squiggly', color: GREEN })
    expect(parsed.slice(1)).toEqual(DEFAULT_PEN_SLOTS.slice(1))
    expect(parsePenSlots('not json', DEFAULT_PEN_SLOTS)).toEqual(DEFAULT_PEN_SLOTS)
  })

  it('remembers the selected slot and the last slot per kind', () => {
    expect(loadSelectedPenSlot()).toBe(0)
    saveSelectedPenSlot(2)
    expect(loadSelectedPenSlot()).toBe(2)
    window.localStorage.setItem('ieum.mobile.pdf.penSlotSelected', '9')
    expect(loadSelectedPenSlot()).toBe(0)
    expect(loadLastSlotByKind()).toEqual({})
    saveLastSlotByKind({ highlight: 1 })
    expect(loadLastSlotByKind()).toEqual({ highlight: 1 })
  })

  it('picks the color for a kind: last chosen, then first of the kind, then the default', () => {
    const slots = DEFAULT_PEN_SLOTS
    expect(colorForKind('highlight', slots, {})).toEqual(YELLOW)
    expect(colorForKind('highlight', slots, rememberSlotChoice({}, slots, 1))).toEqual(GREEN)
    expect(colorForKind('underline', slots, { underline: 0 })).toEqual(RED) // stale: slot 0 is not underline
    expect(colorForKind('squiggly', slots, {})).toEqual(MARKUP_COLORS.squiggly)
    expect(rememberSlotChoice({ highlight: 1 }, slots, 3)).toEqual({ highlight: 1, strikeout: 3 })
  })
})

// ── 4. note link ────────────────────────────────────────────────────────────

const NOTE_ID = 'n1'

function linkStore(pageCount = 2) {
  let n = 0
  return createPdfEditStore({
    context: (s) => ({
      readOnly: false,
      pageCount,
      deleted: s.deleted,
      claimedImages: new Set(),
      fieldNames: new Set(),
      radioGroups: new Set(),
    }),
    newId: () => `id${++n}`,
  })
}

describe('note link (spec 3.6)', () => {
  it('places the note in the right margin of the last line', () => {
    const anchor = noteAnchorFor(q(40, 300, 398, 414), { pw: 600 })
    expect(anchor[0]).toBeGreaterThan(300)
    expect(anchor[0] + 20).toBeLessThanOrEqual(600)
    // vertically centered on the line (the note is 18 tall)
    expect(anchor[1] - 9).toBeCloseTo(406)
  })

  it('falls back inside the page right edge without a margin', () => {
    const anchor = noteAnchorFor(q(40, 595, 398, 414), { pw: 600 })
    expect(anchor[0] + 20).toBeLessThanOrEqual(600)
    expect(anchor[0]).toBeGreaterThan(560)
    const cropped = noteAnchorFor(q(40, 640, 398, 414), { pw: 600, x0: 50 })
    expect(cropped[0] + 20).toBeLessThanOrEqual(650)
  })

  it('adds a light highlight and the note in one batch, one undo step', () => {
    const store = linkStore()
    const ops = linkedNoteOps({
      world: world(store.getSnapshot()),
      pageIndex: 0,
      quads: [q(40, 200), q(40, 120, 380, 396)],
      noteId: NOTE_ID,
      contents: 'Check this',
      author: 'Kim',
      now: 1000,
      page: { pw: 600 },
    })
    expect(opNames(ops)).toEqual(['addMarkup', 'addDrawing'])
    expect((ops[0]!.markup as MarkupInput).color).toEqual(NOTE_LINK_HIGHLIGHT)
    expect(store.dispatch(ops).failures).toEqual([])
    const after = store.getSnapshot()
    expect(after.markups).toHaveLength(1)
    expect(after.drawings).toHaveLength(1)
    expect(store.undoSnapshots()).toHaveLength(1)
    expect(store.undo()).toBe(true)
    expect(store.getSnapshot().markups).toEqual([])
    expect(store.getSnapshot().drawings).toEqual([])
    expect(store.canUndo()).toBe(false)
  })

  it('does not stack a new highlight over text already highlighted', () => {
    const edits = snapshot({
      markups: [
        { id: 'm1', pageIndex: 0, type: 'highlight', color: [...GREEN], quads: [q(30, 220)] },
      ],
    })
    const ops = linkedNoteOps({
      world: world(edits),
      pageIndex: 0,
      quads: [q(40, 200)],
      noteId: NOTE_ID,
      contents: 'x',
      author: '',
      now: 1,
      page: { pw: 600 },
    })
    expect(opNames(ops)).toEqual(['addDrawing'])
  })

  it('finds the pair again on reopen, by geometry', () => {
    const marked = savedMarkup({ objNum: 40, quads: [q(40, 300), q(40, 200, 380, 396)] })
    const at = noteAnchorFor(q(40, 200, 380, 396), { pw: 600 })
    const note: SavedNoteAnnot = {
      pageIndex: 0,
      objNum: 41,
      type: 'note',
      rect: [at[0], at[1] - 18, at[0] + 20, at[1]],
      color: [1, 0.8, 0],
      author: 'Lee',
      contents: 'Reopened',
      timeMs: null,
      inReplyTo: null,
    }
    const far: SavedNoteAnnot = { ...note, objNum: 42, rect: [500, 100, 520, 118] }
    const roots = pageThreads(snapshot(), 0, [note, far])
    const links = findNoteLinks([{ saved: marked }], roots)
    expect(links).toHaveLength(1)
    expect(links[0]!.note.saved?.objNum).toBe(41)
    // a note beside the first line (not the last) is not linked
    const first = noteAnchorFor(q(40, 300), { pw: 600 })
    const off: SavedNoteAnnot = {
      ...note,
      objNum: 43,
      rect: [first[0], first[1] - 18, first[0] + 20, first[1]],
    }
    expect(findNoteLinks([{ saved: marked }], pageThreads(snapshot(), 0, [off]))).toEqual([])
  })

  it('deletes both, the note with its replies, in one undo step', () => {
    const store = linkStore()
    store.dispatch(
      linkedNoteOps({
        world: world(store.getSnapshot()),
        pageIndex: 0,
        quads: [q(40, 200)],
        noteId: NOTE_ID,
        contents: 'Root',
        author: '',
        now: 1,
        page: { pw: 600 },
      }),
    )
    const root = pageThreads(store.getSnapshot(), 0, [])[0]!
    store.dispatch([
      {
        op: 'addDrawing',
        drawing: {
          kind: 'note',
          pageIndex: 0,
          color: [1, 1, 0],
          at: root.at,
          contents: 'Reply',
          replyToLocalId: root.pendingId!,
        },
      },
    ])
    const s = store.getSnapshot()
    expect(s.drawings).toHaveLength(2)
    const roots = pageThreads(s, 0, [])
    expect(roots).toHaveLength(1)
    const links = findNoteLinks(
      s.markups.map((m) => ({ pending: m })),
      roots,
    )
    expect(links).toHaveLength(1)
    const ops = linkedDeleteOps(links[0]!)
    expect(opNames(ops).sort()).toEqual(['removeDrawing', 'removeDrawing', 'removeMarkup'])
    store.dispatch(ops)
    expect(store.getSnapshot().markups).toEqual([])
    expect(store.getSnapshot().drawings).toEqual([])
    store.undo()
    expect(store.getSnapshot().drawings).toHaveLength(2)
  })

  /** One horizontal text run on the line 398..414 (baseline 400), from `x1` to `x2`. */
  const lineRun = (x1: number, x2: number, y = 400): TextRun => ({
    str: 'x',
    x: x1,
    y,
    cos: 1,
    sin: 0,
    width: x2 - x1,
    height: 14,
    ascent: 11.2,
  })

  const noteAt = (objNum: number, at: [number, number]): SavedNoteAnnot => ({
    pageIndex: 0,
    objNum,
    type: 'note',
    rect: [at[0], at[1] - 18, at[0] + 20, at[1]],
    color: null,
    author: 'Lee',
    contents: 'Memo',
    timeMs: null,
    inReplyTo: null,
  })

  it('puts the note right of all text on the last line (the page margin), not over it', () => {
    // the selection ends mid-line at 200; the line's text runs to 380 (two runs)
    const runs = [lineRun(40, 210), lineRun(214, 380), lineRun(40, 380, 380)]
    const anchor = noteAnchorFor(q(40, 200), { pw: 600 }, runs)
    expect(anchor[0]).toBeGreaterThanOrEqual(380)
    expect(anchor[0] + 20).toBeLessThanOrEqual(600)
    // the line below (baseline 380) does not push it
    expect(anchor[0]).toBeLessThan(400)
    // no margin: inside the page's right edge
    const full = noteAnchorFor(q(40, 200), { pw: 600 }, [lineRun(40, 598)])
    expect(full[0] + 20).toBeLessThanOrEqual(600)
    // a margin note is still found again with its mark on reopen
    const marked = savedMarkup({ objNum: 70, quads: [q(40, 200)] })
    const links = findNoteLinks(
      [{ saved: marked }],
      pageThreads(snapshot(), 0, [noteAt(71, anchor)]),
    )
    expect(links).toHaveLength(1)
  })

  it.each(['underline', 'squiggly', 'strikeout'] as const)(
    'links a memo with a %s mark too, and deletes both with the replies',
    (type) => {
      const marked = savedMarkup({ objNum: 80, type, quads: [q(40, 200)] })
      const at = noteAnchorFor(q(40, 200), { pw: 600 })
      const root = noteAt(81, at)
      const reply: SavedNoteAnnot = { ...root, objNum: 82, contents: 'Reply', inReplyTo: 81 }
      const links = findNoteLinks([{ saved: marked }], pageThreads(snapshot(), 0, [root, reply]))
      expect(links).toHaveLength(1)
      expect(links[0]!.markup).toEqual({ saved: marked })
      const deleted = linkedDeleteOps(links[0]!).map(
        (op) => (op.annot as { objNum: number }).objNum,
      )
      expect(deleted.sort()).toEqual([80, 81, 82])
    },
  )

  it('adds no light highlight over text another mark type already covers', () => {
    const edits = snapshot({
      markups: [
        { id: 'u1', pageIndex: 0, type: 'underline', color: [...RED], quads: [q(30, 220)] },
      ],
    })
    const ops = linkedNoteOps({
      world: world(edits),
      pageIndex: 0,
      quads: [q(40, 200)],
      noteId: NOTE_ID,
      contents: 'x',
      author: '',
      now: 1,
      page: { pw: 600 },
    })
    expect(opNames(ops)).toEqual(['addDrawing'])
  })

  it('anchors a memo inside a longer highlight at the last line of that highlight, paired', () => {
    const store = linkStore()
    // a two-line highlight; the memo selects a few words of its first line only
    const longer = [q(40, 300), q(40, 250, 380, 396)]
    expect(
      store.dispatch([
        {
          op: 'addMarkup',
          markup: { pageIndex: 0, type: 'highlight', color: [...GREEN], quads: longer },
        },
      ]).failures,
    ).toEqual([])
    const ops = linkedNoteOps({
      world: world(store.getSnapshot()),
      pageIndex: 0,
      quads: [q(60, 120)],
      noteId: NOTE_ID,
      contents: 'Inside',
      author: '',
      now: 1,
      page: { pw: 600 },
    })
    expect(opNames(ops)).toEqual(['addDrawing'])
    const at = (ops[0]!.drawing as { at: [number, number] }).at
    expect(at).toEqual(noteAnchorFor(q(40, 250, 380, 396), { pw: 600 }))
    expect(store.dispatch(ops).failures).toEqual([])
    const s = store.getSnapshot()
    const links = findNoteLinks(
      s.markups.map((m) => ({ pending: m })),
      pageThreads(s, 0, []),
    )
    expect(links).toHaveLength(1)
    expect(links[0]!.markup).toEqual({ pending: s.markups[0] })
    // deleting the pair takes both away
    expect(store.dispatch(linkedDeleteOps(links[0]!)).failures).toEqual([])
    expect(store.getSnapshot().markups).toEqual([])
    expect(store.getSnapshot().drawings).toEqual([])
  })

  it('anchors a memo at the new light highlight when part of the selection is new', () => {
    const edits = snapshot({
      markups: [
        {
          id: 'm1',
          pageIndex: 0,
          type: 'highlight',
          color: [...GREEN],
          quads: [q(40, 200, 380, 396)],
        },
      ],
    })
    // line 1 is new text, line 2 (the selection's last line) is already marked
    const ops = linkedNoteOps({
      world: world(edits),
      pageIndex: 0,
      quads: [q(40, 300), q(40, 200, 380, 396)],
      noteId: NOTE_ID,
      contents: 'x',
      author: '',
      now: 1,
      page: { pw: 600 },
    })
    expect(opNames(ops)).toEqual(['addMarkup', 'addDrawing'])
    const added = (ops[0]!.markup as MarkupInput).quads
    const at = (ops[1]!.drawing as { at: [number, number] }).at
    expect(at).toEqual(noteAnchorFor(added.at(-1)!, { pw: 600 }))
  })

  it('a saved pair deletes the saved highlight and the whole saved thread', () => {
    const marked = savedMarkup({ objNum: 50, quads: [q(40, 200)] })
    const at = noteAnchorFor(q(40, 200), { pw: 600 })
    const base: SavedNoteAnnot = {
      pageIndex: 0,
      objNum: 51,
      type: 'note',
      rect: [at[0], at[1] - 18, at[0] + 20, at[1]],
      color: null,
      author: '',
      contents: 'Root',
      timeMs: 1,
      inReplyTo: null,
    }
    const reply: SavedNoteAnnot = {
      ...base,
      objNum: 52,
      contents: 'Reply',
      timeMs: 2,
      inReplyTo: 51,
    }
    const roots = pageThreads(snapshot(), 0, [base, reply])
    const [link] = findNoteLinks([{ saved: marked }], roots)
    const ops = linkedDeleteOps(link!)
    expect(ops).toEqual([
      { op: 'deleteSavedAnnot', annot: marked },
      { op: 'deleteSavedAnnot', annot: base },
      { op: 'deleteSavedAnnot', annot: reply },
    ])
  })
})

// ── 5. annotation list ──────────────────────────────────────────────────────

describe('annotation list (spec 3.7)', () => {
  const runs0 = [run(40, 400, 152, 'Hello world, friend')] // 8 units a character
  const savedHl = savedMarkup({ objNum: 60, quads: [q(40, 120)], color: [...YELLOW] })
  const areaHl = savedMarkup({ objNum: 61, quads: [q(300, 500, 100, 300)], color: [...GREEN] })
  const otherNote: SavedNoteAnnot = {
    pageIndex: 1,
    objNum: 70,
    type: 'note',
    rect: [100, 600, 120, 618],
    color: [1, 0.8, 0],
    author: 'Park',
    contents: 'Saved note',
    timeMs: null,
    inReplyTo: null,
  }

  function pages(): Map<number, AnnotListPage> {
    return new Map<number, AnnotListPage>([
      [
        0,
        {
          saved: { markups: [areaHl, savedHl], notes: [] },
          runs: runs0,
          authors: new Map([[60, 'Choi']]),
        },
      ],
      [1, { saved: { markups: [], notes: [otherNote] }, runs: [], authors: new Map() }],
      [
        2,
        {
          saved: {
            markups: [savedMarkup({ pageIndex: 2, objNum: 80, quads: [q(40, 90)] })],
            notes: [],
          },
          runs: [],
          authors: new Map(),
        },
      ],
    ])
  }

  it('lists markups and notes in page order, top to bottom, with text, area and author', () => {
    const edits = snapshot({
      markups: [
        {
          id: 'p1',
          pageIndex: 1,
          type: 'strikeout',
          color: [...RED],
          quads: [q(40, 90, 200, 216)],
        },
      ],
      drawings: [
        {
          id: 'ink',
          input: {
            kind: 'ink',
            pageIndex: 0,
            color: [0, 0, 0],
            width: 2,
            points: [
              [1, 1],
              [2, 2],
            ],
          },
        } as never,
      ],
    })
    const rows = collectAnnotList({ edits, pages: pages(), deletedPages: new Set([2]) })
    expect(rows.map((r) => [r.pageIndex, r.kind])).toEqual([
      [0, 'highlight'],
      [0, 'highlight'],
      [1, 'note'],
      [1, 'strikeout'],
    ])
    expect(rows[0]).toMatchObject({ text: 'Hello worl', area: false, author: 'Choi' })
    expect(rows[1]).toMatchObject({ area: true, text: null })
    expect(rows[2]).toMatchObject({ noteContents: 'Saved note', author: 'Park' })
    expect(rows[3]).toMatchObject({ color: RED })
  })

  it('shows a linked highlight + note as one row, and deletes both', () => {
    const at = noteAnchorFor(q(40, 120), { pw: 600 })
    const linkedNote: SavedNoteAnnot = {
      pageIndex: 0,
      objNum: 62,
      type: 'note',
      rect: [at[0], at[1] - 18, at[0] + 20, at[1]],
      color: [1, 0.8, 0],
      author: 'Choi',
      contents: 'About this',
      timeMs: null,
      inReplyTo: null,
    }
    const p = pages()
    p.set(0, { ...p.get(0)!, saved: { markups: [areaHl, savedHl], notes: [linkedNote] } })
    const rows = collectAnnotList({ edits: snapshot(), pages: p, deletedPages: new Set() })
    const page0 = rows.filter((r) => r.pageIndex === 0)
    expect(page0).toHaveLength(2)
    const linked = page0.find((r) => r.linked)!
    expect(linked).toMatchObject({
      kind: 'highlight',
      noteContents: 'About this',
      text: 'Hello worl',
    })
    expect(annotListDeleteOps(linked)).toEqual([
      { op: 'deleteSavedAnnot', annot: savedHl },
      { op: 'deleteSavedAnnot', annot: linkedNote },
    ])
  })

  it('a commented saved markup is one row carrying its comment', () => {
    const p = pages()
    const comment: SavedNoteAnnot = {
      pageIndex: 0,
      objNum: 60,
      type: 'highlight',
      quadPoints: q(40, 120),
      rect: [40, 398, 120, 414],
      color: [...YELLOW],
      author: 'Choi',
      contents: 'Inline comment',
      timeMs: null,
      inReplyTo: null,
    }
    p.set(0, { ...p.get(0)!, saved: { markups: [savedHl], notes: [comment] } })
    const rows = collectAnnotList({ edits: snapshot(), pages: p, deletedPages: new Set() }).filter(
      (r) => r.pageIndex === 0,
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'highlight', noteContents: 'Inline comment' })
  })

  it('hides saved markups pending deletion and follows a page reorder', () => {
    const edits = snapshot({ annotDeletes: [{ id: 'd', annot: savedHl }], order: [1, 0, 2] })
    const rows = collectAnnotList({ edits, pages: pages(), deletedPages: new Set() })
    expect(rows.map((r) => [r.pageIndex, r.kind])).toEqual([
      [1, 'note'],
      [0, 'highlight'],
      [2, 'highlight'],
    ])
  })

  it('loads a page lazily: runs, saved annotations and authors', async () => {
    let pageCalls = 0
    const annots = [
      {
        id: '60R',
        annotationType: 9,
        rect: [40, 398, 120, 414],
        quadPoints: new Float32Array(q(40, 120)),
        color: new Uint8ClampedArray([255, 222, 89]),
        titleObj: { str: 'Choi' },
        contentsObj: { str: '' },
      },
      {
        id: '61R',
        annotationType: 12,
        rect: [0, 0, 1, 1],
        quadPoints: new Float32Array(q(1, 2)),
        title: 'Legacy',
      },
    ]
    const proxy = {
      getPage: async () => {
        pageCalls++
        return {
          getTextContent: async () => ({
            items: [{ str: 'Hello', transform: [12, 0, 0, 12, 40, 400], width: 30, height: 12 }],
            styles: {},
          }),
          getAnnotations: async () => annots,
        }
      },
    }
    const loader = createAnnotListLoader(proxy as never)
    expect(loader.page(0)).toBeUndefined()
    const [a, b] = await Promise.all([loader.load(0), loader.load(0)])
    expect(a).toBe(b)
    expect(loader.page(0)).toBe(a)
    expect(a.runs).toHaveLength(1)
    expect(a.saved.markups.map((m) => m.objNum)).toEqual([60, 61])
    expect(a.authors.get(60)).toBe('Choi')
    expect(a.authors.get(61)).toBe('Legacy')
    const calls = pageCalls
    await loader.load(0)
    expect(pageCalls).toBe(calls)
  })
})

describe('author names shown on screen', () => {
  it('mirrors the PC default author and never shows it', () => {
    const source = readFileSync(resolve(__dirname, '../../pdf/src/main/save-pdf.ts'), 'utf8')
    const pc = /const DEFAULT_ANNOT_AUTHOR = '([^']*)'/.exec(source)
    expect(pc?.[1]).toBe(PC_DEFAULT_ANNOT_AUTHOR)
    expect(shownAuthor(PC_DEFAULT_ANNOT_AUTHOR)).toBeNull()
    expect(shownAuthor('')).toBeNull()
    expect(shownAuthor(undefined)).toBeNull()
    expect(shownAuthor(' Kim ')).toBe('Kim')
  })
})
