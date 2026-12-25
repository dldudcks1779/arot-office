/**
 * Proves the two pure subpath entry points are wired through the package `exports`
 * map and that they carry the existing Korean PII rules and vault marker rules
 * unchanged. Imports go through the package name (self-reference) so a broken
 * `exports` entry fails here.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { detectKoreanPii } from '@genoffice/agent-core/pii-rules'
import { PseudonymVault } from '@genoffice/agent-core/pseudonym-vault'

function read(relative: string): string {
  return readFileSync(new URL(relative, import.meta.url), 'utf8')
}

// Synthesize a mathematically valid, test-only Korean RRN (not a real person).
function makeFakeRrn(yymmdd: string, gender: string, serial5: string): string {
  const base12 = `${yymmdd}${gender}${serial5}`
  const weights = [2, 3, 4, 5, 6, 7, 8, 9, 2, 3, 4, 5]
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(base12[i]) * weights[i]
  const g = Number(gender)
  const check = g >= 5 && g <= 8 ? (13 - (sum % 11)) % 10 : (11 - (sum % 11)) % 10
  return `${yymmdd}-${gender}${serial5}${check}`
}

describe('pure PII subpath entry points', () => {
  it('is declared in the package exports map', () => {
    const pkg = JSON.parse(read('../package.json')) as { exports: Record<string, string> }
    expect(pkg.exports['./pii-rules']).toBe('./src/pseudonym/pii-rules.ts')
    expect(pkg.exports['./pseudonym-vault']).toBe('./src/pseudonym/pseudonym-vault.ts')
  })

  it('detects an RRN through the pii-rules subpath', () => {
    const rrn = makeFakeRrn('920720', '2', '10203')
    const spans = detectKoreanPii(`신청인 주민등록번호: ${rrn} 확인`)
    const rrnSpans = spans.filter((span) => span.kind === 'rrn')
    expect(rrnSpans).toHaveLength(1)
    expect(rrnSpans[0]).toMatchObject({ kind: 'rrn', value: rrn })
  })

  it('registers a vault marker through the pseudonym-vault subpath', () => {
    const vault = new PseudonymVault('standard')
    const entry = vault.register('name', 'TestPerson')
    expect(entry.marker).toBe('{{성명1}}')
    expect(entry.marker.startsWith('{{')).toBe(true)
    expect(entry.marker.endsWith('}}')).toBe(true)
  })

  it('stays free of shell, provider and transport imports', () => {
    const forbidden = ['electron', 'ai-provider', 'ipc']
    for (const file of ['../src/pseudonym/pii-rules.ts', '../src/pseudonym/pseudonym-vault.ts']) {
      const text = read(file).toLowerCase()
      for (const word of forbidden) {
        expect(text, `${file} must not mention ${word}`).not.toContain(word)
      }
    }
  })
})
