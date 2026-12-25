/** @vitest-environment jsdom */
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildExtensions } from '../src/renderer/editor/extensions'
import { buildPrintHtml, buildPrintHtmlWithCursor } from '../src/renderer/export/printHtml'
import { parseDocText } from '../src/renderer/markdown/docText'
import { buildSourceMap } from '../src/renderer/markdown/sourceSplice'
import { sourcePrintRoot } from '../src/renderer/print/print-content'
import {
  PRINT_CURSOR_MARKER_PREFIX,
  cursorTargetFromBlockIndex,
  cursorTargetFromProseMirror,
  findPdfDestinationPage,
  resolvePreviewPage,
  topLevelBlockIndexFromSource,
  type PdfDestinationLookup,
} from '../src/renderer/print/print-cursor-page'

vi.mock('katex/dist/katex.min.css?inline', () => ({ default: '' }))

const editors: Editor[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

function editorWith(content: string): Editor {
  const editor = new Editor({
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
    }),
    content,
  })
  editors.push(editor)
  return editor
}

function selectText(editor: Editor, fromText: string, toText = fromText): void {
  let start = -1
  let end = -1
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText) return
    const text = node.text ?? ''
    if (start < 0 && text.includes(fromText)) start = pos + text.indexOf(fromText)
    if (text.includes(toText)) end = pos + text.indexOf(toText) + toText.length
  })
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.create(editor.state.doc, start, end)),
  )
}

function setCaret(editor: Editor, targetText: string, offsetInText = 0): void {
  let posFound = -1
  editor.state.doc.descendants((node, pos) => {
    if (posFound >= 0 || !node.isText) return
    const text = node.text ?? ''
    const idx = text.indexOf(targetText)
    if (idx >= 0) posFound = pos + idx + offsetInText
  })
  editor.view.dispatch(
    editor.state.tr.setSelection(TextSelection.create(editor.state.doc, posFound)),
  )
}

describe('cursor target capture and preview HTML marking', () => {
  it('marks the exact caret offset in preview HTML without mutating the editor or clean print HTML', () => {
    const editor = editorWith('<p>First paragraph</p><p>Second target paragraph</p>')
    setCaret(editor, 'target', 3)
    const beforeLiveHtml = editor.view.dom.innerHTML

    const target = cursorTargetFromProseMirror(editor.view)
    expect(target).not.toBeNull()
    const marked = buildPrintHtmlWithCursor(editor.view.dom, 'Notes', target!)
    const clean = buildPrintHtml(editor.view.dom, 'Notes')

    // Live editor DOM must remain untouched.
    expect(editor.view.dom.innerHTML).toBe(beforeLiveHtml)
    // Clean print HTML never carries any cursor marker or hidden anchor.
    expect(clean).not.toContain(PRINT_CURSOR_MARKER_PREFIX)
    expect(clean).not.toContain('display:none')
    // Preview HTML carries the marker at the caret and a display:none fragment anchor.
    expect(marked).not.toBeNull()
    expect(marked!.html).toContain(`tar<span id="${marked!.markerId}"></span>get`)
    expect(marked!.html).toContain(
      `<a href="#${marked!.markerId}" style="display:none" aria-hidden="true"></a>`,
    )
  })

  it('uses the selection start when a multi-block range is selected', () => {
    const editor = editorWith('<p>Alpha one</p><p>Beta two</p><p>Gamma three</p>')
    selectText(editor, 'Beta', 'Gamma')
    const target = cursorTargetFromProseMirror(editor.view)
    const marked = buildPrintHtmlWithCursor(editor.view.dom, 'Notes', target!)
    expect(marked).not.toBeNull()
    expect(marked!.html).toContain(`<p id="${marked!.markerId}">Beta two</p>`)
  })

  it('survives wiki-link alias rewriting and rendered diagram source stripping', () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<p><a class="wiki-link"><span class="wiki-alias-hidden">[[Note|</span>' +
      '<span class="wiki-link-resolved">Alias</span><span class="wiki-alias-hidden">]]</span></a></p>' +
      '<div data-diagram="rendered"><pre>graph TD; A-->B;</pre><div class="md-diagram-preview"><svg></svg></div></div>'

    // Simulate ProseMirror domAtPos inside the rewritten wiki link text node.
    const aliasText = root.querySelector('.wiki-link-resolved')!.firstChild!
    const fakeWikiView = {
      dom: root,
      state: { selection: { from: 1 } },
      domAtPos: () => ({ node: aliasText, offset: 2 }),
    } as unknown as Editor['view']
    const wikiTarget = cursorTargetFromProseMirror(fakeWikiView)
    const wikiMarked = buildPrintHtmlWithCursor(root, 'Notes', wikiTarget!)
    expect(wikiMarked).not.toBeNull()
    expect(wikiMarked!.html).toContain(
      `<a class="wiki-link" id="${wikiMarked!.markerId}">Alias</a>`,
    )

    // Simulate domAtPos inside a rendered diagram's hidden <pre>.
    const diagramText = root.querySelector('[data-diagram="rendered"] pre')!.firstChild!
    const fakeDiagramView = {
      dom: root,
      state: { selection: { from: 1 } },
      domAtPos: () => ({ node: diagramText, offset: 4 }),
    } as unknown as Editor['view']
    const diagramTarget = cursorTargetFromProseMirror(fakeDiagramView)
    const diagramMarked = buildPrintHtmlWithCursor(root, 'Notes', diagramTarget!)
    expect(diagramMarked).not.toBeNull()
    expect(diagramMarked!.html).toContain(
      `<div data-diagram="rendered" id="${diagramMarked!.markerId}">`,
    )
    expect(diagramMarked!.html).not.toContain('graph TD')
  })

  it('marks plain-text/JSON source mode at the exact character offset while keeping clean print HTML unmarked', () => {
    const text = 'line 1\nline 2\nline 3'
    const root = sourcePrintRoot(text)
    const clean = buildPrintHtml(root, 'data')
    const marked = buildPrintHtmlWithCursor(root, 'data', { kind: 'source-offset', offset: 9 })

    expect(clean).not.toContain(PRINT_CURSOR_MARKER_PREFIX)
    expect(marked).not.toBeNull()
    expect(marked!.html).toContain(
      `<pre>line 1\nli<span id="${marked!.markerId}"></span>ne 2\nline 3</pre>`,
    )
  })

  it('reuses a safe existing element id and avoids colliding with an existing marker id', () => {
    const root = document.createElement('div')
    root.innerHTML = `<p id="${PRINT_CURSOR_MARKER_PREFIX}">Taken</p><h2 id="sec-2">Heading</h2><p>Plain</p>`

    const headingTarget = cursorTargetFromBlockIndex(root, 1)!
    const headingMarked = buildPrintHtmlWithCursor(root, 'Notes', headingTarget)
    expect(headingMarked?.markerId).toBe('sec-2')
    expect(headingMarked?.html).toContain('<h2 id="sec-2">Heading</h2>')
    expect(headingMarked?.html).toContain('href="#sec-2"')

    const plainTarget = cursorTargetFromBlockIndex(root, 2)!
    const plainMarked = buildPrintHtmlWithCursor(root, 'Notes', plainTarget)
    expect(plainMarked?.markerId).toBe(`${PRINT_CURSOR_MARKER_PREFIX}_1`)
  })
})

describe('topLevelBlockIndexFromSource', () => {
  it('maps Markdown source pane offsets (with frontmatter and BOM) to the matching top-level block', () => {
    const raw = '\uFEFF---\ntitle: Demo\n---\n\n# First\n\nSecond paragraph\n\nThird paragraph\n'
    const parsed = parseDocText(raw)
    const editor = editorWith('')
    editor.commands.setContent(parsed.body, { contentType: 'markdown' })
    const map = buildSourceMap(editor, editor.state.doc, parsed.body)
    expect(map).not.toBeNull()

    // Inside frontmatter -> first block
    expect(topLevelBlockIndexFromSource(raw, 5, parsed.frontmatter.length, map)).toBe(0)
    // Inside "# First" -> block 0
    expect(
      topLevelBlockIndexFromSource(raw, raw.indexOf('First'), parsed.frontmatter.length, map),
    ).toBe(0)
    // Inside "Second paragraph" -> block 1
    expect(
      topLevelBlockIndexFromSource(raw, raw.indexOf('Second'), parsed.frontmatter.length, map),
    ).toBe(1)
    // Inside "Third paragraph" -> block 2
    expect(
      topLevelBlockIndexFromSource(raw, raw.indexOf('Third'), parsed.frontmatter.length, map),
    ).toBe(2)
    // Without a source map past frontmatter -> null (caller falls back)
    expect(
      topLevelBlockIndexFromSource(raw, raw.indexOf('Third'), parsed.frontmatter.length, null),
    ).toBeNull()
  })
})

describe('findPdfDestinationPage', () => {
  it('resolves a named destination ref to a 1-based page number', async () => {
    const pdf: PdfDestinationLookup = {
      numPages: 5,
      getDestination: async (id) => (id === 'mark' ? [{ num: 12, gen: 0 }, { name: 'XYZ' }] : null),
      getPageIndex: async () => 3,
    }
    expect(await findPdfDestinationPage(pdf, 'mark')).toBe(4)
    expect(await findPdfDestinationPage(pdf, 'missing')).toBeNull()
    expect(await findPdfDestinationPage(pdf, null)).toBeNull()
  })

  it('returns null on out-of-range page index or pdf.js errors', async () => {
    const outOfRange: PdfDestinationLookup = {
      numPages: 2,
      getDestination: async () => [{ num: 1 }],
      getPageIndex: async () => 5,
    }
    expect(await findPdfDestinationPage(outOfRange, 'mark')).toBeNull()

    const failing: PdfDestinationLookup = {
      numPages: 3,
      getDestination: async () => {
        throw new Error('corrupt')
      },
      getPageIndex: async () => 0,
    }
    expect(await findPdfDestinationPage(failing, 'mark')).toBeNull()
  })
})

describe('resolvePreviewPage', () => {
  it('opens on the cursor page initially, lets reader navigation win, and falls back to page 1', () => {
    expect(resolvePreviewPage(1, 5, 4, false)).toBe(4)
    expect(resolvePreviewPage(1, 3, 9, false)).toBe(3)
    expect(resolvePreviewPage(1, 5, null, false)).toBe(1)
    // Reader navigated back to page 1 or to another page: reader wins.
    expect(resolvePreviewPage(1, 5, 4, true)).toBe(1)
    expect(resolvePreviewPage(2, 5, 4, true)).toBe(2)
    expect(resolvePreviewPage(5, 3, 4, true)).toBe(3)
  })
})
