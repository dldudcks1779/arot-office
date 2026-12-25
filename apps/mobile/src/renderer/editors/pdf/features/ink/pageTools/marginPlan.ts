// Page margins and note pages of the handwriting tools (spec S11, S13 "margins", "note
// pages") as PC edit ops. No React here: the sheets and the tests call these.
//
// "Add margin" grows a page on the side it is shown on (right or bottom) by a share of its
// shown size; "remove margin" puts the original size back and first deletes, in the same
// batch (one undo step), everything that lies in the margin: saved annotations (picture
// signatures, links and other apps' annotations too) and what this session put there
// (drawings, highlights, moved saved marks, texts, check marks). Form fields are not deleted:
// a margin with one stays, and so does one holding an annotation locked in the file. A locked
// one is judged as a whole: when any of it shows on the page itself it is left as it is.
// Replacing an unsaved margin by another one deletes the same way what the new page would not
// hold.
//
// In the margin means: the page shows it now and would show nothing of it afterwards. Anything
// that stays visible in part is on the page and is kept. Handwriting is judged stroke by stroke,
// because the save joins strokes written in one go into one annotation: what is left of it is
// written again. A signature and an annotation with replies stay or go as one.
import type { PageGeom } from '../../../../../../../../pdf/src/shared/page-geom'
import { geomDispSize, geomUserBox } from '../../../../../../../../pdf/src/shared/page-geom'
import {
  savedOtherSubtypeOf,
  type DrawingInput,
  type NotePaper,
  type PageMarginInput,
  type SavedDrawnSubtype,
} from '../../../../../../../../pdf/src/shared/ipc'
import type {
  PdfRect,
  SavedEditableAnnot,
  SavedOriginalBox,
  SavedPageAnnots,
} from '../../../../../../../../pdf/src/shared/saved-annots'
import {
  savedAnnotKey,
  type LocalAnnotMove,
  type SavedMarkupAnnot,
} from '../../../../../../../../pdf/src/renderer/edit-state'
import {
  inkRewriteOf,
  restOf,
  savedDrawnOf,
} from '../../../../../../../../pdf/src/renderer/ink/ink-erase'
import { copyInkTiming } from '../../../../../../../../pdf/src/renderer/ink/ink-group'
import type { SavedNoteAnnot } from '../../../../../../../../pdf/src/renderer/note-threads'
import type { EditSnapshot, Op } from '../../../edit/types'
import { grownPageGeom, growthOf, shownEdge } from '../../../view/pageGrowth'
import { pendingInkItems, savedInkItems, type InkStrokeItem } from '../layer/inkItems'

export type MarginSide = 'right' | 'bottom'
export type MarginScope = 'current' | 'all'

/**
 * Margin widths offered, as a share of the shown page width, right and bottom alike. Same
 * values and rounding as apps/pdf/src/main/page-margin.ts `MARGIN_STEPS`/`marginAmountForStep`
 * (that module loads pdf-lib, so the screen keeps its own copy; a test checks they agree).
 */
export const MARGIN_STEPS = [0.25, 0.5, 1] as const
export type MarginStep = (typeof MARGIN_STEPS)[number]

/** Largest margin the save contract accepts (setPageMargin) */
const MAX_MARGIN = 14400

/** Box slack, so float noise on an edge does not count as visible */
const BOX_EPSILON = 0.01

const round2 = (v: number): number => Math.round(v * 100) / 100

/** The margin in PDF points for one step; `shownWidth` is the page width as displayed (points). */
export function marginAmountForStep(step: MarginStep, shownWidth: number): number {
  return Math.min(MAX_MARGIN, Math.max(0.01, round2(shownWidth * step)))
}

/** The shown size of a page in PDF points (after rotation, before /UserUnit scaling). */
export function shownPageSize(geom: PageGeom): { width: number; height: number } {
  const unit = geom.userUnit ?? 1
  const { width, height } = geomDispSize(geom)
  return { width: width / unit, height: height / unit }
}

/** The visible box of a page in PDF user space (its current CropBox, as `geom` says). */
export const pageBoxOf = (geom: PageGeom): PdfRect => geomUserBox(geom)

/**
 * The visible box the page goes back to when its saved margin is removed: the CropBox inside
 * the MediaBox, as PDF.js shows it.
 */
export function originalVisibleBox(original: SavedOriginalBox): PdfRect {
  const media = normalized(original.mediaBox)
  if (!original.cropBox) return media
  const crop = normalized(original.cropBox)
  const box: PdfRect = [
    Math.max(media[0], crop[0]),
    Math.max(media[1], crop[1]),
    Math.min(media[2], crop[2]),
    Math.min(media[3], crop[3]),
  ]
  return box[2] > box[0] && box[3] > box[1] ? box : media
}

/**
 * A page without its unsaved margin: the file's page, or the page its pending removal goes
 * back to. `file` is the page as the file has it (its pending rotation included). A new
 * margin is measured from this.
 */
export function marginBaseGeom(file: PageGeom, pending: PageMarginInput | undefined): PageGeom {
  const box = growthOf(pending)?.box
  return grownPageGeom(file, box ? { side: 'right', amount: 0, box } : undefined)
}

/**
 * The pages a margin change applies to: the anchor page or every visible page, only pages of
 * the document itself (a pending blank page has no box in the file yet).
 */
export function marginTargetPages(
  scope: MarginScope,
  anchor: number | null,
  visible: readonly number[],
  documentPages: number,
): number[] {
  const own = visible.filter((p) => p < documentPages)
  if (scope === 'all') return own
  return anchor !== null && own.includes(anchor) ? [anchor] : []
}

/**
 * One `setPageMargin` per page. `geomOf` gives the page as shown without any pending margin
 * (its pending rotation included, `marginBaseGeom`): the page-box edge shown on `side` then
 * is the one that grows, whatever turn comes later. Where the saved margin is pending removal
 * in `margins` it still goes, and the page gets only the new one.
 */
export function growMarginOps(
  pages: readonly number[],
  side: MarginSide,
  step: MarginStep,
  geomOf: (pageIndex: number) => PageGeom,
  margins?: ReadonlyMap<number, PageMarginInput>,
): Op[] {
  return pages.map((pageIndex): Op => ({
    op: 'setPageMargin',
    margin: newMargin(pageIndex, side, step, geomOf(pageIndex), margins?.get(pageIndex)),
  }))
}

function newMargin(
  pageIndex: number,
  side: MarginSide,
  step: MarginStep,
  base: PageGeom,
  pending: PageMarginInput | undefined,
): PageMarginInput {
  const removing = pending && ('remove' in pending || pending.removeSaved) ? pending : null
  return {
    pageIndex,
    side,
    amount: marginAmountForStep(step, shownPageSize(base).width),
    edge: shownEdge(base.rot, side),
    ...(removing
      ? {
          removeSaved: true as const,
          ...(removing.originalBox ? { originalBox: removing.originalBox } : {}),
        }
      : {}),
  }
}

// ── removing a margin ──────────────────────────────────────────────────────

/** What the remove question counts, in the order it lists them. */
export const MARGIN_ITEM_KINDS = [
  'pen',
  'highlighter',
  'note',
  'textBox',
  'shape',
  'signature',
  'link',
  'other',
  'formField',
  'locked',
] as const
export type MarginItemKind = (typeof MARGIN_ITEM_KINDS)[number]

/** What the file says about one page, as far as removing its margin needs it. */
export interface PageMarginFacts {
  /** The saved-annotation read of the page (T9); null when the page could not be read */
  readonly saved: SavedPageAnnots | null
  /** Saved text markups and note comments of the page (pdf.js), to address their deletes */
  readonly markups: readonly SavedMarkupAnnot[]
  readonly notes: readonly SavedNoteAnnot[]
}

/**
 * How a page's margin can be removed: `saved` (the file has a margin record whose box no other
 * app changed: `setPageMargin` remove), `pending` (only an unsaved grow: `clearPageMargin`), or
 * null (no margin, a removal already pending, or another app changed the box: not offered).
 */
export function marginRemovalKind(
  page: number,
  edits: Pick<EditSnapshot, 'margins'>,
  saved: SavedPageAnnots | null | undefined,
): 'saved' | 'pending' | null {
  const pending = edits.margins?.get(page)
  if (pending && 'remove' in pending) return null
  if (saved?.originalBox && !saved.marginBoxChanged) return 'saved'
  return pending ? 'pending' : null
}

/** True when the page box `box` shows a part of `rect` (either corner order; a point too). */
function rectShown(rect: readonly number[], box: PdfRect): boolean {
  const [x1, y1, x2, y2] = normalized(rect)
  return (
    x1 < box[2] - BOX_EPSILON &&
    x2 > box[0] + BOX_EPSILON &&
    y1 < box[3] - BOX_EPSILON &&
    y2 > box[1] + BOX_EPSILON
  )
}

/** True when the line from (ax, ay) to (bx, by), `pad` wide on each side, reaches into `box`. */
function segmentShown(
  [ax, ay, bx, by]: readonly [number, number, number, number],
  pad: number,
  box: PdfRect,
): boolean {
  let from = 0
  let to = 1
  const reach = pad - BOX_EPSILON
  for (const [a, b, low, high] of [
    [ax, bx, box[0] - reach, box[2] + reach],
    [ay, by, box[1] - reach, box[3] + reach],
  ] as const) {
    if (a === b) {
      if (a <= low || a >= high) return false
      continue
    }
    const [p, q] = [(low - a) / (b - a), (high - a) / (b - a)]
    from = Math.max(from, Math.min(p, q))
    to = Math.min(to, Math.max(p, q))
  }
  return from < to
}

/** True when the page box `box` shows a part of the stroke, its width included. */
function strokeShown(item: InkStrokeItem, box: PdfRect): boolean {
  const lineShown = (flat: readonly number[], widths?: readonly number[]): boolean => {
    const last = flat.length / 2 - 1
    if (last < 0) return false
    for (let i = 0; i === 0 || i < last; i++) {
      const j = Math.min(i + 1, last)
      const width = widths ? Math.max(widths[i] ?? 0, widths[j] ?? 0) : item.width
      const line = [flat[2 * i]!, flat[2 * i + 1]!, flat[2 * j]!, flat[2 * j + 1]!] as const
      if (segmentShown(line, width / 2, box)) return true
    }
    return false
  }
  return lineShown(item.points, item.widths) || (item.heads ?? []).some((head) => lineShown(head))
}

function normalized(r: readonly number[]): PdfRect {
  return [
    Math.min(r[0]!, r[2]!),
    Math.min(r[1]!, r[3]!),
    Math.max(r[0]!, r[2]!),
    Math.max(r[1]!, r[3]!),
  ]
}

/** The page area of a pending drawing that is not a stroke (note, link, picture, text box). */
function drawingArea(input: DrawingInput): PdfRect | null {
  switch (input.kind) {
    case 'link':
    case 'image':
    case 'freetext':
      return normalized(input.rect)
    case 'caret':
      return [input.point[0], input.point[1], input.point[0], input.point[1]]
    case 'note':
      // the icon as the save places it
      return [input.at[0], input.at[1] - 18, input.at[0] + 20, input.at[1]]
    default:
      return null
  }
}

function drawingKind(input: DrawingInput): MarginItemKind {
  switch (input.kind) {
    case 'ink':
      if (input.signature || input.formFieldName) return 'signature'
      return input.tool === 'highlighter' ? 'highlighter' : 'pen'
    case 'rect':
    case 'ellipse':
    case 'line':
    case 'arrow':
    case 'measure':
    case 'polygon':
      return 'shape'
    case 'freetext':
      return 'textBox'
    case 'note':
      return 'note'
    case 'image':
      return 'signature'
    case 'link':
      return 'link'
    default:
      return 'other'
  }
}

function savedKind(a: SavedEditableAnnot): MarginItemKind {
  if (a.signature) return 'signature'
  if (a.type === 'ink') return a.inkHighlight ? 'highlighter' : 'pen'
  return a.type === 'freetext' ? 'textBox' : 'shape'
}

/** Kind of a margin annotation by its PDF subtype (for ones the edit read does not list). */
function subtypeKind(subtype: string): MarginItemKind {
  switch (subtype) {
    case 'Ink':
      return 'pen'
    case 'Highlight':
    case 'Underline':
    case 'StrikeOut':
    case 'Squiggly':
      return 'highlighter'
    case 'Text':
      return 'note'
    case 'FreeText':
      return 'textBox'
    case 'Square':
    case 'Circle':
    case 'Line':
    case 'Polygon':
    case 'PolyLine':
      return 'shape'
    case 'Stamp':
      return 'signature'
    case 'Link':
      return 'link'
    case 'Widget':
      return 'formField'
    default:
      return 'other'
  }
}

/** Pen, shape and text-box subtypes by PDF name: one the edit read did not list is still
    deleted by its object number, subtype and /Rect. */
const DRAWN_BY_NAME: ReadonlyMap<string, SavedDrawnSubtype> = new Map([
  ['Ink', 'ink'],
  ['Square', 'square'],
  ['Circle', 'circle'],
  ['Line', 'line'],
  ['Polygon', 'polygon'],
  ['PolyLine', 'polyline'],
  ['FreeText', 'freetext'],
])

/** Kind of a saved pen, shape or text box the page read did not give (its type only). */
const drawnTypeKind = (type: SavedDrawnSubtype): MarginItemKind =>
  type === 'ink' ? 'pen' : type === 'freetext' ? 'textBox' : 'shape'

/** What a margin change takes from the pages, as deletes. */
interface MarginItems {
  readonly ops: Op[]
  readonly counts: Map<MarginItemKind, number>
  readonly blocked: Map<MarginItemKind, number>
  redrawsOthers: boolean
}

const noItems = (): MarginItems => ({
  ops: [],
  counts: new Map(),
  blocked: new Map(),
  redrawsOthers: false,
})

const bump = (m: Map<MarginItemKind, number>, k: MarginItemKind, n = 1) =>
  m.set(k, (m.get(k) ?? 0) + n)

/**
 * Adds to `out` what leaves `page` when its box changes from `now` to `next`: what this session
 * put there and, when the file's own margin goes (`savedMargin`), what the file has there. A
 * saved mark nobody moved stays as it is otherwise: the file's page keeps its box.
 */
function takeLeaving(
  out: MarginItems,
  page: number,
  edits: EditSnapshot,
  fact: PageMarginFacts | null,
  savedMargin: boolean,
  now: PdfRect,
  next: PdfRect,
): void {
  const leaves = (shown: (box: PdfRect) => boolean) => shown(now) && !shown(next)
  const rectLeaves = (rect: readonly number[]) => leaves((box) => rectShown(rect, box))

  /** Which strokes of one drawing or annotation leave; `whole`: all of them or none. */
  const strokesLeaving = (items: readonly InkStrokeItem[], whole: boolean): number[] => {
    const all = items.map((_, i) => i)
    return whole
      ? leaves((box) => items.some((item) => strokeShown(item, box)))
        ? all
        : []
      : all.filter((i) => leaves((box) => strokeShown(items[i]!, box)))
  }
  const others = (items: readonly InkStrokeItem[], gone: readonly number[]): number[] => {
    const off = new Set(gone)
    return items.map((_, i) => i).filter((i) => !off.has(i))
  }
  const countStrokes = (kind: MarginItemKind, n: number) =>
    bump(out.counts, kind, kind === 'signature' ? 1 : n)

  // ── saved pens, shapes and text boxes, where this session moved them ──
  const deleting = new Set(
    edits.annotDeletes.filter((d) => d.annot.pageIndex === page).map((d) => d.annot.objNum),
  )
  const moves = new Map<string, LocalAnnotMove>()
  for (const m of edits.annotMoves ?? [])
    if (m.annot.pageIndex === page) moves.set(savedAnnotKey(m.annot), m)
  const editable = new Set<number>()
  for (const own of fact?.saved?.annots ?? []) {
    editable.add(own.objNum)
    if (deleting.has(own.objNum)) continue
    const annot = savedDrawnOf(own)
    const move = moves.get(savedAnnotKey(annot))
    moves.delete(savedAnnotKey(annot))
    if (!savedMargin && !move) continue
    const [dx, dy] = [move?.dx ?? 0, move?.dy ?? 0]
    const clear: Op[] = move ? [{ op: 'clearSavedAnnotMove', annot }] : []
    const items = savedInkItems(own, dx, dy)
    if (own.locked) {
      const inMargin =
        items.length > 0 ? strokesLeaving(items, true).length > 0 : rectLeaves(own.rect)
      if (inMargin) bump(out.blocked, 'locked')
      continue
    }
    if (items.length === 0) {
      if (!rectLeaves(shiftedRect(own.rect, dx, dy))) continue
      out.ops.push(...clear, { op: 'deleteSavedAnnot', annot })
      bump(out.counts, savedKind(own))
      continue
    }
    const gone = strokesLeaving(items, own.signature || own.hasReplies)
    if (gone.length === 0) continue
    countStrokes(savedKind(own), gone.length)
    if (own.type !== 'ink' || gone.length === items.length) {
      out.ops.push(...clear, { op: 'deleteSavedAnnot', annot })
      continue
    }
    const placed = { ...own, paths: items.map((item) => [...item.points]) }
    out.ops.push(...clear, {
      op: 'rewriteSavedAnnot',
      annot,
      drawings: [inkRewriteOf(placed, others(items, gone))],
    })
    if (!own.ours) out.redrawsOthers = true
  }
  // moved ones the page read did not give
  for (const { annot, dx, dy } of moves.values()) {
    if (!rectLeaves(shiftedRect(annot.rect, dx, dy))) continue
    out.ops.push({ op: 'clearSavedAnnotMove', annot }, { op: 'deleteSavedAnnot', annot })
    bump(out.counts, drawnTypeKind(annot.type))
  }

  // ── everything else the file has in the margin ──
  if (savedMargin) {
    const markups = new Map((fact?.markups ?? []).map((a) => [a.objNum, a]))
    const notes = new Map((fact?.notes ?? []).map((a) => [a.objNum, a]))
    for (const { objNum, subtype, rect, locked } of fact?.saved?.marginAnnots ?? []) {
      if (objNum !== null && (deleting.has(objNum) || editable.has(objNum))) continue
      if (!rectLeaves(rect)) continue
      if (locked && subtypeKind(subtype) !== 'formField') {
        bump(out.blocked, 'locked')
        continue
      }
      const markup = objNum !== null ? markups.get(objNum) : undefined
      const note = objNum !== null ? notes.get(objNum) : undefined
      if (markup || note) {
        out.ops.push({ op: 'deleteSavedAnnot', annot: markup ?? note })
        bump(out.counts, markup ? 'highlighter' : 'note')
        continue
      }
      // a picture signature, a link, another app's annotation (spec S11), or a pen, shape
      // or text box the edit read did not list: addressed by number, subtype and /Rect
      const type = savedOtherSubtypeOf(subtype) ?? DRAWN_BY_NAME.get(subtype)
      if (objNum !== null && type) {
        out.ops.push({
          op: 'deleteSavedAnnot',
          annot: { pageIndex: page, objNum, type, rect: [...rect] },
        })
        bump(out.counts, subtypeKind(subtype))
        continue
      }
      bump(out.blocked, subtypeKind(subtype))
    }
  }

  // ── what this session made ──
  for (const m of edits.markups) {
    if (m.pageIndex !== page || m.quads.length === 0) continue
    const xs = m.quads.flatMap((q) => q.filter((_, i) => i % 2 === 0))
    const ys = m.quads.flatMap((q) => q.filter((_, i) => i % 2 === 1))
    if (!rectLeaves([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)])) continue
    out.ops.push({ op: 'removeMarkup', id: m.id })
    bump(out.counts, 'highlighter')
  }
  for (const d of edits.drawings) {
    const { input } = d
    if (input.pageIndex !== page) continue
    const kind = drawingKind(input)
    const items = pendingInkItems(d)
    if (items.length === 0) {
      const area = drawingArea(input)
      if (!area || !rectLeaves(area)) continue
      out.ops.push({ op: 'removeDrawing', id: d.id })
      bump(out.counts, kind)
      continue
    }
    const gone = strokesLeaving(items, kind === 'signature')
    if (gone.length === 0) continue
    countStrokes(kind, gone.length)
    out.ops.push({ op: 'removeDrawing', id: d.id })
    if (input.kind !== 'ink' || gone.length === items.length) continue
    const rest = restOf(input, others(items, gone))
    copyInkTiming(input, rest)
    out.ops.push({ op: 'addDrawing', drawing: rest })
  }
  for (const { id, input } of edits.textInserts) {
    // a text goes by where it starts: how far it runs is known only to the save
    const [x, y] = input.origin
    if (input.pageIndex !== page || !rectLeaves([x, y, x, y])) continue
    out.ops.push({ op: 'removeTextInsert', id })
    bump(out.counts, 'textBox')
  }
  for (const { id, input } of edits.imageEdits) {
    if (input.kind !== 'insertImage' || input.pageIndex !== page || !rectLeaves(input.rect))
      continue
    out.ops.push({ op: 'removeImageEdit', id })
    bump(out.counts, 'other')
  }
}

const shiftedRect = (r: readonly number[], dx: number, dy: number): PdfRect => [
  r[0]! + dx,
  r[1]! + dy,
  r[2]! + dx,
  r[3]! + dy,
]

export interface MarginRemovalPlan {
  /** The pages whose margin goes */
  readonly pages: readonly number[]
  /** Deletes first, then the margin ops: one batch, one undo step */
  readonly ops: readonly Op[]
  /** What the deletes remove, by kind; handwriting by the stroke */
  readonly counts: ReadonlyMap<MarginItemKind, number>
  /** Another app's handwriting stays in part and is redrawn (the once-per-document notice) */
  readonly redrawsOthers: boolean
  /**
   * Saved annotations in the margin this app cannot delete (form fields, annotations locked in
   * the file or without an object number, markups and notes the pdf.js read did not list, kinds
   * the save does not know): the margin must stay while they are there.
   */
  readonly blocked: ReadonlyMap<MarginItemKind, number>
}

/**
 * The batch that removes the margin of `pages` and deletes what lies in it. `facts(p)` is the
 * file's read of page p, `fileGeom(p)` the page as the file has it (its pending rotation
 * included). Pages with nothing to remove are left out.
 */
export function planMarginRemoval(
  pages: readonly number[],
  edits: EditSnapshot,
  facts: (pageIndex: number) => PageMarginFacts | null,
  fileGeom: (pageIndex: number) => PageGeom,
): MarginRemovalPlan {
  const items = noItems()
  const marginOps: Op[] = []
  const done: number[] = []
  for (const page of pages) {
    const fact = facts(page)
    const kind = marginRemovalKind(page, edits, fact?.saved)
    if (kind === null) continue
    done.push(page)
    const file = fileGeom(page)
    const pending = edits.margins?.get(page)
    // an unsaved margin in place of the saved one: that one stays removed
    const removing = pending && 'removeSaved' in pending && pending.removeSaved === true
    const now = pageBoxOf(grownPageGeom(file, growthOf(pending)))
    const next =
      kind === 'saved'
        ? originalVisibleBox(fact!.saved!.originalBox!)
        : pageBoxOf(marginBaseGeom(file, pending))
    takeLeaving(items, page, edits, fact, kind === 'saved', now, next)
    marginOps.push(
      kind === 'saved' || removing
        ? { op: 'setPageMargin', margin: { pageIndex: page, remove: true, originalBox: next } }
        : { op: 'clearPageMargin', pageIndex: page },
    )
  }
  return { ...items, pages: done, ops: [...items.ops, ...marginOps] }
}

/**
 * The batch that adds a margin to `pages`. A page keeps one unsaved margin, so a new one takes
 * the place of the old: what was written in the old one and is off the page then is deleted
 * with it, and counted for the question. `fileGeom(p)` as for the removal; `saved(p)` is the
 * file's read when there is one (without it a moved saved ink goes or stays as a whole).
 */
export function planMarginGrow(
  pages: readonly number[],
  side: MarginSide,
  step: MarginStep,
  edits: EditSnapshot,
  fileGeom: (pageIndex: number) => PageGeom,
  saved: (pageIndex: number) => SavedPageAnnots | null | undefined = () => null,
): Pick<MarginRemovalPlan, 'ops' | 'counts' | 'redrawsOthers'> {
  const items = noItems()
  const marginOps: Op[] = []
  for (const pageIndex of pages) {
    const file = fileGeom(pageIndex)
    const pending = edits.margins?.get(pageIndex)
    const margin = newMargin(pageIndex, side, step, marginBaseGeom(file, pending), pending)
    const now = pageBoxOf(grownPageGeom(file, growthOf(pending)))
    const next = pageBoxOf(grownPageGeom(file, growthOf(margin)))
    const fact = { saved: saved(pageIndex) ?? null, markups: [], notes: [] }
    takeLeaving(items, pageIndex, edits, fact, false, now, next)
    marginOps.push({ op: 'setPageMargin', margin })
  }
  return {
    ops: [...items.ops, ...marginOps],
    counts: items.counts,
    redrawsOthers: items.redrawsOthers,
  }
}

/** The counted kinds in list order, for the question text. */
export function countedKinds(
  counts: ReadonlyMap<MarginItemKind, number>,
): { kind: MarginItemKind; n: number }[] {
  return MARGIN_ITEM_KINDS.filter((k) => (counts.get(k) ?? 0) > 0).map((kind) => ({
    kind,
    n: counts.get(kind)!,
  }))
}

// ── note pages ─────────────────────────────────────────────────────────────

export const NOTE_PAPERS: readonly NotePaper[] = ['blank', 'lined', 'grid']

/** localStorage key: the paper last picked for a note page (device only, spec S16 7). */
export const NOTE_PAPER_KEY = 'ieum.mobile.pdf.notePaper'

/** The remembered paper; lined the first time. */
export function loadNotePaper(): NotePaper {
  try {
    const v = typeof window !== 'undefined' ? window.localStorage.getItem(NOTE_PAPER_KEY) : null
    return NOTE_PAPERS.includes(v as NotePaper) ? (v as NotePaper) : 'lined'
  } catch {
    return 'lined'
  }
}

export function saveNotePaper(paper: NotePaper): void {
  try {
    window.localStorage.setItem(NOTE_PAPER_KEY, paper)
  } catch {
    // storage off (private mode): the choice is just not remembered
  }
}
