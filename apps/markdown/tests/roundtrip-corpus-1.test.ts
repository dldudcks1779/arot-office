import { expect, it } from 'vitest'
import { describeCorpusShard } from './helpers/roundtrip-corpus'
import { useRoundTripEditor } from './helpers/roundtrip-editor'

describeCorpusShard(1, 4)

const open = useRoundTripEditor()

function fencedListItem(marker: string): string {
  const indent = ' '.repeat(marker.length + 1)
  return [
    `${marker} **전**:`,
    indent + '```xml',
    indent + '<a:p><a:r><a:t>Line 2 edited</a:t></a:r></a:p>',
    indent + '```',
    indent + '→ 원래 `lang="en-US"`와 `<a:endParaRPr>`가 사라짐.',
    '',
  ].join('\n')
}

it.each(['-', '1.'])('preserves a paragraph after a fenced block in a %s list item', (marker) => {
  const source = fencedListItem(marker)
  const { editor, save } = open(source)
  editor.state.doc.check()
  const item = editor.state.doc.firstChild!.firstChild!
  expect(item.content.content.map((node) => node.type.name)).toEqual([
    'paragraph',
    'codeBlock',
    'paragraph',
  ])
  expect(item.lastChild!.textContent.trimStart()).toBe(
    '→ 원래 lang="en-US"와 <a:endParaRPr>가 사라짐.',
  )
  expect(save()).toBe(source)
})

it('keeps the fenced block and following paragraph together when regenerating a bullet list', () => {
  const { editor } = open(fencedListItem('-'))
  const item = editor.state.doc.firstChild!.firstChild!
  const reopened = open(editor.getMarkdown()).editor.state.doc
  reopened.check()
  const blocks = reopened.content.content.filter(
    (node) => node.type.name !== 'paragraph' || node.content.size > 0,
  )
  expect(blocks.map((node) => node.type.name)).toEqual(['bulletList'])
  expect(blocks[0]!.childCount).toBe(1)
  expect(blocks[0]!.firstChild!.toJSON()).toEqual(item.toJSON())
})
