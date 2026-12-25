import type { Editor } from '@tiptap/core'
import { TextSelection, type Command } from '@tiptap/pm/state'
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  deleteColumn,
  deleteRow,
  deleteTable,
} from '@tiptap/pm/tables'
import type { NewImage } from '@genoffice/docx-engine'
import {
  applyParagraphStyleId,
  imageSizeOf,
  insertTableAt,
  setParaAttrs,
} from '../../../../../../docs/src/renderer/components/ribbon-tabs'
import { stepParagraphIndent } from '../../../../../../docs/src/renderer/editor/indent'
import {
  defaultParagraphStyleId,
  headingStyleId,
} from '../../../../../../docs/src/renderer/style-gallery'
import type { DocxEditorCommands, DocxParsed } from '../contract'

type ListKind = 'bullet' | 'ordered'
const paragraphTypes = new Set(['docParagraph', 'docHeading', 'docListItem'])
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/gif'])

function listSelection(editor: Editor, kind: ListKind, numId: string | null) {
  const { state, view } = editor
  const { from, to } = state.selection
  const type = state.schema.nodes[numId ? 'docListItem' : 'docParagraph']!
  const tr = state.tr
  state.doc.nodesBetween(from, to, (node, pos, parent, index) => {
    if (!paragraphTypes.has(node.type.name)) return
    if (!parent?.canReplaceWith(index, index + 1, type)) return false
    tr.setNodeMarkup(pos, type, {
      ...node.attrs,
      ...(numId
        ? { kind, numId, ilvl: node.type.name === 'docListItem' ? node.attrs.ilvl : 0 }
        : {}),
    })
    return false
  })
  if (tr.docChanged) {
    view.focus()
    view.dispatch(tr.scrollIntoView())
  }
}

function base64(bytes: Uint8Array): string {
  let raw = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    raw += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(raw)
}

function wordColor(css: string): string | undefined {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(css.trim())?.[1]
  if (hex) return hex.length === 6 ? hex : [...hex].map((digit) => digit + digit).join('')
  const style = document.createElement('span').style
  style.color = css
  if (!style.color) return
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return
  context.fillStyle = style.color
  return /^#([\da-f]{6})$/i.exec(context.fillStyle)?.[1]
}

export function createCommands(
  editor: Editor,
  parsed: DocxParsed,
  canEdit: () => boolean,
  canSelect: () => boolean,
  numberList: (kind: ListKind) => string | null,
  imageError: () => Error,
): DocxEditorCommands {
  const runTable = (command: Command) => {
    if (canEdit() && command(editor.state, editor.view.dispatch)) editor.view.focus()
  }
  const toggleMark = (mark: string) => {
    if (canEdit()) editor.chain().focus().toggleMark(mark).run()
  }
  const changeTextStyle = (attrs: Record<string, unknown>) => {
    if (canEdit()) editor.chain().focus().setMark('docTextStyle', attrs).run()
  }

  return {
    toggleBold: () => toggleMark('bold'),
    toggleItalic: () => toggleMark('italic'),
    toggleUnderline: () => toggleMark('underline'),
    toggleStrike: () => toggleMark('strike'),
    setAlign(align) {
      if (canEdit()) setParaAttrs(editor, { align })
    },
    setHeading(level) {
      if (!canEdit() || (level !== null && (!Number.isInteger(level) || level < 1 || level > 6)))
        return
      const style =
        level === null
          ? defaultParagraphStyleId(parsed.styles)
          : headingStyleId(parsed.styles, level)
      applyParagraphStyleId(editor, style ?? null, level)
    },
    toggleList(kind) {
      if (!canEdit()) return
      const removing = editor.isActive('docListItem', { kind })
      const numId = removing ? null : numberList(kind)
      if (removing || numId !== null) listSelection(editor, kind, numId)
    },
    indent() {
      if (canEdit()) stepParagraphIndent(editor, 1)
    },
    outdent() {
      if (canEdit()) stepParagraphIndent(editor, -1)
    },
    setFontFamily(family) {
      if (!family.trim()) return
      changeTextStyle({
        font: family,
        fontAscii: family,
        eastAsiaFont: family,
        eaSlotEmpty: false,
        themeRFonts: null,
      })
    },
    setFontSize(pt) {
      if (pt === null || (Number.isFinite(pt) && pt >= 1 && pt <= 1638)) {
        changeTextStyle({ sizeHalfPoints: pt === null ? null : Math.round(pt * 2) })
      }
    },
    setColor(css) {
      if (!canEdit()) return
      const color = css === null ? null : wordColor(css)
      if (color !== undefined) changeTextStyle({ color })
    },
    clearFormatting() {
      if (canEdit()) editor.chain().focus().unsetAllMarks().run()
    },
    insertTable(rows, cols) {
      if (canEdit() && Number.isFinite(rows) && Number.isFinite(cols))
        insertTableAt(editor, rows, cols)
    },
    addRow: (where) => runTable(where === 'before' ? addRowBefore : addRowAfter),
    addColumn: (where) => runTable(where === 'before' ? addColumnBefore : addColumnAfter),
    deleteRow: () => runTable(deleteRow),
    deleteColumn: () => runTable(deleteColumn),
    deleteTable: () => runTable(deleteTable),
    async insertImage(bytes, mime, name) {
      if (!canEdit()) return
      if (!imageTypes.has(mime) || bytes.length === 0) throw imageError()
      const { doc, selection } = editor.state
      const encoded = base64(bytes)
      const url = `data:${mime};base64,${encoded}`
      const natural = await imageSizeOf(url).catch(() => {
        throw imageError()
      })
      if (!canEdit() || editor.state.doc !== doc || !selection.eq(editor.state.selection)) return
      if (!natural.width || !natural.height) throw imageError()
      const scale = Math.min(1, 620 / natural.width)
      const image: NewImage = {
        base64: encoded,
        mime: mime as NewImage['mime'],
        widthPx: Math.max(1, Math.round(natural.width * scale)),
        heightPx: Math.max(1, Math.round(natural.height * scale)),
        ...(name ? { altText: name } : {}),
      }
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'docProtected',
          attrs: {
            blockType: 'image',
            label: name,
            imageDataUrl: url,
            imageWidthPx: image.widthPx,
            imageHeightPx: image.heightPx,
            genImage: image,
          },
        })
        .command(({ tr, state }) => {
          const after = tr.selection.$to
          if (!after.parent.isTextblock) {
            if (!after.nodeAfter?.isTextblock)
              tr.insert(after.pos, state.schema.nodes.docParagraph!.create())
            tr.setSelection(TextSelection.near(tr.doc.resolve(after.pos + 1)))
          }
          return true
        })
        .run()
    },
    undo() {
      if (canEdit()) editor.chain().focus().undo().run()
    },
    redo() {
      if (canEdit()) editor.chain().focus().redo().run()
    },
    selectedText() {
      const { selection } = editor.state
      if (selection.empty) return null
      const selected = selection.content().content
      return (
        selected.textBetween(0, selected.size, '\n', (leaf) =>
          leaf.type.name === 'hardBreak' ? '\n' : String(leaf.attrs.text ?? ''),
        ) || null
      )
    },
    deleteSelection() {
      if (canEdit()) editor.chain().focus().deleteSelection().run()
    },
    insertText(text) {
      if (!canEdit() || !text) return
      const lines = text.split(/\r\n?|\n/)
      const { state, view } = editor
      const tr = state.tr.insertText(lines[0] ?? '')
      const marks = tr.storedMarks ?? tr.selection.$from.marks()
      for (const line of lines.slice(1)) {
        const pos = tr.selection.from
        tr.replaceWith(pos, pos, [
          state.schema.nodes.hardBreak!.create(),
          ...(line ? [state.schema.text(line, marks)] : []),
        ])
        tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1 + line.length)))
      }
      view.focus()
      view.dispatch(tr.scrollIntoView())
    },
    selectAll() {
      if (canSelect()) editor.chain().focus().selectAll().run()
    },
  }
}
