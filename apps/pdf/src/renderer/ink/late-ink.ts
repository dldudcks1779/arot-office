/**
 * Changes made to pen strokes, shapes and text boxes while a save was writing them (spec S13).
 *
 * The rule: once the save has landed, what is shown and what the next save writes are what the
 * person had when the reload finished, whatever was done, undone or redone while it ran.
 *
 * Pending edits count from the file as it was before the save. The reload drops those the save
 * took along; the rest have to count from the new file. A later move is counted from where the
 * file has the box now (leftAfterSave). Anything the save wrote that is not as it was sent
 * turns the annotation the save made of it into what the person has now (lateInk,
 * lateInkEdits), and that includes an undo: an annotation the save deleted or rewrote comes
 * back with the content it was read with. Another program's look cannot be written back; its
 * content is.
 */
import { MARKUP_COLORS, quadToRect, type LocalMarkup, type PageGeom } from '../annotations'
import type { LocalDrawing } from '../DrawLayer'
import type { Op } from '../edit-ops'
import {
  isSavedDrawnAnnot,
  rectsNear,
  savedAnnotKey,
  type LocalAnnotDelete,
  type LocalAnnotMove,
  type SavedDrawnAnnot,
  type SavedMarkupAnnot,
} from '../edit-state'
import type { DrawingInput, MarkupInput } from '../../shared/ipc'
import type { SavedEditableAnnot, SavedInkRead } from '../../shared/saved-annots'
import { geomDispSize } from '../../shared/page-geom'
import { inkRewriteOf, savedDrawnOf } from './ink-erase'
import { freeTextViewBox, plainFreeText } from './ink-text'
import { savedTextStyle, uprightRect } from './ink-textbox'

/** The remap of a page's original index to its index in the saved file */
type PageMap = ReadonlyMap<number, number>

const NOTHING_LEFT = 1e-6

/** `annot` where a save that moved it by `w` left it (as it is when it was read after the save) */
function afterMove<T extends SavedDrawnAnnot>(annot: T, w: LocalAnnotMove | undefined): T {
  if (!w || !rectsNear(annot.rect, w.annot.rect, 0.01)) return annot
  const [x0, y0, x1, y1] = annot.rect
  return { ...annot, rect: [x0 + w.dx, y0 + w.dy, x1 + w.dx, y1 + w.dy] }
}

/** A saved annotation an open editor holds, as the file has it after the save */
export function annotAfterSave<T extends SavedDrawnAnnot>(
  annot: T,
  written: readonly LocalAnnotMove[],
  pageMap: PageMap,
): T | null {
  const pageIndex = pageMap.get(annot.pageIndex)
  if (pageIndex === undefined) return null
  const key = savedAnnotKey(annot)
  const moved = afterMove(
    annot,
    written.find((w) => savedAnnotKey(w.annot) === key),
  )
  return pageIndex === moved.pageIndex ? moved : { ...moved, pageIndex }
}

/**
 * The pending moves and deletes left after a save.
 *
 * `written` and `deleted` are the moves and deletes it did (without the ones it had to skip),
 * `sentMoves` and `sentDeletes` the ids it took along. A move's dx/dy are a total from the
 * saved place, so what is left of a later one is its total less what is in the file now; a
 * move taken back during the save leaves the way back. An annotation the save deleted has
 * nothing left to move or delete, whoever holds it now (lateInk brings it back).
 */
export function leftAfterSave(d: {
  moves: readonly LocalAnnotMove[]
  deletes: readonly LocalAnnotDelete[]
  written: readonly LocalAnnotMove[]
  deleted: readonly LocalAnnotDelete[]
  sentMoves: ReadonlySet<string>
  sentDeletes: ReadonlySet<string>
  pageMap: PageMap
  newId: () => string
}): { moves: LocalAnnotMove[]; deletes: LocalAnnotDelete[] } {
  const { written, pageMap } = d
  const place = <T extends SavedDrawnAnnot>(annot: T) => annotAfterSave(annot, written, pageMap)
  const gone = new Set(d.deleted.map((x) => savedAnnotKey(x.annot)))
  const deletes = d.deletes.flatMap((x): LocalAnnotDelete[] => {
    if (d.sentDeletes.has(x.id) || gone.has(savedAnnotKey(x.annot))) return []
    // the object number may be stale after the rewrite; the save path's subtype and rect
    // fallback still finds the annotation
    if (isSavedDrawnAnnot(x.annot)) {
      const annot = place(x.annot)
      return annot ? [annot === x.annot ? x : { ...x, annot }] : []
    }
    const pageIndex = pageMap.get(x.annot.pageIndex)
    if (pageIndex === undefined) return []
    return [pageIndex === x.annot.pageIndex ? x : { ...x, annot: { ...x.annot, pageIndex } }]
  })
  const moves = d.moves.flatMap((m): LocalAnnotMove[] => {
    if (d.sentMoves.has(m.id) || gone.has(savedAnnotKey(m.annot))) return []
    const annot = place(m.annot)
    if (!annot) return []
    const w = written.find((x) => savedAnnotKey(x.annot) === savedAnnotKey(m.annot))
    const dx = m.dx - (w?.dx ?? 0)
    const dy = m.dy - (w?.dy ?? 0)
    if (Math.abs(dx) < NOTHING_LEFT && Math.abs(dy) < NOTHING_LEFT) return []
    return [annot === m.annot && !w ? m : { ...m, annot, dx, dy }]
  })
  const held = new Set(
    [...d.moves, ...d.deletes].map((x) =>
      isSavedDrawnAnnot(x.annot) ? savedAnnotKey(x.annot) : '',
    ),
  )
  for (const w of written) {
    if (held.has(savedAnnotKey(w.annot))) continue
    const annot = place(w.annot)
    if (annot) moves.push({ id: d.newId(), annot, dx: 0 - w.dx, dy: 0 - w.dy })
  }
  return { moves, deletes }
}

/** A pen stroke, shape or text box the save took along that is not as it was sent */
export interface LateInk {
  /** Its page before the save */
  pageIndex: number
  /** What the save wrote of it */
  wrote: readonly LocalDrawing[]
  /** What the person has of it now as pending drawings; none when it was removed */
  now: readonly LocalDrawing[]
  /** What the person has now when it is the annotation from before the save again (undone) */
  back: SavedEditableAnnot | null
}

/** The kinds a save writes as an annotation that can be found again and edited */
const FINDABLE: ReadonlySet<DrawingInput['kind']> = new Set([
  'ink',
  'rect',
  'ellipse',
  'line',
  'arrow',
  'measure',
  'polygon',
  'freetext',
])

const replacesOf = (d: DrawingInput): string | undefined =>
  'replaces' in d ? d.replaces : undefined

/** `a` shifted by its pending in-place move, geometry and all */
function shiftedAnnot(a: SavedEditableAnnot, m: LocalAnnotMove | undefined): SavedEditableAnnot {
  if (!m) return a
  const flat = (v: readonly number[]) => v.map((n, i) => n + (i % 2 === 0 ? m.dx : m.dy))
  const rect = flat(a.rect) as [number, number, number, number]
  if (a.type === 'freetext') return { ...a, rect }
  return a.type === 'ink'
    ? { ...a, rect, paths: a.paths.map(flat) }
    : { ...a, rect, points: flat(a.points) }
}

/**
 * What the save took along and the person has changed since.
 *
 * Everything pending counts from the file before the save (F0): `sent` is what the save wrote
 * of it, `now` what the person has. A new drawing is compared by its id. An annotation of F0
 * the save deleted or rewrote is compared as a whole, whatever holds it now: the same change,
 * another one, a move, or nothing at all when the change was undone. `original` answers such
 * an annotation as it was read from F0; one nobody read cannot come back, so what the save
 * wrote of it is left alone.
 */
export function lateInk({
  sent,
  now,
  deletedPages,
  original,
}: {
  sent: { drawings: readonly LocalDrawing[]; deletes: readonly LocalAnnotDelete[] }
  now: {
    drawings: readonly LocalDrawing[]
    deletes: readonly LocalAnnotDelete[]
    moves: readonly LocalAnnotMove[]
  }
  deletedPages: ReadonlySet<number>
  original: (annot: SavedDrawnAnnot) => SavedEditableAnnot | null
}): LateInk[] {
  const out: LateInk[] = []
  const standFor = (list: readonly LocalDrawing[], d: LocalAnnotDelete | undefined) =>
    d ? list.filter((x) => replacesOf(x.input) === d.id) : []
  const ofDelete = new Set(sent.deletes.map((d) => d.id))
  for (const was of sent.drawings) {
    const { pageIndex, kind } = was.input
    if (!FINDABLE.has(kind) || deletedPages.has(pageIndex)) continue
    if (ofDelete.has(replacesOf(was.input) ?? '')) continue
    const cur = now.drawings.find((d) => d.id === was.id)
    if (cur !== was) out.push({ pageIndex, wrote: [was], now: cur ? [cur] : [], back: null })
  }
  for (const d of sent.deletes) {
    const { annot } = d
    if (!isSavedDrawnAnnot(annot) || deletedPages.has(annot.pageIndex)) continue
    const key = savedAnnotKey(annot)
    const held = now.deletes.find(
      (x) => isSavedDrawnAnnot(x.annot) && savedAnnotKey(x.annot) === key,
    )
    const wrote = standFor(sent.drawings, d)
    const has = standFor(now.drawings, held)
    if (held && has.length === wrote.length && has.every((x) => wrote.includes(x))) continue
    const from = held ? null : original(annot)
    if (!held && !from) continue
    const move = now.moves.find((m) => savedAnnotKey(m.annot) === key)
    out.push({
      pageIndex: annot.pageIndex,
      wrote,
      now: has,
      back: from && shiftedAnnot(from, move),
    })
  }
  return out
}

/** Same numbers but for the writer's rounding */
const near = (a: readonly number[], b: readonly number[], tolerance = 0.02): boolean =>
  a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) <= tolerance)

type NewBox = Extract<DrawingInput, { kind: 'freetext' }>

/** `sent` made taller at one side: the writer's own font metrics may need more lines */
const isGrown = (sent: readonly number[], rect: readonly number[]): boolean =>
  sent.filter((v, i) => Math.abs(v - rect[i]!) <= 0.5).length >= 3

/**
 * `sent` made taller and moved up by what it would pass the bottom of `page`, as far as the
 * page's top lets it (freetext-annot.ts grownDown). `page` is the page the box was written on.
 */
function isGrownAndMoved(sent: readonly number[], rect: readonly number[], page: PageGeom) {
  const was = freeTextViewBox(sent, page)
  const is = freeTextViewBox(rect, page)
  const up = Math.max(0, Math.min(was.y + is.h - geomDispSize(page).height, was.y))
  const tolerance = 0.5 * (page.userUnit ?? 1)
  return is.h > was.h && near([was.x, was.w, was.y - up], [is.x, is.w, is.y], tolerance)
}

/** The boxes a save may have written for `d`, by its text and its place */
function boxesOf(d: NewBox, annots: readonly SavedEditableAnnot[], page: PageGeom) {
  const alike = annots.filter(
    (a) =>
      a.type === 'freetext' && a.ours !== null && plainFreeText(a.text) === plainFreeText(d.text),
  )
  const found = alike.filter((a) => isGrown(d.rect, a.rect))
  return found.length > 0 ? found : alike.filter((a) => isGrownAndMoved(d.rect, a.rect, page))
}

/**
 * A page's annotations in the saved file less the text boxes that were there before the save
 * (`before`, as it left them): one with the same text at the same place is not what it wrote.
 */
export function withoutOldBoxes(
  annots: readonly SavedEditableAnnot[],
  before: readonly SavedEditableAnnot[],
): SavedEditableAnnot[] {
  const left = [...annots]
  for (const b of before) {
    if (b.type !== 'freetext') continue
    // new boxes come after the old ones
    const i = left.findIndex(
      (a) => a.type === 'freetext' && a.text === b.text && near(a.rect, b.rect, 0.5),
    )
    if (i >= 0) left.splice(i, 1)
  }
  return left
}

const shapePoints = (d: DrawingInput): { type: SavedEditableAnnot['type']; points: number[] } => {
  switch (d.kind) {
    case 'rect':
      return { type: 'square', points: d.rect }
    case 'ellipse':
      return { type: 'circle', points: d.rect }
    case 'line':
    case 'arrow':
    case 'measure':
      return { type: 'line', points: [...d.from, ...d.to] }
    case 'polygon':
      return { type: 'polygon', points: d.vertices.flat() }
    default:
      return { type: 'ink', points: [] }
  }
}

/** Which strokes of `a` those of `paths` are, none twice nor in `gone`; null unless all are there */
function strokesIn(
  a: SavedInkRead,
  paths: readonly number[][],
  gone: ReadonlySet<number>,
): number[] | null {
  const found = new Set(gone)
  for (const path of paths) {
    // a dot is written as the same point twice (ink-annot.ts preparePaths)
    const p = path.length === 2 ? [...path, ...path] : path
    const i = a.paths.findIndex((q, k) => !found.has(k) && near(p, q))
    if (i < 0) return null
    found.add(i)
  }
  return paths.length > 0 ? [...found].slice(gone.size) : null
}

const NONE: ReadonlySet<number> = new Set()

/** The annotation a save made of a drawing on `page`; the topmost of several alike */
export function writtenAnnotOf(
  d: DrawingInput,
  annots: readonly SavedEditableAnnot[],
  page: PageGeom,
  goneIn: (a: SavedEditableAnnot) => ReadonlySet<number> = () => NONE,
): SavedEditableAnnot | null {
  if (d.kind === 'freetext') return boxesOf(d, annots, page).at(-1) ?? null
  const found = annots.filter((a) => {
    if (d.kind === 'ink') return a.type === 'ink' && strokesIn(a, d.paths, goneIn(a)) !== null
    const { type, points } = shapePoints(d)
    return a.type === type && 'points' in a && near(points, a.points, 0.5)
  })
  return found.at(-1) ?? null
}

/** An annotation of the file before the save as a drawing, for one the save took out of it */
function redrawn(a: SavedEditableAnnot, geom: PageGeom): DrawingInput {
  if (a.type === 'ink')
    return inkRewriteOf(
      a,
      a.paths.map((_, i) => i),
    )
  const origin = {
    pageIndex: a.pageIndex,
    ...(a.authorRaw !== undefined ? { authorRaw: a.authorRaw } : {}),
    ...(a.creationDateRaw !== undefined ? { creationDateRaw: a.creationDateRaw } : {}),
  }
  if (a.type === 'freetext') {
    const source = { kind: 'saved', annot: a, move: null } as const
    const style = savedTextStyle(a)
    const item = { key: '', source, style, rect: a.rect, text: a.text, drawnByLayer: false }
    const rect = uprightRect({ ...item, pageIndex: a.pageIndex }, geom)
    return { ...origin, kind: 'freetext', rect, text: plainFreeText(a.text), ...style }
  }
  const p = a.points
  const base = {
    ...origin,
    color: a.color ?? ([0, 0, 0] as [number, number, number]),
    width: a.width,
  }
  const rect = [p[0]!, p[1]!, p[2]!, p[3]!] as [number, number, number, number]
  switch (a.type) {
    case 'square':
      return { ...base, kind: 'rect', rect }
    case 'circle':
      return { ...base, kind: 'ellipse', rect }
    case 'line': {
      const ends: [number, number][] = [
        [p[0]!, p[1]!],
        [p[2]!, p[3]!],
      ]
      if (a.measure && a.contents)
        return { ...base, kind: 'measure', from: ends[0]!, to: ends[1]!, label: a.contents }
      const [atStart, atEnd] = (a.lineEndings ?? []).map((e) => /Arrow$/.test(e))
      // an arrow has its head at `to`
      if (atStart && !atEnd) ends.reverse()
      return { ...base, kind: atStart || atEnd ? 'arrow' : 'line', from: ends[0]!, to: ends[1]! }
    }
    case 'polygon':
      return {
        ...base,
        kind: 'polygon',
        vertices: Array.from({ length: p.length >> 1 }, (_, i) => [p[2 * i]!, p[2 * i + 1]!]),
      }
    case 'polyline':
      return { ...base, kind: 'ink', paths: [[...p]], tool: 'ballpoint' }
  }
}

/** A drawing for the saved file's page: what it stood for before the save is gone */
function anew(d: DrawingInput, pageIndex: number, over?: SavedEditableAnnot): DrawingInput {
  const { replaces: _gone, ...input } = d as DrawingInput & {
    replaces?: string
    authorRaw?: string
    creationDateRaw?: string
  }
  // changed since the save, it keeps the author and date it was saved with
  const authorRaw = input.authorRaw ?? over?.authorRaw
  const creationDateRaw = input.creationDateRaw ?? over?.creationDateRaw
  return {
    ...input,
    pageIndex,
    ...(authorRaw !== undefined ? { authorRaw } : {}),
    ...(creationDateRaw !== undefined ? { creationDateRaw } : {}),
  } as DrawingInput
}

/** What a thing changed during the save is called: its drawings' ids, or its annotation's key */
const lateNames = (l: LateInk): string[] => [
  ...l.wrote.map((d) => d.id),
  ...l.now.map((d) => d.id),
  ...(l.back ? [savedAnnotKey(l.back)] : []),
]

/**
 * The edits that bring the late changes into the reloaded document, one batch per annotation
 * the save made (`names`: the things it takes in, see lateNames). Each becomes what the person
 * has now, as a rewrite, so that a comment on it stays; strokes that share its group stay in
 * it. `annotsOn` answers the saved file's annotations of a page, `geomOf` its geometry as shown
 * and `writtenOn` as it is in the file, without a turn made since. What the save did not write
 * is added again as it is now.
 */
export function lateInkEdits(
  late: readonly LateInk[],
  pageMap: PageMap,
  annotsOn: (pageIndex: number) => readonly SavedEditableAnnot[],
  geomOf: (pageIndex: number) => PageGeom,
  writtenOn: (pageIndex: number) => PageGeom = geomOf,
): { names: string[]; ops: Op[] }[] {
  const out: { names: string[]; ops: Op[] }[] = []
  /** By annotation of the saved file: its strokes that go (all of another kind) and what comes */
  const changed = new Map<
    string,
    { annot: SavedEditableAnnot; gone: Set<number>; names: string[]; come: DrawingInput[] }
  >()
  for (const l of late) {
    const pageIndex = pageMap.get(l.pageIndex)
    if (pageIndex === undefined) continue
    const has = l.back ? [redrawn(l.back, geomOf(pageIndex))] : l.now.map((d) => d.input)
    const annots = annotsOn(pageIndex)
    let first: SavedEditableAnnot | null = null
    for (const { input } of l.wrote) {
      const annot = writtenAnnotOf(
        input,
        // a save writes nothing locked: one that looks alike is somebody else's
        annots.filter((a) => !a.locked && (a.type === 'ink' || !changed.has(savedAnnotKey(a)))),
        writtenOn(pageIndex),
        (a) => changed.get(savedAnnotKey(a))?.gone ?? NONE,
      )
      if (!annot) continue
      const key = savedAnnotKey(annot)
      const change = changed.get(key) ?? { annot, gone: new Set<number>(), names: [], come: [] }
      changed.set(key, change)
      if (annot.type === 'ink' && input.kind === 'ink')
        for (const i of strokesIn(annot, input.paths, change.gone)!) change.gone.add(i)
      if (first) continue
      first = annot
      change.names.push(...lateNames(l))
      change.come.push(...has.map((d) => anew(d, pageIndex, annot)))
    }
    if (!first && has.length > 0)
      out.push({
        names: lateNames(l),
        ops: has.map((d): Op => ({ op: 'addDrawing', drawing: anew(d, pageIndex) })),
      })
  }
  for (const { annot, gone, names, come } of changed.values()) {
    const keep =
      annot.type === 'ink' ? annot.paths.map((_, i) => i).filter((i) => !gone.has(i)) : []
    const drawings = [
      ...(annot.type === 'ink' && keep.length > 0 ? [inkRewriteOf(annot, keep)] : []),
      ...come,
    ]
    out.push({
      names,
      ops: [
        drawings.length > 0
          ? { op: 'rewriteSavedAnnot', annot: savedDrawnOf(annot), drawings }
          : { op: 'deleteSavedAnnot', annot: savedDrawnOf(annot) },
      ],
    })
  }
  return out
}

/** A text highlight (or other text markup) the save took along that is not as it was sent */
export interface LateMarkup {
  /** Its page before the save */
  pageIndex: number
  /** What the save wrote; null for one it deleted */
  wrote: LocalMarkup | null
  /** What the person has now; null when it was removed */
  now: MarkupInput | null
}

/**
 * The same for text markups, which the eraser takes too: a new one erased, undone or recoloured
 * during the save, and a deleted one brought back. One with a comment is left out, its thread
 * is more than a markup.
 */
export function lateMarkups({
  sent,
  now,
  deletedPages,
}: {
  sent: { markups: readonly LocalMarkup[]; deletes: readonly LocalAnnotDelete[] }
  now: { markups: readonly LocalMarkup[]; deletes: readonly LocalAnnotDelete[] }
  deletedPages: ReadonlySet<number>
}): LateMarkup[] {
  const changed = sent.markups.flatMap((wrote): LateMarkup[] => {
    const cur = now.markups.find((m) => m.id === wrote.id)
    return cur === wrote ? [] : [{ pageIndex: wrote.pageIndex, wrote, now: cur ?? null }]
  })
  const held = new Set(now.deletes.map((d) => savedAnnotKey(d.annot)))
  const back = sent.deletes.flatMap(({ annot }): LateMarkup[] => {
    if (held.has(savedAnnotKey(annot)) || !('quads' in annot)) return []
    const { pageIndex, type, quads, color } = annot
    const now = { pageIndex, type, quads, color: color ?? MARKUP_COLORS[type] }
    return [{ pageIndex, wrote: null, now }]
  })
  return [...changed, ...back].filter((m) => !deletedPages.has(m.pageIndex))
}

/** The edits that bring those into the reloaded document; `markupsOn` answers its markups */
export function lateMarkupEdits(
  late: readonly LateMarkup[],
  pageMap: PageMap,
  markupsOn: (pageIndex: number) => readonly SavedMarkupAnnot[],
): Op[] {
  const taken = new Set<SavedMarkupAnnot>()
  return late.flatMap(({ pageIndex: before, wrote, now }): Op[] => {
    const pageIndex = pageMap.get(before)
    if (pageIndex === undefined) return []
    const boxes = (quads: readonly number[][]) => quads.flatMap((q) => quadToRect(q))
    const annot =
      wrote &&
      markupsOn(pageIndex)
        .filter(
          (a) =>
            !a.locked &&
            !taken.has(a) &&
            a.type === wrote.type &&
            near(boxes(wrote.quads), boxes(a.quads), 0.5),
        )
        .at(-1)
    if (annot) taken.add(annot)
    const { id: _id, ...markup } = (now ?? {}) as LocalMarkup
    return [
      ...(annot ? [{ op: 'deleteSavedAnnot', annot }] : []),
      ...(now ? [{ op: 'addMarkup', markup: { ...markup, pageIndex } }] : []),
    ]
  })
}

/** What the reload after a save has read of the saved file, by page */
export interface LateRead {
  annots: Map<number, readonly SavedEditableAnnot[]>
  markups: Map<number, readonly SavedMarkupAnnot[]>
}
