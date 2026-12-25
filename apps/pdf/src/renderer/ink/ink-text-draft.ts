/**
 * The annotation text box being typed on the PC (spec S9, S14). What is typed is part of the
 * document: it counts as unsaved, every save writes it, and scrolling its page away keeps it.
 *
 * So it lives in a store beside the editor's state, not in the page layer: the layer comes and
 * goes with its page, and a save has to read what is typed now, not what the last render saw.
 */
import { pdfToView, type PageGeom } from '../annotations'
import type { LocalDrawing } from '../DrawLayer'
import type { Op, PlanResult } from '../edit-ops'
import { rectsNear, type LocalAnnotDelete, type LocalAnnotMove } from '../edit-state'
import { normRot } from '../../shared/page-geom'
import {
  buildFreeText,
  freeTextMeasure,
  freeTextViewBox,
  newFreeTextBox,
  plainFreeText,
} from './ink-text'
import { sameRgb } from './ink-prefs'
import {
  editTextBoxOps,
  textBoxEditView,
  textBoxesOnPage,
  uprightRect,
  type TextBoxEdit,
  type TextBoxItem,
  type TextBoxStyle,
} from './ink-textbox'

export type TextBoxContent = {
  text: string
  rect: [number, number, number, number]
  style: TextBoxStyle
  /** The page as `rect` was taken on it */
  geom: PageGeom
}

export interface InkTextDraft {
  /** Names this opening of the editor: a commit that took a while must not end the next one */
  id: number
  /** Original page index */
  pageIndex: number
  /** Top-left in view units at 100%, on the page as `geom` has it */
  at: [number, number]
  /** The page may turn under the open box, which then goes with its place on the page */
  geom: PageGeom
  text: string
  style: TextBoxStyle
  /** The box being edited; null for a new one */
  target: TextBoxItem | null
  /** The box as it was before an autosave took it over: undoing that brings it back */
  origin?: TextBoxItem | null
  /** The box's own width in points; null for one that fits its text, as every new one does */
  widthPt: number | null
  /** What Escape goes back to once an autosave has put the open box in the document (null: no box) */
  before?: TextBoxContent | null
  /** Being finished: typing waits for the answer */
  finishing?: true
}

export interface InkDrafts {
  get(): InkTextDraft | null
  set(next: InkTextDraft | null): void
  /** Start typing in a box */
  open(d: Omit<InkTextDraft, 'id'>): void
  subscribe(changed: () => void): () => void
  /** The box a drag holds, as the document has it: a save that lands meanwhile renews it */
  dragged: TextBoxItem | null
  /** Where the caret was in a box whose page went out of sight, for when it is drawn again */
  caret: { id: number; at: [number, number] } | null
  /** A letter is being composed (Korean, Japanese, …) */
  composing: boolean
}

export function createInkDrafts(): InkDrafts {
  let draft: InkTextDraft | null = null
  let lastId = 0
  const listeners = new Set<() => void>()
  const set = (next: InkTextDraft | null) => {
    if (next === draft) return
    if (next?.id !== draft?.id) store.composing = false
    draft = next
    for (const changed of [...listeners]) changed()
  }
  const store: InkDrafts = {
    get: () => draft,
    set,
    open: (d) => set({ ...d, id: ++lastId }),
    subscribe: (changed) => {
      listeners.add(changed)
      return () => void listeners.delete(changed)
    },
    dragged: null,
    caret: null,
    composing: false,
  }
  return store
}

const sameStyle = (a: TextBoxStyle, b: TextBoxStyle): boolean =>
  a.font === b.font && a.fontSize === b.fontSize && a.bold === b.bold && sameRgb(a.color, b.color)

/** The text as the box will keep it */
const kept = (text: string): string => plainFreeText(text).trimEnd()

const sameGeom = (a: PageGeom, b: PageGeom): boolean =>
  a.pw === b.pw &&
  a.ph === b.ph &&
  normRot(a.rot) === normRot(b.rot) &&
  (a.x0 ?? 0) === (b.x0 ?? 0) &&
  (a.y0 ?? 0) === (b.y0 ?? 0)

/** A box taken on the page as `from` has it, as the page is now: as wide and tall on screen,
    about the same middle, as a turn does with a box in the document (edit-ops rotatePages) */
function carried(rect: readonly number[], from: PageGeom, to: PageGeom) {
  const { w, h, widthPt } = freeTextViewBox(rect, from)
  const [cx, cy] = pdfToView(to, (rect[0]! + rect[2]!) / 2, (rect[1]! + rect[3]!) / 2)
  return { at: [cx - w / 2, cy - h / 2] as [number, number], widthPt }
}

/** Where the box lies with what is typed so far; `wraps`: its lines break at its width */
export function inkDraftFrame(
  d: Pick<InkTextDraft, 'at' | 'geom' | 'text' | 'style' | 'target' | 'widthPt'>,
  geom: PageGeom,
): { rect: [number, number, number, number]; wraps: boolean } {
  const { font, bold, fontSize } = d.style
  const turned = !sameGeom(d.geom, geom)
  return newFreeTextBox({
    at: turned ? carried(inkDraftFrame(d, d.geom).rect, d.geom, geom).at : d.at,
    text: d.text,
    fontSize,
    measure: freeTextMeasure(font, bold, fontSize),
    geom,
    // a box the page has already stays where it is as long as it fits there
    placed: turned || d.target !== null,
    ...(d.widthPt !== null ? { width: d.widthPt } : {}),
  })
}

/** The draft placed on the page as it is now: what is typed next grows from where it shows */
export function inkDraftOn(d: InkTextDraft, geom: PageGeom): InkTextDraft {
  return sameGeom(d.geom, geom) ? d : { ...d, ...inkDraftPlace(d, geom) }
}

/** Where the draft shows, for one an autosave puts on the page: as a placed box it no longer
    keeps the room a new one takes at the page's edge, and must not jump there */
export function inkDraftPlace(d: InkTextDraft, geom: PageGeom): Pick<InkTextDraft, 'at' | 'geom'> {
  const { x, y } = freeTextViewBox(inkDraftFrame(d, geom).rect, geom)
  return { at: [x, y], geom }
}

/** How far a box may be from the width of its text and still count as fitted to it: another
    device measures with another cut of the same faces */
const FITTED_WIDTH_TOLERANCE = 0.05

/**
 * An existing box opened for its text and style. One nobody widened goes on fitting its text:
 * a longer sentence would be squeezed into the width of the old one.
 */
export function inkDraftOf(
  item: TextBoxItem,
  geom: PageGeom,
): Omit<InkTextDraft, 'id' | 'pageIndex'> {
  const { x, y, widthPt } = textBoxEditView(item, geom)
  const d = { at: [x, y] as [number, number], geom, text: item.text, style: item.style }
  const fitted = { ...d, target: item, widthPt: null }
  const width = freeTextViewBox(inkDraftFrame(fitted, geom).rect, geom).widthPt
  return Math.abs(width - widthPt) <= widthPt * FITTED_WIDTH_TOLERANCE
    ? fitted
    : { ...fitted, widthPt }
}

/** The pending edits a text box can be held by */
export interface TextBoxState {
  drawings: readonly LocalDrawing[]
  annotDeletes: readonly LocalAnnotDelete[]
  annotMoves?: readonly LocalAnnotMove[]
}

/**
 * A box as the document holds it now: an undo or a save may have changed what an open editor
 * or a drag started from. Null when it is not there any more.
 */
export function currentTextBox(item: TextBoxItem, s: TextBoxState): TextBoxItem | null {
  const source = item.source
  return (
    textBoxesOnPage({
      pageIndex: item.pageIndex,
      drawings: source.kind === 'pending' ? s.drawings.filter((d) => d.id === source.id) : [],
      savedAnnots: source.kind === 'saved' ? [source.annot] : [],
      annotDeletes: s.annotDeletes,
      annotMoves: s.annotMoves ?? [],
    })[0] ?? null
  )
}

/**
 * The box a draft stands on now: the one it opened or an autosave made of it, or, with that
 * autosave undone, the one before. Null when there is none (a new box, or one taken away).
 */
export const draftTextBox = (d: InkTextDraft, s: TextBoxState): TextBoxItem | null =>
  (d.target && currentTextBox(d.target, s)) ?? (d.origin ? currentTextBox(d.origin, s) : null)

/** Whether finishing the box would change the document. What an open box shows is part of it,
    so one whose box was undone counts too. */
export function inkDraftChanged(d: InkTextDraft | null, s: TextBoxState): boolean {
  if (!d) return false
  const target = draftTextBox(d, s)
  if (!target) return d.text.trim() !== ''
  return kept(d.text) !== kept(target.text) || !sameStyle(d.style, target.style)
}

export interface InkDraftEdit {
  ops: Op[]
  /** Another app's box is redrawn this app's way (the once-per-document notice) */
  redrawsOthers: boolean
  /** As TextBoxEdit.refused */
  refused?: TextBoxEdit['refused']
}

/** The edit that puts what is typed into the document; a box that is gone is added again */
export function inkDraftEdit(d: InkTextDraft, geom: PageGeom, s: TextBoxState): InkDraftEdit {
  const { rect } = inkDraftFrame(d, geom)
  const target = draftTextBox(d, s)
  if (target) return editTextBoxOps(target, { text: d.text, rect, style: d.style })
  const drawing = buildFreeText({ pageIndex: d.pageIndex, text: d.text, rect, ...d.style })
  return { ops: drawing ? [{ op: 'addDrawing', drawing }] : [], redrawsOthers: false }
}

/** The pending box a planned text box edit left, for an editor that stays open on it */
export function editedTextBox(
  plan: PlanResult,
  target: TextBoxItem | null,
  s: TextBoxState,
): TextBoxItem | null {
  let id = target?.source.kind === 'pending' ? target.source.id : null
  for (const op of plan.ops) {
    if (op.op === 'addDrawing') id = op.id as string
    // the drawings of a rewrite are named after it (edit-ops rewriteSavedAnnot)
    else if (op.op === 'rewriteSavedAnnot') id = `${op.id as string}-0`
  }
  const drawing = s.drawings.find((d) => d.id === id)
  if (!drawing) return null
  return (
    textBoxesOnPage({
      pageIndex: drawing.input.pageIndex,
      drawings: [drawing],
      savedAnnots: [],
      annotDeletes: [],
      annotMoves: [],
    })[0] ?? null
  )
}

/** The edit that takes back what an autosave put in the document of a box then left with Escape */
export function inkDraftUndo(d: InkTextDraft, geom: PageGeom, s: TextBoxState): Op[] {
  if (d.before === undefined) return []
  const target = draftTextBox(d, s)
  if (!target) return []
  const { before } = d
  if (!before) return editTextBoxOps(target, { ...target, text: '' }).ops
  let { rect } = before
  if (!sameGeom(before.geom, geom)) {
    const { at, widthPt } = carried(rect, before.geom, geom)
    const { font, bold, fontSize } = before.style
    const measure = freeTextMeasure(font, bold, fontSize)
    const box = { at, text: before.text, fontSize, measure, geom, width: widthPt, placed: true }
    rect = newFreeTextBox(box).rect
  }
  const back = { text: before.text, rect, style: before.style }
  const there =
    kept(target.text) === kept(back.text) &&
    sameStyle(target.style, back.style) &&
    rectsNear(target.rect, back.rect, 0.5)
  return there ? [] : editTextBoxOps(target, back).ops
}

/** Where a finished or autosaved box goes back to: what it was when the editor opened */
export const inkDraftBefore = (
  d: InkTextDraft,
  target: TextBoxItem | null,
  geom: PageGeom,
): TextBoxContent | null =>
  d.before !== undefined
    ? d.before
    : target && {
        text: target.text,
        rect: uprightRect(target, geom),
        style: target.style,
        geom,
      }
