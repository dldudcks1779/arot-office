import { describe, expect, it } from 'vitest'
import {
  compileRoster,
  findRosterSpans,
  givenNameOf,
  readLabelledValue,
} from '../src/main/pii-roster'

// Invented names only. `도현` is not an everyday word; `하늘`, `지원`, `하나` are.
const spansOf = (text: string, ...names: string[]) => {
  const spans = findRosterSpans(text, compileRoster(names))
  for (const span of spans) {
    expect(text.slice(span.start, span.end).replace(/\s+/g, '')).toBe(span.term.replace(/\s+/g, ''))
  }
  return spans
}
const ticked = (text: string, name: string) =>
  spansOf(text, name).map((span) => [span.term, !span.doubtful])

describe('givenNameOf', () => {
  it('cuts a one- or two-syllable surname and refuses what is not a name', () => {
    expect(givenNameOf('김도현')).toEqual({ surname: '김', given: '도현' })
    expect(givenNameOf('남궁도현')).toEqual({ surname: '남궁', given: '도현' })
    expect(givenNameOf('김빛나라')).toEqual({ surname: '김', given: '빛나라' })
    expect(givenNameOf('선우진')).toEqual({ surname: '선', given: '우진' })
    expect(givenNameOf('허균')).toBeNull()
    expect(givenNameOf('늘푸른학교')).toBeNull()
    expect(givenNameOf('John Smith')).toBeNull()
  })
})

describe('findRosterSpans — the whole name', () => {
  it('keeps an exact match certain', () => {
    expect(spansOf('담임 김도현은', '김도현')).toEqual([
      { start: 3, end: 6, term: '김도현', weak: false, doubtful: false, givenName: false },
    ])
  })

  it('joins a name a table cell or a form broke up', () => {
    for (const text of [
      '김도\r\n현',
      '김\n도현',
      '이름 김 도 현 학년',
      '김  도  현',
      '김도 \n 현',
    ]) {
      const spans = spansOf(text, '김도현')
      expect(spans, JSON.stringify(text)).toHaveLength(1)
      expect(spans[0]).toMatchObject({ term: '김도현', weak: true, doubtful: false })
    }
  })

  it('does not join across a blank line, another cell or the middle of a word', () => {
    expect(spansOf('김도\r\n\r\n현', '김도현')).toEqual([])
    expect(spansOf('김도|현', '김도현')).toEqual([])
    expect(spansOf('많이 지원하여', '이지원').filter((span) => !span.givenName)).toEqual([])
    expect(ticked('새김도\n현', '김도현')).toEqual([['김도현', false]])
  })

  it('asks about a loose surname in front of an everyday word, not about a plain one', () => {
    expect(ticked('이 하나의 방법', '이하나')).toEqual([['이하나', false]])
    expect(ticked('김 하늘은 발표했다', '김하늘')).toEqual([['김하늘', true]])
  })

  it('takes a two-syllable name with a gap only when it stands alone', () => {
    expect(spansOf('저자 허 균 지음', '허균')).toHaveLength(1)
    expect(spansOf('이 수업', '이수')).toEqual([])
  })

  it('reads an entry typed with a space, and keeps the space of a Latin name', () => {
    expect(spansOf('김도현', '김 도현')[0]).toMatchObject({ term: '김도현', weak: false })
    expect(spansOf('by John Smith', 'John Smith')[0]).toMatchObject({ term: 'John Smith' })
    expect(spansOf('JohnSmith', 'John Smith')).toEqual([])
  })
})

describe('findRosterSpans — without the surname', () => {
  it('finds it with particles, a pet-name 이 and an honorific', () => {
    for (const text of [
      '도현이는 성실하다',
      '도현에게도',
      '(도현)',
      '도현 학생',
      '도현아',
      '도현님께서',
      '도\r\n현이가',
    ]) {
      const spans = spansOf(text, '김도현')
      expect(spans, text).toHaveLength(1)
      expect(spans[0]).toMatchObject({ term: '도현', weak: true, doubtful: false, givenName: true })
    }
  })

  it('leaves the same syllables inside another word or after another surname alone', () => {
    expect(spansOf('박도현 안도현상', '김도현')).toEqual([])
  })

  it('lists an unknown ending unticked instead of dropping it', () => {
    expect(ticked('도현답게 해냈다', '김도현')).toEqual([['도현', false]])
  })

  it('ticks an everyday word only when the ending is a person’s', () => {
    expect(ticked('하늘이는 친구를 돕는다', '김하늘')).toEqual([['하늘', true]])
    expect(ticked('하늘아', '김하늘')).toEqual([['하늘', true]])
    expect(ticked('지원 씨가', '박지원')).toEqual([['지원', true]])
    expect(ticked('하늘이 맑다', '김하늘')).toEqual([['하늘', false]])
    expect(ticked('예산 지원을 받아', '박지원')).toEqual([['지원', false]])
    expect(ticked('하늘색 종이로 지원하였다', '김하늘')).toEqual([])
    expect(ticked('지원하였다', '박지원')).toEqual([])
  })

  it('reads a particle the line broke in two', () => {
    expect(ticked('하늘이에\r\n게 모둠에서', '김하늘')).toEqual([['하늘', true]])
    expect(ticked('하늘이\n는 모둠에서', '김하늘')).toEqual([['하늘', true]])
    expect(ticked('도현에\n게서', '김도현')).toEqual([['도현', true]])
    expect(ticked('하늘색\n종이', '김하늘')).toEqual([])
  })

  it('prefers the whole name and never overlaps', () => {
    const spans = spansOf('김도현과 도현', '김도현')
    expect(spans.map((span) => [span.term, span.givenName])).toEqual([
      ['김도현', false],
      ['도현', true],
    ])
  })
})

describe('readLabelledValue', () => {
  const all = (reading: string, values: string[]) =>
    expect(values.map((value) => [value, readLabelledValue(value)])).toEqual(
      values.map((value) => [value, reading]),
    )

  it('never takes another form label for a name', () => {
    all('word', ['연락처', '서명', '성명', '확인란', '동의서', '상담', '전화번호', '이름', '의견'])
  })

  it('leaves a word with its particle for the person to decide', () => {
    all('doubtful', ['연락은', '상담을', '동의가', '전화로', '의견을', '동의서를', '서명은'])
  })

  it('keeps names, the ones that only look inflected included', () => {
    // 정보 takes 는, so `정보은` is a person; `이가은` and `김다은` end like a particle
    all('name', ['김도현', '정보은', '이가은', '김다은', '연수아', '전지현', '마리아', '응우옌'])
  })
})
