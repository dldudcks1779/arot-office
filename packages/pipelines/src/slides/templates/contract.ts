/**
 * What one built-in design template is. A template hands the page generator a
 * ready-made style sheet and provides language-specific gallery samples.
 *
 * Renderer-safe: this folder is imported by its own subpath
 * (`@genoffice/pipelines/slides/templates`), so nothing in it may load a
 * package or a file outside the folder at run time. Types are imported with
 * `import type` only.
 */
import type { PageSpec } from '../page-spec'

export const SLIDE_TEMPLATE_SCHEMES = ['light', 'dark', 'mixed'] as const
export type SlideTemplateScheme = (typeof SLIDE_TEMPLATE_SCHEMES)[number]

export const SLIDE_TEMPLATE_USE_CASES = ['report', 'lesson', 'intro', 'data'] as const
export type SlideTemplateUseCase = (typeof SLIDE_TEMPLATE_USE_CASES)[number]

export const SLIDE_TEMPLATE_PREVIEW_ROLES = ['cover', 'body', 'analysis'] as const
export type SlideTemplatePreviewRole = (typeof SLIDE_TEMPLATE_PREVIEW_ROLES)[number]

export type SlideTemplatePreviewLanguage = 'ko' | 'en'
export type SlideTemplateAnalysisKind = 'table' | 'diagram'
export type SlideTemplateSample = Record<SlideTemplatePreviewLanguage, PageSpec>

export const SLIDE_TEMPLATE_EFFECTS = [
  'gradient-fill',
  'gradient-stroke',
  'gradient-text',
  'alpha',
  'rotation',
  'dash',
  'geometry',
  'outer-shadow',
  'glow',
  'pattern',
] as const
export type SlideTemplateEffect = (typeof SLIDE_TEMPLATE_EFFECTS)[number]

export const SLIDE_TEMPLATE_ID_PATTERN = /^[a-z0-9-]+$/

/** The style sheet rides along with every page request, so its length is capped. */
export const SLIDE_TEMPLATE_STYLE_MAX_CHARS = 2400

/** The page guide goes only to the calls that draw a page, so it may be longer than the style sheet. */
export const SLIDE_TEMPLATE_GUIDE_MAX_CHARS = 4800

/** Fonts bundled with the app for templates; a template may name no other font. */
export const SLIDE_TEMPLATE_FONTS = [
  'Pretendard',
  'Noto Serif KR',
  'Black Han Sans',
  'Do Hyeon',
  'Gowun Dodum',
  'Gowun Batang',
  'Bebas Neue',
  'Space Grotesk',
  'Playfair Display',
  'Archivo Black',
  'Pretendard SemiBold',
  'Pretendard Medium',
  'Pretendard Light',
  'Archivo',
  'IBM Plex Mono',
  'Geist Mono',
  'Source Serif 4',
  'Poppins',
] as const

/** The MIT-licensed project the templates are re-authored from, and the commit they were read at. */
export const SLIDE_TEMPLATE_SOURCE_REPO = 'zarazhangrui/frontend-slides'
export const SLIDE_TEMPLATE_SOURCE_COMMIT = '9906a34d640d2111f724544cbc50f7f130569ae1'

export interface SlideTemplateFonts {
  /** Korean title font */
  title: string
  body: string
  /** Latin title and numeral font, when it differs from `title` */
  latinTitle?: string
  /** Other bundled faces the style uses: a weight family ("Pretendard SemiBold") or an accent face (a mono for labels) */
  extra?: readonly string[]
}

/** Where a design re-authored from another project comes from */
export interface SlideTemplateUpstream {
  original?: undefined
  repo: string
  /** Full commit hash the upstream files were read at */
  commit: string
  /** Folder of the template inside the upstream repository */
  path: string
}

/** A design made for this app: there is no upstream to credit */
export interface SlideTemplateOriginal {
  original: true
  repo?: undefined
  commit?: undefined
  path?: undefined
}

export interface SlideTemplate {
  /** Stable identifier, unique in the list */
  id: string
  /** Display name in English, shared by the gallery and generator */
  name: string
  scheme: SlideTemplateScheme
  /** One English sentence; the UI shows its own translated descriptions */
  description: string
  fonts: SlideTemplateFonts
  /** Every color the style sheet and the sample covers use, as `#RRGGBB` (white and black need no entry) */
  palette: readonly string[]
  /** The style sheet the page generator reads (shape: guides/design.md, "Style sheet first") */
  styleSheet: string
  /**
   * The exact boxes of each page type, for a design whose pages must line up to the
   * pixel. The app adds it to every page request; planning and the CLI read the sheet only.
   */
  pageGuide?: string
  /**
   * The same first slide in Korean and in English, on the 1280x720 canvas. Absent on a
   * style whose samples are its pack's own slides: those are large and load in the main
   * process only (`loadTemplateSamples` in `@genoffice/pipelines/slides`).
   */
  sampleCover?: SlideTemplateSample
  useCases?: readonly SlideTemplateUseCase[]
  sampleBody?: SlideTemplateSample
  sampleAnalysis?: {
    kind: SlideTemplateAnalysisKind
    samples: SlideTemplateSample
  }
  /** Whether the third sample is a table or a diagram, for a style whose samples load separately */
  analysisKind?: SlideTemplateAnalysisKind
  /** Effects available to the generator for this template only. */
  effects?: readonly SlideTemplateEffect[]
  source: SlideTemplateUpstream | SlideTemplateOriginal
}
