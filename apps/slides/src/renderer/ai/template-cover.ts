import type { Lang } from '@genoffice/i18n'
import type { SlideTemplatePreviewRole } from '@genoffice/pipelines/slides/templates'
import type { RenderSlide } from '@genoffice/pptx-render'
import type { TemplateCoverLang } from '../../shared/ipc'

/** A Korean UI shows the Korean sample; every other language shows the English one */
export function templateCoverLang(lang: Lang): TemplateCoverLang {
  return lang === 'ko' ? 'ko' : 'en'
}

const previews = new Map<string, Promise<RenderSlide | null>>()

function loadPreview(
  id: string,
  lang: TemplateCoverLang,
  role: SlideTemplatePreviewRole,
  request: () => Promise<RenderSlide | null>,
): Promise<RenderSlide | null> {
  const key = [id, lang, role].join('\n')
  const cached = previews.get(key)
  if (cached) return cached
  const pending = (async () => {
    try {
      const slide = await request()
      return slide && Array.isArray(slide.nodes) ? slide : null
    } catch {
      return null
    }
  })()
  previews.set(key, pending)
  void pending.then((slide) => {
    if (!slide && previews.get(key) === pending) previews.delete(key)
  })
  return pending
}

export function loadTemplateCover(
  id: string,
  lang: TemplateCoverLang,
): Promise<RenderSlide | null> {
  return loadPreview(id, lang, 'cover', () => window.slidesApi.renderTemplateCover(id, lang))
}

export function loadTemplatePreview(
  id: string,
  lang: TemplateCoverLang,
  role: SlideTemplatePreviewRole,
): Promise<RenderSlide | null> {
  return loadPreview(id, lang, role, () => window.slidesApi.renderTemplatePreview(id, lang, role))
}

/** Forget the kept previews (tests) */
export function clearTemplateCoverCache(): void {
  previews.clear()
}
