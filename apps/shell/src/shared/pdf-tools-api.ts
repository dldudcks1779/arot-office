import type {
  PdfInputProblem,
  PdfOrganizePageSpec,
  PdfPickedFileKind,
  PdfToolAccept,
  PdfToolId,
  PdfToolInputKind,
  PdfToolOptions,
} from '@genoffice/pdf-ops/tool-ids'

import type { Lang } from '@genoffice/i18n'

/**
 * The PDF tools window: pick a task first, then the files it needs, then get
 * a new file. Every tool runs on the user's PC without AI and never writes
 * over its source. Plan: docs/plans/pdf-tools.md, decision 0030.
 *
 * Kept apart from pdf-tools-home-channels.ts: the shell preload and this
 * window's preload are separate bundle entries, and a module both import by
 * value would become a shared chunk a sandboxed preload cannot load.
 */
export const PDF_TOOLS_CHANNELS = {
  getInit: 'pdf-tools:get-init',
  pickInputs: 'pdf-tools:pick-inputs',
  dropInputs: 'pdf-tools:drop-inputs',
  releaseInputs: 'pdf-tools:release-inputs',
  unlockInput: 'pdf-tools:unlock-input',
  promoteResult: 'pdf-tools:promote-result',
  promoteInput: 'pdf-tools:promote-input',
  auditSpace: 'pdf-tools:audit-space',
  ocrAvailable: 'pdf-tools:ocr-available',
  renderThumbs: 'pdf-tools:render-thumbs',
  cancelThumbs: 'pdf-tools:cancel-thumbs',
  mixStatus: 'pdf-tools:mix-status',
  confirmSavePartial: 'pdf-tools:confirm-save-partial',
  openInEditorWithInput: 'pdf-tools:open-in-editor-with-input',
  run: 'pdf-tools:run',
  openResult: 'pdf-tools:open-result',
  revealResult: 'pdf-tools:reveal-result',
  openInEditor: 'pdf-tools:open-in-editor',
  openSplitInEditor: 'pdf-tools:open-split-in-editor',
  readBookmarks: 'pdf-tools:read-bookmarks',
  findBlankPages: 'pdf-tools:find-blank-pages',
  cancelFind: 'pdf-tools:cancel-find',
  /** personal-information masking: find, reveal, draw, run, undo, save the table */
  piiFind: 'pdf-tools:pii-find',
  piiReveal: 'pdf-tools:pii-reveal',
  piiAddRegion: 'pdf-tools:pii-add-region',
  piiRun: 'pdf-tools:pii-run',
  piiUnmask: 'pdf-tools:pii-unmask',
  piiSaveMapping: 'pdf-tools:pii-save-mapping',
  /** stop a tool that reports progress (compress, batch, ocr, etc.) */
  cancelRun: 'pdf-tools:cancel-run',
  /** the task the PDF editor's ribbon asked for, taken once */
  takeStart: 'pdf-tools:take-start',
  /** main → window: a task from the ribbon is waiting */
  startReady: 'pdf-tools:start-ready',
  /** main → window: PdfProgressEvent while work runs */
  progress: 'pdf-tools:progress',
  close: 'pdf-tools:close',
} as const

export {
  PDF_TOOL_ANNOT_KINDS,
  PDF_TOOL_IDS,
  PDF_TOOL_MARGINS,
  PDF_TOOL_PAPERS,
  PDF_TOOL_SHEET_PAGES,
} from '@genoffice/pdf-ops/tool-ids'
export type {
  PdfCompressMode,
  PdfConvertFormat,
  PdfImageOptimize,
  PdfImageOrientation,
  PdfInputProblem,
  PdfOrganizePageSpec,
  PdfPickedFileKind,
  PdfToolAccept,
  PdfToolAnnotKind,
  PdfToolId,
  PdfToolInputKind,
  PdfToolMargin,
  PdfToolOptions,
  PdfToolPaper,
} from '@genoffice/pdf-ops/tool-ids'

/** Tools that need the PDF editor's view; their cards open the file in a PDF tab */
export const PDF_EDITOR_TOOL_IDS = ['stamps', 'crop', 'edit'] as const
export type PdfEditorToolId = (typeof PDF_EDITOR_TOOL_IDS)[number]

/** One picked file, as the window may see it: an opaque id, never the path */
export interface PdfToolInput {
  id: string
  kind: PdfPickedFileKind
  name: string
  /** 1 for a picture; 0 while a document is pending conversion */
  pages: number
  size: number
  encrypted?: boolean
  unlocked?: boolean
  unsavedWarning?: boolean
  hasTextLayer?: boolean
  mixState?: 'pending' | 'converting' | 'ready' | 'error'
  mixError?: string
  thumb?: string | null
}

export interface PdfPickResult {
  inputs: PdfToolInput[]
  rejected: { name: string; problem: PdfInputProblem }[]
}

export type PdfToolError =
  | 'no-input'
  | 'need-two'
  | 'one-file'
  | 'missing'
  | 'too-large'
  | 'range'
  | 'same-as-source'
  | 'unsaved-target'
  | 'busy'
  | 'no-text'
  | 'need-background'
  | 'need-even'
  | 'no-annots'
  | 'annots-locked'
  | 'no-kinds'
  | 'all-pages'
  | 'not-found'
  | 'none-chosen'
  | 'not-smaller'
  | 'password-empty'
  | 'password-same'
  | 'password-long'
  | 'wrong-password'
  | 'no-ocr-engine'
  | 'no-ocr-changes'
  | 'no-embedded-images'
  | 'invalid-target-size'
  | 'mix-converting'
  | 'mix-failed'
  | 'empty-organize'
  | 'no-bookmarks'
  | 'invalid-size'
  | 'failed'

export interface PdfToolRunRequest {
  tool: PdfToolId
  /** ids from pickInputs/dropInputs, in the order the user arranged them */
  inputIds: string[]
  options: PdfToolOptions
  /** overlay: the id of the PDF picked as the background */
  backgroundId?: string
  /** interleave: even-pages PDF input id */
  evenId?: string
  /** organize: full or selected page descriptors to assemble */
  organizePlan?: PdfOrganizePageSpec[]
}

export interface PdfBatchItemOutcome {
  inputId: string
  name: string
  status: 'ok' | 'target-not-met' | 'skipped' | 'failed'
  outputs?: { id: string; name: string; size: number }[]
  reason?: PdfToolError | 'unlocked-missing'
  achievedBytes?: number
  targetBytes?: number
  /** stripAnnots: annotations that stayed because they are locked */
  lockedKept?: number
}

export interface PdfSpaceAudit {
  totalBytes: number
  imagesBytes: number
  fontsBytes: number
  contentBytes: number
  otherBytes: number
  duplicateImageCount: number
  duplicateImageSavableBytes: number
}

export interface PdfProgressEvent {
  done: number
  total: number
  fileDone?: number
  fileTotal?: number
  currentName?: string
}

export type PdfToolRunResult =
  | {
      ok: true
      outputs: { id: string; name: string; size: number }[]
      notice?: 'unlocked-unencrypted'
      ocrSummary?: { ocredPages: number; skippedPages: number }
      batch?: PdfBatchItemOutcome[]
      /** 1-based pages that exceeded maxSize on their own */
      oversizedPages?: number[]
      /** stripAnnots: annotations that stayed because they are locked */
      lockedKept?: number
    }
  | {
      ok: false
      targetMissed: true
      pendingId: string
      achievedBytes: number
      targetBytes: number
      originalBytes: number
    }
  | { ok: false; canceled: true; savedCount?: number }
  | { ok: false; error: PdfToolError }

export interface PdfBookmarkItem {
  title: string
  level: number
  /** 1-based page number */
  page: number
}

export type PdfBookmarksResult =
  | { ok: true; bookmarks: PdfBookmarkItem[] }
  | { ok: false; error: 'no-input' | 'missing' | 'failed' }

/** A page that may be blank, for the user to look at before anything is removed */
export interface PdfBlankCandidate {
  /** 1-based */
  page: number
  /** draws nothing at all, or white but for specks */
  reason: 'empty' | 'nearly-white'
  /** a PNG data URL of the page; null past the candidates that get one */
  thumb: string | null
}

export type PdfBlankPagesResult =
  | { ok: true; pageCount: number; candidates: PdfBlankCandidate[] }
  | { ok: false; canceled: true }
  | { ok: false; error: 'no-input' | 'missing' | 'busy' | 'failed' }

/** A kind the review table shows; 'classNo' is not a PiiKind (grade/class/number) */
export type PdfPiiKind =
  | 'rrn'
  | 'phone'
  | 'email'
  | 'card'
  | 'account'
  | 'bizno'
  | 'name'
  | 'address'
  | 'other_id'
  | 'custom'
  | 'classNo'

/** One review-table row: no file path, no rectangle, no original value */
export interface PdfPiiCandidateRow {
  id: string
  fileId: string
  kind: PdfPiiKind
  /** 1-based page */
  page: number
  /** partially masked value for the table */
  shown: string
  /** up to 12 characters before and after the value, which itself reads `○○` */
  context: string
  /** needs a human look ("확인 필요") */
  weak: boolean
  /** how many places in this file hold the same value */
  occurrences: number
  /** one opaque id per distinct value, the same in every file; never the value itself */
  group: string
  picked: boolean
  /** the person drew this rectangle by hand */
  direct?: boolean
  /** the rectangle covers no text (a picture): it is erased from the PDF only */
  rectOnly?: boolean
  /** a roster name without its surname; shown after the other rows, with its context */
  givenName?: boolean
  /** may be an ordinary word: it arrives unticked */
  doubtful?: boolean
}

export interface PdfPiiFileRow {
  fileId: string
  inputId: string
  name: string
  pageCount: number
  status: 'found' | 'rejected' | 'failed'
  /** why the file cannot be used; form/encrypted are refusals, unreadable a failure */
  reason?: 'form' | 'encrypted' | 'unreadable' | 'failed'
  candidates: PdfPiiCandidateRow[]
  /** 0-based pages with no text layer */
  noTextPages: number[]
}

export interface PdfPiiSettings {
  kinds: PdfPiiKind[]
  strict: boolean
  /** names to mask (the roster) */
  names: string[]
  classNo: boolean
}

export interface PdfPiiState {
  sessionId: string
  settings: PdfPiiSettings
  files: PdfPiiFileRow[]
}

export interface PdfPiiFindRequest {
  /** ids from pickInputs/dropInputs; files already in the session are found again */
  inputIds: string[]
  kinds: PdfPiiKind[]
  strict: boolean
  names: string[]
  classNo: boolean
  /** drop the whole session first ([새 작업]) */
  startOver?: boolean
}

export type PdfPiiFindReply =
  | { ok: true; state: PdfPiiState }
  | { ok: false; canceled: true }
  | { ok: false; error: 'no-input' | 'one-file' | 'missing' | 'busy' | 'failed' }

export type PdfPiiRevealReply =
  { ok: true; values: { id: string; value: string }[] } | { ok: false; error: 'not-found' }

export interface PdfPiiAddRegionRequest {
  fileId: string
  /** 1-based page */
  page: number
  /** PDF points, bottom-left origin, unrotated page space */
  rect: { x0: number; y0: number; x1: number; y1: number }
}

export type PdfPiiAddRegionReply =
  | { ok: true; state: PdfPiiState }
  | { ok: false; error: 'not-found' | 'range' | 'no-text' | 'overlap' | 'busy' }

export interface PdfPiiRunRequest {
  inputIds: string[]
  /** the candidate ids the person kept; authoritative for this run */
  picked: string[]
  outputs: { pdf: boolean; text: boolean }
}

export interface PdfPiiRunFileOutcome {
  inputId: string
  fileId: string
  name: string
  status: 'ok' | 'failed'
  outputs?: { id: string; name: string; size: number }[]
  reason?:
    | 'region-cap'
    | 'residual'
    | 'blocked'
    | 'moved'
    | 'form'
    | 'encrypted'
    | 'unreadable'
    | 'missing'
    | 'failed'
    | 'unsaved-target'
    | 'same-as-source'
  /** region-cap: how many places were erased out of how many */
  done?: number
  total?: number
  /** blocked: 1-based page */
  page?: number
  /** blocked/residual: the values that could not be removed */
  values?: string[]
  /** the rows to point at in the review table (ids of the values above) */
  rows?: string[]
  /**
   * What the run removed besides the page content. The result line shows the three a
   * person can point at in an outline or a file viewer; the scrub counts the rest
   * internally (decision 0243).
   */
  counts?: {
    redacted: number
    info: number
    outlines: number
    attachments: number
  }
}

export type PdfPiiRunReply =
  | { ok: true; files: PdfPiiRunFileOutcome[] }
  | { ok: false; canceled: true }
  | {
      ok: false
      error: 'no-input' | 'one-file' | 'busy' | 'failed' | 'none-chosen' | 'not-found'
    }

export type PdfPiiUnmaskReply =
  { ok: true; text: string; unknown: number } | { ok: false; error: 'no-session' }

export type PdfPiiSaveMappingReply =
  { ok: true } | { ok: false; canceled: true } | { ok: false; error: 'no-mapping' | 'failed' }

/** A task opened from the PDF editor's ribbon or promoted from another tool */
export interface PdfToolsStart {
  tool: PdfToolId
  inputs: PdfToolInput[]
  rejected: PdfPickResult['rejected']
}

export type PdfToolsTheme = 'light' | 'dark' | 'system'

export interface PdfToolsInit {
  lang: Lang
  theme: PdfToolsTheme
}

export interface PdfMixStatusEvent {
  inputId: string
  state: 'pending' | 'converting' | 'ready' | 'error'
  pages?: number
  thumb?: string | null
  error?: string
}

export interface PdfRenderThumbsResultOk {
  ok: true
  pageCount: number
  thumbs: {
    page: number
    widthPt: number
    heightPt: number
    /** 0, 90, 180 or 270: how the page is turned; the size above is already turned */
    rotation: number
    thumb: string
  }[]
}

export type PdfRenderThumbsResult =
  PdfRenderThumbsResultOk | { ok: false; canceled?: true; error?: PdfToolError }

export interface PdfToolsWindowApi {
  getInit(): Promise<PdfToolsInit>
  onThemeChanged(handler: (theme: PdfToolsTheme) => void): () => void
  /** a main-process open dialog; the window gets ids, never paths */
  pickInputs(
    multi: boolean,
    kind?: PdfToolInputKind,
    accept?: PdfToolAccept,
  ): Promise<PdfPickResult>
  /** drag-and-drop: preload resolves File -> path via webUtils.getPathForFile, main returns opaque ids */
  dropInputs(files: File[], kind?: PdfToolInputKind, accept?: PdfToolAccept): Promise<PdfPickResult>
  /** release removed or abandoned input ids so main clears cached passwords, bytes, and mix temp PDFs */
  releaseInputs(ids: string[]): Promise<void>
  unlockInput(
    inputId: string,
    password: string,
  ): Promise<
    { ok: true; pages: number } | { ok: false; error: 'wrong-password' | 'missing' | 'failed' }
  >
  promoteResult(
    outputId: string,
    nextTool: PdfToolId,
  ): Promise<{ ok: true; start: PdfToolsStart } | { ok: false; error: PdfToolError }>
  promoteInput(
    inputId: string,
    nextTool: PdfToolId,
  ): Promise<{ ok: true; start: PdfToolsStart } | { ok: false; error: PdfToolError }>
  auditSpace(
    inputId: string,
  ): Promise<{ ok: true; audit: PdfSpaceAudit } | { ok: false; error: PdfToolError }>
  ocrAvailable(): Promise<{ available: boolean; platform: string }>
  /** `large`: a single page drawn big enough to read and point at */
  renderThumbs(
    inputId: string,
    startPage: number,
    endPage: number,
    large?: boolean,
  ): Promise<PdfRenderThumbsResult>
  cancelThumbs(): Promise<void>
  onMixStatus(handler: (ev: PdfMixStatusEvent) => void): () => void
  confirmSavePartial(pendingId: string, save: boolean): Promise<PdfToolRunResult>
  run(request: PdfToolRunRequest): Promise<PdfToolRunResult>
  openResult(id: string): Promise<void>
  revealResult(id: string): Promise<void>
  /** pick a PDF and open it in a PDF editor tab */
  openInEditor(): Promise<void>
  /** open an already-picked PDF input in a PDF editor tab */
  openInEditorWithInput(inputId: string): Promise<void>
  /** open a picked PDF in the editor and immediately launch the visual Split dialog */
  openSplitInEditor(inputId: string): Promise<void>
  /** read document bookmarks for a picked PDF */
  readBookmarks(inputId: string): Promise<PdfBookmarksResult>
  /** look for blank pages in a picked PDF, in a process of its own */
  findBlankPages(inputId: string): Promise<PdfBlankPagesResult>
  /** find personal information in the picked PDFs, in a process of its own */
  piiFind(request: PdfPiiFindRequest): Promise<PdfPiiFindReply>
  /** the original text of the rows asked for, one call at a time */
  piiReveal(ids: string[]): Promise<PdfPiiRevealReply>
  /** add a hand-drawn rectangle as a candidate */
  piiAddRegion(request: PdfPiiAddRegionRequest): Promise<PdfPiiAddRegionReply>
  /** write the masked PDF and the pseudonym text of the rows kept */
  piiRun(request: PdfPiiRunRequest): Promise<PdfPiiRunReply>
  /** turn pseudonym markers back into the real values */
  piiUnmask(text: string): Promise<PdfPiiUnmaskReply>
  /** save the marker table as CSV, after the person confirmed the warning */
  piiSaveMapping(): Promise<PdfPiiSaveMappingReply>
  cancelFind(): Promise<void>
  cancelRun(): Promise<void>
  onProgress(handler: (done: number, total: number, detail?: PdfProgressEvent) => void): () => void
  /** the task the editor's ribbon opened this window on, once; null when none waits */
  takeStart(): Promise<PdfToolsStart | null>
  onStartReady(handler: () => void): () => void
  close(): Promise<void>
}

export interface PdfToolsHomeApi {
  open(): Promise<void>
}
