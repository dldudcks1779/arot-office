import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AgentBridge } from '../src/renderer/ai/agent-bridge'
import { createHwpSkill } from '../src/renderer/ai/hwp-skill'

/**
 * The tools' input shapes without their words: names, keys and their order, types,
 * enums, required lists and item shapes. Shortening what the tools say to the model
 * must leave all of that as it was (what the handlers and the plugin take). The
 * fixture was written from main before the descriptions were shortened; rewrite it
 * only for a change that means to change an input (UPDATE_TOOL_SHAPES=1).
 */
const FIXTURE = join(__dirname, 'fixtures/hwp-tool-shapes.json')

function withoutWords(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutWords)
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, inner] of Object.entries(value)) {
    if (key === 'description') continue
    out[key] = withoutWords(inner)
  }
  return out
}

function shapes(): Record<string, unknown> {
  const { skill } = createHwpSkill({
    bridge: {} as AgentBridge,
    label: (key) => key,
    onChange: () => {},
    confirmMemoRemoval: async () => false,
    importAttachment: async () => ({ ok: false, error: 'no' }),
    loadGeneratedHwpx: async () => ({ ok: false, error: 'no' }),
  })
  return Object.fromEntries(
    skill.tools.map((tool) => [tool.name, withoutWords(tool.inputSchema)] as const),
  )
}

describe('the input shapes of the tools', () => {
  it('stay as they were while their words change', () => {
    const now = shapes()
    if (process.env.UPDATE_TOOL_SHAPES === '1') {
      writeFileSync(FIXTURE, `${JSON.stringify(now, null, 2)}\n`)
    }
    const recorded = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Record<string, unknown>
    expect(Object.keys(now)).toEqual(Object.keys(recorded))
    for (const name of Object.keys(recorded)) {
      expect(JSON.stringify(now[name]), name).toBe(JSON.stringify(recorded[name]))
    }
  })
})
