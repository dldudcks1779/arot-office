import type { LocalMarkup } from './annotations'
import type { LocalDrawing } from './DrawLayer'
import type { LocalImageEdit } from './ImageEditLayer'
import type { SavedNoteAnnot } from './note-threads'
import type { HeaderFooterConfig, WatermarkConfig } from './stamps'
import type { LocalTextEdit, LocalTextInsert } from './text-edit-preview'
import type {
  AnnotDeleteInput,
  BlankPageInput,
  DrawingInput,
  FormFieldInput,
  FormWidgetEditInput,
  FormValueInput,
  MarkupType,
  MetadataInput,
  OutlineEntryInput,
  PageImageRef,
  PageMarginInput,
  SavedDrawnSubtype,
  SavedOtherSubtype,
} from '../shared/ipc'
import { SAVED_OTHER_SUBTYPE_BY_NAME } from '../shared/ipc'

/** Shared pdf.js subtype mapping for saved markups and their comments. */
export { PDFJS_MARKUP_TYPE_BY_ANNOT as MARKUP_TYPE_BY_ANNOT } from './note-threads'

export const rectsNear = (a: readonly number[], b: readonly number[], tolerance = 2): boolean =>
  a.length === 4 &&
  b.length === 4 &&
  a.every((value, index) => Math.abs(value - b[index]!) <= tolerance)

/** Full snapshot of unsaved edits (for undo/redo; data is small, whole-copy replace is safest) */
/** Watermark/header-footer are kept as config and rendered in final page order only at save time, so page numbers survive reorders/deletions */
export interface StampConfig {
  wm: WatermarkConfig | null
  hf: HeaderFooterConfig | null
}

/** A markup annotation already saved in the file (read via pdf.js getAnnotations) */
export interface SavedMarkupAnnot {
  pageIndex: number
  /** PDF object number (pdf.js id "123R" → 123) */
  objNum: number
  type: MarkupType
  quads: number[][]
  rect: [number, number, number, number]
  /** /C as 0-1 RGB when the file carries a readable color */
  color?: [number, number, number]
  /** isLockedAnnot (shared/saved-annots.ts): the edit ops refuse it */
  locked?: true
}

/**
 * Identity of a pen, shape or text-box annotation saved in the file (Ink, Square,
 * Circle, Line, Polygon, PolyLine, FreeText): what a delete, rewrite or in-place
 * move needs to find it again at save time. The reader of saved ink (T9) may hand a
 * richer object; these fields are the ones the save request uses.
 */
export interface SavedDrawnAnnot {
  pageIndex: number
  /** PDF object number (pdf.js id "123R" → 123) */
  objNum: number
  type: SavedDrawnSubtype
  /** /Rect in the file, PDF user space */
  rect: [number, number, number, number]
  /** /Contents in the file, matched when present (FreeText) */
  contents?: string
  /** isLockedAnnot (shared/saved-annots.ts): the edit ops refuse it */
  locked?: true
}

/**
 * Identity of a saved annotation of another kind (a Stamp, a Link, another app's
 * annotation): only "remove margin" deletes these, with the margin (spec S11).
 * Nothing else edits them.
 */
export interface SavedOtherAnnot {
  pageIndex: number
  /** PDF object number */
  objNum: number
  type: SavedOtherSubtype
  /** /Rect in the file, PDF user space */
  rect: [number, number, number, number]
  /** isLockedAnnot (shared/saved-annots.ts): the edit ops refuse it */
  locked?: true
}

/** Pending deletion of a saved markup, note, drawn or other annotation */
export interface LocalAnnotDelete {
  id: string
  annot: SavedMarkupAnnot | SavedNoteAnnot | SavedDrawnAnnot | SavedOtherAnnot
  /** Set when the delete is half of a rewrite (op rewriteSavedAnnot): the pending
      drawings whose input carries `replaces` equal to this key replace the annotation */
  replaceKey?: string
}

/** Pending in-place move of a saved drawn annotation; dx/dy add up over repeated moves */
export interface LocalAnnotMove {
  id: string
  annot: SavedDrawnAnnot
  dx: number
  dy: number
}

/** Every SavedDrawnSubtype, for telling drawn annotations from markups and notes */
export const SAVED_DRAWN_SUBTYPES: readonly SavedDrawnSubtype[] = [
  'ink',
  'square',
  'circle',
  'line',
  'polygon',
  'polyline',
  'freetext',
]

export const isSavedDrawnAnnot = (annot: LocalAnnotDelete['annot']): annot is SavedDrawnAnnot =>
  (SAVED_DRAWN_SUBTYPES as readonly string[]).includes(annot.type)

/** Every SavedOtherSubtype, for telling those annotations from markups and notes */
export const SAVED_OTHER_SUBTYPES: readonly SavedOtherSubtype[] = Object.values(
  SAVED_OTHER_SUBTYPE_BY_NAME,
)

export const isSavedOtherAnnot = (annot: LocalAnnotDelete['annot']): annot is SavedOtherAnnot =>
  (SAVED_OTHER_SUBTYPES as readonly string[]).includes(annot.type)

/** Identity of a saved annotation for the "already taken" rule: object number + subtype */
export const savedAnnotKey = (a: { objNum: number; type: string }): string =>
  `${a.objNum}:${a.type}`

/**
 * Saved drawn annotations a pending delete, rewrite or in-place move already holds
 * (spec S13: such an annotation takes no second one; later edits go to the pending
 * drawings a rewrite made). Feeds OpContext.savedAnnotsInUse.
 */
export function savedAnnotsInUse(s: EditSnapshot): Map<string, 'delete' | 'move'> {
  const keys = new Map<string, 'delete' | 'move'>()
  for (const d of s.annotDeletes)
    if (isSavedDrawnAnnot(d.annot)) keys.set(savedAnnotKey(d.annot), 'delete')
  for (const m of s.annotMoves ?? []) keys.set(savedAnnotKey(m.annot), 'move')
  return keys
}

/** Whether a pending drawing is half of a rewrite whose delete is one of `deleteIds` */
export const replacesSaved = (d: DrawingInput, deleteIds: ReadonlySet<string>): boolean =>
  'replaces' in d && d.replaces !== undefined && deleteIds.has(d.replaces)

/**
 * The save request entry of a pending delete of a saved drawn annotation (rewrite key
 * and FreeText contents included); null for markups and notes, whose entries the
 * PC and mobile request builders keep writing as before.
 */
export function drawnAnnotDeleteInput(d: LocalAnnotDelete): AnnotDeleteInput | null {
  const a = d.annot
  if (!isSavedDrawnAnnot(a)) return null
  return {
    pageIndex: a.pageIndex,
    objNum: a.objNum,
    subtype: a.type,
    rect: a.rect,
    ...(a.contents !== undefined ? { contents: a.contents } : {}),
    ...(d.replaceKey !== undefined ? { replaceKey: d.replaceKey } : {}),
  }
}

/**
 * The saved annotations a page's live preview picture leaves out: the deleted (or
 * rewritten) ones, and the moved ones, which the edit layer shows at their new place. The
 * picture lies over the page bitmap, so one it still drew would show at its old place again.
 */
export function previewExcludedAnnots(
  pageIndex: number,
  s: Pick<EditSnapshot, 'annotDeletes' | 'annotMoves'>,
): AnnotDeleteInput[] {
  return [...s.annotDeletes, ...(s.annotMoves ?? [])]
    .map((x) => x.annot)
    .filter((a) => a.pageIndex === pageIndex)
    .map((a) => ({
      pageIndex: a.pageIndex,
      objNum: a.objNum,
      subtype: a.type,
      rect: a.rect,
      ...(isSavedDrawnAnnot(a)
        ? a.contents !== undefined
          ? { contents: a.contents }
          : {}
        : 'contents' in a
          ? { contents: a.contents, quadPoints: a.quadPoints }
          : {}),
    }))
}

/** Pending in-place content edit of a note comment saved in the file.
    `annot.contents` stays the on-disk text — the save path matches by it. */
export interface LocalNoteEdit {
  id: string
  annot: SavedNoteAnnot
  contents: string
}

/** A form field authored in Form Design, pending until saved */
export interface LocalFormField {
  id: string
  input: FormFieldInput
}

/** A blank page added in the session, pending until saved; `input.pageIndex` is its virtual original index */
export interface LocalBlankPage {
  id: string
  input: BlankPageInput
}

export interface EditSnapshot {
  markups: LocalMarkup[]
  annotDeletes: LocalAnnotDelete[]
  noteEdits: LocalNoteEdit[]
  drawings: LocalDrawing[]
  textEdits: LocalTextEdit[]
  textInserts: LocalTextInsert[]
  imageEdits: LocalImageEdit[]
  stampCfg: StampConfig | null
  formEdits: Map<string, FormValueInput>
  formFields: LocalFormField[]
  /** widget id → pending design-time edit of an existing widget */
  formWidgetEdits: Map<string, FormWidgetEditInput>
  blankPages: LocalBlankPage[]
  rotations: Map<number, number>
  deleted: Set<number>
  order: number[] | null
  metadata: MetadataInput | null
  /**
   * Page margins by original page index (spec S11; only the mobile editor has the
   * tool, the PC leaves it absent) and in-place moves of saved drawn annotations
   * (spec S13; the mobile lasso and the PC annotation text box both move). The ops
   * treat absent as empty and add a bucket only when used.
   */
  margins?: Map<number, PageMarginInput>
  annotMoves?: LocalAnnotMove[]
}

/** What a running save wrote, captured when the save starts. The post-save reload
    subtracts exactly this instead of wiping all edit state, so anything the user did
    while the write was in flight stays pending on the reloaded document. */
export interface SavedSnapshot {
  /** Pending text markups as they were sent */
  markupsWritten: LocalMarkup[]
  annotDeleteIds: Set<string>
  /** Pending deletes this save did (not the rewrites it had to skip): what they held is gone */
  annotDeletesWritten: LocalAnnotDelete[]
  /** Pending moves of saved annotations this save took along, and the ones it did (not the
      ones it skipped): later changes of the same annotations start from there */
  annotMoveIds: Set<string>
  annotMovesWritten: LocalAnnotMove[]
  noteEditIds: Set<string>
  /** objNum → /Contents this save wrote via noteEdits. A re-edit of the same note made
      while the write was in flight still carries the pre-save on-disk text as its match
      key; the post-save subtraction retargets it to what the file now says. */
  noteEditWritten: Map<number, string>
  drawingIds: Set<string>
  /** The same drawings as they were sent: one that differs by now changed during the save */
  drawingsWritten: LocalDrawing[]
  textEditIds: Set<string>
  textInsertIds: Set<string>
  imageEditIds: Set<string>
  stampCfg: StampConfig | null
  formEdits: Map<string, FormValueInput>
  formFieldIds: Set<string>
  formWidgetEdits: Map<string, FormWidgetEditInput>
  blankPageIds: Set<string>
  rotations: Map<number, number>
  metadata: MetadataInput | null
  /** The edited bookmark tree this save wrote (same object the pending edit holds), or null */
  outline: OutlineEntryInput[] | null
  /** Old original page index → its index in the saved file (saved deletions/reorder applied) */
  pageMap: Map<number, number>
}

/** Selected annotation with the anchor of its floating delete popup; a stamp click selects the whole watermark/header-footer set */
export type AnnotSelection =
  | {
      kind: 'markup' | 'drawing' | 'textEdit' | 'textInsert' | 'imageEdit'
      id: string
      x: number
      y: number
    }
  | { kind: 'savedMarkup'; annot: SavedMarkupAnnot; x: number; y: number }
  | { kind: 'pageImage'; ref: PageImageRef; x: number; y: number }
  | { kind: 'stamp'; x: number; y: number }
