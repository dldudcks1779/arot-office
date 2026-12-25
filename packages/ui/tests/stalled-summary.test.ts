import { describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import {
  MAX_STALLED_SUMMARY_ITEMS,
  STALLED_RUN_SUMMARY_LABELS,
  formatStalledRunSummary,
} from '../src/index'

describe('formatStalledRunSummary', () => {
  it('provides real translations in every screen language including tr', () => {
    expect(Object.keys(STALLED_RUN_SUMMARY_LABELS).sort()).toEqual([...LANGS].sort())
    const en = STALLED_RUN_SUMMARY_LABELS.en
    const enKeys = Object.keys(en).sort()

    for (const lang of LANGS) {
      const labels = STALLED_RUN_SUMMARY_LABELS[lang]
      expect(Object.keys(labels).sort()).toEqual(enKeys)
      for (const value of Object.values(labels)) {
        expect(value.trim().length).toBeGreaterThan(0)
      }
      expect(labels.moreSteps).toContain('{n}')
      if (lang !== 'en') {
        expect(labels.lead).not.toBe(en.lead)
        expect(labels.completedHeader).not.toBe(en.completedHeader)
        expect(labels.moreSteps).not.toBe(en.moreSteps)
      }
    }
  })

  it('returns only the localized lead message when no valid completed tools exist', () => {
    expect(formatStalledRunSummary('ko', [])).toBe(STALLED_RUN_SUMMARY_LABELS.ko.lead)
    expect(formatStalledRunSummary('en', [])).toBe(STALLED_RUN_SUMMARY_LABELS.en.lead)
    expect(formatStalledRunSummary('tr', [])).toBe(STALLED_RUN_SUMMARY_LABELS.tr.lead)

    const onlyExcluded = [
      { summary: 'Failed check', isError: true },
      { summary: 'Hidden retry', hiddenFromSteps: true },
      { summary: '   ' },
      {},
    ]
    expect(formatStalledRunSummary('ko', onlyExcluded)).toBe(STALLED_RUN_SUMMARY_LABELS.ko.lead)
  })

  it('appends deduplicated completed summaries while skipping errors and hidden steps', () => {
    const out = formatStalledRunSummary('ko', [
      { summary: '제목 수정' },
      { summary: '실패한 시도', isError: true },
      { summary: '숨김 재시도', hiddenFromSteps: true },
      { summary: '  제목   수정  ' },
      { summary: '표 삽입' },
    ])

    expect(out).toContain(STALLED_RUN_SUMMARY_LABELS.ko.lead)
    expect(out).toContain(STALLED_RUN_SUMMARY_LABELS.ko.completedHeader)
    expect(out).toContain('- 제목 수정')
    expect(out).toContain('- 표 삽입')
    expect(out).not.toContain('실패한 시도')
    expect(out).not.toContain('숨김 재시도')
    // Deduplicated: the repeated summary appears only once
    expect(out.split('제목 수정')).toHaveLength(2)
  })

  it('caps the number of completed items and notes the remaining count', () => {
    const tools = Array.from({ length: MAX_STALLED_SUMMARY_ITEMS + 3 }, (_, i) => ({
      summary: `Step ${i + 1}`,
    }))
    const out = formatStalledRunSummary('en', tools)

    for (let i = 1; i <= MAX_STALLED_SUMMARY_ITEMS; i += 1) {
      expect(out).toContain(`- Step ${i}`)
    }
    expect(out).not.toContain(`- Step ${MAX_STALLED_SUMMARY_ITEMS + 1}`)
    expect(out).toContain('3')
  })
})
