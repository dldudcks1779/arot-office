import { Editor } from '@tiptap/core'
import { afterEach, expect, it, vi } from 'vitest'
import type { AiNotesAccess } from '../src/renderer/ai/note-ops'
import { executeTool, markDocSeen } from '../src/renderer/ai/tools'
import type { PmNode } from '../src/renderer/editor/convert'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

async function open(content: PmNode[]) {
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

const paragraph = (text: string, attrs?: PmNode['attrs']): PmNode => ({
  type: 'docParagraph',
  attrs,
  content: [{ type: 'text', text }],
})
const noteRef = (id: string, num: number): PmNode => ({
  type: 'docNoteRef',
  attrs: { kind: 'footnote', id, num },
})

it('cleans up only the last references removed in a successful deleteBlocks batch', async () => {
  const first = paragraph('Opening', { commentStarts: ['cross'] })
  first.content!.push(noteRef('1', 1), noteRef('3', 2))
  first.content![0].marks = [{ type: 'comment', attrs: { ids: 'inline' } }]
  const second = paragraph('Closing', { commentEnds: ['cross'] })
  second.content!.push(noteRef('1', 3))
  const third = paragraph('Remain')
  third.content!.push(noteRef('2', 4))
  const editor = await open([first, second, third])
  const dropComment = vi.fn(() => true)
  const notes: AiNotesAccess = {
    list: () => ['1', '2', '3'].map((id) => ({ id, text: `Note ${id}` })),
    add: vi.fn(),
    remove: vi.fn(() => true),
    replace: vi.fn(),
    protectedMarkBlock: (_kind, id) => (id === '3' ? 2 : null),
  }
  const comments = { list: () => [], reply: vi.fn(), resolve: vi.fn(), remove: dropComment }
  const apply = (input: Record<string, unknown>) =>
    executeTool(
      editor,
      { id: 't', name: 'apply_ops', input },
      { bullet: null, ordered: null },
      undefined,
      undefined,
      null,
      comments,
      undefined,
      undefined,
      undefined,
      undefined,
      notes,
    )
  const dropFirst = { op: 'deleteBlocks', target: { blockIndexes: [0] } }
  const dry = await apply({ ops: [dropFirst], dryRun: true })
  expect(dry.isError).toBeFalsy()
  const invalid = await apply({ ops: [dropFirst, { op: 'no_such_op' }] })
  expect(invalid.isError).toBe(true)
  expect(notes.remove).not.toHaveBeenCalled()
  expect(dropComment).not.toHaveBeenCalled()

  const firstDelete = await apply({ ops: [dropFirst] })
  expect(firstDelete.isError, firstDelete.output).toBeFalsy()
  expect(notes.remove).not.toHaveBeenCalled()
  expect(dropComment.mock.calls).toEqual([['inline']])
  expect(editor.state.doc.child(0).lastChild?.attrs.num).toBe(1)

  const lastDelete = await apply({ ops: [dropFirst] })
  expect(lastDelete.isError, lastDelete.output).toBeFalsy()
  expect(notes.remove).toHaveBeenCalledExactlyOnceWith('footnote', '1')
  expect(dropComment.mock.calls).toEqual([['inline'], ['cross']])
  expect(editor.state.doc.child(0).lastChild?.attrs.num).toBe(1)
})
