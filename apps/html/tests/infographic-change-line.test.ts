import { describe, expect, it } from 'vitest'
import type { AgentMessage } from '@genoffice/agent-core'
import {
  conversationInfographicSources,
  describeInfographicMarkers,
} from '../src/renderer/ai/infographic-markers'
import { infographicMarker } from '../src/renderer/ai/infographic-guide'

describe('describeInfographicMarkers', () => {
  const request = {
    kind: 'bar' as const,
    title: '연령대별 이용자 수 "2025"',
    sample: false,
    rows: [
      {
        label: '어린이',
        text: '',
        value: 1820,
        unit: '명',
        period: '',
        evidence: '어린이 1,820명',
      },
      { label: '청소년', text: '', value: 960, unit: '명', period: '', evidence: '청소년 960명' },
    ],
  }

  it('shows a marker as the figure it becomes, named by its title', () => {
    const text = `<p>앞</p>${infographicMarker(request)}<p>뒤</p>`
    const shown = describeInfographicMarkers(text)
    expect(shown).toBe('<p>앞</p><figure>연령대별 이용자 수 "2025"</figure><p>뒤</p>')
    expect(shown).not.toContain('data-ieum-viz')
  })

  it('leaves text without a marker as it is and names an unreadable request plainly', () => {
    expect(describeInfographicMarkers('<p>글</p>')).toBe('<p>글</p>')
    expect(describeInfographicMarkers('<template data-ieum-viz="{oops"></template>')).toBe(
      '<figure></figure>',
    )
  })
})

describe('question card answers as diagram material', () => {
  const asked = (label: string, answer: string): AgentMessage[] => [
    {
      role: 'assistant',
      text: '',
      toolCalls: [
        {
          id: 'q1',
          name: 'ask_questions',
          input: { title: 'Target', questions: [{ id: 'target', label, type: 'text' }] },
        },
      ],
    },
    {
      role: 'tool',
      results: [
        {
          id: 'q1',
          name: 'ask_questions',
          output: JSON.stringify({ ok: true, submitted: true, answers: { target: answer } }),
        },
      ],
    },
  ]

  it('keeps the answer and the wording, but no number the AI put in its question', () => {
    const [source] = conversationInfographicSources(
      [],
      asked('2026년 회원 가입 목표(명)', '1500'),
      'ko',
    )
    expect(source!.text).toContain('회원 가입 목표(명): 1500')
    expect(source!.text).not.toContain('2026')
  })
})
