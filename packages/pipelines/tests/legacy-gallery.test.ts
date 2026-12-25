import { describe, expect, it } from 'vitest'
import type { PageSpec } from '../src/slides/page-spec'
import { validateSlideTemplate } from '../src/slides/template-check'
import { listSlideTemplates } from '../src/slides/templates'
import { SLIDE_TEMPLATE_USE_CASES } from '../src/slides/templates/contract'
import { LEGACY_SLIDE_GALLERY } from '../src/slides/templates/legacy-gallery'

const TEMPLATE_IDS = [
  'coral',
  'blue-professional',
  'monochrome',
  'neo-grid-bold',
  'block-frame',
  'raw-grid',
  'studio',
  'signal',
  'grove',
  'editorial-tri-tone',
  'emerald-editorial',
  'vellum',
]

function arrangement(page: PageSpec) {
  return page.elements.map((element) => [
    element.type,
    element.x,
    element.y,
    element.w,
    element.h,
    element.type === 'shape' ? element.shape : undefined,
  ])
}

function textArrangement(page: PageSpec) {
  return page.elements
    .filter((element) => element.type === 'text')
    .map(({ x, y, w, h }) => [x, y, w, h])
}

describe('legacy template gallery samples', () => {
  it('adds only gallery fields for each existing template in original order', () => {
    expect(Object.keys(LEGACY_SLIDE_GALLERY)).toEqual(TEMPLATE_IDS)
    expect(
      listSlideTemplates()
        // the first style is this project’s own, not a legacy one
        .slice(1, 1 + TEMPLATE_IDS.length)
        .map(({ id }) => id),
    ).toEqual(TEMPLATE_IDS)
    for (const [id, details] of Object.entries(LEGACY_SLIDE_GALLERY)) {
      expect(Object.keys(details).sort(), id).toEqual(['sampleAnalysis', 'sampleBody', 'useCases'])
      expect(details.useCases.length, id).toBeGreaterThan(0)
      for (const useCase of details.useCases)
        expect(SLIDE_TEMPLATE_USE_CASES, id).toContain(useCase)
    }
  })

  it.each(TEMPLATE_IDS)('renders each sample with the original %s style', async (id) => {
    const template = listSlideTemplates().find((entry) => entry.id === id)!
    const details = LEGACY_SLIDE_GALLERY[id]
    expect(details, id).toBeDefined()
    const supplemented = { ...template, ...details }
    expect(supplemented.sampleCover).toBe(template.sampleCover)
    expect(supplemented.styleSheet).toBe(template.styleSheet)
    expect(await validateSlideTemplate(supplemented), id).toEqual([])
  })

  it('pairs layouts between languages and varies the content geometry across templates', () => {
    const details = Object.values(LEGACY_SLIDE_GALLERY)
    for (const { sampleBody, sampleAnalysis } of details) {
      expect(arrangement(sampleBody.ko)).toEqual(arrangement(sampleBody.en))
      expect(arrangement(sampleAnalysis.samples.ko)).toEqual(arrangement(sampleAnalysis.samples.en))
      expect(textArrangement(sampleBody.en)).not.toEqual(textArrangement(sampleAnalysis.samples.en))
    }
    expect(
      new Set(details.map(({ sampleBody }) => JSON.stringify(textArrangement(sampleBody.en)))).size,
    ).toBe(TEMPLATE_IDS.length)
    expect(
      new Set(
        details.map(({ sampleAnalysis }) =>
          JSON.stringify(textArrangement(sampleAnalysis.samples.en)),
        ),
      ).size,
    ).toBe(TEMPLATE_IDS.length)
    expect(new Set(details.map(({ sampleAnalysis }) => sampleAnalysis.kind))).toEqual(
      new Set(['table', 'diagram']),
    )
  })
})
