import type {} from '../../../../../../docs/src/renderer/env'
import { Extension, type AnyExtension } from '@tiptap/core'
import { DOMSerializer, type DOMOutputSpec, type Node as PmNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import {
  DocCellBoxes,
  DocInlineImage,
  DocInlineMath,
  DocNestedTable,
  DocProtected,
  DocTable,
  LinkMark,
  editorExtensions,
} from '../../../../../../docs/src/renderer/editor/extensions'
import { drawChartSvg } from '../../../../../../docs/src/renderer/editor/protected-render'
import type { ChartDisplay } from '@genoffice/docx-engine'

export function isLocalPicture(value: unknown): value is string {
  return (
    typeof value === 'string' && /^data:image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml);/i.test(value)
  )
}

function localMediaSpec(spec: DOMOutputSpec): DOMOutputSpec {
  if (!Array.isArray(spec)) return spec
  const [tag, ...parts] = spec
  const first = parts[0]
  if (first && typeof first === 'object' && !Array.isArray(first) && !(first instanceof Node)) {
    const attrs: Record<string, unknown> = { ...first }
    for (const name of ['src', 'href', 'xlink:href']) {
      const value = attrs[name]
      if (
        value !== undefined &&
        !isLocalPicture(value) &&
        !(typeof value === 'string' && value.startsWith('#'))
      ) {
        delete attrs[name]
      }
    }
    if (typeof attrs.style === 'string') {
      attrs.style = attrs.style.replace(/url\(([^)]+)\)/gi, (match, url: string) =>
        isLocalPicture(url.trim().replace(/^['"]|['"]$/g, '')) ? match : 'none',
      )
    }
    return [tag, attrs, ...parts.slice(1).map(localMediaSpec)] as DOMOutputSpec
  }
  return [tag, ...parts.map(localMediaSpec)] as DOMOutputSpec
}

const ProtectedPreview = DocProtected.extend({
  draggable: false,
  addProseMirrorPlugins: () => [],
  addNodeView() {
    return ({ node }) => {
      const spec = localMediaSpec(node.type.spec.toDOM!(node))
      const dom = DOMSerializer.renderSpec(document, spec).dom as HTMLElement
      dom.contentEditable = 'false'
      drawChartSvg(dom, node.attrs.chartDisplay as ChartDisplay | null)
      return { dom, ignoreMutation: (mutation) => mutation.type !== 'selection' }
    }
  },
})

const NestedTablePreview = DocNestedTable.extend({
  addNodeView: () => null,
  renderHTML(props) {
    return localMediaSpec(this.parent!(props))
  },
})
const CellBoxesPreview = DocCellBoxes.extend({
  renderHTML(props) {
    return localMediaSpec(this.parent!(props))
  },
})
const InlineImage = DocInlineImage.extend({
  renderHTML(props) {
    return localMediaSpec(this.parent!(props))
  },
})
const InlineMathPreview = DocInlineMath.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = DOMSerializer.renderSpec(document, node.type.spec.toDOM!(node)).dom as HTMLElement
      dom.contentEditable = 'false'
      if (typeof node.attrs.mathml === 'string' && node.attrs.mathml)
        dom.innerHTML = node.attrs.mathml
      return { dom, ignoreMutation: (mutation) => mutation.type !== 'selection' }
    }
  },
})
const LinkPreview = LinkMark.extend({
  renderHTML({ mark }) {
    return ['span', { class: 'doc-link', title: String(mark.attrs.tooltip ?? mark.attrs.href) }, 0]
  },
})
const ScrollTable = DocTable.extend({
  addNodeView() {
    const tableView = this.parent?.()
    if (!tableView) return null
    return (props) => {
      const view = tableView(props)
      const dom = document.createElement('div')
      dom.className = 'm-docx-table-scroll'
      dom.append(view.dom)
      return { ...view, dom }
    }
  },
})

function isReadOnlyPart(node: PmNode): boolean {
  return (
    node.type.name === 'docNoteRef' ||
    node.type.name === 'docXeMark' ||
    node.type.name === 'docInlineMath' ||
    node.type.name === 'docCellBoxes' ||
    (node.type.name === 'docProtected' &&
      (node.attrs.blockType !== 'image' ||
        !!node.attrs.textboxes ||
        !!node.attrs.formulaDisplay ||
        !!node.attrs.chartDisplay)) ||
    node.marks.some((mark) => ['refField', 'instrField', 'ctrlCheckbox'].includes(mark.type.name))
  )
}

/** ProseMirror shares unchanged subtrees between transactions, including the original media. */
export function readOnlyGuard(canEdit: () => boolean) {
  const cache = new WeakMap<PmNode, readonly PmNode[]>()
  const parts = (node: PmNode): readonly PmNode[] => {
    const cached = cache.get(node)
    if (cached) return cached
    const found: PmNode[] = []
    if (isReadOnlyPart(node)) found.push(node)
    else
      node.forEach((child) => {
        for (const part of parts(child)) found.push(part)
      })
    cache.set(node, found)
    return found
  }
  return Extension.create({
    name: 'mobileDocxReadOnlyParts',
    priority: 1000,
    addProseMirrorPlugins() {
      return [
        new Plugin({
          props: {
            handleKeyDown(view, event) {
              return (
                (view.composing || event.isComposing) &&
                (event.metaKey || (event.ctrlKey && !event.altKey))
              )
            },
          },
          filterTransaction(tr, state) {
            if (!tr.docChanged) return true
            if (!canEdit()) return false
            const before = parts(state.doc)
            const after = parts(tr.doc)
            return before.length === after.length && before.every((part, i) => part.eq(after[i]!))
          },
        }),
      ]
    },
  })
}

const replacements = new Map<string, AnyExtension>([
  [DocProtected.name, ProtectedPreview],
  [DocNestedTable.name, NestedTablePreview],
  [DocCellBoxes.name, CellBoxesPreview],
  [DocInlineImage.name, InlineImage],
  [DocInlineMath.name, InlineMathPreview],
  [LinkMark.name, LinkPreview],
  [DocTable.name, ScrollTable],
])

const activeExtensions = new Set([
  'scriptFonts',
  'undoRedo',
  'nativeTableSupport',
  'listNumbering',
  'formatOffClear',
  'gapCursor',
  'enterReplacesSelection',
  'headingEnterNextStyle',
  'wordSelectAllDelete',
  'caretMarksMemory',
  'tabStops',
  'autoDirection',
  'trailingTableExit',
])

export const flowExtensions = editorExtensions
  .filter((extension) => extension.type !== 'extension' || activeExtensions.has(extension.name))
  .map((extension) => replacements.get(extension.name) ?? extension)
