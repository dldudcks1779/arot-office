import { describe, expect, it } from 'vitest'
import type { JSONContent } from '@tiptap/core'
import { useRoundTripEditor } from './helpers/roundtrip-editor'

const open = useRoundTripEditor()

const textOf = (node: JSONContent): string =>
  node.text ?? (node.content ?? []).map((child) => textOf(child)).join('')
const blocks = (doc: JSONContent) => (doc.content ?? []).map((n) => [n.type, textOf(n)])
const marks = (node: JSONContent): string[] => [
  ...(node.marks ?? []).map((m) => m.type),
  ...(node.content ?? []).flatMap((child) => marks(child)),
]

describe('Korean dates and ranges in a Markdown file', () => {
  it('opens a line that starts with a date as a paragraph', () => {
    const source = '## 일정\n\n2026. 3. 2.(월) 개학식\n\n3. 2.~3. 6. 적응 주간\n'
    const { editor, save } = open(source)
    expect(blocks(editor.getJSON())).toEqual([
      ['heading', '일정'],
      ['paragraph', '2026. 3. 2.(월) 개학식'],
      ['paragraph', '3. 2.~3. 6. 적응 주간'],
    ])
    expect(save()).toBe(source)
  })

  it('keeps dates in list items, and ends an ordered list before a year', () => {
    const { editor } = open('- 2026. 3. 2. 시작\n- 끝\n\n1. 입학식\n2026. 3. 2. 강당\n')
    expect(blocks(editor.getJSON())).toEqual([
      ['bulletList', '2026. 3. 2. 시작끝'],
      ['orderedList', '입학식'],
      ['paragraph', '2026. 3. 2. 강당'],
    ])
  })

  it('does not strike out the words between two ranges', () => {
    const source = '14:00~16:00, 3~4명이 참여\n'
    const { editor, save } = open(source)
    expect(editor.getText()).toBe('14:00~16:00, 3~4명이 참여')
    expect(marks(editor.getJSON())).toEqual([])
    expect(save()).toBe(source)
  })

  it('still reads ordinary ordered lists and strikethrough', () => {
    const { editor } = open('3. 셋째\n4. 넷째\n\n값 ~~100원~~\n')
    const doc = editor.getJSON()
    expect(doc.content?.[0]).toMatchObject({ type: 'orderedList', attrs: { start: 3 } })
    expect(marks(doc)).toEqual(['strike'])
  })

  it('reads an edited date back as the same text', () => {
    const { editor, save } = open('2026. 3. 2. 개학\n')
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, '식')
    const saved = save()
    expect(blocks(open(saved).editor.getJSON())).toEqual([['paragraph', '2026. 3. 2. 개학식']])
  })
})
