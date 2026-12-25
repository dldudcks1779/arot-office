import type { EditorView } from '@tiptap/pm/view'
import type { SourceMap } from '../markdown/sourceSplice'

/**
 * Preview-only cursor marker and PDF page lookup for the Markdown print dialog.
 *
 * Chromium's printToPDF emits a PDF named destination for any element targeted
 * by an internal fragment link (`<a href="#id">`), even when that link is
 * `display: none`. Placing the marker only in the preview HTML keeps actual
 * printing completely untouched while letting pdf.js resolve the exact page
 * holding the caret without altering layout or drawing anything extra.
 */

export const PRINT_CURSOR_MARKER_PREFIX = '__genoffice_print_cursor__'

export type PrintCursorTarget =
  | { kind: 'dom-path'; path: number[]; textOffset?: number }
  | { kind: 'source-offset'; offset: number }

export interface PdfDestinationLookup {
  numPages: number
  getDestination(id: string): Promise<unknown[] | null>
  getPageIndex(ref: unknown): Promise<number>
}

const STRIPPED_CHROME_SELECTOR = '.md-codeblock-bar, .md-diagram-error, .ProseMirror-separator'
const CONTAINER_TAGS = new Set([
  'DIV',
  'UL',
  'OL',
  'TABLE',
  'TBODY',
  'THEAD',
  'TFOOT',
  'TR',
  'BLOCKQUOTE',
])
const SAFE_REUSED_ID_RE = /^[A-Za-z_][A-Za-z0-9_:-]*$/

/** Child-index path from `root` to `target`, or null if `target` is not inside `root`. */
export function domPathOf(root: Node, target: Node): number[] | null {
  if (target === root) return null
  const path: number[] = []
  let current: Node | null = target
  while (current && current !== root) {
    const parent: Node | null = current.parentNode
    if (!parent) return null
    const index = Array.prototype.indexOf.call(parent.childNodes, current)
    if (index < 0) return null
    path.push(index)
    current = parent
  }
  if (current !== root) return null
  path.reverse()
  return path
}

/** Resolve a child-index path produced by `domPathOf` inside a cloned tree. */
export function resolveDomPath(root: Node, path: readonly number[]): Node | null {
  let current: Node = root
  for (const index of path) {
    const child = current.childNodes[index]
    if (!child) return null
    current = child
  }
  return current
}

/**
 * If an element sits inside editor-only chrome or a subtree rewritten by
 * `buildPrintHtml` (wiki-link spans, rendered diagram source `<pre>`), climb to
 * the surviving ancestor element so the marker survives cleanup.
 */
function survivingAncestor(root: HTMLElement, el: Element | null): Element | null {
  if (!el || !root.contains(el)) return null
  const wikiLink = el.closest('a.wiki-link')
  if (wikiLink && root.contains(wikiLink)) return wikiLink
  const diagramPre = el.closest('[data-diagram="rendered"] pre')
  if (diagramPre && root.contains(diagramPre)) {
    const block = diagramPre.closest('[data-diagram="rendered"]')
    if (block && root.contains(block)) return block
  }
  const chrome = el.closest(STRIPPED_CHROME_SELECTOR)
  if (chrome && root.contains(chrome)) {
    const parent = chrome.parentElement
    return parent && parent !== root && root.contains(parent) ? parent : null
  }
  return el === root ? null : el
}

/**
 * Capture the ProseMirror caret (or selection start) as a path inside
 * `view.dom`, without mutating the live editor DOM.
 */
export function cursorTargetFromProseMirror(view: EditorView): PrintCursorTarget | null {
  const root = view.dom
  try {
    const { node, offset } = view.domAtPos(view.state.selection.from)
    if (node === root) {
      if (root.childNodes.length === 0) return null
      const clamped = Math.min(Math.max(offset, 0), root.childNodes.length - 1)
      const child = root.childNodes[clamped]
      if (!child) return null
      const resolved =
        child.nodeType === Node.ELEMENT_NODE
          ? (survivingAncestor(root, child as Element) ?? child)
          : child
      const path = domPathOf(root, resolved)
      return path ? { kind: 'dom-path', path } : null
    }

    if (!root.contains(node)) return null

    if (node.nodeType === Node.TEXT_NODE) {
      const parent = node.parentElement
      const rewritten =
        parent?.closest('a.wiki-link') ??
        parent?.closest('[data-diagram="rendered"] pre') ??
        parent?.closest(STRIPPED_CHROME_SELECTOR)
      if (rewritten && root.contains(rewritten)) {
        const targetEl = survivingAncestor(root, parent)
        if (!targetEl) return null
        const path = domPathOf(root, targetEl)
        return path ? { kind: 'dom-path', path } : null
      }
      const path = domPathOf(root, node)
      return path ? { kind: 'dom-path', path, textOffset: offset } : null
    }

    if (node.nodeType === Node.ELEMENT_NODE) {
      let targetEl = survivingAncestor(root, node as Element)
      if (!targetEl) return null
      if (CONTAINER_TAGS.has(targetEl.tagName) && targetEl.childNodes.length > 0) {
        const clamped = Math.min(Math.max(offset, 0), targetEl.childNodes.length - 1)
        const child = targetEl.childNodes[clamped]
        if (child && child.nodeType === Node.ELEMENT_NODE) {
          const childEl = child as Element
          if (!childEl.matches(STRIPPED_CHROME_SELECTOR)) {
            targetEl = survivingAncestor(root, childEl) ?? targetEl
          }
        }
      }
      const path = domPathOf(root, targetEl)
      return path ? { kind: 'dom-path', path } : null
    }
  } catch {
    // A boundary selection can have no DOM position yet; fall back to page 1.
    return null
  }
  return null
}

/**
 * Map a character offset in the Markdown source pane (frontmatter + body) to
 * the 0-based index of the top-level editor block it falls inside.
 */
export function topLevelBlockIndexFromSource(
  sourceText: string,
  cursorOffset: number,
  frontmatterLength: number,
  sourceMap: SourceMap | null,
): number | null {
  const bomLength = sourceText.startsWith('\uFEFF') ? 1 : 0
  const bodyOffset = cursorOffset - bomLength - frontmatterLength
  if (bodyOffset <= 0) return 0
  if (!sourceMap) return null

  let pos = 0
  let lastBlock: number | null = null
  for (const unit of sourceMap.units) {
    const len = unit.core.length + unit.glue.length
    const end = pos + len
    if (unit.count > 0) {
      lastBlock = unit.first + unit.count - 1
      if (bodyOffset < end) {
        if (unit.count === 1 || len <= 0) return unit.first
        const ratio = Math.min(Math.max((bodyOffset - pos) / len, 0), 1)
        return unit.first + Math.min(unit.count - 1, Math.floor(ratio * unit.count))
      }
    }
    pos = end
  }
  return lastBlock
}

/** Build a DOM-path cursor target pointing to a top-level block element. */
export function cursorTargetFromBlockIndex(
  editorRoot: HTMLElement,
  blockIndex: number | null,
): PrintCursorTarget | null {
  if (blockIndex === null || editorRoot.children.length === 0) return null
  const clamped = Math.min(Math.max(blockIndex, 0), editorRoot.children.length - 1)
  const block = editorRoot.children[clamped]
  if (!block) return null
  const path = domPathOf(editorRoot, block)
  return path ? { kind: 'dom-path', path } : null
}

/** Pick an `id` value that does not collide with any existing element id under `root`. */
export function pickUniqueMarkerId(root: ParentNode): string {
  const used = new Set<string>()
  for (const el of root.querySelectorAll('[id]')) {
    if (el.id) used.add(el.id)
  }
  if (!used.has(PRINT_CURSOR_MARKER_PREFIX)) return PRINT_CURSOR_MARKER_PREFIX
  let n = 1
  while (used.has(`${PRINT_CURSOR_MARKER_PREFIX}_${n}`)) n++
  return `${PRINT_CURSOR_MARKER_PREFIX}_${n}`
}

/** Locate an element with exact `id` inside a detached DOM subtree. */
export function findElementById(root: ParentNode, id: string): Element | null {
  for (const el of root.querySelectorAll('[id]')) {
    if (el.id === id) return el
  }
  return null
}

/**
 * Mark `target` inside a cloned print root before cleanup runs.
 * Returns the `id` placed (or reused) on the target, or null if unreachable.
 */
export function applyCursorMarker(clone: HTMLElement, target: PrintCursorTarget): string | null {
  const doc = clone.ownerDocument
  const freshId = pickUniqueMarkerId(clone)

  if (target.kind === 'source-offset') {
    const pre = clone.querySelector('pre')
    if (!pre) return null
    const text = pre.textContent ?? ''
    const clamped = Math.min(Math.max(target.offset, 0), text.length)
    const span = doc.createElement('span')
    span.id = freshId
    pre.replaceChildren(
      doc.createTextNode(text.slice(0, clamped)),
      span,
      doc.createTextNode(text.slice(clamped)),
    )
    return freshId
  }

  const node = resolveDomPath(clone, target.path)
  if (!node) return null

  if (node.nodeType === Node.TEXT_NODE && target.textOffset !== undefined) {
    const textNode = node as Text
    const parent = textNode.parentNode
    if (!parent) return null
    const clamped = Math.min(Math.max(target.textOffset, 0), textNode.data.length)
    const after = textNode.splitText(clamped)
    const span = doc.createElement('span')
    span.id = freshId
    parent.insertBefore(span, after)
    return freshId
  }

  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as Element
    if (el.id && SAFE_REUSED_ID_RE.test(el.id)) return el.id
    el.id = freshId
    return freshId
  }

  return null
}

/** Resolve a PDF named destination to its 1-based page number, or null when absent. */
export async function findPdfDestinationPage(
  pdf: PdfDestinationLookup,
  markerId: string | null | undefined,
): Promise<number | null> {
  if (!markerId || pdf.numPages < 1) return null
  try {
    const dest = await pdf.getDestination(markerId)
    if (!Array.isArray(dest) || !dest[0]) return null
    const pageIndex = await pdf.getPageIndex(dest[0])
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pdf.numPages) return null
    return pageIndex + 1
  } catch {
    return null
  }
}

/**
 * Compute the 1-based preview page after a PDF finishes rendering.
 * Once the reader has navigated pages (or moved off page 1), their page wins.
 */
export function resolvePreviewPage(
  currentPage: number,
  pageCount: number,
  initialCursorPage: number | null,
  userNavigated: boolean,
): number {
  const maxPage = Math.max(pageCount, 1)
  const target =
    !userNavigated && initialCursorPage !== null && currentPage === 1
      ? initialCursorPage
      : currentPage
  return Math.min(Math.max(target, 1), maxPage)
}
