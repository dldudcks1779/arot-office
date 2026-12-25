// The built-in `html-document` skill (apps/shell/resources/builtin-skills)
// names tools of this editor. This test keeps its words true to the editor.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ASK_QUESTIONS_TOOL } from '@genoffice/agent-core'
import { AGENT_TOOLS } from '../src/renderer/ai/tools'

const SKILL = readFileSync(
  join(__dirname, '../../shell/resources/builtin-skills/html-document/SKILL.md'),
  'utf8',
)

/** `words_like_this` in backticks: the way the skill writes a tool */
const named = (text: string) => [...text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((m) => m[1])

describe('the built-in html-document skill', () => {
  it('is for the HTML editor', () => {
    expect(SKILL).toMatch(/^---\nname: html-document\n/)
    expect(SKILL).toMatch(/\nmetadata:\n {2}ieum-editors: html\n---\n/)
  })

  it('names only tools this editor has', () => {
    // the question card tool is the shared one every panel adds next to its own
    const known = new Set([...AGENT_TOOLS.map((tool) => tool.name), ASK_QUESTIONS_TOOL])
    const words = named(SKILL)
    expect(words).toEqual(
      expect.arrayContaining([
        'plan_page',
        'write_document',
        'apply_ops',
        'check_pages',
        'get_outline',
      ]),
    )
    for (const word of words) expect(known.has(word), word).toBe(true)
  })

  it('names the two things write_document passes to the page writer', () => {
    const tool = AGENT_TOOLS.find((t) => t.name === 'write_document')!
    const args = Object.keys((tool.inputSchema as { properties: object }).properties)
    expect(args).toEqual(expect.arrayContaining(['plan', 'context']))
    expect(SKILL).toContain('`plan` holds')
    expect(SKILL).toContain('`context` holds')
  })

  it('hands diagrams over the way the page writer and the checks take them', () => {
    // a write_document page must hold every diagram its plan names (tools.ts landPage)
    expect(SKILL).toContain('"Infographic: <kind> — what it shows"')
    // diagram values are compared with the original material word for word
    expect(SKILL).toMatch(/app refuses a diagram whose values are reworded/)
    // bar and line charts take two values (INFOGRAPHIC_CATALOG minRows)
    expect(SKILL).toContain('A chart only for two or more comparable values')
    expect(SKILL).not.toMatch(/three or more comparable values/)
  })

  it('stays short: a skill sent as a chip rides in the same turn as the request', () => {
    expect(SKILL.length).toBeLessThan(6000)
  })
})
