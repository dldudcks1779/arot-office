import { describe, expect, it } from 'vitest'
import { EDITOR_KINDS } from '../src/renderer/editors/registry'
import { hwpEditorKind } from '../src/renderer/editors/hwpKind'
import { markdownEditorKind } from '../src/renderer/editors/markdownKind'

describe('EditorKind.aiEditing', () => {
  it('marks HWP, Markdown and HTML as kinds whose text the AI can rewrite', () => {
    expect(hwpEditorKind.aiEditing).toBe('text')
    expect(markdownEditorKind.aiEditing).toBe('text')
    const html = EDITOR_KINDS.find((kind) => kind.id === 'html')
    expect(html?.aiEditing).toBe('text')
  })

  it('leaves sheets and PDF at the default (no value)', () => {
    const others = EDITOR_KINDS.filter((kind) => kind.id === 'sheets' || kind.id === 'pdf')
    expect(others.length).toBeGreaterThanOrEqual(2)
    for (const kind of others) expect(kind.aiEditing).toBeUndefined()
  })
})
