import { vi } from 'vitest'
import type {
  DocxEditorCommands,
  DocxEditorHandle,
  DocxSelectionState,
} from '../../src/renderer/editors/docx/contract'

export function createDocxFakeHandle(initial: Partial<DocxSelectionState> = {}) {
  let selection: DocxSelectionState = {
    empty: true,
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    align: 'left',
    list: null,
    heading: null,
    fontSizePt: 11,
    fontFamily: null,
    fontFamilyState: 'inherited',
    selectionRevision: 0,
    color: null,
    inTable: false,
    canUndo: false,
    canRedo: false,
    ...initial,
  }
  const listeners = new Set<(state: DocxSelectionState) => void>()
  const commands = {
    toggleBold: vi.fn(),
    toggleItalic: vi.fn(),
    toggleUnderline: vi.fn(),
    toggleStrike: vi.fn(),
    setAlign: vi.fn(),
    setHeading: vi.fn(),
    toggleList: vi.fn(),
    indent: vi.fn(),
    outdent: vi.fn(),
    setFontFamily: vi.fn(),
    setFontSize: vi.fn(),
    setColor: vi.fn(),
    clearFormatting: vi.fn(),
    insertTable: vi.fn(),
    addRow: vi.fn(),
    addColumn: vi.fn(),
    deleteRow: vi.fn(),
    deleteColumn: vi.fn(),
    deleteTable: vi.fn(),
    insertImage: vi.fn(async () => {}),
    undo: vi.fn(),
    redo: vi.fn(),
    selectedText: vi.fn(() => null),
    deleteSelection: vi.fn(),
    insertText: vi.fn(),
    selectAll: vi.fn(),
  } satisfies DocxEditorCommands
  const handle: DocxEditorHandle = {
    commands,
    getSelectionState: () => selection,
    onSelectionChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    onChange: () => () => {},
    setEditable: () => {},
    isDirty: () => false,
    getSaveInput: () => ({}),
    markSaved: () => {},
    destroy: () => listeners.clear(),
  }
  return {
    handle,
    commands,
    setSelection(patch: Partial<DocxSelectionState>) {
      selection = { ...selection, ...patch }
      for (const listener of listeners) listener(selection)
    },
  }
}
