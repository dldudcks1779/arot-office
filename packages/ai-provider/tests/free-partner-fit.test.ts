import type { AgentMessage, AgentToolDef } from '@genoffice/agent-core'
import { describe, expect, it } from 'vitest'
import {
  FREE_PARTNER_MAX_MESSAGES,
  fitFreePartnerRequest,
  freePartnerBodyEstimate,
  freePartnerWireCount,
} from '../src/free-partner/fit'

/** one tool step: an assistant message calling `calls` tools, then their results */
function step(id: string, calls = 1, output = 'ok', name = 'format_paragraph'): AgentMessage[] {
  const ids = Array.from({ length: calls }, (_, k) => `${id}-${k}`)
  return [
    { role: 'assistant', text: '', toolCalls: ids.map((c) => ({ id: c, name, input: { c } })) },
    { role: 'tool', results: ids.map((c) => ({ id: c, name, output })) },
  ]
}

function run(request: string, steps: number, calls = 1, prefix = 's'): AgentMessage[] {
  const out: AgentMessage[] = [{ role: 'user', text: request }]
  for (let i = 0; i < steps; i++) out.push(...step(`${prefix}${i}`, calls))
  return out
}

/** every call has its result right after it, and every result its call */
function pairsIntact(messages: AgentMessage[]): boolean {
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!
    if (m.role === 'assistant' && m.toolCalls?.length) {
      const next = messages[i + 1]
      if (next?.role !== 'tool') return false
      const calls = m.toolCalls.map((c) => c.id).join()
      if (next.results.map((r) => r.id).join() !== calls) return false
    }
    if (m.role === 'tool') {
      const prev = messages[i - 1]
      if (prev?.role !== 'assistant' || !prev.toolCalls?.length) return false
    }
  }
  return true
}

const NO_TOOLS: AgentToolDef[] = []

describe('fitting a free AI request', () => {
  it('sends a request that fits as it is', () => {
    const messages = run('fix the title', 10)
    const fitted = fitFreePartnerRequest('sys', messages, NO_TOOLS)
    expect(fitted.messages).toBe(messages)
    expect(fitted.foldedSteps).toBe(0)
  })

  it('counts the system message and every tool result', () => {
    expect(freePartnerWireCount(run('x', 2, 3))).toBe(1 + 1 + 2 * (1 + 3))
    expect(FREE_PARTNER_MAX_MESSAGES).toBe(200)
  })

  it('leaves out the oldest steps, keeps the request, the newest steps and every pair', () => {
    const messages = run('tidy every paragraph', 130)
    expect(freePartnerWireCount(messages)).toBeGreaterThan(200)
    const fitted = fitFreePartnerRequest('sys', messages, NO_TOOLS)
    expect(freePartnerWireCount(fitted.messages)).toBeLessThanOrEqual(190)
    expect(fitted.foldedSteps % 20).toBe(0)
    expect(pairsIntact(fitted.messages)).toBe(true)
    // the person's words stay as they were: they are the request the service judges
    expect(fitted.messages[0]).toEqual({ role: 'user', text: 'tidy every paragraph' })
    // the first answer kept says what went, in the model's voice
    const note = fitted.messages[1]!
    expect(note.role).toBe('assistant')
    expect((note as { text: string }).text).toMatch(/^\(\d+ earlier tool steps of mine/)
    expect((note as { text: string }).text).toContain(`format_paragraph ×${fitted.foldedSteps}`)
    expect((note as { text: string }).text).toContain(
      'I will not make them again: format_paragraph on "s0-0"',
    )
    expect(JSON.stringify(fitted.messages.at(-1))).toContain('s129-0')
  })

  it('counts many calls in one step as many entries', () => {
    // 40 steps of 4 calls: 1 + 1 + 40 × 5 = 202 entries
    const messages = run('fill the table', 40, 4)
    const fitted = fitFreePartnerRequest('sys', messages, NO_TOOLS)
    expect(freePartnerWireCount(fitted.messages)).toBeLessThanOrEqual(190)
    expect(fitted.foldedSteps).toBe(20)
    expect(pairsIntact(fitted.messages)).toBe(true)
  })

  it('notes the left-out steps on the request they belong to and keeps plain answers', () => {
    const earlier = run('make a table', 60, 1, 'a')
    earlier.push({ role: 'assistant', text: 'Made the table.' })
    const now = run('now tidy it', 60, 1, 'b')
    const fitted = fitFreePartnerRequest('sys', [...earlier, ...now], NO_TOOLS)
    expect(freePartnerWireCount(fitted.messages)).toBeLessThanOrEqual(190)
    expect(pairsIntact(fitted.messages)).toBe(true)
    const users = fitted.messages.filter((m) => m.role === 'user') as Array<{ text: string }>
    expect(users).toHaveLength(2)
    // the oldest steps go first: 1 + 122 + 121 = 244 entries, two chunks of the earlier request's steps
    expect(fitted.foldedSteps).toBe(40)
    expect(users.map((u) => u.text)).toEqual(['make a table', 'now tidy it'])
    const firstAnswer = fitted.messages[1] as { role: string; text: string }
    expect(firstAnswer.role).toBe('assistant')
    expect(firstAnswer.text).toContain('40 earlier tool steps')
    expect(fitted.messages).toContainEqual({ role: 'assistant', text: 'Made the table.' })
  })

  it('leaves out the steps that only read before the ones that changed something', () => {
    const messages: AgentMessage[] = [{ role: 'user', text: 'restyle it' }]
    for (let i = 0; i < 120; i++)
      messages.push(...step(`m${i}`, 1, 'ok', i % 2 === 0 ? 'read_style' : 'format_paragraph'))
    const fitted = fitFreePartnerRequest('sys', messages, NO_TOOLS)
    expect(freePartnerWireCount(fitted.messages)).toBeLessThanOrEqual(190)
    expect(pairsIntact(fitted.messages)).toBe(true)
    const kept = fitted.messages.flatMap((m) =>
      m.role === 'assistant' ? (m.toolCalls ?? []).map((c) => c.name) : [],
    )
    // every edit is still there; only reading steps went
    expect(kept.filter((n) => n === 'format_paragraph')).toHaveLength(60)
    expect(kept.filter((n) => n === 'read_style')).toHaveLength(60 - fitted.foldedSteps)
    const note = (fitted.messages[1] as { text: string }).text
    expect(note).toContain(`read_style ×${fitted.foldedSteps}`)
    expect(note).not.toContain('will not make them again')
  })

  it('keeps the left-out beginning the same while the run grows within a chunk', () => {
    const a = fitFreePartnerRequest('sys', run('tidy', 110), NO_TOOLS)
    const b = fitFreePartnerRequest('sys', run('tidy', 111), NO_TOOLS)
    expect(a.foldedSteps).toBe(b.foldedSteps)
    expect(b.messages.slice(0, a.messages.length)).toEqual(a.messages)
  })

  it('leaves out steps when the body is too large, even with few entries', () => {
    const big = 'x'.repeat(40_000)
    const messages: AgentMessage[] = [{ role: 'user', text: 'read everything' }]
    for (let i = 0; i < 30; i++) messages.push(...step(`r${i}`, 1, big, 'read_document'))
    expect(freePartnerBodyEstimate('sys', messages, NO_TOOLS)).toBeGreaterThan(1_048_576)
    const fitted = fitFreePartnerRequest('sys', messages, NO_TOOLS)
    expect(freePartnerBodyEstimate('sys', fitted.messages, NO_TOOLS)).toBeLessThan(1_048_576)
    expect(fitted.foldedSteps).toBe(20)
    expect(pairsIntact(fitted.messages)).toBe(true)
  })

  it('always keeps the six newest steps, and sends what cannot be shortened as it is', () => {
    const big = 'x'.repeat(400_000)
    const messages: AgentMessage[] = [{ role: 'user', text: 'read' }]
    for (let i = 0; i < 6; i++) messages.push(...step(`r${i}`, 1, big, 'read_document'))
    const fitted = fitFreePartnerRequest('sys', messages, NO_TOOLS)
    expect(fitted.messages).toBe(messages)
    expect(fitted.foldedSteps).toBe(0)
  })
})
