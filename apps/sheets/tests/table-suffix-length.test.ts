import { describe, expect, it } from 'vitest'
import { uniqueColumnNames } from '../src/renderer/table-design'
describe('duplicate table headers at the length limit', () => {
  it('reserves room for one- and two-digit suffixes', () => {
    const base = 'A'.repeat(255)
    const names = uniqueColumnNames(Array(12).fill(base))
    expect(new Set(names).size).toBe(12)
    expect(names.every((name) => name.length <= 255)).toBe(true)
    expect(names[1]).toBe('A'.repeat(254) + '2')
    expect(names[9]).toBe('A'.repeat(253) + '10')
  })
  it('does not cut a surrogate pair while reserving suffix space', () => {
    const base = 'A'.repeat(253) + '\u{1F4CA}'
    const names = uniqueColumnNames([base, base])
    expect(names[1]).toBe('A'.repeat(253) + '2')
  })
  it('resolves collisions introduced by suffix truncation', () => {
    const base = 'A'.repeat(255)
    const names = uniqueColumnNames(['A'.repeat(254) + '2', base, base])
    expect(new Set(names).size).toBe(3)
    expect(names[2]).toBe('A'.repeat(254) + '3')
  })
})
