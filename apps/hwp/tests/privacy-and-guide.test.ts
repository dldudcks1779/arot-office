import { describe, expect, it } from 'vitest'
import { PseudonymVault, type AgentSkill } from '@genoffice/agent-core'
import { lookupHwpGuide } from '../src/renderer/ai/hwp-guide-index'
import {
  maskUserMessageForPrivacy,
  wrapSkillWithPseudonym,
  type HwpPrivacyMode,
} from '../src/renderer/ai/privacy-layer'

describe('privacy-layer wrapper', () => {
  it('masks read outputs, restores write inputs with particle agreement, and blocks outbound tools', async () => {
    const writes: Record<string, unknown>[] = []
    const inner: AgentSkill = {
      id: 'hwp',
      systemPrompt: 'Base prompt',
      tools: [
        {
          name: 'read_document',
          description: 'read',
          inputSchema: { type: 'object', properties: {} },
        },
        {
          name: 'replace_text',
          description: 'replace',
          inputSchema: { type: 'object', properties: {} },
        },
        {
          name: 'web_search',
          description: 'search',
          inputSchema: { type: 'object', properties: {} },
        },
      ],
      buildContext: () => '성명: 김민수\n연락처: 010-9876-5432',
      executeTool: async (call) => {
        if (call.name === 'read_document') {
          return { output: '신청인: 김민수, 전화: 010-9876-5432', summary: 'read' }
        }
        if (call.name === 'replace_text') {
          writes.push(call.input)
          return { output: 'ok', mutated: true, summary: 'replace' }
        }
        return { output: 'web result', summary: 'search' }
      },
    }

    let mode: HwpPrivacyMode = 'standard'
    const vault = new PseudonymVault('standard')
    const wrapped = wrapSkillWithPseudonym(inner, () => mode, vault)

    // Outbound tools removed while active; local evaluator added
    expect(wrapped.tools.map((t) => t.name)).toContain('evaluate_private_field')
    expect(wrapped.tools.map((t) => t.name)).not.toContain('web_search')

    // Context & read tool outputs contain zero raw PII
    const ctx = wrapped.buildContext?.() ?? ''
    expect(ctx).not.toContain('김민수')
    expect(ctx).not.toContain('010-9876-5432')
    expect(ctx).toContain('{{성명1}}')

    const readRes = await wrapped.executeTool({ id: '1', name: 'read_document', input: {} })
    expect(readRes.output).not.toContain('김민수')
    expect(readRes.output).toContain('{{성명1}}')

    // Write tool restores real value and fixes following particle, while keeping search anchor exact
    const writeRes = await wrapped.executeTool({
      id: '2',
      name: 'replace_text',
      input: { find: '{{성명1}}', replacement: '{{성명1}}은 확인 완료' },
    })
    expect(writeRes.isError).toBeFalsy()
    expect(writes[0]).toEqual({ find: '김민수', replacement: '김민수는 확인 완료' })

    // Unknown tag fails closed
    const badRes = await wrapped.executeTool({
      id: '3',
      name: 'replace_text',
      input: { find: 'a', replacement: '{{성명99}}' },
    })
    expect(badRes.isError).toBe(true)

    // Direct outbound call blocked even if invoked
    const blocked = await wrapped.executeTool({
      id: '4',
      name: 'web_search',
      input: { query: 'test' },
    })
    expect(blocked.isError).toBe(true)

    // User prompt masking
    const userPrompt = maskUserMessageForPrivacy('김민수 연락처를 확인해 줘', mode, vault)
    expect(userPrompt).toBe('{{성명1}} 연락처를 확인해 줘')

    // When off, passes through untouched
    mode = 'off'
    expect(wrapped.tools.map((t) => t.name)).toContain('web_search')
    expect(wrapped.buildContext?.() ?? '').toContain('김민수')
  })
})

describe('lookupHwpGuide', () => {
  it('returns targeted compact entries by query and topic', () => {
    const pagefit = lookupHwpGuide('gongmun', 'pagefit')
    expect(pagefit.matches.length).toBe(1)
    expect(pagefit.matches[0].id).toBe('pagefit-profiles')

    const official = lookupHwpGuide('공문 날짜')
    expect(official.matches.some((m) => m.id === 'official-notation')).toBe(true)
  })
})
