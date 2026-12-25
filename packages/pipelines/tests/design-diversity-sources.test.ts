import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { SLIDE_TEMPLATES } from '../src/slides/templates/catalog'
import {
  SLIDE_TEMPLATE_ID_PATTERN,
  SLIDE_TEMPLATE_PREVIEW_ROLES,
  SLIDE_TEMPLATE_USE_CASES,
} from '../src/slides/templates/contract'
import type { PageSpec } from '../src/slides/page-spec'
import type { SlideTemplate } from '../src/slides/templates/contract'
import {
  DESIGN_DIVERSITY_SOURCE_COMMIT,
  DESIGN_DIVERSITY_SOURCE_REPO,
  DESIGN_DIVERSITY_SOURCES,
} from '../src/slides/templates/design-diversity-sources'

/** Packs modeled on a named company's or ministry's own reports, left out (decision 0199). */
const MIRRORED = [
  'ppt-samsung-ir-restrained',
  'ppt-skt-interactive-ai-pyramid',
  'ppt-hyundai-cinematic-investor-day',
  'ppt-naver-integrated-report-award',
  'ppt-kakao-friendly-card-news',
  'ppt-motie-slogan-infographic',
  'ppt-msit-ai-three-powers',
  'ppt-moef-fiscal-blue',
  'ppt-mcst-k-culture',
  'ppt-unikorea-peace-coexistence',
]
const engineLoads = vi.hoisted(() => [] as string[])
vi.mock('@genoffice/pptx-engine', () => {
  engineLoads.push('pptx-engine')
  return {}
})
vi.mock('@genoffice/pptx-render', () => {
  engineLoads.push('pptx-render')
  return {}
})

const usedNames = (entries: readonly { name: string }[]): string[] =>
  entries.map(({ name }) => name.toLowerCase())

describe('the pinned Design Diversity PPT source roster', () => {
  it('matches the ordered PPT-only slug snapshot from the pinned catalog', () => {
    expect(DESIGN_DIVERSITY_SOURCE_REPO).toBe('epoko77-ai/design-diversity')
    expect(DESIGN_DIVERSITY_SOURCE_COMMIT).toBe('4435fb31c22be72eaa52463ede159aef1c18125e')

    const slugs = DESIGN_DIVERSITY_SOURCES.map(({ slug }) => slug)
    expect(slugs).toHaveLength(50)
    expect(new Set(slugs).size).toBe(50)
    for (const slug of MIRRORED) expect(slugs).not.toContain(slug)
  })

  it('tracks each source, a distinct name and a representative visual without colliding with legacy entries', () => {
    const prior = SLIDE_TEMPLATES.filter(
      (template) => template.source.repo !== DESIGN_DIVERSITY_SOURCE_REPO,
    )
    const names = usedNames([...prior, ...DESIGN_DIVERSITY_SOURCES])
    expect(new Set(names).size).toBe(names.length)
    expect(new Set(DESIGN_DIVERSITY_SOURCES.map((record) => record.signature)).size).toBe(50)

    for (const record of DESIGN_DIVERSITY_SOURCES) {
      expect(record.id).toBe(`design-diversity-${record.slug}`)
      expect(record.id).toMatch(SLIDE_TEMPLATE_ID_PATTERN)
      expect(prior.every((template) => template.id !== record.id)).toBe(true)
      expect(record.source).toEqual({
        repo: DESIGN_DIVERSITY_SOURCE_REPO,
        commit: DESIGN_DIVERSITY_SOURCE_COMMIT,
        path: `design-packs/${record.slug}`,
      })
      expect(record.name).toMatch(/^[A-Z][A-Za-z0-9 '&-]+$/)
      expect(record.name).not.toMatch(
        /\b(?:bain|bcg|goldman|hyundai|kakao|mckinsey|naver|samsung|skt)\b/i,
      )
      expect(record.signature.length).toBeGreaterThan(25)
      expect(record.signatureReference).toBe('catalog.json#packs[].summary')
      expect(record.useCases.length).toBeGreaterThan(0)
      expect(new Set(record.useCases).size).toBe(record.useCases.length)
      for (const useCase of record.useCases) expect(SLIDE_TEMPLATE_USE_CASES).toContain(useCase)
      expect(Number.isInteger(record.slideCount) && record.slideCount >= 18).toBe(true)
    }
  })

  it('is local static data that does not load the engine or fetch a catalog', () => {
    expect(engineLoads).toEqual([])
    const module = readFileSync(
      new URL('../src/slides/templates/design-diversity-sources.ts', import.meta.url),
      'utf8',
    )
    expect(module).not.toMatch(/\b(?:fetch\s*\(|require\s*\(|import\s*\(|XMLHttpRequest)\b/)
  })
})

describe('the gallery sample contract', () => {
  it('defines the allowed preview roles and use cases', () => {
    expect(SLIDE_TEMPLATE_PREVIEW_ROLES).toEqual(['cover', 'body', 'analysis'])
    expect(SLIDE_TEMPLATE_USE_CASES).toEqual(['report', 'lesson', 'intro', 'data'])
  })

  it('adds separate body and analysis samples without changing the cover contract', () => {
    const page: PageSpec = { elements: [] }
    const samples = { ko: page, en: page }
    const template: SlideTemplate = {
      ...SLIDE_TEMPLATES[0]!,
      useCases: ['report', 'lesson'],
      sampleBody: samples,
      sampleAnalysis: { kind: 'table', samples },
      effects: ['gradient-fill'],
    }
    expect(template.sampleCover).toBe(SLIDE_TEMPLATES[0]!.sampleCover)
    expect(template.sampleBody).toEqual(samples)
    expect(template.sampleAnalysis?.samples).toEqual(samples)
  })
})
