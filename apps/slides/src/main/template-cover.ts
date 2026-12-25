/**
 * Template samples use the page builder and slide renderer used for generated slides.
 * A request selects a registered local sample and builds its PPTX in memory. The
 * image fetcher stays disabled and the open deck is never used.
 */
import { ipcMain } from 'electron'
import {
  buildPagePptx,
  loadTemplateSamples,
  parsePageSpec,
  SAMPLE_MAX_ELEMENTS,
  type PageSpec,
} from '@genoffice/pipelines/slides'
import { listSlideTemplates } from '@genoffice/pipelines/slides/templates'
import { openPptx } from '@genoffice/pptx-engine'
import type { RenderSlide } from '@genoffice/pptx-render'
import { buildAllRenderSlides, getFontMetrics } from './session-state'

/** The width the editor lays slides out at (the renderer's FIT_WIDTH), so the preview matches the canvas */
const PREVIEW_FIT_WIDTH_PX = 1280

const previews = new Map<string, Promise<RenderSlide | null>>()

async function buildPreview(sample: PageSpec): Promise<RenderSlide | null> {
  const parsed = parsePageSpec(JSON.stringify(sample), undefined, undefined, {
    maxElements: SAMPLE_MAX_ELEMENTS,
  })
  if (!parsed.ok) return null
  const metrics = getFontMetrics()
  const { bytes } = await buildPagePptx(parsed.spec, {
    fetchImage: async () => null,
    fontMetrics: metrics,
  })
  const opened = await openPptx(bytes)
  return buildAllRenderSlides(opened, PREVIEW_FIT_WIDTH_PX)[0] ?? null
}

export function renderTemplatePreview(
  id: unknown,
  lang: unknown,
  role: unknown,
): Promise<RenderSlide | null> {
  if (typeof id !== 'string' || (lang !== 'ko' && lang !== 'en')) return Promise.resolve(null)
  if (role !== 'cover' && role !== 'body' && role !== 'analysis') return Promise.resolve(null)
  const key = [id, lang, role].join('\n')
  const cached = previews.get(key)
  if (cached) return cached
  const template = listSlideTemplates().find((t) => t.id === id)
  if (!template) return Promise.resolve(null)
  const pending = loadTemplateSamples(template)
    .then((samples) => {
      const sample =
        samples &&
        {
          cover: samples.cover[lang],
          body: samples.body?.[lang],
          analysis: samples.analysis?.samples[lang],
        }[role]
      return sample ? buildPreview(sample) : null
    })
    .catch(() => null)
  previews.set(key, pending)
  void pending.then((slide) => {
    if (!slide) previews.delete(key)
  })
  return pending
}

export function renderTemplateCover(id: unknown, lang: unknown): Promise<RenderSlide | null> {
  return renderTemplatePreview(id, lang, 'cover')
}

export function registerTemplateCoverIpc(): void {
  ipcMain.handle('slides:template-cover-render', (_e, id: unknown, lang: unknown) =>
    renderTemplateCover(id, lang),
  )
  ipcMain.handle(
    'slides:template-preview-render',
    (_e, id: unknown, lang: unknown, role: unknown) => renderTemplatePreview(id, lang, role),
  )
}
