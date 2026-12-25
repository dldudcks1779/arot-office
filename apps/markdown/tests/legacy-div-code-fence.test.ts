import { describe, expect, it } from 'vitest'
import { stripLegacyFencedDivs } from '../src/renderer/markdown/docText'

describe('legacy div migration inside fenced code', () => {
  it.each(['```', '~~~', '````', '~~~~'])(
    'does not close %s code on an info-bearing line',
    (marker) => {
      const literal = [
        marker + 'text',
        marker + 'not-a-close',
        ':::toggle {summary="Inside"}',
        'literal payload',
        ':::',
        marker,
      ]
      const source = [...literal, ':::callout', 'Outside', ':::'].join('\n')
      expect(stripLegacyFencedDivs(source)).toBe([...literal, 'Outside'].join('\n'))
    },
  )

  it('keeps an unclosed code block intact after a false closing fence', () => {
    const source = '```text\n```extra\n:::callout\nLiteral\n:::'
    expect(stripLegacyFencedDivs(source)).toBe(source)
  })

  it('still accepts a longer closing fence followed only by whitespace', () => {
    expect(stripLegacyFencedDivs('```text\nCode\n```` \t\n:::callout\nOutside\n:::')).toBe(
      '```text\nCode\n```` \t\nOutside',
    )
  })
})
