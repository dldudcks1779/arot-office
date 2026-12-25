/**
 * Editing annotation text boxes on the PC (spec S9, S12, S13): a box typed in this
 * session or saved in the file can be picked, moved, widened and have its text and
 * style changed.
 *
 * - A pending box changes in place (moveDrawing, patchFreeText).
 * - A saved box that is only moved keeps its own appearance: an in-place move
 *   (moveSavedAnnot; moving again replaces the pending move with the new total).
 * - A saved box whose text, style or width changes is rewritten (rewriteSavedAnnot:
 *   one delete and one new box under the same key, author and date kept). Rewriting
 *   another app's box draws it the app's way, which the editor tells once per
 *   document; a box with replies cannot be rewritten (spec S13).
 * - Emptying the text deletes the box.
 * - A saved box locked in the file (isLockedTextBox) takes none of these.
 */
import { viewToPdf, type PageGeom } from '../annotations'
import type { LocalDrawing } from '../DrawLayer'
import type { Op } from '../edit-ops'
import { savedAnnotKey, type LocalAnnotDelete, type LocalAnnotMove } from '../edit-state'
import type { FreeTextFontId } from '../../shared/ipc'
import type { PdfRect, SavedEditableAnnot, SavedFreeTextRead } from '../../shared/saved-annots'
import { geomDispSize } from '../../shared/page-geom'
import { savedDrawnOf } from './ink-erase'
import { freeTextViewBox, plainFreeText, type FreeTextDrawing } from './ink-text'

export interface TextBoxStyle {
  font: FreeTextFontId
  fontSize: number
  bold: boolean
  color: [number, number, number]
}

export type TextBoxSource =
  | { kind: 'pending'; id: string }
  | { kind: 'saved'; annot: SavedFreeTextRead; move: { dx: number; dy: number } | null }

/** A text box on a page as it is shown now */
export interface TextBoxItem {
  /** 'P<drawing id>' or 'S<objNum>' */
  key: string
  pageIndex: number
  source: TextBoxSource
  /** Where it shows now (a pending move applied), PDF user space */
  rect: [number, number, number, number]
  text: string
  style: TextBoxStyle
  /**
   * The ink layer draws it: a saved box with a pending move is left out of the page
   * bitmap, so its moved copy is drawn by the editor until the save
   */
  drawnByLayer: boolean
}

/** A saved box locked in the file (isLockedAnnot, shared/saved-annots.ts): nothing changes it */
export const isLockedTextBox = (item: TextBoxItem): boolean =>
  item.source.kind === 'saved' && item.source.annot.locked === true

/** Size used for another app's box whose /DA names no usable size */
const FALLBACK_SIZE = 12

/** The style a saved box is shown and edited with: this app's own, else what /DA says */
export function savedTextStyle(a: SavedFreeTextRead): TextBoxStyle {
  if (a.ours) return { ...a.ours }
  return {
    font: 'arial',
    fontSize: a.da.fontSize && a.da.fontSize > 0 ? a.da.fontSize : FALLBACK_SIZE,
    bold: false,
    color: a.da.color ?? [0, 0, 0],
  }
}

const shifted = (
  r: readonly number[],
  dx: number,
  dy: number,
): [number, number, number, number] => [r[0]! + dx, r[1]! + dy, r[2]! + dx, r[3]! + dy]

/**
 * The text boxes of one page: pending ones from the drawings, and saved ones no
 * pending delete or rewrite holds (a saved one with a pending move sits where it
 * was moved to).
 */
export function textBoxesOnPage({
  pageIndex,
  drawings,
  savedAnnots,
  annotDeletes,
  annotMoves,
}: {
  pageIndex: number
  drawings: readonly LocalDrawing[]
  savedAnnots: readonly SavedEditableAnnot[]
  annotDeletes: readonly LocalAnnotDelete[]
  annotMoves: readonly LocalAnnotMove[]
}): TextBoxItem[] {
  const out: TextBoxItem[] = []
  for (const d of drawings) {
    const input = d.input
    if (input.kind !== 'freetext' || input.pageIndex !== pageIndex) continue
    out.push({
      key: `P${d.id}`,
      pageIndex,
      source: { kind: 'pending', id: d.id },
      rect: input.rect,
      text: input.text,
      style: { font: input.font, fontSize: input.fontSize, bold: input.bold, color: input.color },
      drawnByLayer: false,
    })
  }
  const deleted = new Set(
    annotDeletes.map((d) => savedAnnotKey(d.annot as { objNum: number; type: string })),
  )
  const moves = new Map(annotMoves.map((m) => [savedAnnotKey(m.annot), m]))
  for (const a of savedAnnots) {
    if (a.type !== 'freetext' || a.pageIndex !== pageIndex) continue
    const key = savedAnnotKey(a)
    if (deleted.has(key)) continue
    const m = moves.get(key)
    out.push({
      key: `S${a.objNum}`,
      pageIndex,
      source: { kind: 'saved', annot: a, move: m ? { dx: m.dx, dy: m.dy } : null },
      rect: m ? shifted(a.rect, m.dx, m.dy) : a.rect,
      text: a.text,
      style: savedTextStyle(a),
      drawnByLayer: m !== undefined,
    })
  }
  return out
}

/** `at` pulled so that `size` stays within 0..`room` (a longer box starts at 0) */
const pulledIn = (at: number, size: number, room: number) => Math.max(0, Math.min(at, room - size))

/**
 * A box shift (PDF points) cut short so the box stays on its page: past the page edge it is
 * neither drawn nor within reach, and a save would leave it there. A box bigger than the page
 * still covers it.
 */
export function boxShiftInPage(
  rect: readonly number[],
  dx: number,
  dy: number,
  geom: PageGeom,
): { dx: number; dy: number } {
  const page = geomDispSize(geom)
  const to = freeTextViewBox(shifted(rect, dx, dy), geom)
  const x =
    to.w > page.width
      ? Math.min(0, Math.max(to.x, page.width - to.w))
      : pulledIn(to.x, to.w, page.width)
  const y =
    to.h > page.height
      ? Math.min(0, Math.max(to.y, page.height - to.h))
      : pulledIn(to.y, to.h, page.height)
  if (Math.abs(x - to.x) < 1e-6 && Math.abs(y - to.y) < 1e-6) return { dx, dy }
  const [ax, ay] = viewToPdf(geom, to.x, to.y)
  const [bx, by] = viewToPdf(geom, x, y)
  return { dx: dx + (bx - ax), dy: dy + (by - ay) }
}

/**
 * Whether a box's lines run up or down the page as it is shown. Only a saved one can: it keeps
 * the turn it was laid out for when its page is turned, saved or not (a pending box is laid out
 * anew, edit-ops rotatePages).
 */
const liesOnSide = (item: TextBoxItem, geom: PageGeom): boolean =>
  item.source.kind === 'saved' && (geom.rot - (item.source.annot.textRotation ?? 0)) % 180 !== 0

/** A shown box (view units) pulled inside its page; a wider one gets the page's width */
function insidePage(x: number, y: number, w: number, h: number, geom: PageGeom) {
  const page = geomDispSize(geom)
  const width = Math.min(w, page.width)
  return {
    x: pulledIn(x, width, page.width),
    y: pulledIn(y, h, page.height),
    w: width,
    h,
    widthPt: width / (geom.userUnit ?? 1),
  }
}

/**
 * Where a box opens for editing (view units at 100%). Text is typed upright on the screen, so a
 * saved box that lies on its side opens at the width its lines were laid out for, not at the
 * narrow side that shows.
 */
export function textBoxEditView(
  item: TextBoxItem,
  geom: PageGeom,
): { x: number; y: number; w: number; h: number; widthPt: number } {
  const box = freeTextViewBox(item.rect, geom)
  if (!liesOnSide(item, geom)) return box
  // about the same middle, as a turn does with a box not saved yet (edit-ops rotatePages)
  const [x, y] = [box.x + (box.w - box.h) / 2, box.y + (box.h - box.w) / 2]
  return insidePage(x, y, box.h, box.w, geom)
}

/**
 * The rect (PDF user space) a box is written again with, changed by `change` (a resize): its own,
 * but for one on its side the one it opens at, or its text would be broken into a narrow column.
 * That one reaches past the side that shows, so what a change makes of it is pulled in again.
 */
export function uprightRect(
  item: TextBoxItem,
  geom: PageGeom,
  change: (rect: PdfRect) => PdfRect = (rect) => rect,
): PdfRect {
  if (!liesOnSide(item, geom)) return change(item.rect)
  const upright = viewRect(textBoxEditView(item, geom), geom)
  const { x, y, w, h } = freeTextViewBox(change(upright), geom)
  return viewRect(insidePage(x, y, w, h, geom), geom)
}

/** A shown box (view units) in PDF user space */
function viewRect(v: { x: number; y: number; w: number; h: number }, geom: PageGeom): PdfRect {
  const [ax, ay] = viewToPdf(geom, v.x, v.y)
  const [bx, by] = viewToPdf(geom, v.x + v.w, v.y + v.h)
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]
}

/** Move a box by (dx, dy) PDF points; with `geom`, no further than its page (no ops when it is
    already at the edge, nor for a locked box) */
export function moveTextBoxOps(item: TextBoxItem, dx: number, dy: number, geom?: PageGeom): Op[] {
  if (isLockedTextBox(item)) return []
  if (geom) {
    const kept = boxShiftInPage(item.rect, dx, dy, geom)
    if (Math.abs(kept.dx) < 1e-6 && Math.abs(kept.dy) < 1e-6) return []
    ;({ dx, dy } = kept)
  }
  if (item.source.kind === 'pending') return [{ op: 'moveDrawing', id: item.source.id, dx, dy }]
  const { annot, move } = item.source
  const target = savedDrawnOf(annot)
  const total = { dx: (move?.dx ?? 0) + dx, dy: (move?.dy ?? 0) + dy }
  return [
    ...(move ? [{ op: 'clearSavedAnnotMove', annot: target }] : []),
    { op: 'moveSavedAnnot', annot: target, ...total },
  ]
}

export interface TextBoxEdit {
  ops: Op[]
  /** Another app's box is redrawn this app's way (the once-per-document notice) */
  redrawsOthers: boolean
  /** Why nothing was done: a saved box with replies cannot be rewritten, a locked one not touched */
  refused?: 'has-replies' | 'locked'
}

/** Change a box's text, style or box (its rect as shown); empty text deletes it */
export function editTextBoxOps(
  item: TextBoxItem,
  next: { text: string; rect: [number, number, number, number]; style: TextBoxStyle },
): TextBoxEdit {
  const text = plainFreeText(next.text).trimEnd()
  const empty = text.trim() === ''
  if (item.source.kind === 'pending') {
    const id = item.source.id
    if (empty) return { ops: [{ op: 'removeDrawing', id }], redrawsOthers: false }
    return {
      ops: [
        {
          op: 'patchFreeText',
          id,
          patch: { text, rect: next.rect, ...next.style },
        },
      ],
      redrawsOthers: false,
    }
  }
  if (isLockedTextBox(item)) return { ops: [], redrawsOthers: false, refused: 'locked' }
  const { annot, move } = item.source
  const target = savedDrawnOf(annot)
  const clear: Op[] = move ? [{ op: 'clearSavedAnnotMove', annot: target }] : []
  if (empty)
    return { ops: [...clear, { op: 'deleteSavedAnnot', annot: target }], redrawsOthers: false }
  if (annot.hasReplies) return { ops: [], redrawsOthers: false, refused: 'has-replies' }
  const drawing: FreeTextDrawing = {
    kind: 'freetext',
    pageIndex: annot.pageIndex,
    rect: next.rect,
    text,
    fontSize: next.style.fontSize,
    color: next.style.color,
    bold: next.style.bold,
    font: next.style.font,
    ...(annot.authorRaw !== undefined ? { authorRaw: annot.authorRaw } : {}),
    ...(annot.creationDateRaw !== undefined ? { creationDateRaw: annot.creationDateRaw } : {}),
  }
  return {
    ops: [...clear, { op: 'rewriteSavedAnnot', annot: target, drawings: [drawing] }],
    redrawsOthers: annot.ours === null,
  }
}
