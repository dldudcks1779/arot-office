/** The model writes the slides itself where the generation pipeline cannot run (decision 0192). */
import { describe, expect, it, vi } from 'vitest'
import type { RenderSlide } from '@genoffice/pptx-render'
import { createSlidesSkill, type DeckAccess } from '../src/renderer/ai/slides-skill'
import { DECK_WRITER_TOOLS, specText } from '../src/renderer/ai/deck-writer'
import { STYLE_SKILL_STRUCTURE } from '../src/renderer/ai/style-skill-prompt'

const blank = { widthPx: 1280, heightPx: 720, nodes: [] } as unknown as RenderSlide
const page = (title: string, text = title) => ({
  title,
  spec: {
    background: '#FFFFFF',
    elements: [{ type: 'text', x: 80, y: 90, w: 800, h: 90, paragraphs: [{ runs: [{ text }] }] }],
  },
})

function setup(patch: Partial<DeckAccess> = {}) {
  let count = 1
  const landed: string[] = []
  const buildPageSpec = vi.fn(async ({ specJson }: { specJson: string }) =>
    specJson.includes('BROKEN') ? { ok: false, error: 'bad spec' } : { ok: true, marker: specJson },
  )
  const landGeneratedPages = vi.fn(async (_markers: string[], mode?: string) => {
    const appendedFrom = mode === 'replace' ? 0 : count
    count = mode === 'replace' ? 1 : count + 1
    landed.push(mode ?? '')
    return { ok: true, pages: count, appendedFrom, slide: blank }
  })
  const regenerateSlide = vi.fn(async () => ({ ok: true, slide: blank }))
  const generatePageLocal = vi.fn()
  const access = {
    getSlides: () => [blank],
    getCurrent: () => 0,
    getSelectedIds: () => [],
    applySlide: () => {},
    applyDeck: () => {},
    fitWidthPx: 1280,
    modelWritesSlides: () => true,
    buildPageSpec,
    landGeneratedPages,
    regenerateSlide,
    generatePageLocal,
    ...patch,
  } as unknown as DeckAccess
  const skill = createSlidesSkill(access)
  const call = async (name: string, input: Record<string, unknown>, signal?: AbortSignal) =>
    skill.executeTool({ id: 'c', name, input }, signal)
  return {
    skill,
    call,
    landed,
    buildPageSpec,
    landGeneratedPages,
    regenerateSlide,
    generatePageLocal,
  }
}

describe('design_deck and write_slides', () => {
  it('are offered only where the model writes the slides', () => {
    const names = (on: boolean) =>
      setup({ modelWritesSlides: () => on }).skill.tools.map((tool) => tool.name)
    const own = DECK_WRITER_TOOLS.map((tool) => tool.name)
    expect(names(true)).toEqual(expect.arrayContaining([...own, 'list_style_templates']))
    for (const name of own) expect(names(false)).not.toContain(name)
    expect(names(false)).toContain('generate_deck')
  })

  it('ask for a style first, then return the sheet', async () => {
    const { call } = setup()
    expect((await call('write_slides', { pages: [page('A')] })).isError).toBe(true)
    const first = await call('design_deck', { topic: 'Bees' })
    expect(first.output).toContain(STYLE_SKILL_STRUCTURE)
    expect((await call('write_slides', { pages: [page('A')] })).isError).toBe(true)
    const sheet = await call('design_deck', { topic: 'Bees', style: 'MY STYLE' })
    expect(sheet.output).toContain('MY STYLE')
    expect(sheet.output).toContain('## Page spec')
  })

  it('use a named design template as the style', async () => {
    const select = vi.fn(async () => undefined)
    const { call, skill } = setup({
      templateSelection: {
        current: () => null,
        refresh: async () => null,
        select,
        addRequest: async () => undefined,
      } as unknown as DeckAccess['templateSelection'],
    })
    const listed = await call('list_style_templates', {})
    void listed
    const { listSlideTemplates } = await import('@genoffice/pipelines/slides/templates')
    const template = listSlideTemplates()[0]!
    const sheet = await call('design_deck', { topic: 'Bees', style_template: template.id })
    expect(select).toHaveBeenCalledWith('builtin', template.id)
    expect(sheet.isError).toBeFalsy()
    expect(sheet.output).toContain('## Page spec')
    expect(skill.systemPrompt).toContain('design_deck and write_slides')
  })

  it('land pages in order, never wiping their own pages with a second replace', async () => {
    const { call, landed, generatePageLocal } = setup()
    await call('design_deck', { topic: 'Bees', style: 's' })
    const one = await call('write_slides', {
      pages: [page('Cover'), page('Body')],
      insert_mode: 'replace',
    })
    expect(one.isError).toBeFalsy()
    expect(one.mutated).toBe(true)
    await call('write_slides', { pages: [page('More')], insert_mode: 'replace' })
    expect(landed).toEqual(['replace', 'append', 'append'])
    // the next deck starts over
    await call('design_deck', { topic: 'Ants', style: 's' })
    await call('write_slides', { pages: [page('Cover')], insert_mode: 'replace' })
    expect(landed.at(-1)).toBe('replace')
    // no request left the app for any of it
    expect(generatePageLocal).not.toHaveBeenCalled()
  })

  it('stop at a page that does not build, so the order holds', async () => {
    const { call, landGeneratedPages } = setup()
    await call('design_deck', { topic: 'Bees', style: 's' })
    const result = await call('write_slides', {
      pages: [page('A', 'BROKEN'), page('B')],
    })
    expect(landGeneratedPages).not.toHaveBeenCalled()
    expect(result.isError).toBe(true)
    expect(result.output).toContain('"A" did not build: bad spec')
    expect(result.output).toContain('Not processed, so the order is kept: "B"')
    const many = await call('write_slides', { pages: [page('A'), page('B'), page('C')] })
    expect(many.isError).toBe(true)
  })

  it('redo one page in place', async () => {
    const { call, regenerateSlide, landGeneratedPages } = setup()
    await call('design_deck', { topic: 'Bees', style: 's' })
    const result = await call('write_slides', { pages: [page('A')], replace_slide_index: 0 })
    expect(result.isError).toBeFalsy()
    expect(regenerateSlide).toHaveBeenCalledOnce()
    expect(landGeneratedPages).not.toHaveBeenCalled()
    const bad = await call('write_slides', { pages: [page('A')], replace_slide_index: 7 })
    expect(bad.isError).toBe(true)
  })

  it('keep the figure, attachment and stop gates', async () => {
    const { call, landGeneratedPages } = setup()
    await call('design_deck', { topic: 'Bees', style: 's' })
    const figures = { pages: [page('A', 'Sales rose 42% to $3.5 million, then 18% more')] }
    expect((await call('write_slides', figures)).output).toContain('dataSource is required')
    expect((await call('write_slides', { ...figures, dataSource: 'user' })).isError).toBeFalsy()
    const stopped = new AbortController()
    stopped.abort()
    landGeneratedPages.mockClear()
    await call('write_slides', { pages: [page('A')] }, stopped.signal)
    expect(landGeneratedPages).not.toHaveBeenCalled()

    const unread = setup({ unreadTextAttachments: () => ['notes.txt'] })
    expect((await unread.call('design_deck', { topic: 'x', style: 's' })).output).toContain(
      'notes.txt',
    )
  })

  it('count figures in the text only, not in coordinates', () => {
    expect(specText(page('A', 'hello').spec)).toBe('hello')
    // a table cell may be a bare string, and a withheld span in it must be seen too
    expect(
      specText({
        elements: [
          {
            type: 'table',
            rows: [
              ['Item', { text: 'After' }],
              ['{{이름}}', '3'],
            ],
          },
        ],
      }),
    ).toBe('Item\nAfter\n{{이름}}\n3')
  })
})
