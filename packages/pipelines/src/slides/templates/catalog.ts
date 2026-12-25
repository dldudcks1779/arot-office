/**
 * The built-in templates in display order.
 */
import { blockFrame } from './block-frame'
import { blueProfessional } from './blue-professional'
import type { SlideTemplate } from './contract'
import { coral } from './coral'
import { DESIGN_DIVERSITY_STYLES } from './design-diversity/styles'
import { editorialTriTone } from './editorial-tri-tone'
import { emeraldEditorial } from './emerald-editorial'
import { grove } from './grove'
import { LEGACY_SLIDE_GALLERY } from './legacy-gallery'
import { monochrome } from './monochrome'
import { neoGridBold } from './neo-grid-bold'
import { rawGrid } from './raw-grid'
import { researchTalk } from './research-talk'
import { signal } from './signal'
import { studio } from './studio'
import { vellum } from './vellum'

const ORIGINAL_SLIDE_TEMPLATES: readonly SlideTemplate[] = [
  coral,
  blueProfessional,
  monochrome,
  neoGridBold,
  blockFrame,
  rawGrid,
  studio,
  signal,
  grove,
  editorialTriTone,
  emeraldEditorial,
  vellum,
]

export const SLIDE_TEMPLATES: readonly SlideTemplate[] = [
  researchTalk,
  ...ORIGINAL_SLIDE_TEMPLATES.map((template) => ({
    ...template,
    ...LEGACY_SLIDE_GALLERY[template.id],
  })),
  ...DESIGN_DIVERSITY_STYLES,
]
