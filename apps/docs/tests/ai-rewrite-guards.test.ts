import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it } from 'vitest'
import { CODE_BLOCK_PRESET } from '../src/renderer/ai/protocol'
import { executeTool, markDocSeen } from '../src/renderer/ai/tools'
import type { PmNode } from '../src/renderer/editor/convert'

const NUM_IDS = { bullet: null, ordered: null }
const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

function para(text: string): PmNode {
  return { type: 'docParagraph', content: [{ type: 'text', text }] }
}

async function open(...content: PmNode[]) {
  const { editorExtensions } = await import('../src/renderer/editor/extensions')
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editors.push(editor)
  editor.commands.setContent({ type: 'doc', content })
  markDocSeen(editor)
  return editor
}

const tool = (editor: Editor, name: string, input: Record<string, unknown>) =>
  executeTool(editor, { id: 't', name, input }, NUM_IDS)

const blockInput = (startBlockIndex: number, endBlockIndex: number, html: string) => ({
  startBlockIndex,
  endBlockIndex,
  html,
})

describe('protected blocks', () => {
  it.each(['image', 'toc', 'field', 'sdt'])(
    'refuses a rewrite crossing a protected %s block',
    async (blockType) => {
      const editor = await open(
        para('Before'),
        { type: 'docProtected', attrs: { blockType } },
        para('After'),
      )
      const before = editor.state.doc
      const read = await tool(editor, 'read_blocks', { startBlockIndex: 0, endBlockIndex: 2 })
      expect(read.output).toContain('[Protected content:')
      const result = await tool(
        editor,
        'replace_blocks',
        blockInput(0, 2, read.output.replace('Before', 'Edited')),
      )
      expect(result.isError).toBe(true)
      expect(result.output).toMatch(/protected block.*1.*split/i)
      expect(editor.state.doc).toBe(before)

      const adjacent = await tool(editor, 'replace_blocks', blockInput(0, 0, '<p>Edited</p>'))
      expect(adjacent.isError).toBeFalsy()
      expect(editor.state.doc.child(1).eq(before.child(1))).toBe(true)
    },
  )

  it('refuses a protected-content notice copied into a different range', async () => {
    const editor = await open(para('Before'))
    const before = editor.state.doc
    const result = await tool(
      editor,
      'replace_blocks',
      blockInput(0, 0, '<p>[Protected content: picture, kept as is]</p>'),
    )
    expect(result.isError).toBe(true)
    expect(editor.state.doc).toBe(before)
  })
})

const NOTE: PmNode = { type: 'docNoteRef', attrs: { kind: 'footnote', id: '1', num: 1 } }

function table(...paragraphs: PmNode[]): PmNode {
  return {
    type: 'docTable',
    content: [
      {
        type: 'docTableRow',
        content: paragraphs.map((p) => ({ type: 'docTableCell', content: [p] })),
      },
    ],
  }
}

describe('objects inside model views that only show plain text', () => {
  it.each([
    NOTE,
    { type: 'docInlineImage', attrs: { dataUrl: 'data:image/png;base64,iVBORw0KGgo=' } },
    {
      type: 'text',
      text: 'Linked',
      marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
    },
    { type: 'text', text: 'Commented', marks: [{ type: 'comment', attrs: { ids: '0' } }] },
  ] satisfies PmNode[])('identifies a changed table cell with $type', async (object) => {
    const rich = para('Protected ')
    rich.content!.push(object)
    const editor = await open(table(para('Plain'), rich))
    const before = editor.state.doc
    const out = await tool(
      editor,
      'replace_blocks',
      blockInput(0, 0, '<table><tr><td>Plain</td><td>Updated</td></tr></table>'),
    )
    expect(out.isError).toBe(true)
    expect(out.output).toMatch(/table block 0, row 1, cell 2/i)
    expect(editor.state.doc).toBe(before)
  })

  it('keeps the original protected cell while updating a plain cell in the same table', async () => {
    const rich = para('Protected')
    rich.content!.push(NOTE)
    const editor = await open(table(para('Plain'), rich))
    const before = editor.state.doc.child(0).child(0).child(1)
    const read = await tool(editor, 'read_blocks', { startBlockIndex: 0, endBlockIndex: 0 })
    const out = await tool(
      editor,
      'replace_blocks',
      blockInput(0, 0, read.output.replace('Plain', 'Updated')),
    )
    expect(out.isError, out.output).toBeFalsy()
    expect(editor.state.doc.child(0).child(0).child(0).textContent).toBe('Updated')
    expect(editor.state.doc.child(0).child(0).child(1).eq(before)).toBe(true)
  })

  it('refuses to omit a table that contains a protected cell', async () => {
    const rich = para('Protected')
    rich.content!.push(NOTE)
    const editor = await open(table(rich))
    const before = editor.state.doc
    const out = await tool(editor, 'replace_blocks', blockInput(0, 0, '<p>Updated</p>'))
    expect(out.isError).toBe(true)
    expect(editor.state.doc).toBe(before)
  })

  it('rejects changes to a code paragraph with a note and retains it during an adjacent edit', async () => {
    const code = { ...para('const value = 1'), attrs: { ...CODE_BLOCK_PRESET, docxIndex: 1 } }
    code.content!.push(NOTE)
    const editor = await open(para('Before'), code)
    const before = editor.state.doc
    const rejected = await tool(
      editor,
      'replace_blocks',
      blockInput(0, 1, '<p>After</p><pre>const value = 2</pre>'),
    )
    expect(rejected.isError).toBe(true)
    expect(rejected.output).toMatch(/code block 1/i)
    expect(editor.state.doc).toBe(before)
    const allowed = await tool(
      editor,
      'replace_blocks',
      blockInput(0, 1, '<p>After</p><pre>const value = 1</pre>'),
    )
    expect(allowed.isError, allowed.output).toBeFalsy()
    expect(editor.state.doc.child(0).textContent).toBe('After')
    expect(editor.state.doc.child(1).eq(before.child(1))).toBe(true)
  })
})
