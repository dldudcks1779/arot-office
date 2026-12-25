/**
 * The gallery samples of every built-in style, for the main process (the gallery
 * preview IPC) and the template checker. Most styles carry their samples inline; the
 * Design Diversity styles show their pack's own slides, which are too large for the
 * renderer bundle, so each pack's pages load here on first use (decision 0199).
 *
 * Node only in practice (exported from the `slides` entry, never from the
 * renderer-safe `slides/templates` subpath).
 */
import type { PageSpec, SpecElement, SpecParagraph } from '../page-spec'
import {
  findSlideTemplate,
  type SlideTemplate,
  type SlideTemplateAnalysisKind,
  type SlideTemplateSample,
} from '../templates/index'
import { DESIGN_DIVERSITY_SAMPLE_LOADERS } from './design-diversity/loaders'

export interface TemplateSamples {
  cover: SlideTemplateSample
  body?: SlideTemplateSample
  analysis?: { kind: SlideTemplateAnalysisKind; samples: SlideTemplateSample }
}

/** One pack's Korean pages and the English text for each Korean run. */
export interface PackSampleData {
  kind: SlideTemplateAnalysisKind
  ko: { cover: PageSpec; body: PageSpec; analysis: PageSpec }
  en: Readonly<Record<string, string>>
}

/** The same page with every run's text looked up in `dictionary` (text without an entry stays). */
export function localizePage(
  page: PageSpec,
  dictionary: Readonly<Record<string, string>>,
): PageSpec {
  const localize = (paragraphs: readonly SpecParagraph[]): SpecParagraph[] =>
    paragraphs.map((p) => ({
      ...p,
      runs: p.runs.map((r) => (r.text in dictionary ? { ...r, text: dictionary[r.text]! } : r)),
    }))
  const elements = page.elements.map((el): SpecElement => {
    if (el.type === 'table')
      return {
        ...el,
        rows: el.rows.map((row) =>
          row.map((cell) => ({ ...cell, paragraphs: localize(cell.paragraphs) })),
        ),
      }
    if (el.type === 'image' || !el.paragraphs) return el
    return {
      ...el,
      paragraphs: localize(el.paragraphs),
    } as SpecElement
  })
  return { ...page, elements }
}

export function packSamples(data: PackSampleData): TemplateSamples {
  const pair = (page: PageSpec): SlideTemplateSample => ({
    ko: page,
    en: localizePage(page, data.en),
  })
  return {
    cover: pair(data.ko.cover),
    body: pair(data.ko.body),
    analysis: { kind: data.kind, samples: pair(data.ko.analysis) },
  }
}

function inlineSamples(t: SlideTemplate): TemplateSamples | undefined {
  if (!t.sampleCover) return undefined
  return {
    cover: t.sampleCover,
    ...(t.sampleBody ? { body: t.sampleBody } : {}),
    ...(t.sampleAnalysis ? { analysis: t.sampleAnalysis } : {}),
  }
}

const loaded = new Map<string, Promise<TemplateSamples | undefined>>()

/** The samples of a style (by id, or the style itself), or undefined for an unknown id. */
export function loadTemplateSamples(
  idOrTemplate: string | SlideTemplate,
): Promise<TemplateSamples | undefined> {
  const template = typeof idOrTemplate === 'string' ? findSlideTemplate(idOrTemplate) : idOrTemplate
  if (!template) return Promise.resolve(undefined)
  const inline = inlineSamples(template)
  if (inline) return Promise.resolve(inline)
  const load = DESIGN_DIVERSITY_SAMPLE_LOADERS[template.id]
  if (!load) return Promise.resolve(undefined)
  let pending = loaded.get(template.id)
  if (!pending) {
    pending = load().then((m) => packSamples(m.SAMPLES))
    loaded.set(template.id, pending)
    pending.catch(() => loaded.delete(template.id))
  }
  return pending
}
