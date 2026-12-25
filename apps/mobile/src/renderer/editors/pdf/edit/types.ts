// Types of the mobile PDF edit frame and of the feature slots (PDF-T4).
//
// The seven feature tasks (annot, draw, sign, form, text, pages, link) fill only
// their own `editors/pdf/features/<id>/index.ts`; everything a feature may do goes
// through the context and services below.
import type { ReactNode } from 'react'
import type { Lang, Params } from '@genoffice/i18n'
import type { MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import type { EditSnapshot } from '../../../../../../pdf/src/renderer/edit-state'
import type { Op, OpContext, PlanResult } from '../../../../../../pdf/src/renderer/edit-ops'
import type { RedactionInput, StaticFormFillRecord } from '../../../../../../pdf/src/shared/ipc'
import type { ToastRequest } from '../../../components/Toast'
import type { MobileStringKey } from '../../../i18n/strings'
import type { EditorQuickActionItem } from '../../../shell/EditorShell'
import type { PdfEngine } from '../engine'
import type { PageGeom, PdfOpenedDocument, PdfPageOverlayContext, PdfViewerHandle } from '../view'
import type { PdfSelectionAction } from '../view/textSelectionModel'
import type { PdfPageNote } from '../view/thumbs/pageMarks'
import type { FormWidget } from '../features/form/formModel'
import type { TextDraft } from '../features/text/textModel'
import type { PdfInkState } from '../features/ink/types'

export type { EditSnapshot, Op, OpContext, PlanResult, RedactionInput, StaticFormFillRecord }

/** The feature slots, one folder each under editors/pdf/features/. */
export type PdfFeatureId = 'annot' | 'draw' | 'sign' | 'form' | 'text' | 'pages' | 'link' | 'redact'

/**
 * The tools of the handwriting bar (spec S3, the approved layout in docs/plans/mobile-pdf-ink.md):
 * [Pen] (the pen slots, and [Shapes]: the pen drawing a shape), [Hand highlighter],
 * [Text highlighter] (`highlighter`, the markup tool of decision 0229), [Eraser], [Lasso],
 * [Text box] and [Sign].
 * Where each sits in the bar is features/ink/barLayout.ts.
 */
export type PdfToolId =
  'pen' | 'handHighlighter' | 'highlighter' | 'eraser' | 'lasso' | 'textbox' | 'sign'

/**
 * Bar tool → the feature that answers it. The draw feature hosts the ink tool modules
 * (features/ink/tools), so the writing tools all go to it except the text highlighter.
 */
export const PDF_TOOL_FEATURES: Readonly<Record<PdfToolId, PdfFeatureId>> = {
  pen: 'draw',
  handHighlighter: 'draw',
  highlighter: 'annot',
  eraser: 'draw',
  lasso: 'draw',
  textbox: 'text',
  sign: 'sign',
}

/** Every bar tool, in bar order. */
export const PDF_TOOLS: readonly PdfToolId[] = [
  'pen',
  'handHighlighter',
  'highlighter',
  'eraser',
  'lasso',
  'textbox',
  'sign',
]

/** Tools whose drag on a page is theirs: the long-press text selection stays off while one is on. */
export const PDF_TOOLS_WITHOUT_TEXT_SELECTION: ReadonlySet<PdfToolId> = new Set<PdfToolId>([
  'pen',
  'handHighlighter',
  'eraser',
  'lasso',
  'sign',
])

/** [⋯] entries the frame owns, in sheet order → the feature that answers them. */
export const PDF_MORE_FEATURES = ['pages', 'link', 'redact'] as const
export type PdfMoreFeatureId = (typeof PDF_MORE_FEATURES)[number]

/** Annotation handling of a Save As copy (PC `SavePdfRequest.annotations`). */
/** The answer before writing over a signed file: write it anyway, or save a copy instead. */
export type PdfSignedWriteChoice = 'overwrite' | 'copy'

export type PdfAnnotationChoice = 'keep' | 'flatten' | 'strip'

/** A signature field to sign into (the PC FormWidget fields `signatureDrawingForField` reads). */
export interface PdfSignatureTarget {
  /** 0-based original page index. */
  readonly pageIndex: number
  /** The widget rectangle, PDF user space [x1, y1, x2, y2]. */
  readonly rect: [number, number, number, number]
  /** AcroForm field name (written as `formFieldName` of the placed drawing). */
  readonly fieldName: string
}

export type PdfSignatureHandler = (target: PdfSignatureTarget) => void | Promise<void>

/** Request parts that are not pending edits; features set them (PC App state of the same name). */
export interface PdfRequestExtras {
  /** /T of new markups and drawings (spec 3.4); omitted → the PC default. */
  readonly annotationAuthor?: string
  /**
   * The static form fills already in the file (PC `savedStaticFormFills`). Once known,
   * every request carries the complete resulting set like the PC; unknown → omitted,
   * which keeps the file's own set (the form feature sets this before adding marks).
   */
  readonly savedStaticFormFills?: readonly StaticFormFillRecord[]
}

/** Op-context parts only a feature knows (the form catalog), merged into every plan. */
export type PdfOpContextProvider = () => Pick<OpContext, 'fieldNames' | 'radioGroups'>

export interface PdfDispatchOptions {
  /** Repeats with the same key fold into one undo step (PC `pushUndo(coalesceKey)`). */
  readonly coalesceKey?: string
}

/** Stage of a permanent redaction run, shown in the progress sheet. */
export type PdfRedactionStage = 'checking' | 'applying' | 'saving'

/** Classified failure reason when permanent redaction did not complete. */
export type PdfRedactionFailureReason =
  | 'save-first'
  | 'invalid-regions'
  | 'busy'
  | 'cancelled'
  | 'same-target'
  | 'reload-failed'
  | 'form-field'
  | 'shared-image'
  | 'form-xobject'
  | 'oom'
  | 'failed'

export interface PdfRedactionApplyOptions {
  readonly onStage?: (stage: PdfRedactionStage) => void
  readonly signal?: AbortSignal
}

export type PdfRedactionApplyResult =
  | { readonly ok: true; readonly savedAsNew: boolean; readonly session: MobileDocSession }
  | { readonly ok: false; readonly reason: PdfRedactionFailureReason; readonly message?: string }

/** An open input not in the document yet: a text box being typed in. */
export interface PdfOpenDraft {
  /**
   * Puts it into the document, waiting for a commit already on its way. False when the document
   * cannot take it: the input stays open with its text, and the person has been told why.
   */
  flush(): Promise<boolean>
  /** What `flush` would write, for a recovery copy: nothing closes and nothing is said. */
  peek(): Promise<readonly Op[]>
  /** One step back in what was typed; with none left the unchanged input closes. False when no
      input is open any more. */
  undo(): boolean
  redo(): boolean
}

/** What the frame lends every feature, also outside rendering (async work). */
export interface PdfEditServices {
  /** The PC op registry write path: validated as a batch, one undo step, marks the document unsaved. */
  dispatch(ops: Op[], options?: PdfDispatchOptions): PlanResult
  /** The pending edits right now. */
  getEdits(): EditSnapshot
  /**
   * The app's one undo history (the bar's undo and redo, finger taps, the zoom writing strip).
   * While a draft is open both act on the draft and leave the document alone.
   */
  undo(): boolean
  redo(): boolean
  /**
   * The step written under this coalesce key was not meant (a second finger landed): it goes
   * without a redo, and what could be undone and redone before it still can be. False when it is
   * not the last step.
   */
  takeBack(coalesceKey: string): boolean
  /** Grows with every undo and redo of the document: work held back since an older one is void. */
  historyMoves(): number
  canUndo(): boolean
  canRedo(): boolean
  /** The open document right now (it is replaced after a save or `reopenFromBytes`). */
  getModel(): PdfOpenedDocument
  getSession(): MobileDocSession
  /** Writes the pending edits to the file (Save As for an untitled document); true when saved or nothing to save. */
  saveNow(): Promise<boolean>
  /** The file was already rewritten with `bytes`: reload this session from them, edits and undo cleared. */
  reopenFromBytes(bytes: Uint8Array): Promise<void>
  /** Writes bytes over the open file in place (never Save As); false when the write failed (a toast already said why)
      or the person kept the signature of a signed file. */
  writeFileBytes(bytes: Uint8Array): Promise<boolean>
  /** Asks the sign feature to sign into a signature field; a toast until it registered. */
  requestSignature(target: PdfSignatureTarget): Promise<void>
  /** The sign feature registers here; returns the unregister call. */
  registerSignatureHandler(handler: PdfSignatureHandler): () => void
  /** The system picker for one PDF (web view file input, never the app's document open); null when cancelled. */
  pickPdfFile(): Promise<Uint8Array | null>
  /** The PDF engine worker (PDF-T1). */
  engine(): PdfEngine
  setRequestExtras(patch: Partial<PdfRequestExtras>): void
  registerOpContext(provider: PdfOpContextProvider): () => void
  /** The document counts as unsaved while a draft is registered. Save, share, PDF export and the
      page organizer flush it first and stop when it is refused. Returns the unregister call: made
      as the draft closes, so nothing asked right after a flush still counts it. */
  registerDraft(draft: PdfOpenDraft): () => void
  /**
   * A draft that closed without what was typed: Redo opens it again (`reopen`, false when it
   * cannot) at this place in the history, until the document is changed or another draft opened.
   */
  keepClosedDraft(reopen: () => boolean): void
  /** Puts every open draft into the document; false when one was refused (it said why). Null
      when none is open, so what waits for nothing can go on in the same tap. */
  settleDrafts(): Promise<boolean> | null
  /** The open draft changed (every keystroke): a recovery copy is due again. */
  draftChanged(): void
  /** A save is under way: nothing can be put into the document until it ends. */
  isSaving(): boolean
  /** An id in the PC format for additive ops. */
  newId(): string
  /** Whether any ordinary edit, draft, or restored recovery copy is still unsaved. */
  hasPendingEdits(): boolean
  /** Whether the currently open session is already a writable redacted copy from this session. */
  isRedactedCopy(): boolean
  /** Reports how many unapplied redaction marks exist (guards AI and structural page ops). */
  setPendingRedactions(count: number): void
  hasPendingRedactions(): boolean
  /** Applies permanent redactions via the PC engine, disposes the worker before saving, and reloads. */
  applyRedactions(
    regions: readonly RedactionInput[],
    options?: PdfRedactionApplyOptions,
  ): Promise<PdfRedactionApplyResult>
  showToast(input: ToastRequest | string): void
  /** Takes down the toast shown with this id, if it is still shown. */
  dismissToast(id: string): void
  translate(key: MobileStringKey, params?: Params): string
}

/** What a feature hook receives on every Workspace render. */
export interface PdfFeatureContext {
  readonly feature: PdfFeatureId
  readonly model: PdfOpenedDocument
  readonly mode: DocumentMode
  /** App's permission and the document's own read-only judgment together. */
  readonly canEdit: boolean
  /** Edit mode on an editable document: only then may the feature change anything. */
  readonly editing: boolean
  readonly lang: Lang
  readonly t: (key: MobileStringKey, params?: Params) => string
  readonly viewer: PdfViewerHandle | null
  /** The pending edits; the Workspace re-renders when they change. */
  readonly edits: EditSnapshot
  /** The bar tool that is on, if any. */
  readonly activeTool: PdfToolId | null
  /** This feature's bar tool is the one that is on. */
  readonly toolActive: boolean
  setActiveTool(tool: PdfToolId | null): void
  /** Switches the document to edit mode; `editing` turns true on a later render. */
  enterEdit(): void
  /** The page's geometry with its pending rotation (PC `PageGeom`, for pdfRectToCss/viewToPdf/pdfToView). */
  pageGeom(pageIndex: number): PageGeom
  readonly services: PdfEditServices
  /** The handwriting bar's state: pen slots, pen menu, the shared pen/finger router. */
  readonly ink: PdfInkState
}

/** One page as a feature overlay sees it (mounted inside the page box, page CSS px). */
export type PdfFeaturePage = PdfPageOverlayContext

/** What a feature adds to the Workspace. Every field is optional. */
export interface PdfFeatureChrome {
  /**
   * One of its bar tools was turned on (`active`) or off from the bar; `tool` says which (the
   * draw feature answers several).
   */
  readonly onToolPress?: (active: boolean, tool: PdfToolId) => void
  /**
   * The window its bar tool opens when that tool, already on, is pressed again (the text
   * highlighter's slots, later the eraser's options). Return it only while its tool is on.
   */
  readonly toolPanel?: ReactNode
  /** A one-line hint by the handwriting bar while its tool is on (the lasso with nothing picked). */
  readonly toolHint?: string
  /** Its More-sheet entry was pressed (pages: Organize pages, link: Insert link). */
  readonly onMorePress?: () => void
  /** Extra [⋯] rows, after the frame's own. */
  readonly moreItems?: readonly EditorQuickActionItem[]
  /** Drawn in the document stage above the pages: sheets (`Sheet`), floating bars. */
  readonly stageExtras?: ReactNode
  /** Drawn inside each page box above the bitmap, links and search hits. */
  readonly renderPageOverlay?: (page: PdfFeaturePage) => ReactNode
  /** PDF.js annotation mode of the page bitmaps (form: `AnnotationMode.ENABLE_FORMS`). */
  readonly annotationMode?: number
  /** The form fields its layer draws over the bitmaps, by page (the page previews draw them too). */
  readonly formWidgets?: ReadonlyMap<number, readonly FormWidget[]>
  /** Areas marked for redaction and not removed yet, for the page previews. */
  readonly redactionMarks?: readonly RedactionInput[]
  /** The text box being typed in: the previews show it, and its page stays in the document. */
  readonly textDraft?: TextDraft
  /** What the page previews say of pages about to go or to move, by original index. */
  readonly pageNotes?: ReadonlyMap<number, PdfPageNote>
  readonly blocksTextSelection?: boolean
  /** The long-press menu's actions while editing; `more` ones sit behind its [More]. */
  readonly textSelectionActions?: readonly PdfSelectionAction[]
  /**
   * The long-press menu's actions while viewing a document that can be edited: pressing
   * one switches to edit mode and does it there (`more` is ignored; [More] holds only
   * [Select all] while viewing).
   */
  readonly viewTextSelectionActions?: readonly PdfSelectionAction[]
  /** When true, only this feature's textSelectionActions appear in the selection menu. */
  readonly replaceTextSelectionActions?: boolean
  /** Notified when a long-press hits a page with no selectable text layer. */
  readonly onNoTextAtHold?: () => void
  /**
   * A dedicated feature bar takes the bottom bar's place (one bottom bar, DESIGN.md): on a phone
   * the handwriting bar steps aside while it is shown.
   */
  readonly hideDefaultEditToolbar?: boolean
}

/** A feature slot. `useFeature` is a React hook called on every Workspace render. */
export interface PdfFeature {
  readonly id: PdfFeatureId
  readonly useFeature?: (ctx: PdfFeatureContext) => PdfFeatureChrome
}
