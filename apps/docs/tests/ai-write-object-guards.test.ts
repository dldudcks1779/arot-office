import { Editor } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import type { AiDocWriter } from '../src/renderer/ai/doc-writer'
import { executeTool, markDocSeen } from '../src/renderer/ai/tools'
import type { PmNode } from '../src/renderer/editor/convert'

const NUM_IDS = { bullet: null, ordered: null }
const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

const TEXT: PmNode = { type: 'text', text: 'Original' }
const NOTE: PmNode = { type: 'docNoteRef', attrs: { kind: 'footnote', id: '1', num: 1 } }

async function open(block: PmNode) {
  const { editorExtensions } = await import('../src/renderer/editor/extensions')
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editors.push(editor)
  editor.commands.setContent({ type: 'doc', content: [block] })
  markDocSeen(editor)
  return editor
}

function write(editor: Editor, writer: AiDocWriter, input = { replaceDocument: true }) {
  return executeTool(
    editor,
    { id: 't', name: 'write_document', input: { plan: 'Rewrite', ...input } },
    NUM_IDS,
    undefined,
    undefined,
    null,
    undefined,
    undefined,
    writer,
  )
}

it.each([
  { type: 'docProtected', attrs: { blockType: 'image' } },
  { type: 'docParagraph', content: [TEXT, NOTE] },
  { type: 'docParagraph', attrs: { hiddenBookmarks: ['_Ref7'] } },
  {
    type: 'docParagraph',
    content: [{ ...TEXT, marks: [{ type: 'comment', attrs: { ids: '0' } }] }],
  },
] satisfies PmNode[])(
  'refuses full writing over a protected $type before starting the writer',
  async (block) => {
    const editor = await open(block)
    const before = editor.state.doc
    const writer = {
      write: vi.fn<AiDocWriter['write']>().mockResolvedValue({ ok: true, html: '<p>New</p>' }),
    }
    const out = await write(editor, writer)
    expect(out.isError).toBe(true)
    expect(out.output).toContain('replace_blocks')
    expect(writer.write).not.toHaveBeenCalled()
    expect(editor.state.doc).toBe(before)
  },
)

it('checks the live document after the draft finishes', async () => {
  const editor = await open({ type: 'docParagraph', content: [TEXT] })
  const writer: AiDocWriter = {
    async write(_spec, progress) {
      progress('<p>Draft</p>')
      editor.view.dispatch(editor.state.tr.insert(1, editor.schema.nodeFromJSON(NOTE)))
      return { ok: true, html: '<p>New</p>' }
    },
  }
  const out = await write(editor, writer)
  expect(out.isError).toBe(true)
  expect(out.output).toContain('replace_blocks')
  expect(editor.state.doc.textContent).toBe('Original')
  expect(editor.state.doc.child(0).firstChild?.type.name).toBe('docNoteRef')
})

it.each([
  '<p><keep id="k1"/>text</p>',
  "<table><tr><td><SPAN ID='k1'>text</SPAN></td></tr></table>",
  '<p><a href="https://example.com" id=k1234567>old link</a></p>',
])('rejects an insertion containing an existing-object token', async (html) => {
  const editor = await open({ type: 'docParagraph', content: [TEXT] })
  const before = editor.state.doc
  const out = await executeTool(
    editor,
    { id: 't', name: 'insert_content', input: { html } },
    NUM_IDS,
  )
  expect(out.isError).toBe(true)
  expect(out.output).toContain('replace_blocks')
  expect(editor.state.doc).toBe(before)
})

it('allows ordinary links and escaped examples of keep syntax', async () => {
  const editor = await open({ type: 'docParagraph', content: [TEXT, NOTE] })
  const out = await executeTool(
    editor,
    {
      id: 't',
      name: 'insert_content',
      input: {
        html: '<p><a href="https://example.com">New link</a> &lt;keep id="example"/&gt;</p>',
      },
    },
    NUM_IDS,
  )
  expect(out.isError, out.output).toBeFalsy()
  expect(editor.state.doc.textContent).toContain('<keep id="example"/>')
})
