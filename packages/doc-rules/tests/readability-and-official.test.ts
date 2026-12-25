import { describe, expect, it } from 'vitest'
import {
  ADMINISTRATION_RULES,
  OFFICIAL_STYLE_RULES,
  READABILITY_RULES,
  RULE_SETS,
  audit,
  getRuleSet,
  type DocumentProfile,
} from '../src'

function baseProfile(overrides: Partial<DocumentProfile> = {}): DocumentProfile {
  return {
    format: 'hwpx',
    charShapes: [{ id: '0', fonts: ['함초롬바탕'], uses: 5, first: { para: 0 } }],
    paragraphs: [],
    tables: [],
    pictures: [],
    ...overrides,
  }
}

describe('rule set registry', () => {
  it('registers all three rule sets and looks them up by id', () => {
    expect(RULE_SETS.map((s) => s.id)).toEqual([
      'administration-ko',
      'readability-ko',
      'official-style-ko',
    ])
    expect(getRuleSet('administration-ko')).toBe(ADMINISTRATION_RULES)
    expect(getRuleSet('readability-ko')).toBe(READABILITY_RULES)
    expect(getRuleSet('official-style-ko')).toBe(OFFICIAL_STYLE_RULES)
    expect(getRuleSet('nonexistent')).toBeUndefined()
  })
})

describe('READABILITY_RULES', () => {
  it('flags overflowing tables, unrepeated multi-page headers, word-break, and ref page mismatch', () => {
    const profile = baseProfile({
      paragraphs: [
        {
          index: 0,
          text: '세부 일정은 표 1 참조하여 주시기 바랍니다. 자세한 내용은 3쪽을 보세요.',
          page: 1,
          koreanBreakUnit: 1,
          lineCount: 2,
          alignment: 'justify',
          lineSpacing: 130,
          lastLineFillRatio: 0.2,
        },
        {
          index: 1,
          text: '세 줄 이상 가운데 정렬로 길게 작성한 안내 문구입니다.',
          page: 1,
          alignment: 'center',
          lineCount: 3,
        },
      ],
      tables: [
        {
          index: 0,
          anchor: { para: 2 },
          rows: 6,
          cols: 4,
          titleAbove: '표 1 세부 일정',
          repeatHeader: false,
          spansPages: true,
          startPage: 2,
          endPage: 3,
          overflowsContainer: true,
          hasNarrowJustifiedCell: true,
        },
      ],
    })

    const def = audit(profile, READABILITY_RULES)
    const ids = def.findings.map((f) => f.id)
    expect(ids).toContain('readability.table-overflow')
    expect(ids).toContain('readability.table-repeat-header')
    expect(ids).toContain('readability.ref-page-mismatch')
    expect(ids).toContain('readability.word-break')
    expect(ids).toContain('readability.manual-page-ref')
    // Suggestions off by default stay quiet
    expect(ids).not.toContain('readability.short-last-line')

    const all = audit(profile, READABILITY_RULES, {
      rules: {
        'readability.short-last-line': true,
        'readability.dense-line-spacing': true,
        'readability.narrow-cell-justify': true,
        'readability.long-centered': true,
      },
    })
    const allIds = all.findings.map((f) => f.id)
    expect(allIds).toContain('readability.short-last-line')
    expect(allIds).toContain('readability.dense-line-spacing')
    expect(allIds).toContain('readability.narrow-cell-justify')
    expect(allIds).toContain('readability.long-centered')
  })

  it('does not false-positive when optional layout fields are omitted or table is on same page', () => {
    const profile = baseProfile({
      paragraphs: [
        { index: 0, text: '표 1 참고 바랍니다.', page: 1, lineCount: 1, koreanBreakUnit: 1 },
        { index: 1, text: '표 1 일정표', page: 1 },
      ],
      tables: [
        {
          index: 0,
          anchor: { para: 2 },
          rows: 4,
          cols: 3,
          titleAbove: '표 1 일정표',
          repeatHeader: true,
          spansPages: false,
          startPage: 1,
          endPage: 1,
        },
      ],
    })
    const res = audit(profile, READABILITY_RULES)
    expect(res.findings).toEqual([])
  })
})

describe('OFFICIAL_STYLE_RULES', () => {
  it('flags compact dates, archaic administrative wording, mixed endings, and closing marks', () => {
    const profile = baseProfile({
      paragraphs: [
        { index: 0, text: '1. 금일 회의는 2026.11.14에 개최합니다.' },
        { index: 1, text: '2. 상기 일정에 만전을 기하여 주시기 바랍니다.' },
        { index: 2, text: '3. 세부 계획은 별도 추진함.' },
        { index: 3, text: '4. 관련 자료는 검토 완료.' },
        { index: 4, text: '붙임: 1. 계획서 1부. 끝.' },
      ],
    })

    const res = audit(profile, OFFICIAL_STYLE_RULES, {
      rules: { 'official.closing-mark': true },
    })
    const ids = res.findings.map((f) => f.id)
    expect(ids).toContain('official.date-notation')
    expect(ids).toContain('official.archaic-wording')
    expect(ids).toContain('official.ending-mix')
    expect(ids).toContain('official.closing-mark')
  })

  it('names the humbling -오- of old letters with its plain form', () => {
    const profile = baseProfile({
      paragraphs: [{ index: 0, text: '1. 행사를 운영하고자 하오니 결재하여 주시기 바랍니다.' }],
    })
    const finding = audit(profile, OFFICIAL_STYLE_RULES).findings.find(
      (f) => f.id === 'official.archaic-wording',
    )
    expect(finding?.places[0]?.label).toBe('하오니 → 하니')
  })

  it('ignores properly spaced dates, URLs, and consistent prose endings', () => {
    const profile = baseProfile({
      paragraphs: [
        { index: 0, text: '1. 오늘 회의는 2026. 11. 14.(토)에 개최합니다.' },
        {
          index: 1,
          text: '2. 안내 페이지는 https://example.go.kr/2026-11-14/notice 에서 확인하시기 바랍니다.',
        },
        { index: 2, text: '붙임  1. 계획서 1부.  끝.' },
      ],
    })
    const res = audit(profile, OFFICIAL_STYLE_RULES, {
      rules: { 'official.closing-mark': true },
    })
    expect(res.findings).toEqual([])
  })
})
