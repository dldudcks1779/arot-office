/** Research Talk, the first style of the gallery and the only one designed in this project. */
import { describe, expect, it } from 'vitest'
import { elementParagraphs } from '../src/slides/page-spec'
import { validateSlideTemplate } from '../src/slides/template-check'
import {
  listSlideTemplates,
  PRESENTATION_MIN_TEXT_PT,
  presentationStyleSheet,
  SLIDE_TEMPLATE_GUIDE_MAX_CHARS,
  SLIDE_TEMPLATE_STYLE_MAX_CHARS,
} from '../src/slides/templates'
import { researchTalk } from '../src/slides/templates/research-talk'

const pages = [
  researchTalk.sampleCover!,
  researchTalk.sampleBody!,
  researchTalk.sampleAnalysis!.samples,
].flatMap((pair) => [pair.ko, pair.en])

describe('research-talk', () => {
  it('comes first in the gallery and passes the template checker', async () => {
    expect(listSlideTemplates()[0]).toBe(researchTalk)
    expect(await validateSlideTemplate(researchTalk)).toEqual([])
  })

  it('declares no upstream, and an unfinished upstream is still refused', async () => {
    expect(researchTalk.source).toEqual({ original: true })
    const problems = await validateSlideTemplate({ ...researchTalk, source: { original: false } })
    expect(problems.map((p) => p.where)).toEqual(['source.repo', 'source.commit', 'source.path'])
  })

  it('reaches the model with its own sizes, which are already set for projection', () => {
    expect(researchTalk.styleSheet.length).toBeLessThanOrEqual(SLIDE_TEMPLATE_STYLE_MAX_CHARS)
    expect(presentationStyleSheet(researchTalk.styleSheet)).toBe(researchTalk.styleSheet)
    expect(researchTalk.styleSheet).toContain('Cover title 44pt; headlines 36pt')
    expect(researchTalk.styleSheet).toContain('body 24pt')
  })

  it('draws its samples on the boxes its page guide gives the model', () => {
    const guide = researchTalk.pageGuide!
    for (const box of [
      [72, 60, 1136, 72],
      [72, 144, 1136, 3],
      [1148, 664, 60, 28],
    ]) {
      expect(guide).toContain(`[${box.join(', ')}]`)
      for (const page of pages.slice(2))
        expect(page.elements.some((e) => [e.x, e.y, e.w, e.h].join() === box.join())).toBe(true)
    }
    for (const page of pages)
      for (const e of page.elements) {
        expect(e.x).toBeGreaterThanOrEqual(72)
        expect(e.x + e.w).toBeLessThanOrEqual(1208)
      }
  })

  it('refuses a page guide that is too long, names a hex color or is not English', async () => {
    // the samples have their own test above; without them the checker only reads the fields
    const { sampleBody: _body, sampleAnalysis: _analysis, ...coverOnly } = researchTalk
    const codes = async (pageGuide: string) =>
      (await validateSlideTemplate({ ...coverOnly, pageGuide })).map((p) => [p.code, p.where])
    expect(await codes('x'.repeat(SLIDE_TEMPLATE_GUIDE_MAX_CHARS + 1))).toEqual([
      ['style_length', 'pageGuide'],
    ])
    expect(await codes('rule in #1B3A5C')).toEqual([['style_color', 'pageGuide']])
    expect(await codes('제목은 위에')).toEqual([['field', 'pageGuide']])
  }, 30_000)

  it('shows samples at the sizes it asks for, in navy, ink and gray only', () => {
    for (const page of pages) {
      for (const el of page.elements) {
        expect(el.type).not.toBe('image')
        for (const run of elementParagraphs(el).flatMap((p) => p.runs)) {
          expect(run.sizePt).toBeGreaterThanOrEqual(PRESENTATION_MIN_TEXT_PT)
          expect(researchTalk.palette).toContain(run.color)
        }
      }
    }
  })
})
