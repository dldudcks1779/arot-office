/** A connection that takes no one-off text request hides write_document (decision 0192). */
import { describe, expect, it } from 'vitest'
import type { Editor } from '@tiptap/core'
import { createDocsSkill } from '../src/renderer/ai/docs-skill'
import type { AiDocWriter } from '../src/renderer/ai/doc-writer'

const writer: AiDocWriter = { write: async () => ({ ok: false }) }

function skillWith(getWriter: () => AiDocWriter | undefined) {
  return createDocsSkill(
    () => null as unknown as Editor,
    () => ({ bullet: null, ordered: null }),
    undefined,
    undefined,
    undefined,
    undefined,
    getWriter,
  )
}

describe('write_document', () => {
  it('follows the connection: offered with a writer, hidden and explained without one', () => {
    let current: AiDocWriter | undefined = writer
    const skill = skillWith(() => current)
    const names = () => skill.tools.map((tool) => tool.name)
    expect(names()).toContain('write_document')
    expect(skill.systemPrompt).not.toContain('write_document is unavailable')

    current = undefined
    expect(names()).not.toContain('write_document')
    expect(names()).toContain('insert_content')
    expect(skill.systemPrompt).toContain('write_document is unavailable on this connection')
  })
})
