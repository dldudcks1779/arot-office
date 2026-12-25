import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import { aiStrings } from '../src/renderer/i18n/strings-ai'
import { appStrings } from '../src/renderer/i18n/strings-app'
import { dialogStrings } from '../src/renderer/i18n/strings-dialogs'
import { createSearchSkill } from '../src/renderer/ai/search-skill'

function readPrompt(relPath: string): string {
  return readFileSync(new URL(`../src/renderer/ai/prompts/${relPath}`, import.meta.url), 'utf8')
}

const UPDATED_AI_KEYS = [
  'aiToolPropose',
  'aiDeleteSheetConfirmTitle',
  'aiDeleteSheetConfirmBody',
  'aiDeleteSheetConfirmApprove',
  'aiDeleteSheetConfirmCancel',
  'aiToolBindChartFilter',
  'aiToolUnbindChartFilter',
  'aiToolAddSlicer',
  'aiToolRemoveSlicer',
] as const

const NEW_APP_KEYS = [
  'appWorkbookLoadFailedTitle',
  'appWorkbookLoadFailedBody',
  'appWorkbookLoadRetry',
  'appChartFilterApplied',
  'appChartFilterCleared',
  'appChartFilterBroken',
] as const

const NEW_DIALOG_KEYS = [
  'dlgChartClickFilterTitle',
  'dlgChartClickFilterBind',
  'dlgChartClickFilterUnbind',
  'dlgChartClickFilterTarget',
  'dlgChartClickFilterAllValue',
  'dlgChartClickFilterBadge',
  'dlgSlicerModePivot',
  'dlgSlicerModeCell',
  'dlgSlicerCellEmpty',
] as const

describe('sheets i18n coverage for Stage 5 and reliability strings', () => {
  it('covers every language in LANGS across ai, app, and dialog dictionaries', () => {
    expect(Object.keys(aiStrings)).toHaveLength(LANGS.length)
    expect(Object.keys(appStrings)).toHaveLength(LANGS.length)
    expect(Object.keys(dialogStrings)).toHaveLength(LANGS.length)

    for (const lang of LANGS) {
      expect(aiStrings[lang]).toBeDefined()
      expect(appStrings[lang]).toBeDefined()
      expect(dialogStrings[lang]).toBeDefined()
    }
  })

  it('defines non-empty translated ai keys without English copy-paste and with matching placeholders', () => {
    for (const key of UPDATED_AI_KEYS) {
      const enVal = aiStrings.en[key]
      expect(enVal.trim().length).toBeGreaterThan(0)
      for (const lang of LANGS) {
        const val = aiStrings[lang][key]
        expect(val.trim().length, `${lang}.${key} should be non-empty`).toBeGreaterThan(0)
        expect(val, `${lang}.${key} must not hardcode product name`).not.toContain('IeumOffice')
        if (lang !== 'en') {
          expect(val, `${lang}.${key} must not copy English verbatim`).not.toBe(enVal)
        }
      }
    }

    expect(aiStrings.en.aiToolPropose).toBe('Apply sheet changes')
    expect(aiStrings.ko.aiToolPropose).toBe('시트 변경 적용')

    for (const lang of LANGS) {
      const body = aiStrings[lang].aiDeleteSheetConfirmBody
      expect(body, `${lang}.aiDeleteSheetConfirmBody missing {names}`).toContain('{names}')
      expect(body, `${lang}.aiDeleteSheetConfirmBody missing {cells}`).toContain('{cells}')
      expect(body, `${lang}.aiDeleteSheetConfirmBody missing {visuals}`).toContain('{visuals}')
    }
  })

  it('defines non-empty translated app keys without English copy-paste and with matching placeholders', () => {
    for (const key of NEW_APP_KEYS) {
      const enVal = appStrings.en[key]
      expect(enVal.trim().length).toBeGreaterThan(0)
      for (const lang of LANGS) {
        const val = appStrings[lang][key]
        expect(val.trim().length, `${lang}.${key} should be non-empty`).toBeGreaterThan(0)
        expect(val, `${lang}.${key} must not hardcode product name`).not.toContain('IeumOffice')
        if (lang !== 'en') {
          expect(val, `${lang}.${key} must not copy English verbatim`).not.toBe(enVal)
        }
      }
    }

    for (const lang of LANGS) {
      expect(appStrings[lang].appChartFilterApplied).toContain('{value}')
      expect(appStrings[lang].appChartFilterCleared).toContain('{value}')
    }
  })

  it('defines non-empty translated dialog keys without English copy-paste', () => {
    for (const key of NEW_DIALOG_KEYS) {
      const enVal = dialogStrings.en[key]
      expect(enVal.trim().length).toBeGreaterThan(0)
      for (const lang of LANGS) {
        const val = dialogStrings[lang][key]
        expect(val.trim().length, `${lang}.${key} should be non-empty`).toBeGreaterThan(0)
        expect(val, `${lang}.${key} must not hardcode product name`).not.toContain('IeumOffice')
        if (lang !== 'en') {
          expect(val, `${lang}.${key} must not copy English verbatim`).not.toBe(enVal)
        }
      }
    }
  })
})

describe('sheets AI prompts, guides, and search skill guidance', () => {
  it('strengthens anti-fabrication and lists interactive dashboard tools in base.md', () => {
    const base = readPrompt('base.md')
    expect(base).toContain('get_workbook_context')
    expect(base).toContain('ask_questions')
    expect(base).toContain('Never fabricate data')
    expect(base).toContain('bind_chart_filter')
    expect(base).toContain('unbind_chart_filter')
    expect(base).toContain('add_slicer')
    expect(base).toContain('remove_slicer')
  })

  it('documents interactive dashboard and dynamic Gantt chart standard patterns in charts.md', () => {
    const charts = readPrompt('guides/charts.md')
    expect(charts).toContain('Interactive dashboard standard pattern')
    expect(charts).toContain('REPT("█"')
    expect(charts).toContain('bind_chart_filter')
    expect(charts).toContain('unbind_chart_filter')
    expect(charts).toContain('add_slicer')
    expect(charts).toContain('kind:"cell"')
    expect(charts).toContain('remove_slicer')

    expect(charts).toContain('Dynamic Gantt chart standard pattern')
    expect(charts).toContain('add_conditional_format')
    expect(charts).toContain('kind:"formula"')
    expect(charts).toContain('=AND(E$4>=$B5,E$4<=$C5)')
    expect(charts).toContain('yyyy-mm-dd')
    expect(charts).toContain('set_col_width')
    expect(charts).toContain('46053')
  })

  it('requires date numberFormat and column width adjustment in writing.md and formatting.md', () => {
    const writing = readPrompt('guides/writing.md')
    const formatting = readPrompt('guides/formatting.md')

    for (const guide of [writing, formatting]) {
      expect(guide).toContain('DATE')
      expect(guide).toContain('EOMONTH')
      expect(guide).toContain('EDATE')
      expect(guide).toContain('TODAY')
      expect(guide).toContain('WORKDAY')
      expect(guide).toContain('yyyy-mm-dd')
      expect(guide).toContain('set_col_width')
    }
  })

  it('adds web_search failure fallback discipline to search-skill.ts', () => {
    const skill = createSearchSkill()
    expect(skill.systemPrompt).toContain('web_search')
    expect(skill.systemPrompt).toContain('twice in a row')
    expect(skill.systemPrompt).toContain('read_url')
    expect(skill.systemPrompt).toContain('ask_questions')
  })
})
