import { describe, expect, it } from 'vitest'
import { createAiTextEdits, withoutEdit } from '../src/renderer/editors/shared/aiTextEdits'

// Taking an AI run back must not take what the person typed after it.

describe('taking one edit out of a text', () => {
  const before = '# 할 일\n\n- 회의록\n- 안내문\n'
  const after = '# 할 일\n\n- 회의록 정리\n- 안내문\n'

  it('goes back exactly when nothing was typed since', () => {
    expect(withoutEdit(before, after, after)).toBe(before)
  })

  it('keeps what was typed before and after the edited part', () => {
    expect(withoutEdit(before, after, `Qwe${after}`)).toBe(`Qwe${before}`)
    expect(withoutEdit(before, after, `${after}끝`)).toBe(`${before}끝`)
  })

  it('keeps what was typed on both sides of the edited part', () => {
    expect(withoutEdit(before, after, `Qwe${after}끝`)).toBe(`Qwe${before}끝`)
  })

  it('does not guess between two places with the same words', () => {
    expect(withoutEdit('가', '나', 'x나y나z')).toBeNull()
  })

  it('says so when the edited part itself was changed', () => {
    expect(withoutEdit(before, after, after.replace('정리', '정돈'))).toBeNull()
  })

  it('leaves a text the edit is already gone from', () => {
    expect(withoutEdit(before, after, before)).toBe(before)
  })

  it('puts back what the AI deleted', () => {
    const deleted = before.replace('- 안내문\n', '')
    expect(withoutEdit(before, deleted, `새 줄\n${deleted}`)).toBe(`새 줄\n${before}`)
  })
})

describe('taking a whole run back', () => {
  it('takes out every edit of the run, the last one first', () => {
    const edits = createAiTextEdits()
    edits.add('가 나 다', '라 나 다')
    edits.add('라 나 다', '라 나 마')
    expect(edits.without('라 나 마')).toBe('가 나 다')
    expect(edits.without('!라 나 마?')).toBe('!가 나 다?')
    // typed between the two edited parts
    expect(edits.without('라 나나 마')).toBe('가 나나 다')
    expect(edits.without('라 나 바마')).toBe('가 나 바다')
  })
})

describe('the edits as lines of the change card', () => {
  const edits = createAiTextEdits()
  edits.add('# 안내\n\n장소: 소강당\n', '# 안내\n\n장소: 대강당\n')
  edits.add('# 안내\n\n장소: 대강당\n', '# 안내\n\n장소: 대강당\n\n붙임 1부\n')

  it('says what went and what came, in whole words', () => {
    expect(edits.lines()).toEqual([
      { kind: 'replace', from: '소강당', to: '대강당', showable: true },
      { kind: 'insert', to: '붙임 1부', showable: true },
    ])
  })

  it('gives each line of a list its own change, and a task its box', () => {
    const list = createAiTextEdits()
    const before = '## 꼭 할 것\n\n- [ ] 회의록 정리\n- [ ] 행사 안내문 보내기\n- [x] 계약서 검토\n'
    const after = before.replaceAll('[ ]', '[x]')
    list.add(before, after)
    expect(list.lines()).toEqual([
      { kind: 'replace', from: '☐ 회의록 정리', to: '☑ 회의록 정리', showable: true },
      { kind: 'replace', from: '☐ 행사 안내문 보내기', to: '☑ 행사 안내문 보내기', showable: true },
    ])
    const place = list.placeOf(1, `새 줄\n${after}`)!
    expect(`새 줄\n${after}`.slice(place.start, place.end)).toBe('- [x] 행사 안내문 보내기')
    expect(list.without(after)).toBe(before)
  })

  it('says a change in the marks of a line as the whole line, one in its words as the words', () => {
    const marks = createAiTextEdits()
    marks.add('# 안내\n\n- 장소: 소강당\n', '## 안내\n\n- 장소: 대강당\n')
    expect(marks.lines()).toEqual([
      { kind: 'replace', from: '# 안내', to: '## 안내', showable: true },
      { kind: 'replace', from: '소강당', to: '대강당', showable: true },
    ])
  })

  it('keeps an edit that changes the number of lines, or very many of them, as one change', () => {
    const merged = createAiTextEdits()
    merged.add('가\n나\n다\n', '가나\n다\n')
    expect(merged.lines()).toHaveLength(1)
    const many = createAiTextEdits()
    const rows = Array.from({ length: 30 }, (_, i) => `줄 ${i}`)
    many.add(rows.join('\n'), rows.map((row) => `${row}!`).join('\n'))
    expect(many.lines()).toHaveLength(1)
  })

  it('reads a table row as its cells', () => {
    const row = createAiTextEdits()
    row.add('| 가 | 1 |\n', '| 가 | 1 |\n| 쉬는 시간 | 14:40 | |\n')
    expect(row.lines()[0]!.to).toBe('쉬는 시간 · 14:40')
  })

  it('finds each place in the text as it is now', () => {
    const now = '새 줄\n# 안내\n\n장소: 대강당\n\n붙임 1부\n'
    const at = (index: number) => {
      const place = edits.placeOf(index, now)!
      return now.slice(place.start, place.end).trim()
    }
    // the whole word, not the one letter that differs
    expect(at(0)).toBe('대강당')
    expect(at(1)).toBe('붙임 1부')
    expect(edits.placeOf(1, '# 안내\n')).toBeNull()
  })
})
