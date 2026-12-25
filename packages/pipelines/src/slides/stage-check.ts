/**
 * Cross-checks between the deck-flow files: a page spec against its outline
 * entry, and a page's colors against the style sheet's palette. The builder
 * ignores the `title` / `type` / `layout` a page file may echo from its outline
 * entry; these checks are where they matter.
 */
import { EMU_PER_PX_96 } from '@genoffice/pptx-render'
import type { OutlineIssue, OutlinePage } from './outline'
import { PLACEHOLDER } from './outline'
import { elementParagraphs, type PageSpec } from './page-spec'
import type { SpecFill, SpecLinearGradient, SpecPathGradient } from './page-effects'
import type { SlideTemplateEffect } from './templates/contract'

export function pageText(spec: PageSpec): string {
  const parts: string[] = []
  for (const el of spec.elements) {
    for (const p of elementParagraphs(el)) for (const r of p.runs) parts.push(r.text)
  }
  return parts.join('\n')
}

function hasPaint(color: string | undefined): boolean {
  return !!color && !(color.length === 9 && color.endsWith('00'))
}

function hasNativeLength(px: number): boolean {
  return Math.round(px * EMU_PER_PX_96) > 0
}

function colorKey(color: string): string {
  if (!hasPaint(color)) return '#00000000'
  return color.length === 7 ? color.toUpperCase() + 'FF' : color.toUpperCase()
}

function pageAppearance(spec: PageSpec): { colors: string[]; effects: Set<SlideTemplateEffect> } {
  const colors = new Set<string>()
  const effects = new Set<SlideTemplateEffect>()
  function addColor(color: string | undefined, visible = hasPaint(color)) {
    if (!color) return
    colors.add(rgb(color))
    if (visible && color.length === 9 && color.slice(-2).toUpperCase() !== 'FF')
      effects.add('alpha')
  }
  function addGradient(
    gradient: SpecLinearGradient | SpecPathGradient,
    effect: SlideTemplateEffect,
    used = true,
  ): boolean {
    const first = colorKey(gradient.stops[0]!.color)
    const visible = used && gradient.stops.some((stop) => hasPaint(stop.color))
    if (visible && gradient.stops.some((stop) => colorKey(stop.color) !== first))
      effects.add(effect)
    for (const stop of gradient.stops) addColor(stop.color, visible)
    return visible
  }
  function addFill(fill: SpecFill | undefined): boolean {
    if (!fill || typeof fill === 'string') {
      addColor(fill)
      return hasPaint(fill)
    }
    if (fill.kind !== 'pattern') return addGradient(fill, 'gradient-fill')
    const { foreground, background } = fill
    const visible = hasPaint(foreground) || hasPaint(background)
    if (visible && colorKey(foreground) !== colorKey(background)) effects.add('pattern')
    addColor(foreground, visible)
    addColor(background, visible)
    return visible
  }
  addFill(spec.background)
  for (const el of spec.elements) {
    if (el.type === 'table') {
      addColor(el.rule?.color)
      for (const row of el.rows) for (const cell of row) addColor(cell.fill)
    }
    if (el.type === 'shape') {
      const fillPaints = addFill(el.fill)
      const { stroke } = el
      const strokePaints = stroke?.gradient
        ? addGradient(stroke.gradient, 'gradient-stroke')
        : hasPaint(stroke?.color)
      if (!stroke?.gradient) addColor(stroke?.color)
      if (strokePaints && stroke?.dash && stroke.dash !== 'solid') effects.add('dash')
      const rotates = Math.round((el.rotationDeg ?? 0) * 60000) % 21600000 !== 0
      if (
        rotates &&
        (fillPaints ||
          strokePaints ||
          el.paragraphs?.some((p) => p.runs.some((r) => r.text.trim())))
      ) {
        effects.add('rotation')
      }
      if (
        (fillPaints || strokePaints) &&
        el.geometry?.commands.some(({ op }) => op === 'L' || op === 'C' || op === 'Q')
      ) {
        effects.add('geometry')
      }
      const shadow = el.effects?.outerShadow
      if (shadow) {
        const visible =
          hasPaint(shadow.color) &&
          (hasNativeLength(shadow.blurPx) || hasNativeLength(shadow.distancePx))
        if (visible) effects.add('outer-shadow')
        addColor(shadow.color, visible)
      }
      const glow = el.effects?.glow
      if (glow) {
        const visible = hasPaint(glow.color) && hasNativeLength(glow.radiusPx)
        if (visible) effects.add('glow')
        addColor(glow.color, visible)
      }
    }
    for (const p of elementParagraphs(el)) {
      for (const r of p.runs) {
        if (r.gradient) addGradient(r.gradient, 'gradient-text', !!r.text.trim())
        else addColor(r.color)
      }
    }
  }
  return { colors: [...colors], effects }
}

/** Every color a page paints with, as #RRGGBB (alpha dropped), in first-use order. */
export function pageColors(spec: PageSpec): string[] {
  return pageAppearance(spec).colors
}

/** Effects with an actual visible representation in the authored page. */
export function pageEffects(spec: PageSpec): Set<SlideTemplateEffect> {
  return pageAppearance(spec).effects
}

function rgb(color: string): string {
  return color.slice(0, 7).toUpperCase()
}

const HEX = /#([0-9a-f]{6})(?:[0-9a-f]{2})?\b/gi

/** The #RRGGBB values a style sheet (markdown) names; empty when it names none. */
export function stylePalette(markdown: string): Set<string> {
  const out = new Set<string>()
  for (const m of markdown.matchAll(HEX)) out.add(`#${m[1]!.toUpperCase()}`)
  return out
}

const NEUTRAL = new Set(['#FFFFFF', '#000000'])

/** Colors the page uses that the style sheet does not name; pure white and black are always allowed. */
export function offPaletteColors(spec: PageSpec, palette: Set<string>): string[] {
  if (palette.size === 0) return []
  return pageColors(spec).filter((c) => !palette.has(c) && !NEUTRAL.has(c))
}

function loose(s: string): string {
  return s.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
}

/**
 * One page file against outline entry `page`. `raw` is the page file's parsed
 * JSON (for the echoed title / type / layout), `spec` the validated page.
 */
export function checkPageAgainstOutline(
  raw: unknown,
  spec: PageSpec,
  entry: OutlinePage,
  page: number,
): OutlineIssue[] {
  const issues: OutlineIssue[] = []
  const err = (message: string) => issues.push({ page, level: 'error', message })
  const warn = (message: string) => issues.push({ page, level: 'warning', message })
  const root = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  for (const field of ['title', 'type', 'layout'] as const) {
    const declared = typeof root[field] === 'string' ? (root[field] as string).trim() : ''
    if (declared && declared !== entry[field]) {
      err(
        `the page file's ${field} "${declared}" is not outline pages[${page}]'s "${entry[field]}"`,
      )
    }
  }
  const text = pageText(spec)
  const placeholder = PLACEHOLDER.exec(text)
  if (placeholder) {
    err(
      `placeholder "${placeholder[0]}" in the page text; every figure and name comes from the material`,
    )
  }
  if (entry.title && !loose(text).includes(loose(entry.title))) {
    warn(`the outline title "${entry.title}" does not appear in the page text`)
  }
  const photos = entry.image_queries.length
  if (photos > 0 && !spec.elements.some((el) => el.type === 'image')) {
    warn(`the outline plans ${photos} photo(s) for this page but it has no image element`)
  }
  return issues
}
