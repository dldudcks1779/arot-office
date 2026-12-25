import { describe, expect, it } from 'vitest'
import {
  OFFICIAL_STYLE_RULES,
  audit,
  type DocumentProfile,
  type ParagraphInfo,
  type TableCell,
} from '../src'
import {
  attachmentProblems,
  budgetProblems,
  cellNumber,
  hasPlaceholder,
  koreanNumeralValue,
  readAttachments,
  readBareSums,
  readSumReadingMismatches,
  readWordTimes,
  readWrongWeekdays,
} from '../src/official-notation'

function profileOf(lines: string[], tables: DocumentProfile['tables'] = []): DocumentProfile {
  return {
    format: 'hwpx',
    charShapes: [],
    paragraphs: lines.map((text, index): ParagraphInfo => ({ index, section: 0, text })),
    tables,
    pictures: [],
  }
}

function grid(rows: string[][]): TableCell[] {
  return rows.flatMap((row, r) => row.map((text, c) => ({ row: r, col: c, text })))
}

describe('times', () => {
  it('suggests the 24-hour clock for times in words', () => {
    expect(readWordTimes('오후 2시 30분에 시작합니다.')).toEqual([
      { text: '오후 2시 30분', suggested: '14:30' },
    ])
    expect(readWordTimes('오전 9시부터 오후 5시까지')).toEqual([
      { text: '오전 9시', suggested: '09:00' },
      { text: '오후 5시', suggested: '17:00' },
    ])
    expect(readWordTimes('오후 3시 반')).toEqual([{ text: '오후 3시 반', suggested: '15:30' }])
    expect(readWordTimes('14시 30분')).toEqual([{ text: '14시 30분', suggested: '14:30' }])
    expect(readWordTimes('16시부터')).toEqual([{ text: '16시', suggested: '16:00' }])
  })

  it('gives an hour under ten its zero', () => {
    expect(readWordTimes('9:30에 모입니다.')).toEqual([{ text: '9:30', suggested: '09:30' }])
    expect(readWordTimes('09:30~12:20')).toEqual([])
    expect(readWordTimes('비율 3:1, 2025. 2. 1. 14:00')).toEqual([])
  })

  it('gives both halves of the day when the text does not say which', () => {
    expect(readWordTimes('2시 30분')[0]?.suggested).toBe('02:30 또는 14:30')
  })

  it('leaves durations, colon times and small bare hours alone', () => {
    expect(readWordTimes('교육은 2시간 동안 진행합니다.')).toEqual([])
    expect(readWordTimes('30분간 휴식')).toEqual([])
    expect(readWordTimes('14:00~16:00')).toEqual([])
    expect(readWordTimes('3시 방향')).toEqual([])
    expect(readWordTimes('오후 2시간')).toEqual([])
  })
})

describe('sums of money', () => {
  it('finds figures before 원 with no thousands separators', () => {
    expect(readBareSums('강사료 1500000원 지급')).toEqual(['1500000'])
    expect(readBareSums('예산 2500천원')).toEqual(['2500'])
    expect(readBareSums('1,500,000원과 900원')).toEqual([])
    expect(readBareSums('2026원년')).toEqual([])
  })

  it('reads Sino-Korean numerals', () => {
    expect(koreanNumeralValue('육십일만일천')).toBe(611000)
    expect(koreanNumeralValue('일십일만삼천오백육십')).toBe(113560)
    expect(koreanNumeralValue('십만')).toBe(100000)
    expect(koreanNumeralValue('일억이천만')).toBe(120000000)
    expect(koreanNumeralValue('만')).toBe(10000)
    expect(koreanNumeralValue('일이')).toBeNull()
    expect(koreanNumeralValue('육십일만원')).toBeNull()
  })

  it('flags a figure whose reading in words differs, and passes one that agrees', () => {
    expect(readSumReadingMismatches('금611,000원(금육십일만일천원)')).toEqual([])
    expect(readSumReadingMismatches('금113,560원(금일십일만삼천오백육십원)')).toEqual([])
    expect(readSumReadingMismatches('금611,000원(금육십일만원)')).toEqual([
      { figure: '611,000', words: '육십일만', wordsValue: 610000 },
    ])
    // words that are not a numeral are skipped, not guessed
    expect(readSumReadingMismatches('500,000원(부가세 포함)')).toEqual([])
  })
})

describe('dates with their day of the week', () => {
  it('flags a wrong day and a date that does not exist', () => {
    expect(readWrongWeekdays('2026. 11. 16.(월)')).toEqual([])
    expect(readWrongWeekdays('2026. 11. 16.(화)')).toEqual([
      { text: '2026. 11. 16.(화)', actual: '월' },
    ])
    expect(readWrongWeekdays('2026. 2. 30.(월)')).toEqual([
      { text: '2026. 2. 30.(월)', actual: null },
    ])
  })

  it('takes the year of a full date earlier in the paragraph for a date without one', () => {
    expect(readWrongWeekdays('2026. 3. 2.(월)~3. 6.(금)')).toEqual([])
    expect(readWrongWeekdays('2026. 3. 2.~3. 6.(목)')).toEqual([
      { text: '3. 6.(목)', actual: '금' },
    ])
  })

  it('skips a date with no year to go by', () => {
    expect(readWrongWeekdays('3. 6.(목) 개최')).toEqual([])
  })
})

describe('the attachment list', () => {
  const doc = (lines: string[]) => lines.map((text, index) => ({ index, text }))

  it('reads a numbered list and the attachment pages after it', () => {
    const { listed, headings } = readAttachments(
      doc([
        '1. 관련: 교무-1234',
        '붙임  1. 참가 신청서 1부.',
        '2. 개인정보 수집·이용 동의서 1부.  끝.',
        '',
        '[붙임 1] 참가 신청서',
        '[붙임 2] 개인정보 수집·이용 동의서',
      ]),
    )
    expect(listed.map((l) => [l.number, l.name])).toEqual([
      [1, '참가 신청서'],
      [2, '개인정보 수집·이용 동의서'],
    ])
    expect(headings.map((h) => h.number)).toEqual([1, 2])
    expect(attachmentProblems(listed, headings)).toEqual([])
  })

  it('treats a listed attachment with no page as a separate file', () => {
    const { listed, headings } = readAttachments(
      doc(['붙임  1. 계획서 1부.', '2. 신청서 1부.  끝.', '[붙임 2] 신청서']),
    )
    expect(attachmentProblems(listed, headings)).toEqual([])
  })

  it('flags a page the list does not name, a different name and a number out of turn', () => {
    const { listed, headings } = readAttachments(
      doc([
        '붙임  1. 참가 신청서 1부.',
        '2. 동의서 1부.  끝.',
        '[붙임 2] 동의서',
        '[붙임 1] 활동 계획서',
        '[붙임 3] 안내문',
      ]),
    )
    const labels = attachmentProblems(listed, headings).map((p) => p.label)
    expect(labels).toContain('[붙임 1] 이름이 목록과 다름: 참가 신청서')
    expect(labels).toContain('[붙임 1]의 차례가 앞 붙임보다 앞섬')
    expect(labels).toContain('[붙임 3]이 붙임 목록에 없음')
  })

  it('reads a single unnumbered attachment', () => {
    const { listed, headings } = readAttachments(
      doc(['붙임  참가 신청서 1부.  끝.', '[붙임] 참가 신청서']),
    )
    expect(listed).toEqual([{ index: 0, number: 1, name: '참가 신청서' }])
    expect(attachmentProblems(listed, headings)).toEqual([])
  })

  it('finds nothing in a document with no list', () => {
    expect(readAttachments(doc(['붙임 자료를 참고하시기 바랍니다.'])).listed).toEqual([])
  })
})

describe('budget tables', () => {
  it('reads plain amounts in cells and refuses mixed ones', () => {
    expect(cellNumber('12,000')).toBe(12000)
    expect(cellNumber('12,000원')).toBe(12000)
    expect(cellNumber('30명')).toBe(30)
    expect(cellNumber('2명×3회')).toBeNull()
    expect(cellNumber('1,20,00')).toBeNull()
    expect(cellNumber('')).toBeNull()
  })

  it('passes a table that adds up', () => {
    const cells = grid([
      ['품목', '수량', '단가(원)', '금액(원)', '비고'],
      ['간식', '30', '3,000', '90,000', ''],
      ['문구', '30', '2,000', '60,000', ''],
      ['합계', '', '', '150,000', ''],
    ])
    expect(budgetProblems(cells)).toEqual([])
  })

  it('flags a row and a total that do not add up', () => {
    const cells = grid([
      ['품목', '수량', '단가', '금액'],
      ['간식', '30', '3,000', '80,000'],
      ['문구', '30', '2,000', '60,000'],
      ['합계', '', '', '150,000'],
    ])
    expect(budgetProblems(cells).map((p) => p.label)).toEqual([
      '2행 30 × 3,000 ≠ 80,000',
      '4행 합계 150,000 ≠ 140,000',
    ])
  })

  it('checks a total written first, under the head, against the items', () => {
    const fine = grid([
      ['구분', '수량', '단가(원)', '금액(원)'],
      ['합계', '', '', '150,000'],
      ['간식', '30', '3,000', '90,000'],
      ['문구', '30', '2,000', '60,000'],
    ])
    expect(budgetProblems(fine)).toEqual([])
    const wrong = grid([
      ['구분', '수량', '단가(원)', '금액(원)'],
      ['합계', '', '', '160,000'],
      ['간식', '30', '3,000', '90,000'],
      ['문구', '30', '2,000', '60,000'],
    ])
    expect(budgetProblems(wrong).map((p) => p.label)).toEqual(['2행 합계 160,000 ≠ 150,000'])
  })

  it('accepts amounts in thousands of the unit price', () => {
    const cells = grid([
      ['구분', '인원', '단가(원)', '금액(천원)'],
      ['강사료', '2', '300,000', '600'],
      ['계', '', '', '600'],
    ])
    expect(budgetProblems(cells)).toEqual([])
  })

  it('closes each subtotal over the rows since the last one', () => {
    const cells = grid([
      ['과목', '산출 근거', '단가', '금액'],
      ['운영비', '', '', '10,000'],
      ['운영비', '', '', '20,000'],
      ['소계', '', '', '30,000'],
      ['여비', '', '', '5,000'],
      ['소계', '', '', '6,000'],
      ['합계', '', '', '35,000'],
    ])
    expect(budgetProblems(cells).map((p) => p.label)).toEqual(['6행 소계 6,000 ≠ 5,000'])
  })

  it('leaves a table that is not a budget alone', () => {
    const cells = grid([
      ['구분', '내용'],
      ['일시', '2026. 3. 2.'],
      ['계', '30'],
    ])
    expect(budgetProblems(cells)).toEqual([])
  })
})

describe('placeholders', () => {
  it('finds blanks left to fill in', () => {
    expect(hasPlaceholder('일시: 2026. ○○. ○○.')).toBe(true)
    expect(hasPlaceholder('담당: △△△')).toBe(true)
    expect(hasPlaceholder('○ 추진 배경')).toBe(false)
  })
})

describe('the official style rule set', () => {
  it('turns what the readers find into findings', () => {
    const result = audit(
      profileOf(
        [
          '1. 일시: 2026. 11. 17.(월) 오후 2시',
          '2. 강사료: 금300,000원(금삼십만원), 교통비 50000원',
          '3. 장소: ○○실',
          '붙임  1. 신청서 1부.  끝.',
          '[붙임 2] 동의서',
        ],
        [
          {
            index: 0,
            anchor: { section: 0, para: 2 },
            rows: 3,
            cols: 4,
            titleAbove: '',
            cells: grid([
              ['품목', '수량', '단가', '금액'],
              ['간식', '10', '1,000', '9,000'],
              ['합계', '', '', '9,000'],
            ]),
          },
        ],
      ),
      OFFICIAL_STYLE_RULES,
    )
    const byId = new Map(result.findings.map((f) => [f.id, f]))
    expect(byId.get('official.date-weekday')?.places[0]?.label).toBe('2026. 11. 17.(월) → 화요일')
    expect(byId.get('official.date-weekday')?.severity).toBe('violation')
    expect(byId.get('official.time-notation')?.places[0]?.label).toBe('오후 2시 → 14:00')
    expect(byId.get('official.sum-notation')?.places[0]?.label).toBe('50000 → 50,000')
    expect(byId.has('official.sum-reading')).toBe(false)
    expect(byId.get('official.budget-sum')?.places[0]?.label).toBe('표 1 2행 10 × 1,000 ≠ 9,000')
    expect(byId.get('official.attachment-list')?.places[0]?.label).toBe(
      '[붙임 2]이 붙임 목록에 없음',
    )
    expect(byId.get('official.placeholder-left')?.count).toBe(1)
  })

  it('finds nothing in a letter that follows the rules', () => {
    const result = audit(
      profileOf([
        '1. 일시: 2026. 11. 16.(월) 14:00~16:00',
        '2. 강사료: 금300,000원(금삼십만원)',
        '붙임  참가 신청서 1부.  끝.',
      ]),
      OFFICIAL_STYLE_RULES,
    )
    const notation = result.findings.filter((f) =>
      [
        'official.date-weekday',
        'official.sum-reading',
        'official.budget-sum',
        'official.attachment-list',
        'official.time-notation',
        'official.sum-notation',
        'official.placeholder-left',
      ].includes(f.id),
    )
    expect(notation).toEqual([])
  })

  it('skips the budget check for tables the editor read without text', () => {
    const result = audit(
      profileOf(
        [],
        [
          {
            index: 0,
            anchor: { para: 0 },
            rows: 2,
            cols: 2,
            titleAbove: '',
            cells: [
              { row: 0, col: 0 },
              { row: 0, col: 1 },
            ],
          },
        ],
      ),
      OFFICIAL_STYLE_RULES,
    )
    expect(result.findings.find((f) => f.id === 'official.budget-sum')).toBeUndefined()
  })
})
