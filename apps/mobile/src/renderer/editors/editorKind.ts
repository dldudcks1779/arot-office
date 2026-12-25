import type { ComponentType } from 'react'
import type { AiChangeLine } from '@genoffice/ui'
import type { AgentSkill } from '@genoffice/agent-core'
import type { Lang, Params } from '@genoffice/i18n'
import type { ActiveDocState } from '@genoffice/mobile-bridge/session-state'
import type { DocumentJumpTarget } from '@genoffice/mobile-bridge/search'
import type {
  MobileClient,
  MobileDocFormat,
  MobileDocSession,
  MobileTheme,
} from '@genoffice/mobile-bridge/transport'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import type { ToastRequest } from '../components/Toast'
import type { MobileStringKey } from '../i18n/strings'
import type { EditorShellProps } from '../shell/EditorShell'
import type { MobileWindowClass } from '../shell/useViewportLayout'

// Types only: the registry and the kind files both import these, so keeping them
// apart from registry.ts avoids an import cycle.

/** See `EditorKind.aiEditing`. */
export type EditorAiEditing = 'text' | 'readOnly'

/** One kind of editor the app can open documents in (registered in registry.ts). */
export interface EditorKind {
  /** Stable id: 'hwp' | 'markdown' now; tracks use 'sheets' | 'pdf' | 'html' | 'epub' | 'pptx'. */
  readonly id: string
  readonly formats: readonly MobileDocFormat[]
  /** Extensions offered to the system picker and allowed by the open gate, in order. */
  readonly openExtensions: readonly string[]
  /** Formats the [+] sheet can create (untitled). Absent: none. */
  readonly createFormats?: readonly MobileDocFormat[]
  /** Name of the editor in lists (editor on/off in settings). */
  readonly labelKey?: MobileStringKey
  /** false: read-only kind — no edit mode, no save, no recovery copy. */
  readonly editable: boolean
  /** false: the AI entry points stay hidden for this kind even when AI is on. */
  readonly hasAi: boolean
  /**
   * What the AI may do with the text of this kind's documents (separate from `hasAi`, which only
   * decides whether the AI entry is shown, and from `EditorDocument.aiAvailable`, a per-document hide):
   * - absent: no read-only-AI notice and no polish quick chip (the default, e.g. sheets, pdf);
   * - 'text': the AI can rewrite the document's text, so the polish chip may show while the document is editable;
   * - 'readOnly': the AI only reads and answers; the AI panel shows the "can't be edited by AI yet" notice
   *   and no polish chip.
   */
  readonly aiEditing?: EditorAiEditing
  /** Format of the untitled session a recovery copy of `format` reopens in. */
  recoveryFormat(format: MobileDocFormat): MobileDocFormat
  /** Reads the document; runs before the session switch (which may ask to save). */
  open(request: EditorOpenRequest): Promise<EditorOpened>
}

export interface EditorOpenRequest {
  readonly session: MobileDocSession
  readonly client: MobileClient
  readonly isUntitled: boolean
  readonly lang?: Lang
  readonly recoveryBytesBase64?: string
  readonly initialLocation?: DocumentJumpTarget
}

export interface EditorOpened {
  /** The document is protected and must not be changed (the HWP rule: save and edited share refused).
   *  A kind that unlocks a file and lets it be edited leaves this unset. */
  readonly encrypted?: boolean
  readonly distribution?: boolean
  readonly trackingDropped?: boolean
  /** Banner when the document opens; null clears the banner. */
  readonly noticeKey: MobileStringKey | null
  /** Called once, after the session switch went through. */
  start(host: EditorHost): EditorDocument
  /** Called instead of start when the switch did not go through (the user kept the current document):
   *  free whatever open() prepared. */
  discard?(): void
}

/** Optional third argument of `EditorDocument.exportPdf`. */
export interface EditorPdfExportOptions {
  /** Reports progress while the PDF is produced (e.g. pages done of pages total). */
  onProgress?(done: number, total: number): void
}

/** PDF output produced by an editor for native printing or PDF sharing. */
export type EditorPdfExportResult =
  | {
      readonly kind: 'bytes'
      readonly bytes: Uint8Array
      readonly fileName: string
      /** Optional non-fatal notice shown after export (e.g. missing glyphs). */
      readonly noticeKey?: MobileStringKey
    }
  | {
      /** Unmodified PDF session: Rust copies and prints directly from the original URI. */
      readonly kind: 'session-original'
      readonly fileName: string
    }

/** One opened document. Lives in App for as long as the document is active,
 *  also while its Workspace is not mounted. */
export interface EditorDocument {
  save?(doc: ActiveDocState, forceSaveAs: boolean): Promise<boolean>
  share(doc: ActiveDocState): Promise<void>
  /** Produces PDF bytes (or marks an unmodified PDF session) for printing or PDF sharing. */
  exportPdf?(
    doc: ActiveDocState,
    target: 'print' | 'share',
    options?: EditorPdfExportOptions,
  ): Promise<EditorPdfExportResult | null>
  /** Labels print/PDF actions for scoped editors (EPUB chapter, Sheets active sheet). Defaults to 'document'. */
  readonly exportPdfScope?: 'document' | 'chapter' | 'sheet'
  writeRecovery?(doc: ActiveDocState): Promise<void>
  /** Waits until the app knows of what was changed last; asked before another document opens. */
  changesKnown?(): Promise<void>
  /** Its recovery copy is about to be deleted: a copy being made now is not written any more. */
  dropRecovery?(): void
  /** true, for good: what is on screen is not the document any more. Nothing of it is saved. */
  lost?(): boolean
  /** A lost document still has a recovery copy in memory. */
  hasVolatileRecovery?(): boolean
  /** Waits for the saves and recovery copies under way. */
  settled?(): Promise<void>
  /** Throws when the tools cannot be prepared (shown as a connection error). */
  createAiRun?(ctx: EditorAiContext): Promise<EditorAiRun>
  /**
   * What the person has selected, asked when they open the AI: their message is then about it.
   * Null when nothing is, or when the text may not go to the AI.
   */
  readAiSelection?(): EditorAiSelection | null | Promise<EditorAiSelection | null>
  /**
   * true: the conversation about this document is kept on the device with it. Left out for a
   * document opened with a password: nothing of it is written outside the document.
   */
  readonly keepsAiChat?: boolean
  /** Absent: the panel offers what suits any text. */
  readonly aiStart?: EditorAiStart
  /** Links to places of this document in the AI's answers, when it can go to them. */
  readonly aiLinks?: EditorAiLinks
  /** Created once per document; renders EditorShell with `frame` plus its own bars and sheets. */
  readonly Workspace: ComponentType<EditorWorkspaceProps>
  /** true: opens to be looked at also when it is new, as a recording is made before it is edited. */
  readonly opensInView?: boolean
  /** false: this document is read-only even though its kind can edit. */
  readonly editable?: boolean
  /** false: the AI entry points stay hidden for this document (e.g. a file opened with a password). */
  readonly aiAvailable?: boolean
  /** Called once when the document is closed or replaced by another: free engines, delete temp files. */
  dispose?(): void
}

export interface EditorWorkspaceProps {
  readonly frame: EditorFrameProps
  readonly mode: DocumentMode
  readonly canEdit: boolean
  readonly lang: Lang
  readonly theme: MobileTheme
}

/** The EditorShell props App owns. */
export type EditorFrameProps = Omit<
  EditorShellProps,
  | 'quickActions'
  | 'formatGroups'
  | 'insertItems'
  | 'moreItems'
  | 'morePairs'
  | 'viewTools'
  | 'onFitToWidth'
  | 'children'
>

/** What App lends an opened document. */
export interface EditorHost {
  readonly client: MobileClient
  markDirty(dirty: boolean): void
  updateSession(meta: { session: MobileDocSession; dirty: boolean; isUntitled: boolean }): void
  setNotice(text: string | null): void
  /** What Toast.tsx's showToast takes. */
  showToast(input: ToastRequest | string): void
  /** Takes down the toast shown with this id, if it is still shown. */
  dismissToast?(id: string): void
  /** Content changed (every keystroke, AI edit, undo): App restarts the 2 s recovery timer. */
  contentChanged(): void
  refreshHome(): Promise<void>
  openSession(session: MobileDocSession): Promise<void>
  /** Closes a lost document and opens it again; home when a copy there has to be decided on. */
  reopen?(): Promise<void>
  translate(key: MobileStringKey, params?: Params): string
  /** From shell/useViewportLayout.ts. */
  windowClass(): MobileWindowClass
}

/** Links the model writes to a place in the document, such as `[B12](sheetnav://B12)`. */
export interface EditorAiLinks {
  /** what the links start with, e.g. `sheetnav://` */
  readonly scheme: string
  /** Shows the place; false when the document has no such place. */
  follow(href: string): boolean
}

/** What the AI panel offers before the first message, in place of the requests for any text. */
export interface EditorAiStart {
  /** An id, what the button says, and what is sent for it. */
  readonly requests: readonly (readonly [
    id: string,
    label: MobileStringKey,
    prompt: MobileStringKey,
  ])[]
  /** What the person should know about what is sent. */
  lines(): readonly MobileStringKey[]
}

/** The part of the document a message is about. */
export interface EditorAiSelection {
  readonly text: string
  /** The editor's own form of it; without one the text goes along with the message. */
  readonly token?: unknown
}

/** What one AI run changed, place by place, where the editor can tell. */
export interface EditorAiChanges {
  readonly lines: readonly AiChangeLine[]
  /** Brings the place of a `showable` line into view, without opening the keyboard. */
  show(index: number): void
  /** Takes the marks of the changes off the document: the person has seen them. */
  clearMarks?(): void
}

/** What one AI run did to the document, and the way back. */
export interface EditorAiUndo {
  readonly summary: string
  /** Answers false when it changed nothing: the card keeps its undo. */
  readonly undo: () => boolean | void
  readonly changes?: EditorAiChanges
}

export interface EditorAiContext {
  getMode(): DocumentMode
  getCapabilities(): {
    writable: boolean
    encrypted: boolean
    distribution: boolean
    isUntitled: boolean
  }
  switchToEdit(): void
  setUndo(entry: EditorAiUndo | null): void
  getLang(): Lang
  /** What the message is about, when the editor gave its own form of it (`readAiSelection`). */
  getSelection?(): EditorAiSelection | null
  /** What is sent, for an editor that fits the request to it. */
  readonly request?: EditorAiRequest
}

export interface EditorAiRequest {
  /** the person's words, those of the conversation so far included */
  readonly text: string
  /** the names of the photos that go with the message */
  readonly attachments: readonly string[]
  /** the provider that answers; null while none is connected */
  readonly provider: string | null
}

export interface EditorAiRun {
  readonly skill: AgentSkill
  /**
   * Lays out the whole request around everything the panel put together, the question card
   * included: the tools and the rules this request needs. Absent: all of them go.
   */
  layOut?(composed: AgentSkill): AgentSkill
  /** What goes at the very end of the system text, behind what `layOut` adds. */
  systemSuffix?(): string
  /** The loop's `documentState`: equal answers mean the document holds the same. */
  documentState?(): string | undefined
  /** After the run ends (done, error or stop). */
  finish?(): void | Promise<void>
}
