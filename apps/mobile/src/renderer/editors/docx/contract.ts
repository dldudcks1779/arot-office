// Shared contract of the mobile Word (docx) track. Types only, so every part can build against it
// before the others land. Change it only together with the coordinator.
//
// Parts and the folders they own (each part edits only its own folder and i18n bundle):
//   D0  read/    open gate and format plumbing, read-only flow view, docxKind (EditorKind) wiring
//   D1  editor/  Tiptap flow editor core: PC schema and extensions, mobile host adapter, no pagination
//   D2  save/    editability check, save input -> bytes (PC save plan), verify, recovery copy, large media
//   D3  ui/      phone toolbar and format sheets, selection menu, IME and keyboard guards
import type { Lang } from '@genoffice/i18n'
import type { ParseExtras, ParsedDoc } from '@genoffice/docx-engine'

/** What parseDocx returns. */
export type DocxParsed = ParsedDoc & { extras: ParseExtras }

/** Why a .docx opens read-only on mobile. */
export type DocxEditBlock =
  'encrypted' | 'protected' | 'trackedChanges' | 'tooLarge' | 'unsupported'

export interface DocxEditability {
  readonly editable: boolean
  readonly reason?: DocxEditBlock
}

/** Formatting at the selection, for the toolbar. D1 produces it, D3 reads it. */
export interface DocxSelectionState {
  readonly empty: boolean
  readonly bold: boolean
  readonly italic: boolean
  readonly underline: boolean
  readonly strike: boolean
  readonly align: 'left' | 'center' | 'right' | 'justify' | null
  readonly list: 'bullet' | 'ordered' | null
  /** 1..6 for headings, null for body text. */
  readonly heading: number | null
  readonly fontSizePt: number | null
  readonly fontFamily: string | null
  readonly fontFamilyState: 'specified' | 'mixed' | 'inherited' | 'unavailable'
  readonly selectionRevision: number
  /** CSS colour of the text, null when mixed or automatic. */
  readonly color: string | null
  readonly inTable: boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
}

/** Commands the phone UI runs. D1 implements them on the editor, D3 calls them. */
export interface DocxEditorCommands {
  toggleBold(): void
  toggleItalic(): void
  toggleUnderline(): void
  toggleStrike(): void
  setAlign(align: 'left' | 'center' | 'right' | 'justify'): void
  setHeading(level: number | null): void
  toggleList(kind: 'bullet' | 'ordered'): void
  indent(): void
  outdent(): void
  setFontFamily(family: string): void
  setFontSize(pt: number | null): void
  setColor(css: string | null): void
  clearFormatting(): void
  insertTable(rows: number, cols: number): void
  addRow(where: 'before' | 'after'): void
  addColumn(where: 'before' | 'after'): void
  deleteRow(): void
  deleteColumn(): void
  deleteTable(): void
  insertImage(bytes: Uint8Array, mime: string, name: string): Promise<void>
  undo(): void
  redo(): void
  /** Plain text of the selection, or null when it is empty. */
  selectedText(): string | null
  deleteSelection(): void
  insertText(text: string): void
  selectAll(): void
}

/** What D2's save needs from the editor. D1 and D2 agree on the fields; D0 and D3 treat it as opaque. */
export interface DocxSaveInput {
  readonly [key: string]: unknown
}

export interface DocxEditorHandle {
  readonly commands: DocxEditorCommands
  getSelectionState(): DocxSelectionState
  onSelectionChange(listener: (state: DocxSelectionState) => void): () => void
  onChange(listener: () => void): () => void
  setEditable(editable: boolean): void
  isDirty(): boolean
  getSaveInput(): DocxSaveInput
  markSaved(): void
  destroy(): void
}

export interface DocxEditorMountOptions {
  readonly container: HTMLElement
  readonly parsed: DocxParsed
  readonly originalBytes: Uint8Array
  readonly editable: boolean
  readonly theme: 'light' | 'dark'
  readonly lang: Lang
}

/** D1 exports a function of this type from editor/index.ts. */
export type MountDocxEditor = (options: DocxEditorMountOptions) => Promise<DocxEditorHandle>

/** D2 exports an object of this type from save/index.ts. */
export interface DocxSaveApi {
  checkEditable(bytes: Uint8Array, parsed?: DocxParsed): Promise<DocxEditability>
  buildBytes(input: DocxSaveInput, originalBytes: Uint8Array): Promise<Uint8Array>
  /** Re-reads the saved bytes and throws when they do not open or lost content. */
  verify(saved: Uint8Array, input: DocxSaveInput): Promise<void>
}

/** A picked picture for insertImage. */
export interface DocxPickedImage {
  readonly bytes: Uint8Array
  readonly mime: string
  readonly name: string
}

/** Props of D3's toolbar component, which D0 renders under the editor while editing. */
export interface DocxToolbarProps {
  readonly handle: DocxEditorHandle
  /** Opens the system photo picker (D0 supplies it from the shared picker); null when cancelled. */
  pickImage(): Promise<DocxPickedImage | null>
}
