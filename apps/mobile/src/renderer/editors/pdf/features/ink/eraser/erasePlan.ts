// What one stretch of the mobile eraser removes (spec S7, S12): the page's pen strokes, shapes,
// hand highlighter strokes (the ink layer's stroke list) and text highlights (highlight,
// underline, squiggly, strikeout) the trail touches, turned into edit ops.
//
// - Mode "stroke" takes a touched stroke whole; mode "part" cuts out only where the trail went
//   (the ink engine's `eraseParts`), so a stroke may become two. A text highlight always goes
//   whole, in either mode.
// - Filter "pen" is pen strokes and shapes, "highlighter" the two highlighters, "all" both.
// - Never touched: signatures (marked or bound to a signature field), text boxes, notes, links,
//   form fields and page content (none of them is in the stroke list), and a text highlight
//   carrying a memo: it is skipped and reported (`skippedMemo`), since only its strip deletes it.
//   What is locked in the file is skipped and reported the same way (`skippedLocked`).
// - A pending drawing losing some strokes or parts is replaced by one drawing of what is left
//   (a cut shape becomes ballpoint ink). A saved annotation losing all of it is deleted; losing
//   some of it is rewritten with what is left (`rewriteSavedAnnot`, author and date kept), which
//   redraws another app's handwriting (`redrawsOthers`, the once-per-document notice). An
//   annotation with replies can only be deleted whole; when that takes more than the trail went
//   over, the plan says so (`deletedWhole`). A saved annotation moved in place has its move
//   dropped in the same batch, and what is left is written where it shows.
//
// Everything is in PDF user space; the trail is [x, y, radius, …].
import {
  eraseParts,
  hitTargets,
  type InkPath,
  type InkTarget,
  type XY,
} from '@genoffice/ink-engine'
import { quadToRect, type LocalMarkup } from '../../../../../../../../pdf/src/renderer/annotations'
import type { LocalDrawing } from '../../../../../../../../pdf/src/renderer/DrawLayer'
import {
  savedAnnotKey,
  type LocalAnnotMove,
  type SavedMarkupAnnot,
} from '../../../../../../../../pdf/src/renderer/edit-state'
import { savedDrawnOf } from '../../../../../../../../pdf/src/renderer/ink/ink-erase'
import {
  inkOutlineFromWidths,
  type InkDrawing,
} from '../../../../../../../../pdf/src/renderer/ink/ink-stroke'
import type { SavedNoteAnnot } from '../../../../../../../../pdf/src/renderer/note-threads'
import {
  markupKey,
  markupsWithMemo as sharedMarkupsWithMemo,
} from '../../../../../../../../pdf/src/renderer/note-links'
import type { DrawingInput, InkTool } from '../../../../../../../../pdf/src/shared/ipc'
import {
  rewriteInkTool,
  type SavedEditableAnnot,
} from '../../../../../../../../pdf/src/shared/saved-annots'
import type { EditSnapshot, Op } from '../../../edit/types'
import { pageThreads } from '../../annot/noteOps'
import { isLockedMarkup, type MarkupMatch } from '../../annot/markupOps'
import { inkStrokeTargets, type InkStrokeItem } from '../layer/inkItems'

/** The key of a text markup in `EraseWorld.memo` (note-links.ts). */
export { markupKey }

/** Whole strokes, or only the parts the trail went over. */
export type EraserMode = 'stroke' | 'part'
/** What the eraser takes: everything, pen strokes and shapes, or the two highlighters. */
export type EraserFilter = 'all' | 'pen' | 'highlighter'

export const ERASER_MODES: readonly EraserMode[] = ['stroke', 'part']
export const ERASER_FILTERS: readonly EraserFilter[] = ['all', 'pen', 'highlighter']

export interface EraserOptions {
  readonly mode: EraserMode
  readonly filter: EraserFilter
}

/** What the eraser sees of one page. */
export interface EraseWorld {
  readonly pageIndex: number
  /** The page's strokes, saved and pending (the ink layer's `pageInkStrokes`). */
  readonly items: readonly InkStrokeItem[]
  /** Pending drawings (any page; looked up by id). */
  readonly drawings: readonly LocalDrawing[]
  /** Pending text markups (any page; the page's are used). */
  readonly markups: readonly LocalMarkup[]
  /** The page's saved text markups not pending deletion. */
  readonly savedMarkups: readonly SavedMarkupAnnot[]
  /** Pending in-place moves of saved annotations. */
  readonly annotMoves: readonly LocalAnnotMove[]
  /** Keys (`markupKey`) of the page's text markups that carry a memo. */
  readonly memo: ReadonlySet<string>
}

export interface ErasePlan {
  readonly ops: Op[]
  /** A touched text highlight was left because it carries a memo. */
  readonly skippedMemo: boolean
  /** The trail went over something locked in the file, which stays. */
  readonly skippedLocked: boolean
  /** A rewrite redraws another app's handwriting (the once-per-document notice). */
  readonly redrawsOthers: boolean
  /** An annotation with replies went whole although some of it was not touched. */
  readonly deletedWhole: boolean
  /** New drawings that stand for a pending one (the caller carries its writing time over). */
  readonly replacedDrawings: readonly { readonly from: DrawingInput; readonly to: DrawingInput }[]
}

/**
 * The page's text markups that carry a memo (`markupKey` keys): the markup + note pairs of
 * decision 0229 (6), and a saved markup that is itself the root of a comment thread. The
 * rule is the PC renderer's (note-links.ts), which the PC eraser uses too.
 */
export function markupsWithMemo(
  edits: EditSnapshot,
  pageIndex: number,
  savedMarkups: readonly SavedMarkupAnnot[],
  savedNotes: readonly SavedNoteAnnot[],
): Set<string> {
  return sharedMarkupsWithMemo(
    edits.markups,
    pageIndex,
    savedMarkups,
    pageThreads(edits, pageIndex, savedNotes),
  )
}

const isHighlighterItem = (item: InkStrokeItem): boolean =>
  item.kind === 'ink' && item.tool === 'highlighter'

/** Whether the filter lets the eraser take this stroke. */
export function eraserTakes(filter: EraserFilter, item: InkStrokeItem): boolean {
  if (item.protected) return false
  if (filter === 'all') return true
  return (filter === 'highlighter') === isHighlighterItem(item)
}

const pairs = (flat: readonly number[]): XY[] => {
  const out: XY[] = []
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!])
  return out
}

/** One path left of a stroke: its centre line and, for the fountain pen, its widths. */
interface Kept {
  readonly points: number[]
  readonly widths?: number[]
  /** The stroke's own outline, while it is untouched. */
  readonly outline?: readonly number[]
}

const keptWhole = (item: InkStrokeItem): Kept => ({
  points: [...item.points],
  ...(item.widths ? { widths: [...item.widths] } : {}),
  ...(item.outline ? { outline: item.outline } : {}),
})

const keptPiece = (piece: InkPath): Kept => ({
  points: piece.points.flat(),
  ...(piece.widths && piece.widths.length === piece.points.length
    ? { widths: [...piece.widths] }
    : {}),
})

/** The paths, widths and outlines of an ink made of `kept` (widths only for a full set). */
function inkPathsOf(
  kept: readonly Kept[],
  tool: InkTool | undefined,
  width: number,
): Pick<InkDrawing, 'paths' | 'widths' | 'outlines'> {
  const paths = kept.map((k) => k.points)
  if (
    tool !== 'fountain' ||
    !kept.every((k) => k.widths && k.widths.length * 2 === k.points.length)
  )
    return { paths }
  return {
    paths,
    widths: kept.map((k) => k.widths!),
    outlines: kept.map((k) =>
      k.outline ? [...k.outline] : inkOutlineFromWidths(k.points, k.widths!, width),
    ),
  }
}

/** The drawing that stands for pending drawing `d` with only `kept` of it left. */
function pendingRest(d: DrawingInput, kept: readonly Kept[]): InkDrawing {
  const base = d as DrawingInput & {
    color: [number, number, number]
    width: number
    replaces?: string
    authorRaw?: string
    creationDateRaw?: string
  }
  if (d.kind === 'ink') {
    // the old widths and outlines belong to the strokes as they were
    const rest: InkDrawing = { ...d }
    delete rest.widths
    delete rest.outlines
    return { ...rest, ...inkPathsOf(kept, d.tool, d.width) }
  }
  // a cut shape is what is left of its outline, as ballpoint ink of its color and width
  return {
    kind: 'ink',
    pageIndex: d.pageIndex,
    color: [...base.color],
    width: base.width,
    tool: 'ballpoint',
    paths: kept.map((k) => k.points),
    ...(base.replaces !== undefined ? { replaces: base.replaces } : {}),
    ...(base.authorRaw !== undefined ? { authorRaw: base.authorRaw } : {}),
    ...(base.creationDateRaw !== undefined ? { creationDateRaw: base.creationDateRaw } : {}),
  }
}

/** The drawing that rewrites saved annotation `a` with only `kept` of it left. */
function savedRest(a: SavedEditableAnnot, kept: readonly Kept[]): InkDrawing {
  const tool = rewriteInkTool(a)
  const width = a.type === 'freetext' ? 1 : a.width
  const color =
    a.type === 'ink' ? a.color : a.type === 'freetext' ? [0, 0, 0] : (a.color ?? [0, 0, 0])
  const out: InkDrawing = {
    kind: 'ink',
    pageIndex: a.pageIndex,
    color: [color[0]!, color[1]!, color[2]!],
    width,
    tool,
    ...inkPathsOf(kept, tool, width),
    ...(a.authorRaw !== undefined ? { authorRaw: a.authorRaw } : {}),
    ...(a.creationDateRaw !== undefined ? { creationDateRaw: a.creationDateRaw } : {}),
  }
  return out
}

type Box = readonly [number, number, number, number]

const boxes = new WeakMap<InkStrokeItem, Box>()

/** The stroke's bounds widened by half its widest width (cached per stroke object). */
function itemBox(item: InkStrokeItem): Box {
  let box = boxes.get(item)
  if (!box) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    const p = item.points
    for (let i = 0; i + 1 < p.length; i += 2) {
      x0 = Math.min(x0, p[i]!)
      x1 = Math.max(x1, p[i]!)
      y0 = Math.min(y0, p[i + 1]!)
      y1 = Math.max(y1, p[i + 1]!)
    }
    let widest = item.width
    for (const w of item.widths ?? []) widest = Math.max(widest, w)
    const half = widest / 2
    box = [x0 - half, y0 - half, x1 + half, y1 + half]
    boxes.set(item, box)
  }
  return box
}

/** The trail's bounds widened by its largest radius. */
function trailBox(trail: readonly number[]): Box {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 2 < trail.length; i += 3) {
    const r = trail[i + 2]!
    x0 = Math.min(x0, trail[i]! - r)
    x1 = Math.max(x1, trail[i]! + r)
    y0 = Math.min(y0, trail[i + 1]! - r)
    y1 = Math.max(y1, trail[i + 1]! + r)
  }
  return [x0, y0, x1, y1]
}

const overlaps = (a: Box, b: Box): boolean =>
  a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]

/** A stroke's owner: a pending drawing or a saved annotation, with every one of its strokes. */
interface Owner {
  readonly items: InkStrokeItem[]
  /** By stroke (index into `items`): null untouched, else what is left of it. */
  readonly left: (Kept[] | null)[]
}

export function planInkErase(
  world: EraseWorld,
  trail: readonly number[],
  options: EraserOptions,
): ErasePlan {
  const ops: Op[] = []
  const replacedDrawings: { from: DrawingInput; to: DrawingInput }[] = []
  let skippedMemo = false
  let skippedLocked = false
  let redrawsOthers = false
  let deletedWhole = false
  if (trail.length < 3)
    return { ops, skippedMemo, skippedLocked, redrawsOthers, deletedWhole, replacedDrawings }

  // every stroke of an owner, so what is left can be written again
  const owners = new Map<string, Owner>()
  const ownerKey = (item: InkStrokeItem) =>
    item.source === 'pending' ? `d:${item.drawingId}` : `s:${savedAnnotKey(item.saved!)}`
  for (const item of world.items) {
    const key = ownerKey(item)
    let owner = owners.get(key)
    if (!owner) owners.set(key, (owner = { items: [], left: [] }))
    owner.items.push(item)
    owner.left.push(null)
  }

  // only strokes near the trail go to the engine: a page may hold thousands
  const reach = trailBox(trail)
  const candidates = world.items.filter(
    (item) => eraserTakes(options.filter, item) && overlaps(itemBox(item), reach),
  )
  const touch = (item: InkStrokeItem, left: Kept[]) => {
    if (item.saved?.locked) {
      skippedLocked = true
      return
    }
    const owner = owners.get(ownerKey(item))!
    owner.left[owner.items.indexOf(item)] = left
  }

  // text highlights: whole, in either mode
  const takesMarkups = options.filter !== 'pen'
  const markupTargets: InkTarget[] = []
  const markupOwners: MarkupMatch[] = []
  if (takesMarkups) {
    for (const m of world.markups) {
      if (m.pageIndex !== world.pageIndex) continue
      for (const q of m.quads) {
        markupTargets.push({ kind: 'rect', rect: quadToRect(q) })
        markupOwners.push({ pending: m })
      }
    }
    for (const m of world.savedMarkups) {
      for (const q of m.quads) {
        markupTargets.push({ kind: 'rect', rect: quadToRect(q) })
        markupOwners.push({ saved: m })
      }
    }
  }

  const hitMarkups = new Map<string, MarkupMatch>()
  if (options.mode === 'stroke') {
    const targets = [...inkStrokeTargets(candidates), ...markupTargets]
    if (targets.length > 0) {
      for (const i of hitTargets(targets, [...trail])) {
        if (i < candidates.length) touch(candidates[i]!, [])
        else {
          const m = markupOwners[i - candidates.length]!
          hitMarkups.set(markupKey(m), m)
        }
      }
    }
  } else {
    if (candidates.length > 0) {
      const paths: InkPath[] = candidates.map((item) => ({
        points: pairs(item.points),
        width: item.width,
        ...(item.widths && item.widths.length * 2 === item.points.length
          ? { widths: [...item.widths] }
          : {}),
      }))
      eraseParts(paths, [...trail]).forEach((pieces, i) => {
        if (pieces !== null) touch(candidates[i]!, pieces.map(keptPiece))
      })
    }
    if (markupTargets.length > 0) {
      for (const i of hitTargets(markupTargets, [...trail])) {
        const m = markupOwners[i]!
        hitMarkups.set(markupKey(m), m)
      }
    }
  }

  const moved = new Set(world.annotMoves.map((m) => savedAnnotKey(m.annot)))
  for (const owner of owners.values()) {
    if (owner.left.every((l) => l === null)) continue
    const kept = owner.items.flatMap((item, i) => owner.left[i] ?? [keptWhole(item)])
    const first = owner.items[0]!
    if (first.source === 'pending') {
      const drawing = world.drawings.find((d) => d.id === first.drawingId)
      if (!drawing) continue
      ops.push({ op: 'removeDrawing', id: drawing.id })
      if (kept.length > 0) {
        const rest = pendingRest(drawing.input, kept)
        ops.push({ op: 'addDrawing', drawing: rest })
        replacedDrawings.push({ from: drawing.input, to: rest })
      }
      continue
    }
    const annot = first.saved!
    if (moved.has(savedAnnotKey(annot))) {
      ops.push({ op: 'clearSavedAnnotMove', annot: savedDrawnOf(annot) })
    }
    if (kept.length === 0 || annot.hasReplies) {
      ops.push({ op: 'deleteSavedAnnot', annot: savedDrawnOf(annot) })
      if (kept.length > 0) deletedWhole = true
      continue
    }
    ops.push({
      op: 'rewriteSavedAnnot',
      annot: savedDrawnOf(annot),
      drawings: [savedRest(annot, kept)],
    })
    if (!first.ours) redrawsOthers = true
  }

  for (const [key, m] of hitMarkups) {
    if (isLockedMarkup(m)) {
      skippedLocked = true
      continue
    }
    if (world.memo.has(key)) {
      skippedMemo = true
      continue
    }
    ops.push(
      'pending' in m
        ? { op: 'removeMarkup', id: m.pending.id }
        : { op: 'deleteSavedAnnot', annot: m.saved },
    )
  }
  return { ops, skippedMemo, skippedLocked, redrawsOthers, deletedWhole, replacedDrawings }
}
