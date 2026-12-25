import { describe, expect, it } from 'vitest'
import type { AgentToolDef } from '@genoffice/agent-core'
import {
  PANEL_TOOL_BUDGET_BYTES,
  PANEL_TOOL_CALL,
  PANEL_TOOL_DEFINITION,
  offerPanelTools,
  panelToolBytes,
  panelToolCallOf,
  panelToolDefinitions,
} from '../src/antigravity-tool-budget'

function tool(
  name: string,
  bytes: number,
  description = `Does ${name}. More words.`,
): AgentToolDef {
  return {
    name,
    description,
    inputSchema: {
      type: 'object',
      properties: { a: { type: 'string', description: 'x'.repeat(bytes) } },
    },
  }
}

const total = (tools: readonly AgentToolDef[]): number =>
  tools.reduce((sum, t) => sum + panelToolBytes(t), 0)

describe('offerPanelTools', () => {
  it('offers the tools untouched while they fit', () => {
    const tools = [tool('read_doc', 1_000), tool('format', 3_000)]
    const offer = offerPanelTools(tools)
    expect(offer.offered).toBe(tools)
    expect(offer.byName.size).toBe(0)
  })

  it('takes the largest out first, and no more than it must', () => {
    const small = Array.from({ length: 50 }, (_, i) => tool(`small_${i}`, 900))
    const tools = [tool('big_a', 5_000), ...small, tool('big_b', 4_000), tool('mid', 2_000)]
    const offer = offerPanelTools(tools)
    expect([...offer.byName.keys()]).toEqual(['big_a', 'big_b'])
    expect(offer.offered.map((t) => t.name)).toEqual([
      ...small.map((t) => t.name),
      'mid',
      PANEL_TOOL_DEFINITION,
      PANEL_TOOL_CALL,
    ])
    expect(total(offer.offered)).toBeLessThanOrEqual(PANEL_TOOL_BUDGET_BYTES)
    const index = offer.offered.find((t) => t.name === PANEL_TOOL_DEFINITION)!.description
    expect(index).toContain('- big_a: Does big_a.')
    expect(index).not.toContain('More words')
  })

  it('keeps the question card in reach, whatever its size', () => {
    const tools = [
      tool('ask_questions', 9_000),
      ...Array.from({ length: 12 }, (_, i) => tool(`t${i}`, 6_000)),
    ]
    const offer = offerPanelTools(tools)
    expect(offer.byName.size).toBeGreaterThan(0)
    expect(offer.byName.has('ask_questions')).toBe(false)
  })

  it('counts bytes, not letters: Korean words weigh three', () => {
    const korean = Array.from({ length: 10 }, (_, i) =>
      tool(`ko_${i}`, 10, '가'.repeat(PANEL_TOOL_BUDGET_BYTES / 20)),
    )
    expect(offerPanelTools(korean).byName.size).toBeGreaterThan(0)
  })

  it('stays inside the budget with hundreds of tools from other servers', () => {
    const many = Array.from({ length: 600 }, (_, i) =>
      tool(`server_tool_${i}`, 600, 'A long sentence about the tool '.repeat(8)),
    )
    const offer = offerPanelTools(many)
    expect(total(offer.offered)).toBeLessThanOrEqual(PANEL_TOOL_BUDGET_BYTES)
    expect(offer.offered.length - 2 + offer.byName.size).toBe(many.length)
  })
})

describe('the two panel tools', () => {
  const byName = new Map([['big', tool('big', 10)]])

  it('answers a definition whole, and says where an unlisted name belongs', () => {
    const found = panelToolDefinitions({ names: ['big', 'small', 'big'] }, byName)
    expect(found.isError).toBe(false)
    expect(found.read).toEqual(['big'])
    expect(found.text).toContain('"inputSchema":{"type":"object"')
    expect(found.text).toContain('Not listed here: small')
    expect(panelToolDefinitions({}, byName)).toMatchObject({ isError: true, read: [] })
  })

  it('reads the call inside, as an object or as JSON text', () => {
    expect(panelToolCallOf({ name: 'big', arguments: { a: 1 } })).toEqual({
      name: 'big',
      input: { a: 1 },
    })
    expect(panelToolCallOf({ name: 'big', arguments: '{"a":1}' })).toEqual({
      name: 'big',
      input: { a: 1 },
    })
    expect(panelToolCallOf({ name: 'big' })).toEqual({ name: 'big', input: {} })
    expect(panelToolCallOf({ name: 'big', arguments: '{oops' })).toHaveProperty('error')
    expect(panelToolCallOf({ name: 'big', arguments: [1] })).toHaveProperty('error')
    expect(panelToolCallOf({ arguments: {} })).toHaveProperty('error')
  })
})
