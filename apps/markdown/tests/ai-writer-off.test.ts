/** A connection that takes no one-off text request hides write_document (decision 0192). */
import { describe, expect, it } from 'vitest'
import { createMarkdownSkill } from '../src/renderer/ai/markdown-skill'
import type { AiDocWriter } from '../src/renderer/ai/doc-writer'

describe('write_document', () => {
  it('follows the connection: offered with a writer, hidden and explained without one', () => {
    let current: AiDocWriter | undefined = { write: async () => ({ ok: false }) }
    const skill = createMarkdownSkill(
      () => null,
      undefined,
      () => true,
      () => current,
    )
    const names = () => skill.tools.map((tool) => tool.name)
    expect(names()).toContain('write_document')
    expect(skill.systemPrompt).not.toContain('write_document is unavailable')

    current = undefined
    expect(names()).not.toContain('write_document')
    expect(names()).toContain('apply_ops')
    expect(skill.systemPrompt).toContain('write_document is unavailable on this connection')
  })
})
