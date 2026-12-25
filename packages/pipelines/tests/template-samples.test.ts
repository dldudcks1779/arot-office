/**
 * Gallery samples: inline ones for the original styles, and the Design Diversity
 * pack pages that load per pack in the main process (decision 0199).
 */
import { describe, expect, it } from 'vitest'
import type { PageSpec } from '../src/slides/page-spec'
import { pageText } from '../src/slides/stage-check'
import { loadTemplateSamples, localizePage } from '../src/slides/template-samples/index'
import { DESIGN_DIVERSITY_SAMPLE_LOADERS } from '../src/slides/template-samples/design-diversity/loaders'
import { listSlideTemplates } from '../src/slides/templates/index'

const HANGUL = /[가-힯]/

describe('localizePage', () => {
  it('swaps each run with an entry and keeps everything else', () => {
    const page: PageSpec = {
      background: '#FFFFFF',
      elements: [
        { type: 'shape', shape: 'rect', x: 0, y: 0, w: 10, h: 10, fill: '#123456' },
        {
          type: 'text',
          x: 0,
          y: 0,
          w: 100,
          h: 20,
          paragraphs: [
            {
              runs: [
                { text: '안녕', sizePt: 12 },
                { text: 'OK', sizePt: 12 },
              ],
            },
          ],
        },
      ],
    }
    const en = localizePage(page, { 안녕: 'Hello' })
    expect(pageText(en)).toBe('Hello\nOK')
    expect(en.elements[0]).toBe(page.elements[0])
    expect(pageText(page)).toBe('안녕\nOK')
  })
})

describe('loadTemplateSamples', () => {
  it('returns inline samples for the original styles', async () => {
    const coral = listSlideTemplates().find((t) => t.id === 'coral')!
    const samples = await loadTemplateSamples('coral')
    expect(samples?.cover).toBe(coral.sampleCover)
  })

  it('has one pack module per Design Diversity style and none else', () => {
    const ids = listSlideTemplates()
      .filter((t) => t.id.startsWith('design-diversity-'))
      .map((t) => t.id)
    expect(ids).toHaveLength(50)
    expect(Object.keys(DESIGN_DIVERSITY_SAMPLE_LOADERS).sort()).toEqual([...ids].sort())
  })

  it('loads a pack with Korean and fully English pages of the same composition', async () => {
    const samples = await loadTemplateSamples('design-diversity-ppt-keynote-minimal-fullbleed')
    expect(samples).toBeDefined()
    for (const pair of [samples!.cover, samples!.body!, samples!.analysis!.samples]) {
      expect(HANGUL.test(pageText(pair.ko))).toBe(true)
      expect(HANGUL.test(pageText(pair.en))).toBe(false)
      expect(pair.en.elements.map((e) => e.type)).toEqual(pair.ko.elements.map((e) => e.type))
    }
    expect(samples!.analysis!.kind).toBe('table')
    expect(await loadTemplateSamples('design-diversity-ppt-keynote-minimal-fullbleed')).toBe(
      samples,
    )
  })

  it('answers undefined for an unknown id', async () => {
    expect(await loadTemplateSamples('no-such-style')).toBeUndefined()
  })
})
